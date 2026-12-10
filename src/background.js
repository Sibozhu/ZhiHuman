import { ext } from "./ext.js";
import { badgeFor, getSeen, news, setSeen } from "./changelog.js";

// Chrome opens the panel through the sidePanel API; Firefox has no such API and shows the same
// page in a sidebar instead. Chrome's call names the window, Firefox's acts on the active window,
// which is the one the click came from either way.
const openPanel = (windowId) => (ext.sidePanel ? ext.sidePanel.open({ windowId }) : ext.sidebarAction.open());

// Clicking the toolbar icon opens the side panel for this window and grants activeTab for the page.
ext.action.onClicked.addListener((tab) => {
  // Must be called synchronously inside the user gesture; Firefox rejects sidebarAction.open()
  // outside a user action, and both calls below run before the first await.
  openPanel(tab.windowId).catch((e) => console.warn("opening the panel failed", e));
  // If the panel is already open, tell it which tab was just authorised.
  ext.runtime.sendMessage({ type: "action-clicked", tabId: tab.id, windowId: tab.windowId }).catch(() => {});
});

// The model runs in a hidden page (offscreen.html), so badges on zhihu keep working with the side panel
// closed. The page is made when a zhihu tab or a side panel asks for it and closes itself when unused.
let creating = null;
async function ensureHost() {
  if (!ext.offscreen) return; // Firefox: the host is part of this page (background_firefox.js)
  if (await ext.offscreen.hasDocument()) return;
  creating ??= ext.offscreen.createDocument({
    url: "offscreen.html", reasons: ["WORKERS"],
    justification: "Runs the on-device text detection model in a worker, so results can be shown on zhihu.com while the side panel is closed.",
  }).finally(() => { creating = null; });
  await creating;
}

ext.runtime.onMessage.addListener((m, sender, respond) => {
  if (m?.type === "wake") {
    ensureHost().then(() => respond(true), (e) => { console.warn("model host failed to start", e); respond(false); });
    return true;
  }
  if (m?.type === "open-panel" && sender.tab) {
    // Sent from a click on a badge: on Chrome that is still inside the user gesture sidePanel.open requires.
    // Firefox does not carry the gesture across a message, so the page is told to point at the toolbar icon.
    if (!ext.sidePanel) { respond(false); return; }
    ext.sidePanel.open({ windowId: sender.tab.windowId }).then(() => respond(true), (e) => { console.warn("sidePanel.open failed", e); respond(false); });
    return true;
  }
});

// After an update that brought something worth telling, the toolbar icon carries a mark until the reader has
// looked at the card in the side panel. Nothing is opened: an update happens while the reader is busy elsewhere.
const VERSION = ext.runtime.getManifest().version;
async function markNews() {
  const text = badgeFor(news(await getSeen(), VERSION).entries);
  try {
    await ext.action.setBadgeText({ text });
    if (text) { await ext.action.setBadgeBackgroundColor({ color: "#b3261e" }); await ext.action.setBadgeTextColor?.({ color: "#ffffff" }); }
  } catch (e) { console.warn("marking the icon failed", e); }
}
// A new install has no model yet: show how to get it; there is no news for someone who just arrived.
ext.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "install") { await setSeen(VERSION); ext.tabs.create({ url: ext.runtime.getURL("welcome.html") }); }
  markNews();
});
ext.runtime.onStartup.addListener(markNews); // the mark does not survive a restart of the browser by itself
ext.runtime.onMessage.addListener((m) => { if (m?.type === "news-seen") markNews(); });
