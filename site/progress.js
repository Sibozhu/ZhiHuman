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

const pulse = document.querySelector("[data-pulse]");
if (pulse) {
  fetch(pulse.dataset.pulse, {
    credentials: "omit", referrerPolicy: "no-referrer", redirect: pulse.dataset.pulse.startsWith("https://script.google.com/") ? "follow" : "error",
    signal: AbortSignal.timeout(15000)
  }).then(async response => {
    if (response.status !== 200) return;
    const { until, detections, chars, activeDays } = await response.json();
    const age = Date.now() - Date.parse(until + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || !(age >= 0 && age < 7 * 86400000) ||
        ![detections, chars, activeDays].every(n => Number.isSafeInteger(n) && n > 0) ||
        detections < 100 || chars < detections || activeDays > detections) return;
    const format = n => n.toLocaleString("zh-CN");
    pulse.querySelector("[data-count]").textContent = format(detections);
    pulse.querySelector("[data-chars]").textContent = format(chars);
    pulse.querySelector("[data-active]").textContent = format(activeDays);
    pulse.querySelector("time").textContent = until + " 00:00";
    pulse.hidden = false;
  }).catch(() => {}); // Installation and examples must work independently of this service.
}
