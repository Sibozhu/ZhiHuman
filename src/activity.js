// Only the shared model host writes. Panels observe storage changes, including clears.
export const ACTIVITY = "activity-v1";
export const SOURCES = { zhihu: "知乎", bili: "B 站", douban: "豆瓣", web: "其他网页", input: "粘贴 / PDF" };
export function sourceOf(source) {
  if (source === "subtitles") return "bili";
  if (source === "paste" || source?.startsWith("pdf")) return "input";
  return source === "douban" || source === "zhihu" ? source : "web";
}

// Local calendar days, also across daylight saving changes.
export function day(date, offset = 0) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, "0")).join("-");
}
export function activity() {
  try {
    const data = JSON.parse(localStorage.getItem(ACTIVITY));
    if (data?.days && data.sources) return data;
  } catch { /* A missing record must never block detection. */ }
  return { total: 0, chars: 0, reuse: 0, days: {}, sources: {} };
}
export const SIGNAL_SITES = ["zhihu", "bili", "douban"];
export const SIGNAL_LABELS = ["0%", "1–49%", "50–100%"];
export const SIGNAL_PERIODS = [7, 28];

// The model host already knows the displayed (rounded) percentage. Keep only three
// counters per platform and local day, separate from every outgoing payload.
function countsFor(row) {
  return Array.isArray(row) && row.length === 3 && row.every(n => Number.isSafeInteger(n) && n >= 0)
    ? row : [0, 0, 0];
}

function addSignal(data, source, date, today, pct) {
  const oldest = day(date, 1 - SIGNAL_PERIODS.at(-1));
  const days = data.signals ?? {};
  for (const key of Object.keys(days)) if (key < oldest) delete days[key];
  if (!SIGNAL_SITES.includes(source) || !Number.isInteger(pct) || pct < 0 || pct > 100) return;
  const row = days[today] ?? {};
  const counts = countsFor(row[source]);
  counts[pct === 0 ? 0 : pct < 50 ? 1 : 2]++;
  row[source] = counts;
  days[today] = row;
  data.signals = days;
}

export function distribution(data, dates) {
  const totals = [0, 0, 0];
  const rows = SIGNAL_SITES.map(source => {
    const bins = [0, 0, 0];
    for (const key of dates) {
      countsFor(data.signals?.[key]?.[source]).forEach((n, i) => {
        bins[i] += n;
        totals[i] += n;
      });
    }
    return { source, bins, n: bins.reduce((a, b) => a + b, 0) };
  });
  return { rows, totals, n: totals.reduce((a, b) => a + b, 0) };
}

export function record(source, chars, date = new Date(), manual = false, fullPct = null) {
  try {
    if (source === "clear") { localStorage.removeItem(ACTIVITY); return; }
    const data = activity();
    if (source === "reuse") data.reuse++;
    else {
      if (!Object.hasOwn(SOURCES, source) || !Number.isSafeInteger(chars) || chars <= 0) return;
      const today = day(date);
      const kind = manual ? "manual" : "automatic";
      data[kind] = (data[kind] ?? 0) + 1;
      data.total++;
      data.chars += chars;
      data.sources[source] = (data.sources[source] ?? 0) + 1;
      // Every day is kept (the owner, 2026-12-16); the panel shows the last 13 weeks of them.
      data.days[today] = (data.days[today] ?? 0) + 1;
      try { addSignal(data, source, date, today, fullPct); } catch { /* Keep the original totals even after a damaged local entry. */ }
    }
    localStorage.setItem(ACTIVITY, JSON.stringify(data));
  } catch { /* Storage unavailable. Keep the model running. */ }
}
