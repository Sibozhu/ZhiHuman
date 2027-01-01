import { wholePost } from "./report_scope.js";
import { POST_TIME, EVENT_DAYS, allowedSince, datedRows, restoreDated, validDated } from "./report_dates.js";
import { validMinutes, freezeMinutes } from "./report_minutes.js";
import { attemptInfo } from "./report_attempt.js";
import { MAX, inWindow, observationKey, postKey, validBuilds, validRecord } from "./post_record.js";
const HOUR=3600000, DAY=24*HOUR, HORIZON=30*HOUR;
const LIMITS=MAX;
const DID=["expanded","clicked"];
export function withoutPosts(part, drop = null) {
  if (!part?.posts && !part?.builds) return;
  delete part.dated; delete part.clock; delete part.minutes;
  part.posts = drop && Array.isArray(part.posts) ? part.posts.filter((r) => !drop(r)) : [];
  if (part.posts.length) return;
  delete part.posts; delete part.builds;
  if (part.schema === 6) part.schema = 4;
}
const sameBuild = (a, b) => a.v === b.v && a.model === b.model && a.th.length === b.th.length && a.th.every((x, i) => x === b.th[i]);
// The builds that `posts` point at, in their order, and the records pointing at them anew.
function compact(builds, posts) {
  const used = builds.filter((_, i) => posts.some((r) => (r.b ?? 0) === i));
  return { builds: used, posts: posts.map(({ b = 0, ...r }) => { const at = used.indexOf(builds[b]); return at ? { ...r, b: at } : r; }) };
}
// The post records a batch takes along: those that still pass the check and are about a day the collector still
// keeps (a computer closed for weeks has older ones), one per post, never more than the detections it counts, with
// the builds they point at and no others.
export function carried(pending, time) {
  const builds = pending.builds ?? [], seen = new Set();
  if (!validBuilds(builds) || !Array.isArray(pending.posts)) return null;
  const posts = pending.posts.filter((r) => wholePost(r) && validRecord(r, time, builds.length) && inWindow(r, time) && !seen.has(observationKey(r)) && !!seen.add(observationKey(r)))
    .slice(0, Math.min(LIMITS.posts, pending.detections ?? LIMITS.posts));
  return posts.length ? compact(builds, posts) : null;
}
// Waiting records about a day the collector no longer keeps are left behind one by one, so that they neither take
// the places of new ones (a batch holds at most LIMITS.posts) nor stand in the panel as if they were to be sent.
export function leaveOld(pending, time) {
  if (!Array.isArray(pending?.posts) || pending.posts.every((r) => inWindow(r, time))) return false;
  delete pending.dated; delete pending.clock; // Do not keep times for discarded records.
  const kept = pending.posts.filter((r) => inWindow(r, time));
  if (kept.length && Array.isArray(pending.builds)) Object.assign(pending, compact(pending.builds, kept));
  else withoutPosts(pending);
  return true;
}
export function addPost(q, record, build, time) {
  leaveOld(q.pending, time);
  const p = q.pending, list = p.posts ??= [], builds = p.builds ??= [];
  const key = observationKey(record), at = list.findIndex((r) => observationKey(r) === key);
  // The first observation owns its score and its detached minute. Do not
  // replace only the score when the same post reappears that afternoon.
  if(record.bj===1 && at>=0)return false;
  if (at < 0 && list.length >= Math.min(LIMITS.posts, p.detections ?? LIMITS.posts)) return;
  let b = builds.findIndex((x) => sameBuild(x, build));
  if (b < 0) {
    if (builds.length >= MAX.builds) return;
    b = builds.push({ v: build.v, model: build.model, th: [...build.th] }) - 1;
  }
  const next = b ? { ...record, b } : { ...record };
  // What the reader did with the post stays when a later result saw nothing of the kind.
  if (!DID.includes(next.act) && DID.includes(list[at]?.act)) next.act = list[at].act;
  // Preserve the exposure paired with a list click when a detail-page result
  // replaces the score. A detail-only record cannot count as a list click.
  if (next.act === "clicked" && next.where !== "list") {
    if (list[at]?.where === "list") next.where = "list";
    else delete next.act;
  }
  if (at < 0) list.push(next); else list[at] = next;
  return at < 0;
}

