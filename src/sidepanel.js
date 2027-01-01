import { statsPrivacyPath, endpoint, pilot } from "./community.js";
import { mountCommunity } from "./community_panel.js";
import { mountActivity } from "./activity_panel.js";
import { sourceOf } from "./activity.js";
import { BILI_SITES, BILI_SUBTITLE_PREFIX, coverSite, siteName } from "./bilibili_sites.js";
import { missingSites, syncArticleAccess, syncCoverAccess } from "./site_access.js";
import { makeChunks } from "./chunk.js";
import { sentenceLevel, summarizeChunk } from "./score_summary.js";
import { RemoteWorker, openEngine, send as toEngine } from "./engine_client.js";
import { biliReadSummary, BATCH_GAP_MS, batches, began, engineName, exportText, secs, steps, summarise, valid, verdict, whole } from "./speed.js";
import { readingSamples } from "./reading-samples.js";
import { modelStatus, removeAll } from "./modelstore.js";
import { downloadState, manualReason, rememberDownload } from "./first-download.js";
import { countTextChars, MIN_TEXT_CHARS, shortTextMessage } from "./text_length.js";
import { createAppealsStore } from "./appeals_store.js";
import { appealOffer } from "./appeal_offer.js";
import { ext } from "./ext.js";
import { COLUMN_ORIGINS } from "./zhihu_column.js";
import { ENGLISH, ENGLISH_OFF_TEXT, MIN_HAN, hanShare } from "./language.js";
import { directPdfUrl, isArxivAbstract, looksLikePdf, viewerPdfUrl } from "./pdf_url.js";
import { doubanReviewUrl, publicUrl, route, isDoubanWork, isDoubanPage } from "./douban.js";
import { bilibiliVideo, subtitleProblem } from "./bilibili.js";
import { compareVersions, getSeen, news, setSeen } from "./changelog.js";
import { clock, paragraphsFromCues, timeAt } from "./subtitles.js";

const $ = (id) => document.getElementById(id);
const extensionName = ext.i18n.getMessage("extensionName");
document.title = extensionName;
$("extension-name").textContent = extensionName;

const DEFAULT_CHUNK = 800;
const platforms = [
  { id: "feed", name: "知乎", icon: "知", note: "回答 · 文章" },
  { id: "bili", name: "哔哩哔哩", icon: "哔", note: "需要登录 B 站并授权。", extra: "bili-extend", action: "补齐个人空间和搜索页授权" },
  { id: "douban", name: "豆瓣", icon: "豆", note: "作品评论、笔记和社区长文。" },
];
for (const { id, name, icon, note, extra, action } of platforms) {
  const row = document.createElement("div");
  row.id = id === "feed" ? "zhihu-row" : id + "-row";
  // Static extension labels only, no page or user data.
  row.innerHTML = `<label class="sw"><i aria-hidden="true">${icon}</i><span>${name}<small id="${id}-note">${note}</small></span>
    <input type="checkbox" class="tog" id="opt-${id}"></label>`;
  if (extra) {
    const btn = document.createElement("button");
    btn.id = extra; btn.className = "link"; btn.textContent = action; btn.hidden = true;
    row.append(btn);
  }
  $("feed-row").append(row);
}
const statsEl = document.createElement("small");
statsEl.id = "feed-stats"; statsEl.hidden = true;
$("feed-note").after(statsEl);

const els = { engine: $("engine"), status: $("status"), progress: $("progress"), page: $("btn-page"), stop: $("btn-stop"),
  text: $("text"), follow: $("opt-follow"), hl: $("opt-hl"), feed: $("opt-feed"), feedBg: $("opt-feed-bg"),
  gWeak: $("g-weak"), gStrong: $("g-strong"), gNum: $("g-num"), summary: $("summary"),
  sumTitle: $("sum-title"), sumLine: $("sum-line"), sumMeta: $("sum-meta"), sumDoc: $("sum-doc"), sumScope: $("sum-scope"), sumHl: $("sum-hl"), list: $("chunks"),
  appealSeen: $("appeal-seen"), appealGo: $("appeal-go"), appealForm: $("appeal-form"), answers: $("answer-list") };

const params = new URLSearchParams(location.search);
let STRONG = 0.9; // sentence mean at or above this is shown as a strong signal; set by the model's config
const MODEL = __MODEL__; // filled in at build time from the packaged model's config
const SITE = __SITE__; // the project website (zhihuman.web.app)
const BILINGUAL = MODEL.kind === "rbt3" || MODEL.kind === "laya3";
const SCORES_EN = BILINGUAL && ENGLISH; // the model reads English, and scoring it is switched on
const REMOTE = MODEL.remote === true; // weights are downloaded on first use instead of being packaged
const PDF_MAX_PAGES = 80, PDF_MAX_MB = 60; // a PDF is read up to this many pages, and not at all past this size
const EN_STOP = new Set("the of and to in is that for it with as was on are be this by at from or an have not but they which you we his her their has had were been its".split(" "));
{
  const set = (id, text) => { const el = document.getElementById(id); if (el) { if (text) el.textContent = text; else el.remove(); } };
  set("input-hint", `选中文字时只检测所选部分，至少需要 ${MIN_TEXT_CHARS} 字。`);
  set("foot-thr", `按句子平均 AI 概率标色：达到 ${MODEL.token.toFixed(3)} 为弱信号（黄），达到 ${MODEL.strong.toFixed(2)} 为强信号（红）。`);
  // English scoring is off in the bilingual builds unless switched on at build time.
  const englishOff = BILINGUAL && !ENGLISH ? "；英文检测暂时关闭" : "";
  set("foot-train", MODEL.kind === "laya3"
    ? `当前模型：${MODEL.name}，训练数据来自知乎、论文等，其他文体未经独立验证${englishOff}。`
    : BILINGUAL
    ? `当前模型：${MODEL.name}，对人写的散文和报道误报明显${englishOff}。`
    : `当前模型：${MODEL.name}，只在知乎回答上验证过。`);
  // Every request is listed on the privacy page; here, in one line, what goes out at all. A build without the
  // statistics service sends none, and one with the model packaged downloads none.
  const net = document.getElementById("foot-net");
  if (net) {
    const a = document.createElement("a"); a.href = new URL(statsPrivacyPath(navigator.userAgent), SITE).href; a.target = "_blank"; a.rel = "noopener"; a.className = "link"; a.textContent = "详情";
    net.append((pilot ? "除了经你同意的使用统计和帖子信息，" : endpoint ? "除了使用统计和你选择分享的帖子信息，" : "") + "联网只用于" + (REMOTE ? "下载模型、" : "")
      + "每天更新一次被申诉帖子的名单，以及读取你要检测的 PDF、B 站字幕和豆瓣正文。", a);
  }
  const foot = document.getElementById("foot-allow");
  if (foot) {
    const a = document.createElement("a"); a.href = new URL("allowlist/", SITE).href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = "申诉公示";
    foot.append("觉得误判，可以把帖子放到", a, "请读者投票。");
  }
  set("foot-src", BILINGUAL ? "" : "\"模型猜测的来源\"只在 11 个已知模型里选,不包含豆包、元宝、文心等,仅供参考。");
  set("foot-chunk", "同一句话分块不同，分数可能变化；几句被标记不能说明作者用了 AI。");
}

let worker = null, ready = null, engine = null, aiThr = null, tokThr = null, modelName = "";
let fallbackBackend = null; // set to "wasm" after the GPU backend fails at run time
let noHalf = false; // set after the float16 graph fails at run time: the GPU is tried again with the float32 graph first
// What to change before the model is loaded again after a backend failure. Returns a note for the status line.
function stepDown() {
  if (engine?.backend !== "webgpu") return "";
  if (engine.half) { noHalf = true; return "(改用单精度计算)"; }
  fallbackBackend = "wasm"; return "(改用 CPU)";
}
let jobSeq = 0, job = null;
let lastInput = null; // what the last run was about to score, for tests
let runSeq = 0;      // bumped whenever a run is started or abandoned; stale async steps check it
let scoring = false; // true while the worker is working through the current job
const HIGHLIGHT_SETTING = "page-highlights";
function highlightsOn() {
  try { return localStorage.getItem(HIGHLIGHT_SETTING) === "1"; } catch { return els.hl.checked; }
}
els.hl.checked = highlightsOn();
const finished = new Map(); // "tabId|url" -> finished job, so switching back to a page does not re-run inference
const FINISHED_MAX = 20;
let follow = false, followTimer = null, myWindowId = null;

function setStatus(text, isError = false) {
  els.status.textContent = text;
  els.status.classList.toggle("error", isError);
}
function setBusy(busy) {
  els.page.disabled = busy;
  els.stop.hidden = !busy; els.stop.disabled = false;
}

function describeEngine(info) {
  const where = info.backend === "webgpu" ? `显卡(WebGPU${info.half ? ",半精度" : ""})` : `CPU(WASM,${info.threads} 线程)`;
  return `${modelName} · 本机推理:${where} · 加载 ${(info.loadMs / 1000).toFixed(1)} 秒` + (info.note ? ` · ${info.note}` : "");
}

// The header has room for a few words; the full line is in the settings.
function showEngine(info) {
  els.engine.classList.toggle("ready", !!info);
  els.engine.textContent = info ? `模型就绪 · ${info.backend === "webgpu" ? "显卡" : "CPU"}` : "模型未加载";
  const full = $("engine-full"); if (full) full.textContent = info ? describeEngine(info) : "模型未加载";
  els.engine.title = info ? describeEngine(info) : "";
}

function resetWorker() {
  worker?.terminate(); worker = null; ready = null; engine = null;
  showEngine(null);
}

function startWorker() {
  if (ready) return ready;
  // The worker itself lives in the background page (offscreen.js), shared with the zhihu badges.
  const w = new RemoteWorker();
  worker = w;
  ready = new Promise((resolve, reject) => {
    w.addEventListener("message", (ev) => {
      if (w !== worker) return;
      const m = ev.data;
      if (m.type === "status") {
        if (modelBusy) downloadProgress(m);
        if (document.body.dataset.state === "running") {
          setStatus(m.text);
          if (typeof m.progress === "number") { els.progress.hidden = false; els.progress.value = m.progress; }
          else els.progress.hidden = true;
        }
      } else if (m.type === "ready") {
        engine = m.info; aiThr = m.aiThreshold; tokThr = m.tokenThreshold; STRONG = m.strongThreshold; modelName = m.modelName;

        showEngine(engine);
        if (REMOTE) modelNowReady();
        resolve();
      } else if (m.type === "error" && m.phase === "init") {
        reject(Object.assign(new Error(m.message), { code: m.code }));
      } else onJobMessage(m);
    });
    w.addEventListener("error", (e) => {
      if (w !== worker) return;
      const message = e?.message || "未知错误";
      if (!engine) { reject(new Error(message)); return; }
      // The worker died after it was ready: drop it so the next run starts clean.
      const wasScoring = scoring;
      resetWorker();
      if (wasScoring) { scoring = false; renderSummary(true); finish(`检测中断：${message}，再点一次检测即可。`, true); }
    });
  });
  ready.catch(() => { if (w === worker) resetWorker(); });
  w.postMessage({ type: "init", forceBackend: fallbackBackend ?? params.get("backend"), noHalf: noHalf || params.get("half") === "0", allowDownload: modelBusy, prefer: document.getElementById("model-src")?.value || null, testSources: TEST_SOURCES });
  return ready;
}

// Run one of the helpers that extract.js installed in the page.
// frameId names a frame inside the page (a PDF it embeds); without it the helper runs in the top frame.
async function inPage(tabId, method, args = [], frameId = null) {
  const [{ result }] = await ext.scripting.executeScript({
    target: frameId == null ? { tabId } : { tabId, frameIds: [frameId] }, args: [method, args],
    func: (method, args) => {
      const api = globalThis.__zhAiDetectPage;
      if (!api) throw new Error("page helper missing");
      return api[method](...args);
    },
  });
  return result;
}

