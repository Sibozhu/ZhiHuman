// Entirely local: a deterministic browser clock, storage, and two fake endpoints.
import assert from "node:assert/strict";
const values=new Map(), minute=60000, hour=60*minute;
let time=Date.parse("2026-12-18T02:00Z");
globalThis.localStorage={getItem:key=>values.get(key)??null,setItem:(key,v)=>values.set(key,String(v)),removeItem:key=>values.delete(key)};
const direct=globalThis.__PULSE_URL__="https://script.google.com/macros/s/TEST/exec";
const gate=globalThis.__PULSE_GATE__="https://gate.example.workers.dev/batch";
const api=await import("../src/community.js");
const {reportText}=await import("../src/report_diagnostics.js");
const {DAY,QUEUE,POST_QUEUE,SHARE,POSTS,EXTRA}=api;
const read=k=>JSON.parse(localStorage.getItem(k));
const q=()=>read(QUEUE), p=()=>read(POST_QUEUE);
const build={v:"1.8.0",model:"zhihuman-AI-text-detect-0.9",th:[0.5,0.4,0.8]};
const post=id=>({p:"zhihu",t:"answer",id:String(id),title:"PRIVATE_TITLE",author:{name:"PRIVATE_AUTHOR"},s:30,c:234,where:"list",scope:"full",fp:"ab".repeat(12),day:Math.floor(time/DAY)});
const sent=[];
let handle;
const send=async(url,o)=>{
  const b=JSON.parse(o.body);
  sent.push(b);
  assert.equal(o.credentials,"omit");
  if(b.schema===7){
    assert.equal(url,direct);
    assert.deepEqual(Object.keys(b).sort(),["builds","id","install","posts","schema"]);
  } else if(b.schema===4) {
    assert.equal(url,gate);
    assert(!b.posts && !b.builds);
  } else assert.equal(url,direct);
  if(handle)return handle(b,o);
  return Response.json(b.posts?{id:b.id,received:b.posts.length}:{id:b.id,early:b.early,earlyAvailable:true});
};
const launch=()=>api.outbox(direct,send,()=>time,"chrome",{extensionVersion:build.v,model:build.model});
let box=launch();
const add=n=>{for (let i=0;i<n;i++)box.add(330,33,false,"zhihu");};
const advance=async at=>{time=at;await box.flush();};
const diag=()=>reportText(build.v,"0.9",time);
const next=()=>api.nextWake(time);
assert(!api.posting() && api.sharing());
box.post(post(1),build);
assert(!p());
add(4);
assert.equal(next(),null);
add(1);
assert.equal(next(),time+10*minute);
values.set(POSTS,"independent");
box.post(post(2),build);
assert(p().next>time+DAY && p().next<time+DAY+6*hour);
assert.equal(next(),q().next);
await advance(next()-1);
assert.equal(sent.length,0);
await advance(next());
assert.equal(sent[0].schema,4);
assert(q().next>=time+DAY && q().next<=time+DAY+3*hour);
const regular=q().next;
add(49);assert(!q().candidate);
add(1);
const candidate=q().candidate;
assert(candidate>=time+5*minute && candidate<=time+10*minute);
assert.equal(next(),time+2*hour);
assert.match(diag(),/间隔未满/);
const runtime={feedBg:true,modelReady:true,bili:true,biliGaps:2,threads:8,backend:"wasm",loadMs:108,raw:"PRIVATE"};
const details=reportText(build.v,"0.9",time,runtime,next()+10*minute);
assert.match(details,/比预计晚10 分钟/);
assert.match(details,/可分日 50 次 · 可分版本 50 次/);
assert.match(details,/签名汇总 · 第 1 次尝试 · HTTP 200/);
assert.match(details,/WASM × 8 · 加载 108 ms/);
assert.match(details,/待补 2 项/);
assert(!details.includes("PRIVATE"));
assert.match(reportText(build.v,"0.9",time,runtime,null),/暂未查到浏览器唤醒任务/);
assert.match(reportText(build.v,"0.9",time,runtime),/浏览器唤醒时间不可读/);
assert.equal(sent.length,1);
assert(!("transport" in sent[0]));
add(99);assert.equal(q().candidate,candidate);
add(1);
assert(q().candidate>=time+minute && q().candidate<=time+3*minute);
assert.equal(next(),time+2*hour);
await advance(next());
assert.deepEqual([sent.length,sent[1].schema,sent[1].early,sent[1].detections],[2,4,true,150]);
assert.equal(q().next,regular);
assert.equal(p().pending.posts.length,1);
assert.equal(q().pending.posts,undefined);
assert.match(diag(),/上次成功 .*（提前） · 150 次/);
assert.match(diag(),/签名提前 · 第 1 次尝试/);
assert(!JSON.stringify(sent).includes("transport"));
add(150);
assert.equal(api.dueAt(q(),time),regular);
const earlier=next();
assert.equal(earlier,Math.min(p().next,q().next));
// Both pending, posts lose their ACK. Totals are still sent/confirmed.
handle=(b)=>{if(b.schema===7)throw Error("secret transport data");return Response.json({id:b.id,earlyAvailable:true});};
time=Math.max(p().next,q().next);
await assert.rejects(box.flush(),/secret transport/);
assert.equal(q().batch,undefined);
assert.equal(p().attempt,1);
assert.notEqual(p().install,q().install);
assert.notEqual(p().batch.id,sent.at(-2).id);
assert.match(diag(),/未收到有效回执/);
assert.match(diag(),/直连 · 第 1 次尝试 · 0 ms · 请求未完成/);
assert(!JSON.stringify(sent).includes("transport"));
const last=sent.at(-1);
for(const secret of [last.install,last.id,q().install,"secret transport",post(2).fp,post(2).title,post(2).author.name,gate,direct])assert(!diag().includes(secret));
assert.equal(sent.length,4,"preview sends nothing");
box=launch();
handle=null;
await advance(next());
assert.deepEqual(sent.at(-1),last);
assert.equal(p().receivedPosts,1);
assert.equal(next(),null);
box.post(post(3),build);
box.post(post(3),build);
assert.equal(p().pending.posts.length,1);
box.act("zhihu:answer:3","clicked");
assert.equal(p().pending.posts[0].act,"clicked");
values.set(SHARE,"0");
box.clearCounts();
assert(!q() && api.posting());
assert.equal(next(),p().next);
add(20);
await advance(next());
assert.equal(sent.at(-1).posts[0].id,"3");
assert.equal(q(),null);
box.post(post(4),build);
box.post(post(5),build);
api.discardPosts(["zhihu:answer:4"]);
assert.deepEqual(p().pending.posts.map(r=>r.id),["5"]);
const scheduled=p().next,install=p().install;
api.discardPosts(null,null,true);
assert.equal(next(),null);
box.post(post(10),build);
assert.equal(p().next,scheduled);
assert.equal(p().install,install);
values.set(POSTS,"0");box.revoke();
assert(!p() && !next());
// Legacy "yes" is still dependent on usage. A restart after copying the
// pending records does not duplicate them. A frozen mixed id stays intact.
values.clear();
values.set(POSTS,"1");
add(5);
const old=q();
Object.assign(old.pending,{builds:[build],posts:[post(6)]});
const frozen={schema:6,install:crypto.randomUUID(),id:crypto.randomUUID(),...old.pending,posts:[post(7)]};
Object.assign(old,{batch:frozen,attempt:1,frozen:time,install:frozen.install});
values.set(QUEUE,JSON.stringify(old));
await box.flush();assert.equal(p().pending.posts[0].id,"6");
values.set(QUEUE,JSON.stringify(old));
await box.flush();
assert.equal(p().pending.posts.length,1);
assert(!q().pending.posts);
await advance(next());
assert.equal(sent.at(-1).id,frozen.id);
assert.equal(sent.at(-1).schema,6);
values.set(SHARE,"0");
assert(!api.posting());
await box.flush();
assert(!q()&&!p());
// Clear one lane mid-flight. A late response cannot recreate its data.
for(const off of [SHARE,POSTS]){
  values.clear();
  values.set(POSTS,"independent");
  add(10);box.post(post(8),build);
  time=p().next;
  const release=[];
  handle=(b,o)=>new Promise(resolve=>release.push(()=>{
    assert.equal(o.signal.aborted,off===(b.schema===7?POSTS:SHARE));
    resolve(Response.json({id:b.id,received:1,earlyAvailable:true}));
  }));
  const flight=box.flush();
  const concurrent=box.flush();
  assert.equal(release.length,2);
  values.set(off,"0");
  if(off===POSTS) box.revoke();else box.clearCounts();
  for(const finish of release) finish();
  await Promise.all([flight,concurrent]);
  assert.equal(off===POSTS?p():q(),null);
  assert.equal((off===POSTS?q():p()).lastSuccess,time);
}
handle=null;
values.clear();values.set(POSTS,"independent");values.set(EXTRA,"0");
values.set(POST_QUEUE,JSON.stringify({lastReply:"https://bad.example/PRIVATE",lastSuccess:"PRIVATE",pending:{posts:[post(9)]}}));
assert.doesNotMatch(reportText("PRIVATE","PRIVATE",time),/PRIVATE|bad\.example|https/);
box.clear();
assert(!p()&&!q());
values.clear();values.set(POSTS,"independent");
values.set(POST_QUEUE,"{");
add(5);assert.match(diag(),/帖子队列无法读取/);
await advance(next());
assert.equal(q().received,5);
box.post(post(11),build);
assert.equal(p().pending.posts.length,1);
values.set(QUEUE,"{");
await advance(next());
assert.equal(p().receivedPosts,1);
// The edge can name a delay, but is never allowed to inject arbitrary
// response text into local diagnostics.
for(const reason of ["deferHour","deferGap","SECRET_SERVER_STRING",null]){
  values.clear(); handle=null;add(5);await advance(next());
  time+=3*hour;add(51);
  handle=()=>Response.json({error:"defer",reason,details:"SECRET_SERVER_STRING"});
  await advance(next());
  assert.equal(q().pending.detections,51);
  assert.equal(next(),q().next);
  assert.doesNotMatch(diag()+JSON.stringify(q()),/SECRET_SERVER_STRING/);
  if(reason==="deferHour")assert.match(diag(),/入口小时额度已用完/);
  if(reason==="deferGap")assert.match(diag(),/两批间隔不足/);
}
// Only a bounded status is kept per lane, even on malformed replies.
for (const [respond,match] of [
  [()=>new Response("SECRET_SERVER_STRING",{status:503}),/HTTP 503/],
  [()=>new Response("SECRET_SERVER_STRING"),/回执解析失败/],
  [()=>{throw new DOMException("SECRET_SERVER_STRING","TimeoutError");},/请求超时/],
  [()=>Response.json({error:"conflict"}),/上次成功 暂无记录/]
]){
  values.clear();handle=respond;add(5);
  await advance(next()).catch(()=>{});
  assert.match(diag(),match);
  assert.doesNotMatch(diag()+JSON.stringify(q()),/SECRET_SERVER_STRING/);
  const snap=q();
  snap.transport={via:"PRIVATE",at:"PRIVATE",http:"PRIVATE",tries:"PRIVATE",failure:"PRIVATE",ms:"PRIVATE"};
  values.set(QUEUE,JSON.stringify(snap));
  assert.doesNotMatch(reportText("PRIVATE","PRIVATE",time,{backend:"PRIVATE",progress:"PRIVATE",biliGaps:"PRIVATE"},"PRIVATE"),/PRIVATE/);
}
console.log("PASS independent schedules, 10/50/150 triggers, capacity, consent, migration, lost ACK, restart, deletion, abort, concurrency and diagnostic allowlist");

