import { wholePost } from "./report_scope.js";
import { COUNT_TIME, POST_TIME, EVENT_DAYS, minuteDay, allowedSince, addDated, datedRows, validDated, restoreDated } from "./report_dates.js";
import { tick, validMinutes, freezeMinutes, restoreMinutes } from "./report_minutes.js";
import { attemptInfo } from "./report_attempt.js";
import { firefoxConsent } from "./firefox-consent.js";
import { POST_QUEUE, readPost, savePost, newPostQueue, migratePosts, postSender, postDeadline, withoutPosts, carried, leaveOld, addPost } from "./post_outbox.js";
export { POST_QUEUE };
import { MAX, postKey, validBuilds, validRecord } from "./post_record.js";
// The cloud queue owns a random rate-limit key. Clearing the queue removes it.
import { day } from "./activity.js";
import { HOUR, earlyDeadline, mergeDelay, observe, finishWindow, track, freezeTimings, countRequest, closeTimings, deferTimings } from "./pulse_study.js";
export const pilot = typeof __PULSE_PILOT__ !== "undefined" && __PULSE_PILOT__ === true;
export const gate = typeof __PULSE_GATE__ !== "undefined" && __PULSE_GATE__ || "";
export const EXTRA = pilot ? "pilot-early-v1" : "share-early-v1";
// Sharing is inactive in builds without an explicitly configured collector.
export const cloud = typeof __PULSE_URL__ !== "undefined" && __PULSE_URL__ || "";
const LOOPBACK = "http://127.0.0.1:8787/v1/counts";
export const endpoint = typeof __PULSE_TEST__ !== "undefined" && __PULSE_TEST__ ? LOOPBACK : cloud;
// Production store builds have a signed aggregate relay. Keep the older
// protocol for direct-only collectors, the isolated pilot and local tests.
export const independent = !!cloud && !!gate && !pilot;
const QUICK = typeof __PULSE_QUICK__ !== "undefined" && __PULSE_QUICK__ === true;
export const SHARE = pilot?"pilot-share-v1":cloud ? "share-cloud-v4" : "share-counts-v3";
export const QUEUE = pilot?"pilot-outbox-v1":cloud ? "outbox-cloud-v4" : "outbox-v3";
// Two tiers. The daily counts are on wherever a collector is configured, until the reader switches them off. Records
// of detected posts (src/post_record.js) are a separate choice that starts off and needs an explicit yes; they
// exist wherever the cloud collector does, and not in the loopback trial, which sends counts only.
export const POSTS = pilot?"pilot-posts-v1":"share-posts-v1";
// Set once the reader has seen the card that says the counts are on.
export const NOTICE = pilot?"pilot-notice-v1":"stats-notice-v2";
// The choice made for the comparison experiment of earlier builds is not a choice about post records: its keys
// are removed, and nothing is read from them.
const RETIRED = ["post-comparison-v1", "automatic-detail-v1"];
export const DAY = 86400000;
export const FIRST = QUICK ? 60000 : (independent ? 10 : 30) * 60000;
// The fewest detections a batch holds: five, the collector's own minimum (it answers "invalid" to fewer). The first
// batch is due FIRST after the first counted detection; with fewer than five by then it waits, and goes at the
// next check after the fifth is counted (offscreen.js sets the alarm when the count reaches five). Later batches the same.
export const MIN_DETECTIONS = 5;
// After a delivery the next batch is due a day plus bounded jitter, so that batches do not leave
// at the same hour every day. The regular lane takes one batch a day per installation: never sooner than a day and
// half a minute.
export const SPREAD = (independent ? 3 : 6) * HOUR;
const after = () => DAY + 30000 + Math.floor(Math.random() * (SPREAD - 30000));
// The longest the queue is ever asked to wait: a day and the random hours after a delivery.
const HORIZON = DAY + 6 * HOUR; // preserve legacy deadlines
// Wire limits are per request. Keep up to four unsent count aggregates
// (including pending), separately from the one immutable retry. At one
// regular send per 24–27 hours this normally drains within the 7-day calendar.
const MAX_PENDING = 4;
function pendingCounts(q) {
  const tail = Array.isArray(q?.overflow) ? q.overflow.slice(0, 15) : [];
  return [q?.pending,...tail].filter(Boolean);
}
export const LIMITS = { detections: 2000, chars: 20000000, each: 200000, activeDays: 31, posts: MAX.posts };
const KEYS = "activeDays,chars,detections,id,install,manual,schema,scores";
const KEYS_POSTS = "activeDays,builds,chars,detections,id,install,manual,posts,schema,scores";
// What the reader did with a post, as opposed to how it was shown when it was scored ("folded").
const DID = ["expanded", "clicked"];
// The refusals the collector gives. Anything else did not come from it.
const DEFERRALS=["deferOff","deferBusy","deferHour","deferDay","deferBudget","deferWindow","deferUsed","deferGap"];
const ANSWERS = ["limited", "quota", "invalid", "size", "busy", "unavailable"];
const stored = (key) => {
  try {
    const value = localStorage.getItem(key);
    return value === "1" ? true : value === "0" ? false : null;
  } catch { return false; }
};
// true or false once the reader has switched it, null before that.
export const choice = () => stored(SHARE);
// The counts are shared unless the reader said no. Nothing leaves sooner than FIRST after the first detection
// that was counted (see `add`), nor with fewer than MIN_DETECTIONS detections, and switching them off deletes what
// was waiting and the installation's random number.
export const sharing = () => !!endpoint && firefoxConsent.counts() && (pilot ? choice() === true : choice() !== false);
// Only the pilot has a separate opt-in. Keep an explicit refusal from an
// older release, including after the main switch is turned off and back on.
export const accelerated = () => sharing() && (pilot ? stored(EXTRA) === true : !!gate && stored(EXTRA) !== false);
export const statsPrivacyPath = (ua) => /\bEdg\//.test(ua) ? "privacy/edge/" : "privacy/";
export const PLATFORM_SHARE = "share-platforms-v1";
export const platformSharing = () => !!cloud && !pilot && sharing() && firefoxConsent.sites() && stored(PLATFORM_SHARE) !== false;
// One calendar per reporting installation. Personal history uses the reader's local zone.
// Only newly authorized segments extend the calendar. Never rebuild from local history.
const bjDay = time => Math.floor((time + 8 * HOUR) / DAY);
function combineDays(at, age, ...parts) {
  const rows = new Map();
  for (const part of parts) {
    if (!Array.isArray(part)) continue;
    for (const row of part) {
      if (!Array.isArray(row)) continue;
      const [d,n,first] = row;
      if (!validDay(d) || d < at-age || d > at || !Number.isSafeInteger(n) || n < 1 || n > LIMITS.detections ||
          (first !== 0 && first !== 1)) continue;
      const prev = rows.get(d);
      rows.set(d,[d,n+(prev?.[1]||0),Math.max(first,prev?.[2]||0)]);
    }
  }
  return [...rows.values()].sort((a,b)=>a[0]-b[0]);
}
function calendarFor(p, time) {
  const rows = combineDays(bjDay(time),p.eventDays===EVENT_DAYS?EVENT_DAYS:7,p.daily);
  if (rows.length && validDay(p.lastDay) && rows.reduce((sum,r)=>sum+r[1],0)<=p.detections &&
      rows.reduce((sum,r)=>sum+r[2],0)<=p.activeDays) return rows;
}
// Alternating counts and score sums. No per-post attributes or event times.
function validPairs(p, n) {
  return Array.isArray(p) && p.length === 8 &&
    p.every((x,i) => Number.isSafeInteger(x) && x >= 0 && (!(i%2) || x <= 100*p[i-1])) &&
    p[0]+p[2]+p[4]+p[6] <= n;
}
// Same dates, same batch, no new identifiers. Keep only marginal counts
// per Beijing day. Never split an old total in proportion to today's counts.
function addDayTotals(p,day,chars,scores,platforms,versions){
  if(!p.daily?.some(([d])=>d===day))return;
  const map=p.byDate??={};
  for(const key of Object.keys(map))if(!p.daily.some(([d])=>String(d)===key))delete map[key];
  const r=map[day]??={chars:0,scores:Array(101).fill(0),detections:0};
  if(versions?.length)mergeVersions(r,versions);
  if(platforms?.length){
    r.platforms??=Array(8).fill(0);
    platforms.forEach((v,i)=>r.platforms[i]+=v);
  }
  if(typeof scores==="number"){r.scores[scores]++;r.detections++;}
  else scores.forEach((v,i)=>{r.scores[i]+=v;r.detections+=v;});
  r.chars+=chars;
}
function dateRows(p,b){
  if(!p.byDate||b.daily.length<2)return;
  const rows=[];
  for(const [day,n] of b.daily){
    const r=p.byDate[day];
    if(r?.detections!==n)return;
    const v=(b.versions||[]).map(a=>r.versions?.find(x=>x.extensionVersion===a.extensionVersion&&x.modelVersion===a.modelVersion)?.count||0);
    rows.push([r.chars,r.scores,b.platforms?r.platforms||Array(8).fill(0):[],v]);
  }
  return rows;
}
function validDateRows(b){
  if(!Array.isArray(b.datedStats)||!b.daily||b.daily.length<2||b.daily.length!==b.datedStats.length)return false;
  const scores=b.scores.slice(),sites=b.platforms?.slice()||[],versions=(b.versions||[]).map(r=>r.count);
  const take=(left,a)=>Array.isArray(a)&&left.length===a.length&&a.every((n,i)=>Number.isSafeInteger(n)&&n>=0&&(left[i]-=n)>=0);
  let chars=b.chars;
  for(const [i,row] of b.datedStats.entries()){
    if(!Array.isArray(row)||row.length!==4)return false;
    const [c,s,p,v]=row,n=b.daily[i][1];
    if(!Number.isSafeInteger(c)||c<n||c>n*LIMITS.each||(chars-=c)<0||
       !take(scores,s)||s.reduce((n,x)=>n+x,0)!==n||
       !take(sites,p)||(p.length&&!validPairs(p,n))||!take(versions,v)||v.reduce((n,x)=>n+x,0)>n)return false;
  }
  return !chars&&![...scores,...sites,...versions].some(Boolean);
}
// An early attempt explicitly declined before ingestion rejoins pending counts.
function restoreDateRows(p,b){
  for(const [i,[day,n]] of (b.daily||[]).entries()){
    if(n===b.detections)addDayTotals(p,day,b.chars,b.scores,b.platforms,b.versions);
    else if(b.datedStats){
      const [chars,scores,sites,v]=b.datedStats[i];
      const versions=v.map((count,j)=>({...b.versions[j],count})).filter(r=>r.count);
      addDayTotals(p,day,chars,scores,sites,versions);
    }
  }
}

