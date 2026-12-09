// Badges on Bilibili video covers: the share of a video's subtitles that carries AI signals, shown on lists (the
// home page, rankings, the recommendations next to a video) and beside the title of a video page.
//
// A badge needs the video's subtitles, and each video costs three requests to Bilibili made as the reader (video
// details, the subtitle list, the subtitle file). A home page shows dozens of videos, so this reads slowly and
// stops at the first sign that Bilibili objects:
//   - only videos whose cover stayed in view for a moment are read, one at a time, the newest in view first;
//   - at least GAP_MS passes between two videos, and the next is read only after the last one was scored;
//   - what the model host already knows (a result, or "no subtitles") is asked first and costs no request;
//   - an answer that says "too many requests" or "blocked" pauses everything, longer each time;
//   - PAGE_MAX videos per page load, after which the reader has to ask for more by clicking a badge.
// Only the beginning of the subtitles is scored (MAX_CHARS), as for zhihu cards.
import { readBilibiliSubtitles } from "./bilibili.js";
import { paragraphsFromCues } from "./subtitles.js";

export const LIMITS = { GAP_MS: 2500, SETTLE_MS: 800, MAX_CHARS: 2400, PAGE_MAX: 120, PAUSE_MS: 5 * 60e3, PAUSE_MAX_MS: 60 * 60e3, ERRORS_IN_A_ROW: 3 };
// Bilibili's "you are being rate limited or blocked" answers: API codes, and the HTTP statuses of its gateway.
const TURNED_AWAY = new Set([-412, -352, -509, -799, -401, 412, 429]);
const BV = /\/video\/(BV[0-9A-Za-z]{10})/;
const BADGE = "zhb-badge";
const NOTHING = { none: ["无字幕", "这个视频没有字幕(既没有上传的字幕,也没有 B站 AI 字幕),无法检测。"],
  translated: ["译文", "这个视频说的不是中文,中文字幕是 B站机器翻译的,不检测。"],
  foreign: ["外语", "这个视频只有外语字幕。人乎目前只检测中文。"] };

const bvidOf = (href) => BV.exec(href ?? "")?.[1] ?? null;

// The first paragraphs of the subtitles, up to `max` characters.
export function clipParagraphs(cues, max = LIMITS.MAX_CHARS) {
  const all = paragraphsFromCues(cues), out = [];
  let used = 0;
  for (const p of all) { if (used >= max) break; out.push(p.text); used += p.text.length; }
  const text = all.map((p) => p.text).join("");
  return { paragraphs: out, used, total: text.length, punctuated: (text.match(/[。！？!?]/g) ?? []).length >= text.length / 100 };
}

