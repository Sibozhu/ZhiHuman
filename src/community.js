import { firefoxConsent } from "./firefox-consent.js";
import { MAX, inWindow, postKey, validBuilds, validRecord } from "./post_record.js";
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
// The first batch is due half an hour after the first counted detection (test builds: a minute), later ones a day apart.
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
export const FIRST = QUICK ? 60000 : 30 * 60000;
// The fewest detections a batch holds: five, the collector's own minimum (it answers "invalid" to fewer). The first
// batch is due half an hour after the first counted detection; with fewer than five by then it waits, and goes at the
// next check after the fifth is counted (offscreen.js sets the alarm when the count reaches five). Later batches the same.
export const MIN_DETECTIONS = 5;
// After a delivery the next batch is due a day and a random part of six hours later, so that batches do not leave
// at the same hour every day. The regular lane takes one batch a day per installation: never sooner than a day and
// half a minute.
export const SPREAD = 6 * 3600000;
const after = () => DAY + 30000 + Math.floor(Math.random() * (SPREAD - 30000));
// The longest the queue is ever asked to wait: a day and the random hours after a delivery.
const HORIZON = DAY + SPREAD;
// The collector refuses a batch above these, so counting stops here until the batch has left.
export const LIMITS = { detections: 2000, chars: 20000000, each: 200000, activeDays: 31, posts: MAX.posts };
const KEYS = "activeDays,chars,detections,id,install,manual,schema,scores";
const KEYS_POSTS = "activeDays,builds,chars,detections,id,install,manual,posts,schema,scores";
// What the reader did with a post, as opposed to how it was shown when it was scored ("folded").
const DID = ["expanded", "clicked"];
// The refusals the collector gives. Anything else did not come from it.
const ANSWERS = ["limited", "quota", "invalid", "size", "busy", "unavailable"];
const stored = (key) => {
  try {
    const value = localStorage.getItem(key);
    return value === "1" ? true : value === "0" ? false : null;
  } catch { return false; }
};
// true or false once the reader has switched it, null before that.
export const choice = () => stored(SHARE);
// The counts are shared unless the reader said no. Nothing leaves sooner than half an hour after the first detection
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
// Only share totals for today and the preceding seven Beijing dates. Older counts remain
// in the batch total. Never reconstruct an old queue from the personal activity store.
const bjDay = time => Math.floor((time + 8 * HOUR) / DAY);
function combineDays(at, ...parts) {
  const rows = new Map();
  for (const part of parts) {
    if (!Array.isArray(part)) continue;
    for (const row of part) {
      if (!Array.isArray(row)) continue;
      const [d,n,first] = row;
      if (!validDay(d) || d < at-7 || d > at || !Number.isSafeInteger(n) || n < 1 || n > LIMITS.detections ||
          (first !== 0 && first !== 1)) continue;
      const prev = rows.get(d);
      rows.set(d,[d,n+(prev?.[1]||0),Math.max(first,prev?.[2]||0)]);
    }
  }
  return [...rows.values()].sort((a,b)=>a[0]-b[0]);
}
function calendarFor(p, time) {
  const rows = combineDays(bjDay(time),p.daily);
  if (rows.length && validDay(p.lastDay) && rows.reduce((sum,r)=>sum+r[1],0)<=p.detections &&
      rows.reduce((sum,r)=>sum+r[2],0)<=p.activeDays) return rows;
}
// Alternating counts and score sums. No per-post attributes or event times.
function validPairs(p, n) {
  return Array.isArray(p) && p.length === 8 &&
    p.every((x,i) => Number.isSafeInteger(x) && x >= 0 && (!(i%2) || x <= 100*p[i-1])) &&
    p[0]+p[2]+p[4]+p[6] <= n;
}
export function discardPlatforms() {
  try {
    const q = JSON.parse(localStorage.getItem(QUEUE));
    if (!q || ![q.pending,q.batch].some(part => part && Object.hasOwn(part,"platforms"))) return;
    delete q.pending?.platforms;
    delete q.batch?.platforms;
    localStorage.setItem(QUEUE,JSON.stringify(q));
  } catch { localStorage.removeItem(QUEUE); }
}
export const postsChoice = () => stored(POSTS);
export const posting = () => !!cloud && sharing() && firefoxConsent.posts() && postsChoice() === true;
// Two batches in a row were given up without one answer from the collector, each after five tries or more: its host
// cannot be reached from this network. Retries then come once a day, and the settings say so.
export const unreachable = (q) => q?.unreached >= 2;
// When the queue `q` wants the model host woken (offscreen.js sets the alarm for it, never sooner than half a
// minute from now), or null: only while the counts are on and a batch is waiting or MIN_DETECTIONS are pending. A
// first batch that was due with fewer is due at once when the count reaches MIN_DETECTIONS.
export function dueAt(q, at=Date.now()){
  if(!sharing() || !q?.batch && !(q?.pending?.detections>=MIN_DETECTIONS))return null;
  if(q.earlyAvailable===true && accelerated() && !posting() && !q.pending?.posts?.length && q.pending?.detections>=50)
    return earlyDeadline(q,at)??q.next;
  return q.next;
}

