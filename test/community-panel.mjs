// The statistics parts of the side panel in a real Chrome, for the kinds of build: without a collector (nothing is
// shown, nothing is kept) and the store build (the counts are on and said to be, post records need their own yes).
// Then the whole way once: a fixture page of a review, the real content script and model host with a stand-in
// model, and the record that ends up waiting in the queue. Nothing is sent: the first batch is a day away and the
// collector id is made up.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";

const temp = mkdtempSync(join(tmpdir(), "zh-stats-"));
const build = (name, env) => {
  const out = join(temp, name);
  execFileSync("node", ["build.mjs"], { env: { ...process.env, OUT_DIR: out, PULSE_DEPLOYMENT: "AKfycb" + "t".repeat(40), ...env }, stdio: "ignore" });
  return out;
};
const shots = process.env.SHOTS;
const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
async function open(dir, run) {
  const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox"] });
  try {
    const id = await browser.installExtension(dir);
    const welcome = await (await browser.waitForTarget(t => t.url() === `chrome-extension://${id}/welcome.html`)).asPage();
    const note = await welcome.$eval("#stats-note", e => e.hidden ? null : e.textContent);
    await welcome.close();
    const panel = await browser.newPage(), errors = [];
    panel.on("pageerror", e => errors.push(e.message));
    await panel.setViewport({ width: 360, height: 760 });
    await panel.goto(`chrome-extension://${id}/sidepanel.html`);
    await panel.waitForFunction(() => document.querySelector("#btn-page"));
    await new Promise(r => setTimeout(r, 600));
    await run(panel, note, browser);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
const visible = (panel, sel) => panel.$eval(sel, e => !!(e.offsetWidth || e.offsetHeight)).catch(() => false);
const text = (panel, sel) => panel.$eval(sel, e => e.textContent);
const store = (panel, key) => panel.evaluate(k => localStorage.getItem(k), key);
const stored = (panel) => Promise.all(["share-cloud-v4", "share-posts-v1", "stats-notice-v1", "outbox-cloud-v4"].map(k => store(panel, k)));
const queue = async (panel) => JSON.parse(await store(panel, "outbox-cloud-v4"));
const put = (panel, q) => panel.evaluate((q) => { localStorage.setItem("outbox-cloud-v4", JSON.stringify(q)); dispatchEvent(new StorageEvent("storage", { key: "outbox-cloud-v4" })); }, q);
const fits = (panel) => panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const shot = async (panel, name) => { if (shots) await panel.screenshot({ path: join(shots, name), fullPage: true }); };
try {
  // 1. No collector in the build: no card, no question, no settings section, no note on the welcome page, and
  // nothing kept, whatever the storage of an earlier build says.
  await open(new URL("../dist/", import.meta.url).pathname, async (panel, note) => {
    assert.equal(note, null);
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask")], [false, false]);
    await panel.click("#btn-settings");
    assert.equal(await visible(panel, "#community"), false);
    await panel.evaluate(() => { for (const k of ["share-cloud-v4", "share-counts-v3", "share-posts-v1"]) localStorage.setItem(k, "1"); });
    await panel.reload();
    await panel.waitForFunction(() => document.querySelector("#btn-page"));
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask"), await store(panel, "outbox-cloud-v4"), await store(panel, "outbox-v3")], [false, false, null, null]);
  });
  console.log("ok - a build without a collector shows nothing about statistics and does nothing");

  // 2. The store build.
  const info = dir => JSON.parse(readFileSync(join(dir, "build-info.json"), "utf8"));
  const release = build("store", {});
  assert.deepEqual(info(release), { channel: "release", statistics: true, quickFirstBatch: false });
  const manifest = JSON.parse(readFileSync(join(release, "manifest.json"), "utf8"));
  assert.ok(!manifest.host_permissions.some(h => h.includes("google")), "the collector needs no host permission");
  assert.ok(manifest.permissions.includes("alarms") && !manifest.version_name && manifest.name === "__MSG_extensionName__");
  // The switch of the retired experiment builds nothing any more; the quick first batch is still a test build.
  const quick = build("quick", { PULSE_QUICK: "1", PULSE_DETAIL: "1" });
  assert.deepEqual(info(quick), { channel: "test", statistics: true, quickFirstBatch: true });
  const qm = JSON.parse(readFileSync(join(quick, "manifest.json"), "utf8"));
  assert.deepEqual([qm.name, qm.version_name], ["人乎 · 测试版", `${version} test (quick first batch)`]);
  assert.throws(() => build("bad", { PULSE_QUICK: "1", PULSE_DEPLOYMENT: "" }), "a quick first batch needs a collector");
  for (const file of ["offscreen.js", "sidepanel.js", "sidepanel.html"]) assert.equal(/PULSE_DETAIL|share-samples|同帖对照/.test(readFileSync(join(quick, file), "utf8")), false, file);

  // 2a. Nobody chose anything: the counts are on, and the panel says so once, with a way out right there. The
  // question about posts is asked below it and is a separate matter. "知道了", then "不用".
  await open(release, async (panel, note) => {
    assert.match(note, /^匿名使用统计默认开启/); assert.match(note, /可以关闭。检测过的帖子信息默认不分享/);
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask")], [true, true]);
    const [main, card, ask] = await panel.evaluate(() => ["#btn-page", "#stats-note", "#posts-ask"].map(s => document.querySelector(s).getBoundingClientRect().top));
    assert.ok(main < 260 && main < card && card < ask, `the main button stays on top (${main}, ${card}, ${ask})`);
    assert.deepEqual(await stored(panel), [null, null, null, null], "nothing is written by looking");
    assert.equal(await panel.$eval("#stats-note h2", e => e.textContent), "匿名使用统计已开启");
    assert.match(await text(panel, "#stats-note p"), /^每天最多一次，人乎会把检测次数（其中主动检测几次）、字数、活跃天数和分数分布发给统计服务.*每批带一个随机批次号和这个安装的随机编号.*不含正文、网址、帖子和账号。开始计数后至少过一天才发第一批。点“关闭”就不再发送，并删除本机待发的数字和随机编号/);
    assert.deepEqual(await panel.$$eval("#stats-note button", els => els.map(e => e.textContent)), ["知道了", "关闭"]);
    assert.equal(await panel.$eval("#posts-ask h2", e => e.textContent), "再多分享一点：检测过的帖子？");
    assert.match(await text(panel, "#posts-ask p"), /^基础统计已经开启，这一项是额外的，默认不分享。同意后，.*不含正文，不含你的账号，无痕窗口里的不记。这等于让人乎知道你的浏览器里出现过哪些帖子，介意就选“不用”。/);
    assert.deepEqual(await panel.$$eval("#posts-ask button", els => els.map(e => [e.textContent, e.className])), [["分享帖子信息", ""], ["不用", ""]], "neither answer is the highlighted one");
    assert.deepEqual(await panel.$$eval("#share-what, #posts-what", els => els.map(e => /privacy\/#stats$/.test(e.href))), [true, true]);
    await shot(panel, "panel-cards.png");
    // 320 px wide, and in the dark: nothing runs off the side.
    await panel.setViewport({ width: 320, height: 760 });
    assert.equal(await fits(panel), true, "the cards fit 320 px");
    await panel.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
    await shot(panel, "panel-cards-320-dark.png");
    await panel.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
    await panel.setViewport({ width: 360, height: 760 });
    // The settings say the same: the first switch on, the second off and free to use.
    await panel.click("#btn-settings");
    assert.deepEqual(await panel.$$eval("#share-counts, #share-posts", els => els.map(e => [e.checked, e.disabled])), [[true, false], [false, false]]);
    assert.match(await text(panel, "#community"), /分享基础统计默认开启。.*分享检测过的帖子信息默认关闭，需先开启基础统计。/s);
    assert.deepEqual([await visible(panel, "#share-progress"), await visible(panel, "#posts-progress")], [true, false]);
    assert.match(await text(panel, "#share-progress"), /还没有发送过。待发 0 次，满 5 次后发送。/);
    await panel.click("#btn-back");
    // By keyboard: from the link in the card, Tab reaches "知道了", and Enter presses it.
    await panel.focus("#share-what");
    await panel.keyboard.press("Tab");
    assert.equal(await panel.evaluate(() => document.activeElement.id), "note-ok");
    await panel.keyboard.press("Enter");
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask"), ...await stored(panel)], [false, true, null, null, "1", null], "read and kept on: the choice itself stays open, the question stays");
    await panel.focus("#posts-yes");
    await panel.keyboard.press("Tab");
    assert.equal(await panel.evaluate(() => document.activeElement.id), "posts-no");
    await panel.keyboard.press("Enter");
    assert.deepEqual([await visible(panel, "#posts-ask"), ...await stored(panel)], [false, null, "0", "1", null]);
    // In the settings: post records on, then the counts off, which takes post records and everything waiting with it.
    await panel.click("#btn-settings");
    await panel.click("#share-posts");
    assert.deepEqual([await store(panel, "share-posts-v1"), await visible(panel, "#posts-progress"), await text(panel, "#posts-progress")], ["1", true, "待发 0 条。在检测足迹里能逐条查看和删除。"]);
    await shot(panel, "panel-settings.png");
    await panel.click("#share-counts");
    assert.deepEqual(await stored(panel), ["0", "0", "1", null]);
    assert.deepEqual(await panel.$$eval("#share-counts, #share-posts", els => els.map(e => [e.checked, e.disabled])), [[false, false], [false, true]], "post records cannot be on without the counts");
    assert.deepEqual([await visible(panel, "#share-progress"), await visible(panel, "#posts-progress")], [false, false]);
    // Keyboard: the settings open with focus on the back button, and Escape leaves them.
    // An off switch is visible on its own: 3.4:1 against the page (the colour settles after a short transition).
    await panel.waitForFunction(() => getComputedStyle(document.querySelector("#share-counts")).backgroundColor === "rgb(134, 140, 149)", { timeout: 3000 });
    await panel.keyboard.press("Escape");
    assert.deepEqual([await visible(panel, "#settings"), await visible(panel, "#main"), await panel.evaluate(() => document.activeElement.id)], [false, true, "btn-settings"]);
    await panel.click("#btn-settings");
    assert.equal(await panel.evaluate(() => document.activeElement.id), "btn-back");
    await panel.reload();
    await panel.waitForFunction(() => document.querySelector("#btn-page"));
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask")], [false, false], "neither is shown again");
    await panel.click("#activity");
    assert.deepEqual([await text(panel, "#shared-state"), await visible(panel, "#waiting")], ["没有分享任何统计，以上数字只在这台设备上。", false]);
  });
  console.log("ok - store build: counts on and said so once, the posts question separate and unhighlighted, off deletes, keyboard, 320 px, no Google host permission");

  // 2b. "关闭" on the card. Later the counts are switched on in the settings and post records are agreed to; then
  // the list of what is waiting.
  await open(release, async (panel) => {
    await panel.click("#note-off");
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask"), ...await stored(panel)], [false, false, "0", null, "1", null]);
    await panel.click("#btn-settings");
    assert.deepEqual(await panel.$$eval("#share-counts, #share-posts", els => els.map(e => [e.checked, e.disabled])), [[false, false], [false, true]]);
    // The yes given to the comparison experiment of an earlier build is not a yes to post records.
    await panel.evaluate(() => { localStorage.setItem("post-comparison-v1", "1"); dispatchEvent(new StorageEvent("storage", {})); });
    await panel.click("#share-counts");
    assert.deepEqual([await store(panel, "share-cloud-v4"), await panel.$eval("#share-posts", e => [e.checked, e.disabled])], ["1", [false, false]]);
    await panel.click("#btn-back");
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask")], [false, true], "the counts were chosen, so only the question about posts is left");
    await panel.click("#posts-yes");
    assert.deepEqual([await visible(panel, "#posts-ask"), await store(panel, "share-posts-v1")], [false, "1"]);

    // A queue as the outbox leaves it: one record in a batch that is waiting for its confirmation, 26 not sent yet.
    const day = Math.floor(Date.now() / 86400000), made = { v: version, model: "laya-test-023", th: [0.5, 0.4, 0.8] }, uuid = (n) => `0f8fad5b-d9cb-469f-a165-7086772895${n}`;
    const zhihu = { p: "zhihu", t: "answer", id: "111", title: "社区图书馆怎么改进？", author: { id: "reader-notes", name: "读者小记" }, at: 1714979289, n: { like: 12000, comment: 0 }, approx: ["like"],
      x: { question: "987654321", truncated: true }, s: 72, c: 2400, total: 9000, sents: 40, scope: "head", where: "list", act: "expanded", fp: "ab".repeat(12), day };
    const bili = { p: "bili", t: "video", id: "BV1xx411c7mD", s: 3, c: 600, scope: "full", where: "page", fp: "cd".repeat(12), day, b: 1 };
    const douban = { p: "douban", t: "movie", id: "9001", title: "一部慢电影", n: { like: 1203 }, x: { stars: 4 }, s: 50, c: 1320, scope: "full", where: "list", act: "folded", fp: "ef".repeat(12), day };
    const more = Array.from({ length: 24 }, (_, i) => ({ p: "zhihu", t: "article", id: String(500 + i), s: i, c: 300, scope: "full", where: "page", fp: "01".repeat(12), day }));
    const waiting = { next: Date.now() + 3600000, frozen: Date.now() - 60000, confirmed: Date.now() - 86400000, received: 12, receivedPosts: 3, attempt: 1, install: uuid(10),
      batch: { schema: 6, id: uuid(11), install: uuid(10), detections: 6, manual: 0, activeDays: 1, chars: 1800, scores: Array(101).fill(0), builds: [made], posts: [douban] },
      pending: { detections: 30, manual: 0, chars: 9000, activeDays: 1, scores: Array(101).fill(0), builds: [made, { ...made, v: "0.23.1" }], posts: [zhihu, bili, ...more] } };
    await put(panel, waiting);
    await panel.click("#activity");
    assert.deepEqual([await visible(panel, "#waiting"), await text(panel, "#waiting h2"), await visible(panel, "#waiting-clear")], [true, "待发送的帖子信息 27 条", true]);
    const heads = () => panel.$$eval("#waiting-list .post > summary", els => els.map(e => [...e.children].map(c => c.textContent)));
    assert.deepEqual((await heads()).slice(0, 3), [["豆瓣 · 影评 · 50%", "一部慢电影", "已发出，等待确认"], ["知乎 · 回答 · 72%", "社区图书馆怎么改进？"], ["B 站 · 视频 · 3%", "标题未读到"]]);
    assert.deepEqual([(await heads()).length, await panel.$$eval("#waiting-list .post", els => els.filter(e => e.open).length), await text(panel, "#waiting-list > button")], [20, 0, "再显示 7 条（还有 7 条）"]);
    // Everything a record holds, field by field; what was not read is said to be absent, not left out.
    const rows = (n) => panel.$eval(`#waiting-list .post:nth-of-type(${n}) dl`, dl => { const out = []; for (const dt of dl.querySelectorAll("dt")) out.push([dt.textContent, dt.nextElementSibling.textContent]); return out; });
    const when = (s) => panel.evaluate((s) => new Date(s * 1000).toLocaleString("zh-CN", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }), s);
    const date = new Date(day * 86400000).toISOString().slice(0, 10);
    assert.deepEqual(await rows(2), [["平台", "知乎"], ["类型", "回答"], ["帖子编号", "111"], ["标题", "社区图书馆怎么改进？"], ["作者昵称", "读者小记"], ["作者主页编号", "reader-notes"], ["发布时间", await when(1714979289)],
      ["赞同", "约 12000"], ["评论", "0"], ["收藏", "未读到"], ["喜欢", "未读到"], ["所属问题", "987654321"], ["试读截断", "是"], ["编辑时间", "未读到"], ["作者关注者", "未读到"],
      ["检测分数", "72%"], ["检测的字数", "2400"], ["全文字数", "9000"], ["句子数", "40"], ["检测范围", "开头部分"], ["读取位置", "列表里的卡片"], ["你的操作", "展开过"], ["正文指纹", "ab".repeat(12)],
      ["检测日期（UTC）", date], ["版本和模型", `${version} · laya-test-023 · 阈值 0.5 / 0.4 / 0.8`]]);
    assert.deepEqual(await rows(3), [["平台", "B 站"], ["类型", "视频"], ["帖子编号", "BV1xx411c7mD"], ["标题", "未读到"], ["作者昵称", "未读到"], ["作者主页编号", "未读到"], ["发布时间", "未读到"],
      ["点赞", "未读到"], ["评论", "未读到"], ["收藏", "未读到"], ["分享", "未读到"], ["播放", "未读到"], ["弹幕", "未读到"], ["投币", "未读到"], ["时长（秒）", "未读到"], ["分区", "未读到"], ["字幕来源", "未读到"],
      ["检测分数", "3%"], ["检测的字数", "600"], ["全文字数", "未发送（只在检测了开头部分时才有）"], ["句子数", "未发送"], ["检测范围", "全文"], ["读取位置", "帖子自己的页面"], ["你的操作", "没有记录"], ["正文指纹", "cd".repeat(12)],
      ["检测日期（UTC）", date], ["版本和模型", "0.23.1 · laya-test-023 · 阈值 0.5 / 0.4 / 0.8"]]);
    assert.deepEqual((await rows(1)).filter(([k]) => ["有用", "没用", "回应", "评分（星）", "所属作品", "你的操作"].includes(k)), [["有用", "1203"], ["回应", "未读到"], ["没用", "未读到"], ["评分（星）", "4"], ["所属作品", "未读到"], ["你的操作", "折叠着检测，没有展开"]]);
    // Opened by keyboard; a redraw (the queue is written all the time) keeps what the reader opened.
    await panel.focus("#waiting-list .post:nth-of-type(2) > summary");
    await panel.keyboard.press("Enter");
    await panel.evaluate(() => dispatchEvent(new StorageEvent("storage", { key: "outbox-cloud-v4" })));
    await put(panel, { ...waiting, pending: { ...waiting.pending, detections: 31 } });
    assert.deepEqual(await panel.$$eval("#waiting-list .post", els => els.map((e, i) => e.open && i).filter(Boolean)), [1]);
    assert.equal(await visible(panel, "#waiting-list .post:nth-of-type(2) dl"), true);
    await panel.setViewport({ width: 320, height: 760 });
    assert.equal(await fits(panel), true, "the list fits 320 px");
    await shot(panel, "panel-waiting-320.png");
    await panel.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
    await shot(panel, "panel-waiting-320-dark.png");
    await panel.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
    await panel.setViewport({ width: 360, height: 760 });
    assert.match(await text(panel, "#shared-state"), /基础统计已开启。上次送达 .*，12 次。有 6 次已发出、等待确认，.* 后重试。待发 31 次。/);
    assert.equal(await panel.$$eval("#foot-week > div", els => els.length), 7);
    // One record deleted: gone from this computer, the others stay.
    assert.deepEqual(await panel.$$eval("#waiting-list .post:nth-of-type(2) p > *", els => els.map(e => [e.textContent, e.tagName, e.getAttribute("href")])), [["打开这个帖子", "A", "https://www.zhihu.com/answer/111"], ["删除这条", "BUTTON", null]]);
    await panel.click("#waiting-list .post:nth-of-type(2) p button");
    let q = await queue(panel);
    assert.deepEqual([q.pending.posts.length, q.pending.posts[0].id, q.batch.posts.length, JSON.stringify(q).includes('"111"'), await text(panel, "#waiting h2")], [25, "BV1xx411c7mD", 1, false, "待发送的帖子信息 26 条"]);
    await panel.click("#waiting-list > button");
    assert.equal((await heads()).length, 26);
    // The one in the batch that is waiting: the batch keeps its id and its counts and goes without records.
    await panel.click("#waiting-list .post:nth-of-type(1) > summary");
    await panel.click("#waiting-list .post:nth-of-type(1) p button");
    q = await queue(panel);
    assert.deepEqual([q.batch.schema, q.batch.posts, q.batch.builds, q.batch.id, q.batch.detections, q.pending.posts.length], [4, undefined, undefined, uuid(11), 6, 25]);
    // All of them.
    await panel.click("#waiting-clear");
    q = await queue(panel);
    assert.deepEqual([q.pending.posts, q.pending.builds, q.pending.detections, await text(panel, "#waiting h2"), await visible(panel, "#waiting-clear")], [undefined, undefined, 31, "待发送的帖子信息 0 条", false]);
    assert.match(await text(panel, "#waiting-list"), /^现在没有等待发送的记录。/);
    // Switching post records off removes every record from this computer, wherever it was waiting.
    await put(panel, waiting);
    assert.equal((await heads()).length, 27, "how many are shown survives a redraw");
    await panel.click("#shared-settings");
    assert.deepEqual([await visible(panel, "#settings"), await text(panel, "#posts-progress")], [true, "待发 27 条，上一批送达 3 条。在检测足迹里能逐条查看和删除。"]);
    await panel.click("#share-posts");
    const left = await store(panel, "outbox-cloud-v4");
    assert.equal(/"111"|BV1xx|9001|"posts"|"builds"|receivedPosts/.test(left), false, left);
    assert.deepEqual([JSON.parse(left).pending.detections, JSON.parse(left).batch.detections, JSON.parse(left).batch.schema, await store(panel, "share-posts-v1")], [30, 6, 4, "0"], "the counts stay");
    await panel.click("#btn-back");
    await panel.click("#activity");
    assert.equal(await visible(panel, "#waiting"), false);
  });
  console.log("ok - store build: 关闭 on the card, post records only after their own yes, every waiting record shown field by field, deleted one by one, all at once, or by switching off");

  // 3. The whole way, in the store build: a list of reviews on a fixture page (markup recalled, not copied from the
  // site), the real content script, the real model host, a stand-in model.
  {
    const dir = join(temp, "whole");
    cpSync(release, dir, { recursive: true });
    const modelName = JSON.parse(readFileSync(join(dir, "models", "model_manifest.json"), "utf8")).model;
    writeFileSync(join(dir, "models", "model_manifest.json"), '{"files":[]}');
    writeFileSync(join(dir, "worker.js"), `self.onmessage = ({ data: m }) => {
      if (m.type === "init") postMessage({ type: "ready", modelName: "fixture", info: { backend: "wasm", threads: 1 }, aiThreshold: 0.5, tokenThreshold: 0.5, strongThreshold: 0.9 });
      if (m.type !== "score") return;
      if (m.notifyStart) postMessage({ type: "started", job: m.job });
      m.chunks.forEach((text, index) => { const p = text.startsWith("甲") ? 0.01 : 0.99; postMessage({ type: "chunk", job: m.job, index, result: { bodyTokens: text.length, pAi: p, sentences: [{ s: 0, e: text.length, mean: p }] } }); });
      postMessage({ type: "done", job: m.job });
    };`);
    const origin = "https://movie.douban.com", body = "乙".repeat(300), inPlace = "甲".repeat(260);
    const item = (id, { useful, reply, extra = "" }) => `<div class="main review-item" id="r${id}">
      <header class="main-hd"><a href="https://www.douban.com/people/viewer_${id}/" class="name">看电影的人 ${id}</a><span class="allstar40 main-title-rating" title="推荐"></span><span content="2024-05-06" class="main-meta">2024-05-06 21:30:05</span></header>
      <div class="main-bd"><h2><a href="${origin}/review/${id}/">一部慢电影 ${id}</a></h2>
      <div class="review-short" data-rid="${id}"><div class="short-content">电影用几个缓慢的镜头交代了故事的背景和主角的处境。 <a class="unfold" href="#">（展开）</a></div></div>${extra}
      <div class="action"><a class="action-btn up" data-rid="${id}"><span id="r-useful_count-${id}">${useful}</span></a><a class="action-btn down" data-rid="${id}"><span id="r-useless_count-${id}"></span></a><a href="${origin}/review/${id}/#comments" class="reply">${reply}</a></div></div></div>`;
    const wrap = (html) => `<!doctype html><html lang="zh"><meta charset="utf-8"><div id="content"><div class="article">${html}</div></div></html>`;
    const list = wrap(`<div class="comment-item" id="short"><div class="comment"><h3><span class="comment-info">观众</span></h3><p class="comment-content"><span class="short">${"乙".repeat(220)}</span></p></div></div>
      <div class="review-list">${item(9001, { useful: "1203", reply: "45回应" })}
      ${item(9002, { useful: "", reply: "0回应", extra: `<div class="full-content" hidden><div class="review-content"><p>${inPlace}</p></div></div>` })}</div>`);
    const full = wrap(`<h1><span property="v:summary">一部慢电影 9001</span></h1><div class="main"><header class="main-hd"><a href="https://www.douban.com/people/viewer_9001/"><span>看电影的人 9001</span></a> <a href="${origin}/subject/6078003/">慢电影</a>
      <span class="allstar50 main-title-rating"></span><span class="main-meta">2024-05-06 21:30:05</span></header>
      <div id="link-report"><div class="review-content" itemprop="reviewBody"><p>${body}</p></div></div>
      <div class="main-panel-useful"><button class="btn useful_count">有用 1.2万</button><button class="btn useless_count">没用 3</button></div></div>`);
    const fingerprint = (words) => createHash("sha256").update(words).digest("hex").slice(0, 24);
    // A profile of its own each time: the panel, and a way to open the list. `asked` is what the page requested besides itself.
    async function session(run) {
      const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox"] });
      try {
        const id = await browser.installExtension(dir);
        await (await (await browser.waitForTarget(t => t.url() === `chrome-extension://${id}/welcome.html`)).asPage()).close();
        const panel = await browser.newPage(), asked = [];
        await panel.setViewport({ width: 360, height: 900 });
        await panel.goto(`chrome-extension://${id}/sidepanel.html`);
        await panel.waitForFunction(() => document.querySelector("#btn-page"));
        const visit = async () => {
          const page = await browser.newPage();
          await page.setViewport({ width: 900, height: 900 });
          await page.setRequestInterception(true);
          page.on("request", (request) => {
            const url = new URL(request.url());
            if (url.origin !== origin) return request.abort();
            if (request.isNavigationRequest() && url.pathname === "/subject/6078003/reviews") return request.respond({ status: 200, contentType: "text/html; charset=utf-8", body: list });
            if (url.pathname !== "/favicon.ico") asked.push(url.pathname);
            if (url.pathname === "/j/review/9001/full") return request.respond({ status: 404, contentType: "application/json; charset=utf-8", body: "{}" });
            if (url.pathname === "/review/9001/" && !request.isNavigationRequest()) return request.respond({ status: 200, contentType: "text/html; charset=utf-8", body: full });
            return request.abort();
          });
          await page.goto(`${origin}/subject/6078003/reviews`);
          for (const [row, label] of [["r9001", "100% AI"], ["r9002", "0% AI"], ["short", "100% AI"]])
            await page.waitForFunction((row, label) => document.querySelector(`#${row} .zh-douban-badge`)?.textContent === label, { timeout: 20000 }, row, label);
          return page;
        };
        await run(panel, visit, asked);
      } finally { await browser.close(); }
    }
    // The reader has not been asked yet, or has not answered: detections are counted (the counts are on), nothing
    // about posts is kept, and nothing leaves within a day. After a yes, results the host already has make no record.
    await session(async (panel, visit) => {
      const first = await visit();
      await panel.waitForFunction(() => JSON.parse(localStorage.getItem("outbox-cloud-v4"))?.pending.detections === 3, { timeout: 5000 });
      const q = await queue(panel);
      assert.deepEqual([q.pending.posts, q.pending.builds, q.batch, q.install], [undefined, undefined, undefined, undefined], "counted, nothing about posts, no installation id yet");
      assert.ok(q.next - Date.now() > 23 * 3600000, "nothing leaves within a day");
      await first.close();
      await panel.bringToFront();
      await panel.click("#posts-yes");
      assert.equal(await store(panel, "share-posts-v1"), "1");
      const again = await visit();
      await new Promise(r => setTimeout(r, 800));
      const later = await queue(panel);
      assert.deepEqual([later.pending.posts, later.pending.detections], [undefined, 3], "reused results are neither detections nor records");
      await again.close();
    });
    // The reader agreed first and reads afterwards.
    await session(async (panel, visit, asked) => {
      await panel.click("#posts-yes");
      const page = await visit();
      await panel.waitForFunction(() => JSON.parse(localStorage.getItem("outbox-cloud-v4"))?.pending.posts?.length === 2, { timeout: 5000 });
      const q = await queue(panel), day = Math.floor(Date.now() / 86400000), at = Date.UTC(2024, 4, 6, 13, 30, 5) / 1000;
      const byId = Object.fromEntries(q.pending.posts.map(r => [r.id, r]));
      assert.deepEqual([...asked].sort(), ["/j/review/9001/full", "/review/9001/"], "only the two reads the text needed: nothing was asked for the record");
      assert.deepEqual(q.pending.builds, [{ v: version, model: modelName, th: [0.5, 0.5, 0.9] }]);
      // The card whose whole page was fetched: the card's exact count rather than the page's rounded one, the
      // page's numbers where the card has none, and it is still a card in a list that was shown folded.
      assert.deepEqual(byId["9001"], { p: "douban", t: "movie", id: "9001", title: "一部慢电影 9001", author: { id: "viewer_9001", name: "看电影的人 9001" }, at, n: { like: 1203, comment: 45 },
        x: { useless: 3, stars: 5, subject: "6078003" }, s: 100, c: 300, sents: 1, scope: "full", where: "list", act: "folded", fp: fingerprint(body), day });
      // The card whose text was in the page already: an empty count is absent, a zero is a zero.
      assert.deepEqual(byId["9002"], { p: "douban", t: "movie", id: "9002", title: "一部慢电影 9002", author: { id: "viewer_9002", name: "看电影的人 9002" }, at, n: { comment: 0 },
        x: { stars: 4, subject: "6078003" }, s: 0, c: 260, sents: 1, scope: "full", where: "list", act: "folded", fp: fingerprint(inPlace), day });
      assert.deepEqual([q.pending.detections, q.batch, q.install], [3, undefined, undefined], "the short comment is counted and has no record; nothing has been sent");
      // The reader follows the first review to its own page: the waiting record says so.
      await page.click("#r9001 h2 a");
      await panel.waitForFunction(() => JSON.parse(localStorage.getItem("outbox-cloud-v4")).pending.posts.find(r => r.id === "9001").act === "clicked", { timeout: 5000 });
      // And the reader's own view of both. (A tab in the background is not drawn, and a click waits for that.)
      await panel.bringToFront();
      await panel.click("#activity");
      assert.equal(await text(panel, "#waiting h2"), "待发送的帖子信息 2 条");
      // In the order they were scored: the one whose text was in the page went first.
      assert.deepEqual(await panel.$$eval("#waiting-list .post > summary", els => els.map(e => [...e.children].map(c => c.textContent))), [["豆瓣 · 影评 · 0%", "一部慢电影 9002"], ["豆瓣 · 影评 · 100%", "一部慢电影 9001"]]);
      assert.deepEqual(await panel.$eval("#waiting-list .post:nth-of-type(2) dl", dl => [...dl.querySelectorAll("dt")].map(dt => [dt.textContent, dt.nextElementSibling.textContent]).filter(([k]) => ["有用", "回应", "没用", "评分（星）", "你的操作"].includes(k))),
        [["有用", "1203"], ["回应", "45"], ["没用", "3"], ["评分（星）", "5"], ["你的操作", "点开过"]]);
      await shot(panel, "panel-waiting-real.png");
    });
    console.log("ok - the whole way: a review list in Chrome gives two records with the host's score, length and fingerprint; none before the yes, none for reused results; nothing sent");
  }
} finally { rmSync(temp, { recursive: true, force: true }); }
