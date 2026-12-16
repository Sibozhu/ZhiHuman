// The 豆瓣 card script on its own side of post records: what it tells the model host about posts, against a
// stand-in host on a fixture list of reviews (markup recalled, not copied from the site). Nothing about posts
// while the host says they are off; a "post" only for a whole result computed now; "expanded" and "clicked" only
// for the reader's own gesture.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import puppeteer from "puppeteer";

const bundle = readFileSync(new URL("../dist/douban_feed.js", import.meta.url), "utf8");
const DB = "https://movie.douban.com";
const item = (id) => `<div class="main review-item" id="r${id}">
  <header class="main-hd"><a href="https://www.douban.com/people/viewer_${id}/" class="name">看电影的人 ${id}</a><span class="main-meta">2024-05-06 21:30:05</span></header>
  <div class="main-bd"><h2><a target="_blank" href="${DB}/review/${id}/">一部慢电影 ${id}</a></h2>
  <div class="review-short" data-rid="${id}"><div class="short-content">电影用几个缓慢的镜头交代了故事的背景和主角的处境。 <a class="unfold" href="javascript:;">（展开）</a></div></div>
  <div class="full-content" hidden><div class="review-content"><p>${"乙".repeat(280)}${id}</p></div></div>
  <div class="action"><a target="_blank" href="${DB}/review/${id}/#comments" class="reply">3回应</a></div></div></div>`;
// The page's own （展开）: it shows the full text that is already in the card.
const html = (ids) => `<!doctype html><html lang="zh"><meta charset="utf-8"><div id="content"><div class="article"><div class="review-list">${ids.map(item).join("")}</div></div></div>
  <script>document.addEventListener("click", (e) => { const u = e.target.closest(".unfold"); if (!u) return; e.preventDefault(); const c = u.closest(".review-item"); c.querySelector(".full-content").hidden = false; c.querySelector(".review-short").hidden = true; });</script></html>`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--host-resolver-rules=MAP * ~NOTFOUND"] });
