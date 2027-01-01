import { firefoxConsent } from "./firefox-consent.js";
import { reportingClient } from "./reporting-client.js";
import { record as recordLocal, SOURCES } from "./activity.js";
import { COUNT_TIME, POST_TIME } from "./report_dates.js";
import { QUEUE, SHARE, POSTS, PLATFORM_SHARE, EXTRA, POST_QUEUE, nextWake, posting, sharing, endpoint, outbox, forgetOld } from "./community.js";
import { coverStore, OLD_KEY } from "./cover_store.js";
import { BILI_SITES, BILI_SUBTITLE_PREFIX } from "./bilibili_sites.js";
// The model host is a hidden extension page (the background page itself on Firefox) that owns the inference worker.
// Tabs connect to it for their badges, and side panels connect to it for page runs and for the
// model download. It is created on demand by the background service worker, drops the model from memory
// after a while without work, and closes itself when nothing is connected.
import { valid } from "./speed.js";
import { ENGLISH, ENGLISH_OFF_TEXT, MIN_HAN } from "./language.js";
import { initFeed } from "./feed.js";
import { makeGate } from "./bilibili_gate.js";
import { DOUBAN_MATCHES } from "./douban.js";
import { makeDoubanReadGate } from "./douban_reads.js";
import { Sha256 } from "./sha256.js";
import { summarizeChunk } from "./score_summary.js";
import { modelStatus } from "./modelstore.js";
import { downloadState, manualReason, rememberDownload } from "./first-download.js";
import { createAppealsStore } from "./appeals_store.js";
import { excerptFromStart, postFromUrl } from "./appeal_rules.js";
import { cardOffer } from "./appeal_offer.js";
import { ext } from "./ext.js";

const MODEL = __MODEL__, VERSION = __VERSION__;
const outgoing = outbox(endpoint, fetch, Date.now, endpoint ? (__FIREFOX__ ? "firefox" : reportingClient(navigator)) : undefined,
  {extensionVersion: VERSION, model: MODEL.name});
function record(source, chars, pct, manual = false, full = false, completedAt = Date.now()) {
  try {
    if (source === "clear") { outgoing.clear(); forgetCovers(); }
    recordLocal(source, chars, new Date(completedAt), manual, full ? pct : null);
    if (full === true && Object.hasOwn(SOURCES, source)) outgoing.add(chars, pct, manual, source, completedAt);
    if (endpoint) schedulePulse();
  } catch { /* Statistics must not interrupt inference. */ }
}
let scheduled, sending = 0;
function schedulePulse() {
  const when = nextWake();
  if (when === scheduled) return;
  scheduled = when;
  if (__FIREFOX__) {
    // The event page is its own host. It will not receive its own runtime messages.
    const task = Number.isFinite(when)
      ? ext.alarms.create("pulse-due", {when: Math.max(Date.now()+30000,when)})
      : ext.alarms.clear("pulse-due");
    Promise.resolve(task).catch(()=>{scheduled=undefined;});
    return;
  }
  ext.runtime.sendMessage({type:"pulse-schedule",when}).then(ok=>{
    if (!ok && scheduled===when) scheduled=undefined;
  }).catch(()=>{scheduled=undefined;});
}
if (endpoint) {
  // flush() saves the retry time before its request leaves. The alarm is set from that right away, because this
  // page may not live to see the reply (the browser quits, the extension updates), and nothing else would wake it.
  const flush = () => {
    sending++;
    const done = outgoing.flush();
    try { schedulePulse(); } catch { /* an unreadable queue is cleared by flush itself */ }
    return done.finally(() => { sending--; schedulePulse(); }).catch(() => {});
  };
  ext.runtime.onMessage.addListener((m,sender)=>{
    if(m?.type==="pulse-due" && !sender.tab) {
      scheduled=undefined;
      flush();
    }
  });
  if (__FIREFOX__) {
    ext.alarms.onAlarm.addListener(alarm => {
      if (alarm.name === "pulse-due") { scheduled=undefined; flush(); }
    });
    ext.runtime.onStartup.addListener(()=>flush());
    firefoxConsent.watch(() => {
      if (!sharing()) outgoing.clearCounts();
      if (!posting()) outgoing.revoke();
      if (!firefoxConsent.sites()) outgoing.revokePlatforms();
      syncFeeds();
      schedulePulse();
    });
  }
  // Let an initial clear command arrive before checking for overdue batches.
  setTimeout(flush, 1500);
  setInterval(flush, 15 * 60000);
  window.addEventListener("storage", e => {
    if (!e.key || e.key===SHARE || e.key===POSTS) {
      if (!posting()) outgoing.revoke();
      syncFeeds();
    }
    if ((!e.key || e.key === SHARE) && !sharing()) outgoing.clearCounts();
    if ([COUNT_TIME, POST_TIME].includes(e.key) && !e.newValue) outgoing.stopTiming(e.key);
    if (e.key===PLATFORM_SHARE && e.newValue!=="1") outgoing.revokePlatforms();
    if (!e.key || [EXTRA,POSTS,SHARE].includes(e.key)) outgoing.stopExtra();
    if (!e.key || [SHARE,POSTS,QUEUE,POST_QUEUE,EXTRA].includes(e.key)) schedulePulse();
  });
  // Nothing of the retired comparison experiment outlives the update: not its consent, not its reports.
  forgetOld();
}
const REMOTE = MODEL.remote === true;
const BILINGUAL = MODEL.kind === "rbt3" || MODEL.kind === "laya3";
const flag = (key, fallback) => { try { const v = localStorage.getItem(key); return v == null ? fallback : v !== "0"; } catch { return fallback; } };
const testMs = (key, ms) => { try { return (__TEST__ && Number(localStorage.getItem(key))) || ms; } catch { return ms; } };
const UNLOAD_MS = testMs("test-unload-ms", 10 * 60e3); // no work and no panel for this long: free the model's memory
const CLOSE_MS = testMs("test-close-ms", 60e3);        // nothing connected for this long: close this page

