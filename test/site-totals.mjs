// The production home page, with only the collector replaced. No network or real user data.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer";
import { OFFLINE } from "./offline.mjs";

const site = mkdtempSync(join(tmpdir(), "zh-totals-"));
const snapshot = { detections: 235, chars: 315762, activeDays: 6, signal80: 47, signalSum: 7050 };
const browser = await puppeteer.launch({ args: ["--no-sandbox", OFFLINE] });
try {
  Object.assign(process.env, { SITE_URL: "https://zhihuman.web.app/", SITE_BASE: "/", PULSE_TEST: "1" });
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json(snapshot);
  try {
    const { buildSite } = await import("../scripts/site.mjs");
    buildSite(site);
  } finally { globalThis.fetch = fetch; }
  const home = join(site, "index.html");
  assert.match(readFileSync(home, "utf8"), /data-count[^>]*>235</);
  assert.match(readFileSync(home, "utf8"), /data-mean>30.0</);
  assert.match(readFileSync(home, "utf8"), /data-high>20.0</);
  for (const font of ["caveat", "notoserifsc"]) {
    assert.match(readFileSync(join(site, "assets", font + "-OFL.txt"), "utf8"), /SIL OPEN FONT LICENSE/);
  }
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    // Control response order, clock and viewport independently of browser and test machine speed.
    let now = 1000000;
    Date.now = () => now;
    Math.random = () => .5;
    window.requests = [];
    window.fetch = (_, options) => new Promise(resolve => {
      requests.push({ options, reply: data => resolve(Response.json(data)) });
    });
    window.IntersectionObserver = class {
      constructor(callback) { window.inView = visible => callback([{ isIntersecting: visible }]); }
      observe() { inView(true); }
    };
    let task;
    window.setTimeout = (fn, delay) => { task = { fn, delay }; return 1; };
    window.clearTimeout = () => { task = null; };
    window.delay = () => task?.delay;
    window.advance = ms => { now += ms; task?.fn(); };
  });
  await page.goto(pathToFileURL(home).href);
  await page.evaluate(() => document.fonts.ready);
  assert.deepEqual(await page.evaluate(() => Array.from(document.fonts, f => f.status)), ["loaded", "loaded"]);
  assert.match(await page.$eval(".purpose .pen", n => getComputedStyle(n).fontFamily), /Caveat/);
  for (const [width, height] of [[320,568], [390,844], [568,320], [844,390], [768,1024], [1024,600], [1280,720], [1440,900]]) {
    await page.setViewport({ width, height, hasTouch: width < 700, isMobile: width < 700 });
    assert.ok(await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const fits = selector => {
        const node = document.querySelector(selector);
        return node.scrollWidth <= node.clientWidth && node.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(node).lineHeight));
      };
      const line = box(".purpose .pen");
      const stroke = box(".purpose svg");
      const button = box(document.querySelector(".take").offsetWidth ? ".take button" : ".get-extension");
      return line.left >= 0 && line.right <= innerWidth && line.top >= box("#hero-title").bottom &&
        stroke.width > 0 && stroke.bottom < button.top && line.bottom < button.top &&
        fits("#hero-title") && fits(".purpose") && box("#hero-title").top < innerHeight / 2 && box(".signal-pair").bottom < innerHeight &&
        box(".signal-pair").right <= innerWidth && box(".signal-pair").left >= 0 &&
        box(".signal-pair > div:last-child").right <= innerWidth &&
        box(".signal-pair > div:last-child > span").left >= box(".signal-pair > div:last-child").left &&
        box(".signal-pair > div:last-child > span").right <= box(".signal-pair > div:last-child").right &&
        (box(".purpose").bottom < box(".figures").top || box(".purpose").right <= box(".figures").left) &&
        box(".landscape").height >= innerHeight - box(".top").height - 1 &&
        box("#install").top >= innerHeight - 1 && box(".intro .desc").top >= innerHeight &&
        Math.abs(box("[data-active]").bottom - box("[data-chars]").bottom) < 1 &&
        document.documentElement.scrollWidth <= innerWidth;
    }), String(width));
  }
  assert.deepEqual(await page.$$eval("h1", ns => ns.map(n => n.textContent)), ["人乎 ZhiHuman"]);
  assert.equal(await page.$eval(".purpose", n => n.textContent), "No Time for AI Slop ...");
  assert.equal(await page.$("#method"), null);
  assert.equal(await page.$eval(".usage .dateline span", n => n.textContent), "用户实测");
  assert.equal(await page.$eval(".signal-heading", n => n.textContent), "AI 信号占比");
  assert.equal(await page.$eval(".signal-pair > div:last-child > span", n => n.textContent), "AI 信号 ≥ 80% 的检测占比");
  assert.match(await page.$eval(".get-extension", n => n.href), /^https:\/\/chromewebstore\.google\.com\//);
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.click('nav a[href="#install"]');
  assert.ok(await page.evaluate(() => {
    const top = document.querySelector(".top").getBoundingClientRect().bottom;
    const title = document.querySelector("#install h2").getBoundingClientRect();
    return location.hash === "#install" && title.top >= top && title.bottom < innerHeight;
  }), "the installation link brings the introduction into view below the sticky header");
  for (const value of ["false", "true"]) {
    await page.click(".sample-badge");
    assert.equal(await page.$eval(".sample-badge", n => n.getAttribute("aria-pressed")), value);
  }
  await page.goto(pathToFileURL(home).href);
  await page.setViewport({ width: 320, height: 568 });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {value: { writeText: async url => { window.copied = url; } }});
  });
  await page.click(".take button");
  assert.equal(await page.evaluate(() => window.copied), await page.$eval(".get-extension", n => n.href));
  const read = () => page.$$eval("[data-count],[data-chars],[data-active]", nodes => nodes.map(n => n.textContent));
  assert.deepEqual(await read(), ["235","315,762","6"]);
  await page.evaluate(() => {
    inView(false); inView(true);
    requests[0].reply({ detections: 123456789, chars: 99999999, activeDays: 1234567 });
  });
  assert.equal(await page.evaluate(() => requests.length), 1, "slow request has no overlap");
  assert.deepEqual(await read(), ["123,456,789","99,999,999","1,234,567"]);
  assert.ok(await page.$$eval("[data-count],[data-chars],[data-active]", nodes => nodes.every(n => n.scrollWidth <= n.clientWidth)));
  assert.ok(await page.$eval("[data-signals]", e => e.hidden), "No stale ratios during rollback");
  assert.equal(await page.evaluate(() => delay()), 800);
  await page.evaluate(() => { inView(false); advance(301000); });
  assert.equal(await page.evaluate(() => requests.length), 1, "no requests below fold");
  await page.evaluate(data => { inView(true); requests.at(-1).reply(data); }, snapshot);
  assert.deepEqual(await read(), ["235","315,762","6"], "a correction can lower totals");
  assert.ok(await page.$eval("[data-signals]", e => !e.hidden));
  assert.equal(await page.evaluate(() => delay()), 2400);
  await page.evaluate(() => { advance(2400); requests.at(-1).reply({ detections: 0, chars: -2 }); });
  assert.deepEqual(await read(), ["235","315,762","6"], "no partial updates");
  assert.equal(await page.evaluate(() => delay()), 10000);
  assert.equal(await page.$(".live"), null);
  assert.equal(await page.$eval("[data-status]", n => n.textContent), "暂未更新");
  await page.evaluate(data => { advance(10000); requests.at(-1).reply(data); }, snapshot);
  assert.equal(await page.evaluate(() => delay()), 2400);
  assert.equal(await page.$eval("[data-status]", n => n.textContent), "实时");
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  assert.equal(await page.$eval("[data-status]", n => n.textContent), "暂未更新");
  for (const guide of ["chrome","macos"]) {
    await page.goto(pathToFileURL(join(site,"install",guide,"index.html")).href);
    assert.ok(await page.$$eval(".guide-shortcuts a", links =>
      links.length > 0 && links.every(a => document.getElementById(a.hash.slice(1)))));
  }
  // Load the built homepage over a synthetic web origin so its optional animation
  // can reuse the SVG. Keep real RAF and visibility observers separate from the
  // simulated clock/collector used by the totals test above.
  const valley = await browser.newPage();
  valley.on("pageerror", error => errors.push(error.message));
  await valley.setRequestInterception(true);
  valley.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/community.json") return request.respond({
      headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify(snapshot),
    });
    if (url.pathname === "/") return request.respond({ contentType: "text/html; charset=utf-8", body: readFileSync(home) });
    const match = /^\/assets\/[\w.-]+\.(svg|js|css|webp)$/.exec(url.pathname);
    if (!match) return request.abort();
    const contentType = { svg: "image/svg+xml", js: "text/javascript", css: "text/css", webp: "image/webp" }[match[1]];
    return request.respond({ contentType, body: readFileSync(join(site, url.pathname)) });
  });
  await valley.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await valley.goto("http://127.0.0.1:8787/");
  await valley.waitForSelector(".has-valley .valley", { visible: true });
  assert.equal(await valley.$(".valley-toggle"), null, "no floating control on the landscape");
  await valley.waitForSelector(".dateline .live");
  const clearSky = () => valley.$eval(".valley", c => {
    const sky = c.getContext("2d").getImageData(0, 0, c.width, Math.floor(c.height * .16));
    return sky.data.every((value, i) => i % 4 !== 3 || value === 0);
  });
  assert.ok(await clearSky(), "no gradient strip above the ridges");
  const capture = () => valley.$eval(".valley", c => c.toDataURL());
  const first = await capture();
  await valley.waitForFunction(old => document.querySelector(".valley").toDataURL() !== old, {}, first);
  await valley.evaluate(() => window.scrollTo({ top: innerHeight * 1.5, behavior: "instant" }));
  await valley.waitForFunction(() => document.querySelector(".valley").getBoundingClientRect().bottom < 0);
  await valley.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const frozen = await capture();
  await valley.evaluate(() => new Promise(resolve => setTimeout(resolve, 180)));
  assert.ok(await capture() === frozen, "offscreen mountains stop drawing");
  await valley.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await valley.waitForFunction(old => document.querySelector(".valley").toDataURL() !== old, {}, frozen);
  await valley.setViewport({ width: 1280, height: 800 });
  await valley.waitForFunction(() => document.querySelector(".valley").width >= 1280);
  assert.ok(await clearSky(), "the empty sky survives a resize");
  // A manual choice survives browser changes and reloads. The auto control resumes live following.
  const scheme = value => valley.emulateMediaFeatures([{ name: "prefers-color-scheme", value }]);
  const checkTheme = async (dark, auto) => {
    await valley.waitForFunction((dark, auto) =>
      document.querySelector("#return-auto").getAttribute("aria-pressed") === String(auto) &&
      document.querySelector("#land-switch").getAttribute("aria-checked") === String(dark) &&
      getComputedStyle(document.body).backgroundColor === (dark ? "rgb(16, 20, 27)" : "rgb(255, 255, 255)"),
      { timeout: 5000 }, dark, auto);
    // Check the painted ridge, not just its CSS. The canvas caches a gradient.
    await valley.waitForFunction(dark => {
      const c = document.querySelector(".valley");
      const pixels = c.getContext("2d").getImageData(2, 0, 1, c.height).data;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] > 45) return dark ? pixels[i] > 120 : pixels[i] < 60;
      }
      return false;
    }, { timeout: 5000 }, dark);
  };
  await scheme("dark");
  await checkTheme(true, true);
  await valley.click("#land-switch");
  await checkTheme(false, false);
  await scheme("light");
  await scheme("dark");
  await valley.reload();
  await checkTheme(false, false);
  await valley.click("#return-auto");
  await checkTheme(true, true);
  await scheme("light");
  await checkTheme(false, true);
  console.log("ok   follow, override, reload and restore also recolour the painted ridges");
  await valley.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await valley.waitForSelector(".landscape:not(.has-valley)");
  assert.ok(await valley.$eval(".landscape", el => getComputedStyle(el, "::before").content !== "none"));
  await valley.close();
  console.log("ok   valley animates alongside live totals, stops offscreen, resumes and respects reduced motion");
  assert.deepEqual(errors, []);
  console.log("ok   snapshot, responsive first screen, cadence, slow request, visibility, correction, retry and guide links");
} finally {
  await browser.close();
  rmSync(site, { recursive: true, force: true });
}
