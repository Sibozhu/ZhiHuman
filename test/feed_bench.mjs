// Browser scheduling only. Real viewport observers and read gates, deterministic replies, no network or model.
import { buildSync } from "esbuild";
import puppeteer from "puppeteer";
import assert from "node:assert/strict";
const code = buildSync({ stdin: { contents: ["bilibili_feed","bilibili_gate","douban_feed","douban_reads"].map(name => `export * from "./src/${name}.js";`).join("\n"), resolveDir: "." }, bundle: true, write: false, format: "iife", globalName: "ZH" }).outputFiles[0].text;
const browser = await puppeteer.launch({ args: ["--no-sandbox"] });
try {
  for (const bili of [true, false]) {
    const p = await browser.newPage();
    await p.setRequestInterception(true);
    p.on("request", r => r.respond({ contentType: "text/html", body: "<!doctype html><body></body>" }));
    await p.goto(bili ? "https://space.bilibili.com/339736687/upload/video" : "https://movie.douban.com/subject/6078003/");
    await p.addScriptTag({content:code});
    const fast = process.argv.includes("--fast");
    const result = await p.evaluate(async (bili, fast) => {
      const gate = bili ? ZH.makeGate({accelerate:()=>fast,load:()=>({tokens:12,at:Date.now()})}) : ZH.makeDoubanReadGate({accelerate:()=>fast});
      const known = new Set(), text = "今天我们来聊一聊电影的故事。".repeat(20);
      let reads = 0;
      window.fetch = async url => {
        reads++;
        return new Response('<div class="review-content"><p>'+text+new URL(url).pathname.split("/")[2]+'</p></div>', {headers:{"Content-Type":"text/html"}});
      };
      const read = async () => { reads++; return {status:"ok", cues:[{start:0,end:2000,text}]}; };
      async function run() {
        const before = reads;
        const ids = Array.from({length:bili?8:6},(_,i)=>i+1);
        document.body.innerHTML = ids.map(i=>bili
          ? `<a class="bili-cover-card" style="display:inline-block;width:150px;height:85px" href="https://www.bilibili.com/video/BV1xx411c70${i}/"><img width="150" height="85"></a>`
          : `<div class="review-item"><h2><a href="/review/10${i}/">影评</a></h2><div class="short-content">摘要</div></div>`).join("");
        const result = {pct:42,level:"some",chars:260};
        let listener, first;
        const host = {sender:{url:location.href},postMessage:m=>queueMicrotask(()=>listener(m))};
        gate.attach(host);
        const connect = () => {
          host.postMessage({type:"hello",enabled:true});
          return {onMessage:{addListener:f=>listener=f},onDisconnect:{addListener(){}},disconnect:()=>gate.disconnect(host),
            postMessage(m) {
              if (gate.message(host,m)) return;
              if (m.type==="peek") for(const key of m.keys) host.postMessage({type:known.has(key)?"known":"unknown",key,result});
              if (m.type==="score") {known.add(m.key);host.postMessage({type:"result",key:m.key,result});}
            }};
        };
        const start = performance.now();
        const feed = bili ? ZH.startBilibiliFeed(connect,{read}) : ZH.startDoubanFeed(connect,{wake:async()=>true});
        for (;;) {
          await new Promise(requestAnimationFrame);
          const n = document.querySelectorAll('[data-state="done"]').length, elapsed = Math.round(performance.now()-start);
          if(n) first ??= elapsed;
          if(n===ids.length) { feed.stop(); return {first,all:elapsed,reads:reads-before}; }
          if(elapsed>20000) throw Error(document.body.innerText);
        }
      }
      return [await run(),await run()];
    },bili,fast);
    assert.equal(result[0].reads,bili?8:6);
    console.log(bili?"Bilibili":"Douban", {cold: result[0], repeat:result[1]});
    await p.close();
  }
} finally {await browser.close();}
