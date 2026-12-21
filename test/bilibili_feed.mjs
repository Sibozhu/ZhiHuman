// The Bilibili cover badges in a real page: which videos are read, how fast, and what stops the reading.
// Bilibili and the model host are stand-ins; the timings are shortened.
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import puppeteer from "puppeteer";

import { makeGate } from "../src/bilibili_gate.js";
import { promotedBvid } from "../src/bilibili_feed.js";
const code = buildSync({ stdin: { contents: 'export * from "./src/bilibili_feed.js"; export * from "./src/bilibili_gate.js";', resolveDir: "." }, bundle: true, write: false, format: "iife", globalName: "ZhBili" }).outputFiles[0].text;
const css = readFileSync("static/bilibili_feed.css", "utf8") + readFileSync("static/badge-motion.css", "utf8") + readFileSync("static/badge-offer.css", "utf8");
const id = (n) => `BV1xx411c7${String(n).padStart(2, "0")}`;
const card = (n) => `<div class="bili-video-card"><a class="bili-video-card__image--link" href="https://www.bilibili.com/en/video/${id(n)}?trackid=x"><img width="240" height="135" alt=""></a><a href="/video/${id(n)}">标题 ${n}</a></div>`;
// A promoted card as Bilibili writes it: the link goes to its counter of clicks, the video's address is base64 inside.
const promotedHref = (n, lead = 2, scheme = "https:") => `${scheme}//cm.bilibili.com/cm/api/fees/pc/sync/v2?msg=${encodeURIComponent(`a|5614,b|bilibili,c|1,d|0,e|${Buffer.concat([Buffer.from([8, 170, 255, 191, 168].slice(0, lead)), Buffer.from(`https://www.bilibili.com/video/${id(n)}?source_id=5614&resource_id=__RESOURCEID__`), Buffer.from([194, 1, 1, 48])]).toString("base64")},f|pc`)}&ts=1`;
const promoted = (n) => `<div class="bili-video-card is-rcmd"><a class="bili-video-card__image--link" href="${promotedHref(n, 2, "")}"><picture><img width="240" height="135" alt=""></picture></a></div>`;
const page = (cards, title = "") => `<!doctype html><meta charset="utf-8"><style>body{margin:0}.grid{display:grid;grid-template-columns:repeat(3,260px);gap:20px}.bili-video-card{height:200px}a.bili-video-card__image--link{display:block;width:240px;height:135px}.far{grid-column:1/-1;height:3000px}</style>${title}<div class="grid">${cards}</div>`;
let passed = 0;
const ok = (name) => { passed++; console.log("ok  ", name); };

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
try {
  // `plan` says what Bilibili answers per video; everything the script does is recorded in window.log.
  async function open(url, html, plan = {}, limits = {}, known = {}) {
    const p = await browser.newPage();
    await p.setViewport({ width: 900, height: 500 });
    await p.setRequestInterception(true);
    p.on("request", (r) => (r.url() === url ? r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: html }) : r.abort()));
    p.on("pageerror", (e) => { throw e; });
    await p.goto(url); await p.addStyleTag({ content: css }); await p.addScriptTag({ content: code });
    await p.evaluate((plan, limits, known) => {
      window.log = []; let reading = 0;
      const cues = (n) => Array.from({ length: n }, (_, i) => ({ start: i * 2000, end: i * 2000 + 1800, text: "今天我们来聊一聊图书馆的事情" }));
      const read = async (href) => {
        const bvid = /BV\w{10}/.exec(href)[0], what = plan[bvid] ?? "ok";
        window.log.push({ t: "read", bvid, at: performance.now(), overlapping: reading > 0 }); reading++;
        await new Promise((r) => setTimeout(r, 40)); reading--;
        // "parts": a video in two parts. What was read is part 1 (60 s); the video-details response gives the sum.
        const view = { title: "图书馆的事情", duration: 3600, owner: { mid: 7, name: "某位 UP" }, stat: { like: 3, view: 0 } };
        if (what === "declared") return { status: "ok", declaredAi: true, cues: cues(40), ai: false, view };
        if (what === "declared-none") return { status: "none", declaredAi: true };
        if (what === "ok") return { status: "ok", cues: cues(40), ai: true, part: null, duration: 3600, view };
        if (what === "parts") return { status: "ok", cues: cues(40), ai: true, part: { p: 1, title: "预告" }, duration: 60, view };
        // "long": subtitles longer than what is scored; "long-parts": the same, as the first part of two (600 s).
        if (what === "long") return { status: "ok", cues: cues(400), ai: true, part: null, duration: 3600, view };
        if (what === "long-parts") return { status: "ok", cues: cues(400), ai: true, part: { p: 1, title: "上集" }, duration: 600, view };
        if (typeof what === "number") return { status: "error", code: what, message: "请求过于频繁" };
        return { status: what };
      };
      const listeners = [];
      const say = (x) => setTimeout(() => listeners.forEach((f) => f(x)), 5);
      // The host's side: the real gate, a stand-in for the model.
      const gate = window.gate = ZhBili.makeGate({ gapMs: limits.GAP_MS ?? 300, pauseMs: limits.PAUSE_MS ?? 600, burst: limits.BURST ?? 1, burstGapMs: limits.BURST_GAP_MS ?? 50, load: () => ({ tokens: limits.BURST ?? 1, at: Date.now() }) }), hostEnd = { postMessage: say };
      gate.attach(hostEnd);
      window.host = { say, enabled: true };
      const port = { onMessage: { addListener: (f) => listeners.push(f) }, onDisconnect: { addListener() {} }, disconnect() {},
        postMessage(m) {
          if (m.type === "post") (window.posts ??= []).push(m.page);
          if (m.type === "post-act") (window.acts ??= []).push(`${m.post} ${m.act}`);
          window.log.push({ t: m.type, key: m.key ?? m.keys?.[0], textType: m.textType, chars: m.paragraphs?.join("").length });
          if (gate.message(hostEnd, m)) return;
          if (m.type === "score" && !window.host.enabled) { say({ type: "hold", key: m.key }); return; }
          if (m.type === "peek") for (const key of m.keys) say(known[key.slice(5)]?.half ? { type: "result", key, partial: true, result: known[key.slice(5)].half } : known[key.slice(5)] ? { type: "known", key, ...known[key.slice(5)] } : { type: "unknown", key });
          // A result the host already had is marked as such (CACHED: the videos it has).
          if (m.type === "score" && limits.CACHED?.includes(m.key.slice(5))) { say({ type: "result", key: m.key, cached: true, result: { pct: 42, level: "some", sents: 3, flagged: 1 } }); return; }
          if (m.type === "score") { say({ type: "running", key: m.key }); setTimeout(() => { window.log.push({ t: "result", key: m.key, at: performance.now() }); say({ type: "result", key: m.key, ...(limits.REST_MS ? { partial: true, result: { pct: 10, level: "clear", sents: 1, flagged: 0 } } : { result: { pct: 42, level: "some", sents: 3, flagged: 1 } }) });
            if (limits.REST_MS > 0) setTimeout(() => say({ type: "result", key: m.key, result: { pct: 42, level: "some", sents: 3, flagged: 1 } }), limits.REST_MS); }, limits.SCORE_MS ?? 30); }
        } };
      window.feed = ZhBili.startBilibiliFeed(() => { say({ type: "hello", enabled: true, posts: limits.POSTS ?? !!limits.REST_MS, ...gate.hello() }); return port; }, { read, limits: { SETTLE_MS: 100, ...limits } });
    }, plan, limits, known);
    return p;
  }
  const badges = (p) => p.evaluate(() => Object.fromEntries([...document.querySelectorAll(".zhb-badge")].map((b) => [b.dataset.bvid.slice(-2) + (b.dataset.kind === "title" ? "t" : ""), `${b.dataset.state}:${b.textContent}`])));
  const reads = (p) => p.evaluate(() => window.log.filter((x) => x.t === "read"));
  const settle = (p, fn, arg) => p.waitForFunction(fn, { timeout: 15000, polling: 50 }, arg);
  const HOME = "https://www.bilibili.com/";
  const prefix = (p, show) => p.evaluate(show => window.host.say({ type: "bili-subtitle-prefix", show }), show);
  {
    const p = await open(HOME, page(card(1) + card(2) + card(3)), {
      [id(1)]: "declared", [id(2)]: "declared-none"
    }, {}, { [id(3)]: { declaredAi:true, result:{ pct:0, level:"clear", sents:1, flagged:0 } } });
    await settle(p, () => document.querySelectorAll("[data-subtitle]").length === 3 &&
      document.querySelectorAll('.zhb-badge[data-state="done"]').length === 2);
    const labels = await p.$$eval(".zhb-badge", els => els.map(e => [e.firstChild.textContent, e.dataset.subtitle]));
    await prefix(p, false);
    await new Promise(r => setTimeout(r, 50));
    assert.deepEqual(await p.$$eval(".zhb-badge", els => els.map(e => [e.firstChild.textContent, e.dataset.subtitle])), labels);
    assert.deepEqual(labels.map(x => x[0]), Array(3).fill("B 站标注 · 含 AI"));
    assert.deepEqual(labels.map(x => x[1]), ["字幕 42% AI","字幕 · 无字幕","字幕 0% AI"]);
    await p.hover(".zhb-badge");
    assert.match(await p.$eval(".zhb-badge", el => getComputedStyle(el,"::after").content), /字幕 42% AI/);
    assert.equal((await reads(p)).length, 2);
    await p.close();
    ok("Video declarations coexist with real, missing and cached zero subtitle scores");
  }

  {
    const url = "https://space.bilibili.com/339736687/upload/video";
    const cover = n => `<a class="bili-cover-card" style="display:block;height:120px" href="https://www.bilibili.com/video/${id(n)}"><img width="220" height="120"></a>`;
    const p = await open(url, page(cover(1) + cover(2)), {}, { SETTLE_MS: 300, GAP_MS: 400, SCORE_MS: 220 });
    await p.evaluate(() => {
      window.stages = new Map();
      const waves = new WeakMap();
      const record = b => {
        if (!["idle", "asked", "queued", "reading", "scoring", "running"].includes(b.dataset.state)) return;
        const css = getComputedStyle(b);
        const wave = b.getAnimations({ subtree: true });
        if (!waves.has(b)) waves.set(b, wave);
        const continuous = wave.every((anim, i) => anim === waves.get(b)[i]);
        stages.set(b.dataset.state, [b.textContent, b.offsetWidth, css.opacity, css.color,
          b.querySelectorAll("[data-zh-dots] circle").length, wave.length, continuous]);
      };
      for (const b of document.querySelectorAll(".zhb-badge")) {
        record(b);
        new MutationObserver(() => record(b)).observe(b, { attributes: true });
      }
    });
    await settle(p, () => document.querySelectorAll('.zhb-badge[data-state="done"]').length === 2);
    const stages = await p.evaluate(() => Object.fromEntries(window.stages));
    assert.ok(stages.queued && stages.reading && stages.running);
    assert.equal(stages.queued[0], "");
    assert.deepEqual(stages.queued.slice(-3), [3, 3, true]);
    for (const value of Object.values(stages)) assert.deepEqual(value, stages.queued);
    // A hover preview replaces the image and can wipe the badge along with it.
    const stable = await p.evaluate(async () => {
      const a = document.querySelector(".bili-cover-card"), badge = a.querySelector(".zhb-badge");
      for (let i = 0; i < 8; i++) {
        a.replaceChildren(document.createElement("img"));
        await new Promise(requestAnimationFrame);
        if (a.querySelector(".zhb-badge") !== badge || badge.textContent !== "字幕 42% AI") return false;
      }
      return true;
    });
    assert.ok(stable, "same badge and score at every frame during cover redraws");
    await p.evaluate(() => {
      const a = document.querySelector(".bili-cover-card");
      const clone = a.cloneNode(true);
      clone.querySelector(".zhb-badge").remove();
      a.replaceWith(clone);
    });
    await settle(p, () => document.querySelector(".bili-cover-card .zhb-badge")?.dataset.state === "done");
    await p.$eval(".bili-cover-card", (a, id) => { a.href = "https://www.bilibili.com/video/" + id; }, id(3));
    await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.equal(await p.$eval(".bili-cover-card .zhb-badge", b => b.dataset.bvid), id(3));
    await settle(p, () => document.querySelector('.zhb-badge[data-bvid$="03"][data-state="done"]'));
    assert.equal((await reads(p)).length, 3);
    await p.close();
    ok("space processing has one stable appearance, preview redraws keep the badge and reused links retire old scores");
  }
  {
    const url = "https://space.bilibili.com/339736687/upload/video";
    const href = n => `//www.bilibili.com/en/video/${id(n)}/`;
    const p = await open(url, page(`
      <div class="upload-video-card"><a class="bili-cover-card" href="${href(1)}"><img width="220" height="120"></a><a href="${href(1)}">标题</a></div>
      <div class="upload-video-card"><div class="bili-cover-card" style="height:120px"></div><a class="title" href="${href(2)}">标题</a></div>
      <a href="https://example.org/video/${id(3)}"><img width="220" height="120"></a>`));
    await settle(p, () => document.querySelectorAll('.zhb-badge[data-state="done"]').length === 2);
    assert.deepEqual(await badges(p), { "01": "done:字幕 42% AI", "02": "done:字幕 42% AI" });
    assert.ok(await p.evaluate(async () => {
      const host = document.querySelector("div.bili-cover-card");
      const original = host.querySelector(".zhb-badge");
      host.replaceChildren(document.createElement("video"));
      await new Promise(requestAnimationFrame);
      const second = ZhBili.startBilibiliFeed(() => null);
      second.stop();
      return original.isConnected && host.querySelector(".zhb-badge") === original;
    }), "another feed instance must leave existing badges intact");
    await p.$eval(".title", (a, href) => { a.href = href; }, href(4));
    await settle(p, () => document.querySelector('.zhb-badge[data-bvid$="04"][data-state="done"]'));
    assert.deepEqual(await badges(p), { "01": "done:字幕 42% AI", "04": "done:字幕 42% AI" });
    assert.equal((await reads(p)).length, 3);
    await p.close();
    ok("space uploads handle separate titles, reused covers and duplicate links");
  }
  {
    const p = await open("https://search.bilibili.com/all?keyword=Linux", page(card(1) + card(1)));
    await settle(p, () => document.querySelectorAll('.zhb-badge[data-state="done"]').length === 2);
    assert.equal((await reads(p)).length, 1);
    await p.close();
    ok("search results share a read across repeated covers");
  }
  {
    const p = await open(HOME + "list/watchlater?bvid=" + id(1), page(`
      <div class="video-page-card-small"><div class="pic-box" style="height:100px"><a href="/video/${id(2)}"></a></div></div>`,
      '<h1 class="video-title">稍后再看</h1>'));
    await settle(p, () => document.querySelectorAll('.zhb-badge[data-state="done"]').length === 2);
    assert.deepEqual(await badges(p), { "01t": "done:字幕 42% AI", "02": "done:字幕 42% AI" });
    const before = await p.evaluate(() => window.log.length);
    await prefix(p, false);
    await p.waitForFunction(() => [...document.querySelectorAll(".zhb-badge")].every(b => b.textContent === "42% AI"), {timeout:2000});
    assert.deepEqual(await badges(p), { "01t": "done:42% AI", "02": "done:42% AI" });
    assert.ok(await p.$$eval(".zhb-badge", els => els.every(b => b.title.includes("字幕") && b.getAttribute("aria-label") === "字幕 42% AI")));
    await prefix(p, true);
    await settle(p, () => [...document.querySelectorAll(".zhb-badge")].every(b => b.textContent === "字幕 42% AI"));
    assert.equal(await p.evaluate(() => window.log.length), before, "changing a caption must not read or score videos again");
    await p.close();
    ok("watch-later titles and player recommendations with an empty overlay link");
  }
  { // On the video page Bilibili adopts the server-rendered app after the content script may already run.
    const html = page("", `<style>
      #biliMainHeader { min-height: 64px; }
      .bili-header__bar { position: fixed; inset: 0 0 auto; height: 64px; display: flex; align-items: center; }
    </style><div id="app" data-server-rendered="true">
      <div id="biliMainHeader"><nav class="bili-header__bar">
        <button id="search">搜索</button><a href="/video/${id(8)}"><img width="64" height="36" alt="历史视频"></a>
      </nav></div>
      <div id="viewbox_report"><h1 class="video-title">正在播放</h1></div>
      <div id="bilibili-player"><video width="320" height="120"></video></div>
      <aside>${card(2)}</aside>
    </div>`);
    const p = await open(HOME + `video/${id(1)}/`, html);
    assert.deepEqual(await badges(p), {});
    assert.equal(await p.$eval("#app", (app) => app.querySelectorAll(".zhb-badge, .zhb-host").length), 0);
    const navBefore = await p.$eval("#biliMainHeader", (header) => header.outerHTML);
    await p.evaluate(() => {
      window.nativeHeader = document.querySelector("#biliMainHeader");
      document.querySelector("#search").addEventListener("click", () => { window.usedNativeSearch = true; });
      document.querySelector("#app").removeAttribute("data-server-rendered");
    });
    await settle(p, () => document.querySelector('#viewbox_report .zhb-badge[data-state="done"]')
      && document.querySelector('aside .zhb-badge[data-state="done"]'));
    assert.deepEqual(await badges(p), { "01t": "done:字幕 42% AI", "02": "done:字幕 42% AI" });
    assert.equal(await p.$eval("#biliMainHeader", (header) => header.outerHTML), navBefore);
    assert.equal(await p.$eval("#biliMainHeader", (header) => header === window.nativeHeader), true);
    await p.click("#search");
    assert.equal(await p.evaluate(() => window.usedNativeSearch), true);
    assert.deepEqual(new Set((await reads(p)).map(({ bvid }) => bvid)), new Set([id(1), id(2)]));
    ok("video badges wait for Bilibili's hydration and leave its navigation and search usable");
    await p.close();
  }

  { // A promoted card gets a badge and is read like any other; its link is left as it is and never asked.
    const p = await open(HOME, page(promoted(9) + card(1)));
    await settle(p, () => [...document.querySelectorAll(".zhb-badge")].filter((b) => b.dataset.state === "done").length === 2);
    assert.deepEqual(new Set((await reads(p)).map((x) => x.bvid.slice(-2))), new Set(["09", "01"]));
    assert.equal(await p.$eval(".is-rcmd a", (a) => a.querySelector(":scope > .zhb-badge")?.dataset.bvid.slice(-2) + " " + a.getAttribute("href").slice(0, 20)), "09 //cm.bilibili.com/cm");
    const through = await p.evaluate(() => { const n = [0, 0]; document.querySelectorAll("a.bili-video-card__image--link").forEach((a, i) => { a.addEventListener("click", (e) => { n[i]++; e.preventDefault(); }); a.querySelector(".zhb-badge").click(); a.querySelector(".zhb-badge").click(); }); return n; });
    assert.deepEqual(through, [0, 2], "a click on the badge of a promoted card never reaches the counter's link; on an ordinary card it is the cover's");
    ok("a promoted card, whose link goes to Bilibili's counter, is recognised and read");
    await p.close();
  }
  { // The slot has already been requested. A hover or a keyboard action before
    // it arrives should use that slot, without reissuing the request.
    const p = await open(HOME, page([1,2,3,4,5,6].map(card).join("")), {}, { GAP_MS: 670 });
    await settle(p, () => window.log.filter(x => x.t === "slot").length === 2);
    await p.hover(".bili-video-card:nth-child(5) a");
    await settle(p, () => window.log.filter(x => x.t === "slot").length === 3);
    await p.focus(".bili-video-card:nth-child(4) a");
    await settle(p, () => window.log.filter(x => x.t === "read").length === 3);
    await p.mouse.move(875, 445);
    await settle(p, () => document.querySelectorAll('.zhb-badge[data-state="done"]').length === 6);
    const calls = await reads(p);
    assert.deepEqual(calls.map(x => x.bvid), [1,5,4,2,3,6].map(id));
    assert.equal(await p.evaluate(() => log.filter(x=>x.t==="slot").length), 6);
    assert.ok(calls.every((x,i) => !x.overlapping && (!i || x.at - calls[i-1].at > 610)));
    await p.close();
    ok("interest is checked at grant, focus beats hover, ties are FIFO, no extra slots");
  }
  {
    const p = await open(HOME, page([1,2,3,4,5].map(card).join("")), {}, { GAP_MS: 850 });
    await settle(p, () => window.log.filter(x => x.t === "slot").length === 2);
    await p.evaluate(() => {
      const clock = performance.now.bind(performance);
      // Advance only the queue clock; the independent gate still uses wall time.
      performance.now = () => clock() + 6000;
    });
    await p.hover(".bili-video-card:nth-child(5) a");
    await settle(p, () => window.log.filter(x => x.t === "slot").length === 3);
    await p.hover(".bili-video-card:nth-child(4) a");
    await settle(p, () => window.log.filter(x => x.t === "read").length === 4);
    assert.deepEqual((await reads(p)).map(x=>x.bvid), [1,5,2,4].map(id));
    await p.close();
    ok("an overdue visible card gets the turn following a priority read");
  }
  {
    const p = await open(HOME, page([1,2,3].map(card).join("") + '<div class="far"></div>' + [4,5].map(card).join("")), {}, { GAP_MS: 900 });
    await settle(p, () => window.log.filter(x => x.t === "slot").length === 2);
    await p.evaluate(() => window.scrollTo(0,document.body.scrollHeight));
    await settle(p, () => window.log.filter(x=>x.t==="read").length===3);
    const ids=(await reads(p)).map(x=>x.bvid);
    assert.deepEqual(ids,[1,4,5].map(id));
    assert.equal(await p.evaluate(()=>log.filter(x=>x.t==="slot").length),3);
    await p.close();
    ok("a scroll during the slot wait drops the old viewport and uses only settled replacements");
  }

  { // An allowance of reads: the first covers of a page come quickly, the rest at the steady pace; a slow model holds reading back.
    const p = await open(HOME, page([1, 2, 3, 4, 5, 6].map(card).join("")), {}, { GAP_MS: 600, BURST: 4, BURST_GAP_MS: 60 });
    await settle(p, () => window.log.filter((x) => x.t === "read").length === 6);
    const at = (await reads(p)).map((x) => Math.round(x.at)), d = at.slice(1).map((x, i) => x - at[i]);
    assert.ok(!(await reads(p)).some((x) => x.overlapping), "still one at a time");
    assert.ok(d.slice(0, 3).every((x) => x >= 30 && x < 400), `the first four follow one another closely: ${d.join(", ")}`);
    // The allowance has filled a little during the burst, so the fifth comes somewhat sooner than a whole gap.
    assert.ok(d[3] >= 300 && d[4] >= 540 && at[5] - at[0] >= 1150, `then the steady pace, and never more than the allowance plus one per gap: ${d.join(", ")}`);
    await p.close();
    const q = await open(HOME, page([1, 2, 3, 4, 5, 6].map(card).join("")), {}, { GAP_MS: 600, BURST: 6, BURST_GAP_MS: 30, SCORE_MS: 1500 });
    await settle(q, () => window.log.some((x) => x.t === "result"));
    const early = await q.evaluate(() => { const l = window.log, i = l.findIndex((x) => x.t === "result"); return l.slice(0, i).filter((x) => x.t === "read").length; });
    assert.equal(early, 3, "with a slow model reading stops two videos ahead of it (and the one in hand)");
    await settle(q, () => [...document.querySelectorAll(".zhb-badge")].filter((b) => b.dataset.state === "done").length === 6);
    ok("an allowance lets the first covers be read quickly; after it the steady pace; reading does not run far ahead of a slow model");
    await q.close();
  }
  { // A slow model: the next video is read while one is scored, and no further ahead than that.
    const p = await open(HOME, page([1, 2, 3, 4].map(card).join("")), {}, { GAP_MS: 100, SCORE_MS: 900, AHEAD: 1 });
    await settle(p, () => [...document.querySelectorAll(".zhb-badge")].filter((b) => b.dataset.state === "done").length === 4);
    const log = await p.evaluate(() => window.log.filter((x) => ["read", "score", "result"].includes(x.t)).map((x) => x.t));
    let out = 0, ahead = 0, most = 0;
    for (const t of log) { if (t === "score") out++; if (t === "result") out--; if (t === "read" && out > 0) ahead++; most = Math.max(most, out); }
    assert.ok(ahead >= 2, `videos are read while the one before is being scored: ${log.join(" ")}`);
    assert.equal(most, 1, `one at a time with the model: ${log.join(" ")}`);
    assert.ok(log.indexOf("result") > log.lastIndexOf("read") - 6 && log.filter((t, i) => t === "read" && i < log.indexOf("result")).length <= 2, `at most one read ahead: ${log.join(" ")}`);
    ok("with a slow model the next video is read while one is scored, one ahead at most");
    await p.close();
  }
  { // In view: read one at a time with a gap. Out of view: left alone until scrolled to.
    const p = await open(HOME, page([1, 2, 3].map(card).join("") + `<div class="far"></div>` + [4, 5].map(card).join("")));
    await settle(p, () => window.log.filter((x) => x.t === "read").length === 3 && [...document.querySelectorAll(".zhb-badge")].filter((b) => b.dataset.state === "done").length === 3);
    let r = await reads(p), b = await badges(p);
    assert.deepEqual(new Set(r.map((x) => x.bvid.slice(-2))), new Set(["01", "02", "03"]));
    assert.ok(r.every((x) => !x.overlapping), "one video at a time");
    assert.ok(r.slice(1).every((x, i) => x.at - r[i].at >= 270), `the gap (300 ms from start to start; the log is written a message later) between two videos between two videos: ${r.map((x) => Math.round(x.at)).join(", ")}`);
    assert.equal(b["01"], "done:字幕 42% AI"); assert.equal(b["04"], "idle:");
    assert.equal(await p.$eval(".zhb-badge", (x) => x.parentElement.matches("a.bili-video-card__image--link.zhb-host")), true);
    const sent = await p.evaluate(() => window.log.filter((x) => x.t === "score"));
    assert.ok(sent.every((x) => x.textType === undefined && x.chars > 200 && x.chars <= 2400 + 300), JSON.stringify(sent[0]));
    await new Promise((x) => setTimeout(x, 800));
    assert.equal((await reads(p)).length, 3, "videos out of view are not read");
    await p.evaluate(() => document.querySelectorAll(".bili-video-card")[3].scrollIntoView());
    await settle(p, () => window.log.filter((x) => x.t === "read").length === 5);
    ok("covers in view are read one at a time, a gap apart, and scored from the start of their subtitles; covers out of view wait until they are scrolled to");
    await p.close();
  }
  {
    const p = await open(HOME, page(card(1) + card(2)), {}, { SETTLE_MS: 1500 }, { [id(1)]: { status: "none" } });
    await settle(p, () => document.querySelector('.zhb-badge[data-state="skip"]'));
    assert.equal((await reads(p)).length, 0);
    assert.equal(await p.evaluate(() => window.log.filter(x => x.t === "peek").length), 1);
    await p.evaluate(() => document.querySelectorAll(".bili-video-card")[1].remove());
    await new Promise(resolve => setTimeout(resolve, 1600));
    assert.equal((await reads(p)).length, 0);
    ok("one viewport cache lookup before dwell and no subtitle request for a passing cover");
    await p.close();
  }
  { // What the host already knows costs no request; a video without subtitles is noted for next time.
    const p = await open(HOME, page([1, 2, 3].map(card).join("")), { [id(3)]: "none" }, {}, { [id(1)]: { result: { pct: 91, level: "ai", sents: 9, flagged: 8 }, used: 2300 }, [id(2)]: { status: "none" } });
    await settle(p, () => [...document.querySelectorAll(".zhb-badge")].every((b) => ["done", "skip"].includes(b.dataset.state)));
    assert.deepEqual(await badges(p), { "01": "done:字幕 91% AI", "02": "skip:无字幕", "03": "skip:无字幕" });
    assert.deepEqual((await reads(p)).map((x) => x.bvid), [id(3)]);
    assert.equal(await p.evaluate(() => window.log.some((x) => x.t === "note" && x.key.endsWith("03"))), true);
    assert.match(await p.$eval(".zhb-badge", (b) => b.title), /字幕整体被模型判为 AI[\s\S]*只看字幕文字/);
    ok("a known result or a known lack of subtitles is shown without asking Bilibili; a video found to have no subtitles is noted");
    await p.close();
  }
  { // Turned away by Bilibili: everything pauses, a click or the end of the pause resumes.
    const p = await open(HOME, page([1, 2, 3, 4].map(card).join("")), { [id(1)]: -412, [id(2)]: -412, [id(3)]: -412, [id(4)]: -412 }, { PAUSE_MS: 60000 });
    await settle(p, () => window.feed.state.paused);
    await new Promise((x) => setTimeout(x, 900));
    const b = await badges(p), r = await reads(p);
    assert.equal(r.length, 1, "nothing is read after Bilibili refused once");
    assert.equal(Object.values(b).filter((x) => x === "paused:已暂停").length, 3); assert.equal(Object.values(b).filter((x) => x === "error:失败").length, 1);
    assert.match(await p.evaluate(() => document.querySelector('.zhb-badge[data-state="paused"]').title), /B站拒绝了读取字幕的请求\(请求过于频繁\),所有 B站页面已暂停约 1 分钟/);
    await p.evaluate(() => document.querySelector('.zhb-badge[data-state="paused"]').click());
    await settle(p, () => window.log.filter((x) => x.t === "read").length === 2);
    ok("an answer that says too many requests stops all reading and says so on the badges; a click tries again");
    await p.close();
  }
  { // The model host says no while a video is being read: nothing hangs, and reading goes on when it says yes again.
    const p = await open(HOME, page([1, 2, 3].map(card).join("")));
    await p.evaluate(() => { window.host.enabled = false; });
    await settle(p, () => window.log.some((x) => x.t === "score"));
    await p.evaluate(() => window.host.say({ type: "enabled", enabled: false, tip: "已关闭" }));
    await settle(p, () => [...document.querySelectorAll(".zhb-badge")].every((b) => b.dataset.state === "hold") && !window.feed.state.busy);
    assert.equal((await reads(p)).length, 1);
    await p.evaluate(() => { window.host.enabled = true; window.host.say({ type: "enabled", enabled: true }); });
    await settle(p, () => [...document.querySelectorAll(".zhb-badge")].every((b) => b.dataset.state === "done"));
    assert.equal((await reads(p)).length, 3, "the video that was read before the host stopped is not read again");
    assert.deepEqual(await p.evaluate(() => [window.posts === undefined, window.log.filter((x) => x.t === "post" || x.t === "post-act").length]), [true, 0], "the host did not say post records are on: the page says nothing about posts");
    ok("the host switching off in the middle of a video leaves nothing stuck; switching on again finishes the page");
    { // A text scored in two turns: every cover shows the result of its first stretch, marked as not final, then the whole one.
      const q = await open(HOME, page([1, 2, 3].map(card).join("")), { [id(3)]: "parts" }, { GAP_MS: 50, SCORE_MS: 60, REST_MS: 1500 });
      await settle(q, () => { const b = [...document.querySelectorAll(".zhb-badge")]; return b.length === 3 && b.every((x) => x.dataset.state === "partial"); });
      const part = await q.evaluate(() => [...document.querySelectorAll(".zhb-badge")].map((b) => [b.textContent, b.dataset.level, b.title.includes("初步结果")]));
      assert.deepEqual(part, Array(3).fill(["字幕 10% AI…", "clear", true]));
      assert.equal(await q.evaluate(() => window.posts), undefined, "a first-part result makes no post record");
      await settle(q, () => [...document.querySelectorAll(".zhb-badge")].every((b) => b.dataset.state === "done"));
      assert.deepEqual(await q.evaluate(() => [...document.querySelectorAll(".zhb-badge")].map((b) => [b.textContent, b.dataset.level])), Array(3).fill(["字幕 42% AI", "some"]));
      assert.equal(await q.evaluate(() => window.log.filter((x) => x.t === "read").length), 3);
      // One record per video, once its whole result is there: what the video-details response said, no score, no text.
      // The third video has two parts and only its first was read: its record says "head", with that part's length.
      assert.deepEqual((await q.evaluate(() => window.posts)).sort((a, b) => a.id.localeCompare(b.id)), [1, 2, 3].map((n) => ({ p: "bili", t: "video", id: id(n), title: "图书馆的事情",
        author: { id: "7", name: "某位 UP" }, n: { like: 3, view: 0 }, x: { duration: n === 3 ? 60 : 3600, subtitle: "asr" }, scope: n === 3 ? "head" : "full", where: "list" })));
      ok("a partial result shows on the cover at once, marked as not final, and the whole result replaces it");
      { // Long subtitles: only their beginning is scored. A video in one part says how long the whole text is; of a
        // video in parts only the first part was read, so the length of the whole is not known and none is sent. A
        // result the host already had makes no record.
        const l = await open(HOME, page([4, 5, 6].map(card).join("")), { [id(4)]: "long-parts", [id(5)]: "long" }, { GAP_MS: 50, SCORE_MS: 60, POSTS: true, CACHED: [id(6)] });
        await settle(l, () => { const b = [...document.querySelectorAll(".zhb-badge")]; return b.length === 3 && b.every((x) => x.dataset.state === "done"); });
        await new Promise((x) => setTimeout(x, 200));
        const records = (await l.evaluate(() => window.posts ?? [])).sort((a, b) => a.id.localeCompare(b.id));
        assert.deepEqual(records.map((r) => [r.id, r.scope, Object.hasOwn(r, "total"), r.x.duration]), [[id(4), "head", false, 600], [id(5), "head", true, 3600]], "the first part of a long video carries no total; a video in one part does; a cached result has no record");
        assert.ok(records[1].total > 2400, `the whole text's length (${records[1].total})`);
        await l.close();
      }
      ok("a long first part of a video in parts is recorded without a total; a cached result makes no record");
      // "Clicked" is the reader's own click on a link that leads to another video. Leaving the page is stopped here
      // without touching the click itself (the Navigation API), so that the page stays for the next step.
      await q.evaluate(() => { window.acts = []; window.left = 0; navigation.addEventListener("navigate", (e) => { if (e.navigationType !== "replace") { window.left++; e.preventDefault(); } }); });
      const acts = async () => { await new Promise((x) => setTimeout(x, 150)); return q.evaluate(() => [window.acts.map((a) => a.replace(/^bili:video:BV1xx411c7/, "")), window.left]); };
      const cover = (n) => `a.bili-video-card__image--link[href*="${id(n)}"]`;
      await q.evaluate((sel) => document.querySelector(sel).click(), cover(1));
      assert.deepEqual(await acts(), [[], 1], "a click made by a script is not the reader's");
      await q.click(cover(1), { offset: { x: 200, y: 110 } });
      assert.deepEqual(await acts(), [["01 clicked"], 2], "the reader's click on a cover");
      // Our badge on a finished video passes the click on to the cover: the reader opened the video.
      assert.equal(await q.$eval(`${cover(2)} .zhb-badge`, (b) => b.dataset.state), "done");
      await q.click(`${cover(2)} .zhb-badge`);
      assert.deepEqual(await acts(), [["01 clicked", "02 clicked"], 3], "a click on a finished badge goes to the video and counts");
      // A click the page cancelled (a button inside the cover, such as 稍后再看) opened nothing.
      await q.evaluate((sel) => document.querySelector(sel).addEventListener("click", (e) => e.preventDefault()), cover(3));
      await q.click(cover(3), { offset: { x: 200, y: 110 } });
      assert.deepEqual(await acts(), [["01 clicked", "02 clicked"], 3], "a cancelled click is not a visit");
      // On a video's own page, a link to that same video (another part of it, its comments) is not "followed from a list".
      await q.evaluate((path) => history.replaceState({}, "", path), `/video/${id(1)}/`);
      await q.click(cover(1), { offset: { x: 200, y: 110 } });
      assert.deepEqual(await acts(), [["01 clicked", "02 clicked"], 4], "a link to the page's own video is not a click from a list");
      await q.click(`a[href="/video/${id(2)}"]`);
      assert.deepEqual(await acts(), [["01 clicked", "02 clicked", "02 clicked"], 5], "a link to another video from there is");
      ok("a click is recorded for the reader's own, uncancelled click on a link to another video, also through a finished badge");
      await q.close();
      // The rest never comes: the host says so, or the connection goes. The first result stands, no longer marked as waiting.
      const r = await open(HOME, page([1, 2].map(card).join("")), {}, { GAP_MS: 50, SCORE_MS: 60, REST_MS: -1 });
      await settle(r, () => { const b = [...document.querySelectorAll(".zhb-badge")]; return b.length === 2 && b.every((x) => x.dataset.state === "partial"); });
      await r.evaluate(() => { window.host.say({ type: "partial-final", key: "bili:" + document.querySelector(".zhb-badge").dataset.bvid }); });
      await settle(r, () => document.querySelector(".zhb-badge").dataset.state === "incomplete");
      assert.deepEqual(await r.evaluate(() => { const b = document.querySelector(".zhb-badge"); return [b.textContent, b.title.includes("没有检测完")]; }), ["字幕 仅开头 10% AI", true]);
      await prefix(r, false);
      await settle(r, () => document.querySelector('[data-state="incomplete"]')?.textContent === "仅开头 10% AI" &&
        document.querySelector('[data-state="partial"]')?.textContent === "10% AI…");
      await r.evaluate(() => { window.host.say({ type: "enabled", enabled: false, tip: "已关闭" }); });
      await new Promise((x) => setTimeout(x, 100));
      assert.equal(await r.evaluate(() => document.querySelectorAll('.zhb-badge[data-state="partial"]').length), 1, "a partial result is not taken away when detection is switched off");
      ok("a partial result whose rest never comes remains explicitly incomplete");
      // A video the host is half way through (its card was redrawn, or another tab had it): shown as partial, not read again.
      const h = await open(HOME, page([1].map(card).join("")), {}, { GAP_MS: 50 }, { [id(1)]: { half: { pct: 7, level: "clear", sents: 1, flagged: 0 } } });
      await settle(h, () => document.querySelector(".zhb-badge")?.dataset.state === "partial");
      await h.evaluate(() => { window.host.say({ type: "result", key: "bili:" + document.querySelector(".zhb-badge").dataset.bvid, result: { pct: 42, level: "some", sents: 3, flagged: 1 } }); });
      await settle(h, () => document.querySelector(".zhb-badge").dataset.state === "done");
      assert.deepEqual(await h.evaluate(() => [document.querySelector(".zhb-badge").textContent, window.log.filter((x) => x.t === "read").length]), ["字幕 42% AI", 0]);
      ok("a video the host is half way through is shown as partial and not read again");
      await h.close();
      await r.close();
    }
    { // Switched off and on again while one video is scored and the pump waits for its next turn: reading goes on.
      const q = await open(HOME, page([1, 2, 3, 4].map(card).join("")), {}, { GAP_MS: 700, SCORE_MS: 1500 });
      await settle(q, () => window.log.filter((x) => x.t === "read").length === 2);
      await q.evaluate(() => { window.host.say({ type: "enabled", enabled: false, tip: "已关闭" }); });
      await new Promise((x) => setTimeout(x, 60));
      await q.evaluate(() => { window.host.say({ type: "enabled", enabled: true }); });
      await settle(q, () => [...document.querySelectorAll(".zhb-badge")].every((b) => b.dataset.state === "done"));
      ok("switching off and straight on again while the pump waits for its turn leaves no video waiting for ever");
      await q.close();
    }
    { // Switched off while the last video is still being scored and nothing is being read: nothing is left over for later.
      const q = await open(HOME, page([1].map(card).join("")), {}, { GAP_MS: 50, SCORE_MS: 1500 });
      await settle(q, () => window.log.filter((x) => x.t === "score").length === 1 && !window.feed.state.busy);
      await new Promise((x) => setTimeout(x, 150));
      await q.evaluate(() => { window.host.enabled = false; window.host.say({ type: "enabled", enabled: false, tip: "已关闭" }); });
      await settle(q, () => [...document.querySelectorAll(".zhb-badge")].every((b) => b.dataset.state === "hold") && !window.feed.state.busy);
      await q.evaluate(() => { window.host.enabled = true; window.host.say({ type: "enabled", enabled: true }); });
      await settle(q, () => [...document.querySelectorAll(".zhb-badge")].every((b) => b.dataset.state === "done"));
      ok("switching off while the last video is still being scored, then on again: it is finished, not left as switched off");
      await q.close();
    }
    // A done badge leaves the click to the cover; the script stopping removes everything and reads no more.
    const went = await p.evaluate(() => { let n = 0; document.querySelector("a.bili-video-card__image--link").addEventListener("click", (e) => { n++; e.preventDefault(); }); document.querySelector(".zhb-badge").click(); return n; });
    assert.equal(went, 1);
    const before = (await reads(p)).length;
    await p.evaluate(() => { document.querySelector(".grid").insertAdjacentHTML("beforeend", '<a class="bili-video-card__image--link" href="/video/BV1xx411c7zz"><img width="240" height="135"></a>'); window.feed.stop(); });
    await new Promise((x) => setTimeout(x, 900));
    assert.equal(await p.$$eval(".zhb-badge, .zhb-host", (x) => x.length), 0); assert.equal((await reads(p)).length, before);
    ok("a click on a finished badge goes to the cover; after stop() the badges are gone and nothing is read");
    await p.close();
  }
  { // Without a login there are no subtitles to read: stop at once.
    const p = await open(HOME, page([1, 2, 3].map(card).join("")), { [id(1)]: "login", [id(2)]: "login", [id(3)]: "login" });
    await settle(p, () => window.feed.state.needLogin);
    await new Promise((x) => setTimeout(x, 800));
    assert.equal((await reads(p)).length, 1);
    assert.ok(Object.values(await badges(p)).every((x) => x === "paused:需登录"));
    ok("when Bilibili wants a login, one video is asked for and no more");
    await p.close();
  }
  { // A page's worth, then the reader has to ask.
    const p = await open(HOME, page([1, 2, 3, 4].map(card).join("")), {}, { PAGE_MAX: 2 });
    await settle(p, () => window.feed.state.pauseWhy === "page");
    assert.equal((await reads(p)).length, 2);
    await p.evaluate(() => document.querySelector('.zhb-badge[data-state="paused"]').click());
    await settle(p, () => window.log.filter((x) => x.t === "read").length === 4);
    ok("after the page's allowance the rest wait for a click");
    await p.close();
  }
  { // A video page: the badge beside the title; a card reused for another video gets that video's badge.
    const url = `https://www.bilibili.com/video/${id(7)}/`;
    const p = await open(url, page(card(1), `<h1 class="video-title">正在看的视频</h1>`));
    await settle(p, () => document.querySelector('.zhb-badge[data-kind="title"]')?.dataset.state === "done");
    assert.equal((await badges(p))["07t"], "done:字幕 42% AI");
    await p.evaluate((href) => { document.querySelector("a.bili-video-card__image--link").href = href; }, `https://www.bilibili.com/video/${id(8)}`);
    await settle(p, () => document.querySelector('a .zhb-badge')?.dataset.bvid.endsWith("08") && document.querySelector('a .zhb-badge').dataset.state === "done");
    assert.equal(await p.$$eval("a .zhb-badge", (x) => x.length), 1);
    ok("the video being watched has a badge after its title; a card reused for another video is read again as that video");
    await p.close();
  }
} finally { await browser.close(); }

