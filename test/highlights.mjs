// Use the real side panel and content scripts, with a deterministic worker in place of the model.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { answerHtml, answerParagraphs, answers, questionHtml, questionUrl } from "./question-fixture.mjs";

const articleUrl = "https://article.example/chinese";
const article = `<!doctype html><meta charset="utf-8"><title>读者小记</title><article>${answerParagraphs(answers[0].text)}</article>`;
const scratch = mkdtempSync(join(tmpdir(), "zhihuman-highlights-"));
const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox"] });
try {
  cpSync(new URL("../dist/", import.meta.url), scratch, { recursive: true });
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
  await zhihu.waitForSelector(`${badge}[data-state="done"]`);
  const score = await zhihu.$eval(badge, (el) => el.textContent);
  await zhihu.click(badge);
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
  await panel.evaluate(() => localStorage.setItem("outbox-v2", "pending"));
  panel.once("dialog", d => d.dismiss());
  await panel.click("#foot-clear");
  assert.ok(await panel.evaluate(() => !!localStorage.getItem("activity-v1")));
  panel.once("dialog", d => d.accept());
  await panel.click("#foot-clear");
  await panel.waitForFunction(() => !localStorage.getItem("activity-v1") && !localStorage.getItem("outbox-v2")
    && document.querySelector("#foot-count").textContent === "0", { timeout: 5000 });
  await panel.click("#foot-back");
  const job = await panel.evaluate(() => window.__zhAiDetect.job.id);
  console.log("A fresh installation starts with highlights off for article analysis and background Zhihu scoring.");

  await panel.click("#opt-hl");
  await page.waitForFunction(hasMarks, { timeout: 5000 }, articleMark);
  assert.equal(await panel.evaluate(() => window.__zhAiDetect.job.id), job);
  await zhihu.bringToFront();
  await zhihu.waitForFunction((selector) => document.querySelector(selector).title.includes("展开全文"), {}, badge);
  await zhihu.click(badge);
  await zhihu.waitForFunction(hasMarks, { timeout: 5000 }, cardMark);
  await panel.click("#opt-hl");
  assert.equal(await panel.$eval("#opt-hl", (el) => el.checked), false);
  await page.waitForFunction(() => !CSS.highlights.get("zh-ai-strong")?.size, { timeout: 5000 });
  assert.equal(await panel.$eval("#sum-hl", (el) => getComputedStyle(el).display), "none");
  await zhihu.waitForFunction(() => !CSS.highlights.get("zhai-card-strong")?.size, { timeout: 5000 });
  assert.equal(await zhihu.$eval(badge, (el) => el.textContent), score);
  assert.equal(await zhihu.$eval(badge, (el) => el.getAttribute("aria-pressed")), "false");
  await zhihu.click(badge);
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
  await zhihu.click(badge);
  assert.equal(await zhihu.evaluate(hasMarks, cardMark), false);
  await panel.click("#opt-hl");
  await zhihu.waitForFunction((selector) => document.querySelector(selector).title.includes("请在侧栏打开"), {}, badge);
  await panel.click("#opt-hl");
  await zhihu.waitForFunction((selector) => document.querySelector(selector).title.includes("展开全文"), {}, badge);
  assert.equal(await zhihu.evaluate(hasMarks, cardMark), false);
  await panel.reload();
  assert.equal(await panel.$eval("#opt-hl", (el) => el.checked), true);
  console.log("Reopening the panel keeps the preference, and re-enabling respects manual card dismissal.");
} finally {
  await browser.close();
  rmSync(scratch, { recursive: true, force: true });
}
