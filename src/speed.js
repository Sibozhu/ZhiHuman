// How fast the badges were made, from the records the model host keeps (offscreen.js `timed`). Numbers only:
// a record says how long each step took and how much text there was, never which text.
//   { site, at, chars, chunks, tokens, waitMs, loadMs, inferMs, chunkMs, totalMs, backend, half, threads,
//     load, page: { lineMs, slotMs, readMs, beforeMs } | null }
// `page` measures the page queue, the site gate and the read, when applicable. `load` identifies each page load.

export const BATCH_GAP_MS = 20e3; // records further apart than this belong to different batches

const n = (x) => (Number.isFinite(x) && x >= 0 ? x : 0);
// A record this code can show. Anything else in storage (damaged, or written by another version) is dropped.
export const valid = (r) => !!r && typeof r === "object" && ["bili", "zhihu", "douban"].includes(r.site) && Number.isFinite(r.at) && Number.isFinite(r.totalMs) && Number.isFinite(r.inferMs)
  && (r.chunkMs == null || Array.isArray(r.chunkMs)) && (r.page == null || typeof r.page === "object");
// The steps of one record, which add up to `whole`: in the page's line, waiting for a turn, reading, waiting for the model, the model.
export function steps(r) {
  const lineMs = n(r.page?.lineMs), slotMs = n(r.page?.slotMs), readMs = n(r.page?.readMs), inferMs = n(r.inferMs), loadMs = n(r.loadMs);
  return { lineMs, slotMs, readMs, inferMs, loadMs, queueMs: Math.max(0, whole(r) - lineMs - slotMs - readMs - inferMs - loadMs) };
}
// When the item entered a queue, and when its badge was there (both on the host's clock).
export const began = (r) => n(r.at) - n(r.totalMs) - n(r.page?.beforeMs);
export const whole = (r) => n(r.totalMs) + n(r.page?.beforeMs);
// When its first badge was there: the partial result of a text scored in two turns (`partMs`), otherwise the result.
export const firstBadge = (r) => began(r) + n(r.page?.beforeMs) + (Number.isFinite(r.partMs) ? n(r.partMs) : n(r.totalMs));

// The records of one site in the order they finished, cut where nothing finished for BATCH_GAP_MS.
export function batches(records, site) {
  const out = [], latest = new Map();
  for (const r of records.filter((x) => valid(x) && x.site === site).sort((a, b) => a.at - b.at)) {
    const last = latest.get(r.load), prev = last?.at(-1);
    if (prev && began(r) - prev.at < BATCH_GAP_MS) last.push(r);
    else { const batch = [r]; latest.set(r.load, batch); out.push(batch); }
  }
  return out.sort((a, b) => a.at(-1).at - b.at(-1).at);
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };

// One batch in figures. `wallMs`: from the first item entering a queue to the last badge.
export function summarise(batch) {
  if (!batch.length) return null;
  const start = Math.min(...batch.map(began)), end = Math.max(...batch.map((r) => r.at));
  const paged = batch.filter((r) => r.page), slots = paged.filter((r) => Number.isFinite(r.page.slotMs));
  const reads = paged.filter((r) => Number.isFinite(r.page.readMs));
  const computed = batch.filter((r) => !r.reuse), infer = computed.map((r) => n(r.inferMs));
  const chars = computed.reduce((a, r) => a + n(r.chars), 0);
  const inferSum = infer.reduce((a, b) => a + b, 0), wallMs = Math.max(0, end - start);
  return {
    count: batch.length, wallMs, chars, at: end,
    badgeMedianMs: median(batch.map(r => firstBadge(r) - began(r))),
    wholeMedianMs: median(batch.map(whole)),
    completedIn5s: batch.filter((r) => r.at - start <= 5000).length,
    reused: batch.length - computed.length,
    firstMs: Math.max(0, Math.min(...batch.map(firstBadge)) - start),
    allFirstMs: Math.max(0, Math.max(...batch.map(firstBadge)) - start), // every item has a badge, partial or not
    staged: batch.some((r) => Number.isFinite(r.partMs)),
    perItemMs: wallMs / batch.length,
    inferMs: mean(infer), inferMedianMs: median(infer), inferSumMs: inferSum,
    charsPerSec: inferSum > 0 ? chars / (inferSum / 1000) : 0,
    modelBusy: wallMs > 0 ? Math.min(1, inferSum / wallMs) : 0, // the share of the batch's time the model was working
    lineMs: paged.length ? mean(paged.map((r) => n(r.page.lineMs))) : null,
    slotMs: slots.length ? mean(slots.map((r) => n(r.page.slotMs))) : null,
    readMs: reads.length ? mean(reads.map((r) => n(r.page.readMs))) : null,
    queueMs: mean(batch.map((r) => steps(r).queueMs)),
    loadMs: Math.max(...batch.map((r) => n(r.loadMs))),
    backend: batch[batch.length - 1].backend ?? null, half: batch[batch.length - 1].half ?? null, threads: batch[batch.length - 1].threads ?? null,
  };
}

