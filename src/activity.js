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
export function record(source, chars, date = new Date(), manual = false) {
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
      data.days[today] = (data.days[today] ?? 0) + 1;
      const first = day(date, -90);
      for (const key of Object.keys(data.days)) if (key < first) delete data.days[key];
    }
    localStorage.setItem(ACTIVITY, JSON.stringify(data));
  } catch { /* Storage unavailable. Keep the model running. */ }
}
