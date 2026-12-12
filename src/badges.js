// One writer per site and document, including extensions in separate isolated worlds.
// Only liveness crosses worlds. Page events are untrusted and never carry commands,
// text, scores, or permission to do work.
export const PROCESSING = "…";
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
