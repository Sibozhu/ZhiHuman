import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { OFFLINE } from "./offline.mjs"; // nothing reaches a live website (the appeals list, a collector)

const origin = "https://movie.douban.com";
const subject = "/subject/6078003/";
const prioritySubject = "/subject/6100201/", scrollSubject = "/subject/6100202/";
const longSubject = "/subject/6100203/";
const comment = (id, text) => `<div class="comment-item" data-cid="${id}" id="${id}"><div class="comment">
  <h3><span class="comment-vote"><button>有用</button></span><span class="comment-info">观众</span></h3>
  <p class="comment-content"><span class="short">${text}</span></p></div></div>`;
const review = (id, href, preview, { rid = "", extra = "" } = {}) => `<div class="main review-item" id="${id}">
  <div class="main-bd"><h2>${href ? `<a href="${href}">测试影评</a>` : "测试影评"}</h2>
  <div class="review-short"${rid ? ` data-rid="${rid}"` : ""}><div class="short-content">${preview} <a class="unfold" href="#">（展开）</a></div></div>
  ${extra}</div></div>`;
const reviewBody = (html) => `<div id="link-report"><div class="review-content" itemprop="reviewBody">${html}</div></div>`;
const otherText = `<blockquote>${"引用".repeat(200)}</blockquote><span hidden>${"隐藏".repeat(200)}</span>`;
const wrap = (html) => `<!doctype html><html lang="zh"><meta charset="utf-8"><style>
  body{margin:12px;font:14px/1.45 sans-serif} h2,h3,p{margin:0} .comment-item,.review-item{padding:6px}
</style><div id="content"><div class="article">${html}</div></div></html>`;
const preview = "电影用几个缓慢的镜头交代了故事的背景和主角的处境。";
const hiddenFull = (text) => `<div class="full-content" hidden style="visibility: hidden"><div class="review-content">
  <p>${text}</p>${otherText}<span style="visibility:hidden">${"隐藏辅助内容".repeat(45)}</span></div></div>`;
const work = `<div id="hot-comments">${comment("short", "甲".repeat(199) + otherText)}${comment("exact", "甲".repeat(200))}</div>
  <div id="reviews-wrapper"><div class="review-list">
  ${review("first", "/review/101/?from=fixture", preview)}
  ${review("second", null, preview, { rid: "102" })}
  ${review("duplicate", `${origin}/review/102/?from=another`, preview)}
  ${review("embedded", "/review/106/", preview, { extra: hiddenFull("乙".repeat(230)) })}
  ${review("embedded-short", "/review/108/", preview, { extra: hiddenFull("乙".repeat(199)) })}
  <div class="review-item" id="expanded"><h2><a href="/review/105/">已显示全文</a></h2>
    <div class="review-content"><p>${"甲".repeat(250)}</p>${otherText}</div></div></div></div>`;
const listings = `<div class="review-list">${review("fallback", "/review/107/", preview)}
  ${review("refused", "/review/103/", preview)}
  ${review("queued", "/review/104/", "乙".repeat(205))}
  ${review("deferred", "/review/109/", preview)}
  ${review("external", "https://outside.invalid/review/990/", preview)}</div>`;
const positioned = (id, rid, top) => `<div style="position:absolute;top:${top}px">${review(id, `/review/${rid}/`, preview)}</div>`;
const priority = `<div class="review-list" style="height:1600px">
  ${positioned("first-below", 201, 900)}${positioned("second-below", 203, 1020)}${positioned("on-screen", 202, 20)}</div>`;
const scroll = `<div class="review-list" style="height:2300px">
  ${positioned("stale", 204, 20)}${positioned("target", 205, 1520)}</div>`;
const staged = `<div class="review-list" style="height:2300px">
  ${review("long", "/review/206/", preview)}
  <div style="position:absolute;top:1520px">${review("at-cutoff", null, preview, { extra: hiddenFull("丙".repeat(6000)) })}</div></div>`;
const cachedReview = `<h1 id="cached-review">从列表打开的影评</h1>${reviewBody(`<p>${"甲".repeat(6000)}</p><p>${"乙".repeat(1200)}</p>`)}
  <div id="comments">${comment("detail-reply", "乙".repeat(250))}</div>`;
const directReview = `<h1 id="direct-review">直接打开的长评</h1>${reviewBody(`<p>${"丙".repeat(1200)}</p><p>${"甲".repeat(6000)}</p>`)}
  <div style="height:1200px"></div>`;
