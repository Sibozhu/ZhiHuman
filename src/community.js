import { validSample } from "./sample.js";
// The cloud queue owns a random rate-limit key. Clearing the queue removes it.
import { day } from "./activity.js";
// Sharing is inactive in builds without an explicitly configured collector.
export const cloud = typeof __PULSE_URL__ !== "undefined" && __PULSE_URL__ || "";
export const endpoint = typeof __PULSE_TEST__ !== "undefined" && __PULSE_TEST__ ? "http://127.0.0.1:8787/v1/counts" : cloud;
export const SAMPLE = "automatic-detail-v1";
export const SHARE = cloud ? "share-cloud-v4" : "share-counts-v3";
export const QUEUE = cloud ? "outbox-cloud-v4" : "outbox-v3";
export const DAY = 86400000;
export function sharing() {
  try {
    const value = localStorage.getItem(SHARE);
    // Only the loopback trial may start enabled. Persist a refusal explicitly.
    return value === "1" || (value === null && endpoint === "http://127.0.0.1:8787/v1/counts");
  }
  catch { return false; }
}

export function detailed() {
  try { return !cloud && sharing() && localStorage.getItem(SAMPLE)==="1"; } catch { return false; }
}
export function discardDetails() {
  try {
    const q=JSON.parse(localStorage.getItem(QUEUE));
    if (!q?.pending?.samples && !q?.batch?.samples) return;
    delete q.pending.samples;
    // Never mutate the payload of a batch that may already have been received.
    if (q.batch?.samples) delete q.batch;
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
  function clear() {
    controller?.abort();
    localStorage.removeItem(QUEUE);
  }
  function add(chars, score, manual = false) {
    if (!canSend() || !Number.isSafeInteger(chars) || chars < 1 || !Number.isInteger(score) || score < 0 || score > 100) return;
    const time = now(), today = day(new Date(time));
    const q = read() ?? { next: time + DAY + Math.random() * 3600000, pending: empty() };
    const a = q.pending;
    if (a.detections >= 5000 || a.chars + chars > 50000000 || chars > 200000) return;
    if (manual) a.manual++;
    if (!q.last || q.last < today) { q.last = today; a.activeDays++; }
    a.detections++; a.chars += chars; a.scores[score]++;
    save(q);
  }
  function observe(sample, update=false) {
    if (google || !canSend() || !detailed() || !validSample(sample)) return;
    const q=read();
    if (!q || !q.pending.detections) return;
    const list=q.pending.samples ??= [];
    const old=list.find(x=>x.id===sample.id && x.type===sample.type);
    if (old) {
      old.likes=sample.likes ?? old.likes;
      old.score=sample.score;
      if (["clicked","expanded"].includes(sample.action) || old.action==="unknown") old.action=sample.action;
    } else if (!update && list.length<Math.min(100,q.pending.detections)) list.push(sample);
    save(q);
  }
  function revoke() {
    controller?.abort();
    discardDetails();
  }
  async function flush() {
    if (!canSend()) { clear(); return; }
    if (controller) return;
    if (!detailed()) discardDetails();
    const q = read(), time = now();
    if (!q || time < q.next) return;
    if (q.batch && time - q.frozen > 7 * DAY) { delete q.batch; save(q); }
    if (!q.batch) {
      if (q.pending.detections < 5) return;
      if (google) {
        q.install ??= crypto.randomUUID();
        const {detections,manual,activeDays,chars,scores}=q.pending;
        q.batch={schema:4,id:crypto.randomUUID(),install:q.install,detections,manual,activeDays,chars,scores};
      } else q.batch = { schema: 3, id: crypto.randomUUID(), ...q.pending };
      q.frozen = time;
      q.pending = empty();
    }
    if (google && (q.batch.schema!==4 || Object.keys(q.batch).sort().join()!=="activeDays,chars,detections,id,install,manual,schema,scores")) {
      clear();
      return;
    }
    q.next = time + DAY;
    save(q);
    controller = new AbortController();
    try {
      const r = await send(url, { method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
        cache: "no-store", redirect: google ? "follow" : "error", headers: { "Content-Type": google ? "text/plain;charset=UTF-8" : "application/json" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(google?30000:10000)]), body: JSON.stringify(q.batch) });
      if (!r.ok || (await r.json()).id !== q.batch.id || !canSend()) return;
      const latest = read();
      if (latest?.batch?.id === q.batch.id) { delete latest.batch; latest.confirmed = now(); latest.next=latest.confirmed+DAY; save(latest); }
    } finally { controller = null; }
  }
  return { add, flush, clear, observe, revoke };
}
