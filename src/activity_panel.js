import { ACTIVITY, SOURCES, SIGNAL_LABELS, SIGNAL_PERIODS, activity, day, distribution } from "./activity.js";

const el = id => document.getElementById(id);
const fmt = n => n.toLocaleString("zh-CN");
const text = (id, value) => { el(id).textContent = value; };
function chart(id, days, calendar) {
  const max = Math.max(1, ...days.map(d => d.n));
  el(id).replaceChildren(...days.map(({ key, n }) => {
    const bar = document.createElement("span");
    bar.title = key + " · " + fmt(n) + " 次";
    bar.setAttribute("aria-label", bar.title);
    if (calendar) {
      bar.style.opacity = n ? .25 + .75 * Math.sqrt(n / max) : .08;
      bar.onpointerenter = () => text("foot-day", bar.title);
    } else bar.style.height = n ? Math.max(10, 100 * n / max) + "%" : "2px";
    return bar;
  }));
}

const MIN_SAMPLE = 20;
const shortDate = key => Number(key.slice(5, 7)) + "/" + Number(key.slice(8));
const percent = (n, total) => Math.round(100 * n / total);
const element = (tag, content = "") => {
  const node = document.createElement(tag);
  node.textContent = content;
  return node;
};

// Keep the controls mounted across storage events, including updates from other tabs.
function mountSignals(refresh) {
  let period = 7;
  const tabs = [...el("signal-period").querySelectorAll("button")];
  tabs.forEach((tab, i) => {
    tab.onclick = () => { period = SIGNAL_PERIODS[i]; refresh(); };
  });
  const names = ["显示为 0%", "不到一半", "至少一半"];
  const bands = SIGNAL_LABELS.map((label, i) => {
    const head = element("th", label);
    head.scope = "col";
    head.dataset.band = i;
    el("signal-head").append(head);
    const row = element("tr"), title = element("th", names[i]);
    row.dataset.band = i;
    title.scope = "row";
    if (i) title.append(element("small", " · " + label));
    const count = element("td"), share = element("td");
    row.append(title, count, share);
    el("signal-bands").append(row);
    return { row, count, share };
  });
  el("signal-progress").max = MIN_SAMPLE;

  return (data, days) => {
    const recent = days.slice(-period);
    const all = recent.reduce((total, d) => total + d.n, 0);
    const { rows, totals, n } = distribution(data, recent.map(d => d.key));
    const ready = n >= MIN_SAMPLE;
    tabs.forEach((tab, i) => tab.setAttribute("aria-pressed", period === SIGNAL_PERIODS[i]));
    text("signal-dates", shortDate(recent[0].key) + " – " + shortDate(recent.at(-1).key));
    el("signal-report").hidden = !ready;
    el("signal-empty").hidden = ready;
    el("signal-coverage").hidden = ready && all === n;
    text("signal-coverage", "近 " + period + " 天共检测 " + fmt(all) + " 次。" +
      (all > n ? "其中 " + fmt(all - n) + " 次未计入分布，可能来自旧版、其他来源或片段检测。" : ""));
    if (!ready) {
      text("signal-prompt", data.total ? "再检测 " + (MIN_SAMPLE - n) + " 次全文，就能看到分布" : "还没有检测足迹");
      el("signal-progress").value = n;
      text("signal-tip", "升级后在知乎、B 站或豆瓣完成 " + MIN_SAMPLE + " 次全文检测，就能看到 AI 信号分布。当前时段已有 " + n + " 次。");
      return;
    }
    text("signal-total", fmt(n));
    bands.forEach(({ row, count, share }, i) => {
      count.textContent = fmt(totals[i]) + " 次";
      share.textContent = percent(totals[i], n) + "%";
      row.style.setProperty("--share", 100 * totals[i] / n + "%");
    });
    // Keep platform order stable across periods and updates. Compare counts within each row.
    el("signal-rows").replaceChildren(...rows.filter(r => r.n).map(({ source, bins, n }) => {
      const row = element("tr"), title = element("th");
      row.dataset.site = source;
      title.scope = "row";
      const mark = element("strong", SOURCES[source][0]);
      mark.setAttribute("aria-hidden", "true");
      title.append(mark, SOURCES[source], element("small", fmt(n) + " 次"));
      row.append(title);
      const max = Math.max(...bins);
      bins.forEach((value, i) => {
        const cell = element("td", fmt(value) + " 次");
        cell.dataset.band = i;
        if (value === max) {
          cell.className = "win";
          cell.setAttribute("aria-label", cell.textContent + "，最多");
        }
        row.append(cell);
      });
      return row;
    }));
  };
}

