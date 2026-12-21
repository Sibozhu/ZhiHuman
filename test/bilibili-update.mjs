// An extension update drops the scripts it registered at run time. The B 站 cover script (src/bilibili_sites.js) is
// registered again by the background on runtime.onInstalled (reason "update"), for the B 站 sites still held and only
// where the switch is on: cover badges come back without the side panel being opened. Access stays when the switch is
// turned off, and a script registered then would put 「未开启」 on every cover, so a held site alone is not enough.
// Real Chrome, offline; the switch is set the way the side panel stores it (localStorage "bili-feed").
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { BILI_SITES } from "../src/bilibili_sites.js";
import { OFFLINE } from "./offline.mjs";

const homeUrl = "https://www.bilibili.com/";
const spaceUrl = "https://space.bilibili.com/339736687";
const spaceHtml = `<!doctype html><meta charset="utf-8"><main class="space-home">
  <div class="bili-video-card"><a class="bili-cover-card" style="display:block;width:240px;height:135px"
  href="//www.bilibili.com/video/BV1xx411c7mD/"><img width="240" height="135"></a></div></main>`;
const homeHtml = `<!doctype html><meta charset="utf-8"><title>B 站</title><style>a{display:block;width:240px;height:135px}</style>
<div class="bili-video-card"><a class="bili-video-card__image--link" href="https://www.bilibili.com/video/BV1xx411c7mD"><img width="240" height="135" alt=""></a><a href="/video/BV1xx411c7mD">标题</a></div>`;

// held: the B 站 sites this copy holds (as a reader who granted them does). on: the switch, or null when never set.
async function launch({ held, on }) {
  const scratch = mkdtempSync(join(tmpdir(), "zh-bili-update-"));
  cpSync(new URL("../dist/", import.meta.url), scratch, { recursive: true });
  const path = join(scratch, "manifest.json"), manifest = JSON.parse(readFileSync(path));
  // What every reader gets: no B 站 site is required.
  assert.ok(BILI_SITES.every((s) => !manifest.host_permissions.includes(s)) && manifest.optional_host_permissions.includes("<all_urls>"));
  manifest.host_permissions.push(...held);
  writeFileSync(path, JSON.stringify(manifest));
  writeFileSync(join(scratch, "models", "model_manifest.json"), '{"files":[]}');
  const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
  const id = await browser.installExtension(scratch);
  const welcome = await (await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/welcome.html`)).asPage();
  if (on != null) await welcome.evaluate((v) => localStorage.setItem("bili-feed", v), on ? "1" : "0");
  await welcome.close();
  const worker = async () => (await browser.waitForTarget((t) => t.type() === "service_worker" && t.url() === `chrome-extension://${id}/background.js`)).worker();
  const scripts = async () => (await worker()).evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((s) => ({ id: s.id, matches: [...s.matches].sort() })));
  const host = () => browser.targets().some((t) => t.url() === `chrome-extension://${id}/offscreen.html`);
  // The extension updated in place: the same folder loaded again under a higher version (Chrome reports "update").
  const update = async () => {
    const next = JSON.parse(readFileSync(path));
    next.version = next.version.replace(/\d+$/, (n) => String(Number(n) + 1));
    writeFileSync(path, JSON.stringify(next));
    assert.equal(await browser.installExtension(scratch), id);
  };
  const open = async (url, html) => {
    const page = await browser.newPage();
    await page.setViewport({ width: 900, height: 600 });
    await page.setRequestInterception(true);
    page.on("request", (r) => r.url() === url ? r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: html }) : r.abort());
    await page.goto(url);
    return page;
  };
  return { browser, id, worker, scripts, host, update, open, done: async () => { await browser.close(); rmSync(scratch, { recursive: true, force: true }); } };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, ms = 5000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) { if (await check()) return true; await wait(100); }
  return false;
}

