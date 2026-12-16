// The B 站 cover results the model host remembers (src/feed.js `remember`), in this extension's own IndexedDB.
// Only the model host opens it (offscreen.js; on Firefox the background page, which is the host): the side panel and
// the background service worker never do, they ask the host. The owner's decisions of 2026-12-16: no cap on how many
// and no expiry of their own. What is kept goes
//   - after each batch of the usage statistics that the collector has confirmed (the queue's `confirmed`, which
//     src/community.js writes when the answer is in, whichever page sent it);
//   - for a reader who does not send them (switched off, or a build without a collector), once a day: a day and a
//     random part of six hours after the last clear, the rhythm of the batches, without any request;
//   - when this version first opens them: results belong to the model and thresholds of the version that made them;
//   - with 「清空记录」 (offscreen.js);
//   - when a write fails (a full disk: then the host also sends the statistics now, see offscreen.js). Nothing else is
//     touched: the switches and every other record are in localStorage and stay as they were.
// Results kept in localStorage by earlier builds ("bili-known") are dropped by the host when it starts.
import { DAY, SPREAD } from "./community.js";

export const OLD_KEY = "bili-known";
export const DB_NAME = "zh-covers";
const ENTRIES = "entries", META = "meta", ONE = "meta";

// When the next daily clear is due, counted from `now`.
export const nextClear = (now, random = Math.random) => now + DAY + Math.floor(random() * SPREAD);
// Whether what is kept is to be cleared now. `meta` is { due, acked } as last written; `state` is { sending,
// confirmed }: whether this reader sends statistics, and the time of the batch the collector confirmed last (null
// when none is known). A confirmation other than the one the last clear saw is a new one.
export function clearDue(meta, { sending, confirmed }, now) {
  if (!meta) return false;
  if (sending) return Number.isFinite(confirmed) && confirmed !== meta.acked;
  return !(meta.due > now);
}

function request(r) { return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }
const done = (tx) => new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("aborted")); });
const quota = (e) => e?.name === "QuotaExceededError";

// `version`: this build's. `state()`: see clearDue. `failed(quota)`: a write did not go in (quota: for want of
// space); the host clears then. `idb`, `now` and `random` are for tests. Every call resolves and never throws.
export function coverStore({ version, state = () => ({ sending: false, confirmed: null }), failed = () => {}, idb = globalThis.indexedDB, now = () => Date.now(), random = Math.random } = {}) {
  let dbp = null, meta = null;
  const freshMeta = () => {
    let confirmed = null;
    try { confirmed = state().confirmed; } catch { confirmed = null; }
    return { v: version, due: nextClear(now(), random), acked: Number.isFinite(confirmed) ? confirmed : null };
  };
  function open() {
    return (dbp ??= new Promise((resolve) => {
      try {
        const req = idb.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          for (const name of [ENTRIES, META]) { try { req.result.createObjectStore(name); } catch { /* already there */ } }
        };
        req.onsuccess = () => {
          const db = req.result;
          // Another page deletes or upgrades it (a test, a later version): this connection lets go and opens again later.
          db.onversionchange = () => { db.close(); dbp = null; };
          resolve(db);
        };
        req.onerror = req.onblocked = () => { dbp = null; resolve(null); };
      } catch { dbp = null; resolve(null); }
    }));
  }
  // A store that cannot even be cleared is deleted: an old result must not be believed at the next start.
  async function wipe(db) {
    try { db?.close(); } catch { /* closed already */ }
    dbp = null;
    try { await request(idb.deleteDatabase(DB_NAME)); } catch { /* nothing more to do */ }
  }

  // What is kept, as { key: entry }, after the version and the clearing rules above have been applied. {} when
  // storage cannot be had.
  async function load() {
    const db = await open();
    if (!db) return {};
    try {
      const tx = db.transaction([ENTRIES, META], "readwrite"), entries = tx.objectStore(ENTRIES), metas = tx.objectStore(META);
      const was = await request(metas.get(ONE));
      let all = {};
      if (was?.v === version && !clearDue(was, state(), now())) {
        meta = was;
        const [keys, values] = await Promise.all([request(entries.getAllKeys()), request(entries.getAll())]);
        all = Object.fromEntries(keys.map((k, i) => [k, values[i]]));
      } else {
        meta = freshMeta();
        entries.clear();
        metas.put(meta, ONE);
      }
      await done(tx);
      return all;
    } catch {
      meta = null;
      await wipe(db);
      return {};
    }
  }
  function put(key, entry) {
    open().then(async (db) => {
      if (!db) return;
      try {
        const tx = db.transaction(ENTRIES, "readwrite");
        tx.objectStore(ENTRIES).put(entry, key);
        await done(tx);
      } catch (e) {
        try { failed(quota(e)); } catch { /* the host's business */ }
      }
    });
  }
  function clear() {
    meta = freshMeta();
    const next = meta;
    return open().then(async (db) => {
      if (!db) return;
      try {
        const tx = db.transaction([ENTRIES, META], "readwrite");
        tx.objectStore(ENTRIES).clear();
        tx.objectStore(META).put(next, ONE);
        await done(tx);
      } catch { await wipe(db); }
    });
  }
  // Whether the host should clear now (checked on a timer, after each sending and when the queue changes).
  function due() {
    try { return clearDue(meta, state(), now()); } catch { return false; }
  }
  return { load, put, clear, due };
}