const docs = new Map([
  ["/subject/6100204/", review("medium", null, preview, { extra: hiddenFull("甲".repeat(2400) + "乙".repeat(1200)) }) + comment("waiting", "乙".repeat(237))],
  [subject, work], [`${subject}comments`, comment("comments-page", "乙".repeat(220))],
  [`${subject}reviews`, listings], [`${subject}discussion`, work],
  [prioritySubject, priority], [scrollSubject, scroll], [longSubject, staged],
  ["/review/206/", cachedReview], ["/review/207/", directReview],
]);
const json = (data, status = 200) => ({ status, contentType: "application/json; charset=utf-8", body: JSON.stringify(data) });
const details = new Map([
  ["/j/review/101/full", json({ html: reviewBody(`<p>${"甲".repeat(660)}</p><p>${"乙".repeat(660)}</p>${otherText}<img src="/not-loaded.png">`) })],
  ["/j/review/102/full", json({ html: `<p>${"乙".repeat(240)}</p>${otherText}` })],
  ["/j/review/107/full", json({}, 404)],
  ["/review/107/", { status: 200, contentType: "text/html; charset=utf-8", body: wrap(reviewBody(`<p>${"甲".repeat(220)}</p>`)) }],
  ["/j/review/103/full", json({ message: "请稍后再访问" }, 429)],
  ["/j/review/206/full", json({ html: reviewBody(`<p>${"甲".repeat(6000)}</p><p>${"乙".repeat(1200)}</p>`) })],
]);
for (const id of [201, 202, 203, 204, 205]) {
  details.set(`/j/review/${id}/full`, json({ html: `<p>${"丙".repeat(id + 25)}</p>` }));
}

