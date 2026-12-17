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

const sampleBadge = document.querySelector(".sample-badge");
sampleBadge?.addEventListener("click", () => {
  sampleBadge.setAttribute("aria-pressed", String(sampleBadge.getAttribute("aria-pressed") !== "true"));
});

// The first figures come with the HTML. Refresh only while someone can see the counters.
// Poll start to start, never overlap slow responses and leave a gap even on a slow connection.
const pulse = document.querySelector("[data-pulse]");
if (pulse) {
  const status = pulse.querySelector("[data-status]");
  const signals = pulse.querySelector("[data-signals]");
  const mean = pulse.querySelector("[data-mean]");
  const high = pulse.querySelector("[data-high]");
  const plain = (n) => n.toLocaleString("zh-CN");
  const fields = [
    ["detections", pulse.querySelector("[data-count]"), plain],
    ["chars", pulse.querySelector("[data-chars]"), (n) => n >= 100000000 ? (n / 1e8).toLocaleString("zh-CN", { maximumFractionDigits: 1 }) + " 亿" : plain(n)],
    ["activeDays", pulse.querySelector("[data-active]"), plain],
  ];
  const valid = (t) => !!t && fields.every(([key]) => Number.isSafeInteger(t[key]) && t[key] >= 0);
  let built = null;
  try { built = JSON.parse(pulse.dataset.snapshot || "null"); } catch { /* no snapshot */ }
  if (!valid(built) || !/^\d{4}-\d{2}-\d{2}$/.test(built.at)) built = null;

  // Apply a single validated batch in the same frame. Totals may also decrease after a correction.
  function show(totals) {
    for (const [key, node, format] of fields) {
      const value = format(totals[key]);
      if (node.textContent === value) continue;
      node.style.setProperty("--digits", value.length);
      node.textContent = value;
    }
    // Never divide an old histogram by a newer detection count. Older collectors
    // and frozen totals provide the primary row only.
    if (!signals) return;
    const { detections, signal80, signalSum } = totals;
    const ready = detections > 0 && Number.isSafeInteger(signal80) && Number.isSafeInteger(signalSum) &&
      signal80 >= 0 && signal80 <= detections && signalSum >= 80 * signal80 &&
      signalSum <= 79 * detections + 21 * signal80;
    signals.hidden = !ready;
    if (ready) {
      const average = (signalSum / detections).toFixed(1);
      const ratio = (100 * signal80 / detections).toFixed(1);
      if (mean.textContent !== average) mean.textContent = average;
      if (high.textContent !== ratio) high.textContent = ratio;
    }
  }
  let lastRead = 0;
  function say(ok) {
    const text = ok ? "实时" : "暂未更新";
    if (status.textContent === text) return;
    status.classList.toggle("live", ok);
    status.textContent = text;
    const when = lastRead ? new Date(lastRead).toLocaleTimeString("zh-CN", { hour12: false }) : built?.at;
    status.title = ok ? "跟随已收到的统计更新，插件分批上报"
      : (when ? "上次读取 " + when + "，" : "") + "暂时连不上统计服务，稍后自动重试";
  }

  window.addEventListener("offline", () => say(false));
  if (window.followTotals) {
    window.followTotals("hero", pulse.querySelector("[data-count]"), values => {
      show(values);
      lastRead = Date.now();
      say(true);
    }, () => { say(false); poll(); });
  } else poll();

  function poll() {
    const opened = Date.now();
    let timer, busy = false, visible = !window.IntersectionObserver, failures = 0, next = 0;
    function schedule() {
      clearTimeout(timer);
      if (busy || document.hidden || !visible) return;
      const wait = next - Date.now();
      if (wait > 0) timer = setTimeout(schedule, wait);
      else refresh();
    }
    async function refresh() {
      busy = true;
      const start = Date.now();
      try {
        const response = await fetch(pulse.dataset.pulse, {
          cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw Error();
        const totals = await response.json();
        if (!valid(totals)) throw Error();
        show(totals);
        lastRead = Date.now();
        failures = 0;
        say(true);
        const interval = start - opened < 300000 ? 800 : 2400;
        next = Math.max(lastRead + 200, start + interval * (0.9 + Math.random() * 0.2));
      } catch {
        failures++;
        say(false);
        next = Date.now() + Math.min(60000, 5000 * 2 ** failures);
      } finally {
        busy = false;
        schedule();
      }
    }
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("pageshow", schedule);
    if (window.IntersectionObserver) {
      new IntersectionObserver((entries) => {
        visible = entries.at(-1).isIntersecting;
        schedule();
      }).observe(pulse.querySelector("[data-count]"));
    }
    schedule();
  }
}
