// Injected into the page on demand. Returns the text to analyse; nothing leaves the browser.
import { Readability } from "@mozilla/readability";
import { ANSWER_CARDS, FEED_CARDS, cardIdentity, cardMeta, questionRoute } from "./zhihu_cards.js";
import { occurrences, rangeAt, strip, textIndex } from "./text_ranges.js";
import { looksLikePdf } from "./pdf_url.js";
import { doubanTarget, doubanTextFilter } from "./douban.js";
import { linesFromBlocks } from "./page_text.js";
import { ext } from "./ext.js";

function linesFromLive(root) {
  // innerText follows rendered layout, so hidden nodes and scripts are skipped.
  return root.innerText.split(/\n+/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
}

function mostVisible(nodes) {
  // The node with the largest visible area; if none is in view, the one closest to the viewport centre.
  let best = null, bestArea = 0, near = null, nearDist = Infinity;
  const vh = window.innerHeight;
  for (const n of nodes) {
    const r = n.getBoundingClientRect();
    if (!r.width && !r.height) continue; // not rendered
    const visible = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) * Math.max(0, r.width);
    if (visible > bestArea) { best = n; bestArea = visible; }
    const dist = r.top > vh / 2 ? r.top - vh / 2 : r.bottom < vh / 2 ? vh / 2 - r.bottom : 0;
    if (dist < nearDist) { near = n; nearDist = dist; }
  }
  return best || near;
}

const ROOT_ATTR = "data-zh-ai-root";
let doubanScope = null;
function markRoot(el, kind = "") {
  document.querySelectorAll(`[${ROOT_ATTR}]`).forEach((e) => e.removeAttribute(ROOT_ATTR));
  (el && el.nodeType === 1 ? el : document.body).setAttribute(ROOT_ATTR, kind);
}

// When the page says it was published, and on zhihu who wrote it, for matching the reviewed allowlist.
function pageMeta(root) {
  const zhihu = root?.closest?.(".ContentItem") ?? document.querySelector(".Post-Main, .Post-Header");
  if (zhihu && /(^|\.)zhihu\.com$/.test(location.hostname)) return cardMeta(zhihu);
  const attr = (sel) => document.querySelector(sel)?.getAttribute("content") || null;
  let published = attr('meta[property="article:published_time"]') ?? attr('meta[itemprop="datePublished"]')
    ?? attr('meta[name="publishdate"]') ?? attr('meta[name="pubdate"]') ?? null;
  if (!published) {
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      let d; try { d = JSON.parse(s.textContent); } catch { continue; }
      const found = [d, ...(Array.isArray(d) ? d : []), ...(Array.isArray(d?.["@graph"]) ? d["@graph"] : [])].find((o) => typeof o?.datePublished === "string");
      if (found) { published = found.datePublished; break; }
    }
  }
  if (!published && location.hostname === "mp.weixin.qq.com") {
    const m = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(document.querySelector("#publish_time")?.textContent ?? "");
    if (m) published = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  }
  return { author: null, published };
}

// Pages where several people write under one another (a submission with its reviews and replies). An
// article extractor keeps only the first post there, so these are read post by post instead: each post
// becomes a section that is scored and summarised on its own. One entry per site.
const THREADS = [{
  // OpenReview forum: the submission, then every review, comment, rebuttal and decision.
  test: () => /(^|\.)openreview\.net$/.test(location.hostname) && !!document.querySelector(".forum-note, #forum-replies .note"),
  root: () => document.querySelector(".forum-container") ?? document.querySelector("main"),
  pageTitle: () => document.querySelector(".forum-note .citation_title, .forum-title h2")?.innerText.trim(),
  posts: () => [...document.querySelectorAll(".forum-note, #forum-replies .note")],
  postTitle: (post) => {
    if (post.matches(".forum-note")) return "投稿正文";
    const text = (sel) => post.querySelector(`:scope > ${sel}`)?.innerText.replace(/\s+/g, " ").trim() ?? "";
    const kind = text(".subheading .invitation") || text(".heading h4"), by = text(".subheading .signatures");
    return [kind, by].filter(Boolean).join(" ") || "回复";
  },
  // The long text fields of this post itself, not of the replies nested under it. Ratings and other one-line fields are left out.
  fields: (post) => [...post.querySelectorAll(".note-content-value")].filter((el) => el.closest(".forum-note, .note") === post),
}];
const FIELD_MIN = 40;
function extractThread(base) {
  const site = THREADS.find((t) => { try { return t.test(); } catch { return false; } });
  if (!site) return null;
  const sections = [];
  for (const post of site.posts()) {
    const paragraphs = site.fields(post).map(linesFromLive).filter((lines) => lines.join("").length >= FIELD_MIN).flat();
    if (paragraphs.length) sections.push({ title: site.postTitle(post), paragraphs });
  }
  if (!sections.length) return null;
  markRoot(site.root());
  return { ...base, title: site.pageTitle() || base.title, source: "thread", sections, paragraphs: sections.flatMap((s) => s.paragraphs) };
}

