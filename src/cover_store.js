// The B 站 cover results the model host remembers (src/feed.js `remember`), in this extension's own IndexedDB.
// Only the model host opens it (offscreen.js; on Firefox the background page, which is the host): the side panel and
// the background service worker never do, they ask the host. No cap on how many and no age kept per entry: all of
// it goes at once. The owner's decision of 2026-12-16: once a week for everyone, whether the usage statistics are on
// or off and whatever became of their sending (nothing here reads them, and clearing sends nothing). It goes
//   - a week after the last clear (WEEK); a host that starts after that clears before anything is read;
//   - when the model, thresholds or scoring rules change, including an unknown old format;
//   - with 「清空记录」 (offscreen.js);
//   - when a write fails (a full disk). Nothing else is touched: the switches and every other record are in
//     localStorage and stay as they were.
// Results kept in localStorage by earlier builds ("bili-known") are dropped by the host when it starts.
export const OLD_KEY = "bili-known";
export const DB_NAME = "zh-covers";
export const WEEK = 7 * 86400000;
const ENTRIES = "entries", META = "meta", ONE = "meta";

// When the next clear is due after a clear at `now`.
export const nextClear = (now) => now + WEEK;
// Whether what is kept is to be cleared now. `meta` is { v, due } as last written (a record without a time is due).
export const clearDue = (meta, now) => !!meta && !(meta.due > now);

function request(r) { return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }
const done = (tx) => new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("aborted")); });

// Only these unkeyed releases shipped this exact model and scoring pipeline.
const LEGACY_KEY = "bili-1:580c6f615c4273b60d83af52540d68d72cc8158bc53c5ee65c0cbb6d056f4bca";
const compatible = (prior, key) => prior === key ||
  (key === LEGACY_KEY && ["1.0.0", "1.1.0", "1.2.0"].includes(prior));

// `version`: scoring compatibility key. `failed()`: a write did not go in (a full disk, most often); the host clears then.
// `idb` and `now` are for tests. Every call resolves and never throws.
export function coverStore({ version, failed = () => {}, idb = globalThis.indexedDB, now = () => Date.now() } = {}) {
  let dbp = null, meta = null;
  const freshMeta = () => ({ v: version, due: nextClear(now()) });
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
      if (was && compatible(was.v, version) && Number.isFinite(was.due) && !clearDue(was, now())) {
        // A compatible upgrade must not renew the weekly retention period.
        meta = { v: version, due: was.due };
        if (was.v !== version) metas.put(meta, ONE);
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
      } catch {
        try { failed(); } catch { /* the host's business */ }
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
  // Whether the host should clear now (checked on a timer and when a page connects).
  function due() {
    try { return clearDue(meta, now()); } catch { return false; }
  }
  return { load, put, clear, due };
}
