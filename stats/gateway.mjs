import { validSample } from "../src/sample.js";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { isIP } from "node:net";

import { pathToFileURL } from "node:url";
import { firestore } from "./firestore.mjs";

export function valid(x) {
  const uint = v => Number.isSafeInteger(v) && v >= 0;
  return !!x && Object.keys(x).filter(k=>k!=="samples").sort().join() === "activeDays,chars,detections,id,manual,schema,scores" &&
    (x.samples===undefined || (Array.isArray(x.samples) && x.samples.length<=Math.min(100,x.detections) &&
      x.samples.every(validSample) && new Set(x.samples.map(s=>s.type+":"+s.id)).size===x.samples.length)) &&
    x.schema === 3 && typeof x.id === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x.id) &&
    uint(x.detections) && x.detections >= 5 && x.detections <= 5000 &&
    uint(x.manual) && x.manual <= x.detections &&
    uint(x.chars) && x.chars >= x.detections && x.chars <= Math.min(50000000, x.detections*200000) &&
    uint(x.activeDays) && x.activeDays <= Math.min(366, x.detections) &&
    Array.isArray(x.scores) && x.scores.length === 101 && x.scores.every(uint) &&
    x.scores.reduce((a,b) => a+b, 0) === x.detections;
}

export function gateway(repo,{secret,origin,proxy=false,now=Date.now}) {
  if (!secret || secret.length<32) throw Error("Missing HMAC secret");
  let rejected=0, errors=0, next=0, attempts=0, snapshot=null, refreshing=false;
  const recent = new Map();
  async function refresh() {
    if (refreshing) return;
    refreshing=true;
    try {
      await repo.clean();
      await repo.rollup();
      snapshot=await repo.snapshot();
    } finally { refreshing=false; }
  }
  const server=createServer({requestTimeout:8000, headersTimeout:5000, maxHeaderSize:4096}, async (req,res)=>{
    const reply=(status,value)=>{ if(status>=500) errors++; else if(status>=400) rejected++; res.writeHead(status,{"Content-Type":"application/json","X-Content-Type-Options":"nosniff"});
      res.end(JSON.stringify(value)); };
    res.setHeader("Cache-Control","no-store");
    if (req.url==="/status" && req.method==="GET" && req.headers.authorization==="Bearer "+createHmac("sha256",secret).update("gateway-status").digest("hex"))
      return reply(200,{attempts:now()<next?attempts:0,rejected,errors});
    if (req.url==="/community.json" && req.method==="GET") {
      res.setHeader("Access-Control-Allow-Origin","*");
      if (snapshot) res.setHeader("Cache-Control","public,max-age=1800");
      return reply(snapshot ? 200 : 204,snapshot || undefined);
    }
    if (req.url!=="/v1/counts") return reply(404);
    if (req.headers.origin && req.headers.origin!==origin) return reply(403);
    if (origin) res.setHeader("Access-Control-Allow-Origin",origin);
    if (req.method==="OPTIONS") {
      res.setHeader("Access-Control-Allow-Headers","Content-Type");
      res.setHeader("Access-Control-Allow-Methods","POST");
      return reply(204);
    }
    if (req.method!=="POST" || req.headers["content-type"]!=="application/json") return reply(400);
    const ip=proxy ? req.headers["x-pulse-peer"] : req.socket.remoteAddress;
    if (!isIP(ip)) return reply(400);
    const key=createHmac("sha256",secret).update(ip).digest("hex");
    const t=now();
    if (t>=next) {
      next=t+3600000; attempts=0;
      for (const [k,v] of recent) if (v<=t) recent.delete(k);
    }
    if (attempts>=100 || recent.get(key)>t) return reply(429);
    let x, size=0; const chunks=[];
    try {
      for await (const chunk of req) {
        if ((size+=chunk.length)>24576) return reply(413);
        chunks.push(chunk);
      }
      x=JSON.parse(Buffer.concat(chunks).toString());
      if (!x?.samples && size>2048) return reply(413);
      if (!valid(x)) return reply(400);
    } catch { return reply(400); }
    if (attempts>=100 || recent.get(key)>t) return reply(429);
    attempts++;
    recent.set(key,t+60000);
    try {
      const status=await repo.accept(x,key);
      if (status===201) recent.set(key,t+86400000);
      return reply(status,status<300 ? {id:x.id} : {});
    } catch { return reply(503); }
  });
  return Object.assign(server,{refresh});
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {PULSE_SECRET, STATS_ORIGIN, FIRESTORE_EMULATOR_HOST:emulator}=process.env;
  if (!emulator || !/^chrome-extension:\/\/[a-p]{32}$/.test(STATS_ORIGIN)) throw Error("Set local emulator and test extension origin");
  const repo=firestore({project:"demo-zhihuman",emulator});
  const server=gateway(repo,{origin:STATS_ORIGIN,secret:PULSE_SECRET});
  const update=()=>server.refresh().catch(()=>console.error("Unable to refresh statistics"));
  update();
  setInterval(update,3600000);
  server.listen(8787,"127.0.0.1");
}
