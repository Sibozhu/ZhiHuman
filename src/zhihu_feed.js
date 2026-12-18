import { attention, readingOrder } from "./reading_priority.js";
import { postLog, zhihuPost } from "./post_read.js";
import { attachOffer, badgeOwner, paintLabel, previewLabel, PROCESSING } from "./badges.js";
// Score Zhihu cards as they come into view. Question pages show a badge below each answer's author row.
// The model runs elsewhere (the extension's background page, or the hosted detector frame) and is reached
// through a port. Clicking a scored badge highlights that card's flagged sentences; clicking an idle one
// opens the panel that says what is missing.
import { countTextChars, MIN_TEXT_CHARS, SHORT_TEXT_LABEL, shortTextMessage } from "./text_length.js";
import { ANSWER_CARDS, FEED_CARDS, cardIdentity, cardMeta, questionRoute } from "./zhihu_cards.js";
import { rangeAt, strip, textIndex } from "./text_ranges.js";

const MAX_CHARS = 2400; // only the beginning of long texts is scored, to keep browsing fast
const DETAIL_MAX = 12000; // a card the reader clicked is scored further, for its sentence highlights
const BLOCKS = new Set(["P", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "DIV", "UL", "OL", "FIGCAPTION", "TR", "HR", "SECTION"]);
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "FIGURE", "IMG", "VIDEO", "SVG", "CODE", "PRE", "TABLE"]);

// Paragraphs of an HTML fragment, parsed inertly (nothing is loaded or executed).
function paragraphsOf(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out = []; let cur = "";
  const flush = () => { const t = cur.replace(/\s+/g, " ").trim(); if (t) out.push(t); cur = ""; };
  (function walk(node) {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) cur += c.nodeValue;
      else if (c.nodeType === 1) {
        if (SKIP.has(c.tagName.toUpperCase()) || c.classList.contains("LinkCard") || c.classList.contains("video-box")) continue;
        if (c.tagName === "BR") { flush(); continue; }
        const block = BLOCKS.has(c.tagName);
        if (block) flush();
        walk(c);
        if (block) flush();
      }
    }
  })(doc.body);
  flush();
  return out;
}

function clip(paragraphs, max) {
  const out = []; let n = 0, total = 0;
  for (const p of paragraphs) {
    total += p.length;
    if (n >= max) continue;
    const take = p.length <= max - n + 200 ? p : p.slice(0, max - n);
    out.push(take); n += take.length;
  }
  // `chars`: the length of the whole text as texts are counted elsewhere, when only its beginning is taken.
  return { paragraphs: out, used: n, total, chars: total > n ? countTextChars(paragraphs.join("\n")) : null };
}

const isExpanded = (card) => !card.querySelector(".RichContent.is-collapsed, .ContentItem-more");

// Ask the page helper for the full content, with the rendered answer or excerpt as a fallback.
function readCard(card, max = MAX_CHARS) {
  if (card.matches(".Post-Main, .Post-content")) {
    const body = card.querySelector(".Post-RichText");
    if (!body?.textContent.trim()) return null;
    return { ...clip(paragraphsOf(body.innerHTML), max), scope: "full", via: "dom" };
  }
  let found = null;
  const on = (ev) => { try { found = JSON.parse(ev.detail); } catch { found = null; } };
  card.addEventListener("zhai:got", on, { once: true });
  card.dispatchEvent(new CustomEvent("zhai:get", { bubbles: true }));
  card.removeEventListener("zhai:got", on);
  // `post`: what the page's own data says about the post besides its text (counts, names), when it has any.
  const post = found?.post && typeof found.post === "object" ? found.post : null;
  if (found?.html) {
    return { ...clip(paragraphsOf(found.html), max), scope: found.truncated ? "preview" : "full", via: found.via, post };
  }
  const rich = card.querySelector(".RichContent-inner .RichText") ?? card.querySelector('.RichContent-inner, [itemprop="text"], .RichText.ztext');
  if (!rich?.hasChildNodes()) return null;
  const expanded = isExpanded(card);
  const text = expanded ? rich.innerText : rich.innerText.replace(/阅读全文\s*$/, "").replace(/^[^:：\n]{1,20}[:：]\s*/, "");
  return { ...clip(text.split(/\n+/).map((t) => t.trim()).filter(Boolean), max), scope: expanded ? "full" : "excerpt", via: "dom", post };
}

// How much of the post a text is, as post records and one-click appeals say it: only the folded excerpt, its first
// part (paid content shown as a preview, or a long text of which only the beginning is taken), or all of it.
const scopeOf = (t) => (t.scope === "excerpt" ? "excerpt" : t.scope === "preview" || t.total > t.used ? "head" : "full");
// The page part of a post record for a card that has just been scored (src/post_read.js). `st.scope` says how
// much of the post the site gave; the record also says when only the beginning of that was scored.
function pageOf(key, card, st) {
  const [type, id] = key.split(":");
  const own = card.matches(".Post-Main, .Post-content")
    || (questionRoute(location.pathname) === "answer" && location.pathname.replace(/\/$/, "").endsWith(`/answer/${id}`));
  const cut = st.scope === "preview", head = cut || st.total > st.used;
  return zhihuPost(card, { type, id, where: own ? "page" : "list", scope: st.scope === "excerpt" ? "excerpt" : head ? "head" : "full",
    total: head && !cut ? st.chars : null, truncated: cut, facts: st.post });
}

