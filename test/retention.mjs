// What the extension keeps on this computer and for how long (the owner's decisions of 2026-12-16), in a real Chrome:
//
// 1. The B 站 cover results (src/cover_store.js) in IndexedDB, with a fake clock: no cap and no expiry of their own;
//    kept until the collector confirms a batch, then empty; a refused or failed sending keeps them; a reader who
//    sends no statistics has them cleared once a day (a day and a random part of six hours), without any request;
//    a new version starts over; a write that fails for want of space clears them and nothing else.
// 2. The model host of a built extension (the loopback statistics build, against a stand-in collector on 127.0.0.1):
//    the old localStorage record is dropped when it starts; the store survives a refused and a failed sending and
//    is empty after an "ok" receipt; with the statistics off it is cleared after a day without a request; a write
//    refused for want of space clears it, sends the statistics at once, and leaves the switches as they were.
// 3. The footprint keeps every day (day 200 beside the first); the side panel's 近 7 天 and 13 weeks are as before.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSync } from "esbuild";
import puppeteer from "puppeteer";
import { OFFLINE } from "./offline.mjs";
import { day } from "../src/activity.js";

const ROOT = new URL("..", import.meta.url).pathname;
const VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
const DAY = 86400e3, HOUR = 3600e3;
let passed = 0;
const ok = (name) => { passed++; console.log("ok  ", name); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what, ms = 15000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) { if (await check()) return; await wait(100); }
  assert.fail(`timed out: ${what}` + (typeof collector === "undefined" ? "" : " " + JSON.stringify(collector.log.map((e) => [e.batch?.id, e.answer]))));
}

