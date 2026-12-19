// Inference worker: tokenizer + embedding lookup in JS, encoder + heads in onnxruntime-web.
// No text or scores leave this worker. The only network use is the one-time model download (modelstore.js).
import * as ort from "./ort/ort.webgpu.min.mjs";
import { Tokenizer } from "@huggingface/tokenizers";
import { scoreSentences, scoreSentencesAt } from "./sentences.js";
import { WordPiece } from "./wordpiece.js";
import { loadModel, loadModelFrom } from "./modelstore.js";
import { encodeText } from "./encode.js";
import { chooseTurn } from "./inference_queue.js";
import { textTypeOf } from "./language.js";

const BASE = new URL("./", import.meta.url).href;
const MODELS = BASE + "models/";
const HIDDEN = 768;
const N_GEN = 11;

let tokenizer, cfg, mapping, embHalf, halfToFloat, session, backendInfo, bosId, eosId;
let selfCheck, kind, wordpiece, externalData = null, stopLoading = false;

const post = (m) => self.postMessage(m);

async function fetchBytes(name, onProgress) {
  const res = await fetch(MODELS + name);
  if (!res.ok) throw new Error(`无法读取模型文件 ${name}(HTTP ${res.status})。请确认扩展目录下 models/ 中的文件完整。`);
  // A hosted server can gzip the response. The stream is decompressed by fetch.
  const encoding = res.headers.get("content-encoding");
  const total = !encoding || encoding === "identity" ? Number(res.headers.get("content-length")) : 0;
  if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const out = new Uint8Array(total);
  const reader = res.body.getReader();
  let off = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (off + value.length > total) throw new Error(`模型文件 ${name} 长度与声明不符`);
    out.set(value, off); off += value.length;
    onProgress?.(off / total);
  }
  if (off !== total) throw new Error(`模型文件 ${name} 不完整(${off}/${total} 字节)`);
  return out;
}
const fetchJson = async (name) => JSON.parse(new TextDecoder().decode(await fetchBytes(name)));

function buildHalfTable() {
  // IEEE 754 half -> float lookup for all 65536 bit patterns.
  const t = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
    t[h] = e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024);
  }
  return t;
}

// 0.9 has only language prefixes. A model with one prefix per kind lists them in
// inference_config.json; the caller may ask for a kind (subtitles), otherwise the text's language decides.
function textTypeFor(text, asked) {
  if (!cfg.prefixes) return null;
  const type = textTypeOf(text) === "en" ? "en" : asked ?? "zh";
  return cfg.prefixes[type] != null ? type : "zh";
}
function encode(text, type) {
  const enc = (t) => ({ ...encodeText(tokenizer, { bosId, eosId }, t ? cfg.prefixes[t] : cfg.prefix, text, cfg.max_length), textType: t });
  if (type !== "en") return enc(type);
  // The English prefix has no separator and can swallow a very short body whole ("A", "TV"): such a text gets the Chinese prefix.
  try { return enc("en"); } catch (e) { if (!e.emptyBody) throw e; return enc("zh"); }
}

function softmax(a) {
  let m = -Infinity; for (const x of a) if (x > m) m = x;
  let s = 0; const out = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) { out[i] = Math.exp(a[i] - m); s += out[i]; }
  for (let i = 0; i < a.length; i++) out[i] /= s;
  return out;
}