const fallbackKeys = new WeakMap();
function keyOf(card) {
  const item = cardIdentity(card);
  if (item) return `${item.type}:${item.id}`;
  if (!questionRoute(location.pathname)) return null;
  if (!fallbackKeys.has(card)) fallbackKeys.set(card, `answer:${crypto.randomUUID()}`);
  return fallbackKeys.get(card);
}

// ---- badge ----
const BADGE = "zhai-badge";
const APPEAL = "zhai-appeal";
const OFFER = "zhai-offer";
const ANSWER_BADGE_ROW = "zhai-answer-badge-row";

function badgeHost(card) {
  if (card.matches(".Post-Main, .Post-content")) return card.querySelector(".Post-Title");
  if ((questionRoute(location.pathname) && card.matches(ANSWER_CARDS)) || !card.querySelector(".ContentItem-title")) {
    let row = card.querySelector(`:scope > .${ANSWER_BADGE_ROW}`);
    if (!row) {
      row = document.createElement("div");
      row.className = ANSWER_BADGE_ROW;
    }
    // Keep the badge outside the native author controls, including positioned follow buttons.
    const author = card.querySelector(":scope > .ContentItem-meta, :scope > .AuthorInfo, :scope > .AnswerItem-authorInfo");
    const before = author ? author.nextElementSibling : card.querySelector(':scope > .RichContent, :scope > .RichContent-inner, :scope > [itemprop="text"]') ?? card.firstElementChild;
    if (before !== row && (row.parentElement !== card || row.nextElementSibling !== before)) card.insertBefore(row, before);
    return row;
  }
  return card.querySelector(".ContentItem-title");
}

function pageCards() {
  if (questionRoute(location.pathname)) return document.querySelectorAll(ANSWER_CARDS);
  if (location.hostname === "zhuanlan.zhihu.com") {
    const post = document.querySelector(".Post-RichText")?.closest(".Post-Main, .Post-content");
    const host = post?.querySelector(".Post-Title") ? post : post?.closest(".Post-Main");
    return host?.querySelector(".Post-Title") ? [host] : [];
  }
  return [...document.querySelectorAll(FEED_CARDS)].filter(card =>
    !card.parentElement.closest(FEED_CARDS) && card.querySelector('.ContentItem-title, .RichContent-inner, [itemprop="text"], .RichText.ztext'));
}

function badgeOf(card) {
  const host = badgeHost(card);
  if (!host) return null;
  let b = card.querySelector(`.${BADGE}`);
  if (!b) {
    b = document.createElement("span"); b.className = BADGE; b.setAttribute("role", "button"); b.tabIndex = 0;
    const bar = document.createElement("span"); bar.className = "zhai-bar";
    const weak = document.createElement("i"); weak.className = "zhai-weak";
    const strong = document.createElement("i"); strong.className = "zhai-strong";
    bar.append(weak, strong);
    const num = document.createElement("span"); num.className = "zhai-num";
    b.append(bar, num);
  }
  if (b.parentElement !== host) {
    const previous = b.parentElement;
    if (host.matches(".Post-Title")) host.append(b); else host.prepend(b);
    if (previous?.classList.contains(ANSWER_BADGE_ROW)) previous.remove();
  }
  return b;
}

