// The model host's end of the badges on list pages (zhihu cards, Bilibili video covers): content scripts send texts
// over a port, this scores them one at a time on the shared worker and sends back a small summary per card.
// One instance per site: `name` is the port's name, `jobPrefix` marks its jobs on the worker.
import { makeChunks } from "./chunk.js";
import { countTextChars, MIN_TEXT_CHARS, SHORT_TEXT_LABEL, shortTextMessage } from "./text_length.js";
import { describeMatch } from "./allowlist.js";
import { sentenceLevel } from "./score_summary.js";
import { hanShare } from "./language.js";

const CHUNK = 800;
const CACHE_MAX = 500;
export const SOME_PCT = 10; // share of flagged text at which a card not judged AI is still marked amber (this extension's own cut-off)
// A card key ("answer:123", "article:456") as the allowlist files the same content.
const allowKey = (key) => { const m = /^(answer|article):(\d+)$/.exec(key); return m ? `zhihu-${m[1]}:${m[2]}` : null; };

export function initFeed({ name = "zhihu-feed", jobPrefix = "feed:", tabsUrl = "https://www.zhihu.com/*", allowQuery = (key, meta) => ({ key: allowKey(key), author: typeof meta.author === "string" ? meta.author : null, published: meta.published ?? null }), remember = null, gate = null, ensureWorker, postToWorker, chunkStats, thresholds, isEnabled, highlightsOn, onStats, bilingual, minHan = 0.1, nonChineseTip = "这段文字基本不是中文,当前模型只适用于中文,没有检测。", disabledTip, disabledReason, allowlist, allowLink, onActivity, onTiming, staged = false, restDelayMs = 150 }) {
  const ports = new Set();
  const queue = [];           // { port, key, chunks }
  const cache = new Map();    // key|length -> { result, flagged }: the summary, and the flagged sentences for highlighting
  let current = null, seq = 0, loads = 0;
  // `staged`: a text of several chunks is scored in two turns. Its first chunk goes ahead of everything, and the page
  // gets a result marked `partial`; the remaining chunks wait in `rest` until no first chunk is waiting, and then
  // the result of the whole text follows. A screenful of badges is there sooner, for the same work in total.
  // The rest is scored a chunk at a turn, so that a first chunk never waits for more than one. A rest is not started
  // until `restDelayMs` after the last first chunk came back: the page sends its next text in answer to that result.
  const rest = [];
  let lastFirst = -Infinity, restTimer = null;
  // `remember` ({ load, save, ttlMs, max }) keeps summaries by key across restarts of the host, so a page can ask
  // what is already known before it fetches a text again. Entries: { result, at } or { status, at } (nothing to score).
  const known = remember ? new Map(Object.entries(remember.load() ?? {})) : null;
  const recall = (key) => { const e = known?.get(key); return e && Date.now() - e.at < (e.status ? remember.statusTtlMs : remember.ttlMs) ? e : null; };
  function keep(key, entry) {
    if (!known) return;
    known.delete(key); known.set(key, { ...entry, at: Date.now() });
    while (known.size > remember.max) known.delete(known.keys().next().value);
    remember.save(Object.fromEntries(known));
  }

  function summarise(results) {
    const tot = { chars: 0, weakChars: 0, strongChars: 0, sents: 0, flagged: 0, strong: 0 };
    let tokens = 0, pAiSum = 0;
    for (const r of results) {
      const st = chunkStats(r);
      for (const k of Object.keys(tot)) tot[k] += st[k];
      tokens += r.bodyTokens; pAiSum += r.pAi * r.bodyTokens;
    }
    const { ai } = thresholds();
    const pAi = pAiSum / Math.max(1, tokens), pct = Math.round((100 * (tot.weakChars + tot.strongChars)) / Math.max(1, tot.chars));
    return { ...tot, pct, pAi, aiThr: ai, level: pAi >= ai ? "ai" : pct >= SOME_PCT ? "some" : "clear" };
  }
  // The flagged sentences in reading order, as text: the card script finds them in the page itself.
  function flaggedOf(chunks, results) {
    const { token, strong } = thresholds(), out = [];
    results.forEach((r, i) => {
      for (const x of r?.sentences ?? []) {
        const level = sentenceLevel(x.mean, token, strong);
        if (level === "weak" || level === "strong") out.push({ text: chunks[i].slice(x.s, x.e), level });
      }
    });
    return out;
  }
  const settings = (enabled = isEnabled(), tip = disabledTip?.() ?? null, reason = disabledReason?.() ?? null) =>
    ({ enabled, tip, reason, highlights: highlightsOn?.() !== false });
  // A staged text whose first chunk has been answered and whose whole result is still to come.
  const halfDone = (is) => [current, ...rest].find((j) => j && j.results?.[0] && (j !== current || j.from > 0) && !j.detail && is(j)) ?? null;
  const send = (port, m) => { try { port.postMessage(m); } catch { /* tab gone */ } };

  async function next() {
    if (current || !(queue.length || rest.length)) return;
    // Switched off: what was not started is handed back. A text whose first chunk has been answered is always finished
    // (two chunks at most), whether or not detection is still on or its tab still there: the page was promised the
    // whole result, and what is remembered spares Bilibili a second reading.
    if (!isEnabled()) { for (const q of queue.splice(0)) send(q.port, { type: "hold", key: q.key }); if (!rest.length) return; }
    onActivity?.();
    const second = !queue.length;
    if (second) {
      const wait = lastFirst + restDelayMs - performance.now();
      if (wait > 0) { clearTimeout(restTimer); restTimer = setTimeout(next, wait); return; }
    }
    const item = second ? rest.shift() : queue.shift();
    if (!second && !ports.has(item.port)) return next();
    const split = staged && !item.detail && item.chunks.length > 1;
    // `from`, `to`: the chunks of this turn.
    current = second ? { ...item, id: `${jobPrefix}${++seq}`, from: item.to, to: item.to + 1 }
      : { ...item, id: `${jobPrefix}${++seq}`, results: [], startedAt: performance.now(), chunkMs: [], from: 0, to: split ? 1 : item.chunks.length };
    const mine = current;
    try { await ensureWorker(); if (!second) mine.loadedAt = performance.now(); }
    catch (e) { if (current === mine) { current = null; send(item.port, second ? { type: "partial-final", key: item.key } : { type: "error", key: item.key, message: `模型加载失败:${e.message}` }); } return next(); }
    if (current !== mine) return;
    if (!second) send(item.port, { type: "running", key: item.key });
    postToWorker({ type: "score", job: current.id, chunks: current.chunks.slice(current.from, current.to), textType: current.textType });
  }

  // Worker messages for feed jobs. Returns true when the message belonged to the feed.
  function onWorkerMessage(m) {
    if (typeof m.job !== "string" || !m.job.startsWith(jobPrefix)) return false;
    if (!current || m.job !== current.id) return true;
    if (m.type === "chunk") { current.results[current.from + m.index] = m.result; current.chunkMs[current.from + m.index] = Number(m.ms) || 0; }
    else {
      const c = current; current = null;
      if (m.type === "done" && c.to < c.chunks.length && c.from > 0) rest.unshift(c); // one more chunk of a rest: on with the same text
      else if (m.type === "done" && c.to < c.chunks.length) {
        // The first turn of a staged text: a result from its first chunk now, the rest later.
        lastFirst = performance.now();
        if (c.results[0]) { send(c.port, { type: "result", key: c.key, partial: true, result: summarise([c.results[0]]) }); rest.push({ ...c, partAt: performance.now() }); }
        else send(c.port, { type: "error", key: c.key, message: "模型没有返回结果" });
      } else if (m.type === "done") {
        const entry = { result: summarise(c.results.filter(Boolean)), flagged: flaggedOf(c.chunks, c.results) };
        cache.set(c.cacheKey, entry);
        keep(c.key, { result: entry.result, used: c.used });
        while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
        send(c.port, c.detail ? { type: "detail", key: c.key, ...entry } : { type: "result", key: c.key, result: entry.result });
        // How long it took, in numbers only: nothing that says which text it was.
        try {
          const done = performance.now(), ms = (x) => Math.max(0, Math.round(x));
          if (!c.quiet) onTiming?.({ at: Date.now(), load: c.load, chars: c.used, chunks: c.chunks.length, tokens: c.results.reduce((n, r) => n + (r?.tokens ?? 0), 0),
            waitMs: ms(c.startedAt - c.queuedAt), loadMs: ms((c.loadedAt ?? c.startedAt) - c.startedAt), inferMs: ms(c.chunkMs.reduce((a, b) => a + (b || 0), 0)),
            chunkMs: c.chunkMs.map(ms), totalMs: ms(done - c.queuedAt), ...(c.partAt ? { partMs: ms(c.partAt - c.queuedAt) } : {}), page: c.timing ?? null });
        } catch { /* the statistics are not worth a failed result */ }
      } else if (c.from > 0) send(c.port, { type: "partial-final", key: c.key }); // the rest could not be scored: the result of the first chunk stands
      else if (m.type === "error") send(c.port, { type: "error", key: c.key, message: m.message });
      next();
    }
    return true;
  }

  // The worker was terminated: the job in flight is lost.
  function onWorkerReset() {
    // A text whose first chunk has been answered goes back in line for its rest; the worker is started again for it.
    if (current) { if (current.from > 0 && !current.again) rest.unshift({ ...current, to: current.from, again: true }); else if (current.from > 0) send(current.port, { type: "partial-final", key: current.key }); else send(current.port, { type: "error", key: current.key, message: "推理线程已重置" }); current = null; }
    next();
  }

  // With no arguments, the current state is read from the callbacks given to initFeed.
  function setEnabled(on = isEnabled(), tip = disabledTip?.() ?? null, reason = disabledReason?.() ?? null) {
    const message = { type: "enabled", ...settings(on, tip, reason) };
    for (const p of ports) send(p, message);
    if (!on) queue.length = 0;
    next();
  }

  function attachPort(port) {
    if (port.name !== name) return;
    ports.add(port); gate?.attach(port);
    const load = ++loads, quiet = port.sender?.tab?.incognito === true; // for the speed records: which page load, and none for private windows
    send(port, { type: "hello", ...settings(), ...gate?.hello() });
    port.onMessage.addListener((m) => {
      if (m?.type === "stats" && m.stats) { onStats?.(port.sender?.tab?.id, m.stats); return; }
      if (gate?.message(port, m)) return;
      // What is already known about these keys: answered without running anything.
      if (m?.type === "peek" && Array.isArray(m.keys)) {
        if (!isEnabled()) { for (const key of m.keys) send(port, { type: "hold", key }); return; }
        for (const key of m.keys.map(String)) {
          const e = recall(key), half = e ? null : halfDone((j) => j.key === key);
          // Half done: the page is told what there is, and gets the whole result with everyone else.
          if (half) { half.port = port; send(port, { type: "result", key, partial: true, result: summarise([half.results[0]]) }); }
          else send(port, e ? { type: "known", key, ...e } : { type: "unknown", key });
        }
        return;
      }
      // The page found nothing to score for this key (a video without subtitles): remembered, so it is not read again soon.
      if (m?.type === "note" && typeof m.key === "string" && typeof m.status === "string") {
        keep(m.key, { status: m.status.slice(0, 20), ...(typeof m.label === "string" ? { label: m.label.slice(0, 20) } : {}), ...(typeof m.tip === "string" ? { tip: m.tip.slice(0, 300) } : {}) });
        return;
      }
      if ((m?.type !== "score" && m?.type !== "detail") || typeof m.key !== "string" || !Array.isArray(m.paragraphs)) return;
      const detail = m.type === "detail"; // the reader asked for this card's sentences: answered ahead of the queue
      if (!isEnabled()) { send(port, { type: "hold", key: m.key }); return; } // never leave a request unanswered
      // Reviewed content is not scored; a reviewed author's newer content is scored with a note.
      const meta = m.meta && typeof m.meta === "object" ? m.meta : {};
      const hit = allowlist?.()?.match(allowQuery(m.key, meta));
      if (hit) send(port, { type: "allow", key: m.key, mode: hit.mode, text: describeMatch(hit), link: allowLink?.(hit.entry.id) ?? "" });
      if (hit?.mode === "verified") return;
      const paragraphs = m.paragraphs.map(String);
      const chars = countTextChars(paragraphs.join("\n"));
      if (chars < MIN_TEXT_CHARS) {
        send(port, { type: "skip", key: m.key, label: SHORT_TEXT_LABEL, tip: shortTextMessage(chars) });
        return;
      }
      const chunks = makeChunks(paragraphs, CHUNK);
      const cacheKey = `${m.key}|${chunks.join("").length}`;
      if (cache.has(cacheKey)) { const hit = cache.get(cacheKey); send(port, detail ? { type: "detail", key: m.key, ...hit } : { type: "result", key: m.key, result: hit.result }); return; }
      if (!bilingual) {
        // The Chinese-only model is not run on text with almost no Chinese, as for a whole page.
        if (hanShare(chunks.join("")) < minHan) { send(port, { type: "skip", key: m.key, label: "非中文", tip: nonChineseTip }); return; }
      }
      if (!chunks.length) { send(port, { type: "error", key: m.key, message: "没有可检测的文字" }); return; }
      // The same text is already on its way (asked again after detection was switched off and on): not scored twice.
      const same = detail ? null : [current, ...rest].find((j) => j && j.cacheKey === cacheKey && !j.detail);
      if (same) {
        same.port = port;
        const part = !!same.results?.[0] && (same !== current || same.from > 0);
        send(port, part ? { type: "result", key: m.key, partial: true, result: summarise([same.results[0]]) } : { type: "running", key: m.key });
        return;
      }
      const num = (x) => (Number.isFinite(x) && x >= 0 && x < 36e5 ? Math.round(x) : null);
      const timing = m.timing && typeof m.timing === "object" ? { lineMs: num(m.timing.lineMs), slotMs: num(m.timing.slotMs), readMs: num(m.timing.readMs), beforeMs: num(m.timing.beforeMs) } : null;
      const job = { port, key: m.key, chunks, cacheKey, used: chunks.join("").length, textType: typeof m.textType === "string" ? m.textType : undefined, queuedAt: performance.now(), timing, load, quiet };
      if (detail) queue.unshift({ ...job, detail }); else queue.push(job);
      next();
    });
    port.onDisconnect.addListener(() => {
      ports.delete(port); gate?.disconnect(port); onStats?.(port.sender?.tab?.id, null);
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].port === port) queue.splice(i, 1);
    });
  }

  const extension = globalThis.chrome;
  extension?.runtime?.onConnect?.addListener(attachPort);
  // Content scripts that loaded before the panel opened are told to connect now.
  extension?.tabs?.query({ url: tabsUrl }).then((tabs) => {
    for (const tab of tabs) extension.tabs.sendMessage(tab.id, { type: `${name}-panel-ready` }).catch(() => {});
  }).catch(() => {});

  return { attachPort, onWorkerMessage, onWorkerReset, setEnabled, get pending() { return queue.length + rest.length + (current ? 1 : 0); }, get ports() { return ports.size; } };
}
