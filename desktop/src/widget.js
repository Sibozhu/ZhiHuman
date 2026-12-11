// The widget page. It runs the inference worker (the extension's own worker.js) on the model files the app keeps
// (main.js, model.js), and shows the result first: one verdict, the share of flagged text, then the text with
// the flagged sentences marked. Text comes from the box, the clipboard (button or global shortcut) or a dropped
// text file. Nothing leaves this computer; the model is downloaded once, and not at all when a copy is already
// on this computer.
import { makeChunks } from "../../src/chunk.js";
import { SOME_PCT } from "../../src/feed.js";
import { ENGLISH, ENGLISH_OFF_TEXT, MIN_HAN, hanShare } from "../../src/language.js";
import { sentenceLevel, summarizeChunk } from "../../src/score_summary.js";
import { countTextChars, MIN_TEXT_CHARS, shortTextMessage } from "../../src/text_length.js";

const MODEL = __MODEL__;
const app = window.zhihumanDesktop; // the bridge to the app (preload.js)
const MODEL_BASE = new URL("./model/", location.href).href; // served by the app from its data folder
const CHUNK = 800;
const IDLE_MS = 10 * 60e3; // no checks for this long: the model is dropped from memory and loaded again when needed

const $ = (id) => document.getElementById(id);
const els = { engine: $("engine"), text: $("text"), count: $("text-count"), clear: $("btn-clear"), check: $("btn-check"), stop: $("btn-stop"),
  status: $("status"), progress: $("progress"), summary: $("summary"), verdict: $("verdict"), line: $("sum-line"), meta: $("sum-meta"), result: $("result"),
  caveat: $("caveat"), viewAll: $("view-all"), viewOnly: $("view-only"), pin: $("btn-pin"), hint: $("hint"), compose: $("compose"),
  source: $("source"), notice: $("notice"), noticeText: $("notice-text"), noticeBtn: $("notice-btn"), screen: $("btn-screen"),
  gWeak: $("g-weak"), gStrong: $("g-strong"), gNum: $("g-num") };
const mEls = { box: $("setup"), title: $("model-title"), msg: $("model-msg"), note: $("model-note"), bar: $("model-progress"), actions: $("model-actions"),
  go: $("btn-model"), stop: $("btn-model-stop"), src: $("model-src"), folder: $("btn-model-folder") };
const gEls = { box: $("guide"), model: $("g-model"), modelWhy: $("g-model-why"), modelFind: $("g-model-find"), modelNote: $("g-model-note"), slot: $("g-model-slot"),
  sel: $("g-sel"), selTodo: $("g-sel-todo"), selBtn: $("g-sel-btn"), scr: $("g-scr"), scrTodo: $("g-scr-todo"), scrBtn: $("g-scr-btn"), scrRe: $("g-scr-re"),
  relaunch: $("g-relaunch"), relaunchWait: $("g-relaunch-wait"), regrant: $("g-regrant"), freeKey: $("g-free-key"), where: $("g-where"), start: $("g-start") };

// ---- small state helpers ----
function setStatus(text, error = false) { els.status.textContent = text; els.status.classList.toggle("error", error); }
function setBusy(busy) { els.check.disabled = busy; els.stop.hidden = !busy; els.stop.disabled = false; els.engine.classList.toggle("busy", busy); }
// One button: with text in the box it checks that text, with the box empty it checks the clipboard.
function showInput() {
  const has = !!els.text.value.trim();
  els.count.textContent = has ? `${countTextChars(els.text.value)} 字` : "";
  els.clear.hidden = !has;
  els.check.textContent = has ? "检测" : "粘贴并检测";
}
function setView(view) { document.body.dataset.view = view; }

// ---- the worker ----
let worker = null, ready = null, info = null, thr = null, modelReady = false, downloading = false;
let forceBackend = null, noHalf = false, idleTimer = null;