// Post records without their builds are nothing: a part that loses its last record loses both, and a batch is
// then the plain counts again.
function withoutPosts(part, drop = null) {
  if (!part?.posts && !part?.builds) return;
  part.posts = drop && Array.isArray(part.posts) ? part.posts.filter((r) => !drop(r)) : [];
  if (part.posts.length) return;
  delete part.posts; delete part.builds;
  if (part.schema === 6) part.schema = 4;
}
// Turning post records off removes them from this computer, including from a batch that is waiting to be
// confirmed. That batch keeps its id: if the collector already has it, the stripped copy is answered with
// "conflict" and counts as delivered; if not, only its counts go in. Dropping the batch would lose the counts, and
// sending them under a new id could count them twice. `keys` (post keys) removes just those records, the same way;
// `texts` names records that have no usable key (a damaged queue) by their JSON.
export function discardPosts(keys = null, texts = null) {
  try {
    const q = JSON.parse(localStorage.getItem(QUEUE));
    if (!q) return;
    const before = JSON.stringify(q);
    const keyOf = (r) => { try { return postKey(r); } catch { return null; } };
    const drop = keys || texts ? (r) => !!keys?.includes(keyOf(r)) || !!texts?.includes(JSON.stringify(r)) : null;
    withoutPosts(q.pending, drop); withoutPosts(q.batch, drop);
    if (!drop) { delete q.receivedPosts; delete q.receivedMore; }
    if (JSON.stringify(q) !== before) localStorage.setItem(QUEUE, JSON.stringify(q));
  } catch { localStorage.removeItem(QUEUE); }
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
const sameBuild = (a, b) => a.v === b.v && a.model === b.model && a.th.length === b.th.length && a.th.every((x, i) => x === b.th[i]);
// The builds that `posts` point at, in their order, and the records pointing at them anew.
function compact(builds, posts) {
  const used = builds.filter((_, i) => posts.some((r) => (r.b ?? 0) === i));
  return { builds: used, posts: posts.map(({ b = 0, ...r }) => { const at = used.indexOf(builds[b]); return at ? { ...r, b: at } : r; }) };
}
// The post records a batch takes along: those that still pass the check and are about a day the collector still
// keeps (a computer closed for weeks has older ones), one per post, never more than the detections it counts, with
// the builds they point at and no others.
function carried(pending, time) {
  const builds = pending.builds ?? [], seen = new Set();
  if (!validBuilds(builds)) return null;
  const posts = (pending.posts ?? []).filter((r) => validRecord(r, time, builds.length) && inWindow(r, time) && !seen.has(postKey(r)) && !!seen.add(postKey(r)))
    .slice(0, Math.min(LIMITS.posts, pending.detections));
  return posts.length ? compact(builds, posts) : null;
}
// Waiting records about a day the collector no longer keeps are left behind one by one, so that they neither take
// the places of new ones (a batch holds at most LIMITS.posts) nor stand in the panel as if they were to be sent.
function leaveOld(pending, time) {
  if (!Array.isArray(pending?.posts) || pending.posts.every((r) => inWindow(r, time))) return false;
  const kept = pending.posts.filter((r) => inWindow(r, time));
  if (kept.length && Array.isArray(pending.builds)) Object.assign(pending, compact(pending.builds, kept));
  else withoutPosts(pending);
  return true;
}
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

export function outbox(url, send = fetch, now = Date.now, client, build) {
  const version = {extensionVersion: build?.extensionVersion,
    modelVersion: typeof build?.model === "string" ? /^zhihuman-AI-text-detect-([\d.]+)$/.exec(build.model)?.[1] : undefined, count: 1};
  const trackVersion = !pilot && validVersions([version], 1);
  const relay = pilot && url===cloud;
  const adaptive = relay || (!!gate && url===cloud);
  const canUseGate = () => adaptive && accelerated() && !posting();
  const google = relay || /^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/.test(url);
  let controller, viaGate=false;
  const canSend = () => url && sharing();
  const read = () => JSON.parse(localStorage.getItem(QUEUE) || "null");
  const save = q => localStorage.setItem(QUEUE, JSON.stringify(q));
  // The times in the queue come from this computer's clock. If the clock was wrong when they were written and has
  // been put right since, they can lie months ahead: nothing would be sent, and a waiting batch would outlive the
  // collector's memory of it and be counted twice. Bring them back to what a correct clock could have written.
  function settle(q, time) {
    let moved = false;
    if (q.next > time + HORIZON) { q.next = time + HORIZON; moved = true; }
    if (adaptive && q.regularAt > time + HORIZON) { q.regularAt=time+HORIZON; moved=true; }
    if (q.batch && !(q.frozen <= time)) { q.frozen = time; moved = true; }
    return moved;
  }
  function clear() {
    controller?.abort();
    localStorage.removeItem(QUEUE);
  }
  function add(chars, score, manual = false, source) {
    if (!canSend() || !Number.isSafeInteger(chars) || chars < 1 || !Number.isInteger(score) || score < 0 || score > 100) return;
    const time = now(), today = day(new Date(time)), bj = bjDay(time);
    const q = read() ?? { next: time + FIRST, pending: empty() };
    const a = q.pending, calendar = google && !pilot;
    // Recent dates survive normal and early deliveries. Old queues can only
    // establish their last dated observation, never its number of checks.
    const seen = calendar ? (Array.isArray(q.seenBJ) ? q.seenBJ : [q.batch?.lastDay,a.lastDay]).filter(d => validDay(d) && Math.abs(bj-d)<=7) : [];
    const fresh = calendar ? !seen.includes(bj) : q.last !== today;
    if (chars > LIMITS.each) return;
    if (a.detections >= LIMITS.detections || a.chars + chars > LIMITS.chars ||
        (fresh && a.activeDays >= LIMITS.activeDays)) {
      if (!q.capped) { q.capped=true; save(q); }
      return;
    }
    if (manual) a.manual++;
    if (fresh) { q.last = today; a.activeDays++; }
    // Only a counted detection can date this batch. Do not infer a date for old queues
    // from the upload time (a retry can reach the server on another day).
    if (google) a.lastDay = bj;
    if (calendar) {
      q.seenBJ = [...new Set([...seen,bj])];
      // A day started by a legacy queue or an abandoned batch cannot supply a
      // denominator. Leave those checks unattributed rather than dividing by zero.
      q.partialBJ = (Array.isArray(q.partialBJ) ? q.partialBJ : seen).filter(d=>d!==bj || !fresh).filter(d=>Math.abs(bj-d)<=7);
      if (!q.partialBJ.includes(bj)) a.daily = combineDays(bj,a.daily,[[bj,1,Number(fresh)]]);
    }
    // Only the new observation is tagged. Do not backfill a pending batch from local history.
    if (google && platformSharing() && source) {
      if (!validPairs(a.platforms,a.detections)) a.platforms=Array(8).fill(0);
      const i = source==="zhihu"?0:source==="bili"?2:source==="douban"?4:6;
      a.platforms[i]++;
      a.platforms[i+1]+=score;
    }
    if (calendar && trackVersion) mergeVersions(a, [version]);
    a.detections++; a.chars += chars; a.scores[score]++;
    if(adaptive && q.confirmed && q.earlyAvailable && canUseGate() && !q.suppressed &&
       !q.candidate && a.detections>=50) q.candidate=time+mergeDelay();
    if(relay && q.confirmed){
      track(q,time);
      if(!q.batch && time>=q.next && q.studyWindow)finishWindow(q,time);
      if(time<q.next)observe(q,time);
      if(posting() && q.studyWindow)q.studyWindow.excluded=true;
    }
    save(q);
  }
  // One record per post in a batch: a later result for the same post takes the place of the earlier one. `build`
  // says which version, model and thresholds made the score; the batch lists each build once.
  function post(record, build) {
    if (!canSend() || !posting() || !validBuilds([build]) || !validRecord(record, now()) || Object.hasOwn(record, "b")) return;
    const q = read();
    if (!q) return;
    leaveOld(q.pending, now());
    const p = q.pending, list = p.posts ??= [], builds = p.builds ??= [];
    const key = postKey(record), at = list.findIndex((r) => postKey(r) === key);
    if (at < 0 && list.length >= Math.min(LIMITS.posts, p.detections)) return;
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
    save(q);
  }
  // The reader expanded or clicked a post whose record is waiting here.
  function act(key, did) {
    if (!canSend() || !posting() || !DID.includes(did)) return;
    const q = read(), record = q?.pending?.posts?.find((r) => postKey(r) === key);
    if (!record || record.act === did || (did === "clicked" && record.where !== "list")) return;
    record.act = did;
    save(q);
  }
  function revoke() {
    controller?.abort();
    discardPosts();
  }
  // What the collector accepts. Anything else in the queue was written by another version: start over.
  function wellFormed(batch, time) {
    if (Object.hasOwn(batch, "lastDay") && !validDay(batch.lastDay)) return false;
    const keys = Object.keys(batch).filter(k => k !== "lastDay" && k !== "platforms" && k !== "daily" && k !== "client" && k !== "versions").sort().join();
    if (batch.schema === 4) return keys === KEYS;
    if (batch.schema !== 6 || keys !== KEYS_POSTS || !validBuilds(batch.builds) || !Array.isArray(batch.posts)) return false;
    const seen = new Set();
    return batch.posts.length >= 1 && batch.posts.length <= Math.min(batch.detections, LIMITS.posts) &&
      batch.posts.every((r) => validRecord(r, time, batch.builds.length) && !seen.has(postKey(r)) && !!seen.add(postKey(r)));
  }
  // `posts`: how many post records the collector says it stored of the body it confirmed (it may keep fewer than it
  // was sent: a list of posts not to record, a daily allowance), or the number sent when it gives none. null when it
  // answered "conflict": it holds this batch as it was sent earlier, with post records that were no longer on this
  // computer when the answer came, so no number is known and `receivedMore` says that it may hold more than this
  // computer does.
  function delivered(id, posts, early=false, available=false) {
    const latest = read();
    if (latest?.batch?.id !== id) return;
    latest.received = latest.batch.detections;
    if(relay){
      closeTimings(latest,now());
      latest.acks=(latest.acks||0)+1;
      if(early)latest.boosts=(latest.boosts||0)+1;
    }
    delete latest.receivedPosts; delete latest.receivedMore;
    if (google && posting()) { if (posts == null) latest.receivedMore = true; else latest.receivedPosts = posts; }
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
        if(latest.pending.detections>=50 && latest.earlyAvailable && canUseGate())latest.candidate=now()+mergeDelay();
      }
    }
    delete latest.regularAt;
    save(latest);
  }
  function forgetDayCredits(q) {
    const lost=(q.batch?.daily||[]).filter(r=>r[2]).map(r=>r[0]);
    if (!lost.length) return;
    q.partialBJ=[...new Set([...(q.partialBJ||[]),...lost])];
    if (q.pending.daily) q.pending.daily=q.pending.daily.filter(r=>!lost.includes(r[0]));
  }
  async function flush() {
    if (firefoxConsent.active && !(await firefoxConsent.read())) return;
    forgetOld();
    if (!canSend()) { clear(); return; }
    if (controller) return;
    if (!posting()) discardPosts();
    if (!platformSharing()) discardPlatforms();
    const q = read(), time = now();
    if (!q) return;
    let changed = settle(q, time);
    if (leaveOld(q.pending, time)) changed = true;
    // The collector remembers a batch for 14 days. Stop retrying well before it could be counted again.
    // A batch that the collector never answered was given up to the network, not to the collector. Two such batches
    // in a row (fourteen days) and the collector is taken to be out of reach from here: see below. A batch that was
    // tried fewer than five times (a computer that was asleep most of the week) says nothing either way.
    if (q.batch && time - q.frozen > 7 * DAY) {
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
      delete q.candidate;
      if (google) {
        q.install ??= crypto.randomUUID();
        const {detections,manual,activeDays,chars,scores}=q.pending;
        q.batch={schema:4,id:crypto.randomUUID(),install:q.install,detections,manual,activeDays,chars,scores};
        // Never relabel a retry, including a pre-upgrade batch with no client.
        if (!pilot && validVersions(q.pending.versions, detections)) q.batch.versions = q.pending.versions;
        if (!pilot && knownClient(client)) q.batch.client = client;
        if (platformSharing() && validPairs(q.pending.platforms,detections)) q.batch.platforms=q.pending.platforms;
        if (validDay(q.pending.lastDay)) q.batch.lastDay = q.pending.lastDay;
        const daily = !pilot && calendarFor(q.pending,time);
        if (daily) q.batch.daily = daily;
        delete q.capped;
        const posts = posting() ? carried(q.pending, time) : null;
        if (posts) Object.assign(q.batch, { schema: 6 }, posts);
      } else q.batch = { schema: 3, id: crypto.randomUUID(), ...q.pending };
      q.frozen = time;
      q.pending = empty();
    }
    // Post records that no longer pass (a clock that was set back) are left behind; the counts still go.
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
    if (google && q.batch.schema === 6 && !wellFormed(q.batch, time)) withoutPosts(q.batch);
    if (google && !wellFormed(q.batch, time)) {
      clear();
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
    save(q);
    viaGate=signed && !relay;
    controller = new AbortController();
    try {
      const r = await send(signed && !relay ? gate : url, { method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
        cache: "no-store", redirect: google && !signed ? "follow" : "error", headers: { "Content-Type": google ? "text/plain;charset=UTF-8" : "application/json" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(signed?15000:google?90000:10000)]), body: JSON.stringify(early?{...q.batch,early:true}:q.batch) });
      // A reply that is not a success (a proxy's 403, a server error) did not come from the collector: as if
      // nothing had answered.
      const reply = r.ok ? await r.json() : null;
      if (!canSend()) return;
      // An older gateway rejects unknown fields before forwarding (400), or
      // the optional counters put a full batch over the body limit (413).
      // Keep the original id and schedule. A timeout never changes a retry.
      if (q.batch.versions && ((signed && (r.status === 400 || r.status === 413)) ||
          reply?.error === "invalid" || reply?.error === "size")) {
        const saved = read();
        if (saved?.batch?.id === q.batch.id) {
          delete saved.batch.versions;
          if (r.ok) { saved.heard = true; delete saved.unreached; }
          save(saved);
        }
        return;
      }
      if (!reply || typeof reply !== "object") return;
      // The id back: the collector holds exactly the body that was just sent, whatever was removed here meanwhile.
      // It says how many of its post records it stored.
      const sent = q.batch.posts?.length || 0;
      if (reply.id === q.batch.id) return delivered(q.batch.id, Number.isInteger(reply.received) && reply.received >= 0 && reply.received <= sent ? reply.received : sent, reply.early===true, signed && reply.earlyAvailable===true);
      if(early){
        const saved=read();
        if(saved?.batch?.id!==q.batch.id || reply.error!=="defer" || saved.attempt!==1)return;
        // Only an explicit refusal of the first attempt guarantees nothing was committed.
        const p=saved.pending,b=saved.batch;
        if(p.detections+b.detections>LIMITS.detections || p.chars+b.chars>LIMITS.chars || p.activeDays+b.activeDays>LIMITS.activeDays)return;
        if(!p.detections)p.lastDay=b.lastDay;
        if (validVersions(b.versions, b.detections)) mergeVersions(p, b.versions);
        for(const k of ["detections","chars","manual","activeDays"])p[k]+=b[k];
        if (platformSharing() && b.platforms) {
          p.platforms ??= Array(8).fill(0);
          b.platforms.forEach((v,i)=>p.platforms[i]+=v);
        }
        if(b.daily) p.daily = combineDays(bjDay(now()),b.daily,p.daily);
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
      if (reply.error === "conflict") return delivered(q.batch.id, null);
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
        delete saved.batch.daily;
      }
      else if (reply.error==="invalid") {
        if(relay)closeTimings(saved,now(),true);
        delete saved.batch; delete saved.attempt; delete saved.heard; saved.next=now()+DAY;
      }
      save(saved);
    } finally { controller = null; }
  }
  function stopExtra(){
    if(viaGate && !canUseGate()) controller?.abort();
  }
  function revokePlatforms(){
    controller?.abort();
    discardPlatforms();
  }
  return { add, flush, clear, post, act, revoke, stopExtra, revokePlatforms };
}
