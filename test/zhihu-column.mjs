// 知乎专栏 access is part of the 知乎 switch: no separate link. Switching 知乎 on asks for www.zhihu.com and
// zhuanlan.zhihu.com in that click; a reader who never touches the switch is asked once, by 「检测当前页面」 on a
// column article. Real Chrome, real side panel and content scripts, a deterministic worker in place of the model.
//
// A headless browser cannot answer Chrome's permission prompt, so the panel's permissions API is wrapped. The wrapper
// writes down what was asked and whether a click was under way, and still hands every request to Chrome, which
// refuses one made outside a click (for zhuanlan.zhihu.com it asks for www.zhihu.com instead, which Chrome grants
// without a prompt). Then it answers as the test says the reader did. Where the reader is to say yes, the copy of the
// extension holds zhuanlan.zhihu.com from the start, and the panel is told it is not granted until that yes.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { answerParagraphs, answers, questionHtml, questionUrl } from "./question-fixture.mjs";
import { OFFLINE } from "./offline.mjs";

const COLUMN = "https://zhuanlan.zhihu.com/*", WWW = "https://www.zhihu.com/*";
const articleUrl = "https://zhuanlan.zhihu.com/p/245";
const articleHtml = `<!doctype html><meta charset="utf-8"><title>专栏文章</title><div class="Post-Main"><h1 class="Post-Title">文章标题</h1><div class="Post-RichText">${answerParagraphs(answers[0].text)}</div></div>`;

// Runs in the panel before its own scripts. State lives in localStorage, so it survives a reload of the panel.
function prompt() {
  const COLUMN = "https://zhuanlan.zhihu.com/*", key = "test-prompt";
  const state = () => JSON.parse(localStorage.getItem(key) ?? '{"answer":false,"granted":false,"log":[]}');
  const save = (s) => localStorage.setItem(key, JSON.stringify(s));
  const { permissions } = chrome, request = permissions.request.bind(permissions), contains = permissions.contains.bind(permissions);
  permissions.request = (p) => {
    const s = state(); s.log.push({ origins: p.origins, gesture: navigator.userActivation.isActive }); save(s);
    if (!p.origins?.includes(COLUMN)) return request(p);
    // Chrome's own check: it throws outside a click.
    return request({ origins: ["https://www.zhihu.com/*"] }).then((ok) => {
      const t = state(); t.granted = t.granted || (ok && t.answer); save(t); return ok && t.answer;
    });
  };
  permissions.contains = (p) => p.origins?.includes(COLUMN) ? Promise.resolve(state().granted) : contains(p);
}
const said = (panel) => panel.evaluate(() => JSON.parse(localStorage.getItem("test-prompt") ?? '{"log":[]}'));
const answer = (panel, yes) => panel.evaluate((yes) => {
  const s = JSON.parse(localStorage.getItem("test-prompt") ?? '{"answer":false,"granted":false,"log":[]}');
  s.answer = yes; localStorage.setItem("test-prompt", JSON.stringify(s));
}, yes);
const registered = (panel) => panel.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id));