function showEngine() {
  const label = info ? `模型就绪 · ${info.backend === "webgpu" ? `显卡（WebGPU${info.half ? "，半精度" : ""}）` : `CPU（${info.threads} 线程）`}` : modelReady ? "模型已准备好，第一次检测时加载" : "模型还没有准备好";
  els.engine.classList.toggle("ready", modelReady);
  els.engine.title = label; els.engine.setAttribute("aria-label", label);
}
function dropWorker() {
  worker?.terminate(); worker = null; ready = null; info = null; clearTimeout(idleTimer);
  showEngine();
}
function touch() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!job && !downloading) dropWorker(); }, IDLE_MS);
}
// After a backend failure: first leave the float16 graph, then leave the GPU.
function stepDown() {
  if (info?.backend !== "webgpu") return "";
  if (info.half) { noHalf = true; return "（改用单精度计算）"; }
  forceBackend = "wasm"; return "（改用 CPU）";
}

function startWorker() {
  if (ready) return ready;
  const w = worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  ready = new Promise((resolve, reject) => {
    w.onmessage = ({ data: m }) => {
      if (w !== worker) return;
      if (m.type === "status") { if (job) setStatus(m.text); }
      else if (m.type === "ready") {
        info = m.info; thr = { ai: m.aiThreshold, token: m.tokenThreshold, strong: m.strongThreshold };
        showEngine(); touch(); resolve();
      } else if (m.type === "error" && m.phase === "init") reject(Object.assign(new Error(m.message), { code: m.code }));
      else onJob(m);
    };
    w.onerror = (e) => {
      if (w !== worker) return;
      const message = e?.message || "推理线程异常退出";
      if (!info) { reject(new Error(message)); return; }
      dropWorker();
      if (job) { job = null; finish(`推理线程异常退出：${message}。再检测一次会重新加载模型。`, true); }
    };
  });
  ready.catch(() => { if (w === worker) dropWorker(); });
  w.postMessage({ type: "init", allowDownload: false, modelBase: MODEL_BASE, forceBackend, noHalf });
  return ready;
}

// ---- getting the model onto this computer (the app does the work) ----
// mode: "busy" (finding, importing, downloading) or "offer" (nothing found: download or import).
let setupMode = null, needUpdate = false, modelFrom = null; // for the guide's first step
function showSetup(mode, { title, text, progress = null, note = null } = {}) {
  setupMode = mode;
  mEls.box.hidden = false;
  if (title) mEls.title.textContent = title;
  if (text != null) mEls.msg.textContent = text;
  mEls.bar.hidden = progress == null; if (progress != null) mEls.bar.value = progress;
  mEls.note.hidden = !note; if (note) mEls.note.textContent = note;
  const busy = mode === "busy";
  mEls.actions.hidden = busy && !downloading; mEls.go.hidden = busy; mEls.src.hidden = busy; mEls.stop.hidden = !downloading;
  mEls.folder.hidden = busy;
  showGuideModel();
}
const OFFER = { title: "下载检测模型", text: `这台电脑上还没有人乎的模型。下载约 ${MODEL.downloadMb} MB，只需一次，可以暂停和续传。`,
  note: "装过人乎浏览器扩展并下载过模型的话，会直接使用那一份。" };
