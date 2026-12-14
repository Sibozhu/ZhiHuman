// Bilibili videos: the request signature, picking a subtitle track, turning cues into paragraphs with times, and
// checking a video page from the side panel against a stand-in for Bilibili (pages and APIs answered by the test).
// Runs without the detection model: the panel stops at "download the model" and the test reads what it was about to
// score.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { registerCovers, grantedSites, BILI_SITES } from "../src/bilibili_sites.js";
import puppeteer from "puppeteer";
import { md5 } from "../src/md5.js";
import { bilibiliVideo, pickTrack, readBilibiliSubtitles, readSubtitleList, readTrack, spokenLanguage, subtitleProblem, wbiQuery } from "../src/bilibili.js";
import { clock, paragraphsFromCues, timeAt } from "../src/subtitles.js";
import { makeChunks } from "../src/chunk.js";

let passed = 0;
const ok = (what) => { passed++; console.log("ok  ", what); };

// ---- signature ---------------------------------------------------------------------------------------------
for (const t of ["", "abc", "人乎字幕检测", "x".repeat(55), "x".repeat(56), "x".repeat(64), "长".repeat(1000)]) {
  assert.equal(md5(t), createHash("md5").update(t).digest("hex"), `md5 of ${t.length} characters`);
}
ok("md5 matches node's over block edges and UTF-8 text");
// The worked example in the community documentation of Bilibili's API (bilibili-API-collect, docs/misc/sign/wbi.md).
const IMG = "https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png", SUB = "https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png";
assert.equal(wbiQuery({ foo: "114", bar: "514", zab: 1919810 }, IMG, SUB, 1702204169), "bar=514&foo=114&wts=1702204169&zab=1919810&w_rid=8f6f2b5b3d485fe1886cec6a0be8c5d4");
assert.match(wbiQuery({ q: "a!b'c(d)e*f" }, IMG, SUB, 1), /^q=abcdef&wts=1&w_rid=[0-9a-f]{32}$/);
ok("WBI signature: the documented example, and the characters Bilibili strips from values");

{
  const [www, space, search] = BILI_SITES;
  let registered = [];
  const scripting = {
    getRegisteredContentScripts: async () => registered,
    registerContentScripts(scripts) { assert.equal(registered.length, 0); registered = scripts; },
    updateContentScripts(scripts) { assert.equal(registered.length, 1); registered = scripts; },
    unregisterContentScripts() { registered = []; },
  };
  const sync = async (...allowed) => registerCovers(scripting, await grantedSites({ contains: ({ origins }) => allowed.includes(origins[0]) }));
  assert.deepEqual(await sync(www), [www]);
  assert.deepEqual(await sync(www), []);
  assert.deepEqual(await sync(www, space, search), [space, search]);
  assert.deepEqual(registered[0].matches, BILI_SITES);
  assert.deepEqual(await sync(www, search), []);
  assert.deepEqual(registered[0].matches, [www, search]);
  await sync();
  assert.deepEqual(registered, []);
  ok("existing Bilibili access survives upgrades and partial revocation");
}
assert.deepEqual(bilibiliVideo("https://www.bilibili.com/zh-Hans/video/BV1GJ411x7h7/?p=2"), { bvid: "BV1GJ411x7h7", p: 2 });
// ---- which page is a video -----------------------------------------------------------------------------------
assert.deepEqual(bilibiliVideo("https://www.bilibili.com/video/BV1GJ411x7h7/?spm_id_from=333.1007"), { bvid: "BV1GJ411x7h7", p: 1 });
assert.deepEqual(bilibiliVideo("https://www.bilibili.com/video/BV1GJ411x7h7?p=3"), { bvid: "BV1GJ411x7h7", p: 3 });
assert.deepEqual(bilibiliVideo("https://m.bilibili.com/video/av170001"), { aid: 170001, p: 1 });
assert.deepEqual(bilibiliVideo("https://www.bilibili.com/list/watchlater?bvid=BV1GJ411x7h7&oid=1"), { bvid: "BV1GJ411x7h7", p: 1 });
for (const url of ["https://www.bilibili.com/", "https://space.bilibili.com/video/BV1GJ411x7h7", "https://www.bilibili.com/bangumi/play/ep1",
  "https://notbilibili.com/video/BV1GJ411x7h7", "https://www.bilibili.com/list/watchlater?bvid=nope", "not a url"]) assert.equal(bilibiliVideo(url), null, url);