const scratch = mkdtempSync(join(tmpdir(), "zhihuman-douban-feed-"));
const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
try {
  cpSync(new URL(process.env.PULSE_TEST ? "../release/pulse-chrome/" : "../dist/", import.meta.url), scratch, { recursive: true });
  writeFileSync(join(scratch, "models", "model_manifest.json"), '{"files":[]}');
  writeFileSync(join(scratch, "worker.js"), `self.onmessage = async ({ data: m }) => {
    if (m.type === "init") postMessage({ type: "ready", modelName: "fixture", info: { backend: "wasm", threads: 1 },
      aiThreshold: 0.5, tokenThreshold: 0.5, strongThreshold: 0.9 });
    if (m.type !== "score") return;
    if (m.notifyStart) postMessage({ type: "started", job: m.job });
    // A chunk that begins with 丁 or 戊 meets a backend failure the first time it is scored. The model host then
    // starts the worker afresh, so what has failed already is kept outside the worker (and written before it is acted on).
    const once = (name) => new Promise((resolve) => { const open = indexedDB.open("fixture-failures", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("seen");
      open.onsuccess = () => { const tx = open.result.transaction("seen", "readwrite"), store = tx.objectStore("seen"), get = store.get(name);
        get.onsuccess = () => store.put(1, name); tx.oncomplete = () => resolve(!get.result); }; });
    if (/^[丁戊]/.test(m.chunks[0]) && await once(m.chunks[0][0] + m.chunks[0].length)) { postMessage({ type: "error", phase: "score", job: m.job, message: "device lost", fatal: true }); return; }
    if (m.chunks[0].length === 660) await new Promise((resolve) => setTimeout(resolve, 3500));
    if (m.chunks.length === 1 && m.chunks[0].length === 1200) await new Promise((resolve) => setTimeout(resolve, 180));
    m.chunks.forEach((text, index) => {
      const p = text.startsWith("甲") ? 0.01 : 0.99;
      postMessage({ type: "chunk", job: m.job, index, result: { bodyTokens: text.length,
        pAi: p, sentences: [{ s: 0, e: text.length, mean: p }] } });
    });
    postMessage({ type: "done", job: m.job });
  };`);
  const id = await browser.installExtension(scratch);
  const extension = (await browser.extensions()).get(id);
  const welcome = await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/welcome.html`);
  await (await welcome.asPage()).close();
  await browser.defaultBrowserContext().setCookie({ name: "fixture_session", value: "test_only", domain: "movie.douban.com", path: "/", secure: true });

  const reads = [], unexpected = [];
  let overlapped;
  async function newPage(site = origin) {
    const page = await browser.newPage();
    await page.setViewport({ width: 900, height: 800 });
    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      const url = new URL(request.url());
      if (url.origin === site && docs.has(url.pathname) && request.isNavigationRequest()) {
        await request.respond({ status: 200, contentType: "text/html; charset=utf-8", body: wrap(docs.get(url.pathname)) });
      } else if (url.origin === site && details.has(url.pathname) && !request.isNavigationRequest()) {
        reads.push({ url: url.href, at: Date.now(), headers: request.headers() });
        if (site === origin && url.pathname === "/j/review/102/full") overlapped = await page.$eval("#first .zh-douban-badge", b => [b.dataset.state, b.textContent]);
        await request.respond(details.get(url.pathname));
      } else {
        if (url.pathname !== "/favicon.ico") unexpected.push(url.href);
        await request.abort();
      }
    });
    return page;
  }
  function waitForLabel(page, row, label) {
    return page.waitForFunction((row, label) => document.querySelector(`#${row} .zh-douban-badge`)?.textContent === label,
      { timeout: 10000 }, row, label);
  }

  let trialPanel;
  if (process.env.PULSE_TEST) {
    trialPanel=await browser.newPage();
    await trialPanel.goto("chrome-extension://"+id+"/sidepanel.html");
  }
  const page = await newPage();
  await page.goto(origin + subject);
  assert.match(await page.evaluate(() => document.cookie), /fixture_session=test_only/);
  await waitForLabel(page, "short", "字数不足");
  assert.match(await page.$eval("#short .zh-douban-badge", (el) => el.title), /当前 199 字/);
  await waitForLabel(page, "exact", "0% AI");
  await page.$eval("#exact .short", (el) => { el.textContent = "乙".repeat(200); });
  await waitForLabel(page, "exact", "100% AI");
  await waitForLabel(page, "first", "50% AI");
  await waitForLabel(page, "second", "100% AI");
  await waitForLabel(page, "duplicate", "100% AI");
  await waitForLabel(page, "expanded", "0% AI");
  await waitForLabel(page, "embedded", "100% AI");
  await waitForLabel(page, "embedded-short", "字数不足");
  assert.equal(await page.$eval("#embedded .full-content", (el) => el.hidden && getComputedStyle(el).display === "none"), true);
  assert.match(await page.$eval("#embedded .zh-douban-badge", (el) => el.title), /正文（230 字）/);
  assert.match(await page.$eval("#embedded-short .zh-douban-badge", (el) => el.title), /当前 199 字/);
  assert.match(await page.$eval("#first .zh-douban-badge", (el) => el.title), /正文（1320 字）/);
  // In the line of its title; positioned only so that its appeal chip can stand beside it (static/badge-offer.css).
  assert.equal(await page.$eval("#first h2 .zh-douban-badge", (el) => getComputedStyle(el).position), "relative");
  assert.equal(page.url(), origin + subject);
  assert.deepEqual(overlapped, ["running", ""]);
  if (trialPanel) {
    // The loopback trial counts detections, on unless switched off. It has no post records.
    await trialPanel.waitForFunction(()=>JSON.parse(localStorage.getItem("outbox-v3"))?.pending.detections>0,{timeout:3000});
    const pending=await trialPanel.evaluate(()=>JSON.parse(localStorage.getItem("outbox-v3")).pending);
    assert.ok(!pending.posts && !pending.samples);
    assert.equal(await trialPanel.$("#share-posts"), null);
    console.log("Loopback trial: Douban detections are counted, without post records");
    await trialPanel.close();
  }
  console.log("Douban work pages score folded bodies in place, reuse the native expand request, and prefetch while the previous review is scored.");

  await page.reload();
  await waitForLabel(page, "first", "50% AI");
  await waitForLabel(page, "second", "100% AI");
  assert.equal(reads.length, 2, "revisiting a list reuses both anonymous bodies");
  await page.$eval("#first", el => el.insertAdjacentHTML("beforeend", '<div class="review-content"><p>' + "甲".repeat(310) + '</p></div>'));
  await waitForLabel(page, "first", "0% AI");
  console.log("Douban prefers newly expanded text over a reused anonymous read.");

  // What makes the script read the page again. Every scan paints every badge once, so the page itself can count
  // the scans on one badge whose card is left alone.
  docs.set("/subject/6100207/", comment("watched", "乙".repeat(220)) + comment("other", "甲".repeat(220)));
  const calm = await newPage();
  await calm.goto(origin + "/subject/6100207/");
  await waitForLabel(calm, "watched", "100% AI");
  await waitForLabel(calm, "other", "0% AI");
  await calm.bringToFront();
  await calm.evaluate(() => {
    window.scans = 0;
    new MutationObserver((records) => { window.scans += records.length; })
      .observe(document.querySelector("#watched .zh-douban-badge"), { attributes: true, attributeFilter: ["title"] });
  });
  const scans = async (change, ...args) => {
    const before = await calm.evaluate(() => window.scans);
    await calm.evaluate(change, ...args);
    await calm.evaluate(async () => { for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame); });
    return await calm.evaluate(() => window.scans) - before;
  };
  assert.equal(await scans(() => {}), 0, "a page at rest is not read again");
  // Outside the content column nothing is a card: elements, classes, text, styles and links there are left alone.
  assert.equal(await scans(() => document.body.insertAdjacentHTML("afterbegin", '<div id="top-bar" class="nav"><a id="tab" href="/explore">发现</a><span id="clock">09:00</span></div>')), 0);
  assert.equal(await scans(() => document.querySelector("#top-bar").classList.toggle("open")), 0);
  assert.equal(await scans(() => document.querySelector("#tab").classList.toggle("on")), 0);
  assert.equal(await scans(() => { document.querySelector("#clock").firstChild.data = "09:01"; }), 0);
  assert.equal(await scans(() => { document.querySelector("#clock").textContent = "09:02"; }), 0);
  assert.equal(await scans(() => { document.querySelector("#top-bar").style.top = "-40px"; document.querySelector("#tab").href = "/explore/2"; }), 0);
  assert.equal(await scans(() => document.querySelector("#top-bar").remove()), 0);
  // Inside the column but in no card: a new element may hold cards and is read once; its text and its style are not.
  assert.equal(await scans(() => document.querySelector("#content").insertAdjacentHTML("beforeend", '<div class="aside"><p id="count">12 人看过</p></div>')), 1);
  assert.equal(await scans(() => { document.querySelector("#count").firstChild.data = "13 人看过"; }), 0);
  assert.equal(await scans(() => { document.querySelector("#count").textContent = "14 人看过"; }), 0);
  assert.equal(await scans(() => { document.querySelector(".aside").style.minHeight = "40px"; document.querySelector("#count").hidden = true; }), 0);
  // A class in the column can make an element a card or mark the page as restricted: read once.
  assert.equal(await scans(() => document.querySelector(".aside").classList.toggle("open")), 1);
  // What a scan depends on is read once each: a card's class and text, and the style or class of what is around it.
  assert.equal(await scans(() => document.querySelector("#other").classList.toggle("hover")), 1);
  assert.equal(await scans(() => { document.querySelector("#other .comment-info").firstChild.data = "另一位观众"; }), 1);
  assert.equal(await scans(() => { document.querySelector(".article").style.opacity = "0.99"; }), 1);
  assert.equal(await scans(() => { document.body.className = "wide"; }), 1);
  // A new card is read once: the badge we put on it does not start another reading.
  assert.equal(await scans((html) => document.querySelector("#other").insertAdjacentHTML("afterend", html), comment("added", "乙".repeat(210))), 1);
  await waitForLabel(calm, "added", "100% AI");
  // The page takes our badge away: it is put back.
  assert.equal(await scans(() => document.querySelector("#added .zh-douban-badge").remove()), 1);
  assert.deepEqual(await calm.$$eval(".zh-douban-badge", (badges) => badges.map((b) => b.textContent)), ["100% AI", "0% AI", "100% AI"]);
  await calm.close();
  await page.bringToFront();
  console.log("Douban reads a page again for changes that can alter its cards, once each; changes elsewhere and its own badges start no scan.");

  const priorityPage = await newPage();
  await priorityPage.goto(origin + prioritySubject);
  await waitForLabel(priorityPage, "on-screen", "100% AI");
  await waitForLabel(priorityPage, "first-below", "100% AI");
  const readPaths = () => reads.map(({ url }) => new URL(url).pathname);
  assert.deepEqual(readPaths().slice(2), ["/j/review/202/full", "/j/review/201/full"]);
  await new Promise((resolve) => setTimeout(resolve, 2550));
  assert.equal(await priorityPage.$eval("#second-below .zh-douban-badge", (el) => el.textContent), "");
  assert.equal(await priorityPage.$eval("#second-below .zh-douban-badge", b => b.dataset.state), "read");
  await priorityPage.evaluate(() => window.scrollTo(0, 400));
  await waitForLabel(priorityPage, "second-below", "100% AI");

  await priorityPage.goto(origin + scrollSubject);
  await priorityPage.waitForSelector("#stale .zh-douban-badge [data-zh-dots]");
  await priorityPage.evaluate(() => window.scrollTo(0, 1500));
  await waitForLabel(priorityPage, "target", "100% AI");
  assert.deepEqual(readPaths().slice(2), ["/j/review/202/full", "/j/review/201/full", "/j/review/203/full", "/j/review/205/full"]);
  await priorityPage.close();
  console.log("Douban reads visible reviews first, prefetches one adjacent card, and withdraws an offscreen request before its slot.");

  const longPage = await newPage();
  await longPage.goto(origin + longSubject);
  await waitForLabel(longPage, "long", "0% AI…");
  assert.match(await longPage.$eval("#long .zh-douban-badge", (el) => el.title), /正文开头约 1200 字/);
  await longPage.$eval("#long", (el, html) => el.insertAdjacentHTML("afterend", html), comment("new-visible", "乙".repeat(230)));
  await waitForLabel(longPage, "new-visible", "100% AI");
  assert.equal(await longPage.$eval("#long .zh-douban-badge", (el) => el.dataset.state), "partial");
  await longPage.evaluate(() => window.scrollTo(0, 1500));
  await waitForLabel(longPage, "at-cutoff", "100% AI");
  await new Promise((resolve) => setTimeout(resolve, 1100));
  assert.equal(await longPage.$eval("#long .zh-douban-badge", (el) => el.textContent), "0% AI…");
  await longPage.evaluate(() => window.scrollTo(0, 0));
  await waitForLabel(longPage, "long", "17% AI");
  assert.match(await longPage.$eval("#long .zh-douban-badge", (el) => el.title), /正文（7200 字）/);
  assert.equal(readPaths().filter((path) => path === "/j/review/206/full").length, 1);
  await longPage.goto(`${origin}/review/206/?from=fixture`);
  await waitForLabel(longPage, "cached-review", "17% AI");
  assert.equal(await longPage.$("#detail-reply .zh-douban-badge"), null);
  await longPage.goto(`${origin}/review/207/`);
  await waitForLabel(longPage, "direct-review", "100% AI…");
  await longPage.evaluate(() => window.scrollTo(0, 1500));
  assert.ok(await longPage.evaluate(() => window.scrollY > 100));
  await waitForLabel(longPage, "direct-review", "17% AI");
  assert.equal(readPaths().filter((path) => path.includes("206") || path.includes("207")).length, 1);
  await longPage.goto(origin + "/subject/6100204/");
  await waitForLabel(longPage, "waiting", "100% AI");
  assert.equal(await longPage.$eval("#medium .zh-douban-badge", el => el.dataset.state), "partial");
  await waitForLabel(longPage, "medium", "33% AI");
  console.log("A second visible comment gets a turn before a 3600-character review finishes.");
  await longPage.close();
  console.log("Douban completes long reviews, reuses the list score in the title, and keeps scoring an open review while the reader scrolls.");

  const reviewPage = await newPage();
  await reviewPage.goto(`${origin}${subject}reviews?sort=hotest`);
  await waitForLabel(reviewPage, "fallback", "0% AI");
  await waitForLabel(reviewPage, "refused", "展开后检测");
  await waitForLabel(reviewPage, "queued", "摘要 100% AI");
  await waitForLabel(reviewPage, "deferred", "暂缓读取");
  await waitForLabel(reviewPage, "external", "展开后检测");
  assert.match(await reviewPage.$eval("#refused .zh-douban-badge", (el) => el.title), /已暂停读取/);
  assert.deepEqual(readPaths().slice(-3), ["/j/review/107/full", "/review/107/", "/j/review/103/full"]);
  for (let i = 1; i < reads.length; i++) {
    // After three successes the shared gate may reduce the interval to 2 s. A 404 resets it.
    const gap = i < 3 || readPaths()[i - 1] === "/j/review/107/full" ? 2500 : 2000;
    assert.ok(reads[i].at - reads[i - 1].at >= gap - 150, `shared gap before read ${i + 1} must be at least ${gap} ms (150 ms scheduling tolerance)`);
  }
  assert.equal(reads.every(({ headers }) => !headers.cookie && !headers.referer), true);
  assert.deepEqual(unexpected, []);
  console.log("Douban review reads use one rate gate across tabs and both endpoints. A 404 falls back to the detail page. A 429 pauses further reads.");

  await reviewPage.goto(`${origin}${subject}comments?start=20`);
  await waitForLabel(reviewPage, "comments-page", "100% AI");
  await extension.triggerAction(reviewPage);
  const panel = await (await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/sidepanel.html`)).asPage();
  await panel.waitForFunction(() => document.querySelector("#speed-sites")?.textContent.includes("豆瓣本次会话读取 10 次，遭拒或限流 1 次"));
  const speed = await panel.evaluate(() => JSON.parse(localStorage.getItem("speed-log")));
  assert.ok(speed.some((r) => r.site === "douban" && r.reuse === "cache" && r.inferMs === 0));
  assert.ok(speed.some((r) => r.site === "douban" && r.reuse === "cache" && r.chars === 7200));
  assert.ok(speed.some((r) => r.site === "douban" && Number.isFinite(r.page?.slotMs) && Number.isFinite(r.page?.readMs)));
  assert.ok(speed.some((r) => r.site === "douban" && Number.isFinite(r.partMs)));
  assert.ok(speed.some((r) => r.site === "douban" && r.chars === 6000 && r.partMs == null));
  assert.ok(!JSON.stringify(speed).includes("douban.com"));
  const toggle = (checked) => panel.$eval("#opt-douban", (el, checked) => {
    el.checked = checked; el.dispatchEvent(new Event("change", { bubbles: true }));
  }, checked);
  await toggle(false);
  await reviewPage.waitForSelector(".zh-douban-badge", { hidden: true });
  await toggle(true);
  await waitForLabel(reviewPage, "comments-page", "100% AI");
  await reviewPage.goto(`${origin}${subject}discussion`);
  await reviewPage.waitForNetworkIdle();
  assert.equal(await reviewPage.$(".zh-douban-badge"), null);
  console.log("Douban short-comment pages support the side-panel switch. Unrelated subject pages are skipped.");

  // Film is still paused. Both other origins must be usable, even with the same IDs.
  for (const host of ["book", "music"]) {
    const site = `https://${host}.douban.com`;
    const other = host === "book" ? "music" : "book";
    const section = await newPage(site);
    const route = host === "book" ? "/subject/1041482/" : "/subject/1406522/";
    const entry = comment("brief", "甲".repeat(199)) +
      review("public", site + "/review/102/?from=work", preview, { rid: "102", extra: '<div class="full-content" hidden></div>' }) +
      review("wrong", `https://${other}.douban.com/review/102/`, preview, { rid: "102" }) +
      review("embedded", "/review/106/", preview, { extra: hiddenFull("乙".repeat(220)) });
    docs.set(route, entry);
    docs.set(route + "comments/", comment("enough", "甲".repeat(200)));
    docs.set(route + "reviews/", review("id-only", null, preview, { rid: "102" }));
    await browser.defaultBrowserContext().setCookie({ name: "fixture_session", value: "private", domain: new URL(site).hostname, path: "/", secure: true });
    const before = reads.length;
    await section.goto(site + route);
    await waitForLabel(section, "brief", "字数不足");
    await waitForLabel(section, "public", "100% AI");
    await waitForLabel(section, "wrong", "展开后检测");
    await waitForLabel(section, "embedded", "100% AI");
    await section.goto(site + route + "comments/?start=20");
    await waitForLabel(section, "enough", "0% AI");
    await section.goto(site + route + "reviews/?sort=time");
    await waitForLabel(section, "id-only", "100% AI");
    assert.deepEqual(reads.slice(before).map(r => r.url), [site + "/j/review/102/full"]);
    assert.ok(!reads[before].headers.cookie && !reads[before].headers.referer);
    await section.close();
  }
  const www = "https://www.douban.com";
  const fixture = (body) => ({ status: 200, contentType: "text/html; charset=utf-8", body: wrap(body) });
  const open = async (site, path, body) => {
    docs.set(path, body);
    const tab = await newPage(site);
    tab.setDefaultTimeout(5000);
    await tab.goto(site + path);
    return tab;
  };
  const long = "乙".repeat(210);
  details.set("/review/345/", fixture(reviewBody(long)));
  details.set("/location/drama/review/345/", fixture(reviewBody("甲".repeat(210))));
  const start = reads.length;
  details.set("/review/123/",fixture("<title>示例（游戏）攻略</title>"+reviewBody(long)));
  const game = await open(www, "/game/12/", '<section class="game-content">' + review("guide", "/review/123/", preview) + '</section>' +
    '<section id="reviews-wrapper" class="game-content">' + review("critique", "/review/345/", preview) + '</section>' +
    '<li class="comment-item" id="gameShort"><div class="info"><div class="user-info">玩家</div><p><span class="short">短</span><span hidden class="full">' + long + '</span></p></div></li>');
  await waitForLabel(game,"critique","100% AI");
  await waitForLabel(game,"gameShort","100% AI");
  await waitForLabel(game,"guide","100% AI");
  await game.close();
  const guide = await open(www,"/review/123/",'<title>示例（游戏）攻略</title><h1 id="gameTitle">攻略</h1>'+reviewBody(long));
  await waitForLabel(guide,"gameTitle","100% AI");
  await guide.close();
  const drama = await open(www,"/location/drama/12/reviews",review("drama","/location/drama/review/345/",preview));
  await waitForLabel(drama,"drama","0% AI");
  await drama.close();
  const bookHost = "https://book.douban.com";
  details.set("/annotation/123/",fixture('<pre id="link-report"><figure>'+long+'</figure>甲</pre>'));
  const note = await open(bookHost,"/subject/45/annotation",'<li id="ann"><h3><a href="/annotation/123/">笔记</a></h3><div class="reading-note"><div class="short">甲</div></div></li>');
  await waitForLabel(note,"ann","字数不足");
  await note.close();
  const profile = await open(www,"/people/test/",'<ul id="entry"><li class="pl2 clst"><a href="https://book.douban.com/review/123/">标题</a></li><li class="clst"><div class="review-short">'+long+'</div></li></ul>');
  await waitForLabel(profile,"entry","摘要 100% AI");
  await profile.close();
  const search = await open(www,"/search",'<div class="result" id="entry"><div class="content"><h3><a href="/review/345/">标题</a></h3><p>摘要</p></div></div>');
  await waitForLabel(search,"entry","100% AI");
  await search.evaluate((text) => {
    document.querySelector("#content").innerHTML = '<div id="search-result-root"><div class="DouWeb-SR-subject-card">作品标题</div><div id="modern" class="DouWeb-SR-base-layout"><div class="DouWeb-SR-article-preview-content"><span class="DouWeb-SR-article-preview-title"><a href="/doubanapp/dispatch?uri=%2Freview%2F123">攻略</a></span><span class="DouWeb-SR-article-preview-abstract">摘要</span></div></div><div class="DouWeb-SR-base-layout" id="status"><span class="DouWeb-SR-article-preview-abstract">'+text+'</span></div></div>';
  },long);
  await waitForLabel(search,"modern","100% AI");
  await waitForLabel(search,"status","摘要 100% AI");
  assert.equal(await search.$(".DouWeb-SR-subject-card .zh-douban-badge, .DouWeb-SR-article-preview-content .zh-douban-badge"),null);
  await search.$eval("#modern a",a=>a.href="/link2/?url=https%3A%2F%2Fwww.douban.com%2Flocation%2Fdrama%2Freview%2F345%2F");
  await waitForLabel(search,"modern","0% AI");
  await search.close();
  assert.deepEqual(reads.slice(start).map(r => r.url),[www+"/review/123/",www+"/review/345/",www+"/location/drama/review/345/",bookHost+"/annotation/123/"]);
  console.log("Game guides and dynamic search cards included, drama and game IDs separated, excerpts scoped, annotation quotes excluded.");
  const guest = '<div id="db-global-nav"><div class="top-nav-info"><a class="nav-login">登录</a></div></div>';
  const topicBody = '<h1 id="post">标题</h1><div class="topic-doc"><div class="topic-richtext"><blockquote>'+long+'</blockquote>'+"甲".repeat(220)+'</div></div>';
  const reply = '<div class="reply-doc" id="reply"><h4>作者</h4><div class="reply-content"><div class="reply-quote">'+"甲".repeat(300)+'</div>'+long+'</div></div>';
  const small = '<div class="reply-doc" id="small"><p class="reply-content"><span class="quote">'+long+'</span>谢谢</p></div>';
  const diaryBody = '<h1 id="diary">日记</h1><div id="link-report" class="note">'+long+'</div>';
  details.set("/group/topic/456/",fixture(guest+topicBody+reply));
  details.set("/note/456/",fixture(diaryBody));
  const beforeCommunity = reads.length;
  const groupPage = await open(www,"/group/demo/discussion",'<table class="olt"><tr id="t"><td class="title"><a href="/group/topic/456/?from=list">讨论</a></td></tr></table>');
  await waitForLabel(groupPage,"t","0% AI");
  await groupPage.close();
  const topicPage = await open(www,"/group/topic/456/",guest+topicBody+reply+small);
  await waitForLabel(topicPage,"post","0% AI");
  await waitForLabel(topicPage,"reply","100% AI");
  assert.equal(await topicPage.$("#small .zh-douban-badge"),null);
  await topicPage.$eval(".nav-login",el=>el.remove());
  await topicPage.waitForSelector(".zh-douban-badge",{hidden:true});
  await topicPage.close();
  const stream = await open(www,"/",'<div id="di" class="note-item"><h3><a href="/note/456/">日记</a></h3></div>'+
    '<div id="s" class="status-item"><div class="status-content"><span class="status-text">'+long+'</span></div><div class="reshared"><p class="status-content">'+long+'</p></div></div>');
  await waitForLabel(stream,"di","100% AI");
  await waitForLabel(stream,"s","100% AI");
  assert.equal(await stream.$(".reshared .zh-douban-badge"),null);
  await stream.$eval(".status-text",el=>el.textContent="甲".repeat(210));
  await waitForLabel(stream,"s","0% AI");
  await stream.close();
  const diag = await open(www,"/note/456/",diaryBody);
  await waitForLabel(diag,"diary","100% AI");
  await diag.close();
  const listPage = await open(www,"/doulist/22/",'<h1 id="intro">豆列</h1><div class="doulist-about">'+long+'</div><div class="doulist-item" id="rec"><div class="title">书名</div><div class="ft"><blockquote class="comment"><span>评语：</span>'+"甲".repeat(200)+'</blockquote></div></div>');
  await waitForLabel(listPage,"intro","100% AI");
  await waitForLabel(listPage,"rec","0% AI");
  await listPage.close();
  const activity = await open(www,"/event/2/",'<div class="detail-wrapper"><h2 id="event">活动详情</h2><div id="edesc_s">'+long+'</div></div>');
  await waitForLabel(activity,"event","100% AI");
  await activity.close();
  assert.deepEqual(reads.slice(beforeCommunity).map(r=>r.url),[www+"/group/topic/456/",www+"/note/456/"]);
  assert.ok(reads.slice(beforeCommunity).every(r=>!r.headers.cookie && !r.headers.referer));
  console.log("Community: public topic reads, guest-only replies, quotes, diary, stream changes, event and doulist.");
  const denied = await open(www,"/group/hidden/",'<div class="group-private"><table class="olt"><tr><td class="title"><a href="/group/topic/912/">组内</a></td></tr></table></div>');
  await denied.waitForNetworkIdle();
  assert.equal(await denied.$(".zh-douban-badge"),null);
  await denied.close();
  details.set("/group/topic/915/",{status:403,contentType:"text/html",body:"<title>没有访问权限</title>你没有权限访问这个页面。"});
  details.set("/group/topic/916/",fixture(guest+topicBody));
  const mixed = await open(www,"/group/205905/",'<table class="olt">'+[915,916].map(n=>'<tr id="t'+n+'"><td class="title"><a href="/group/topic/'+n+'/">讨论</a></td></tr>').join("")+'</table>');
  await waitForLabel(mixed,"t915","全文不可用");
  await waitForLabel(mixed,"t916","0% AI");
  await mixed.close();
  const refusalStart = reads.length;
  details.set("/group/topic/913/", {status:403,contentType:"text/html",body:wrap(topicBody)});
  const restrictedList = await open(www,"/group/explore/",'<div class="topics">'+[913,914].map(n=>'<div class="channel-item" id="topic'+n+'"><h3><a href="/group/topic/'+n+'/">话题</a></h3></div>').join("")+'</div>');
  await waitForLabel(restrictedList,"topic914","暂缓读取");
  assert.deepEqual(reads.slice(refusalStart).map(r=>r.url),[www+"/group/topic/913/"]);
  await restrictedList.close();
  console.log("A private list triggers no read. One forbidden public request pauses the remaining topics.");

  // A backend failure on a whole comment and on the rest of a long review. Each is shown, neither is asked for
  // again by itself, and a click (or the keyboard) on a badge asks for that card once more.
  const failing = await open(origin, "/subject/6100205/", comment("fails", "丁".repeat(230)) + comment("fine", "乙".repeat(240)) +
    review("breaks", null, preview, { extra: hiddenFull("甲".repeat(6000) + "戊".repeat(1200)) }));
  const shown = (row) => failing.$eval(`#${row} .zh-douban-badge`, (b) => [b.dataset.state, b.textContent, b.title, b.tabIndex, b.getAttribute("role")]);
  await waitForLabel(failing, "fails", "检测失败");
  await waitForLabel(failing, "fine", "100% AI");
  await waitForLabel(failing, "breaks", "仅开头 0% AI");
  assert.deepEqual(await shown("fails"), ["error", "检测失败", "device lost\n点击这个标记可重新检测。", 0, "button"]);
  assert.deepEqual((await shown("breaks")).filter((x, i) => i !== 2), ["incomplete", "仅开头 0% AI", 0, "button"]);
  assert.match((await shown("breaks"))[2], /其余部分的检测已中断，点击这个标记可继续检测。/);
  assert.deepEqual((await shown("fine")).slice(3), [-1, null]);
  await failing.$eval("#fails", (el) => el.insertAdjacentHTML("beforeend", "<p>页面后来加上的一行</p>")); // the page is read again
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.deepEqual([(await shown("fails"))[1], (await shown("breaks"))[1]], ["检测失败", "仅开头 0% AI"]);
  await failing.click("#fails .zh-douban-badge");
  await waitForLabel(failing, "fails", "100% AI");
  assert.deepEqual((await shown("fails")).slice(3), [-1, null]);
  assert.equal((await shown("breaks"))[1], "仅开头 0% AI");
  await failing.focus("#breaks .zh-douban-badge");
  await failing.keyboard.press("Enter");
  await waitForLabel(failing, "breaks", "0% AI…");
  await waitForLabel(failing, "breaks", "17% AI");
  assert.match((await shown("breaks"))[2], /正文（7200 字）/);
  await failing.close();
  console.log("Douban: after a backend failure the badge says so, nothing is asked again by itself, and a click or the keyboard asks for that card once more.");
  assert.deepEqual(unexpected, []);
  console.log("Book and music works, lists and short comments use only their own anonymous reads while film is paused.");
} finally {
  await browser.close();
  rmSync(scratch, { recursive: true, force: true });
}
