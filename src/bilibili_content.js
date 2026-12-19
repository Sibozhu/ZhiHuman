// The content script on supported Bilibili sites. It is not in the manifest: the extension registers it when the reader
// turns the cover badges on and grants access to the site, and takes it away again when they are turned off.
import { startBilibiliFeed } from "./bilibili_feed.js";
import { coverSite } from "./bilibili_sites.js";
import { ext } from "./ext.js";

if (coverSite(location.href) && !globalThis.__zhBiliFeed) {
  const alive = () => Boolean(ext.runtime?.id);
  const feed = globalThis.__zhBiliFeed = startBilibiliFeed(() => {
    if (!alive()) { queueMicrotask(off); return null; } // the extension was updated or removed: this copy is done
    const port = ext.runtime.connect({ name: "bili-feed" });
    port.onDisconnect.addListener(() => { void ext.runtime.lastError; });
    return port;
  }, {
    wake: () => (alive() ? ext.runtime.sendMessage({ type: "wake" }) : Promise.reject(new Error("extension reloaded"))),
    // 「有人申诉」 and 「认为误报？去申诉」: the background opens the appeal page, or the one-click appeal after checking
    // it again, in a new tab (no page script, no referrer).
    openAppeal: (link) => { if (alive()) ext.runtime.sendMessage({ type: "open-appeal", link }).catch(() => {}); },
    openSubmit: (url) => { if (alive()) ext.runtime.sendMessage({ type: "open-submit", url }).catch(() => {}); },
  });
  function off() {
    if (alive()) ext.runtime.onMessage.removeListener(message);
    feed.stop();
    if (globalThis.__zhBiliFeed === feed) globalThis.__zhBiliFeed = null;
  }
  function message(m, sender, respond) {
    if (m?.type === "bili-feed-live") respond(true);
    else if (m?.type === "bili-feed-panel-ready") feed.reconnect();
    else if (m?.type === "bili-feed-off") off();
  }
  ext.runtime.onMessage.addListener(message);
}
