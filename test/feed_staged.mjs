// The model host's queue with `staged` on (Bilibili): first chunks go ahead, the rest of each text follows.
import assert from "node:assert/strict";

let passed = 0; const ok = (name) => { passed++; console.log(`ok - ${name}`); };
let onConnect = null;
globalThis.chrome = { runtime: { onConnect: { addListener: (fn) => { onConnect = fn; } } }, tabs: { query: async () => [] } };
const { initFeed } = await import("../src/feed.js");
const tick = () => new Promise((r) => setTimeout(r, 0));
const long = (c) => Array.from({ length: 12 }, () => `${c}这是一段用来测试的中文字幕,讲的是图书馆每天早上开门以后的事情。`.repeat(6)); // about 2400 characters: three chunks
const short = (c) => [`${c}这是一段用来测试的中文字幕,讲的是图书馆每天早上开门以后的事情。`.repeat(14)];

function setup({ staged = true } = {}) {
  const posted = [], timings = []; let enabled = true;
  const feed = initFeed({ name: "bili-feed", jobPrefix: "bili:", staged, restDelayMs: 0, ensureWorker: async () => {}, postToWorker: (m) => posted.push(m), bilingual: true,
    chunkStats: (r) => ({ chars: r.chars, weakChars: r.weak, strongChars: 0, sents: 1, flagged: r.weak ? 1 : 0, strong: 0 }), thresholds: () => ({ ai: 0.5, token: 0.4, strong: 0.8 }),
    isEnabled: () => enabled, onTiming: (t) => timings.push(t) });
  const connect = () => { const sent = []; let listener = null, gone = null;
    onConnect({ name: "bili-feed", sender: { tab: { id: 1 } }, postMessage: (m) => sent.push(m), onMessage: { addListener: (fn) => { listener = fn; } }, onDisconnect: { addListener: (fn) => { gone = fn; } } });
    return { sent, say: (m) => listener(m), close: () => gone(), results: () => sent.filter((m) => m.type === "result") }; };
  // The worker: answers the job last posted, chunk by chunk. `weak` of a chunk is its index in the whole text, to tell the turns apart.
  const work = (weakOf = () => 0) => { const job = posted.at(-1); job.chunks.forEach((c, i) => feed.onWorkerMessage({ type: "chunk", job: job.job, index: i, ms: 100, result: { chars: c.length, weak: weakOf(c), pAi: 0.1, bodyTokens: 500, tokens: 512, sentences: [] } })); feed.onWorkerMessage({ type: "done", job: job.job }); };
  return { feed, posted, timings, connect, work, enable: (on) => { enabled = on; feed.setEnabled(on); } };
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
{ // Switched off between the turns: the rest waits and is finished when the switch comes back. A tab that left is forgotten.
  const h = setup(), p = h.connect(), q = h.connect();
  q.say({ type: "score", key: "bili:z", paragraphs: long("z"), meta: {} }); q.say({ type: "score", key: "bili:y", paragraphs: long("y"), meta: {} }); await tick();
  h.work(); await tick(); // z's first chunk; y's is with the worker now
  h.enable(false); h.work(); await tick(); // y's first chunk comes back while switched off
  assert.deepEqual(q.results().map((m) => !!m.partial), [true, true]);
  const n = h.posted.length; await tick(); assert.equal(h.posted.length, n, "nothing is started while switched off"); assert.equal(h.feed.pending, 2);
  h.enable(true); await tick(); assert.equal(h.posted.length, n + 1); h.work(); await tick(); h.work(); await tick();
  assert.deepEqual(q.results().map((m) => `${m.key}${m.partial ? "?" : ""}`), ["bili:z?", "bili:y?", "bili:z"]);
  p.say({ type: "score", key: "bili:a", paragraphs: long("a"), meta: {} }); await tick(); // waits for y's chunk, which is with the worker
  q.close(); h.work(); await tick(); // it comes back for a tab that left: a's first chunk is next, and y is not gone on with
  const order = [];
  while (h.feed.pending) { order.push(h.posted.at(-1).chunks[0][0]); h.work(); await tick(); }
  assert.deepEqual(order, ["a", "a", "a"]);
  assert.deepEqual(p.results().map((m) => !!m.partial), [true, false]); assert.equal(h.feed.pending, 0);
  ok("a rest waits while detection is switched off, and is dropped with its tab");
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
{ // Without `staged` (Zhihu): one turn, one result, as before.
  const h = setup({ staged: false }), p = h.connect();
  p.say({ type: "score", key: "bili:a", paragraphs: long("a"), meta: {} }); await tick(); assert.equal(h.posted.at(-1).chunks.length, 3); h.work(); await tick();
  assert.deepEqual(p.results().map((m) => !!m.partial), [false]); assert.equal(h.timings[0].partMs, undefined);
  ok("a feed that is not staged scores a text in one turn");
}
console.log(`\n${passed} passed`);
