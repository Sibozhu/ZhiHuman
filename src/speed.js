// How fast the badges were made, from the records the model host keeps (offscreen.js `timed`). Numbers only:
// a record says how long each step took and how much text there was, never which text.
//   { site, at, chars, chunks, tokens, waitMs, loadMs, inferMs, chunkMs, totalMs, backend, half, threads,
//     page: { slotMs, readMs, beforeMs } | null }
// `page` is what the page measured before it handed the text over (Bilibili: waiting for a turn, reading subtitles).

export const BATCH_GAP_MS = 20e3; // records further apart than this belong to different batches

const n = (x) => (Number.isFinite(x) && x >= 0 ? x : 0);
// When the item entered a queue, and when its badge was there (both on the host's clock).
export const began = (r) => n(r.at) - n(r.totalMs) - n(r.page?.beforeMs);
export const whole = (r) => n(r.totalMs) + n(r.page?.beforeMs);

// The records of one site in the order they finished, cut where nothing finished for BATCH_GAP_MS.
export function batches(records, site) {
  const out = [];
  for (const r of records.filter((x) => x && x.site === site && Number.isFinite(x.at)).sort((a, b) => a.at - b.at)) {
    const last = out[out.length - 1];
    if (last && began(r) - last[last.length - 1].at < BATCH_GAP_MS) last.push(r); else out.push([r]);
  }
  return out;
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };

// One batch in figures. `wallMs`: from the first item entering a queue to the last badge.
export function summarise(batch) {
  if (!batch.length) return null;
  const start = Math.min(...batch.map(began)), end = Math.max(...batch.map((r) => r.at));
  const paged = batch.filter((r) => r.page), infer = batch.map((r) => n(r.inferMs)), chars = batch.reduce((a, r) => a + n(r.chars), 0);
  const inferSum = infer.reduce((a, b) => a + b, 0), wallMs = Math.max(0, end - start);
  return {
    count: batch.length, wallMs, chars, at: end,
    firstMs: Math.max(0, Math.min(...batch.map((r) => r.at)) - start),
    perItemMs: wallMs / batch.length,
    inferMs: mean(infer), inferMedianMs: median(infer), inferSumMs: inferSum,
    charsPerSec: inferSum > 0 ? chars / (inferSum / 1000) : 0,
    modelBusy: wallMs > 0 ? Math.min(1, inferSum / wallMs) : 0, // the share of the batch's time the model was working
    slotMs: paged.length ? mean(paged.map((r) => n(r.page.slotMs))) : null,
    readMs: paged.length ? mean(paged.map((r) => n(r.page.readMs))) : null,
    queueMs: mean(batch.map((r) => Math.max(0, whole(r) - n(r.inferMs) - n(r.loadMs) - n(r.page?.slotMs) - n(r.page?.readMs)))),
    loadMs: Math.max(...batch.map((r) => n(r.loadMs))),
    backend: batch[batch.length - 1].backend ?? null, half: batch[batch.length - 1].half ?? null, threads: batch[batch.length - 1].threads ?? null,
  };
}

export const secs = (ms) => (ms >= 9950 ? `${Math.round(ms / 1000)} 秒` : `${(ms / 1000).toFixed(1)} 秒`);
export const engineName = (s) => (s.backend === "webgpu" ? `显卡${s.half ? "(半精度)" : ""}` : s.backend === "wasm" ? `CPU ${s.threads ?? "?"} 线程` : "未知");

// What limited the batch, in a sentence a reader can act on.
export function verdict(s) {
  if (s.count < 3) return "条数太少,看不出快慢受什么限制。";
  if (s.modelBusy >= 0.8) return "这一批里模型几乎一直在算:快慢取决于这台电脑的检测速度。";
  if (s.slotMs != null && s.modelBusy < 0.5) return "这一批里模型有一半以上时间在等:快慢取决于读取字幕的节奏。";
  return "这一批里读取和检测大致各占一半时间。";
}

// The text copied for a report: tab-separated, one row per record, no titles, links or text.
export function exportText(records, version) {
  const head = ["site", "at", "chars", "chunks", "tokens", "slotMs", "readMs", "beforeMs", "waitMs", "loadMs", "inferMs", "chunkMs", "totalMs", "backend", "half", "threads"];
  const rows = records.map((r) => [r.site, new Date(n(r.at)).toISOString(), r.chars, r.chunks, r.tokens, r.page?.slotMs ?? "", r.page?.readMs ?? "", r.page?.beforeMs ?? "",
    r.waitMs, r.loadMs, r.inferMs, (r.chunkMs ?? []).join("+"), r.totalMs, r.backend ?? "", r.half ?? "", r.threads ?? ""].join("\t"));
  return [`人乎 ${version} 检测速度记录(只有耗时和字数,没有任何内容)`, head.join("\t"), ...rows].join("\n");
}
