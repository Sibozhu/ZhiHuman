for (const board of document.querySelectorAll("[data-progress-board]")) {
  const filters = board.querySelector("[data-filters]");
  const buttons = filters.querySelectorAll("[data-filter]");
  const rows = board.querySelectorAll("[data-track]");
  filters.hidden = false;
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const filter = button.dataset.filter;
      for (const choice of buttons) choice.setAttribute("aria-pressed", String(choice === button));
      for (const row of rows) row.hidden = filter !== "all" && row.dataset.track !== filter;
    });
  }
}

const dialog = document.querySelector(".shot-dialog");
if (dialog?.showModal) {
  const image = dialog.querySelector("img");
  for (const link of document.querySelectorAll("[data-shot]")) {
    link.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      image.src = link.href;
      image.alt = link.querySelector("img").alt;
      dialog.showModal();
      dialog.scrollLeft = link.href.endsWith("zhihu-preview.webp") ? dialog.scrollWidth : 0;
    });
  }
}

for (const gallery of document.querySelectorAll(".gallery")) {
  const tabs = gallery.querySelectorAll("[data-example]");
  const panels = gallery.querySelectorAll("[data-panel]");
  function select(tab) {
    for (const button of tabs) button.setAttribute("aria-pressed", String(button === tab));
    for (const panel of panels) panel.hidden = panel.dataset.panel !== tab.dataset.example;
  }
  for (const tab of tabs) tab.addEventListener("click", () => select(tab));
  gallery.querySelector(".example-tabs").hidden = false;
  select(tabs[0]);
}

// Community totals. The section stays hidden until real numbers have arrived, and it never shows an error:
// installing and the examples above do not depend on the statistics service being reachable.
const pulse = document.querySelector("[data-pulse]");
if (pulse) {
  const method = document.getElementById("method");
  const fill = (name, text) => { pulse.querySelector("[data-" + name + "]").textContent = text; };
  let busy = false;
  async function refreshTotal() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const response = await fetch(pulse.dataset.pulse, {
        credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
        redirect: pulse.dataset.pulse.startsWith("https://script.google.com/") ? "follow" : "error",
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw Error();
      const { detections, chars, activeDays } = await response.json();
      if (![detections, chars, activeDays].every(x => Number.isSafeInteger(x) && x >= 0)) throw Error();
      fill("count", detections.toLocaleString("zh-CN"));
      fill("chars", chars >= 100000000 ? (chars / 1e8).toLocaleString("zh-CN", { maximumFractionDigits: 1 }) + " 亿" : chars.toLocaleString("zh-CN"));
      fill("active", activeDays.toLocaleString("zh-CN"));
      if (pulse.hidden) {
        pulse.hidden = false;
        if (location.hash === "#method") { method.open = true; method.scrollIntoView(); }
      }
    } catch { /* Keep what is shown, or stay hidden. The next round tries again. */ }
    finally { busy = false; }
  }
  refreshTotal();
  setInterval(refreshTotal, 60000);
  document.addEventListener("visibilitychange", refreshTotal);
}
