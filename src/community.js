// No persistent client ID. Only the shared host writes the outbox.
import { day } from "./activity.js";
// Loopback only in explicit integration builds. No production endpoint yet.
export const endpoint = typeof __PULSE_TEST__ !== "undefined" && __PULSE_TEST__ ? "http://127.0.0.1:8787/v1/counts" : "";
export const BASIC = "basic-local", SHARE = "share-counts-v2", DETAIL = "reading-local";
export const QUEUE = "outbox-v2", READING = "reading-totals";
export const DAY = 86400000;
export function enabled(key) {
  try { return key === BASIC ? localStorage.getItem(key) !== "0" : localStorage.getItem(key) === "1"; }
  catch { return false; }
}
export function readingEvent(kind) {
  if (!enabled(DETAIL) || kind !== "opened") return;
  try {
    const data = JSON.parse(localStorage.getItem(READING) || "{}"), now = new Date();
    const row = data[day(now)] ??= { opened: 0 };
    row[kind]++;
    const start = day(now, -29);
    for (const k in data) if (k < start) delete data[k];
    localStorage.setItem(READING, JSON.stringify(data));
  } catch { /* Optional statistics never block the feed. */ }
}

const empty = () => ({ detections: 0, chars: 0, activeDays: 0, scores: Array(101).fill(0) });
export function outbox(url, send = fetch, now = Date.now) {
  let controller;
  const canSend = () => url && enabled(BASIC) && enabled(SHARE);
  const read = () => JSON.parse(localStorage.getItem(QUEUE) || "null");
  const save = q => localStorage.setItem(QUEUE, JSON.stringify(q));
  function clear() {
    controller?.abort();
    localStorage.removeItem(QUEUE);
  }
  function add(chars, score) {
    if (!canSend() || !Number.isSafeInteger(chars) || chars < 1 || !Number.isInteger(score) || score < 0 || score > 100) return;
    const time = now(), today = day(new Date(time));
    const q = read() ?? { next: time + DAY + Math.random() * 3600000, pending: empty() };
    const a = q.pending;
    if (q.last !== today) { q.last = today; a.activeDays++; }
    a.detections++; a.chars += chars; a.scores[score]++;
    save(q);
  }
  async function flush() {
    if (!canSend()) { clear(); return; }
    if (controller) return;
    const q = read(), time = now();
    if (!q || time < q.next) return;
    if (q.batch && time - q.frozen > 7 * DAY) { delete q.batch; save(q); }
    if (!q.batch) {
      if (q.pending.detections < 5) return;
      q.batch = { schema: 2, id: crypto.randomUUID(), ...q.pending };
      q.frozen = time;
      q.pending = empty();
    }
    q.next = time + DAY;
    save(q);
    controller = new AbortController();
    try {
      const r = await send(url, { method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
        cache: "no-store", redirect: "error", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]), body: JSON.stringify(q.batch) });
      if (!r.ok || (await r.json()).id !== q.batch.id || !canSend()) return;
      const latest = read();
      if (latest?.batch?.id === q.batch.id) { delete latest.batch; save(latest); }
    } finally { controller = null; }
  }
  return { add, flush, clear };
}
