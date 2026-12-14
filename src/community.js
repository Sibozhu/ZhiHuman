import { validSample } from "./sample.js";
// The cloud queue owns a random rate-limit key. Clearing the queue removes it.
import { day } from "./activity.js";
// Sharing is inactive in builds without an explicitly configured collector.
export const cloud = typeof __PULSE_URL__ !== "undefined" && __PULSE_URL__ || "";
const LOOPBACK = "http://127.0.0.1:8787/v1/counts";
export const endpoint = typeof __PULSE_TEST__ !== "undefined" && __PULSE_TEST__ ? LOOPBACK : cloud;
// Per-post reports ("同帖对照") are an experiment. A build sends them to the cloud collector only when it was made
// with PULSE_DETAIL=1; the store build is not. The loopback trial always has them.
export const DETAIL = !cloud || typeof __PULSE_DETAIL__ !== "undefined" && __PULSE_DETAIL__ === true;
// Test builds send the first batch after a minute instead of a day.
const QUICK = typeof __PULSE_QUICK__ !== "undefined" && __PULSE_QUICK__ === true;
export const SAMPLE = cloud ? "post-comparison-v1" : "automatic-detail-v1";
export const SHARE = cloud ? "share-cloud-v4" : "share-counts-v3";
export const QUEUE = cloud ? "outbox-cloud-v4" : "outbox-v3";
export const DAY = 86400000;
// The longest the queue is ever asked to wait: a day, plus the random hour on the first batch.
const HORIZON = DAY + 2 * 3600000;
// The collector refuses a batch above these, so counting stops here until the batch has left.
export const LIMITS = { detections: 2000, chars: 20000000, each: 200000, activeDays: 31, samples: 500 };
const KEYS = "activeDays,chars,detections,id,install,manual,schema,scores";
// true or false once the user has decided, null before that.
export function choice() {
  try {
    const value = localStorage.getItem(SHARE);
    return value === "1" ? true : value === "0" ? false : null;
  } catch { return false; }
}
export function sharing() {
  // Nothing is shared before the user has said yes. Only the loopback trial, which never leaves this computer,
  // starts enabled.
  const value = choice();
  return value === true || (value === null && endpoint === LOOPBACK);
}