function modelNowReady(from) {
  modelReady = true; downloading = false; needUpdate = false; modelFrom = from ?? null; mEls.box.hidden = true; showEngine(); showGuideModel();
  setStatus(from ? `已直接使用${from}下载过的模型，没有重新下载。` : "");
}
// A text the app sends with its answer (r.text) is shown as it is: the app knows what state the model is in.
// Called without a status (a paused or failed download), whether this is an update stays as it was.
function offer(r, text = r?.text) {
  downloading = false; modelReady = false; if (r) needUpdate = !!r.update; showEngine();
  if (r?.update) mEls.go.textContent = "更新模型";
  showSetup("offer", { ...OFFER,
    ...(r?.update ? { title: "更新检测模型", text: `这个版本更新了检测模型，需要再下载约 ${Math.max(1, Math.round(r.bytes / 1e6))} MB（只下载有变化的文件）。下载完成前不能检测。` } : {}),
    ...(text ? { text } : {}),
    ...(r?.failed?.length ? { note: `找到的模型不能用：${r.failed.join(";")}` } : {}) });
}
// At start: use the model if it is here, else find a copy on this computer and take it in, else offer a download.
let preparing = false;
async function prepare() {
  preparing = true;
  const st = await app.model.status().catch(() => ({ ready: false }));
  if (!st.ready) showSetup("busy", { title: "准备检测模型", text: "在这台电脑上查找已经下载过的模型…" });
  const r = st.ready ? { ready: true } : await app.model.prepare().catch((e) => ({ ready: false, failed: [e.message] }));
  if (r.ready) modelNowReady(r.from); else offer(r);
  preparing = false;
  showGuideModel();
}
async function download() {
  downloading = true; mEls.go.textContent = "继续下载";
  showSetup("busy", { title: "下载检测模型", text: "准备下载…", progress: 0 });
  const r = await app.model.download(mEls.src.value || null);
  if (r.ready) modelNowReady();
  else offer(null, r.cancelled ? "已暂停，已下载的部分会保留。" : `下载没有完成：${r.error}。已下载的部分会保留，可以换一个下载源再试。`);
}
async function fromFolder() {
  const r = await app.model.fromFolder().catch((e) => ({ ready: false, failed: [e.message] }));
  if (r.ready) modelNowReady(r.from); else if (!r.canceled) offer(r);
}
async function removeModel() {
  if (job || downloading) return;
  dropWorker();
  if (!(await app.model.remove())) return;
  modelReady = false; needUpdate = false; mEls.go.textContent = "下载模型"; showEngine();
  offer(null); setStatus("已删除这个应用里的模型文件。");
}
app.model.onProgress((p) => { if (!mEls.box.hidden) showSetup("busy", { text: p.text, progress: typeof p.progress === "number" ? p.progress : null }); });
mEls.go.addEventListener("click", download);
mEls.folder.addEventListener("click", fromFolder);
mEls.stop.addEventListener("click", () => { app.model.cancel(); mEls.stop.hidden = true; mEls.msg.textContent = "正在暂停…"; });

// ---- a check ----
let job = null, seq = 0, job0 = { from: { kind: "box" }, quiet: false }; // job0: where the latest text came from
const LABEL = { strong: "较强的 AI 信号", weak: "较弱的 AI 信号" };

function finish(text, error = false) {
  els.progress.hidden = true; setBusy(false); setStatus(text, error);
  document.body.dataset.state = error ? "error" : "done";
  if (error && job0.quiet) app.reportResult({ pct: null, verdict: text });
}

// Where the text came from, in a few words above the verdict.
function sourceLabel(from) {
  if (from.kind === "selection") return `选中的文字${from.app ? ` · ${from.app}` : ""}`;
  if (from.kind === "screen") return "屏幕上识别出的文字";
  if (from.kind === "file") return `文件${from.name ? ` · ${from.name}` : ""}`;
  if (from.kind === "clipboard") return from.auto ? "刚复制的文字" : "剪贴板里的文字";
  return "";
}
function notice(text, button = null, onClick = null) {
  els.notice.hidden = !text; els.noticeText.textContent = text ?? "";
  els.noticeBtn.hidden = !button; els.noticeBtn.textContent = button ?? ""; els.noticeBtn.onclick = onClick;
}
let keyLabels = { selection: "⌃⌥⌘D", screen: "⌃⌥⌘S" }; // until the app says which pair is in use
let typed = false; // the box holds text the reader typed or pasted and has not checked yet
const askAccessibility = () => notice("想直接检测选中的文字（不用先复制），需要在系统设置里允许人乎使用「辅助功能」。允许后再按一次快捷键。", "打开辅助功能设置", () => app.askPermission("accessibility"));