ok("video pages are told from other Bilibili pages: BV and av addresses, parts, watch-later lists");

// ---- which track -------------------------------------------------------------------------------------------
// As the player API lists them: Bilibili's own tracks are type 1, with ai_type 0 for speech recognition and 1 for
// machine translation (seen on an English talk whose only track was a translated "ai-zh").
const track = (lan, { url = `//aisubtitle.hdslb.com/${lan}.json`, translated = false } = {}) =>
  ({ lan, lan_doc: lan, subtitle_url: url, type: lan.startsWith("ai-") ? 1 : 0, ai_type: translated ? 1 : 0 });
const MT = { translated: true };
assert.equal(pickTrack([track("ai-zh"), track("zh-CN")]).lan, "zh-CN");
assert.equal(pickTrack([track("ai-en"), track("ai-zh")]).lan, "ai-zh");
assert.equal(pickTrack([track("zh-Hans", { url: "" }), track("ai-zh")]).lan, "ai-zh");
assert.equal(pickTrack([track("ai-en"), track("en-US")]), null);
assert.equal(pickTrack([track("ai-zh", MT)]), null);
assert.equal(pickTrack([track("en-US"), track("ai-zh", MT), track("zh-Hans")]).lan, "zh-Hans");
assert.equal(pickTrack(undefined), null);
assert.equal(pickTrack([track("ai-zh"), track("en-US"), track("ai-en")], "en").lan, "en-US");
assert.equal(pickTrack([track("ai-zh"), track("ai-en")], "en").lan, "ai-en");
assert.equal(pickTrack([track("ai-en", MT), track("ai-zh")], "en"), null);
assert.equal(pickTrack([track("ja"), track("ai-zh")], "ja").lan, "ja");
assert.equal(spokenLanguage([track("ai-zh"), track("zh-CN")]), "zh");
assert.equal(spokenLanguage([track("ai-zh", MT)]), "other");
assert.equal(spokenLanguage([track("ai-en"), track("zh-CN")]), "other");
assert.equal(spokenLanguage([track("zh-Hans"), track("en-US")]), null);
ok("an uploaded Chinese track before Bilibili's speech recognition; machine translations, tracks without a file and other languages are passed over; the tracks tell what language is spoken");

// ---- cues into paragraphs, and back to times --------------------------------------------------------------------
// Spoken Chinese, a phrase per cue, as subtitles come: no punctuation. Written for this test.
const SPEECH = ("今天我们来聊一聊家里做面包这件事 很多人觉得面包很难做 其实只要掌握几个要点 新手也能做得很好 第一个要点是面粉 高筋面粉的蛋白质含量高 "
  + "揉出来的面团更有筋道 第二个要点是发酵 温度太低酵母不活跃 温度太高又容易发过头 夏天放在室温就行 冬天可以放在烤箱里 旁边放一碗热水 "
  + "第三个要点是揉面 很多人揉到一半就放弃了 其实揉到能拉出薄膜才算好 这一步大概要二十分钟 手揉确实很累 有厨师机会轻松很多 "
  + "最后说说烤 烤箱一定要提前预热 不同烤箱的温度差别很大 第一次做的时候 最好守在旁边看着 颜色差不多了就盖一张锡纸 "
  + "好了 今天就讲到这里 大家有什么问题 可以在评论区告诉我 我们下期再见").split(" ");
