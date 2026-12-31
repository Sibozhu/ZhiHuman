// The model host's end of the badges on list pages: content scripts send texts
// over a port, this scores them one at a time on the shared worker and sends back a small summary per card.
// One instance per site: `name` is the port's name, `jobPrefix` marks its jobs on the worker.
import { wholePost } from "./report_scope.js";
import { Sha256 } from "./sha256.js";
import { makeChunks } from "./chunk.js";
import { countTextChars, MIN_TEXT_CHARS, SHORT_TEXT_LABEL, shortTextMessage } from "./text_length.js";
import { sentenceLevel } from "./score_summary.js";
import { hanShare } from "./language.js";
import { fingerprint, forFingerprint, validRecord } from "./post_record.js";
import { LIMITS } from "./appeal_rules.js";

const CHUNK = 800;
const CACHE_MAX = 500;
const PAUSED_MAX = 16;
const FACTS_MAX = 64;
const SHOWN_MAX = 200;
const EXCERPT_MAX = LIMITS.excerptChars; // an excerpt (excerptFromStart) is at most 300 characters without white space
// The record of one detected post (src/post_record.js): what the page said about it, taken key by key from the
// content script's message, and what only this side knows about the detection. The content script is not asked
// for the score, the length or the fingerprint. null when the two do not make a record the contract allows.
const PAGE_KEYS = ["p", "t", "id", "title", "author", "at", "n", "approx", "x", "total", "scope", "where", "act"];
export function hostRecord(page, fact, now = Date.now()) {
  if (!page || typeof page !== "object" || Array.isArray(page)) return null;
  const r = {};
  for (const key of PAGE_KEYS) if (Object.hasOwn(page, key)) r[key] = page[key];
  Object.assign(r, { s: fact.s, c: fact.c, fp: fact.fp, day: Math.floor(now / 86400000) });
  if (fact.sents >= 1) r.sents = fact.sents;
  // The page counts the whole text itself. A total below what was scored here says nothing and is left out.
  if (Object.hasOwn(r, "total") && !(r.total >= r.c)) delete r.total;
  return validRecord(r, now) ? r : null;
}
// The fingerprint of a scored text: SHA-256 of it without white space, cut to twelve bytes.
export const textFingerprint = (text) => fingerprint(new Sha256().update(new TextEncoder().encode(forFingerprint(text))).hex());
export const SOME_PCT = 10; // share of flagged text at which a card not judged AI is still marked amber (this extension's own cut-off)

