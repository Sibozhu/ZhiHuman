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
    assert.deepEqual(Object.keys(b).filter(k=>k!=="minutes").sort(),["builds","id","install","posts","schema"]);
  } else if(b.schema===4) {
    assert.equal(url,gate);
    assert.equal(b.scope,"full");
    assert(!b.posts && !b.builds);
    assert.ok(b.detections>=5 && b.detections<=api.LIMITS.detections);
    assert.ok(b.chars<=api.LIMITS.chars && b.activeDays<=api.LIMITS.activeDays);
    assert.equal(b.scores.reduce((a,n)=>a+n),b.detections);
    for(const key of ["overflow","capped","transport"])assert(!Object.hasOwn(b,key));
  } else assert.equal(url,direct);
  if(handle)return handle(b,o);
  return Response.json(b.posts?{id:b.id,received:b.posts.length}:{id:b.id,early:b.early,earlyAvailable:true});
};
const launch=(client="chrome",extensionVersion=build.v)=>api.outbox(direct,send,()=>time,client,{extensionVersion,model:build.model});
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
// pending records does not duplicate them. A frozen mixed id is retired, never repacked.
values.clear();
values.set(POSTS,"1");
add(5);
const old=q();
delete old.wholeOnly;
delete old.pending.byDate;
delete old.pending.clock; // pre-1.9.0 legacy mixed batch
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
assert(!sent.some(b => b.id===frozen.id));
assert.equal(sent.at(-1).schema,7);
assert.deepEqual(sent.at(-1).posts.map(r=>r.id),["6"]);
assert.equal(q().pending.detections,0);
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
assert.ok(refused.minutes);
assert(!("minutes" in sent.at(-1)));
assert.equal(sent.at(-1).userGap,31);
assert.equal(q().lastActiveBJ,refused.daily.at(-1)[0]);
assert.deepEqual(sent.at(-1).versions,refused.versions);
console.log("PASS first, multi-day, same-day, lost acknowledgement, cap, reset, downgrade");

// Roll over a full aggregate locally, keeping the existing rate and retry limits.
const {LIMITS,PLATFORM_SHARE}=api;
const start=Date.parse("2026-12-20T15:00Z");
const reset=()=>{values.clear();time=start;sent.length=0;handle=null;box=launch();};
const accumulate=(n,score=32,source="bili",chars=230,manual=false)=>{
  for(let i=0;i<n;i++)box.add(chars,score,manual,source);
};
const flush=async(at=next())=>{assert.ok(at>=time);await advance(at);};
const beijing=t=>Math.floor((t+8*hour)/DAY);

// A full pending batch from the old build is still first. Counts continue
// in order across midnight and upgrades. No new request or earlier alarm.
reset();
accumulate(2000);
const first=next();
const legacy=q();legacy.capped=true;values.set(QUEUE,JSON.stringify(legacy));
box=launch("chrome","1.8.1");
accumulate(25,50,"zhihu",300,true);
assert.match(diag(),/待发 2025 次 · 待确认 0 次/);
assert.match(diag(),/可分日 2025 次 · 可分版本 2025 次/);
assert.ok(!q().capped);
assert.equal(next(),first);
assert.equal(sent.length,0);
await flush();
assert.equal(sent.length,1);
assert.equal(sent[0].detections,2000);
assert.equal(sent[0].versions[0].extensionVersion,"1.8.0");
assert.equal(sent[0].platforms[2],2000);
assert.equal(sent[0].userGap,31);
const nextRegular=next();
time+=hour;accumulate(30,10,"douban");
assert.equal(next(),first+2*hour);
await flush();
const second=sent[1];
assert.equal(second.early,true);
assert.equal(second.detections,55);
assert.equal(second.chars,25*300+30*230);
assert.equal(second.manual,25);
assert.deepEqual(second.versions,[{extensionVersion:"1.8.1",modelVersion:"0.9",count:55}]);
assert.deepEqual(second.platforms,[25,1250,0,0,30,300,0,0]);
assert.deepEqual(second.daily,[[beijing(start),25,0],[beijing(time),30,1]]);
assert.deepEqual(second.datedStats.map(([c,s,p,v])=>[c,s[10],s[50],p,v]),[
  [7500,0,25,[25,1250,0,0,0,0,0,0],[25]],
  [6900,30,0,[0,0,0,0,30,300,0,0],[30]]
]);
assert.equal(second.activeDays,1);
assert.equal(second.userGap,1);
assert.notEqual(second.id,sent[0].id);
assert.equal(second.install,sent[0].install);
assert.equal(next(),null);
accumulate(100);
assert.equal(next(),nextRegular);

