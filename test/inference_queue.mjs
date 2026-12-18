import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chooseTurn } from "../src/inference_queue.js";
import { makeGate } from "../src/bilibili_gate.js";
import { initFeed } from "../src/feed.js";

const jobs = [2, 1, 0].map(priority => ({ priority, since: 0 }));
assert.equal(chooseTurn(jobs, 0), jobs[2]);
assert.equal(chooseTurn(jobs, 4), jobs[1]);
assert.equal(chooseTurn(jobs, 8), jobs[0]);
// A tie goes to the job that is ahead in the queue (one that has just run is pushed to the back), and a rank stops at zero.
const tie = [{ priority: 2, since: 0 }, { priority: 1, since: 3 }];
assert.equal(chooseTurn(tie, 3), tie[1]);
assert.equal(chooseTurn(tie, 4), tie[0]);
assert.equal(chooseTurn(tie.toReversed(), 4), tie[1]);
assert.equal(chooseTurn(jobs.slice(1), 100), jobs[1]);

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
console.log("Priority ageing, adaptive gate, Zhihu preview, highlights and cache isolation passed.");

// ---- The worker's own loop (src/worker.js), run here with stand-ins for the model ----
// The tokenizer makes one token per character and the session derives its logits from the token ids, so every
// result can be traced to its text. What is checked is the order of the work and what is posted, not the scores.
const ORT = `export const env = { wasm: {} };
  export class Tensor { constructor(type, data, dims) { Object.assign(this, { type, data, dims }); } dispose() {} }
  export const InferenceSession = { create: (bytes, options) => globalThis.standIn.session(options) };`;
const TOKENIZER = `export class Tokenizer { encode(text, { add_special_tokens = true } = {}) {
    const tokens = [...text], ids = tokens.map((c) => 2 + c.codePointAt(0) % 6);
    return add_special_tokens ? { ids: [0, ...ids, 1], tokens: ["", ...tokens, ""] } : { ids, tokens };
  } }`;
// As the model is fed: <bos>, the prefix that says what kind of text follows, the text, <eos>.
const HIDDEN = 768, PREFIX = "判断:", idsOf = (text) => [0, ...[...PREFIX + text].map((c) => 2 + c.codePointAt(0) % 6), 1];
const sumOf = (text) => idsOf(text).reduce((a, b) => a + b, 0), marginOf = (text) => sumOf(text) / idsOf(text).length - 3;
const until = async (done, what) => { for (let i = 0; i < 3000; i++) { if (done()) return; await new Promise((r) => setTimeout(r, 1)); } assert.fail(`timed out: ${what}`); };
const source = (await build({ entryPoints: [fileURLToPath(new URL("../src/worker.js", import.meta.url))], bundle: true, write: false, format: "esm", logLevel: "silent",
  define: { "import.meta.url": '"https://worker.test/"' },
  plugins: [{ name: "stand-ins", setup(b) {
    b.onResolve({ filter: /ort\.webgpu\.min\.mjs$|^@huggingface\/tokenizers$/ }, (a) => ({ path: a.path, namespace: "stand-in" }));
    b.onLoad({ filter: /.*/, namespace: "stand-in" }, (a) => ({ contents: a.path.includes("ort") ? ORT : TOKENIZER, loader: "js" }));
  } }] })).outputFiles[0].text;