// held: the copy holds zhuanlan.zhihu.com, for a reader who says yes; otherwise it is as every reader gets it.
async function launch({ held }) {
  const scratch = mkdtempSync(join(tmpdir(), "zh-column-"));
  cpSync(new URL("../dist/", import.meta.url), scratch, { recursive: true });
  const path = join(scratch, "manifest.json"), manifest = JSON.parse(readFileSync(path));
  // What every reader gets: zhuanlan.zhihu.com is not a required site, and www.zhihu.com is.
  assert.ok(!manifest.host_permissions.includes(COLUMN) && manifest.host_permissions.includes(WWW));
  assert.ok(manifest.optional_host_permissions.includes("<all_urls>"));
  if (held) manifest.host_permissions.push(COLUMN);
  writeFileSync(path, JSON.stringify(manifest));
  writeFileSync(join(scratch, "models", "model_manifest.json"), '{"files":[]}');
  writeFileSync(join(scratch, "worker.js"), String.raw`
    self.onmessage = ({ data: m }) => {
      if (m.type === "init") postMessage({ type: "ready", modelName: "fixture", info: { backend: "wasm", threads: 1, loadMs: 0 }, aiThreshold: 0.5, tokenThreshold: 0.5, strongThreshold: 0.9 });
      else if (m.type === "score") {
        m.chunks.forEach((text, index) => postMessage({ type: "chunk", job: m.job, index, ms: 1,
          result: { bodyTokens: text.length, pAi: 0.6, proportion: 0.3, sentences: [{ s: 0, e: text.length, mean: 0.98 }] } }));
        postMessage({ type: "done", job: m.job });
      }
    };`);
  const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
  const id = await browser.installExtension(scratch);
  await (await (await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/welcome.html`)).asPage()).close();
  const open = async (url, html) => {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on("request", (r) => r.url() === url ? r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: html })
      : r.url() === "https://www.zhihu.com/" ? r.respond({ status: 200, contentType: "text/html", body: "<!doctype html>" }) : r.abort());
    await page.goto(url);
    return page;
  };
  // The extension updated in place: the same folder loaded again under a higher version (Chrome reports "update").
  const update = async () => {
    const next = JSON.parse(readFileSync(path));
    next.version = next.version.replace(/\d+$/, (n) => String(Number(n) + 1));
    writeFileSync(path, JSON.stringify(next));
    assert.equal(await browser.installExtension(scratch), id);
    return next.version;
  };
  const worker = async () => (await browser.waitForTarget((t) => t.type() === "service_worker" && t.url() === `chrome-extension://${id}/background.js`)).worker();
  return { browser, id, extension: (await browser.extensions()).get(id), open, update, worker, done: async () => { await browser.close(); rmSync(scratch, { recursive: true, force: true }); } };
}

// 1. The switch: the link is gone, switching 知乎 on asks for both sites, and a refusal leaves www.zhihu.com working.
{
  const { id, open, done, browser } = await launch({ held: true });
  try {
    const panel = await browser.newPage();
    const errors = []; panel.on("pageerror", (e) => errors.push(e.message));
    await panel.evaluateOnNewDocument(prompt);
    await panel.setViewport({ width: 360, height: 700 });
    await panel.goto(`chrome-extension://${id}/sidepanel.html`);
    await panel.click("#platforms");
    await panel.waitForFunction(() => document.querySelector("#feed-note").textContent === "回答 · 文章");
    assert.equal(await panel.$("#column-access"), null, "no 「授权专栏文章页」 link");
    assert.equal(await panel.$$eval("#zhihu-row button, #zhihu-row a", (els) => els.length), 0, "nothing in the 知乎 row but its switch");
    assert.ok(!(await panel.$eval("#feed-row", (el) => el.textContent)).includes("授权专栏"));
    assert.equal(await panel.$eval("#opt-feed", (el) => el.checked), true);
    assert.deepEqual((await said(panel)).log, [], "opening the panel asks for nothing");

    // Off: nothing is asked for, and nothing is taken away.
    await panel.click("#opt-feed");
    await panel.waitForFunction(() => localStorage.getItem("feed") === "0");
    assert.deepEqual((await said(panel)).log, []);

    // On, and the reader declines: the switch stays on, and the answers on www.zhihu.com are scored.
    await answer(panel, false);
    await panel.click("#opt-feed");
    await panel.waitForFunction(() => JSON.parse(localStorage.getItem("test-prompt")).log.length === 1);
    assert.deepEqual((await said(panel)).log, [{ origins: [WWW, COLUMN], gesture: true }], "both 知乎 sites, in the click");
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await panel.$eval("#opt-feed", (el) => el.checked), true, "a refusal keeps 知乎 on");
    assert.equal(await panel.evaluate(() => localStorage.getItem("feed")), "1");
    assert.equal(await panel.$eval("#feed-note", (el) => el.textContent), "回答 · 文章");
    assert.deepEqual(await registered(panel), []);
    const zhihu = await open(questionUrl, questionHtml());
    await zhihu.waitForSelector('[name="201"] .zhai-badge[data-state="done"]', { timeout: 10000 });
    console.log("The 知乎 row has no link; switching it on asks for both 知乎 sites in that click; declining keeps www.zhihu.com working.");

    // Off and on again, and the reader accepts: open column articles get their badge at once.
    const article = await open(articleUrl, articleHtml);
    assert.equal(await article.$(".zhai-badge"), null);
    await panel.bringToFront();
    await panel.click("#opt-feed");
    await answer(panel, true);
    await panel.click("#opt-feed");
    await panel.waitForFunction(() => document.querySelector("#feed-note").textContent === "回答 · 文章 · 专栏");
    assert.deepEqual((await said(panel)).log, [{ origins: [WWW, COLUMN], gesture: true }, { origins: [WWW, COLUMN], gesture: true }]);
    assert.deepEqual(await registered(panel), ["zhihu-column"]);
    await article.waitForSelector(".Post-Title .zhai-badge", { timeout: 5000 });

    // Off takes nothing away (as before): the access and the registration stay, and the badges follow the switch.
    await panel.bringToFront();
    await panel.click("#opt-feed");
    await panel.waitForFunction(() => localStorage.getItem("feed") === "0");
    assert.deepEqual(await registered(panel), ["zhihu-column"]);
    assert.equal(await panel.$eval("#feed-note", (el) => el.textContent), "回答 · 文章 · 专栏");
    assert.equal((await said(panel)).log.length, 2);
    assert.ok((await said(panel)).log.every((x) => x.gesture), "never asked outside a click");
    assert.deepEqual(errors, []);
    console.log("Accepting adds the column badges to open articles; switching 知乎 off revokes nothing.");
  } finally { await done(); }
}

// 2. A reader who never touched the switch opens the panel with the toolbar icon on a column article (which also lets
// the panel see and read that one page): one sentence says 「检测当前页面」 asks; it asks once.
// `fixed`: a panel that cannot ask for optional sites (as in the Firefox build, where optionalSites is false).
async function besideArticle(held, { fixed = false } = {}) {
  const { id, open, extension, done } = await launch({ held });
  const article = await open(articleUrl, articleHtml);
  await extension.triggerAction(article); // the toolbar icon: the real side panel, beside the article
  const panel = await (await article.browser().waitForTarget((t) => t.url() === `chrome-extension://${id}/sidepanel.html`)).asPage();
  const errors = []; panel.on("pageerror", (e) => errors.push(e.message));
  await panel.evaluateOnNewDocument(prompt);
  if (fixed) await panel.evaluateOnNewDocument(() => Object.defineProperty(chrome.scripting, "registerContentScripts", { value: undefined }));
  await panel.setViewport({ width: 360, height: 700 });
  await panel.reload();
  if (!fixed) await panel.waitForSelector(hint, { timeout: 5000 });
  await panel.waitForSelector("#model-box[hidden]");
  return { article, panel, errors, done };
}
const hint = "#column-hint:not([hidden])";
{
  const { article, panel, errors, done } = await besideArticle(false);
  try {
    assert.equal(await panel.$eval("#column-hint", (el) => el.textContent), "点「检测当前页面」时会请求授权访问知乎专栏。");
    assert.deepEqual((await said(panel)).log, [], "nothing asked without a click: not on opening, not on the icon");

    // Typed text: the button checks that text, asks nothing, and the sentence is not shown.
    await panel.type("#text", "一");
    assert.equal(await panel.$eval("#column-hint", (el) => el.hidden), true);
    await panel.click("#btn-text-clear");
    await panel.waitForSelector(hint);

    // The reader declines: the article is still checked (the icon's click lets the panel read it), there are no
    // column badges, the sentence goes, and the next click asks nothing.
    await answer(panel, false);
    await panel.click("#btn-page");
    await panel.waitForFunction(() => window.__zhAiDetect?.job?.results?.some(Boolean), { timeout: 10000 });
    assert.equal(await panel.evaluate(() => window.__zhAiDetect.job.title), "专栏文章");
    assert.deepEqual((await said(panel)).log, [{ origins: [WWW, COLUMN], gesture: true }]);
    assert.equal(await panel.$eval("#column-hint", (el) => el.hidden), true);
    assert.deepEqual(await registered(panel), []);
    await panel.click("#btn-page");
    await panel.waitForFunction(() => document.body.dataset.state !== "running", { timeout: 5000 });
    assert.equal((await said(panel)).log.length, 1, "asked once");
    assert.equal(await panel.$eval("#opt-feed", (el) => el.checked), true);
    assert.equal(await article.$(".zhai-badge"), null);
    await panel.reload();
    await panel.waitForSelector("#model-box[hidden]");
    assert.equal(await panel.$eval("#column-hint", (el) => el.hidden), true, "not offered again");
    assert.deepEqual(errors, []);
    console.log("On a column article one sentence says 「检测当前页面」 asks; a reader who declines is asked once.");
  } finally { await done(); }
}
{
  const { article, panel, errors, done } = await besideArticle(true);
  try {
    // The reader accepts: the click asks, then the article is checked, and its title gets the badge.
    assert.deepEqual((await said(panel)).log, []);
    await answer(panel, true);
    await panel.click("#btn-page");
    await panel.waitForFunction(() => window.__zhAiDetect?.job?.results?.some(Boolean), { timeout: 10000 });
    assert.deepEqual((await said(panel)).log, [{ origins: [WWW, COLUMN], gesture: true }]);
    assert.equal(await panel.evaluate(() => window.__zhAiDetect.job.title), "专栏文章");
    await article.waitForSelector(".Post-Title .zhai-badge", { timeout: 5000 });
    assert.deepEqual(await registered(panel), ["zhihu-column"]);
    assert.equal(await panel.$eval("#feed-note", (el) => el.textContent), "回答 · 文章 · 专栏");
    assert.equal(await panel.$eval("#column-hint", (el) => el.hidden), true);
    // Granted, not lent by the icon: after leaving the site and coming back, the article is still read, unasked.
    await article.goto("https://www.zhihu.com/"); await article.goto(articleUrl);
    await panel.evaluate(() => { window.__zhAiDetect.job.title = ""; });
    await panel.click("#btn-page");
    await panel.waitForFunction(() => window.__zhAiDetect.job?.title === "专栏文章" && window.__zhAiDetect.job.results.some(Boolean), { timeout: 10000 });
    assert.equal((await said(panel)).log.length, 1, "granted: no second request");
    assert.deepEqual(errors, []);
    console.log("A reader who accepts has the article checked in that click and its title badged.");
  } finally { await done(); }
}

// 3. A build whose panel cannot ask for optional sites (Firefox: optionalSites is false, and the sentence is removed):
// 「检测当前页面」 on a column article asks for nothing and checks the page. Before the fix, a missing sentence read as
// one on screen, and the click asked for both 知乎 sites.
{
  const { panel, errors, done } = await besideArticle(false, { fixed: true });
  try {
    assert.equal(await panel.$("#column-hint"), null, "no sentence where nothing can be asked");
    await panel.click("#btn-page");
    await panel.waitForFunction(() => window.__zhAiDetect?.job?.results?.some(Boolean), { timeout: 10000 });
    assert.equal(await panel.evaluate(() => window.__zhAiDetect.job.title), "专栏文章");
    assert.deepEqual((await said(panel)).log, [], "no permission request");
    assert.deepEqual(errors, []);
    console.log("Where the panel cannot ask for optional sites, 「检测当前页面」 on a column article asks for nothing.");
  } finally { await done(); }
}

// 4. An update drops the scripts an extension registered itself. Where 知乎专栏 access is held, the background
// registers the column script again at once: badges on column articles without opening the side panel. Without the
// access, nothing is registered.
for (const held of [true, false]) {
  const { open, update, worker, done } = await launch({ held });
  try {
    const scripts = async () => (await worker()).evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id));
    assert.deepEqual(await scripts(), [], "nothing registered before the panel ever opened");
    await update();
    const deadline = Date.now() + 5000;
    while (held && !(await scripts()).length && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, held ? 0 : 1000));
    assert.deepEqual(await scripts(), held ? ["zhihu-column"] : [], held ? "registered again on update" : "no access: nothing registered");
    if (held) {
      const article = await open(articleUrl, articleHtml);
      await article.waitForSelector(".Post-Title .zhai-badge", { timeout: 10000 });
    }
    console.log(held ? "After an update, the column script is registered again by the background, and articles get their badge with the panel closed."
      : "After an update without 知乎专栏 access, nothing is registered.");
  } finally { await done(); }
}
