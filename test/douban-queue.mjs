import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { makeDoubanReadGate } from "../src/douban_reads.js";
import { initFeed } from "../src/feed.js";

function mockPort(incognito = false, url = "https://movie.douban.com/subject/1/") {
  const sent = [];
  let message, disconnect;
  return {
    name: "douban-feed", sender: { url, tab: { incognito } }, sent,
    postMessage: (m) => sent.push(m),
    onMessage: { addListener: (fn) => { message = fn; } },
    onDisconnect: { addListener: (fn) => { disconnect = fn; } },
    say: (m) => message(m), close: () => disconnect(),
  };
}

const publicReview = (id) => `https://movie.douban.com/review/${id}/`;
const slot = (gate, port, id, url = publicReview(101)) => gate.message(port, { type: "slot", id, url });
const done = (gate, port, id, reply, fields = {}) => gate.message(port, { type: "slot-done", id, reply, ...fields });

{
  let warmups = 0;
  const calls = [], gate = makeDoubanReadGate({ gapMs: 5, burstGapMs: 5,
    onQueue: () => { warmups++; }, onRead: (refused) => calls.push(refused) });
  const a = mockPort(), b = mockPort(), c = mockPort();
  for (const p of [a, b, c]) gate.attach(p);
  slot(gate, a, 1);
  slot(gate, b, 2, `${publicReview(101)}?from=another-tab`);
  assert.equal(warmups, 1, "a second reader of the same review shares the first warmup");
  slot(gate, c, 3, publicReview(102));
  assert.equal(warmups, 2, "start warming while waiting, before any reply");
  assert.deepEqual(a.sent, [{ type: "gate", id: 1, go: true }]);
  assert.equal(b.sent.length, 0);
  assert.equal(c.sent.length, 0);
  const reply = { input: { scope: "full", text: "甲".repeat(220), chars: 220 } };
  done(gate, b, 2, { refused: true });
  assert.equal(calls.length, 0, "only the slot owner can complete it");
  done(gate, a, 1, reply);
  assert.deepEqual(a.sent.at(-1).reply, reply);
  assert.deepEqual(b.sent.at(-1), { type: "read-result", id: 2, reply, retry: undefined });
  await sleep(25);
  assert.deepEqual(c.sent.at(-1), { type: "gate", id: 3, go: true });
  done(gate, c, 3, { refused: true }, { refused: "站点限流" });
  slot(gate, a, 4, publicReview(103));
  assert.ok(a.sent.at(-1).paused.until > Date.now());
  assert.equal(b.sent.at(-1).type, "gate-paused");
  assert.deepEqual(calls, [false, true]);
  assert.equal(warmups, 2, "a paused origin starts no warmup");
  console.log("Douban joins a shared anonymous read, counts it once, and pauses every client when refused.");
}

{
  const calls = [], gate = makeDoubanReadGate({ gapMs: 5, burstGapMs: 5, onRead: (refused) => calls.push(refused) });
  const owner = mockPort(), waiter = mockPort(), quiet = mockPort(true);
  slot(gate, owner, 1);
  slot(gate, waiter, 2);
  gate.message(owner, { type: "read-withdraw", id: 1 });
  assert.deepEqual(waiter.sent.at(-1), { type: "read-result", id: 2, retry: true });
  slot(gate, waiter, 3);
  slot(gate, quiet, 4);
  done(gate, owner, 1, { refused: true });
  assert.equal(waiter.sent.at(-1).id, 3);
  assert.equal(quiet.sent.length, 0);
  done(gate, waiter, 3, {});
  await sleep(25);
  assert.deepEqual(quiet.sent, [{ type: "gate", id: 4, go: true }]);
  done(gate, quiet, 4, {});
  assert.deepEqual(calls, [false]);
  console.log("Douban returns an unused slot, ignores stale completions and keeps private read sharing separate.");
}

