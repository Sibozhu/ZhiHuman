import { ext } from "./ext.js";
// The side panel's end of the model host (offscreen.js). RemoteWorker stands in for the Worker the panel
// used to own: same postMessage / terminate / events, but the real worker lives in the background page
// and is shared with the zhihu badges and with panels in other windows.
let port = null, connecting = null, current = null;
const handlers = { hello: null, stats: null, phase: null, speed: null, "speed-reset": null };

function onMessage(m) {
  if (m.t === "attached") { if (current && current.gen == null) current.gen = m.gen; }
  else if (m.t === "w") { if (current && current.gen === m.gen) current.emit("message", { data: m.m }); }
  else if (m.t === "gone") { if (current && current.gen === m.gen) { const w = current; current = null; w.emit("error", { message: m.message ?? "推理线程已重置" }); } }
  else handlers[m.t]?.(m);
}

function connect() {
  if (port) return Promise.resolve(port);
  connecting ??= ext.runtime.sendMessage({ type: "wake" }).catch(() => false).then(() => {
    const p = ext.runtime.connect({ name: "engine" });
    p.onMessage.addListener(onMessage);
    p.onDisconnect.addListener(() => {
      void ext.runtime.lastError;
      if (port !== p) return;
      port = null;
      // The host went away (it was reloaded): whatever was running is lost.
      if (current) { const w = current; current = null; w.emit("error", { message: "后台的推理页面已关闭" }); }
    });
    port = p; connecting = null;
    return p;
  });
  return connecting;
}

// Messages keep their order: each waits for the connection, then for the one before it.
let chain = Promise.resolve();
export function send(message) {
  chain = chain.then(connect).then((p) => { try { p.postMessage(message); } catch { /* reconnects on the next send */ } }).catch(() => {});
  return chain;
}

// on.hello({ phase, modelOk, stats }), on.stats({ tabId, stats }), on.phase({ phase })
export function openEngine(on) { Object.assign(handlers, on); return send({ t: "panel" }); }

export class RemoteWorker {
  constructor() { this.gen = null; this.listeners = { message: [], error: [] }; current = this; }
  addEventListener(type, fn) { this.listeners[type]?.push(fn); }
  emit(type, event) { for (const fn of this.listeners[type]) fn(event); }
  postMessage(m) {
    if (m.type === "init") { const { type, ...params } = m; send({ t: "init", params }); }
    else send({ t: "post", m });
  }
  // The welcome tab only watches preparation. Drop its port as soon as it finishes
  // so it neither holds the model in RAM nor counts as an open panel afterwards.
  release() {
    if (current !== this) return;
    current = null;
    const p = port;
    port = null;
    p?.disconnect();
  }
  terminate() {
    if (current === this) current = null;
    // Sent after anything already queued, with the generation known by then.
    chain = chain.then(() => { if (this.gen != null && port) try { port.postMessage({ t: "terminate", gen: this.gen }); } catch { /* host gone */ } });
  }
}
