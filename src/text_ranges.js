// Mapping between a text and where it sits in the page, ignoring whitespace. Shared by the injected page
// helper (extract.js) and the zhihu card script.
export const strip = (t) => t.replace(/\s+/g, "");
const SKIP_TEXT = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "TEMPLATE"]);

// All text under the root with whitespace removed, plus where each text node starts in that string.
export function textIndex(root, filter = null) {
  const nodes = [], starts = [], shown = new Map();
  let text = "";
  const mask = filter ? NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT : NodeFilter.SHOW_TEXT;
  const w = document.createTreeWalker(root, mask, filter);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType !== Node.TEXT_NODE) continue;
    const par = n.parentElement;
    if (!par || SKIP_TEXT.has(par.tagName)) continue;
    // Skip text that is not rendered, to match the innerText-based extraction.
    let vis = shown.get(par);
    if (vis === undefined) { vis = !!filter || !par.checkVisibility || par.checkVisibility(); shown.set(par, vis); }
    if (!vis) continue;
    const t = strip(n.nodeValue);
    if (!t) continue;
    nodes.push(n); starts.push(text.length); text += t;
  }
  return { nodes, starts, text };
}

// Position in the stripped string -> (text node, offset in the node's raw text).
export function pointAt(index, pos, isEnd) {
  let lo = 0, hi = index.nodes.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (index.starts[mid] <= pos) lo = mid; else hi = mid - 1; }
  // An end position that falls exactly on a node boundary belongs to the end of the previous node.
  if (isEnd && lo > 0 && index.starts[lo] === pos) lo--;
  const node = index.nodes[lo], raw = node.nodeValue;
  let need = pos - index.starts[lo], i = 0;
  for (; i < raw.length && need > 0; i++) if (!/\s/.test(raw[i])) need--;
  if (!isEnd) while (i < raw.length && /\s/.test(raw[i])) i++;
  return [node, i];
}

// Length-preserving case fold: CSS text-transform changes the case of extracted text but not of the text nodes.
const fold = (t) => t.replace(/\p{L}/gu, (c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; });
export function occurrences(hay, needle, retry = true) {
  const out = [];
  for (let i = hay.indexOf(needle); i >= 0 && out.length < 50; i = hay.indexOf(needle, i + 1)) out.push(i);
  return out.length || !retry ? out : occurrences(fold(hay), fold(needle), false);
}

export function rangeAt(index, at, length) {
  const range = document.createRange();
  range.setStart(...pointAt(index, at, false));
  range.setEnd(...pointAt(index, at + length, true));
  return range;
}
