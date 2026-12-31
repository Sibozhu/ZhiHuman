// The cloud collector path of the statistics outbox: the counts are on until switched off, the first batch is due
// half an hour after the first counted detection and leaves once it holds five, later ones a day apart, switching
// them off deletes everything, post records need their own yes and are withdrawn without losing
// or double-counting the batch they were in, and a build without a collector does nothing. The collector is a
// stand-in that enforces the real one's format.
import assert from "node:assert/strict";
import { acceptablePosts, inWindow, validRecord } from "../src/post_record.js";
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const URL_ = "https://script.google.com/macros/s/AKfycb" + "x".repeat(40) + "/exec";
// Two copies of the module: a build without a collector, and the store build.
globalThis.__PULSE_URL__ = "";
const bare = await import("../src/community.js?bare");
globalThis.__PULSE_URL__ = URL_;
const store = await import("../src/community.js?store");
const { SHARE, QUEUE, POSTS, NOTICE, DAY, LIMITS } = store;
assert.deepEqual([SHARE, QUEUE, POSTS, NOTICE], ["share-cloud-v4", "outbox-cloud-v4", "share-posts-v1", "stats-notice-v2"]);
let time = Date.UTC(2026, 11, 15, 12);
const now = () => time;
const queue = () => JSON.parse(mem.get(QUEUE) ?? "null");
const build = { v: "0.23.0", model: "laya-test-023", th: [0.5, 0.4, 0.8] };
const record = (id, more = {}) => ({ p: "zhihu", t: "answer", id: String(id), title: "一个问题", author: { id: "someone", name: "某人" }, n: { like: 12000, comment: 3 }, approx: ["like"],
  s: 40, c: 300, scope: "full", where: "list", fp: "ab".repeat(12), day: Math.floor(time / DAY), ...more });

// A collector that keeps receipts the way the real one does, and says how many post records of a batch it stored
// (`skip` says which it leaves out: a list of posts not to record; records about a day outside the window it leaves
// out by themselves, and stores the rest of the batch).
function collector(replies = [], skip = () => false) {
  const seen = new Map(), calls = [], stored = new Map();
  const send = async (url, opts) => {
    assert.equal(url, URL_);
    assert.deepEqual([opts.method, opts.credentials, opts.redirect, opts.headers["Content-Type"]], ["POST", "omit", "follow", "text/plain;charset=UTF-8"]);
    const b = JSON.parse(opts.body);
    calls.push(b);
    const forced = replies.shift();
    if (forced === "lost") { seen.set(b.id, opts.body); if (b.schema === 6) stored.set(b.id, b.posts.filter((r) => !skip(r) && inWindow(r, time)).length); throw Error("reply lost"); }
    if (forced) return Response.json(forced);
    if ("lastDay" in b) assert.ok(Number.isSafeInteger(b.lastDay) && b.lastDay >= 0 && b.lastDay <= 1000000);
    const keys = Object.keys(b).filter(k => k !== "lastDay" && k !== "daily" && k !== "platforms").sort().join();
    const ok = b.schema === 4 ? keys === "activeDays,chars,detections,id,install,manual,schema,scores" :
      b.schema === 6 && keys === "activeDays,builds,chars,detections,id,install,manual,posts,schema,scores" && acceptablePosts(b.posts, b.builds, b.detections, time);
    if (!ok || b.detections < store.MIN_DETECTIONS || b.detections > LIMITS.detections || b.chars > LIMITS.chars || b.activeDays > LIMITS.activeDays) return Response.json({ error: "invalid" });
    const answer = () => (b.schema === 6 ? { id: b.id, received: stored.get(b.id) } : { id: b.id });
    if (seen.has(b.id)) return Response.json(seen.get(b.id) === opts.body ? answer() : { error: "conflict" });
    seen.set(b.id, opts.body);
    if (b.schema === 6) stored.set(b.id, b.posts.filter((r) => !skip(r) && inWindow(r, time)).length);
    return Response.json(answer());
  };
  return { send, calls, seen };
}

// 1. A build without a collector does nothing, whatever the storage says. After a no, nothing is counted or sent.
{
  const c = collector(), none = bare.outbox(bare.endpoint, c.send, now);
  assert.deepEqual([bare.endpoint, bare.choice(), bare.sharing(), bare.posting()], ["", null, false, false]);
  mem.set(bare.SHARE, "1"); mem.set(bare.POSTS, "1");
  assert.deepEqual([bare.sharing(), bare.posting()], [false, false]);
  for (let i = 0; i < 9; i++) none.add(300, 50);
  none.post(record(1), build);
  time += 3 * DAY;
  await none.flush();
  assert.deepEqual([mem.has(bare.QUEUE), mem.has(QUEUE), c.calls.length], [false, false, 0], "no collector: no queue, no installation id, no request");
  mem.clear(); mem.set(SHARE, "0");
  const box = store.outbox(URL_, c.send, now);
  for (let i = 0; i < 9; i++) box.add(300, 50);
  time += 3 * DAY;
  await box.flush();
  assert.deepEqual([store.choice(), store.sharing(), mem.has(QUEUE), c.calls.length], [false, false, false, 0], "after a no: no queue, no installation id, no request");
}

