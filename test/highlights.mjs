// Use the real side panel and content scripts, with a deterministic worker in place of the model.
// Run twice: with the appeals list's switch off, and on, when every finished 知乎 card also carries the one-click
// appeal beside its badge. Clicking the badge's middle must still highlight, and never open the appeal.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { answerHtml, answerParagraphs, answers, questionHtml, questionUrl } from "./question-fixture.mjs";
import { appealsBoard, OFFLINE, useSite } from "./offline.mjs";

const articleUrl = "https://article.example/chinese";
const article = `<!doctype html><meta charset="utf-8"><title>读者小记</title><article>${answerParagraphs(answers[0].text)}</article>`;

for (const submit of [false, true]) {
console.log(`-- the appeals list's switch ${submit ? "on" : "off"}`);
const board = await appealsBoard({ submit });
const scratch = mkdtempSync(join(tmpdir(), "zhihuman-highlights-"));
const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
try {
  cpSync(new URL("../dist/", import.meta.url), scratch, { recursive: true });
  useSite(scratch, board.site);
  writeFileSync(join(scratch, "models", "model_manifest.json"), '{"files":[]}');
  writeFileSync(join(scratch, "worker.js"), String.raw`
    self.onmessage = ({ data: m }) => {
      if (m.type === "init") {
        postMessage({ type: "ready", modelName: "fixture", info: { backend: "wasm", threads: 1, loadMs: 0 },
          aiThreshold: 0.5, tokenThreshold: 0.5, strongThreshold: 0.9 });
      } else if (m.type === "score") {
        m.chunks.forEach((text, index) => {
          const sentences = [...text.matchAll(/[^。！？\n]+[。！？]?/g)].map((s, i) => ({
            s: s.index, e: s.index + s[0].length, mean: i === 0 ? 0.98 : 0.1,
          }));
          postMessage({ type: "chunk", job: m.job, index, ms: 1,
            result: { bodyTokens: text.length, pAi: 0.6, proportion: 0.3, sentences } });
        });
        postMessage({ type: "done", job: m.job });
      }
    };
  `);
  const id = await browser.installExtension(scratch);
  const extension = (await browser.extensions()).get(id);
  const welcome = await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/welcome.html`);
  await (await welcome.asPage()).close();
  // Nothing in this test opens the website: a click on a score that landed on the appeal entry would.
  const opened = [];
  browser.on("targetcreated", (t) => { if (/^https?:\/\/(zhihuman\.web\.app|127\.0\.0\.1)/.test(t.url())) opened.push(t.url()); });

  async function openPage(url, html) {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on("request", (r) => r.url() === url
      ? r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: html }) : r.abort());
    await page.goto(url);
    return page;
  }
  const hasMarks = (name) => (CSS.highlights.get(name)?.size ?? 0) > 0;
  const articleMark = "zh-ai-strong", cardMark = "zhai-card-strong";
  const second = answerHtml(answers[1]);
  const folded = second.replace('class="RichContent"', 'class="RichContent is-collapsed"')
    .replace("</article>", '<button class="ContentItem-more">阅读全文</button></article>');
  const zhihu = await openPage(questionUrl, questionHtml().replace(second, folded));
  const more = '[name="202"] .ContentItem-more';
  await zhihu.$eval(more, (button) => button.addEventListener("click", () => {
    button.parentElement.querySelector(".RichContent").classList.remove("is-collapsed");
    button.remove();
  }));
  const badge = '[name="201"] .zhai-badge';
  // The reader clicks the middle of the badge, as anyone would: with the switch on too, that is the badge's own (the
  // appeal entry stands outside it, and only on a hover), so it highlights and never opens the website.
  const hit = badge;
  await zhihu.waitForSelector(`${badge}[data-state="done"]`);
  if (submit) await zhihu.waitForSelector(`${badge} > .zhai-offer`, { timeout: 10000 });
  const score = await zhihu.$eval(badge, (el) => el.querySelector(".zhai-num").textContent);
  await zhihu.click(hit);
  await zhihu.waitForSelector(`${badge}[data-hint*="在网页中高亮"]`);
  assert.equal(await zhihu.evaluate(hasMarks, cardMark), false);

  const page = await openPage(articleUrl, article);
  await extension.triggerAction(page);
  const panel = await (await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/sidepanel.html`)).asPage();
  await panel.waitForSelector("#model-box[hidden]");
  assert.equal(await panel.$eval("#opt-hl", (el) => el.checked), false);
  await panel.click("#btn-page");
  await panel.waitForFunction(() => window.__zhAiDetect.job?.hl.some(Boolean), { timeout: 5000 });
  assert.equal(await page.evaluate(hasMarks, articleMark), false);
  await panel.waitForFunction(() => {
    const stats = JSON.parse(localStorage.getItem("activity-v1"));
    return stats?.sources.web === 1 && stats.sources.zhihu >= 1 && Number(document.querySelector("#today").textContent) === stats.total;
  }, { timeout: 5000 });
  await panel.click("#activity");
  assert.equal(await panel.$$eval("#calendar span", cells => cells.length), 91);
  assert.equal(await panel.$$eval("#week span", cells => cells.length), 7);
  await panel.evaluate(() => localStorage.setItem("outbox-v3", "pending"));
  // The B 站 cover results the model host keeps on this computer, each with a subtitle excerpt for a one-click appeal.
  // They are in IndexedDB (src/cover_store.js); one is put there beside what the host keeps.
  const covers = (write) => panel.evaluate(async (write) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open("zh-covers", 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("entries"); r.result.createObjectStore("meta"); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const tx = db.transaction("entries", write ? "readwrite" : "readonly"), store = tx.objectStore("entries");
    if (write) store.put({ result: { pct: 10 }, x: { text: "一段字幕摘录", sc: "head" }, at: Date.now() }, "bili:BV1xx411c7mD");
    const n = await new Promise((res) => { const r = store.count(); r.onsuccess = () => res(r.result); });
    db.close();
    return n;
  }, write);
  assert.equal(await covers(true), 1);
  panel.once("dialog", d => d.dismiss());
  await panel.click("#foot-clear");
  assert.ok(await panel.evaluate(() => !!localStorage.getItem("activity-v1")));
  assert.equal(await covers(false), 1, "not cleared when the reader says no");
  panel.once("dialog", d => d.accept());
  await panel.click("#foot-clear");
  // 「清空记录」 clears the footprint, what waits to be sent, and the B 站 cover results with their excerpts.
  await panel.waitForFunction(() => !localStorage.getItem("activity-v1") && !localStorage.getItem("outbox-v3")
    && document.querySelector("#foot-count").textContent === "0", { timeout: 5000 });
  for (let i = 0; i < 50 && await covers(false); i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(await covers(false), 0, "the cover results are cleared too");
  await panel.click("#foot-back");
  const job = await panel.evaluate(() => window.__zhAiDetect.job.id);
  console.log("A fresh installation starts with highlights off for article analysis and background Zhihu scoring.");

  await panel.click("#opt-hl");
  await page.waitForFunction(hasMarks, { timeout: 5000 }, articleMark);
  assert.equal(await panel.evaluate(() => window.__zhAiDetect.job.id), job);
  await zhihu.bringToFront();
  await zhihu.waitForFunction((selector) => document.querySelector(selector).title.includes("展开全文"), {}, badge);
  await zhihu.click(hit);
  await zhihu.waitForFunction(hasMarks, { timeout: 5000 }, cardMark);
  await panel.click("#opt-hl");
  assert.equal(await panel.$eval("#opt-hl", (el) => el.checked), false);
  await page.waitForFunction(() => !CSS.highlights.get("zh-ai-strong")?.size, { timeout: 5000 });
  assert.equal(await panel.$eval("#sum-hl", (el) => getComputedStyle(el).display), "none");
  await zhihu.waitForFunction(() => !CSS.highlights.get("zhai-card-strong")?.size, { timeout: 5000 });
  assert.equal(await zhihu.$eval(badge, (el) => el.querySelector(".zhai-num").textContent), score);
  assert.equal(await zhihu.$eval(badge, (el) => el.getAttribute("aria-pressed")), "false");
  await zhihu.click(hit);
  await zhihu.waitForSelector(`${badge}[data-hint*="在网页中高亮"]`);
  await zhihu.waitForSelector('[name="202"] .zhai-badge[data-state="done"][data-scope="excerpt"]');
  await zhihu.click(more);
  await zhihu.waitForSelector('[name="202"] .zhai-badge[data-state="done"][data-scope="full"]');
  assert.equal(await zhihu.evaluate(hasMarks, cardMark), false);
  console.log("With highlights off, Zhihu still scores cards and keeps sentences unmarked after a badge click or expansion.");

  await panel.reload();
  assert.equal(await panel.$eval("#opt-hl", (el) => el.checked), false);
  assert.equal(await page.evaluate(hasMarks, articleMark), false);
  await panel.click("#opt-hl");
  await zhihu.waitForFunction(hasMarks, { timeout: 5000 }, cardMark);
  await page.waitForFunction(hasMarks, { timeout: 5000 }, articleMark);
  await zhihu.click(hit);
  assert.equal(await zhihu.evaluate(hasMarks, cardMark), false);
  await panel.click("#opt-hl");
  await zhihu.waitForFunction((selector) => document.querySelector(selector).title.includes("请在侧栏打开"), {}, badge);
  await panel.click("#opt-hl");
  await zhihu.waitForFunction((selector) => document.querySelector(selector).title.includes("展开全文"), {}, badge);
  assert.equal(await zhihu.evaluate(hasMarks, cardMark), false);
  await panel.reload();
  assert.equal(await panel.$eval("#opt-hl", (el) => el.checked), true);
  console.log("Reopening the panel keeps the preference, and re-enabling respects manual card dismissal.");
  assert.equal(await zhihu.$$eval(".zhai-offer", (all) => all.length), submit ? 2 : 0, "the appeal entry follows the list's switch");
  // The entry came out on the hover of those clicks, and still the middle of the badge is the badge.
  assert.equal(await zhihu.$eval(badge, (b) => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).closest(".zhai-offer, .zhai-appeal"); }), null);
  assert.deepEqual(opened, [], "no click on a badge opened the website");
  assert.deepEqual([...new Set(board.log.map((x) => x.url.replace(/\?.*/, "")))].sort(), ["/appeals/index.json", "/appeals/m/2026-12.json", "/appeals/removed.json"]);
  if (submit) console.log("With the one-click appeal on the cards, a click on the middle of the badge still highlights and dismisses, and opens nothing.");
} finally {
  await browser.close();
  rmSync(scratch, { recursive: true, force: true });
  await board.close();
}
}