export function mountActivity(clear, sharingAvailable = false) {
  const card = el("activity"), detail = el("footprint");
  let last, timer, pending;
  const signals = mountSignals(render);
  function render() {
    const data = activity(), now = new Date();
    const days = Array.from({ length: 91 }, (_, i) => {
      const key = day(now, i - 90);
      return { key, n: data.days[key] ?? 0 };
    });
    const today = fmt(days.at(-1).n);
    text("today", today);
    text("all-time", "累计 " + fmt(data.total) + " 次");
    card.setAttribute("aria-label", "今日检测 " + today + " 次，" + el("all-time").textContent + "，查看检测足迹");
    chart("week", days.slice(-7), false);
    card.hidden = false;
    if (data.total > last && !document.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      card.querySelector("svg").animate([{ transform: "scale(1)" }, { transform: "scale(1.24)" }, { transform: "scale(1)" }], 440);
    }
    last = data.total;
    if (detail.hidden) return;
    signals(data, days);
    text("foot-count", fmt(data.total));
    text("foot-chars", "共 " + fmt(data.chars) + " 字");
    const week = days.slice(-7), peak = Math.max(1, ...week.map(d => d.n));
    text("foot-week-total", "共 " + fmt(week.reduce((a, d) => a + d.n, 0)) + " 次");
    el("foot-week").replaceChildren(...week.map(({ key, n }, i) => {
      const col = document.createElement("div"), count = document.createElement("b"), bar = document.createElement("i"), label = document.createElement("span");
      count.textContent = fmt(n);
      bar.style.height = n ? Math.max(6, 100 * n / peak) + "%" : "2px";
      label.textContent = i === 6 ? "今天" : shortDate(key);
      col.title = key + " · " + fmt(n) + " 次";
      col.append(count, bar, label);
      return col;
    }));
    text("active-days", "有检测的日子 " + days.filter(d => d.n).length + " 天");
    chart("calendar", days, true);
    text("foot-start", days[0].key.slice(5));
    const resetDay = () => text("foot-day", "今天 " + today + " 次");
    el("calendar").onpointerleave = resetDay;
    resetDay();
    const used = Object.entries(SOURCES).map(([key, label]) => [label, data.sources[key] ?? 0]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
    el("sources").replaceChildren(...used.map(([label, n]) => {
      const row = document.createElement("div"), track = document.createElement("span"), fill = document.createElement("i");
      fill.style.width = 100 * n / (data.total || 1) + "%";
      track.append(fill);
      row.append(label, track, fmt(n));
      return row;
    }));
    if (!used.length) el("sources").textContent = "还没有检测记录。";
    const {manual = 0, automatic = 0} = data;
    text("foot-mode", data.total ? "主动 " + fmt(manual) + " 次 · 自动 " + fmt(automatic) + " 次" +
      (manual + automatic < data.total ? "（更早的记录没有区分）" : "") : "");
    text("foot-reuse", "另有 " + fmt(data.reuse) + " 次复用了已有结果。");
  }
  function refresh() {
    clearTimeout(timer);
    const now = new Date();
    timer = setTimeout(refresh, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now + 50);
    render();
  }
  function show(on) {
    el("main").hidden = on;
    detail.hidden = !on;
    render();
    (on ? el("foot-back") : card).focus();
    scrollTo(0, 0);
  }
  card.onclick = () => show(true);
  el("foot-back").onclick = () => show(false);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !detail.hidden) show(false); });
  el("foot-clear").onclick = () => {
    // Clearing deletes the whole outgoing queue, the post records waiting in it with the counts.
    if (confirm(sharingAvailable ? "清空本机检测足迹和全部待发送的内容？" : "清空本机检测足迹？")) clear();
  };
  window.addEventListener("storage", e => {
    if (e.key === ACTIVITY && !pending) pending = setTimeout(() => { pending = null; render(); }, 500);
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  refresh();
}
