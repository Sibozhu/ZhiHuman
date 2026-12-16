// When the extension checks the appeals list again (retest 1.7, 12-16), in Chrome with the built extension: the owner
// appealed 豆瓣 review 17929271 (it had been deleted once and appealed again), the website's list had it, and the
// review page refreshed well after the next check was due showed neither 「有人申诉」 nor the hover chip. The model host
// checked the list when it started and then on an hourly tick, so the test build's five minutes were an hour; only a
// side panel just opened checked when due. Here the list changes while the browser runs and no side panel is opened:
// the pages already showing a score are told once the next check is due, and pages refreshed after it show it too.
//
// The check's period is shortened in this copy of dist/ (EVERY_MS, two seconds) so that "due" comes within the test;
// nothing else is changed. A deterministic worker stands in for the model. Run after `npm run build`.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { answers, questionHtml } from "./question-fixture.mjs";
import { appealKey, listHash, postFromUrl, TEXT } from "../src/appeal_rules.js";
import { appealsBoard, OFFLINE, useSite } from "./offline.mjs";

const EVERY = 2000;
const REVIEW = "https://movie.douban.com/review/17929271/", LIST = "https://movie.douban.com/subject/108/reviews";
const ANSWER = "https://www.zhihu.com/question/987654321/answer/201";
// The review's hash as the website's list file has it (appeals/m/2026-12.json, published 12-16 00:46 UTC), and
// the other entry of that file.
const REVIEW_HASH = "b717d1f6ea13", OTHER = "8173b2da72bf";

// The 豆瓣 review page asks for the key the board uses, whichever address it was read by.
for (const url of [REVIEW, "https://movie.douban.com/review/17929271", "https://movie.douban.com/review/17929271/?from=subject",
  "https://www.douban.com/review/17929271/", "https://book.douban.com/review/017929271/", "https://m.douban.com/movie/review/17929271/"]) {
  assert.equal(appealKey(postFromUrl(url)), "douban:www:17929271", url);
}
assert.equal(listHash("douban:www:17929271"), REVIEW_HASH);
console.log("ok   豆瓣 review 17929271 by any of its addresses is douban:www:17929271, the hash the website's list has");

const sha12 = (t) => createHash("sha256").update(t).digest("hex").slice(0, 12);
// The files of a list as publish-index writes them, from hashes.
function files({ month, removed = [] }) {
  const m = JSON.stringify({ format: 1, month: "2026-12", h: [...month].sort() }), r = JSON.stringify({ format: 1, h: [...removed].sort() });
  return { "/appeals/index.json": JSON.stringify({ format: 1, updated: "2026-12-16T00:46:00Z", submit: true, months: { "2026-12": sha12(m) }, removed: sha12(r) }),
    [`/appeals/m/2026-12.json?h=${sha12(m)}`]: m, [`/appeals/removed.json?h=${sha12(r)}`]: r };
}
// Before: the review deleted (its hash in removed.json). After: appealed again, and a 知乎 answer appealed too.
const before = files({ month: [OTHER, REVIEW_HASH], removed: [REVIEW_HASH] });
const after = files({ month: [OTHER, REVIEW_HASH, listHash("zhihu:answer:201")] });
const stand = await appealsBoard({ files: before });

const guest = '<div id="db-global-nav"><div class="top-nav-info"><a href="https://accounts.douban.com/passport/login">登录/注册</a></div></div>';
const member = '<div id="db-global-nav"><div class="top-nav-info">我的账号</div></div>';
const body = "影片用了持久而安静的铺垫，把人物的犹豫写得具体可信。" + "结尾有足够的余地去想象。".repeat(20);
const review = (nav) => `<!doctype html>${nav}<div id="content"><h1><span property="v:summary">测试长评</span></h1><div id="link-report">
  <div class="review-content"><p>${body}</p></div></div><div id="comments">评论</div></div>`;
const list = `<!doctype html><html lang="zh"><meta charset="utf-8"><div id="content"><div class="article"><div class="review-list">
  <div class="main review-item" id="card"><div class="main-bd"><h2><a href="/review/17929271/">测试影评</a></h2>
  <div class="review-short"><div class="short-content">电影用几个缓慢的镜头交代了故事的背景。 <a class="unfold" href="#">（展开）</a></div></div>
  <div class="full-content" hidden style="visibility: hidden"><div class="review-content"><p>${"乙".repeat(230)}</p></div></div></div></div></div></div></div></html>`;
let signedIn = true;
const html = (url) => (url === REVIEW ? review(signedIn ? member : guest) : url === LIST ? list : url === ANSWER ? questionHtml([answers[0]]) : null);
const BADGE = { [REVIEW]: ["#content h1 > .zh-douban-badge", "zh-douban"], [LIST]: ["#card .zh-douban-badge", "zh-douban"], [ANSWER]: ['[name="201"] .zhai-badge', "zhai"] };

