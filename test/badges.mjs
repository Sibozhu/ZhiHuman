// Use separate Chromium worlds, like a userscript and an installed extension.
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import puppeteer from "puppeteer";
import { questionUrl, questionHtml, answers } from "./question-fixture.mjs";

const browser = await puppeteer.launch({ args: ["--no-sandbox"] });
try {
  for (const site of ["zhihu", "douban"]) {
    const zh = site === "zhihu";
    const p = await browser.newPage();
    const selector = zh ? ".zhai-badge" : ".zh-douban-badge";
    const html = zh ? questionHtml([answers[0]]) :
      `<div id="content"><div class="article"><div class="comment-item"><h3><span class="comment-info">作者</span></h3>
      <div class="comment"><p class="comment-content"><span class="short">${"甲".repeat(255)}</span></p></div></div></div></div>`;
    await p.setRequestInterception(true);
    p.on("request", request => request.respond({ contentType: "text/html; charset=utf-8", body: html }));
    await p.goto(zh ? questionUrl : "https://movie.douban.com/subject/6078003/");
    await p.addStyleTag({ path: "static/" + site + "_feed.css" });
    await p.addStyleTag({ path: "static/badge-motion.css" });
    const code = buildSync({ entryPoints: ["src/" + site + "_feed.js"], bundle: true, write: false,
      format: "iife", globalName: "Feed" }).outputFiles[0].text;
    const session = await p.createCDPSession();
    const frameId = (await session.send("Page.getFrameTree")).frameTree.frame.id;
    async function start(worldName) {
      const { executionContextId: contextId } = await session.send("Page.createIsolatedWorld", { frameId, worldName });
      const run = async expression => {
        const { result, exceptionDetails } = await session.send("Runtime.evaluate", { contextId, expression, returnByValue: true });
        if (exceptionDetails) throw Error(exceptionDetails.exception.description);
        return result.value;
      };
      await run(code + `
        let clicks = 0, scores = [], send;
        const port = {onMessage:{addListener(fn){send=fn}},onDisconnect:{addListener(){}},disconnect(){},
          postMessage(m){ if(m.type==="score") scores.push(m.key); }};
        const feed = Feed.${zh ? "startZhihuFeed" : "startDoubanFeed"}(()=>port,{wake:async()=>true,openPanel:()=>++clicks});
        const signal = (type, more={})=>send({type,key:scores.at(-1),...more});
        void 0;`);
      return run;
    }
    const a = await start("extension");
    await a('signal("hello",{enabled:false,reason:"model"})');
    await p.waitForSelector(selector);
    const b = await start("second");
    await b('signal("hello",{enabled:false,reason:"model"})');
    if (zh) {
      await p.click(selector);
      assert.deepEqual(await Promise.all([a("clicks"), b("clicks")]), [1, 0]);
    }
    await b('signal("enabled",{enabled:true})');
    const wait = state => p.waitForSelector(selector + '[data-state="' + state + '"]', { timeout: 4000 });
    await wait("queued");
    await a('signal("enabled",{enabled:true})');
    const measure = () => p.$eval(selector, el => [el.textContent, el.offsetWidth, getComputedStyle(el).opacity, el.getAnimations({subtree:true}).length]);
    const queued = await measure();
    assert.equal(queued[0], "");
    assert.ok(await p.$eval(selector, el => {
      const dots = window.queuedDots = el.querySelector("[data-zh-dots]");
      const center = node => {
        const r = node.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
      };
      return dots?.children.length === 3 && el.getAttribute("aria-label") &&
        center(el).every((x, i) => Math.abs(x - center(dots)[i]) < 1);
    }));
    assert.equal(queued[3], 3);
    await p.evaluate(() => { window.wave = window.queuedDots.getAnimations({ subtree: true }); });
    await b('signal("running")');
    await wait("running");
    assert.deepEqual(await measure(), queued);
    assert.ok(await p.evaluate(() => window.wave.every((animation, index) =>
      animation === window.queuedDots.getAnimations({ subtree: true })[index])));
    assert.deepEqual(await p.evaluate(() => window.queuedDots.getAnimations({subtree:true})
      .map(a => a.effect.getTiming().delay)), [0, 160, 320]);
    await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    assert.deepEqual(await measure(), [...queued.slice(0, 3), 0]);
    await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
    assert.equal((await measure())[3], 3);
    assert.ok(await p.evaluate(() => window.queuedDots.isConnected));
    await b('signal("result",{partial:true,result:{pct:37,chars:220,level:"some"}})');
    assert.equal((await measure())[0], "37% AI…");
    assert.equal((await measure())[3], 0);
    assert.ok(await p.$eval(selector, async node => {
      for (let i=0; i<12; i++) {
        await new Promise(requestAnimationFrame);
        if (!node.isConnected || node.textContent !== "37% AI…") return false;
      }
      return true;
    }));
    assert.deepEqual(await Promise.all([a("scores.length"), b("scores.length")]), [0, 1]);
    await p.$eval(selector, node => node.remove());
    await p.evaluate(() => new Promise(requestAnimationFrame));
    assert.equal((await measure())[0], "37% AI…");
    assert.equal(await b("scores.length"), 1);
    await b('signal("partial-final")');
    await wait("incomplete");
    assert.equal((await measure())[0], "仅开头 37% AI");
    // The rest failed. Nothing asks for it again by itself; a click on the badge does.
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    const asked = async (world, n) => { for (let i = 0; i < 40 && await world("scores.length") < n; i++) await pause(50); return world("scores.length"); };
    assert.match(await p.$eval(selector, el => el.title), /中断[\s\S]*点击/);
    await pause(300);
    assert.equal(await b("scores.length"), 1);
    await p.click(selector);
    assert.equal(await asked(b, 2), 2);
    assert.equal(await b("scores[1] === scores[0]"), true);
    assert.equal((await measure())[0], "37% AI…");
    await b('signal("partial-final")');
    await wait("incomplete");
    assert.equal((await measure())[0], "仅开头 37% AI");
    await b("feed.stop()");
    await wait("queued");
    assert.equal(await a("scores.length"), 1);
    // The one writer left: its card fails outright. With detection off a click sends nothing; on Zhihu it opens
    // the panel, on Douban the card waits for detection like any other. Asked again, the card is scored.
    await a('signal("error",{message:"推理线程已重置"})');
    await wait("error");
    assert.match(await p.$eval(selector, el => el.title), /^推理线程已重置\n点击/);
    await pause(300);
    assert.equal(await a("scores.length"), 1);
    await a('signal("enabled",{enabled:false,reason:"panel"})');
    await p.click(selector);
    await pause(300);
    assert.equal(await a("scores.length"), 1);
    if (zh) assert.equal(await a("clicks"), 2); else await wait("hold");
    await a('signal("enabled",{enabled:true})');
    if (zh) { await pause(300); assert.equal(await a("scores.length"), 1); await wait("error"); await p.click(selector); }
    assert.equal(await asked(a, 2), 2);
    await a('signal("result",{result:{pct:12,pAi:.2,aiThr:.5,chars:255,weakChars:31,strongChars:0,sents:3,flagged:1,strong:0,level:"clear"}})');
    await wait("done");
    assert.equal((await measure())[0], "12% AI");
    assert.equal(await a("scores.length"), 2);
    await a("feed.stop()");
    assert.equal((await p.$$(selector)).length, 0);
    await p.close();
    console.log(site, "single writer, ready takeover, stable processing, interrupted preview, failover and cleanup passed");
  }
} finally { await browser.close(); }
