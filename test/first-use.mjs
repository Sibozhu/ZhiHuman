// Install the built extension in Chrome. Only the model worker is a stand-in.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { manualReason } from "../src/first-download.js";
import { OFFLINE } from "./offline.mjs";
import { readingSamples } from "../src/reading-samples.js";

assert.match(manualReason({onLine:false}), /离线/);
assert.match(manualReason({connection:{saveData:true}}), /省流/);
assert.match(manualReason({connection:{type:"cellular"}}), /蜂窝/);
assert.equal(manualReason({onLine:true}), "");
assert.equal(manualReason({connection:{type:"wifi"}}), "");

const dir = mkdtempSync(join(tmpdir(), "zh-first-"));
cpSync("dist", dir, { recursive: true });
writeFileSync(join(dir, "worker.js"), `
const c = new BroadcastChannel("test-first-use");
self.onmessage = ({data:m}) => {
  if (m.type === "init") postMessage({type:"status",text:"下载模型 261 / 653 MB · 魔搭",stage:"download",progress:0.4});
  if (m.type === "stop-loading") postMessage({type:"error",phase:"init",code:"cancelled",message:"pause"});
};
c.onmessage = ({data:m}) => postMessage(m === "tick"
  ? {type:"status",text:"下载模型 392 / 653 MB · 魔搭",stage:"download",progress:0.6}
  : m === "ok"
  ? {type:"ready",modelName:"fixture",info:{backend:"wasm",threads:1},aiThreshold:0.5,tokenThreshold:0.5,strongThreshold:0.9}
  : {type:"error",phase:"init",message:"fixture error"});
`);
const browser = await puppeteer.launch({ protocolTimeout:20000, enableExtensions:true, pipe:true, args:["--no-sandbox", OFFLINE] });
try {
  const id = await browser.installExtension(dir);
  const base = `chrome-extension://${id}/`;
  const welcome = await (await browser.waitForTarget(t => t.url() === base + "welcome.html")).asPage();
  const errors = [];
  welcome.on("pageerror", e => errors.push(e.message));
  welcome.setDefaultTimeout(10000);
  const hidden = () => welcome.$eval("#note", el => !el.textContent.includes("就绪"));
  assert.ok(await hidden());
  const man = JSON.parse(readFileSync(join(dir, "models/model_manifest.json")));
  assert.ok(man.model.endsWith("-" + readingSamples.model));
  const files = man.assemble ? [man.assemble.source, ...man.files.filter(f => !man.assemble.outputs[f.path])] : man.files;
  const size = Math.round(files.reduce((n, f) => n + f.size, 0) / 1e6) + " MB";
  assert.ok((await welcome.$eval("#size", e => e.textContent)).includes(size));
  for (const lang of ["en", "zh_CN"]) {
    const copy = readFileSync("store/" + lang.replace("_", "-") + ".txt", "utf8");
    assert.ok(copy.includes(size) && copy.includes("https://github.com/Sibozhu/ZhiHuman"));
    assert.match(copy, /英文检测暂时关闭|English detection is currently disabled/);
    assert.doesNotMatch(copy, /1\.27 GB|AIText-Detector/);
    const desc = JSON.parse(readFileSync(`static/_locales/${lang}/messages.json`)).extensionDescription.message;
    assert.ok(desc.length <= 132 && /中文|Chinese/.test(desc));
  }
  const notes = word => welcome.waitForFunction(w => document.getElementById("note").textContent.includes(w), {polling:100}, word);
  const openPanel = async () => {
    const p = await browser.newPage();
    p.on("pageerror", e => errors.push(e.message));
    p.setDefaultTimeout(7000);
    await p.setViewport({width:320,height:780});
    await p.goto(base + "sidepanel.html");
    return p;
  };
  const signal = (p,m) => p.evaluate(value => {
    const c = new BroadcastChannel("test-first-use");
    c.postMessage(value);
    c.close();
  }, m);
  const running = async (p, progress = 0.4) => {
    await p.waitForFunction(v => {
      const bar = document.querySelector("#model-progress");
      return bar.offsetWidth && bar.value === v && !document.querySelector("#btn-model-stop").hidden;
    }, {}, progress);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await p.$eval("#model-percent", e=>e.textContent), Math.floor(progress*100) + "%");
  };
  await notes("后台");
  assert.ok(await hidden(), "progress is not completion");
  assert.equal(await welcome.$("progress, #pause, #start"),null);
  assert.ok(await welcome.$("#open-panel"));
  console.log("ok   fresh install starts the background download without a user gesture");
  for (const width of [320, 1024]) {
    await welcome.setViewport({width, height:800});
    await welcome.emulateMediaFeatures([{name:"prefers-color-scheme",value:width === 320 ? "dark" : "light"}]);
    assert.ok(await welcome.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.SHOTS) await welcome.screenshot({path:join(process.env.SHOTS, `welcome-${width}.png`),fullPage:true});
  }
  assert.equal(await welcome.$("article, #sample"), null);
  assert.deepEqual(await welcome.$$eval(".portal", els => els.map(e => [e.href,e.target,e.rel])),
    ["https://www.zhihu.com/", "https://www.bilibili.com/", "https://movie.douban.com/"].map(url => [url, "_blank", "noopener noreferrer"]));
  await welcome.waitForSelector(".landscape.has-valley canvas", { visible:true });
  await welcome.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"reduce"}]);
  await welcome.waitForSelector(".has-valley", {hidden:true});
  assert.ok(await welcome.$eval(".landscape", e => getComputedStyle(e, "::before").maskImage.includes("ink.svg")));
  assert.equal(await welcome.$eval("#ask", b => b.textContent), "一键授权");
  await welcome.evaluate(() => {
    window.requests = [];
    chrome.permissions.request = async p => {
      window.requests.push([p.origins, navigator.userActivation.isActive]);
      return false;
    };
  });
  await welcome.click("#later");
  assert.deepEqual(await welcome.evaluate(() => window.requests), []);
  await welcome.click("#ask");
  await welcome.waitForSelector("#ask:not(:disabled)");
  assert.deepEqual(await welcome.evaluate(() => window.requests), [[["https://zhuanlan.zhihu.com/*",
    "https://www.bilibili.com/*", "https://space.bilibili.com/*", "https://search.bilibili.com/*"], true]]);
  assert.equal(await welcome.evaluate(() => localStorage.getItem("bili-feed")), null);
  assert.equal(await welcome.evaluate(() => chrome.action.getBadgeText({})), "");
  assert.ok(await welcome.evaluate(() => !localStorage.getItem("outbox-cloud-v4")));
  const click = (page, selector) => page.$eval(selector, el => el.click());
  await welcome.close();
  const panel = await openPanel();
  await running(panel);
  assert.ok(await panel.$eval("#model-example", (el,pct) => !el.hidden && el.textContent.includes(pct + "% AI"), readingSamples.scores[readingSamples.items[0][0]].pct));
  if (process.env.SHOTS) await panel.screenshot({path:join(process.env.SHOTS,"sidebar.png"),fullPage:true});
  await signal(panel,"tick");
  await running(panel,0.6);
  const other = await openPanel();
  await running(other,0.6);
  await panel.close();
  await other.close();
  const again = await openPanel();
  await running(again,0.6);
  console.log("ok   closed welcome and all panels, live progress and snapshot reattached without restarting");
  await click(again, "#btn-model-stop");
  await again.waitForFunction(() => document.querySelector("#model-msg").textContent.includes("暂停") && !document.querySelector("#btn-model").hidden);
  await again.reload();
  await again.waitForSelector("#btn-model", {visible:true});
  assert.equal(await again.$eval("#btn-model", b=>b.textContent), "继续下载");
  await click(again, "#btn-model");
  await running(again);
  await signal(again,"fail");
  await again.waitForSelector("#btn-model", {visible:true});
  await click(again, "#btn-model");
  await running(again);
  console.log("ok   pause, reload, failure and explicit retry");
  const guide = await browser.newPage();
  await guide.goto(base+"welcome.html");
  await again.close();
  await signal(guide,"ok");
  await guide.waitForFunction(() => document.querySelector("#note").textContent.includes("就绪"),{timeout:5000}).catch(async e=>{
    console.log(await guide.evaluate(()=>[document.querySelector("#note").textContent,localStorage.getItem("model-download-state")]));throw e;
  });
  assert.equal(await guide.$eval("#site-z", a => a.href), "https://www.zhihu.com/");
  assert.equal(browser.targets().some(t => /^https?:/.test(t.url())), false, "no external tab opened");
  const final = await openPanel();
  await final.waitForFunction(() => window.__zhAiDetect.modelReady);
  await click(final, "#btn-model-del");
  // The guide is in a background tab. Its DOM receives storage changes
  // even while Chrome suspends animation frames, so poll on a timer.
  await guide.waitForFunction(() => localStorage.getItem("model-download-state") === null &&
    document.getElementById("note").textContent.includes("已删除"), { polling:100, timeout:5000 });
  assert.deepEqual(errors, []);
  console.log("ok   background completion, reopening ready and manual deletion");

  // Upgrade the same extension in place. No sidebar or install tab is open
  // during the upgrade. Only a completed model with obsolete hashes qualifies.
  await final.close();
  await guide.close();
  const raw = async () => {
    const page = await browser.newPage();
    await page.goto(base + "manifest.json");
    return page;
  };
  const upgrade = async () => {
    const file = join(dir, "manifest.json");
    const manifest = JSON.parse(readFileSync(file));
    manifest.version = manifest.version.replace(/\d+$/, n => String(+n + 1));
    writeFileSync(file, JSON.stringify(manifest));
    assert.equal(await browser.installExtension(dir), id);
    return raw();
  };
  const stateOf = p => p.evaluate(() => localStorage.getItem("model-download-state"));
  const noStart = async state => {
    const page = await upgrade();
    await new Promise(r => setTimeout(r, 1000));
    assert.equal(await stateOf(page), state);
    await page.close();
  };
  await noStart(null);
  const seed = async state => {
    const page = await raw();
    await page.evaluate(async state => {
      const d = await (await navigator.storage.getDirectory()).getDirectoryHandle("model-laya3-v1", {create:true});
      const w = await (await d.getFileHandle("state.json", {create:true})).createWritable();
      await w.write(JSON.stringify({done:true,files:{"weights_fp16.bin":"a".repeat(64)}}));
      await w.close();
      localStorage.setItem("model-download-state", state);
    }, state);
    await page.close();
  };
  await seed("paused");
  await noStart("paused");
  await seed("ready");
  const page = await upgrade();
  await page.waitForFunction(() => localStorage.getItem("model-download-state") === "started", {timeout:8000});
  const progress = await openPanel();
  await progress.waitForFunction(() => document.body.innerText.includes("261 / 653 MB"), {timeout:5000});
  await progress.close();
  await signal(page, "ok");
  await page.waitForFunction(() => localStorage.getItem("model-download-state") === "ready");
  await page.close();
  console.log("ok   extension update downloads an outdated model without a panel, respects deletion and pause");
} finally {
  await browser.close();
  rmSync(dir, {recursive:true,force:true});
}
