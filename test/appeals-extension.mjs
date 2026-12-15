// The appeals board's parts of the extension, all the way through the real extension in Chrome: the model host and
// the side panel download the public list from a stand-in website; a 知乎 answer shows 「有人申诉」 once the list is
// there, also when it arrives after the score; the side panel shows the same link and, when the list's switch is
// on, 「认为误报？去申诉」, which the background opens as /review/new/#d=… without any request. A deterministic worker
// stands in for the model. Run after `npm run build`.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { answers, questionHtml } from "./question-fixture.mjs";
import { checkHandoff, decodeHandoff, excerptFromStart, listHash, TEXT } from "../src/appeal_rules.js";

const sha12 = (t) => createHash("sha256").update(t).digest("hex").slice(0, 12);
function board({ keys, submit }) {
  const m = JSON.stringify({ format: 1, month: "2026-12", h: keys.map(listHash).sort() }), removed = JSON.stringify({ format: 1, h: [] });
  return { "/appeals/index.json": JSON.stringify({ format: 1, updated: "2026-12-20T08:00:00Z", submit, months: { "2026-12": sha12(m) }, removed: sha12(removed) }),
    [`/appeals/m/2026-12.json?h=${sha12(m)}`]: m, [`/appeals/removed.json?h=${sha12(removed)}`]: removed };
}
let files = board({ keys: ["zhihu:answer:201"], submit: true }), slowIndex = 1500;
const log = [];
const server = createServer((req, res) => {
  log.push({ url: req.url, headers: req.headers });
  const body = files[req.url];
  const send = () => { res.writeHead(body ? 200 : 404, { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "public, max-age=300" }); res.end(body ?? ""); };
  // The first index answers late, so that the answer's score is shown before the list is there.
  if (req.url === "/appeals/index.json" && slowIndex) { const wait = slowIndex; slowIndex = 0; setTimeout(send, wait); } else send();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${server.address().port}/`;

const scratch = mkdtempSync(join(tmpdir(), "zhihuman-appeals-"));
// zhihuman.web.app itself is never reached: the pages it would open are only looked at as addresses.
const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", "--host-resolver-rules=MAP zhihuman.web.app ~NOTFOUND"] });
try {
  cpSync(new URL("../dist/", import.meta.url), scratch, { recursive: true });
  // The extension's own pages fetch the list from the website the build names: here, the stand-in.
  for (const f of ["offscreen.js", "sidepanel.js"]) {
    const t = readFileSync(join(scratch, f), "utf8"), n = t.split('"https://zhihuman.web.app/"').length - 1;
    assert.ok(n >= 1, f);
    writeFileSync(join(scratch, f), t.replaceAll('"https://zhihuman.web.app/"', JSON.stringify(SITE)));
  }
  writeFileSync(join(scratch, "models", "model_manifest.json"), '{"files":[]}');
  writeFileSync(join(scratch, "worker.js"), String.raw`
    self.onmessage = ({ data: m }) => {
      if (m.type === "init") postMessage({ type: "ready", modelName: "fixture", info: { backend: "wasm", threads: 1, loadMs: 0 }, aiThreshold: 0.5, tokenThreshold: 0.5, strongThreshold: 0.9 });
      else if (m.type === "score") {
        m.chunks.forEach((text, index) => {
          const sentences = [...text.matchAll(/[^。！？\n]+[。！？]?/g)].map((s, i) => ({ s: s.index, e: s.index + s[0].length, mean: i === 0 ? 0.98 : 0.1 }));
          postMessage({ type: "chunk", job: m.job, index, ms: 1, result: { bodyTokens: text.length, pAi: 0.6, proportion: 0.3, sentences } });
        });
        postMessage({ type: "done", job: m.job });
      }
    };`);
  const id = await browser.installExtension(scratch);
  const extension = (await browser.extensions()).get(id);
  const welcome = await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/welcome.html`);
  await (await welcome.asPage()).close();
  const opened = [];
  browser.on("targetcreated", (t) => { if (t.url().startsWith("https://zhihuman.web.app/")) opened.push(t.url()); });
  const waitOpened = async (n) => { for (let i = 0; i < 100 && opened.length < n; i++) await new Promise((r) => setTimeout(r, 50)); assert.equal(opened.length, n, `opened ${n}`); return opened[n - 1]; };

  // A 知乎 answer page with one answer, as the side panel reads it whole.
  const url = "https://www.zhihu.com/question/987654321/answer/201";
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", (r) => (r.url() === url ? r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: questionHtml([answers[0]]) }) : r.abort()));
  await page.goto(url);
  const badge = '[name="201"] .zhai-badge';
  await page.waitForSelector(`${badge}[data-state="done"]`, { timeout: 10000 });
  const early = await page.$eval(badge, (b) => ({ appeal: !!b.querySelector(".zhai-appeal"), num: b.querySelector(".zhai-num").textContent }));
  assert.equal(early.appeal, false, "the score is there before the list");
  await page.waitForSelector(`${badge} > .zhai-appeal`, { timeout: 10000 });
  assert.equal(await page.$eval(badge, (b) => b.querySelector(".zhai-num").textContent), early.num, "the score is unchanged");
  console.log("ok   the list arriving after the score: the answer is told, and its score stays as it was");

  await page.click(`${badge} > .zhai-appeal`);
  assert.equal(await waitOpened(1), "https://zhihuman.web.app/review/zhihu/answer/201");
  await page.bringToFront();
  console.log("ok   「有人申诉」 opens the answer's appeal page in a new tab, through the background");

  // The card's own 「认为误报？去申诉」 (decision 21), beside the finished score: the model host made it, the
  // background checks it again and opens it; nothing is sent, and the page's DOM never holds its address.
  await page.waitForSelector(`${badge} > .zhai-offer`, { timeout: 10000 });
  assert.deepEqual(await page.$eval(`${badge} > .zhai-offer`, (a) => [a.textContent, a.title, a.getAttribute("role"), a.getAttribute("href")]), [TEXT.appealButton, TEXT.appealGoTip, "link", null]);
  assert.doesNotMatch(await page.content(), /review\/new|#d=/, "the one-click appeal's address is not in the page");
  assert.deepEqual(await page.$eval(`${badge} > .zhai-offer`, (a) => a.getAttributeNames().sort()), ["class", "role", "tabindex", "title"]);
  const quiet = log.length;
  await page.click(`${badge} > .zhai-offer`);
  const card = await waitOpened(2);
  assert.match(card, /^https:\/\/zhihuman\.web\.app\/review\/new\/#d=[A-Za-z0-9_-]+$/);
  const c = decodeHandoff(card.split("#")[1]);
  assert.deepEqual({ ...c, text: null }, { v: 1, url: "https://www.zhihu.com/answer/201", text: null, s: Number(early.num.replace(/\D+/g, "")), sc: "full", m: "laya-multilingual-zh-ai-detector-023", x: "0.23.0" });
  assert.ok(answers[0].text.startsWith(c.text) && c.text.length >= 20, "from the start of the answer");
  assert.equal(checkHandoff(c).ok, true);
  assert.equal(log.length, quiet, "nothing reached the website");
  await page.bringToFront();
  console.log("ok   the answer's card offers 「认为误报？去申诉」 beside its score; the background opens /review/new/#d= with its address, the excerpt from the start, its score and scope, and no request");

  // The side panel, on the same answer.
  await extension.triggerAction(page);
  const panel = await (await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/sidepanel.html`)).asPage();
  await panel.waitForSelector("#model-box[hidden]");
  await panel.click("#btn-page");
  await panel.waitForSelector("#appeal-go:not([hidden])", { timeout: 10000 });
  assert.equal(await panel.$eval("#appeal-seen", (a) => [a.hidden, a.textContent, a.title].join("|")), `false|${TEXT.appealed}|${TEXT.appealedTip}`);
  assert.equal(await panel.$eval("#appeal-go", (b) => b.textContent), TEXT.appealButton);
  assert.equal(await panel.$eval("#appeal-form", (p) => p.hidden), true);
  const job = await panel.evaluate(() => ({ pct: window.__zhAiDetect.job.summary.pct, body: window.__zhAiDetect.lastInput.paragraphs.join("\n") }));

  // The click: no request from the panel, none to the website; the background opens /review/new/#d=….
  const before = log.length;
  await panel.evaluate(() => { window.__fetches = []; const f = window.fetch; window.fetch = (...a) => { window.__fetches.push(String(a[0])); return f(...a); }; });
  await panel.click("#appeal-go");
  const submit = await waitOpened(3);
  assert.match(submit, /^https:\/\/zhihuman\.web\.app\/review\/new\/#d=[A-Za-z0-9_-]+$/);
  const d = decodeHandoff(submit.split("#")[1]);
  assert.deepEqual(d, { v: 1, url: "https://www.zhihu.com/answer/201", text: excerptFromStart(job.body), s: job.pct, sc: "full", m: "laya-multilingual-zh-ai-detector-023", x: "0.23.0" });
  assert.ok(job.body.startsWith(d.text) && d.text.length > 0);
  assert.equal(checkHandoff(d).ok, true);
  assert.deepEqual(await panel.evaluate(() => window.__fetches), [], "the panel made no request");
  assert.equal(log.length, before, "nothing reached the website");
  await panel.click("#appeal-seen");
  assert.equal(await waitOpened(4), "https://zhihuman.web.app/review/zhihu/answer/201");
  console.log("ok   side panel: 「有人申诉」 and 「认为误报？去申诉」; the button opens /review/new/#d= with the post's address, the excerpt from the start, the score, scope, model and version, and no request");

  // The list was asked for once for every page: its three files, without cookies or a referrer.
  assert.deepEqual(log.map((x) => x.url.replace(/\?h=.*/, "?h=")), ["/appeals/index.json", "/appeals/m/2026-12.json?h=", "/appeals/removed.json?h="]);
  for (const { headers } of log) { assert.equal(headers.cookie, undefined); assert.equal(headers.referer, undefined); }
  console.log("ok   the list is downloaded once for the host and the panel together, without cookies or referrer");

  // The switch off (publish-index --submit off): no button, the link stays.
  files = board({ keys: ["zhihu:answer:201", "zhihu:answer:9"], submit: false });
  await panel.evaluate(() => new Promise((resolve) => { const r = indexedDB.deleteDatabase("zh-appeals"); r.onsuccess = r.onerror = r.onblocked = () => resolve(); }));
  await panel.reload();
  await panel.waitForSelector("#model-box[hidden]");
  await new Promise((r) => setTimeout(r, 500)); // the panel's own check of the list
  await page.bringToFront();
  await panel.click("#btn-page");
  await panel.waitForSelector("#appeal-seen:not([hidden])", { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(await panel.$$eval("#appeal-go, #appeal-form", (els) => els.map((e) => e.hidden)), [true, true], "no button while the switch is off");
  // The model host hears of the new list from the panel: the card's entry goes too, its 「有人申诉」 stays.
  await page.waitForSelector(`${badge} > .zhai-offer`, { hidden: true, timeout: 10000 });
  assert.ok(await page.$(`${badge} > .zhai-appeal`));
  assert.equal(log.at(-3).url, "/appeals/index.json");
  console.log("ok   with the list's switch off there is no 「认为误报」 button; the 「有人申诉」 link stays");
} finally {
  await browser.close();
  server.close();
  rmSync(scratch, { recursive: true, force: true });
}
