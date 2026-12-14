import {preview} from "../stats/local-site.mjs";
// Requires the two PULSE_TEST builds and a loopback Firestore emulator.
import assert from "node:assert/strict";
import puppeteer from "puppeteer";
import { once } from "node:events";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { gateway } from "../stats/gateway.mjs";
import { firestore } from "../stats/firestore.mjs";
import { DAY } from "../src/community.js";

const emulator=process.env.FIRESTORE_EMULATOR_HOST;
assert.ok(emulator);
let time=Date.now()-2*DAY;
const project="demo-zh"+randomUUID().slice(0,8), adminKey=randomUUID();
const db=firestore({emulator,project,now:()=>time});
const browser=await puppeteer.launch({headless:true,enableExtensions:true,pipe:true,args:["--no-sandbox","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
let srv,website;
try {
  const id=await browser.installExtension(resolve("release/pulse-chrome"));
  const origin="chrome-extension://"+id;
  srv=gateway(db,{origin,secret:randomUUID(),now:()=>time}).listen(8787,"127.0.0.1");
  await once(srv,"listening");
  const welcome=await browser.waitForTarget(t=>t.url().endsWith("/welcome.html"),{timeout:8000});
  await (await welcome.asPage()).close();
  const page=await browser.newPage();
  page.setDefaultTimeout(6500);
  await page.goto(origin+"/sidepanel.html");
  await page.bringToFront();
  await page.click("#btn-settings");
  await page.waitForSelector("#share-counts:enabled",{visible:true});
  assert.deepEqual(await page.evaluate(()=>["share-counts","share-samples"].map(k=>document.getElementById(k).checked)),[true,false]);
  await page.click("#share-counts");
  await page.evaluate(async()=>{
    await chrome.runtime.sendMessage({type:"wake"});
    window.p=chrome.runtime.connect({name:"engine"});
    window.complete=(source,manual)=>p.postMessage({t:"activity",source,manual,chars:300,pct:15});
    complete("web",true);
  });
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem("activity-v1"))?.total===1);
  assert.equal(await page.evaluate(()=>localStorage.getItem("outbox-v3")),null);
  await page.click("#share-counts");
  await page.click("#share-samples");
  await page.evaluate(()=>["bili","zhihu","douban","web","input"].forEach((k,i)=>complete(k,i>=3)));
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem("outbox-v3"))?.pending?.detections===5);
  await page.waitForFunction(async()=>!!(await chrome.alarms.get("pulse-due")));
  const scheduled=await page.evaluate(async()=>(await chrome.alarms.get("pulse-due")).scheduledTime);
  assert.ok(scheduled>Date.now()+DAY-10000 && scheduled<=Date.now()+DAY+3600000);
  const manual=await page.evaluate(()=>{
    const q=JSON.parse(localStorage.getItem("outbox-v3"));
    q.pending.samples=[{type:"answer",id:"12345",action:"expanded",score:15,topic:"教育",likes:0}];
    q.next=Date.now()+1000;localStorage.setItem("outbox-v3",JSON.stringify(q));
    return q.pending.manual;
  });
  assert.equal(manual,2);
  // Force the genuine alarm through Chrome after all UI and the model host close.
  const worker=await (await browser.waitForTarget(t=>t.type()==="service_worker"&&t.url().startsWith(origin))).worker();
  await page.goto("about:blank");
  await worker.evaluate(async()=>{
    await chrome.offscreen.closeDocument();
    await chrome.alarms.create("pulse-due",{when:Date.now()+1500});
  });
  const accepted=once(srv,"request",{signal:AbortSignal.timeout(40000)});
  const [req]=await accepted;
  assert.equal(req.url,"/v1/counts");
  await page.goto(origin+"/sidepanel.html");
  await page.click("#btn-settings");
  console.log("Verified automatic alarm after closing the panel and offscreen document");
  await page.waitForFunction(()=>{
    const q=JSON.parse(localStorage.getItem("outbox-v3"));
    return q?.pending?.detections===0 && !q.batch;
  });
  await page.waitForFunction(()=>document.querySelector("#share-progress").textContent.includes("接收成功"));
  await page.click("#share-counts");
  assert.equal(await page.evaluate(()=>localStorage.getItem("outbox-v3")),null);
  const site=await browser.newPage();
  await site.setViewport({width:1440,height:940});
  website=preview({adminKey,project}).listen(0,"127.0.0.1"); await once(website,"listening");
  const url="http://127.0.0.1:"+website.address().port+"/";
  await site.goto(url,{waitUntil:"networkidle0"});
  assert.ok(await site.$eval(".pulse",e=>e.hidden));
  // Nineteen synthetic batches under separate test keys to cover the suppression boundary.
  for (let i=1;i<20;i++) {
    assert.equal(await db.accept({id:randomUUID(),manual:1,activeDays:1,detections:5,chars:1500,
      scores:Array.from({length:101},(_,i)=>i===15?5:0)},"fixture"+i),201);
  }
  time+=2*DAY;
  await srv.refresh();
  await site.reload({waitUntil:"networkidle0"});
  const stats=await site.$eval(".pulse",el=>[el.hidden,...["count","chars","active"].map(k=>el.querySelector("[data-"+k+"]").textContent)]);
  assert.deepEqual(stats,[false,"100","30,000","20"]);
  await site.screenshot({path:"release/pulse-site-test.png"});
  for (const width of [375,320]) {
    await site.setViewport({width,height:820});
    assert.equal(await site.evaluate(()=>document.documentElement.scrollWidth),width);
  }
  assert.equal((await fetch(url+"admin/report")).status,401);
  await site.authenticate({username:"admin",password:adminKey});
  await site.setViewport({width:1350,height:900});
  await site.goto(url+"admin",{waitUntil:"networkidle0"});
  await site.waitForSelector("tbody tr",{timeout:4000});
  assert.match(await site.$eval("tbody",e=>e.textContent),/12345教育15%0从折叠到展开/);
  await site.screenshot({path:"release/pulse-admin-test.png",fullPage:true});
  assert.equal((await fetch("http://127.0.0.1:8787/community.json").then(r=>r.text())).includes("12345"),false);
  console.log("Admin auth, private details and public split passed");
  console.log("Local Chrome → gateway → Firestore emulator → Ink Blue passed. Synthetic totals",stats.slice(1));
} finally {
  await browser.close();
  srv?.close(); website?.close();
}
