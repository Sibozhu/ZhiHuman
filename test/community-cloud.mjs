// The cloud collector path of the statistics outbox: nothing leaves before a yes, turning it off deletes
// everything, the per-post experiment exists only in builds made for it, and a refused or half-withdrawn batch is
// neither lost nor counted twice. The collector is a stand-in that enforces the real one's format.
import assert from "node:assert/strict";
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const URL_ = "https://script.google.com/macros/s/AKfycb" + "x".repeat(40) + "/exec";
globalThis.__PULSE_URL__ = URL_;
// Two copies of the module: the store build (no per-post reports) and a test build made with PULSE_DETAIL=1.
globalThis.__PULSE_DETAIL__ = false;
const store = await import("../src/community.js?store");
globalThis.__PULSE_DETAIL__ = true;
const test = await import("../src/community.js?detail");
const { SHARE, QUEUE, SAMPLE, DAY, LIMITS } = store;
assert.deepEqual([SHARE, QUEUE, SAMPLE], ["share-cloud-v4", "outbox-cloud-v4", "post-comparison-v1"]);
let time = Date.UTC(2026, 11, 15, 12);
const now = () => time;
const queue = () => JSON.parse(mem.get(QUEUE) ?? "null");
const sample = { type: "answer", id: "12345", action: "collapsed", score: 10, topic: "科技", likes: 3 };

// A collector that keeps receipts the way the real one does.
function collector(replies = []) {
  const seen = new Map(), calls = [];
  const send = async (url, opts) => {
    assert.equal(url, URL_);
    assert.deepEqual([opts.method, opts.credentials, opts.redirect, opts.headers["Content-Type"]], ["POST", "omit", "follow", "text/plain;charset=UTF-8"]);
    const b = JSON.parse(opts.body);
    calls.push(b);
    const forced = replies.shift();
    if (forced === "lost") { seen.set(b.id, opts.body); throw Error("reply lost"); }
    if (forced) return Response.json(forced);
    const keys = Object.keys(b).sort().join();
    const ok = b.schema === 4 ? keys === "activeDays,chars,detections,id,install,manual,schema,scores" :
      b.schema === 5 && keys === "activeDays,chars,detections,id,install,manual,samples,schema,scores" && b.samples.length >= 1;
    if (!ok || b.detections > LIMITS.detections || b.chars > LIMITS.chars || b.activeDays > LIMITS.activeDays) return Response.json({ error: "invalid" });
    if (seen.has(b.id)) return Response.json(seen.get(b.id) === opts.body ? { id: b.id } : { error: "conflict" });
    seen.set(b.id, opts.body);
    return Response.json({ id: b.id, received: b.samples?.length ?? 0, groups: (b.samples ?? []).map(() => null) });
  };
  return { send, calls, seen };
}

// 1. Before a choice, and after a no, nothing is counted and nothing is sent.
{
  const c = collector(), box = store.outbox(URL_, c.send, now);
  assert.deepEqual([store.choice(), store.sharing()], [null, false]);
  for (let i = 0; i < 9; i++) box.add(300, 50);
  time += 3 * DAY;
  await box.flush();
  assert.deepEqual([mem.has(QUEUE), c.calls.length], [false, 0], "undecided: no queue, no installation id, no request");
  mem.set(SHARE, "0");
  box.add(300, 50);
  await box.flush();
  assert.deepEqual([store.choice(), mem.has(QUEUE), c.calls.length], [false, false, 0]);
}

// 2. After a yes: first batch a day later, never sooner; five detections at least; one batch a day.
{
  mem.clear(); mem.set(SHARE, "1");
  const c = collector(), box = store.outbox(URL_, c.send, now);
  for (let i = 0; i < 4; i++) box.add(300, 50);
  const first = queue().next;
  assert.ok(first - time >= DAY && first - time <= DAY + 3600000, "the store build waits a day");
  time = first + 1;
  await box.flush();
  assert.equal(c.calls.length, 0, "fewer than five detections are never sent");
  box.add(300, 50, true);
  await box.flush();
  assert.equal(c.calls.length, 1);
  const b = c.calls[0];
  assert.deepEqual([b.schema, b.detections, b.manual, b.chars, b.activeDays, b.scores[50], Object.keys(b).length], [4, 5, 1, 1500, 2, 5, 8]);
  assert.deepEqual([queue().batch, queue().received, queue().next], [undefined, 5, time + DAY]);
  // The store build has no per-post reports at all, whatever the storage says.
  mem.set(SAMPLE, "1");
  assert.equal(store.detailed(), false);
  for (let i = 0; i < 5; i++) box.add(300, 50);
  box.observe(sample);
  assert.equal(queue().pending.samples, undefined);
  time += DAY;
  await box.flush();
  assert.deepEqual([c.calls.length, c.calls[1].schema, c.calls[1].samples, c.calls[1].install], [2, 4, undefined, b.install]);
  // Turning sharing off deletes the queue and the installation id at once.
  for (let i = 0; i < 5; i++) box.add(300, 50);
  mem.set(SHARE, "0");
  await box.flush();
  assert.equal(mem.has(QUEUE), false);
  mem.set(SHARE, "1");
  for (let i = 0; i < 5; i++) box.add(300, 50);
  time += 2 * DAY;
  await box.flush();
  assert.notEqual(c.calls[2].install, b.install, "sharing again starts with a new random id");
}