// Sentence level from the mean per-token probability.
function sentLevel(mean) { return sentenceLevel(mean, tokThr, STRONG); }
const LABEL = { strong: "强 AI 信号", weak: "弱 AI 信号", below: "未见 AI 信号" };

// Per-chunk totals over its scored sentences.
function chunkStats(r) { return summarizeChunk(r, tokThr, STRONG); }
const flaggedSentences = (r) => r.sentences.filter((x) => { const lv = sentLevel(x.mean); return lv === "weak" || lv === "strong"; });
const stripLen = (t) => t.replace(/\s+/g, "").length;
// A sentence as the page helper wants it: its text and its whitespace-free offset inside the chunk.
const pageItem = (text, x) => ({ text: text.slice(x.s, x.e), off: stripLen(text.slice(0, x.s)) });
const anchorOf = (text, r) => { const x = r.sentences.reduce((a, b) => (b.e - b.s > a.e - a.s ? b : a), r.sentences[0]); return x ? pageItem(text, x) : null; };

function fmtP(p) {
  if (p >= 0.01) return p.toFixed(2);
  if (p >= 0.0001) return p.toFixed(4);
  return "<0.0001";
}

async function highlightChunk(j, i) {
  const r = j.results[i];
  if (!j.locatable || j.video || !r) return;
  const text = j.chunks[i];
  const items = flaggedSentences(r).map((x) => ({ ...pageItem(text, x), level: sentLevel(x.mean) }));
  if (!items.length) return;
  try {
    j.hl[i] = await inPage(j.tabId, "highlightSentences", [items, anchorOf(text, r)]);
  } catch { j.hl[i] = { found: 0, missed: 0, failed: items.length }; }
  if (j === job) renderHlNote();
}

function renderHlNote() {
  if (!job) { els.sumHl.hidden = true; return; }
  const done = job.hl.filter(Boolean);
  // A PDF is drawn by the browser's viewer, not as page text: there is nothing to mark. Say so by the switch.
  if (/^pdf/.test(job.source)) { els.sumHl.hidden = false; els.sumHl.textContent = "PDF 里不能高亮,被标记的句子列在下面。"; return; }
  if (!job.locatable || job.video || !els.hl.checked || !done.length) { els.sumHl.hidden = true; return; }
  const ok = done.reduce((a, n) => a + n.found, 0), missed = done.reduce((a, n) => a + n.missed, 0), failed = done.reduce((a, n) => a + (n.failed ?? 0), 0);
  els.sumHl.hidden = false;
  els.sumHl.textContent = failed
    ? `网页已变化或权限失效,有 ${failed} 个句子没能在网页中高亮。`
    : missed ? `已在网页中高亮 ${ok} 个句子;另有 ${missed} 个在网页中没有找到对应文字。`
    : `已在网页中高亮 ${ok} 个句子。`;
}

// The heading of a post on a discussion page, shown above its first chunk with that post's own totals.
function renderGroup(g) {
  const el = els.list.children[g.from]?.querySelector(".group"); if (!el) return;
  const done = job.results.slice(g.from, g.to).filter(Boolean);
  const tot = { chars: 0, weakChars: 0, strongChars: 0, sents: 0, flagged: 0 };
  for (const r of done) { const st = chunkStats(r); for (const k of Object.keys(tot)) tot[k] += st[k]; }
  const pct = Math.round((100 * (tot.weakChars + tot.strongChars)) / Math.max(1, tot.chars));
  el.querySelector(".group-stat").textContent = !done.length ? "" : `${tot.sents} 句中 ${tot.flagged} 句有 AI 信号 · ${pct}%` + (done.length < g.to - g.from ? "(检测中)" : "");
  el.dataset.level = !done.length ? "" : tot.strongChars ? "strong" : tot.flagged ? "weak" : "below";
}

function renderPending(chunks) {
  els.list.replaceChildren(...chunks.map((text, i) => {
    const li = document.createElement("li");
    li.className = "chunk pending";
    li.dataset.index = String(i);
    const g = job?.groups?.find((x) => x.from === i);
    if (g) {
      const head = document.createElement("div"); head.className = "group";
      const name = document.createElement("strong"); name.textContent = g.title;
      const stat = document.createElement("span"); stat.className = "group-stat";
      head.append(name, stat); li.append(head);
    }
    const head = document.createElement("div"); head.className = "head";
    const left = document.createElement("span"); left.textContent = `第 ${i + 1} 块 · ${text.length} 字`;
    const tag = document.createElement("span"); tag.className = "tag"; tag.textContent = "等待中";
    head.append(left, tag);
    const pv = document.createElement("p"); pv.className = "preview"; pv.textContent = text;
    li.append(head, pv);
    return li;
  }));
}

const FOLD_AT = 5, FOLD_KEEP = 3; // a chunk with more flagged sentences than FOLD_AT shows FOLD_KEEP of them until opened
function renderChunk(i, r) {
  const li = els.list.children[i];
  if (!li) return;
  const st = chunkStats(r), text = job.chunks[i], unit = job.video?.unit ?? "句";
  li.className = `chunk ${st.level}`;
  li.querySelector(".tag").textContent = st.flagged ? `${st.flagged}/${st.sents} ${unit}有 AI 信号` : LABEL.below;
  if (job.locatable) {
    li.tabIndex = 0; li.setAttribute("role", "button");
    li.setAttribute("aria-label", `第 ${i + 1} 块,${st.sents} ${unit}中 ${st.flagged} ${unit}有 AI 信号,` + (job.video ? "在视频里跳到这里" : "在页面中定位这段文字"));
    li.title = job.video ? "点击让视频跳到这里" : "点击在页面中定位";
  } else li.style.cursor = "default";
  if (st.flagged) {
    // Replace the preview with the flagged sentences themselves.
    const box = document.createElement("div"); box.className = "sents";
    for (const x of flaggedSentences(r)) {
      const lv = sentLevel(x.mean);
      const p = document.createElement("p"); p.className = `sent ${lv}`; p.dataset.s = String(x.s); p.dataset.e = String(x.e);
      const sc = document.createElement("span"); sc.className = "score"; sc.textContent = x.mean.toFixed(2);
      const at = job.video ? timeAt(job.video.paragraphs, job.chunks, i, x.s) : null;
      if (at != null) { const t = document.createElement("span"); t.className = "time"; t.textContent = clock(at); p.append(sc, t, text.slice(x.s, x.e).trim()); }
      else p.append(sc, text.slice(x.s, x.e).trim());
      p.title = job.video ? `${LABEL[lv]}:这段字幕里各 token 的平均 AI 概率 ${x.mean.toFixed(2)}。点击让视频跳到这里` : `${LABEL[lv]}:这句话里各 token 的平均 AI 概率 ${x.mean.toFixed(2)}`;
      box.append(p);
    }
    // A long list is folded to its first sentences; the rest opens in place.
    if (box.children.length > FOLD_AT) {
      box.classList.add("folded");
      const more = document.createElement("button"); more.type = "button"; more.className = "link more-sents";
      const label = () => { more.textContent = box.classList.contains("folded") ? `展开其余 ${box.querySelectorAll(".sent").length - FOLD_KEEP} ${unit}` : "收起"; };
      more.addEventListener("click", (e) => { e.stopPropagation(); box.classList.toggle("folded"); label(); });
      more.addEventListener("keydown", (e) => e.stopPropagation());
      label(); box.append(more);
    }
    li.querySelector(".preview").replaceWith(box);
  }
  const doc = document.createElement("p"); doc.className = "src";
  const isAi = r.pAi >= aiThr;
  doc.textContent = `整块分类分数 ${fmtP(r.pAi)}(${isAi ? "达到" : "低于"}阈值 ${aiThr.toFixed(6)})`
    + (isAi && r.top ? " · 模型猜测的来源(只在 11 个已知模型里选):" + r.top.map((t) => `${t.key.split("/")[1]} ${(t.p * 100).toFixed(0)}%`).join(" · ") : "");
  li.append(doc);
  if (r.truncated) {
    const t = document.createElement("p"); t.className = "src"; t.textContent = "这一块超过模型长度上限,末尾部分没有被检测。";
    li.append(t);
  }
  const g = job.groups?.find((x) => i >= x.from && i < x.to);
  if (g) renderGroup(g);
}

function renderSummary(final) {
  if (!job) return;
  const done = job.results.filter(Boolean);
  if (!done.length) { els.summary.hidden = true; return; }
  const tot = { chars: 0, weakChars: 0, strongChars: 0, sents: 0, flagged: 0, strong: 0 };
  let tokens = 0, pAiSum = 0, propSum = 0;
  for (const r of done) {
    const st = chunkStats(r);
    for (const k of Object.keys(tot)) tot[k] += st[k];
    // Whole-text scores: token-weighted mean over chunks, as the reference implementation does over windows.
    tokens += r.bodyTokens; pAiSum += r.pAi * r.bodyTokens; propSum += r.proportion * r.bodyTokens;
  }
  const truncated = done.filter((r) => r.truncated).length;
  const chars = Math.max(1, tot.chars), flaggedChars = tot.weakChars + tot.strongChars;
  els.summary.hidden = false;
  els.sumTitle.textContent = job.title || "检测结果";
  const partial = done.length < job.chunks.length;
  const prog = !partial ? "" : final ? `(只检测了 ${done.length}/${job.chunks.length} 块,其余未检测)` : `(已完成 ${done.length}/${job.chunks.length} 块)`;
  const pct = Math.round((100 * flaggedChars) / chars);
  const [n, u] = job.video?.unit === "段" ? ["段", "段"] : ["个句子", "句"];
  els.sumLine.textContent = tot.flagged
    ? `${tot.sents} ${n}中 ${tot.flagged} ${u}出现 AI 信号(其中强信号 ${tot.strong} ${u}),约占已检测文字的 ${pct}%。${prog}`
    : `${tot.sents} ${n}都没有出现 AI 信号。${prog}`;
  const secs = (job.ms / 1000).toFixed(1);
  els.sumMeta.textContent = `${job.sourceLabel} · 共 ${tot.chars} 字 · 推理用时 ${secs} 秒 · 句子阈值 ${tokThr.toFixed(3)}`
    + (truncated ? ` · ${truncated} 块过长,末尾未检测` : "")
    + (job.groups ? ` · ${job.groups.length} 条发言分别检测` + (job.skippedPosts ? `,另有 ${job.skippedPosts} 条不足 ${MIN_TEXT_CHARS} 字未检测` : "") : "");
  const pAi = pAiSum / tokens, prop = propSum / tokens;
  els.sumDoc.textContent = `模型的另外两个输出:全文分类分数 ${fmtP(pAi)}(阈值 ${aiThr.toFixed(6)},${pAi >= aiThr ? "判为 AI" : "判为人类"})· 估计 AI 占比 ${Math.round(prop * 100)}%`;
  els.gWeak.setAttribute("stroke-dasharray", `${(100 * flaggedChars) / chars} 100`);
  els.gStrong.setAttribute("stroke-dasharray", `${(100 * tot.strongChars) / chars} 100`);
  $("gauge").querySelector("figcaption").textContent = job.video ? "字幕 AI 信号占比" : "AI 信号占比";
  els.gNum.textContent = `${pct}%`;
  job.summary = { ...tot, pct, pAi, proportion: prop };
  setBadge(job.tabId, `${pct}%`, tot.strongChars ? "#c9372c" : flaggedChars ? "#b26a00" : "#5f6b7a");
  els.summary.classList.toggle("cached", !!job.restored);
  const notes = [];
  if (!BILINGUAL && job.source !== "zhihu" && !job.video) notes.push("这类文本的准确率未经验证。");
  if (job.otherLatin) notes.push("这段文字看起来不是中文或英文,模型没有在其他语言上训练,结果不可靠。");
  if (job.lowHan) notes.push(BILINGUAL ? "中文比例偏低，其中英文句子的结果不可靠。" : "这段文字里中文比例偏低,模型只适用于中文。");
  notes.push(...(job.notes ?? []));
  // The spot check that found many false positives on human prose and reporting was of the RBT3 model; the
  // laya3 model card claims no independent check outside its training genres, and no such finding either.
  notes.push(MODEL.kind === "rbt3" ? "有 AI 信号不等于 AI 写的，散文和报道尤其容易误报。" : BILINGUAL ? "有 AI 信号不等于 AI 写的，结果请谨慎看待。" : "有 AI 信号不等于 AI 写的。");
  els.sumScope.textContent = notes.join("");
  renderAppeal(final && !partial, truncated > 0);
}