const SCOPE_NOTE = { full: "检测范围:全文", preview: "检测范围:试读部分(付费内容未展开)", excerpt: "检测范围:只有折叠时显示的摘要,没能读到全文" };
const HIGHLIGHTS_OFF = "请在侧栏打开「在网页中高亮」。";
function paint(card, st) {
  const b = badgeOf(card);
  if (!b) return;
  const num = b.querySelector(".zhai-num"), weak = b.querySelector(".zhai-weak"), strong = b.querySelector(".zhai-strong");
  b.dataset.state = st.state; b.dataset.level = st.level ?? ""; b.dataset.scope = st.scope ?? "";
  const pressed = highlightsVisible && !!st.hl;
  b.dataset.hl = pressed ? "on" : ""; b.setAttribute("aria-pressed", String(pressed));
  // How many of the flagged sentences are highlighted in the page right now (fewer while the card is collapsed).
  const shown = pressed && st.flagged ? `${marks.get(card.dataset.zhaiKey)?.ranges.length ?? 0}/${st.flagged.length}` : "";
  b.dataset.hlShown = shown;
  let pctWeak = 0, pctStrong = 0, label = "", tip = "";
  if (st.partial && (st.state === "running" || st.state === "incomplete")) {
    label = previewLabel(st.partial.pct, st.state === "incomplete", st.scope === "excerpt");
    tip = st.state === "running" ? "仅根据开头片段估算，正在检测其余文字。"
      : st.held ? "检测已暂停，仅检测了开头片段。恢复检测后会继续检测其余文字。" : "后续检测中断，仅检测了开头片段。\n点击:继续检测其余文字。";
  } else if (st.state === "running" && st.pending && st.result) {
    label = previewLabel(st.result.pct, false, st.scope === "excerpt");
    tip = `原范围约 ${st.used} 字，正在更新句子高亮。`;
  } else if (st.state === "done") {
    const r = st.result;
    pctStrong = (100 * r.strongChars) / Math.max(1, r.chars); pctWeak = (100 * (r.weakChars + r.strongChars)) / Math.max(1, r.chars);
    label = `${st.scope === "excerpt" ? "摘要 " : ""}${r.pct}% AI`;
    tip = `${r.sents} 句中 ${r.flagged} 句有 AI 信号(强信号 ${r.strong} 句),占已检测文字的 ${r.pct}%。\n整体分类分数 ${r.pAi.toFixed(2)}(阈值 ${r.aiThr.toFixed(2)},${r.pAi >= r.aiThr ? "判为 AI" : "判为人类"})。\n`
      + `${SCOPE_NOTE[st.scope]}${st.total > st.used ? `,只看了前 ${st.used} 字(共 ${st.total} 字)` : `,${st.used} 字`}。\n有 AI 信号不等于确定是 AI 写的。`
      + (shown ? `\n已在页面里高亮 ${shown.replace("/", " / ")} 句。` : "")
      + (!highlightsVisible ? `\n${HIGHLIGHTS_OFF}` : pressed ? "\n点击:取消这一条的句子高亮。" : "\n展开全文时会高亮有 AI 信号的句子,也可以点这里。");
  } else if (st.state === "queued") { label = PROCESSING; tip = "等待检测"; }
  else if (st.state === "running") { label = PROCESSING; tip = "正在检测"; }
  else if (st.state === "idle" && port && enabled && st.paragraphs) { label = PROCESSING; tip = "等待检测，优先处理正在看的回答"; b.dataset.state = "queued"; }
  else if (st.state === "idle") {
    // Nothing can be scored right now: say why, and let a click open the panel where it is fixed.
    label = reason === "model" ? "下载模型" : "未检测";
    tip = (idleTip ?? (port ? "检测暂时不可用" : "还没有连接到检测模型")) + (hooks.openPanel ? "\n点击:打开人乎的面板。" : "");
  }
  else if (st.state === "skip") { label = st.label; tip = st.tip; }
  else if (st.state === "error") { label = "出错"; tip = `${st.tip ?? "检测失败"}\n点击:重新检测。`; }
  b.dataset.processing = label === PROCESSING ? "true" : "false";
  weak.style.width = `${pctWeak}%`; strong.style.width = `${pctStrong}%`;
  paintLabel(num, label);
  // The appeal entry, one chip shown on hover or focus (src/badges.js attachOffer, the one function every platform
  // uses): 「有人申诉」 for a post on the appeals list, opened by the extension (hooks.openAppeal), never by the page;
  // otherwise 「申诉」, the one-click appeal beside a finished score only (not a first part, not while sentences are
  // being scored), when the host offered it (the list's switch is on, the build is one the board takes) and the
  // extension can open it. A column title's badge follows the title, so its chip opens to the right; every other
  // 知乎 badge is right-aligned and opens to the left.
  attachOffer(b, { prefix: "zhai", appeal: st.appeal && hooks.openAppeal && (st.result || st.partial) ? st.appeal : null,
    offer: !!(st.offer && hooks.openSubmit && st.state === "done" && st.result && !st.pending),
    side: b.parentElement?.matches(".Post-Title") ? "end" : "start" });
  b.title = tip; b.setAttribute("aria-label", label === PROCESSING ? tip : `AI 检测:${label}。${tip}`);
}

// ---- scheduling ----
const states = new Map();  // key -> state; survives the page re-rendering a card
const cards = new Map();   // key -> Set of card elements currently showing that item
const waiting = [];        // keys whose text has not been sent yet
let port = null, enabled = true, idleTip = null, reason = null, hooks = {};
let highlightsVisible = true, owner;

function setState(key, st) {
  states.set(key, st);
  for (const el of cards.get(key) ?? []) if (el.isConnected) paint(el, st);
  reportSoon();
}

