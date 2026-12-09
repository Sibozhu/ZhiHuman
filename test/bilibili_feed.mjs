// The Bilibili cover badges in a real page: which videos are read, how fast, and what stops the reading.
// Bilibili and the model host are stand-ins; the timings are shortened.
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import puppeteer from "puppeteer";

const code = buildSync({ entryPoints: ["src/bilibili_feed.js"], bundle: true, write: false, format: "iife", globalName: "ZhBili" }).outputFiles[0].text;
const css = readFileSync("static/bilibili_feed.css", "utf8");
const id = (n) => `BV1xx411c7${String(n).padStart(2, "0")}`;
const card = (n) => `<div class="bili-video-card"><a class="bili-video-card__image--link" href="https://www.bilibili.com/en/video/${id(n)}?trackid=x"><img width="240" height="135" alt=""></a><a href="/video/${id(n)}">标题 ${n}</a></div>`;
const page = (cards, title = "") => `<!doctype html><meta charset="utf-8"><style>body{margin:0}.grid{display:grid;grid-template-columns:repeat(3,260px);gap:20px}.bili-video-card{height:200px}a.bili-video-card__image--link{display:block;width:240px;height:135px}.far{grid-column:1/-1;height:3000px}</style>${title}<div class="grid">${cards}</div>`;
let passed = 0;
const ok = (name) => { passed++; console.log("ok  ", name); };

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
try {
  // `plan` says what Bilibili answers per video; everything the script does is recorded in window.log.
  async function open(url, html, plan = {}, limits = {}, known = {}) {
    const p = await browser.newPage();
    await p.setViewport({ width: 900, height: 500 });
    await p.setRequestInterception(true);
    p.on("request", (r) => (r.url() === url ? r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: html }) : r.abort()));
    p.on("pageerror", (e) => { throw e; });
    await p.goto(url); await p.addStyleTag({ content: css }); await p.addScriptTag({ content: code });
    await p.evaluate((plan, limits, known) => {
      window.log = []; let reading = 0;
      const cues = (n) => Array.from({ length: n }, (_, i) => ({ start: i * 2000, end: i * 2000 + 1800, text: "今天我们来聊一聊图书馆的事情" }));
      const read = async (href) => {
        const bvid = /BV\w{10}/.exec(href)[0], what = plan[bvid] ?? "ok";
        window.log.push({ t: "read", bvid, at: performance.now(), overlapping: reading > 0 }); reading++;
        await new Promise((r) => setTimeout(r, 40)); reading--;
        if (what === "ok") return { status: "ok", cues: cues(40) };
        if (typeof what === "number") return { status: "error", code: what, message: "请求过于频繁" };
        return { status: what };
      };
      const listeners = [];
      const port = { onMessage: { addListener: (f) => listeners.push(f) }, onDisconnect: { addListener() {} }, disconnect() {},
        postMessage(m) {
          window.log.push({ t: m.type, key: m.key ?? m.keys?.[0], textType: m.textType, chars: m.paragraphs?.join("").length });
          const say = (x) => setTimeout(() => listeners.forEach((f) => f(x)), 5);
          if (m.type === "peek") for (const key of m.keys) say(known[key.slice(5)] ? { type: "known", key, ...known[key.slice(5)] } : { type: "unknown", key });
          if (m.type === "score") { say({ type: "running", key: m.key }); setTimeout(() => say({ type: "result", key: m.key, result: { pct: 42, level: "some", sents: 3, flagged: 1 } }), 30); }
        } };
      window.feed = ZhBili.startBilibiliFeed(() => { setTimeout(() => listeners.forEach((f) => f({ type: "hello", enabled: true })), 0); return port; }, { read, limits: { GAP_MS: 300, SETTLE_MS: 100, PAUSE_MS: 600, ...limits } });
    }, plan, limits, known);
    return p;
  }
  const badges = (p) => p.evaluate(() => Object.fromEntries([...document.querySelectorAll(".zhb-badge")].map((b) => [b.dataset.bvid.slice(-2) + (b.dataset.kind === "title" ? "t" : ""), `${b.dataset.state}:${b.textContent}`])));
  const reads = (p) => p.evaluate(() => window.log.filter((x) => x.t === "read"));
  const settle = (p, fn, arg) => p.waitForFunction(fn, { timeout: 15000, polling: 50 }, arg);
  const HOME = "https://www.bilibili.com/";

  { // In view: read one at a time with a gap. Out of view: left alone until scrolled to.
    const p = await open(HOME, page([1, 2, 3].map(card).join("") + `<div class="far"></div>` + [4, 5].map(card).join("")));
    await settle(p, () => window.log.filter((x) => x.t === "read").length === 3 && [...document.querySelectorAll(".zhb-badge")].filter((b) => b.dataset.state === "done").length === 3);
    let r = await reads(p), b = await badges(p);
    assert.deepEqual(new Set(r.map((x) => x.bvid.slice(-2))), new Set(["01", "02", "03"]));
    assert.ok(r.every((x) => !x.overlapping), "one video at a time");
    assert.ok(r.slice(1).every((x, i) => x.at - r[i].at >= 300), `at least the gap between two videos: ${r.map((x) => Math.round(x.at)).join(", ")}`);
    assert.equal(b["01"], "done:42%"); assert.equal(b["04"], "idle:…");
    assert.equal(await p.$eval(".zhb-badge", (x) => x.parentElement.matches("a.bili-video-card__image--link.zhb-host")), true);
    const sent = await p.evaluate(() => window.log.filter((x) => x.t === "score"));
    assert.ok(sent.every((x) => x.textType === "zh_subtitle" && x.chars > 200 && x.chars <= 2400 + 300), JSON.stringify(sent[0]));
    await new Promise((x) => setTimeout(x, 800));
    assert.equal((await reads(p)).length, 3, "videos out of view are not read");
    await p.evaluate(() => document.querySelectorAll(".bili-video-card")[3].scrollIntoView());
    await settle(p, () => window.log.filter((x) => x.t === "read").length === 5);
    ok("covers in view are read one at a time, a gap apart, and scored from the start of their subtitles; covers out of view wait until they are scrolled to");
    await p.close();
  }
  { // What the host already knows costs no request; a video without subtitles is noted for next time.
    const p = await open(HOME, page([1, 2, 3].map(card).join("")), { [id(3)]: "none" }, {}, { [id(1)]: { result: { pct: 91, level: "ai", sents: 9, flagged: 8 }, used: 2300 }, [id(2)]: { status: "none" } });
    await settle(p, () => [...document.querySelectorAll(".zhb-badge")].every((b) => ["done", "skip"].includes(b.dataset.state)));
    assert.deepEqual(await badges(p), { "01": "done:AI 91%", "02": "skip:无字幕", "03": "skip:无字幕" });
    assert.deepEqual((await reads(p)).map((x) => x.bvid), [id(3)]);
    assert.equal(await p.evaluate(() => window.log.some((x) => x.t === "note" && x.key.endsWith("03"))), true);
    assert.match(await p.$eval(".zhb-badge", (b) => b.title), /字幕整体被模型判为 AI[\s\S]*只看字幕文字/);
    ok("a known result or a known lack of subtitles is shown without asking Bilibili; a video found to have no subtitles is noted");
    await p.close();
  }
  { // Turned away by Bilibili: everything pauses, a click or the end of the pause resumes.
    const p = await open(HOME, page([1, 2, 3, 4].map(card).join("")), { [id(1)]: -412, [id(2)]: -412, [id(3)]: -412, [id(4)]: -412 }, { PAUSE_MS: 60000 });
    await settle(p, () => window.feed.state.paused);
    await new Promise((x) => setTimeout(x, 900));
    const b = await badges(p), r = await reads(p);
    assert.equal(r.length, 1, "nothing is read after Bilibili refused once");
    assert.equal(Object.values(b).filter((x) => x === "paused:已暂停").length, 3); assert.equal(Object.values(b).filter((x) => x === "error:失败").length, 1);
    assert.match(await p.evaluate(() => document.querySelector('.zhb-badge[data-state="paused"]').title), /B站拒绝了读取字幕的请求\(请求过于频繁\),已暂停约 1 分钟/);
    await p.evaluate(() => document.querySelector('.zhb-badge[data-state="paused"]').click());
    await settle(p, () => window.log.filter((x) => x.t === "read").length === 2);
    ok("an answer that says too many requests stops all reading and says so on the badges; a click tries again");
    await p.close();
  }
  { // Without a login there are no subtitles to read: stop at once.
    const p = await open(HOME, page([1, 2, 3].map(card).join("")), { [id(1)]: "login", [id(2)]: "login", [id(3)]: "login" });
    await settle(p, () => window.feed.state.needLogin);
    await new Promise((x) => setTimeout(x, 800));
    assert.equal((await reads(p)).length, 1);
    assert.ok(Object.values(await badges(p)).every((x) => x === "paused:需登录"));
    ok("when Bilibili wants a login, one video is asked for and no more");
    await p.close();
  }
  { // A page's worth, then the reader has to ask.
    const p = await open(HOME, page([1, 2, 3, 4].map(card).join("")), {}, { PAGE_MAX: 2 });
    await settle(p, () => window.feed.state.pauseWhy === "page");
    assert.equal((await reads(p)).length, 2);
    await p.evaluate(() => document.querySelector('.zhb-badge[data-state="paused"]').click());
    await settle(p, () => window.log.filter((x) => x.t === "read").length === 4);
    ok("after the page's allowance the rest wait for a click");
    await p.close();
  }
  { // A video page: the badge beside the title; a card reused for another video gets that video's badge.
    const url = `https://www.bilibili.com/video/${id(7)}/`;
    const p = await open(url, page(card(1), `<h1 class="video-title">正在看的视频</h1>`));
    await settle(p, () => document.querySelector('.zhb-badge[data-kind="title"]')?.dataset.state === "done");
    assert.equal((await badges(p))["07t"], "done:42%");
    await p.evaluate((href) => { document.querySelector("a.bili-video-card__image--link").href = href; }, `https://www.bilibili.com/video/${id(8)}`);
    await settle(p, () => document.querySelector('a .zhb-badge')?.dataset.bvid.endsWith("08") && document.querySelector('a .zhb-badge').dataset.state === "done");
    assert.equal(await p.$$eval("a .zhb-badge", (x) => x.length), 1);
    ok("the video being watched has a badge after its title; a card reused for another video is read again as that video");
    await p.close();
  }
} finally { await browser.close(); }
console.log(`${passed} Bilibili feed tests passed`);
