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

// The two places an appeal starts from, on a card. Neither is an <a href> in the platform's page: a click is handed
// to the extension, whose background opens the page itself, so the page's own scripts neither see nor redirect it,
// and the address stays with the content script, out of the page's DOM. Neither changes anything about the score.
// 「有人申诉」 (spec 12.2): someone appealed this post on the website; it opens the post's appeal page, where one can
// vote and appeal again. The words are the shared module's (src/appeal_rules.js TEXT.appealed, TEXT.appealedTip; a
// test holds them equal).
export const APPEALED = "有人申诉";
export const APPEALED_TIP = "看读者的申诉和投票";
// The one-click appeal beside a finished score (decision 21), made by the model host and opened by the background
// (which checks it again) on the website's submit page, where nothing is sent until the reader confirms. A click on
// it is neither the card's link nor a reader's click on the post. Its label and tip are the shared module's words
// (TEXT.appealButton, TEXT.appealGoTip; a test holds them equal); what it shows is shorter (OFFER_SHORT).
export const APPEAL_GO = "认为误报？去申诉";
export const APPEAL_GO_TIP = "打开人乎网站的提交页：先给你看将要发送的帖子链接、开头一段摘录和分数，你确认后才会发送";
export const OFFER_SHORT = "申诉";

// The appeal entry of a badge, the same on every platform and page (知乎 cards, answers and column titles, B 站 covers
// and video titles, 豆瓣 lists and reviews; the owner's decisions of 12-15, design A, and of 12-16). One function draws
// it, so that no page has an entry another lacks. At rest a badge is its score and nothing else: nothing on it says
// whether the post was appealed. On it there is at most one entry, a small chip outside the badge's box, toward the
// card's inside (`side`: "start" to the left of a right-aligned badge, "end" to the right), hidden until the pointer
// rests on the badge for 150 ms or the keyboard is on it, and kept 300 ms after the pointer leaves
// (static/badge-offer.css). A touch-only device shows it always, as a small chip after the score. It is
//   「有人申诉」 (`${prefix}-appeal`) for a post on the board (`appeal`, its appeal page), whether or not the card has
//   a one-click appeal, or else
//   「申诉」 (`${prefix}-offer`) when the card has a one-click appeal (`offer`).
// The badge's own box is never the entry's: a click anywhere on it is the badge's (highlights on 知乎). `prefix` keeps
// each platform's class names (zhai-, zhb-, zh-douban-), which its click handler looks for. A badge that takes no
// focus of its own is given it while it has a chip, so that the keyboard reaches the chip; Escape on the chip goes
// back to the badge.
export function attachOffer(badge, { prefix, appeal = null, offer = false, side = "end" }) {
  const doc = badge.ownerDocument;
  const appealClass = `${prefix}-appeal`, offerClass = `${prefix}-offer`;
  const want = appeal ? appealClass : offer ? offerClass : null;
  let chip = null;
  for (const e of badge.querySelectorAll(`:scope > .${appealClass}, :scope > .${offerClass}`)) {
    if (!chip && want && e.classList.contains(want) && (want === offerClass || e.dataset.link === appeal)) chip = e;
    else e.remove();
  }
  if (!want) {
    delete badge.dataset.zhSide;
    // Only the focus given for the chip goes with it: a badge that is a button (知乎, a failed 豆瓣 card) keeps its own.
    if (badge.dataset.zhFocus) { delete badge.dataset.zhFocus; if (badge.getAttribute("role") !== "button") badge.removeAttribute("tabindex"); }
    return;
  }
  if (!chip) {
    chip = doc.createElement("span");
    chip.className = `${want} zh-chip`; chip.setAttribute("role", "link"); chip.tabIndex = 0;
    if (appeal) { chip.dataset.link = appeal; chip.textContent = APPEALED; chip.title = APPEALED_TIP; }
    else { chip.textContent = OFFER_SHORT; chip.setAttribute("aria-label", APPEAL_GO); chip.title = APPEAL_GO_TIP; }
    chip.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); chip.parentElement?.focus(); } });
  }
  if (chip.parentElement !== badge || chip.nextSibling) badge.append(chip); // last, after the score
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
