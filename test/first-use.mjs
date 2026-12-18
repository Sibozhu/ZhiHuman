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
c.onmessage = ({data:m}) => postMessage(m === "ok"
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
  const hidden = () => welcome.$eval("#next", el => el.hidden);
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
  const running = async () => {
    await notes("261 / 653");
    assert.ok(await hidden(), "progress is not completion");
    assert.equal(await welcome.$eval("#progress", b => b.value), 0.4);
    assert.ok(await welcome.$eval("#start", el => el.hidden));
  };
  await running();
  console.log("ok   fresh install downloads before any user gesture");
  for (const width of [320, 1024]) {
    await welcome.setViewport({width, height:800});
    await welcome.emulateMediaFeatures([{name:"prefers-color-scheme",value:width === 320 ? "dark" : "light"}]);
    assert.ok(await welcome.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.SHOTS) await welcome.screenshot({path:join(process.env.SHOTS, `welcome-${width}.png`),fullPage:true});
  }
  assert.deepEqual(await welcome.$$eval("article button", els => els.map(e => e.textContent)), ["100% AI","0% AI"]);
  await welcome.click("article button");
  assert.ok(await welcome.$("article p.highlight mark"));
  await welcome.click("article:last-child button");
  assert.match(await welcome.$eval("article:last-child small", n => n.textContent), /没有检测到/);
  assert.ok(await welcome.evaluate(() => !localStorage.getItem("outbox-cloud-v4")));
  const click = (page, selector) => page.$eval(selector, el => el.click());
  await click(welcome, "#pause");
  await notes("已暂停");
  assert.ok(await hidden());
  await welcome.reload();
  await welcome.waitForSelector("#start", {visible:true});
  assert.ok(await hidden(), "refresh does not bypass pause");
  await click(welcome, "#start");
  await running();
  const signal = m => welcome.evaluate(value => {
    const c = new BroadcastChannel("test-first-use");
    c.postMessage(value);
    c.close();
  }, m);
  await signal("fail");
  await notes("重试");
  assert.ok(await hidden());
  await click(welcome, "#start");
  await running();
  console.log("ok   pause, reload, failure and explicit retry");
  const panel = await browser.newPage();
  panel.on("pageerror", e => errors.push(e.message));
  panel.setDefaultTimeout(10000);
  await panel.goto(base + "sidepanel.html");
  await panel.waitForSelector("#btn-model-stop", {visible:true});
  assert.ok(await panel.$eval("#model-example", el => !el.hidden && el.textContent.includes("100% AI")));
  await click(panel, "#btn-model-stop");
  await notes("已暂停");
  await click(welcome, "#start");
  await running();
  await signal("ok");
  await notes("已就绪");
  assert.equal(await hidden(), false);
  assert.equal(await welcome.$eval("#next a", a => a.href), "https://www.zhihu.com/");
  assert.equal(browser.targets().some(t => /^https?:/.test(t.url())), false, "no external tab opened");
  await panel.waitForFunction(() => window.__zhAiDetect.modelReady);
  await click(panel, "#btn-model-del");
  await notes("已删除");
  assert.ok(await hidden());
  assert.deepEqual(errors, []);
  console.log("ok   shared worker, pause from panel, completion and manual deletion");
} finally {
  await browser.close();
  rmSync(dir, {recursive:true,force:true});
}
