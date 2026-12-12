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
    await b("feed.stop()");
    await wait("queued");
    assert.equal(await a("scores.length"), 1);
    await a("feed.stop()");
    assert.equal((await p.$$(selector)).length, 0);
    await p.close();
    console.log(site, "single writer, ready takeover, stable processing, interrupted preview, failover and cleanup passed");
  }
} finally { await browser.close(); }
