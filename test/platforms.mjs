// Load a temporary copy with fixture origins pre-granted to exercise script
// registration without accepting native prompts or contacting real sites.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { OFFLINE } from "./offline.mjs"; // nothing reaches a live website (the appeals list, a collector)
import { BILI_SITES } from "../src/bilibili_sites.js";

const temp = mkdtempSync(join(tmpdir(), "zh-platforms-"));
const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
try {
  cpSync(new URL("../dist/", import.meta.url), temp, { recursive: true });
  const path = join(temp, "manifest.json"), manifest = JSON.parse(readFileSync(path));
  const optional = [...BILI_SITES, "https://zhuanlan.zhihu.com/*"];
  assert.ok(optional.every(site => !manifest.host_permissions.includes(site)));
  manifest.host_permissions.push(...optional);
  writeFileSync(path, JSON.stringify(manifest));
  const id = await browser.installExtension(temp);
  const welcome = await browser.waitForTarget(t => t.url() === `chrome-extension://${id}/welcome.html`);
  await (await welcome.asPage()).close();
  const article = await browser.newPage();
  await article.setRequestInterception(true);
  article.on("request", req => req.respond({ contentType: "text/html", body: '<main class="Post-Main"><h1 class="Post-Title">Test</h1><p class="Post-RichText">Short</p></main>' }));
  await article.goto("https://zhuanlan.zhihu.com/p/245");
  const panel = await browser.newPage();
  const errors = [];
  panel.on("pageerror", e => errors.push(e.message));
  await panel.setViewport({ width: 320, height: 680 });
  await panel.goto(`chrome-extension://${id}/sidepanel.html`);
  const switches = () => panel.evaluate(() => Object.fromEntries([...document.querySelectorAll(".tog")].map(el => [el.id, el.checked])));
  assert.equal((await panel.$$("#main .tog")).length, 2);
  assert.equal(await panel.$("#chunk, #opt-fast-reads, #opt-column"), null);
  assert.deepEqual(await switches(), { "opt-hl": false, "opt-follow": false, "opt-feed": true, "opt-bili": false, "opt-bili-subtitle": true, "opt-douban": true, "opt-feed-bg": true, "share-counts": false, "share-posts": false, "time-counts": false, "time-posts": false });
  await panel.click("#btn-settings");
  assert.deepEqual(await panel.$$eval("#share-counts, #share-posts", els => els.map(e => e.disabled)), [true, true]);
  assert.equal(await panel.$("#reading-local, #reading-result, #basic-local"), null);
  assert.equal(await panel.$eval("#community", e => e.hidden), true);
  await panel.click("#opt-bili-subtitle");
  assert.equal(await panel.evaluate(() => localStorage.getItem("bili-subtitle-prefix")), "0");
  await panel.evaluate(() => { for (const k of ["feed", "douban-feed", "feed-bg", "bili-feed", "fast-reads"]) localStorage.setItem(k, "0"); });
  await panel.reload();
  await panel.bringToFront();
  assert.ok(Object.values(await switches()).every(v => !v));
  await panel.click("#platforms");
  // No separate link for 知乎专栏: switching 知乎 on asks for it (granted here, so Chrome shows no prompt).
  assert.equal(await panel.$("#column-access"), null);
  await panel.click("#opt-feed");
  await article.waitForSelector(".Post-Title .zhai-badge", { timeout: 5000 });
  await panel.click("#opt-bili");
  await panel.waitForFunction(() => document.querySelector("#active-sites").textContent.includes("B 站"), { timeout: 5000 });
  await panel.reload();
  await panel.bringToFront();
  await panel.waitForFunction(() => document.querySelector("#opt-bili").checked && document.querySelector("#feed-note").textContent.includes("专栏"));
  await panel.click("#platforms");
  assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal((await switches())["opt-feed-bg"], false);
  await panel.click("#opt-bili");
  await panel.waitForFunction(() => localStorage.getItem("bili-feed") === "0");
  assert.deepEqual(await panel.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map(s => s.id)), ["zhihu-column"]);
  assert.deepEqual(errors, []);
  console.log("Platform defaults, upgrade preferences, 320px layout, optional registrations and persistence passed.");
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