async function forwardSeq(sess, ids, head) {
  const n = ids.length;
  const emb = new Float32Array(n * HIDDEN);
  for (let i = 0; i < n; i++) {
    const src = ids[i] * HIDDEN, dst = i * HIDDEN;
    for (let j = 0; j < HIDDEN; j++) emb[dst + j] = halfToFloat[embHalf[src + j]];
  }
  const attn = new BigInt64Array(n).fill(1n);
  const pool = new BigInt64Array(n).fill(1n, head, n - 1); // body tokens only: no <bos>, prefix or <eos>
  const feeds = {
    inputs_embeds: new ort.Tensor("float32", emb, [1, n, HIDDEN]),
    attention_mask: new ort.Tensor("int64", attn, [1, n]),
    pooling_mask: new ort.Tensor("int64", pool, [1, n]),
  };
  if (cfg.chinese_marker_id != null) {
    // UT-42 uses the language marker after BOS, never the source platform.
    feeds.is_chinese = new ort.Tensor("float32", Float32Array.of(ids[1] === cfg.chinese_marker_id ? 1 : 0), [1]);
  }
  let out;
  try {
    out = await sess.run(feeds);
    const binary = out.binary_logits.data, segments = out.segmentation_logits.data, props = out.proportion_logits.data;
    if (binary.length !== 2 || segments.length !== n || props.length !== 1) throw new Error("模型输出维度不符");
    const bin = Array.from(binary);
    const gen = mapping ? Array.from(out.generator_logits.data) : [];
    const seg = Float32Array.from(segments.subarray(head, n - 1));
    const prop = Number(props[0]);
    if ((mapping && gen.length !== N_GEN) || ![...bin, ...gen, prop].every(Number.isFinite) || !seg.every(Number.isFinite)) throw new Error("模型输出包含非有限值");
    return { bin, gen, seg, prop };
  } catch (e) { e.backendFailure = true; throw e; }
  finally { for (const t of [...Object.values(feeds), ...Object.values(out ?? {})]) t.dispose?.(); }
}

const sigmoid = (x) => 1 / (1 + Math.exp(-x));

function finishSeq(text, wantTokens, enc, { bin, gen, seg, prop }) {
  const textType = enc.textType;
  const pAi = softmax(bin)[1];
  const g = mapping ? softmax(gen) : null;
  const top = mapping ? mapping.map((c, i) => ({ key: c.generator_key, p: g[i] })).sort((a, b) => b.p - a.p).slice(0, 3) : null;
  const probs = seg.map(sigmoid);
  let hit = 0; for (const p of probs) if (p >= cfg.token_threshold) hit++;
  return { pAi, margin: bin[1] - bin[0], top, textType, tokens: enc.ids.length, bodyTokens: enc.bodyTokens, truncated: enc.truncated,
    proportion: sigmoid(prop), tokenFrac: hit / probs.length, sentences: scoreSentences(text, enc.pieces, probs, cfg.token_threshold),
    tokenProbs: wantTokens ? Array.from(probs) : undefined };
}

// ---- RBT3 (BERT WordPiece, 256-token windows, three heads; embeddings live inside the ONNX graph) ----

// Consecutive windows of max_length - 2 body tokens ([CLS] and [SEP] take two), as the reference implementation cuts them.
function windowsOf(n) {
  const cap = cfg.max_length - 2, out = [];
  for (let a = 0; a < n; a += cap) out.push([a, Math.min(n, a + cap)]);
  return out;
}

async function forwardIds(sess, body) {
  const n = body.length + 2;
  const ids = new BigInt64Array(n), attn = new BigInt64Array(n).fill(1n), pool = new BigInt64Array(n).fill(1n);
  ids[0] = BigInt(wordpiece.cls); ids[n - 1] = BigInt(wordpiece.sep);
  for (let i = 0; i < body.length; i++) ids[i + 1] = BigInt(body[i]);
  pool[0] = 0n; pool[n - 1] = 0n;
  const feeds = {
    input_ids: new ort.Tensor("int64", ids, [1, n]),
    attention_mask: new ort.Tensor("int64", attn, [1, n]),
    pooling_mask: new ort.Tensor("int64", pool, [1, n]),
  };
  let out;
  try { out = await sess.run(feeds); } catch (e) { e.backendFailure = true; throw e; }
  const bin = Array.from(out.binary_logits.data, Number);
  const seg = Float32Array.from(out.segmentation_logits.data).slice(1, n - 1);
  const prop = Number(out.proportion_logits.data[0]);
  for (const t of [...Object.values(feeds), ...Object.values(out)]) t.dispose?.();
  if (bin.length !== 2 || seg.length !== body.length || ![...bin, prop].every(Number.isFinite) || !seg.every(Number.isFinite)) {
    const e = new Error("模型输出包含非有限值"); e.backendFailure = true; throw e;
  }
  return { bin, seg, prop };
}

