import assert from "node:assert/strict";

const values = new Map();
globalThis.localStorage = {
  getItem:k=>values.get(k)??null, setItem:(k,v)=>values.set(k,String(v)), removeItem:k=>values.delete(k)
};
const direct=globalThis.__PULSE_URL__="https://script.google.com/macros/s/AKfycb"+"x".repeat(40)+"/exec";
const old=await import("../src/community.js?regular");
const gate=globalThis.__PULSE_GATE__="https://gateway.example.workers.dev/batch";
const next=await import("../src/community.js?adaptive");
const { SHARE, POSTS, EXTRA, QUEUE, DAY, dueAt }=next;
for (const key of ["SHARE","POSTS","QUEUE","NOTICE"]) assert.equal(next[key],old[key]);
assert.equal(EXTRA,"share-early-v1");
const minute=60000, hour=60*minute;
let time=Date.parse("2026-12-17T11:00Z"), sent=[], handler;
const state=()=>JSON.parse(values.get(QUEUE)??"null");
const send=async (url,opts)=>{
  const batch=JSON.parse(opts.body);
  assert.equal(opts.credentials,"omit");
  if (batch.minutes) {
    const n=batch.minutes.reduce((sum,[minute,count])=>{
      assert.ok(minute>=0 && minute<1440 && Number.isSafeInteger(minute) && count>0);
      return sum+count;
    },0);
    assert.ok(n>=5 && n<=batch.detections);
  }
  assert.equal(opts.redirect,url===gate?"error":"follow");
  if(url===gate) {
    assert.equal(batch.schema,4);
    assert.equal(typeof batch.lastDay,"number");
    assert.deepEqual(Object.keys(batch).sort(),["scope","client","versions","id","install","schema","activeDays","manual","chars","scores","lastDay","daily","detections",...(batch.minutes?["minutes"]:[]),...(batch.userGap!=null?["userGap"]:[]),...(values.get(next.PLATFORM_SHARE)==="1"?["platforms"]:[]),...(batch.early?["early"]:[])].sort());
  }
  sent.push({url,batch});
  if (handler) return handler(batch,opts);
  return Response.json({id:batch.id,early:batch.early,earlyAvailable:true});
};
const build={extensionVersion:"1.8.0",model:"zhihuman-AI-text-detect-0.9"};
const box=next.outbox(direct,send,()=>time,"edge",build);
const add=(n,target=box)=>{for(let i=0;i<n;i++)target.add(201,45);};
const wake=()=>dueAt(state(),time);
const flush=async when=>{time=when;await box.flush();};
values.set(SHARE,"0");values.set("pilot-early-v1","1");
add(50);assert.equal(state(),null);
values.delete(SHARE);
assert(!old.accelerated(),"no gateway configured");
assert(next.accelerated(),"included by default without a separate opt-in");
values.set(EXTRA,"0");
assert(!next.accelerated(),"a previous refusal keeps this installation on the regular lane");
const prev=old.outbox(direct,send,()=>time);
add(4,prev);add(1);await flush(time+30*minute);
assert.equal(sent.length,1);
assert.equal(sent[0].url,direct);
assert.equal(sent[0].batch.detections,5);
assert.deepEqual(sent[0].batch.versions,[{extensionVersion:"1.8.0",modelVersion:"0.9",count:1}]);
assert(!state().earlyAvailable);
const install=state().install;
add(50);
assert.equal(wake(),state().next);
values.delete(EXTRA);
assert.equal(wake(),state().next);
await flush(wake());
assert.equal(sent.at(-1).url,gate);
assert.equal(sent.at(-1).batch.install,install);
assert(state().earlyAvailable);
assert(!values.has(EXTRA),"no independent opt-in required");
const regular=state().next;
time+=3*hour;
add(49);assert.equal(wake(),regular);add(1);
const due=wake();
assert(due>=time+5*minute && due<=time+10*minute);
values.set(POSTS,"1");assert.equal(wake(),due);
values.set(POSTS,"0");values.set(EXTRA,"0");assert.equal(wake(),regular);
values.delete(EXTRA);
await flush(due);
assert(sent.at(-1).batch.early);
assert.equal(sent.at(-1).batch.client,"edge");
assert.equal(sent.at(-1).batch.detections,50);
assert.equal(state().next,regular);
for (const key of ["study","waitingHours","flightHours","measured","requests","acks","boosts"]) assert(!(key in state()));
add(80);assert.equal(wake(),regular);
values.set(POSTS,"1");await flush(regular);
assert.equal(sent.at(-1).url,gate);
assert(state().earlyAvailable);
values.set(POSTS,"0");add(50);await flush(state().next);
assert(state().earlyAvailable);
time+=3*hour;values.set(next.PLATFORM_SHARE,"1");for(let i=0;i<51;i++)box.add(201,45,false,"douban");
const deadline=state().next;
handler=()=>{
  add(2,next.outbox(direct,send,()=>time,"edge",{...build,extensionVersion:"1.8.1"}));
  return Response.json({error:"defer"});
};
await flush(wake());assert.equal(wake(),deadline);assert.equal(state().pending.detections,53);
handler=null;await flush(wake());
assert.equal(sent.at(-1).batch.detections,53);
assert.deepEqual(sent.at(-1).batch.versions,[
  {extensionVersion:"1.8.1",modelVersion:"0.9",count:2},
  {extensionVersion:"1.8.0",modelVersion:"0.9",count:51}
]);
assert.deepEqual(sent.at(-1).batch.platforms,[0,0,0,0,51,2295,0,0]);values.delete(next.PLATFORM_SHARE);
time+=3*hour;add(55);
const normal=state().next;
handler=()=>{throw Error("ACK lost");};
await assert.rejects(flush(wake()),/ACK lost/);
const frozen=sent.at(-1).batch;
assert(frozen.early);assert.equal(wake(),normal);
handler=batch=>Response.json({id:batch.id,early:true});
await flush(normal);
assert.equal(sent.at(-1).batch.id,frozen.id);
assert.equal(sent.at(-1).batch.early,undefined);
assert.equal(state().extraUntil,state().frozen+DAY+30000);
assert.equal(state().install,install);
assert.equal(state().batch,undefined);
handler=null;
time+=2*DAY;add(6);await box.flush();
time+=3*hour;add(50);
handler=(_,opts)=>new Promise((resolve,reject)=>opts.signal.addEventListener("abort",()=>reject(Error("stopped"))));
const running=flush(wake());
values.set(EXTRA,"0");box.stopExtra();
await assert.rejects(running,/stopped/);
handler=null;await flush(wake());
assert.equal(sent.at(-1).url,direct);
assert(!sent.at(-1).batch.early);
assert(!state().earlyAvailable);
// A first-time store user need not touch any switch. The server can still
// withhold eligibility. Disabling usage cancels even a pending early send.
values.clear(); sent=[];
handler=batch=>Response.json({id:batch.id});
add(5);await flush(time+30*minute);
assert.equal(sent[0].url,gate);assert(!state().earlyAvailable);
time+=3*hour;add(50);assert.equal(wake(),state().next);
handler=null;await flush(wake());assert(state().earlyAvailable);
time+=3*hour;add(50);assert(wake()<state().next);
const pending=wake();
values.set(SHARE,"0");box.stopExtra();await flush(pending);
assert.equal(state(),null);assert.equal(sent.length,2);
assert(!next.accelerated());
console.log("PASS single switch, legacy refusals, signed totals, frequency, deferral, lost ACK and revocation");

// A rolled-back signed gateway can respond with status 400 before forwarding.
// Retain the regular deadline and never send the stripped retry immediately.
for (const status of [400,413,503]) {
  values.clear();
  let attempt=0, first;
  const fallback=next.outbox(direct,async (url,opts)=>{
    assert.equal(url,gate);
    const b=JSON.parse(opts.body);
    if (++attempt===1) return Response.json({id:b.id,earlyAvailable:true});
    if (attempt===2) {
      assert.equal(b.early,true);
      first=b;
      return Response.json({},{status});
    }
    const expected={...first};
    delete expected.early;
    if(status!==503){ if(expected.minutes) delete expected.minutes; else if(expected.userGap) delete expected.userGap; else delete expected.versions; }
    assert.deepEqual(b,expected);
    return Response.json({id:b.id});
  },()=>time,"chrome",build);
  add(5,fallback);
  time=wake();await fallback.flush();
  time+=3*hour;add(50,fallback);
  const due=state().next;
  time=wake();await fallback.flush();
  assert.equal(attempt,2);
  assert.equal(wake(),due);
  time=due;await fallback.flush();
  assert.equal(attempt,3);
  assert.equal(state().received,50);
}
console.log("PASS gateway rollback without an extra request or a changed batch ID");
