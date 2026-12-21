import { BILI_SUBTITLE_PREFIX } from "./bilibili_sites.js";
import { attention, readingOrder } from "./reading_priority.js";
import { biliPost, postLog } from "./post_read.js";
import { clipParagraphs, MAX_SUBTITLE_CHARS } from "./bilibili_clip.js";
export { clipParagraphs };
import { attachOffer, badgeOwner, paintLabel, previewLabel, PROCESSING } from "./badges.js";
// Badges on Bilibili video covers: the share of a video's subtitles that carries AI signals, shown on lists (the
// home page, rankings, the recommendations next to a video) and in the metadata row on a video page.
//
// A badge needs the video's subtitles, and each video costs three requests to Bilibili made as the reader (video
// details, the subtitle list, the subtitle file). A home page shows dozens of videos, so this reads slowly and
// stops at the first sign that Bilibili objects:
//   - only videos whose cover stayed in view for a moment are read, prioritising the current video and the reader’s focus, only while the
//     tab is the one being looked at;
//   - every read needs a slot from the model host (bilibili_gate.js), which hands out one at a time, a gap apart,
//     to all open Bilibili tabs together;
//   - what the host already knows (a result, or "no subtitles") is asked first and costs no request;
//   - an answer that says "too many requests" or "blocked" pauses every tab, longer each time;
//   - PAGE_MAX videos per page load, after which the reader has to ask for more by clicking a badge.
// Only the beginning of the subtitles is scored (MAX_CHARS), as for zhihu cards.
import { bilibiliVideo, readBilibiliSubtitles } from "./bilibili.js";

export const LIMITS = { SETTLE_MS: 400, MAX_CHARS: MAX_SUBTITLE_CHARS, PAGE_MAX: 120, ERRORS_IN_A_ROW: 3, AHEAD: 2 };
// Bilibili's "you are being rate limited or blocked" answers: API codes, and the HTTP statuses of its gateway.
const TURNED_AWAY = new Set([-412, -352, -509, -799, -401, 412, 429]);
const GONE = new Set([-404, -403, 62002, 62004, 62012]); // the video was deleted or is not public
const BADGE = "zhb-badge";
const APPEAL = "zhb-appeal";
const OFFER = "zhb-offer";
const SCORED = new Set(["done", "partial", "incomplete"]);
const NO_BADGES = "[data-server-rendered], #biliMainHeader, #bili-header-container, #internationalHeader, .bili-header, .bili-header__bar";
const NOTHING = { none: ["无字幕", "这个视频没有字幕(既没有上传的字幕,也没有 B站 AI 字幕),无法检测。"],
  translated: ["译文", "这个视频说的不是中文,中文字幕是 B站机器翻译的,不检测。"],
  foreign: ["外语", "这个视频只有外语字幕。人乎目前只检测中文。"],
  gone: ["失效", "这个视频已经不存在或不公开。"] };