// from: { kind: box | selection | clipboard | screen | file, app?, reason?, auto? }. quiet: started by the clipboard
// watch with the window closed; the menu bar shows the outcome.
async function detect(raw, from = { kind: "box" }, { quiet = false } = {}) {
  const text = String(raw ?? "").replace(/\r\n?/g, "\n").trim();
  if (!quiet) closeGuide(); // a shortcut or a dropped file while the guide is open: put away for now, shown again at the next launch
  if (from.kind !== "box") {
    // The clipboard watch never replaces what the reader is still writing in the box; the menu bar says why.
    if (quiet && typed && els.text.value.trim()) { app.reportResult({ pct: null, verdict: "输入框里有还没检测的文字，没有自动检测" }); return; }
    els.text.value = text; showInput();
  }
  typed = false;
  if (job) { worker?.postMessage({ type: "cancel", job: job.id }); job = null; }
  els.summary.hidden = true; els.caveat.hidden = true; els.result.replaceChildren(); setView("input"); notice(null);
  job0 = { from, quiet };
  if (from.reason === "no-permission") askAccessibility();
  if (from.kind === "screen" && from.error) { finish(from.error, true); return; }
  if (!text) {
    finish(from.kind === "screen" ? "框选的区域里没有识别到文字。" : from.kind === "clipboard" ? (from.reason === "no-selection" ? `没有读到选中的文字，剪贴板里也没有文字。选中任意文字后按 ${keyLabels.selection}。` : "剪贴板里没有文字。")
      : "请先粘贴要检测的文字。", true);
    return;
  }
  if (from.reason === "no-selection") setStatus("没有读到选中的文字，检测的是剪贴板里的内容。");
  const chars = countTextChars(text);
  if (chars < MIN_TEXT_CHARS) { finish(shortTextMessage(chars)); return; }
  // Which text is scored at all: the side panel's rule (src/sidepanel.js analyse), on the same joined chunks.
  const chunks = makeChunks(text.split(/\n+/), CHUNK), joined = chunks.join("");
  if (ENGLISH) {
    const han = (joined.match(/\p{Script=Han}/gu) ?? []).length, latin = (joined.match(/\p{Script=Latin}/gu) ?? []).length;
    const letters = (joined.match(/[\p{L}\p{N}]/gu) ?? []).length || 1;
    if ((han + latin) / letters < 0.5) { finish("这段文字基本不是中文或英文，已取消检测。", true); return; }
  } else if (hanShare(joined) < MIN_HAN) { finish(ENGLISH_OFF_TEXT, true); return; }
  if (!modelReady) { finish(downloading ? "模型还在下载，完成后再检测。" : "模型还没有准备好（见上方）。", true); return; }
  const mine = job = { id: `w${++seq}`, chunks, results: new Array(chunks.length), ms: 0, lowHan: !ENGLISH && hanShare(joined) < 0.5, ...job0 };
  document.body.dataset.state = "running";
  setBusy(true); setView("result"); els.text.blur(); els.text.scrollTop = 0;
  renderText(mine);
  try {
    if (!info) setStatus("加载模型…");
    await startWorker();
  } catch (e) {
    if (job === mine) { job = null; finish(e.code === "need-model" ? "模型文件不完整，正在重新准备。" : `模型加载失败：${e.message}`, true); }
    if (e.code === "need-model") { modelReady = false; prepare(); }
    return;
  }
  if (job !== mine) return;
  if (!els.status.textContent || !from.reason) setStatus(chunks.length > 1 ? `正在检测 1/${chunks.length}…` : "正在检测…");
  els.progress.hidden = chunks.length < 2; els.progress.value = 0;
  worker.postMessage({ type: "score", job: mine.id, chunks });
}

function onJob(m) {
  if (!job || m.job !== job.id) return;
  touch();
  if (m.type === "chunk") {
    job.results[m.index] = m.result; job.ms += m.ms;
    renderSummary(job); renderChunk(job, m.index);
    els.progress.value = (m.index + 1) / job.chunks.length;
    if (m.index + 1 < job.chunks.length) setStatus(`正在检测 ${m.index + 2}/${job.chunks.length}…`);
  } else if (m.type === "done") {
    const j = job; job = null; renderSummary(j, true); finish(j.from.reason === "no-selection" ? "没有读到选中的文字，检测的是剪贴板里的内容。" : "");
    if (j.quiet) app.reportResult({ pct: j.summary.pct, verdict: j.summary.verdict, level: j.summary.level });
  } else if (m.type === "cancelled") {
    const j = job; job = null; renderSummary(j, true); finish("已停止，上面是已完成部分的结果。");
  } else if (m.type === "error") {
    job = null;
    if (m.fatal) { const next = stepDown(); dropWorker(); finish(`检测中断：${m.message}。再检测一次会重新加载模型${next}。`, true); }
    else finish(`检测中断：${m.message}`, true);
  }
}