// A paper converted from LaTeX by LaTeXML: arXiv's HTML version (arxiv.org/html/…) and ar5iv. The prose
// without the reference list, tables, display equations, footnotes and author block, which an article
// extractor keeps. Inline formulas keep their rendered text, not their TeX source.
const LATEXML_DROP = ".ltx_bibliography, .ltx_authors, .ltx_dates, .ltx_tabular, table, .ltx_equation, .ltx_equationgroup, .ltx_eqn_table,"
  + " .ltx_note_outer, .ltx_note_mark, .ltx_TOC, .ltx_page_footer, .ltx_page_header, nav, button, annotation, annotation-xml, .ltx_ERROR";
function extractLatexml(base) {
  const doc = document.querySelector("article.ltx_document");
  if (!doc) return null;
  const clone = doc.cloneNode(true);
  clone.querySelectorAll(LATEXML_DROP).forEach((el) => el.remove());
  const paragraphs = linesFromBlocks(clone);
  if (paragraphs.join("").length < 100) return null;
  markRoot(doc);
  const title = doc.querySelector(".ltx_title_document")?.textContent.replace(/\s+/g, " ").trim();
  return { ...base, title: title || base.title, source: "paper", paragraphs, references: !!doc.querySelector(".ltx_bibliography") };
}

// The address of a PDF the page shows in an <embed>, <object> or <iframe> (the largest one in view), or null.
// The side panel reads it when the page has too little text of its own, as on a paper's preview page.
function embeddedPdf() {
  const isPdf = (el) => /^application\/pdf$/i.test(el.type || "") || looksLikePdf(el.src || el.data || "");
  const el = mostVisible([...document.querySelectorAll("embed, object, iframe")].filter(isPdf));
  return el ? el.src || el.data || null : null;
}

function extract() {
  const r = extractText();
  if (r.source === "selection" || r.source === "douban" || r.list !== undefined || r.pdf) return r;
  return { ...r, ...pageMeta(document.querySelector(`[${ROOT_ATTR}]`)), embeddedPdf: embeddedPdf() };
}

