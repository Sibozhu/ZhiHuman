// Serve the real homepage at its production origin entirely inside Chrome.
// Substitute only the store ID, since the unpacked install has a local ID.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import puppeteer from "puppeteer";
import { OFFLINE } from "./offline.mjs";

const root = "https://zhihuman.web.app/";
const site = mkdtempSync(join(tmpdir(), "zh-home-"));
const browser = await puppeteer.launch({ enableExtensions: true, pipe: true, args: ["--no-sandbox",OFFLINE] });
try {
  Object.assign(process.env, { SITE_URL:root, SITE_BASE:"/", PULSE_TEST:"1" });
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ detections:1, chars:340, activeDays:1, signal80:0, signalSum:40 });
  try { (await import("../scripts/site.mjs")).buildSite(site); }
  finally { globalThis.fetch = original; }
  const manifest = JSON.parse(readFileSync("dist/manifest.json"));
  assert.deepEqual(manifest.web_accessible_resources, [{resources:["installed.txt"],matches:[root+"*"]}]);
  assert.ok(!JSON.stringify([manifest.content_scripts,manifest.host_permissions]).includes("zhihuman.web.app"));
  const id = await browser.installExtension(resolve("dist"));
  const page = await browser.newPage(), errors = [];
  page.on("pageerror",e=>errors.push(e.message));
  await page.setRequestInterception(true);
  page.on("request",r=>{
    const u = new URL(r.url());
    if (u.protocol==="chrome-extension:") return r.continue();
    if (!["zhihuman.web.app","other.invalid"].includes(u.host)) return r.abort();
    if (r.isNavigationRequest()) {
      const html = readFileSync(join(site,"index.html"),"utf8").replaceAll("lpipdnncdhocbkjcdcmdbfnfmcbogdio",id);
      return r.respond({contentType:"text/html; charset=utf-8",body:html});
    }
    if (!/^\/assets\/[a-z_.0-9-]+$/i.test(u.pathname)) return r.abort();
    const mime = {js:"application/javascript",css:"text/css",woff2:"font/woff2",svg:"image/svg+xml"};
    return r.respond({contentType:mime[u.pathname.split(".").at(-1)],body:readFileSync(join(site,u.pathname))});
  });
  for(const ua of ["Chrome/150.0","Chrome/150.0 Edg/150.0"]) {
    await page.setUserAgent("Mozilla/5.0 "+ua);
    await page.goto(root+"?source=test");
    await page.waitForSelector("#stores .returning",{timeout:3500});
    assert.equal(await page.$eval(".returning",n=>n.textContent),"欢迎回来，老朋友。");
    assert.equal(await page.$eval(".see-updates",n=>n.href),root+"changelog/");
    assert.equal(await page.$eval(".home-actions .primary",n=>n.textContent.trim().startsWith("使用指南")),true);
    assert.equal(await page.$eval(".home-note",n=>n.hidden),true);
    for(const width of [320,390,768,1440]) {
      await page.setViewport({width,height:860});
      const [x,y,right,end] = await page.evaluate(()=>{
        const a=document.querySelector(".returning").getBoundingClientRect();
        const b=document.querySelector(".see-updates").getBoundingClientRect();
        return [a.left+a.width/2,innerWidth/2,a.right<=b.left,b.right<=innerWidth];
      });
      assert.ok(Math.abs(x-y)<2 && right && end,JSON.stringify({width,x,y,right,end}));
    }
    if(process.env.SEE_HOME) await page.screenshot({path:process.env.SEE_HOME});
  }
  await page.goto("https://other.invalid/");
  assert.equal(await page.$eval("#stores .primary",n=>n.textContent.includes("安装到 Edge")),true);
  await page.setUserAgent("Mozilla/5.0 Firefox/160.0");
  await page.goto(root);
  assert.ok(await page.$("#stores .primary"));
  await page.evaluate(() => {
    document.addEventListener("zhihuman:check",()=>document.dispatchEvent(new Event("zhihuman:present")),{once:true});
    window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));
  });
  assert.ok(await page.$("#stores .returning"));
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true})));
  assert.ok(await page.$("#stores .primary"));
  await page.evaluate(()=>document.dispatchEvent(new Event("zhihuman:present")));
  assert.ok(await page.$("#stores .returning"));
  await page.setUserAgent("Mozilla/5.0 Chrome/150.0");
  await page.goto(root);
  await page.waitForSelector(".returning",{timeout:3000});
  await browser.uninstallExtension(id);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true})));
  await page.waitForSelector("#stores .primary",{timeout:3000});
  await page.click("#stores .switch-store");
  assert.ok(await page.$("#choose[open]"));
  await page.keyboard.press("Escape");
  await page.click("[data-zip]");
  assert.ok(await page.$('#choices a[href$="zhihuman-chrome.zip"]'));
  assert.deepEqual(errors,[]);
  console.log("ok   local homepage recognition, browser fallback, disabled and uninstalled states");
} finally {
  await browser.close();
  rmSync(site,{recursive:true,force:true});
}
