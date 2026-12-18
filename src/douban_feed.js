import { attention, readingOrder } from "./reading_priority.js";
import { attachOffer, badgeOwner, paintLabel, previewLabel, PROCESSING } from "./badges.js";
import { cleanPart, doubanKey, doubanPost, mergeParts, postLog } from "./post_read.js";
import { extraCards, communityCards } from "./douban_cards.js";
import { restricted, guestView, publicText, publicUrl, route, doubanReviewLinks, doubanReviewText, doubanTarget, doubanTextFilter, doubanVisible, isDoubanWork } from "./douban.js";
import { linesFromBlocks } from "./page_text.js";
import { countTextChars, MIN_TEXT_CHARS, SHORT_TEXT_LABEL, shortTextMessage } from "./text_length.js";

const REVIEWS = ".review-item, .reviews-bd .review";
const CARDS = `.comment-item, ${REVIEWS}`;
const BADGE = "zh-douban-badge";
const APPEAL = "zh-douban-appeal";
const OFFER = "zh-douban-offer";
const MAX_READS = 30;
const MAX_HTML = 2_000_000;
const REFUSED = new Set([401, 403, 418, 429]);
const UNAVAILABLE = new Set([404, 405, 410]);
const ACCESS_LIMIT = /安全验证|访问受限|异常访问|访问异常|登录豆瓣|请先登录|请求过于频繁|访问过于频繁/;

const bodyText = (el) => el && doubanVisible(el) ? linesFromBlocks(el, doubanTextFilter).join("\n") : "";

function parseReviewHtml(doc, html, url, fragment = false) {
  const template = doc.createElement("template");
  template.innerHTML = html;
  const title = template.content.querySelector("title")?.textContent.trim() ?? "";
  if (fragment && ACCESS_LIMIT.test(title)) return { refused: true };
  if (route(url) === "topic" && title === "没有访问权限") return { unavailable: true };
  const text = fragment ? doubanReviewText(template.content, { readFolded: true, fragment }) : publicText(template.content, url);
  // The whole page of a review was fetched for its text: what it says about the review comes along (src/post_read.js).
  const about = text && !fragment ? doubanPost(template.content, { url, where: "page" }) : null;
  if (text) return { input: formatInput(text, "full"), ...(about ? { post: about } : {}) };
  return ACCESS_LIMIT.test(title) ? { refused: true } : {};
}

async function readPublicReview(doc, task, signal) {
  const expand = task.request !== task.url;
  const response = await fetch(task.request, { credentials: "omit", redirect: "manual", cache: "no-store", referrerPolicy: "no-referrer", signal });
  // Douban sometimes returns a guest-only denial for one topic. Only
  // its explicit permission page is item-local. Unrecognised 403s still back off.
  const topic403 = response.status === 403 && route(task.url) === "topic";
  if (response.type === "opaqueredirect" || (!topic403 && REFUSED.has(response.status)) || (response.status >= 300 && response.status < 400)) {
    await response.body?.cancel();
    return { refused: true };
  }
  const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const expectedType = mime === "text/html" || (expand && (mime === "application/json" || mime === "text/plain"));
  const unreadable = topic403 ? { refused: true } : {};
  if ((!response.ok && !topic403) || !expectedType || Number(response.headers.get("content-length")) > MAX_HTML) {
    await response.body?.cancel();
    return expand && UNAVAILABLE.has(response.status) ? { fallback: true } : unreadable;
  }
  const reader = response.body?.getReader();
  if (!reader) return unreadable;
  const decoder = new TextDecoder();
  let bytes = 0, html = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_HTML) { await reader.cancel(); return unreadable; }
    html += decoder.decode(value, { stream: true });
  }
  html += decoder.decode();
  if (topic403) {
    const denied = /<title>\s*没有访问权限\s*<\/title>/i.test(html) && html.includes("你没有权限访问这个页面");
    return denied ? { unavailable: true } : unreadable;
  }
  if (!expand) return parseReviewHtml(doc, html, task.url);
  let payload;
  try { payload = JSON.parse(html); } catch { return parseReviewHtml(doc, html, task.url); }
  const note = [payload?.error, payload?.message, payload?.msg].filter((value) => typeof value === "string").join(" ");
  if (REFUSED.has(Number(payload?.status ?? payload?.code)) || ACCESS_LIMIT.test(note)) {
    return { refused: true };
  }
  if (typeof payload?.html !== "string") return {};
  const parsed = parseReviewHtml(doc, payload.html, task.url, true);
  return parsed.input || parsed.refused ? parsed : { fallback: true };
}