// A separate durable queue is necessary even when both switches are on.
// No shared install key, aggregate counters, model version histogram or relay.
export const POST_QUEUE = "outbox-posts-v1";
const baseDeadline = q => q?.batch || q?.pending?.posts?.length ? q.next : null;
export function postDeadline(q){
  const posts=baseDeadline(q), at=q?.times?.next;
  return Number.isFinite(at) && allowedSince(POST_TIME)!==Infinity ? Math.min(posts??Infinity,at) : posts;
}
function later(time){return time+HOUR+Math.floor(Math.random()*4*HOUR);}
function creditTimes(q,time){
  const t=q.times??={};
  // The same save that clears the post batch credits a detached histogram.
  // No IDs, titles or installation keys travel on this route.
  if(q.batch.posts.every(r=>r.bj===1))t.eventDays=EVENT_DAYS;
  restoreDated(t,q.frozenDates);
  const days=datedRows(t,time,null,1,t.eventDays||7);
  delete t.dated;
  restoreDated(t,days);
  t.next=Math.max(t.next||0,t.after||0,later(time));
}
const postDelay = () => DAY + 30000 + Math.floor(Math.random()*(6*3600000-30000));
export function readPost() {
  try {
    const q = JSON.parse(localStorage.getItem(POST_QUEUE));
    if (q && q.pending && typeof q.pending==="object" && !Array.isArray(q.pending) &&
        (q.pending.posts==null || Array.isArray(q.pending.posts)) &&
        (q.pending.builds==null || Array.isArray(q.pending.builds)) && Number.isFinite(q.next)) {
      if (q.wholeOnly !== true) {
        // Old standalone clocks cannot be tied back to the retained posts.
        // Never edit an already-attempted mixed batch under the same ID.
        delete q.times;
        delete q.frozenDates;
        if (q.batch && !q.batch.posts?.every(wholePost)) {
          delete q.batch; delete q.attempt; delete q.frozen;
        }
        const kept = q.pending.posts?.filter(wholePost);
        q.pending = kept?.length && validBuilds(q.pending.builds) ? compact(q.pending.builds, kept) : {};
        savePost(q);
      }
      return q;
    }
  } catch { /* A corrupt post queue must not block aggregate delivery. */ }
  return null;
}
export const savePost = q => localStorage.setItem(POST_QUEUE, JSON.stringify({ ...q, wholeOnly:true }));
export const newPostQueue = time => ({pending:{},next:time+postDelay()});
const uuid = s => typeof s==="string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s);

function validPostBatch(b, time) {
  return b.schema === 7 && Object.keys(b).filter(k=>k!=="minutes").sort().join() === "builds,id,install,posts,schema" &&
    uuid(b.install) && uuid(b.id) && b.install!==b.id &&
    validBuilds(b.builds) && Array.isArray(b.posts) && b.posts.length>0 && b.posts.length<=MAX.posts &&
    b.posts.every(r=>wholePost(r)&&validRecord(r,time,b.builds.length));
}

// Already transmitted mixed batches keep their original receipt and direct
// route. Copy only unsent records. A restart between the two local writes
// repeats the merge by post key, never the transmission.
export function migratePosts(time, QUEUE) {
  const old = JSON.parse(localStorage.getItem(QUEUE));
  if (!old?.pending?.posts?.length) return;
  const target = readPost() || newPostQueue(time);
  const data = carried({posts:old.pending.posts,builds:old.pending.builds},time);
  if (data) {
    const seen = new Set((target.pending.posts || []).filter(Boolean).map(postKey));
    for (const {b = 0, ...record} of data.posts) {
      if (!seen.has(postKey(record))) {
        addPost(target, record, data.builds[b], time);
        if (!target.pending.posts?.some(r=>postKey(r)===postKey(record))) return;
      }
    }
    savePost(target);
  }
  withoutPosts(old.pending);
  localStorage.setItem(QUEUE, JSON.stringify(old));
}

