// src/language.js
var ENGLISH = typeof __ENGLISH__ !== "undefined" && __ENGLISH__ === true;
var MIN_HAN = 0.3;
var ENGLISH_OFF_TEXT = "\u8FD9\u6BB5\u6587\u5B57\u4E3B\u8981\u4E0D\u662F\u4E2D\u6587\u3002\u82F1\u6587\u68C0\u6D4B\u6682\u65F6\u5173\u95ED:\u5F53\u524D\u6A21\u578B\u5728\u82F1\u6587\u4E0A\u8BEF\u62A5\u504F\u9AD8,\u6539\u8FDB\u540E\u4F1A\u91CD\u65B0\u5F00\u653E\u3002";
function hanShare(text) {
  const han = (text.match(new RegExp("\\p{Script=Han}", "gu")) ?? []).length;
  const words = (text.replace(new RegExp("\\p{Script=Han}", "gu"), " ").match(/[\p{L}\p{N}]+/gu) ?? []).length;
  return han / (han + words || 1);
}

// src/allowlist.js
var CONTENT_TYPES = ["zhihu-answer", "zhihu-article", "url"];
var AUTHOR_TYPES = ["zhihu-author", "site"];
var TYPES = [...CONTENT_TYPES, ...AUTHOR_TYPES];
var REASON_LABEL = {
  "published-before-llm": "\u53D1\u5E03\u4E8E\u5927\u8BED\u8A00\u6A21\u578B\u666E\u53CA\u4E4B\u524D",
  "author-verified": "\u4F5C\u8005\u672C\u4EBA\u7533\u8BF7\u5E76\u8BC1\u660E\u4E86\u8EAB\u4EFD",
  "manual-review": "\u7EF4\u62A4\u8005\u6839\u636E\u63D0\u4EA4\u7684\u8BC1\u636E\u4EBA\u5DE5\u5BA1\u6838"
};
var TYPE_LABEL = { "zhihu-answer": "\u77E5\u4E4E\u56DE\u7B54", "zhihu-article": "\u77E5\u4E4E\u6587\u7AE0", url: "\u7F51\u9875", "zhihu-author": "\u77E5\u4E4E\u4F5C\u8005", site: "\u7F51\u7AD9" };
var TRACKING = /^(utm_[a-z_]+|spm|fbclid|gclid|msclkid|mc_cid|mc_eid|igshid|share_[a-z_]+|sharer_[a-z_]+|scene|srcid|chksm|clicktime|enterid|isappinstalled|from|ref|ref_src|vd_source|xsec_token|xsec_source)$/i;
var WEIXIN_KEEP = /* @__PURE__ */ new Set(["__biz", "mid", "idx", "sn"]);
function normalizeUrl(href) {
  let u;
  try {
    u = new URL(String(href).trim());
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (!host) return null;
  let path = u.pathname.replace(/\/{2,}/g, "/").replace(/%[0-9a-f]{2}/gi, (m) => m.toUpperCase());
  if (path.length > 1) path = path.replace(/\/+$/, "");
  const keep = host === "mp.weixin.qq.com" && path === "/s" ? (k) => WEIXIN_KEEP.has(k) : (k) => !TRACKING.test(k);
  const params = [...u.searchParams].filter(([k]) => keep(k)).sort(([a, av], [b, bv]) => a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0);
  const qs = params.length ? `?${new URLSearchParams(params)}` : "";
  return `https://${host}${u.port ? `:${u.port}` : ""}${path}${qs}`;
}
function contentKey(href) {
  const n = normalizeUrl(href);
  if (!n) return null;
  const u = new URL(n);
  if (u.hostname === "zhihu.com" || u.hostname === "m.zhihu.com") {
    const a = /^\/(?:question\/\d+\/)?answer\/(\d+)$/.exec(u.pathname);
    if (a) return `zhihu-answer:${a[1]}`;
  }
  if (u.hostname === "zhuanlan.zhihu.com") {
    const p = /^\/p\/(\d+)$/.exec(u.pathname);
    if (p) return `zhihu-article:${p[1]}`;
  }
  return `url:${n}`;
}
var pathOf = (n) => n.replace(/\?.*$/, "");
function dayOf(value) {
  if (value == null || value === "") return null;
  const s = String(value).trim();
  let t;
  if (/^\d{9,10}$/.test(s)) t = Number(s) * 1e3;
  else if (/^\d{12,13}$/.test(s)) t = Number(s);
  else t = Date.parse(s);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().slice(0, 10);
}
function createMatcher(index) {
  const content = /* @__PURE__ */ new Map(), authors = /* @__PURE__ */ new Map(), sites = [];
  for (const e of index?.entries ?? []) {
    if (!e || e.revoked) continue;
    if (e.scope === "content" && e.key) content.set(e.key, e);
    else if (e.type === "zhihu-author" && e.key) authors.set(e.key, e);
    else if (e.type === "site" && e.prefix && normalizeUrl(e.prefix) === e.prefix) sites.push(e);
  }
  sites.sort((a, b) => b.prefix.length - a.prefix.length);
  function siteOf(url) {
    const n = normalizeUrl(url);
    if (!n) return null;
    const p = pathOf(n);
    return sites.find((s) => p === s.prefix || p.startsWith(s.prefix.endsWith("/") ? s.prefix : `${s.prefix}/`)) ?? null;
  }
  return {
    size: content.size + authors.size + sites.length,
    updated: index?.updated ?? null,
    match({ key = null, url = null, author = null, published = null } = {}) {
      const ck = key ?? (url ? contentKey(url) : null);
      const hit = ck ? content.get(ck) : null;
      if (hit) return { entry: hit, mode: "verified" };
      const owner = (author ? authors.get(`zhihu-author:${author}`) : null) ?? (url ? siteOf(url) : null);
      if (!owner) return null;
      const day = dayOf(published);
      return { entry: owner, mode: day && owner.covers_until && day <= owner.covers_until ? "verified" : "noted", published: day };
    }
  };
}
function describeMatch(m) {
  if (!m) return "";
  const e = m.entry, what = TYPE_LABEL[e.type] ?? e.type;
  const reason = REASON_LABEL[e.reason] ?? e.reason;
  if (m.mode === "verified" && e.scope === "content") return `\u8FD9\u7BC7\u5185\u5BB9\u5DF2\u4EBA\u5DE5\u6838\u9A8C\u4E3A\u4EBA\u5199:${reason}(${e.submitted_at} \u63D0\u4EA4,\u8BB0\u5F55 ${e.id})\u3002`;
  if (m.mode === "verified") return `${what}\u300C${e.title}\u300D\u5DF2\u4EBA\u5DE5\u6838\u9A8C,${e.covers_until} \u53CA\u4EE5\u524D\u53D1\u5E03\u7684\u5185\u5BB9\u89C6\u4E3A\u4EBA\u5199;\u8FD9\u7BC7\u53D1\u5E03\u4E8E ${m.published}(\u8BB0\u5F55 ${e.id})\u3002`;
  return `${what}\u300C${e.title}\u300D\u5DF2\u4EBA\u5DE5\u6838\u9A8C,\u4F46\u6838\u9A8C\u53EA\u8986\u76D6 ${e.covers_until} \u53CA\u4EE5\u524D\u53D1\u5E03\u7684\u5185\u5BB9${m.published ? `,\u8FD9\u7BC7\u53D1\u5E03\u4E8E ${m.published}` : ",\u8FD9\u7BC7\u7684\u53D1\u5E03\u65E5\u671F\u672A\u77E5"},\u6240\u4EE5\u4ECD\u7167\u5E38\u68C0\u6D4B(\u8BB0\u5F55 ${e.id})\u3002`;
}

// src/chunk.js
var SENTENCE_END = /(?<=[。！？!?；;…])|(?<=\.["'”’)\]]?)(?=\s)/u;
function splitLong(p, hardMax) {
  if (p.length <= hardMax) return [p];
  const out = [];
  let cur = "";
  for (let s of p.split(SENTENCE_END)) {
    if (cur && cur.length + s.length > hardMax) {
      out.push(cur);
      cur = "";
    }
    while (s.length > hardMax) {
      let k = s.lastIndexOf(" ", hardMax);
      if (k <= 0) k = hardMax;
      out.push(s.slice(0, k));
      s = s.slice(k);
    }
    cur += s;
  }
  if (cur) out.push(cur);
  return out;
}
function normalize(paragraphs) {
  return paragraphs.map((p) => String(p).replace(/\r\n?/g, "\n").replace(/\s+/g, " ").trim()).filter((p) => /[^\s\p{C}\uFFFD]/u.test(p));
}
function makeChunks(paragraphs, target) {
  const hardMax = Math.max(target, 200) * 1.5;
  const parts = normalize(paragraphs).flatMap((p) => splitLong(p, hardMax));
  const chunks = [];
  let cur = [], n = 0;
  for (const p of parts) {
    if (cur.length && n + p.length > hardMax) {
      chunks.push(cur.join("\n"));
      cur = [];
      n = 0;
    }
    cur.push(p);
    n += p.length;
    if (n >= target) {
      chunks.push(cur.join("\n"));
      cur = [];
      n = 0;
    }
  }
  if (cur.length) {
    const tail = cur.join("\n");
    if (chunks.length && tail.length < Math.min(120, target / 3)) chunks[chunks.length - 1] += "\n" + tail;
    else chunks.push(tail);
  }
  return chunks;
}

// src/text_length.js
var MIN_TEXT_CHARS = 200;
var SHORT_TEXT_LABEL = "\u5B57\u6570\u4E0D\u8DB3";
function countTextChars(text) {
  const withoutLinks = text.replace(/(?:https?:\/\/|www\.)[\x21-\x7e]+/gi, "");
  return withoutLinks.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
}
function shortTextMessage(count) {
  return `${SHORT_TEXT_LABEL}\uFF08\u5F53\u524D ${count} \u5B57\uFF0C\u81F3\u5C11\u9700\u8981 ${MIN_TEXT_CHARS} \u5B57\uFF09\u3002`;
}

// src/score_summary.js
function sentenceLevel(mean, token, strong) {
  return mean == null ? "none" : mean >= strong ? "strong" : mean >= token ? "weak" : "below";
}
function summarizeChunk(result, token, strong) {
  const stats = { chars: 0, weakChars: 0, strongChars: 0, sents: 0, flagged: 0, strong: 0 };
  for (const sentence of result.sentences) {
    const level = sentenceLevel(sentence.mean, token, strong);
    if (level === "none") continue;
    const length = sentence.e - sentence.s;
    stats.sents++;
    stats.chars += length;
    if (level === "strong") {
      stats.strong++;
      stats.flagged++;
      stats.strongChars += length;
    } else if (level === "weak") {
      stats.flagged++;
      stats.weakChars += length;
    }
  }
  stats.level = stats.strong ? "strong" : stats.flagged ? "weak" : "below";
  return stats;
}

// src/feed.js
var CHUNK = 800;
var CACHE_MAX = 500;
var SOME_PCT = 10;
var allowKey = (key) => {
  const m = /^(answer|article):(\d+)$/.exec(key);
  return m ? `zhihu-${m[1]}:${m[2]}` : null;
};
function initFeed({ name = "zhihu-feed", jobPrefix = "feed:", tabsUrl = "https://www.zhihu.com/*", allowQuery = (key, meta) => ({ key: allowKey(key), author: typeof meta.author === "string" ? meta.author : null, published: meta.published ?? null }), remember = null, gate = null, ensureWorker, postToWorker, chunkStats, thresholds: thresholds2, isEnabled, highlightsOn, onStats, bilingual, minHan = 0.1, nonChineseTip = "\u8FD9\u6BB5\u6587\u5B57\u57FA\u672C\u4E0D\u662F\u4E2D\u6587,\u5F53\u524D\u6A21\u578B\u53EA\u9002\u7528\u4E8E\u4E2D\u6587,\u6CA1\u6709\u68C0\u6D4B\u3002", disabledTip, disabledReason, allowlist: allowlist2, allowLink, onActivity, onTiming, staged = false, restDelayMs = 150 }) {
  const ports = /* @__PURE__ */ new Set();
  const queue = [];
  const cache = /* @__PURE__ */ new Map();
  let current = null, seq2 = 0, loads = 0;
  const rest = [];
  let lastFirst = -Infinity, restTimer = null;
  const known = remember ? new Map(Object.entries(remember.load() ?? {})) : null;
  const recall = (key) => {
    const e = known?.get(key);
    return e && Date.now() - e.at < (e.status ? remember.statusTtlMs : remember.ttlMs) ? e : null;
  };
  function keep(key, entry) {
    if (!known) return;
    known.delete(key);
    known.set(key, { ...entry, at: Date.now() });
    while (known.size > remember.max) known.delete(known.keys().next().value);
    remember.save(Object.fromEntries(known));
  }
  function summarise(results2) {
    const tot = { chars: 0, weakChars: 0, strongChars: 0, sents: 0, flagged: 0, strong: 0 };
    let tokens = 0, pAiSum = 0;
    for (const r of results2) {
      const st = chunkStats(r);
      for (const k of Object.keys(tot)) tot[k] += st[k];
      tokens += r.bodyTokens;
      pAiSum += r.pAi * r.bodyTokens;
    }
    const { ai } = thresholds2();
    const pAi = pAiSum / Math.max(1, tokens), pct = Math.round(100 * (tot.weakChars + tot.strongChars) / Math.max(1, tot.chars));
    return { ...tot, pct, pAi, aiThr: ai, level: pAi >= ai ? "ai" : pct >= SOME_PCT ? "some" : "clear" };
  }
  function flaggedOf(chunks, results2) {
    const { token, strong } = thresholds2(), out = [];
    results2.forEach((r, i) => {
      for (const x of r?.sentences ?? []) {
        const level = sentenceLevel(x.mean, token, strong);
        if (level === "weak" || level === "strong") out.push({ text: chunks[i].slice(x.s, x.e), level });
      }
    });
    return out;
  }
  const settings = (enabled = isEnabled(), tip = disabledTip?.() ?? null, reason = disabledReason?.() ?? null) => ({ enabled, tip, reason, highlights: highlightsOn?.() !== false });
  const halfDone = (is) => [current, ...rest].find((j) => j && j.results?.[0] && (j !== current || j.from > 0) && !j.detail && is(j)) ?? null;
  const send = (port, m) => {
    try {
      port.postMessage(m);
    } catch {
    }
  };
  async function next() {
    if (current || !(queue.length || rest.length)) return;
    if (!isEnabled()) {
      for (const q of queue.splice(0)) send(q.port, { type: "hold", key: q.key });
      if (!rest.length) return;
    }
    onActivity?.();
    const second = !queue.length;
    if (second) {
      const wait = lastFirst + restDelayMs - performance.now();
      if (wait > 0) {
        clearTimeout(restTimer);
        restTimer = setTimeout(next, wait);
        return;
      }
    }
    const item = second ? rest.shift() : queue.shift();
    if (!second && !ports.has(item.port)) return next();
    const split = staged && !item.detail && item.chunks.length > 1;
    current = second ? { ...item, id: `${jobPrefix}${++seq2}`, from: item.to, to: item.to + 1 } : { ...item, id: `${jobPrefix}${++seq2}`, results: [], startedAt: performance.now(), chunkMs: [], from: 0, to: split ? 1 : item.chunks.length };
    const mine = current;
    try {
      await ensureWorker();
      if (!second) mine.loadedAt = performance.now();
    } catch (e) {
      if (current === mine) {
        current = null;
        send(item.port, second ? { type: "partial-final", key: item.key } : { type: "error", key: item.key, message: `\u6A21\u578B\u52A0\u8F7D\u5931\u8D25:${e.message}` });
      }
      return next();
    }
    if (current !== mine) return;
    if (!second) send(item.port, { type: "running", key: item.key });
    postToWorker({ type: "score", job: current.id, chunks: current.chunks.slice(current.from, current.to), textType: current.textType });
  }
  function onWorkerMessage2(m) {
    if (typeof m.job !== "string" || !m.job.startsWith(jobPrefix)) return false;
    if (!current || m.job !== current.id) return true;
    if (m.type === "chunk") {
      current.results[current.from + m.index] = m.result;
      current.chunkMs[current.from + m.index] = Number(m.ms) || 0;
    } else {
      const c = current;
      current = null;
      if (m.type === "done" && c.to < c.chunks.length && c.from > 0) rest.unshift(c);
      else if (m.type === "done" && c.to < c.chunks.length) {
        lastFirst = performance.now();
        if (c.results[0]) {
          send(c.port, { type: "result", key: c.key, partial: true, result: summarise([c.results[0]]) });
          rest.push({ ...c, partAt: performance.now() });
        } else send(c.port, { type: "error", key: c.key, message: "\u6A21\u578B\u6CA1\u6709\u8FD4\u56DE\u7ED3\u679C" });
      } else if (m.type === "done") {
        const entry = { result: summarise(c.results.filter(Boolean)), flagged: flaggedOf(c.chunks, c.results) };
        cache.set(c.cacheKey, entry);
        keep(c.key, { result: entry.result, used: c.used });
        while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
        send(c.port, c.detail ? { type: "detail", key: c.key, ...entry } : { type: "result", key: c.key, result: entry.result });
        try {
          const done = performance.now(), ms = (x) => Math.max(0, Math.round(x));
          if (!c.quiet) onTiming?.({
            at: Date.now(),
            load: c.load,
            chars: c.used,
            chunks: c.chunks.length,
            tokens: c.results.reduce((n, r) => n + (r?.tokens ?? 0), 0),
            waitMs: ms(c.startedAt - c.queuedAt),
            loadMs: ms((c.loadedAt ?? c.startedAt) - c.startedAt),
            inferMs: ms(c.chunkMs.reduce((a, b) => a + (b || 0), 0)),
            chunkMs: c.chunkMs.map(ms),
            totalMs: ms(done - c.queuedAt),
            ...c.partAt ? { partMs: ms(c.partAt - c.queuedAt) } : {},
            page: c.timing ?? null
          });
        } catch {
        }
      } else if (c.from > 0) send(c.port, { type: "partial-final", key: c.key });
      else if (m.type === "error") send(c.port, { type: "error", key: c.key, message: m.message });
      next();
    }
    return true;
  }
  function onWorkerReset() {
    if (current) {
      if (current.from > 0 && !current.again) rest.unshift({ ...current, to: current.from, again: true });
      else if (current.from > 0) send(current.port, { type: "partial-final", key: current.key });
      else send(current.port, { type: "error", key: current.key, message: "\u63A8\u7406\u7EBF\u7A0B\u5DF2\u91CD\u7F6E" });
      current = null;
    }
    next();
  }
  function setEnabled(on = isEnabled(), tip = disabledTip?.() ?? null, reason = disabledReason?.() ?? null) {
    const message = { type: "enabled", ...settings(on, tip, reason) };
    for (const p of ports) send(p, message);
    if (!on) queue.length = 0;
    next();
  }
  function attachPort(port) {
    if (port.name !== name) return;
    ports.add(port);
    gate?.attach(port);
    const load = ++loads, quiet = port.sender?.tab?.incognito === true;
    send(port, { type: "hello", ...settings(), ...gate?.hello() });
    port.onMessage.addListener((m) => {
      if (m?.type === "stats" && m.stats) {
        onStats?.(port.sender?.tab?.id, m.stats);
        return;
      }
      if (gate?.message(port, m)) return;
      if (m?.type === "peek" && Array.isArray(m.keys)) {
        if (!isEnabled()) {
          for (const key of m.keys) send(port, { type: "hold", key });
          return;
        }
        for (const key of m.keys.map(String)) {
          const e = recall(key), half = e ? null : halfDone((j) => j.key === key);
          if (half) {
            half.port = port;
            send(port, { type: "result", key, partial: true, result: summarise([half.results[0]]) });
          } else send(port, e ? { type: "known", key, ...e } : { type: "unknown", key });
        }
        return;
      }
      if (m?.type === "note" && typeof m.key === "string" && typeof m.status === "string") {
        keep(m.key, { status: m.status.slice(0, 20), ...typeof m.label === "string" ? { label: m.label.slice(0, 20) } : {}, ...typeof m.tip === "string" ? { tip: m.tip.slice(0, 300) } : {} });
        return;
      }
      if (m?.type !== "score" && m?.type !== "detail" || typeof m.key !== "string" || !Array.isArray(m.paragraphs)) return;
      const detail = m.type === "detail";
      if (!isEnabled()) {
        send(port, { type: "hold", key: m.key });
        return;
      }
      const meta = m.meta && typeof m.meta === "object" ? m.meta : {};
      const hit = allowlist2?.()?.match(allowQuery(m.key, meta));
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
      if (cache.has(cacheKey)) {
        const hit2 = cache.get(cacheKey);
        send(port, detail ? { type: "detail", key: m.key, ...hit2 } : { type: "result", key: m.key, result: hit2.result });
        return;
      }
      if (!bilingual) {
        if (hanShare(chunks.join("")) < minHan) {
          send(port, { type: "skip", key: m.key, label: "\u975E\u4E2D\u6587", tip: nonChineseTip });
          return;
        }
      }
      if (!chunks.length) {
        send(port, { type: "error", key: m.key, message: "\u6CA1\u6709\u53EF\u68C0\u6D4B\u7684\u6587\u5B57" });
        return;
      }
      const same = detail ? null : [current, ...rest].find((j) => j && j.cacheKey === cacheKey && !j.detail);
      if (same) {
        same.port = port;
        const part = !!same.results?.[0] && (same !== current || same.from > 0);
        send(port, part ? { type: "result", key: m.key, partial: true, result: summarise([same.results[0]]) } : { type: "running", key: m.key });
        return;
      }
      const num = (x) => Number.isFinite(x) && x >= 0 && x < 36e5 ? Math.round(x) : null;
      const timing = m.timing && typeof m.timing === "object" ? { lineMs: num(m.timing.lineMs), slotMs: num(m.timing.slotMs), readMs: num(m.timing.readMs), beforeMs: num(m.timing.beforeMs) } : null;
      const job2 = { port, key: m.key, chunks, cacheKey, used: chunks.join("").length, textType: typeof m.textType === "string" ? m.textType : void 0, queuedAt: performance.now(), timing, load, quiet };
      if (detail) queue.unshift({ ...job2, detail });
      else queue.push(job2);
      next();
    });
    port.onDisconnect.addListener(() => {
      ports.delete(port);
      gate?.disconnect(port);
      onStats?.(port.sender?.tab?.id, null);
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].port === port) queue.splice(i, 1);
    });
  }
  const extension = globalThis.chrome;
  extension?.runtime?.onConnect?.addListener(attachPort);
  extension?.tabs?.query({ url: tabsUrl }).then((tabs) => {
    for (const tab of tabs) extension.tabs.sendMessage(tab.id, { type: `${name}-panel-ready` }).catch(() => {
    });
  }).catch(() => {
  });
  return { attachPort, onWorkerMessage: onWorkerMessage2, onWorkerReset, setEnabled, get pending() {
    return queue.length + rest.length + (current ? 1 : 0);
  }, get ports() {
    return ports.size;
  } };
}

// integrations/detector/detector.js
var ZHIHU = "https://www.zhihu.com";
var zhihu = new URLSearchParams(location.search).get("mode") === "zhihu";
var el = (id) => document.getElementById(id);
var prepare = el("prepare");
var progress = el("progress");
var modelStatus = el("model-status");
var form = el("paste");
var check = el("check");
var scoreStatus = el("score-status");
var results = el("results");
var worker;
var thresholds;
var job;
var seq = 0;
var allowlist;
var forceBackend;
var noHalf = false;
el("browse").hidden = !zhihu;
form.hidden = zhihu;
var feed = initFeed({
  isEnabled: () => Boolean(thresholds),
  disabledTip: () => thresholds ? null : "\u70B9\u300C\u4EBA\u4E4E\u300D\u51C6\u5907\u68C0\u6D4B\u6A21\u578B",
  disabledReason: () => thresholds ? null : "model",
  bilingual: ENGLISH,
  ...ENGLISH ? {} : { minHan: MIN_HAN, nonChineseTip: ENGLISH_OFF_TEXT },
  ensureWorker: async () => {
    if (!thresholds) throw new Error("\u8BF7\u5148\u51C6\u5907\u68C0\u6D4B\u6A21\u578B");
  },
  postToWorker: (message) => worker.postMessage(message),
  chunkStats: (result) => summarizeChunk(result, thresholds.token, thresholds.strong),
  thresholds: () => thresholds,
  allowlist: () => allowlist,
  allowLink: (id) => new URL(`../allowlist/#${encodeURIComponent(id)}`, location.href).href
});
if (zhihu && window.parent !== window) {
  window.addEventListener("message", function attach(event) {
    if (event.source !== parent || event.origin !== ZHIHU || event.data?.type !== "zhihuman:connect" || event.ports.length !== 1) return;
    window.removeEventListener("message", attach);
    const [port] = event.ports;
    feed.attachPort({
      name: "zhihu-feed",
      postMessage: (message) => port.postMessage(message),
      onMessage: { addListener: (fn) => {
        port.onmessage = (message) => fn(message.data);
      } },
      onDisconnect: { addListener: (fn) => window.addEventListener("pagehide", fn, { once: true }) }
    });
  });
}
function resetModel(message) {
  if (thresholds?.half) noHalf = true;
  else if (thresholds?.backend === "webgpu") forceBackend = "wasm";
  thresholds = null;
  worker?.terminate();
  worker = null;
  progress.hidden = true;
  prepare.disabled = false;
  modelStatus.textContent = message;
  feed.setEnabled(false, "\u70B9\u300C\u4EBA\u4E4E\u300D\u91CD\u65B0\u52A0\u8F7D\u6A21\u578B");
  feed.onWorkerReset();
  if (job) stopScore(message);
}
prepare.addEventListener("click", async () => {
  prepare.disabled = true;
  modelStatus.textContent = "\u6B63\u5728\u51C6\u5907\u6A21\u578B\u2026";
  if (zhihu) {
    try {
      const response = await fetch("../allowlist.json", { credentials: "omit" });
      if (response.ok) allowlist = createMatcher(await response.json());
    } catch {
    }
  }
  try {
    worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
    worker.addEventListener("message", ({ data }) => onWorkerMessage(data));
    worker.addEventListener("error", () => resetModel("\u63A8\u7406\u7EBF\u7A0B\u542F\u52A8\u5931\u8D25\u3002\u8BF7\u4F7F\u7528\u8F83\u65B0\u7684 Chrome \u540E\u91CD\u8BD5\u3002"));
    worker.postMessage({ type: "init", allowDownload: true, forceBackend, noHalf });
  } catch (error) {
    resetModel(error.message);
  }
});
function onWorkerMessage(message) {
  if (message.type === "status" && !thresholds) {
    modelStatus.textContent = message.text;
    progress.hidden = typeof message.progress !== "number";
    if (!progress.hidden) progress.value = message.progress;
    return;
  }
  if (message.type === "ready") {
    const { aiThreshold: ai, tokenThreshold: token, strongThreshold: strong, info: { backend, half } } = message;
    thresholds = { ai, token, strong, backend, half };
    progress.hidden = true;
    modelStatus.textContent = `\u6A21\u578B\u5C31\u7EEA\uFF08${backend === "webgpu" ? "WebGPU" : "CPU"}\uFF09`;
    feed.setEnabled(true);
    return;
  }
  if (message.type === "error" && message.phase === "init") {
    resetModel(`\u6A21\u578B\u52A0\u8F7D\u5931\u8D25\u3002 ${message.message}`);
    return;
  }
  if (feed.onWorkerMessage(message)) {
    if (message.fatal) resetModel(message.message);
    return;
  }
  if (!job || message.job !== job.id) return;
  if (message.type === "chunk") job.results[message.index] = message.result;
  if (message.type === "done") renderResults();
  if (message.type === "error") {
    stopScore(message.message);
    if (message.fatal) resetModel(message.message);
  }
}
function stopScore(text) {
  job = null;
  check.disabled = false;
  scoreStatus.textContent = text;
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (job) return;
  const text = el("text").value;
  const count = countTextChars(text);
  results.replaceChildren();
  if (count < MIN_TEXT_CHARS) {
    scoreStatus.textContent = shortTextMessage(count);
    return;
  }
  if (!ENGLISH && hanShare(text) < MIN_HAN) {
    scoreStatus.textContent = ENGLISH_OFF_TEXT;
    return;
  }
  if (!thresholds) {
    scoreStatus.textContent = "\u8BF7\u5148\u51C6\u5907\u6A21\u578B\u3002";
    return;
  }
  const chunks = makeChunks(text.split(/\n+/), 800);
  check.disabled = true;
  scoreStatus.textContent = "\u6B63\u5728\u68C0\u6D4B\u2026";
  job = { id: `paste:${++seq}`, chunks, results: [] };
  worker.postMessage({ type: "score", job: job.id, chunks });
});
function renderResults() {
  let flagged = 0;
  for (const [i, text] of job.chunks.entries()) {
    const paragraph = document.createElement("p");
    let end = 0;
    for (const sentence of job.results[i].sentences) {
      const level = sentenceLevel(sentence.mean, thresholds.token, thresholds.strong);
      if (level !== "strong" && level !== "weak") continue;
      const mark = document.createElement("mark");
      mark.className = level;
      mark.title = `${level === "strong" ? "\u5F3A" : "\u5F31"} AI \u4FE1\u53F7 \xB7 ${sentence.mean.toFixed(2)}`;
      mark.textContent = text.slice(sentence.s, sentence.e);
      paragraph.append(text.slice(end, sentence.s), mark);
      end = sentence.e;
      flagged++;
    }
    paragraph.append(text.slice(end));
    results.append(paragraph);
  }
  stopScore(`\u68C0\u6D4B\u5B8C\u6210\uFF0C\u6807\u51FA ${flagged} \u53E5\u6709 AI \u5199\u4F5C\u4FE1\u53F7\u7684\u6587\u5B57\u3002\u7ED3\u679C\u4EC5\u4F9B\u9605\u8BFB\u53C2\u8003\u3002`);
}
