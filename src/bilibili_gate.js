// One gate for every Bilibili page that is open: the cover badges of all tabs together read one video at a time,
// a gap apart from start to start, and when Bilibili turns one page away all of them stop. It lives in the model host, which every page
// is connected to. A page asks for a slot before it reads a video and reports back what happened.
//   page -> { type: "slot", id }                         answered by { type: "gate", id, go: true } or { ..., paused: { until, why, kind } }
//   page -> { type: "slot-done", refused?, kind?, unused? }   kind: "refused" (Bilibili said so) or "errors" (several failures in a row)
//   page -> { type: "gate-resume" }                      the reader clicked a paused badge
//   all  <- { type: "gate-paused", until, why, kind } / { type: "gate-resumed" }
//
// How often: an allowance of `burst` reads that fills up again at one per `gapMs`. While there is allowance, reads
// follow one another `burstGapMs` apart (a screenful of covers shows its badges quickly); once it is used up they
// come one per `gapMs`, so over any long stretch Bilibili is asked no more often than without the allowance. After
// Bilibili has turned a page away the allowance is one read for `cautionMs`: the steady pace only, no bursts.
// The same when the record cannot be written (`save` returns false): what cannot be remembered is not handed out
// again at every start. While running, time is counted on `mono`, a clock that the system's clock being set does not
// move; the wall clock (`now`) only dates what is saved, for the time the host was not running.
export function makeGate({ onQueue, onRead, accelerate = () => false, gapMs = 2500, burst = 12, burstGapMs = 400, cautionMs = 7 * 24 * 3600e3, pauseMs = 5 * 60e3, pauseMaxMs = 60 * 60e3, holdMs = 60e3, load = () => null, save = () => {}, now = () => Date.now(), mono = now } = {}) {
  const ports = new Set(), waiters = [];
  // The production host opts in. Keep burst size and refusal backoff. Never award faster
  // refill while the host is asleep, storage is failing or the site is cautious.
  let successes = 0;
  const pace = () => successes >= 3 && !frail && now() >= cautious && accelerate() ? 0.8 : 1;
  let holder = null, lastStart = -Infinity, before = -Infinity, timer = null;
  const rec = load();
  // Nothing remembered: one read to begin with, the allowance fills from there.
  let { until = 0, why = null, kind = null, next = pauseMs, tokens = 1, at = now(), cautious = 0 } = rec ?? {};
  if (!Number.isFinite(tokens) || !Number.isFinite(at) || at > now()) { tokens = Math.min(1, Number.isFinite(tokens) ? tokens : 1); at = now(); } // a record that makes no sense: start slowly
  if (!Number.isFinite(cautious)) cautious = 0;
  // A record from before there was an allowance was only ever written after Bilibili had refused: treated as such.
  if (rec && rec.tokens === undefined && (until > 0 || next !== pauseMs)) { tokens = Math.min(tokens, 1); cautious = Math.max(cautious, (until > 0 ? until : now()) + cautionMs); }
  let frail = false, atMono = mono();
  const tell = (port, m) => { try { port.postMessage(m); } catch { /* page gone */ } };
  const pause = () => (now() < until ? { until, why, kind } : null);
  const room = () => (frail || now() < cautious ? 1 : Math.max(1, burst));
  const persist = () => { frail = save({ until, why, kind, next, tokens, at, cautious }) === false; if (frail) tokens = Math.min(tokens, 1); };
  function refill() { const m = mono(); tokens = Math.max(0, Math.min(room(), tokens + Math.max(0, m - atMono) / (gapMs * pace()))); atMono = m; at = now(); }
  // What filled up while the host was not running, by the wall clock, once. Then the record is written, which tells whether it can be.
  tokens = Math.max(0, Math.min(room(), tokens + Math.max(0, now() - at) / gapMs)); at = now();
  persist();
  if (frail) tokens = 0; // nothing can be remembered: each start waits a gap before its first read

  function release(used, success = false) {
    if (!holder) return;
    if (used) {
      refill();
      successes = success && now() >= cautious && !frail ? Math.min(successes + 1, 3) : 0;
    }
    clearTimeout(holder.timer); holder = null;
    if (!used) { lastStart = before; refill(); tokens = Math.min(room(), tokens + 1); persist(); } // a slot handed back unused costs nothing
    grant();
  }
  function grant() {
    clearTimeout(timer); timer = null;
    if (holder || !waiters.length) return;
    const p = pause();
    if (p) { for (const w of waiters.splice(0)) tell(w.port, { type: "gate", id: w.id, paused: p }); return; }
    refill();
    const wait = Math.max(lastStart + Math.min(burstGapMs, gapMs) * pace() - mono(), tokens >= 1 ? 0 : Math.ceil((1 - tokens) * gapMs * pace()));
    if (wait > 0) { timer = setTimeout(grant, wait); return; }
    const w = waiters.shift();
    // A page that never reports back (closed mid-read, crashed) gives the slot up after a while.
    holder = { port: w.port, accelerated: pace() < 1, timer: setTimeout(() => release(true), holdMs) };
    before = lastStart; lastStart = mono();
    tokens -= 1; persist();
    tell(w.port, { type: "gate", id: w.id, go: true });
  }

  return {
    attach(port) { ports.add(port); },
    hello: () => ({ pause: pause() }),
    disconnect(port) {
      ports.delete(port);
      for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].port === port) waiters.splice(i, 1);
      if (holder?.port === port) release(true);
    },
    // True when the message was for the gate.
    message(port, m) {
      if (m?.type === "slot") {
        waiters.push({ port, id: m.id });
        grant();
        // The page has waited for a visible cache miss. Overlap local
        // model initialization with the slot wait and subtitle requests.
        if (!pause()) onQueue?.();
        return true;
      }
      if (m?.type === "slot-done") {
        if (holder?.port !== port) return true;
        // Douban handles per-origin pauses itself, retaining this shared conservative pace.
        if (typeof m.refused === "string" || m.caution) {
          cautious = now() + cautionMs; tokens = 0; at = now(); atMono = mono();
        }
        if (typeof m.refused === "string") {
          until = now() + next; why = m.refused.slice(0, 80); kind = m.kind === "errors" ? "errors" : "refused"; next = Math.min(pauseMaxMs, next * 2);
          persist();
          for (const p of ports) tell(p, { type: "gate-paused", until, why, kind });
        } else if (!m.unused && (next !== pauseMs || m.caution || m.persistPause)) {
          next = pauseMs;
          persist();
        }
        const accelerated = holder.accelerated;
        release(!m.unused, !m.refused && m.success === true);
        if (!m.unused && port.sender?.tab?.incognito === false) {
          onRead?.({ accelerated, refused: m.kind === "refused", error: m.failed === true,
            success: m.success === true, cautious: now() < cautious || frail });
        }
        return true;
      }
      if (m?.type === "gate-resume") {
        until = 0; why = kind = null; persist();
        for (const p of ports) tell(p, { type: "gate-resumed" });
        grant();
        return true;
      }
      return false;
    },
    get state() { refill(); return { paused: pause(), waiting: waiters.length, held: Boolean(holder), next, tokens, cautious: now() < cautious }; },
  };
}