export function discardTiming(key){
  const name=key===POST_TIME?POST_QUEUE:QUEUE;
  const q=JSON.parse(localStorage.getItem(name));
  if(!q)return;
  for(const p of [q.batch,q.pending,...(q.overflow||[])])if(p){delete p.dated;delete p.minuteDays;}
  delete q.frozenDates;
  delete q.times;
  localStorage.setItem(name,JSON.stringify(q));
}
export function discardPlatforms() {
  try {
    const q = JSON.parse(localStorage.getItem(QUEUE));
    const parts = [...pendingCounts(q),q?.batch];
    if (!parts.some(part => part && Object.hasOwn(part,"platforms"))) return;
    for (const part of parts) {
      delete part?.platforms;
      for(const r of Object.values(part?.byDate||{}))delete r.platforms;
      for(const row of part?.datedStats||[])row[2]=[];
    }
    localStorage.setItem(QUEUE,JSON.stringify(q));
  } catch { localStorage.removeItem(QUEUE); }
}
// A legacy "yes" was contingent on usage. Only a new, explicit choice
// permits standalone transmission. Older releases fail closed on this value.
export function standalone() {
  try { return independent && localStorage.getItem(POSTS)==="independent"; }
  catch { return false; }
}
export const postsChoice = () => standalone() || stored(POSTS);
export const posting = () => !!cloud && firefoxConsent.posts() && (standalone() || (sharing() && stored(POSTS)===true));
export function nextWake(at=Date.now()) {
  let counts=null, posts=null;
  try { counts=dueAt(JSON.parse(localStorage.getItem(QUEUE)),at); } catch {}
  if (independent && posting()) try { posts=postDeadline(readPost()); } catch {}
  return counts==null ? posts : posts==null ? counts : Math.min(counts,posts);
}
function arm(q,time) {
  if (!q.confirmed || !q.earlyAvailable || !accelerated() || q.suppressed || q.batch || q.pending.detections<50) return false;
  if (!independent) {
    if (posting() || q.candidate) return false;
    q.candidate=time+mergeDelay();
  } else {
    const fast=q.pending.detections>=150;
    if (q.candidate && q.delayBand && (!fast || q.delayBand===150)) return false;
    q.delayBand=fast?150:50;
    const minutes=fast?1+Math.floor(Math.random()*3):5+Math.floor(Math.random()*6);
    q.candidate=Math.min(q.candidate||Infinity,time+minutes*60000);
  }
  return true;
}
// Two batches in a row were given up without one answer from the collector, each after five tries or more: its host
// cannot be reached from this network. Retries then come once a day, and the settings say so.
export const unreachable = (q) => q?.unreached >= 2;
// When the queue `q` wants the model host woken (offscreen.js sets the alarm for it, never sooner than half a
// minute from now), or null: only while the counts are on and a batch is waiting or MIN_DETECTIONS are pending. A
// first batch that was due with fewer is due at once when the count reaches MIN_DETECTIONS.
export function dueAt(q, at=Date.now()){
  if(!sharing() || !q?.batch && !(q?.pending?.detections>=MIN_DETECTIONS))return null;
  if(q.earlyAvailable===true && accelerated() && (independent || !posting()) && !q.pending?.posts?.length && q.pending?.detections>=50)
    return earlyDeadline(q,at)??q.next;
  return q.next;
}

