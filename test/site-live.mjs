// No credentials. Run under tools/with-emulator.sh in the service repository.
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildSync } from "esbuild";
import assert from "node:assert/strict";
import puppeteer from "puppeteer";
import { OFFLINE } from "./offline.mjs";

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host || "", /^127\.0\.0\.1:\d+$/);
const dir = mkdtempSync(join(tmpdir(), "zh-live-"));
const browser = await puppeteer.launch({args: ["--no-sandbox", OFFLINE]});
try {
  Object.assign(process.env, {
    SITE_BASE: "/", SITE_URL: "https://zhihuman.web.app/", SITE_LIVE: "1", PULSE_TEST: "1",
    APPEALS_DEPLOYMENT: "AKfycb" + "d".repeat(40),
  });
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({detections: 1, chars: 9, activeDays: 1});
  try { (await import("../scripts/site.mjs")).buildSite(dir); } finally { globalThis.fetch = original; }

  // Route only the SDK transport to the emulator, with the production logic and genuine WebChannel.
  const entry = readFileSync("site/stream.js", "utf8")
    .replace("import { getFirestore", "import { connectFirestoreEmulator, getFirestore")
    .replace("  return onSnapshot", '  connectFirestoreEmulator(store, "127.0.0.1", ' + host.split(":")[1] + '); return onSnapshot');
  const adapter = buildSync({stdin: {contents: entry, resolveDir: process.cwd()}, format: "esm", platform: "browser",
    bundle: true, write: false, minify: true}).outputFiles[0].contents;
  for (const board of [false, true]) {
    const project = board ? "demo-appeals" : "demo-zhihuman";
    const target = "projects/" + project + "/databases/(default)/documents/pub/" + (board ? "board" : "metrics");
    const base = "http://" + host;
    const url = base + "/v1/" + target;
    const values = n => board ? {claims: n, votes: 0, today: n, day: Math.floor((Date.now()+28800000)/86400000)}
      : {detections: n, chars: n*42, activeDays: 2, signalSum: 1250, signal80: 10};
    const write = async n => {
      const fields = Object.fromEntries(Object.entries(values(n)).map(([k,v])=>[k,{integerValue:String(v)}]));
      const reply = await fetch(url, {method: "PATCH", headers: {Authorization:"Bearer owner","Content-Type":"application/json"}, body:JSON.stringify({fields})});
      assert.equal(reply.status,200);
    };
    const auth = "rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /pub/{doc} {allow get: if true;} } }";
    const response = await fetch(base + "/emulator/v1/projects/"+project+":securityRules", {
      method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify({rules:{files:[{content:auth}]}})});
    assert.equal(response.status,200);
    await write(board ? 0 : 123);
    const page = await browser.newPage(), errors = [];
    let reads=0, claimReads=0, fallback=0, lists=0, broken=false;
    page.on("pageerror", e=>errors.push(e.message));
    page.on("console", msg=>{ if (msg.type()==="error") console.log(msg.text().slice(0,480)); });
    await page.setRequestInterception(true);
    page.on("request", async req => {
      const u = new URL(req.url());
      if (u.host === host && u.pathname.startsWith("/google.firestore.")) return req.continue();
      const headers={"Access-Control-Allow-Origin":"*"};
      const json = value => req.respond({headers,contentType:"application/json",body:JSON.stringify(value)});
      if (u.hostname==="firestore.googleapis.com") {
        if (u.pathname.includes("/documents/claims/")) {
          claimReads++;
          const name = decodeURIComponent(u.pathname.slice(4));
          const fields = Object.fromEntries(Object.entries({at: Date.now(), nsub: 1, h: 0, a: 0, n: 0})
            .map(([k, v]) => [k, {integerValue: String(v)}]));
          return json({name, fields: {...fields, status:{stringValue:"open"}, vis:{booleanValue:true}}});
        }
        reads++;
        if (broken) return json({fields:{}});
        return json(await (await fetch(url)).json());
      }
      if (u.hostname==="script.google.com" && u.searchParams.get("op")==="list") {
        lists++;
        return json({ok:true,items:[{key:"zhihu:answer:98765",p:"zhihu",t:"answer",at:Date.now(),nsub:1,h:0,a:0}],more:false});
      }
      if (u.host==="127.0.0.1:8787" || u.hostname==="script.google.com") {fallback++;return json({ok:true,...values(30)});}
      if (u.host!==host) return req.abort();
      let body;
      try { body = readFileSync(join(dir,u.pathname + (u.pathname.endsWith("/")?"index.html":""))); }
      catch { return req.respond({status:404}); }
      if(u.pathname.endsWith("/live.js")) body=body.toString().replace("zhihuman-516315","demo-zhihuman").replace("zhihuman-review","demo-appeals").replace("          render(value);","          window.confirmed = true; render(value);");
      if(u.pathname.endsWith("/stream.js")) body=Buffer.from(adapter);
      const type=({js:"application/javascript",css:"text/css",svg:"image/svg+xml"})[u.pathname.split(".").pop()]||"text/html; charset=UTF-8";
      return req.respond({body,contentType:type});
    });
    const until = async n => page.waitForFunction((board,n)=>document.querySelector(board?'[data-stat="claims"]':'[data-count]')?.textContent===String(n),{timeout:5000},board,n);
    // With no explicit choice the first page must track the browser, including a dark first visit.
    const initialTone = board ? "light" : "dark";
    await page.emulateMediaFeatures([{name:"prefers-color-scheme", value:initialTone}]);
    await page.goto(base+"/"+(board?"allowlist/":""),{waitUntil:"domcontentloaded"});
    assert.deepEqual(await page.evaluate(() => [
      document.documentElement.dataset.tone, document.querySelector("#return-auto").getAttribute("aria-pressed"),
      localStorage.getItem("zhihuman-appearance"),
    ]), [initialTone, "true", null]);
    await until(board ? 0 : 123);
    await page.waitForFunction(()=>window.confirmed,{timeout:9000});
    assert.deepEqual([reads,fallback,lists],[1,0,0]);
    if (board) {
      await write(1);
      await until(1);
      await page.waitForSelector("[data-list] li",{timeout:5000});
      await page.waitForSelector(".reader-body .pick",{timeout:5000});
      assert.equal(claimReads,1);
      await write(0);
      await until(0);
      assert.equal(lists,1);
      assert.equal(await page.$(".reader-body .pick"),null);
      assert.equal(await page.$("[data-list] li"),null);
      assert.equal(await page.$eval("[data-status]",e=>e.textContent),"暂无申诉。");
    } else {
      await write(234);
      await until(234);
      assert.equal(await page.$eval("[data-mean]", e => e.textContent),"5.3");
      assert.equal(await page.$eval(".mean-reading b", e => e.innerText),"5.3%");
      await write(120);
      await until(120);
      assert.equal(await page.$eval("[data-mean]", e => e.textContent),"10.4");
      assert.equal(await page.$eval(".mean-reading b", e => e.innerText),"10.4%");
    }
    assert.deepEqual([reads,fallback,errors],[1,0,[]]);
    broken=true;
    await page.reload({waitUntil:"domcontentloaded"});
    await until(30);
    assert.ok(fallback);
    await page.close();
    console.log("ok",project,"direct GET, server listener, upward/downward updates, invalid projection fallback");
  }
} finally {
  await browser.close();
  rmSync(dir,{recursive:true,force:true});
}
