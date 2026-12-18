// The appeals board's parts of the extension, all the way through the real extension in Chrome: the model host and
// the side panel download the public list from a stand-in website; a 知乎 answer's badge has 「有人申诉」 (on a hover)
// once the list is there, also when it arrives after the score; the side panel shows the same link and, when the list's switch is
// on, 「认为误报？去申诉」, which the background opens as /review/new/#d=… without any request. A deterministic worker
// stands in for the model. Run after `npm run build`.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { answers, questionHtml } from "./question-fixture.mjs";
import { checkHandoff, decodeHandoff, excerptFromStart, TEXT } from "../src/appeal_rules.js";
import { appealsBoard, boardFiles, OFFLINE, useSite } from "./offline.mjs";

// The first index answers late, so that the answer's score is shown before the list is there.
const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const model = JSON.parse(readFileSync(new URL("../models_ms/inference_config.json", import.meta.url), "utf8")).name;
let slowIndex = 1500;
const stand = await appealsBoard({ keys: ["zhihu:answer:201"], submit: true,
  delay: (url) => { const wait = url === "/appeals/index.json" ? slowIndex : 0; if (wait) slowIndex = 0; return wait; } });
const log = stand.log;

const scratch = mkdtempSync(join(tmpdir(), "zhihuman-appeals-"));
// zhihuman.web.app itself is never reached (nor any other website): the pages it would open are only looked at as
// addresses.
const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
try {
  cpSync(new URL("../dist/", import.meta.url), scratch, { recursive: true });
  // The extension's own pages fetch the list from the website the build names: here, the stand-in.
  useSite(scratch, stand.site);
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

  // The appealed answer's entry (the owner's decisions of 12-15, design A, and of 12-16): one chip, 「有人申诉」, hidden
  // until the pointer rests on the badge (150 ms) or the keyboard is on it, sliding out beside the badge, never over
  // its own box: a click anywhere on the badge stays the badge's. No 「申诉」 beside it, and nothing at rest.
  const seen = `${badge} > .zhai-appeal`;
  assert.equal(await page.$(`${badge} > .zhai-offer`), null, "one entry for an appealed post: 「有人申诉」");
  const look = (chip) => page.$eval(chip, (a) => { const c = getComputedStyle(a), r = a.getBoundingClientRect(), b = a.parentElement.getBoundingClientRect();
    return { shown: c.scale !== "0", opacity: Number(c.opacity), clear: r.right <= b.left || r.left >= b.right, height: r.height, side: a.parentElement.dataset.zhSide }; });
  await page.mouse.move(0, 0);
  await page.waitForFunction((sel) => getComputedStyle(document.querySelector(sel)).scale === "0", { timeout: 2000 }, seen);
  assert.deepEqual([(await look(seen)).shown, await page.$eval(seen, (a) => { const r = a.getBoundingClientRect(); return r.width * r.height; })], [false, 0], "nothing of 「有人申诉」 on screen at rest");
  assert.deepEqual(await page.$eval(seen, (a) => [a.textContent, a.title, a.getAttribute("role"), a.getAttribute("href"), a.className]), [TEXT.appealed, TEXT.appealedTip, "link", null, "zhai-appeal zh-chip"]);
  // The middle of the badge is the badge's own (its score).
  const middle = await page.$eval(badge, (b) => { const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).closest(".zhai-offer, .zhai-appeal") === null, middle), true);
  await page.mouse.move(...middle);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal((await look(seen)).shown, false, "a pointer passing over does not bring it out");
  await page.waitForFunction((sel) => getComputedStyle(document.querySelector(sel)).scale === "1", { timeout: 2000 }, seen);
  await new Promise((r) => setTimeout(r, 250));
  const out = await look(seen);
  assert.deepEqual([out.opacity, out.clear, out.side], [1, true, "start"], "out beside the badge, toward the card's inside (left of a right-aligned badge)");
  assert.ok(out.height >= 20, `${out.height} px tall, and its click target 24 px or more`);
  assert.ok(await page.$eval(seen, (a) => { const r = a.getBoundingClientRect(), before = getComputedStyle(a, "::before"); return r.height + parseFloat(before.top) * -1 + parseFloat(before.bottom) * -1 >= 24; }));
  // The pointer leaves for the chip across the gap: it stays (300 ms), and the click opens the answer's appeal page.
  const at = await page.$eval(seen, (a) => { const r = a.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.mouse.move(at[0] + 30, at[1], { steps: 3 });
  await page.mouse.move(...at, { steps: 3 });
  await page.mouse.click(...at);
  assert.equal(await waitOpened(1), "https://zhihuman.web.app/review/zhihu/answer/201");
  await page.bringToFront();
  // Gone 300 ms after the pointer leaves; hidden, no pointer reaches it.
  await page.mouse.move(0, 0);
  await page.waitForFunction((sel) => getComputedStyle(document.querySelector(sel)).scale === "0", { timeout: 2000 }, seen);
  assert.equal(await page.$eval(seen, (a) => { const r = a.getBoundingClientRect(); return r.width * r.height; }), 0, "hidden, it covers nothing");
  // The keyboard: on the badge the chip comes out at once, the next Tab is on it, Escape goes back, Enter opens.
  await page.focus(badge);
  await page.keyboard.down("Shift"); await page.keyboard.press("Tab"); await page.keyboard.up("Shift");
  await page.keyboard.press("Tab"); // the badge, by the keyboard, as :focus-visible wants
  assert.equal(await page.evaluate(() => document.activeElement.className), "zhai-badge");
  assert.equal((await look(seen)).shown, true, "the keyboard on the badge shows it");
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal((await look(seen)).shown, true, "and keeps it out");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.className), "zhai-appeal zh-chip");
  // Shift+Tab from what follows (here a button after the answer) comes back to it, then the badge.
  await page.evaluate(() => document.body.append(Object.assign(document.createElement("button"), { id: "after", textContent: "后面" })));
  await page.$eval("#after", (b) => b.focus());
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal((await look(seen)).shown, false, "the keyboard gone, the chip is gone");
  const back = [];
  for (let i = 0; i < 2; i++) {
    await page.keyboard.down("Shift"); await page.keyboard.press("Tab"); await page.keyboard.up("Shift");
    back.push(await page.evaluate(() => document.activeElement.closest("[name]")?.getAttribute("name") + " " + document.activeElement.className));
    if (i === 0) assert.equal((await look(seen)).shown, true, "Shift+Tab onto the chip shows it");
  }
  assert.deepEqual(back, ["201 zhai-appeal zh-chip", "201 zhai-badge"], "Shift+Tab: the chip, the badge");
  await page.$eval("#after", (b) => b.remove());
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.className), "zhai-appeal zh-chip");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.className), "zhai-badge", "Escape: back on the badge");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  assert.equal(await waitOpened(2), "https://zhihuman.web.app/review/zhihu/answer/201");
  await page.bringToFront();
  console.log("ok   the appealed answer's card: at rest the badge is its score; one chip, 「有人申诉」, comes out beside it on a 150 ms hover or the keyboard and goes 300 ms after; no 「申诉」 or 「我也申诉」; the background opens the answer's appeal page");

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
  assert.deepEqual(d, { v: 1, url: "https://www.zhihu.com/answer/201", text: excerptFromStart(job.body), s: job.pct, sc: "full", m: model, x: version });
  assert.ok(job.body.startsWith(d.text) && d.text.length > 0);
  assert.equal(checkHandoff(d).ok, true);
  assert.deepEqual(await panel.evaluate(() => window.__fetches), [], "the panel made no request");
  assert.equal(log.length, before, "nothing reached the website");
  await panel.click("#appeal-seen");
  assert.equal(await waitOpened(4), "https://zhihuman.web.app/review/zhihu/answer/201");
  console.log("ok   side panel: 「有人申诉」 and 「认为误报？去申诉」; the button opens /review/new/#d= with the post's address, the excerpt from the start, the score, scope, model and version, and no request");

  // A question page lists its answers: the panel shows each finished one with its own entries, always shown.
  const qUrl = "https://www.zhihu.com/question/987654321", pUrl = `${qUrl}/answer/202`;
  const qPage = await browser.newPage();
  await qPage.setRequestInterception(true);
  qPage.on("request", (r) => ([qUrl, pUrl].includes(r.url()) ? r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: questionHtml(answers) }) : r.abort()));
  await qPage.goto(qUrl);
  await qPage.waitForSelector('[name="201"] .zhai-badge[data-state="done"] > .zhai-appeal', { timeout: 10000 });
  await qPage.waitForSelector('[name="202"] .zhai-badge[data-state="done"] > .zhai-offer', { timeout: 10000 });
  await qPage.bringToFront();
  // An answer nobody appealed: its one chip is 「申诉」, the one-click appeal (decision 21), beside the finished score.
  // The model host made it, the background checks it again and opens it; nothing is sent, and the page's DOM never
  // holds its address. Nothing of it at rest; its label and tip keep the shared words.
  const offer = '[name="202"] .zhai-badge > .zhai-offer', other = '[name="202"] .zhai-badge';
  assert.deepEqual(await qPage.$$eval(`${other} > .zh-chip`, (els) => els.map((a) => a.className)), ["zhai-offer zh-chip"], "one entry: 「申诉」");
  await qPage.mouse.move(0, 0);
  await qPage.waitForFunction((sel) => getComputedStyle(document.querySelector(sel)).scale === "0", { timeout: 2000 }, offer);
  assert.deepEqual(await qPage.$eval(offer, (a) => [a.textContent, a.getAttribute("aria-label"), a.title, a.getAttribute("role"), a.getAttribute("href"), a.getBoundingClientRect().width]),
    ["申诉", TEXT.appealButton, TEXT.appealGoTip, "link", null, 0]);
  assert.doesNotMatch(await qPage.content(), /review\/new|#d=/, "the one-click appeal's address is not in the page");
  assert.deepEqual(await qPage.$eval(offer, (a) => a.getAttributeNames().sort()), ["aria-label", "class", "role", "tabindex", "title"]);
  await qPage.hover(other);
  await qPage.waitForFunction((sel) => getComputedStyle(document.querySelector(sel)).opacity === "1", { timeout: 2000 }, offer);
  const quiet = log.length;
  await qPage.click(offer);
  const card = await waitOpened(5);
  assert.match(card, /^https:\/\/zhihuman\.web\.app\/review\/new\/#d=[A-Za-z0-9_-]+$/);
  const c = decodeHandoff(card.split("#")[1]);
  const num = await qPage.$eval(`${other} .zhai-num`, (n) => n.textContent);
  assert.deepEqual({ ...c, text: null }, { v: 1, url: "https://www.zhihu.com/answer/202", text: null, s: Number(num.replace(/\D+/g, "")), sc: "full", m: model, x: version });
  assert.ok(answers[1].text.startsWith(c.text) && c.text.length >= 20, "from the start of the answer");
  assert.equal(checkHandoff(c).ok, true);
  assert.equal(log.length, quiet, "nothing reached the website");
  await qPage.bringToFront();
  await qPage.mouse.move(0, 0);
  console.log("ok   an answer nobody appealed: one chip, 「申诉」, on a hover; the background opens /review/new/#d= with its address, the excerpt from the start, its score and scope, and no request");
  await panel.click("#btn-page");
  await panel.waitForFunction(() => document.querySelectorAll("#answer-list li button.appeal").length === 2, { timeout: 10000 });
  const rows = await panel.$$eval("#answer-list li", (lis) => lis.map((li) => ({ key: li.dataset.key, who: li.querySelector(".who").textContent, pct: li.querySelector(".pct").textContent,
    seen: li.querySelector("a.appeal")?.textContent ?? null, go: li.querySelector("button.appeal")?.textContent ?? null, shown: li.querySelector("button.appeal")?.getClientRects().length > 0 })));
  const scores = await qPage.$$eval(".zhai-badge .zhai-num", (ns) => ns.map((n) => n.textContent));
  assert.deepEqual(rows.slice(0, 2), [
    { key: "answer:201", who: `${answers[0].name} 的回答`, pct: scores[0], seen: TEXT.appealed, go: TEXT.appealButton, shown: true },
    { key: "answer:202", who: `${answers[1].name} 的回答`, pct: scores[1], seen: null, go: TEXT.appealButton, shown: true },
  ]);
  assert.match(await panel.$eval("#status", (s) => s.textContent), /^已加载 3 条回答，结果标在各回答的作者信息旁/);
  // The page reports its answers after every change it sees (a click on a badge, a node added): the rows that did not
  // change are not drawn again, and the keyboard stays on the entry it was on.
  await panel.focus("#answer-list li:nth-child(2) button.appeal");
  await panel.evaluate(() => { window.__on = document.activeElement; window.__redrawn = 0; new MutationObserver((m) => { window.__redrawn += m.length; }).observe(document.getElementById("answer-list"), { childList: true, subtree: true, characterData: true }); });
  await qPage.click('[name="201"] .zhai-badge');
  await qPage.evaluate(() => document.body.append(Object.assign(document.createElement("p"), { textContent: "一段新加的内容" })));
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual(await panel.evaluate(() => [window.__on.isConnected, document.activeElement === window.__on, window.__redrawn]), [true, true, 0], "the list is not drawn again, the keyboard stays");
  await qPage.click('[name="201"] .zhai-badge'); // the highlights off again
  const listed = log.length;
  await panel.evaluate(() => document.querySelectorAll("#answer-list li")[1].querySelector("button.appeal").click());
  const second = decodeHandoff((await waitOpened(6)).split("#")[1]);
  assert.deepEqual([second.url, second.sc, second.s, checkHandoff(second).ok], ["https://www.zhihu.com/answer/202", "full", Number(scores[1].replace(/\D+/g, "")), true]);
  assert.ok(answers[1].text.startsWith(second.text));
  await panel.evaluate(() => document.querySelector("#answer-list li a.appeal").click());
  assert.equal(await waitOpened(7), "https://zhihuman.web.app/review/zhihu/answer/201");
  assert.equal(log.length, listed, "nothing reached the website");
  console.log("ok   side panel on a question page: each answer with its score and its own entries, always shown; each opens that answer's hand-off or appeal page");

  // An answer's own address with more answers below it (as 知乎 always shows): the panel reads that one answer, as
  // a single post, with its result and its entry.
  await qPage.bringToFront();
  await qPage.goto(pUrl);
  await qPage.waitForSelector('[name="202"] .zhai-badge[data-state="done"]', { timeout: 10000 });
  await panel.click("#btn-page");
  await panel.waitForSelector("#appeal-go:not([hidden])", { timeout: 10000 });
  assert.equal(await panel.$eval("#answer-list", (l) => l.hidden), true);
  await panel.click("#appeal-go");
  const permalink = decodeHandoff((await waitOpened(8)).split("#")[1]);
  assert.equal(permalink.url, "https://www.zhihu.com/answer/202");
  assert.ok(answers[1].text.startsWith(permalink.text));
  await qPage.close();
  await page.bringToFront();
  console.log("ok   side panel on an answer's own address with more answers listed: that answer alone, with its result and 「认为误报？去申诉」");

  // The list was asked for once for every page: its three files, without cookies or a referrer.
  assert.deepEqual(log.map((x) => x.url.replace(/\?h=.*/, "?h=")), ["/appeals/index.json", "/appeals/m/2026-12.json?h=", "/appeals/removed.json?h="]);
  for (const { headers } of log) { assert.equal(headers.cookie, undefined); assert.equal(headers.referer, undefined); }
  console.log("ok   the list is downloaded once for the host and the panel together, without cookies or referrer");

  // The switch off (publish-index --submit off): no button, the link stays.
  stand.files = boardFiles({ keys: ["zhihu:answer:201", "zhihu:answer:9"], submit: false });
  await panel.evaluate(() => new Promise((resolve) => { const r = indexedDB.deleteDatabase("zh-appeals"); r.onsuccess = r.onerror = r.onblocked = () => resolve(); }));
  await panel.reload();
  await panel.waitForSelector("#model-box[hidden]");
  await new Promise((r) => setTimeout(r, 500)); // the panel's own check of the list
  await page.bringToFront();
  await panel.click("#btn-page");
  await panel.waitForSelector("#appeal-seen:not([hidden])", { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(await panel.$$eval("#appeal-go, #appeal-form", (els) => els.map((e) => e.hidden)), [true, true], "no button while the switch is off");
  // The model host hears of the new list from the panel: the appealed card keeps its one entry, 「有人申诉」.
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(await page.$$eval(`${badge} > .zh-chip`, (els) => els.map((a) => a.className)), ["zhai-appeal zh-chip"]);
  assert.equal(log.at(-3).url, "/appeals/index.json");
  console.log("ok   with the list's switch off there is no 「认为误报」 button; the 「有人申诉」 link stays");
} finally {
  await browser.close();
  await stand.close();
  rmSync(scratch, { recursive: true, force: true });
}