// ---- 申诉公示 ----
// Below the result of a post of the vocabulary (知乎 answer or article, B 站 video, 豆瓣 review): 「有人申诉」 when
// the post is on the appeals list (looked up on this device), and 「认为误报？去申诉」 when the list's switch is on.
// The one-click appeal is put together here, from the start of the text that was scored (src/appeal_offer.js),
// and opened by the background; nothing is sent until the reader confirms on the website.
const appeals = createAppealsStore({ site: SITE });
let appealRun = 0, answersTab = null;
const openInTab = (message) => ext.runtime.sendMessage(message).catch(() => false);
function hideAppeal() {
  appealRun++;
  for (const el of [els.appealSeen, els.appealGo, els.appealForm]) if (el) el.hidden = true;
  answersTab = null;
  if (els.answers) { els.answers.hidden = true; els.answers.replaceChildren(); }
}
// A 知乎 question page is scored by its badges, answer by answer; the panel lists each answer's result as its page
// reports it (src/zhihu_feed.js answerEntries), each with its own entries: 「有人申诉」 when the post is on the list,
// and 「认为误报？去申诉」 with the one-click appeal its badge has (the same conditions: the list's switch, a known
// build, an excerpt). Here they are always shown, not on hover. `answersTab` is the tab whose answers are listed.
const ANSWER_LEVEL = { ai: "判为 AI", some: "部分有 AI 信号", clear: "未见明显 AI 信号" };
// The page reports its answers after every change it sees, mostly with nothing new: a row is redrawn only when what it
// shows changed, and in place, so that the keyboard (or a screen reader) on one of its entries stays where it was.
function renderAnswers() {
  const box = els.answers;
  if (!box || answersTab == null) return;
  const list = Array.isArray(feedStats.get(answersTab)?.answers) ? feedStats.get(answersTab).answers : [];
  const had = new Map([...box.children].map((li) => [li.dataset.key, li]));
  const focused = box.contains(document.activeElement) ? document.activeElement : null;
  let refocus = null;
  const rows = list.filter((a) => a && typeof a.key === "string" && Number.isSafeInteger(a.pct)).map((a, i) => {
    const sig = JSON.stringify([a.name ? a.name : i, a.pct, a.level ?? "", a.scope ?? "", a.appeal ?? null, a.offer ?? null]);
    const old = had.get(a.key);
    had.delete(a.key);
    if (old && old.dataset.sig === sig) return old;
    const li = answerRow(a, i);
    li.dataset.sig = sig;
    // The keyboard was on this row's entry: it goes to the same entry of the row drawn in its place.
    if (old && focused && old.contains(focused)) refocus = li.querySelector(focused.tagName.toLowerCase() + ".appeal") ?? li.querySelector(".appeal");
    old?.remove();
    return li;
  });
  for (const li of had.values()) li.remove();
  rows.forEach((li, i) => { if (box.children[i] !== li) box.insertBefore(li, box.children[i] ?? null); });
  // A row that moved keeps the keyboard on its entry too.
  if (refocus) refocus.focus();
  else if (focused?.isConnected && document.activeElement !== focused) focused.focus();
  box.hidden = !box.childElementCount;
}
function answerRow(a, i) {
  const li = document.createElement("li");
  li.dataset.key = a.key;
  const who = document.createElement("span"); who.className = "who"; who.textContent = a.name ? `${a.name} 的回答` : `第 ${i + 1} 条回答`;
  const pct = document.createElement("span"); pct.className = "pct"; pct.dataset.level = a.level ?? ""; pct.textContent = `${a.scope === "excerpt" ? "摘要 " : ""}${a.pct}% AI`;
  pct.title = ANSWER_LEVEL[a.level] ?? "";
  li.append(who, pct);
  const acts = document.createElement("span"); acts.className = "acts";
  if (typeof a.appeal === "string") {
    const seen = document.createElement("a"); seen.className = "appeal"; seen.href = "#"; seen.textContent = els.appealSeen.textContent; seen.title = els.appealSeen.title;
    seen.addEventListener("click", (e) => { e.preventDefault(); openInTab({ type: "open-appeal", link: a.appeal }); });
    acts.append(seen);
  }
  if (typeof a.offer === "string") {
    const go = document.createElement("button"); go.type = "button"; go.className = "appeal"; go.textContent = els.appealGo.textContent; go.title = els.appealGo.title;
    go.addEventListener("click", () => openInTab({ type: "open-submit", url: a.offer }));
    acts.append(go);
  }
  if (acts.childElementCount) li.append(acts);
  return li;
}
async function renderAppeal(complete, cut) {
  hideAppeal();
  const mine = appealRun, j = job;
  if (!complete || !j?.url || !j.summary || !els.appealGo) return;
  const offer = appealOffer({ url: j.url, body: j.body, s: j.summary.pct, sc: cut || j.head ? "head" : "full", m: MODEL.name, x: __VERSION__ });
  if (!offer) return;
  const review = await appeals.lookup(offer.post);
  if (mine !== appealRun || job !== j) return;
  if (review) { els.appealSeen.hidden = false; els.appealSeen.onclick = (e) => { e.preventDefault(); openInTab({ type: "open-appeal", link: review }); }; }
  if (!appeals.submit) return;
  if (offer.button) { els.appealGo.hidden = false; els.appealGo.onclick = () => openInTab({ type: "open-submit", url: offer.button }); }
  else if (offer.form) { els.appealForm.hidden = false; els.appealForm.querySelector("a").onclick = (e) => { e.preventDefault(); openInTab({ type: "open-submit", url: offer.form }); }; }
}
// The list arrived or changed while a result is shown: look again.
appeals.onChange(() => { if (job?.summary && document.body.dataset.state === "done") renderSummary(true); });
appeals.load();

function setBadge(tabId, text, color) {
  if (tabId == null || !ext.action) return;
  // Tab-specific badge; Chrome clears it by itself when the tab navigates.
  if (text) {
    ext.action.setBadgeBackgroundColor({ tabId, color }).catch(() => {});
    ext.action.setBadgeTextColor?.({ tabId, color: "#ffffff" }).catch(() => {});
  }
  ext.action.setBadgeText({ tabId, text }).catch(() => {});
}

function remember(j) {
  if (!j.key) return;
  finished.delete(j.key); finished.set(j.key, j);
  while (finished.size > FINISHED_MAX) finished.delete(finished.keys().next().value);
}

function restore(j) {
  reportUsage("reuse");
  job = j; job.restored = true;
  renderPending(j.chunks);
  j.results.forEach((r, i) => { if (r) renderChunk(i, r); });
  renderSummary(true); renderHlNote();
  finish("检测完成。");
}

function onJobMessage(m) {
  if (!job || m.job !== job.id) return;
  if (m.type === "chunk") {
    job.results[m.index] = m.result; job.ms += m.ms;
    renderChunk(m.index, m.result); renderSummary(false);
    highlightChunk(job, m.index);
    els.progress.hidden = false; els.progress.value = (m.index + 1) / job.chunks.length;
    if (!els.stop.disabled) setStatus(`正在检测第 ${Math.min(m.index + 2, job.chunks.length)}/${job.chunks.length} 块…`);
  } else if (m.type === "done") {
    if (scoring && !els.stop.disabled && job.results.filter(Boolean).length === job.chunks.length)
      reportUsage(sourceOf(job.source), countTextChars(job.chunks.join("\n")), job.summary?.pct, !job.auto,
        !job.head && !job.video?.multiPart && !job.groups && !job.results.some(r => r.truncated));
    scoring = false; remember(job); renderSummary(true); finish("检测完成。");
  } else if (m.type === "cancelled") {
    scoring = false; renderSummary(true); finish("已停止,上面是已完成部分的结果。");
  } else if (m.type === "error") {
    scoring = false; renderSummary(true);
    if (m.fatal) {
      const next = stepDown();
      resetWorker();
      finish(`检测中断：${m.message}，再点一次检测即可${next}。`, true);
    } else finish(`检测中断:${m.message}`, true);
  }
}

function finish(text, isError = false) {
  els.progress.hidden = true; setBusy(false); setStatus(text, isError);
  els.list.querySelectorAll("li.chunk.pending .tag").forEach((t) => { t.textContent = "未检测"; });
  document.body.dataset.state = isError ? "error" : "done";
}

const SOURCE_LABEL = { thread: "讨论页里的各条发言", selection: "页面选中的文字", weixin: "公众号正文", zhihu: "知乎回答正文", readability: "自动识别的正文", page: "页面全部文字", paste: "粘贴的文本",
  paper: "论文正文", pdf: "PDF 正文", "pdf-embed": "网页里嵌入的 PDF", "pdf-file": "本地 PDF 文件", subtitles: "B站视频字幕" };
const DOUBAN_STATUS = {
  feed: "结果标在每条短评和长评旁。",
  select: "请打开一篇长评或小组主帖，或先选中文字。",
  "group-access": "无法确认这个主帖公开，请选中文字再检测。",
  expand: "请先在豆瓣展开全文，再点「检测当前页面」。",
  missing: "没有找到正文，可以选中文字再检测。",
};

// A discussion page comes as sections, one per post. Each is chunked on its own so that no chunk mixes two
// people's writing; posts under the minimum length are left out, as a whole page would be.
function chunkSections(sections, target) {
  const chunks = [], groups = []; let skipped = 0;
  for (const s of sections) {
    if (countTextChars(s.paragraphs.join("\n")) < MIN_TEXT_CHARS) { skipped++; continue; }
    const own = makeChunks(s.paragraphs, target);
    if (!own.length) continue;
    groups.push({ title: s.title, from: chunks.length, to: chunks.length + own.length });
    chunks.push(...own);
  }
  return { chunks, groups, skipped };
}

