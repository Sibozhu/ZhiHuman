// 「认为误报？去申诉」 on the cards of 知乎, B 站 and 豆瓣 (decision 21), in Chrome: each platform's real content script
// on a fixture page (markup recalled, not copied from the sites), talking to the real model host (src/feed.js with the
// offer maker offscreen.js gives it) in the same page, with a stand-in model. The entry sits beside a finished score
// only while the list's switch is on; it carries the one-click appeal the host made from the start of the text the
// card sent, with its score and scope; a click hands it to the extension (whose background checks it again: here
// src/appeal_offer.js's openTarget) and is neither the card's link, nor the badge's click, nor a reader's click or
// expansion of the post. Nothing is requested, on render or on the click.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import puppeteer from "puppeteer";
import { openTarget } from "../src/appeal_offer.js";
import * as R from "../src/appeal_rules.js";
import { answers, questionHtml, questionUrl } from "./question-fixture.mjs";

const bundle = (contents, name) => buildSync({ stdin: { contents, resolveDir: "." }, bundle: true, write: false, format: "iife", globalName: name }).outputFiles[0].text;
const HOST = bundle(`export { initFeed } from "./src/feed.js"; export { cardOffer } from "./src/appeal_offer.js"; export { excerptFromStart, postFromUrl } from "./src/appeal_rules.js";
  export { makeGate } from "./src/bilibili_gate.js";`, "ZhHost");
const css = (file) => readFileSync(`static/${file}`, "utf8") + readFileSync("static/badge-motion.css", "utf8") + readFileSync("static/badge-offer.css", "utf8");
const BUILD = R.MIN_BUILDS[0];
let passed = 0;
const ok = (name) => { passed++; console.log("ok  ", name); };