// Counts for the side panel: how many cards were read in full, and how far scoring has got.
let reportTimer = null;
function report() {
  reportTimer = null;
  if (!port || !owner.active) return;
  const page = pageCards();
  const n = { cards: page.length, read: 0, full: 0, excerpt: 0, done: 0, skip: 0, wait: 0, error: 0, via: {} };
  for (const key of new Set(Array.from(page, (card) => card.dataset.zhaiKey))) {
    const st = states.get(key);
    if (!st) continue;
    n.read++; if (st.scope === "excerpt") n.excerpt++; else n.full++;
    if (st.state === "done") n.done++; else if (st.state === "skip") n.skip++; else if (st.state === "error" || (st.state === "incomplete" && !st.held)) n.error++; else n.wait++;
    if (st.via) n.via[st.via] = (n.via[st.via] ?? 0) + 1;
  }
  // On a question page, each answer's finished result, in page order, for the side panel's list: who wrote it (the
  // name the page shows), its score, and its appeal entries as the badge has them. They stay in the extension.
  if (questionRoute(location.pathname)) n.answers = answerEntries(page);
  try { port.postMessage({ type: "stats", stats: n }); } catch { /* panel gone */ }
}
const ANSWERS_MAX = 60;
function answerEntries(page) {
  const out = [], seen = new Set();
  for (const card of page) {
    const key = card.dataset.zhaiKey, st = states.get(key);
    if (!key || seen.has(key) || st?.state !== "done" || !st.result) continue;
    seen.add(key);
    const name = (card.querySelector('[itemprop="author"] meta[itemprop="name"]')?.content
      ?? card.querySelector(".AuthorInfo-name, .AuthorInfo .UserLink-link, .AuthorInfo strong")?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    out.push({ key, name, pct: st.result.pct, level: st.result.level, scope: st.scope ?? null,
      appeal: st.appeal && hooks.openAppeal ? st.appeal : null,
      offer: typeof st.offer === "string" && hooks.openSubmit && !st.pending ? st.offer : null });
    if (out.length >= ANSWERS_MAX) break;
  }
  return out;
}
function reportSoon() { if (reportTimer == null) reportTimer = setTimeout(report, 400); }

const posts = postLog(m => port?.postMessage(m));
function connect(openPort) {
  if (port) return;
  let p;
  try { p = openPort(); } catch { return; }
  if (!p) return;
  port = p;
  p.onMessage.addListener((m) => {
    if (port !== p) return;
    if (m.type === "hello" || m.type === "enabled") {
      enabled = m.enabled !== false; idleTip = m.tip ?? null; reason = m.reason ?? null;
      posts.set(enabled && m.posts);
      owner.ready(enabled);
      setHighlightsVisible(m.highlights !== false);
      if (enabled) pump(); else idleAll();
      repaintIdle();
      reportSoon();
    }
    else if (m.type === "hold") {
      const st = states.get(m.key);
      if (st && (st.state === "queued" || st.state === "running")) interrupted(m.key, st, true);
    }
    else if (m.type === "detail") {
      // The sentences the reader asked for, scored over more of the text than the badge first covered.
      const st = states.get(m.key); if (!st) return;
      setState(m.key, { ...st, ...(st.pending ?? {}), pending: null, state: "done", level: m.result.level, result: m.result, flagged: m.flagged });
      if (st.hl) showMarks(m.key);
      pump();
    }
    else if (m.type === "running") { const st = states.get(m.key); if (st) setState(m.key, { ...st, state: "running", sentAt: Date.now() }); }
    else if (m.type === "appeal") {
      // The host found this post on the appeals list, after its score: the badge's chip becomes 「有人申诉」, nothing else.
      const st = states.get(m.key);
      if (st && typeof m.link === "string") setState(m.key, { ...st, appeal: m.link });
    }
    else if (m.type === "appeal-offer") {
      // The one-click appeal for this card's finished score, or null to take it away. Kept here, not in the page.
      const st = states.get(m.key);
      if (st && (typeof m.url === "string" || m.url === null) && st.offer !== m.url) setState(m.key, { ...st, offer: m.url });
    }
    else if (m.type === "partial-final") {
      const st = states.get(m.key);
      if (st?.partial) setState(m.key, { ...st, state: "incomplete" });
      pump();
    }
    else if (m.type === "result") {
      const st = states.get(m.key);
      if (st && m.partial) {
        setState(m.key, { ...st, state: "running", partial: m.result, resent: false, sentAt: Date.now() });
      } else if (st) {
        setState(m.key, { ...st, partial: null, state: "done", level: m.result.level, result: m.result });
        // A whole result that was computed just now (not one the host had already): the page part of its record.
        if (posts.active && !m.cached) {
          const node = [...(cards.get(m.key) ?? [])].find(c => c.isConnected);
          if (node) posts.result(m.key, () => pageOf(m.key, node, st), isExpanded(node) ? null : "folded");
        }
        // Expansion may have happened while an excerpt was still in flight.
        const opened = st.scope === "excerpt" && [...(cards.get(m.key) ?? [])].find(card => card.isConnected && isExpanded(card));
        if (opened) {
          states.delete(m.key);
          prepare(opened);
          if (st.want) onExpanded(opened);
        } else highlightExpanded(m.key, states.get(m.key));
      }
      pump();
    }
    else if (m.type === "skip") { const st = states.get(m.key); if (st) setState(m.key, { ...st, state: "skip", label: m.label, tip: m.tip }); pump(); }
    else if (m.type === "error") {
      const st = states.get(m.key);
      if (st?.pending || st?.partial) interrupted(m.key, st);
      else if (st) { dropMarks(m.key); setState(m.key, { ...st, state: "error", tip: m.message, hl: null, pending: null }); }
      pump();
    }
  });
  p.onDisconnect.addListener(() => { if (port === p) { port = null; owner.ready(false); idleTip = null; reason = null; idleAll(); repaintIdle(); } });
}

// Reflect model availability without changing the processing label.
function repaintIdle() {
  if (!owner.active) return;
  for (const [key, st] of states) if (st.state === "idle") setState(key, st);
  for (const card of pageCards()) if (!states.has(card.dataset.zhaiKey) && card.querySelector(`.${BADGE}`)) paint(card, { state: "idle" });
}
// Do not discard the existing score when an optional detail request is interrupted.
// `held`: detection was switched off or its host went away, so a card that has only its first result waits
// and is asked for again when detection is back. Otherwise the rest failed, and the first result stands.
function interrupted(key, st, held = false) {
  dropMarks(key);
  if (st.pending && st.result) {
    setState(key, { ...st, state: "done", hl: null, pending: null });
  } else if (st.partial) {
    setState(key, { ...st, state: "incomplete", held, resent: false });
    if (held && !waiting.includes(key)) waiting.push(key);
  } else {
    setState(key, { ...st, state: "idle", hl: null, pending: null });
    if (!waiting.includes(key)) waiting.push(key);
  }
}
// A lost reply from the model host must not block the two slots forever.
const ANSWER_MS = 120000;
const retryTimer = setInterval(() => {
  let freed = false; const now = Date.now();
  for (const [key, st] of states) if ((st.state === "queued" || st.state === "running") && now - (st.sentAt ?? now) > ANSWER_MS) {
    interrupted(key, st); freed = true;
  }
  if (freed || waiting.length) pump();
}, 5000);

// Preserve completed work when the host disconnects or detection is disabled.
function idleAll() {
  for (const [key, st] of states) if (st.state === "queued" || st.state === "running") { interrupted(key, st, true); }
}

// Keep at most two first results outstanding and bound the backlog of previews.
const MAX_OUT = 2;
const chooseAnswer = readingOrder();
function nextAnswer() {
  const visible = [], now = performance.now();
  let near = -1, distance = Infinity;
  for (let i = 0; i < waiting.length; i++) {
    const key = waiting[i], st = states.get(key);
    let top = Infinity, rank = 0;
    for (const el of cards.get(key) ?? []) {
      if (!el.isConnected) continue;
      const r = el.getBoundingClientRect();
      if (!r.height || !r.width || r.bottom < -600 || r.top > innerHeight + 1200) continue;
      if (r.bottom > 0 && r.top < innerHeight) {
        top = Math.min(top, Math.max(0, r.top));
        rank = Math.max(rank, attention(el));
      } else {
        const d = r.bottom <= 0 ? -r.bottom : r.top - innerHeight;
        if (d < distance) { near = i; distance = d; }
      }
    }
    if (st && top !== Infinity) {
      st.visibleSince ??= now;
      visible.push({ value: i, top, rank, since: st.visibleSince });
    } else if (st) st.visibleSince = null;
  }
  visible.sort((a,b) => a.top - b.top);
  return chooseAnswer(visible, now) ?? (near >= 0 ? { value: near } : null);
}
function pump() {
  if (!owner.active) return;
  if (!port) { if (waiting.length) tryConnect(); return; }
  if (!enabled || document.hidden) return;
  let out = 0, previews = 0;
  for (const st of states.values()) {
    if (st.state === "running" && st.partial && !st.resent) previews++;
    else if (st.state === "queued" || st.state === "running") out++;
  }
  if (previews >= 4) return;
  while (out < MAX_OUT && waiting.length) {
    const pick = nextAnswer();
    if (!pick) break;
    const key = waiting.splice(pick.value, 1)[0], st = states.get(key);
    // A held first result is sent as it was the first time: the host takes it up where it stopped, or starts
    // over if it no longer has it. Until the host answers, it takes one of the two slots like a new text.
    const held = st?.state === "incomplete" && st.held;
    if (!st || (st.state !== "idle" && !held)) continue;
    pick.commit?.();
    setState(key, held ? { ...st, state: "running", held: false, resent: true, sentAt: Date.now() } : { ...st, state: "queued", sentAt: Date.now() });
    try { port.postMessage({ type: "score", key, paragraphs: st.paragraphs, meta: st.meta, sc: scopeOf(st) }); out++; } catch { setState(key, held ? st : { ...st, partial: null, state: "idle" }); waiting.push(key); return; }
  }
}

function prepare(card) {
  const key = card.dataset.zhaiKey;
  if (!owner.active || !card.isConnected || !key || states.has(key)) return;
  const t = readCard(card);
  if (!t) return; // The answer body may still be loading.
  const base = { scope: t.scope, via: t.via, used: t.used, total: t.total, chars: t.chars, post: t.post, paragraphs: t.paragraphs, meta: cardMeta(card) };
  const chars = countTextChars(t.paragraphs.join("\n"));
  if (chars < MIN_TEXT_CHARS) {
    const scopeNote = t.scope === "excerpt" ? "当前只读到摘要，展开全文后会重新检查。" : t.scope === "preview" ? "当前只读到试读部分。" : "";
    setState(key, { ...base, state: "skip", label: SHORT_TEXT_LABEL, tip: shortTextMessage(chars) + scopeNote });
    return;
  }
  setState(key, { ...base, state: "idle" });
  waiting.push(key); queueMicrotask(pump);
}

// Read a card's text only when it comes near the viewport.
const near = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { near.unobserve(e.target); prepare(e.target); }
}, { rootMargin: "600px 0px 1200px 0px" });