// ---------------------------------------------------------------------------------------------------------------
// 1. The store by itself.
const code = buildSync({ stdin: { contents: 'export * from "./src/cover_store.js";', resolveDir: ROOT }, bundle: true, write: false, format: "iife", globalName: "ZhCovers" }).outputFiles[0].text;
{
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", OFFLINE] });
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    const requests = [];
    page.on("request", (r) => { if (r.url() === "https://ext.test/") return r.respond({ status: 200, contentType: "text/html", body: "<!doctype html><title>t</title>" }); requests.push(r.url()); r.abort(); });
    page.on("pageerror", (e) => { throw e; });
    await page.goto("https://ext.test/");
    await page.addScriptTag({ content: code });
    await page.evaluate(() => {
      // The fake clock, what the host would say (whether it sends statistics, the last confirmed batch), and what the
      // host does when a write fails (it clears: offscreen.js).
      window.clock = Date.UTC(2026, 11, 16, 3); window.host = { sending: true, confirmed: null }; window.failures = [];
      window.make = (version = "0.23.0") => {
        const s = ZhCovers.coverStore({ version, now: () => window.clock, random: () => 0.5, state: () => ({ ...window.host }),
          failed: (full) => { window.failures.push(full); s.clear(); } });
        return s;
      };
      window.count = async () => {
        const db = await new Promise((res, rej) => { const r = indexedDB.open("zh-covers", 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
        const n = await new Promise((res) => { const r = db.transaction("entries").objectStore("entries").count(); r.onsuccess = () => res(r.result); });
        db.close();
        return n;
      };
      window.settle = () => new Promise((r) => setTimeout(r, 50));
      // A full disk, on demand: writing an entry fails as IndexedDB fails it.
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...a) {
        if (window.full && this.name === "entries") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
        return put.apply(this, a);
      };
      const clear = IDBObjectStore.prototype.clear;
      IDBObjectStore.prototype.clear = function (...a) { if (window.broken) throw new DOMException("broken", "UnknownError"); return clear.apply(this, a); };
    });
    const run = (fn, ...args) => page.evaluate(fn, ...args);

    { // No cap, no expiry: a thousand results, read back by the next host 400 days later, while no batch was confirmed.
      const r = await run(async () => {
        const s = window.make();
        const first = await s.load();
        for (let i = 0; i < 1000; i++) s.put(`bili:v${i}`, { result: { pct: i % 100 }, x: { text: "字幕开头", sc: "head" }, at: window.clock });
        await window.settle();
        window.clock += 400 * 86400e3;
        const again = await window.make().load();
        return { first, n: Object.keys(again).length, last: again["bili:v999"], local: localStorage.length, dbs: (await indexedDB.databases()).map((d) => d.name) };
      });
      assert.deepEqual(r.first, {});
      assert.equal(r.n, 1000, "all of them");
      assert.deepEqual(r.last.x, { text: "字幕开头", sc: "head" }, "with the excerpt kept beside the result");
      assert.deepEqual([r.dbs.includes("zh-covers"), r.local], [true, 0], "in IndexedDB, nothing in localStorage");
      ok("no cap and no expiry: a thousand results are all there 400 days later");
    }
    { // Kept through a refused and a failed sending (the confirmed batch does not change), empty after an "ok" receipt.
      const r = await run(async () => {
        window.host = { sending: true, confirmed: null };
        const s = window.make(); await s.load();
        const out = { start: s.due() };
        window.host.confirmed = window.clock - 5 * 86400e3; // an earlier confirmation than the store has seen
        out.earlier = s.due();
        s.clear(); await window.settle();
        out.afterEarlier = await window.count();
        s.put("bili:a", { result: { pct: 1 }, at: window.clock }); await window.settle();
        // Refused ("busy", "limited") or no answer: the queue's `confirmed` stays as it was, over days.
        for (let i = 0; i < 10; i++) { window.clock += 86400e3; if (s.due()) out.refused = true; }
        out.kept = await window.count();
        // The collector confirmed a batch: src/community.js writes the time of it.
        window.host.confirmed = window.clock;
        out.ok = s.due();
        s.clear(); await window.settle();
        out.after = await window.count();
        out.again = s.due();
        out.next = Object.keys(await window.make().load()).length;
        return out;
      });
      assert.deepEqual(r, { start: false, earlier: true, afterEarlier: 0, kept: 1, ok: true, after: 0, again: false, next: 0 }, JSON.stringify(r));
      ok("sending statistics: kept through refused and failed sendings, cleared once after each confirmed batch, and only then");
    }
    { // Statistics off: once a day, a day and a random part of six hours after the last clear (random 0.5: 27 hours).
      const r = await run(async () => {
        window.host = { sending: false, confirmed: null };
        const s = window.make(); await s.load();
        s.clear(); await window.settle();
        const cleared = window.clock;
        s.put("bili:b", { status: "nosubs", at: window.clock }); await window.settle();
        const out = {};
        window.clock = cleared + 27 * 3600e3 - 1; out.before = s.due();
        window.clock = cleared + 27 * 3600e3; out.at = s.due();
        if (out.at) s.clear(); await window.settle();
        out.after = await window.count();
        // The next day, from that clear; and a host that starts after the time has passed clears before reading.
        s.put("bili:c", { result: { pct: 2 }, at: window.clock }); await window.settle();
        window.clock += 26 * 3600e3; out.dayTwo = s.due();
        window.clock += 1 * 3600e3 + 1;
        out.restart = await window.make().load();
        out.left = await window.count();
        return out;
      });
      assert.deepEqual(r, { before: false, at: true, after: 0, dayTwo: false, restart: {}, left: 0 }, JSON.stringify(r));
      ok("statistics off: cleared once a day on the batches' rhythm, also by a host that starts late, before anything is read");
    }
    { // A new version starts over; the same version keeps.
      const r = await run(async () => {
        window.host = { sending: true, confirmed: null };
        const s = window.make("0.23.0"); await s.load();
        s.put("bili:d", { result: { pct: 3 }, at: window.clock }); await window.settle();
        const same = Object.keys(await window.make("0.23.0").load());
        const next = Object.keys(await window.make("0.24.0").load());
        return { same, next, left: await window.count() };
      });
      assert.deepEqual(r, { same: ["bili:d"], next: [], left: 0 });
      ok("results belong to the version that made them: a new version starts with none");
    }
    { // A full disk: the write fails, the host clears, nothing else changes, and writing works again afterwards.
      const r = await run(async () => {
        localStorage.setItem("bili-feed", "1"); localStorage.setItem("feed", "0"); localStorage.setItem("share-cloud-v4", "1");
        const before = JSON.stringify(Object.entries(localStorage).sort());
        window.host = { sending: true, confirmed: null }; window.failures = [];
        const s = window.make("0.24.0"); await s.load();
        for (const k of ["bili:e", "bili:f"]) s.put(k, { result: { pct: 4 }, at: window.clock });
        await window.settle();
        const had = await window.count();
        window.full = true;
        s.put("bili:g", { result: { pct: 5 }, at: window.clock });
        await window.settle();
        window.full = false;
        const out = { had, failures: window.failures, after: await window.count(), local: JSON.stringify(Object.entries(localStorage).sort()) === before };
        s.put("bili:h", { result: { pct: 6 }, at: window.clock }); await window.settle();
        out.later = Object.keys(await window.make("0.24.0").load());
        // A store that cannot even be cleared is deleted, and the next host starts with an empty one.
        window.broken = true; await s.clear(); window.broken = false;
        out.gone = !(await indexedDB.databases()).some((d) => d.name === "zh-covers");
        out.fresh = await window.make("0.24.0").load();
        localStorage.clear();
        return out;
      });
      assert.deepEqual(r, { had: 2, failures: [true], after: 0, local: true, later: ["bili:h"], gone: true, fresh: {} }, JSON.stringify(r));
      ok("a write refused for want of space: cleared, the switches untouched, writing works again; a store that cannot be cleared is deleted");
    }
    assert.deepEqual(requests.filter((u) => !u.endsWith("/favicon.ico")), [], "the store asks nothing of any website");
  } finally { await browser.close(); }
}

// ---------------------------------------------------------------------------------------------------------------
// 2. The model host of a built extension, and 3. the footprint in its side panel.
const temp = mkdtempSync(join(tmpdir(), "zh-retention-"));
process.on("exit", () => rmSync(temp, { recursive: true, force: true }));
const out = join(temp, "ext");
execFileSync(process.execPath, ["build.mjs"], { cwd: ROOT, env: { ...process.env, OUT_DIR: out, PULSE_TEST: "1", PULSE_DEPLOYMENT: "" }, stdio: "ignore" });
writeFileSync(join(out, "models", "model_manifest.json"), '{"files":[]}');
// The stand-in collector: answers in turn from `answers` ("ok" confirms the batch it was sent).
const collector = { log: [], answers: [] };
const server = createServer((req, res) => {
  // The build's own gateway port is in its host permissions, this one is not: the page asks first (CORS).
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type" });
    return res.end();
  }
  let body = "";
  req.on("data", (c) => { body += c; });
  req.on("end", () => {
    const batch = JSON.parse(body || "null"), answer = collector.answers.shift() ?? "busy";
    collector.log.push({ batch, answer });
    // Not the collector's answer (a proxy's error page): as if nothing had answered (src/community.js). A connection
    // closed without a word is retried by Chrome itself on a kept-alive socket, so it is not used here.
    if (answer === "drop") { res.writeHead(502, { "access-control-allow-origin": "*" }); res.end("bad gateway"); return; }
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(JSON.stringify(answer === "ok" ? { id: batch.id } : answer === "limited" ? { error: "limited", retryAt: Date.now() + DAY } : { error: answer }));
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const loopback = `http://127.0.0.1:${server.address().port}/v1/counts`;
{
  const f = join(out, "offscreen.js"), t = readFileSync(f, "utf8");
  assert.ok(t.includes('"http://127.0.0.1:8787/v1/counts"'), "the loopback build names its gateway");
  writeFileSync(f, t.replaceAll('"http://127.0.0.1:8787/v1/counts"', JSON.stringify(loopback)));
}
const QUEUE = "outbox-v3", SHARE = "share-counts-v3";
const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
try {
  const id = await browser.installExtension(out);
  const welcome = await (await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/welcome.html`)).asPage();
  const hostTarget = () => browser.targets().find((t) => t.url() === `chrome-extension://${id}/offscreen.html`);
  assert.equal(hostTarget(), undefined, "the model host has not started yet");
  // What an earlier build left (its results in localStorage), what this one keeps, and five detections due to be sent.
  const today = day(new Date());
  await welcome.evaluate(async (version, today) => {
    localStorage.setItem("bili-known", JSON.stringify({ v: version, all: { "bili:BV1old411c7mD": { result: { pct: 9 }, at: Date.now() } } }));
    localStorage.setItem("bili-feed", "1"); localStorage.setItem("feed", "0");
    const scores = Array(101).fill(0); scores[50] = 5;
    localStorage.setItem("outbox-v3", JSON.stringify({ next: Date.now() - 1000, last: today, pending: { detections: 5, manual: 0, chars: 1500, activeDays: 1, scores } }));
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open("zh-covers", 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("entries"); r.result.createObjectStore("meta"); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const tx = db.transaction(["entries", "meta"], "readwrite");
    tx.objectStore("meta").put({ v: version, due: Date.now() + 2 * 86400e3, acked: null }, "meta");
    tx.objectStore("entries").put({ result: { pct: 10 }, x: { text: "一段字幕摘录", sc: "head" }, at: Date.now() }, "bili:BV1xx411c7mD");
    await new Promise((r) => { tx.oncomplete = r; });
    db.close();
  }, VERSION, today);
  const panel = await browser.newPage();
  await panel.setViewport({ width: 360, height: 800 });
  await panel.goto(`chrome-extension://${id}/sidepanel.html`);
  await panel.waitForFunction(() => document.querySelector("#btn-page"));
  await until(() => !!hostTarget(), "the host starts for the panel");
  const host = await hostTarget().asPage();
  const count = () => panel.evaluate(async () => {
    if (!(await indexedDB.databases()).some((d) => d.name === "zh-covers")) return 0;
    const db = await new Promise((res, rej) => { const r = indexedDB.open("zh-covers", 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const n = await new Promise((res) => { const r = db.transaction("entries").objectStore("entries").count(); r.onsuccess = () => res(r.result); });
    db.close();
    return n;
  });
  const queue = async () => JSON.parse(await panel.evaluate((k) => localStorage.getItem(k), QUEUE));
  // What makes the batch due again and wakes the host as its alarm would: the background says so (a page in a tab,
  // as this panel is here, is not listened to).
  const worker = await (await browser.waitForTarget((t) => t.type() === "service_worker" && t.url() === `chrome-extension://${id}/background.js`)).worker();
  const due = async () => {
    await panel.evaluate((k) => { const q = JSON.parse(localStorage.getItem(k)); q.next = Date.now() - 1000; localStorage.setItem(k, JSON.stringify(q)); }, QUEUE);
    await worker.evaluate(() => chrome.runtime.sendMessage({ type: "pulse-due" }).catch(() => {}));
  };

  // The host's first check, 1.5 s after it starts: refused.
  collector.answers.push("busy");
  await until(() => collector.log.length === 1, "the first batch is sent");
  await wait(500);
  assert.equal(await panel.evaluate(() => localStorage.getItem("bili-known")), null, "the old localStorage record is dropped when the host starts");
  assert.equal(await count(), 1, "refused: the cover results stay");
  collector.answers.push("drop");
  await due();
  await until(() => collector.log.length === 2, "the second try");
  await wait(500);
  assert.equal(await count(), 1, "no answer: they stay");
  assert.equal((await queue()).confirmed, undefined);
  collector.answers.push("ok");
  await due();
  await until(() => collector.log.length === 3, "the third try");
  await until(async () => (await queue()).confirmed > 0, "confirmed");
  await until(async () => (await count()) === 0, "empty after the ok receipt");
  assert.equal(collector.log[2].batch.detections, 5);
  ok("the host: the old localStorage record dropped at start; the store kept through a refused and an unanswered batch, empty after the ok receipt");

  // A write refused for want of space, in the host: cleared at once, the statistics go now (the collector says
  // "limited" within a day), the switches stay; writing works again afterwards. A note from a 「bili-feed」 port is a write.
  await panel.evaluate(() => { localStorage.setItem("bili-feed", "1"); });
  const switches = () => panel.evaluate(() => [localStorage.getItem("bili-feed"), localStorage.getItem("feed"), localStorage.getItem("share-counts-v3")]);
  const before = await switches();
  await panel.evaluate((k) => { const q = JSON.parse(localStorage.getItem(k)); q.pending.detections = 5; q.pending.scores[40] = 5; q.pending.chars = 1500; localStorage.setItem(k, JSON.stringify(q)); }, QUEUE);
  await panel.evaluate(() => { window.bili = chrome.runtime.connect({ name: "bili-feed" }); });
  const note = (key) => panel.evaluate((key) => window.bili.postMessage({ type: "note", key, status: "nosubs" }), key);
  await note("bili:BV1aa411c7mD");
  await until(async () => (await count()) === 1, "a note is written");
  await host.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...a) {
      if (this.name === "entries" && !window.__filled) { window.__filled = true; throw new DOMException("The quota has been exceeded.", "QuotaExceededError"); }
      return put.apply(this, a);
    };
  });
  collector.answers.push("limited");
  await note("bili:BV1bb411c7mD");
  await until(async () => (await count()) === 0, "cleared when the write failed");
  await until(() => collector.log.length === 4, "and the statistics are sent now");
  await until(async () => (await queue()).next > Date.now() + 20 * HOUR, "the collector's retry time is taken");
  assert.deepEqual(await switches(), before, "the switches are as they were");
  await note("bili:BV1cc411c7mD");
  await until(async () => (await count()) === 1, "writing works again");
  ok("the host: a write refused for want of space clears the store and sends the statistics now; switches untouched; writing works again");

  // Statistics off: no request, and the store is cleared a day and some hours after its last clear (the host's clock
  // moved on), on the host's own check.
  const sent = collector.log.length;
  await panel.evaluate((k) => localStorage.setItem(k, "0"), SHARE);
  await until(async () => (await queue()) === null, "switching off deletes what was waiting");
  await wait(300);
  assert.equal(await count(), 1, "not at once: on the day's rhythm");
  await host.evaluate(() => { const real = Date.now; Date.now = () => real() + 31 * 3600e3; dispatchEvent(new StorageEvent("storage", { key: "share-counts-v3" })); });
  await until(async () => (await count()) === 0, "cleared after a day");
  await wait(2000);
  assert.equal(collector.log.length, sent, "without any request");
  ok("the host: with the statistics off, the store is cleared after a day, without a request");

  // 3. The footprint: 200 days, the first of them 199 days ago; the host counts today's.
  const days = {};
  for (let i = 199; i >= 1; i--) days[day(new Date(), -i)] = i % 5 + 1;
  await panel.evaluate((days) => {
    const total = Object.values(days).reduce((a, b) => a + b, 0);
    localStorage.setItem("activity-v1", JSON.stringify({ total, chars: total * 300, reuse: 0, days, sources: { web: total }, automatic: total }));
  }, days);
  await panel.evaluate(() => chrome.runtime.connect({ name: "engine" }).postMessage({ t: "activity", source: "web", chars: 300, pct: 10 }));
  await until(() => panel.evaluate(() => JSON.parse(localStorage.getItem("activity-v1")).days[new Date().toLocaleDateString("sv")] === 1), "today counted");
  const kept = await panel.evaluate(() => JSON.parse(localStorage.getItem("activity-v1")).days);
  assert.equal(Object.keys(kept).length, 200, "every day kept");
  assert.equal(kept[day(new Date(), -199)], days[day(new Date(), -199)], "the first one too");
  await panel.reload();
  await panel.waitForFunction(() => !document.querySelector("#activity").hidden);
  const card = await panel.evaluate(() => ({ today: document.querySelector("#today").textContent, week: [...document.querySelectorAll("#week span")].map((s) => s.title) }));
  const week = Array.from({ length: 7 }, (_, i) => day(new Date(), i - 6));
  assert.deepEqual(card, { today: "1", week: week.map((k, i) => `${k} · ${i === 6 ? 1 : days[k]} 次`) }, "the card: today and the last seven days");
  await panel.click("#activity");
  const foot = await panel.evaluate(() => ({ week: [...document.querySelectorAll("#foot-week > div")].map((d) => d.title), cells: document.querySelectorAll("#calendar span").length,
    start: document.querySelector("#foot-start").textContent, active: document.querySelector("#active-days").textContent, total: document.querySelector("#foot-week-total").textContent }));
  const weekTotal = week.slice(0, 6).reduce((a, k) => a + days[k], 0) + 1;
  assert.deepEqual(foot, { week: card.week, cells: 91, start: day(new Date(), -90).slice(5), active: "有检测的日子 91 天", total: `共 ${weekTotal} 次` });
  ok("the footprint keeps every day (day 200 beside the first); 近 7 天 and the 13 weeks show what they showed before");
} finally {
  await browser.close();
  server.closeAllConnections?.(); server.close();
}
console.log(`${passed} passed`);