// Turning post records off removes them from this computer, including from a batch that is waiting to be
// confirmed. That batch keeps its id: if the collector already has it, the stripped copy is answered with
// "conflict" and counts as delivered; if not, only its counts go in. Dropping the batch would lose the counts, and
// sending them under a new id could count them twice. `keys` (post keys) removes just those records, the same way;
// `texts` names records that have no usable key (a damaged queue) by their JSON.
export function discardPosts(keys = null, texts = null, keepSchedule = false) {
  for (const key of independent ? [POST_QUEUE,QUEUE] : [QUEUE]) try {
    const q = JSON.parse(localStorage.getItem(key));
    if (!q) continue;
    if (key===POST_QUEUE && !keepSchedule && !keys && !texts) { localStorage.removeItem(key); continue; }
    const before = JSON.stringify(q);
    const keyOf = (r) => { try { return postKey(r); } catch { return null; } };
    const drop = keys || texts ? (r) => !!keys?.includes(keyOf(r)) || !!texts?.includes(JSON.stringify(r)) : null;
    if(key===POST_QUEUE)delete q.frozenDates;
    withoutPosts(q.pending, drop); withoutPosts(q.batch, drop);
    if (!drop) { delete q.receivedPosts; delete q.receivedMore; }
    if (key===POST_QUEUE && q.batch && !q.batch.posts) {delete q.batch;delete q.attempt;}
    if (JSON.stringify(q) !== before) localStorage.setItem(key, JSON.stringify(q));
  } catch { localStorage.removeItem(key); }
}
// What the comparison experiment left behind: its consent, its reports in the queue and the collector's replies.
// A batch that carried reports keeps its id and goes as plain counts, for the reason given above.
export function forgetOld() {
  try {
    for (const key of RETIRED) localStorage.removeItem(key);
    const q = JSON.parse(localStorage.getItem(QUEUE));
    if (!q || !(q.comparisons || q.receivedDetails != null || q.pending?.samples || q.batch?.samples)) return;
    delete q.comparisons; delete q.receivedDetails; delete q.pending?.samples;
    if (q.batch?.samples) { delete q.batch.samples; if (q.batch.schema === 5) q.batch.schema = 4; }
    localStorage.setItem(QUEUE, JSON.stringify(q));
  } catch { try { localStorage.removeItem(QUEUE); } catch { /* storage unavailable */ } }
}
const empty = () => ({ detections: 0, manual: 0, chars: 0, activeDays: 0, scores: Array(101).fill(0) });
const validDay = n => Number.isSafeInteger(n) && n >= 0 && n <= 1000000;
const knownClient = v => ["chrome", "edge", "other", "firefox"].includes(v);
// Only numbered releases of the packaged detector. Never include a path,
// a checkpoint name, a browser version or a custom build identifier.
const extensionNumber = /^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/;
const modelNumber = /^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){1,2}$/;
function validVersions(rows, detections) {
  const seen = new Set();
  return Array.isArray(rows) && rows.length > 0 && rows.length <= 4 && rows.every(row => {
    if (!row || Object.keys(row).sort().join() !== "count,extensionVersion,modelVersion") return false;
    const {extensionVersion, modelVersion, count} = row;
    if (typeof extensionVersion !== "string" || !extensionNumber.test(extensionVersion) ||
        typeof modelVersion !== "string" || !modelNumber.test(modelVersion) ||
        !Number.isSafeInteger(count) || count < 1) return false;
    const key = extensionVersion + "/" + modelVersion;
    if (seen.has(key)) return false;
    seen.add(key);
    return (detections -= count) >= 0;
  });
}
function mergeVersions(pending, rows) {
  if (!validVersions(pending.versions, pending.detections)) pending.versions = [];
  for (const row of rows) {
    const match = pending.versions.find(r => r.extensionVersion === row.extensionVersion && r.modelVersion === row.modelVersion);
    if (match) match.count += row.count;
    else if (pending.versions.length < 4) pending.versions.push({...row});
    // Counts outside this bound stay in the total as unclassified.
  }
}