// 1. The switch on, all three sites held: registered again for the three, and a cover gets its badge with the side
// panel never opened. 2. An older installation that holds www only: registered for www only, nothing asked.
for (const held of [BILI_SITES, BILI_SITES.slice(0, 1)]) {
  const { scripts, worker, browser, id, update, open, done } = await launch({ held, on: true });
  try {
    assert.deepEqual(await scripts(), [], "nothing registered before the update (the panel never opened)");
    const before = await open(spaceUrl, spaceHtml);
    assert.equal(await before.$(".zhb-badge"), null);
    await update();
    assert.ok(await until(async () => (await scripts()).length > 0), "registered again on update");
    assert.deepEqual(await scripts(), [{ id: "bili-feed", matches: [...held].sort() }], "for the sites held, no others");
    const badge = async () => (await worker()).evaluate(() => chrome.action.getBadgeText({}));
    if (held.length === 1) {
      assert.ok(await until(async () => await badge() === "缺"), "partial upgrade takes precedence over news");
      const panel = await browser.newPage();
      await panel.goto("chrome-extension://" + id + "/sidepanel.html");
      await panel.waitForSelector("#bili-offer", {visible:true,timeout:5000});
      await panel.click("#btn-bili-no");
      // Real extension storage, model host and a connected feed. A presentation
      // preference must not request additional site access or change the switch.
      const watchPrefix = () => panel.evaluate(() => {
        window.prefixMessages = [];
        window.feedProbe = chrome.runtime.connect({ name: "bili-feed" });
        window.feedProbe.onMessage.addListener(m => {
          if (m.type === "bili-subtitle-prefix") window.prefixMessages.push(m.show);
        });
      });
      await watchPrefix();
      await panel.waitForFunction(() => window.prefixMessages[0] === true, {timeout:5000});
      assert.equal(await panel.$eval("#opt-bili-subtitle", el => el.checked), true);
      await panel.$eval("#opt-bili-subtitle", el => el.click());
      await panel.waitForFunction(() => window.prefixMessages[1] === false, {timeout:5000});
      await panel.reload();
      await panel.waitForSelector("#opt-bili-subtitle");
      assert.equal(await panel.$eval("#opt-bili-subtitle", el => el.checked), false);
      await watchPrefix();
      await panel.waitForFunction(() => window.prefixMessages[0] === false, {timeout:5000});
      await panel.$eval("#opt-bili-subtitle", el => el.click());
      await panel.waitForFunction(() => window.prefixMessages[1] === true, {timeout:5000});
      await panel.evaluate(() => chrome.runtime.sendMessage({type:"news-seen"}).catch(() => {}));
      await wait(250);
      assert.equal(await badge(), "缺", "dismissal is not a grant");
      await panel.close();
    } else assert.notEqual(await badge(), "缺");
    const page = await open(homeUrl, homeHtml);
    await page.waitForSelector(".bili-video-card .zhb-badge", { timeout: 10000 });
    const after = await open(spaceUrl + "?from=home", spaceHtml);
    if (held.includes(BILI_SITES[1])) {
      await after.waitForSelector(".bili-cover-card .zhb-badge", { timeout: 5000 });
      assert.ok(await until(() => before.$(".bili-cover-card .zhb-badge")), "the already open space page should recover without a reload");
      for (const p of [before, after]) {
        assert.deepEqual(await p.$$eval(".zhb-badge", bs => bs.map(b => [b.dataset.bvid, getComputedStyle(b).position])), [["BV1xx411c7mD", "absolute"]]);
      }
    } else {
      for (const p of [before, after]) assert.equal(await p.$(".zhb-badge"), null, "space access was not granted");
    }
    console.log(`After an update with the B 站 switch on (${held.length} of ${BILI_SITES.length} sites held), the cover script is registered again for them, and covers get their badge with the panel closed.`);
  } finally { await done(); }
}

// Simulate the grants visible to the panel, not the script registration or injection.
// The foreground tab is the reader's space page, the panel is another extension page.
{
  const { browser, id, scripts, open, done } = await launch({ held: BILI_SITES, on: true });
  try {
    const space = await open(spaceUrl, spaceHtml);
    const panel = await browser.newPage();
    await panel.setViewport({ width: 320, height: 650 });
    await panel.evaluateOnNewDocument(([www, space]) => {
      const api = globalThis.browser ?? chrome;
      const contains = api.permissions.contains.bind(api.permissions);
      const grants = new Set([www]);
      window.requested = [];
      api.permissions.contains = async arg => arg.origins?.[0]?.includes("bilibili.com")
        ? grants.has(arg.origins[0]) : contains(arg);
      api.permissions.request = async ({ origins }) => {
        window.requested.push(origins);
        if (!window.allowSpace) return false;
        grants.add(space);
        return true;
      };
    }, BILI_SITES);
    await space.bringToFront();
    await panel.goto(`chrome-extension://${id}/sidepanel.html`);
    await panel.waitForSelector("#bili-offer:not([hidden])", { timeout: 5000 });
    assert.equal(await panel.$eval("#btn-bili-on", el => el.textContent), "补齐授权");
    assert.equal(await space.$(".zhb-badge"), null);
    await panel.evaluate(() => document.querySelector("#btn-bili-on").click());
    await panel.waitForFunction(() => !document.querySelector("#opt-bili").disabled);
    assert.deepEqual(await panel.evaluate(() => window.requested), [BILI_SITES.slice(1)]);
    assert.equal(await panel.$eval("#opt-bili", el => el.checked), true);
    assert.equal(await space.$(".zhb-badge"), null);
    await panel.reload();
    await panel.waitForSelector("#bili-offer:not([hidden])", { timeout: 5000 });
    await panel.evaluate(() => { window.allowSpace = true; document.querySelector("#btn-bili-on").click(); });
    await space.waitForSelector(".bili-cover-card .zhb-badge", { timeout: 5000 });
    assert.deepEqual(await panel.evaluate(() => window.requested), [BILI_SITES.slice(1)]);
    assert.deepEqual((await scripts()).find(s => s.id === "bili-feed").matches, BILI_SITES.slice(0, 2).sort());
    assert.equal(await panel.$eval("#bili-extend", el => el.textContent), "补齐搜索页授权");
    assert.match(await panel.$eval("#offer-copy", el => el.textContent), /搜索页/);
    await panel.evaluate(() => document.querySelector("#opt-bili").click());
    await panel.waitForFunction(() => localStorage.getItem("bili-feed") === "0");
    await panel.waitForFunction(async () => await chrome.action.getBadgeText({}) !== "缺");
    assert.deepEqual(await scripts(), []);
    await space.waitForSelector(".zhb-badge", { hidden: true, timeout: 5000 });
    console.log("An existing main-site grant survives refusal. Granting space alone starts the already open page.");
  } finally { await done(); }
}