export function postSender(url, send, now, posting, ANSWERS) {
  let controller,timeController;
  function cancelTime(){timeController?.abort();}
  function cancel() { controller?.abort();cancelTime(); }
  async function flushTimes(){
    if(!url||timeController||!posting()||allowedSince(POST_TIME)===Infinity)return;
    const q=readPost(), time=now(), t=q?.times;
    if(!t||!Number.isFinite(t.next)||t.next>time)return;
    if(t.batch && (!(t.frozen<=time&&time-t.frozen<=(t.batch.eventDays===EVENT_DAYS?EVENT_DAYS:7)*DAY)||
       t.batch.schema!==8||!uuid(t.batch.id)||t.batch.scope!=="full"||t.batch.eventDays!==undefined&&t.batch.eventDays!==EVENT_DAYS||Object.keys(t.batch).filter(k=>k!=="eventDays").sort().join()!=="id,minuteDays,schema,scope"||
       !validDated(t.batch.minuteDays,4000,null,5,t.batch.eventDays||7)))delete t.batch;
    // Avoid simultaneous sends, including after an offline browser wakes.
    if(q.batch||baseDeadline(q)!=null&&q.next<=time+60000){
      t.next=later(time);savePost(q);return;
    }
    if(!t.batch){
      const rows=datedRows(t,time,null,1,t.eventDays||7);
      delete t.dated;
      const ready=[];
      for(const row of rows){
        if(validDated([...ready,row],4000,null,5,t.eventDays||7))ready.push(row);
        else restoreDated(t,[row]);
      }
      if(!validDated(ready,4000,null,5,t.eventDays||7)){
        if(t.dated)t.next=time+DAY;else delete t.next;
        savePost(q);return;
      }
      t.batch={schema:8,scope:"full",id:crypto.randomUUID(),minuteDays:ready};
      if(t.eventDays===EVENT_DAYS)t.batch.eventDays=EVENT_DAYS;
      t.frozen=time;
    }
    const id=t.batch.id;
    t.after=t.next=time+DAY+Math.floor(Math.random()*HOUR);
    savePost(q);
    timeController=new AbortController();
    try{
      const r=await send(url,{method:"POST",credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",
        headers:{"Content-Type":"text/plain;charset=UTF-8"},body:JSON.stringify(t.batch),
        signal:AbortSignal.any([timeController.signal,AbortSignal.timeout(90000)])});
      const reply=r.ok?await r.json():null;
      const latest=readPost();
      if(!posting()||allowedSince(POST_TIME)===Infinity||latest?.times?.batch?.id!==id)return;
      if(reply?.id===id||["conflict","invalid","size"].includes(reply?.error)){
        delete latest.times.batch; delete latest.times.frozen;
        if(!latest.times.dated)delete latest.times.next;
        savePost(latest);
      }
    }catch{ /* Only this independent slot retries, with the same id. */ }
    finally{timeController=null;}
  }
  async function flush() {
    if (!url || !posting() || controller) return;
    const q = readPost(), time = now();
    if (!q) return;
    let changed = leaveOld(q.pending,time);
    if (q.batch?.minutes !== undefined && !validMinutes(q.batch.minutes,q.batch.posts?.length)) {
      delete q.batch.minutes;
      changed = true;
    }
    if (q.next>time+HORIZON) { q.next=time+HORIZON; changed=true; }
    if (q.batch && (!validPostBatch(q.batch,time) || !(q.frozen<=time && time-q.frozen<=(q.batch.posts.every(r=>r.bj===1)?EVENT_DAYS:7)*DAY))) {
      delete q.batch; delete q.frozenDates;
      delete q.attempt;
      q.lastReply="expired";
      changed=true;
    }
    if (changed) savePost(q);
    if (time<q.next || baseDeadline(q)==null) return;
    if (!q.batch) {
      const pending=q.pending, part = carried(pending,time);
      q.pending={};
      if (!part) { savePost(q); return; }
      if (!uuid(q.install)) q.install=crypto.randomUUID();
      q.batch={schema:7,id:crypto.randomUUID(),install:q.install,...part};
      // The collector caps the entire UTF-8 body at 700,000 bytes.
      const encoder=new TextEncoder();
      if (pending.posts?.length === part.posts.length) freezeMinutes(pending,q.batch,part.posts.length);
      // Optional timing must never displace a record or force a second batch.
      if (q.batch.minutes && encoder.encode(JSON.stringify(q.batch)).length>700000) delete q.batch.minutes;
      while (encoder.encode(JSON.stringify(q.batch)).length>700000) {
        const tail=q.batch.posts.splice(Math.floor(q.batch.posts.length*0.9));
        q.pending.posts=tail.concat(q.pending.posts || []);
      }
      if (q.pending.posts) {
        q.pending=compact(part.builds,q.pending.posts);
        Object.assign(q.batch,compact(part.builds,q.batch.posts));
      }
      if(allowedSince(POST_TIME)!==Infinity && !q.pending.posts && !q.batch.minutes &&
         pending.posts.length===part.posts.length){
        const days=datedRows(pending,time,null,1,part.posts.every(r=>r.bj===1)?EVENT_DAYS:7);
        const n=days.reduce((s,r)=>s+r[1].reduce((v,x)=>v+x[1],0),0);
        if(n===q.batch.posts.length)q.frozenDates=days;
      }
      q.frozen=time;
    }
    q.attempt=(q.attempt||0)+1;
    q.next=time+Math.min(6*HOUR,60000*2**Math.min(q.attempt,9));
    q.lastReply="pending";
    q.transport=attemptInfo(time,"direct",q.attempt);
    savePost(q);
    let response;
    controller=new AbortController();
    try {
      const r=response=await send(url,{method:"POST",credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",
        redirect:"follow",headers:{"Content-Type":"text/plain;charset=UTF-8"},
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(90000)]),body:JSON.stringify(q.batch)});
      const reply=r.ok?await r.json():null;
      if (!posting()) return;
      const latest=readPost();
      if (latest?.batch?.id!==q.batch.id) return;
      latest.transport=attemptInfo(time,"direct",q.attempt,now(),r.status);
      const ok=reply?.id===q.batch.id && Number.isInteger(reply.received) &&
        reply.received>=0 && reply.received<=q.batch.posts.length;
      if (ok || reply?.error==="conflict") {
        // A deletion may have changed the body after a lost ACK. Never
        // repackage the rest under another id and count a post twice.
        latest.next=now()+postDelay();
        latest.lastReply=ok?"ok":"conflict";
        if (ok) { latest.lastSuccess=now(); latest.receivedPosts=reply.received; }
        if(ok && latest.frozenDates && allowedSince(POST_TIME)!==Infinity &&
           reply.received===q.batch.posts.length && latest.batch.posts.length===q.batch.posts.length)
          creditTimes(latest,now());
        delete latest.frozenDates;
        delete latest.batch;
        delete latest.attempt;
      } else {
        latest.lastReply=ANSWERS.includes(reply?.error)?reply.error:"network";
        if (["size","invalid"].includes(latest.lastReply)) delete latest.batch.minutes;
        if (reply?.error==="limited" && Number.isSafeInteger(reply.retryAt))
          latest.next=Math.max(latest.next,Math.min(now()+HORIZON,reply.retryAt+30000));
        if (["quota","size","invalid"].includes(latest.lastReply))
          latest.next=Math.max(latest.next,now()+6*HOUR);
      }
      savePost(latest);
    } catch (error) {
      if (!controller.signal.aborted && posting()) {
        const latest=readPost();
        if (latest?.batch?.id===q.batch.id) {
          latest.transport=attemptInfo(time,"direct",q.attempt,now(),response?.status,error);
          latest.lastReply="network"; savePost(latest);
        }
      }
      throw error;
    } finally { controller=null; }
  }
  return {flush,flushTimes,cancel,cancelTime};
}