const wasCollapsed = new Map(); // item key -> whether its card was collapsed at the last scan (the page may swap the element)
// "The reader expanded it" is said only of the reader's own hand: a real click or key press inside the card, shortly
// before the card turned from collapsed to full, on the page as it was then. A script that expands every card, or
// the site showing the same answer in full somewhere else, is not the reader.
const touched = new Map(); // item key -> { at, url } of the last real click or key press inside its card
const TOUCH_MS = 5000;
function touch(e) {
  const key = e.isTrusted && e.target instanceof Element ? e.target.closest("[data-zhai-key]")?.dataset.zhaiKey : null;
  if (!key) return;
  touched.delete(key); touched.set(key, { at: Date.now(), url: location.href });
  if (touched.size > 64) touched.delete(touched.keys().next().value);
}
function byReader(key) {
  const t = touched.get(key);
  return !!t && Date.now() - t.at < TOUCH_MS && t.url === location.href;
}
function adopt(card) {
  const key = keyOf(card);
  if (!key) return;
  const host = badgeHost(card);
  if (!host) return;
  // Membership is checked in the map itself, not by the attribute: the page can detach a card while it
  // re-renders (expanding does) and put the same element back, attribute and all, after a scan dropped it.
  let changed = card.dataset.zhaiKey !== key;
  if (changed) { cards.get(card.dataset.zhaiKey)?.delete(card); card.dataset.zhaiKey = key; }
  if (!cards.has(key)) cards.set(key, new Set());
  if (!cards.get(key).has(card)) { cards.get(key).add(card); changed = true; }
  // Collapsed last time and expanded now: the reader opened it.
  const expanded = isExpanded(card), opened = wasCollapsed.get(key) === true && expanded;
  if (opened && byReader(key)) posts.event(`zhihu:${key}`, "expanded");
  wasCollapsed.set(key, !expanded);
  const st = states.get(key);
  // An excerpt-only result is redone once the card has been expanded and the full text is in the page.
  if (st?.scope === "excerpt" && st.state !== "queued" && st.state !== "running" && isExpanded(card)) {
    dropMarks(key); states.delete(key); prepare(card); if (opened) onExpanded(card); return;
  }
  if (changed || !host.querySelector(`:scope > .${BADGE}`)) paint(card, st ?? { state: "idle" });
  if (opened) onExpanded(card);
  if (!st) near.observe(card);
}

