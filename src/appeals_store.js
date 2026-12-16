// The public list of appealed posts (申诉公示, spec 11 and 12.2), as the extension's own pages keep it: the model
// host (offscreen page, or the background page on Firefox) and the side panel. Content scripts never ask for it.
//
// Once a day at most (EVERY_MS), /appeals/index.json is asked for, and of the month files only those whose checksum
// changed (the address carries the checksum, nothing else). The store keeps that schedule itself: once a page has
// loaded it, the next check runs when it is due, and a lookup made after it was due (the timer late, the computer
// asleep) starts it too, at most once a minute (NUDGE_MS); a check another page made counts for all of them. What
// comes back is a list of truncated hashes of appeal keys, never a key, a text or a count. A post is looked up here
// by hashing its own key on this device: nothing about the post being read leaves the browser. The list is kept in
// IndexedDB (localStorage's few megabytes could be filled by someone flooding the board, after which even the time of
// the last check could not be written), shared by every page of the extension. Without IndexedDB it is kept in
// memory and the next check still waits a day.
import { appealKey, listHash, listHashInput, reviewUrl } from "./appeal_rules.js";

// The test build (PULSE_SYNC, with 立即同步) checks every five minutes, so that a test run sees its own appeal the same
// day; every other build once a day.
export const EVERY_MS = (typeof __PULSE_SYNC__ !== "undefined" && __PULSE_SYNC__) ? 5 * 60e3 : 24 * 3600e3;
// A lookup starts an overdue check at most this often (also the shortest wait of the store's own timer).
export const NUDGE_MS = 60e3;
export const MAX_BYTES = 512 * 1024; // a month at the board's hourly ceiling is about 89 KB
export const DB_NAME = "zh-appeals";
const STORE = "kv", META = "meta", REMOVED = "removed";
const OPTIONS = { cache: "no-cache", credentials: "omit", referrerPolicy: "no-referrer" };
const SHA = /^[0-9a-f]{12}$/, MONTH = /^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/; // a month, or a year once months are merged
const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const MAX_MONTHS = 600, MAX_HASHES = Math.ceil(MAX_BYTES / 15);

// The index file, or null when its format is not this one.
export function validIndex(x) {
  if (!plain(x) || x.format !== 1 || !plain(x.months)) return null;
  const months = Object.entries(x.months);
  if (months.length > MAX_MONTHS || !months.every(([m, sha]) => MONTH.test(m) && typeof sha === "string" && SHA.test(sha))) return null;
  if (x.removed != null && !(typeof x.removed === "string" && SHA.test(x.removed))) return null;
  return { submit: x.submit === true, months: Object.fromEntries(months), removed: x.removed ?? null };
}
// The hashes of a month file (`month` given) or of removed.json, or null when it is not in this format.
export function validHashes(x, month = null) {
  if (!plain(x) || x.format !== 1 || !Array.isArray(x.h) || x.h.length > MAX_HASHES) return null;
  if (month != null && x.month !== month) return null;
  return x.h.every((h) => typeof h === "string" && SHA.test(h)) ? x.h : null;
}

const TOO_BIG = Symbol("too big");
// The body as text, or TOO_BIG as soon as it passes `max` bytes (by its declared length, or while it is read).
async function capped(res, max) {
  const declared = Number(res.headers?.get?.("content-length"));
  if (declared > max) { try { await res.body?.cancel(); } catch { /* nothing to cancel */ } return TOO_BIG; }
  const reader = res.body?.getReader?.();
  if (!reader) { const text = await res.text(); return new TextEncoder().encode(text).length > max ? TOO_BIG : text; }
  const parts = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { try { await reader.cancel(); } catch { /* gone */ } return TOO_BIG; }
    parts.push(value);
  }
  const all = new Uint8Array(size); let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return new TextDecoder().decode(all);
}