// A promoted card links to Bilibili's own counter of clicks (cm.bilibili.com); the address of the video travels
// inside that link, base64 within its `msg` parameter. It is read from the link as written: the counter is never asked.
export function promotedBvid(href) {
  if (!/^(https?:)?\/\/cm\.bilibili\.com\//.test(href ?? "")) return null;
  try {
    const msg = new URL(href, "https://www.bilibili.com/").searchParams.get("msg") ?? "";
    for (const part of msg.split(",")) {
      const b64 = part.replace(/^\w+\|/, "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
      if (b64.length < 40 || /[^A-Za-z0-9+/]/.test(b64)) continue;
      const found = /bilibili\.com\/video\/(BV[0-9A-Za-z]{10})/.exec(atob(b64.slice(0, b64.length - (b64.length % 4 === 1 ? 1 : 0))));
      if (found) return found[1];
    }
  } catch { /* not the shape expected: not a video this script knows how to name */ }
  return null;
}

// `connect()` returns a port to the model host (or null), `wake()` starts the host. The rest can be replaced in tests.
export function startBilibiliFeed(connect, { wake = async () => true, read = readBilibiliSubtitles, openAppeal = null, openSubmit = null, limits = LIMITS, doc = document, now = () => Date.now() } = {}) {
  const L = { ...LIMITS, ...limits };
  const videos = new Map();   // bvid -> { state, badges: Set, label, tip, level }
  // Post records (src/post_read.js), only while the reader shares them. `views` keeps, for the videos this tab
  // read itself, what the video-details response said and how much of the subtitles went to the model.
  const posts = postLog(m => port?.postMessage(m));
  const views = new Map();
  // "The reader clicked it" is the reader's own click on a link that leads to another video's page. Not a link to
  // the video this page is about (its parts, its comments), and not a click the page cancelled (a button inside
  // the cover; our own badge when it is paused or failed): that is known once every handler has run. A finished
  // badge passes its click on to the cover, and that one counts.
  function clickVideo(e) {
    if (!e.isTrusted || !posts.active) return;
    const a = e.target.closest?.('a[href*="/video/"]');
    const id = a && bilibiliVideo(a.href)?.bvid;
    if (!id || id === bilibiliVideo(doc.URL)?.bvid) return;
    setTimeout(() => { if (!e.defaultPrevented) posts.event(`bili:video:${id}`, "clicked"); }, 0);
  }
  const queue = [];           // stable arrival order, one entry per video
  const shared = {};          // request-signing keys, kept between videos
  const waiting = new Map();  // bvid -> resolve, for the host's answer to a score request
  const slots = new Map();    // id -> resolve, for the host's answer to a request for a slot
  let port = null, connecting = null, enabled = true, disabledTip = null, stopped = false, busy = false;
  let readCount = 0, errorsInARow = 0, slotSeq = 0;
  let gate = null, gateTimer = null; // { until, why, kind }: every tab is paused
  let pageCap = false, needLogin = false;

  // ---- badge ----
  // Only the player has a clipped metadata row. Keep the timestamp on
  // the left readable whenever the actual chip fits to the right.
  const detailObservers = new WeakMap();
  function placeDetailOffer(b) {
    const chip = b.querySelector(":scope > .zh-chip");
    if (!chip || !b.isConnected) return;
    const row = b.parentElement;
    const header = row.closest("#viewbox_report, .video-info-container");
    const limit = Math.min(doc.documentElement.clientWidth, row.getBoundingClientRect().right,
      header?.getBoundingClientRect().right ?? Infinity);
    // offsetWidth includes the border even before the hover animation (scale: 0).
    const side = limit - b.getBoundingClientRect().right >= chip.offsetWidth + 6 ? "end" : "start";
    if (b.dataset.zhSide !== side) b.dataset.zhSide = side;
  }
  const declaration = bvid => videos.get(bvid)?.declaredAi ? { declaredAi: true } : {};
  let showSubtitle = true;
  function paint(v) {
    const scoped = SCORED.has(v.state) ? "字幕 " + v.label : v.label;
    const label = v.declaredAi ? "B 站标注 · 含 AI" : showSubtitle ? scoped : v.label;
    for (const b of v.badges) {
      b.dataset.state = v.state; b.dataset.level = v.level ?? "";
      // Preserve the adjacent appeal chip, including focus, when only the text changes.
      if (SCORED.has(v.state) && b.firstChild?.nodeType === 3) {
        if (b.firstChild.data !== label) b.firstChild.data = label;
      } else paintLabel(b, label);
      if (v.declaredAi) {
        b.dataset.subtitle = SCORED.has(v.state) ? scoped :
          v.label === PROCESSING ? "字幕检测中…" : "字幕 · " + v.label;
      } else delete b.dataset.subtitle;
      // The appeal entry, one chip on hover or focus: 「有人申诉」 for a post on the list (the host says so after the
      // score), else the one-click appeal beside a finished score (decision 21; the host's, kept here, not in the
      // page). Opened by the extension, not by the cover's link, and drawn as on every platform (src/badges.js
      // attachOffer).
      attachOffer(b, { prefix: "zhb", appeal: v.appeal && openAppeal && SCORED.has(v.state) ? v.appeal : null,
        offer: !!(v.offer && openSubmit && v.state === "done") });
      if (b.dataset.placement === "detail" && b.dataset.zhSide) placeDetailOffer(b);
      b.title = v.declaredAi ? "B 站标注视频含 AI 生成内容，未指明字幕来源。\n" +
        b.dataset.subtitle + "\n" + (v.tip ?? "") : v.tip ?? "";
      b.setAttribute("aria-label", v.declaredAi ? label + "，" + b.dataset.subtitle :
        v.label === PROCESSING ? b.title || "等待检测字幕" : scoped);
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
    // paint() adds the scope to the visible score by default and always to its accessible name.
    set(bvid, "done", `${r.pct}% AI`,
      `${head}\n字幕开头${used ? `约 ${used} 字` : ""}中,${r.pct}% 的文字出现 AI 信号(${r.sents} 段/句里 ${r.flagged} 个)。\n${SCOPE}\n有 AI 信号不等于确定是 AI 写的。点开视频后在人乎侧边栏可以看逐段结果。`, { level: r.level });
  }
  // The first stretch of the subtitles has been scored and the rest is on its way: the number may still move.
  function showPartial(bvid, r, used) {
    const v = videos.get(bvid); if (v) { v.used = used; v.part = r; }
    set(bvid, "partial", previewLabel(r.pct), `初步结果:只检测了字幕最开头的一段,其中 ${r.pct}% 的文字出现 AI 信号。剩下的部分检测完后,这个数字会更新。\n${SCOPE}`, { level: r.level });
  }
  // The rest will not come (the model stopped, or the connection to it went): the first stretch is what there is.
  function settlePartial(bvid) {
    const v = videos.get(bvid); if (v?.state !== "partial" || !v.part) return;
    set(bvid, "incomplete", previewLabel(v.part.pct, true), `只检测了字幕最开头的一段,其中 ${v.part.pct}% 的文字出现 AI 信号;剩下的部分没有检测完。\n${SCOPE}`, { level: v.part.level });
  }
  const idle = (bvid) => set(bvid, "idle", PROCESSING, "还没有检测。停留在视野里的视频会依次读取字幕并检测。");
  const hold = (bvid) => set(bvid, "hold", "未开启", disabledTip ?? "检测没有开启。");
  const backToIdle = (list) => { for (const bvid of list) if (["queued", "asked"].includes(videos.get(bvid)?.state)) idle(bvid); };

  // ---- pauses ----
  const gated = () => gate != null && now() < gate.until;
  const paused = () => needLogin || pageCap || gated();
  function showPause() {
    const again = "点「已暂停」的标记可以提前重试。";
    const mins = gate ? Math.max(1, Math.ceil((gate.until - now()) / 60e3)) : 0;
    const tip = needLogin ? "B站只向已登录的用户提供字幕。登录 B站后点这个标记重试。"
      : gated() ? (gate.kind === "errors" ? `连续多次读取字幕失败(可能是网络问题),已暂停约 ${mins} 分钟。${again}` : `B站拒绝了读取字幕的请求(${gate.why}),所有 B站页面已暂停约 ${mins} 分钟,避免影响你的账号。${again}`)
      : `这个页面已经读取了 ${readCount} 个视频的字幕,先停在这里。点「已暂停」的标记继续。`;
    for (const [bvid, v] of videos) if (["idle", "queued", "asked", "paused"].includes(v.state)) set(bvid, "paused", needLogin ? "需登录" : "已暂停", tip);
    queue.length = 0;
  }
  function unpause() {
    if (paused()) { showPause(); return; }
    for (const [bvid, v] of videos) if (v.state === "paused") { idle(bvid); consider(bvid); }
    pump();
  }
  function setGate(g) {
    clearTimeout(gateTimer); gate = g && now() < g.until ? g : null;
    if (gate) { showPause(); gateTimer = setTimeout(() => { gate = null; unpause(); }, gate.until - now() + 50); }
    else unpause();
  }
  // The reader clicked a paused badge.
  function resume() {
    if (needLogin) needLogin = false;
    if (pageCap) { pageCap = false; readCount = 0; }
    if (gated()) { post({ type: "gate-resume" }); return; } // the host tells every tab, this one included
    unpause();
  }

  // ---- host ----
  function dropped() {
    owner.ready(false);
    for (const [, done] of waiting) done({ type: "error", message: "与模型的连接断开了" });
    for (const [, done] of slots) done({});
    waiting.clear(); slots.clear();
    for (const bvid of videos.keys()) settlePartial(bvid);
    backToIdle([...videos.keys()]); queue.length = 0;
  }
  async function open() {
    if (stopped) return null;
    if (port) return port;
    connecting ??= (async () => {
      try { await wake(); } catch { return null; }
      const p = stopped ? null : connect(); if (!p) return null;
      p.onMessage.addListener((m) => { if (port === p && !stopped) onHost(m); });
      p.onDisconnect.addListener(() => { if (port === p) { port = null; dropped(); } });
      port = p; return p;
    })().finally(() => { connecting = null; });
    return connecting;
  }
  async function post(m) { const p = await open(); if (!p) return false; try { p.postMessage(m); return true; } catch { port = null; dropped(); return false; } }
  function onHost(m) {
    if (m?.type === BILI_SUBTITLE_PREFIX) {
      if (typeof m.show !== "boolean" || showSubtitle === m.show) return;
      showSubtitle = m.show;
      for (const v of videos.values()) if (!v.declaredAi && SCORED.has(v.state)) paint(v);
      return;
    }
    if (m?.type === "hello" || m?.type === "enabled") {
      enabled = m.enabled !== false; disabledTip = m.tip ?? null;
      posts.set(enabled && m.posts);
      owner.ready(enabled);
      if (m.type === "hello") setGate(m.pause ?? null);
      if (enabled) { halted = false; for (const [bvid, v] of videos) if (v.state === "hold") { idle(bvid); consider(bvid); } pump(); }
      else {
        // Whatever was waiting on the host is over: it dropped its queue.
        for (const [, done] of waiting) done({ type: "hold" });
        waiting.clear(); queue.length = 0;
        for (const [bvid, v] of videos) if (["idle", "queued", "asked", "hold", "scoring", "running"].includes(v.state)) hold(bvid);
      }
      return;
    }
    if (m?.type === "gate") { slots.get(m.id)?.(m); slots.delete(m.id); return; }
    if (m?.type === "gate-paused") { setGate({ until: m.until, why: m.why, kind: m.kind }); return; }
    if (m?.type === "gate-resumed") { setGate(null); return; }
    const bvid = typeof m?.key === "string" && m.key.startsWith("bili:") ? m.key.slice(5) : null;
    if (!bvid) return;
    if (m.declaredAi === true && videos.has(bvid)) videos.get(bvid).declaredAi = true;
    // A whole result computed just now, for a video this tab read: the page part of its record. A result that
    // came for a video another tab read is left to that tab, which has the numbers.
    if (posts.active && m.type === "result" && !m.partial && !m.cached && views.has(bvid)) {
      const live = [...(videos.get(bvid)?.badges ?? [])].filter(b => b.isConnected), had = views.get(bvid);
      if (live.length) posts.result(m.key, () => biliPost(bvid, { view: had.view, subtitle: had.subtitle,
        where: live.some(b => b.dataset.kind !== "cover") ? "page" : "list", scope: had.total == null && !had.parts ? "full" : "head", total: had.total }));
    }
    const finish = () => { waiting.get(bvid)?.(m); waiting.delete(bvid); };
    if (m.type === "appeal") {
      const v = videos.get(bvid);
      if (v && typeof m.link === "string") { v.appeal = m.link; paint(v); }
      return;
    }
    if (m.type === "appeal-offer") {
      const v = videos.get(bvid);
      if (v && (typeof m.url === "string" || m.url === null) && v.offer !== m.url) { v.offer = m.url; paint(v); }
      return;
    }
    if (m.type === "known") {
      if (m.result) showResult(bvid, m.result, m.used);
      else if (NOTHING[m.status]) set(bvid, "skip", ...NOTHING[m.status]);
      else if (m.status === "skip" && m.label) set(bvid, "skip", m.label, m.tip ?? "");
      else enqueue(bvid);
    } else if (m.type === "unknown") enqueue(bvid);
    else if (m.type === "hold") { hold(bvid); finish(); }
    else if (m.type === "running") { if (videos.get(bvid)?.state === "scoring") set(bvid, "running", PROCESSING, "正在检测字幕…"); }
    else if (m.type === "partial-final") settlePartial(bvid);
    // Asked what is known about a video whose first stretch has been scored (its card was redrawn meanwhile).
    else if (m.type === "result" && m.partial && !waiting.has(bvid)) { if (videos.get(bvid)?.state === "asked") showPartial(bvid, m.result, null); }
    // The result of the whole text, after a partial one: nobody is waiting for it any more.
    else if (m.type === "result" && !m.partial && !waiting.has(bvid)) { if (videos.get(bvid)?.state === "partial") showResult(bvid, m.result, videos.get(bvid).used); }
    else if (["result", "skip", "error"].includes(m.type)) finish();
  }

  // ---- reading, one video at a time ----
  const visible = () => doc.visibilityState !== "hidden";
  const inView = (v) => [...v.badges].some((b) => b.isConnected && b.dataset.seen === "1");
  function enqueue(bvid) {
    const v = videos.get(bvid); if (!v || v.state !== "asked") return;
    if (paused()) { showPause(); return; }
    // A cache miss is not permission to fetch a cover we are still scrolling past.
    if (!inView(v) || !visible()) { v.state = "idle"; return; }
    set(bvid, "queued", PROCESSING, "排队读取字幕。为了不打扰 B站,每几秒只读取一个视频。");
    v.queuedAt = performance.now();
    queue.push(bvid); pump();
  }
  // A video whose cover is in view and that nothing is known about yet: ask the host first.
  function consider(bvid, batch = null) {
    const v = videos.get(bvid);
    if (stopped || !v || v.state !== "idle" || (!batch && !inView(v)) || !visible()) return;
    if (!enabled) { hold(bvid); return; }
    if (paused()) { showPause(); return; }
    v.state = "asked";
    if (batch) batch.set(bvid, v);
    else peek(new Map([[bvid, v]]));
  }
  function peek(batch) {
    post({ type: "peek", keys: [...batch.keys()].map(id => `bili:${id}`) }).then(ok => {
      if (!ok) for (const v of batch.values()) if (v.state === "asked") v.state = "idle";
    });
  }
  const slot = () => new Promise((done) => {
    const id = ++slotSeq; slots.set(id, done);
    post({ type: "slot", id }).then((ok) => { if (!ok && slots.delete(id)) done({}); });
  });
  const going = () => !stopped && enabled && !paused() && visible();
  // `halted`: the host answered that it is not scoring (switched off, no model). The pump stops reading ahead, once.
  // Videos read and not yet scored wait in `pending`, scored one after another. Reading stops when AHEAD of them
  // wait there (the one being scored included), with one more read and in hand.
  let scoring = Promise.resolve(), halted = false;
  const pending = [];
  // Subtitles read for a video the host then would not score (switched off): kept, so that it is not read twice.
  const kept = new Map();
  const keep = (bvid, clip, url) => { kept.delete(bvid); kept.set(bvid, { clip, url }); if (kept.size > 8) kept.delete(kept.keys().next().value); };
  // Hands a video that has been read to the model's queue. False: the pump stops here.
  async function hand(bvid, v, clip, url, timing = null) {
    set(bvid, "scoring", PROCESSING, "字幕已读取,等待模型检测…");
    while (pending.length >= Math.max(1, L.AHEAD) && !stopped) await pending[0];
    if (stopped) return false;
    if (halted) { halted = false; keep(bvid, clip, url); hold(bvid); return false; }
    const mine = scoring.then(() => {
      if (stopped || videos.get(bvid) !== v) return undefined;
      if (v.state !== "scoring" && v.state !== "running") { if (v.state === "hold") keep(bvid, clip, url); return undefined; }
      return score(bvid, clip, url, timing && { ...timing, beforeMs: Math.round(performance.now() - timing.queuedAt) });
    }).catch(() => {}).then(() => { pending.splice(pending.indexOf(mine), 1); });
    pending.push(mine); scoring = mine;
    return true;
  }
  // `timing`: how long the turn and the reading took, for the speed figures in the side panel.
  async function score(bvid, clip, url, timing = null) {
        const answer = await new Promise((done) => {
          waiting.set(bvid, done);
          post({ type: "score", key: `bili:${bvid}`, paragraphs: clip.paragraphs, meta: { url, ...declaration(bvid) }, sc: clip.sc, ...(timing ? { timing } : {}) })
            .then((ok) => { if (!ok && waiting.get(bvid) === done) { waiting.delete(bvid); done({ type: "error", message: "模型没有启动" }); } });
        });
        if (stopped) return;
        if (answer.type === "result" && answer.partial) showPartial(bvid, answer.result, clip.used);
        else if (answer.type === "result") showResult(bvid, answer.result, clip.used);
        else if (answer.type === "skip") { set(bvid, "skip", answer.label, answer.tip); post({ type: "note", ...declaration(bvid), key: `bili:${bvid}`, status: "skip", label: answer.label, tip: answer.tip }); }
        else if (answer.type === "hold") { keep(bvid, clip, url); hold(bvid); halted = busy; } // only a pump that is running has anything to stop
        else set(bvid, "error", "失败", `检测失败:${answer.message}。点标记重试。`);
  }
  // Pick when a slot actually arrives: a scroll, navigation, focus change or
  // hover while waiting can change the next useful read. Never grant a slot
  // to a card that has not passed both the cache check and the dwell timer.
  const choose = readingOrder();
  function prune() {
    for (let i = queue.length - 1; i >= 0; --i) {
      const id = queue[i], v = videos.get(id);
      if (v?.state === "queued" && inView(v)) continue;
      queue.splice(i, 1);
      if (v?.state === "queued") idle(id);
    }
  }
  function selectRead(at) {
    const candidates = [];
    for (let i = 0; i < queue.length; ++i) {
      const id = queue[i], v = videos.get(id);
      if (kept.has(id)) continue;
      let rank = 0;
      for (const b of v.badges) {
        if (!b.isConnected || b.dataset.seen !== "1") continue;
        const card = b.closest(".bili-video-card,.upload-video-card,.video-page-card-small") ?? b.parentElement;
        rank = Math.max(rank, b.dataset.kind === "title" ? 3 : attention(card));
      }
      candidates.push({ value: i, rank, since: v.queuedAt });
    }
    const pick = choose(candidates, at);
    pick?.commit();
    return pick?.value ?? -1;
  }
  async function pump() {
    if (busy || stopped) return;
    busy = true;
    try {
      while (queue.length && going()) {
        prune();
        if (!queue.length) break;
        const ready = queue.findIndex(id => kept.has(id));
        if (ready >= 0) {
          const [id] = queue.splice(ready, 1), had = kept.get(id);
          kept.delete(id);
          if (await hand(id, videos.get(id), had.clip, had.url)) continue;
          if (stopped) return;
          break;
        }
        if (readCount >= L.PAGE_MAX) { pageCap = true; showPause(); break; }
        const t0 = performance.now();
        const g = await slot();
        const t1 = performance.now();
        if (stopped) return;
        if (!g.go) { if (g.paused) setGate(g.paused); else backToIdle(queue.splice(0)); break; }
        prune();
        const index = going() && !halted ? selectRead(t1) : -1;
        if (index < 0) {
          post({ type: "slot-done", unused: true });
          if (halted) { for (const id of queue.splice(0)) hold(id); break; }
          continue;
        }
        const [bvid] = queue.splice(index, 1), v = videos.get(bvid);
        // A newly focused item may have arrived after the slot was requested.
        const slotStart = Math.max(t0, v.queuedAt);
        set(bvid, "reading", PROCESSING, "正在读取这个视频的字幕…");
        readCount++;
        const url = `https://www.bilibili.com/video/${bvid}/`;
        const r = await read(url, undefined, shared);
        const t2 = performance.now();
        if (stopped) return;
        // Keep the platform tag independent of the subtitle read, even
        // if the video has no subtitle track or the player requires login.
        v.declaredAi = r.declaredAi === true;
        paint(v);
        const refused = r.status === "error" && TURNED_AWAY.has(Number(r.code ?? NaN));
        const gone = r.status === "error" && GONE.has(Number(r.code ?? NaN));
        errorsInARow = r.status === "error" && !gone ? errorsInARow + 1 : 0;
        const tooMany = !refused && errorsInARow >= L.ERRORS_IN_A_ROW;
        post({ type: "slot-done", success: r.status === "ok", failed: r.status === "error" && !gone && !refused, ...(refused ? { refused: r.message || `代码 ${r.code}`, kind: "refused" } : tooMany ? { refused: "连续多次失败", kind: "errors" } : {}) });
        if (r.status === "login") { needLogin = true; idle(bvid); showPause(); break; }
        if (r.status === "error" && !gone) {
          set(bvid, "error", "失败", `读取字幕失败:${r.message}。点标记重试。`);
          if (refused || tooMany) { errorsInARow = 0; break; } // the host pauses every tab, this one included
          continue;
        }
        const nothing = gone ? "gone" : NOTHING[r.status] ? r.status : null;
        if (nothing) { set(bvid, "skip", ...NOTHING[nothing]); post({ type: "note", ...declaration(bvid), key: `bili:${bvid}`, status: nothing }); continue; }
        const clip = clipParagraphs(r.cues, L.MAX_CHARS);
        // Of a video in several parts only the first part's subtitles are read (the address above names no part):
        // the record is about that part, so it is a "head" and its length is that part's, not the sum of all parts.
        // The length of the whole text is not known then, and no total is sent.
        const parts = !!r.part;
        if (parts) clip.sc = "head"; // a one-click appeal says so too
        views.delete(bvid); views.set(bvid, { view: parts && r.view ? { ...r.view, duration: r.duration } : r.view, parts, subtitle: r.ai === true ? "asr" : r.ai === false ? "uploaded" : null, total: parts ? null : clip.chars });
        if (views.size > 40) views.delete(views.keys().next().value);
        if (!enabled) { keep(bvid, clip, url); hold(bvid); break; }
        if (!(await hand(bvid, v, clip, url, { queuedAt: v.queuedAt, lineMs: Math.round(slotStart - v.queuedAt), slotMs: Math.round(t1 - slotStart), readMs: Math.round(t2 - t1) }))) { if (stopped) return; break; }
      }
    } finally { busy = false; halted = false; }
  }

  // ---- finding covers ----
  const seenTimers = new WeakMap();
  const observer = new IntersectionObserver((entries) => {
    const batch = new Map();
    for (const e of entries) {
      const b = e.target.querySelector?.(`:scope > .${BADGE}`) ?? (e.target.classList?.contains(BADGE) ? e.target : null);
      if (!b) continue;
      clearTimeout(seenTimers.get(b));
      if (!e.isIntersecting) {
        b.dataset.seen = "0";
        const id = b.dataset.bvid, v = videos.get(id);
        if (v?.state === "queued" && !inView(v)) {
          const i = queue.indexOf(id);
          if (i >= 0) queue.splice(i, 1);
          idle(id);
        }
        continue;
      }
      // Look up the whole viewport locally now. Only a settled miss can use a network slot.
      consider(b.dataset.bvid, batch);
      // In view long enough to be more than a scroll past.
      seenTimers.set(b, setTimeout(() => { if (stopped || !b.isConnected) return; b.dataset.seen = "1"; consider(b.dataset.bvid); }, L.SETTLE_MS));
    }
    if (batch.size) peek(batch);
  }, { threshold: 0.6 });

  // Other installs share this DOM. A live badge answers the probe, a cloned or orphaned node cannot.
  const probe = "zhb-badge-live";
  const mine = (b) => videos.get(b.dataset.bvid)?.badges.has(b) === true;
  function attach(host, bvid, kind, detail = null) {
    // Adding a child before Vue adopts the server HTML can make Bilibili replace the whole player page.
    if (host.closest(NO_BADGES)) return;
    const b = doc.createElement("span");
    b.className = BADGE; b.dataset.bvid = bvid; b.dataset.kind = kind; b.dataset.seen = "0";
    b.setAttribute("role", "status");
    b.addEventListener(probe, ev => { if (!stopped && mine(b)) ev.preventDefault(); });
    // A click on 「有人申诉」 or 「认为误报？去申诉」 is cancelled for the page: never the cover's link, and so never a
    // reader's click on the video (clickVideo looks at defaultPrevented).
    const toAppeal = (ev) => {
      const link = ev.target.closest?.(`.${APPEAL}, .${OFFER}`);
      if (!link || (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ")) return false;
      ev.preventDefault(); ev.stopPropagation();
      if (link.classList.contains(APPEAL)) openAppeal?.(link.dataset.link);
      else { const url = videos.get(bvid)?.offer; if (typeof url === "string") openSubmit?.(url); }
      return true;
    };
    b.addEventListener("keydown", toAppeal);
    b.addEventListener("click", (ev) => {
      if (toAppeal(ev)) return;
      // Only a badge that offers something on a click takes it; otherwise the click is the cover's.
      const v = videos.get(bvid);
      // On a promoted card the cover's link is Bilibili's counter of clicks: a click on the badge is never passed on to it.
      if (kind === "cover" && promotedBvid(b.parentElement?.getAttribute("href"))) { ev.preventDefault(); ev.stopPropagation(); }
      if (stopped || !v || !["paused", "error"].includes(v.state)) return;
      ev.preventDefault(); ev.stopPropagation();
      if (v.state === "paused") resume();
      else { idle(bvid); b.dataset.seen = "1"; consider(bvid); }
    });
    let v = videos.get(bvid);
    if (!v) { v = { state: "idle", badges: new Set(), label: PROCESSING, tip: "" }; videos.set(bvid, v); }
    v.badges.add(b);
    const watched = kind === "cover" ? host : b;
    if (kind === "cover") { host.classList.add("zhb-host"); host.append(b); }
    else if (detail) {
      // The title's right edge belongs to the native expand arrow. A
      // sibling there also loses the appeal chip to overflow: hidden.
      b.dataset.placement = "detail";
      detail.append(b);
      // The player can resize independently of the window. Recheck on
      // entry too, as the view count may move the score without resizing it.
      const align = () => placeDetailOffer(b);
      const resize = new ResizeObserver(align);
      resize.observe(detail);
      resize.observe(b);
      detailObservers.set(b, resize);
      b.addEventListener("pointerenter", align);
      b.addEventListener("focusin", align);
    } else host.before(b); // watch-later / title-only layouts
    observer.unobserve(watched); observer.observe(watched); // observed again, so that where it is now is reported
    if (v.state === "idle") idle(bvid); else paint(v);
    if (paused() && v.state === "idle") showPause();
  }
  function detach(b) {
    detailObservers.get(b)?.disconnect();
    videos.get(b.dataset.bvid)?.badges.delete(b);
    clearTimeout(seenTimers.get(b));
    const host = b.dataset.kind === "cover" ? b.parentElement : null;
    if (host) { observer.unobserve(host); host.classList.remove("zhb-host"); } else observer.unobserve(b);
    b.remove();
  }

  function covers() {
    const found = new Map();
    for (const a of doc.querySelectorAll('a[href*="/video/BV"], a[href*="//cm.bilibili.com/"], a[href*="/list/"][href*="bvid=BV"]')) {
      if (a.closest(NO_BADGES)) continue;
      const href = a.getAttribute("href");
      const bvid = promotedBvid(href) ?? bilibiliVideo(a.href)?.bvid;
      if (!bvid) continue;
      // The space grid sometimes puts the link on the title beside a separate cover.
      // Player recommendations can use an empty link over a background image.
      const picture = a.matches(".bili-cover-card") || a.querySelector("img, picture, .bili-video-card__cover, .bili-cover-card");
      const host = a.closest(".video-page-card-small .pic-box") ?? (picture ? a
        : a.closest(".upload-video-card, .bili-video-card")?.querySelector(".bili-cover-card, .bili-video-card__image"));
      if (host && (host === a || !host.closest("a[href]"))) found.set(host, bvid);
    }
    return found;
  }

  function scan(removed) {
    if (stopped || !owner.active) return;
    const targets = covers();
    // Badges that are no longer right: left by an earlier copy of this script, or on a link that now leads elsewhere.
    for (const b of doc.querySelectorAll(`.${BADGE}`)) {
      if (!mine(b)) {
        if (b.dispatchEvent(new Event(probe, { cancelable: true }))) detach(b);
        continue;
      }
      if (b.closest(NO_BADGES)) { detach(b); continue; }
      if (b.dataset.kind === "cover" && targets.get(b.parentElement) !== b.dataset.bvid) detach(b);
    }
    for (const [host, bvid] of targets) {
      if (host.querySelector(`:scope > .${BADGE}`)) continue;
      // A preview can replace all children. Keep the original badge and dwell timer
      // only when this cover still points to the same video.
      const prior = removed?.get(host);
      if (prior?.dataset.bvid === bvid) host.append(prior);
      else attach(host, bvid, "cover");
    }
    // The video being watched, including watch-later and playlist URLs.
    const here = doc.location.hostname === "www.bilibili.com" && bilibiliVideo(doc.location.href)?.bvid;
    const title = here ? doc.querySelector("h1.video-title, .video-info-title h1, #viewbox_report h1") : null;
    const info = title?.closest("#viewbox_report, .video-info-container");
    const detail = info?.querySelector(".video-info-detail-list") ?? info?.querySelector(".video-info-detail");
    const old = doc.querySelector(`.${BADGE}[data-kind="title"]`);
    if (old && mine(old) && (old.dataset.bvid !== here || !title ||
        (detail ? old.parentElement !== detail : old.nextElementSibling !== title))) detach(old);
    if (title && !doc.querySelector(`.${BADGE}[data-kind="title"]`)) attach(title, here, "title", detail);
    // A cover that is in view and still unasked (the host was not reachable the first time).
    if (enabled && !paused()) for (const [bvid, v] of videos) if (v.state === "idle") consider(bvid);
    // Badges whose card left the page.
    for (const [bvid, v] of videos) {
      for (const b of v.badges) if (!b.isConnected) detach(b);
      if (!v.badges.size && !["reading", "scoring", "running"].includes(v.state)) { videos.delete(bvid); const i = queue.indexOf(bvid); if (i >= 0) queue.splice(i, 1); }
    }
  }

  let scanTimer = null;
  const soon = () => { scanTimer ??= setTimeout(() => { scanTimer = null; scan(); }, 400); };
  // Our own writes to the badges are not news.
  const ours = (n) => (n?.nodeType === 1 ? n.classList.contains(BADGE) : n?.parentElement?.classList.contains(BADGE) === true);
  const news = (m) => !ours(m.target) && (m.type === "attributes" || ![...m.addedNodes, ...m.removedNodes].every(ours));
  const mutations = new MutationObserver((list) => {
    let changedLink = false, removed;
    for (const m of list) {
      const host = m.target;
      if (m.attributeName === "href" && host.closest(".zhb-host, .upload-video-card")) {
        const badge = host.querySelector(`:scope > .${BADGE}`);
        if (!badge || bilibiliVideo(host.href)?.bvid !== badge.dataset.bvid) changedLink = true;
      }
      if (!m.removedNodes.length || !host.classList?.contains("zhb-host") || !host.isConnected) continue;
      for (const b of m.removedNodes) {
        if (b.nodeType === 1 && !b.isConnected && mine(b)) (removed ??= new Map()).set(host, b);
      }
    }
    // Repair before paint. Unrelated page changes still use the throttled scan.
    if (changedLink || removed) scan(removed);
    else if (list.some(news)) soon();
  });
  const owner = badgeOwner(doc, "bili", active => {
    if (active) {
      mutations.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["href", "data-server-rendered"] });
      scan();
    } else {
      mutations.disconnect();
      observer.disconnect();
      for (const v of videos.values()) for (const b of v.badges) detach(b);
      videos.clear();
      queue.length = 0;
    }
  });
  const interval = setInterval(scan, 3000); // the address can change without the page changing (the next part of a video)
  // A tab in the background reads nothing: what was queued goes back, and is looked at again when the tab returns.
  const onVisibility = () => { if (!visible()) backToIdle(queue.splice(0)); else { scan(); pump(); } };
  doc.addEventListener("click", clickVideo, true);
  doc.addEventListener("visibilitychange", onVisibility);
  owner.start();
  open();

  return {
    reconnect: () => { open().then(() => { for (const [bvid, v] of videos) if (v.state === "hold") { idle(bvid); consider(bvid); } }); },
    stop() {
      stopped = true; enabled = false; kept.clear(); views.clear(); posts.set(false);
      mutations.disconnect(); observer.disconnect(); clearInterval(interval); clearTimeout(scanTimer); clearTimeout(gateTimer);
      doc.removeEventListener("click", clickVideo, true);
      doc.removeEventListener("visibilitychange", onVisibility);
      for (const [, done] of waiting) done({ type: "hold" });
      for (const [, done] of slots) done({});
      waiting.clear(); slots.clear();
      owner.stop();
      const p = port; port = null; try { p?.disconnect(); } catch { /* gone */ }
    },
    get state() { return { readCount, queued: queue.length, paused: paused(), pauseWhy: needLogin ? "login" : pageCap ? "page" : gated() ? gate.kind : null, needLogin, videos: videos.size, busy }; },
  };
}