// 2. Nobody chose: the counts are on, post records are not. The first batch is due half an hour after the first
// counted detection and never leaves sooner; it holds five detections at least: with fewer at half an hour it waits,
// and the fifth makes it due at once (the model host's alarm, dueAt). Then one batch a day; nothing after switching off.
{
  mem.clear();
  const c = collector(), box = store.outbox(URL_, c.send, now);
  assert.deepEqual([store.choice(), store.sharing(), store.postsChoice(), store.posting()], [null, true, null, false]);
  assert.equal(store.MIN_DETECTIONS, 5);
  const start = time;
  for (let i = 0; i < 3; i++) box.add(300, 50);
  const first = queue().next;
  assert.equal(first - start, 30 * 60000, "the first batch is due half an hour after the first counted detection");
  assert.equal(store.dueAt(queue()), null, "fewer than five: no alarm");
  assert.equal(queue().install, undefined, "no installation id before a batch is made");
  time = first - 1;
  box.add(300, 50, true);
  await box.flush();
  assert.equal(c.calls.length, 0, "nothing leaves within half an hour of the first counted detection");
  assert.equal(queue().next, first, "later detections do not move the first batch");
  // Half an hour has passed with four: the batch waits, and no alarm stands for it.
  time = first + 1;
  await box.flush();
  assert.deepEqual([c.calls.length, queue().pending.detections, queue().next, store.dueAt(queue())], [0, 4, first, null], "four at half an hour: it waits");
  time = first + 3 * 3600000;
  await box.flush();
  assert.equal(c.calls.length, 0, "and goes on waiting while there are four");
  // The fifth, hours later: the alarm is due at once (offscreen.js never sets one sooner than half a minute ahead), and
  // the next check sends the five.
  box.add(300, 50);
  assert.equal(store.dueAt(queue()), first, "the fifth makes the first batch due at once");
  time += 30000;
  await box.flush();
  assert.equal(c.calls.length, 1);
  const b = c.calls[0];
  assert.deepEqual([b.schema, b.detections, b.manual, b.chars, b.activeDays, b.scores[50], Object.keys(b).length], [4, 5, 1, 1500, 1, 5, 10]);
  assert.deepEqual([queue().batch, queue().received], [undefined, 5]);
  // The next one a day and a random part of six hours later, never at the same hour every day, and never sooner
  // than a day and half a minute (the collector takes one a day).
  assert.ok(queue().next - time >= DAY + 30000 && queue().next - time <= DAY + 6 * 3600000, `due ${queue().next - time} ms after the delivery`);
  // Nothing more before that, however many detections there are.
  for (let i = 0; i < 4; i++) box.add(300, 50);
  time = queue().next - 1;
  await box.flush();
  assert.equal(c.calls.length, 1);
  // Post records were not agreed to: none is kept, and the batch is the plain counts.
  time++;
  box.add(300, 50);
  box.post(record(1), build);
  assert.equal(queue().pending.posts, undefined);
  await box.flush();
  assert.deepEqual([c.calls.length, c.calls[1].schema, c.calls[1].posts, c.calls[1].install], [2, 4, undefined, b.install]);
  // Turning the counts off deletes the queue and the installation id at once, and nothing is sent afterwards.
  for (let i = 0; i < 5; i++) box.add(300, 50);
  mem.set(SHARE, "0");
  assert.equal(store.dueAt(queue()), null, "off: no alarm");
  await box.flush();
  assert.equal(mem.has(QUEUE), false);
  for (let i = 0; i < 9; i++) box.add(300, 50);
  time += 3 * DAY;
  await box.flush();
  assert.deepEqual([mem.has(QUEUE), c.calls.length], [false, 2], "off: nothing counted, nothing sent");
  // On again, and five or more by the half hour: the batch goes at the half hour.
  mem.set(SHARE, "1");
  for (let i = 0; i < 7; i++) box.add(300, 50);
  assert.equal(store.dueAt(queue()), time + 30 * 60000, "five or more: the alarm is the half hour");
  time += 30 * 60000 - 1;
  await box.flush();
  assert.equal(c.calls.length, 2);
  time++;
  await box.flush();
  assert.notEqual(c.calls[2].install, b.install, "sharing again starts with a new random id");
  assert.equal(c.calls[2].detections, 7, "seven at half an hour: sent at half an hour");
  // Fewer than five waiting when the day's window opens: nothing is sent.
  for (let i = 0; i < 4; i++) box.add(300, 50);
  time = queue().next + 1;
  await box.flush();
  assert.equal(c.calls.length, 3, "a batch of fewer than five is never sent");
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
  const retry=store.outbox(URL_,refusing.send,now);
  await retry.flush();
  assert(!queue().batch.daily);
  assert.equal(queue().batch.id,refusing.calls[0].id);
  time=queue().next;
  await retry.flush();
  assert.deepEqual([queue().batch, refusing.calls.length], [undefined, 2]);
  // Post records that the collector refuses do not take the counts with them: "invalid" (a collector that does
  // not know schema 6) or "size" (the records made the body too large) leaves the records behind, and the counts
  // go under the same id at the next retry. Nothing was stored for the refused body, so that is no replay.
  for (const refusal of ["invalid", "size"]) {
    mem.clear(); mem.set(SHARE, "1"); mem.set(POSTS, "1");
    const old = collector([{ error: refusal }]), box6 = store.outbox(URL_, old.send, now);
    for (let i = 0; i < 5; i++) box6.add(300, 50);
    box6.post(record(1), build); box6.post(record(2), build);
    time = queue().next;
    await box6.flush();
    assert.deepEqual([old.calls.length, old.calls[0].schema, old.calls[0].posts.length], [1, 6, 2]);
    assert.deepEqual([queue().batch.id, queue().batch.schema, queue().batch.posts, queue().batch.builds, queue().batch.detections, queue().next],
      [old.calls[0].id, 4, undefined, undefined, 5, time + 120000], `${refusal}: the batch stays, without its records, for the next retry`);
    time = queue().next;
    await box6.flush();
    assert.deepEqual([old.calls.length, old.calls[1].schema, old.calls[1].id, old.calls[1].posts, queue().batch, queue().received, queue().receivedPosts, queue().receivedMore],
      [2, 4, old.calls[0].id, undefined, undefined, 5, 0, undefined], `${refusal}: the counts arrive as schema 4 under the same id, and no record is said to have arrived`);
    assert.equal(old.seen.size, 1, "counted once");
  }
  // The same when the reader removed the records while the refused request was on its way: the copy that was sent
  // decides, not the one in the queue.
  {
    mem.clear(); mem.set(SHARE, "1"); mem.set(POSTS, "1");
    let answer;
    const sent = [], slow = async (url, opts) => { sent.push(JSON.parse(opts.body)); return new Promise(r => { answer = r; }); };
    const box7 = store.outbox(URL_, slow, now);
    for (let i = 0; i < 5; i++) box7.add(300, 50);
    box7.post(record(1), build);
    time = queue().next;
    const going = box7.flush();
    await new Promise(r => setTimeout(r));
    store.discardPosts(["zhihu:answer:1"]);
    answer(Response.json({ error: "invalid" }));
    await going;
    assert.deepEqual([sent[0].schema, queue().batch?.id, queue().batch?.schema], [6, sent[0].id, 4], "refused with records, stripped meanwhile: kept for a retry as plain counts");
  }
  // Plain counts that are refused are still dropped (above), and "size" for them changes nothing: the usual retry.
  {
    mem.clear(); mem.set(SHARE, "1");
    const big = collector([{ error: "size" }]), box8 = store.outbox(URL_, big.send, now);
    for (let i = 0; i < 5; i++) box8.add(300, 50);
    time = queue().next;
    await box8.flush();
    assert.deepEqual([queue().batch.id, queue().batch.schema, queue().next], [big.calls[0].id, 4, time + 120000]);
  }
  // Seven days without an answer and the batch is given up, before the collector could forget its receipt.
  mem.clear(); mem.set(SHARE, "1");
  for (let i = 0; i < 5; i++) box.add(300, 50);
  time = queue().next;
  const down = async () => new Response("", { status: 503 });
  await store.outbox(URL_, down, now).flush();
  const frozen = queue().batch.id;
  time += 7 * DAY + 1;
  await store.outbox(URL_, down, now).flush();
  assert.notEqual(queue().batch?.id, frozen);
}