// Unique activity uses a confirmed predecessor, never a previous attempt.
// A multi-date first batch, a repeat day, a dropped ACK and a long absence.
values.clear();sent.length=0;handle=null;time=Date.parse("2026-12-04T01:00Z");
add(2);time+=2*DAY;add(3);
await advance(time+11*minute);
assert.equal(sent[0].userGap,31);
assert.deepEqual(sent[0].daily.map(r=>r[2]),[1,1]);
const confirmed=q().lastActiveBJ;
assert.equal(confirmed,sent[0].daily.at(-1)[0]);
add(50);await advance(next());
assert(!("userGap" in sent.at(-1)));
assert.equal(q().lastActiveBJ,confirmed);
time+=2*DAY;add(5);
handle=async()=>{throw Error("dropped");};
await assert.rejects(advance(time),/dropped/);
const attempt=sent.at(-1);
assert.equal(attempt.userGap,2);
assert.equal(q().lastActiveBJ,confirmed);
handle=null;box=launch();
await advance(next());
assert.deepEqual(sent.at(-1),attempt);
assert.equal(q().lastActiveBJ,confirmed+2);
time+=47*DAY;add(5);await advance(time);
assert.equal(sent.at(-1).userGap,30);
box.clearCounts();assert.equal(q(),null);
add(5);handle=async()=>Response.json({error:"invalid"});
await advance(next());
const refused=sent.at(-1);assert.equal(refused.userGap,31);
handle=null;await advance(next());
assert.equal(sent.at(-1).id,refused.id);
assert(!("userGap" in sent.at(-1)));
assert.equal(q().lastActiveBJ,undefined);
assert.deepEqual(sent.at(-1).versions,refused.versions);
console.log("PASS first, multi-day, same-day, lost acknowledgement, cap, reset, downgrade");