const cuesOf = (phrases, { every = 2500, gapEvery = 6, gap = 2000, from = 0 } = {}) => {
  let t = from;
  return phrases.map((text, i) => { const c = { start: t, end: t + every - 300, text }; t += every + (i % gapEvery === gapEvery - 1 ? gap : 0); return c; });
};
const TALK = [...SPEECH, ...SPEECH, ...SPEECH], cues = cuesOf(TALK); // long enough for several chunks
{
  const paras = paragraphsFromCues([{ start: 0, end: 900, text: "[音乐]" }, ...cues, { start: 999999, end: 1000000, text: "♪♪" }]);
  assert.ok(paras.length >= 2, `${paras.length} paragraphs`);
  for (const p of paras.slice(0, -1)) assert.ok(p.text.length >= 80 && p.text.length <= 300, `paragraph of ${p.text.length}`);
  assert.equal(paras.map((p) => p.text).join(" "), TALK.join(" "));
  assert.equal(paras[0].start, cues[0].start);
  for (const p of paras) for (const [at, ms] of p.marks) assert.ok(cues.some((c) => c.start === ms && p.text.startsWith(c.text, at)), `mark ${at} ${ms}`);
  ok("cues join with spaces into paragraphs of 80 to 300 characters; music marks are dropped; every cue's start is kept");
  // Uploaded subtitles: punctuated, with lines wrapped inside a cue.
  const up = paragraphsFromCues([{ start: 0, end: 1, text: "那么，这座从不浪费任何东西的城市\n究竟是如何建成的？" }, { start: 2000, end: 3, text: "1467 年，日本开始了\n一系列内战，" },
    { start: 4000, end: 5, text: "持续了一百多年" }, { start: 6000, end: 7, text: "第二行是\nEnglish text" }]);
  assert.deepEqual(up.map((p) => p.text), ["那么，这座从不浪费任何东西的城市究竟是如何建成的？1467 年，日本开始了一系列内战，持续了一百多年 第二行是 English text"]);
  assert.deepEqual(up[0].marks, [[0, 0], [up[0].text.indexOf("1467"), 2000], [up[0].text.indexOf("持续"), 4000], [up[0].text.indexOf("第二行"), 6000]]);
  ok("punctuated subtitles read as written: a line wrapped between Chinese characters is joined, no space after Chinese punctuation");

  // The paragraphs as the panel chunks them: any offset in any chunk maps back to the cue spoken there. Each line of a
  // chunk is found in the whole speech in turn, independently of how timeAt walks them.
  const checkTimes = (paragraphs, chunks, phrases, list) => {
    const speech = phrases.join(" ");
    const starts = []; let pos = 0;
    for (const ph of phrases) { starts.push(pos); pos += ph.length + 1; }
    let cursor = 0, probes = 0;
    for (const [i, chunk] of chunks.entries()) {
      let lineStart = 0;
      for (const line of chunk.split("\n")) {
        const at = speech.indexOf(line, cursor);
        assert.ok(at === cursor || at === cursor + 1, `line found in order (${at} vs ${cursor})`);
        for (let off = 0; off < line.length; off += 3) {
          if (line[off] === " ") continue;
          let k = starts.length - 1; while (starts[k] > at + off) k--;
          assert.equal(timeAt(paragraphs, chunks, i, lineStart + off), list[k].start, `chunk ${i} offset ${lineStart + off}`);
          probes++;
        }
        cursor = at + line.length; lineStart += line.length + 1;
      }
    }
    assert.equal(cursor, speech.length);
    return probes;
  };
  for (const target of [400, 800, 1600]) assert.ok(checkTimes(paras, makeChunks(paras.map((p) => p.text), target), TALK, cues) > 200);
  // A paragraph longer than a chunk's cap is cut into pieces on several lines (one long cue, or a paragraph built
  // without a cap); times still follow.
  const LONG_SPEECH = Array.from({ length: 12 }, () => SPEECH).flat(), longCues = cuesOf(LONG_SPEECH);
  const long = paragraphsFromCues(longCues, { minChars: 3000, maxChars: 1e6 });
  assert.ok(long.length >= 2 && long[0].text.length > 3000, "paragraphs far over the cap");
  const longChunks = makeChunks(long.map((p) => p.text), 400);
  assert.ok(longChunks.length > 5, "the long paragraphs are cut into pieces");
  assert.ok(checkTimes(long, longChunks, LONG_SPEECH, longCues) > 1000);
  assert.equal(timeAt(paras, makeChunks(paras.map((p) => p.text), 400), 99, 0), null);
  ok("an offset in any chunk maps to the time of the cue spoken there, also across a paragraph cut into pieces");
}
assert.equal(clock(65_400), "1:05");
assert.equal(clock(3_725_000), "1:02:05");
assert.equal(clock(-5), "0:00");
ok("times read as m:ss or h:mm:ss");