export const secs = (ms) => (ms >= 9950 ? `${Math.round(ms / 1000)} 秒` : `${(ms / 1000).toFixed(1)} 秒`);
export const engineName = (s) => (s.backend === "webgpu" ? `显卡${s.half ? "(半精度)" : ""}` : s.backend === "wasm" ? `CPU ${s.threads ?? "?"} 线程` : "未知");

// What limited the batch, in a sentence a reader can act on.
export function verdict(s, site) {
  const read = site === "douban" ? "读取长评" : "读取字幕";
  if (s.reused === s.count) return "这一批沿用了已有结果。";
  if (s.count < 3) return "条数太少,看不出快慢受什么限制。";
  if (s.loadMs >= 0.5 * s.wallMs) return "这一批大部分时间花在加载模型上,只有刚启动后的第一批会这样。";
  if (site === "bili" && n(s.lineMs) + n(s.slotMs) > Math.max(s.inferMs, s.queueMs, n(s.readMs))) {
    return "等待主要发生在排队和等待读取名额时。鼠标停在感兴趣的封面上，会优先读取字幕。";
  }
  if (s.modelBusy >= 0.8) return "这一批里模型几乎一直在算:快慢取决于这台电脑的检测速度。";
  if (site === "douban" && s.queueMs > Math.max(s.inferMs, n(s.lineMs), n(s.slotMs) + n(s.readMs))) return "这一批主要在等共享模型处理队列。";
  if (s.modelBusy < 0.5) return s.slotMs != null ? `这一批里模型有一半以上时间在等。快慢取决于${read}的节奏。` : "这一批里模型大部分时间空闲:快慢取决于内容出现的节奏,不是检测速度。";
  return s.slotMs != null ? "这一批里读取和检测大致各占一半时间。" : "这一批里模型约有一半时间在算。";
}

export function biliReadSummary(r) {
  if (!r?.total) return "";
  const rate = (100 * r.refused / r.total).toFixed(1);
  return `B 站本次会话读取 ${r.total} 次，遭拒或限流 ${r.refused} 次（${rate}%），其他失败 ${r.errors} 次，跳过 ${r.skipped} 次，加速读取 ${r.fast} 次。`
    + (r.cautious ? "最近一次读取后已进入保守模式。" : "");
}

// The text copied for a report: tab-separated, one row per record, no titles, links or text.
export function exportText(all, version, doubanReads, biliReads) {
  const records = all.filter(valid);
  const head = ["site", "at", "chars", "chunks", "tokens", "load", "lineMs", "slotMs", "readMs", "beforeMs", "waitMs", "loadMs", "inferMs", "chunkMs", "partMs", "totalMs", "backend", "half", "threads", "reuse"];
  const rows = records.map((r) => [r.site, new Date(n(r.at)).toISOString(), r.chars, r.chunks, r.tokens, r.load ?? "", r.page?.lineMs ?? "", r.page?.slotMs ?? "", r.page?.readMs ?? "", r.page?.beforeMs ?? "",
    r.waitMs, r.loadMs, r.inferMs, (r.chunkMs ?? []).join("+"), r.partMs ?? "", r.totalMs, r.backend ?? "", r.half ?? "", r.threads ?? "", r.reuse ?? ""].join("\t"));
  const note = doubanReads?.total ? ` | 豆瓣本次会话读取 ${doubanReads.total} 次，遭拒或限流 ${doubanReads.refused} 次` : "";
  const bili = biliReadSummary(biliReads);
  return [`人乎 ${version} 检测速度记录（不含检测内容或链接）${note}${bili ? " | " + bili : ""}`, head.join("\t"), ...rows].join("\n");
}