let worker = null, gen = 0, phase = "none", readyMsg = null, lastStatus = null, initParams = null;
let whenReady = null, settle = null;
let thresholds = null, fallback = null, lastUse = Date.now();
let modelOk = !REMOTE, modelUpdate = false; // modelUpdate: an older model is stored and this version needs a newer one
const panels = new Map(); // port -> id
const jobs = new Map();   // host job id -> { port, job }
const stats = new Map();  // tab id -> counts from that zhihu page
let panelSeq = 0;
const touch = () => { lastUse = Date.now(); };
const tell = (port, m) => { try { port.postMessage(m); } catch { /* panel gone */ } };
const broadcast = (m, except = null) => { for (const port of panels.keys()) if (port !== except) tell(port, m); };
const isDownloading = () => phase === "init" && !!initParams?.allowDownload;
function setPhase(next) { phase = next; broadcast({ t: "phase", phase, downloading: isDownloading() }); }

function reset(message, except = null) {
  if (!worker) return;
  if (isDownloading()) rememberDownload("interrupted");
  const old = gen;
  worker.terminate(); worker = null; readyMsg = null; lastStatus = null; initParams = null; jobs.clear();
  const s = settle; settle = null; whenReady = null;
  s?.reject(new Error(message ?? "推理线程已重置"));
  broadcast({ t: "gone", gen: old, message }, except);
  setPhase("none");
  for (const site of feeds) site.onWorkerReset();
}

// After a backend failure at run time: first leave the float16 graph, then leave the GPU.
let noHalf = false;
function stepDown() {
  const info = readyMsg?.info;
  if (info?.backend !== "webgpu") return;
  if (info.half) noHalf = true; else fallback = "wasm";
}
// An offscreen page has no ext.runtime.getManifest: the version is compiled in.
const HALF_REFUSED = "half-refused";
const halfRefused = () => { try { return localStorage.getItem(HALF_REFUSED) === VERSION; } catch { return false; } };