let instances = 0;
// One worker with a model loaded. `gpu`: the browser offers a WebGPU adapter, so the session runs "on the GPU".
async function startWorker({ gpu = false } = {}) {
  const log = [], runs = [], check = "图书馆周末上午很安静。";
  let gate = Promise.resolve(), broken = false;
  const half = [0, 0x3c00, 0x4000, 0x4200, 0x4400, 0x4500, 0x4600, 0x4700]; // float16 for 0..7: a token's first number is its id
  const emb = new Uint16Array(half.length * HIDDEN); half.forEach((h, id) => { emb[id * HIDDEN] = h; });
  const files = { "inference_config.json": { kind: "laya3", prefix: PREFIX, max_length: 64, ai_threshold: 0.5, token_threshold: 0.4 },
    "self_check.json": { text: check, token_count: idsOf(check).length, prefix_token_ids: idsOf("").slice(1, -1), binary_logits: [0, marginOf(check)],
      segmentation_logits: idsOf(check).slice(1 + PREFIX.length, -1).map((id) => id - 4), proportion_logit: sumOf(check) / 100, tolerance: 1e-3 },
    "model_manifest.json": { files: [{ path: "token_embeddings_fp16.bin", size: emb.byteLength }, { path: "weights_fp16.bin", size: 4 }], sources: [], embeddings: { bytes: emb.byteLength } },
    "token_embeddings_fp16.bin": new Uint8Array(emb.buffer), "weights_fp16.bin": new Uint8Array(4), "encoder_graph.onnx": new Uint8Array(8), "tokenizer.json": {}, "tokenizer_config.json": {} };
  globalThis.fetch = async (url) => { const body = files[String(url).split("/").pop()]; return body ? new Response(body instanceof Uint8Array ? body : JSON.stringify(body)) : new Response(null, { status: 404 }); };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { hardwareConcurrency: 4, gpu: gpu ? { requestAdapter: async () => ({ info: {}, features: new Set() }) } : undefined } });
  globalThis.standIn = { session: async (options) => ({ backend: options.executionProviders[0], release: async () => {},
    async run(feeds) {
      const [count, width] = feeds.attention_mask.dims, embeds = feeds.inputs_embeds.data;
      runs.push({ count, width });
      // Every token is attended to; only the text's own tokens are pooled, not <bos>, the prefix or <eos>.
      assert.deepEqual(feeds.inputs_embeds.dims, [count, width, HIDDEN]); assert.deepEqual(feeds.pooling_mask.dims, [count, width]);
      assert.ok(feeds.attention_mask.data.every((x) => x === 1n));
      assert.deepEqual(Array.from(feeds.pooling_mask.data.subarray(0, width), Number), Array.from({ length: width }, (_, i) => Number(i > PREFIX.length && i < width - 1)));
      await gate;
      if (broken) { broken = false; throw new Error("device lost"); }
      const out = (n) => ({ data: new Float32Array(n), dispose() {} });
      const binary = out(count * 2), seg = out(count * width), prop = out(count);
      for (let r = 0; r < count; r++) {
        let sum = 0;
        for (let i = 0; i < width; i++) { const id = embeds[(r * width + i) * HIDDEN]; seg.data[r * width + i] = id - 4; sum += id; }
        binary.data[r * 2 + 1] = sum / width - 3; prop.data[r] = sum / 100;
      }
      return { binary_logits: binary, segmentation_logits: seg, proportion_logits: prop };
    } }) };
  globalThis.self = globalThis;
  globalThis.postMessage = (m) => { if (m.type !== "status") log.push(m); };
  await import(`data:text/javascript;base64,${Buffer.from(`${source}\n// ${++instances}`).toString("base64")}`);
  const send = (m) => globalThis.onmessage({ data: m });
  // What was posted, as short strings: "chunk a 0" stands for the result of chunk 0 of job a.
  const trace = () => log.map((m) => [m.type, m.job, ...(m.type === "chunk" ? [m.index] : m.type === "error" ? [m.fatal ? "fatal" : "plain"] : [])].join(" ").trim());
  return { log, runs, send, trace, score: (job, chunks, more = {}) => send({ type: "score", job, chunks, ...more }),
    settled: (jobs) => until(() => jobs.every((j) => log.some((m) => m.job === j && ["done", "error", "cancelled"].includes(m.type))), `jobs ${jobs}`),
    hold() { let open; gate = new Promise((r) => { open = r; }); return open; }, breakNext() { broken = true; },
    async ready() { send({ type: "init", modelBase: "https://worker.test/store/" }); await until(() => log.some((m) => m.type === "ready" || m.type === "error"), "model load"); return log.shift(); } };
}
const text = (c, n) => c.repeat(n);
for (const gpu of [false, true]) {
  const w = await startWorker({ gpu });
  w.score("early", [text("甲", 9)]); await w.settled(["early"]);
  assert.deepEqual(w.log.splice(0).map(({ type, phase, message, fatal }) => ({ type, phase, message, fatal })), [{ type: "error", phase: "score", message: "模型尚未加载", fatal: false }]);
  const ready = await w.ready();
  assert.equal(ready.type, "ready", ready.message); assert.equal(ready.info.backend, gpu ? "webgpu" : "wasm"); assert.equal(ready.modelKind, "laya3");
  w.runs.length = 0;

  // Two jobs of the same tier take turns chunk by chunk; `started` is posted once, before the first chunk of a job that asked for it.
  w.score("a", [text("甲", 10), text("乙", 10), text("丙", 10)], { priority: 1, notifyStart: true }); w.score("b", [text("丁", 10), text("戊", 10)], { priority: 1 });
  await w.settled(["a", "b"]);
  assert.deepEqual(w.trace(), ["started a", "chunk a 0", "chunk b 0", "chunk a 1", "chunk b 1", "done b", "chunk a 2", "done a"]);
  for (const m of w.log.filter((m) => m.type === "chunk")) {
    const chunk = { a: ["甲", "乙", "丙"], b: ["丁", "戊"] }[m.job][m.index].repeat(10);
    assert.equal(m.result.tokens, 12 + PREFIX.length); assert.equal(m.result.bodyTokens, 10); assert.ok(Math.abs(m.result.margin - marginOf(chunk)) < 1e-5, `${m.job} ${m.index} carries its own text's result`);
    assert.ok(Number.isFinite(m.ms) && m.result.sentences.length === 1 && m.result.tokenProbs === undefined);
  }
  // One chunk per forward pass, on the GPU too: texts of equal length are not put into one run.
  assert.deepEqual(w.runs, Array.from({ length: 5 }, () => ({ count: 1, width: 12 + PREFIX.length })));
  w.log.length = 0; w.runs.length = 0;

  // A job of a later tier waits while an earlier tier has work, and moves up one tier every four turns.
  w.score("long", Array.from({ length: 7 }, (_, i) => text("甲", 5 + i)), { priority: 1 }); w.score("late", [text("乙", 30)], { priority: 2 });
  await w.settled(["long", "late"]);
  assert.deepEqual(w.trace(), ["chunk long 0", "chunk long 1", "chunk long 2", "chunk long 3", "chunk late 0", "done late", "chunk long 4", "chunk long 5", "chunk long 6", "done long"]);
  assert.deepEqual(w.runs.map((r) => r.width - PREFIX.length), [7, 8, 9, 10, 32, 11, 12, 13]); assert.ok(w.runs.every((r) => r.count === 1));
  w.log.length = 0; w.runs.length = 0;
  // The three tiers the feeds use, arriving while a pass is in flight: sentences the reader asked for (0), then a
  // first result (1), then the rest of a text (2).
  const first = w.hold();
  w.score("rest", [text("甲", 8), text("乙", 8), text("丙", 8)], { priority: 2 });
  await until(() => w.runs.length === 1, "the first pass");
  w.score("first", [text("丁", 8)], { priority: 1 }); w.score("detail", [text("戊", 20)], { priority: 0, wantTokens: true }); first();
  await w.settled(["rest", "first", "detail"]);
  assert.deepEqual(w.trace(), ["chunk rest 0", "chunk detail 0", "done detail", "chunk first 0", "done first", "chunk rest 1", "chunk rest 2", "done rest"]);
  assert.equal(w.log.find((m) => m.job === "detail" && m.type === "chunk").result.tokenProbs.length, 20);
  w.log.length = 0; w.runs.length = 0;

  // Cancelled while waiting: never run. Cancelled in flight: the pass finishes, its result is dropped, the rest is not run.
  w.score("keep", [text("甲", 8), text("乙", 8)], { priority: 1 }); w.score("dropped", [text("丙", 8)], { priority: 1 }); w.send({ type: "cancel", job: "dropped" }); w.send({ type: "cancel", job: "nobody" });
  await w.settled(["keep", "dropped"]);
  assert.deepEqual(w.trace(), ["cancelled dropped", "chunk keep 0", "chunk keep 1", "done keep"]);
  w.log.length = 0; w.runs.length = 0;
  const open = w.hold();
  w.score("flying", [text("甲", 8), text("乙", 8)], { priority: 1, notifyStart: true });
  await until(() => w.runs.length === 1, "the pass in flight");
  w.send({ type: "cancel", job: "flying" }); open();
  await w.settled(["flying"]); await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(w.trace(), ["started flying", "cancelled flying"]); assert.equal(w.runs.length, 1);
  w.send({ type: "cancel", job: "flying" }); // finished: nothing to cancel
  w.log.length = 0; w.runs.length = 0;

  // A failing backend ends that job with a fatal error; a text the tokenizer leaves nothing of ends its job with a
  // plain one, before anything is run; a job without chunks is done at once. The other jobs go on.
  w.breakNext();
  w.score("lost", [text("甲", 8), text("乙", 8)], { priority: 1 }); w.score("empty", [text("丙", 8), ""], { priority: 1, notifyStart: true }); w.score("none", [], { priority: 1 }); w.score("fine", [text("丁", 8)], { priority: 1 });
  await w.settled(["lost", "empty", "none", "fine"]);
  assert.deepEqual(w.trace(), ["error lost fatal", "started empty", "chunk empty 0", "done none", "chunk fine 0", "done fine", "error empty plain"]);
  assert.equal(w.log.find((m) => m.job === "lost").message, "device lost"); assert.equal(w.log.find((m) => m.job === "empty" && m.type === "error").message, "文本为空");
  assert.equal(w.runs.length, 3); assert.ok(w.runs.every((r) => r.count === 1));
}
console.log("Worker loop: turns between jobs, ageing, detail first, cancellation, errors and one chunk per forward pass passed (CPU and GPU stand-ins).");