// Summarise only counts that are still eligible for attribution today.
// Diagnostic exports never include the queued payloads or receipt identifiers.
export function pendingSummary(q, at) {
  const parts = pendingCounts(q);
  let detections = 0, dated = 0, versioned = 0;
  for (const p of parts) {
    if (!Number.isSafeInteger(p.detections) || p.detections < 1 || p.detections > LIMITS.detections) continue;
    detections += p.detections;
    if (Array.isArray(p.daily) && p.daily.length <= 8) {
      for (const row of calendarFor(p,at) || []) dated += row[1];
    }
    if (validVersions(p.versions,p.detections)) {
      for (const row of p.versions) versioned += row.count;
    }
  }
  return {detections, dated, versioned, segments:parts.length};
}

export function outbox(url, send = fetch, now = Date.now, client, build) {
  const version = {extensionVersion: build?.extensionVersion,
    modelVersion: typeof build?.model === "string" ? /^zhihuman-AI-text-detect-([\d.]+)$/.exec(build.model)?.[1] : undefined, count: 1};
  const trackVersion = !pilot && validVersions([version], 1);
  const relay = pilot && url===cloud;
  const adaptive = relay || (!!gate && url===cloud);
  const canUseGate = () => adaptive && accelerated() && (independent || !posting());
  const google = relay || /^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/.test(url);
  const details=postSender(url, send, now, posting, ANSWERS);
  let controller, viaGate=false, mixed=false;
  const canSend = () => url && sharing();
  const save = q => {
    q.wholeOnly = true; // Storage marker only, never a new field on the wire.
    localStorage.setItem(QUEUE, JSON.stringify(q));
  };
  function read() {
    const old = JSON.parse(localStorage.getItem(QUEUE) || "null");
    if (!old || old.wholeOnly === true) return old;
    // A histogram has no per-check scope. Do not resend a frozen mixed ID,
    // reuse its pending day credits, or relabel unscoped counts as full.
    // Keep the installation and acknowledgement schedule across the upgrade.
    if (independent && posting() && old.pending?.posts?.length) migratePosts(now(), QUEUE);
    const q = { next: Math.max(old.regularAt || 0, old.next || now() + FIRST), pending: empty() };
    for (const key of ["install","confirmed","lastSuccess","earlyAvailable","suppressed"]) {
      if (Object.hasOwn(old,key)) q[key] = old[key];
    }
    // Only the frozen historical totals contain legacy credits. Later
    // unscoped receipts never entered the full-detection series. Preserve
    // a confirmed predecessor, not the old pending/attempted calendar.
    const cutoff = Date.parse("2026-12-31T14:30:34Z");
    if (independent && q.install && Number.isSafeInteger(q.lastSuccess) &&
        q.lastSuccess > 0 && q.lastSuccess <= Math.min(now(), cutoff) &&
        validDay(old.lastActiveBJ) && old.lastActiveBJ <= bjDay(q.lastSuccess)) {
      q.lastActiveBJ = old.lastActiveBJ;
      q.seenBJ = [old.lastActiveBJ];
      q.partialBJ = [];
    }
    save(q);
    return q;
  }
  // The times in the queue come from this computer's clock. If the clock was wrong when they were written and has
  // been put right since, they can lie months ahead: nothing would be sent, and a waiting batch would outlive the
  // collector's memory of it and be counted twice. Bring them back to what a correct clock could have written.
  function settle(q, time) {
    let moved = false;
    if (independent && !q.confirmed && !q.install && !q.batch && q.next > time + FIRST) {
      q.next = time + FIRST;
      moved = true;
    }
    if (q.next > time + HORIZON) { q.next = time + HORIZON; moved = true; }
    if (adaptive && q.regularAt > time + HORIZON) { q.regularAt=time+HORIZON; moved=true; }
    if (q.batch && !(q.frozen <= time)) { q.frozen = time; moved = true; }
    return moved;
  }
  function clear() {
    if (independent) { details.cancel(); localStorage.removeItem(POST_QUEUE); }
    clearCounts();
  }
  function clearCounts() {
    controller?.abort();
    localStorage.removeItem(QUEUE);
  }
  function add(chars, score, manual = false, source, completedAt = now()) {
    if (!canSend() || !Number.isSafeInteger(chars) || chars < 1 || !Number.isInteger(score) || score < 0 || score > 100) return;
    if (!Number.isSafeInteger(completedAt) || completedAt<0 || completedAt>now()+300000) return;
    const time = completedAt, today = day(new Date(time)), bj = bjDay(time);
    const q = read() ?? { next: time + FIRST, pending: empty() };
    // Keep the oldest segment in pending for the existing scheduler. Only
    // production counts can roll over; mixed legacy posts stay on the head.
    const segmented = independent && google;
    let a = segmented && q.overflow?.length ? q.overflow.at(-1) : q.pending;
    const calendar = google && !pilot;
    const extended = segmented && time>=allowedSince(COUNT_TIME);
    const age = extended ? EVENT_DAYS : 7;
    // Keep writes bounded to eight active dates per request. Offline
    // queues can span the 121-day calendar without a single huge batch.
    const maxPending = extended ? 16 : MAX_PENDING;
    // Recent dates survive normal and early deliveries. Old queues can only
    // establish their last dated observation, never its number of checks.
    const seen = calendar ? (Array.isArray(q.seenBJ) ? q.seenBJ : [q.batch?.lastDay,a.lastDay]).filter(d => validDay(d) && Math.abs(bj-d)<=age) : [];
    const fresh = calendar ? !seen.includes(bj) : q.last !== today;
    if (chars > LIMITS.each) return;
    const dated=extended;
    const separate=(dated && a.clock || extended && !a.eventDays) && a.detections>=MIN_DETECTIONS && (q.overflow?.length||0)<maxPending-1;
    const nextDate=extended && a.daily?.length>=8 && !a.daily.some(([d])=>d===bj);
    if (separate || nextDate || a.detections >= LIMITS.detections || a.chars + chars > LIMITS.chars ||
        (fresh && a.activeDays >= LIMITS.activeDays)) {
      if (!segmented || (q.overflow?.length || 0) >= maxPending-1) {
        if (!q.capped) { q.capped=true; save(q); }
        return;
      }
      a = empty();
      (q.overflow ??= []).push(a);
      delete q.capped; // a full single-segment queue from an earlier release
    }
    // Never promote existing samples. A short legacy segment finishes under
    // the old policy, even if the switch has since been enabled.
    if (extended && !a.detections) a.eventDays=EVENT_DAYS;
    if (manual) a.manual++;
    if (fresh) { q.last = today; a.activeDays++; }
    // Only a counted detection can date this batch. Do not infer a date for old queues
    // from the upload time (a retry can reach the server on another day).
    if (google) a.lastDay = Math.max(a.lastDay??0,bj);
    if (calendar) {
      if (independent && fresh && q.lastActiveBJ===undefined && !validDay(q.userFrom)) q.userFrom=bj;
      q.seenBJ = [...new Set([...seen,bj])];
      // A day started by a legacy queue or an abandoned batch cannot supply a
      // denominator. Leave those checks unattributed rather than dividing by zero.
      q.partialBJ = (Array.isArray(q.partialBJ) ? q.partialBJ : seen).filter(d=>d!==bj || !fresh).filter(d=>Math.abs(bj-d)<=age);
      if (!q.partialBJ.includes(bj)) a.daily = combineDays(a.lastDay,a.eventDays||7,a.daily,[[bj,1,Number(fresh)]]);
    }
    // Only the new observation is tagged. Do not backfill a pending batch from local history.
    let site;
    if (google && platformSharing() && source) {
      if (!validPairs(a.platforms,a.detections)) a.platforms=Array(8).fill(0);
      const i = source==="zhihu"?0:source==="bili"?2:source==="douban"?4:6;
      if(segmented){site=Array(8).fill(0);site[i]=1;site[i+1]=score;}
      a.platforms[i]++;
      a.platforms[i+1]+=score;
    }
    if(segmented&&calendar)addDayTotals(a,bj,chars,score,site,trackVersion?[version]:[]);
    if (dated) addDated(a,time);
    else if (segmented) tick(a,time);
    if (calendar && trackVersion) mergeVersions(a, [version]);
    a.detections++; a.chars += chars; a.scores[score]++;
    if(adaptive) arm(q,time);
    if(relay && q.confirmed){
      track(q,time);
      if(!q.batch && time>=q.next && q.studyWindow)finishWindow(q,time);
      if(time<q.next)observe(q,time);
      if(posting() && q.studyWindow)q.studyWindow.excluded=true;
    }
    save(q);
  }
  // One record per post per Beijing day in new batches. Keep the first observation. `build`
  // says which version, model and thresholds made the score; the batch lists each build once.
  function post(record, build, completedAt) {
    if (!url || !posting() || !wholePost(record) || !validBuilds([build]) || !validRecord(record, now()) || Object.hasOwn(record, "b")) return;
    const q = independent ? readPost() || newPostQueue(now()) : read();
    if (!q) return;
    const time = now();
    // The day is the completion day, never the time the page supplied
    // metadata. There is no linked minute in a post record.
    if (independent && google && Number.isSafeInteger(completedAt) && completedAt>=allowedSince(POST_TIME) && completedAt<=time) {
      record={...record,bj:1,day:minuteDay(completedAt)};
    }
    // A replacement score or a later click is not a second shared post.
    if (addPost(q, record, build, time) && independent && google) {
      const since=allowedSince(POST_TIME);
      if(since===Infinity)tick(q.pending,completedAt ?? time);
      else if(completedAt>=since)addDated(q.pending,completedAt);
    }
    if (independent) savePost(q); else save(q);
  }
  // The reader expanded or clicked a post whose record is waiting here.
  function act(key, did) {
    if (!url || !posting() || !DID.includes(did)) return;
    const q = independent ? readPost() : read(), record = q?.pending?.posts?.findLast((r) => postKey(r) === key);
    if (!record || record.act === did || (did === "clicked" && record.where !== "list")) return;
    record.act = did;
    if (independent) savePost(q); else save(q);
  }
  function revoke() {
    details.cancel();
    if(!independent || mixed) controller?.abort();
    discardPosts();
  }
  // What the collector accepts. Anything else in the queue was written by another version: start over.
  function wellFormed(batch, time) {
    if (Object.hasOwn(batch, "lastDay") && !validDay(batch.lastDay)) return false;
    if ("scope" in batch && (batch.scope !== "full" || batch.schema !== 4)) return false;
    if ("eventDays" in batch && (batch.eventDays!==EVENT_DAYS || batch.scope!=="full" || batch.schema!==4)) return false;
    const keys = Object.keys(batch).filter(k => k !== "eventDays" && k !== "scope" && k !== "datedStats" && k !== "minutes" && k !== "minuteDays" && k !== "lastDay" && k !== "platforms" && k !== "daily" && k !== "client" && k !== "userGap" && k !== "versions").sort().join();
    if (batch.schema === 4) return keys === KEYS;
    if (batch.schema !== 6 || keys !== KEYS_POSTS || !validBuilds(batch.builds) || !Array.isArray(batch.posts)) return false;
    const seen = new Set();
    return batch.posts.length >= 1 && batch.posts.length <= Math.min(batch.detections, LIMITS.posts) &&
      batch.posts.every((r) => wholePost(r) && validRecord(r, time, batch.builds.length) && !seen.has(postKey(r)) && !!seen.add(postKey(r)));
  }
  // `posts`: how many post records the collector says it stored of the body it confirmed (it may keep fewer than it
  // was sent: a list of posts not to record, a daily allowance), or the number sent when it gives none. null when it
  // answered "conflict": it holds this batch as it was sent earlier, with post records that were no longer on this
  // computer when the answer came, so no number is known and `receivedMore` says that it may hold more than this
  // computer does.
  function delivered(id, posts, early=false, available=false, attempt) {
    const latest = read();
    if (latest?.batch?.id !== id) return;
    latest.received = latest.batch.detections;
    if(relay){
      closeTimings(latest,now());
      latest.acks=(latest.acks||0)+1;
      if(early)latest.boosts=(latest.boosts||0)+1;
    }
    delete latest.receivedPosts; delete latest.receivedMore;
    if (independent) {
      latest.transport=attempt;
      if (posts!=null) {
        // Advance only after this exact frozen delivery was acknowledged.
        if (latest.batch.userGap && latest.batch.daily) {
          latest.lastActiveBJ=latest.batch.daily.filter(r=>r[2]).at(-1)[0];
          delete latest.userFrom;
        }
        latest.lastSuccess=now();
        latest.lastKind=early?"early":"regular";
        latest.lastConfirmedCount=latest.batch.detections;
      }
      latest.lastReply=posts==null?"conflict":"ok";
    }
    if (google && posting() && (!independent || latest.batch.schema===6)) { if (posts == null) latest.receivedMore = true; else latest.receivedPosts = posts; }
    delete latest.attempt; delete latest.heard; delete latest.unreached;
    delete latest.batch;
    if(adaptive && early && latest.regularAt){
      latest.extraUntil=latest.frozen+DAY+30000;
      latest.next=Math.max(latest.regularAt,latest.frozen+2*HOUR);
      latest.suppressed=true;
    }else{
      latest.confirmed = now();
      latest.next = latest.confirmed + after();
      if(adaptive){
        latest.earlyAvailable=available && (relay || canUseGate());
        delete latest.suppressed;
        delete latest.candidate;
        delete latest.studyWindow;
        arm(latest,now());
      }
    }
    delete latest.regularAt;
    save(latest);
  }
  function forgetDayCredits(q) {
    const lost=(q.batch?.daily||[]).filter(r=>r[2]).map(r=>r[0]);
    if (!lost.length) return;
    q.partialBJ=[...new Set([...(q.partialBJ||[]),...lost])];
    for (const part of pendingCounts(q)) {
      if (part.daily) part.daily=part.daily.filter(r=>!lost.includes(r[0]));
    }
  }
  async function flush() {
    if (firefoxConsent.active && !(await firefoxConsent.read())) return;
    forgetOld();
    if (!posting()) revokeIfNeeded();
    if (!independent) return flushCounts();
    // On low storage an older queue may not fit twice. Retain any unmoved
    // records locally until the next pass without delaying counts.
    if (posting()) try { migratePosts(now(), QUEUE); } catch { /* retry on wake */ }
    // Both retries are persisted before either network response. A failure
    // on one path cannot prevent the other from starting or acknowledging.
    const results=await Promise.allSettled([flushCounts(), details.flush(), details.flushTimes()]);
    for (const r of results) if (r.status==="rejected") throw r.reason;
  }
  function revokeIfNeeded(){
    if (independent) details.cancel();
    discardPosts();
  }
  async function flushCounts() {
    if (!canSend()) { clearCounts(); return; }
    if (controller) return;
    if (!platformSharing()) discardPlatforms();
    const q = read(), time = now();
    if (!q) return;
    let changed = settle(q, time);
    if (independent && arm(q,time)) changed=true;
    if (leaveOld(q.pending, time)) changed = true;
    // The retry window stays shorter than the receipt TTL (7/14 or 120/122 days).
    // A batch that the collector never answered was given up to the network, not to the collector. Two such batches
    // in a row and the collector is taken to be out of reach from here: see below. A batch that was
    // tried fewer than five times (a computer that was asleep most of the week) says nothing either way.
    if (q.batch && time - q.frozen > (q.batch.eventDays===EVENT_DAYS?EVENT_DAYS:7) * DAY) {
      if(relay)closeTimings(q,time,true);
      if (q.heard) delete q.unreached; else if (q.attempt >= 5) q.unreached = (q.unreached || 0) + 1;
      forgetDayCredits(q);
      delete q.batch; delete q.attempt; delete q.heard; delete q.regularAt; changed = true;
    }
    if (changed) save(q);
    if (time < (dueAt(q,time)??q.next)) return;
    if (!q.batch) {
      if(relay && time>=q.next && q.studyWindow){
        finishWindow(q,time);
        save(q);
      }
      if (q.pending.detections < MIN_DETECTIONS) return;
      if(relay)freezeTimings(q,q.earlyAvailable && accelerated() && !posting());
      if(adaptive && time<q.next)q.regularAt=q.next;
      delete q.candidate; delete q.delayBand;
      if (google) {
        q.install ??= crypto.randomUUID();
        const {detections,manual,activeDays,chars,scores}=q.pending;
        q.batch={schema:4,id:crypto.randomUUID(),install:q.install,detections,manual,activeDays,chars,scores};
        // Never relabel a retry, including a pre-upgrade batch with no client.
        if (independent) {
          q.batch.scope = "full";
          if(q.pending.eventDays===EVENT_DAYS)q.batch.eventDays=EVENT_DAYS;
          freezeMinutes(q.pending, q.batch, detections);
        }
        if (!pilot && validVersions(q.pending.versions, detections)) q.batch.versions = q.pending.versions;
        if (!pilot && knownClient(client)) q.batch.client = client;
        if (platformSharing() && validPairs(q.pending.platforms,detections)) q.batch.platforms=q.pending.platforms;
        if (validDay(q.pending.lastDay)) q.batch.lastDay = q.pending.lastDay;
        const daily = !pilot && calendarFor(q.pending,time);
        if (daily) {
          q.batch.daily = daily;
          if(independent&&daily.length>1)q.batch.datedStats=dateRows(q.pending,q.batch);
          if(independent && allowedSince(COUNT_TIME)!==Infinity){
            const rows=datedRows(q.pending,time,daily,1,q.batch.eventDays||7);
            if(validDated(rows,detections,daily,1,q.batch.eventDays||7)){
              q.batch.minuteDays=rows;
              delete q.batch.minutes;
            }
          }
          // Only first credits after upgrade. The remaining gaps follow from
          // sorted dates. 31 means first contribution, 30 means 30 or more.
          const first=daily.find(r=>r[2])?.[0];
          if (independent && validDay(first) && (validDay(q.lastActiveBJ) || (validDay(q.userFrom) && first>=q.userFrom))) {
            if (q.lastActiveBJ===undefined) q.batch.userGap=31;
            else if (validDay(q.lastActiveBJ) && first>q.lastActiveBJ)
              q.batch.userGap=Math.min(30,first-q.lastActiveBJ);
          }
        }
        delete q.capped;
        const posts = !independent && posting() ? carried(q.pending, time) : null;
        if (posts) Object.assign(q.batch, { schema: 6 }, posts);
      } else q.batch = { schema: 3, id: crypto.randomUUID(), ...q.pending };
      q.frozen = time;
      const {posts,builds} = q.pending;
      // Rotate exactly once when freezing, before the single atomic save.
      // Lost acknowledgements retry q.batch and never shift a second segment.
      q.pending = independent && q.overflow?.length ? q.overflow.shift() : empty();
      if (!q.overflow?.length) delete q.overflow;
      if (independent && posting() && Array.isArray(posts) && posts.length)
        Object.assign(q.pending, {posts,builds});
    }
    // Post records that no longer pass (a clock that was set back) are left behind; the counts still go.
    if (!google || !independent || q.batch.schema!==4 || !validMinutes(q.batch.minutes,q.batch.detections)) delete q.batch.minutes;
    if (!google || pilot || !validVersions(q.batch.versions, q.batch.detections)) delete q.batch.versions;
    if (!google || pilot || !knownClient(q.batch.client)) delete q.batch.client;
    if (!platformSharing() || !validPairs(q.batch.platforms,q.batch.detections)) delete q.batch.platforms;
    // Never forward unchecked storage fields. A valid frozen calendar keeps
    // the same identity on a retry, including a retry across midnight.
    if (q.batch.daily) {
      const rows=calendarFor(q.batch,q.frozen);
      if (rows) q.batch.daily=rows;
      else delete q.batch.daily;
    }
    if (!google || !independent || q.batch.schema!==4 || allowedSince(COUNT_TIME)===Infinity ||
        !q.batch.daily || q.batch.minutes || !validDated(q.batch.minuteDays,q.batch.detections,q.batch.daily,1,q.batch.eventDays||7)) delete q.batch.minuteDays;
    if (!independent || !google || q.batch.schema!==4 || !validDateRows(q.batch)) delete q.batch.datedStats;
    if (!independent || !Number.isInteger(q.batch.userGap) || q.batch.userGap<1 || q.batch.userGap>31 ||
        !q.batch.daily?.some(r=>r[2])) delete q.batch.userGap;
    if (google && q.batch.schema === 6 && !wellFormed(q.batch, time)) withoutPosts(q.batch);
    if (google && !wellFormed(q.batch, time)) {
      clearCounts();
      return;
    }
    // Until a reply says otherwise: try again after 2, 4, 8 … minutes, at most every six hours. Where the collector
    // has been out of reach for fourteen days (a network that blocks its host), once a day, until something answers.
    q.attempt=(q.attempt||0)+1;
    q.next = time + (unreachable(q) ? DAY : Math.min(6*3600000,60000*2**Math.min(q.attempt,9)));
    // Only pure totals with a recent detection date can use the new route.
    // Never expose posts or a previously frozen detailed batch to the relay.
    const signed = relay || (canUseGate() && q.batch.schema===4 && validDay(q.batch.lastDay));
    const early = signed && !!q.regularAt && time<q.regularAt;
    if(early){
      // If the ACK is lost, confirm the very same id via the regular lane
      // at the original deadline. Never route an uncertain batch elsewhere.
      q.next=q.regularAt;
    }
    if(relay){
      countRequest(q);
      q.requests=(q.requests||0)+1;
    }
    const via=early?"early":signed?"relay":"direct";
    if (independent) {
      q.lastReply="pending"; delete q.deferReason;
      q.transport=attemptInfo(time, via, q.attempt);
    }
    mixed=q.batch.schema===6;
    save(q);
    let response;
    viaGate=signed && !relay;
    controller = new AbortController();
    try {
      const r = response = await send(signed && !relay ? gate : url, { method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
        cache: "no-store", redirect: google && !signed ? "follow" : "error", headers: { "Content-Type": google ? "text/plain;charset=UTF-8" : "application/json" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(signed?15000:google?90000:10000)]), body: JSON.stringify(early?{...q.batch,early:true}:q.batch) });
      // A reply that is not a success (a proxy's 403, a server error) did not come from the collector: as if
      // nothing had answered.
      const reply = r.ok ? await r.json() : null;
      if (!canSend()) return;
      if (independent && reply?.id!==q.batch.id) {
        const saved=read();
        if (saved?.batch?.id===q.batch.id) {
          saved.transport=attemptInfo(time,via,q.attempt,now(),r.status);
          if (reply?.error==="defer" && DEFERRALS.includes(reply.reason)) saved.deferReason=reply.reason;
          else delete saved.deferReason;
          saved.lastReply=reply?.error==="defer"?"defer":ANSWERS.includes(reply?.error)?reply.error:
            r.status===429?"quota":r.status===503?"busy":r.status===400?"invalid":r.status===413?"size":"network";
          save(saved);
        }
      }
      // An older gateway rejects unknown fields before forwarding (400), or
      // the optional counters put a full batch over the body limit (413).
      // Keep the original id and schedule. A timeout never changes a retry.
      if ((q.batch.datedStats || q.batch.minuteDays || q.batch.minutes || q.batch.userGap || q.batch.versions) && ((signed && (r.status === 400 || r.status === 413)) ||
          reply?.error === "invalid" || reply?.error === "size")) {
        const saved = read();
        if (saved?.batch?.id === q.batch.id) {
          if (saved.batch.datedStats) delete saved.batch.datedStats;
          else if (saved.batch.minuteDays) delete saved.batch.minuteDays;
          else if (saved.batch.minutes) delete saved.batch.minutes;
          else if (saved.batch.userGap) delete saved.batch.userGap;
          else delete saved.batch.versions;
          if (r.ok) { saved.heard = true; delete saved.unreached; }
          save(saved);
        }
        return;
      }
      if (!reply || typeof reply !== "object") return;
      // The id back: the collector holds exactly the body that was just sent, whatever was removed here meanwhile.
      // It says how many of its post records it stored.
      const sent = q.batch.posts?.length || 0;
      if (reply.id === q.batch.id) return delivered(q.batch.id, Number.isInteger(reply.received) && reply.received >= 0 && reply.received <= sent ? reply.received : sent, reply.early===true, signed && reply.earlyAvailable===true,independent?attemptInfo(time,via,q.attempt,now(),r.status):undefined);
      if(early){
        const saved=read();
        if(saved?.batch?.id!==q.batch.id || reply.error!=="defer" || saved.attempt!==1)return;
        // Only an explicit refusal of the first attempt guarantees nothing was committed.
        const p=saved.pending,b=saved.batch;
        if(p.detections+b.detections>LIMITS.detections || p.chars+b.chars>LIMITS.chars || p.activeDays+b.activeDays>LIMITS.activeDays)return;
        if(p.detections && (p.eventDays!==b.eventDays || new Set([...(p.daily||[]),...(b.daily||[])].map(r=>r[0])).size>8))return;
        if(!p.detections){p.lastDay=b.lastDay;if(b.eventDays)p.eventDays=b.eventDays;}
        if (validVersions(b.versions, b.detections)) mergeVersions(p, b.versions);
        for(const k of ["detections","chars","manual","activeDays"])p[k]+=b[k];
        if (platformSharing() && b.platforms) {
          p.platforms ??= Array(8).fill(0);
          b.platforms.forEach((v,i)=>p.platforms[i]+=v);
        }
        restoreMinutes(p,b.minutes);
        if(allowedSince(COUNT_TIME)!==Infinity)restoreDated(p,b.minuteDays);
        if(b.daily) p.daily = combineDays(bjDay(now()),b.eventDays||7,b.daily,p.daily);
        restoreDateRows(p,b);
        b.scores.forEach((n,i)=>p.scores[i]+=n);
        if(relay)deferTimings(saved);
        saved.next=saved.regularAt;
        saved.suppressed=true;
        delete saved.attempt; delete saved.batch; delete saved.regularAt;
        save(saved);
        return;
      }
      // "conflict": the collector holds this id with other contents. That happens only when post records of a batch
      // it had already received were no longer on this computer when the batch was sent again. It is in.
      if (reply.error === "conflict") return delivered(q.batch.id, null, false, false, attemptInfo(time,via,q.attempt,now(),r.status));
      const saved=read();
      if (saved?.batch?.id!==q.batch.id || !ANSWERS.includes(reply.error)) return;
      // The collector answered, so it can be reached from here.
      saved.heard = true; delete saved.unreached;
      // "limited": this installation already sent a batch today. The collector says when by its own clock, which
      // need not agree with this one: never sooner than the backoff above, never later than a day and six hours from now.
      if (reply.error==="limited" && Number.isSafeInteger(reply.retryAt))
        saved.next=Math.min(now()+HORIZON,Math.max(saved.next,reply.retryAt+30000));
      if (reply.error==="quota") saved.next=Math.max(saved.next,now()+3600000);
      // Refused, and nothing of it was stored. If post records went with it ("size": they made it too large;
      // "invalid": a collector that does not take them), they are left behind and the counts go under the same id
      // at the next retry. Plain counts that are refused will never be accepted: do not keep sending them.
      if ((reply.error==="invalid" || reply.error==="size") && q.batch.client) delete saved.batch.client;
      else if ((reply.error==="invalid" || reply.error==="size") && q.batch.platforms) delete saved.batch.platforms;
      else if ((reply.error==="invalid" || reply.error==="size") && q.batch.schema===6) withoutPosts(saved.batch);
      else if ((reply.error==="invalid" || reply.error==="size") && q.batch.daily) {
        forgetDayCredits(saved);
        delete saved.batch.userGap;
        delete saved.batch.daily;
      }
      else if (reply.error==="invalid") {
        if(relay)closeTimings(saved,now(),true);
        delete saved.batch; delete saved.attempt; delete saved.heard; saved.next=now()+DAY;
      }
      save(saved);
    } catch (error) {
      if (independent && !controller.signal.aborted && canSend()) {
        const saved=read();
        if (saved?.batch?.id===q.batch.id) {
          saved.transport=attemptInfo(time,via,q.attempt,now(),response?.status,error);
          saved.lastReply="network"; save(saved);
        }
      }
      throw error;
    } finally { controller = null; mixed=false; }
  }
  function stopExtra(){
    if(viaGate && !canUseGate()) controller?.abort();
  }
  function revokePlatforms(){
    controller?.abort();
    discardPlatforms();
  }
  function stopTiming(key){
    if(key===COUNT_TIME)controller?.abort();
    else details.cancelTime();
    discardTiming(key);
  }
  return { stopTiming, add, flush, clear, clearCounts, post, act, revoke, stopExtra, revokePlatforms };
}
