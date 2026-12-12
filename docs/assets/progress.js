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