// ---- promoted cards ----
{
  for (const lead of [0, 1, 2, 3, 4, 5]) assert.equal(promotedBvid(promotedHref(7, lead)), id(7), `the video is found wherever it falls in the base64 (lead ${lead})`);
  assert.equal(promotedBvid(promotedHref(7, 2, "")), id(7), "a link without a scheme");
  assert.equal(promotedBvid(promotedHref(7).replace(/=+(?=&ts)/, "").replace(/%3D/g, "")), id(7), "padding left off");
  assert.equal(promotedBvid("https://cm.bilibili.com/cm/api/fees/pc/sync/v2?msg=" + encodeURIComponent("a|1,e|" + Buffer.from("https://www.bilibili.com/read/cv123456789012345678901234").toString("base64"))), null, "a promotion of something that is not a video");
  assert.equal(promotedBvid("https://cm.bilibili.com/cm/api/fees/pc/sync/v2?msg=a%7C1%2Ce%7C%%%"), null);
  assert.equal(promotedBvid("https://cm.bilibili.com/x?msg=" + "!".repeat(80)), null);
  assert.equal(promotedBvid(`https://www.bilibili.com/video/${id(7)}`), null, "only the counter's links are opened up");
  assert.equal(promotedBvid(`https://example.com/?to=//cm.bilibili.com/&msg=${encodeURIComponent("e|" + Buffer.from(`https://www.bilibili.com/video/${id(7)}`).toString("base64"))}`), null, "another site's link is not read this way");
  assert.equal(promotedBvid(null), null);
  assert.equal(promotedBvid("https://cm.bilibili.com/x?msg=" + encodeURIComponent("e|" + Buffer.concat([Buffer.from([1, 2]), Buffer.from(`https://www.bilibili.com/video/${id(7)}`), Buffer.from([0x32, 0x41])]).toString("base64"))), id(7), "the address ends at the id and the bytes after it are letters");
  ok("the video of a promoted card is read out of its link");
}
// ---- the gate shared by all tabs ----
{ // The allowance: used up in a burst, filled again one per gap, kept across a restart, taken away after a refusal.
  let t = 1e6, m = 0, saved = null, writes = true; const got = [], port = { postMessage: (x) => got.push(x) };
  const pass = (ms) => { t += ms; m += ms; };
  const mk = () => { const g = makeGate({ gapMs: 1000, burst: 3, burstGapMs: 0, cautionMs: 50000, pauseMs: 100, now: () => t, mono: () => m, load: () => saved, save: (x) => { if (!writes) return false; saved = { ...x }; return true; } }); g.attach(port); return g; };
  let gate = mk();
  const ask = (n = 1) => { let k = 0; for (let i = 0; i < n; i++) { const before = got.filter((x) => x.go).length; gate.message(port, { type: "slot", id: i }); if (got.filter((x) => x.go).length > before) { k++; gate.message(port, { type: "slot-done" }); } else gate.disconnect(port), gate.attach(port); } return k; };
  assert.equal(ask(5), 1, "nothing remembered: one read to begin with");
  pass(10000); assert.equal(ask(5), 3, "three at once when it has filled, then no more");
  pass(1000); assert.equal(ask(3), 1, "one more after one gap");
  pass(10000); gate = mk(); assert.equal(ask(5), 3, "full again after a while, and no fuller; a restart starts from what was saved");
  gate = mk(); assert.equal(ask(2), 0, "a restart does not fill it");
  pass(1000); gate.message(port, { type: "slot", id: 9 }); gate.message(port, { type: "slot-done", unused: true }); assert.equal(ask(2), 1, "a slot handed back unused costs nothing");
  // The system's clock being set, forward or back and forward again, fills nothing.
  t += 3600e3; assert.equal(ask(3), 0, "the clock set an hour ahead");
  t -= 7200e3; assert.equal(ask(3), 0); t += 7200e3; assert.equal(ask(3), 0, "set back and forward again");
  pass(1000); assert.equal(ask(3), 1, "only time that has passed counts");
  // Bilibili refuses: one at a time for a while, also across a restart.
  pass(5000); gate.message(port, { type: "slot", id: 10 }); gate.message(port, { type: "slot-done", refused: "请求过于频繁", kind: "refused" });
  pass(20000); assert.equal(gate.state.cautious, true); assert.equal(ask(4), 1, "after a refusal: one at a time for a while");
  pass(1000); gate = mk(); assert.equal(ask(4), 1, "also after a restart");
  pass(60000); assert.equal(ask(5), 3, "and the allowance comes back later");
  // A record that cannot be written is not handed out again at every start.
  pass(60000); writes = false; let n = 0; for (let i = 0; i < 5; i++) { gate = mk(); n += ask(4); pass(500); }
  assert.equal(n, 0, `five restarts in 2.5 s without storage: ${n} reads`);
  pass(1000); assert.equal(ask(3), 1, "without storage: the steady pace"); pass(5000); assert.equal(ask(3), 1);
  writes = true; pass(60000); gate = mk(); assert.equal(ask(5), 3, "storage back: the allowance too");
  saved = { tokens: "x", at: t + 99999 }; gate = mk(); assert.equal(ask(3), 1, "a record that makes no sense starts slowly");
  // A record of the version before: written only after a refusal, and treated so.
  saved = { until: t + 100, why: "请求过于频繁", kind: "refused", next: 200 }; gate = mk(); pass(30000);
  assert.equal(gate.state.cautious, true); assert.equal(ask(4), 1, "an old record of a refusal: no burst when the pause ends");
  ok("the allowance of reads: a burst, then one per gap; kept across restarts; unmoved by the clock being set; withdrawn after a refusal or without storage");
}
{ // The gap runs from the start of one read to the start of the next, and a slot handed back unused does not count.
  const got = [], port = { postMessage: (m) => got.push([m.id, Date.now()]) }, gate = makeGate({ gapMs: 300 });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  gate.attach(port);
  gate.message(port, { type: "slot", id: 1 }); await wait(200); gate.message(port, { type: "slot-done" });
  gate.message(port, { type: "slot", id: 2 }); await wait(250);
  assert.equal(got.length, 2);
  const d = got[1][1] - got[0][1]; assert.ok(d >= 295 && d < 420, `the second read starts a gap after the first started, not after it ended: ${d} ms`);
  gate.message(port, { type: "slot-done", unused: true });
  gate.message(port, { type: "slot", id: 3 }); await wait(120);
  assert.equal(got.length, 3, "a slot handed back unused does not make the next one wait");
  gate.message(port, { type: "slot-done" });
  ok("the gap between two reads runs from start to start; an unused slot does not count");
}
{
  let t = 0; const sent = [], port = (n) => ({ n, postMessage: (m) => sent.push([n, m.type, m.go ?? m.paused?.why ?? m.why ?? null]) });
  const a = port("a"), b = port("b"), saved = [];
  const gate = makeGate({ gapMs: 0, pauseMs: 1000, now: () => t, save: (s) => saved.push(s) });
  gate.attach(a); gate.attach(b);
  gate.message(a, { type: "slot", id: 1 }); gate.message(b, { type: "slot", id: 1 });
  assert.deepEqual(sent, [["a", "gate", true]]); // b waits while a reads
  gate.message(a, { type: "slot-done" });
  assert.deepEqual(sent.at(-1), ["b", "gate", true]);
  gate.message(b, { type: "slot-done", refused: "请求过于频繁", kind: "refused" });
  assert.deepEqual(sent.slice(-2), [["a", "gate-paused", "请求过于频繁"], ["b", "gate-paused", "请求过于频繁"]]);
  gate.message(a, { type: "slot", id: 2 });
  assert.deepEqual(sent.at(-1), ["a", "gate", "请求过于频繁"]);
  assert.equal(saved.at(-1).until, 1000); assert.equal(saved.at(-1).next, 2000);
  // A page opened later, or the host restarted, starts paused; the next refusal pauses for twice as long.
  const again = makeGate({ gapMs: 0, pauseMs: 1000, now: () => t, load: () => saved.at(-1) });
  assert.equal(again.hello().pause.why, "请求过于频繁");
  t = 1500; assert.equal(again.hello().pause, null);
  const c = port("c"); again.attach(c); again.message(c, { type: "slot", id: 1 }); again.message(c, { type: "slot-done", refused: "x" });
  assert.equal(again.state.paused.until, 3500);
  again.message(c, { type: "gate-resume" }); assert.equal(again.state.paused, null);
  // A page that goes away while it holds the slot gives it up.
  gate.message(a, { type: "gate-resume" }); gate.message(a, { type: "slot", id: 3 }); gate.message(b, { type: "slot", id: 3 }); gate.disconnect(a);
  assert.deepEqual(sent.at(-1), ["b", "gate", true]);
  ok("the gate: one read at a time across tabs, a refusal pauses all of them and survives a restart, doubling each time");
  gate.disconnect(b);
}
console.log(`${passed} Bilibili feed tests passed`);
