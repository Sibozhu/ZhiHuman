// No network. Exercise the same outbox and scheduling functions as Chrome.
import assert from "node:assert/strict";
import {pilotEndpoint} from "../scripts/pulse-endpoint.mjs";
for (const url of ["https://example.org","https://a.b.workers.dev/x","http://a.b.workers.dev","https://a.b.workers.dev@other.invalid"])
  assert.throws(()=>pilotEndpoint(url));
const url=pilotEndpoint("https://gate.example.workers.dev");
globalThis.__PULSE_URL__=url;
globalThis.__PULSE_PILOT__=true;
const memory=new Map();
globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
const {SHARE,QUEUE,EXTRA,POSTS,DAY,dueAt,outbox,sharing}=await import("../src/community.js?trial");
const minute=60000,hour=60*minute;
let now=Date.parse("2026-12-18T00:00Z"),sent=[],handler,available=true;
const q=()=>JSON.parse(memory.get(QUEUE)??"null");
const wake=()=>dueAt(q(),now);
const send=async (target,options)=>{
  assert.equal(target,url);
  assert.equal(options.credentials,"omit");
  assert.equal(options.redirect,"error");
  const b=JSON.parse(options.body);
  assert.equal(b.schema,4);
  assert.match(b.install,/^[a-f0-9-]{36}$/);
  assert.equal(b.scores.reduce((a,v)=>a+v,0),b.detections);
  assert.equal(b.chars,b.detections*201);
  assert.ok(!Object.keys(b).some(k=>/study|minute|extraUntil|window|requests|candidate|hours|measured|available/i.test(k)));
  sent.push(b);
  return handler?handler(b):Response.json({id:b.id,early:b.early,earlyAvailable:available||undefined});
};
const box=outbox(url,send,()=>now);
const add=n=>{for(let i=0;i<n;i++)box.add(201,17);};
memory.set("share-cloud-v4","1");
assert.equal(sharing(),false);
add(80);await box.flush();
assert.equal(q(),null);
async function begin(enabled=true){
  memory.clear();handler=null;sent=[];now+=2*DAY;
  memory.set(SHARE,"1");if(enabled)memory.set(EXTRA,"1");
  add(4);assert.equal(wake(),null);add(76);
  assert.equal(wake(),now+30*minute);
  now+=29*minute;await box.flush();assert.equal(sent.length,0);
  now+=minute;await box.flush();
  assert.equal(sent[0].early,undefined);
  assert.equal(sent[0].detections,80);
  assert.ok(q().next>=now+DAY && q().next<=now+30*hour);
  return q().next;
}
{
  const regular=await begin();
  now+=4*hour;add(49);assert.equal(wake(),regular);add(1);
  const candidate=wake();
  assert.ok(candidate>=now+15*minute && candidate<=now+30*minute);
  now+=10*minute;add(30);assert.equal(wake(),candidate);
  await box.flush();assert.equal(sent.length,1);
  now=candidate;await box.flush();
  assert.equal(sent[1].early,true);assert.equal(sent[1].detections,80);
  assert.equal(q().next,regular);assert.equal(wake(),null);
  now+=hour;
  add(3);assert.equal(wake(),null);add(77);assert.equal(wake(),regular);
  now=regular;await box.flush();
  assert.equal(sent.length,3);assert.equal(sent[2].early,undefined);
  assert.equal(q().study.windows,1);assert.equal(q().study.detections,160);
  assert.equal(q().study.rows[50].batches,2);
  assert.equal(q().study.rows[0].batches,1);
  assert.equal(q().boosts,1);
  assert.equal(q().measured.trial.total,160);
  assert.equal(q().measured.trial.requests,2);
  assert.equal(q().measured.trial.late,0);
}
{
  available=false;
  const regular=await begin();
  now+=4*hour;add(80);assert.equal(wake(),regular);
  now+=hour;await box.flush();assert.equal(sent.length,1);
  available=true;now=regular;await box.flush();
  assert.equal(q().study.windows,1);
  assert.equal(q().measured.regular.total,80);
  now+=4*hour;add(50);assert.ok(wake()<q().next);
  available=false;now=q().next;await box.flush();
  add(50);assert.equal(wake(),q().next);
  available=true;
}
{
  const regular=await begin(false);
  now+=4*hour;add(80);assert.equal(wake(),regular);
  now=regular;await box.flush();
  assert.equal(sent.length,2);
  for(const k of [30,50,80])assert.equal(q().study.rows[k].early,80);
  assert.equal(q().study.rows[50].batches,1);
  assert.ok(!q().studyWindow);
}
{
  const regular=await begin();
  const floor=now+2*hour;
  add(55);assert.equal(wake(),floor);
  memory.set(POSTS,"1");assert.equal(wake(),regular);
  now=floor;await box.flush();assert.equal(sent.length,1);
  memory.set(POSTS,"0");memory.set(EXTRA,"0");
  assert.equal(wake(),regular);
  memory.set(EXTRA,"1");now=regular-hour;
  await box.flush();assert.equal(wake(),regular);
  now=regular;await box.flush();assert.equal(sent[1].early,undefined);
}
{
  const regular=await begin();
  now+=3*hour;add(50);now=wake();
  handler=()=>{add(3);return Response.json({error:"defer"});};
  await box.flush();
  assert.equal(q().pending.detections,53);
  assert.equal(wake(),regular);
  handler=null;now=regular;await box.flush();
  assert.equal(sent.at(-1).early,undefined);
  assert.equal(sent.at(-1).detections,53);
  assert.equal(q().measured.trial.total,53);
  assert.equal(q().measured.trial.requests,2);
}
{
  const regular=await begin();
  now+=4*hour;add(50);now=wake();
  handler=()=>{throw Error("lost ACK");};
  await assert.rejects(box.flush(),/lost ACK/);
  add(6);assert.equal(wake(),regular);
  const retry=outbox(url,send,()=>now);
  handler=b=>Response.json({id:b.id,early:true});
  now=regular;await retry.flush();
  const {early,...first}=sent[1];
  assert.equal(early,true);assert.deepEqual(sent[2],first);
  assert.equal(q().pending.detections,6);
  handler=null;await retry.flush();
  assert.equal(sent.at(-1).detections,6);
  assert.equal(q().boosts,1);
  assert.equal(q().measured.trial.total,56);
  assert.equal(q().measured.trial.requests,3);
}
{
  const regular=await begin(false);
  add(20);now=regular;handler=()=>{throw Error("offline");};
  await assert.rejects(box.flush(),/offline/);
  now+=8*DAY;await box.flush();
  assert.equal(q().measured.regular.late,20);
  assert.equal(q().measured.regular.total,20);
  assert.equal(q().measured.regular.minutes,20*1440);
  assert.equal(q().flightHours,undefined);
}
{
  await begin();now+=3*hour;add(55);now=wake();
  handler=b=>{memory.set(SHARE,"0");box.clear();return Response.json({id:b.id,early:true});};
  await box.flush();
  assert.equal(q(),null);assert.equal(wake(),null);
}
console.log("Pilot scheduling, opt-in, coalescing, local study, deferral, late wakeups and ambiguous ACKs passed.");