// 4a. A network that cannot reach the collector at all (its host is blocked): every request fails without an
// answer. After two batches in a row were given up that way, fourteen days, the next ones are tried once a day
// instead of every six hours, and the queue says so. Anything that answers puts the usual pace back.
{
  mem.clear(); mem.set(SHARE, "1");
  let asked = 0, up = false;
  const good = collector();
  const net = async (url, opts) => { asked++; if (!up) throw new TypeError("Failed to fetch"); return good.send(url, opts); };
  const box = store.outbox(URL_, net, now);
  const attempt = async () => { for (let i = 0; i < 5; i++) box.add(300, 50); await box.flush().catch(() => {}); };
  for (let i = 0; i < 5; i++) box.add(300, 50);
  time = queue().next;
  const start = time, gaps = [];
  // Fourteen days of the ordinary back-off: minutes at first, then every six hours.
  while (time - start <= 14 * DAY) { const before = asked; await attempt(); if (asked > before) gaps.push(queue().next - time); time = queue().next; }
  assert.deepEqual([gaps.slice(0, 3), Math.max(...gaps), store.unreachable(queue())], [[120000, 240000, 480000], 6 * 3600000, false]);
  const fast = asked;
  assert.ok(fast > 50, `the ordinary pace asks often (${fast} requests in fourteen days)`);
  // The second batch is given up as well: from here on, once a day.
  await attempt();
  assert.deepEqual([queue().unreached, store.unreachable(queue()), queue().next - time], [2, true, DAY]);
  const slowStart = time, from = asked;
  for (let d = 0; d < 30; d++) { time = queue().next; await attempt(); assert.equal(queue().next - time, DAY); }
  assert.deepEqual([asked - from, time - slowStart], [30, 30 * DAY], "thirty days, thirty requests");
  assert.equal(store.unreachable(queue()), true, "and it stays that way while nothing answers");
  // An answer that is not a delivery (the collector is busy) already shows that the host can be reached.
  time = queue().next;
  await store.outbox(URL_, async () => Response.json({ error: "quota" }), now).flush();
  assert.deepEqual([queue().unreached, store.unreachable(queue()), queue().heard], [undefined, false, true]);
  // … and a delivery leaves no trace of it: the next failure backs off by minutes again.
  mem.set(QUEUE, JSON.stringify({ ...queue(), unreached: 2 }));
  up = true; time = queue().next;
  await attempt();
  assert.deepEqual([queue().batch, queue().unreached, queue().heard, good.seen.size], [undefined, undefined, undefined, 1]);
  up = false;
  for (let i = 0; i < 5; i++) box.add(300, 50);
  time = queue().next;
  await box.flush().catch(() => {});
  assert.equal(queue().next - time, 120000);
  // One batch lost to the network after many tries and the next one answered is not "out of reach".
  const tries = async (n) => { for (let i = 0; i < n; i++) { time = queue().next; await box.flush().catch(() => {}); } };
  mem.clear(); mem.set(SHARE, "1");
  for (let i = 0; i < 5; i++) box.add(300, 50);
  await tries(6);
  time += 7 * DAY + 1;
  await attempt();
  assert.equal(queue().unreached, 1);
  time = queue().next;
  await store.outbox(URL_, async () => Response.json({ error: "busy" }), now).flush();
  assert.equal(queue().heard, true);
  time += 7 * DAY + 1;
  await attempt();
  assert.deepEqual([queue().unreached, store.unreachable(queue())], [undefined, false], "a batch the collector answered, even with an error, ends the run");
  // A batch dropped after "invalid" takes its "answered" along: the next batch starts without it.
  mem.clear(); mem.set(SHARE, "1");
  for (let i = 0; i < 5; i++) box.add(300, 50);
  time = queue().next;
  await store.outbox(URL_, async () => Response.json({ error: "quota" }), now).flush();
  assert.equal(queue().heard, true);
  time = queue().next;
  await store.outbox(URL_, async () => Response.json({ error: "invalid" }), now).flush();
  assert(!queue().batch.daily);
  time=queue().next;
  await store.outbox(URL_, async () => Response.json({ error: "invalid" }), now).flush();
  assert.deepEqual([queue().batch, queue().heard], [undefined, undefined], "dropped after invalid: no answer is left over for the next batch");
  for (let i = 0; i < 5; i++) box.add(300, 50);
  await tries(6);
  time += 7 * DAY + 1;
  await attempt();
  assert.equal(queue().unreached, 1, "the next batch, never answered, counts towards out of reach");
}