// In the page: the model host. `name` and `platform` as offscreen.js gives them; `submit` is the list's switch
// (window.switchOn, changed later with window.recheck()). Everything the page sends the host is in window.toHost,
// everything the host sends the page in window.toPage; what the extension is asked to open, in window.opened.
function setUp({ name, platform, submit, build }) {
  window.toHost = []; window.toPage = []; window.opened = []; window.acts = []; window.switchOn = submit;
  window.fetches = 0;
  const realFetch = window.fetch;
  window.fetch = (...a) => { window.fetches++; return realFetch(...a); };
  const appealPost = {
    zhihu: (key) => { const m = /^(answer|article):(\d{1,24})$/.exec(key); return m ? { p: "zhihu", t: m[1], id: m[2] } : null; },
    bili: (key) => { const m = /^bili:(BV[A-Za-z0-9]{10})$/.exec(key); return m ? { p: "bili", t: "video", id: m[1] } : null; },
    douban: (_key, meta) => (typeof meta.url === "string" ? ZhHost.postFromUrl(meta.url) : null),
  }[platform];
  let feed;
  const pageListeners = [], hostListeners = [];
  const later = (f) => setTimeout(f, 1);
  const contentPort = { name, onMessage: { addListener: (f) => pageListeners.push(f) }, onDisconnect: { addListener() {} }, disconnect() {},
    postMessage: (m) => { window.toHost.push(JSON.parse(JSON.stringify(m))); later(() => hostListeners.forEach((f) => f(m))); } };
  const hostPort = { name, sender: { tab: { id: 1, incognito: false } }, onMessage: { addListener: (f) => hostListeners.push(f) }, onDisconnect: { addListener() {} },
    postMessage: (m) => { window.toPage.push(m); later(() => pageListeners.forEach((f) => f(m))); } };
  const gate = platform === "bili" ? ZhHost.makeGate({ gapMs: 10, burst: 5, burstGapMs: 10, pauseMs: 600, load: () => ({ tokens: 5, at: Date.now() }) }) : null;
  feed = ZhHost.initFeed({
    name, jobPrefix: name + ":", platform, gate,
    posts: () => true, onPost: () => {}, onAct: (post, act) => window.acts.push(post + " " + act),
    ensureWorker: async () => {},
    postToWorker: (m) => {
      if (m.type !== "score") return;
      setTimeout(() => {
        m.chunks.forEach((c, index) => feed.onWorkerMessage({ type: "chunk", job: m.job, index, ms: 1, result: { bodyTokens: c.length, pAi: 0.3, sentences: [] } }));
        feed.onWorkerMessage({ type: "done", job: m.job });
      }, 10);
    },
    thresholds: () => ({ ai: 0.5, token: 0.5, strong: 0.9 }),
    chunkStats: () => ({ chars: 100, weakChars: 37, strongChars: 0, sents: 4, flagged: 1, strong: 0 }),
    isEnabled: () => true, bilingual: true,
    ...(platform === "douban" ? { scoreIdentity: (chunks, meta) => JSON.stringify([meta.scope, chunks]) } : {}),
    appeals: { lookup: async () => null, get submit() { return window.switchOn; } }, appealPost,
    offer: { excerpt: ZhHost.excerptFromStart, url: (o) => ZhHost.cardOffer({ ...o, m: build.m, x: build.x }), on: () => window.switchOn },
  });
  window.recheck = () => feed.recheckAppeals();
  window.setPrefix = show => hostPort.postMessage({ type: "bili-subtitle-prefix", show });
  window.connect = () => { feed.attachPort(hostPort); return contentPort; };
  // What the content files give the feeds (src/*_content.js): the extension is asked to open, nothing more.
  window.hooks = { openAppeal: (link) => window.opened.push({ type: "open-appeal", link }), openSubmit: (url) => window.opened.push({ type: "open-submit", url }) };
}

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
try {
  async function open(url, html, { name, platform, submit = true, build = BUILD }) {
    const p = await browser.newPage();
    await p.setViewport({ width: 1040, height: 900 });
    await p.setRequestInterception(true);
    const asked = [];
    p.on("request", (r) => { if (r.url() === url && r.isNavigationRequest() && !asked.length) { asked.push(null); r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: html }); } else { asked.push(r.url()); r.abort(); } });
    p.on("pageerror", (e) => { throw e; });
    await p.goto(url);
    await p.addScriptTag({ content: HOST });
    await p.evaluate(setUp, { name, platform, submit, build });
    // What the page asked for besides itself (the browser's own favicon request is not the page's).
    const requests = () => asked.filter((u) => u && !u.endsWith("/favicon.ico"));
    return { p, requests };
  }
  const offers = (p) => p.evaluate(() => window.toPage.filter((m) => m.type === "appeal-offer").map((m) => ({ key: m.key, url: m.url })));
  const decode = (url) => R.decodeHandoff(url.split("#")[1]);
  const pause = (ms = 150) => new Promise((r) => setTimeout(r, ms));
  // The entry as it is in the page (src/badges.js attachOffer, the same on every platform): 「申诉」, labelled with the
  // shared words, a link's role, hidden until the pointer rests on its badge, then beside the badge (never over it);
  // no address of any kind in the DOM.
  async function entry(p, sel) {
    const e = await p.$eval(sel, (a) => ({ text: a.textContent, label: a.getAttribute("aria-label"), title: a.title, role: a.getAttribute("role"), tab: a.tabIndex, attrs: a.getAttributeNames().sort(), tag: a.tagName }));
    assert.deepEqual(e, { text: "申诉", label: R.TEXT.appealButton, title: R.TEXT.appealGoTip, role: "link", tab: 0, attrs: ["aria-label", "class", "role", "tabindex", "title"], tag: "SPAN" });
    await p.mouse.move(0, 0);
    await p.waitForFunction((sel) => getComputedStyle(document.querySelector(sel)).scale === "0", { timeout: 2000 }, sel);
    await out(p, sel);
    const box = await p.$eval(sel, (a) => { const r = a.getBoundingClientRect(), b = a.parentElement.getBoundingClientRect(); return r.right <= b.left || r.left >= b.right; });
    assert.equal(box, true, "beside the badge, not over it");
    // The keyboard reaches it from the badge with Tab and back from what follows with Shift+Tab, however long it
    // waits between keys (hidden, it stays in the Tab order); it is out while the keyboard is on it.
    await p.mouse.move(0, 0);
    const where = () => p.evaluate((sel) => { const a = document.activeElement; return a === document.querySelector(sel) ? "chip" : a === document.querySelector(sel).parentElement ? "badge" : a.id === "after" ? "after" : a.className || a.tagName; }, sel);
    const shown = () => p.$eval(sel, (a) => getComputedStyle(a).scale === "1");
    await p.evaluate(() => document.body.append(Object.assign(document.createElement("button"), { id: "after", textContent: "后面" })));
    await p.$eval(sel, (a) => a.parentElement.focus());
    await p.keyboard.down("Shift"); await p.keyboard.press("Tab"); await p.keyboard.up("Shift");
    await p.keyboard.press("Tab");
    assert.deepEqual([await where(), await shown()], ["badge", true]);
    await pause(1000);
    await p.keyboard.press("Tab");
    assert.deepEqual([await where(), await shown()], ["chip", true], "Tab after a pause: on the chip");
    await p.$eval("#after", (b) => b.focus());
    await pause(1000);
    assert.equal(await shown(), false);
    const back = [];
    while (back.length < 50 && (await where()) !== "chip") { await p.keyboard.down("Shift"); await p.keyboard.press("Tab"); await p.keyboard.up("Shift"); back.push(await where()); }
    assert.deepEqual([await where(), await shown()], ["chip", true], "Shift+Tab comes back to the chip: " + back.join(" "));
    await p.keyboard.down("Shift"); await p.keyboard.press("Tab"); await p.keyboard.up("Shift");
    assert.equal(await where(), "badge", "then the badge");
    await p.evaluate(() => { document.activeElement.blur(); document.getElementById("after").remove(); });
    // The page's DOM, without the scripts and styles this test put in it.
    const dom = await p.evaluate(() => { const c = document.documentElement.cloneNode(true); c.querySelectorAll("script, style").forEach((s) => s.remove()); return c.outerHTML; });
    const hit = /#d=|review\/new|zhihuman/.exec(dom);
    assert.equal(hit && dom.slice(Math.max(0, hit.index - 200), hit.index + 50), null, "the one-click appeal's address is not in the page");
  }
  // The pointer rests on the entry's badge: the entry comes out (after 150 ms), and the pointer may go to it.
  async function out(p, sel) {
    await p.$eval(sel, (a) => a.parentElement.scrollIntoView({ block: "center" }));
    const at = await p.$eval(sel, (a) => { const r = a.parentElement.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await p.mouse.move(...at);
    await p.waitForFunction((sel) => { const c = getComputedStyle(document.querySelector(sel)); return c.scale === "1" && c.opacity === "1"; }, { timeout: 2000 }, sel);
  }
  // What the extension was asked to open is what its background opens, from a page of this site.
  const accepted = (list, pageUrl) => { for (const m of list) assert.equal(openTarget(m, true, pageUrl), m.url, "the background opens it"); };

  // ---- 知乎: a question page with two answers in full (and a short one), the content script of src/zhihu_feed.js ----
  const ZHIHU = bundle(`export { startZhihuFeed } from "./src/zhihu_feed.js";`, "ZhZhihu");
  {
    const { p, requests } = await open(questionUrl, questionHtml(), { name: "zhihu-feed", platform: "zhihu" });
    await p.addStyleTag({ content: css("zhihu_feed.css") }); await p.addScriptTag({ content: ZHIHU });
    await p.evaluate(() => ZhZhihu.startZhihuFeed(() => window.connect(), window.hooks));
    await p.waitForFunction(() => document.querySelectorAll('.zhai-badge[data-state="done"] > .zhai-offer').length === 2, { timeout: 10000 });
    assert.equal(await p.$('[name="203"] .zhai-offer'), null, "the short answer has no score and no entry");
    await entry(p, '[name="202"] .zhai-offer');
    // The host's offer: the post's own address, the start of the text the card sent, its score and scope.
    const sent = await p.evaluate(() => Object.fromEntries(window.toHost.filter((m) => m.type === "score").map((m) => [m.key, m])));
    const told = await offers(p);
    assert.deepEqual(told.map((o) => o.key).sort(), ["answer:201", "answer:202"]);
    for (const { key, url } of told) {
      const d = decode(url), text = sent[key].paragraphs.join("\n");
      assert.deepEqual(d, { v: 1, url: `https://www.zhihu.com/answer/${key.split(":")[1]}`, text: R.excerptFromStart(text), s: 37, sc: "full", m: BUILD.m, x: BUILD.x }, key);
      assert.equal(sent[key].sc, "full");
      assert.ok(answers.find((a) => `answer:${a.id}` === key).text.startsWith(d.text), "from the start of the answer");
      assert.equal(R.checkHandoff(d).ok, true);
    }
    assert.equal(await p.$eval('[name="202"] .zhai-num', (n) => n.textContent), "37% AI", "the score as it was");
    // A click and Enter: the extension is asked to open it, nothing else happens.
    const before = await p.evaluate(() => window.toHost.length);
    await out(p, '[name="202"] .zhai-offer');
    await p.click('[name="202"] .zhai-offer');
    await p.focus('[name="202"] .zhai-offer'); await p.keyboard.press("Enter");
    await pause();
    const url202 = told.find((o) => o.key === "answer:202").url;
    assert.deepEqual(await p.evaluate(() => window.opened), [{ type: "open-submit", url: url202 }, { type: "open-submit", url: url202 }]);
    accepted(await p.evaluate(() => window.opened), questionUrl);
    assert.deepEqual(await p.evaluate((n) => window.toHost.slice(n).map((m) => m.type).filter((t) => t !== "stats"), before), [], "no sentences asked for (not the badge's click), no post-act");
    assert.equal(p.url(), questionUrl);
    assert.deepEqual([requests(), await p.evaluate(() => window.fetches)], [[], 0], "nothing requested");
    // The list's switch goes off: the entries go; on again: they come back.
    await p.evaluate(() => { window.switchOn = false; window.recheck(); });
    await p.waitForFunction(() => !document.querySelector(".zhai-offer"));
    await p.evaluate(() => { window.switchOn = true; window.recheck(); });
    await p.waitForFunction(() => document.querySelectorAll(".zhai-offer").length === 2);
    // Reduced motion: it only fades, it does not slide. A touch-only device (no hover, a coarse pointer): always
    // shown, as a small chip after the score, inside the badge's line.
    await p.mouse.move(0, 0);
    const look = () => p.$eval('[name="201"] .zhai-offer', (a) => { const c = getComputedStyle(a); return [c.scale, c.position, c.transform]; });
    const cdp = await p.createCDPSession();
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await p.waitForFunction(() => getComputedStyle(document.querySelector('[name="201"] .zhai-offer')).transform === "none", { timeout: 2000 });
    assert.deepEqual(await look(), ["0", "absolute", "none"]);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "hover", value: "none" }, { name: "pointer", value: "coarse" }] });
    await p.waitForFunction(() => getComputedStyle(document.querySelector('[name="201"] .zhai-offer')).position === "static", { timeout: 2000 });
    assert.deepEqual(await look(), ["none", "static", "none"]);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await p.close();
    ok("知乎: the one-click appeal beside both finished scores, with the host's hand-off from the start of each answer; its click and Enter only ask the extension, which opens it; the switch takes it away and back; nothing requested; reduced motion fades only, a touch-only device shows it always");
  }
  { // Folded answers: the entry says "excerpt", and a click on it is not the reader's hand on the card: an answer the
    // page then expands is not "expanded" by the reader. A click on the answer's text is (the control).
    const folded = (id, text) => `<article class="ContentItem AnswerItem" name="${id}" data-zop='{"itemId":${id},"type":"answer"}'>
      <meta itemprop="url" content="${questionUrl}/answer/${id}"><div class="ContentItem-meta"><div class="AuthorInfo"><strong>读者 ${id}</strong></div></div>
      <div class="RichContent is-collapsed"><div class="RichContent-inner"><div class="RichText ztext" itemprop="text"><p>${text}</p></div></div><button class="ContentItem-more" type="button">阅读全文</button></div></article>`;
    const text = (c) => `${c}这一段是折叠时显示的开头，讲的是社区图书馆的事情。` + "后面还有很多很多的内容，一直写下去。".repeat(16);
    const html = questionHtml([]).replace('<div class="answers"></div>', `<div class="answers">${folded(301, text("甲"))}${folded(302, text("乙"))}</div>`);
    const { p, requests } = await open(questionUrl, html, { name: "zhihu-feed", platform: "zhihu" });
    await p.addStyleTag({ content: css("zhihu_feed.css") }); await p.addScriptTag({ content: ZHIHU });
    await p.evaluate(() => ZhZhihu.startZhihuFeed(() => window.connect(), window.hooks));
    await p.waitForFunction(() => document.querySelectorAll('.zhai-badge[data-state="done"] > .zhai-offer').length === 2, { timeout: 10000 });
    assert.equal(await p.$eval('[name="301"] .zhai-num', (n) => n.textContent), "摘要 37% AI");
    assert.deepEqual((await offers(p)).map((o) => decode(o.url).sc), ["excerpt", "excerpt"], "only the folded excerpt was scored, and the hand-off says so");
    const expand = (id) => p.evaluate((id) => {
      const rich = document.querySelector(`[name="${id}"] .RichContent`);
      rich.classList.remove("is-collapsed"); rich.querySelector(".ContentItem-more").remove();
      rich.querySelector(".RichText").insertAdjacentHTML("beforeend", "<p>展开以后才看得到的后半段，也写得很长很长，足够再检测一次。</p>");
    }, id);
    await out(p, '[name="301"] .zhai-offer');
    await p.click('[name="301"] .zhai-offer');
    await expand(301);
    await p.click('[name="302"] .RichText p');
    await expand(302);
    // Both are scored again in full, and offered again.
    await p.waitForFunction(() => window.toPage.filter((m) => m.type === "appeal-offer" && m.url).length >= 4, { timeout: 10000 });
    await pause(300);
    const last = Object.fromEntries((await offers(p)).map((o) => [o.key, o.url]));
    assert.deepEqual([decode(last["answer:301"]).sc, decode(last["answer:302"]).sc], ["full", "full"]);
    assert.equal(await p.$$eval('.zhai-badge[data-state="done"][data-scope="full"] > .zhai-offer', (a) => a.length), 2);
    const said = await p.evaluate(() => window.toHost.filter((m) => m.type === "post-act" || (m.type === "post" && m.page?.act)).map((m) => (m.type === "post" ? `${m.key} ${m.page.act}` : `${m.post} ${m.act}`)));
    assert.ok(said.some((s) => s.includes("302") && s.includes("expanded")), `the reader's click on the text, then the expansion: ${JSON.stringify(said)}`);
    assert.ok(!said.some((s) => s.includes("301") && s.includes("expanded")), `the click on the entry is not the reader's hand on the answer: ${JSON.stringify(said)}`);
    assert.ok(said.includes("answer:301 folded"), "its record says it was scored folded, as without the entry");
    assert.deepEqual(await p.evaluate(() => window.opened.map((m) => m.type)), ["open-submit"]);
    assert.deepEqual(requests(), []);
    await p.close();
    ok("知乎: a folded answer's hand-off says it covers the excerpt; after a click on its entry, the page expanding it is not the reader's expansion (a click on its text is); expanded, it is offered again in full");
  }

  // ---- B 站: covers on the home page, the content script of src/bilibili_feed.js with stand-in subtitles ----
  const BILI = bundle(`export { startBilibiliFeed } from "./src/bilibili_feed.js";`, "ZhBili");
  const bvid = (n) => `BV1xx411c7m${n}`;
  const card = (n) => `<div class="bili-video-card"><a class="bili-video-card__image--link" href="https://www.bilibili.com/video/${bvid(n)}/" style="display:block;width:240px;height:135px"><img width="240" height="135" alt=""></a><a href="/video/${bvid(n)}">标题 ${n}</a></div>`;
  const biliPage = `<!doctype html><meta charset="utf-8"><body style="margin:0"><div style="display:grid;grid-template-columns:repeat(3,260px);gap:20px">${card(1)}${card(2)}</div></body>`;
  const startBili = (p) => p.evaluate(() => {
    const cues = (n) => Array.from({ length: n }, (_, i) => ({ start: i * 2000, end: i * 2000 + 1800, text: "今天我们来聊一聊图书馆的事情。" }));
    const view = { title: "图书馆的事情", duration: 3600, owner: { mid: 7, name: "某位 UP" }, stat: { like: 3, view: 0 } };
    // The second video's subtitles are longer than what is scored: only their beginning is.
    const read = async (href) => ({ status: "ok", cues: cues(href.includes("c7m2") ? 400 : 40), ai: true, part: null, duration: 3600, view });
    window.feed = ZhBili.startBilibiliFeed(() => window.connect(), { read, limits: { SETTLE_MS: 50 }, ...window.hooks });
  });
  {
    // Reproduce the player header: a long ellipsized title with an
    // absolutely positioned fold control and clipped metadata below.
    const header = '<div id="viewbox_report" style="width:460px;overflow:hidden">' +
      '<div class="video-info-title" style="display:flex;position:relative;overflow:hidden">' +
      '<h1 class="video-title" style="margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:30px">' +
      '很长的标题'.repeat(40) + '</h1><button id="fold" style="position:absolute;right:0">⌄</button></div>' +
      '<div class="video-info-detail-list" style="display:flex;overflow:hidden;height:22px">' +
      '<span>3.6万播放　30弹幕　2026-12-18 18:11</span></div></div>';
    const { p, requests } = await open("https://www.bilibili.com/video/" + bvid(1) + "/", header,
      { name: "bili-feed", platform: "bili", build: {m:"zhihuman-AI-text-detect-0.9",x:"1.6.1"} });
    await p.addStyleTag({ content: css("bilibili_feed.css") });
    await p.addScriptTag({ content: BILI });
    await startBili(p);
    const sel = '.video-info-detail-list > .zhb-badge > .zhb-offer';
    await p.waitForSelector(sel);
    await p.$eval(sel, chip => { window.chip = chip; chip.focus(); window.setPrefix(false); });
    await p.waitForFunction(() => window.chip.parentElement?.firstChild.textContent === "37% AI", {timeout:2000});
    assert.equal(await p.evaluate(() => document.activeElement === window.chip), true);
    await p.evaluate(() => {
      window.folded = 0;
      document.querySelector("#fold").onclick = () => { window.folded++; };
    });
    await p.click("#fold");
    assert.equal(await p.evaluate(() => window.folded), 1);
    await out(p, sel);
    const checkSide = async (side) => {
      const { direction, hit, below } = await p.$eval(sel, chip => {
        const box = chip.getBoundingClientRect(), badge = chip.parentElement.getBoundingClientRect();
        const row = chip.parentElement.parentElement.getBoundingClientRect();
        return {
          direction: box.left >= badge.right ? "end" : box.right <= badge.left ? "start" : "overlap",
          hit: box.right <= row.right && box.left >= row.left &&
            document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === chip,
          below: document.getElementById("fold").getBoundingClientRect().bottom <= badge.top,
        };
      });
      assert.equal(direction, side, "use the right when it fits, otherwise the left");
      assert.ok(hit && below, "the chip is clickable within the row, clear of the fold control");
    };
    await checkSide("end");
    // Keep the pointer still. Changing the player width can clip the chip
    // even if the window does not resize (e.g. toggling the playlist).
    const resize = (narrow) => p.$eval(sel, async (chip, narrow) => {
      const header = document.getElementById("viewbox_report");
      const edge = chip.parentElement.getBoundingClientRect().right - header.getBoundingClientRect().left;
      header.style.width = narrow ? Math.ceil(edge + 8) + "px" : "460px";
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, narrow);
    await resize(true);
    await checkSide("start");
    await resize(false);
    await checkSide("end");
    const target = await p.$eval(sel, chip => {
      const box = chip.getBoundingClientRect();
      return [box.x + box.width / 2, box.y + box.height / 2];
    });
    await p.mouse.move(...target, { steps: 12 });
    await pause(480);
    await checkSide("end");
    await p.click(sel);
    assert.deepEqual(await p.evaluate(() => window.opened), [{type:"open-submit",url:(await offers(p))[0].url}]);
    assert.deepEqual(requests(), []);
    assert.equal(await p.evaluate(() => window.toHost.filter(m => m.type === "score").length), 1);
    await p.close();
    console.log("Bilibili video header keeps the title fold control and the appeal independently clickable.");
  }
  {
    const { p, requests } = await open("https://www.bilibili.com/", biliPage, { name: "bili-feed", platform: "bili" });
    await p.addStyleTag({ content: css("bilibili_feed.css") }); await p.addScriptTag({ content: BILI });
    await startBili(p);
    await p.waitForFunction(() => document.querySelectorAll('.zhb-badge[data-state="done"] > .zhb-offer').length === 2, { timeout: 15000 });
    await entry(p, `.zhb-badge[data-bvid="${bvid(1)}"] > .zhb-offer`);
    const told = Object.fromEntries((await offers(p)).map((o) => [o.key, decode(o.url)]));
    assert.deepEqual(told[`bili:${bvid(1)}`], { v: 1, url: `https://www.bilibili.com/video/${bvid(1)}`, text: told[`bili:${bvid(1)}`].text, s: 37, sc: "full", m: BUILD.m, x: BUILD.x });
    assert.equal(told[`bili:${bvid(2)}`].sc, "head", "long subtitles: only their beginning was scored");
    const sent = await p.evaluate(() => window.toHost.filter((m) => m.type === "score").map((m) => [m.key, m.paragraphs.join("\n"), m.sc]));
    for (const [key, text, sc] of sent) { assert.equal(told[key].text, R.excerptFromStart(text), key); assert.equal(told[key].sc, sc); }
    assert.equal(await p.$eval(`.zhb-badge[data-bvid="${bvid(1)}"]`, (b) => b.firstChild.textContent), "字幕 37% AI");
    // The click is the extension's, never the cover's link, and no reader's click on the video.
    await p.evaluate(() => { window.left = 0; navigation.addEventListener("navigate", (e) => { window.left++; e.preventDefault(); }); });
    await out(p, `.zhb-badge[data-bvid="${bvid(1)}"] > .zhb-offer`);
    await p.click(`.zhb-badge[data-bvid="${bvid(1)}"] > .zhb-offer`);
    await p.focus(`.zhb-badge[data-bvid="${bvid(1)}"] > .zhb-offer`); await p.keyboard.press(" ");
    await pause(300);
    const url1 = (await offers(p)).find((o) => o.key === `bili:${bvid(1)}`).url;
    assert.deepEqual(await p.evaluate(() => window.opened), [{ type: "open-submit", url: url1 }, { type: "open-submit", url: url1 }]);
    accepted(await p.evaluate(() => window.opened), "https://www.bilibili.com/");
    assert.deepEqual(await p.evaluate(() => [window.left, window.acts]), [0, []], "the cover's link was not followed and no click on the video was recorded");
    // The control: the reader's own click on the cover is a click on the video.
    await p.click(`a.bili-video-card__image--link[href*="${bvid(2)}"]`, { offset: { x: 30, y: 110 } });
    await pause(300);
    assert.deepEqual(await p.evaluate(() => [window.left, window.acts]), [1, [`bili:video:${bvid(2)} clicked`]]);
    assert.deepEqual([requests(), await p.evaluate(() => window.fetches)], [[], 0], "nothing requested");
    await p.close();
    ok("B 站: 「认为误报？去申诉」 beside each finished cover score, the hand-off from the start of the subtitles sent (head when only their beginning was); its click asks the extension only, follows no link and is no click on the video");
  }

  // ---- 豆瓣: reviews shown in full on a subject page, the content script of src/douban_feed.js ----
  const DOUBAN = bundle(`export { startDoubanFeed } from "./src/douban_feed.js";`, "ZhDouban");
  const subject = "https://movie.douban.com/subject/6078003/";
  const review = (id, c) => `<div class="review-item" id="r${id}"><h2><a href="/review/${id}/">一部慢电影 ${id}</a></h2><div class="review-content"><p>${(c + "这部电影的节奏很慢，但每个镜头都拍得很用心。").repeat(12)}</p></div></div>`;
  const doubanPage = `<!doctype html><html lang="zh"><meta charset="utf-8"><div id="content"><div class="article"><div class="review-list">${review(105, "甲")}${review(106, "乙")}</div></div></div></html>`;
  const startDouban = (p) => p.evaluate(() => ZhDouban.startDoubanFeed(() => window.connect(), { wake: async () => true, ...window.hooks }));
  {
    const { p, requests } = await open(subject, doubanPage, { name: "douban-feed", platform: "douban" });
    await p.addStyleTag({ content: css("douban_feed.css") }); await p.addScriptTag({ content: DOUBAN });
    await startDouban(p);
    await p.waitForFunction(() => document.querySelectorAll('.zh-douban-badge[data-state="done"] > .zh-douban-offer').length === 2, { timeout: 10000 });
    await entry(p, "#r105 .zh-douban-offer");
    const sent = await p.evaluate(() => Object.fromEntries(window.toHost.filter((m) => m.type === "score").map((m) => [m.key, m])));
    for (const { key, url } of await offers(p)) {
      const d = decode(url), s = sent[key];
      assert.deepEqual(d, { v: 1, url: s.meta.url, text: R.excerptFromStart(s.paragraphs.join("\n")), s: 37, sc: "full", m: BUILD.m, x: BUILD.x });
      assert.match(d.url, /^https:\/\/movie\.douban\.com\/review\/10[56]\/$/);
    }
    await out(p, "#r105 .zh-douban-offer");
    await p.click("#r105 .zh-douban-offer");
    await p.focus("#r105 .zh-douban-offer"); await p.keyboard.press("Enter");
    await pause(300);
    const key105 = Object.values(sent).find((m) => m.meta.url.endsWith("/105/")).key, url105 = (await offers(p)).find((o) => o.key === key105).url;
    assert.deepEqual(await p.evaluate(() => window.opened), [{ type: "open-submit", url: url105 }, { type: "open-submit", url: url105 }]);
    accepted(await p.evaluate(() => window.opened), subject);
    assert.deepEqual(await p.evaluate(() => [window.acts, window.toHost.filter((m) => m.type === "post-act").length]), [[], 0]);
    assert.equal(p.url(), subject);
    assert.deepEqual([requests(), await p.evaluate(() => window.fetches)], [[], 0], "nothing requested");
    await p.close();
    ok("豆瓣: 「认为误报？去申诉」 beside each finished review score, the hand-off with the review's own address and the start of its text; its click asks the extension only, follows no link and is no reader's click");
  }

  // ---- The list's switch off, or a build the board does not take: no entry anywhere, no offer, no request ----
  for (const [what, options] of [["the switch off", { submit: false }], ["an unknown model", { build: { m: "verified-human", x: "0.23.0" } }]]) {
    const pages = [
      [questionUrl, questionHtml(), { name: "zhihu-feed", platform: "zhihu" }, ZHIHU, "zhihu_feed.css", (p) => p.evaluate(() => ZhZhihu.startZhihuFeed(() => window.connect(), window.hooks)), ".zhai-badge", 2],
      ["https://www.bilibili.com/", biliPage, { name: "bili-feed", platform: "bili" }, BILI, "bilibili_feed.css", startBili, ".zhb-badge", 2],
      [subject, doubanPage, { name: "douban-feed", platform: "douban" }, DOUBAN, "douban_feed.css", startDouban, ".zh-douban-badge", 2],
    ];
    for (const [url, html, host, code, style, start, badge, n] of pages) {
      const { p, requests } = await open(url, html, { ...host, ...options });
      await p.addStyleTag({ content: css(style) }); await p.addScriptTag({ content: code });
      await start(p);
      await p.waitForFunction((badge, n) => document.querySelectorAll(`${badge}[data-state="done"]`).length === n, { timeout: 15000 }, badge, n);
      await pause(300);
      assert.deepEqual([await p.$$eval(`${badge} [role=link]`, (a) => a.length), await offers(p)], [0, []], `${host.platform}, ${what}: no entry, no offer`);
      assert.deepEqual([requests(), await p.evaluate(() => window.fetches)], [[], 0]);
      await p.close();
    }
  }
  ok("with the list's switch off, or a build the board does not take, no card on 知乎, B 站 or 豆瓣 has the entry and the host offers nothing; nothing is requested");
} finally {
  await browser.close();
}
console.log(`${passed} appeals card tests passed`);