// A response lost across restart, with fresh detections arriving during
// delivery. Acknowledging the frozen prefix never consumes the suffix.
reset();box=launch("edge");accumulate(4050);
handle=()=>{accumulate(8);throw Error("offline");};
await assert.rejects(flush(),/offline/);
assert.match(diag(),/待发 2058 次 · 待确认 2000 次/);
assert.match(diag(),/分 2 批/);
box=launch("edge");handle=null;
await flush();
assert.deepEqual(sent[1],sent[0]);
assert.equal(next(),time+2*hour);
await flush();
assert.equal(sent[2].early,true);
assert.equal(sent[2].activeDays,0);
assert.equal(sent[2].daily[0][2],0);
assert.equal(next(),q().next);
await flush();
assert.deepEqual(sent.slice(1).map(r=>r.detections),[2000,2000,58]);
assert.equal(new Set(sent.map(r=>r.id)).size,3);
assert.equal(sent.filter(r=>r.early).length,1);
assert.equal(next(),null);

// A deferred early request cannot be merged into an overflowing successor.
// It waits under the same id. Never send two requests during one wake.
reset();accumulate(5);await flush();const deadline=q().next;
accumulate(2051);
handle=()=>Response.json({error:"defer",reason:"deferBudget"});
await flush();
assert.equal(sent.length,2);
assert.equal(next(),deadline);
assert.equal(q().pending.detections,51);
handle=null;await flush();
assert.equal(sent[2].id,sent[1].id);
assert.equal(sent[2].early,undefined);
await flush();
assert.deepEqual(sent.slice(2).map(b=>b.detections),[2000,51]);
assert.equal(next(),null);

// Other wire ceilings and the five-detection minimum still apply.
reset();box=launch("firefox");accumulate(104,97,"other",LIMITS.each);
await flush();
assert.equal(sent[0].chars,LIMITS.chars);
assert.equal(sent[0].client,"firefox");
assert.equal(q().pending.detections,4);
assert.equal(next(),null);
accumulate(1);await flush();
assert.equal(sent[1].detections,5);
reset();
for(let i=0;i<36;i++){accumulate(1);time+=DAY;}
assert.match(diag(),/可分日 7 次 · 可分版本 36 次/);
await flush(time);
assert.equal(sent[0].activeDays,31);
assert.ok((sent[0].daily||[]).every(([d])=>d>=beijing(time)-7));
await flush();
assert.equal(sent[1].activeDays,5);
assert.equal(next(),null);