// The same words and the same three levels as the extension's mark on a Zhihu or Bilibili card (src/feed.js
// summarise): "N% AI", N being the share of text in flagged sentences; "ai" when the whole-text score reaches the
// model's threshold, else "some" from SOME_PCT up, else "clear". The side panel has no levels of its own to follow.
function renderSummary(j, final = false) {
  const done = j.results.filter(Boolean);
  if (!done.length) return;
  const tot = { chars: 0, weakChars: 0, strongChars: 0, sents: 0, flagged: 0, strong: 0 };
  let tokens = 0, pAi = 0;
  for (const r of done) {
    const st = summarizeChunk(r, thr.token, thr.strong);
    for (const k of Object.keys(tot)) tot[k] += st[k];
    tokens += r.bodyTokens; pAi += r.pAi * r.bodyTokens;
  }
  const chars = Math.max(1, tot.chars), flagged = tot.weakChars + tot.strongChars, pct = Math.round((100 * flagged) / chars);
  pAi /= Math.max(1, tokens);
  const level = pAi >= thr.ai ? "ai" : pct >= SOME_PCT ? "some" : "clear", verdict = `${pct}% AI`;
  const truncated = done.filter((r) => r.truncated).length;
  const partial = done.length < j.chunks.length ? (final ? `，只检测了 ${done.length}/${j.chunks.length} 段` : `，已完成 ${done.length}/${j.chunks.length} 段`) : "";
  els.summary.hidden = false; els.caveat.hidden = false;
  els.source.textContent = sourceLabel(j.from); els.source.hidden = !els.source.textContent;
  els.summary.dataset.level = level;
  els.verdict.textContent = verdict;
  els.line.textContent = (tot.flagged ? `${tot.sents} 句中 ${tot.flagged} 句有信号${tot.strong ? `，其中 ${tot.strong} 句较强` : ""}` : `检测了 ${tot.sents} 句`) + partial;
  els.meta.textContent = `圆环是有 AI 信号的文字占已检测文字的比例，不是「AI 写的概率」。共 ${tot.chars} 字，用时 ${(j.ms / 1000).toFixed(1)} 秒`
    + (info ? `，${info.backend === "webgpu" ? "显卡" : "CPU"}推理` : "") + (truncated ? `，${truncated} 块过长，末尾未检测` : "") + `。全文分类分数 ${pAi.toFixed(2)}（阈值 ${thr.ai}，${pAi >= thr.ai ? "判为 AI" : "判为人类"}），标题的颜色跟着它走；不到阈值时，有信号的文字占 ${SOME_PCT}% 以上标为黄色。`;
  els.gWeak.setAttribute("stroke-dasharray", `${(100 * flagged) / chars} 100`);
  els.gStrong.setAttribute("stroke-dasharray", `${(100 * tot.strongChars) / chars} 100`);
  els.gNum.textContent = `${pct}%`;
  // The cautions the side panel puts under a result for this model, in its order.
  els.caveat.textContent = "当前模型在人写的中文散文和报道上误报明显，结果请谨慎看待。"
    + (j.lowHan ? "这段文字里中文比例偏低。英文检测暂时关闭，其中英文句子的结果不可靠。" : "") + "有 AI 信号不等于确定是 AI 写的。";
  j.summary = { ...tot, pct, pAi, level, verdict, truncated };
}

