import { ENGLISH, ENGLISH_OFF_TEXT, MIN_HAN, hanShare } from "../../src/language.js";
import { createMatcher } from "../../src/allowlist.js";
import { makeChunks } from "../../src/chunk.js";
import { initFeed } from "../../src/feed.js";
import { sentenceLevel, summarizeChunk } from "../../src/score_summary.js";
import { countTextChars, MIN_TEXT_CHARS, shortTextMessage } from "../../src/text_length.js";

const ZHIHU = "https://www.zhihu.com";
const zhihu = new URLSearchParams(location.search).get("mode") === "zhihu";
const el = (id) => document.getElementById(id);
const prepare = el("prepare"), progress = el("progress"), modelStatus = el("model-status");
const form = el("paste"), check = el("check"), scoreStatus = el("score-status"), results = el("results");
let worker, thresholds, job, seq = 0, allowlist, forceBackend, noHalf = false;

el("browse").hidden = !zhihu;
form.hidden = zhihu;

const feed = initFeed({
  isEnabled: () => Boolean(thresholds),
  disabledTip: () => thresholds ? null : "点「人乎」准备检测模型",
  disabledReason: () => thresholds ? null : "model",
  bilingual: ENGLISH, ...(ENGLISH ? {} : { minHan: MIN_HAN, nonChineseTip: ENGLISH_OFF_TEXT }),
  ensureWorker: async () => { if (!thresholds) throw new Error("请先准备检测模型"); },
  postToWorker: (message) => worker.postMessage(message),
  chunkStats: (result) => summarizeChunk(result, thresholds.token, thresholds.strong),
  thresholds: () => thresholds,
  allowlist: () => allowlist,
  allowLink: (id) => new URL(`../allowlist/#${encodeURIComponent(id)}`, location.href).href,
});

if (zhihu && window.parent !== window) {
  window.addEventListener("message", function attach(event) {
    if (event.source !== parent || event.origin !== ZHIHU || event.data?.type !== "zhihuman:connect" || event.ports.length !== 1) return;
    window.removeEventListener("message", attach);
    const [port] = event.ports;
    feed.attachPort({
      name: "zhihu-feed",
      postMessage: (message) => port.postMessage(message),
      onMessage: { addListener: (fn) => { port.onmessage = (message) => fn(message.data); } },
      onDisconnect: { addListener: (fn) => window.addEventListener("pagehide", fn, { once: true }) },
    });
  });
}

function resetModel(message) {
  // After a failure on the GPU: first leave the float16 graph, then leave the GPU.
  if (thresholds?.half) noHalf = true; else if (thresholds?.backend === "webgpu") forceBackend = "wasm";
  thresholds = null;
  worker?.terminate();
  worker = null;
  progress.hidden = true;
  prepare.disabled = false;
  modelStatus.textContent = message;
  feed.setEnabled(false, "点「人乎」重新加载模型");
  feed.onWorkerReset();
  if (job) stopScore(message);
}

prepare.addEventListener("click", async () => {
  prepare.disabled = true;
  modelStatus.textContent = "正在准备模型…";
  if (zhihu) {
    try {
      const response = await fetch("../allowlist.json", { credentials: "omit" });
      if (response.ok) allowlist = createMatcher(await response.json());
    } catch { /* The reviewed list is optional when offline. */ }
  }
  try {
    worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
    worker.addEventListener("message", ({ data }) => onWorkerMessage(data));
    worker.addEventListener("error", () => resetModel("推理线程启动失败。请使用较新的 Chrome 后重试。"));
    worker.postMessage({ type: "init", allowDownload: true, forceBackend, noHalf });
  } catch (error) {
    resetModel(error.message);
  }
});

function onWorkerMessage(message) {
  if (message.type === "status" && !thresholds) {
    modelStatus.textContent = message.text;
    progress.hidden = typeof message.progress !== "number";
    if (!progress.hidden) progress.value = message.progress;
    return;
  }
  if (message.type === "ready") {
    const { aiThreshold: ai, tokenThreshold: token, strongThreshold: strong, info: { backend, half } } = message;
    thresholds = { ai, token, strong, backend, half };
    progress.hidden = true;
    modelStatus.textContent = `模型就绪（${backend === "webgpu" ? "WebGPU" : "CPU"}）`;
    feed.setEnabled(true);
    return;
  }
  if (message.type === "error" && message.phase === "init") {
    resetModel(`模型加载失败。 ${message.message}`);
    return;
  }
  if (feed.onWorkerMessage(message)) {
    if (message.fatal) resetModel(message.message);
    return;
  }
  if (!job || message.job !== job.id) return;
  if (message.type === "chunk") job.results[message.index] = message.result;
  if (message.type === "done") renderResults();
  if (message.type === "error") {
    stopScore(message.message);
    if (message.fatal) resetModel(message.message);
  }
}

function stopScore(text) {
  job = null;
  check.disabled = false;
  scoreStatus.textContent = text;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (job) return;
  const text = el("text").value;
  const count = countTextChars(text);
  results.replaceChildren();
  if (count < MIN_TEXT_CHARS) { scoreStatus.textContent = shortTextMessage(count); return; }
  if (!ENGLISH && hanShare(text) < MIN_HAN) { scoreStatus.textContent = ENGLISH_OFF_TEXT; return; }
  if (!thresholds) { scoreStatus.textContent = "请先准备模型。"; return; }
  const chunks = makeChunks(text.split(/\n+/), 800);
  check.disabled = true;
  scoreStatus.textContent = "正在检测…";
  job = { id: `paste:${++seq}`, chunks, results: [] };
  worker.postMessage({ type: "score", job: job.id, chunks });
});

function renderResults() {
  let flagged = 0;
  for (const [i, text] of job.chunks.entries()) {
    const paragraph = document.createElement("p");
    let end = 0;
    for (const sentence of job.results[i].sentences) {
      const level = sentenceLevel(sentence.mean, thresholds.token, thresholds.strong);
      if (level !== "strong" && level !== "weak") continue;
      const mark = document.createElement("mark");
      mark.className = level;
      mark.title = `${level === "strong" ? "强" : "弱"} AI 信号 · ${sentence.mean.toFixed(2)}`;
      mark.textContent = text.slice(sentence.s, sentence.e);
      paragraph.append(text.slice(end, sentence.s), mark);
      end = sentence.e;
      flagged++;
    }
    paragraph.append(text.slice(end));
    results.append(paragraph);
  }
  stopScore(`检测完成，标出 ${flagged} 句有 AI 写作信号的文字。结果仅供阅读参考。`);
}
