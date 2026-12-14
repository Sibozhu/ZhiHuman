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

// The three totals on the first screen follow the collector while the page is being looked at: asked every ten
// seconds at first, every thirty after five minutes, not at all in a background tab. A change counts up to the new
// value. When the collector cannot be reached the page keeps what it has and says from when; installing and the
// examples below do not depend on it.
const pulse = document.querySelector("[data-pulse]");
if (pulse) {
  const status = pulse.querySelector("[data-status]");
  const method = document.getElementById("method");
  function openMethod() { if (method) method.open = true; }
  pulse.querySelector(".caption").addEventListener("click", openMethod);
  if (location.hash === "#method") openMethod();

  const plain = (n) => n.toLocaleString("zh-CN");
  const fields = [
    ["detections", pulse.querySelector("[data-count]"), plain],
    ["chars", pulse.querySelector("[data-chars]"), (n) => n >= 100000000 ? (n / 1e8).toLocaleString("zh-CN", { maximumFractionDigits: 1 }) + " 亿" : plain(n)],
    ["activeDays", pulse.querySelector("[data-active]"), plain],
  ];
  const valid = (t) => !!t && fields.every(([key]) => Number.isSafeInteger(t[key]) && t[key] >= 0);
  let built = null;
  try { built = JSON.parse(pulse.dataset.snapshot || "null"); } catch { /* start from a dash */ }
  if (!valid(built) || !/^\d{4}-\d{2}-\d{2}$/.test(built.at)) built = null;
  let shown = built, live = false, frame = 0;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  function show(next) {
    const from = shown;
    shown = next;
    cancelAnimationFrame(frame);
    const write = (at) => { for (const [key, node, format] of fields) node.textContent = format(at(key)); };
    if (!from || calm.matches || document.hidden || fields.every(([key]) => from[key] === next[key])) { write((key) => next[key]); return; }
    const began = performance.now();
    (function step(time) {
      const t = Math.max(0, Math.min(1, (time - began) / 900)), eased = 1 - (1 - t) ** 3;
      write((key) => Math.round(from[key] + (next[key] - from[key]) * eased));
      if (t < 1) frame = requestAnimationFrame(step);
    })(began);
  }
  function say(ok) {
    status.classList.toggle("live", ok);
    status.removeAttribute("title");
    if (ok) status.textContent = "实时";
    else if (live) status.textContent = "显示上次结果，稍后自动重试";
    else if (built) {
      // Short enough to stay on the label's line on a phone.
      status.textContent = "显示 " + Number(built.at.slice(5, 7)) + " 月 " + Number(built.at.slice(8, 10)) + " 日的数字";
      status.title = "暂时连不上统计服务，稍后自动重试";
    }
    else status.textContent = "暂时无法读取，稍后自动重试";
  }
  const opened = Date.now();
  let busy = false, timer = 0, failures = 0;
  function plan() {
    clearTimeout(timer);
    if (document.hidden) return;
    const base = failures ? Math.min(60000, 10000 * 2 ** failures) : Date.now() - opened < 300000 ? 10000 : 30000;
    timer = setTimeout(refresh, base * (0.9 + Math.random() * 0.2));
  }
  async function refresh() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const response = await fetch(pulse.dataset.pulse, {
        cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw Error();
      const totals = await response.json();
      if (!valid(totals)) throw Error();
      show(totals);
      live = true; failures = 0;
      say(true);
    } catch {
      failures++;
      say(false);
    } finally { busy = false; plan(); }
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) clearTimeout(timer); else refresh(); });
  refresh();
}