// 4a'. Only an answer that came from the collector shows that it can be reached. A proxy that refuses the host
// (403), a server error, even one that looks like the collector's, or a page that is not the collector's is no
// answer: thirty days of it and the queue tries once a day.
const proxies = {
  403: () => new Response("<html>Forbidden</html>", { status: 403, headers: { "Content-Type": "text/html" } }),
  502: () => new Response("<html>Bad gateway</html>", { status: 502, headers: { "Content-Type": "text/html" } }),
  "503 with a collector's words": () => Response.json({ error: "busy" }, { status: 503 }),
  "200 from something else": () => Response.json({ message: "blocked by policy" }),
};
for (const [status, answer] of Object.entries(proxies)) {
  mem.clear(); mem.set(SHARE, "1");
  let asked = 0;
  const box = store.outbox(URL_, async () => (asked++, answer()), now);
  for (let i = 0; i < 5; i++) box.add(300, 50);
  time = queue().next;
  const start = time;
  let gap = 0;
  while (time - start < 30 * DAY) { for (let i = 0; i < 5; i++) box.add(300, 50); await box.flush(); assert.equal(queue().heard, undefined, `${status} is not an answer`); gap = queue().next - time; time = queue().next; }
  assert.deepEqual([store.unreachable(queue()), gap], [true, DAY], `${status} for thirty days: once a day`);
  const from = asked;
  for (let d = 0; d < 5; d++) { time = queue().next; await box.flush(); }
  assert.equal(asked - from, 5);
}

// 4a''. A laptop that sleeps most of the time: three requests in sixteen days, each failing (it wakes without a
// network). The batches given up after one try each say nothing about the collector: the usual pace stays.
{
  mem.clear(); mem.set(SHARE, "1");
  let asked = 0;
  const box = store.outbox(URL_, async () => { asked++; throw new TypeError("Failed to fetch"); }, now);
  for (let i = 0; i < 5; i++) box.add(300, 50);
  time = queue().next;
  const start = time;
  for (const d of [0, 8, 16]) {
    time = start + d * DAY;
    for (let i = 0; i < 5; i++) box.add(300, 50);
    await box.flush().catch(() => {});
  }
  assert.deepEqual([asked, queue().unreached, store.unreachable(queue()), queue().next - time], [3, undefined, false, 120000], "asleep is not out of reach");
}