function formatInput(text, scope) {
  return { text, scope, chars: countTextChars(text) };
}

export function startDoubanFeed(connect, { wake, openAppeal = null, openSubmit = null, doc = document } = {}) {
  const win = doc.defaultView, rows = new Map(), reviews = new Map(), nonce = crypto.randomUUID();
  const finishing = new Map();
  // What the last scan read: `region` is the part of the page it searched, `looked` the cards it found there
  // (also the ones it passed over), `mine` our badges. A change anywhere else cannot alter what a scan finds.
  const mine = new WeakMap();
  let region = doc.body, looked = new Set(), around = null;
  let port = null, connecting = false, stopped = false, serial = 0, frame = 0, retry = 0, pauseTimer = 0, needsScan = false;
  let reason = "starting", enabled = false, pausedUntil = 0, reads = 0, readErrors = 0, reading = null, scoring = null;
  // Post records (src/post_read.js), only while the reader shares them.
  const log = postLog(m => port?.postMessage(m));
  // "The reader clicked it" is the reader's own click on a link that leads to another review's page: not a link
  // to the review this page is (its comment pages), and not a click the page cancelled, which is known once every
  // handler has run.
  function clickReview(e) {
    if (!log.active || !e.isTrusted) return;
    const a=e.target.closest?.('a[href*="/review/"]');
    const key = a && !a.closest(".unfold,.expand,.short-content") ? doubanKey(a.href) : null;
    if (!key || key === doubanKey(doc.URL)) return;
    setTimeout(() => { if (!e.defaultPrevented) log.event(key, "clicked"); }, 0);
  }
  // "The reader expanded it" is said only of the reader's own hand, as on 知乎: a real click or key press inside the
  // review's card in the five seconds before the card turned from collapsed to full, on the page as it was then. A
  // script that opens every review is not the reader.
  const touched = new WeakMap(); // card -> { at, url } of the last real click or key press inside it
  // Not a click on 「有人申诉」 or 「认为误报？去申诉」: that is the extension's, not the reader's hand on the review.
  function touch(e) {
    const card = log.active && e.isTrusted && !e.target.closest?.(`.${APPEAL}, .${OFFER}`) ? e.target.closest?.(".review-item") : null;
    if (card) touched.set(card, { at: Date.now(), url: doc.URL });
  }
  const byReader = (card) => { const t = touched.get(card); return !!t && Date.now() - t.at < 5000 && t.url === doc.URL; };
  // The page part of a review's record: what its card or its own page shows. For a card whose whole page was
  // fetched for the text, what that page said is added. `where` is the page the reader was on, so it stays "list".
  function pageOf(row) {
    const url = row.detail ? publicUrl(doc.URL) : row.url, scope = row.input.scope === "excerpt" ? "excerpt" : "full";
    const here = doubanPost(row.detail ? doc : row.card, { url, where: row.detail ? "page" : "list", scope, listUrl: doc.URL });
    const fetched = row.detail ? null : cleanPart(reviews.get(url)?.post);
    return fetched ? mergeParts({ ...fetched, scope, where: "list" }, here) : here;
  }
  const pageKind = route(doc.URL);
  const community = ["group", "stream", "doulist", "event", "topic", "diary"].includes(pageKind);
  const readLimit = community ? 12 : MAX_READS;
  const inView = () => doc.visibilityState === "visible";

  function paint(row) {
    const { badge, anchor, input, outcome } = row;
    if (!owner.active) return;
    if (badge.parentElement !== anchor) {
      anchor.querySelector(`:scope > .${BADGE}`)?.remove();
      anchor.append(badge);
    }

    let label, tip, state, level = "";
    if (outcome?.result) {
      const { pct, level: shade, chars } = outcome.result;
      const excerpt = input.scope === "excerpt";
      level = shade;
      if (outcome.partial) {
        state = "partial";
        if (outcome.incomplete) state = "incomplete";
        label = previewLabel(pct, outcome.incomplete, excerpt);
        tip = `初步结果覆盖${excerpt ? "摘要" : "正文"}开头约 ${chars} 字。${outcome.incomplete ? "其余部分的检测已中断，点击这个标记可继续检测。" : "其余部分检测完成后会自动更新。"}`;
      } else {
        state = "done";
        label = `${excerpt ? "摘要 " : ""}${pct}% AI`;
        tip = `已检测${excerpt ? "列表摘要" : "这条内容的正文"}（${input.chars} 字）。`;
      }
      tip += "百分比是已检测文字中的 AI 写作信号占比。";
    } else if (outcome?.label) {
      ({ label, tip, state } = outcome);
    } else if (row.expand) {
      state = "hold"; label = "展开后检测";
      tip = "展开豆瓣正文后会自动检测。";
    } else if (row.unavailable && input?.chars < MIN_TEXT_CHARS) {
      state = "hold"; label = "全文不可用";
      tip = "这篇帖子不允许访客读取，已跳过。可打开后手动选择有权查看的文字。";
    } else if (row.deferred && input?.chars < MIN_TEXT_CHARS) {
      state = "read"; label = "暂缓读取";
      const resume = new Date(pausedUntil).toLocaleTimeString("zh-CN", { hour12: false });
      tip = `读取受限或连续失败，预计 ${resume} 恢复。仍可检测页面已有的正文。`;
    } else if (input && input.chars < MIN_TEXT_CHARS) {
      state = "short";
      const open = community || ["profile", "search"].includes(pageKind);
      label = input.scope === "excerpt" ? open ? "打开后检测" : "展开后检测" : SHORT_TEXT_LABEL;
      tip = input.scope === "excerpt"
        ? `${pausedUntil > Date.now() ? "已暂停读取公开正文。" : ""}当前摘要 ${input.chars} 字。打开公开全文后可检测。`
        : shortTextMessage(input.chars);
    } else if (!enabled) {
      state = "hold";
      label = reason === "model" ? "待下载模型" : reason === "panel" ? "等待侧栏" : "准备检测";
      tip = reason === "model" ? "在人乎侧栏下载模型后，内容会自动检测。" : "人乎会在模型可用时检测这一条。";
    } else if (!input) {
      state = reading?.url === row.url && reading.controller ? "reading" : "read";
      label = PROCESSING;
      tip = state === "reading" ? "正在读取公开全文。" : "等待读取公开全文。";
    } else {
      state = "queued";
      if (scoring?.key === row.key && scoring.running) state = "running";
      label = PROCESSING;
      tip = state === "running" ? "正在本地检测这条内容。" : "等待本地检测。";
    }
    // A failed badge takes a click or the keyboard: that asks for the card once more.
    if (state === "error" || state === "incomplete") { badge.tabIndex = 0; badge.setAttribute("role", "button"); }
    else { badge.removeAttribute("tabindex"); if (row.detail) badge.setAttribute("role", "status"); else badge.removeAttribute("role"); }
    paintLabel(badge, label);
    // The appeal entry, one chip on hover or focus: 「有人申诉」 for a post on the list, else the one-click appeal
    // beside a finished score (decision 21; the host's, kept here, not in the page). Opened by the extension, not by
    // the page, and drawn as on every platform (src/badges.js attachOffer). A 豆瓣 badge follows its title, so the
    // chip opens to the right.
    attachOffer(badge, { prefix: "zh-douban", appeal: row.appeal && outcome?.result && openAppeal ? row.appeal : null,
      offer: !!(row.offer && state === "done" && openSubmit), side: "end" });
    badge.title = tip;
    badge.setAttribute("aria-label", label === PROCESSING ? tip : label);
    badge.dataset.state = state;
    badge.dataset.level = level;
    badge.dataset.scope = input?.scope ?? "";
  }

  function rowFor(card, anchor) {
    let row = rows.get(card);
    if (!row) {
      const badge = doc.createElement("span"); badge.className = BADGE;
      row = { card, badge, key: null, input: null, outcome: null };
      rows.set(card, row); mine.set(badge, row);
      const again = (e) => {
        const link = e.target.closest?.(`.${APPEAL}`), go = e.target.closest?.(`.${OFFER}`);
        if (link && (e.type === "click" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); openAppeal?.(link.dataset.link); return; }
        if (go && (e.type === "click" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); if (typeof row.offer === "string") openSubmit?.(row.offer); return; }
        if ((e.type === "click" || e.key === "Enter" || e.key === " ") && tryAgain(row)) { e.preventDefault(); e.stopPropagation(); }
      };
      badge.addEventListener("click", again); badge.addEventListener("keydown", again);
    }
    row.anchor = anchor;
    return row;
  }

  function setInput(row, url, input) {
    if (row.url !== url || row.input?.text !== input?.text || row.input?.scope !== input?.scope) {
      if (row.input || row.url !== url) row.queuedAt = null;
      row.key = input ? `${nonce}:${++serial}` : null;
      row.outcome = null; row.appeal = null; row.offer = null;
    }
    row.url = url; row.input = input;
  }

  function scanReview(content, seen) {
    const heading = content.querySelector("h1, .note-header h3, .note-title");
    if (!heading || !doubanVisible(heading)) return;
    const { root, status, wrapper, url } = doubanTarget(doc);
    const folded = status === "expand";
    const text = root ? bodyText(root) : folded && wrapper ? doubanReviewText(wrapper, { readFolded: true, onlyFolded: true }) : "";
    if (!text && !folded) return;
    seen.add(content);
    const row = rowFor(content, heading);
    row.detail = true;
    row.expand = folded && !text;
    setInput(row, url ?? null, text ? formatInput(text, "full") : null);
  }

  function scanCards(content, seen) {
    for (const card of content.querySelectorAll(CARDS)) {
      looked.add(card);
      if (card.closest(".discussion")) continue;
      const review = card.matches(REVIEWS);
      if (card.parentElement?.closest(CARDS) || !doubanVisible(card)) continue;
      const heading = review ? card.querySelector("h2, h3") : card.querySelector(".comment-info, .user-info") ?? card.querySelector("h3");
      const modern = card.matches(".review-item");
      const body = review ? null : card.querySelector(".short") ?? card.querySelector(".comment-content, .comment p");
      const previewNode = review ? card.querySelector(modern ? ".short-content" : ".review-content") : null;
      const preview = bodyText(previewNode);
      const complete = !review && card.querySelector(".info p .full, .comment-content .full");
      const local = complete?.textContent?.trim() ? linesFromBlocks(complete, doubanTextFilter).join("\n")
        : modern ? doubanReviewText(card, { readFolded: Boolean(previewNode || card.querySelector(".full-content")) }) : bodyText(body);
      const { url, expandUrl } = review ? doubanReviewLinks(card, heading, previewNode) : { url: null, expandUrl: null };
      if (!body && !local && !preview && !url) continue;
      addCard(seen, card, heading, local, preview, url, expandUrl, review ? "excerpt" : "full");
    }
  }

  function addCard(seen, card, heading, local, preview, url, expandUrl, scope) {
    seen.add(card);
    const row = rowFor(card, heading ?? card);
    const fetched = url ? reviews.get(url) : null;
    const pending = url && !local && (!fetched || fetched.fallback) && (reads < readLimit || reading?.url === url);
    row.unavailable = !local && fetched?.unavailable;
    row.deferred = pending && pausedUntil > Date.now();
    row.request = pending && !row.deferred ? (fetched?.fallback ? url : expandUrl ?? url) : null;
    const input = local ? formatInput(local, "full") : fetched?.input ?? (row.request ? null : formatInput(preview, scope));
    setInput(row, url, input);
    if (log.active && url && card.matches(".review-item")) {
      const full = card.querySelector(".full-content");
      const expanded = !!full && doubanVisible(full) && !full.hidden;
      if (expanded && row.collapsedUrl === url && byReader(card)) log.event(doubanKey(url), "expanded");
      row.collapsedUrl = expanded ? null : url;
    }
    else row.collapsedUrl = null;
    row.prefetched = !local && Boolean(fetched?.input);
    row.readTiming = !local ? fetched?.timing : null;
  }

  function scanExtra(content, seen, kind) {
    const origin = new URL(doc.URL).origin;
    if (restricted(content) || (kind === "topic" && !guestView(doc))) return;
    const sources = [communityCards(content, kind)];
    if (isDoubanWork(doc.URL)) sources.unshift(extraCards(content, kind));
    for (const source of sources) for (const { card, anchor, body, excerpt, href, longOnly } of source) {
      if (card) looked.add(card);
      if (!card || !anchor || seen.has(card) || !doubanVisible(anchor) || card.closest("form, [contenteditable=true]")) continue;
      const url = publicUrl(href, origin);
      const local = bodyText(body), preview = bodyText(excerpt);
      if (longOnly && countTextChars(local || preview) < MIN_TEXT_CHARS) continue;
      if (local || preview || url) addCard(seen, card, anchor, local, preview, url, null, "excerpt");
    }
  }

  function scan() {
    region = doc.body; looked = new Set(); around = null;
    if (reason === "off") { for (const row of rows.values()) row.badge.remove(); rows.clear(); reviews.clear(); return; }
    const content = doc.querySelector("#content") ?? doc.body, seen = new Set();
    const kind = route(doc.URL);
    // A single post is looked for in the whole document, and so is the sign-in link that tells a guest's view.
    // Lists are read inside the content column only.
    if (publicUrl(doc.URL) || kind === "topic") looked.add(doc.body); else region = content;
    if (publicUrl(doc.URL)) scanReview(content, seen);
    if (isDoubanWork(doc.URL)) scanCards(doc.querySelector("#content .article") ?? content, seen);
    if (kind && (community || isDoubanWork(doc.URL))) scanExtra(content, seen, kind);
    for (const [card, row] of rows) if (!seen.has(card)) { row.badge.remove(); rows.delete(card); }
    for (const row of rows.values()) paint(row);
  }

  function schedule() { needsScan = true; updateViewport(); }

  function updateViewport() {
    if (stopped || !owner.active || frame) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      if (needsScan) { needsScan = false; scan(); }
      pump();
    });
  }

  const waitingForScore = (row) => row?.input?.chars >= MIN_TEXT_CHARS && !row.outcome;
  const waitingForResume = (row) => row.outcome?.partial && !row.outcome.incomplete && !finishing.has(row.key);

  function viewport() {
    const visible = [];
    let next = null, nextTop = win.innerHeight + 351;
    for (const row of rows.values()) {
      if (!row.card.isConnected) continue;
      // An open review stays eligible as the reader scrolls down from its title.
      if (row.detail) { visible.push(row); continue; }
      const rect = row.card.getBoundingClientRect();
      if (rect.height <= 0 || rect.bottom <= 0) continue;
      if (rect.top < win.innerHeight) visible.push(row);
      else if (rect.top < nextTop) { next = row; nextTop = rect.top; }
    }
    return { visible, next };
  }

  const chooseRead = readingOrder(), chooseScore = readingOrder();
  function candidate(row) {
    return { value: row, rank: row.detail ? 3 : attention(row.card), since: row.queuedAt ?? performance.now() };
  }
  function nextRead({ visible, next }) {
    const ready = (row) => row?.prefetched && waitingForScore(row) && row.key !== scoring?.key;
    if (visible.some(ready)) return null;
    return chooseRead(visible.filter(row => row.request).map(candidate))
      ?? (!community && next?.request && !ready(next) ? { value: next } : null);
  }

  function readTiming(row) {
    const now = performance.now(), start = row.queuedAt ?? now;
    const read = row.readTiming;
    return read && read.askedAt >= start
      ? { lineMs: read.askedAt - start, slotMs: read.slotMs, readMs: read.readMs, beforeMs: now - start }
      : { lineMs: now - start, beforeMs: now - start };
  }

  function post(message) {
    const connection = port;
    try { connection.postMessage(message); }
    catch { lost(connection); }
  }

  function lost(connection) {
    if (port !== connection) return;
    owner.ready(false);
    port = null; enabled = false; reason = "starting"; scoring = null;
    for (const row of finishing.values()) if (row.outcome?.partial) row.outcome.incomplete = true;
    finishing.clear();
    reading?.controller?.abort(); reading = null;
    schedule();
    clearTimeout(retry);
    if (!stopped) retry = setTimeout(reconnect, 800);
  }

  function setPause(until) {
    pausedUntil = until ?? 0;
    clearTimeout(pauseTimer);
    if (pausedUntil > Date.now()) pauseTimer = setTimeout(schedule, pausedUntil - Date.now());
  }

  function withdrawRead() {
    if (!reading || reading.controller) return;
    const { id } = reading;
    reading = null;
    post({ type: "read-withdraw", id });
  }

  function withdrawScore() {
    if (!scoring || scoring.running) return;
    const { key, row } = scoring;
    scoring = null;
    if (rows.get(row.card) === row) paint(row);
    post({ type: "score-withdraw", key });
  }

  function withdrawRemainder(key) {
    finishing.delete(key);
    post({ type: "score-withdraw", key });
  }

  function pauseWork() {
    reading?.controller?.abort("inactive");
    withdrawRead();
    withdrawScore();
    for (const key of finishing.keys()) withdrawRemainder(key);
    for (const row of rows.values()) if (row !== scoring?.row) row.queuedAt = null;
  }

  function pump() {
    if (!enabled || !port || !inView() || stopped) return;
    const view = viewport(), { visible, next } = view;
    const near = new Set(next ? [...visible, next] : visible), now = performance.now();
    for (const [key, row] of finishing) if (row.key !== key || !near.has(row)) withdrawRemainder(key);
    for (const row of rows.values()) {
      if (near.has(row)) row.queuedAt ??= now;
      else if (row !== scoring?.row && row.url !== reading?.url) row.queuedAt = null;
    }
    const choice = chooseScore(visible.filter(waitingForScore).map(candidate), now);
    const score = choice?.value ?? visible.find(waitingForResume)
      ?? (!visible.some((row) => row.request) && waitingForScore(next) ? next : null);
    // Don't churn already submitted visible jobs on every focus change.
    if (scoring && score?.key !== scoring.key &&
        (!visible.includes(scoring.row) || scoring.key !== scoring.row.key || score?.detail)) withdrawScore();
    if (port && !scoring && score) {
      choice?.commit();
      scoring = { key: score.key, row: score, running: false };
      post({ type: "score", key: score.key, paragraphs: score.input.text.split("\n"), timing: readTiming(score), sc: score.input.scope === "excerpt" ? "excerpt" : "full",
        meta: { url: score.url ?? null, scope: score.input.scope,
          competing: visible.some(other => other !== score && waitingForScore(other)) } });
    }
    const row = nextRead(view)?.value;
    if (reading?.controller && !visible.some(item => item.url === reading.url && item.request === reading.request)
      && next?.url !== reading.url) reading.controller.abort("inactive");
    if (row?.url !== reading?.url || row?.request !== reading?.request) withdrawRead();
    // Keep at most one downloaded review ready ahead of inference, with a single shared site read slot.
    if (!port || reading || pausedUntil > Date.now() || reads >= readLimit) return;
    if (row) {
      reading = { id: ++serial, url: row.url, request: row.request, askedAt: now, controller: null };
      post({ type: "slot", id: reading.id, url: row.url });
    }
  }

  async function gotSlot(connection, message) {
    const task = reading;
    if (!task || task.id !== message.id) return;
    if (needsScan) { needsScan = false; scan(); }
    const pick = nextRead(viewport()), row = pick?.value;
    if (!enabled || !inView() || row?.url !== task.url || row?.request !== task.request) {
      withdrawRead();
      schedule();
      return;
    }
    pick.commit?.();
    const controller = task.controller = new AbortController();
    task.startedAt = performance.now();
    const timeout = setTimeout(() => controller.abort(), 8000);
    reads++;
    paint(row);
    let reply = {};
    try { reply = await readPublicReview(doc, task, controller.signal); } catch { /* Reader can still open the review. */ }
    finally { clearTimeout(timeout); }
    if (reading !== task || port !== connection) return;
    const cancelled = controller.signal.reason === "inactive" && !reply.refused;
    task.finishedAt = performance.now();
    if (!cancelled) readErrors = reply.input || reply.fallback || reply.unavailable ? 0 : readErrors + 1;
    const refused = !cancelled && (reply.refused || readErrors >= 3);
    post({ type: "slot-done", id: task.id, reply, retry: cancelled,
      ...(refused ? { refused: "豆瓣暂时无法读取公开正文", kind: reply.refused ? "refused" : "errors" } : {}) });
  }

  function readResult(message) {
    const task = reading;
    if (!task || task.id !== message.id) return;
    reading = null;
    if (message.paused) setPause(message.paused.until);
    if (message.reply && !message.retry && reason !== "off") {
      const earlier = reviews.get(task.url)?.timing, end = task.finishedAt ?? performance.now();
      const slotMs = (task.startedAt ?? end) - task.askedAt;
      const readMs = task.startedAt == null ? null : end - task.startedAt;
      reviews.set(task.url, { ...message.reply, timing: { askedAt: earlier?.askedAt ?? task.askedAt,
        slotMs: (earlier?.slotMs ?? 0) + slotMs, readMs: readMs == null ? earlier?.readMs ?? null : (earlier?.readMs ?? 0) + readMs } });
      // A successful read changes only cards still waiting for this URL. Re-extract the
      // page only on DOM changes, fallback, pause or the page limit, not on every reply.
      const fetched = reviews.get(task.url);
      if (fetched.input && !needsScan && !message.paused && reads < readLimit) {
        for (const row of rows.values()) {
          if (row.url !== task.url || !row.request) continue;
          row.request = null;
          row.prefetched = true;
          row.readTiming = fetched.timing;
          setInput(row, task.url, fetched.input);
          paint(row);
        }
        updateViewport();
        return true;
      }
    }
  }

  // The reader clicked a badge whose detection failed: the card is put back in line, or its rest is. Nothing
  // is asked again without a click. While detection is off the card waits like any other.
  function tryAgain(row) {
    const { outcome } = row;
    if (rows.get(row.card) !== row || !(outcome?.state === "error" || outcome?.incomplete)) return false;
    if (outcome.incomplete) outcome.incomplete = false; else row.outcome = null;
    paint(row);
    updateViewport();
    return true;
  }

  // The host found this review on the appeals list, after its score.
  function appealed({ key, link }) {
    if (typeof key !== "string" || typeof link !== "string") return;
    for (const row of rows.values()) if (row.key === key) { row.appeal = link; paint(row); }
  }
  // The host's one-click appeal for this review's finished score, or null to take it away.
  function offered({ key, url }) {
    if (typeof key !== "string" || (typeof url !== "string" && url !== null)) return;
    for (const row of rows.values()) if (row.key === key && row.offer !== url) { row.offer = url; paint(row); }
  }

  function scoreResult(message) {
    const { key } = message;
    const first = scoring?.key === key;
    const row = first ? scoring.row : finishing.get(key);
    if (!row) return;
    if (message.type === "running") {
      if (first) { scoring.running = true; if (rows.get(row.card) === row) paint(row); }
      return;
    }
    if (first) scoring = null;
    finishing.delete(key);
    if (rows.get(row.card) === row && row.key === key) {
      if (message.type === "result") {
        if (log.active && !message.partial && !message.cached) log.result(key, () => pageOf(row), !row.detail && row.collapsedUrl ? "folded" : null);
        row.outcome = { result: message.result, partial: message.partial === true };
        if (message.partial && enabled && inView()) finishing.set(key, row);
      } else if (message.type === "partial-final" && row.outcome?.partial) row.outcome.incomplete = true;
      else if (message.type === "skip") row.outcome = { state: "short", label: message.label, tip: message.tip };
      else if (message.type === "error") row.outcome = { state: "error", label: "检测失败", tip: `${message.message}\n点击这个标记可重新检测。` };
      paint(row);
    }
    if (message.partial && !finishing.has(key)) withdrawRemainder(key);
    updateViewport();
  }

  function onMessage(connection, message) {
    if (message.type === "hello" || message.type === "enabled") {
      enabled = message.enabled;
      log.set(enabled && message.posts);
      owner.ready(!!enabled);
      reason = message.reason;
      if (message.type === "hello") setPause(message.pause?.until);
      if (!enabled) pauseWork();
    } else if (message.type === "gate") { void gotSlot(connection, message); return; }
    else if (message.type === "read-result") { if (readResult(message)) return; }
    else if (message.type === "gate-paused") setPause(message.until);
    else if (message.type === "appeal") { appealed(message); return; }
    else if (message.type === "appeal-offer") { offered(message); return; }
    else if (typeof message.key === "string") { scoreResult(message); return; }
    schedule();
  }

  async function reconnect() {
    if (port || connecting || stopped || !inView()) return;
    connecting = true;
    try {
      if (!(await wake()) || stopped || !inView()) return;
      const connection = connect();
      if (!connection) return;
      port = connection;
      connection.onMessage.addListener((message) => { if (port === connection) onMessage(connection, message); });
      connection.onDisconnect.addListener(() => lost(connection));
    } catch { /* The next browser event or retry can reconnect the page. */ }
    finally {
      connecting = false;
      if (!port && !stopped && inView()) { clearTimeout(retry); retry = setTimeout(reconnect, 1500); }
    }
  }

  function onVisibility() {
    if (!inView()) pauseWork();
    else { void reconnect(); schedule(); }
  }

  // Whether a change to the page can alter what a scan finds. Text counts inside a card. So do `style`, `hidden`
  // and `aria-hidden` on a card, inside it or on something around it: that is how a body is folded or shown.
  // Elements added or removed, and the other watched attributes (a class or a link can make a card, or mark the
  // page as restricted), count anywhere in the region. Our own badges never count, unless the page took one away.
  function matters({ type, target, attributeName, addedNodes, removedNodes }) {
    const el = target.nodeType === 1 ? target : target.parentElement;
    if (!el || el.closest(`.${BADGE}`)) return false;
    const within = () => { for (let node = el; node; node = node.parentElement) if (looked.has(node)) return true; return false; };
    if (type === "childList") {
      let text = false;
      for (const nodes of [addedNodes, removedNodes]) for (const node of nodes) {
        if (node.nodeType !== 1) text = true;
        else if (!node.classList.contains(BADGE)) { if (region.contains(el) || node.contains(region)) return true; }
        else { const row = mine.get(node); if (row && rows.get(row.card) === row && !node.isConnected) return true; }
      }
      return text && within();
    }
    if (type === "characterData") return within();
    if (attributeName === "style" || attributeName === "hidden" || attributeName === "aria-hidden") {
      if (!around) { around = new Set(); for (const card of looked) for (let node = card.parentElement; node && !around.has(node); node = node.parentElement) around.add(node); }
      return around.has(el) || within();
    }
    return region.contains(el) || el.contains(region);
  }
  const observer = new win.MutationObserver((changes) => { if (needsScan || changes.some(matters)) schedule(); });
  const owner = badgeOwner(doc, "douban", active => {
    if (active) {
      observer.observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "aria-hidden", "class", "style", "href", "data-private", "data-visibility", "data-collapsed"] });
      schedule();
    } else {
      observer.disconnect();
      win.cancelAnimationFrame(frame);
      frame = 0;
      for (const row of rows.values()) row.badge.remove();
      rows.clear();
    }
  });
  doc.addEventListener("click", clickReview, true);
  doc.addEventListener("click", touch, true); doc.addEventListener("keydown", touch, true);
  doc.addEventListener("visibilitychange", onVisibility);
  win.addEventListener("scroll", updateViewport, { passive: true });
  win.addEventListener("resize", updateViewport);
  owner.start();
  void reconnect();
  return { reconnect, stop() {
    stopped = true; observer.disconnect(); win.cancelAnimationFrame(frame); clearTimeout(retry); clearTimeout(pauseTimer);
    doc.removeEventListener("click", clickReview, true);
    doc.removeEventListener("click", touch, true); doc.removeEventListener("keydown", touch, true);
    doc.removeEventListener("visibilitychange", onVisibility);
    win.removeEventListener("scroll", updateViewport); win.removeEventListener("resize", updateViewport);
    reading?.controller?.abort();
    log.set(false);
    port?.disconnect(); port = null;
    owner.stop();
  } };
}
