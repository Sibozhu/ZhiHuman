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
    text("foot-chars", "累计检测 " + fmt(data.chars) + " 字");
    text("active-days", "有检测的日子 " + days.filter(d => d.n).length + " 天");
    chart("calendar", days, true);
    text("foot-start", days[0].key.slice(5));
    const resetDay = () => text("foot-day", "今天 " + today + " 次");
    el("calendar").onpointerleave = resetDay;
    resetDay();
    el("sources").replaceChildren(...Object.entries(SOURCES).sort(([a], [b]) => (data.sources[b] ?? 0) - (data.sources[a] ?? 0)).map(([key, label]) => {
      const row = document.createElement("div"), track = document.createElement("span"), fill = document.createElement("i");
      const n = data.sources[key] ?? 0;
      fill.style.width = 100 * n / (data.total || 1) + "%";
      track.append(fill);
      row.append(label, track, fmt(n));
      return row;
    }));
    const {manual = 0, automatic = 0} = data;
    text("foot-mode", "主动检测 " + fmt(manual) + " 次 · 自动检测 " + fmt(automatic) + " 次" +
      (manual + automatic < data.total ? "（旧记录未分类）" : ""));
    text("foot-reuse", "缓存复用 " + fmt(data.reuse) + " 次");
    const articles = Math.floor(data.chars / 2000);
    text("foot-insight", articles ? "检测过的文字加起来，相当于约 " + fmt(articles) + " 篇两千字的文章。" : "完成检测后，这里会自动更新。");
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
    const scope = sharingAvailable ? "所有来源的本机检测足迹和待发送统计" : "所有来源的本机检测足迹";
    if (confirm("清空" + scope + "？清空后会重新计数，此操作无法撤销。")) clear();
  };
  window.addEventListener("storage", e => {
    if (e.key === ACTIVITY && !pending) pending = setTimeout(() => { pending = null; render(); }, 500);
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  refresh();
}
