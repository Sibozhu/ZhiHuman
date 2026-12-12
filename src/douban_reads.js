import { makeGate } from "./bilibili_gate.js";
import { doubanFilmReviewUrl } from "./douban.js";

// The tab that gets the slot makes the anonymous request. Other tabs waiting for the same review get its reply.
export function makeDoubanReadGate({ onRead, holdMs = 12000, ...options } = {}) {
  const gate = makeGate({ burst: 1, gapMs: 2500, burstGapMs: 2500, ...options, holdMs });
  // Short-lived, bounded, in-memory reuse of successful anonymous full reads only.
  // Never keep private-window text or a failed/partial response. The DOM still wins on expansion.
  const recent = new Map(), now = options.mono ?? options.now ?? Date.now;
  const ttl = 120_000;
  function remember(key, reply) {
    const { input } = reply ?? {};
    if (input?.scope !== "full" || !input.text || input.text.length > 50_000) return;
    const expires = now() + ttl;
    const entry = { input, expires };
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
    const key = `${port.sender?.tab?.incognito === true ? "private" : "normal"}|${url}`;
    const cached = recent.get(key);
    if (cached && cached.expires > now()) {
      send(port, { type: "read-result", id, reply: { input: cached.input } });
      return;
    }
    let flight = flights.get(key);
    const first = !flight;
    if (first) {
      flight = { key, owner: port, members: new Map(), granted: false, timer: null };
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
    attach(port) { gate.attach(port); },
    hello: gate.hello,
    disconnect(port) {
      const flight = byPort.get(port);
      if (flight) withdraw(port, flight);
      gate.disconnect(port);
    },
    message(port, m) {
      if (m?.type === "slot") {
        const url = doubanFilmReviewUrl(m.url);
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
        gate.message(flight.ticket, { ...m, success: !m.retry && !m.reply?.refused && m.reply?.input?.scope === "full" });
        if (port.sender?.tab?.incognito !== true) onRead?.(!m.retry && m.reply?.refused === true);
        return true;
      }
      return false;
    },
  };
}