// Do not send abandoned days with no first credit. The offline seven-day
// timeout and the consent switches apply to every pending segment.
reset();accumulate(4050);
handle=()=>{throw Error("lost");};
await assert.rejects(flush(),/lost/);
handle=null;
await flush(time+7*DAY+1);
assert.equal(sent.at(-1).daily,undefined);
assert.equal(q().pending.daily?.length||0,0);
reset();accumulate(6100);
values.set(PLATFORM_SHARE,"0");box.revokePlatforms();
assert.doesNotMatch(values.get(QUEUE),/"platforms"/);
values.set(PLATFORM_SHARE,"1");
accumulate(8,67,"zhihu");
for(let i=0;i<4;i++)await flush();
assert.ok(sent.slice(0,-1).every(b=>!b.platforms));
assert.equal(sent.at(-1).platforms[0],8);
assert.equal(next(),null);
reset();accumulate(8001);
assert.ok(q().capped);
assert.match(diag(),/待发 8000 次/);
assert.ok(values.get(QUEUE).length<12000);
await flush();accumulate(12);
assert.ok(!q().capped);
assert.match(diag(),/待发 6012 次/);
values.set(SHARE,"0");await box.flush();
assert.equal(q(),null);assert.equal(next(),null);
assert.equal(sent.length,1);
console.log("PASS overflow: capacity, FIFO, retry, expiry, versions, calendar, early/regular budget, consent and diagnostics");

// No dates, site or event order in a breakdown. Post replacements and
// click events don't count as new records. Neither clock needs the other.
values.clear();
time=Date.parse("2026-12-30T15:59:41Z");
box=launch("firefox","1.9.0");
values.set(POSTS,"independent");
handle=null;
add(3); box.post(post(100),build);
time+=30000;
box.post(post(101),build,time-30000); // metadata arrived after midnight
add(3); box.post(post(101),build);
for (let i=102;i<105;i++) box.post(post(i),build);
assert.deepEqual(q().pending.clock,{"0":3,"1439":3});
assert.deepEqual(p().pending.clock,{"0":3,"1439":2});
await advance(q().next);
assert.deepEqual(sent.at(-1).minutes,[[0,3],[1439,3]]);
const stamp=p().next;
values.set(SHARE,"0");
handle=async()=>{throw Error("offline")};
await assert.rejects(advance(stamp),/offline/);
const original=sent.at(-1);
assert.equal(original.schema,7);
assert.deepEqual(original.minutes,[[0,3],[1439,2]]);
assert.ok(original.posts.every(r=>!("minutes" in r || "clock" in r)));
handle=null;
await advance(p().next);
assert.deepEqual(sent.at(-1),original);
assert(!q() && !p().batch);
box.post(post(106),build);await advance(p().next);
assert(!Object.hasOwn(sent.at(-1),"minutes"));
box.clear();
assert(!q()&&!p());
console.log("PASS separate minute counts, Beijing midnight, duplicate posts, small batches and retries");
const {COUNT_TIME,POST_TIME,minuteDay,datedRows,validDated}=await import("../src/report_dates.js");
for (const partial of [false,true]) {
  values.clear(); sent.length=0; handle=null;
  time=Date.parse("2026-12-31T15:59:41Z");
  const day=minuteDay(time);
  box=launch("firefox","1.10.0");
  values.set(POSTS,"independent");
  for(const key of [COUNT_TIME,POST_TIME])values.set(key,String(time-1));
  add(3);
  time+=30_000; add(2);
  for(let i=0;i<5;i++)box.post(post(i+42),build,time-30000);
  box.post(post(42),build,time);
  await advance(q().next);
  const paired=sent.at(-1);
  assert.deepEqual(paired.minuteDays,[[day,[[1439,3]]],[day+1,[[0,2]]]]);
  assert.equal(paired.minutes,undefined);
  assert(!validDated(paired.minuteDays,5,[[day,2],[day+1,3]]));
  assert.deepEqual(datedRows({dated:{[day*1440]:10}},time+7*DAY),[]);
  if(partial)handle=b=>Response.json({id:b.id,received:4});
  await advance(p().next);
  const detail=sent.at(-1);
  assert.equal(detail.schema,7);
  assert(!("minuteDays" in detail || "minutes" in detail));
  if(partial){assert.equal(p().times,undefined);continue;}
  assert(p().times.next>=time+hour);
  handle=()=>{throw Error("network");};
  await advance(p().times.next);
  const detached=sent.at(-1);
  assert.equal(detached.schema,8);
  assert.deepEqual(detached.minuteDays,[[day,[[1439,5]]]]);
  assert.notEqual(detached.id,detail.id);
  assert.deepEqual(Object.keys(detached).sort(),["eventDays","id","minuteDays","schema","scope"]);
  assert(p().times.next>=time+DAY);
  handle=null;
  await advance(p().times.next);
  assert.deepEqual(sent.at(-1),detached);
  assert(!p().times.batch);
  add(6);assert(q().pending.dated);
  api.discardTiming(COUNT_TIME);assert(!q().pending.dated);
  assert.equal(q().pending.detections,6);
}
console.log("PASS cross-year clocks, separate receipts, truncation, no duplicated minutes, withdrawal");