// `posts`: what the host says about post records. `how(id)` is how the host answers a score request for review
// `id`: "cached" (a result it already had), "partial" (the first stretch now, the rest later) or a whole new result.
async function open(ids, posts, how = () => "new") {
  const p = await browser.newPage(), said = [];
  await p.setViewport({ width: 900, height: 900 });
  p.on("pageerror", (e) => { throw e; });
  await p.exposeFunction("report", (m) => { said.push(m); });
  await p.exposeFunction("how", how);
  await p.setRequestInterception(true);
  const url = `${DB}/subject/7000001/reviews`;
  p.on("request", (r) => (r.isNavigationRequest() && r.url() === url ? r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: html(ids) }) : r.abort()));
  await p.goto(url);
  await p.evaluate((posts) => {
    const listeners = [], say = (m) => setTimeout(() => listeners.forEach((f) => f(m)), 3);
    const port = { onMessage: { addListener: (f) => listeners.push(f) }, onDisconnect: { addListener() {} }, disconnect() {},
      async postMessage(m) {
        if (m.type === "post" || m.type === "post-act") window.report(JSON.parse(JSON.stringify(m)));
        if (m.type !== "score") return;
        window.report({ type: "score", key: m.key });
        const kind = await window.how(m.paragraphs.join("").slice(-1));
        const whole = { type: "result", key: m.key, result: { pct: 50, level: "some", chars: 281 } };
        if (kind === "cached") say({ ...whole, cached: true });
        else if (kind === "partial") { say({ type: "result", key: m.key, partial: true, result: { pct: 10, level: "clear", chars: 100 } }); setTimeout(() => say(whole), 1500); }
        else say(whole);
      } };
    chrome.runtime = { id: "fixture", connect: () => { say({ type: "hello", enabled: true, posts, reason: null }); return port; }, sendMessage: async () => true, onMessage: { addListener() {} } };
  }, posts);
  await p.addScriptTag({ content: bundle });
  return { p, said };
}
const centre = (p, sel) => p.$eval(sel, (e) => { e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
const realClick = async (p, sel) => { await p.bringToFront(); const [x, y] = await centre(p, sel); await p.mouse.click(x, y); };
const done = (p, n) => p.waitForFunction((n) => [...document.querySelectorAll(".zh-douban-badge")].filter((b) => /% AI$/.test(b.textContent)).length >= n, { timeout: 20000, polling: 100 }, n);
const acts = (said) => said.filter((m) => m.type === "post-act").map((m) => `${m.post.split(":").pop()} ${m.act}`);
const posts = (said) => said.filter((m) => m.type === "post").map((m) => [m.page.id, m.page.act ?? null]).sort();
const others = async (p) => { for (const tab of await browser.pages()) if (tab !== p && tab.url() !== "about:blank") await tab.close().catch(() => {}); };
try {
  // The host says post records are off: the reviews are scored, and nothing is said about posts, whatever the
  // reader does with them.
  {
    const { p, said } = await open([1, 2], false);
    await done(p, 2); await pause(300);
    await realClick(p, "#r1 h2 a"); await pause(500); await others(p);
    await realClick(p, "#r2 .unfold"); await pause(900);
    assert.equal(said.filter((m) => m.type === "score").length, 2);
    assert.deepEqual([posts(said), acts(said)], [[], []], "posts:false: no post, no post-act");
    await p.close();
    console.log("ok - 豆瓣 with post records off says nothing about posts");
  }
  // On: a "post" for each whole result computed now; none for a result the host already had, and none for the first
  // stretch of a result that comes in two turns, only for the whole one.
  {
    const { p, said } = await open([3, 4, 5, 6, 7, 8], true, (last) => (last === "6" ? "cached" : last === "7" ? "partial" : "new"));
    await p.waitForFunction(() => document.querySelector("#r7 .zh-douban-badge")?.dataset.state === "partial", { timeout: 20000, polling: 50 });
    assert.equal(posts(said).some(([id]) => id === "7"), false, "a partial result makes no post");
    await done(p, 6); await pause(300);
    assert.deepEqual(posts(said), [["3", "folded"], ["4", "folded"], ["5", "folded"], ["7", "folded"], ["8", "folded"]], "one post per result computed now; none for the cached one");
    console.log("ok - 豆瓣 sends a post for whole results computed now, not for cached or partial ones");
    // "Expanded" is the reader's own: a script that shows the full text is not the reader…
    await p.evaluate(() => { const c = document.querySelector("#r5"); c.querySelector(".full-content").hidden = false; c.querySelector(".review-short").hidden = true; });
    await pause(1200);
    assert.deepEqual(acts(said), [], "a script removing hidden is not recorded");
    // … nor is a script that does it more than five seconds after the reader last touched the card.
    await realClick(p, "#r8 .main-meta"); await pause(5300);
    assert.equal(await p.$eval("#r8 .full-content", (e) => e.hidden), true, "that click did not expand it");
    await p.evaluate(() => { const c = document.querySelector("#r8"); c.querySelector(".full-content").hidden = false; c.querySelector(".review-short").hidden = true; });
    await pause(1200);
    assert.deepEqual(acts(said), [], "a gesture more than five seconds earlier does not count");
    // … nor is a click by a script on the page's own （展开）.
    await p.evaluate(() => document.querySelector("#r3 .unfold").click());
    await pause(1200);
    assert.deepEqual(acts(said), [], "a click made by a script is not the reader's");
    // A real click on （展开） is.
    await realClick(p, "#r4 .unfold"); await pause(1200);
    assert.deepEqual(acts(said), ["4 expanded"], "a real click on （展开）");
    // So is the keyboard: Enter on the focused （展开）.
    await p.focus("#r7 .unfold"); await p.keyboard.press("Enter"); await pause(1200);
    assert.deepEqual(acts(said), ["4 expanded", "7 expanded"], "Enter on （展开）");
    console.log("ok - 豆瓣 reports 展开 only for the reader's own click or key press in that card, within five seconds");
    await p.close();
  }
} finally { await browser.close(); }
