// The model host's queue with `staged` on (Bilibili): first chunks go ahead, the rest of each text follows.
import assert from "node:assert/strict";

let passed = 0; const ok = (name) => { passed++; console.log(`ok - ${name}`); };
let onConnect = null;
globalThis.chrome = { runtime: { onConnect: { addListener: (fn) => { onConnect = fn; } } }, tabs: { query: async () => [] } };
const { initFeed } = await import("../src/feed.js");
const tick = () => new Promise((r) => setTimeout(r, 0));
const long = (c) => Array.from({ length: 12 }, () => `${c}这是一段用来测试的中文字幕,讲的是图书馆每天早上开门以后的事情。`.repeat(6)); // about 2400 characters: three chunks
const short = (c) => [`${c}这是一段用来测试的中文字幕,讲的是图书馆每天早上开门以后的事情。`.repeat(14)];

function setup({ staged = true, stored = {} } = {}) {
  // `saved`: what the store holds after each write, as the host would read it at its next start.
  const posted = [], timings = [], usage = [], saved = [], kept = structuredClone(stored); let enabled = true;
  const feed = initFeed({ name: "bili-feed", jobPrefix: "bili:", staged, restDelayMs: 0, ensureWorker: async () => {}, postToWorker: (m) => posted.push(m), bilingual: true,
    chunkStats: (r) => ({ chars: r.chars, weakChars: r.weak, strongChars: 0, sents: 1, flagged: r.weak ? 1 : 0, strong: 0 }), thresholds: () => ({ ai: 0.5, token: 0.4, strong: 0.8 }),
    isEnabled: () => enabled, onUsage: n => usage.push(n), onTiming: (t) => timings.push(t), remember: { load: () => structuredClone(stored), put: (key, entry) => { delete kept[key]; kept[key] = entry; saved.push(structuredClone(kept)); }, clear: () => {}, statusTtlMs: 1e9 } });
  const connect = (incognito = false) => { const sent = []; let listener = null, gone = null;
    onConnect({ name: "bili-feed", sender: { tab: { id: 1, incognito } }, postMessage: (m) => sent.push(m), onMessage: { addListener: (fn) => { listener = fn; } }, onDisconnect: { addListener: (fn) => { gone = fn; } } });
    return { sent, say: (m) => listener(m), close: () => gone(), results: () => sent.filter((m) => m.type === "result") }; };
  // The worker: answers the job last posted, chunk by chunk. `weak` of a chunk is its index in the whole text, to tell the turns apart.
  const work = (weakOf = () => 0) => { const job = posted.at(-1); job.chunks.forEach((c, i) => feed.onWorkerMessage({ type: "chunk", job: job.job, index: i, ms: 100, result: { chars: c.length, weak: weakOf(c), pAi: 0.1, bodyTokens: 500, tokens: 512, sentences: [] } })); feed.onWorkerMessage({ type: "done", job: job.job }); };
  return { feed, usage, posted, timings, saved, connect, work, enable: (on) => { enabled = on; feed.setEnabled(on); } };
}