function extractText() {
  doubanScope = null;
  // A PDF shown in Chrome's viewer: the text is in the file, not in this page. The side panel reads the
  // file through pdfOpen/pdfSlice below and parses it itself.
  if (document.contentType === "application/pdf") return { title: document.title, url: location.href, source: "pdf", pdf: true, paragraphs: [] };
  const selection = window.getSelection?.();
  const sel = String(selection ?? "").trim();
  const base = { title: document.title, url: location.href };
  if (sel && selection.rangeCount) {
    const anc = selection.getRangeAt(0).commonAncestorContainer;
    markRoot(anc.nodeType === 1 ? anc : anc.parentElement, "sel");
    return { ...base, source: "selection", paragraphs: sel.split(/\n+/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean) };
  }
  const douban = doubanTarget(document);
  if (douban) {
    const paragraphs = douban.root ? linesFromBlocks(douban.root, doubanTextFilter) : [];
    if (paragraphs.length) {
      markRoot(douban.root);
      doubanScope = { key: douban.key, text: strip(paragraphs.join("")) };
    }
    const heading = document.querySelector("#content h1");
    const title = (heading && linesFromBlocks(heading, doubanTextFilter).join(" ")) || base.title;
    return { title, source: "douban", sourceLabel: douban.label, url: douban.url ?? null, paragraphs, doubanStatus: douban.status };
  }
  const host = location.hostname;
  if (host === "mp.weixin.qq.com") {
    const el = document.querySelector("#js_content");
    if (el) {
      const title = document.querySelector("#activity-name")?.innerText.trim() || base.title;
      markRoot(el);
      return { ...base, title, source: "weixin", paragraphs: linesFromLive(el) };
    }
  }
  if (host === "zhihu.com" || host.endsWith(".zhihu.com")) {
    const route = questionRoute(location.pathname);
    if (route) {
      const cards = [...document.querySelectorAll(ANSWER_CARDS)], answers = cards.length;
      // An answer's own address (/question/<q>/answer/<a>) is that one answer, also with 「更多回答」 listed below it:
      // read whole, like a page with one answer, so that the panel shows its result and appeal entry. Not while it is
      // folded (阅读全文): then it is the list, as before.
      const id = route === "answer" ? /\/answer\/(\d+)/.exec(location.pathname)?.[1] : null;
      const own = id ? cards.find((c) => String(cardIdentity(c)?.id) === id) : null;
      const body = own?.querySelector(".RichContent-inner .RichText, .RichContent-inner, [itemprop=\"text\"], .RichText.ztext");
      if (body && !own.querySelector(".RichContent.is-collapsed, .ContentItem-more")) { markRoot(body); return { ...base, source: "zhihu", paragraphs: linesFromLive(body) }; }
      if (route === "question" || answers > 1) return { ...base, source: "zhihu", list: answers, listKind: "question", paragraphs: [] };
    }
    // A list page (home feed, search, topic): many collapsed cards, each handled by the title badges instead.
    const listCards = [...document.querySelectorAll(FEED_CARDS)].filter(card => card.querySelector('.ContentItem-title, .RichContent-inner, [itemprop="text"], .RichText.ztext')).length;
    if (host !== "zhuanlan.zhihu.com" && listCards >= 2) return { ...base, source: "zhihu", list: listCards, paragraphs: [] };
    const nodes = [...document.querySelectorAll(".RichContent-inner, .Post-RichText, .RichText.ztext")];
    const el = document.querySelector(".Post-RichText") ?? mostVisible(nodes);
    if (el) markRoot(el);
    if (el) return { ...base, source: "zhihu", paragraphs: linesFromLive(el) };
  }
  const thread = extractThread(base);
  if (thread) return thread;
  const paper = extractLatexml(base);
  if (paper) return paper;
  try {
    const article = new Readability(document.cloneNode(true)).parse();
    if (article?.content) {
      const doc = new DOMParser().parseFromString(article.content, "text/html");
      const paragraphs = linesFromBlocks(doc.body);
      if (paragraphs.join("").length >= 100) markRoot(document.body);
      if (paragraphs.join("").length >= 100) return { ...base, title: article.title || base.title, source: "readability", paragraphs };
    }
  } catch (e) { /* fall through */ }
  const arts = document.querySelectorAll("article");
  let root = document.querySelector("main, [role=main]") || (arts.length === 1 ? arts[0] : document.body);
  let paragraphs = linesFromLive(root);
  if (root !== document.body && !paragraphs.length) {
    root = document.body;
    paragraphs = linesFromLive(root);
  }
  markRoot(root);
  return { ...base, source: "page", paragraphs };
}

// ---- in-page highlighting -------------------------------------------------
const STYLE_ID = "zh-ai-detect-style";

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = `
::highlight(zh-ai-weak) { background-color: rgba(255, 196, 0, 0.38); }
::highlight(zh-ai-strong) { background-color: rgba(230, 60, 45, 0.32); }
::highlight(zh-ai-flash) { background-color: rgba(31, 95, 191, 0.35); text-decoration: underline; }
.zh-ai-detect-flash { outline: 3px solid #1f5fbf !important; outline-offset: 2px; }`;
  (document.head || document.documentElement).append(st);
}

