// One writer per site and document, including extensions in separate isolated worlds.
// Only liveness crosses worlds. Page events are untrusted and never carry commands,
// text, scores, or permission to do work.
export const PROCESSING = "…";

// Keep the same graphic through queue, fetch and inference. The parent owns the
// accessible stage description. A score suffix remains typographic punctuation.
export function paintLabel(node, label) {
  if (label !== PROCESSING) {
    if (node.textContent !== label || node.firstElementChild) node.textContent = label;
    return;
  }
  if (node.firstElementChild?.hasAttribute("data-zh-dots")) return;
  const svg = name => node.ownerDocument.createElementNS("http://www.w3.org/2000/svg", name);
  const dots = svg("svg");
  dots.setAttribute("data-zh-dots", "");
  dots.setAttribute("aria-hidden", "true");
  dots.setAttribute("viewBox", "0 0 20 8");
  dots.setAttribute("width", "20");
  dots.setAttribute("height", "8");
  dots.style.cssText = "display:block;width:20px;height:8px;flex:none;pointer-events:none";
  for (let i = 0; i < 3; i++) {
    const dot = svg("circle");
    dot.setAttribute("cx", 3 + 7 * i);
    dot.setAttribute("cy", 4);
    dot.setAttribute("r", 2.25);
    dot.setAttribute("fill", "currentColor");
    dot.setAttribute("opacity", [0.45, 0.72, 1][i]);
    dots.append(dot);
  }
  node.replaceChildren(dots);
}

// 「有人申诉」 beside a score (spec 12.2): someone appealed this post on the website. A small link inside the badge,
// not an <a href> in the platform's page: a click is handed to the extension, whose background opens the appeal
// page itself, so the page's own scripts neither see nor redirect it. It changes nothing about the score.
// The words are the shared module's (src/appeal_rules.js TEXT.appealed, TEXT.appealedTip; a test holds them equal).
export const APPEALED = "有人申诉";
export const APPEALED_TIP = "有读者认为这篇被误报，点开看申诉和投票（人乎不对申诉做评价）";
export function appealLink(doc, link, className) {
  const a = doc.createElement("span");
  a.className = className; a.setAttribute("role", "link"); a.tabIndex = 0;
  a.dataset.link = link; a.textContent = APPEALED; a.title = APPEALED_TIP;
  return a;
}

// The one-click appeal beside a finished score on a card (decision 21), made by the model host and opened by the
// background (which checks it again) on the website's submit page, where nothing is sent until the reader confirms.
// Like 「有人申诉」 it is no <a href>, and its address stays with the content script, out of the page's DOM. A click
// on it is neither the card's link nor a reader's click on the post. Its label and tip are the shared module's
// words (TEXT.appealButton, TEXT.appealGoTip; a test holds them equal); what it shows is shorter (attachOffer).
export const APPEAL_GO = "认为误报？去申诉";
export const APPEAL_GO_TIP = "打开人乎网站的提交页：先给你看将要发送的帖子链接、开头一段摘录和分数，你确认后才会发送";