// The text as it was checked, one block per chunk; a chunk's flagged sentences are marked once it is scored.
function renderText(j) {
  els.result.replaceChildren(...j.chunks.map((text) => { const p = document.createElement("p"); p.className = "pending"; p.textContent = text; return p; }));
}
function renderChunk(j, i) {
  const p = els.result.children[i], text = j.chunks[i], r = j.results[i];
  if (!p || !r) return;
  p.className = ""; p.replaceChildren();
  let end = 0;
  const plain = (s) => { if (!s) return; const span = document.createElement("span"); span.className = "plain"; span.textContent = s; p.append(span); };
  for (const s of r.sentences) {
    const level = sentenceLevel(s.mean, thr.token, thr.strong);
    if (level !== "weak" && level !== "strong") continue;
    plain(text.slice(end, s.s));
    const mark = document.createElement("mark");
    mark.className = level; mark.textContent = text.slice(s.s, s.e).trim();
    mark.title = `${LABEL[level]} · 句子平均分 ${s.mean.toFixed(2)}`;
    p.append(mark); end = s.e;
  }
  plain(text.slice(end));
  if (r.truncated) { const note = document.createElement("small"); note.className = "note"; note.textContent = "这一块超过模型长度上限，末尾部分没有被检测。"; p.append(note); }
}
function showOnly(only) {
  els.result.classList.toggle("only", only);
  els.viewAll.setAttribute("aria-pressed", String(!only)); els.viewOnly.setAttribute("aria-pressed", String(only));
}

// ---- input ----
els.text.addEventListener("input", () => { typed = true; showInput(); });
els.clear.addEventListener("click", () => { els.text.value = ""; showInput(); setView("input"); els.text.focus(); });
els.check.addEventListener("click", async () => {
  if (els.text.value.trim()) detect(els.text.value, { kind: "box" });
  else detect(await app.readClipboard(), { kind: "clipboard" });
});
els.stop.addEventListener("click", () => {
  if (job && worker && info) { worker.postMessage({ type: "cancel", job: job.id }); els.stop.disabled = true; setStatus("正在停止…"); }
  else { job = null; finish("已停止。"); }
});
els.text.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !els.check.disabled) { e.preventDefault(); els.check.click(); } });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !job) app.hide(); });
els.viewAll.addEventListener("click", () => showOnly(false));
els.viewOnly.addEventListener("click", () => showOnly(true));

// Dropped text files are read and checked; dropped text goes into the box as usual.
const TEXT_FILE = /\.(txt|md|markdown|text)$/i;
document.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items ?? [])].some((i) => i.kind === "file")) { e.preventDefault(); els.compose.classList.add("dropping"); } });
document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) els.compose.classList.remove("dropping"); });
document.addEventListener("drop", async (e) => {
  els.compose.classList.remove("dropping");
  const files = [...(e.dataTransfer?.files ?? [])];
  if (!files.length) return;
  e.preventDefault();
  const file = files.find((f) => TEXT_FILE.test(f.name) || f.type.startsWith("text/"));
  if (!file) { setStatus("目前只能拖入文本文件（.txt、.md）。", true); return; }
  if (file.size > 5e6) { setStatus("文件太大了，请复制其中一部分来检测。", true); return; }
  if (!job) detect(await file.text(), { kind: "file", name: file.name });
});

// ---- the app around the page ----
const keys = (label) => (label.includes("+") ? label.split("+") : [...label]).map((k) => `<kbd>${k}</kbd>`).join("");

