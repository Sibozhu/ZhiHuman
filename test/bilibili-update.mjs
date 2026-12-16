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
  return { scripts, host, update, open, done: async () => { await browser.close(); rmSync(scratch, { recursive: true, force: true }); } };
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
  const { scripts, update, open, done } = await launch({ held, on: true });
  try {
    assert.deepEqual(await scripts(), [], "nothing registered before the update (the panel never opened)");
    await update();
    assert.ok(await until(async () => (await scripts()).length > 0), "registered again on update");
    assert.deepEqual(await scripts(), [{ id: "bili-feed", matches: [...held].sort() }], "for the sites held, no others");
    const page = await open(homeUrl, homeHtml);
    await page.waitForSelector(".bili-video-card .zhb-badge", { timeout: 10000 });
    console.log(`After an update with the B 站 switch on (${held.length} of ${BILI_SITES.length} sites held), the cover script is registered again for them, and covers get their badge with the panel closed.`);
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