async function scoreRbt3(text, wantTokens) {
  const enc = wordpiece.encode(text);
  const n = enc.ids.length;
  // Nothing the tokenizer keeps: an empty result, so the other chunks of the job are still scored.
  if (n < 1) return { pAi: 0, margin: 0, top: null, tokens: 0, bodyTokens: 0, truncated: false, proportion: 0, tokenFrac: 0, sentences: [], tokenProbs: wantTokens ? [] : undefined };
  const probs = new Float32Array(n);
  let pAi = 0, prop = 0, hit = 0;
  // Whole-text scores are the token-weighted mean over windows, as in the reference implementation.
  for (const [a, b] of windowsOf(n)) {
    const r = await forwardIds(session, enc.ids.slice(a, b));
    for (let i = a; i < b; i++) { probs[i] = sigmoid(r.seg[i - a]); if (probs[i] >= cfg.token_threshold) hit++; }
    pAi += softmax(r.bin)[1] * (b - a); prop += sigmoid(r.prop) * (b - a);
  }
  pAi /= n; prop /= n;
  const clamp = Math.min(1 - 1e-12, Math.max(1e-12, pAi));
  return { pAi, margin: Math.log(clamp / (1 - clamp)), top: null, tokens: n, bodyTokens: n, truncated: false, proportion: prop, tokenFrac: hit / n,
    sentences: scoreSentencesAt(text, enc.starts, probs, cfg.token_threshold), tokenProbs: wantTokens ? Array.from(probs) : undefined };
}

async function createSession(bytes, ep) {
  const opts = { executionProviders: [ep], graphOptimizationLevel: "all" };
  if (externalData) opts.externalData = externalData;
  return ort.InferenceSession.create(bytes, opts);
}

// A backend is only used if it reproduces the reference logits of the PyTorch model on a fixed text.
async function passesSelfCheck(sess) {
  if (kind === "rbt3") {
    const ids = wordpiece.encode(selfCheck.text).ids;
    if (ids.length !== selfCheck.token_count || ids.length !== selfCheck.segmentation_logits.length) throw new Error("自检文本的分词长度与参考不符");
    const { bin, seg, prop } = await forwardIds(sess, ids);
    const dBin = Math.max(...bin.map((x, i) => Math.abs(x - selfCheck.binary_logits[i])));
    let dSeg = Math.abs(prop - selfCheck.proportion_logit);
    for (let i = 0; i < seg.length; i++) dSeg = Math.max(dSeg, Math.abs(seg[i] - selfCheck.segmentation_logits[i]));
    return { ok: dBin <= selfCheck.tolerance && dSeg <= selfCheck.tolerance, dBin, dGen: 0, dSeg };
  }
  const enc = encode(selfCheck.text, cfg.prefixes ? selfCheck.text_type ?? "zh" : null);
  const prefixIds = selfCheck.prefix_token_ids ?? [];
  if (enc.ids.length !== selfCheck.token_count || enc.head !== 1 + prefixIds.length || prefixIds.some((x, i) => enc.ids[1 + i] !== x)) throw new Error("自检文本的分词结果与参考不符");
  const { bin, gen, seg, prop } = await forwardSeq(sess, enc.ids, enc.head);
  const dBin = Math.max(...bin.map((x, i) => Math.abs(x - selfCheck.binary_logits[i])));
  const dGen = mapping ? Math.max(...gen.map((x, i) => Math.abs(x - selfCheck.generator_logits[i]))) : 0;
  if (seg.length !== selfCheck.segmentation_logits.length) throw new Error("自检文本的逐 token 输出长度与参考不符");
  let dSeg = Math.abs(prop - selfCheck.proportion_logit);
  for (let i = 0; i < seg.length; i++) dSeg = Math.max(dSeg, Math.abs(seg[i] - selfCheck.segmentation_logits[i]));
  const tol = selfCheck.tolerance;
  return { ok: dBin <= tol && dGen <= tol && dSeg <= tol, dBin, dGen, dSeg };
}