const scratch = mkdtempSync(join(tmpdir(), "zhihuman-appeals-due-"));
const started = Date.now();
const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
try {
  cpSync(new URL("../dist/", import.meta.url), scratch, { recursive: true });
  useSite(scratch, stand.site);
  for (const f of ["offscreen.js", "sidepanel.js"]) {
    const t = readFileSync(join(scratch, f), "utf8"), period = /var EVERY_MS = [^;\n]+;/;
    assert.match(t, period, `${f} has the check's period`);
    writeFileSync(join(scratch, f), t.replace(period, `var EVERY_MS = ${EVERY};`));
  }
  writeFileSync(join(scratch, "models", "model_manifest.json"), '{"files":[]}');
  writeFileSync(join(scratch, "worker.js"), String.raw`
    self.onmessage = ({ data: m }) => {
      if (m.type === "init") postMessage({ type: "ready", modelName: "fixture", info: { backend: "wasm", threads: 1, loadMs: 0 }, aiThreshold: 0.5, tokenThreshold: 0.5, strongThreshold: 0.9 });
      else if (m.type === "score") {
        m.chunks.forEach((text, index) => postMessage({ type: "chunk", job: m.job, index, ms: 1, result: { bodyTokens: text.length, pAi: 0.6, proportion: 0.3, sentences: [{ s: 0, e: 5, mean: 0.98 }] } }));
        postMessage({ type: "done", job: m.job });
      }
    };`);
  const id = await browser.installExtension(scratch);
  const welcome = await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/welcome.html`);
  await (await welcome.asPage()).close();
  const panels = () => browser.targets().filter((t) => t.url() === `chrome-extension://${id}/sidepanel.html`).length;

  async function tab(url) {
    const p = await browser.newPage();
    await p.setViewport({ width: 1000, height: 900 });
    await p.setRequestInterception(true);
    p.on("request", (r) => { const h = html(r.url()); if (h) r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: h }); else r.abort(); });
    await p.goto(url);
    return p;
  }
  // The badge of the post on `p` once it has its score (a 豆瓣 page works on the tab in front only): its 「有人申诉」
  // and the chip's words.
  async function scored(p, url) {
    const [badge] = BADGE[url];
    await p.bringToFront();
    await p.waitForSelector(`${badge}[data-state="done"]`, { timeout: 15000 });
    return look(p, url);
  }
  const look = (p, url) => { const [badge, prefix] = BADGE[url]; return p.$eval(badge, (b, prefix) => ({ appeal: b.querySelector(`.${prefix}-appeal`)?.textContent ?? null, chip: b.querySelector(`.${prefix}-offer`)?.textContent ?? null }), prefix); };
  const told = (p, url, timeout) => p.waitForSelector(`${BADGE[url][0]} > .${BADGE[url][1]}-appeal`, { timeout });
  // An appealed post has one entry, 「有人申诉」 (the owner's decision of 12-16): no 「申诉」 beside it.
  const NONE = { appeal: null, chip: "申诉" }, SEEN = { appeal: TEXT.appealed, chip: null };

  const r = await tab(REVIEW);
  assert.deepEqual(await scored(r, REVIEW), NONE, "deleted: not on the list");
  const z = await tab(ANSWER);
  assert.deepEqual(await scored(z, ANSWER), NONE);
  await new Promise((res) => setTimeout(res, 300));
  assert.deepEqual(await look(r, REVIEW), NONE);

  // The review appealed again, an answer appealed: the list changes on the website while the pages stay open.
  stand.files = after;
  const asked = stand.log.length;
  await told(z, ANSWER, 4 * EVERY + 5000);
  assert.deepEqual(await look(z, ANSWER), SEEN, "the 知乎 answer already showing its score is told");
  await r.bringToFront();
  await told(r, REVIEW, 5000);
  assert.deepEqual(await look(r, REVIEW), SEEN, "the 豆瓣 review (signed in) already showing its score is told");
  assert.equal(panels(), 0, "no side panel was opened");
  assert.ok(stand.log.slice(asked).some((x) => x.url === "/appeals/index.json"), "the index was asked for again");
  console.log("ok   the list changes while the pages stay open, with no side panel: once the check is due, the 知乎 answer and the 豆瓣 review are told 「有人申诉」, which takes the place of the chip 「申诉」");

  // Refreshed (the owner's steps), signed out too, and a list page linking the review.
  await r.reload();
  assert.deepEqual(await scored(r, REVIEW), SEEN, "refreshed, signed in");
  signedIn = false;
  await r.reload();
  assert.deepEqual(await scored(r, REVIEW), SEEN, "refreshed, signed out");
  const l = await tab(LIST);
  assert.deepEqual(await scored(l, LIST), SEEN, "the list's card of the review");
  await z.reload();
  assert.deepEqual(await scored(z, ANSWER), SEEN, "the answer refreshed");
  console.log("ok   refreshed afterwards: the review signed in and out, a list card linking it and the answer all show 「有人申诉」 and no 「申诉」");

  // Asked again when due, not more: the index at most once per period and a little (the pages' lookups start nothing
  // within the period), month files only when their checksum changed; never with cookies or a referrer.
  const span = (Date.now() - started) / EVERY, index = stand.log.filter((x) => x.url === "/appeals/index.json").length;
  assert.ok(index >= 2 && index <= Math.ceil(span) + 1, `${index} index requests in ${span.toFixed(1)} periods`);
  assert.equal(stand.log.filter((x) => x.url.startsWith("/appeals/m/")).length, 2, "each month file once, by its checksum");
  for (const { headers } of stand.log) { assert.equal(headers.cookie, undefined); assert.equal(headers.referer, undefined); }
  console.log(`ok   the index asked for ${index} times in ${span.toFixed(1)} periods, the month files once per checksum, without cookies or referrer`);
} finally {
  await browser.close();
  await stand.close();
  rmSync(scratch, { recursive: true, force: true });
}