function start(params) {
  gen++; initParams = params; readyMsg = null; lastStatus = null;
  const w = worker = new Worker(new URL("worker.js", location.href), { type: "module" });
  whenReady = new Promise((resolve, reject) => { settle = { resolve, reject }; });
  whenReady.catch(() => {});
  w.addEventListener("message", (ev) => { if (w === worker) onWorker(ev.data); });
  w.addEventListener("error", (e) => { if (w === worker) reset(e?.message || "推理线程异常退出"); });
  if (params.allowDownload) rememberDownload("started");
  setPhase("init");
  // Only these reach the worker. The parameters arrive over a port that any of the extension's own scripts can
  // open, and the worker has options (a folder to load unverified model files from) that are not for them.
  const { allowDownload, prefer, testSources } = params;
  w.postMessage({ type: "init", allowDownload, prefer, testSources, forceBackend: fallback ?? params.forceBackend ?? null, noHalf: noHalf || params.noHalf === true || halfRefused() });
}

function onWorker(m) {
  touch();
  if (m.type === "status") { lastStatus = m; broadcast({ t: "w", gen, m }); return; }
  if (m.type === "ready") {
    // The float16 graph did not pass on this GPU: do not build it again on every load of this version.
    if (m.info?.backend === "webgpu" && !m.info.half && /float16/.test(m.info.note ?? "")) { try { localStorage.setItem(HALF_REFUSED, VERSION); } catch { /* ignore */ } }
    if (REMOTE && downloadState()) rememberDownload("ready");
    readyMsg = m; thresholds = { ai: m.aiThreshold, token: m.tokenThreshold, strong: m.strongThreshold }; modelOk = true;
    broadcast({ t: "w", gen, m }); setPhase("ready");
    settle?.resolve(); settle = null;
    syncFeeds();
    return;
  }
  if (m.type === "error" && m.phase === "init") {
    if (isDownloading()) rememberDownload(m.code === "cancelled" ? "paused" : "failed");
    broadcast({ t: "w", gen, m });
    const s = settle; settle = null;
    worker.terminate(); worker = null; whenReady = null; initParams = null; setPhase("none");
    s?.reject(Object.assign(new Error(m.message), { code: m.code }));
    for (const site of feeds) site.onWorkerReset();
    refreshModel();
    return;
  }
  if (feeds.some((site) => site.onWorkerMessage(m))) {
    // A badge job hit a backend failure: reload the model, on the CPU if the GPU was in use.
    if (m.type === "error" && m.fatal) { stepDown(); reset("推理后端出错,已重新加载"); }
    return;
  }
  const owner = jobs.get(m.job);
  if (!owner) return;
  if (m.type !== "chunk") jobs.delete(m.job);
  if (m.type === "error" && m.fatal) stepDown();
  tell(owner.port, { t: "w", gen, m: { ...m, job: owner.job } });
}

const storedModel = async () => modelStatus(await (await fetch(new URL("models/model_manifest.json", location.href))).json());
// A pause, retry or deletion during the disk check wins. A normal update
// must not restore a removed model or resume an interrupted transfer.
export async function prepareInstall(upgrade = false) {
  const blocked = () => {
    const state = downloadState();
    return phase !== "none" || (state && !(upgrade && state === "ready")) || manualReason(navigator);
  };
  if (!REMOTE || blocked()) return false;
  const before = gen, st = await storedModel();
  if (before !== gen || blocked() || st.ready || st.partial || !st.bytes) return false;
  if (upgrade ? !st.upgrade : st.update) return false;
  start({ allowDownload: true, prefer: "ms" });
  return true;
}
if (!__FIREFOX__) ext.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.type !== "prepare-install" || sender.tab || sender.id !== ext.runtime.id) return;
  prepareInstall(m.upgrade === true).then(reply, () => reply(false));
  return true;
});

async function refreshModel() {
  if (!REMOTE) return;
  let ok = false;
  try { const st = await storedModel(); ok = st.ready; modelUpdate = !ok && st.update; } catch { ok = false; }
  modelOk = ok;
  if (!ok && phase === "ready") reset("检测模型已删除");
  syncFeeds();
}

