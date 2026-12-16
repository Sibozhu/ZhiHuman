// The public list of appealed posts as the extension keeps it (src/appeals_store.js), in Chrome with a real
// IndexedDB and crypto.subtle. The website is a stand-in: every request is counted and looked at.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildSync } from "esbuild";
import puppeteer from "puppeteer";
import { listHash } from "../src/appeal_rules.js";

const code = buildSync({ stdin: { contents: 'export * from "./src/appeals_store.js";', resolveDir: "." }, bundle: true, write: false, format: "iife", globalName: "ZhAppeals" }).outputFiles[0].text;
const sha12 = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);
const month = (name, keys) => JSON.stringify({ format: 1, month: name, h: keys.map(listHash).sort() });
const removedFile = (keys) => JSON.stringify({ format: 1, h: keys.map(listHash).sort() });
// The files of a day of the board, as publish-index writes them.
function site({ months, removed = [], submit = true, format = 1 }) {
  const files = {}, index = { format, updated: "2026-12-20T08:00:00Z", submit, months: {} };
  for (const [name, keys] of Object.entries(months)) { const body = month(name, keys); index.months[name] = sha12(body); files[`/appeals/m/${name}.json?h=${sha12(body)}`] = body; }
  const r = removedFile(removed); index.removed = sha12(r); files[`/appeals/removed.json?h=${sha12(r)}`] = r;
  if (submit === undefined) delete index.submit;
  files["/appeals/index.json"] = JSON.stringify(index);
  return files;
}
const DAY = 24 * 3600e3;
let passed = 0;
const ok = (name) => { passed++; console.log("ok  ", name); };

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", (r) => (r.url() === "https://ext.test/" ? r.respond({ status: 200, contentType: "text/html", body: "<!doctype html><title>t</title>" }) : r.abort()));
  page.on("pageerror", (e) => { throw e; });
  await page.goto("https://ext.test/");
  await page.addScriptTag({ content: code });
  await page.evaluate(() => {
    // The stand-in website: `files` by path and query; `log` every request with its options.
    window.files = {}; window.log = []; window.clock = Date.UTC(2026, 11, 20, 8);
    window.fake = async (url, options) => {
      const u = new URL(url), path = u.pathname + u.search;
      window.log.push({ url, options });
      if (window.offline) throw new TypeError("Failed to fetch");
      const f = window.files[path];
      if (f === undefined) return new Response("not found", { status: 404 });
      if (typeof f === "object") return new Response(f.body, { status: 200, headers: f.headers });
      return new Response(f, { status: 200 });
    };
    window.make = (options = {}) => ZhAppeals.createAppealsStore({ site: "https://zhihuman.web.app/", fetchFn: window.fake, now: () => window.clock, ...options });
    window.posts = {
      a1: { p: "zhihu", t: "answer", id: "1" }, a2: { p: "zhihu", t: "answer", id: "2" }, a3: { p: "zhihu", t: "answer", id: "3" },
      art: { p: "zhihu", t: "article", id: "1" }, bv: { p: "bili", t: "video", id: "BV1xx411c7mD" },
      dm: { p: "douban", t: "movie", id: "9" }, db: { p: "douban", t: "book", id: "9" }, dw: { p: "douban", t: "www", id: "9" },
      gone: { p: "zhihu", t: "answer", id: "7" }, bad: { p: "zhihu", t: "answer", id: "x" },
    };
    window.look = async (store) => Object.fromEntries(await Promise.all(Object.entries(window.posts).map(async ([k, p]) => [k, await store.lookup(p)])));
  });
  const set = (files) => page.evaluate((f) => { window.files = f; }, files);
  const requests = () => page.evaluate(() => window.log.map((x) => x.url.replace("https://zhihuman.web.app", "")));
  const clear = () => page.evaluate(() => { window.log = []; });

  const day1 = site({ months: { "2026-11": ["zhihu:answer:1", "douban:www:9"], "2026-12": ["bili:video:BV1xx411c7mD", "zhihu:answer:7"] }, removed: ["zhihu:answer:7"] });
  await set(day1);
  { // The first load: the index, then each month and removed.json by checksum; nothing about any post.
    const r = await page.evaluate(async () => {
      const s = window.make(); await s.load();
      return { look: await window.look(s), submit: s.submit, size: s.size, options: window.log.map((x) => x.options),
        dbs: (await indexedDB.databases()).map((d) => d.name), local: localStorage.length };
    });
    const got = await requests();
    assert.deepEqual(got, ["/appeals/index.json", `/appeals/m/2026-11.json?h=${sha12(month("2026-11", ["zhihu:answer:1", "douban:www:9"]))}`,
      `/appeals/m/2026-12.json?h=${sha12(month("2026-12", ["bili:video:BV1xx411c7mD", "zhihu:answer:7"]))}`, `/appeals/removed.json?h=${sha12(removedFile(["zhihu:answer:7"]))}`]);
    for (const path of got) assert.match(path, /^\/appeals\/(index\.json|m\/\d{4}-\d{2}\.json\?h=[0-9a-f]{12}|removed\.json\?h=[0-9a-f]{12})$/, "only the fixed paths and a checksum");
    assert.deepEqual(r.options, Array(4).fill({ cache: "no-cache", credentials: "omit", referrerPolicy: "no-referrer" }));
    assert.deepEqual(r.look, { a1: "https://zhihuman.web.app/review/zhihu/answer/1", a2: null, a3: null, art: null,
      bv: "https://zhihuman.web.app/review/bili/video/BV1xx411c7mD",
      // A 豆瓣 review is one appeal whatever host it was read on (douban:www:<id>).
      dm: "https://zhihuman.web.app/review/douban/www/9", db: "https://zhihuman.web.app/review/douban/www/9", dw: "https://zhihuman.web.app/review/douban/www/9",
      gone: null, bad: null });
    assert.equal(r.submit, true); assert.equal(r.size, 4);
    assert.ok(r.dbs.includes("zh-appeals"), "kept in IndexedDB"); assert.equal(r.local, 0, "not in localStorage");
    ok("first check: the index, then the months and removed.json by checksum, without credentials or referrer; a hash in removed.json is not shown");
  }
  { // Looking up posts asks nothing of anyone, however many.
    await clear();
    const n = await page.evaluate(async () => {
      const s = window.make(); await s.load();
      let hits = 0;
      for (let i = 0; i < 2000; i++) if (await s.lookup({ p: "zhihu", t: "answer", id: String(i) })) hits++;
      return hits;
    });
    assert.equal(n, 1); assert.deepEqual(await requests(), [], "no request per post, and none within the day");
    ok("matching is done on this device: 2,000 lookups and a second page the same day make no request");
  }
  { // A day later: the index again, and only the month whose checksum changed. A month gone from the index goes.
    await clear();
    const day2 = site({ months: { "2026-12": ["bili:video:BV1xx411c7mD", "zhihu:answer:2"] } });
    // The 2026-12 file is new; 2026-11 is not in the index any more.
    await set(day2);
    const r = await page.evaluate(async (DAY) => {
      window.clock += DAY + 1; const s = window.make(); await s.load(); return { look: await window.look(s), size: s.size };
    }, DAY);
    assert.deepEqual(await requests(), ["/appeals/index.json", `/appeals/m/2026-12.json?h=${sha12(month("2026-12", ["bili:video:BV1xx411c7mD", "zhihu:answer:2"]))}`, `/appeals/removed.json?h=${sha12(removedFile([]))}`]);
    assert.equal(r.look.a1, null, "a month taken out of the index is not shown"); assert.equal(r.look.dm, null);
    assert.ok(r.look.a2 && r.look.bv); assert.equal(r.size, 2);
    await clear();
    await page.evaluate(async (DAY) => { window.clock += DAY + 1; await window.make().load(); }, DAY);
    assert.deepEqual(await requests(), ["/appeals/index.json"], "nothing changed: only the index");
    ok("after a day: the index, and only the files whose checksum changed; months no longer listed are dropped");
  }
  { // Two pages opening together: one of them checks; the other learns of the result.
    await clear();
    const r = await page.evaluate(async (DAY) => {
      window.clock += DAY + 1;
      window.files = Object.assign({}, window.files);
      const a = window.make(), b = window.make();
      await Promise.all([a.load(), b.load()]);
      return { index: window.log.filter((x) => x.url.endsWith("index.json")).length };
    }, DAY);
    assert.equal(r.index, 1, "one download for the two pages");
    // A change the first page fetched reaches the second over the channel.
    await clear();
    await set(site({ months: { "2026-12": ["zhihu:answer:3"] } }));
    const seen = await page.evaluate(async (DAY) => {
      window.clock += DAY + 1;
      const a = window.make(), b = window.make();
      await b.load();
      const told = new Promise((resolve) => b.onChange(resolve));
      window.clock += DAY + 1;
      await a.load();
      await Promise.race([told, new Promise((r) => setTimeout(r, 2000))]);
      return [await b.lookup(window.posts.a3), await b.lookup(window.posts.a2)];
    }, DAY);
    assert.deepEqual(seen, ["https://zhihuman.web.app/review/zhihu/answer/3", null]);
    ok("pages opening together claim the check first: one download; the others are told when it changed");
  }
  { // A file over 512 KB is not used, and what was kept for it stays. Declared or not.
    await clear();
    const big = "x".repeat(600 * 1024);
    for (const headers of [{ "content-length": String(big.length) }, {}, { "content-length": "100" }]) {
      const files = site({ months: { "2026-12": ["zhihu:answer:2"] } });
      const path = Object.keys(files).find((p) => p.startsWith("/appeals/m/2026-12"));
      files[path] = { body: `{"format":1,"month":"2026-12","h":[],"pad":"${big}"}`, headers };
      await set(files);
      const r = await page.evaluate(async (DAY) => { window.clock += DAY + 1; const s = window.make(); await s.load(); return [await s.lookup(window.posts.a3), await s.lookup(window.posts.a2)]; }, DAY);
      assert.deepEqual(r, ["https://zhihuman.web.app/review/zhihu/answer/3", null], `kept the old data (${JSON.stringify(headers)})`);
    }
    // The index itself over the limit: the day's check changes nothing.
    await set({ "/appeals/index.json": { body: big, headers: {} } });
    assert.equal(await page.evaluate(async (DAY) => { window.clock += DAY + 1; const s = window.make(); await s.load(); return s.lookup(window.posts.a3); }, DAY), "https://zhihuman.web.app/review/zhihu/answer/3");
    ok("a file over 512 KB is dropped, whatever length it declares, and the data kept from before stays");
  }
  { // A format this version does not know: nothing is shown, and the button's switch is off.
    for (const files of [site({ months: { "2026-12": ["zhihu:answer:3"] }, format: 2 }), { "/appeals/index.json": '{"format":1,"months":{"2026-12":"nothex"}}' }, { "/appeals/index.json": "not json" },
      // A month file in another format (under a checksum not seen before, so that it is fetched).
      (() => { const f = site({ months: { "2026-12": ["zhihu:answer:3", "zhihu:answer:4"] } }); const p = Object.keys(f).find((k) => k.startsWith("/appeals/m/")); f[p] = '{"format":2,"month":"2026-12","h":[]}'; return f; })()]) {
      await set(site({ months: { "2026-12": ["zhihu:answer:3"] } }));
      await page.evaluate(async (DAY) => { window.clock += DAY + 1; await window.make().load(); }, DAY);
      await set(files);
      const r = await page.evaluate(async (DAY) => { window.clock += DAY + 1; const s = window.make(); await s.load(); return { a3: await s.lookup(window.posts.a3), submit: s.submit, size: s.size }; }, DAY);
      assert.deepEqual(r, { a3: null, submit: false, size: 0 }, JSON.stringify(files).slice(0, 80));
    }
    // The next good index brings it back.
    await set(site({ months: { "2026-12": ["zhihu:answer:3"] } }));
    assert.ok(await page.evaluate(async (DAY) => { window.clock += DAY + 1; const s = window.make(); await s.load(); return s.lookup(window.posts.a3); }, DAY));
    ok("an index or month file in a format this version does not know shows nothing and turns the button off");
  }
  { // The one-click switch: only an index that says true.
    for (const [submit, want] of [[true, true], [false, false], [undefined, false], ["true", false]]) {
      const files = site({ months: {}, submit });
      if (submit === undefined) { const i = JSON.parse(files["/appeals/index.json"]); delete i.submit; files["/appeals/index.json"] = JSON.stringify(i); }
      await set(files);
      assert.equal(await page.evaluate(async (DAY) => { window.clock += DAY + 1; const s = window.make(); await s.load(); return s.submit; }, DAY), want, String(submit));
    }
    ok("the one-click button's switch is on only when the index says submit: true");
  }
  { // Offline, or the files not published yet: no error, what was kept stays, and the next try is a day later.
    await set(site({ months: { "2026-12": ["zhihu:answer:1"] } }));
    await page.evaluate(async (DAY) => { window.clock += DAY + 1; await window.make().load(); }, DAY);
    for (const off of [{ offline: true }, { files: {} }]) {
      await clear();
      const r = await page.evaluate(async ({ DAY, off }) => {
        window.clock += DAY + 1; window.offline = !!off.offline; if (off.files) window.files = off.files;
        const s = window.make(); await s.load(); await window.make().load();
        window.offline = false;
        return { a1: await s.lookup(window.posts.a1), n: window.log.length };
      }, { DAY, off });
      assert.deepEqual(r, { a1: "https://zhihuman.web.app/review/zhihu/answer/1", n: 1 });
    }
    ok("offline or not published: no error, the list kept stays, and the website is not asked again that day");
  }
  { // Without IndexedDB: kept in memory, no error, and still one check a day.
    await set(site({ months: { "2026-12": ["zhihu:answer:1"] } }));
    for (const kind of ["throws", "fails", "missing"]) {
      await clear();
      const r = await page.evaluate(async ({ DAY, kind }) => {
        window.clock += DAY + 1;
        const idb = kind === "missing" ? null : kind === "throws" ? { open() { throw new DOMException("denied", "SecurityError"); } }
          : { open() { const req = {}; setTimeout(() => req.onerror?.(new Event("error")), 0); return req; } };
        const s = window.make({ idb });
        await s.load(); await s.load();
        const first = window.log.length;
        window.clock += 3600e3; await s.load();
        return { a1: await s.lookup(window.posts.a1), first, then: window.log.length };
      }, { DAY, kind });
      assert.deepEqual(r, { a1: "https://zhihuman.web.app/review/zhihu/answer/1", first: 3, then: 3 }, kind); // index, month, removed.json: once
    }
    ok("without IndexedDB (throws, fails or missing): no error, the list in memory, no second download within the day");
  }
  // ---- When the list is checked again (retest 1.7, 12-16): the owner appealed a 豆瓣 review, the list on the website
  // had it, and a page refreshed after the next check was due still did not show 「有人申诉」. The model host checked
  // when it started and then on an hourly tick, so the test build's five minutes were an hour; only a side panel
  // just opened checked when due. Timers here are the test's own (window.timers), fired by hand.
  await page.evaluate(() => {
    window.timers = { pending: [], set(fn, ms) { const t = { fn, ms }; this.pending.push(t); return t; }, clear(t) { this.pending = this.pending.filter((x) => x !== t); } };
    window.fire = async () => { const all = window.timers.pending; window.timers.pending = []; for (const t of all) t.fn(); await new Promise((r) => setTimeout(r, 300)); };
  });
  { // Once loaded, the store checks again by itself when the next check is due, and its listeners are told.
    await set(site({ months: { "2026-12": ["zhihu:answer:1"] } }));
    await page.evaluate(async (DAY) => { window.clock += DAY + 1; await window.make({ timers: null }).load(); }, DAY);
    await clear();
    const r = await page.evaluate(async ({ DAY, next }) => {
      window.timers.pending = [];
      const s = window.make({ timers: window.timers, channel: null });
      await s.load();
      let told = 0; s.onChange(() => told++);
      const first = { waits: window.timers.pending.map((t) => t.ms), requests: window.log.length, a2: await s.lookup(window.posts.a2) };
      // The list changes on the website; a day goes by; the store's timer fires.
      window.files = next;
      window.clock += DAY;
      await window.fire();
      return { first, requests: window.log.map((x) => new URL(x.url).pathname), told, a2: await s.lookup(window.posts.a2), waits: window.timers.pending.map((t) => t.ms) };
    }, { DAY, next: site({ months: { "2026-12": ["zhihu:answer:1", "zhihu:answer:2"] } }) });
    assert.deepEqual(r.first, { waits: [DAY], requests: 0, a2: null }, "checked a moment ago: nothing asked, the next check waits for its day");
    assert.deepEqual(r.requests.slice(0, 1), ["/appeals/index.json"], "due: the store asks again by itself");
    assert.equal(r.told, 1, "and tells its listeners");
    assert.equal(r.a2, "https://zhihuman.web.app/review/zhihu/answer/2");
    assert.deepEqual(r.waits, [DAY], "then waits a day again");
    ok("once loaded, the store checks again by itself when the next check is due and tells its listeners (retest 1.7)");
  }
  { // Asked about a post after the next check was due (its timer late: a computer asleep, a throttled page), the
    // store starts the check, once for any number of posts and at most once a minute; the answer reaches listeners.
    await clear();
    const r = await page.evaluate(async ({ DAY, after }) => {
      window.timers.pending = [];
      const s = window.make({ timers: window.timers, channel: null });
      await s.load();
      let told = 0; s.onChange(() => told++);
      const before = window.log.length;
      window.files = after;
      window.clock += DAY + 1; // the timer has not fired
      const firstAnswers = await Promise.all(Array.from({ length: 50 }, () => s.lookup(window.posts.a3)));
      await new Promise((r) => setTimeout(r, 300));
      const index = window.log.slice(before).filter((x) => x.url.endsWith("index.json")).length;
      // Within the day: no more checks, however many lookups.
      for (let i = 0; i < 50; i++) await s.lookup(window.posts.a3);
      await new Promise((r) => setTimeout(r, 100));
      return { first: [...new Set(firstAnswers)], index, told, a3: await s.lookup(window.posts.a3), later: window.log.slice(before).filter((x) => x.url.endsWith("index.json")).length };
    }, { DAY, after: site({ months: { "2026-12": ["zhihu:answer:3"] } }) });
    assert.deepEqual(r, { first: [null], index: 1, told: 1, a3: "https://zhihuman.web.app/review/zhihu/answer/3", later: 1 });
    // Not loaded yet (a page that never asked for the list): a lookup starts nothing.
    await clear();
    assert.equal(await page.evaluate(async (DAY) => { window.clock += DAY + 1; const s = window.make({ timers: window.timers }); await s.lookup(window.posts.a1); await new Promise((r) => setTimeout(r, 100)); return window.log.length; }, DAY), 0);
    ok("a lookup made after the check was due starts it, once for 50 posts and not again within the day; the answer reaches the listeners; a store never loaded asks nothing");
  }
  { // What another page kept meanwhile reaches this page's listeners too: a post looked up before this page had read
    // the stored list (a page starting, a 豆瓣 review or a remembered B 站 cover asked about at once) is told.
    await set(site({ months: { "2026-12": ["zhihu:answer:2"] } }));
    const r = await page.evaluate(async (DAY) => {
      window.clock += DAY + 1;
      const s = window.make({ timers: null, channel: null });
      let told = 0; s.onChange(() => told++);
      const early = await s.lookup(window.posts.a2);
      await window.make({ timers: null, channel: null }).load(); // another page checks first
      await s.load(); // this page's check: claimed already, so nothing is downloaded
      return { early, told, now: await s.lookup(window.posts.a2) };
    }, DAY);
    assert.deepEqual(r, { early: null, told: 1, now: "https://zhihuman.web.app/review/zhihu/answer/2" });
    ok("a page whose stored list changed under it (read at its start, or kept by another page) tells its listeners, without downloading");
  }
  { // The hash on this device is the shared module's: SHA-256("zh-appeal|" + key), first 12 hex.
    const keys = ["zhihu:answer:123", "bili:video:BV1xx411c7mD", "douban:www:42"];
    const pages = await page.evaluate(async (keys) => Promise.all(keys.map(async (k) => {
      const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("zh-appeal|" + k)));
      return Array.from(d.subarray(0, 6), (b) => b.toString(16).padStart(2, "0")).join("");
    })), keys);
    assert.deepEqual(pages, keys.map(listHash));
    ok("crypto.subtle in the page and the shared module give the same list hash");
  }
} finally {
  await browser.close();
}
console.log(`${passed} appeals store tests passed`);