{
  const h = setup(), p = h.connect(), other = h.connect(), privatePage = h.connect(true);
  const req = { type: "score", key: "bili:long", paragraphs: long("a") };
  p.say(req); await tick(); h.work(); await tick();
  assert.deepEqual(h.usage, []);
  other.say(req);
  while (h.feed.pending) { h.work(); await tick(); }
  assert.equal(h.usage.length, 1);
  assert.ok(h.usage[0] > 2000);
  other.say({ type: "peek", keys: [req.key] });
  assert.equal(h.usage[1], 0);
  privatePage.say(req);
  privatePage.say({ ...req, key: "bili:private", paragraphs: short("p") });
  await tick(); h.work(); await tick();
  assert.equal(h.usage.length, 2);
  ok("one completed task across previews and tabs, separate reuse, no private activity");
}
{ // Three videos of three chunks: every first chunk is scored before any later one, and each video gets two results.
  const h = setup(), p = h.connect();
  for (const k of ["a", "b", "c"]) p.say({ type: "score", key: `bili:${k}`, paragraphs: long(k), meta: {} });
  await tick();
  const order = [];
  for (let i = 0; i < 9; i++) { const job = h.posted.at(-1); assert.equal(job.chunks.length, 1); order.push(job.chunks[0][0]); h.work((c) => (order.length > 3 ? c.length : 0)); await tick(); }
  assert.deepEqual(order, ["a", "b", "c", "a", "a", "b", "b", "c", "c"]);
  const res = p.results();
  assert.deepEqual(res.map((m) => `${m.key}${m.partial ? "?" : ""}`), ["bili:a?", "bili:b?", "bili:c?", "bili:a", "bili:b", "bili:c"]);
  assert.equal(res[0].result.pct, 0); assert.ok(res[3].result.pct > 50, "the final result counts all three chunks");
  assert.ok(res[3].result.chars > 2 * res[0].result.chars);
  assert.equal(h.feed.pending, 0); assert.equal(h.timings.length, 3);
  assert.ok(h.timings.every((t) => t.chunks === 3 && t.chunkMs.length === 3 && t.inferMs === 300 && Number.isFinite(t.partMs) && t.partMs <= t.totalMs));
  ok("first chunks go ahead of the rest, and every text gets a partial and then a whole result");
}
{ // A new video arriving while a rest is being worked off goes next; one chunk only is never partial.
  const h = setup(), p = h.connect();
  p.say({ type: "score", key: "bili:a", paragraphs: long("a"), meta: {} }); await tick(); h.work(); await tick(); // a's second chunk is with the worker
  p.say({ type: "score", key: "bili:s", paragraphs: short("s"), meta: {} }); p.say({ type: "score", key: "bili:b", paragraphs: long("b"), meta: {} }); await tick();
  const order = [];
  while (h.feed.pending) { order.push(h.posted.at(-1).chunks[0][0]); h.work(); await tick(); }
  assert.deepEqual(order, ["a", "s", "b", "a", "b", "b"]);
  assert.deepEqual(p.results().map((m) => `${m.key}${m.partial ? "?" : ""}`), ["bili:a?", "bili:s", "bili:b?", "bili:a", "bili:b"]);
  // Asked again: from the cache, whole.
  p.say({ type: "score", key: "bili:a", paragraphs: long("a"), meta: {} }); assert.ok(!p.sent.at(-1).partial && p.sent.at(-1).type === "result");
  ok("a newcomer goes ahead of the rests; a text of one chunk gets one result; the whole result is what is remembered");
}
{ // Switched off between the turns: what has a first result is finished all the same; what has not started is handed back.
  const h = setup(), q = h.connect();
  for (const k of ["z", "y", "x"]) q.say({ type: "score", key: `bili:${k}`, paragraphs: long(k), meta: {} });
  await tick(); h.work(); await tick(); // z's first chunk; y's is with the worker now
  h.enable(false); await tick();
  assert.equal(q.sent.at(-1).type, "enabled"); // the page takes back what was not started (x) on this message
  const order = [];
  while (h.feed.pending) { order.push(h.posted.at(-1).chunks[0][0]); h.work(); await tick(); }
  assert.deepEqual(order, ["y", "z", "z", "y", "y"]);
  assert.deepEqual(q.results().map((m) => `${m.key}${m.partial ? "?" : ""}`), ["bili:z?", "bili:y?", "bili:z", "bili:y"]);
  const n = h.posted.length; q.say({ type: "score", key: "bili:w", paragraphs: long("w"), meta: {} }); await tick();
  assert.equal(h.posted.length, n); assert.equal(q.sent.at(-1).type, "hold"); assert.equal(h.feed.pending, 0, "nothing is left that keeps the model in memory");
  ok("switched off: a text with a first result is finished, the others are handed back, and nothing is left pending");
}
{ // The tab leaves after the first result: the text is finished and remembered, so the next page does not read the video again.
  const h = setup(), p = h.connect();
  p.say({ type: "score", key: "bili:a", paragraphs: long("a"), meta: {} }); await tick(); h.work(); await tick();
  p.close(); const sentBefore = p.sent.length;
  const fresh = h.connect(); fresh.say({ type: "peek", keys: ["bili:a"] });
  assert.ok(fresh.sent.at(-1).type === "result" && fresh.sent.at(-1).partial, "a page that asks meanwhile is told the first result");
  while (h.feed.pending) { h.work(); await tick(); }
  assert.deepEqual(fresh.results().map((m) => !!m.partial), [true, false], "and gets the whole one");
  assert.equal(p.sent.length, sentBefore);
  const later = h.connect(); later.say({ type: "peek", keys: ["bili:a"] }); assert.equal(later.sent.at(-1).type, "known");
  ok("a text with a first result is finished and remembered after its tab left; a page asking meanwhile joins it");
}
{
  const h = setup(), a = h.connect(), b = h.connect(), c = h.connect();
  a.say({ type: "score", key: "bili:a", paragraphs: long("a") });
  await tick(); h.work(); await tick();
  for (const p of [b, c]) p.say({ type: "peek", keys: ["bili:a"] });
  c.close();
  while (h.feed.pending) { h.work(); await tick(); }
  for (const p of [a, b]) assert.deepEqual(p.results().map(m => !!m.partial), [true, false]);
  assert.equal(c.results().length, 1);
  ok("a second cover peeking at a partial result does not steal the final result from the first tab");
}
{ // Asked to score a text that is already on its way: joined, not scored twice.
  const h = setup(), p = h.connect();
  p.say({ type: "score", key: "bili:a", paragraphs: long("a"), meta: {} }); await tick();
  p.say({ type: "score", key: "bili:a", paragraphs: long("a"), meta: {} }); assert.equal(p.sent.at(-1).type, "running"); // its first chunk is with the worker
  h.work(); await tick();
  p.say({ type: "score", key: "bili:a", paragraphs: long("a"), meta: {} }); assert.ok(p.sent.at(-1).partial); // its rest is
  while (h.feed.pending) { h.work(); await tick(); }
  assert.equal(h.posted.length, 3, "three chunks, each scored once"); assert.equal(p.results().filter((m) => !m.partial).length, 1);
  ok("a text asked for again while it is being scored is not scored twice");
}
{ // The worker is reset or fails during the rest: tried once more, then the first result stands. During a first chunk: an error.
  const h = setup(), p = h.connect();
  p.say({ type: "score", key: "bili:a", paragraphs: long("a"), meta: {} }); await tick(); h.work(); await tick();
  const before = h.posted.at(-1).chunks[0];
  h.feed.onWorkerReset(); await tick(); assert.equal(h.posted.at(-1).chunks[0], before, "the same chunk is posted again");
  h.feed.onWorkerReset(); await tick(); assert.equal(p.sent.at(-1).type, "partial-final"); assert.equal(h.feed.pending, 0);
  p.say({ type: "score", key: "bili:b", paragraphs: long("b"), meta: {} }); await tick(); h.work(); await tick();
  h.feed.onWorkerMessage({ type: "error", job: h.posted.at(-1).job, message: "boom" }); await tick(); assert.equal(p.sent.at(-1).type, "partial-final");
  p.say({ type: "score", key: "bili:c", paragraphs: long("c"), meta: {} }); await tick(); h.feed.onWorkerReset(); await tick(); assert.equal(p.sent.at(-1).type, "error");
  assert.deepEqual(h.usage, []);
  ok("a rest that cannot be scored leaves the first result standing");
}
{ // The rest is not started at once: the page answers a first result with its next text, and that goes first.
  const posted = [];
  const feed = initFeed({ name: "bili-feed", jobPrefix: "wait:", staged: true, restDelayMs: 80, ensureWorker: async () => {}, postToWorker: (m) => posted.push(m), bilingual: true,
    chunkStats: (r) => ({ chars: r.chars, weakChars: 0, strongChars: 0, sents: 1, flagged: 0, strong: 0 }), thresholds: () => ({ ai: 0.5, token: 0.4, strong: 0.8 }), isEnabled: () => true });
  let listener = null; const sent = [];
  onConnect({ name: "bili-feed", sender: {}, postMessage: (m) => sent.push(m), onMessage: { addListener: (fn) => { listener = fn; } }, onDisconnect: { addListener() {} } });
  const work = () => { const job = posted.at(-1); feed.onWorkerMessage({ type: "chunk", job: job.job, index: 0, ms: 5, result: { chars: job.chunks[0].length, pAi: 0.1, bodyTokens: 500, tokens: 512, sentences: [] } }); feed.onWorkerMessage({ type: "done", job: job.job }); };
  listener({ type: "score", key: "bili:a", paragraphs: long("a"), meta: {} }); await tick(); work(); await tick();
  assert.equal(posted.length, 1, "the rest waits a moment");
  await new Promise((r) => setTimeout(r, 20)); listener({ type: "score", key: "bili:b", paragraphs: long("b"), meta: {} }); await tick();
  assert.equal(posted.at(-1).chunks[0][0], "b"); work(); await tick(); assert.equal(posted.length, 2);
  await new Promise((r) => setTimeout(r, 130)); assert.equal(posted.length, 3); assert.equal(posted.at(-1).chunks[0][0], "a");
  ok("a rest starts only after a pause in which no new text came");
}
{ // A private window: what is learned for it stays in the host's memory and is never written to the record that outlives the host.
  const old = { result: { pct: 3, level: "clear" }, used: 900, at: Date.now() };
  const h = setup({ stored: { "bili:old": old } }), hidden = h.connect(true), page = h.connect();
  const finish = async () => { await tick(); while (h.feed.pending) { h.work(); await tick(); } };
  const answer = (p, key) => { p.say({ type: "peek", keys: [key] }); return p.sent.at(-1); };
  hidden.say({ type: "score", key: "bili:secret", paragraphs: long("s") }); await finish();
  hidden.say({ type: "score", key: "bili:brief", paragraphs: short("b") }); await finish();
  hidden.say({ type: "note", key: "bili:silent", status: "nosubs", label: "无字幕", tip: "这个视频没有字幕。" });
  assert.deepEqual(hidden.results().map((m) => `${m.key}${m.partial ? "?" : ""}`), ["bili:secret?", "bili:secret", "bili:brief"]);
  assert.deepEqual(h.saved, [], "nothing is written for a private window: not a result, not a note");
  // While the host runs, it is known like anything else, and what was saved earlier is known to the private window too.
  for (const key of ["bili:secret", "bili:brief", "bili:silent", "bili:old"]) assert.equal(answer(hidden, key).type, "known", key);
  assert.equal(answer(hidden, "bili:silent").status, "nosubs");
  assert.equal(answer(page, "bili:secret").type, "known"); assert.ok(answer(page, "bili:secret").result.chars > 2000);
  assert.deepEqual(h.saved, [], "being asked about it does not write it either");
  // An ordinary window is remembered as before, and its record carries nothing of the private one.
  page.say({ type: "score", key: "bili:open", paragraphs: long("o") }); await finish();
  page.say({ type: "note", key: "bili:mute", status: "nosubs" });
  assert.equal(h.saved.length, 2);
  assert.deepEqual(Object.keys(h.saved[0]), ["bili:old", "bili:open"]); assert.deepEqual(Object.keys(h.saved[1]), ["bili:old", "bili:open", "bili:mute"]);
  assert.deepEqual(h.saved[1]["bili:old"], old); assert.ok(h.saved[1]["bili:open"].result.chars > 2000);
  assert.ok(!/secret|brief|silent/.test(JSON.stringify(h.saved)));
  // A text an ordinary window asked for is saved although a private window joined it; one a private window asked for is not, although an ordinary one joined.
  page.say({ type: "score", key: "bili:both", paragraphs: long("m") }); await tick(); h.work(); await tick();
  assert.ok(answer(hidden, "bili:both").partial); await finish();
  assert.deepEqual(hidden.results().at(-1), page.results().at(-1)); assert.ok("bili:both" in h.saved.at(-1));
  hidden.say({ type: "score", key: "bili:first", paragraphs: long("f") }); await tick(); h.work(); await tick();
  page.say({ type: "score", key: "bili:first", paragraphs: long("f") }); await finish();
  assert.equal(page.results().at(-1).key, "bili:first"); assert.ok(!page.results().at(-1).partial);
  assert.equal(h.saved.length, 3); assert.ok(!("bili:first" in h.saved.at(-1)));
  // Scored for an ordinary window later (its page did not ask first): from then on it is saved like any other.
  hidden.say({ type: "note", key: "bili:later", status: "nosubs" }); assert.equal(h.saved.length, 3);
  page.say({ type: "score", key: "bili:later", paragraphs: long("l") }); await finish();
  assert.equal(h.saved.length, 4); assert.ok(h.saved.at(-1)["bili:later"].result); assert.ok(answer(hidden, "bili:later").result, "and the newer entry is the one that is known");
  // The host starts again from what was saved: the private window's videos are unknown, the others known.
  const next = setup({ stored: h.saved.at(-1) }), reader = next.connect(), again = next.connect(true);
  for (const p of [reader, again]) {
    for (const key of ["bili:secret", "bili:brief", "bili:silent", "bili:first"]) assert.equal(answer(p, key).type, "unknown", key);
    for (const key of ["bili:old", "bili:open", "bili:mute", "bili:both", "bili:later"]) assert.equal(answer(p, key).type, "known", key);
  }
  ok("a private window's results and notes are known while the host runs and are never saved");
}
{ // Without `staged` (Zhihu): one turn, one result, as before.
  const h = setup({ staged: false }), p = h.connect();
  p.say({ type: "score", key: "bili:a", paragraphs: long("a"), meta: {} }); await tick(); assert.equal(h.posted.at(-1).chunks.length, 3); h.work(); await tick();
  assert.deepEqual(p.results().map((m) => !!m.partial), [false]); assert.equal(h.timings[0].partMs, undefined);
  ok("a feed that is not staged scores a text in one turn");
}
{ // The store answers later (IndexedDB, src/cover_store.js): what a page sends meanwhile waits for it, in order, and is
  // answered from it; nothing is read or scored again for want of it. No cap and no expiry of a result; a video with
  // nothing to score is asked again after a day (statusTtlMs). Cleared while it was being read: none of it is believed.
  const realNow = Date.now;
  let clock = realNow(), resolve;
  Date.now = () => clock;
  try {
    const DAY = 86400e3, many = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`bili:v${i}`, { result: { pct: i % 100, level: "clear" }, used: 900, at: clock - 400 * DAY }]));
    many["bili:mute"] = { status: "nosubs", at: clock - DAY / 2 };
    const puts = [];
    const make = () => initFeed({ name: "bili-feed", jobPrefix: "bili:", staged: true, restDelayMs: 0, ensureWorker: async () => {}, postToWorker: () => {}, bilingual: true,
      chunkStats: () => ({ chars: 1, weakChars: 0, strongChars: 0, sents: 1, flagged: 0, strong: 0 }), thresholds: () => ({ ai: 0.5, token: 0.4, strong: 0.8 }), isEnabled: () => true,
      remember: { load: () => new Promise((r) => { resolve = r; }), put: (k, e) => puts.push([k, e]), clear: () => {}, statusTtlMs: DAY } });
    const connect = () => { const sent = []; let listener = null;
      onConnect({ name: "bili-feed", sender: { tab: { id: 1, incognito: false } }, postMessage: (m) => sent.push(m), onMessage: { addListener: (fn) => { listener = fn; } }, onDisconnect: { addListener: () => {} } });
      return { sent, say: (m) => listener(m) }; };
    const feed = make(), p = connect();
    p.say({ type: "peek", keys: ["bili:v0", "bili:v999", "bili:mute", "bili:new"] });
    p.say({ type: "note", key: "bili:new", status: "nosubs" });
    await tick();
    assert.deepEqual(p.sent.filter((m) => m.type !== "hello"), [], "nothing is answered before the store is read");
    resolve(structuredClone(many)); await tick(); await tick();
    assert.deepEqual(p.sent.filter((m) => m.type !== "hello").map((m) => `${m.key}:${m.type}`), ["bili:v0:known", "bili:v999:known", "bili:mute:known", "bili:new:unknown"], "then in order, from what was read: all thousand of it, 400 days old");
    assert.deepEqual(puts.map(([k]) => k), ["bili:new"], "the note after the peek is written");
    clock += DAY / 2 + 1;
    p.say({ type: "peek", keys: ["bili:mute", "bili:v500"] });
    assert.deepEqual(p.sent.slice(-2).map((m) => `${m.key}:${m.type}`), ["bili:mute:unknown", "bili:v500:known"], "nothing to score is asked again after a day; a result stands");
    feed.forget();
    // Cleared while the store was being read: what it gives is not believed.
    const again = make(), q = connect();
    again.forget();
    resolve(structuredClone(many)); await tick(); await tick();
    q.say({ type: "peek", keys: ["bili:v0"] });
    assert.equal(q.sent.at(-1).type, "unknown", "cleared during the read");
  } finally { Date.now = realNow; }
  ok("an IndexedDB store: pages wait for it in order; no cap, no expiry of results, a day for nothing to score; a clear during the read wins");
}
console.log(`\n${passed} passed`);