// For each paragraph text, find the smallest element inside the marked root that contains it.
// Repeated short lines (captions, repeated headings) match several elements; those are resolved
// by taking the candidate closest in document order to the chunk's longest paragraph.
function findElements(parts) {
  const root = document.querySelector(`[${ROOT_ATTR}]`) || document.body;
  const allowRoot = root !== document.body && root.getAttribute(ROOT_ATTR) === "sel";
  const all = [root, ...root.querySelectorAll("*")].filter((el) => el.tagName !== "SCRIPT" && el.tagName !== "STYLE");
  const order = new Map(all.map((el, i) => [el, i]));
  const cache = new Map();
  const text = (el) => { let t = cache.get(el); if (t === undefined) { t = strip(el.textContent); cache.set(el, t); } return t; };
  const candidates = (needle) => {
    let best = [], bestLen = Infinity;
    for (const el of all) {
      const t = text(el);
      if (!t.includes(needle)) continue;
      if (t.length < bestLen) { best = [el]; bestLen = t.length; } else if (t.length === bestLen) best.push(el);
    }
    return [best, bestLen];
  };
  const lookups = [];
  for (const part of parts) {
    const full = strip(part);
    if (full.length < 4) continue;
    // Prefer the element holding the whole paragraph; fall back to its opening words.
    let [cands, len] = candidates(full);
    if (!cands.length) [cands, len] = candidates(full.slice(0, 40));
    // Skip matches that are far larger than the paragraph: that is a container, not the paragraph.
    cands = cands.filter((el) => (el !== root || allowRoot) && len <= Math.max(full.length * 3, 200));
    if (cands.length) lookups.push({ full, cands });
  }
  if (!lookups.length) return [];
  const anchorLookup = lookups.reduce((a, b) => (b.full.length > a.full.length ? b : a));
  const anchor = order.get(anchorLookup.cands[0]);
  const found = [];
  for (const { cands } of lookups) {
    const el = cands.reduce((a, b) => (Math.abs(order.get(b) - anchor) < Math.abs(order.get(a) - anchor) ? b : a));
    if (!found.includes(el)) found.push(el);
  }
  return found;
}

// ---- sentence highlighting (CSS Custom Highlight API: the page's DOM is not modified) ----------
const HL_NAMES = { weak: "zh-ai-weak", strong: "zh-ai-strong" };
// Where the chunk sits in the page: the stripped-text position its anchor sentence maps to, minus the
// anchor's own stripped offset inside the chunk. Each sentence is then expected at base + its offset,
// which tells repeated sentences apart.
function resolver(index, anchor) {
  const hits = anchor?.text ? occurrences(index.text, strip(anchor.text)) : [];
  let base = hits.length ? hits[0] - anchor.off : null;
  return (text, off) => {
    const needle = strip(text);
    if (!needle) return null;
    const found = occurrences(index.text, needle);
    if (!found.length) return null;
    const want = base == null ? found[0] : base + off;
    const at = found.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
    if (base == null) base = at - off;
    const range = rangeAt(index, at, needle.length);
    // Dropped blocks can sit between two text nodes: a range must not paint an excluded quotation.
    return doubanScope && strip(range.toString()) !== index.text.slice(at, at + needle.length) ? null : range;
  };
}

function* indexesToSearch() {
  if (doubanScope) {
    const target = doubanTarget(document);
    if (target?.root && target.key === doubanScope.key) {
      const index = textIndex(target.root, doubanTextFilter);
      if (index.text === doubanScope.text) yield index;
    }
    return;
  }
  const root = document.querySelector(`[${ROOT_ATTR}]`) || document.body;
  yield textIndex(root);
  if (root !== document.body) yield textIndex(document.body);
}

// items: [{ text, level, off }] from one chunk; off = offset of the sentence in the chunk, counted
// without whitespace. anchor: { text, off } of the chunk's longest sentence. Returns { found, missed }.
function highlightSentences(items, anchor) {
  if (!globalThis.CSS?.highlights || typeof Highlight !== "function") return { found: 0, missed: items.length, unsupported: true };
  ensureStyle();
  let ranges = [];
  for (const index of indexesToSearch()) {
    const resolve = resolver(index, anchor);
    ranges = items.map((it) => { try { return resolve(it.text, it.off); } catch { return null; } });
    if (ranges.some(Boolean)) break;
  }
  let found = 0, missed = 0;
  const seen = new Set();
  ranges.forEach((range, k) => {
    if (!range || !range.getClientRects().length) { missed++; return; }
    const dupe = [...seen].some((r) => r.startContainer === range.startContainer && r.startOffset === range.startOffset && r.endContainer === range.endContainer && r.endOffset === range.endOffset);
    if (dupe) { missed++; return; }
    seen.add(range);
    const level = items[k].level, name = HL_NAMES[level] ?? HL_NAMES.weak;
    let hl = sentenceHighlights.get(name);
    if (!hl) {
      hl = new Highlight();
      hl.priority = level === "strong" ? 2 : 1;
      sentenceHighlights.set(name, hl);
      if (highlightsVisible) CSS.highlights.set(name, hl);
    }
    hl.add(range); found++;
  });
  return { found, missed };
}