async function init({ forceBackend, noHalf, allowDownload, prefer, testSources, modelBase }) {
  const t0 = performance.now();
  ort.env.wasm.wasmPaths = BASE + "ort/";
  const cores = navigator.hardwareConcurrency || 4;
  const isolated = self.crossOriginIsolated === true;
  ort.env.wasm.numThreads = isolated ? Math.max(1, Math.min(8, cores - 1)) : 1;

  post({ type: "status", stage: "tokenizer", text: "加载分词器…" });
  [cfg, selfCheck] = await Promise.all([fetchJson("inference_config.json"), fetchJson("self_check.json")]);
  kind = cfg.kind ?? "seq";
  let model = null;
  if (kind === "rbt3") {
    wordpiece = new WordPiece(await fetchJson("tokenizer.json"));
  } else if (kind === "laya3") {
    // Weights are not in the package: taken from the browser's private storage, downloaded on first use.
    const manifest = await fetchJson("model_manifest.json");
    // A source inside the package is given relative to it.
    manifest.sources = manifest.sources.map((src) => ({ ...src, base: new URL(src.base, BASE).href }));
    stopLoading = false;
    const status = (s) => post({ type: "status", ...s });
    const load = () => loadModel(manifest, { allowDownload, prefer, sources: testSources, status, isCancelled: () => stopLoading });
    // The desktop app keeps the files itself and passes their folder; elsewhere they are in the browser's storage,
    // which a hosted detector open in several tabs shares.
    const files = modelBase ? await loadModelFrom(modelBase, manifest, { status })
      : navigator.locks ? await navigator.locks.request("zhihuman-model", load) : await load();
    tokenizer = new Tokenizer(files.tokenizerJson, files.tokenizerConfig); mapping = null;
    const pre = tokenizer.encode("").ids;
    if (pre.length !== 2) throw new Error("分词器对空文本的编码与预期不符");
    bosId = pre[0]; eosId = pre[1];
    if (files.emb.byteLength !== manifest.embeddings.bytes) throw new Error("词表向量文件大小不正确");
    embHalf = new Uint16Array(files.emb.buffer, files.emb.byteOffset, files.emb.byteLength / 2);
    halfToFloat = buildHalfTable();
    externalData = [{ path: "weights_fp16.bin", data: files.weights }];
    model = await fetchBytes("encoder_graph.onnx");
  } else {
    const [tj, tc] = await Promise.all([fetchJson("tokenizer.json"), fetchJson("tokenizer_config.json")]);
    mapping = (await fetchJson("generator_mapping.json")).classes;
    tokenizer = new Tokenizer(tj, tc);
    const pre = tokenizer.encode(cfg.prefix).ids;
    bosId = pre[0]; eosId = pre[pre.length - 1];
    const emb = await fetchBytes("token_embeddings_fp16.bin", (f) => post({ type: "status", stage: "embeddings", progress: f, text: "读取词表向量…" }));
    if (emb.byteLength % (HIDDEN * 2) !== 0) throw new Error("词表向量文件大小不正确");
    embHalf = new Uint16Array(emb.buffer, emb.byteOffset, emb.byteLength / 2);
    halfToFloat = buildHalfTable();
  }

  model ??= await fetchBytes("encoder_w16.onnx", (f) => post({ type: "status", stage: "model", progress: f, text: "读取模型权重…" }));

  // Sessions to try, in order: { ep, half }. `half` is the float16 graph, which needs half-precision shaders on the GPU.
  let gpuNote = "";
  const tryOrder = [];
  if (forceBackend !== "wasm") {
    let adapter = null;
    try { adapter = navigator.gpu ? await navigator.gpu.requestAdapter() : null; } catch { adapter = null; }
    // A software (fallback) adapter is far slower than WASM for this model: skip it unless forced.
    const software = !!adapter && (adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter) === true;
    if (adapter && (!software || forceBackend === "webgpu")) {
      if (cfg.graph_fp16 && !noHalf && adapter.features.has("shader-f16")) tryOrder.push({ ep: "webgpu", half: true });
      tryOrder.push({ ep: "webgpu", half: false });
    } else gpuNote = adapter ? "只有软件渲染的 WebGPU,改用 CPU" : "此浏览器没有可用的 WebGPU";
  }
  if (forceBackend !== "webgpu") tryOrder.push({ ep: "wasm", half: false });

  const failures = [];
  let modelHalf = null;
  for (const { ep, half } of tryOrder) {
    post({ type: "status", stage: "session", text: ep === "webgpu" ? "在显卡上初始化模型(WebGPU)…" : "在 CPU 上初始化模型(WASM)…" });
    let sess;
    try {
      if (half) modelHalf ??= await fetchBytes(cfg.graph_fp16);
      sess = await createSession(half ? modelHalf : model, ep);
      const chk = await passesSelfCheck(sess);
      if (!chk.ok) throw new Error(`自检未通过(logit 偏差 ${chk.dBin.toFixed(3)} / ${chk.dGen.toFixed(3)} / ${chk.dSeg.toFixed(3)})`);
      session = sess;
      backendInfo = { backend: ep, half, threads: ep === "wasm" ? ort.env.wasm.numThreads : null, isolated, selfCheck: chk, loadMs: Math.round(performance.now() - t0), note: failures.join(";") || gpuNote };
      externalData = null; // the session holds its own copy now
      post({ type: "ready", info: backendInfo, aiThreshold: cfg.ai_threshold, tokenThreshold: cfg.token_threshold, strongThreshold: cfg.strong_threshold ?? 0.9,
        modelKind: kind, modelName: cfg.name ?? "laya-seqxgpt-zh-ai-detector", maxLength: cfg.max_length });
      return;
    } catch (e) {
      failures.push(`${ep}${half ? "(float16)" : ""} 不可用:${e?.message ?? e}`);
      try { await sess?.release(); } catch { /* ignore */ }
    }
  }
  throw new Error(failures.join(";") || "没有可用的推理后端");
}