let scanTimer = null;
function scan() {
  scanTimer = null;
  if (!owner.active) return;
  for (const card of pageCards()) adopt(card);
  for (const [key, set] of cards) {
    for (const el of set) if (!el.isConnected) { near.unobserve(el); set.delete(el); }
    if (!set.size) {
      cards.delete(key);
      // A card that left the page is forgotten: the same answer shown again, in full, was not opened by anybody.
      // Only while the reader's hand was just on it is it remembered, because expanding re-renders the card and
      // can take it out of the page for a moment.
      if (!byReader(key)) wasCollapsed.delete(key);
      const st = states.get(key);
      if (st && (st.state === "queued" || st.state === "running") && !st.pending) {
        try { port?.postMessage({ type: "score-withdraw", key }); } catch { /* port closed */ }
        states.delete(key);
      }
      const i = waiting.indexOf(key);
      if (i >= 0) { waiting.splice(i, 1); states.delete(key); }
    }
  }
  if (states.size > 256) for (const [key, st] of states) {
    if (!cards.has(key) && !["queued", "running"].includes(st.state)) {
      dropMarks(key); states.delete(key); wasCollapsed.delete(key);
    }
    if (states.size <= 192) break;
  }
  // The page re-renders cards and the reader expands them: keep requested highlights on the current text.
  for (const [key, st] of states) if (st.hl && st.flagged && st.state === "done") applyMarks(key);
  reportSoon();
}
// ---- sentence highlights for one card (CSS Custom Highlight API: the page's DOM is not modified) ----
const HL = { weak: "zhai-card-weak", strong: "zhai-card-strong" };
const marks = new Map(); // key -> { ranges, nodes, text }: what is highlighted for that card now, and in which text
function registry(level) {
  const name = HL[level] ?? HL.weak;
  let hl = CSS.highlights.get(name);
  if (!hl) { hl = new Highlight(); hl.priority = level === "strong" ? 2 : 1; CSS.highlights.set(name, hl); }
  return hl;
}
function dropMarks(key) {
  const m = marks.get(key); if (!m) return;
  for (const r of m.ranges) for (const name of Object.values(HL)) globalThis.CSS?.highlights?.get(name)?.delete(r);
  marks.delete(key);
}
function setHighlightsVisible(visible) {
  if (highlightsVisible === visible) return;
  highlightsVisible = visible;
  if (!visible) for (const key of marks.keys()) dropMarks(key);
  for (const [key, st] of states) {
    if (st.state !== "done") continue;
    if (visible && st.hl) applyMarks(key);
    setState(key, st);
    highlightExpanded(key, st);
  }
}