const sentenceHighlights = new Map();
let highlightsVisible = true;

function setHighlightsVisible(visible) {
  highlightsVisible = visible;
  for (const [name, hl] of sentenceHighlights) {
    if (visible) CSS.highlights.set(name, hl);
    else CSS.highlights.delete(name);
  }
}

function resetHighlights(visible) {
  setHighlightsVisible(false);
  sentenceHighlights.clear();
  highlightsVisible = visible;
}

function locate(parts) {
  if (doubanScope) return parts.some((text) => locateSentence({ text, off: 0 }));
  ensureStyle();
  const el = findElements(parts)[0];
  if (!el) return false;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("zh-ai-detect-flash");
  setTimeout(() => el.classList.remove("zh-ai-detect-flash"), 2500);
  return true;
}

// Scroll to one sentence and mark it briefly.
function locateSentence(item, anchor) {
  if (!globalThis.CSS?.highlights) return false;
  ensureStyle();
  let range = null;
  for (const index of indexesToSearch()) {
    try { range = resolver(index, anchor)(item.text, item.off); } catch { range = null; }
    if (range) break;
  }
  if (!range || !range.getClientRects().length) return false;
  // Bring the enclosing element into any inner scroller first, then centre the sentence itself.
  range.startContainer.parentElement?.scrollIntoView({ block: "nearest" });
  const r = range.getBoundingClientRect();
  window.scrollBy({ top: r.top + r.height / 2 - window.innerHeight / 2, behavior: "smooth" });
  const hl = new Highlight(range); hl.priority = 3;
  CSS.highlights.set("zh-ai-flash", hl);
  setTimeout(() => { if (CSS.highlights.get("zh-ai-flash") === hl) CSS.highlights.delete("zh-ai-flash"); }, 2500);
  return true;
}

// ---- PDF bytes -------------------------------------------------------------
// The file is fetched here, from the page's own origin with its cookies, so a PDF behind a login reads the
// same as an open one. It goes to the side panel in base64 slices, since script results are JSON.
let pdfBytes = null;
async function pdfOpen(maxBytes) {
  const res = await fetch(location.href, { credentials: "include" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const size = Number(res.headers.get("content-length"));
  if (size > maxBytes) { res.body?.cancel(); return { size, tooLarge: true }; }
  pdfBytes = new Uint8Array(await res.arrayBuffer());
  return { size: pdfBytes.length, tooLarge: pdfBytes.length > maxBytes };
}
function pdfSlice(from, to) {
  const part = pdfBytes.subarray(from, to);
  let bin = "";
  for (let i = 0; i < part.length; i += 0x8000) bin += String.fromCharCode.apply(null, part.subarray(i, i + 0x8000));
  return btoa(bin);
}
function pdfClose() { pdfBytes = null; }
// Whether this page's own address serves a PDF. Asked when the page has almost no text: with another PDF
// viewer installed (Adobe Acrobat's extension takes PDFs over from Chrome's), the document no longer says it is
// one. Only the response's headers are read.
async function pdfProbe() {
  if (!/^https?:$/.test(location.protocol)) return false;
  const res = await fetch(location.href, { credentials: "include" });
  const type = res.headers.get("content-type") || "";
  res.body?.cancel().catch(() => {});
  return res.ok && /^application\/(x-)?pdf\b/i.test(type);
}

if (!globalThis.__zhAiDetectPage) {
  globalThis.__zhAiDetectPage = { extract, highlightSentences, resetHighlights, locate, locateSentence, pdfOpen, pdfSlice, pdfClose, pdfProbe };
  ext?.runtime?.onMessage?.addListener((m) => {
    if (m?.type === "page-highlights") setHighlightsVisible(m.visible);
  });
}