// `head`: only the beginning of the post is scored (long subtitles), as a one-click appeal then says.
async function analyse({ paragraphs, sections = null, title, source, sourceLabel = SOURCE_LABEL[source] ?? source, tabId, key, auto, url = null, head = false, locatable = tabId != null, notes = [], video = null }, run) {
  const chars = countTextChars(paragraphs.join("\n"));
  if (chars < MIN_TEXT_CHARS) {
    setBadge(tabId, "");
    finish(shortTextMessage(chars));
    return;
  }
  const grouped = sections ? chunkSections(sections, DEFAULT_CHUNK) : null;
  if (grouped && !grouped.chunks.length) { setBadge(tabId, ""); finish(`这个页面有 ${sections.length} 条发言,每条都不足 ${MIN_TEXT_CHARS} 字,没有检测。`); return; }
  const chunks = grouped ? grouped.chunks : makeChunks(paragraphs, DEFAULT_CHUNK);
  const cached = auto && source !== "selection" ? finished.get(key) : null;
  if (cached?.chunks.length === chunks.length && chunks.every((text, i) => text === cached.chunks[i])) {
    cached.hl = new Array(chunks.length);
    restore(cached);
    for (let i = 0; i < chunks.length && run === runSeq; i++) await highlightChunk(cached, i);
    return;
  }
  const joined = chunks.join("");
  const han = (joined.match(/\p{Script=Han}/gu) ?? []).length;
  const letters = (joined.match(/[\p{L}\p{N}]/gu) ?? []).length || 1;
  const latin = BILINGUAL ? (joined.match(/\p{Script=Latin}/gu) ?? []).length : 0;
  lastInput = { title, source, paragraphs, notes, locatable, video };
  if (SCORES_EN ? (han + latin) / letters < 0.5 : BILINGUAL ? hanShare(joined) < MIN_HAN : han / letters < 0.1) {
    finish(SCORES_EN ? "这段文字基本不是中文或英文,已取消检测。" : BILINGUAL ? ENGLISH_OFF_TEXT : "这段文字基本不是中文。模型只适用于中文文本,已取消检测。", !auto); return;
  }
  // Latin-script text with few English function words is probably another language: score it, but say so.
  let otherLatin = false;
  if (SCORES_EN && latin > han) {
    const words = joined.toLowerCase().match(/\p{Script=Latin}+/gu) ?? [];
    otherLatin = words.length >= 30 && words.filter((w) => EN_STOP.has(w)).length / words.length < 0.15;
  }
  if (REMOTE && !modelReady) { finish(modelBusy ? "模型还在下载，完成后再检测。" : "请先下载检测模型(见上方)。", !auto); return; }
  job = { auto: !!auto, id: ++jobSeq, chunks, results: new Array(chunks.length), hl: new Array(chunks.length), ms: 0, title, source, url: source === "selection" ? null : url,
    body: grouped ? null : paragraphs.join("\n"), head,
    sourceLabel, locatable, tabId, key: source === "selection" ? null : key, lowHan: !SCORES_EN && (BILINGUAL ? hanShare(joined) : han / letters) < 0.5, otherLatin, notes,
    groups: grouped?.groups ?? null, skippedPosts: grouped?.skipped ?? 0, video };
  document.body.dataset.state = "running";
  els.summary.hidden = true; els.sumHl.hidden = true;
  renderPending(chunks);
  try {
    if (!engine) setStatus(`正在加载模型（约 ${MODEL.sizeMb} MB）…`);
    await startWorker();
  } catch (e) {
    if (run === runSeq) finish(`模型加载失败:${e.message}`, true);
    return;
  }
  if (run !== runSeq) return; // stopped while the model was loading
  setStatus(`正在检测第 1/${chunks.length} 块…`);
  els.progress.hidden = false; els.progress.value = 0;
  scoring = true;
  // Subtitles without punctuation are a kind of text the model has a prefix of its own for.
  worker.postMessage({ type: "score", job: job.id, chunks, wantTokens: params.has("tokens") });
}

function beginRun() {
  // A run that is still scoring is cancelled; its late messages are ignored because the job changes.
  if (scoring && job && worker) worker.postMessage({ type: "cancel", job: job.id });
  scoring = false;
  setBusy(true); els.list.replaceChildren(); els.summary.hidden = true; job = null;
  renderHlNote();
  hideAppeal();
  document.body.dataset.state = "running";
  return ++runSeq;
}

function pageErrorText(msg) {
  if (/gallery cannot be scripted|chrome:\/\/|chrome-extension:\/\/|moz-extension:\/\/|edge:\/\/|devtools:\/\/|view-source:|about:/i.test(msg)) {
    return "浏览器内置页、扩展页和应用商店页无法检测，可以把文字复制到上方输入框。";
  }
  if (/file:\/\//i.test(msg)) return "无法读取本地文件：请在扩展详情页打开「允许访问文件网址」，或点「打开 PDF」选择文件。";
  if (/Cannot access|permission|Missing host/i.test(msg)) return "没有这个页面的权限：请先点一下工具栏里的人乎图标再检测。";
  return `读取页面失败:${msg}`;
}

async function analysePage(tabId, { auto = false } = {}) {
  const run = beginRun();
  setStatus("读取页面正文…");
  try {
    if (tabId == null) {
      const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error("找不到当前标签页");
      tabId = tab.id;
    }
    const tab = await ext.tabs.get(tabId);
    if (run !== runSeq) return;
    const key = tab.url ? `${tabId}|${tab.url}` : null;
    // Switching back to a PDF that was already read shows the earlier result instead of reading the file again.
    const done = auto ? finished.get(key) : null;
    if (done?.source === "pdf" || done?.source === "pdf-embed") { restore(done); return; }
    try {
      await ext.scripting.executeScript({ target: { tabId }, files: ["extract.js"] });
    } catch (e) {
      // Firefox shows PDFs in a viewer no extension can script: read the file from here instead.
      if (looksLikePdf(tab.url)) { await analysePdf({ tabId, url: tab.url, title: tab.title, key, auto, inPage: false }, run); return; }
      // Another extension's PDF viewer page, which names the file in its address.
      const wrapped = viewerPdfUrl(tab.url);
      if (wrapped) { await analysePdf({ tabId, url: directPdfUrl(wrapped), title: tab.title, key, auto, inPage: false }, run); return; }
      throw e;
    }
    await inPage(tabId, "resetHighlights", [highlightsOn()]);
    const result = await inPage(tabId, "extract");
    if (run !== runSeq) return;
    if (result?.doubanStatus) {
      setBadge(tabId, "");
      finish(result.doubanStatus === "feed" ? doubanFeedNotice() : DOUBAN_STATUS[result.doubanStatus]);
      return;
    }
    if (result?.pdf) { await analysePdf({ tabId, url: result.url ?? tab.url, title: result.title || tab.title, key, auto, inPage: true }, run); return; }
    if (result?.list !== undefined) {
      const s = feedStats.get(tabId);
      const scope = result.listKind === "question"
        ? `已加载 ${result.list} 条回答，结果标在各回答的作者信息旁`
        : `本页 ${result.list} 篇的结果标在各自标题右侧`;
      finish(scope + (feedOn ? (s ? "" : "，没看到请刷新页面") : "（「平台自动标记」中的知乎已关闭）") + "。");
      if (result.listKind === "question") { answersTab = tabId; renderAnswers(); }
      return;
    }
    // A video page is read from its subtitles, not its text; a selection on it is still scored as selected.
    if (result?.source !== "selection" && bilibiliVideo(tab.url)) { await analyseVideo({ tabId, tab, key, auto }, run); return; }
    // A selection is scored as asked: on a page with several answers the URL may name a different one.
    const douban = result?.source === "douban";
    // Too little text of its own, but the page shows a PDF in a frame (a paper's preview page): read the PDF.
    if (!douban && result?.source !== "selection" && countTextChars((result?.paragraphs ?? []).join("\n")) < MIN_TEXT_CHARS) {
      // The tab itself may be a PDF that another viewer (Adobe Acrobat's extension) has taken over: the document
      // then does not say so, but its address still serves the file.
      let own = false;
      try { own = await inPage(tabId, "pdfProbe"); } catch { /* not reachable: carry on as a page */ }
      if (run !== runSeq) return;
      if (own) { await analysePdf({ tabId, url: result?.url ?? tab.url, title: tab.title, key, auto, inPage: true }, run); return; }
      const framed = await findPdfFrame(tabId, result?.embeddedPdf);
      if (run !== runSeq) return;
      if (framed) {
        await analysePdf({ tabId, url: framed.url, title: result?.title || tab.title, key, auto, inPage: framed.frameId != null, frameId: framed.frameId, embedded: true }, run);
        return;
      }
    }
    // A PDF address that could not be read as one (another viewer shows it, and the site refused a second request).
    if (!result?.paragraphs?.length && looksLikePdf(result?.url ?? tab.url)) throw pdfRefused();
    if (!douban && !result?.paragraphs?.length) throw new Error("页面上没有找到可检测的正文");
    const notes = douban ? ["只检测本篇已显示的正文，不含引文和回复。"] : result.references ? ["参考文献没有检测。"] : [];
    if (result.embeddedPdf && result.source !== "selection") notes.push("只检测了网页文字；要检测嵌入的 PDF，请在新标签页打开它。");
    if (isArxivAbstract(result.url ?? tab.url)) notes.push("只检测了 arXiv 摘要，打开全文可检测整篇。");
    await analyse({ ...result, tabId, key, auto, notes }, run);
  } catch (e) {
    if (run === runSeq) finish(e?.shown || e?.code === "password" || e?.code === "invalid" ? e.message : pageErrorText(String(e?.message ?? e)), !auto);
  }
}

// ---- Bilibili video ----------------------------------------------------------
// A video is scored from its subtitles. Cues are put together into paragraphs as subtitles.js explains; each paragraph
// keeps the times of its cues, so a flagged passage can take the video to where it is said.
const VIDEO_MAX_CHARS = 20000; // about an hour and a half of speech

// Run something in the video page's own JavaScript world, where bilibili_main.js put its helper.
async function inVideoPage(tabId, func, args = []) {
  const [{ result }] = await ext.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args });
  return result;
}

async function analyseVideo({ tabId, tab, key, auto }, run) {
  setStatus("读取视频字幕…");
  await ext.scripting.executeScript({ target: { tabId }, world: "MAIN", files: ["bilibili_main.js"] });
  const r = await inVideoPage(tabId, () => globalThis.__zhBili?.read());
  if (run !== runSeq) return;
  if (!r) throw Object.assign(new Error("读取 B站字幕失败:页面脚本没有运行。请刷新视频页面后再试。"), { shown: true });
  const declaration = r.declaredAi === true ? "B 站标注 · 含 AI。该标注针对视频，以下只检测字幕文字。" : "";
  const problem = subtitleProblem(r);
  if (problem) { setBadge(tabId, ""); finish((declaration ? "B 站标注 · 含 AI。" : "") + problem, !["none", "translated"].includes(r.status) && !auto); return; }
  const url = `https://www.bilibili.com/video/${r.bvid}/` + (r.part ? `?p=${r.part.p}` : "");
  let paragraphs = paragraphsFromCues(r.cues);
  const total = paragraphs.reduce((a, p) => a + p.text.length, 0);
  const notes = declaration ? [declaration] : [], head = total > VIDEO_MAX_CHARS;
  if (head) {
    let n = 0, i = 0;
    while (i < paragraphs.length && n + paragraphs[i].text.length <= VIDEO_MAX_CHARS) n += paragraphs[i++].text.length;
    paragraphs = paragraphs.slice(0, Math.max(1, i));
    const last = r.cues.findLast((c) => c.start <= (paragraphs.at(-1).marks.at(-1)[1])) ?? r.cues.at(-1);
    notes.push(`只检测了前 ${clock(last.end || last.start)} 的字幕。`);
  }
  notes.push(r.ai
    ? "检测的是 B 站 AI 字幕，识别错字会影响结果。"
    : "检测的是 UP 主上传的字幕。");
  if (!r.ai && r.spoken === "other") notes.push("这条字幕是翻译，结果反映的是译文。");
  else if (!r.ai && r.spoken !== "zh") notes.push("如果视频说的不是中文，结果反映的是译文。");
  // Speech recognition writes no punctuation: a "sentence" is then a whole paragraph, and results are counted as such.
  const text = paragraphs.map((p) => p.text).join(""), punctuated = (text.match(/[。！？!?]/g) ?? []).length >= text.length / 100;
  if (!punctuated) notes.push("字幕没有标点,结果按段给出。");
  notes.push("照 AI 稿子念的视频更可能有 AI 信号，即兴说话一般不会。");
  const title = r.title + (r.part ? ` · P${r.part.p} ${r.part.title}` : "");
  await analyse({ paragraphs: paragraphs.map((p) => p.text), title, source: "subtitles", tabId, key, auto, url, head, locatable: true, notes, video: { paragraphs, multiPart: !!r.part, unit: punctuated ? "句" : "段", want: { bvid: r.bvid, aid: r.aid, p: r.part?.p ?? 1 } } }, run);
}