// ---- 开始使用: the guide shown at the first launch, and from the ⋯ menu ----
// Three steps with their state as it is now: the model (the setup card above moves into this step, so finding,
// downloading and converting are the same code and the same buttons), and on macOS the two optional permissions.
// Nothing here has to be done before the guide can be closed.
let guiding = false, permTimer = null, permCheck = null, flashTimer = null, lastState = null, iconHidden = false, screenWas = null, screenJustGranted = false;
// Written only when changed: the badge is a live region, and the permission steps are set again every two seconds.
function setStep(li, status, label) {
  if (li.dataset.status !== status) li.dataset.status = status;
  const badge = li.querySelector(".badge");
  if (badge.textContent !== label) badge.textContent = label;
}
function showGuideModel() {
  const busy = !modelReady && (preparing || setupMode === "busy");
  // Converting is told from downloading by the app's own progress line (model.js); there is no separate signal for it.
  const label = modelReady ? "已准备好" : busy ? (/^在本机转换/.test(mEls.msg.textContent) ? "正在转换" : downloading ? "正在下载" : "正在准备") : needUpdate ? "需要更新" : `需要下载约 ${MODEL.downloadMb} MB`;
  setStep(gEls.model, modelReady ? "ok" : busy ? "busy" : "todo", label);
  gEls.modelWhy.hidden = modelReady;
  gEls.modelFind.hidden = needUpdate; // an update is downloaded; no copy elsewhere on this computer has it
  // Reopening the app would break off a download or a conversion.
  gEls.relaunch.disabled = busy; gEls.relaunchWait.hidden = !busy;
  const note = modelReady ? (modelFrom ? `用的是${modelFrom}下载过的那一份，没有重新下载。` : "模型已经在这台电脑上，检测时不用联网。")
    : busy || needUpdate ? "" : "下载完还要在这台电脑上转换一次，在较新的 Mac 上大约两分钟，旧一些的机器会更久，期间需要约 1.3 GB 可用空间。也可以先跳过，之后再下载。";
  gEls.modelNote.textContent = note; gEls.modelNote.hidden = !note;
}
function showPermissions(p) {
  // null: not macOS, or the helper is missing; then there is nothing to grant and the two steps are left out.
  gEls.sel.hidden = gEls.scr.hidden = gEls.regrant.hidden = !p;
  if (!p) return;
  setStep(gEls.sel, p.accessibility ? "ok" : "todo", p.accessibility ? "已允许" : "未允许");
  gEls.selTodo.hidden = p.accessibility;
  if (p.screen && screenWas === false) screenJustGranted = true;
  screenWas = p.screen;
  setStep(gEls.scr, p.screen ? "ok" : "todo", p.screen ? "已允许" : "未允许");
  gEls.scrTodo.hidden = p.screen;
  gEls.scrRe.hidden = p.screen && !screenJustGranted; // still offered right after granting: that is when macOS may want a restart
  gEls.regrant.hidden = p.accessibility && p.screen;
}
// One question to the app at a time; a second caller waits for the same answer.
function checkPermissions() {
  if (!guiding) return Promise.resolve();
  return permCheck ??= app.permissions().catch(() => null).then((p) => { permCheck = null; if (guiding) showPermissions(p); });
}
// The screen shortcut was pressed without the permission while the guide is open: its third step says what to do.
async function pointAtScreenStep() {
  await checkPermissions();
  if (!guiding || gEls.scr.hidden) return;
  gEls.scr.scrollIntoView({ block: "nearest" });
  gEls.scr.classList.add("flash");
  clearTimeout(flashTimer); flashTimer = setTimeout(() => gEls.scr.classList.remove("flash"), 1600);
}
// The parts of the guide that follow the app's state: which shortcuts are in use, and where the widget is found again.
function showGuideState() {
  const s = lastState;
  if (!s) return;
  for (const [cls, label] of [["g-key-sel", s.keys.selection], ["g-key-scr", s.keys.screen]]) for (const el of document.getElementsByClassName(cls)) el.innerHTML = keys(label);
  for (const el of document.getElementsByClassName("g-taken")) el.hidden = s.keysOk[el.dataset.key] !== false;
  // Without the helper (Windows, or a build without it) the shortcut checks the clipboard and needs no permission.
  gEls.freeKey.hidden = s.screen || !s.keysOk.selection;
  gEls.freeKey.innerHTML = `，或者复制后直接按 ${keys(s.keys.selection)}`;
  const mac = s.platform === "darwin";
  const back = iconHidden ? "在启动台或「应用程序」里再点一次人乎" : mac ? "点菜单栏里的人乎图标" : "点任务栏里的人乎图标";
  for (const el of document.getElementsByClassName("g-back")) el.textContent = back;
  gEls.where.textContent = iconHidden
    ? `菜单栏放不下人乎的图标，被系统藏起来了（带刘海的 MacBook 上常见）。要再打开这个小组件，在启动台或「应用程序」里再点一次人乎${s.keysOk.selection ? `，或者选中文字后按 ${s.keys.selection}` : ""}。`
    : mac ? "人乎没有程序坞图标，平时待在屏幕顶部的菜单栏里：点图标打开，点别处或按 Esc 收起。" : "人乎平时待在任务栏的通知区域里：点图标打开，点别处或按 Esc 收起。";
}
function openGuide() {
  guiding = true; document.body.classList.add("guiding"); gEls.box.hidden = false;
  gEls.slot.append(mEls.box);
  showGuideModel(); showGuideState(); checkPermissions();
  // The reader grants a permission in System Settings, not here: looked at again every two seconds, and when the window is back in front.
  clearInterval(permTimer); permTimer = setInterval(checkPermissions, 2000);
  gEls.box.parentElement.scrollTop = 0;
}
// seen: the reader clicked 开始使用, the only thing that keeps the guide from opening at the next launch.
function closeGuide({ seen = false } = {}) {
  if (!guiding) return;
  guiding = false; clearInterval(permTimer); document.body.classList.remove("guiding"); gEls.box.hidden = true;
  gEls.box.after(mEls.box); // the model card goes back to its place above the box
  if (seen) app.guideSeen();
}
window.addEventListener("focus", checkPermissions);
gEls.selBtn.addEventListener("click", () => app.askPermission("accessibility").then(checkPermissions));
gEls.scrBtn.addEventListener("click", () => app.askPermission("screen").then(checkPermissions));
gEls.relaunch.addEventListener("click", () => app.relaunch());
gEls.start.addEventListener("click", () => closeGuide({ seen: true }));