// ---- zhihu badges ----
const feedOn = () => flag("feed", true), bgOn = () => flag("feed-bg", true);
const disabledReason = () => (!modelOk ? "model" : !feedOn() ? "off" : !bgOn() && !panels.size ? "panel" : null);
const TIPS = {
  get model() { return isDownloading() ? "模型正在后台下载，可在侧边栏查看进度。下载完成后会自动检测。" : modelUpdate ? "这个版本更新了检测模型,需要重新下载。在人乎的侧边栏里点「更新模型」,下载完成后这里会继续检测。" : "还没有下载检测模型。在人乎的侧边栏里下载后,这里会自动检测。"; },
  off: "「平台自动标记」中的知乎已关闭。",
  panel: "「关闭侧边栏后继续检测」已关闭。打开人乎的侧边栏后继续。",
};
// ---- speed: how long detections took, for the side panel. Numbers only, kept on this device. ----
const SPEED = "speed-log", SPEED_MAX = 80;
let speed = []; try { const s = JSON.parse(localStorage.getItem(SPEED) ?? "[]"); if (Array.isArray(s)) speed = s.filter(valid).slice(-SPEED_MAX); } catch { /* storage unavailable */ }
const doubanReads = { total: 0, refused: 0 };
// Aggregate counters only, kept for the lifetime of the host. No page IDs.
const newBiliReads = () => ({ total: 0, refused: 0, errors: 0, skipped: 0, fast: 0, cautious: false });
let biliReads = newBiliReads();
function timed(site, rec) {
  const info = readyMsg?.info, entry = { site, backend: info?.backend ?? null, half: info?.half ?? null, threads: info?.threads ?? null, ...rec };
  speed.push(entry); if (speed.length > SPEED_MAX) speed = speed.slice(-SPEED_MAX);
  try { localStorage.setItem(SPEED, JSON.stringify(speed)); } catch { /* storage full or unavailable */ }
  broadcast({ t: "speed", entry });
}
// Records of detected posts, for readers who chose to share them (src/post_record.js). The feeds make the record;
// here it gets the build that scored it: this version, the model and the three thresholds in use.
const postRecords = (platform) => ({
  platform, posts: () => !!endpoint && posting(), onAct: outgoing.act,
  onPost: (r, minute) => { if (thresholds) outgoing.post(r, { v: VERSION, model: MODEL.name, th: [thresholds.ai, thresholds.token, thresholds.strong] }, minute); schedulePulse(); },
});
// 「有人申诉」 beside a score: the public list of appealed posts, looked up here (src/appeals_store.js). Each feed
// says which post a card is; 知乎 and B 站 cards are named by their key, 豆瓣 reviews by their address.
const appeals = createAppealsStore({ site: __SITE__ });
const zhihuAppeal = (key) => { const m = /^(answer|article):(\d{1,24})$/.exec(key); return m ? { p: "zhihu", t: m[1], id: m[2] } : null; };
const biliAppeal = (key) => { const m = /^bili:(BV[A-Za-z0-9]{10})$/.exec(key); return m ? { p: "bili", t: "video", id: m[1] } : null; };
const doubanAppeal = (_key, meta) => (typeof meta.url === "string" ? postFromUrl(meta.url) : null);
// 「认为误报？去申诉」 beside a finished score on a card (decision 21): made here from the start of the text the card
// was scored on, with this build's model and version, while the list's switch is on (src/feed.js, appeal_offer.js).
const offer = { excerpt: excerptFromStart, url: (o) => cardOffer({ ...o, m: MODEL.name, x: VERSION }), on: () => appeals.submit };
// Every site shares one local model. Only a pending, permitted external
// read warrants prewarming. In-page text already starts work on submission.
function localWorker() {
  if (phase === "none") start({ allowDownload: false });
  return whenReady;
}
const feed = initFeed({
  ...postRecords("zhihu"),
  staged: true, restDelayMs: 40,
  tabsUrl: ["https://www.zhihu.com/*", "https://zhuanlan.zhihu.com/p/*"],
  bilingual: BILINGUAL && ENGLISH, ...(BILINGUAL && !ENGLISH ? { minHan: MIN_HAN, nonChineseTip: ENGLISH_OFF_TEXT } : {}), appeals, appealPost: zhihuAppeal, offer, onActivity: touch,
  isEnabled: () => disabledReason() == null, disabledReason, disabledTip: () => TIPS[disabledReason()] ?? null,
  highlightsOn: () => flag("page-highlights", false),
  ensureWorker: localWorker,
  postToWorker: (m) => worker?.postMessage(m),
  chunkStats: (r) => summarizeChunk(r, thresholds.token, thresholds.strong),
  thresholds: () => thresholds ?? {},
  onTiming: (rec) => timed("zhihu", rec),
  onUsage: (chars, pct, full, completedAt) => record(chars ? "zhihu" : "reuse", chars, pct, false, full, completedAt),
  onStats: (tabId, s) => { if (tabId == null) return; if (s) stats.set(tabId, s); else stats.delete(tabId); broadcast({ t: "stats", tabId, stats: s }); },
});