// `connect()` returns a port to the model host (or null), `wake()` starts the host. The rest can be replaced in tests.
export function startBilibiliFeed(connect, { wake = async () => true, read = readBilibiliSubtitles, limits = LIMITS, doc = document, now = () => Date.now(),
  wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const L = { ...LIMITS, ...limits };
  const videos = new Map();   // bvid -> { state, badges: Set, label, tip, level, pct }
  const queue = [];           // bvids waiting to be read, the most recently seen last (read first)
  const shared = {};          // request-signing keys, kept between videos
  let port = null, connecting = null, enabled = true, disabledTip = null;
  let lastRead = -Infinity, readCount = 0, errorsInARow = 0, pausedUntil = 0, pauseMs = L.PAUSE_MS, pauseWhy = null, needLogin = false, busy = false;
  const waiting = new Map();  // bvid -> resolve, for the answer of the host to a score request

  // ---- badge ----
  function paint(v) {
    for (const b of v.badges) {
      b.dataset.state = v.state; b.dataset.level = v.level ?? "";
      b.textContent = v.label; b.title = v.tip ?? "";
    }
  }
  function set(bvid, state, label, tip, extra = {}) {
    const v = videos.get(bvid); if (!v) return;
    Object.assign(v, { state, label, tip, level: null, ...extra });
    paint(v);
  }
  const SCOPE = "只看字幕文字:照着 AI 写的稿子念的视频更可能有 AI 信号,即兴说话一般不会。";
  function showResult(bvid, r, used) {
    const head = r.level === "ai" ? "字幕整体被模型判为 AI 写的。" : r.level === "some" ? "字幕里有一部分出现 AI 信号。" : "字幕里没有明显的 AI 信号。";
    set(bvid, "done", `${r.level === "ai" ? "AI " : ""}${r.pct}%`,
      `${head}\n字幕开头${used ? `约 ${used} 字` : ""}中,${r.pct}% 的文字出现 AI 信号(${r.sents} 段/句里 ${r.flagged} 个)。\n${SCOPE}\n有 AI 信号不等于确定是 AI 写的。点开视频后在人乎侧边栏可以看逐段结果。`, { level: r.level, pct: r.pct });
  }
  const idle = (bvid) => set(bvid, "idle", "…", "还没有检测。停留在视野里的视频会依次读取字幕并检测。");
  function showPause() {
    const mins = Math.max(1, Math.ceil((pausedUntil - now()) / 60e3));
    const tip = needLogin ? "B站只向已登录的用户提供字幕。登录 B站后刷新页面。"
      : pauseWhy === "page" ? `这个页面已经读取了 ${readCount} 个视频的字幕,先停在这里。点任意一个标记继续。`
      : `B站拒绝了读取字幕的请求(${pauseWhy}),已暂停约 ${mins} 分钟,避免影响你的账号。点标记可以提前重试。`;
    for (const [bvid, v] of videos) if (["idle", "queued"].includes(v.state)) set(bvid, "paused", needLogin ? "需登录" : "已暂停", tip);
  }
  const paused = () => needLogin || pauseWhy === "page" || now() < pausedUntil;
  function resume() {
    needLogin = false; pausedUntil = 0; if (pauseWhy === "page") readCount = 0; pauseWhy = null;
    for (const [bvid, v] of videos) if (v.state === "paused") { idle(bvid); consider(bvid); }
    pump();
  }

  // ---- host ----
  async function open() {
    if (port) return port;
    connecting ??= (async () => {
      try { await wake(); } catch { return null; }
      const p = connect(); if (!p) return null;
      p.onMessage.addListener(onHost);
      p.onDisconnect.addListener(() => { if (port === p) port = null; for (const [bvid, done] of waiting) { waiting.delete(bvid); done({ type: "error", message: "与模型的连接断开了" }); } });
      port = p; return p;
    })().finally(() => { connecting = null; });
    return connecting;
  }
  async function post(m) { const p = await open(); if (!p) return false; try { p.postMessage(m); return true; } catch { port = null; return false; } }
  function onHost(m) {
    if (m?.type === "hello" || m?.type === "enabled") {
      enabled = m.enabled !== false; disabledTip = m.tip ?? null;
      if (enabled) { for (const [bvid, v] of videos) if (v.state === "hold") { idle(bvid); consider(bvid); } pump(); }
      else for (const [bvid, v] of videos) if (["idle", "queued", "hold"].includes(v.state)) set(bvid, "hold", "未开启", disabledTip ?? "检测没有开启。");
      return;
    }
    const bvid = typeof m?.key === "string" && m.key.startsWith("bili:") ? m.key.slice(5) : null;
    if (!bvid) return;
    if (m.type === "known") {
      if (m.result) showResult(bvid, m.result, m.used);
      else if (NOTHING[m.status]) set(bvid, "skip", ...NOTHING[m.status]);
      else enqueue(bvid);
    } else if (m.type === "unknown") enqueue(bvid);
    else if (m.type === "hold") set(bvid, "hold", "未开启", disabledTip ?? "检测没有开启。");
    else if (m.type === "running") set(bvid, "running", "检测中", "正在检测字幕…");
    else if (m.type === "allow" && m.mode === "verified") { set(bvid, "verified", "已核验", `${m.text}${m.link ? `\n核验名单:${m.link}` : ""}`); waiting.get(bvid)?.(m); waiting.delete(bvid); }
    else if (["result", "skip", "error"].includes(m.type)) { waiting.get(bvid)?.(m); waiting.delete(bvid); }
  }

  // ---- reading, one video at a time ----
  const inView = (v) => [...v.badges].some((b) => b.isConnected && b.dataset.seen === "1");
  function enqueue(bvid) {
    const v = videos.get(bvid); if (!v || !["idle", "asked"].includes(v.state)) return;
    if (paused()) { v.state = "idle"; showPause(); return; }
    set(bvid, "queued", "排队", "排队读取字幕。为了不打扰 B站,每几秒只读取一个视频。");
    queue.push(bvid); pump();
  }
  // A video whose cover is in view and that nothing is known about yet: ask the host first.
  function consider(bvid) {
    const v = videos.get(bvid);
    if (!v || v.state !== "idle" || !inView(v)) return;
    if (!enabled) { set(bvid, "hold", "未开启", disabledTip ?? "检测没有开启。"); return; }
    v.state = "asked";
    post({ type: "peek", keys: [`bili:${bvid}`] }).then((ok) => { if (!ok && v.state === "asked") { v.state = "idle"; } });
  }
  function turnedAway(why) {
    pausedUntil = now() + pauseMs; pauseWhy = why; pauseMs = Math.min(L.PAUSE_MAX_MS, pauseMs * 2);
    for (const bvid of queue.splice(0)) { const v = videos.get(bvid); if (v) v.state = "idle"; }
    showPause();
    wait(pausedUntil - now() + 50).then(() => { if (pauseWhy === why && now() >= pausedUntil) resume(); });
  }
  async function pump() {
    if (busy) return;
    busy = true;
    try {
      while (queue.length && enabled && !paused()) {
        const bvid = queue.pop(), v = videos.get(bvid);
        if (!v || v.state !== "queued") continue;
        // Scrolled past before its turn: not read. It is considered again when it comes back into view.
        if (!inView(v)) { idle(bvid); continue; }
        if (readCount >= L.PAGE_MAX) { v.state = "idle"; pauseWhy = "page"; for (const k of queue.splice(0)) { const o = videos.get(k); if (o) o.state = "idle"; } showPause(); break; }
        const since = now() - lastRead;
        if (since < L.GAP_MS) await wait(L.GAP_MS - since);
        if (paused() || !enabled) { idle(bvid); break; }
        set(bvid, "reading", "读取中", "正在读取这个视频的字幕…");
        lastRead = now(); readCount++;
        const url = `https://www.bilibili.com/video/${bvid}/`;
        const r = await read(url, undefined, shared);
        lastRead = now();
        if (r.status === "login") { needLogin = true; v.state = "idle"; for (const k of queue.splice(0)) { const o = videos.get(k); if (o) o.state = "idle"; } showPause(); break; }
        if (r.status === "error") {
          errorsInARow++;
          const refused = TURNED_AWAY.has(Number(r.code));
          set(bvid, "error", "失败", `读取字幕失败:${r.message}。点标记重试。`);
          if (refused || errorsInARow >= L.ERRORS_IN_A_ROW) { turnedAway(refused ? r.message || `代码 ${r.code}` : "连续多次失败"); break; }
          continue;
        }
        errorsInARow = 0; pauseMs = L.PAUSE_MS;
        if (NOTHING[r.status]) { set(bvid, "skip", ...NOTHING[r.status]); post({ type: "note", key: `bili:${bvid}`, status: r.status }); continue; }
        const clip = clipParagraphs(r.cues, L.MAX_CHARS);
        set(bvid, "scoring", "检测中", "字幕已读取,等待模型检测…");
        const answer = await new Promise((done) => {
          waiting.set(bvid, done);
          post({ type: "score", key: `bili:${bvid}`, paragraphs: clip.paragraphs, meta: { url }, textType: clip.punctuated ? undefined : "zh_subtitle" })
            .then((ok) => { if (!ok && waiting.get(bvid) === done) { waiting.delete(bvid); done({ type: "error", message: "模型没有启动" }); } });
        });
        if (answer.type === "result") showResult(bvid, answer.result, clip.used);
        else if (answer.type === "skip") set(bvid, "skip", answer.label, answer.tip);
        else if (answer.type === "error") set(bvid, "error", "失败", `检测失败:${answer.message}。点标记重试。`);
      }
    } finally { busy = false; }
  }

  // ---- finding covers ----
  const seenTimers = new WeakMap();
  const observer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const b = e.target.querySelector?.(`:scope > .${BADGE}`) ?? (e.target.classList?.contains(BADGE) ? e.target : null);
      if (!b) continue;
      clearTimeout(seenTimers.get(b));
      if (!e.isIntersecting) { b.dataset.seen = "0"; continue; }
      // In view long enough to be more than a scroll past.
      seenTimers.set(b, setTimeout(() => { b.dataset.seen = "1"; consider(b.dataset.bvid); }, L.SETTLE_MS));
    }
  }, { threshold: 0.6 });

  function attach(host, bvid, kind) {
    const b = doc.createElement("span");
    b.className = BADGE; b.dataset.bvid = bvid; b.dataset.kind = kind; b.dataset.seen = "0";
    b.setAttribute("role", "status");
    b.addEventListener("click", (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const v = videos.get(bvid); if (!v) return;
      if (v.state === "paused") resume();
      else if (v.state === "error") { idle(bvid); b.dataset.seen = "1"; consider(bvid); }
    });
    let v = videos.get(bvid);
    if (!v) { v = { state: "idle", badges: new Set(), label: "…", tip: "" }; videos.set(bvid, v); }
    v.badges.add(b);
    if (kind === "cover") { host.classList.add("zhb-host"); host.append(b); observer.observe(host); }
    else { host.after(b); observer.observe(b); }
    if (v.state === "idle") idle(bvid); else paint(v);
    if (paused() && v.state === "idle") showPause();
  }
  function detach(b) {
    const v = videos.get(b.dataset.bvid);
    v?.badges.delete(b); observer.unobserve(b.dataset.kind === "cover" ? b.parentElement ?? b : b); b.remove();
  }

  function scan() {
    // Covers: links to a video that hold its picture.
    for (const a of doc.querySelectorAll('a[href*="/video/BV"]')) {
      if (!a.querySelector("img, picture, .bili-video-card__cover")) continue;
      const bvid = bvidOf(a.getAttribute("href")), old = a.querySelector(`:scope > .${BADGE}`);
      if (old?.dataset.bvid === bvid) continue;
      if (old) detach(old); // a list reuses its cards for other videos
      if (bvid) attach(a, bvid, "cover");
    }
    // The video being watched: a badge after its title.
    const here = bvidOf(doc.location?.pathname), title = here ? doc.querySelector("h1.video-title, .video-info-title h1, #viewbox_report h1") : null;
    const old = doc.querySelector(`.${BADGE}[data-kind="title"]`);
    if (old && (old.dataset.bvid !== here || !title)) detach(old);
    if (title && !doc.querySelector(`.${BADGE}[data-kind="title"]`)) attach(title, here, "title");
    // A cover that is in view and still unasked (the host was not reachable the first time).
    for (const [bvid, v] of videos) if (v.state === "idle" && enabled && !paused()) consider(bvid);
    // Badges whose card left the page.
    for (const [bvid, v] of videos) {
      for (const b of v.badges) if (!b.isConnected) v.badges.delete(b);
      if (!v.badges.size && !["reading", "scoring"].includes(v.state)) { videos.delete(bvid); const i = queue.indexOf(bvid); if (i >= 0) queue.splice(i, 1); }
    }
  }

  let scanTimer = null;
  const soon = () => { scanTimer ??= setTimeout(() => { scanTimer = null; scan(); }, 400); };
  const mutations = new MutationObserver(soon);
  mutations.observe(doc.documentElement, { childList: true, subtree: true });
  const interval = setInterval(scan, 3000); // the address can change without the page changing (the next part of a video)
  scan();
  open();

  return {
    reconnect: () => { open().then(() => { for (const [bvid, v] of videos) if (v.state === "hold") { idle(bvid); consider(bvid); } }); },
    stop: () => { mutations.disconnect(); observer.disconnect(); clearInterval(interval); clearTimeout(scanTimer); for (const v of videos.values()) for (const b of v.badges) b.remove(); videos.clear(); queue.length = 0; try { port?.disconnect(); } catch { /* gone */ } },
    get state() { return { readCount, queued: queue.length, paused: paused(), pauseWhy, needLogin, videos: videos.size }; },
  };
}