// Take the video to the start of a scored passage: a flagged sentence, or the chunk when none is given.
async function seekVideo(index, sentence) {
  const ms = timeAt(job.video.paragraphs, job.chunks, index, sentence?.s ?? 0);
  if (ms == null) return;
  const seconds = Math.max(0, ms / 1000 - 1); // a second early, so the passage is heard from its start
  try {
    // The tab may have moved on to another video since the run: the helper then says "moved".
    const ok = await inVideoPage(job.tabId, (s, want) => globalThis.__zhBili?.seek(s, want) ?? false, [seconds, job.video.want]);
    if (ok === "moved") setStatus("这个标签页已经换成了别的视频,无法跳转。", true);
    else if (!ok) setStatus("没有找到视频播放器,无法跳转。", true);
    else setStatus(`视频已跳到 ${clock(ms)}。`);
  } catch { setStatus("无法跳转:视频页面已关闭或变化,或需要重新点击扩展图标授权。", true); }
}

// ---- PDF ---------------------------------------------------------------------
const SLICE = 4 << 20;
const fromBase64 = (b64) => { const bin = atob(b64), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
const tooLarge = (bytes) => Object.assign(new Error(`这个 PDF 有 ${Math.round(bytes / 1e6)} MB,超过了 ${PDF_MAX_MB} MB 的上限`), { shown: true, tooLarge: true });

// The file's bytes: fetched inside the tab (its own origin and cookies) when the page helper runs there,
// else from here, which works for files served to any origin (arXiv) and, with file access, local files.
// frameId: the frame inside the page that shows the PDF, when the PDF is embedded.
async function pdfBytes(tabId, url, viaPage, frameId = null) {
  if (viaPage) {
    try {
      if (frameId != null) await ext.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: ["extract.js"] });
      const { size, tooLarge: big } = await inPage(tabId, "pdfOpen", [PDF_MAX_MB * 1e6], frameId);
      if (big) throw tooLarge(size);
      const out = new Uint8Array(size);
      for (let at = 0; at < size; at += SLICE) out.set(fromBase64(await inPage(tabId, "pdfSlice", [at, Math.min(size, at + SLICE)], frameId)), at);
      inPage(tabId, "pdfClose", [], frameId).catch(() => {});
      return out;
    } catch (e) { if (e.shown) throw e; /* fall through to a direct read */ }
  }
  if (/^file:/i.test(url)) {
    // fetch() has no file: scheme; an extension page with file access can still read one with XHR.
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest(); x.open("GET", url); x.responseType = "arraybuffer";
      x.onload = () => (x.response?.byteLength ? resolve(new Uint8Array(x.response)) : reject(new Error(`无法读取 ${url}`)));
      x.onerror = () => reject(new Error(`无法读取 ${url}`)); x.send();
    });
  }
  const cannot = (why) => Object.assign(new Error(`无法下载这个 PDF（${why}），请保存到电脑后点「打开 PDF」。`), { shown: true });
  // With cookies first, for a PDF behind a login. Without the site's host permission the browser refuses a
  // request with cookies to a file served to any origin (Access-Control-Allow-Origin: *, as arXiv does), so
  // one that fails is sent again without them.
  let res;
  try { res = await fetch(url, { credentials: "include" }); } catch {
    try { res = await fetch(url, { credentials: "omit" }); } catch (e) { throw cannot(e?.message ?? e); }
  }
  if (!res.ok) throw cannot(`HTTP ${res.status}`);
  if (Number(res.headers.get("content-length")) > PDF_MAX_MB * 1e6) { res.body?.cancel(); throw tooLarge(Number(res.headers.get("content-length"))); }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > PDF_MAX_MB * 1e6) throw tooLarge(buf.length);
  return buf;
}

const isPdfData = (bytes) => { const head = String.fromCharCode(...bytes.subarray(0, 1024)); return head.includes("%PDF-"); };
const pdfRefused = () => Object.assign(new Error("网站没有交出这个 PDF，请先下载到电脑再点「打开 PDF」。"), { shown: true });

// pdf.js is loaded on first use only (about 2 MB with its worker).
let pdfModule = null;
const loadPdfReader = () => (pdfModule ??= import(new URL("./pdfread.js", import.meta.url).href).catch((e) => { pdfModule = null; throw e; }));

// Reads the PDF's text, then scores it like a page. Highlighting is not possible inside a PDF viewer.
async function readAndAnalysePdf(getBytes, { title, source, tabId = null, key = null, url = null, auto = false, notes: lead = [] }, run) {
  setStatus("读取 PDF…");
  const [bytes, { readPdf }] = await Promise.all([getBytes(), loadPdfReader()]);
  if (run !== runSeq) return;
  // Some sites hand the file over once and answer a second request with a verification or sign-in page.
  if (source !== "pdf-file" && !isPdfData(bytes)) throw pdfRefused();
  const doc = await readPdf(bytes, { maxPages: PDF_MAX_PAGES, isCancelled: () => run !== runSeq, onPage: (i, n) => { if (run === runSeq) setStatus(`读取 PDF 第 ${i}/${n} 页…`); } });
  if (run !== runSeq) return;
  if (!doc.paragraphs.length) throw Object.assign(new Error("这个 PDF 里没有可以读取的文字,可能是扫描件或图片。"), { shown: true });
  const notes = [...lead];
  if (doc.pagesRead < doc.pages) notes.push(`PDF 共 ${doc.pages} 页,只读取了前 ${doc.pagesRead} 页。`);
  if (doc.references) notes.push("参考文献没有检测。");
  notes.push("已略过页眉页脚、公式和图表里的文字。");
  await analyse({ paragraphs: doc.paragraphs, title: doc.title || title, source, tabId, key, auto, url, locatable: false, notes }, run);
}

// embedded: the PDF is shown inside a web page, in the frame frameId, or in a frame the extension cannot
// script (from another site) when frameId is null.
async function analysePdf({ tabId, url, title, key, auto, inPage: viaPage, frameId = null, embedded = false }, run) {
  const getBytes = () => pdfBytes(tabId, url, viaPage, frameId).catch((e) => {
    if (embedded && frameId == null && !e.tooLarge) {
      throw Object.assign(new Error("这个 PDF 来自其他网站，请在新标签页打开它再检测。"), { shown: true });
    }
    throw e;
  });
  await readAndAnalysePdf(getBytes, { title, source: embedded ? "pdf-embed" : "pdf", tabId, key, url, auto, notes: embedded ? ["检测的是网页里嵌入的 PDF。"] : [] }, run);
}

// The frame inside a page that shows a PDF: the one at `hint` (the page's largest PDF element) when several
// do. A frame from a site the extension cannot script is not listed, nor is one that has not loaded yet;
// then the hint alone is returned, and the panel tries to download the file itself.
async function findPdfFrame(tabId, hint) {
  let frames = [];
  try {
    // injectImmediately: without it the call waits for every frame to load, which a frame below the fold
    // with loading="lazy", or one whose site never answers, does not do.
    frames = await ext.scripting.executeScript({ target: { tabId, allFrames: true }, injectImmediately: true, func: () => (document.contentType === "application/pdf" ? location.href : null) });
  } catch { /* the page's frames could not be listed */ }
  const pdfs = frames.filter((f) => f.frameId !== 0 && f.result);
  const f = pdfs.find((x) => x.result === hint) ?? pdfs[0];
  if (f) return { frameId: f.frameId, url: f.result };
  return hint && /^(https?|file):/i.test(hint) ? { frameId: null, url: directPdfUrl(hint) } : null;
}

// A PDF file the reader picked or dropped on the panel.
async function analyseFile(file) {
  if (!file) return;
  const run = beginRun();
  try {
    if (file.size > PDF_MAX_MB * 1e6) throw tooLarge(file.size);
    await readAndAnalysePdf(async () => new Uint8Array(await file.arrayBuffer()), { title: file.name.replace(/\.pdf$/i, ""), source: "pdf-file" }, run);
  } catch (e) {
    if (run === runSeq) finish(e.shown || e.code ? e.message : `读取 PDF 失败:${e?.message ?? e}`, true);
  }
}
const pdfInput = $("pdf-file");
$("btn-pdf")?.addEventListener("click", () => pdfInput.click());
pdfInput?.addEventListener("change", () => { const [file] = pdfInput.files; pdfInput.value = ""; analyseFile(file); });
const isPdfFile = (f) => f && (f.type === "application/pdf" || /\.pdf$/i.test(f.name));
document.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items ?? [])].some((i) => i.kind === "file")) { e.preventDefault(); document.body.classList.add("dropping"); } });
document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
document.addEventListener("drop", (e) => {
  document.body.classList.remove("dropping");
  const files = [...(e.dataTransfer?.files ?? [])];
  if (!files.length) return; // dropped text goes into the text box as usual
  e.preventDefault(); // a dropped file would otherwise replace the panel
  const file = files.find(isPdfFile);
  if (!file) setStatus("只能拖入 PDF 文件。", true);
  else if (!els.page.disabled) analyseFile(file);
});

// ---- follow the active tab ---------------------------------------------------
const ALL_SITES = { origins: ["<all_urls>"] };

async function autoAnalyse(tabId, reloaded) {
  if (!follow) return;
  let tab;
  try { tab = await ext.tabs.get(tabId); } catch { return; }
  if (!tab.active || tab.windowId !== myWindowId) return;
  const showing = job?.tabId === tabId && job.key === `${tabId}|${tab.url}` && document.body.dataset.state !== "error";
  if (showing && !reloaded) return; // already showing this page
  if (!/^https?:/.test(tab.url ?? "")) {
    beginRun(); finish("这个页面无法检测(浏览器内置页面或本地页面)。");
    return;
  }
  // A single 豆瓣 review is read like any other page, so that the panel shows its result and its appeal entry; other
  // 豆瓣 pages are marked in the page itself.
  if (isDoubanPage(tab.url) && !doubanReviewUrl(tab.url)) {
    if (!els.page.disabled) {
      const detail = Boolean(publicUrl(tab.url));
      beginRun();
      if (!detail && route(tab.url) && route(tab.url) !== "work") {
        finish(doubanFeedEl.checked ? "结果会在页面内逐条标记。" : doubanFeedNotice());
      } else finish(detail || isDoubanWork(tab.url) ? doubanFeedNotice(detail) : "点「检测当前页面」开始检测豆瓣正文，也可以先选中文字。");
    }
    return;
  }
  analysePage(tabId, { auto: true });
}

function scheduleFollow(tabId, reloaded = false) {
  if (!follow) return;
  clearTimeout(followTimer);
  followTimer = setTimeout(() => autoAnalyse(tabId, reloaded), 700);
}

async function setFollow(on, { ask }) {
  if (on) {
    let granted = false;
    try { granted = ask ? await ext.permissions.request(ALL_SITES) : await ext.permissions.contains(ALL_SITES); } catch { granted = false; }
    if (!granted) { on = false; if (ask) setStatus("没有获得读取网页的授权,自动检测未开启。", true); }
  }
  follow = on; els.follow.checked = on;
  try { localStorage.setItem("follow", on ? "1" : "0"); } catch { /* storage unavailable */ }
  return on;
}

