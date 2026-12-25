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
  assert.doesNotMatch(readFileSync(home, "utf8"), /data-high|data-active|No Time for AI Slop/);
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
  assert.deepEqual(await page.evaluate(() => Array.from(document.fonts, f => f.status)), ["loaded"]);
  for (const [width, height] of [[320,568], [390,844], [568,320], [844,390], [720,768], [721,768], [768,1024], [1024,600], [1280,720], [1440,900]]) {
    await page.setViewport({ width, height, hasTouch: width < 700, isMobile: width < 700 });
    assert.ok(await page.$$eval("#reading .contributors a", links => {
      const boxes = links.map(link => link.getBoundingClientRect());
      const articles = document.querySelector("#reading .work").getBoundingClientRect();
      return boxes.length > 0 && boxes.every((box, i) =>
        box.left >= 0 && box.right <= innerWidth && box.height >= 44 && box.bottom < articles.top &&
        links[i].textContent.trim() === "@" + links[i].pathname.slice(1) &&
        boxes.slice(i + 1).every(next => next.top >= box.bottom || next.left >= box.right));
    }), "Project profiles have separate, visible targets at " + width);
    assert.ok(await page.$$eval("#reading .research-index a", links => {
      const boxes = links.map(link => link.getBoundingClientRect());
      return boxes.length === 3 && boxes.every((box, i) =>
        box.left >= 0 && box.right <= innerWidth && box.height >= 44 &&
        links[i].scrollWidth <= links[i].clientWidth &&
        (!i || (innerWidth <= 800 ? box.top >= boxes[i - 1].bottom : box.left >= boxes[i - 1].right)));
    }), "Research links fit and remain distinct at " + width);
    assert.ok(await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const fits = selector => {
        const node = document.querySelector(selector);
        return node.scrollWidth <= node.clientWidth && node.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(node).lineHeight));
      };
      const button = box("#stores .primary"), more=box("#stores .switch-store"), title=box("#hero-title");
      const metrics = box(".figures"), toggle = box("#land-switch");
      return Math.abs(title.left+title.right-button.left-button.right)<0.5 && more.left>button.right && more.right<=innerWidth && fits("#hero-title") && box("#hero-title").bottom < button.top &&
        box("#hero-title").top < innerHeight / 2 && metrics.bottom < innerHeight &&
        (button.bottom < metrics.top || button.right < metrics.left) &&
        metrics.left >= 0 && metrics.right <= innerWidth &&
        toggle.width === 44 && toggle.height === 44 && box(".brand").left < innerWidth * .1 &&
        toggle.right > innerWidth * .9 && toggle.left > box("nav .gh").right &&
        [...document.querySelectorAll(".tally-item b, .tally-item > span")].every(n => n.scrollWidth <= n.clientWidth) &&
        box(".landscape").height >= innerHeight - box(".top").height - 1 &&
        box("#install").top >= innerHeight - 1 && box("#install .desc").top >= innerHeight &&
        Math.abs(box(".mean-reading b").bottom - box("[data-chars]").bottom) < 1 &&
        document.documentElement.scrollWidth <= innerWidth;
    }), String(width));
  }
  assert.deepEqual(await page.$$eval("h1", ns => ns.map(n => n.textContent)), ["人乎 ZhiHuman"]);
  assert.equal(await page.$("#method"), null);
  assert.equal(await page.$eval(".usage .dateline span", n => n.textContent), "用户实测");
  assert.deepEqual(await page.$$eval(".figures .tally-item > span", items => items.map(n => n.textContent)),
    ["累计检测次数", "累计检测字数", "AI 信号均值"]);
  assert.match(await page.$eval("#stores .primary", n => n.href), /^https:\/\/chromewebstore\.google\.com\//);
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.click('nav a[href="#install"]');
  assert.ok(await page.evaluate(() => {
    const top = document.querySelector(".top").getBoundingClientRect().bottom;
    const title = document.querySelector("#install h2").getBoundingClientRect();
    return location.hash === "#install" && title.top >= top && title.bottom < innerHeight;
  }), "the installation link brings the introduction into view below the sticky header");
  assert.equal(await page.$$eval(".feed-card .ContentItem-title > .zhai-badge", ns => ns.length), 2);
  for (const value of ["true", "false"]) {
    await page.click(".feed-card .zhai-badge");
    assert.equal(await page.$eval(".feed-card .zhai-badge", n => n.getAttribute("aria-pressed")), value);
  }
  await page.click(".z-more");
  assert.ok(await page.$eval(".z-whole", n => !n.hidden));
  await page.click(".z-more");
  assert.ok(await page.$eval(".z-whole", n => n.hidden));
  for (const [key, guide] of [["z", "zhihu"], ["b", "bilibili"], ["d", "douban"]]) {
    await page.click('[data-site="' + key + '"]');
    assert.equal(await page.$eval(".p-guide", n => n.getAttribute("href")), "install/chrome/#" + guide);
    for (const phase of ["off", "on"]) {
      await page.click(".mode-toggle");
      assert.equal(await page.$eval("#platforms", n => n.dataset.phase), phase);
      assert.equal(await page.$eval("#scene-list .example-badge", n => n.inert), phase === "off");
      if (key === "d") assert.equal(await page.$eval(".db-short [data-state=short]", n => getComputedStyle(n).visibility), phase === "off" ? "hidden" : "visible");
    }
    if (key === "b") {
      const red = ".video-face [data-subtitle]";
      const subtitle = await page.$eval(red, node => node.dataset.subtitle);
      assert.match(subtitle, /^字幕 \d+% AI$/);
      await page.hover(red);
      assert.equal(await page.$eval(red, el => getComputedStyle(el, "::after").content), JSON.stringify(subtitle));
      await page.click(red);
      assert.equal(await page.$eval("#reader .example-badge", el => el.innerText.trim()), subtitle);
      assert.match(await page.$eval("#reader .reader-note", el => el.textContent), /模拟情景/);
      await page.keyboard.press("Escape");
    }
    if (key !== "z") {
      await page.click("#scene-list [data-open]");
      assert.ok(await page.$eval("#reader", n => n.open && n.querySelector(".post-text").textContent.length >= 200));
      await page.keyboard.press("Escape");
      assert.equal(await page.$eval("#reader", n => n.open), false);
    }
  }
  assert.equal(await page.evaluate(() => requests.length), 1, "the examples don't fetch anything");
  await page.setUserAgent("Mozilla/5.0 Chrome/150.0 Edg/150.0");
  await page.goto(pathToFileURL(home).href);
  assert.match(await page.$eval("#stores .primary", n => n.href), /^https:\/\/microsoftedge\.microsoft\.com\//);
  await page.click("#stores .switch-store");
  assert.match(await page.$eval("#choices .pick", n => n.href), /^https:\/\/chromewebstore\.google\.com\//);
  const amo = "https://addons.mozilla.org/zh-CN/firefox/addon/%E4%BA%BA%E4%B9%8E/";
  assert.equal(await page.$eval('#choices a[href*="addons.mozilla.org"]', n => n.href), amo);
  assert.equal(await page.$eval('#other-installs a[href*="addons.mozilla.org"]', n => n.href), amo);
  await page.keyboard.press("Escape");
  for (const major of [127, 128, 139]) {
    await page.setUserAgent("Mozilla/5.0 Firefox/" + major + ".0");
    await page.goto(pathToFileURL(home).href);
    assert.equal(await page.$eval("#stores .primary", n => n.getAttribute("href")), "install/firefox/");
    assert.match(await page.$eval("#compat", n => n.textContent), /Firefox 140/);
    assert.equal(!!(await page.$("[data-zip]")), major >= 128);
  }
  for (const [key, ua, dest] of [
    ["Edge", "Chrome/150.0 Edg/150.0", "#first-use"],
    ["Chrome", "Chrome/150.0", "#zhihu"],
    ["Firefox", "Firefox/140.0", "#first-use"],
  ]) {
    await page.setUserAgent("Mozilla/5.0 " + ua);
    await page.goto(pathToFileURL(home).href);
    const base = "install/" + key.toLowerCase() + "/";
    assert.equal(await page.$eval(".home-actions .primary", n => n.getAttribute("href")), base);
    assert.equal(await page.$eval(".p-guide", n => n.getAttribute("href")), base + dest);
    assert.equal(await page.$$eval("#other-installs a", ns => ns.length), 5);
    if (key === "Firefox") {
      assert.equal(await page.$eval("#stores .primary", n => n.href), amo);
      assert.match(await page.$eval("#stores .primary", n => n.textContent), /安装到 Firefox/);
      assert.equal(await page.$eval("#compat", n => n.textContent), "");
      assert.match(await page.$eval("[data-zip]", n => n.textContent), /临时/);
    }
    await page.click("[data-zip]");
    const zip = "https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-" + key.toLowerCase() + ".zip";
    assert.deepEqual(await page.$$eval('#choices a[href$=".zip"]', ns => ns.map(n => n.href)), [zip]);
    if (key === "Firefox") assert.match(await page.$eval("#choices .explain", n => n.textContent), /重启后需重新载入/);
    assert.equal(await page.$eval("#choices .more", n => n.getAttribute("href")), base + "#manual-install");
    await page.keyboard.press("Escape");
  }
  await page.setUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15");
  await page.goto(pathToFileURL(home).href);
  assert.match(await page.$eval("#compat", n => n.textContent), /暂无 Safari 扩展/);
  assert.equal(await page.$eval("#stores .primary", n => n.hash), "#install");
  await page.click("#stores .primary");
  assert.equal(new URL(page.url()).hash, "#install");
  await page.click('[data-site="b"]');
  await page.click("#scene-list [data-open]");
  await page.click("#reader .p-guide");
  assert.ok(await page.$eval("#setup", n => n.open && n.querySelector("a").getAttribute("href") === "install/macos/"));
  assert.equal(await page.$eval("#reader", n => n.open), false);
  await page.click(".academic-note a");
  assert.match(await page.$eval("#choose[open]", n => n.textContent), /不支持用于学术审查/);
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw Error("denied"); } } });
  });
  await page.click(".home-actions .primary");
  assert.equal(await page.$eval("#snack input", n => n.value), "https://zhihuman.web.app/");
  await page.click("#snack button");
  await page.click("#stores .switch-store");
  assert.equal(await page.$$eval("#choices [data-copy-address]", ns => ns.length), 3);
  assert.equal(await page.$eval('#choices [data-copy-address*="addons.mozilla.org"]', n => n.dataset.copyAddress), amo);
  await page.keyboard.press("Escape");
  await page.setUserAgent("Mozilla/5.0 ExampleBrowser/1.0");
  await page.goto(pathToFileURL(home).href);
  assert.equal(await page.$eval("#stores .primary", n => n.hash), "#other-installs");
  assert.equal(await page.$$eval("#other-installs a", ns => ns.length), 6);
  await page.setUserAgent("Mozilla/5.0 Android Mobile Firefox/148.0");
  await page.goto(pathToFileURL(home).href);
  await page.setViewport({ width: 320, height: 568 });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {value: { writeText: async url => { window.copied = url; } }});
  });
  await page.click("#stores .primary");
  assert.equal(await page.evaluate(() => window.copied), "https://zhihuman.web.app/");
  const read = () => page.$$eval("[data-count],[data-chars],[data-mean]", nodes => nodes.map(n => n.textContent));
  assert.deepEqual(await read(), ["235","315,762","30.0"]);
  await page.evaluate(() => {
    inView(false); inView(true);
    requests[0].reply({ detections: 123456789, chars: 99999999, activeDays: 1234567 });
  });
  assert.equal(await page.evaluate(() => requests.length), 1, "slow request has no overlap");
  assert.deepEqual(await read(), ["123,456,789","99,999,999","—"]);
  assert.ok(await page.$$eval(".tally-item b", nodes => nodes.every(n => n.scrollWidth <= n.clientWidth)));
  assert.ok(await page.$eval(".mean-reading small", e => e.hidden), "No stale ratios during rollback");
  assert.equal(await page.evaluate(() => delay()), 800);
  await page.evaluate(() => { inView(false); advance(301000); });
  assert.equal(await page.evaluate(() => requests.length), 1, "no requests below fold");
  await page.evaluate(data => { inView(true); requests.at(-1).reply(data); }, snapshot);
  assert.deepEqual(await read(), ["235","315,762","30.0"], "a correction can lower totals");
  assert.ok(await page.$eval(".mean-reading small", e => !e.hidden));
  assert.equal(await page.evaluate(() => delay()), 2400);
  await page.evaluate(() => { advance(2400); requests.at(-1).reply({ detections: 0, chars: -2 }); });
  assert.deepEqual(await read(), ["235","315,762","30.0"], "no partial updates");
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
  await valley.hover("#land-switch");
  await valley.waitForSelector("#return-auto", { visible: true, timeout: 2000 });
  await valley.click("#return-auto");
  await checkTheme(true, true);
  await scheme("light");
  await checkTheme(false, true);
  console.log("ok   follow, override, reload and restore also recolour the painted ridges");
  await valley.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await valley.waitForSelector(".landscape:not(.has-valley)");
  assert.ok(await valley.$eval(".landscape", el => getComputedStyle(el, "::before").content !== "none"));
  await valley.setViewport({ width: 320, height: 568, isMobile: true, hasTouch: true });
  await valley.tap("#land-switch");
  await valley.waitForSelector("#return-auto", { visible: true, timeout: 2000 });
  assert.ok(await valley.evaluate(() => {
    const r = document.querySelector("#return-auto").getBoundingClientRect();
    return r.right <= innerWidth && r.left >= 0 && r.top >= document.querySelector(".top").getBoundingClientRect().bottom;
  }));
  await valley.tap("#return-auto");
  assert.equal(await valley.$eval("#return-auto", el => el.getAttribute("aria-pressed")), "true");
  await valley.focus("#land-switch");
  await valley.keyboard.press("ArrowDown");
  assert.equal(await valley.evaluate(() => document.activeElement.id), "return-auto");
  await valley.keyboard.press("Escape");
  assert.equal(await valley.evaluate(() => document.activeElement.id), "land-switch");
  await valley.close();
  console.log("ok   valley animates alongside live totals, stops offscreen, resumes and respects reduced motion");
  assert.deepEqual(errors, []);
  console.log("ok   snapshot, responsive first screen, cadence, slow request, visibility, correction, retry and guide links");
} finally {
  await browser.close();
  rmSync(site, { recursive: true, force: true });
}