// ---- IndexedDB, one object store of keyed values. Every call resolves; null or false when storage failed. ----
function request(r) { return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }
// `closed()` is called when another page deletes or upgrades the database and this connection is closed for it: the
// next call opens it again, so that a page that stays open keeps seeing what the others write.
function openDb(idb, closed) {
  return new Promise((resolve) => {
    try {
      const open = idb.open(DB_NAME, 1);
      open.onupgradeneeded = () => { try { open.result.createObjectStore(STORE); } catch { /* already there */ } };
      open.onsuccess = () => { const db = open.result; db.onversionchange = () => { db.close(); closed?.(); }; resolve(db); };
      open.onerror = () => resolve(null);
      open.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}
async function readAll(db) {
  try {
    const tx = db.transaction(STORE, "readonly"), store = tx.objectStore(STORE);
    const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
    return new Map(keys.map((k, i) => [k, values[i]]));
  } catch { return null; }
}
// Takes the day's check for this page, in one transaction: two pages opening together do not both download.
async function claim(db, now, every) {
  try {
    const tx = db.transaction(STORE, "readwrite"), store = tx.objectStore(STORE);
    const meta = await request(store.get(META));
    const at = meta?.checkedAt;
    if (Number.isFinite(at) && Math.abs(now - at) < every) return false;
    store.put({ ...(plain(meta) ? meta : {}), checkedAt: now }, META);
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error); });
    return true;
  } catch { return null; }
}
async function write(db, entries, drop) {
  try {
    const tx = db.transaction(STORE, "readwrite"), store = tx.objectStore(STORE);
    for (const [k, v] of entries) store.put(v, k);
    for (const k of drop) store.delete(k);
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error); });
    return true;
  } catch { return false; }
}