function scoring(staged = false) {
  const posted = [], times = [];
  const feed = initFeed({
    name: "douban-feed", jobPrefix: "douban:", isEnabled: () => true, bilingual: true, staged, restDelayMs: 0,
    ensureWorker: async () => {}, postToWorker: (m) => posted.push(m),
    scoreIdentity: (chunks, meta) => JSON.stringify([meta.scope, chunks]),
    thresholds: () => ({ ai: 0.5 }), chunkStats: (r) => ({ chars: r.bodyTokens, weakChars: 0, strongChars: 0, sents: 1, flagged: 0, strong: 0 }),
    onTiming: (r) => times.push(r),
  });
  const connect = (quiet) => { const p = mockPort(quiet); feed.attachPort(p); return p; };
  const ask = (p, key, c = "甲", scope = "full") => p.say({ type: "score", key, paragraphs: [c.repeat(225)], meta: { scope } });
  const start = (job) => feed.onWorkerMessage({ type: "started", job });
  const finish = (job) => {
    posted.find((m) => m.type === "score" && m.job === job).chunks.forEach((text, index) => {
      feed.onWorkerMessage({ type: "chunk", job, index, ms: 75, result: { bodyTokens: text.length, tokens: text.length, pAi: 0 } });
    });
    feed.onWorkerMessage({ type: "done", job });
  };
  return { posted, times, feed, connect, ask, start, finish };
}

{
  const h = scoring(), a = h.connect(), b = h.connect(), c = h.connect();
  h.ask(a, "a");
  h.ask(b, "b");
  await Promise.resolve();
  const { job } = h.posted[0];
  h.start(job);
  h.finish(job);
  assert.equal(h.posted.length, 1);
  assert.equal(a.sent.at(-1).key, "a");
  assert.equal(b.sent.at(-1).key, "b");
  assert.ok([a, b].every((p) => p.sent.at(-1).type === "result" && !p.sent.at(-1).partial));
  assert.deepEqual(h.times.map((r) => [r.inferMs, r.reuse]), [[75, undefined], [0, "shared"]]);
  h.ask(c, "c");
  assert.equal(c.sent.at(-1).key, "c");
  assert.equal(h.times.at(-1).reuse, "cache");
  for (const [p, key, letter, scope] of [[c, "changed", "乙", "full"], [c, "excerpt", "甲", "excerpt"], [h.connect(true), "private", "甲", "full"]]) {
    h.ask(p, key, letter, scope);
    await Promise.resolve();
    h.finish(h.posted.at(-1).job);
  }
  assert.equal(h.posted.length, 4);
  assert.equal(h.times.length, 5);
  console.log("Douban scores matching text once across ports, separates scopes and edits, and omits private timings.");
}

{
  const h = scoring(), a = h.connect(), b = h.connect();
  h.ask(a, "offscreen");
  await Promise.resolve();
  const first = h.posted[0];
  a.say({ type: "score-withdraw", key: "offscreen" });
  assert.deepEqual(h.posted.at(-1), { type: "cancel", job: first.job });
  h.ask(b, "visible");
  h.feed.onWorkerMessage({ type: "cancelled", job: first.job });
  await Promise.resolve();
  const second = h.posted.at(-1);
  assert.notEqual(second.job, first.job);
  h.start(second.job);
  b.close();
  assert.equal(h.posted.at(-1).type, "score");
  h.finish(second.job);
  assert.equal(h.feed.pending, 0);
  console.log("Douban withdraws jobs waiting behind the shared worker and lets running jobs finish.");
}

const longText = ["甲".repeat(1200), "乙".repeat(6000)];
const askLong = (port, key) => port.say({ type: "score", key, paragraphs: longText, meta: { scope: "full" } });

{
  const h = scoring((text) => text.length > 6000), a = h.connect(), b = h.connect(), late = h.connect(), short = h.connect();
  askLong(a, "first");
  askLong(b, "duplicate");
  await Promise.resolve();
  const first = h.posted.at(-1);
  assert.deepEqual(first.chunks, [longText[0]]);
  h.start(first.job);
  h.ask(short, "visible-short");
  h.finish(first.job);
  for (const [p, key] of [[a, "first"], [b, "duplicate"]]) {
    assert.equal(p.sent.at(-1).key, key);
    assert.equal(p.sent.at(-1).partial, true);
  }
  askLong(late, "later");
  assert.equal(late.sent.at(-1).partial, true);
  await Promise.resolve();
  const next = h.posted.at(-1);
  assert.equal(next.chunks[0].length, 225);
  h.finish(next.job);
  assert.equal(short.sent.at(-1).type, "result");
  while (h.feed.pending) {
    await Promise.resolve();
    const remainder = h.posted.at(-1);
    assert.equal(remainder.chunks.length, 1);
    h.finish(remainder.job);
  }
  assert.equal(h.posted.length, 7);
  for (const p of [a, b, late]) {
    assert.equal(p.sent.at(-1).result.chars, 7200);
    assert.equal(p.sent.at(-1).partial, undefined);
  }
  assert.ok(h.times.some((r) => r.chunks === 6 && Number.isFinite(r.partMs)));
  console.log("Douban shares both stages across tabs, runs a new badge before remainders, and computes the whole review once.");
}