// 3. Ceilings: counting stops where the collector would refuse.
{
  mem.clear(); mem.set(SHARE, "1");
  const box = store.outbox(URL_, collector().send, now);
  box.add(LIMITS.each + 1, 50);
  assert.equal(queue(), null, "one text above the per-item ceiling is not counted");
  for (let i = 0; i < LIMITS.detections + 50; i++) box.add(10, 50);
  assert.equal(queue().pending.detections, LIMITS.detections);
  mem.delete(QUEUE);
  box.add(LIMITS.each, 1);
  for (let i = 0; i < 200; i++) box.add(LIMITS.each, 2);
  assert.ok(queue().pending.chars <= LIMITS.chars && queue().pending.detections === LIMITS.chars / LIMITS.each);
  mem.delete(QUEUE);
  for (let d = 0; d < 40; d++) { box.add(10, 50); time += DAY; }
  assert.deepEqual([queue().pending.activeDays, queue().pending.detections], [LIMITS.activeDays, LIMITS.activeDays]);
}

// 4. Failures: a lost reply is retried with the same batch and counted once; back-off grows; "limited", "quota"
// and "invalid" are honoured.
{
  mem.clear(); mem.set(SHARE, "1");
  const c = collector(["lost", { error: "quota" }]);
  const box = store.outbox(URL_, c.send, now);
  for (let i = 0; i < 5; i++) box.add(300, 50);
  time = queue().next;
  await assert.rejects(box.flush(), /reply lost/);
  assert.equal(queue().next, time + 120000, "first retry after two minutes");
  box.add(300, 60);
  time += 119999; await box.flush(); assert.equal(c.calls.length, 1);
  time += 1; await box.flush();
  assert.deepEqual([c.calls.length, c.calls[1], queue().next], [2, c.calls[0], time + 3600000], "quota: the same batch waits an hour");
  time += 3600000;
  const limited = { error: "limited", retryAt: time + 5 * 3600000 };
  await store.outbox(URL_, async () => Response.json(limited), now).flush();
  assert.equal(queue().next, limited.retryAt + 30000, "limited: wait until the collector says so");
  time = queue().next;
  const again = collector(); again.seen.set(c.calls[0].id, JSON.stringify(c.calls[0]));
  await store.outbox(URL_, again.send, now).flush();
  assert.deepEqual([queue().batch, queue().received, queue().pending.detections], [undefined, 5, 1], "confirmed as a replay, the later detection waits for the next batch");
  // A batch the collector will never take is dropped instead of being sent for a week.
  for (let i = 0; i < 5; i++) box.add(300, 50);
  time = queue().next;
  const refusing = collector([{ error: "invalid" }]);
  await store.outbox(URL_, refusing.send, now).flush();
  assert.deepEqual([queue().batch, refusing.calls.length], [undefined, 1]);
  // Seven days without an answer and the batch is given up, before the collector could forget its receipt.
  for (let i = 0; i < 5; i++) box.add(300, 50);
  time = queue().next;
  const down = async () => new Response("", { status: 503 });
  await store.outbox(URL_, down, now).flush();
  const frozen = queue().batch.id;
  time += 7 * DAY + 1;
  await store.outbox(URL_, down, now).flush();
  assert.notEqual(queue().batch?.id, frozen);
}

