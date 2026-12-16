// 「有人申诉」 on B 站 covers and 豆瓣 reviews, in Chrome with the real content scripts and a stand-in model host
// (知乎 is in test/question.mjs). The owner's decision of 12-16: at rest a badge is its score and nothing says the
// post was appealed; on a hover or the keyboard one chip comes out beside it, 「有人申诉」 (the post's appeal page) for
// an appealed post and 「申诉」 (the submit page) for one that is not. A click on the chip goes to the extension and is
// neither the cover's link nor the heading's.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import puppeteer from "puppeteer";
import { TEXT } from "../src/appeal_rules.js";

const bundle = (entry, name) => buildSync({ stdin: { contents: `export * from "./src/${entry}";`, resolveDir: "." }, bundle: true, write: false, format: "iife", globalName: name }).outputFiles[0].text;
const css = (file) => readFileSync(`static/${file}`, "utf8") + readFileSync("static/badge-motion.css", "utf8") + readFileSync("static/badge-offer.css", "utf8");
let passed = 0;
const ok = (name) => { passed++; console.log("ok  ", name); };

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
try {
  async function open(url, html) {
    const p = await browser.newPage();
    await p.setViewport({ width: 900, height: 700 });
    await p.setRequestInterception(true);
    const navigations = [];
    p.on("request", (r) => { if (r.isNavigationRequest() && r.url() !== url) navigations.push(r.url()); r.url() === url ? r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: html }) : r.abort(); });
    p.on("pageerror", (e) => { throw e; });
    await p.goto(url);
    return { p, navigations };
  }
  // What the badge says and looks like, without the appeal link.
  const look = (p, sel) => p.$eval(sel, (b) => {
    const css = getComputedStyle(b), clone = b.cloneNode(true);
    clone.querySelectorAll("[role=link]").forEach((a) => a.remove());
    return { state: b.dataset.state, level: b.dataset.level, label: clone.textContent, title: b.title, aria: b.getAttribute("aria-label"), color: css.color, bg: css.backgroundColor, border: css.borderColor, style: css.borderStyle };
  });

  // The chips of a badge as a reader sees them: their words, whether they are on screen, and whether they stand
  // outside the badge's box (on the side `side`).
  const chips = (p, sel) => p.$eval(sel, (b) => [...b.querySelectorAll(":scope > .zh-chip")].map((c) => {
    const r = c.getBoundingClientRect(), o = b.getBoundingClientRect(), css = getComputedStyle(c);
    return { text: c.textContent, shown: r.width > 0 && css.opacity === "1", side: r.left >= o.right ? "end" : r.right <= o.left ? "start" : "inside" };
  }));
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  // At rest: the badge is its score, as wide as before the post was appealed, with nothing of 「有人申诉」 on screen;
  // its middle is its own, and a real click there does what a click on the score does (`went`: where the page would
  // have gone) and opens nothing.
  async function atRest(p, badge, width, went) {
    await p.mouse.move(1, 1);
    await pause(600);
    assert.deepEqual((await chips(p, badge)).map((c) => c.shown), [false], "no chip on screen at rest");
    assert.equal(await p.$eval(badge, (b) => b.getBoundingClientRect().width), width, "the badge is as wide as its score alone");
    const at = await p.$eval(badge, (b) => { const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    assert.equal(await p.evaluate(([x, y], sel) => document.elementFromPoint(x, y) === document.querySelector(sel), at, badge), true, "the middle of the badge is the badge's");
    await p.evaluate(() => { window.went = []; if (!window.watching) navigation.addEventListener("navigate", (e) => { window.went.push(e.destination.url); e.preventDefault(); }); window.watching = true; });
    await p.mouse.click(...at);
    await pause(200);
    assert.deepEqual(await p.evaluate(() => [window.went, window.opened, window.submitted]), [went, [], []]);
    await p.mouse.move(1, 1);
    await pause(600);
  }
  // On a hover: one chip with `text`, outside the badge on its `side`; a click and the keyboard on it open `kind`.
  async function hovered(p, badge, chip, text, kind, link, key) {
    await p.hover(badge);
    await pause(450);
    assert.deepEqual(await chips(p, badge), [{ text, shown: true, side: "end" }], `${badge}: one chip, 「${text}」, after a hover`);
    await p.click(chip);
    await p.mouse.move(1, 1);
    await pause(600);
    assert.deepEqual((await chips(p, badge)).map((c) => c.shown), [false], "gone again after the pointer left");
    // By keyboard: Tab from the badge reaches the chip, which shows at once.
    await p.focus(badge); await p.keyboard.press("Tab");
    assert.equal(await p.evaluate((sel) => document.activeElement === document.querySelector(sel), chip), true, "Tab from the badge is on the chip");
    assert.deepEqual(await chips(p, badge), [{ text, shown: true, side: "end" }], "on the keyboard too");
    await p.keyboard.press(key);
    await pause(200);
    assert.deepEqual(await p.evaluate((kind) => window[kind], kind), [link, link]);
    await p.evaluate((kind) => { window[kind] = []; }, kind);
    // Escape on the chip goes back to the badge.
    await p.focus(chip); await p.keyboard.press("Escape");
    assert.equal(await p.evaluate((sel) => document.activeElement === document.querySelector(sel), badge), true);
    await p.evaluate(() => document.activeElement.blur());
  }

  { // B 站: a cover whose score the host already had.
    const bvid = "BV1xx411c7m1", other = "BV1xx411c7m2";
    const card = (id) => `<div class="bili-video-card"><a class="bili-video-card__image--link" href="https://www.bilibili.com/video/${id}/" style="display:block;width:240px;height:135px"><img width="240" height="135" alt=""></a></div>`;
    const { p, navigations } = await open("https://www.bilibili.com/", `<!doctype html><meta charset="utf-8"><body>${card(bvid)}${card(other)}</body>`);
    await p.addStyleTag({ content: css("bilibili_feed.css") }); await p.addScriptTag({ content: bundle("bilibili_feed.js", "ZhBili") });
    await p.evaluate((bvid, other) => {
      window.opened = []; window.submitted = []; const listeners = [];
      const say = (m) => setTimeout(() => listeners.forEach((f) => f(m)), 1);
      window.host = { say };
      const port = { onMessage: { addListener: (f) => listeners.push(f) }, onDisconnect: { addListener() {} }, disconnect() {},
        postMessage(m) {
          if (m.type === "peek") for (const key of m.keys) say({ type: "known", key, result: { pct: 42, level: "some", sents: 3, flagged: 1 }, used: 300 });
          if (m.type === "slot") say({ type: "gate", id: m.id, go: false });
        } };
      ZhBili.startBilibiliFeed(() => { say({ type: "hello", enabled: true, posts: false }); return port; }, { read: async () => ({ status: "none" }), limits: { SETTLE_MS: 50 },
        openAppeal: (link) => window.opened.push(link), openSubmit: (url) => window.submitted.push(url) });
    }, bvid, other);
    const badge = `.zhb-badge[data-bvid="${bvid}"]`;
    await p.waitForSelector(`${badge}[data-state="done"]`); await p.waitForSelector(`.zhb-badge[data-bvid="${other}"][data-state="done"]`);
    const before = await look(p, badge), width = await p.$eval(badge, (b) => b.getBoundingClientRect().width);
    const link = `https://zhihuman.web.app/review/bili/video/${bvid}`, submit = (id) => `https://zhihuman.web.app/review/new/#d=${id}`;
    // Both have a one-click appeal; only the other is not on the board.
    for (const id of [bvid, other]) await p.evaluate((id, url) => window.host.say({ type: "appeal-offer", key: `bili:${id}`, url }), id, submit(id));
    await p.evaluate((bvid, link) => window.host.say({ type: "appeal", key: `bili:${bvid}`, link }), bvid, link);
    await p.waitForSelector(`${badge} > .zhb-appeal`);
    assert.deepEqual(await look(p, badge), before, "score, label and colours as before");
    assert.deepEqual(await p.$eval(`${badge} > .zhb-appeal`, (a) => [a.textContent, a.title, a.getAttribute("role"), a.getAttribute("href")]), [TEXT.appealed, TEXT.appealedTip, "link", null]);
    assert.equal(await p.$(`${badge} > .zhb-offer`), null, "an appealed post has one entry, 「有人申诉」");
    assert.equal(await p.$(`.zhb-badge[data-bvid="${other}"] .zhb-appeal`), null);
    // The middle is the score's: a click there is the cover's, the video's page.
    await atRest(p, badge, width, [`https://www.bilibili.com/video/${bvid}/`]);
    await hovered(p, badge, `${badge} > .zhb-appeal`, TEXT.appealed, "opened", link, "Enter");
    const second = `.zhb-badge[data-bvid="${other}"]`;
    await atRest(p, second, width, [`https://www.bilibili.com/video/${other}/`]);
    await hovered(p, second, `${second} > .zhb-offer`, "申诉", "submitted", submit(other), "Enter");
    assert.deepEqual(navigations, [], "the cover's link was not followed");
    assert.equal(p.url(), "https://www.bilibili.com/");
    // A click on the rest of the cover is still the cover's.
    assert.equal(await p.$eval(badge, (b) => { const e = new MouseEvent("click", { bubbles: true, cancelable: true }); b.dispatchEvent(e); return e.defaultPrevented; }), false);
    await p.close();
    ok("B 站: at rest the cover's badge is its score, appealed or not; a hover or the keyboard shows one chip, 「有人申诉」 or 「申诉」, whose click and Enter go to the extension and never follow the cover's link");
  }

  { // 豆瓣: a review shown in full on a subject page, and one only as a summary on the list.
    const url = "https://movie.douban.com/subject/6078003/";
    const html = `<!doctype html><html lang="zh"><meta charset="utf-8"><div id="content"><div class="article"><div class="review-list">
      <div class="review-item" id="full"><h2><a href="/review/105/">已显示全文</a></h2><div class="review-content"><p>${"甲".repeat(250)}</p></div></div>
      <div class="review-item" id="other"><h2><a href="/review/106/">另一篇</a></h2><div class="review-content"><p>${"乙".repeat(250)}</p></div></div>
    </div></div></div></html>`;
    const { p, navigations } = await open(url, html);
    await p.addStyleTag({ content: css("douban_feed.css") }); await p.addScriptTag({ content: bundle("douban_feed.js", "ZhDouban") });
    await p.evaluate(() => {
      window.opened = []; window.submitted = []; window.scores = []; const listeners = [];
      const say = (m) => setTimeout(() => listeners.forEach((f) => f(m)), 1);
      window.host = { say };
      const port = { onMessage: { addListener: (f) => listeners.push(f) }, onDisconnect: { addListener() {} }, disconnect() {},
        postMessage(m) {
          if (m.type !== "score") return;
          window.scores.push({ key: m.key, meta: m.meta });
          say({ type: "result", key: m.key, result: { pct: 12, level: "clear", chars: 250, sents: 1, flagged: 0 } });
        } };
      ZhDouban.startDoubanFeed(() => { say({ type: "hello", enabled: true, posts: false }); return port; }, { wake: async () => true, openAppeal: (link) => window.opened.push(link), openSubmit: (url) => window.submitted.push(url) });
    });
    await p.waitForFunction(() => document.querySelectorAll('.zh-douban-badge[data-state="done"]').length === 2);
    const scores = await p.evaluate(() => window.scores);
    assert.deepEqual(scores.map((s) => s.meta.url).sort(), ["https://movie.douban.com/review/105/", "https://movie.douban.com/review/106/"], "the host is told the review's address");
    const key = scores.find((s) => s.meta.url.endsWith("/105/")).key, badge = "#full .zh-douban-badge";
    const otherKey = scores.find((s) => s.meta.url.endsWith("/106/")).key, second = "#other .zh-douban-badge";
    const before = await look(p, badge), width = await p.$eval(badge, (b) => b.getBoundingClientRect().width);
    const link = "https://zhihuman.web.app/review/douban/www/105", submit = "https://zhihuman.web.app/review/new/#d=106";
    await p.evaluate((key, url) => window.host.say({ type: "appeal-offer", key, url }), key, "https://zhihuman.web.app/review/new/#d=105");
    await p.evaluate((key, url) => window.host.say({ type: "appeal-offer", key, url }), otherKey, submit);
    await p.evaluate((key, link) => window.host.say({ type: "appeal", key, link }), key, link);
    await p.waitForSelector(`${badge} > .zh-douban-appeal`);
    assert.deepEqual(await look(p, badge), before);
    assert.deepEqual(await p.$eval(`${badge} > .zh-douban-appeal`, (a) => [a.textContent, a.title, a.getAttribute("role")]), [TEXT.appealed, TEXT.appealedTip, "link"]);
    assert.equal(await p.$(`${badge} > .zh-douban-offer`), null, "an appealed post has one entry, 「有人申诉」");
    assert.equal(await p.$("#other .zh-douban-appeal"), null);
    // The middle is the score's: a finished score takes no click, and nothing is opened.
    await atRest(p, badge, width, []);
    await hovered(p, badge, `${badge} > .zh-douban-appeal`, TEXT.appealed, "opened", link, " ");
    await atRest(p, second, width, []);
    await hovered(p, second, `${second} > .zh-douban-offer`, "申诉", "submitted", submit, " ");
    assert.deepEqual(navigations, []);
    // An appeal for a key the page does not have changes nothing.
    await p.evaluate(() => window.host.say({ type: "appeal", key: "nobody:1", link: "x" }));
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(await p.$$eval(".zh-douban-appeal", (a) => a.length), 1);
    await p.close();
    ok("豆瓣: the review's address goes to the host; at rest the badge is its score, appealed or not; a hover or the keyboard shows one chip, 「有人申诉」 or 「申诉」, whose click goes to the extension, not to the heading's link");
  }
} finally {
  await browser.close();
}
console.log(`${passed} appeals badge tests passed`);