// 3. Access held, the switch turned off: nothing registered, no 「未开启」 on the covers.
// 4. No B 站 site held (every reader who never switched it on): nothing registered, and the hidden page is not
// started to ask about the switch.
for (const [held, on, what] of [[BILI_SITES, false, "the switch off"], [[], null, "no B 站 site held"]]) {
  const { scripts, host, update, open, done } = await launch({ held, on });
  try {
    await update();
    await wait(1500);
    assert.deepEqual(await scripts(), [], `${what}: nothing registered`);
    if (!held.length) assert.equal(host(), false, "the hidden page is not started for nothing");
    if (held.length) {
      const page = await open(homeUrl, homeHtml);
      await wait(1500);
      assert.equal(await page.$(".zhb-badge"), null, "no badge on a cover");
    }
    console.log(`After an update with ${what}, the B 站 cover script is not registered.`);
  } finally { await done(); }
}
// Real registration, extension storage, tab injection and permission request.
// The test manifest pre-grants only these four sites so headless Chrome has
// no prompt to click. Hide them from this tab until the first request.
{
  const origins = ["https://zhuanlan.zhihu.com/*", ...BILI_SITES];
  const { browser, id, scripts, open, done } = await launch({ held: origins, on: null });
  try {
    const space = await open(spaceUrl, spaceHtml);
    const guide = await browser.newPage();
    guide.setDefaultTimeout(7000);
    await guide.evaluateOnNewDocument(origins => {
      const perms = (globalThis.browser ?? chrome).permissions;
      const contains = perms.contains.bind(perms), request = perms.request.bind(perms);
      window.calls = [];
      let allowed = false;
      perms.contains = p => !allowed && origins.includes(p.origins?.[0]) ? Promise.resolve(false) : contains(p);
      perms.request = p => {
        window.calls.push([p.origins, navigator.userActivation.isActive]);
        return request(p).then(ok => allowed = ok);
      };
    }, origins);
    const base = "chrome-extension://" + id + "/";
    await guide.goto(base + "welcome.html");
    await guide.waitForSelector("#ask", { visible:true });
    await guide.click("#ask");
    await guide.waitForFunction(() => document.querySelectorAll(".portal em.yes").length === 3);
    assert.deepEqual(await guide.evaluate(() => window.calls), [[origins, true]]);
    assert.equal(await guide.evaluate(() => localStorage.getItem("bili-feed")), "1");
    assert.equal(await guide.evaluate(() => localStorage.getItem("follow")), null);
    assert.deepEqual((await scripts()).map(s => s.id).sort(), ["bili-feed","zhihu-column"]);
    await space.waitForSelector(".bili-cover-card .zhb-badge", { timeout:5000 });
    const panel = await browser.newPage();
    await panel.goto(base + "sidepanel.html");
    await panel.waitForFunction(() => document.getElementById("opt-bili").checked, { timeout:5000 });
    assert.equal(await panel.$eval("#bili-extend", el => el.hidden), true);
    assert.equal(await space.$$eval(".zhb-badge", els => els.length), 1);
    await panel.evaluate(() => document.querySelector("#opt-bili").click());
    await panel.waitForFunction(() => localStorage.getItem("bili-feed") === "0", { timeout: 5000 });
    await guide.bringToFront();
    await guide.waitForFunction(() => document.querySelector("#site-b em").textContent.includes("已关闭"));
    assert.equal(await guide.evaluate(() => localStorage.getItem("bili-feed")), "0");
    assert.equal(await guide.evaluate(() => window.calls.length), 1);
    console.log("One click covers four optional origins, activates the open space page once and respects a later opt-out.");
  } finally { await done(); }
}