// Find the flagged sentences in whatever text the card shows now, in reading order. Returns how many were
// found. A collapsed card shows only an excerpt, so few or none are found until the reader expands it; the
// search is repeated whenever the card's text changes. It does not rely on recognising the expanded state.
function applyMarks(key) {
  const st = states.get(key), before = marks.get(key);
  if (!highlightsVisible || !st?.hl || !st.flagged || !globalThis.CSS?.highlights || typeof Highlight !== "function") return 0;
  const roots = [...(cards.get(key) ?? [])].filter((card) => card.isConnected).map((card) => card.querySelector(".Post-RichText, .RichContent") ?? card);
  const indexes = roots.map((root) => textIndex(root)), nodes = indexes.flatMap((i) => i.nodes), text = indexes.map((i) => i.text).join("\n");
  // Nothing to redo while the same text nodes are still in place. Comparing the text alone is not enough:
  // React mounts the expanded body more than once, with the same text in new nodes, and a live Range whose
  // nodes were removed collapses onto their (still connected) parent and paints nothing.
  if (before && before.text === text && before.nodes.length === nodes.length && before.nodes.every((n, i) => n === nodes[i])) return before.ranges.length;
  dropMarks(key);
  const ranges = [];
  for (const index of indexes) {
    let from = 0;
    for (const f of st.flagged) {
      const needle = strip(f.text);
      if (needle.length < 2) continue;
      let at = index.text.indexOf(needle, from);
      if (at < 0) at = index.text.indexOf(needle);
      if (at < 0) continue;
      from = at + needle.length;
      try { const r = rangeAt(index, at, needle.length); registry(f.level).add(r); ranges.push(r); } catch { /* the text changed under us */ }
    }
  }
  marks.set(key, { ranges, nodes, text });
  if ((before?.ranges.length ?? 0) !== ranges.length) setState(key, st); // the badge's tooltip carries the count
  return ranges.length;
}

// A short note next to the badge, for a click that has no visible effect yet.
function hint(key, text) {
  for (const card of cards.get(key) ?? []) {
    const b = card.querySelector(`.${BADGE}`); if (!b) continue;
    b.dataset.hint = text; clearTimeout(b._zhaiHint);
    b._zhaiHint = setTimeout(() => { delete b.dataset.hint; }, 3200);
  }
}
function showMarks(key) {
  const st = states.get(key); if (!highlightsVisible || !st?.hl) return;
  if (!globalThis.CSS?.highlights) { setState(key, { ...st, hl: null }); hint(key, "这个浏览器不支持句子高亮"); return; }
  if (!st.flagged.length) { setState(key, { ...st, hl: null }); hint(key, "这一条没有被标记的句子"); return; }
  const n = applyMarks(key);
  if (n >= st.flagged.length) return;
  const collapsed = [...(cards.get(key) ?? [])].some((card) => card.isConnected && !isExpanded(card));
  if (collapsed) hint(key, "展开全文后会显示全部句子高亮");
  else if (n === 0) hint(key, "没能在页面里找到被标记的句子");
}

// Ask for a card's flagged sentences and show them. The badge covered the start of the text; if there is more,
// it is scored further first.
function requestMarks(card) {
  const key = card.dataset.zhaiKey, st = states.get(key);
  if (!highlightsVisible || !st || st.state !== "done" || !port || !enabled) return;
  const full = readCard(card, DETAIL_MAX);
  if (st.flagged && (!full || full.used <= st.used)) { setState(key, { ...st, hl: true, want: false }); showMarks(key); return; }
  if (!full) return;
  setState(key, { ...st, hl: true, want: false, state: "running", sentAt: Date.now(), pending: { scope: full.scope, via: full.via, used: full.used, total: full.total } });
  try { port.postMessage({ type: "detail", key, paragraphs: full.paragraphs, meta: st.meta, sc: scopeOf(full) }); } catch { setState(key, { ...st, hl: null }); }
}

function highlightExpanded(key, st) {
  if (!highlightsVisible || !st.want || !st.result.flagged) return;
  const card = [...(cards.get(key) ?? [])].find((c) => c.isConnected && isExpanded(c));
  if (card) requestMarks(card);
}

// The reader expanded a card (阅读全文): show its flagged sentences without a click on the badge. Not when the
// badge found none, and not after the reader switched this card's highlights off by hand.
function onExpanded(card) {
  const key = card.dataset.zhaiKey, st = states.get(key);
  if (!highlightsVisible || !st || st.hl || st.off) return;
  if (st.state === "done") { if (st.result.flagged > 0) requestMarks(card); }
  // Not scored yet: do it when the result arrives.
  else if (st.state === "idle" || st.state === "queued" || st.state === "running") setState(key, { ...st, want: true });
}

