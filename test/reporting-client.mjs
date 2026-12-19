import assert from "node:assert/strict";
import { reportingClient } from "../src/reporting-client.js";

const nav = (...brands) => ({userAgentData:{brands:brands.map(brand=>({brand,version:"99"}))}, userAgent:"Chrome/99.0"});
assert.equal(reportingClient(nav("Chromium","Google Chrome")), "chrome");
assert.equal(reportingClient(nav("Chromium","Microsoft Edge")), "edge");
assert.equal(reportingClient({...nav("Google Chrome"),userAgent:"Chrome/99 Edg/99"}), "edge");
assert.equal(reportingClient(nav("Chromium","Brave")), "other");
assert.equal(reportingClient({userAgent:"Firefox/159"}), "firefox");
const mem = new Map();
globalThis.localStorage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,String(v)),removeItem:k=>mem.delete(k)};
const url=globalThis.__PULSE_URL__="https://script.google.com/macros/s/AKfycb"+"x".repeat(40)+"/exec";
const store=await import("../src/community.js");
let time=Date.UTC(2026,11,18,2);
const state=()=>JSON.parse(mem.get(store.QUEUE));
for (const [client,error] of [["firefox","lost"],["edge","lost"],["chrome","invalid"],[undefined,"lost"],["secret/99","lost"],["other","size"]]) {
  mem.clear();
  const calls=[];
  const send=async (_,opts)=>{
    const b=JSON.parse(opts.body);
    calls.push(b);
    if(calls.length===1) {
      if(error==="lost") throw Error("lost ACK");
      return Response.json({error});
    }
    return Response.json({id:b.id});
  };
  const box=store.outbox(url,send,()=>time,client);
  for(let i=0;i<5;i++)box.add(250,20,false,"zhihu");
  time=state().next+1;
  if(error==="lost") await assert.rejects(box.flush(),/lost ACK/);
  else await box.flush();
  const expected=client==="secret/99"?undefined:client;
  assert.equal(calls[0].client,expected);
  assert(!JSON.stringify(calls).includes("secret"));
  time=state().next+1;
  await store.outbox(url,send,()=>time,"chrome").flush();
  const frozen={...calls[0]};
  if(error!=="lost")delete frozen.client;
  assert.deepEqual(calls[1],frozen);
  assert.equal(state().received,5);
}
mem.set(store.SHARE,"0");
const off=store.outbox(url,()=>assert.fail("disabled"),()=>time,"edge");
for(let i=0;i<5;i++) off.add(300,30);
time+=store.DAY;
await off.flush();
console.log("Browser category, disabled reporting, frozen retries, downgrade and legacy compatibility passed.");

// An opted-in post still belongs to the original schema; client is a batch
// attribute. Dropping an unsupported category must not remove this record.
mem.clear();
mem.set(store.POSTS,"1");
const sent=[];
const withPosts=store.outbox(url,async (_,opts)=>{
  const body=JSON.parse(opts.body);sent.push(body);
  return Response.json(sent.length===1?{error:"invalid"}:{id:body.id,received:1});
},()=>time,"chrome");
for(let i=0;i<6;i++)withPosts.add(300,40,false,"zhihu");
const post={p:"zhihu",t:"answer",id:"1234567",s:40,c:300,scope:"full",where:"list",fp:"ab".repeat(12),day:Math.floor(time/store.DAY)};
withPosts.post(post,{v:"1.6.1",model:"test-model",th:[0.5,0.4,0.8]});
time=state().next+1;
await withPosts.flush();
assert.equal(sent[0].schema,6);
assert.equal(sent[0].client,"chrome");
assert.deepEqual(sent[0].posts,[post]);
time=state().next+1;
await withPosts.flush();
const {client,...retry}=sent[0];
assert.deepEqual(sent[1],retry);
assert.equal(state().receivedPosts,1);
console.log("Schema 6 compatibility passed.");