const queue = [], pending = new Map();
let busy = false, turn = 0;
function finish(item, type, fields) {
  const { job } = item.msg;
  pending.delete(job);
  post({ type, job, ...fields });
}
function fail(item, e) {
  finish(item, "error", { phase: item.msg.type, message: String(e?.message ?? e), fatal: e?.backendFailure === true,
    code: e?.code ?? (e?.cancelled ? "cancelled" : undefined) });
}

async function drain() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      await new Promise(resolve => setTimeout(resolve, 0));
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].cancelled) finish(queue.splice(i, 1)[0], "cancelled");
      }
      if (!queue.length) continue;
      const first = queue[0].msg.type === "init" ? queue[0] : chooseTurn(queue, turn++);
      const { msg } = first;
      if (msg.type === "init") {
        queue.shift();
        try { await init(msg); } catch (e) { fail(first, e); }
        continue;
      }
      const start = performance.now();
      try {
        if (!session) throw new Error("模型尚未加载");
        if (!msg.chunks.length) { queue.splice(queue.indexOf(first), 1); finish(first, "done"); continue; }
        // One chunk per forward pass; a job with more chunks goes to the back of the queue between them.
        const text = msg.chunks[first.index];
        const enc = kind === "rbt3" ? null : encode(text, textTypeFor(text, msg.textType));
        queue.splice(queue.indexOf(first), 1);
        if (first.index === 0 && msg.notifyStart) post({ type: "started", job: msg.job });
        const result = enc ? finishSeq(text, msg.wantTokens === true, enc, await forwardSeq(session, enc.ids, enc.head))
          : await scoreRbt3(text, msg.wantTokens === true);
        const ms = Math.round(performance.now() - start);
        if (!first.cancelled) post({ type: "chunk", job: msg.job, index: first.index, result, ms });
        first.index++;
        if (first.cancelled) finish(first, "cancelled");
        else if (first.index === msg.chunks.length) finish(first, "done");
        else { first.since = turn; queue.push(first); }
      } catch (e) {
        const i = queue.indexOf(first);
        if (i >= 0) queue.splice(i, 1);
        fail(first, e);
      }
    }
  } finally { busy = false; }
}

self.onmessage = ({ data: msg }) => {
  if (msg.type === "cancel") { const item = pending.get(msg.job); if (item) item.cancelled = true; return; }
  if (msg.type === "stop-loading") { stopLoading = true; return; }
  if (msg.type !== "score" && msg.type !== "init") return;
  const item = { msg, index: 0, since: turn, priority: msg.priority ?? 0 };
  if (msg.type === "score") pending.set(msg.job, item);
  queue.push(item);
  void drain();
};