// 4b. Two clocks. The collector's need not agree with this computer's, and this one may have been wrong for a
// while. Neither may turn "once a day" into "once a minute", hold the queue for months, or keep a batch waiting
// until the collector has forgotten it.
{
  const HORIZON = DAY + 2 * 3600000, real = time;
  // "limited" until a moment that has already passed here: back off, do not ask again every minute.
  mem.clear(); mem.set(SHARE, "1");
  let asked = 0;
  const past = store.outbox(URL_, async () => (asked++, Response.json({ error: "limited", retryAt: time - 20 * 3600000 })), now);
  for (let i = 0; i < 5; i++) past.add(300, 50);
  time = queue().next;
  const gaps = [];
  for (let i = 0; i < 12; i++) { await past.flush(); gaps.push(queue().next - time); time = queue().next; }
  assert.deepEqual([asked, gaps.slice(0, 4), gaps.at(-1)], [12, [120000, 240000, 480000, 960000], 6 * 3600000]);
  // … and until a moment far ahead: a day and a bit at most.
  await store.outbox(URL_, async () => Response.json({ error: "limited", retryAt: time + 400 * DAY }), now).flush();
  assert.equal(queue().next, time + HORIZON);

  // The queue was started while the clock ran a year fast. Once the clock is right, it goes out within a day.
  mem.clear(); mem.set(SHARE, "1"); time = real + 365 * DAY;
  const c = collector(), late = store.outbox(URL_, c.send, now);
  for (let i = 0; i < 5; i++) late.add(300, 50);
  time = real;
  late.add(300, 50);
  await late.flush();
  assert.deepEqual([c.calls.length, queue().next], [0, real + HORIZON]);
  time = queue().next;
  await late.flush();
  assert.deepEqual([c.calls.length, c.calls[0].detections, c.calls[0].activeDays, queue().batch], [1, 6, 2, undefined], "the day counted after the correction is a day of its own");

  // A batch frozen under a fast clock whose reply was lost is sent again soon, not when that clock said, which
  // would be after the collector's fourteen days.
  mem.clear(); mem.set(SHARE, "1"); time = real + 20 * DAY;
  const d = collector(["lost"]), box = store.outbox(URL_, d.send, now);
  for (let i = 0; i < 5; i++) box.add(300, 50);
  time = queue().next;
  await assert.rejects(box.flush(), /reply lost/);
  time = real;
  await box.flush();
  assert.deepEqual([d.calls.length, queue().next, queue().frozen], [1, real + HORIZON, real]);
  time = queue().next;
  await box.flush();
  assert.deepEqual([d.calls.length, d.calls[1].id, queue().batch, queue().received], [2, d.calls[0].id, undefined, 5]);
  time = real + 30 * DAY;
}

// 5. The test build: per-post reports ride along only when switched on, and switching them off withdraws them
// from this computer without losing or double-counting the batch they were in.
{
  mem.clear(); mem.set(SHARE, "1");
  const c = collector(), box = test.outbox(URL_, c.send, now);
  for (let i = 0; i < 5; i++) box.add(300, 50);
  box.observe(sample);
  assert.equal(queue().pending.samples, undefined, "off by default");
  mem.set(SAMPLE, "1");
  box.observe(sample);
  box.observe({ ...sample, id: "7", title: "not allowed" });
  box.observe({ ...sample, action: "expanded", likes: null }, true);
  assert.deepEqual(queue().pending.samples, [{ ...sample, action: "expanded" }]);
  time = queue().next;
  await box.flush();
  assert.deepEqual([c.calls[0].schema, c.calls[0].samples.length, queue().comparisons.length, queue().comparisons[0].group, queue().receivedDetails], [5, 1, 1, null, 1]);
  // (a) The reply got lost, then the user switched the experiment off: the stripped batch is answered "conflict",
  //     which means the collector already has it. Nothing is counted twice and nothing stays on this computer.
  const d = collector(["lost"]);
  const box2 = test.outbox(URL_, d.send, now);
  for (let i = 0; i < 5; i++) box2.add(300, 50);
  box2.observe({ ...sample, id: "99" });
  time = queue().next;
  await assert.rejects(box2.flush(), /reply lost/);
  mem.set(SAMPLE, "0");
  test.discardDetails();
  assert.deepEqual([queue().comparisons, queue().batch.samples, queue().batch.schema, queue().batch.id], [undefined, undefined, 4, d.calls[0].id]);
  time = queue().next;
  await box2.flush();
  assert.deepEqual([d.calls.length, d.calls[1].samples, queue().batch, queue().received], [2, undefined, undefined, 5]);
  assert.equal(d.seen.size, 1, "one receipt: counted once");
  // (b) Never delivered, then switched off: only the counts go in.
  mem.set(SAMPLE, "1");
  const e = collector([{ error: "quota" }]);
  const box3 = test.outbox(URL_, e.send, now);
  for (let i = 0; i < 5; i++) box3.add(300, 50);
  box3.observe({ ...sample, id: "100" });
  time = queue().next;
  await box3.flush();
  mem.set(SAMPLE, "0");
  time = queue().next;
  await box3.flush();
  assert.deepEqual([e.calls.length, e.calls[0].schema, e.calls[1].schema, e.calls[1].samples, e.calls[1].id, queue().batch], [2, 5, 4, undefined, e.calls[0].id, undefined]);
  assert.equal(JSON.stringify(queue()).includes("100"), false, "no trace of the post id is left");
}
console.log("Cloud statistics: opt-in only, ceilings, retries, give-up, and withdrawal of per-post reports passed.");