function showState(s) {
  keyLabels = s.keys; lastState = s; showGuideState();
  els.pin.setAttribute("aria-pressed", String(!!s.pinned));
  els.pin.title = s.pinned ? "取消固定（点别处时自动收起）" : "固定为浮动窗口";
  els.screen.hidden = !s.screen; els.screen.title = `框选屏幕上的文字检测（${s.keys.screen}）`;
  const parts = [];
  if (s.keysOk.selection) parts.push(`<span>${keys(s.keys.selection)} ${s.screen ? "检测选中的文字" : "检测剪贴板"}</span>`);
  if (s.screen && s.keysOk.screen) parts.push(`<span>${keys(s.keys.screen)} 框选屏幕</span>`);
  els.hint.innerHTML = parts.length ? parts.join("") : "快捷键被其他程序占用，可以在 ⋯ 菜单的「快捷键」里换一组，或复制文字后点「粘贴并检测」";
}
document.body.classList.toggle("mac", navigator.userAgent.includes("Mac"));
app.onState(showState);
// The first launch (and every launch until the guide has been closed once) opens with the guide.
app.state().then((s) => { showState(s); if (s.guide) openGuide(); });
app.onDetect((m) => {
  // A copy made while another check runs is not checked; the menu bar must not keep showing "…" for it.
  if (m.quiet && job) { app.reportResult({ pct: null, verdict: "正在检测其他文字" }); return; }
  detect(m.text, m.from ?? { kind: "clipboard" }, { quiet: !!m.quiet });
});
app.onNotice((m) => {
  // With the guide open its own lines say both things (the notice sits under the hidden box).
  if (m.kind === "tray-hidden") { iconHidden = true; showGuideState(); }
  if (guiding) { if (m.kind === "screen-permission") pointAtScreenStep(); return; }
  if (m.kind === "screen-permission") notice("框选屏幕需要「屏幕录制」权限。请在系统弹出的窗口里允许，然后再按一次快捷键。", "打开屏幕录制设置", () => app.askPermission("screen"));
  else if (m.kind === "tray-hidden") notice(`菜单栏放不下人乎的图标，被系统藏起来了（带刘海的 MacBook 上常见）。之后可以在启动台或「应用程序」里再次打开人乎来打开小组件，或者选中文字后按 ${m.keys?.selection ?? keyLabels.selection}。`, "知道了", () => notice(null));
});
els.screen.addEventListener("click", () => app.checkScreen());
app.onCommand((cmd) => { if (cmd === "remove-model") removeModel(); else if (cmd === "guide") openGuide(); });
els.pin.addEventListener("click", async () => showState(await app.setPinned(els.pin.getAttribute("aria-pressed") !== "true")));
$("btn-menu").addEventListener("click", () => app.showMenu());

showInput();
showEngine();
prepare();

// Test hook: read the state without scraping the page.
if (app.dev) window.__zhDesktop = { get preparing() { return preparing; }, get modelReady() { return modelReady; }, get info() { return info; }, get job() { return job; }, get thresholds() { return thr; }, detect };
