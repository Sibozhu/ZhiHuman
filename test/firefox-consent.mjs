import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {toFirefoxManifest} from "../scripts/firefox.mjs";
const source=JSON.parse(readFileSync("static/manifest.json"));
const store=toFirefoxManifest(source,true);
assert.equal(store.permissions.filter(p=>p==="alarms").length,1);
assert.equal(store.browser_specific_settings.gecko.strict_min_version,"140.0");
assert.equal(toFirefoxManifest(source).browser_specific_settings.gecko.data_collection_permissions,undefined);
const types=store.browser_specific_settings.gecko.data_collection_permissions.optional;
const db=new Map(), grants=new Set();
const events=()=>({addListener(fn){this.fire=fn;}});
const permissions={getAll:async()=>({data_collection:[...grants]}),
  onAdded:events(),onRemoved:events(), request:async ({data_collection})=>{
    for(const type of data_collection) {assert.ok(types.includes(type));grants.add(type);}
    permissions.onAdded.fire({data_collection});
    return true;
  }};
Object.assign(globalThis,{browser:{permissions},__FIREFOX__:true,
  __PULSE_URL__:"https://script.google.com/macros/s/TEST/exec",
  localStorage:{getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)}});
const {firefoxConsent:c}=await import("../src/firefox-consent.js");
const {outbox,sharing,posting,platformSharing,POSTS,QUEUE,SHARE,cloud}=await import("../src/community.js");
let now=Date.now();
const calls=[];
const box=outbox(cloud,async (url,{body})=>{
  const b=JSON.parse(body); calls.push(b); return Response.json({id:b.id});
},()=>now,"firefox",{extensionVersion:"1.8.0",model:"zhihuman-AI-text-detect-0.9"});
c.watch(()=>{if(!sharing())box.clear();});
await c.read();
box.add(345,50);
assert.equal(db.has(QUEUE),false);
assert.equal(await c.request(false),true);
assert.deepEqual([sharing(),posting(),platformSharing()],[true,false,false]);
for(let i=0;i<5;++i)box.add(400,20,false,"zhihu");
now+=31*60000;
await Promise.all([box.flush(),box.flush()]);
assert.equal(calls.length,1);
assert.equal(calls[0].client,"firefox");
assert.deepEqual(calls[0].versions,[{extensionVersion:"1.8.0",modelVersion:"0.9",count:5}]);
assert.equal(calls[0].detections,5);
assert.ok(!calls[0].posts&&!calls[0].platforms);
assert.equal(await c.request(true),true);
assert.ok(!posting());
db.set(POSTS,"1"); assert.ok(posting());
grants.delete("websiteContent");
permissions.onRemoved.fire({data_collection:["websiteContent"]});
assert.ok(!posting()&&sharing());
db.set(SHARE,"0"); assert.ok(!sharing());
db.set(SHARE,"1");
const late=c.read();
grants.clear(); permissions.onRemoved.fire({data_collection:types});
await late;
assert.ok(!sharing()&&!db.has(QUEUE));
await box.flush();
assert.equal(calls.length,1);
// A store build supports post-only consent. A revoked technical grant
// removes totals without silently revoking the independent grant.
globalThis.__PULSE_GATE__="https://example.workers.dev/batch";
const prod=await import("../src/community.js?store");
const reports=[];
const separate=prod.outbox(cloud,async(url,{body})=>{
  const b=JSON.parse(body);reports.push(b);
  return Response.json({id:b.id,received:1});
},()=>now,"firefox");
db.set(POSTS,"independent");
assert(await c.request(true));
assert(await c.request(false));
grants.delete("technicalAndInteraction");
permissions.onRemoved.fire({data_collection:["technicalAndInteraction"]});
await c.read();
assert(!prod.sharing() && prod.posting());
separate.add(345,50);
separate.post({p:"zhihu",t:"answer",id:"123",s:35,c:800,where:"list",scope:"full",fp:"ab".repeat(12),day:Math.floor(now/prod.DAY)},
  {v:"1.8.0",model:"zhihuman-AI-text-detect-0.9",th:[0.5,0.4,0.8]});
assert(!db.has(QUEUE) && db.has(prod.POST_QUEUE));
now+=31*3600000;
await separate.flush();
assert.deepEqual(reports.map(b=>b.schema),[7]);
grants.delete("websiteContent");
permissions.onRemoved.fire({data_collection:["websiteContent"]});
await c.read();
await separate.flush();
assert(!prod.posting() && !db.has(prod.POST_QUEUE));
console.log("Firefox: grants, concurrent alarm wake, classified totals, opt-in posts and revocation passed.");
