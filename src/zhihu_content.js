import { startZhihuFeed } from "./zhihu_feed.js";
import { ext } from "./ext.js";

// The model runs in the extension's background page. It is started on demand and closes when unused,
// so the content script asks for it before connecting.
if (!globalThis.__zhihumanFeedActive) {
  globalThis.__zhihumanFeedActive = true;
  const alive = () => Boolean(ext.runtime?.id);
  const reconnect = startZhihuFeed(() => {
    if (!alive()) return null;
    const port = ext.runtime.connect({ name: "zhihu-feed" });
    port.onDisconnect.addListener(() => { void ext.runtime.lastError; });
    return port;
  }, {
    wake: () => (alive() ? ext.runtime.sendMessage({ type: "wake" }) : Promise.reject(new Error("extension reloaded"))),
    // Runs inside the reader's click, which is what lets the background open the side panel.
    openPanel: () => (alive() ? ext.runtime.sendMessage({ type: "open-panel" }).catch(() => false) : Promise.resolve(false)),
    // 「有人申诉」 and 「认为误报？去申诉」: the background opens the appeal page, or the one-click appeal after checking
    // it again, in a new tab (no page script, no referrer).
    openAppeal: (link) => { if (alive()) ext.runtime.sendMessage({ type: "open-appeal", link }).catch(() => {}); },
    openSubmit: (url) => { if (alive()) ext.runtime.sendMessage({ type: "open-submit", url }).catch(() => {}); },
  });
  const onMessage = (m) => {
    if (m?.type === "column-stop" && location.hostname === "zhuanlan.zhihu.com") { reconnect.stop(); globalThis.__zhihumanFeedActive = false; ext.runtime.onMessage.removeListener?.(onMessage); }
    if (m?.type === "zhihu-feed-panel-ready") reconnect();
  };
  ext.runtime.onMessage.addListener(onMessage);
}