// ---- the reader, with Bilibili's answers given ----------------------------------------------------------------
// Answers as Bilibili gives them (shapes from December 2026), per video: tracks per part, a title, parts.
const NAV = (login) => ({ code: login ? 0 : -101, message: login ? "0" : "账号未登录", data: { isLogin: login, wbi_img: { img_url: IMG, sub_url: SUB } } });
const LONG = Array.from({ length: 80 }, () => SPEECH).flat(); // over 20000 characters
const VIDEOS = {
  BV1aa411c7Ai: { aid: 1001, title: "在家做面包", parts: [{ tracks: [["ai-zh", "中文（自动生成）", cues]] }] },
  BV1bb411c7Up: { aid: 1002, title: "上传了字幕", parts: [{ tracks: [["ai-zh", "中文（自动生成）", cuesOf(["这不应该被读到"])], ["zh-CN", "中文（中国）", cues]] }] },
  BV1cc411c7Tr: { aid: 1003, title: "只有上传的字幕", parts: [{ tracks: [["zh-Hans", "中文（简体）", cues]] }] },
  BV1dd411c7No: { aid: 1004, title: "没有字幕", parts: [{ tracks: [] }] },
  BV1ee411c7Fo: { aid: 1005, title: "英文视频", parts: [{ tracks: [["ai-en", "English (auto)", cues], ["en-US", "English", cues]] }] },
  BV1hh411c7Mt: { aid: 1008, title: "机器翻译", parts: [{ tracks: [["ai-zh", "中文", cues, 1]] }] },
  BV1jj411c7Tl: { aid: 1009, title: "英文演讲中英字幕", parts: [{ tracks: [["zh-Hans", "中文（简体）", cues], ["en-US", "English(US)", cues], ["ai-zh", "中文", cuesOf(["机器翻译不应该被读到"]), 1]] }] },
  BV1ff411c7Mp: { aid: 1006, title: "两集", parts: [{ part: "上集", tracks: [["ai-zh", "中文（自动生成）", cuesOf(["上集的内容不应该被读到"])]] }, { part: "下集", tracks: [["ai-zh", "中文（自动生成）", cues]] }] },
  BV1gg411c7Lg: { aid: 1007, title: "很长的讲座", parts: [{ tracks: [["ai-zh", "中文（自动生成）", cuesOf(LONG)]] }] },
};
const cidOf = (aid, p) => aid * 10 + p;
const subUrl = (bvid, p, lan) => `//aisubtitle.hdslb.com/bfs/ai_subtitle/prod/${bvid}-${p}-${lan}?auth_key=1-0-0-abc`;
// Answers one API request the way Bilibili would; `seen` records the signed player requests.
function bilibili(url, { login, seen = [] }) {
  const u = new URL(url);
  if (u.pathname === "/x/web-interface/nav") return NAV(login);
  if (u.pathname === "/x/web-interface/view") {
    const bvid = u.searchParams.get("bvid") ?? Object.keys(VIDEOS).find((k) => String(VIDEOS[k].aid) === u.searchParams.get("aid"));
    const v = VIDEOS[bvid];
    if (!v) return { code: -404, message: "啥都木有" };
    const pages = v.parts.map((x, i) => ({ cid: cidOf(v.aid, i + 1), page: i + 1, part: x.part ?? v.title, duration: 300 }));
    return { code: 0, data: { aid: v.aid, bvid, cid: pages[0].cid, title: v.title, duration: 300 * pages.length, pages } };
  }
  if (u.pathname === "/x/player/wbi/v2") {
    const query = u.search.slice(1).replace(/&w_rid=[0-9a-f]+$/, "");
    const wts = Number(u.searchParams.get("wts"));
    const params = Object.fromEntries([...u.searchParams].filter(([k]) => k !== "w_rid" && k !== "wts"));
    seen.push({ aid: Number(params.aid), cid: Number(params.cid), signed: wbiQuery(params, IMG, SUB, wts) === `${query}&w_rid=${u.searchParams.get("w_rid")}` });
    const bvid = Object.keys(VIDEOS).find((k) => VIDEOS[k].aid === Number(params.aid)), v = VIDEOS[bvid];
    const p = Number(params.cid) - v.aid * 10, tracks = login ? v.parts[p - 1].tracks : [];
    return { code: 0, data: { aid: v.aid, cid: Number(params.cid), need_login_subtitle: !login,
      subtitle: { subtitles: tracks.map(([lan, doc, , aiType = 0]) => ({ lan, lan_doc: doc, subtitle_url: subUrl(bvid, p, lan), type: lan.startsWith("ai-") ? 1 : 0, ai_type: aiType })) } } };
  }
  if (u.hostname === "aisubtitle.hdslb.com") {
    const [, bvid, p, lan] = /prod\/(BV\w+)-(\d+)-([\w-]+)$/.exec(u.pathname);
    const [, , list] = VIDEOS[bvid].parts[Number(p) - 1].tracks.find(([l]) => l === lan);
    return { body: list.map((c) => ({ from: c.start / 1000, to: c.end / 1000, content: c.text })) };
  }
  throw new Error(`unexpected request ${url}`);
}
{
  const read = (href, login = true) => readBilibiliSubtitles(href, async (url) => bilibili(url.startsWith("//") ? `https:${url}` : url, { login }));
  let r = await read("https://www.bilibili.com/video/BV1aa411c7Ai/");
  assert.equal(r.status, "ok"); assert.equal(r.lan, "ai-zh"); assert.equal(r.ai, true); assert.equal(r.part, null);
  assert.deepEqual(r.cues, cues);
  r = await read("https://www.bilibili.com/video/av1002");
  assert.equal(r.lan, "zh-CN"); assert.equal(r.ai, false); assert.deepEqual(r.tracks, ["ai-zh", "zh-CN"]);
  r = await read("https://www.bilibili.com/video/BV1ff411c7Mp/?p=2");
  assert.deepEqual(r.part, { p: 2, title: "下集" }); assert.equal(r.cid, 10062); assert.deepEqual(r.cues, cues);
  r = await read("https://www.bilibili.com/video/BV1aa411c7Ai/", false);
  assert.equal(r.status, "login"); assert.equal(r.loggedIn, false);
  assert.equal((await read("https://www.bilibili.com/video/BV1dd411c7No/")).status, "none");
  r = await read("https://www.bilibili.com/video/BV1ee411c7Fo/");
  assert.equal(r.status, "foreign"); assert.match(subtitleProblem(r), /「English \(auto\)」「English」字幕/);
  r = await read("https://www.bilibili.com/video/BV1hh411c7Mt/");
  assert.equal(r.status, "translated"); assert.match(subtitleProblem(r), /B站用 AI 翻译/);
  r = await read("https://www.bilibili.com/video/BV1jj411c7Tl/");
  assert.equal(r.status, "ok"); assert.equal(r.lan, "zh-Hans"); assert.equal(r.spoken, "other");
  r = await read("https://www.bilibili.com/video/BV1zz411c7Zz/");
  assert.equal(r.status, "error"); assert.equal(subtitleProblem(r), "读取 B站字幕失败:啥都木有");
  r = await readBilibiliSubtitles("https://www.bilibili.com/video/BV1aa411c7Ai/", async () => { throw new Error("HTTP 412"); });
  assert.equal(subtitleProblem(r), "读取 B站字幕失败:HTTP 412");
  ok("the reader: AI and uploaded tracks, av addresses, the part asked for, logged out, no subtitles, machine translations, other languages, errors");
  // Reading many videos (the cover badges): the signing keys are asked for once, and a refusal carries its code.
  const asked = [], shared = {};
  const counting = async (url) => { asked.push(new URL(url.startsWith("//") ? `https:${url}` : url).pathname); return bilibili(url.startsWith("//") ? `https:${url}` : url, { login: true }); };
  for (const bvid of ["BV1aa411c7Ai", "BV1bb411c7Up", "BV1aa411c7Ai"]) assert.equal((await readBilibiliSubtitles(`https://www.bilibili.com/video/${bvid}/`, counting, shared)).status, "ok");
  assert.equal(asked.filter((x) => x === "/x/web-interface/nav").length, 1);
  assert.equal(asked.filter((x) => x === "/x/web-interface/view").length, 3);
  r = await readBilibiliSubtitles("https://www.bilibili.com/video/BV1aa411c7Ai/", async () => ({ code: -412, message: "请求被拦截" }), {});
  assert.deepEqual([r.status, r.code, r.message], ["error", -412, "请求被拦截"]);
  r = await readBilibiliSubtitles("https://www.bilibili.com/video/BV1aa411c7Ai/", async () => { throw Object.assign(new Error("HTTP 412"), { httpStatus: 412 }); }, {});
  assert.deepEqual([r.status, r.code], ["error", 412]);
  ok("read after read, the signing keys are asked for once in ten minutes; a refusal by Bilibili carries its code");
  // The two steps on their own: the list of tracks, then one track's cues.
  const fetching = async (url) => bilibili(url.startsWith("//") ? `https:${url}` : url, { login: true });
  const list = await readSubtitleList("https://www.bilibili.com/video/av1002", fetching);
  assert.equal(list.status, "list"); assert.deepEqual(list.tracks, ["ai-zh", "zh-CN"]); assert.equal(list.needLogin, false);
  assert.deepEqual(list.subtitles.map((t) => t.lan), ["ai-zh", "zh-CN"]); assert.equal(list.loggedIn, true);
  assert.deepEqual(await readTrack(pickTrack(list.subtitles), fetching), (await readBilibiliSubtitles("https://www.bilibili.com/video/av1002", fetching)).cues);
  assert.equal((await readSubtitleList("https://www.bilibili.com/video/BV1aa411c7Ai/", async (url) => bilibili(url, { login: false }))).needLogin, true);
  assert.deepEqual(await readSubtitleList("https://www.bilibili.com/", fetching), { status: "error", message: "这不是 B站的视频页面" });
  await assert.rejects(readSubtitleList("https://www.bilibili.com/video/BV1aa411c7Ai/", async () => { throw new Error("HTTP 412"); }), /HTTP 412/);
  ok("the subtitle list and a track's cues can be read on their own; a track can be picked in another language");
}

