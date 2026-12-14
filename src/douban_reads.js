import { makeGate } from "./bilibili_gate.js";
import { DOUBAN_ORIGINS, publicUrl } from "./douban.js";

// The tab that gets the slot makes the anonymous request. Other tabs waiting for the same review get its reply.
export function makeDoubanReadGate({ onRead, holdMs = 12000, ...options } = {}) {
  // One global request budget, but a refusal only blocks reads on the origin that returned it.
  // Existing single-origin pause records refer to movie.douban.com.
  const { load, save, pauseMs = 300_000, pauseMaxMs = 3_600_000 } = options;
  const wall = options.now ?? Date.now;
  const saved = load?.();
  const pauses = new Map(DOUBAN_ORIGINS.map(origin => [origin, saved?.pauses?.[origin] ??
    (origin === "https://movie.douban.com" && saved?.until ? { until: saved.until, why: saved.why, kind: saved.kind, next: saved.next } : null)]));
  const clients = new Set();
  function originOf(port) {
    const url = port.sender?.url ?? port.sender?.tab?.url;
    try { return new URL(url).origin; } catch { return null; }
  }
  const paused = origin => pauses.get(origin)?.until > wall() ? pauses.get(origin) : null;
  const gate = makeGate({
    burst: 1, gapMs: 2500, burstGapMs: 2500, ...options, holdMs,
    load: () => saved && { ...saved, until: 0, next: pauseMs },
    save: state => save?.({ ...state, pauses: Object.fromEntries(pauses) }),
  });
  // Short-lived, bounded, in-memory reuse of successful anonymous full reads only.
  // Never keep private-window text or a failed/partial response. The DOM still wins on expansion.
  const recent = new Map(), now = options.mono ?? options.now ?? Date.now;
  const ttl = 120_000;
  function remember(key, reply) {
    const { input, post } = reply ?? {};
    if (input?.scope !== "full" || !input.text || input.text.length > 50_000) return;
    const expires = now() + ttl;
    // `post`: what the fetched page said about the review (title, counts), kept with its text and no longer.
    const entry = { input, expires, ...(post && typeof post === "object" ? { post } : {}) };
    recent.set(key, entry);
    if (recent.size > 32) recent.delete(recent.keys().next().value);
    const timer = setTimeout(() => { if (recent.get(key)?.expires === expires) recent.delete(key); }, ttl);
    timer.unref?.();
  }
  const flights = new Map(), byPort = new Map();
  const send = (port, message) => { try { port.postMessage(message); } catch { /* tab closed */ } };

  function finish(flight, reply) {
    clearTimeout(flight.timer);
    flights.delete(flight.key);
    for (const [port, id] of flight.members) {
      byPort.delete(port);
      send(port, { type: "read-result", id, ...reply });
    }
  }

  function withdraw(port, flight, unused = false) {
    byPort.delete(port);
    flight.members.delete(port);
    if (port !== flight.owner) return;
    finish(flight, { retry: true });
    if (flight.granted && unused) gate.message(flight.ticket, { type: "slot-done", unused: true });
    else gate.disconnect(flight.ticket);
  }

  function join(port, id, url) {
    if (byPort.has(port)) return;
    const origin = new URL(url).origin;
    const pause = paused(origin);
    if (pause) { send(port, { type: "read-result", id, paused: pause }); return; }
    const key = `${port.sender?.tab?.incognito === true ? "private" : "normal"}|${url}`;
    const cached = recent.get(key);
    if (cached && cached.expires > now()) {
      send(port, { type: "read-result", id, reply: { input: cached.input, ...(cached.post ? { post: cached.post } : {}) } });
      return;
    }
    let flight = flights.get(key);
    const first = !flight;
    if (first) {
      flight = { key, origin, owner: port, members: new Map(), granted: false, timer: null };
      flight.ticket = { postMessage(slot) {
        if (!slot.go) { finish(flight, { paused: slot.paused }); return; }
        flight.granted = true;
        flight.timer = setTimeout(() => withdraw(port, flight), holdMs);
        send(port, slot);
      } };
      flights.set(key, flight);
    }
    flight.members.set(port, id);
    byPort.set(port, flight);
    if (first) gate.message(flight.ticket, { type: "slot", id });
  }

  return {
    attach(port) { clients.add(port); },
    hello: port => ({ pause: paused(originOf(port)) }),
    disconnect(port) {
      const flight = byPort.get(port);
      if (flight) withdraw(port, flight);
      clients.delete(port);
    },
    message(port, m) {
      if (m?.type === "slot") {
        const origin = originOf(port);
        const url = origin && publicUrl(m.url, origin);
        if (url) join(port, m.id, url);
        else send(port, { type: "read-result", id: m.id, reply: {} });
        return true;
      }
      if (m?.type === "read-withdraw" || m?.type === "slot-done") {
        const flight = byPort.get(port);
        if (!flight || flight.members.get(port) !== m.id) return true;
        if (m.type === "read-withdraw") { withdraw(port, flight, true); return true; }
        if (flight.owner !== port || !flight.granted) return true;
        if (!m.retry && !m.refused && !m.reply?.refused && port.sender?.tab?.incognito !== true) remember(flight.key, m.reply);
        finish(flight, { reply: m.reply, retry: m.retry });
        const { origin } = flight;
        const refused = !m.retry && (m.refused || m.reply?.refused);
        const success = !m.retry && !refused && m.reply?.input?.scope === "full";
        const persistPause = success && pauses.get(origin) != null;
        if (refused) {
          const delay = pauses.get(origin)?.next ?? pauseMs;
          const pause = { until: wall() + delay, next: Math.min(pauseMaxMs, delay * 2),
            why: "豆瓣暂时无法读取公开正文", kind: m.kind === "errors" ? "errors" : "refused" };
          pauses.set(origin, pause);
          for (const client of clients) if (originOf(client) === origin) send(client, { type: "gate-paused", ...pause });
          // Cancel queued same-origin reads before releasing the shared slot.
          for (const waiting of flights.values()) {
            if (waiting.origin !== origin) continue;
            gate.disconnect(waiting.ticket);
            finish(waiting, { paused: pause });
          }
        } else if (success) pauses.set(origin, null);
        gate.message(flight.ticket, { type: "slot-done", caution: Boolean(refused), persistPause, success });
        if (port.sender?.tab?.incognito !== true) onRead?.(!m.retry && m.reply?.refused === true);
        return true;
      }
      return false;
    },
  };
}