async function locate(index, sentence) {
  if (!job?.locatable || !job.results[index]) return;
  if (job.video) { seekVideo(index, sentence); return; }
  const text = job.chunks[index];
  try {
    const ok = sentence
      ? await inPage(job.tabId, "locateSentence", [pageItem(text, sentence), anchorOf(text, job.results[index])])
      : await inPage(job.tabId, "locate", [text.split("\n")]);
    if (!ok) setStatus("在页面中没有找到这段文字。", true);
  } catch { setStatus("无法在页面中定位:页面已变化,或需要重新点击扩展图标授权。", true); }
}
function locateFromEvent(e) {
  const li = e.target.closest("li.chunk"); if (!li) return false;
  const sent = e.target.closest(".sent"), i = Number(li.dataset.index);
  locate(i, sent ? { s: Number(sent.dataset.s), e: Number(sent.dataset.e) } : null);
  return true;
}

// 知乎专栏 (zhuanlan.zhihu.com) is not a required site: adding it would make Chrome disable the extension on update
// until each reader accepted it. Its access belongs to the 知乎 switch instead. Switching 知乎 on asks for both 知乎
// sites in that click; a reader who never touches the switch (it is on by default) is asked once, by the click on
// 「检测当前页面」 on a column article. A declined request leaves www.zhihu.com working and the switch on, and
// switching 知乎 off takes nothing away: the column badges then follow the switch, like those on www.zhihu.com.
const zhihuOrigins = { origins: ["https://www.zhihu.com/*", ...COLUMN_ORIGINS] };
const optionalSites = !__FIREFOX__ && !!ext.scripting?.registerContentScripts;
let columnReady = false, onColumnPage = false;
// Badges on column articles wherever the access is there, however it was given (also from Chrome's own menu), and
// none where it was taken away. One check at a time: two at once would register the script twice.
let columnSync = Promise.resolve();
const syncColumn = () => (columnSync = columnSync.then(checkColumn, checkColumn));
async function checkColumn() {
  try {
    columnReady = await syncArticleAccess();
  } catch { columnReady = false; }
  $("feed-note").textContent = columnReady ? "回答 · 文章 · 专栏" : "回答 · 文章";
  renderColumnHint();
}
// Asks for both 知乎 sites. It must be called inside the reader's click: the request goes out before anything is
// awaited. Resolves once the answer is applied; a refusal is remembered, so that 「检测当前页面」 asks only once.
async function askColumn() {
  try { localStorage.setItem("column-offer", "0"); } catch { /* storage unavailable */ }
  renderColumnHint();
  let granted = false;
  try { granted = await ext.permissions.request(zhihuOrigins); } catch (e) { console.warn("知乎专栏 access not requested", e); }
  await syncColumn();
  return granted;
}
// The one sentence under the button, on a column article whose access is still to be asked for. Without that access
// the panel sees the article's address only after the toolbar icon was clicked on it (the way the panel is opened
// there); elsewhere 「检测当前页面」 asks nothing and says to click the icon, as before. "column-offer" is "0" once
// asked, and also where an earlier version's card for 知乎专栏 was dismissed.
function renderColumnHint() {
  const hint = $("column-hint"); if (!hint) return;
  let asked = false; try { asked = localStorage.getItem("column-offer") === "0"; } catch { /* storage unavailable */ }
  hint.hidden = !optionalSites || !onColumnPage || !els.feed.checked || columnReady || asked || !!els.text.value.trim();
}
if (optionalSites) {
  ext.permissions.onRemoved?.addListener(syncColumn);
  ext.permissions.onAdded?.addListener(syncColumn);
  void syncColumn();
} else $("column-hint")?.remove();

// One button: with text in the box it scores that text, with the box empty it scores the page.
const textCount = $("text-count"), textClear = $("btn-text-clear");
function showInput() {
  const has = !!els.text.value.trim();
  els.page.textContent = has ? "检测这段文字" : "检测当前页面";
  textCount.textContent = has ? `${countTextChars(els.text.value)} 字` : "";
  textClear.hidden = !has;
  renderColumnHint();
}
els.text.addEventListener("input", showInput);
textClear.addEventListener("click", () => { els.text.value = ""; showInput(); els.text.focus(); });
els.page.addEventListener("click", () => {
  showInput();
  // On a column article whose access was never asked for, the sentence under the button says this click asks.
  // Only where the panel can ask at all (Chrome; the hint is removed elsewhere) and the sentence is there to be read.
  const hint = $("column-hint");
  if (optionalSites && hint && !hint.hidden && !els.text.value.trim()) { askColumn().finally(() => analysePage()); return; }
  if (!els.text.value.trim()) { analysePage(); return; }
  const run = beginRun();
  analyse({ paragraphs: els.text.value.split(/\n+/), title: "粘贴的文本", source: "paste", tabId: null }, run);
});
showInput();
const normalWindow = ext.windows.getCurrent().then(w => w.incognito === false && !ext.extension?.inIncognitoContext).catch(() => false);
function reportUsage(source, chars, pct, manual, full = false) {
  const completedAt = Date.now();
  normalWindow.then(ok => { if (ok) toEngine({ t: "activity", source, chars, pct, manual, full, completedAt }); });
}
normalWindow.then(ok => { if (ok) {
  mountActivity(() => reportUsage("clear"), !!endpoint);
  mountCommunity({
    diagnostics: () => ({
      modelReady, modelBusy, pausing, progress: mEls.bar?.hasAttribute("value") ? mEls.bar.value : null,
      backend: engine?.backend, half: engine?.half, threads: engine?.threads, loadMs: engine?.loadMs,
      forceCpu: fallbackBackend === "wasm", noHalf, scoring, feedBg,
      zhihu: els.feed?.checked, douban: doubanFeedEl?.checked, bili: biliEl?.checked,
      biliGaps: biliEl?.checked ? coverGap().length : null
    }),
    extension:__VERSION__, model:MODEL.name.split("-").at(-1), privacy: new URL(statsPrivacyPath(navigator.userAgent)+"#stats", SITE).href });
} });

// The settings replace the main view; the switches in them keep working while hidden.
function showSettings(on, at) {
  $("main").hidden = on; $("settings").hidden = !on;
  if (on) { $("btn-back").focus({ preventScroll: true }); (at ? $(at) : document.documentElement).scrollIntoView(); }
  else { scrollTo(0, 0); $("btn-settings").focus({ preventScroll: true }); }
}
// Escape leaves the settings or the footprint page, the same as the back button.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
  const back = !$("footprint").hidden ? $("foot-back") : !$("settings").hidden ? $("btn-back") : null;
  if (back) { e.preventDefault(); back.click(); }
});
$("platforms").addEventListener("click", () => showSettings(true));
$("btn-settings").addEventListener("click", () => showSettings(true));
$("btn-how").addEventListener("click", () => showSettings(true, "how"));
$("btn-back").addEventListener("click", () => showSettings(false));
// Feedback goes to a public form, opened in a tab; the extension itself sends nothing. The form is prefilled
// with what a report needs and the reader can see and change before submitting.
const FEEDBACK = "https://my.feishu.cn/share/base/form/shrcn0llcfl661dumfmPH3ue3jM";
function feedbackUrl() {
  const u = new URL(FEEDBACK);
  const fill = { "版本": __VERSION__, "浏览器": __FIREFOX__ ? "Firefox" : "Chrome", "运行方式": engine ? (engine.backend === "webgpu" ? `显卡${engine.half ? "(半精度)" : ""}` : `CPU(${engine.threads} 线程)`) : "" };
  for (const [k, v] of Object.entries(fill)) if (v) u.searchParams.set(`prefill_${k}`, v);
  return u.href;
}
{
  const a = $("feedback"); a.href = feedbackUrl();
  for (const type of ["pointerdown", "focus"]) a.addEventListener(type, () => { a.href = feedbackUrl(); }); // the engine may have loaded since
}
els.hl.addEventListener("change", () => {
  try { localStorage.setItem(HIGHLIGHT_SETTING, els.hl.checked ? "1" : "0"); } catch { /* storage unavailable */ }
  renderHlNote();
  toEngine({ t: "settings" });
  // A page may still be showing results from a panel that has since been closed.
  ext.tabs.query({}).then((tabs) => {
    const visible = highlightsOn();
    for (const { id } of tabs) ext.tabs.sendMessage(id, { type: "page-highlights", visible }).catch(() => {});
  }).catch(() => {});
});
window.addEventListener("storage", (e) => {
  if (e.key !== HIGHLIGHT_SETTING) return;
  els.hl.checked = highlightsOn();
  renderHlNote();
});
els.stop.addEventListener("click", () => {
  if (scoring && job && worker) {
    worker.postMessage({ type: "cancel", job: job.id });
    els.stop.disabled = true; setStatus("正在停止…");
  } else {
    runSeq++; // abandon a run that is still reading the page or loading the model
    finish(engine || !ready ? "已停止。" : "已停止。模型会在后台继续加载,下次检测可以直接使用。");
  }
});
els.list.addEventListener("click", locateFromEvent);
els.list.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  if (locateFromEvent(e)) e.preventDefault();
});
// The toolbar icon was clicked while this panel was already open: analyse that tab, but only
// if the click happened in this panel's own window.
ext.runtime?.onMessage?.addListener((m) => {
  if (m?.type !== "action-clicked") return;
  ext.windows.getCurrent().then((w) => { if (w.id === m.windowId && !els.page.disabled) analysePage(m.tabId); }).catch(() => {});
});

els.follow.addEventListener("change", async () => {
  // permissions.request must run inside this click.
  const on = await setFollow(els.follow.checked, { ask: true });
  if (on && !els.page.disabled) { const [tab] = await ext.tabs.query({ active: true, currentWindow: true }); if (tab?.id) scheduleFollow(tab.id); }
});
if (ext.tabs?.onActivated) {
  ext.windows.getCurrent().then((w) => { myWindowId = w.id; }).catch(() => {});
  ext.tabs.onActivated.addListener(({ tabId, windowId }) => { if (windowId === myWindowId) scheduleFollow(tabId); });
  ext.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (tab.windowId !== myWindowId || !tab.active) return;
    if (info.status === "complete") scheduleFollow(tabId, true);
    else if (info.url && tab.status === "complete") scheduleFollow(tabId);
  });
  ext.permissions.onRemoved?.addListener(() => { if (follow) setFollow(true, { ask: false }); });
  let saved = null; try { saved = localStorage.getItem("follow"); } catch { /* ignore */ }
  if (saved === "1") setFollow(true, { ask: false });
}