// ---- the side panel on a video page ----------------------------------------------------------------------------
const DESC = "这期视频的简介写在这里。我们聊了在家做面包的几个要点，包括面粉的选择、发酵的温度、揉面的时间和烤箱的预热。".repeat(5);
const page = (title) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}_哔哩哔哩_bilibili</title></head><body>
<h1 class="video-title">${title}</h1><video width="320" height="180"></video><div class="desc"><p id="desc">${DESC}</p></div>
<script>window.player = { seek(s) { window.__sought = s; } };</script></body></html>`;

const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox"] });
try {
  const id = await browser.installExtension(new URL("../dist", import.meta.url).pathname);
  const extension = (await browser.extensions()).get(id);
  const welcome = await browser.waitForTarget((t) => t.url().endsWith("welcome.html"));
  await (await welcome.asPage()).close();
  const tab = await browser.newPage();
  const state = { login: true, seen: [], subtitleCredentials: [] };
  await tab.setRequestInterception(true);
  tab.on("request", (req) => {
    const url = req.url(), u = new URL(url);
    const json = (body, origin) => req.respond({ status: 200, contentType: "application/json",
      headers: origin ? { "access-control-allow-origin": origin, "access-control-allow-credentials": "true" } : { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
    if (u.hostname === "www.bilibili.com" && bilibiliVideo(url)) {
      const v = VIDEOS[bilibiliVideo(url).bvid];
      return req.respond({ status: 200, contentType: "text/html; charset=utf-8", body: page(v?.title ?? "视频不见了") });
    }
    if (u.hostname === "api.bilibili.com") return json(bilibili(url, state), "https://www.bilibili.com");
    if (u.hostname === "aisubtitle.hdslb.com") return json(bilibili(url, state));
    return req.respond({ status: 404, body: "" });
  });
  let panel = null;
  const detect = async (url, prepare = null) => {
    await tab.goto(url, { waitUntil: "load" });
    if (prepare) await tab.evaluate(prepare);
    await tab.bringToFront();
    await extension.triggerAction(tab);
    panel ??= await (await browser.waitForTarget((t) => t.url().endsWith("sidepanel.html"))).asPage();
    await panel.waitForSelector("#btn-page:not([disabled])");
    await panel.evaluate(() => { document.body.dataset.state = ""; });
    await panel.click("#btn-page");
    await panel.waitForFunction(() => ["done", "error"].includes(document.body.dataset.state), { timeout: 60000 });
    return panel.evaluate(() => ({ state: document.body.dataset.state, status: document.getElementById("status").textContent, input: window.__zhAiDetect.lastInput }));
  };
  const MODEL_NEEDED = "请先下载检测模型(见上方)。";
  const textOf = (list) => paragraphsFromCues(list).map((p) => p.text);

  let out = await detect("https://www.bilibili.com/video/BV1aa411c7Ai/?spm_id_from=333.1007");
  assert.equal(out.status, MODEL_NEEDED);
  assert.equal(out.input.source, "subtitles");
  assert.equal(out.input.locatable, true);
  assert.equal(out.input.title, "在家做面包");
  assert.deepEqual(out.input.paragraphs, textOf(cues));
  assert.deepEqual(out.input.video.paragraphs, JSON.parse(JSON.stringify(paragraphsFromCues(cues))));
  assert.ok(out.input.notes.some((n) => n.includes("AI 字幕")));
  assert.ok(out.input.notes.includes("字幕没有标点,结果按段给出。"));
  assert.equal(out.input.video.unit, "段");
  assert.deepEqual(state.seen.at(-1), { aid: 1001, cid: 10011, signed: true });
  ok("a video page is read from its AI subtitles through the signed player API, paragraphs and times ready to score");

  // The helper the panel put in the page moves the video, and refuses once the tab shows something else.
  assert.equal(await tab.evaluate(() => window.__zhBili.seek(42, { bvid: "BV1aa411c7Ai", aid: 1001, p: 1 })), true);
  assert.equal(await tab.evaluate(() => window.__sought), 42);
  assert.equal(await tab.evaluate(() => window.__zhBili.seek(5, { bvid: "BV1bb411c7Up", aid: 1002, p: 1 })), "moved");
  assert.equal(await tab.evaluate(() => window.__zhBili.seek(5, { bvid: "BV1aa411c7Ai", aid: 1001, p: 2 })), "moved");
  assert.equal(await tab.evaluate(() => { delete window.player; return window.__zhBili.seek(7, { bvid: "BV1aa411c7Ai", aid: 1001, p: 1 }); }), true);
  ok("seeking goes through the page's player, or the video element without one, and not when the tab moved on");

  out = await detect("https://www.bilibili.com/video/BV1bb411c7Up/");
  assert.deepEqual(out.input.paragraphs, textOf(cues));
  assert.ok(out.input.notes.some((n) => n.includes("UP 主上传")));
  assert.ok(!out.input.notes.some((n) => n.includes("翻译")));
  out = await detect("https://www.bilibili.com/video/BV1cc411c7Tr/");
  assert.ok(out.input.notes.some((n) => n.startsWith("如果视频里说的不是中文")));
  out = await detect("https://www.bilibili.com/video/BV1jj411c7Tl/");
  assert.deepEqual(out.input.paragraphs, textOf(cues));
  assert.ok(out.input.notes.some((n) => n.startsWith("B站识别出视频里说的不是中文")));
  out = await detect("https://www.bilibili.com/video/BV1hh411c7Mt/");
  assert.equal(out.state, "done");
  assert.match(out.status, /^这个视频说的不是中文,它的中文字幕是 B站用 AI 翻译的/);
  ok("an uploaded Chinese track is read before the AI one, with a note when it may be or is a translation; Bilibili's machine translation is not scored");

  out = await detect("https://www.bilibili.com/video/BV1ff411c7Mp/?p=2");
  assert.equal(out.input.title, "两集 · P2 下集");
  assert.deepEqual(out.input.paragraphs, textOf(cues));
  assert.deepEqual(state.seen.at(-1), { aid: 1006, cid: 10062, signed: true });
  ok("the part in the address is the part read");

  out = await detect("https://www.bilibili.com/video/BV1gg411c7Lg/");
  const n = out.input.paragraphs.join("").length;
  assert.ok(n <= 20000 && n > 18000, `${n} characters`);
  assert.ok(out.input.notes.some((x) => /^字幕很长,只检测了前 \d+:\d\d(:\d\d)?/.test(x)), out.input.notes.join(" | "));
  ok("a long video is read up to about 20000 characters, with a note saying how far");

  out = await detect("https://www.bilibili.com/video/BV1dd411c7No/");
  assert.equal(out.state, "done");
  assert.equal(out.status, "这个视频没有字幕:既没有 UP 主上传的字幕,也没有 B站 AI 字幕,无法检测。");
  out = await detect("https://www.bilibili.com/video/BV1ee411c7Fo/");
  assert.equal(out.state, "error");
  assert.equal(out.status, "这个视频只有「English (auto)」「English」字幕。人乎目前只检测中文。");
  out = await detect("https://www.bilibili.com/video/BV1zz411c7Zz/");
  assert.equal(out.status, "读取 B站字幕失败:啥都木有");
  state.login = false;
  out = await detect("https://www.bilibili.com/video/BV1aa411c7Ai/");
  assert.equal(out.state, "error");
  assert.equal(out.status, "B站只向已登录的用户提供字幕。请在这个标签页登录 B站,然后再点「检测当前页面」。");
  state.login = true;
  ok("no subtitles, other languages only, a missing video and a logged-out reader each get their own message");

  // Selected text on a video page is scored as selected, not the subtitles.
  const before = state.seen.length;
  out = await detect("https://www.bilibili.com/video/BV1aa411c7Ai/", () => {
    const r = document.createRange(); r.selectNodeContents(document.getElementById("desc")); getSelection().removeAllRanges(); getSelection().addRange(r);
  });
  assert.equal(out.status, MODEL_NEEDED);
  assert.equal(out.input.source, "selection");
  assert.equal(out.input.paragraphs.join(""), DESC);
  assert.equal(state.seen.length, before);
  ok("text selected on a video page is scored instead of the subtitles");
} finally {
  await browser.close();
}
console.log(`\n${passed} passed`);