function onBadge(card) {
  const key = card.dataset.zhaiKey, st = states.get(key);
  if (!port || !enabled) {
    // Resolves to false where the panel cannot be opened from a page (Firefox): say where to click instead.
    Promise.resolve(hooks.openPanel?.()).then((opened) => { if (opened === false) hint(key, "请点浏览器工具栏里的「人乎」图标"); }, () => {});
    return;
  }
  if (!st) return;
  // A card that failed is asked for once more when the reader clicks its badge, and only then.
  if (st.state === "error" || (st.state === "incomplete" && !st.held)) {
    setState(key, st.state === "error" ? { ...st, state: "idle", tip: null } : { ...st, held: true });
    if (!waiting.includes(key)) waiting.push(key);
    pump();
    return;
  }
  if (!highlightsVisible && st.state === "done") { hint(key, HIGHLIGHTS_OFF); return; }
  if (st.hl) { dropMarks(key); setState(key, { ...st, hl: null, off: true }); return; }
  if (st.state === "queued" || st.state === "running" || st.state === "idle") { hint(key, "检测完成后再点,可以高亮句子"); return; }
  if (st.state !== "done") return;
  setState(key, { ...st, off: false });
  requestMarks(card);
}
function badgeEvent(e) {
  if (!owner.active) return;
  const appeal = e.target instanceof Element ? e.target.closest(`.${BADGE} > .${APPEAL}, .${BADGE} > .${OFFER}`) : null;
  if (appeal) {
    if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
    // Not the badge's click, not the title link around it, and not the reader's hand on the card (touch).
    e.preventDefault(); e.stopPropagation();
    if (appeal.classList.contains(APPEAL)) { hooks.openAppeal?.(appeal.dataset.link); return; }
    const url = states.get(appeal.closest("[data-zhai-key]")?.dataset.zhaiKey)?.offer;
    if (typeof url === "string") hooks.openSubmit?.(url);
    return;
  }
  const b = e.target instanceof Element ? e.target.closest(`.${BADGE}`) : null;
  if (!b) {
    touch(e);
    // A click elsewhere in a card that has highlights requested (阅读全文, 收起): look at its text again once it has settled.
    const card = e.type === "click" && e.target instanceof Element ? e.target.closest(".ContentItem") : null;
    const key = card?.dataset.zhaiKey;
    if (key && states.get(key)?.hl) for (const ms of [400, 1200, 3000]) setTimeout(() => { if (states.get(key)?.hl && states.get(key).flagged) applyMarks(key); }, ms);
    return;
  }
  if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
  const card = b.closest("[data-zhai-key]");
  if (!card) return;
  e.preventDefault(); e.stopPropagation(); // the badge sits inside the title link's heading
  onBadge(card);
}

// Reaching the model: `wake` (optional) resolves once the other end exists. Tried again while cards wait.
let openPortFn = null, waking = false, lastTry = 0;
function tryConnect(force = false) {
  if (port || waking || !openPortFn) return;
  if (!force && Date.now() - lastTry < 5000) return;
  lastTry = Date.now();
  if (!hooks.wake) { connect(openPortFn); return; }
  waking = true;
  Promise.resolve().then(() => hooks.wake()).catch(() => {}).then(() => { waking = false; if (openPortFn) connect(openPortFn); });
}

// hooks.wake(): make sure the model's host exists before connecting. hooks.openPanel(): show the panel.
// hooks.openAppeal(link): open a post's appeal page (「有人申诉」 is shown only where this exists).
// hooks.openSubmit(url): open a one-click appeal (「认为误报？去申诉」 is shown only where this exists).
export function startZhihuFeed(openPort, options = {}) {
  openPortFn = openPort; hooks = options;
  const observer = new MutationObserver(records => {
    const own = ".zhai-badge, .zhai-answer-badge-row";
    // React can remove the badge or replace the whole heading. Repair only the
    // affected card before paint, leaving ordinary body mutations debounced.
    const repairs = new Set();
    for (const r of records) {
      if (r.type !== "attributes" && ![...r.removedNodes].some(n =>
          n.nodeType === 1 && (n.matches(own) || n.querySelector(own)))) continue;
      const card = r.target.closest?.("[data-zhai-key]");
      if (card?.isConnected && (r.type === "attributes" || !card.querySelector(".zhai-badge"))) repairs.add(card);
    }
    for (const card of repairs) adopt(card);
    if (scanTimer == null && records.some(r => !(r.target.parentElement?.closest(own) || r.target.closest?.(own)) &&
        (r.type === "attributes" || r.type === "characterData" || r.removedNodes.length || [...r.addedNodes].some(n => !n.matches?.(own)))))
      scanTimer = setTimeout(scan, 80);
  });
  owner = badgeOwner(document, "zhihu", active => {
    if (active) {
      observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true,
        attributeFilter: ["data-zop", "data-answer-id", "name"] });
      scan();
    } else {
      observer.disconnect();
      near.disconnect();
      clearTimeout(scanTimer);
      scanTimer = null;
      for (const key of marks.keys()) dropMarks(key);
      for (const set of cards.values()) for (const card of set)
        card.querySelectorAll(".zhai-badge, .zhai-answer-badge-row").forEach(el => el.remove());
      cards.clear();
      states.clear();
      wasCollapsed.clear(); touched.clear();
      waiting.length = 0;
    }
  });
  let frame = null;
  const resume = () => {
    if (waiting.length && frame == null) frame = requestAnimationFrame(() => { frame = null; pump(); });
  };
  document.addEventListener("visibilitychange", resume);
  document.addEventListener("scroll", resume, { passive: true });
  document.addEventListener("click", badgeEvent, true);
  document.addEventListener("keydown", badgeEvent, true);
  const reconnect = () => tryConnect(true);
  reconnect.stop = () => {
    clearInterval(retryTimer); observer.disconnect(); near.disconnect(); clearTimeout(scanTimer); clearTimeout(reportTimer);
    if (frame != null) cancelAnimationFrame(frame);
    document.removeEventListener("visibilitychange", resume);
    document.removeEventListener("scroll", resume);
    document.removeEventListener("click", badgeEvent, true);
    document.removeEventListener("keydown", badgeEvent, true);
    posts.set(false);
    openPortFn = null; enabled = false;
    const old = port; port = null; old?.disconnect();
    owner.stop();
  };
  owner.start(); reconnect();
  return reconnect;
}
