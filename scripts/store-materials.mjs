// Run from the repository root. Only a local website and fictional examples are rendered.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer";
import { OFFLINE } from "../test/offline.mjs";
import { readingSamples } from "../src/reading-samples.js";

const output = resolve(process.argv[2] || "release/store-materials");
mkdirSync(output, {recursive:true});
Object.assign(process.env, {SITE_URL:"https://zhihuman.web.app/", SITE_BASE:"/", PULSE_TEST:"", PULSE_DEPLOYMENT:"", SITE_LIVE:""});
const { buildSite } = await import("./site.mjs");
const dir = mkdtempSync(join(tmpdir(), "zh-listing-"));
const browser = await puppeteer.launch({args:["--no-sandbox",OFFLINE]});
const logo = "data:image/png;base64," + readFileSync("static/icons/icon128.png","base64");
const assets = ["01-feed.png","02-sentences.png"];
try {
  buildSite(dir);
  const page = await browser.newPage();
  await page.setViewport({width:1280,height:800});
  await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"reduce"}]);
  await page.goto(pathToFileURL(join(dir,"index.html")).href);
  await page.waitForSelector(".zh-list .zhai-badge");
  await page.evaluate(({logo, model}) => {
    const list = document.querySelector("#platforms");
    const frame = document.createElement("div");
    frame.id = "print";
    frame.innerHTML = `<div class="word"><img width="38" height="38" alt="" src="${logo}">人乎 <span>ZhiHuman</span></div>
      <h1></h1><div class="deck"></div>
      <div id="install"></div>
      <div class="caption">知乎推荐页示意　 /　 虚构内容　 /　 人乎 ${model} 预先检测全文</div>`;
    document.body.append(frame);
    frame.querySelector("#install").append(list);
  },{logo,model:readingSamples.model});
  await page.addStyleTag({content:`
    body > :not(#print) { display: none !important; }
    body { background:#f3f6fb; margin:0; }
    #print { width:1280px; height:800px; overflow:hidden; background:radial-gradient(ellipse at 50% -45%,white 30%, transparent 88%); display:flex; align-items:center; justify-content:center; flex-direction:column; color:#142744; }
    #print .word {display:flex; gap:10px; align-items:center; font:bold 23px/1.2 system-ui; color:#1b4c8b}
    #print .word span {font-weight:500;letter-spacing:-.04em}
    #print h1 {margin:18px 0 8px;font:700 50px/1.3 "Noto Serif CJK SC",serif;letter-spacing:.02em}
    #print .deck {font:400 23px/1.6 system-ui; color:#445975; margin-bottom:30px}
    #print #install {width:760px;zoom:1.235;margin:0;padding:0;display:block;min-height:auto}
    #print .footline, #print #toolbar {display:none}
    #print .zh-list {background:white;box-shadow:0 12px 34px -12px #14274428;border-radius:10px}
    #print .feed-card {padding:19px 23px}
    #print .caption {margin-top:30px;font:400 16px/1.5 system-ui; color:#576981}
    #print .zhai-badge {pointer-events:none}
    #print #platforms {width:auto;max-width:none}
    #print.detail #install {zoom:1.31}
    #print.detail .feed-card + .feed-card {display:none}
  `});
  for (const [i,name] of assets.entries()) {
    const dims = await page.evaluate(async i => {
      if (i) {
        document.querySelector(".z-more").click();
        const badge = document.querySelector(".zhai-badge");
        if (badge.getAttribute("aria-pressed") !== "true") badge.click();
        if (document.querySelector(".z-whole").hidden || badge.getAttribute("aria-pressed") !== "true") throw Error("Example failed to expand");
        document.querySelector("#print").classList.add("detail");
      }
      document.querySelector("#print h1").textContent = i ? "哪些句子带有 AI 写作信号？" : "先看分数，再挑想读的回答";
      document.querySelector("#print .deck").textContent = i ? "点分数看原文高亮。百分比按字数计算，结果仅供参考。" : "在知乎、B 站和豆瓣看中文内容，检测在本机完成。";
      await document.fonts.ready;
      await document.querySelector("#print img").decode();
      return [document.querySelector(".word").getBoundingClientRect().top, document.querySelector("#print .caption").getBoundingClientRect().bottom];
    }, i);
    await page.screenshot({path:join(output,name)});
    console.log(name, dims);
    assert.ok(dims[0] >= 10 && dims[1] <= 790, "content clipped");
  }
} finally {
  await browser.close();
  rmSync(dir,{recursive:true,force:true});
}
const langs = ["zh-CN","en"];
for (const lang of langs) copyFileSync(`store/${lang}.txt`, join(output,lang+".txt"));
writeFileSync(join(output,"index.html"),`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>人乎 · Chrome 商店素材</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{max-width:900px;margin:auto;background:#f4f7fc;color:#152947;font:16px/1.75 system-ui;padding:4vw}img{border-radius:10px;width:100%;display:block}a{color:#194c92}textarea{box-sizing:border-box;width:100%;padding:18px;min-height:15em;border:1px solid #ccc;font:15px/1.7 system-ui;border-radius:10px}button{background:#184e96;color:white;padding:9px 14px;border:0;border-radius:6px;cursor:pointer;margin:0 16px}</style>
<h1>人乎 ZhiHuman · Chrome 商店素材</h1>
<p>在 <a href="https://chrome.google.com/webstore/devconsole" target="_blank" rel="noopener">Chrome 开发者后台</a> 选择人乎，进入「商店详情」。按语言粘贴长描述，用下面两张示例图替换旧图。官网填 https://zhihuman.web.app/，支持页填 https://github.com/Sibozhu/ZhiHuman/issues。此文件只供本地预览。</p>
${langs.map(lang => `<h2>${lang === "zh-CN" ? "中文" : "English"}<button>复制长描述</button><a href="${lang}.txt" download>TXT</a></h2><textarea readonly>${readFileSync("store/"+lang+".txt","utf8").replaceAll("&","&amp;").replaceAll("<","&lt;")}</textarea>`).join("")}
${assets.map(name => `<p><a href="${name}" download>下载 ${name} · 1280 × 800<img src="${name}" alt="人乎知乎标记示例"></a></p>`).join("")}
<script>document.querySelectorAll("button").forEach(b=>b.onclick=async()=>{const t=b.parentNode.nextElementSibling;t.select();try{await navigator.clipboard.writeText(t.value);b.textContent="已复制"}catch{b.textContent=document.execCommand("copy")?"已复制":"已选中，请手动复制"}})</script></html>`);