export function initFeed({ name = "zhihu-feed", jobPrefix = "feed:", tabsUrl = "https://www.zhihu.com/*", remember = null, gate = null, scoreIdentity = null, ensureWorker, postToWorker, chunkStats, thresholds, isEnabled, highlightsOn, onStats, bilingual, minHan = 0.1, nonChineseTip = "这段文字基本不是中文,当前模型只适用于中文,没有检测。", disabledTip, disabledReason, appeals = null, appealPost = null, offer = null, onActivity, onTiming, onUsage, platform = null, posts, onPost, onAct, staged = false, restDelayMs = 150 }) {
  const zhihu = name === "zhihu-feed";
  // Display-only metadata in the local Bilibili cache. It never enters
  // model inputs, recorded scores, shared posts, or appeal payloads.
  const declaration = meta => name === "bili-feed" && meta?.declaredAi === true ? { declaredAi: true } : {};
  // Post records, only while `posts()` says the reader shares them. `platform` is this feed's name in the records.
  // What the model found is kept here, per page and card, until that page says what it shows about the post: a
  // few numbers and a fingerprint, never the text. Nothing is kept for private windows.
  const facts = new Map(); // port -> Map(key -> { s, c, sents, fp, minute })
  const sharesPosts = (port) => port.sender?.tab?.incognito === false && !!posts?.();
  function noteFacts(job, result, completedAt) {
    const to = recipients(job).filter(({ port, full }) => full && ports.has(port) && sharesPosts(port));
    if (!to.length) return;
    // Count the completion minute, even if page metadata arrives later.
    // Host-only and ephemeral. Never add this to a record or a content-script message.
    const fact = { minute: completedAt, s: result.pct, c: job.chars, sents: result.sents, fp: textFingerprint(job.chunks.join("")) };
    for (const { port, key } of to) {
      const mine = facts.get(port) ?? new Map();
      facts.set(port, mine); mine.delete(key); mine.set(key, fact);
      if (mine.size > FACTS_MAX) mine.delete(mine.keys().next().value);
    }
  }
  // The post a page names must be the one it asked to have scored, where the card's key says which that was.
  const namesKey = (page, key) => page?.p === platform && (platform === "zhihu" ? `${page.t}:${page.id}` === key : platform === "bili" ? `bili:${page.id}` === key : true);
  // 「有人申诉」 (spec 12.2): a card that has been sent a score is looked up in the appeals list on this device, and
  // told in a message of its own when its post is on it. Not inside the result: results are shared between cards
  // by their text and the list loads later, so one card could have it and another not. `appealPost(key, meta)` says
  // which post a card is ({ p, t, id }); `appeals.lookup(post)` gives its appeal page or null. Cards that were
  // shown a score are kept per page, so that they are told when the list arrives or changes. Nothing here changes
  // what is scored or how.
  //
  // 「认为误报？去申诉」 beside a finished score (decision 21) is told the same way, as { type: "appeal-offer", key,
  // url }: `url` is the one-click appeal (/review/new/#d=…) or null to take it away. `offer` (offscreen.js) makes it:
  // offer.excerpt(text) takes the excerpt from the start of the text a page sent to be scored (the side panel's
  // rule), offer.url({ post, text, s, sc }) the address, with this build's model and version, or null; offer.on()
  // is the list's switch. Only the excerpt is kept here, never the text; nothing is asked of any website.
  // `fact` is { text, s, sc } for a whole result, null for a first part (the card is being scored again), and left
  // out where nothing is known of the text: the last one stands then. A result the host already knew (remembered,
  // a page following another page's job) carries the excerpt that was taken when it was scored: `remember` keeps it
  // with the result (only on this device, never sent; the owner's decision of 12-15), so that a video page opened
  // from a cover that was scored before still has its entry.
  const shown = new Map(); // port -> Map(key -> { post, link, fact, offered })
  function noteShown(port, key, meta, fact) {
    if (!appeals || !appealPost || typeof key !== "string") return;
    let post = null;
    try { post = appealPost(key, meta && typeof meta === "object" ? meta : {}); } catch { post = null; }
    if (!post) return;
    const mine = shown.get(port) ?? new Map();
    shown.set(port, mine);
    const had = mine.get(key), entry = had?.post && JSON.stringify(had.post) === JSON.stringify(post) ? had : { post, link: null, fact: null, offered: null };
    mine.delete(key); mine.set(key, entry);
    if (mine.size > SHOWN_MAX) mine.delete(mine.keys().next().value);
    if (entry.link) send(port, { type: "appeal", key, link: entry.link });
    else lookUp(port, key, entry);
    if (fact !== undefined) entry.fact = fact;
    offerTo(port, key, entry, true);
  }
  // Sentences asked for (detail) change the score a card shows: its offer follows, for a card shown a score before.
  function noteDetail(port, key, fact) {
    const entry = typeof key === "string" ? shown.get(port)?.get(key) : null;
    if (!entry) return;
    entry.fact = fact;
    offerTo(port, key, entry, true);
  }
  // `again`: told even when it is what the card was told last (the page may have drawn the card anew since).
  function offerTo(port, key, entry, again) {
    let url = null;
    try { url = entry.fact && offer?.on() ? offer.url({ post: entry.post, ...entry.fact }) : null; } catch { url = null; }
    if (typeof url !== "string") url = null;
    if (url ? again || url !== entry.offered : entry.offered) send(port, { type: "appeal-offer", key, url });
    entry.offered = url;
  }
  // What a page asked to have scored, for its offer: the excerpt from the start of the text and how much of the post
  // the text is (full, head or excerpt, as the page says).
  function factOf(text, sc) {
    if (!offer || !appeals || !appealPost) return null;
    let excerpt = null;
    try { excerpt = offer.excerpt(text); } catch { excerpt = null; }
    return typeof excerpt === "string" ? { text: excerpt, sc: typeof sc === "string" ? sc : null } : null;
  }
  const withScore = (f, result) => (f && Number.isSafeInteger(result?.pct) ? { text: f.text, sc: f.sc, s: result.pct } : null);
  // The excerpt kept with a remembered result: { text, sc }, the text at most EXCERPT_MAX characters; else null.
  const keptExcerpt = (x) => (x && typeof x.text === "string" && x.text.length > 0 && x.text.length <= EXCERPT_MAX
    && (x.sc === null || typeof x.sc === "string") ? { text: x.text, sc: x.sc } : null);
  function lookUp(port, key, entry) {
    Promise.resolve().then(() => appeals.lookup(entry.post)).then((link) => {
      if (typeof link !== "string" || entry.link || !ports.has(port) || shown.get(port)?.get(key) !== entry) return;
      entry.link = link;
      send(port, { type: "appeal", key, link });
    }).catch(() => { /* the list is optional */ });
  }
  // The list arrived or changed: cards are told what is new, an appeal page or the switch of the one-click appeal.
  function recheckAppeals() {
    for (const [port, mine] of shown) for (const [key, entry] of mine) { if (!entry.link) lookUp(port, key, entry); offerTo(port, key, entry, false); }
  }
  const digest = chunks => new Sha256().update(new TextEncoder().encode(JSON.stringify(chunks))).hex();
  const ports = new Set();
  const queue = [];
  const cache = new Map();    // job identity -> result and, for highlights, flagged sentences
  let current = null, seq = 0, loads = 0;
  // `staged` can be a predicate on the text. Send the first chunk as `partial`, then score the rest one chunk
  // at a time when no new badge is waiting. Leave time for the page to send its next text after a partial result.
  const rest = [];
  // Shared jobs can pause when every reader leaves. Keep the computed chunks by fingerprint, without their text.
  const paused = new Map();
  let lastFirst = -Infinity, restTimer = null;
  // `remember` ({ load, put, clear, statusTtlMs }) keeps summaries by key across restarts of the host, so a page can
  // ask what is already known before it fetches a text again. Entries: { result, at } or { status, at } (nothing to
  // score). No cap and no expiry here: the host clears the store (src/cover_store.js). `load()` may answer later (a
  // promise): what pages send meanwhile waits for it, in order, so that nothing is read or scored again for want of it.
  const known = remember ? new Map() : null;
  let backlog = null, forgotten = 0;
  if (remember) {
    const fill = (all, when) => {
      if (when !== forgotten || !all || typeof all !== "object") return; // cleared while it was being read
      for (const [key, entry] of Object.entries(all)) if (!known.has(key)) known.set(key, entry);
    };
    const drain = () => {
      const list = backlog ?? [];
      backlog = null;
      for (const run of list) { try { run(); } catch { /* one page's message */ } }
    };
    let loaded = null;
    try { loaded = remember.load(); } catch { loaded = null; }
    if (typeof loaded?.then === "function") {
      backlog = [];
      const when = forgotten;
      loaded.then((all) => fill(all, when), () => {}).finally(drain);
    } else fill(loaded, forgotten);
  }
  // What was learned for a private window is kept beside it and never saved: it is gone when the host stops.
  const unsaved = new Map();
  // Nothing to score (no subtitles yet) is asked again after a while; a result stands until the store is cleared.
  const fresh = (e) => (e && (!e.status || Date.now() - e.at < remember.statusTtlMs) ? e : null);
  const recall = (key) => fresh(unsaved.get(key)) ?? fresh(known?.get(key));
  function keep(key, entry, quiet) {
    if (!known) return;
    const into = quiet ? unsaved : known, kept = { ...entry, at: Date.now() };
    unsaved.delete(key); into.delete(key); into.set(key, kept);
    if (!quiet) { try { remember.put(key, kept); } catch { /* kept in memory */ } }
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
  const recipients = (job) => job.readers ?? [job];
  const tell = (job, m) => {
    const scored = m.type === "result", whole = scored && !m.partial;
    for (const r of recipients(job)) {
      send(r.port, { ...m, key: r.key });
      if (scored) noteShown(r.port, r.key, r.meta, whole ? withScore(r.fact, m.result) : null);
      else if (m.type === "detail") noteDetail(r.port, r.key, withScore(r.fact, m.result));
    }
    // A page following another's job sent no text of its own here: what it was told before stands.
    // Its result is the same post's, so the excerpt of the page that sent the text goes with it.
    for (const port of job.followers ?? []) if (port !== job.port) { send(port, { ...m, key: job.key }); if (scored) noteShown(port, job.key, job.meta, whole ? withScore(job.fact, m.result) ?? undefined : null); }
  };
  const partialMessage = (job) => ({ ...declaration(job.meta), type: "result", partial: true, result: summarise([job.results[0]]) });
  const ms = (x) => Math.max(0, Math.round(x));
  function timing(reader, fields) {
    try {
      if (!reader.quiet) onTiming?.({ at: Date.now(), load: reader.load, totalMs: ms(performance.now() - reader.queuedAt), page: reader.timing, ...fields });
    } catch { /* The statistics are not worth a failed result. */ }
  }

  function pauseRest(job) {
    if (!job.results?.[0] || job.results.length >= job.chunks.length) return;
    paused.set(job.cacheKey, job.results);
    if (paused.size > PAUSED_MAX) paused.delete(paused.keys().next().value);
  }

  function withdraw(port, key) {
    for (const job of [current, ...queue, ...rest]) {
      job?.followers?.delete(port);
      if (job?.followers?.size && job.port === port) job.port = job.followers.values().next().value;
      if (job?.readers) job.readers = job.readers.filter((r) => r.port !== port || (key != null && r.key !== key));
    }
    for (let i = rest.length - 1; i >= 0; i--) {
      if (rest[i].readers?.length === 0) pauseRest(rest.splice(i, 1)[0]);
    }
    for (let i = queue.length - 1; i >= 0; i--) {
      const job = queue[i];
      if (job.readers ? !job.readers.length : key == null && job.port === port) queue.splice(i, 1);
    }
    if (current?.readers?.length === 0 && current.dispatched && !current.started && !current.cancelling) {
      current.cancelling = true;
      postToWorker({ type: "cancel", job: current.id });
    }
  }

  async function next() {
    if (current || !(queue.length || rest.length)) return;
    if (!isEnabled()) {
      for (const q of queue.splice(0)) tell(q, { type: "hold" });
      // Bilibili completes the result it promised. Shared jobs can resume when a reader returns.
      for (let i = rest.length - 1; i >= 0; i--) {
        if (!rest[i].readers) continue;
        const [job] = rest.splice(i, 1);
        pauseRest(job);
        tell(job, { type: "hold" });
      }
      if (!rest.length) return;
    }
    onActivity?.();
    const second = !queue.length;
    if (second) {
      const wait = lastFirst + restDelayMs - performance.now();
      if (wait > 0) { clearTimeout(restTimer); restTimer = setTimeout(next, wait); return; }
    }
    const item = second ? rest.shift() : queue.shift();
    if (!second && !(item.readers ? item.readers.length : ports.has(item.port))) return next();
    // `from`, `to`: the chunks of this turn.
    const id = `${jobPrefix}${++seq}`, now = performance.now();
    current = second ? { ...item, id, startedAt: item.startedAt ?? now, from: item.to, to: item.to + 1, dispatched: false, started: false, cancelling: false }
      : { ...item, id, results: [], startedAt: now, chunkMs: [], from: 0, to: item.split ? 1 : item.chunks.length };
    const mine = current;
    try { await ensureWorker(); mine.loadedAt ??= performance.now(); }
    catch (e) { if (current === mine) { current = null; tell(mine, second ? { type: "partial-final" } : { type: "error", message: `模型加载失败:${e.message}` }); } return next(); }
    if (current !== mine) return;
    if (mine.readers?.length === 0) { current = null; pauseRest(mine); return next(); }
    if (!second && !mine.readers) tell(mine, { type: "running" });
    mine.dispatched = true;
    postToWorker({ type: "score", priority: mine.detail ? 0 : second ? 2 : 1, job: mine.id, chunks: mine.chunks.slice(mine.from, mine.to), textType: mine.textType,
      ...(mine.readers ? { notifyStart: true } : {}) });
  }

  // Worker messages for feed jobs. Returns true when the message belonged to the feed.
  function onWorkerMessage(m) {
    if (typeof m.job !== "string" || !m.job.startsWith(jobPrefix)) return false;
    if (!current || m.job !== current.id) return true;
    if (m.type === "started") { current.started = true; if (current.from === 0) tell(current, { type: "running" }); }
    else if (m.type === "chunk") { current.results[current.from + m.index] = m.result; current.chunkMs[current.from + m.index] = Number(m.ms) || 0; }
    else {
      const c = current; current = null;
      if (m.type === "done" && c.to < c.chunks.length) {
        if (c.readers?.length === 0) pauseRest(c);
        else if (c.from > 0) rest.unshift(c);
        else if (c.results[0]) {
          lastFirst = c.partAt = performance.now();
          tell(c, partialMessage(c));
          rest.push(c);
        } else tell(c, { type: "error", message: "模型没有返回结果" });
      } else if (m.type === "done") {
        const entry = { result: summarise(c.results.filter(Boolean)), flagged: c.readers && !zhihu ? [] : flaggedOf(c.chunks, c.results) };
        // A detection that counts: computed now and whole, for an ordinary window, not a reader's request for sentences.
        const counted = !c.quiet && !c.detail && !c.cancelling && c.results.filter(Boolean).length === c.chunks.length;
        const completedAt = Date.now();
        const full = counted && recipients(c).some(r => r.full) && !c.results.some(r => r.truncated);
        if (counted) onUsage?.(c.chars, entry.result.pct, full, completedAt);
        if (full) { try { noteFacts(c, entry.result, completedAt); } catch { /* Statistics must not interrupt a result. */ } }
        paused.delete(c.cacheKey);
        cache.set(c.cacheKey, entry);
        const x = keptExcerpt(c.fact);
        keep(c.key, { ...declaration(c.meta), result: entry.result, used: c.used, ...(x ? { x } : {}) }, c.quiet);
        while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
        tell(c, c.detail ? { type: "detail", ...entry } : { type: "result", result: entry.result });
        // How long it took, in numbers only: nothing that says which text it was.
        const start = c.resumeAt ?? 0, chunkMs = c.chunkMs.slice(start);
        const chars = start ? c.chunks.slice(start).join("").length : c.used;
        for (const [index, reader] of recipients(c).entries()) {
          const reuse = index > 0;
          timing(reader, { chars, chunks: c.chunks.length - start, tokens: c.results.slice(start).reduce((n, r) => n + (r?.tokens ?? 0), 0),
            waitMs: ms(c.startedAt - reader.queuedAt), loadMs: reuse ? 0 : ms((c.loadedAt ?? c.startedAt) - c.startedAt),
            inferMs: reuse ? 0 : ms(chunkMs.reduce((a, b) => a + (b || 0), 0)), chunkMs: reuse ? [] : chunkMs.map(ms),
            ...(reuse ? { reuse: "shared" } : {}), ...(c.partAt ? { partMs: ms(c.partAt - reader.queuedAt) } : {}) });
        }
      } else if (c.readers?.length === 0) pauseRest(c);
      else if (c.from > 0) tell(c, { type: "partial-final" });
      else if (m.type === "error") tell(c, { type: "error", message: m.message });
      next();
    }
    return true;
  }

  // The worker was terminated: the job in flight is lost.
  function onWorkerReset() {
    // A text whose first chunk has been answered goes back in line for its rest; the worker is started again for it.
    if (current) {
      if (current.readers?.length === 0) pauseRest(current);
      else if (current.from > 0 && !current.again) rest.unshift({ ...current, to: current.from, again: true });
      else if (current.from > 0) tell(current, { type: "partial-final" });
      else tell(current, { type: "error", message: "推理线程已重置" });
      current = null;
    }
    next();
  }

  // With no arguments, the current state is read from the callbacks given to initFeed.
  function setEnabled(on = isEnabled(), tip = disabledTip?.() ?? null, reason = disabledReason?.() ?? null) {
    const message = { type: "enabled", ...settings(on, tip, reason) };
    for (const p of ports) send(p, { ...message, posts: on && sharesPosts(p) });
    if (!posts?.()) facts.clear(); // the reader stopped sharing post records: nothing of them is kept
    if (!on) queue.length = 0;
    next();
  }

  function attachPort(port) {
    if (port.name !== name) return;
    ports.add(port); gate?.attach(port);
    const load = ++loads, quiet = port.sender?.tab?.incognito === true; // for the speed records: which page load, and none for private windows
    send(port, { type: "hello", ...settings(), posts: isEnabled() && sharesPosts(port), ...gate?.hello(port) });
    port.onMessage.addListener((m) => {
      if (backlog) backlog.push(() => { if (ports.has(port)) onPage(m); });
      else onPage(m);
    });
    function onPage(m) {
      // What the page shows about a post whose result it has just been sent. It makes a record only together
      // with the facts kept for that result, once: a cache hit, a first-part result or a private window has none.
      if (m?.type === "post") {
        const fact = typeof m.key === "string" ? facts.get(port)?.get(m.key) : null;
        if (fact) facts.get(port).delete(m.key);
        try {
          const record = fact && sharesPosts(port) && namesKey(m.page, m.key) ? hostRecord(m.page, fact) : null;
          if (wholePost(record)) onPost?.(record, fact.minute);
        } catch { /* optional local storage */ }
        return;
      }
      // The reader expanded or clicked a post that is waiting to be sent.
      if (m?.type === "post-act") {
        try {
          if (sharesPosts(port) && typeof m.post === "string" && m.post.startsWith(`${platform}:`) && (m.act === "expanded" || m.act === "clicked")) onAct?.(m.post, m.act);
        } catch { /* optional local storage */ }
        return;
      }
      if (m?.type === "stats" && m.stats) { onStats?.(port.sender?.tab?.id, m.stats); return; }
      if (gate?.message(port, m)) return;
      if (m?.type === "score-withdraw" && (scoreIdentity || zhihu) && typeof m.key === "string") { withdraw(port, m.key); return; }
      // What is already known about these keys: answered without running anything.
      if (m?.type === "peek" && Array.isArray(m.keys)) {
        if (!isEnabled()) { for (const key of m.keys) send(port, { type: "hold", key }); return; }
        for (const key of m.keys.map(String)) {
          const e = recall(key), half = e ? null : halfDone((j) => !j.readers && j.key === key);
          // Half done: the page is told what there is, and gets the whole result with everyone else.
          if (half) {
            if (!remember || !ports.has(half.port)) half.port = port;
            else if (half.port !== port) (half.followers ??= new Set()).add(port);
            send(port, { ...partialMessage(half), key });
            noteShown(port, key, null, null);
          }
          else {
            if (e?.result && !quiet) onUsage?.(0);
            // The page is told the result, never the excerpt kept with it.
            const { x, ...told } = e ?? {};
            send(port, e ? { type: "known", key, ...told } : { type: "unknown", key });
            if (e?.result) noteShown(port, key, null, withScore(keptExcerpt(x), e.result) ?? undefined);
          }
        }
        return;
      }
      // The page found nothing to score for this key (a video without subtitles): remembered, so it is not read again soon.
      if (m?.type === "note" && typeof m.key === "string" && typeof m.status === "string") {
        keep(m.key, { ...declaration(m), status: m.status.slice(0, 20), ...(typeof m.label === "string" ? { label: m.label.slice(0, 20) } : {}), ...(typeof m.tip === "string" ? { tip: m.tip.slice(0, 300) } : {}) }, quiet);
        return;
      }
      if ((m?.type !== "score" && m?.type !== "detail") || typeof m.key !== "string" || !Array.isArray(m.paragraphs)) return;
      if (m.type === "score") facts.get(port)?.delete(m.key);
      const detail = m.type === "detail"; // the reader asked for this card's sentences: answered ahead of the queue
      if (!isEnabled()) { send(port, { type: "hold", key: m.key }); return; } // never leave a request unanswered
      // Every post is scored, whatever any list says about it.
      const meta = m.meta && typeof m.meta === "object" ? m.meta : {};
      const paragraphs = m.paragraphs.map(String);
      const text = paragraphs.join("\n"), chars = countTextChars(text);
      if (chars < MIN_TEXT_CHARS) {
        send(port, { type: "skip", key: m.key, label: SHORT_TEXT_LABEL, tip: shortTextMessage(chars) });
        return;
      }
      const chunks = makeChunks(paragraphs, CHUNK);
      const used = chunks.join("").length;
      const textType = typeof m.textType === "string" ? m.textType : undefined;
      const num = (x) => (Number.isFinite(x) && x >= 0 && x < 36e5 ? Math.round(x) : null);
      const pageTiming = m.timing && typeof m.timing === "object"
        ? { lineMs: num(m.timing.lineMs), slotMs: num(m.timing.slotMs), readMs: num(m.timing.readMs), beforeMs: num(m.timing.beforeMs) } : null;
      const reader = { port, key: m.key, full: m.sc === "full" && (meta.scope == null || meta.scope === "full"), queuedAt: performance.now(), timing: pageTiming, load, quiet, meta, fact: factOf(text, m.sc) };
      const share = (scoreIdentity || zhihu) && !detail;
      const cacheKey = zhihu ? `${quiet}|${m.key}|${digest(chunks)}` : share ? `${quiet}|${scoreIdentity(chunks, meta, textType)}` : `${m.key}|${used}`;
      if (cache.has(cacheKey)) {
        const hit = cache.get(cacheKey);
        if (!quiet && !detail) onUsage?.(0);
        send(port, detail ? { type: "detail", key: m.key, ...hit } : { type: "result", key: m.key, cached: true, result: hit.result });
        if (!detail) noteShown(port, m.key, meta, withScore(reader.fact, hit.result));
        else noteDetail(port, m.key, withScore(reader.fact, hit.result));
        if (share) timing(reader, { chars: used, chunks: chunks.length, inferMs: 0, loadMs: 0, waitMs: 0, reuse: "cache" });
        return;
      }
      if (!bilingual) {
        // The Chinese-only model is not run on text with almost no Chinese, as for a whole page.
        if (hanShare(chunks.join("")) < minHan) { send(port, { type: "skip", key: m.key, label: "非中文", tip: nonChineseTip }); return; }
      }
      if (!chunks.length) { send(port, { type: "error", key: m.key, message: "没有可检测的文字" }); return; }
      // The same text is already on its way (asked again after detection was switched off and on): not scored twice.
      const same = detail ? null : [current, ...rest, ...(share ? queue : [])].find((j) => j && j.cacheKey === cacheKey && !j.detail && !j.cancelling);
      if (same) {
        const part = !!same.partAt;
        if (same.readers) {
          if (!same.readers.some((r) => r.port === port && r.key === m.key)) same.readers.push(reader);
          if (!part && !same.started) return;
        } else if (remember && same.port !== port && ports.has(same.port)) {
          (same.followers ??= new Set()).add(port);
        } else same.port = port;
        send(port, { ...(part ? partialMessage(same) : { type: "running" }), key: m.key });
        if (part) noteShown(port, m.key, meta, null);
        return;
      }
      const split = !detail && chunks.length > 1 && (typeof staged === "function" ? staged(text, meta) : staged);
      const job = { ...reader, chars, chunks, cacheKey, used, textType, split, detail, readers: share ? [reader] : null };
      const saved = share ? paused.get(cacheKey) : null;
      if (saved) {
        paused.delete(cacheKey);
        const resumed = { ...job, results: saved, to: saved.length, resumeAt: saved.length, chunkMs: [], partAt: reader.queuedAt };
        rest.push(resumed);
        tell(resumed, partialMessage(resumed));
      } else if (detail) queue.unshift(job);
      else queue.push(job);
      next();
    }
    port.onDisconnect.addListener(() => {
      ports.delete(port); facts.delete(port); shown.delete(port); gate?.disconnect(port); onStats?.(port.sender?.tab?.id, null);
      withdraw(port);
    });
  }

  const extension = globalThis.chrome;
  extension?.runtime?.onConnect?.addListener(attachPort);
  // Content scripts that loaded before the panel opened are told to connect now.
  extension?.tabs?.query({ url: tabsUrl }).then((tabs) => {
    for (const tab of tabs) extension.tabs.sendMessage(tab.id, { type: `${name}-panel-ready` }).catch(() => {});
  }).catch(() => {});

  // 「清空记录」 in the footprint, the weekly clear, a write that failed (src/cover_store.js): what is
  // remembered (with the excerpts kept beside the results) is forgotten here and in storage. A page that asks again
  // is told nothing is known, and its text is read and scored anew.
  function forget() {
    if (!known) return;
    forgotten++;
    known.clear(); unsaved.clear();
    try { remember.clear(); } catch { /* forgotten in memory */ }
  }
  return { attachPort, onWorkerMessage, onWorkerReset, setEnabled, recheckAppeals, forget, get pending() { return queue.length + rest.length + (current ? 1 : 0); }, get ports() { return ports.size; } };
}