// ---- Bilibili cover badges ----
// Off until the reader turns it on in the welcome tab or side panel, which is also when the content script is registered.
const biliOn = () => flag("bili-feed", false);
// After an update the background registers the script again where the switch is on (restoreCovers in
// src/bilibili_sites.js). The switch lives in this origin's localStorage, which the background cannot read: it asks
// here, and the answer is the side panel's own test (reconcileBili).
ext.runtime.onMessage.addListener((m, sender, respond) => {
  if (m?.type !== "bili-switch" || sender.tab) return;
  let on = false;
  try { on = localStorage.getItem("bili-feed") === "1"; } catch { /* storage unavailable */ }
  respond(on);
});
const biliReason = () => (!modelOk ? "model" : !biliOn() ? "off" : !bgOn() && !panels.size ? "panel" : null);
const BILI_TIPS = { get model() { return TIPS.model; }, panel: TIPS.panel, off: "「平台自动标记」中的哔哩哔哩已关闭。" };
const BILI_PAUSE = "bili-pause";
// A record that cannot be written over is not left behind either: an old one would be believed at the next start.
const drop = (key) => { try { localStorage.removeItem(key); } catch { /* storage unavailable */ } };
const stored = (key) => { try { return JSON.parse(localStorage.getItem(key) ?? "null"); } catch { return null; } };
const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; /* storage full or unavailable */ } };
// The cover results are kept in IndexedDB, by this page alone (src/cover_store.js); earlier builds kept them in
// localStorage, where they are dropped. They go once a week, for everyone, with or without the usage statistics and
// whatever became of their sending (the owner, 2026-12-16); clearing them sends nothing. A write that fails (a full
// disk) clears them, and only them: the statistics keep their one batch a day.
drop(OLD_KEY);
const covers = coverStore({ version: __COVER_KEY__, failed: () => forgetCovers() });
function checkCovers() { try { if (covers.due()) forgetCovers(); } catch { /* checked again later */ } }
setInterval(checkCovers, 15 * 60000);
// A B 站 page that connects after the week is up is told nothing of what went before (this listener comes before the feed's).
ext.runtime.onConnect.addListener((port) => {
  if (port.name !== "bili-feed") return;
  checkCovers();
  // Appearance only. Do not wake the worker or reconfigure the inference queue.
  const syncPrefix = () => tell(port, { type: BILI_SUBTITLE_PREFIX, show: flag(BILI_SUBTITLE_PREFIX, true) });
  const onStorage = e => { if (e.key === BILI_SUBTITLE_PREFIX || e.key === null) syncPrefix(); };
  window.addEventListener("storage", onStorage);
  port.onDisconnect.addListener(() => window.removeEventListener("storage", onStorage));
  syncPrefix();
});
const biliFeed = initFeed({
  ...postRecords("bili"),
  name: "bili-feed", jobPrefix: "bili:", tabsUrl: BILI_SITES, staged: true, restDelayMs: 40, onTiming: (rec) => timed("bili", rec),
  onUsage: (chars, pct, full, completedAt) => record(chars ? "bili" : "reuse", chars, pct, false, full, completedAt),
  gate: makeGate({
    onQueue: () => { if (!biliReason()) localWorker(); },
    onRead({ success, refused, error, accelerated, cautious }) {
      biliReads.total++;
      if (refused) biliReads.refused++;
      else if (error) biliReads.errors++;
      else if (!success) biliReads.skipped++;
      if (accelerated) biliReads.fast++;
      biliReads.cautious = cautious;
      broadcast({ t: "bili-reads", reads: biliReads });
    },
    accelerate: () => flag("fast-reads", true), load: () => stored(BILI_PAUSE), save: (s) => store(BILI_PAUSE, s) || (drop(BILI_PAUSE), store(BILI_PAUSE, s)), mono: () => performance.now(), ...(__TEST__ && testMs("test-bili-gap-ms", 0) ? { gapMs: testMs("test-bili-gap-ms", 0) } : {}) }),
  // Compatible models reuse results until the weekly clear. Recheck absent subtitles after a day.
  remember: { load: covers.load, put: covers.put, clear: covers.clear, statusTtlMs: 86400e3 },
  bilingual: BILINGUAL && ENGLISH, ...(BILINGUAL && !ENGLISH ? { minHan: MIN_HAN, nonChineseTip: ENGLISH_OFF_TEXT } : {}), appeals, appealPost: biliAppeal, offer, onActivity: touch,
  isEnabled: () => biliReason() == null, disabledReason: biliReason, disabledTip: () => BILI_TIPS[biliReason()] ?? null,
  ensureWorker: localWorker,
  postToWorker: (m) => worker?.postMessage(m),
  chunkStats: (r) => summarizeChunk(r, thresholds.token, thresholds.strong),
  thresholds: () => thresholds ?? {},
});