{
  let time=0, queued=0;
  const done=[], slots=[];
  const g=makeGate({now:()=>time, accelerate:()=>true, load:()=>({tokens:12,at:0}),
    onQueue:()=>queued++, onRead:m=>done.push(m)});
  const tab={sender:{tab:{incognito:false}},postMessage:m=>slots.push(m)};
  g.attach(tab);
  for(let i=0;i<4;i++){
    g.message(tab,{type:"slot",id:i});
    assert.ok(slots.at(-1).go);
    g.message(tab,{type:"slot-done",success:true});
    time+=400;
  }
  assert.deepEqual(done.map(r=>r.accelerated),[false,false,false,true]);
  g.message(tab,{type:"slot",id:4});
  g.message(tab,{type:"slot-done",unused:true});
  assert.equal(done.length,4);
  tab.sender.tab.incognito=true;
  g.message(tab,{type:"slot",id:5});
  g.message(tab,{type:"slot-done",success:true});
  assert.equal(done.length,4);
  time+=400;
  tab.sender.tab.incognito=false;
  g.message(tab,{type:"slot",id:6});
  g.message(tab,{type:"slot-done",kind:"refused",refused:"429"});
  assert.equal(done.at(-1).refused,true);
  assert.equal(done.at(-1).cautious,true);
  g.message(tab,{type:"slot",id:7});
  assert.ok(slots.at(-1).paused);
  assert.equal(queued,7,"a blocked request cannot prewarm");
  assert.equal(done.length,5);
  console.log("ok - no observations for private or unused slots, no prewarm while paused");
}