export function detailed() {
  try { return DETAIL && sharing() && localStorage.getItem(SAMPLE)==="1"; } catch { return false; }
}
// Turning per-post reports off removes them from this computer, including from a batch that is waiting to be
// confirmed. That batch keeps its id: if the collector already has it, the stripped copy is answered with
// "conflict" and counts as delivered; if not, only its counts go in. Dropping the batch would lose the counts, and
// sending them under a new id could count them twice.
export function discardDetails() {
  try {
    const q=JSON.parse(localStorage.getItem(QUEUE));
    if (!q || !(q.comparisons || q.receivedDetails!=null || q.pending?.samples || q.batch?.samples)) return;
    delete q.comparisons;
    delete q.receivedDetails;
    delete q.pending?.samples;
    if (q.batch?.samples) {
      delete q.batch.samples;
      if (q.batch.schema===5) q.batch.schema=4;
    }
    localStorage.setItem(QUEUE,JSON.stringify(q));
  } catch { localStorage.removeItem(QUEUE); }
}
const empty = () => ({ detections: 0, manual: 0, chars: 0, activeDays: 0, scores: Array(101).fill(0) });
export function outbox(url, send = fetch, now = Date.now) {
  const google = /^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/.test(url);
  let controller;
  const canSend = () => url && sharing();
  const read = () => JSON.parse(localStorage.getItem(QUEUE) || "null");
  const save = q => localStorage.setItem(QUEUE, JSON.stringify(q));
  // The times in the queue come from this computer's clock. If the clock was wrong when they were written and has
  // been put right since, they can lie months ahead: nothing would be sent, and a waiting batch would outlive the
  // collector's memory of it and be counted twice. Bring them back to what a correct clock could have written.
  function settle(q, time) {
    let moved = false;
    if (q.next > time + HORIZON) { q.next = time + HORIZON; moved = true; }
    if (q.batch && !(q.frozen <= time)) { q.frozen = time; moved = true; }
    return moved;
  }
  function clear() {
    controller?.abort();
    localStorage.removeItem(QUEUE);
  }
  function add(chars, score, manual = false) {
    if (!canSend() || !Number.isSafeInteger(chars) || chars < 1 || !Number.isInteger(score) || score < 0 || score > 100) return;
    const time = now(), today = day(new Date(time));
    const q = read() ?? { next: time + (QUICK ? 60000 : DAY + Math.floor(Math.random() * 3600000)), pending: empty() };
    // Any other day than the last one counted, so a date left behind by a wrong clock does not stop the count.
    const a = q.pending, fresh = q.last !== today;
    if (a.detections >= LIMITS.detections || a.chars + chars > LIMITS.chars || chars > LIMITS.each ||
        (fresh && a.activeDays >= LIMITS.activeDays)) return;
    if (manual) a.manual++;
    if (fresh) { q.last = today; a.activeDays++; }
    a.detections++; a.chars += chars; a.scores[score]++;
    save(q);
  }
  function observe(sample, update=false) {
    if (!canSend() || !detailed() || !validSample(sample)) return;
    const q=read();
    if (!q || !q.pending.detections) return;
    const list=q.pending.samples ??= [];
    const old=list.find(x=>x.id===sample.id && x.type===sample.type);
    if (old) {
      old.likes=sample.likes ?? old.likes;
      old.score=sample.score;
      if (["clicked","expanded"].includes(sample.action) || old.action==="unknown") old.action=sample.action;
    } else if (!update && list.length<Math.min(LIMITS.samples,q.pending.detections)) list.push(sample);
    save(q);
  }
  function revoke() {
    controller?.abort();
    discardDetails();
  }
  // What the collector accepts. Anything else in the queue was written by another version: start over.
  function wellFormed(batch) {
    const keys=Object.keys(batch).sort().join();
    if (batch.schema===4) return keys===KEYS;
    return batch.schema===5 && detailed() && keys==="activeDays,chars,detections,id,install,manual,samples,schema,scores" &&
      Array.isArray(batch.samples) && batch.samples.length<=Math.min(batch.detections,LIMITS.samples) && batch.samples.every(validSample);
  }
  function delivered(id, reply) {
    const latest = read();
    if (latest?.batch?.id !== id) return;
    if (google && detailed() && latest.batch.samples)
      latest.comparisons=latest.batch.samples.map((x,i)=>({ ...x, group:reply.groups?.[i]??null }));
    latest.received=latest.batch.detections;
    latest.receivedDetails=detailed() ? (latest.batch.samples?.length||0) : 0;
    delete latest.attempt;
    delete latest.batch;
    latest.confirmed = now();
    latest.next = latest.confirmed + DAY;
    save(latest);
  }
  async function flush() {
    if (!canSend()) { clear(); return; }
    if (controller) return;
    if (!detailed()) discardDetails();
    const q = read(), time = now();
    if (!q) return;
    let changed = settle(q, time);
    // The collector remembers a batch for 14 days. Stop retrying well before it could be counted again.
    if (q.batch && time - q.frozen > 7 * DAY) { delete q.batch; delete q.attempt; changed = true; }
    if (changed) save(q);
    if (time < q.next) return;
    if (!q.batch) {
      if (q.pending.detections < 5) return;
      if (google) {
        q.install ??= crypto.randomUUID();
        const {detections,manual,activeDays,chars,scores}=q.pending;
        q.batch={schema:4,id:crypto.randomUUID(),install:q.install,detections,manual,activeDays,chars,scores};
        if (detailed() && q.pending.samples?.length) {
          q.batch.schema=5;
          q.batch.samples=q.pending.samples;
        }
      } else q.batch = { schema: 3, id: crypto.randomUUID(), ...q.pending };
      q.frozen = time;
      q.pending = empty();
    }
    if (google && !wellFormed(q.batch)) {
      clear();
      return;
    }
    // Until a reply says otherwise: try again after 1, 2, 4 … minutes, at most every six hours.
    q.attempt=(q.attempt||0)+1;
    q.next = time + Math.min(6*3600000,60000*2**Math.min(q.attempt,9));
    save(q);
    controller = new AbortController();
    try {
      const r = await send(url, { method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
        cache: "no-store", redirect: google ? "follow" : "error", headers: { "Content-Type": google ? "text/plain;charset=UTF-8" : "application/json" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(google?90000:10000)]), body: JSON.stringify(q.batch) });
      const reply=r.ok ? await r.json() : {};
      if (!canSend()) return;
      // "conflict": the collector holds this id with other contents, which only happens after per-post reports
      // were removed from a batch it had already received. It is in.
      if (reply.id === q.batch.id || reply.error === "conflict") return delivered(q.batch.id, reply);
      const saved=read();
      if (saved?.batch?.id!==q.batch.id) return;
      // "limited": this installation already sent a batch today. The collector says when by its own clock, which
      // need not agree with this one: never sooner than the backoff above, never later than a day from now.
      if (reply.error==="limited" && Number.isSafeInteger(reply.retryAt))
        saved.next=Math.min(now()+HORIZON,Math.max(saved.next,reply.retryAt+30000));
      if (reply.error==="quota") saved.next=Math.max(saved.next,now()+3600000);
      // Refused for good: it will never be accepted, so do not keep sending it.
      if (reply.error==="invalid") { delete saved.batch; delete saved.attempt; saved.next=now()+DAY; }
      save(saved);
    } finally { controller = null; }
  }
  return { add, flush, clear, observe, revoke };
}