// 4b. Two clocks. The collector's need not agree with this computer's, and this one may have been wrong for a
// while. Neither may turn "once a day" into "once a minute", hold the queue for months, or keep a batch waiting
// until the collector has forgotten it.
{
  const HORIZON = DAY + 6 * 3600000, real = time;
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

// 5. Post records: only after their own yes, one per post, never more than the detections counted, and switching
// them off withdraws them from this computer without losing or double-counting the batch they were in.
{
  const posts = () => queue().pending.posts;
  // The yes given to the comparison experiment of an earlier build is not a yes to this, and nothing of that
  // experiment stays: not its keys, not its reports, and a batch with untraceable coverage stays out of analytics.
  mem.clear(); mem.set(SHARE, "1"); mem.set("post-comparison-v1", "1"); mem.set("automatic-detail-v1", "1");
  const old = { schema: 5, id: "0f8fad5b-d9cb-469f-a165-70867728950e", install: "7c9e6679-7425-40de-944b-e07fc1f90ae7", detections: 5, manual: 0, activeDays: 1, chars: 1500,
    scores: Array(101).fill(0).map((_, i) => (i === 50 ? 5 : 0)), samples: [{ type: "answer", id: "12345", action: "collapsed", score: 10, topic: "科技", likes: 3 }] };
  mem.set(QUEUE, JSON.stringify({ next: time, frozen: time, install: old.install, batch: old, comparisons: [{ type: "answer", id: "777", score: 1, group: null }], receivedDetails: 1,
    pending: { detections: 1, manual: 0, chars: 300, activeDays: 1, scores: Array(101).fill(0), samples: [{ type: "answer", id: "888", action: "unknown", score: 2, topic: "科技", likes: null }] } }));
  assert.deepEqual([store.postsChoice(), store.posting()], [null, false], "the old consent does not carry over");
  const c0 = collector(), box0 = store.outbox(URL_, c0.send, now);
  await box0.flush();
  assert.deepEqual([mem.has("post-comparison-v1"), mem.has("automatic-detail-v1")], [false, false]);
  assert.equal(c0.calls.length, 0, "the old aggregate cannot establish whole coverage");
  assert.equal(queue().install, old.install);
  assert.equal(queue().pending.detections, 0);
  // Read as JSON, key by key: the queue's own numbers (its random times, its ids) can hold any run of digits.
  {
    const left = JSON.parse(mem.get(QUEUE)), keys = [], values = [];
    (function walk(v) {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { keys.push(k); walk(x); }
      else values.push(v);
    })(left);
    for (const k of ["samples", "comparisons", "receivedDetails"]) assert.ok(!keys.includes(k), `${k} is gone: ${mem.get(QUEUE)}`);
    for (const id of ["12345", "777", "888"]) assert.ok(!values.includes(id) && !values.includes(Number(id)), `the report about ${id} is gone: ${mem.get(QUEUE)}`);
    assert.deepEqual(Object.keys(left.pending).sort(), ["activeDays", "chars", "detections", "manual", "scores"], "the waiting counts are the plain counts");
  }

  // Off until asked for; needs the counts to be on; refused before any detection was counted.
  mem.clear();
  const c = collector(), box = store.outbox(URL_, c.send, now);
  mem.set(POSTS, "1");
  box.post(record(1), build);
  assert.equal(queue(), null, "a record without a counted detection is not kept");
  mem.set(SHARE, "0");
  assert.equal(store.posting(), false, "post records need the counts");
  mem.delete(SHARE);
  for (let i = 0; i < 3; i++) box.add(300, 50);
  mem.set(POSTS, "0"); box.post(record(1), build);
  mem.delete(POSTS); box.post(record(1), build);
  assert.equal(posts(), undefined, "nothing before the yes");
  mem.set(POSTS, "1");
  assert.equal(store.posting(), true);

  // One record per post: a later result replaces the earlier one, and what the reader did with the post stays.
  box.post(record(1, { act: "folded" }), build);
  box.act("zhihu:answer:1", "expanded");
  box.act("zhihu:answer:404", "clicked");
  box.act("zhihu:answer:1", "folded");
  assert.deepEqual(posts(), [record(1, { act: "expanded" })]);
  box.post(record(1, { s: 77, act: "folded" }), build);
  assert.deepEqual(posts(), [record(1, { s: 77, act: "expanded" })]);
  box.post(record(1, { s: 78 }), build);
  box.post(record(1, { s: 79, act: "clicked" }), build);
  assert.deepEqual(posts(), [record(1, { s: 79, act: "clicked" })]);
  // Anything the contract does not know is refused: a key, a long title, a text, a build that is not one.
  box.post({ ...record(2), text: "正文" }, build);
  box.post(record(2, { title: "长".repeat(121) }), build);
  box.post(record(2, { b: 0 }), build);
  box.post(record(2), { ...build, th: [0.5] });
  box.post(record(2, { day: Math.floor(time / DAY) + 3 }), build);
  assert.equal(posts().length, 1);
  // Never more records than detections counted.
  box.post(record(2), build); box.post(record(3), build); box.post(record(4), build);
  assert.deepEqual(posts().map(r => r.id), ["1", "2", "3"]);
  box.post(record(3, { s: 5 }), build);
  assert.equal(posts()[2].s, 5, "a record already there can still be replaced");
  for (let i = 0; i < 2; i++) box.add(300, 50);
  // A second build (the model was updated in between) is listed once, and its records point at it.
  const later = { ...build, v: "0.23.1" };
  box.post(record(4), later); box.post(record(5), later);
  assert.deepEqual([queue().pending.builds, posts().map(r => r.b)], [[build, later], [undefined, undefined, undefined, 1, 1]]);
  time = queue().next;
  await box.flush();
  const b = c.calls[0];
  assert.deepEqual([c.calls.length, b.schema, Object.keys(b).sort().join(), b.posts.length, b.builds, b.detections],
    [1, 6, "activeDays,builds,chars,daily,detections,id,install,lastDay,manual,posts,schema,scores", 5, [build, later], 5]);
  assert.ok(b.posts.every(r => validRecord(r, time, 2)) && b.posts[0].author.name === "某人" && b.posts[0].approx[0] === "like");
  assert.deepEqual([queue().batch, queue().received, queue().receivedPosts, queue().pending.posts], [undefined, 5, 5, undefined]);

  // A batch with records of one build only names that build; a batch without records is the plain counts.
  for (let i = 0; i < 5; i++) box.add(300, 50);
  const tenth = record(10);
  box.post(record(9), build); box.post(tenth, later);
  store.discardPosts(["zhihu:answer:9"]);
  assert.deepEqual(posts(), [{ ...tenth, b: 1 }]);
  time = queue().next;
  await box.flush();
  assert.deepEqual([c.calls[1].schema, c.calls[1].builds, c.calls[1].posts], [6, [later], [tenth]]);
  for (let i = 0; i < 5; i++) box.add(300, 50);
  box.post(record(11), build);
  store.discardPosts(["zhihu:answer:11"]);
  assert.deepEqual([posts(), queue().pending.builds], [undefined, undefined], "the last record takes its build along");
  time = queue().next;
  await box.flush();
  assert.deepEqual([c.calls[2].schema, c.calls[2].posts, queue().receivedPosts], [4, undefined, 0]);

  // 500 at most, however many were detected.
  for (let i = 0; i < 520; i++) { box.add(300, 50); box.post(record(1000 + i), build); }
  assert.equal(posts().length, LIMITS.posts);
  time = queue().next;
  await box.flush();
  assert.deepEqual([c.calls[3].schema, c.calls[3].posts.length, c.calls[3].detections], [6, 500, 520]);

  // Records dated ahead of a clock that has since been put right are left behind; the counts still go.
  for (let i = 0; i < 5; i++) box.add(300, 50);
  box.post(record(20), build);
  time = queue().next - 30 * DAY;
  await box.flush();
  time = queue().next;
  await box.flush();
  assert.deepEqual([c.calls.length, c.calls[4].schema, c.calls[4].posts, c.calls[4].detections], [5, 4, undefined, 5]);

  // (a) The reply got lost, then the reader switched post records off: the stripped batch is answered "conflict",
  //     which means the collector already has it. Nothing is counted twice and nothing stays on this computer.
  const d = collector(["lost"]);
  const box2 = store.outbox(URL_, d.send, now);
  for (let i = 0; i < 5; i++) box2.add(300, 50);
  box2.post(record(99), build);
  time = queue().next;
  await assert.rejects(box2.flush(), /reply lost/);
  for (let i = 0; i < 2; i++) box2.add(300, 50);
  box2.post(record(98), build);
  mem.set(POSTS, "0");
  box2.revoke();
  assert.deepEqual([queue().batch.posts, queue().batch.builds, queue().batch.schema, queue().batch.id, queue().pending.posts, queue().pending.detections], [undefined, undefined, 4, d.calls[0].id, undefined, 2]);
  time = queue().next;
  await box2.flush();
  assert.deepEqual([d.calls.length, d.calls[1].posts, queue().batch, queue().received], [2, undefined, undefined, 5]);
  assert.equal(d.seen.size, 1, "one receipt: counted once");
  assert.equal(/"9[89]"/.test(mem.get(QUEUE)), false, "no trace of the posts is left");
  // (b) Never delivered, then switched off: only the counts go in, under the same id.
  mem.set(POSTS, "1");
  const e = collector([{ error: "quota" }]);
  const box3 = store.outbox(URL_, e.send, now);
  for (let i = 0; i < 5; i++) box3.add(300, 50);
  box3.post(record(100), build);
  time = queue().next;
  await box3.flush();
  mem.set(POSTS, "0");
  time = queue().next;
  await box3.flush();
  assert.deepEqual([e.calls.length, e.calls[0].schema, e.calls[1].schema, e.calls[1].posts, e.calls[1].id, queue().batch], [2, 6, 4, undefined, e.calls[0].id, undefined]);
  assert.equal(mem.get(QUEUE).includes('"100"'), false, "no trace of the post id is left");
  // (c) One record deleted from a batch that is waiting: the rest goes on waiting, the last one takes the records away.
  mem.set(POSTS, "1");
  const f = collector([{ error: "quota" }]);
  const box4 = store.outbox(URL_, f.send, now);
  for (let i = 0; i < 5; i++) box4.add(300, 50);
  const kept = record(202);
  box4.post(record(201), build); box4.post(kept, build);
  time = queue().next;
  await box4.flush();
  store.discardPosts(["zhihu:answer:201"]);
  assert.deepEqual([queue().batch.schema, queue().batch.posts], [6, [kept]]);
  store.discardPosts(["zhihu:answer:202"]);
  assert.deepEqual([queue().batch.schema, queue().batch.posts, queue().batch.builds, queue().batch.id], [4, undefined, undefined, f.calls[0].id]);
  // (d) The reply got lost and the reader then deleted one record of that batch: the collector holds the batch as
  //     it was first sent, with the deleted record. The retry is answered "conflict"; no number is reported, and
  //     the queue says that the collector may hold more than this computer knows of.
  mem.delete(QUEUE); mem.set(POSTS, "1");
  const g = collector(["lost"]), box5 = store.outbox(URL_, g.send, now);
  for (let i = 0; i < 5; i++) box5.add(300, 50);
  box5.post(record(301), build); box5.post(record(302), build); box5.post(record(303), build);
  time = queue().next;
  await assert.rejects(box5.flush(), /reply lost/);
  store.discardPosts(["zhihu:answer:302"]);
  time = queue().next;
  await box5.flush();
  assert.deepEqual([g.calls[1].posts.length, JSON.parse(g.seen.get(g.calls[0].id)).posts.length, queue().batch, queue().received, queue().receivedPosts, queue().receivedMore],
    [2, 3, undefined, 5, undefined, true], "three are with the collector; the queue does not claim two");
  // The next delivery that is confirmed as sent clears the flag again.
  for (let i = 0; i < 5; i++) box5.add(300, 50);
  box5.post(record(304), build);
  time = queue().next;
  await box5.flush();
  assert.deepEqual([queue().receivedPosts, queue().receivedMore], [1, undefined]);
  // (e) A record deleted while the request was on its way: the collector confirms the body it was sent, and that
  //     body's number of records is the one reported.
  {
    let answer;
    const held = collector(), slow = (url, opts) => new Promise(r => { answer = () => r(held.send(url, opts)); });
    const box6 = store.outbox(URL_, slow, now);
    for (let i = 0; i < 5; i++) box6.add(300, 50);
    box6.post(record(311), build); box6.post(record(312), build); box6.post(record(313), build);
    time = queue().next;
    const going = box6.flush();
    await new Promise(r => setTimeout(r));
    store.discardPosts(["zhihu:answer:312"]);
    assert.equal(queue().batch.posts.length, 2);
    answer();
    await going;
    assert.deepEqual([held.calls[0].posts.length, queue().batch, queue().receivedPosts, queue().receivedMore], [3, undefined, 3, undefined]);
  }
  // (e') The number shown as delivered is the collector's own: it may store fewer than it was sent (posts it was
  //      asked not to record, its daily allowance). An answer without a usable number means the number sent.
  {
    const deliver = async (reply, n = 3) => {
      for (let i = 0; i < 5; i++) box5.add(300, 50);
      for (let i = 0; i < n; i++) box5.post(record(400 + i), build);
      time = queue().next;
      await store.outbox(URL_, async (url, opts) => Response.json(reply(JSON.parse(opts.body))), now).flush();
      return [queue().batch, queue().receivedPosts];
    };
    const fewer = collector([], (r) => r.id === "401");
    for (let i = 0; i < 5; i++) box5.add(300, 50);
    for (const n of [400, 401, 402]) box5.post(record(n), build);
    time = queue().next;
    await store.outbox(URL_, fewer.send, now).flush();
    assert.deepEqual([queue().batch, queue().receivedPosts], [undefined, 2], "three sent, one of them on the collector's list: two delivered");
    // … also when the reply to the first request was lost and the same body is sent again.
    const again = collector(["lost"], (r) => r.id === "401");
    for (let i = 0; i < 5; i++) box5.add(300, 50);
    for (const n of [400, 401, 402]) box5.post(record(n), build);
    time = queue().next;
    await assert.rejects(store.outbox(URL_, again.send, now).flush(), /reply lost/);
    time = queue().next;
    await store.outbox(URL_, again.send, now).flush();
    assert.deepEqual([again.calls.length, queue().batch, queue().receivedPosts], [2, undefined, 2]);
    assert.deepEqual(await deliver((b) => ({ id: b.id, received: 3 })), [undefined, 3], "all three");
    assert.deepEqual(await deliver((b) => ({ id: b.id, received: 0 })), [undefined, 0], "none stored (the day's allowance was used up)");
    for (const odd of [undefined, null, 4, -1, 1.5, "2"]) assert.deepEqual(await deliver((b) => ({ id: b.id, received: odd })), [undefined, 3], `received ${odd}: the number sent`);
  }
  // (f) Removing every record (switching them off, 全部删除) forgets what was said about the last delivery too.
  mem.set(QUEUE, JSON.stringify({ ...queue(), receivedMore: true, receivedPosts: 3 }));
  store.discardPosts();
  assert.deepEqual([queue().receivedPosts, queue().receivedMore], [undefined, undefined]);
  // (g) A record without a usable key (a damaged queue) is removed by its text, and its presence does not stop
  //     another record from being removed by key.
  for (let i = 0; i < 5; i++) box5.add(300, 50);
  box5.post(record(321), build); box5.post(record(322), build);
  const damaged = queue();
  damaged.pending.posts.push(null, { p: "constructor" });
  mem.set(QUEUE, JSON.stringify(damaged));
  store.discardPosts(["zhihu:answer:321"]);
  assert.deepEqual(queue().pending.posts, [record(322), null, { p: "constructor" }]);
  store.discardPosts(null, ["null", JSON.stringify({ p: "constructor" })]);
  assert.deepEqual([queue().pending.posts, queue().pending.detections], [[record(322)], 5]);
  store.discardPosts(["zhihu:answer:322"]);
  // Switching the counts off takes everything with it.
  for (let i = 0; i < 5; i++) box4.add(300, 50);
  box4.post(record(300), build);
  mem.set(SHARE, "0");
  await box4.flush();
  assert.deepEqual([mem.has(QUEUE), store.posting()], [false, false]);
}
// 6. A computer that was closed for days. The records of the posts read before are about days the collector no
// longer keeps once it has been closed for more than ACCEPT.before days: they are left behind one by one, and the
// records of the posts read today still go, with all the counts. Nothing is refused.
for (const away of [8, 10, 30]) {
  mem.clear(); mem.set(SHARE, "1"); mem.set(POSTS, "1");
  const c = collector(), box = store.outbox(URL_, c.send, now), start = time, older = Math.floor(start / DAY);
  // Before: 40 detections and 12 records, and the first batch not yet due. With 30 days away, the waiting list is
  // also full: 500 records, which must not keep today's out.
  const before = away === 30 ? LIMITS.posts : 12;
  for (let i = 0; i < before + 28; i++) box.add(600, 60);
  for (let i = 0; i < before; i++) box.post(record(500 + i), build);
  assert.equal(queue().pending.posts.length, before);
  time = start + away * DAY;
  // After: five more posts read on the day the computer is opened again, the first of them by a newer build.
  const newer = { ...build, v: "0.23.1" };
  for (let i = 0; i < 5; i++) { box.add(600, 70); box.post(record(2000 + i), i ? build : newer); }
  const today = Math.floor(time / DAY);
  await box.flush();
  assert.equal(c.calls.length, 1, away + " days: one batch");
  const b = c.calls[0], kept = away <= 9 ? before + 5 : 5;
  assert.deepEqual([b.schema, b.detections, b.posts.length, queue().batch, queue().received, queue().receivedPosts], [6, before + 33, kept, undefined, before + 33, kept],
    away + " days: the counts go whole, and the records the collector keeps");
  assert.ok(b.posts.every((r) => inWindow(r, time) && validRecord(r, time, b.builds.length)), away + " days: nothing about a day the collector does not keep");
  assert.deepEqual(b.posts.filter((r) => r.day === today).map((r) => r.id), ["2000", "2001", "2002", "2003", "2004"], away + " days: today's records go");
  if (away > 9) {
    assert.equal(b.posts.some((r) => r.day === older), false, away + " days: the old ones stay behind");
    // The old records left with the first record of the day, and their build with them: the newer build is the first.
    assert.deepEqual([b.builds, b.posts.map((r) => r.b ?? 0)], [[newer, build], [0, 1, 1, 1, 1]], "the builds of the records left behind are left too");
  }
  time += DAY;
}
// … and when nothing was read on the day it is opened, the batch is the plain counts, not a refused one.
{
  mem.clear(); mem.set(SHARE, "1"); mem.set(POSTS, "1");
  const c = collector(), box = store.outbox(URL_, c.send, now);
  for (let i = 0; i < 9; i++) box.add(600, 60);
  for (let i = 0; i < 9; i++) box.post(record(700 + i), build);
  time += 12 * DAY;
  await box.flush();
  assert.deepEqual([c.calls.length, c.calls[0].schema, c.calls[0].posts, c.calls[0].detections, queue().batch, queue().received], [1, 4, undefined, 9, undefined, 9]);
  assert.equal(/"70\d"/.test(mem.get(QUEUE)), false, "no trace of the old records is left");
}
// A batch on its way for days of retries: a record it took along can age out of the window meanwhile. The batch is
// sent as it was frozen (so that a reply that got lost still matches), and the collector keeps the rest of it.
{
  mem.clear(); mem.set(SHARE, "1"); mem.set(POSTS, "1");
  const c = collector([{ error: "busy" }]), box = store.outbox(URL_, c.send, now);
  for (let i = 0; i < 5; i++) box.add(600, 60);
  time = queue().next;
  box.post(record(800, { day: Math.floor(time / DAY) - 9 }), build); box.post(record(801), build);
  await box.flush();
  assert.deepEqual([c.calls.length, c.calls[0].posts.length, queue().batch.posts.length], [1, 2, 2]);
  time += 2 * DAY;
  await box.flush();
  assert.deepEqual([c.calls.length, c.calls[1].id, c.calls[1].posts.map((r) => r.id)], [2, c.calls[0].id, ["800", "801"]]);
  assert.deepEqual([queue().batch, queue().received, queue().receivedPosts], [undefined, 5, 1], "the counts and the record still in the window are in");
}
// A damaged queue: a record without a day (or no record at all: null, a string) is about no day the collector keeps
// and is invalid; it is dropped at the next flush and at the next record added, like one about an old day. A record
// this version cannot draw but with a day in the window stays where the reader can see and delete it (the side
// panel's 「无法显示的记录」, test/community-panel.mjs 2c); it is never sent.
for (const how of ["flush", "post"]) {
  mem.clear(); mem.set(SHARE, "1"); mem.set(POSTS, "1");
  const c = collector(), box = store.outbox(URL_, c.send, now), today = Math.floor(time / DAY);
  for (let i = 0; i < 5; i++) box.add(600, 60);
  box.post(record(900), build);
  const q = queue(), undrawable = { p: "constructor", t: "x", id: "1", s: 1, day: today }, dayless = { ...record(901) };
  delete dayless.day;
  q.pending.posts.push(dayless, null, "text", undrawable, { ...record(902), day: "today" });
  mem.set(QUEUE, JSON.stringify(q));
  // A flush before the batch is due (nothing is sent within the first day) tidies the queue all the same.
  if (how === "flush") await box.flush(); else box.post(record(903), build);
  assert.deepEqual(queue().pending.posts.map((r) => r.id), how === "flush" ? ["900", "1"] : ["900", "1", "903"], how + ": only the records about a day in the window are left");
  assert.deepEqual(queue().pending.posts.find((r) => r.id === "1"), undrawable, how + ": the undrawable record with a day stays, for the reader to delete");
  assert.equal(c.calls.length, 0);
  if (how === "flush") {
    time = queue().next;
    await box.flush();
    assert.deepEqual([c.calls.length, c.calls[0].posts.map((r) => r.id)], [1, ["900"]], "the batch carries the one valid record, never the undrawable one");
  }
}
// Beijing midnight is independent of the local calendar, and send time is not detection time.
{
  const boundary = Date.parse("2026-12-31T16:00:00Z");
  for (const offset of [-1, 0]) {
    mem.clear();
    time = boundary - 5;
    const c = collector(["lost"]), box = store.outbox(URL_, c.send, now);
    for (let i = 0; i < 4; ++i) box.add(300, 50);
    time = boundary + offset;
    box.add(300, 50);
    const expected = Date.parse(offset ? "2026-12-31" : "2027-01-01") / DAY;
    time += 2 * DAY;
    await box.flush().catch(() => {});
    assert.equal(c.calls[0].lastDay, expected);
    time += DAY;
    box.add(300, 50);
    await box.flush();
    assert.deepEqual(c.calls[1], c.calls[0], "a frozen retry keeps its original day");
    assert.equal(queue().pending.lastDay, Date.parse("2027-01-04") / DAY - (offset ? 1 : 0));
  }
  mem.clear();
  const c = collector(), box = store.outbox(URL_, c.send, now);
  for (let i = 0; i < 5; ++i) box.add(300, 50);
  const legacy = queue();
  delete legacy.pending.lastDay; delete legacy.pending.daily;
  mem.set(QUEUE, JSON.stringify(legacy));
  time += DAY;
  await box.flush();
  assert.equal(Object.hasOwn(c.calls[0], "lastDay"), false, "never invent a date for a legacy batch");
}

console.log("Cloud statistics: on until switched off, the first batch after half an hour once it holds five and then one a day, nothing without a collector, ceilings, retries, give-up, post records only after their own yes, and their withdrawal, and records older than the collector keeps left behind one by one passed.");

// Respect explicit platform opt-outs made in 1.3. A mixed pending batch and a redacted
// retry keep the original totals. A legacy server sees the same id twice.
{
  mem.clear();
  let requests=[], mode="invalid";
  const box=store.outbox(URL_,async (url,o)=>{
    const b=JSON.parse(o.body);
    requests.push(b);
    return Response.json(mode?{error:mode}:{id:b.id});
  },now);
  mem.set(store.PLATFORM_SHARE,"0");
  box.add(220,75,true,"zhihu");
  assert(!queue().pending.platforms);
  mem.set(store.PLATFORM_SHARE,"1");
  for(const s of ["zhihu","bili","web","input","douban"])box.add(400,30,false,s);
  time+=store.FIRST;
  await box.flush();
  assert.equal(requests[0].detections,6);
  assert.deepEqual(requests[0].platforms,[1,30,1,30,1,30,2,60]);
  assert(!requests[0].posts);
  time=queue().next;mode=null;await box.flush();
  assert.deepEqual(requests[1],(({platforms,...b})=>b)(requests[0]));
  mem.set(POSTS,"1");
  for(let i=0;i<5;i++)box.add(205,100,false,"bili");
  time=queue().next;box.post(record(1234),build);
  mode="unavailable";await box.flush();
  assert.equal(requests.at(-1).schema,6);
  assert.deepEqual(requests.at(-1).platforms,[0,0,5,500,0,0,0,0]);
  box.add(303,0,false,"zhihu");
  mem.set(store.PLATFORM_SHARE,"0");box.revokePlatforms();
  assert(!queue().pending.platforms&&!queue().batch.platforms);
  assert(queue().batch.posts.length);
  mode=null;time=queue().next;await box.flush();
  assert.deepEqual(requests.at(-1),(({platforms,...b})=>b)(requests.at(-2)));
  mem.clear();
}

// The personal history timezone must not move the reporting boundary.
const oldZone=process.env.TZ;
for(const zone of ["America/Los_Angeles","Asia/Tokyo"]){
  process.env.TZ=zone;
  mem.clear();
  time=Date.parse("2026-12-18T15:59:59.999Z");
  const day=Math.floor((time+8*3600000)/DAY), sink=collector(), box=store.outbox(URL_,sink.send,now);
  for(let i=0;i<64;i++)box.add(300,45,false,"bili");
  time++;
  for(let i=0;i<82;i++)box.add(300,10,false,"zhihu");
  assert.equal(queue().pending.activeDays,2);
  time=queue().next;
  await box.flush();
  assert.equal(sink.calls.length,1);
  assert.deepEqual(sink.calls[0].daily,[[day,64,1],[day+1,82,1]]);
  assert.deepEqual(sink.calls[0].platforms,[82,820,64,2880,0,0,0,0]);
  assert.equal(sink.calls[0].lastDay,day+1);
  assert.ok(!queue().batch, "receipt accepted with both optional fields");
  box.add(100,25,false,"douban");
  assert.deepEqual(queue().pending.daily,[[day+1,1,0]]);
  time+=DAY*9;
  for(let i=0;i<5;i++)box.add(100,25,false,"douban");
  await box.flush();
  assert.equal(sink.calls[1].detections,6);
  assert.deepEqual(sink.calls[1].daily,[[day+10,5,1]]);
  mem.clear();
  mem.set(store.PLATFORM_SHARE,"0");
  mem.set(POSTS,"1");
  box.add(200,50,false,"zhihu");
  box.post(record(1),build);
  box.act("zhihu:answer:1","clicked");
  box.post(record(1,{where:"page"}),build);
  assert.equal(queue().pending.posts[0].where,"list");
  assert.equal(queue().pending.posts[0].act,"clicked");
  assert.equal(queue().pending.platforms,undefined);
  const legacy=queue();
  delete legacy.pending.daily;delete legacy.seenBJ;delete legacy.partialBJ;
  mem.set(QUEUE,JSON.stringify(legacy));
  box.add(300,10,false,"bili");
  assert.equal(queue().pending.daily,undefined,"do not guess the denominator of an old queue");
  time+=DAY;
  box.add(300,10,false,"bili");
  assert.deepEqual(queue().pending.daily,[[day+11,1,1]]);
}
if(oldZone==null)delete process.env.TZ;else process.env.TZ=oldZone;
console.log("Beijing detection calendar, legacy queues, retained opt-outs, offline expiry and list click attribution passed.");

assert.equal(store.statsPrivacyPath("Chrome/140 Safari/537 Edg/140.0"),"privacy/edge/");
assert.equal(store.statsPrivacyPath("Chrome/140 Safari/537"),"privacy/");