{
// Old aggregate queues have no scope, including their overflow and retry.
// Confirmed schedules and IDs survive. Keep only provable whole pending posts.
values.clear(); sent.length=0;
values.set(POSTS,"independent");
const install=crypto.randomUUID(), nextDue=time+hour;
const pending={detections:50,chars:9999,scores:[50]};
values.set(QUEUE,JSON.stringify({pending,overflow:[pending],install,next:nextDue,confirmed:time,
  batch:{...pending,id:crypto.randomUUID(),install,schema:4},frozen:time,earlyAvailable:true}));
const partial={...post(11),scope:"head",s:99};
values.set(POST_QUEUE,JSON.stringify({pending:{posts:[partial,post(12)],builds:[build],clock:[[0,2]]},
  batch:{posts:[partial,post(14)],builds:[build],id:crypto.randomUUID(),install,schema:7},
  next:nextDue,frozen:time,times:{next:nextDue,dated:{}}}));
box=launch();
box.post({...post(12),scope:"excerpt",s:100},build);
box.post({...post(13),x:{truncated:true}},build);
add(5);
assert.deepEqual([q().pending.detections,q().overflow,q().batch,q().next,q().install],[5,undefined,undefined,nextDue,install]);
await advance(nextDue);
const clean=sent.find(b=>b.schema===4), shared=sent.find(b=>b.schema===7);
assert.deepEqual([sent.length,clean.scope,clean.detections,clean.scores[33],clean.chars],[2,"full",5,5,1650]);
assert.deepEqual(shared.posts.map(r=>[r.id,r.s]),[["12",30]]);
assert(!shared.minutes && !p().times && api.standalone());
console.log("PASS mixed retry, overflow, clocks and partial replacements do not leak across upgrade");
}

// The migration discards unscoped counts, but a day already acknowledged
// in the frozen history is still a valid predecessor for this installation.
{
  const snapshot=Date.parse("2026-12-31T14:30:34Z");
  const now=Date.parse("2027-01-01T02:00:00Z");
  for(const [success,last,expected] of [
    [snapshot-1,beijing(snapshot),1],
    [snapshot-2*DAY,beijing(snapshot)-2,3],
    [snapshot+1,beijing(snapshot),31], // legacy traffic outside restored history
    [undefined,beijing(snapshot),31],
    [snapshot-1,beijing(now),31], // impossible predecessor
    [snapshot-1,undefined,31],
  ]){
    time=now;values.clear();sent.length=0;handle=null;
    const install=crypto.randomUUID();
    values.set(QUEUE,JSON.stringify({install,next:now+hour,confirmed:success,lastSuccess:success,
      lastActiveBJ:last,seenBJ:[beijing(now)],pending:{detections:19,scores:[19],chars:12000},
      overflow:[{detections:50}],batch:{schema:4,id:crypto.randomUUID(),install}}));
    box=launch();
    add(5);
    box=launch();
    await advance(now+hour);
    assert.equal(sent.length,1);
    const receipt=sent[0];
    assert.equal(receipt.install,install);
    assert.equal(receipt.userGap,expected);
    assert.deepEqual(receipt.daily,[[beijing(now),5,1]]);
    assert.equal(receipt.scores[33],5);
    assert.equal(receipt.detections,5);
    assert(!("lastActiveBJ" in receipt));
    assert.equal(q().lastActiveBJ,beijing(now));
  }
  // A same-day upgrade can add full checks, but not another daily user.
  time=snapshot+minute;values.clear();sent.length=0;
  values.set(QUEUE,JSON.stringify({install:crypto.randomUUID(),next:time+minute,
    lastSuccess:snapshot-1,lastActiveBJ:beijing(snapshot),confirmed:snapshot-1}));
  box=launch();
  add(5);
  await advance(time+minute);
  assert.deepEqual(sent[0].daily,[[beijing(snapshot),5,0]]);
  assert.equal(sent[0].activeDays,0);
  assert.equal(sent[0].userGap,undefined);
  assert.equal(q().lastActiveBJ,beijing(snapshot));
  console.log("PASS confirmed pre-upgrade day, cold restart, invalid or unconfirmed history and discarded partial scores");
}