// ---- model download (builds that do not package the weights) ----
let modelReady = !REMOTE, modelBusy = false, watchingDownload = false;
const TEST_SOURCES = __TEST__ && params.get("sources") ? JSON.parse(params.get("sources")) : undefined;
const mEls = { box: $("model-box"), msg: $("model-msg"), go: $("btn-model"), stop: $("btn-model-stop"), src: $("model-src"), bar: $("model-progress"), note: $("model-note"), del: $("btn-model-del") };
let pausing = false;
function showModel(text, progress = null, stage = "") {
  if (!mEls.box) return;
  const downloading = modelBusy && ["probe", "download"].includes(stage);
  const determinate = downloading && Number.isFinite(progress);
  mEls.box.hidden = false;
  $("model-title").textContent = modelBusy ? (downloading ? "正在下载模型" : "正在准备模型") : "检测模型";
  $("model-percent").textContent = determinate ? `${Math.floor(progress * 100)}%` : "";
  mEls.msg.textContent = pausing && modelBusy ? "正在暂停…" : text;
  mEls.bar.hidden = !modelBusy;
  if (determinate) mEls.bar.value = progress;
  else mEls.bar.removeAttribute("value");
  $("model-background").hidden = !downloading;
  $("model-example").hidden = !modelBusy;
  mEls.go.hidden = modelBusy; mEls.src.hidden = true;
  mEls.stop.hidden = !downloading || pausing;
  mEls.del.hidden = modelBusy || !modelReady;
  if (!engine) els.engine.textContent = modelBusy ? (downloading ? "下载中" : "准备中") : "模型未加载";
  if (!modelBusy) { mEls.note.hidden = true; pausing = false; }
}
function downloadProgress(m) {
  showModel(m.text.replace(/^下载模型\s+/, ""), m.progress, m.stage);
  if (m.note) { mEls.note.hidden = false; mEls.note.textContent = m.note; }
}
function resumePrompt(state) {
  mEls.go.textContent = "继续下载";
  showModel(state === "paused" ? "下载已暂停。已下载的部分会保留。"
    : state === "failed" ? "下载未完成，请检查网络和可用空间后重试。"
    : "上次下载未完成，可以从中断处继续。");
}
function modelNowReady() {
  const was = modelReady; modelReady = true; modelBusy = false;
  if (mEls.box) mEls.box.hidden = true;
  if (mEls.del) mEls.del.hidden = false;
  pausing = false;
  if (!was && document.body.dataset.state !== "running") setStatus("模型已就绪,可以开始检测。");
}
const MODEL_PROMPT = `首次使用需从魔搭下载 ${MODEL.name.split("-").at(-1)} 模型（约 ${MODEL.downloadMb} MB），中断后可以续传。`;
// A later version can ship a newer model: only the files that changed are downloaded again.
const updatePrompt = (bytes) => `检测模型有更新，需再下载约 ${Math.max(1, Math.round(bytes / 1e6))} MB 才能检测。`;
async function downloadModel() {
  if (modelBusy) return;
  if (!navigator.onLine) { showModel(manualReason(navigator)); return; }
  modelBusy = true; mEls.go.textContent = "继续下载";
  mEls.note.hidden = true; showModel("准备下载…");
  resetWorker();
  try { await startWorker(); } catch (e) {
    modelBusy = false;
    showModel(e.code === "cancelled" ? "已暂停，点「继续下载」接着下。" : `下载没有完成：${e.message}，请检查网络后重试。`);
  }
}
if (REMOTE) {
  const sample = readingSamples.scores[readingSamples.items[0][0]];
  $("model-example").textContent = `示例节选 · ${sample.pct}% AI\n${sample.text.split("。")[0]}。\n分数按整篇示例预先计算，表示带有 AI 信号的句子占全文的字数比例。`;
  mEls.go.addEventListener("click", downloadModel);
  mEls.stop.addEventListener("click", () => { pausing = true; toEngine({ t: "post", m: { type: "stop-loading" } }); mEls.stop.hidden = true; mEls.msg.textContent = "正在暂停…"; });
  mEls.del?.addEventListener("click", async () => {
    resetWorker(); await removeAll();
    modelReady = false; mEls.del.hidden = true; mEls.go.textContent = "下载模型"; toEngine({ t: "model-changed" });
    showModel(MODEL_PROMPT); setStatus("已删除下载的模型。");
    rememberDownload(null);
  });
  fetch(new URL("./models/model_manifest.json", import.meta.url)).then((r) => r.json()).then(modelStatus).then((st) => {
    if (modelReady || modelBusy) return;
    // Nothing left to download: the model is used as it is, or (bytes 0) first finished on this machine when it loads.
    if (st.ready || st.bytes === 0) { modelReady = true; mEls.del.hidden = false; }
    else if (["started", "paused", "interrupted", "failed"].includes(downloadState()) || st.partial) {
      resumePrompt(downloadState());
      mEls.del.hidden = !st.update;
    } else if (st.update) { mEls.go.textContent = "更新模型"; showModel(updatePrompt(st.bytes)); mEls.del.hidden = false; }
    else showModel(manualReason(navigator) || MODEL_PROMPT);
  }).catch(() => { if (!modelBusy && !modelReady) showModel(MODEL_PROMPT); });
}

// ---- zhihu list badges ----
let feedOn = true; try { feedOn = localStorage.getItem("feed") !== "0"; } catch { /* storage unavailable */ }
if (els.feed) els.feed.checked = feedOn;
// Per-tab counts reported by the list pages, shown under the option so it is visible whether full texts were read.
const feedStats = new Map();
function renderFeedStats() {
  const el = document.getElementById("feed-stats"); if (!el) return;
  const tot = { cards: 0, read: 0, full: 0, excerpt: 0, done: 0, skip: 0, wait: 0, error: 0 }, via = {};
  for (const s of feedStats.values()) { for (const k of Object.keys(tot)) tot[k] += s[k] ?? 0; for (const [k, v] of Object.entries(s.via ?? {})) via[k] = (via[k] ?? 0) + v; }
  el.hidden = !feedStats.size;
  const src = [["html", "组件"], ["item", "组件"], ["answer", "组件"], ["article", "组件"], ["data", "组件"], ["store", "数据仓库"], ["dom", "页面文字"]]
    .reduce((m, [k, name]) => { if (via[k]) m.set(name, (m.get(name) ?? 0) + via[k]); return m; }, new Map());
  el.title = `知乎列表:页面上 ${tot.cards} 篇,已读取 ${tot.read} 篇(全文 ${tot.full},只有摘要 ${tot.excerpt}),已检测 ${tot.done},排队 ${tot.wait},跳过 ${tot.skip}${tot.error ? `,出错 ${tot.error}` : ""}`
    + (src.size ? ` · 文字来源:${[...src].map(([k, v]) => `${k} ${v}`).join("、")}` : "");
  el.textContent = `本页已检测 ${tot.done} 条` + (tot.wait ? `,排队 ${tot.wait} 条` : "") + (tot.error ? `,出错 ${tot.error} 条` : "");
}
// The badges are scored in the background page; this panel only holds the switches and shows the counts.
let feedBg = true; try { feedBg = localStorage.getItem("feed-bg") !== "0"; } catch { /* storage unavailable */ }
const doubanFeedEl = $("opt-douban");
try { doubanFeedEl.checked = localStorage.getItem("douban-feed") !== "0"; } catch { /* storage unavailable */ }
function doubanFeedNotice(detail = false) {
  if (!doubanFeedEl.checked) return "「平台自动标记」中的豆瓣已关闭。";
  return detail ? "结果标在标题旁，点「检测当前页面」看逐句结果。" : DOUBAN_STATUS.feed;
}
// The background switch serves every kind of badge: it is live while any of them is on.
const syncBg = () => {
  const enabled = platforms.filter(({ id }) => $("opt-" + id)?.checked);
  $("active-sites").textContent = enabled.map(({ name }) => name === "哔哩哔哩" ? "B 站" : name.replace("电影", "")).join(" · ") || "已关闭";
  if (els.feedBg) els.feedBg.disabled = !enabled.length;
};
if (els.feedBg) { els.feedBg.checked = feedBg; syncBg(); }
els.feed?.addEventListener("change", () => {
  feedOn = els.feed.checked;
  // Switched on: ask for 知乎专栏 together with www.zhihu.com, inside this click. Declining keeps the switch on.
  if (feedOn && optionalSites) void askColumn();
  renderColumnHint();
  syncBg();
  try { localStorage.setItem("feed", feedOn ? "1" : "0"); } catch { /* storage unavailable */ }
  toEngine({ t: "settings" });
});
doubanFeedEl.addEventListener("change", () => {
  try { localStorage.setItem("douban-feed", doubanFeedEl.checked ? "1" : "0"); } catch { /* storage unavailable */ }
  syncBg();
  toEngine({ t: "settings" });
});
// ---- Bilibili cover badges ----
const BILI = { origins: BILI_SITES };
const biliEl = $("opt-bili"), biliExtend = $("bili-extend"), biliOffer = $("bili-offer");
let biliSites = [], dismissedGap = "", offerSeq = 0;
const coverGap = () => biliSites.length ? missingSites(biliSites) : [];
async function setBili(want) {
  const sites = await syncCoverAccess(want);
  biliSites = sites;
  const missing = coverGap();
  $("bili-note").textContent = !sites.length ? "需要登录 B 站并授权。" : sites.map(siteName).join("、") + "已授权";
  biliExtend.hidden = !missing.length;
  biliExtend.textContent = "补齐" + missing.map(siteName).join("和") + "授权";
  if (want != null) toEngine({ t: "settings" });
  return !!sites.length;
}
// The gap card is independent of the active tab: without the new host
// permission Chrome may not expose even its address. Dismiss for this panel
// only. The settings row and toolbar indicator remain available.
async function offerPlatform() {
  if (!biliOffer?.isConnected || !optionalSites) return;
  const seq = ++offerSeq;
  const missing = coverGap();
  const gap = missing.length && missing.join() !== dismissedGap;
  biliOffer.hidden = !gap;
  if (gap) {
    $("offer-title").textContent = "B 站还有" + (missing.length === 2 ? "两" : "一") + "处未授权";
    $("offer-copy").textContent = biliSites.map(siteName).join("、") + "已授权。补齐后，" +
      missing.map(siteName).join("和") + "的视频封面也能显示字幕检测结果。";
    $("btn-bili-on").textContent = "补齐授权";
    $("btn-bili-no").textContent = "稍后再说";
  }
  try {
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    if (seq !== offerSeq) return;
    onColumnPage = !!tab?.url?.startsWith("https://zhuanlan.zhihu.com/p/");
    renderColumnHint();
    if (missing.length || !$("news").hidden || biliEl.checked || localStorage.getItem("bili-feed") != null ||
        localStorage.getItem("bili-offer") === "0" || !coverSite(tab?.url)) return;
    $("offer-title").textContent = "在 B 站使用人乎";
    $("offer-copy").textContent = "在视频封面显示字幕检测结果，需要登录 B 站并授权。";
    $("btn-bili-on").textContent = "开启自动标记";
    $("btn-bili-no").textContent = "暂不开启";
    biliOffer.hidden = false;
  } catch { /* the active tab may have closed */ }
}
if (biliEl && !optionalSites) { $("bili-row").remove(); biliExtend.remove(); biliOffer?.remove(); }
else if (biliEl) {
  $("bili-row").insertAdjacentHTML("beforeend", `<label class="sw subtitle-option">
    <span>在视频分数前显示「字幕」<small>关闭后，<span>「字幕 32% AI」</span>简化为<span>「32% AI」</span>，仍只检测字幕。</small></span>
    <input type="checkbox" class="tog" id="opt-bili-subtitle" checked></label>`);
  const prefix = $("opt-bili-subtitle");
  function syncPrefix() {
    try { prefix.checked = localStorage.getItem(BILI_SUBTITLE_PREFIX) !== "0"; }
    catch { prefix.checked = true; }
  }
  syncPrefix();
  prefix.addEventListener("change", () => {
    try { localStorage.setItem(BILI_SUBTITLE_PREFIX, prefix.checked ? "1" : "0"); }
    catch { syncPrefix(); }
  });
  window.addEventListener("storage", e => {
    if (e.key === BILI_SUBTITLE_PREFIX || e.key === null) syncPrefix();
  });
  async function reconcileBili() {
    if (biliEl.disabled) return;
    try {
      biliEl.checked = await setBili();
      syncBg();
      offerPlatform();
    } catch { $("bili-note").textContent = "暂时无法读取授权，请重新打开侧边栏。"; }
  }
  async function changeBili(want, origins) {
    if (biliEl.disabled) return;
    biliEl.disabled = biliExtend.disabled = $("btn-bili-on").disabled = true;
    $("offer-error").hidden = true;
    try {
      // Keep the native prompt in the click. A refusal never revokes a
      // working subset, and never changes the existing automatic switch.
      if (want && !await ext.permissions.request({ origins })) {
        biliEl.checked = biliSites.length > 0;
        return;
      }
      biliEl.checked = await setBili(want);
      dismissedGap = "";
    } catch {
      biliEl.checked = biliSites.length > 0;
      $("offer-error").hidden = false;
      $("bili-note").textContent = "未能更新授权，请重试。";
    } finally {
      biliEl.disabled = biliExtend.disabled = $("btn-bili-on").disabled = false;
      syncBg();
      offerPlatform();
      if (biliEl.checked) document.querySelectorAll(".news-bili").forEach(x => x.remove());
    }
  }
  $("btn-bili-on").addEventListener("click", () => {
    const missing = coverGap();
    changeBili(true, missing.length ? missing : BILI.origins);
  });
  $("btn-bili-no").addEventListener("click", () => {
    biliOffer.hidden = true;
    if (coverGap().length) dismissedGap = coverGap().join();
    else try { localStorage.setItem("bili-offer", "0"); } catch { /* storage unavailable */ }
  });
  ext.runtime?.onMessage?.addListener((m) => { if (m?.type === "action-clicked") setTimeout(offerPlatform, 300); });
  ext.tabs?.onActivated?.addListener(() => { offerPlatform(); });
  ext.tabs?.onUpdated?.addListener((id, info, tab) => { if (tab.active && (info.url || info.status === "complete")) offerPlatform(); });
  ext.permissions.onRemoved?.addListener(reconcileBili);
  ext.permissions.onAdded?.addListener(reconcileBili);
  window.addEventListener("storage", e => {
    if (e.key === "bili-feed") reconcileBili();
  });
  biliExtend.addEventListener("click", () => changeBili(true, coverGap()));
  biliEl.addEventListener("change", () => changeBili(biliEl.checked, BILI.origins));
  reconcileBili().then(showNews).finally(offerPlatform);
}
// ---- what is new since the reader last looked ----
// Shown after an update that brought something worth telling (changelog.js), until "知道了" is clicked; the mark on
// the toolbar icon goes away with it.
let newsMended = false; // once per panel: the message makes the other panels look again
async function showNews() {
  const box = $("news"); if (!box) return;
  // The record is also kept here, for a browser whose extension database cannot be written.
  let seen = await getSeen();
  try {
    const mine = localStorage.getItem("changelog-seen");
    if (mine && (seen == null || compareVersions(mine, seen) > 0)) {
      // The database did not take it when it was seen: try again, and take the mark off the icon, which goes by the database.
      if (compareVersions(mine, __VERSION__) >= 0 && !newsMended) { newsMended = true; if (seen !== undefined) setSeen(mine); ext.runtime.sendMessage({ type: "news-seen" }).catch(() => {}); }
      seen = mine;
    }
  } catch { /* storage unavailable */ }
  const { entries, more } = news(seen, __VERSION__);
  $("news-all").href = new URL("changelog/", SITE).href;
  if (!entries.length) { box.hidden = true; return; }
  $("news-title").textContent = entries.length === 1 ? `${entries[0].version} 更新了什么` : "最近更新了什么";
  const list = $("news-list"); list.textContent = "";
  for (const e of entries) {
    if (entries.length > 1) { const h = document.createElement("h3"); h.textContent = e.version; list.append(h); }
    const ul = document.createElement("ul");
    for (const item of e.items) {
      const li = document.createElement("li"); li.textContent = item.text;
      const bili = $("opt-bili");
      if (item.action === "bili" && bili?.isConnected && !bili.checked) {
        const b = document.createElement("button"); b.textContent = "开启";
        b.className = "news-bili";
        // The switch's own handler asks for the permission, inside this click. It may have been switched on since.
        b.addEventListener("click", () => { if (bili.disabled) return; if (bili.checked) b.remove(); else bili.click(); }); // removed once it is on; kept when the permission is declined
        li.append(b);
      }
      ul.append(li);
    }
    list.append(ul);
  }
  if (more) { const p = document.createElement("p"); p.id = "news-more"; p.textContent = `更早还有 ${more} 个版本的更新,见「全部更新记录」。`; list.append(p); }
  box.hidden = false;
  offerPlatform();
  // Seeing a feature announcement clears the toolbar mark. Leave the
  // actual card until dismissal and keep required actions explicit.
  if (entries.every(e => e.kind !== "action") && !document.hidden) await rememberNews();

}
async function rememberNews() {
  try { localStorage.setItem("changelog-seen", __VERSION__); } catch { /* storage unavailable */ }
  await setSeen(__VERSION__);
  ext.runtime.sendMessage({ type: "news-seen" }).catch(() => {});
}
$("btn-news-ok")?.addEventListener("click", async () => {
  $("news").hidden = true;
  await rememberNews();
  offerPlatform();
});
// Seen in another window's panel: this one's card goes too.
ext.runtime?.onMessage?.addListener((m) => { if (m?.type === "news-seen") showNews().then(offerPlatform); });
if (!$("opt-bili")?.isConnected) showNews(); // otherwise shown once the Bilibili switch knows its state

