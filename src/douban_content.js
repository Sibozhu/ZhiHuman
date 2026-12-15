import { route } from "./douban.js";
import { startDoubanFeed } from "./douban_feed.js";
import { ext } from "./ext.js";

if (route(location.href) && !globalThis.__zhDoubanFeed) {
  const alive = () => Boolean(ext.runtime?.id);
  const feed = globalThis.__zhDoubanFeed = startDoubanFeed(() => {
    if (!alive()) { queueMicrotask(() => feed.stop()); return null; }
    const port = ext.runtime.connect({ name: "douban-feed" });
    port.onDisconnect.addListener(() => { void ext.runtime.lastError; });
    return port;
  }, { wake: () => {
    if (alive()) return ext.runtime.sendMessage({ type: "wake" });
    queueMicrotask(() => feed.stop());
    return false;
  },
  // 「有人申诉」 and 「认为误报？去申诉」: the background opens the appeal page, or the one-click appeal after checking
  // it again, in a new tab (no page script, no referrer).
  openAppeal: (link) => { if (alive()) ext.runtime.sendMessage({ type: "open-appeal", link }).catch(() => {}); },
  openSubmit: (url) => { if (alive()) ext.runtime.sendMessage({ type: "open-submit", url }).catch(() => {}); } });
  ext.runtime.onMessage.addListener((m) => { if (m?.type === "douban-feed-panel-ready") feed.reconnect(); });
}
