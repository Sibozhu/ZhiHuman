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
  const count = pulse.querySelector("[data-count]");
  const status = pulse.querySelector("[data-status]");
  const method=document.getElementById("method");
  function openMethod(){ if(method) method.open=true; }
  pulse.querySelector(".caption").addEventListener("click",openMethod);
  if(location.hash==="#method")openMethod();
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
      if (![detections,chars,activeDays].every(x=>Number.isSafeInteger(x)&&x>=0)) throw Error();
      count.textContent = detections.toLocaleString("zh-CN");
      pulse.querySelector("[data-chars]").textContent = chars>=100000000 ? (chars/1e8).toLocaleString("zh-CN",{maximumFractionDigits:1})+" 亿" : chars.toLocaleString("zh-CN");
      pulse.querySelector("[data-active]").textContent = activeDays.toLocaleString("zh-CN");
      status.textContent = "每分钟刷新";
    } catch {
      status.textContent = count.textContent === "—" ? "暂时无法读取，稍后自动重试" : "显示上次结果，稍后自动重试";
    } finally { busy = false; }
  }
  refreshTotal();
  setInterval(refreshTotal, 60000);
  document.addEventListener("visibilitychange", refreshTotal);
}
