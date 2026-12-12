import assert from "node:assert/strict";
import { chooseTurn, fitsBatch, sameLogits } from "../src/inference_queue.js";
import { makeGate } from "../src/bilibili_gate.js";
import { initFeed } from "../src/feed.js";

const jobs = [2, 1, 0].map(priority => ({ priority, since: 0 }));
assert.equal(chooseTurn(jobs, 0), jobs[2]);
assert.equal(chooseTurn(jobs, 4), jobs[1]);
assert.equal(chooseTurn(jobs, 8), jobs[0]);
assert.ok(fitsBatch([256, 256, 256], 256));
assert.ok(!fitsBatch([256], 255));
assert.ok(!fitsBatch([1024], 1024));
assert.ok(!fitsBatch([256, 256], 256, 2));
const row = { prop: 1, bin: [0, 1], seg: new Float32Array([1, 2]) };
assert.ok(sameLogits([row], [row], .01));
assert.ok(!sameLogits([row], [{ ...row, seg: [NaN, 2] }], .01));
assert.ok(!sameLogits([row], [{ ...row, prop: .98 }], .01));

let now = 0, count = 0;
const gate = makeGate({ burst: 1, gapMs: 2500, burstGapMs: 2500, accelerate: () => true, now: () => now });
const port = { postMessage: m => { if (m.go) count++; } };
gate.attach(port);
for (let i = 0; i < 3; i++) {
  now = 2500 * i;
  gate.message(port, { type: "slot", id: i });
  assert.equal(count, i + 1);
  gate.message(port, { type: "slot-done", success: true });
}
now += 1999;
gate.message(port, { type: "slot", id: 3 });
assert.equal(count, 3);
gate.disconnect(port);
gate.attach(port);
now++;
gate.message(port, { type: "slot", id: 4 });
assert.equal(count, 4);
gate.message(port, { type: "slot-done", refused: "slow down" });
gate.message(port, { type: "gate-resume" });
now += 2000;
gate.message(port, { type: "slot", id: 5 });
assert.equal(count, 4);
gate.disconnect(port);

const posted = [];
const feed = initFeed({ staged: true, restDelayMs: 0, ensureWorker: async () => {}, isEnabled: () => true,
  postToWorker: m => posted.push(m), bilingual: true, thresholds: () => ({ ai: .5, token: .4, strong: .9 }),
  chunkStats: () => ({ chars: 300, weakChars: 3, strongChars: 0, sents: 1, flagged: 1, strong: 0 }) });
function connect(incognito = false) {
  const sent = [];
  let send;
  feed.attachPort({ name: "zhihu-feed", sender: { tab: { incognito } }, postMessage: m => sent.push(m),
    onMessage: { addListener: f => { send = f; } }, onDisconnect: { addListener() {} } });
  return { sent, send };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const a = connect(), b = connect(), priv = connect(true);
const req = { type: "score", key: "article:12", paragraphs: ["今天去看电影。".repeat(240)] };
a.send(req); b.send(req);
await tick();
assert.equal(posted.length, 1);
assert.equal(posted[0].priority, 1);
function work() {
  const { job } = posted.at(-1);
  feed.onWorkerMessage({ type: "started", job });
  feed.onWorkerMessage({ type: "chunk", job, index: 0, result: { bodyTokens: 100, pAi: .1, sentences: [{ s: 0, e: 3, mean: .7 }] } });
  feed.onWorkerMessage({ type: "done", job });
}
work(); await tick();
assert.ok(a.sent.at(-1).partial && b.sent.at(-1).partial);
assert.equal(posted.at(-1).priority, 2);
work(); await tick();
assert.equal(b.sent.at(-1).result.chars, 600);
a.send({ ...req, type: "detail" });
assert.equal(a.sent.at(-1).flagged[0].text, "今天去");
assert.equal(posted.length, 2);
priv.send(req); await tick();
assert.equal(posted.length, 3);
a.send({ ...req, paragraphs: [req.paragraphs[0].replace("今天", "昨天")] });
work(); await tick();
assert.ok(posted.at(-1).chunks[0].startsWith("昨天"));
console.log("Priority ageing, batching constraints, adaptive gate, Zhihu preview, highlights and cache isolation passed.");