// Clearing the footprint also forgets the B 站 cover results kept on this computer, with their subtitle excerpts; so
// do the rules above.
function forgetCovers() { biliFeed.forget(); }

// Douban allows one public review read at a time across tabs, with the same gate as Bilibili and no burst.
const DOUBAN_PAUSE = "douban-pause";
const DOUBAN_PREVIEW_CHARS = 6000;
const doubanReason = () => !flag("douban-feed", true) ? "off" : !modelOk ? "model" : !bgOn() && !panels.size ? "panel" : null;
const encoder = new TextEncoder();
const doubanFeed = initFeed({
  ...postRecords("douban"),
  name: "douban-feed", jobPrefix: "douban:", tabsUrl: DOUBAN_MATCHES,
  onTiming: (rec) => timed("douban", rec),
  onUsage: (chars, pct, full, completedAt) => record(chars ? "douban" : "reuse", chars, pct, false, full, completedAt),
  // Let the page submit another visible review before starting the remainder.
  restDelayMs: 40,
  staged: (text, meta) => text.length > DOUBAN_PREVIEW_CHARS || (meta.competing && text.length > 2400),
  gate: makeDoubanReadGate({
    onQueue: () => { if (!doubanReason()) localWorker(); },
    accelerate: () => flag("fast-reads", true), load: () => stored(DOUBAN_PAUSE), save: (s) => store(DOUBAN_PAUSE, s) || (drop(DOUBAN_PAUSE), store(DOUBAN_PAUSE, s)),
    mono: () => performance.now(), onRead: (refused) => {
      doubanReads.total++;
      if (refused) doubanReads.refused++;
      broadcast({ t: "douban-reads", reads: doubanReads });
    } }),
  scoreIdentity: (chunks, meta, textType) => new Sha256().update(encoder.encode(JSON.stringify([VERSION, MODEL.name, meta.scope, textType, chunks]))).hex(),
  bilingual: BILINGUAL && ENGLISH, ...(BILINGUAL && !ENGLISH ? { minHan: MIN_HAN, nonChineseTip: ENGLISH_OFF_TEXT } : {}), appeals, appealPost: doubanAppeal, offer, onActivity: touch,
  isEnabled: () => doubanReason() == null, disabledReason: doubanReason,
  ensureWorker: localWorker,
  postToWorker: (m) => worker?.postMessage(m),
  chunkStats: (r) => summarizeChunk(r, thresholds.token, thresholds.strong),
  thresholds: () => thresholds ?? {},
});
const feeds = [feed, biliFeed, doubanFeed];
const syncFeeds = () => { for (const site of feeds) site.setEnabled(); };
// The list arrived or changed (here, or in the side panel): cards already showing a score are told.
appeals.onChange(() => { for (const site of feeds) site.recheckAppeals(); });