{
  const h = scoring(true), a = h.connect(), b = h.connect();
  askLong(a, "scrolled-away");
  await Promise.resolve();
  h.finish(h.posted.at(-1).job);
  await Promise.resolve();
  const before = h.posted.at(-1);
  a.say({ type: "score-withdraw", key: "scrolled-away" });
  assert.deepEqual(h.posted.at(-1), { type: "cancel", job: before.job });
  h.feed.onWorkerMessage({ type: "cancelled", job: before.job });
  assert.equal(h.feed.pending, 0);
  askLong(b, "back-on-screen");
  assert.equal(b.sent.at(-1).partial, true);
  await Promise.resolve();
  const resumed = h.posted.at(-1);
  assert.deepEqual(resumed.chunks, ["乙".repeat(1200)]);
  h.feed.onWorkerMessage({ type: "error", job: resumed.job, message: "fixture failure" });
  assert.equal(b.sent.at(-1).type, "partial-final");
  assert.equal(h.feed.pending, 0);
  console.log("Douban pauses a review with no active readers, resumes from existing work, and preserves its preview on failure.");
}

{
  let now = 0;
  let warmups = 0;
  const gate = makeDoubanReadGate({ now: () => now, gapMs: 1, burstGapMs: 1, onQueue: () => { warmups++; } });
  const a = mockPort(), b = mockPort(), privateTab = mockPort(true);
  const reply = { input: { text: "甲".repeat(300), scope: "full", chars: 300 } };
  slot(gate, a, 1);
  done(gate, a, 1, reply);
  slot(gate, b, 2, publicReview(101) + "?from=list");
  assert.deepEqual(b.sent.at(-1), { type: "read-result", id: 2, reply });
  assert.equal(warmups, 1, "a recently read review does not trigger another warmup");
  now += 10;
  slot(gate, privateTab, 3);
  assert.equal(privateTab.sent.at(-1).type, "gate");
  done(gate, privateTab, 3, reply);
  now += 10;
  slot(gate, privateTab, 4);
  assert.equal(privateTab.sent.at(-1).type, "gate");
  done(gate, privateTab, 4, {});
  now += 120001;
  slot(gate, b, 5);
  assert.equal(b.sent.at(-1).type, "gate");
  done(gate, b, 5, { fallback: true });
  now += 10;
  slot(gate, b, 6);
  assert.equal(b.sent.at(-1).type, "gate");
  done(gate, b, 6, {});
  console.log("Douban reuses recent full reads without a slot, expires them and excludes private windows and fallbacks.");
}

{
  const book = "https://book.douban.com", music = "https://music.douban.com";
  const a = mockPort(false, book + "/subject/1/"), b = mockPort(false, music + "/subject/1/");
  const queued = mockPort(false, book + "/subject/2/");
  let saved;
  const options = { gapMs: 10, burstGapMs: 10, load: () => saved, save: state => { saved = state; } };
  const gate = makeDoubanReadGate(options);
  for (const port of [a, b, queued]) gate.attach(port);
  slot(gate, a, 1, music + "/review/1/");
  assert.deepEqual(a.sent.at(-1).reply, {}, "cross-origin slot rejected");
  slot(gate, a, 2, book + "/review/1/");
  slot(gate, queued, 3, book + "/review/2/");
  slot(gate, b, 4, music + "/review/1/");
  assert.equal(a.sent.at(-1).go, true);
  assert.equal(b.sent.length, 0, "one request across origins");
  done(gate, a, 2, { refused: true }, { refused: "限流" });
  assert.ok(queued.sent.at(-1).paused.until > Date.now());
  assert.equal(b.sent.length, 0, "the shared gap still applies after refusal");
  await sleep(35);
  assert.equal(b.sent.at(-1).go, true);
  done(gate, b, 4, {});
  const restarted = makeDoubanReadGate(options);
  assert.ok(restarted.hello(a).pause);
  assert.equal(restarted.hello(b).pause, null);
  const legacy = makeDoubanReadGate({ load: () => ({ until: Date.now() + 60000 }) });
  assert.ok(legacy.hello(mockPort()).pause);
  assert.equal(legacy.hello(a).pause, null);
  console.log("Per-origin backoff survives restart and migration while Douban shares one read budget.");
}