els.feedBg?.addEventListener("change", () => {
  feedBg = els.feedBg.checked;
  try { localStorage.setItem("feed-bg", feedBg ? "1" : "0"); } catch { /* storage unavailable */ }
  toEngine({ t: "settings" });
});
const onFeedStats = ({ tabId, stats }) => { if (stats) feedStats.set(tabId, stats); else feedStats.delete(tabId); renderFeedStats(); if (tabId === answersTab) renderAnswers(); };
// The model may already be in memory for the badges, or get loaded by another window: show that here too.
const attachIfLoaded = ({ phase, downloading, downloadStatus }) => {
  // A passive viewer consumes the host's snapshot and subsequent updates
  // without requesting another initialization or another network transfer.
  if (REMOTE && downloading && !modelBusy) {
    watchingDownload = modelBusy = true;
    modelReady = false;
    if (downloadStatus) downloadProgress(downloadStatus);
    else showModel("正在准备模型…");
  }
  if (watchingDownload && !downloading) {
    watchingDownload = modelBusy = false;
    if (phase === "ready") modelNowReady();
    else resumePrompt(downloadState());
  }
  if (phase === "ready" && !ready && !modelBusy) startWorker().catch(() => {});
};
// ---- speed: how long the badges took, from the host's records ----
let speedLog = [], doubanReads = {}, biliReads = {};
const speedSites = [["bili", "B站", "个视频"], ["zhihu", "知乎", "条"], ["douban", "豆瓣", "条内容"]];
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
function renderSpeed() {
  const box = $("speed"), sites = $("speed-sites"), rows = $("speed-rows"); if (!box) return;
  box.hidden = !speedLog.length && !doubanReads.total && !biliReads.total; $("speed-none").hidden = !box.hidden;
  sites.replaceChildren(); rows.replaceChildren();
  for (const [site, name, unit] of speedSites) {
    const all = batches(speedLog, site), s = summarise(all.at(-1) ?? []);
    const douban = site === "douban";
    const bili = site === "bili";
    if (!s && !(douban && doubanReads.total) && !(bili && biliReads.total)) continue;
    const div = el("div", null, "speed-site");
    sites.append(div);
    if (bili && biliReads.total) div.append(el("p", biliReadSummary(biliReads)));
    if (douban && doubanReads.total) div.append(el("p", `豆瓣本次会话读取 ${doubanReads.total} 次，遭拒或限流 ${doubanReads.refused} 次。`));
    if (!s) continue;
    div.append(el("b", `${name} · 最近一批`), document.createElement("br"),
      el("span", `${s.count} ${unit}，共 ${secs(s.wallMs)}`, "big"), el("span", ` · 第一个标记 ${secs(s.firstMs)} · 平均每${unit.replace("个", "")} ${secs(s.perItemMs)}`));
    const dl = el("dl");
    const row = (k, v) => dl.append(el("dt", k), el("dd", v));
    if (bili) {
      row("排队至首个分数（中位）", secs(s.badgeMedianMs));
      row("排队至检测完成（中位）", secs(s.wholeMedianMs));
    }
    if (douban) row("首个进队起 5 秒内完成", `${s.completedIn5s} 条`);
    if (s.staged) row("全部出现首个标记", secs(s.allFirstMs));
    if (s.lineMs != null) row("在页面里排队(平均)", secs(s.lineMs));
    if (s.slotMs != null) row("等待读取(平均)", secs(s.slotMs));
    if (s.readMs != null) row(douban ? "读取正文(平均)" : "读取字幕(平均)", secs(s.readMs));
    row("排队等模型(平均)", secs(s.queueMs));
    if (s.reused) row("复用检测结果", `${s.reused} 条`);
    if (s.reused < s.count) {
      row("模型检测(平均 / 中位)", `${secs(s.inferMs)} / ${secs(s.inferMedianMs)}`);
      row("检测速度", `每秒 ${Math.round(s.charsPerSec)} 字 · ${engineName(s)}`);
      row("模型在算的时间占比", `${Math.round(s.modelBusy * 100)}%`);
      if (s.loadMs >= (douban ? 1 : 500)) row("其中加载模型", secs(s.loadMs));
    }
    div.append(dl, el("p", verdict(s, site)));
  }
  const head = el("tr"); for (const h of ["", "字数", "排队", "等读取", "读取", "等模型", "检测", "合计"]) head.append(el("th", h)); rows.append(head);
  let prev = null;
  for (const r of [...speedLog].reverse().slice(0, 40)) {
    const tr = el("tr", null, prev && (prev.load !== r.load || began(prev) - r.at >= BATCH_GAP_MS) ? "gap" : ""), ms = (x) => (x == null ? "" : (x / 1000).toFixed(1));
    const st = steps(r);
    const name = speedSites.find(([site]) => site === r.site)?.[1], inference = r.reuse ? "复用" : ms(st.inferMs);
    for (const c of [name, r.chars ?? "", ms(r.page?.lineMs), ms(r.page?.slotMs), ms(r.page?.readMs), ms(st.queueMs + st.loadMs), inference, ms(whole(r))]) tr.append(el("td", String(c)));
    rows.append(tr); prev = r;
  }
}
$("speed-copy")?.addEventListener("click", async (e) => {
  const b = e.currentTarget;
  try { await navigator.clipboard.writeText(exportText(speedLog, __VERSION__, doubanReads, biliReads)); b.textContent = "已复制"; } catch { b.textContent = "复制失败"; }
  setTimeout(() => { b.textContent = "复制这些数字"; }, 2000);
});
const clearSpeed = () => { speedLog = []; doubanReads = {}; biliReads = {}; renderSpeed(); };
$("speed-clear")?.addEventListener("click", () => { clearSpeed(); toEngine({ t: "speed-clear" }); });
openEngine({
  hello: (m) => { for (const [tabId, stats] of m.stats ?? []) feedStats.set(tabId, stats); renderFeedStats(); attachIfLoaded(m); speedLog = Array.isArray(m.speed) ? m.speed.filter(valid) : []; doubanReads = m.doubanReads ?? {}; biliReads = m.biliReads ?? {}; renderSpeed(); },
  stats: onFeedStats, phase: attachIfLoaded,
  downloadStatus: (m) => { if (watchingDownload) downloadProgress(m); },
  speed: (m) => { if (valid(m.entry)) { speedLog.push(m.entry); if (speedLog.length > 80) speedLog.shift(); renderSpeed(); } },
  "bili-reads": (m) => { biliReads = m.reads; renderSpeed(); },
  "douban-reads": (m) => { doubanReads = m.reads; renderSpeed(); },
  "speed-reset": clearSpeed,
});

// Test hook: lets an automated test read results without scraping the DOM.
// pdfBytesFrom(url) takes the route a PDF tab that cannot be scripted takes (Firefox's viewer) and gives the size read.
window.__zhAiDetect = { pdfBytesFrom: async (url) => (await pdfBytes(null, url, false)).length, get lastInput() { return lastInput; }, get appeals() { return appeals; }, get modelReady() { return modelReady; }, get job() { return job; }, get engine() { return engine; }, get thresholds() { return { ai: aiThr, token: tokThr, strong: STRONG }; } };