// Delaying all sends by a hundred days must never turn yesterday into today.
// Metadata arrived after midnight. Keep both observations of the same post.
{
 // Upgrade from existing dated permission, no additional setting.
 values.clear();sent.length=0;handle=null;
 time=Date.parse("2026-12-31T15:59:41Z");
 const start=time, day=minuteDay(start);
 box=launch("chrome","1.13.0");
 values.set(POSTS,"independent");
 for(const k of [COUNT_TIME,POST_TIME]){
   values.set(k,String(time-1));
 }
 add(5);time+=30000;add(5);
 for(let i=0;i<5;i++) {
   box.post(post(61+i),build,start);
   box.post({...post(61+i),s:99},build,time);
   box.post({...post(61+i),s:40},build,time);
 }
 assert.equal(p().pending.posts.length,10);
 await advance(time+100*DAY);
 const batch=sent.find(b=>b.schema===4);
 assert.equal(batch.eventDays,120);
 assert.deepEqual(batch.daily,[[day,5,1],[day+1,5,1]]);
 assert.deepEqual(batch.minuteDays,[[day,[[1439,5]]],[day+1,[[0,5]]]]);
 assert.equal(batch.datedStats.length,2);
 if(!sent.some(b=>b.schema===7))await advance(Math.max(time,p().next));
 const posts=sent.find(b=>b.schema===7);
 assert.equal(posts.posts.length,10);
 assert.deepEqual(posts.posts.filter(r=>r.id==="61").map(r=>[r.bj,r.day,r.s]),[[1,day,30],[1,day+1,99]]);
 assert(!posts.minuteDays);
 await advance(p().times.next);
 assert.equal(sent.at(-1).schema,8);
 assert.deepEqual(sent.at(-1).minuteDays,batch.minuteDays);
 assert.equal(sent.at(-1).eventDays,120);
}
console.log("PASS late metadata, midnight, same post on two dates, detached clocks and 100-day delivery");

{
  values.clear();sent.length=0;handle=null;
  time=Date.parse("2026-12-15T03:40Z");
  const first=minuteDay(time);
  box=launch("chrome","1.13.0");
  values.set(COUNT_TIME,String(time-1));
  for(let i=0;i<10;i++){add(5);time+=DAY;}
  assert.equal(q().overflow.length,1);
  await advance(time+90*DAY);
  await advance(q().next);
  const batches=sent.filter(b=>b.schema===4);
  assert.deepEqual(batches.map(b=>b.daily.length),[8,2]);
  assert.deepEqual(batches.flatMap(b=>b.daily),Array.from({length:10},(_,i)=>[first+i,5,1]));
  assert.deepEqual(batches.map(b=>b.userGap),[31,1]);
  const slot={dated:{[first*1440]:5}};
  assert.equal(datedRows(slot,time+19*DAY,null,1,120).length,1);
  assert.deepEqual(datedRows(slot,time+21*DAY,null,1,120),[]);
}
