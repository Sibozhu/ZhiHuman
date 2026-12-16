import { ACTIVITY, SOURCES, activity, day } from "./activity.js";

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

export function mountActivity(clear, sharingAvailable = false) {
  const card = el("activity"), detail = el("footprint");
  let last, timer, pending;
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
    text("foot-count", fmt(data.total));
    text("foot-chars", "共 " + fmt(data.chars) + " 字");
    const week = days.slice(-7), peak = Math.max(1, ...week.map(d => d.n));
    text("foot-week-total", "共 " + fmt(week.reduce((a, d) => a + d.n, 0)) + " 次");
    el("foot-week").replaceChildren(...week.map(({ key, n }, i) => {
      const col = document.createElement("div"), count = document.createElement("b"), bar = document.createElement("i"), label = document.createElement("span");
      count.textContent = fmt(n);
      bar.style.height = n ? Math.max(6, 100 * n / peak) + "%" : "2px";
      label.textContent = i === 6 ? "今天" : Number(key.slice(5, 7)) + "/" + Number(key.slice(8));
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