// ---- side panels ----
ext.runtime.onConnect.addListener((port) => {
  if (port.name !== "engine") return;
  const id = ++panelSeq;
  panels.set(port, id); touch();
  port.onMessage.addListener((m) => {
    touch();
    if (m.t === "panel") tell(port, { t: "hello", phase, downloading: isDownloading(), downloadStatus: isDownloading() ? lastStatus : null, modelOk, stats: [...stats], speed, doubanReads, biliReads });
    else if (m.t === "activity" && !port.sender?.tab?.incognito) record(m.source, m.chars, m.pct, m.manual === true, m.full === true, Number.isSafeInteger(m.completedAt) && m.completedAt>0 && m.completedAt<=Date.now() ? m.completedAt : undefined);
    else if (m.t === "speed-clear") {
      speed = []; biliReads = newBiliReads(); doubanReads.total = 0; doubanReads.refused = 0;
      try { localStorage.removeItem(SPEED); } catch { /* storage unavailable */ }
      broadcast({ t: "speed-reset" });
    }
    else if (m.t === "init") {
      // A load the badges started cannot download: a panel that may download takes over.
      if (phase === "init" && m.params.allowDownload && !initParams?.allowDownload) reset("改为下载模型", port);
      if (phase === "none") start(m.params);
      tell(port, { t: "attached", gen });
      if (phase === "ready") tell(port, { t: "w", gen, m: readyMsg });
      else if (lastStatus) tell(port, { t: "w", gen, m: lastStatus });
    }
    else if (m.t === "post" && worker) {
      const w = m.m;
      if (w.type === "score") { const job = `p${id}|${w.job}`; jobs.set(job, { port, job: w.job }); worker.postMessage({ ...w, job }); }
      else if (w.type === "cancel") worker.postMessage({ ...w, job: `p${id}|${w.job}` });
      else if (w.type === "stop-loading") worker.postMessage(w);
    }
    else if (m.t === "terminate") { if (worker && m.gen === gen) reset("侧边栏重置了模型", port); }
    else if (m.t === "settings") syncFeeds();
    else if (m.t === "model-changed") refreshModel();
  });
  port.onDisconnect.addListener(() => {
    void ext.runtime.lastError;
    panels.delete(port);
    for (const [job, owner] of jobs) if (owner.port === port) { worker?.postMessage({ type: "cancel", job }); jobs.delete(job); }
    // Closing a view detaches just that view. The shared worker owns the
    // download until it completes, fails or receives an explicit pause.
    syncFeeds();
  });
  syncFeeds();
});

// ---- lifetime ----
// On Chrome this is an offscreen page, which closes itself when unused. On Firefox there is no such page and
// the host runs inside the background event page (see background_firefox.js): Firefox suspends that page after
// 30 seconds without an extension API call, and messages on a port do not count, so while a model is loaded or
// anything is connected a cheap API call keeps it awake. With nothing to do it is left to be suspended.
const OWN_PAGE = !__FIREFOX__;
setInterval(() => {
  const idle = Date.now() - lastUse;
  if (worker && phase === "ready" && !panels.size && !feeds.some((site) => site.pending) && idle > UNLOAD_MS) reset("长时间没有检测,已释放模型占用的内存");
  if (OWN_PAGE && !worker && !panels.size && !sending && !feeds.some((site) => site.ports) && idle > CLOSE_MS) window.close();
}, Math.min(30e3, CLOSE_MS));
if (!OWN_PAGE) setInterval(() => { if (worker || panels.size || feeds.some((site) => site.ports)) ext.runtime.getPlatformInfo().catch(() => {}); }, 20e3);

// Checked when the host starts; then the store checks again by itself whenever the next check is due (once a day,
// every five minutes in the test build), and a card looked up after that starts it too (appeals_store.js). An hourly
// tick here used to be the only other trigger: the test build's five minutes were an hour on every page but a side
// panel just opened (retest 1.7, 12-16).
appeals.load();
refreshModel();
if (__TEST__) window.__zhHost = { get phase() { return phase; }, get panels() { return panels.size; }, get ports() { return feed.ports; }, get modelOk() { return modelOk; } };
