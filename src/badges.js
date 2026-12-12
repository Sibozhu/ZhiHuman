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