// The two entries of a badge, the same on every platform and page (知乎 cards, answers and column titles, B 站 covers
// and video titles, 豆瓣 lists and reviews; the owner's decisions of 12-15, design A). One function draws them all, so
// that no page has an entry another lacks:
//   「有人申诉」 (`appeal`, the post's appeal page, or null) stays in the badge, always, as quiet text;
//   the one-click appeal (`offer`, true when the card has one) is a small chip outside the badge's box, toward the
//   card's inside (`side`: "start" to the left of a right-aligned badge, "end" to the right), hidden until the
//   pointer rests on the badge for 150 ms or the keyboard is on it, and kept 300 ms after the pointer leaves
//   (static/badge-offer.css). It reads 「申诉」, or 「我也申诉」 beside 「有人申诉」; its label and tip keep the shared
//   words (TEXT.appealButton, TEXT.appealGoTip). A touch-only device shows it always, as a small chip.
// The badge's own box is never the entry's: a click anywhere on it is the badge's (highlights on 知乎). `prefix` keeps
// each platform's class names (zhai-, zhb-, zh-douban-), which its click handler looks for. A badge that takes no
// focus of its own is given it while it has a chip, so that the keyboard reaches the chip; Escape on the chip goes
// back to the badge.
export const OFFER_SHORT = "申诉";
export const OFFER_AGAIN = "我也申诉";
export function attachOffer(badge, { prefix, appeal = null, offer = false, side = "end" }) {
  const doc = badge.ownerDocument;
  const appealClass = `${prefix}-appeal`, offerClass = `${prefix}-offer`;
  let seen = badge.querySelector(`:scope > .${appealClass}`), chip = badge.querySelector(`:scope > .${offerClass}`);
  if (seen && seen.dataset.link !== appeal) { seen.remove(); seen = null; }
  if (appeal && !seen) { seen = appealLink(doc, appeal, appealClass); seen.classList.add("zh-seen"); }
  if (seen && seen.parentElement !== badge) badge.append(seen);
  if (!offer) {
    chip?.remove();
    delete badge.dataset.zhSide;
    // Only the focus given for the chip goes with it: a badge that is a button (知乎, a failed 豆瓣 card) keeps its own.
    if (badge.dataset.zhFocus) { delete badge.dataset.zhFocus; if (badge.getAttribute("role") !== "button") badge.removeAttribute("tabindex"); }
    return;
  }
  if (!chip) {
    chip = doc.createElement("span");
    chip.className = `${offerClass} zh-chip`; chip.setAttribute("role", "link"); chip.tabIndex = 0;
    chip.setAttribute("aria-label", APPEAL_GO); chip.title = APPEAL_GO_TIP;
    chip.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); chip.parentElement?.focus(); } });
  }
  const words = seen ? OFFER_AGAIN : OFFER_SHORT;
  if (chip.textContent !== words) chip.textContent = words;
  if (chip.parentElement !== badge || chip.nextSibling) badge.append(chip); // last, after 「有人申诉」
  badge.dataset.zhSide = side === "start" ? "start" : "end";
  if (!badge.hasAttribute("tabindex")) { badge.tabIndex = 0; badge.dataset.zhFocus = "1"; }
}

export function previewLabel(pct, interrupted = false, excerpt = false) {
  return (excerpt ? "摘要 " : "") + (interrupted ? "仅开头 " : "") + pct + "% AI" + (interrupted ? "" : PROCESSING);
}

export function badgeOwner(doc, site, changed) {
  const prefix = "zhihuman:" + site;
  const probe = prefix + ":owner", readyProbe = prefix + ":ready", available = prefix + ":available";
  let active = false, ready = false, stopped = false, timer;
  function listen(event) {
    if (!active) return;
    if (event.type === readyProbe && !ready) {
      active = false;
      changed(false);
      retry();
    } else event.preventDefault();
  }
  // Poll only a standby instance, in case an extension was unloaded without cleanup.
  function retry() {
    clearTimeout(timer);
    if (!active && !stopped) timer = setTimeout(claim, 3000);
  }
  function claim() {
    if (active || stopped) return;
    if (doc.dispatchEvent(new Event(ready ? readyProbe : probe, { cancelable: true }))) {
      active = true;
      changed(true);
    }
    retry();
  }
  const announce = () => doc.dispatchEvent(new Event(available));
  doc.addEventListener(probe, listen);
  doc.addEventListener(readyProbe, listen);
  doc.addEventListener(available, claim);
  return {
    get active() { return active; },
    start: claim,
    ready(value) {
      if (stopped || ready === value) return;
      ready = value;
      if (!active && ready) claim();
      else if (active && !ready) announce();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      doc.removeEventListener(probe, listen);
      doc.removeEventListener(readyProbe, listen);
      doc.removeEventListener(available, claim);
      if (active) { active = false; changed(false); announce(); }
    },
  };
}