// `site`: the project website the files are under. `fetchFn`, `idb`, `now`, `subtle`, `channel` (null: no channel
// between pages), `nudgeMs` and `timers` ({ set(fn, ms), clear(handle) }; null: no timer of its own) are for tests.
const unrefTimers = { set: (fn, ms) => { const t = setTimeout(fn, ms); t?.unref?.(); return t; }, clear: (t) => clearTimeout(t) };
export function createAppealsStore({ site, fetchFn = (...a) => globalThis.fetch(...a), idb = globalThis.indexedDB, now = () => Date.now(),
  everyMs = EVERY_MS, nudgeMs = Math.min(NUDGE_MS, everyMs), maxBytes = MAX_BYTES, subtle = globalThis.crypto?.subtle, channel = "zh-appeals",
  timers = unrefTimers } = {}) {
  // What is shown: the hashes of the months, minus removed.json, and the index's switch for the one-click button.
  let hashes = new Set(), removed = new Set(), submit = false, files = new Map();
  let dbPromise = null, memory = null, loading = null;
  // The time of the last check, by any page (null: not known yet); whether load() was called; the next check's timer.
  let checkedAt = null, started = false, timer = null, nudgedAt = -Infinity;
  const listeners = new Set();
  let bc = null;
  try { bc = channel && typeof BroadcastChannel === "function" ? new BroadcastChannel(channel) : null; } catch { bc = null; }
  if (bc) bc.onmessage = () => { reread().then(changed).catch(() => {}); };
  const changed = () => { for (const fn of listeners) { try { fn(); } catch { /* a listener's problem */ } } };
  const db = () => (dbPromise ??= idb ? openDb(idb, () => { dbPromise = null; }) : Promise.resolve(null));

  // Puts the saved state on show and says whether what is shown changed. `all` maps storage keys to values: META,
  // REMOVED and "m:<month>".
  function show(all) {
    const meta = all.get(META), index = validIndex(meta?.index), before = shown();
    files = all;
    if (Number.isFinite(meta?.checkedAt)) checkedAt = meta.checkedAt;
    if (!index) { hashes = new Set(); removed = new Set(); submit = false; return shown() !== before; }
    const h = new Set();
    for (const month of Object.keys(index.months)) for (const x of all.get("m:" + month)?.h ?? []) h.add(x);
    hashes = h; removed = new Set(all.get(REMOVED)?.h ?? []); submit = index.submit;
    return shown() !== before;
  }
  const shown = () => `${submit}|${[...hashes].join()}|${[...removed].join()}`;
  const due = () => !Number.isFinite(checkedAt) || Math.abs(now() - checkedAt) >= everyMs;
  // The next check, when it is due (never sooner than nudgeMs from now: a check that could not be claimed or written
  // does not turn into a loop).
  function schedule() {
    if (!timers) return;
    if (timer != null) timers.clear(timer);
    const wait = Number.isFinite(checkedAt) ? checkedAt + everyMs - now() : everyMs;
    timer = timers.set(() => { timer = null; load(); }, Math.min(everyMs, Math.max(nudgeMs, wait)));
  }
  async function reread() {
    const d = await db();
    const all = d ? await readAll(d) : null;
    if (all) show(all);
  }

  const url = (path) => new URL(path, site).href;
  async function get(path) {
    let res;
    try { res = await fetchFn(url(path), OPTIONS); } catch { return { failed: true }; }
    if (!res?.ok) return { failed: true };
    let text;
    try { text = await capped(res, maxBytes); } catch { return { failed: true }; }
    if (text === TOO_BIG) return { failed: true, big: true };
    try { return { json: JSON.parse(text) }; } catch { return { bad: true }; }
  }

  // The day's check. Every file that could not be had (offline, refused, too large) leaves what was kept for it;
  // a file in a format this version does not know empties the list, so that nothing is shown from it.
  async function refresh(at) {
    const before = files, next = new Map(), drop = [];
    const nothing = () => { for (const k of before.keys()) if (k !== META) drop.push(k); next.set(META, { checkedAt: at, index: null }); };
    const top = await get("appeals/index.json");
    if (top.failed) return null;
    const index = top.json ? validIndex(top.json) : null;
    if (!index) nothing();
    else {
      let bad = false;
      for (const [month, sha] of Object.entries(index.months)) {
        const key = "m:" + month, had = before.get(key);
        if (had?.sha === sha) { next.set(key, had); continue; }
        const f = await get(`appeals/m/${month}.json?h=${sha}`);
        const h = f.json ? validHashes(f.json, month) : null;
        if (f.failed) { if (had) next.set(key, had); continue; }
        if (!h) { bad = true; break; }
        next.set(key, { sha, h });
      }
      if (!bad && index.removed) {
        const had = before.get(REMOVED);
        if (had?.sha === index.removed) next.set(REMOVED, had);
        else {
          const f = await get(`appeals/removed.json?h=${index.removed}`);
          const h = f.json ? validHashes(f.json) : null;
          if (f.failed) { if (had) next.set(REMOVED, had); }
          else if (!h) bad = true;
          else next.set(REMOVED, { sha: index.removed, h });
        }
      }
      if (bad) { next.clear(); nothing(); }
      else {
        next.set(META, { checkedAt: at, index: { format: 1, submit: index.submit, months: index.months, removed: index.removed } });
        for (const k of before.keys()) if (!next.has(k)) drop.push(k);
      }
    }
    return { next, drop };
  }

  async function run() {
    const d = await db();
    const all = d ? await readAll(d) : null;
    // What another page kept since (or what this page had not read yet when it was asked about a post): cards that
    // were looked up meanwhile are told, as when this page checks itself.
    const kept = all ? show(all) : memory ? show(memory.all) : false;
    const at = now();
    let mine = d && all ? await claim(d, at, everyMs) : null;
    if (mine === null) {
      // No storage: this page remembers the check itself, and still waits a day before the next.
      if (memory && Math.abs(at - memory.at) < everyMs) { if (kept) changed(); return; }
      memory = { at, all: memory?.all ?? new Map() };
      mine = true;
    }
    if (!mine) { if (kept) changed(); return; }
    checkedAt = at;
    const got = await refresh(at);
    if (!got) return; // the index could not be had: what was kept stays, and the next check is in a day
    if (d && all) await write(d, got.next, got.drop);
    if (memory) memory.all = got.next;
    show(got.next);
    changed();
    try { bc?.postMessage("changed"); } catch { /* channel closed */ }
  }

  function load() {
    started = true;
    return (loading ??= run().catch(() => {}).finally(() => { loading = null; schedule(); }));
  }

  async function hash(key) {
    if (subtle) {
      try {
        const digest = new Uint8Array(await subtle.digest("SHA-256", new TextEncoder().encode(listHashInput(key))));
        return Array.from(digest.subarray(0, 6), (b) => b.toString(16).padStart(2, "0")).join("");
      } catch { /* fall back to the shared module's own SHA-256 */ }
    }
    return listHash(key);
  }

  return {
    // Shows what is kept, then checks the website if a day has passed. Resolves when done; never rejects. From the
    // first call on, the store checks again by itself whenever the next check is due.
    load,
    // The appeal page of a post ({ p, t, id } in the vocabulary's terms) when it is on the list, else null. Asked
    // after the next check was due, it starts that check (at most every nudgeMs); its listeners hear of the answer.
    async lookup(post) {
      if (started && !loading && due() && Math.abs(now() - nudgedAt) >= nudgeMs) { nudgedAt = now(); load(); }
      const key = appealKey(post);
      if (!key || !hashes.size) return null;
      const h = await hash(key);
      return hashes.has(h) && !removed.has(h) ? reviewUrl(key) : null;
    },
    // The index's switch for the one-click 「认为误报」 button: only an index that says true turns it on.
    get submit() { return submit; },
    get size() { return hashes.size; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
