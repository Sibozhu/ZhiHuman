// 「有人申诉」 on B 站 covers and 豆瓣 reviews, in Chrome with the real content scripts and a stand-in model host
// (知乎 is in test/question.mjs). The link sits beside the score and changes nothing about it; a click on it goes
// to the extension and is neither the cover's link nor the heading's.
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

  // The badge's middle, with 「有人申诉」 in it: still the badge's own (its score), as on 知乎; 「有人申诉」 is shown, to its
  // right, in the badge's line. A real click on the middle does what a click on the score does (`went`: where the page
  // would have gone), and opens nothing.
  async function middle(p, badge, seen, went) {
    const at = await p.$eval(badge, (b) => { const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    assert.equal(await p.evaluate(([x, y], sel) => document.elementFromPoint(x, y) === document.querySelector(sel), at, badge), true, "the middle of the badge is the badge's");
    const s = await p.$eval(seen, (a) => { const r = a.getBoundingClientRect(), b = a.parentElement.getBoundingClientRect(), c = getComputedStyle(a);
      return { left: r.left, shown: r.width > 0 && c.visibility === "visible" && c.opacity === "1", inside: r.top >= b.top - 1 && r.bottom <= b.bottom + 1 && r.right <= b.right }; });
    assert.ok(s.left > at[0] + 4, "「有人申诉」 is right of the middle");
    assert.deepEqual([s.shown, s.inside], [true, true], "「有人申诉」 shown, in the badge");
    await p.evaluate(() => { window.went = []; navigation.addEventListener("navigate", (e) => { window.went.push(e.destination.url); e.preventDefault(); }); });
    await p.mouse.click(...at);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(await p.evaluate(() => [window.went, window.opened]), [went, []]);
  }

  { // B 站: a cover whose score the host already had.
    const bvid = "BV1xx411c7m1", other = "BV1xx411c7m2";
    const card = (id) => `<div class="bili-video-card"><a class="bili-video-card__image--link" href="https://www.bilibili.com/video/${id}/" style="display:block;width:240px;height:135px"><img width="240" height="135" alt=""></a></div>`;
    const { p, navigations } = await open("https://www.bilibili.com/", `<!doctype html><meta charset="utf-8"><body>${card(bvid)}${card(other)}</body>`);
    await p.addStyleTag({ content: css("bilibili_feed.css") }); await p.addScriptTag({ content: bundle("bilibili_feed.js", "ZhBili") });
    await p.evaluate((bvid, other) => {
      window.opened = []; const listeners = [];
      const say = (m) => setTimeout(() => listeners.forEach((f) => f(m)), 1);
      window.host = { say };
      const port = { onMessage: { addListener: (f) => listeners.push(f) }, onDisconnect: { addListener() {} }, disconnect() {},
        postMessage(m) {
          if (m.type === "peek") for (const key of m.keys) say({ type: "known", key, result: { pct: 42, level: "some", sents: 3, flagged: 1 }, used: 300 });
          if (m.type === "slot") say({ type: "gate", id: m.id, go: false });
        } };
      ZhBili.startBilibiliFeed(() => { say({ type: "hello", enabled: true, posts: false }); return port; }, { read: async () => ({ status: "none" }), limits: { SETTLE_MS: 50 }, openAppeal: (link) => window.opened.push(link) });
    }, bvid, other);
    const badge = `.zhb-badge[data-bvid="${bvid}"]`;
    await p.waitForSelector(`${badge}[data-state="done"]`); await p.waitForSelector(`.zhb-badge[data-bvid="${other}"][data-state="done"]`);
    const before = await look(p, badge);
    const link = `https://zhihuman.web.app/review/bili/video/${bvid}`;
    await p.evaluate((bvid, link) => window.host.say({ type: "appeal", key: `bili:${bvid}`, link }), bvid, link);
    await p.waitForSelector(`${badge} > .zhb-appeal`);
    assert.deepEqual(await look(p, badge), before, "score, label and colours as before");
    assert.deepEqual(await p.$eval(`${badge} > .zhb-appeal`, (a) => [a.textContent, a.title, a.getAttribute("role"), a.getAttribute("href")]), [TEXT.appealed, TEXT.appealedTip, "link", null]);
    assert.equal(await p.$(`.zhb-badge[data-bvid="${other}"] .zhb-appeal`), null);
    // The middle is the score's: a click there is the cover's, the video's page.
    await middle(p, badge, `${badge} > .zhb-appeal`, [`https://www.bilibili.com/video/${bvid}/`]);
    await p.click(`${badge} > .zhb-appeal`);
    await p.focus(`${badge} > .zhb-appeal`); await p.keyboard.press("Enter");
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(await p.evaluate(() => window.opened), [link, link]);
    assert.deepEqual(navigations, [], "the cover's link was not followed");
    assert.equal(p.url(), "https://www.bilibili.com/");
    // A click on the rest of the cover is still the cover's.
    assert.equal(await p.$eval(badge, (b) => { const e = new MouseEvent("click", { bubbles: true, cancelable: true }); b.dispatchEvent(e); return e.defaultPrevented; }), false);
    await p.close();
    ok("B 站: 「有人申诉」 beside the cover's score, which is unchanged; its click and Enter go to the extension and never follow the cover's link");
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
      window.opened = []; window.scores = []; const listeners = [];
      const say = (m) => setTimeout(() => listeners.forEach((f) => f(m)), 1);
      window.host = { say };
      const port = { onMessage: { addListener: (f) => listeners.push(f) }, onDisconnect: { addListener() {} }, disconnect() {},
        postMessage(m) {
          if (m.type !== "score") return;
          window.scores.push({ key: m.key, meta: m.meta });
          say({ type: "result", key: m.key, result: { pct: 12, level: "clear", chars: 250, sents: 1, flagged: 0 } });
        } };
      ZhDouban.startDoubanFeed(() => { say({ type: "hello", enabled: true, posts: false }); return port; }, { wake: async () => true, openAppeal: (link) => window.opened.push(link) });
    });
    await p.waitForFunction(() => document.querySelectorAll('.zh-douban-badge[data-state="done"]').length === 2);
    const scores = await p.evaluate(() => window.scores);
    assert.deepEqual(scores.map((s) => s.meta.url).sort(), ["https://movie.douban.com/review/105/", "https://movie.douban.com/review/106/"], "the host is told the review's address");
    const key = scores.find((s) => s.meta.url.endsWith("/105/")).key, badge = "#full .zh-douban-badge";
    const before = await look(p, badge);
    const link = "https://zhihuman.web.app/review/douban/www/105";
    await p.evaluate((key, link) => window.host.say({ type: "appeal", key, link }), key, link);
    await p.waitForSelector(`${badge} > .zh-douban-appeal`);
    assert.deepEqual(await look(p, badge), before);
    assert.deepEqual(await p.$eval(`${badge} > .zh-douban-appeal`, (a) => [a.textContent, a.title, a.getAttribute("role")]), [TEXT.appealed, TEXT.appealedTip, "link"]);
    assert.equal(await p.$("#other .zh-douban-appeal"), null);
    // The middle is the score's: a finished score takes no click, and nothing is opened.
    await middle(p, badge, `${badge} > .zh-douban-appeal`, []);
    await p.click(`${badge} > .zh-douban-appeal`);
    await p.focus(`${badge} > .zh-douban-appeal`); await p.keyboard.press(" ");
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(await p.evaluate(() => window.opened), [link, link]);
    assert.deepEqual(navigations, []);
    // An appeal for a key the page does not have changes nothing.
    await p.evaluate(() => window.host.say({ type: "appeal", key: "nobody:1", link: "x" }));
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(await p.$$eval(".zh-douban-appeal", (a) => a.length), 1);
    await p.close();
    ok("豆瓣: the review's address goes to the host; 「有人申诉」 beside the score, which is unchanged; its click goes to the extension, not to the heading's link");
  }
} finally {
  await browser.close();
}
console.log(`${passed} appeals badge tests passed`);
