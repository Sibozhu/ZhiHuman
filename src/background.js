import { modelStatus } from "./modelstore.js";
import { ext } from "./ext.js";
import { badgeFor, getSeen, news, setSeen } from "./changelog.js";
import { openTarget } from "./appeal_offer.js";
import { missingSites, syncArticleAccess, withCovers } from "./site_access.js";
import { grantedSites, registerCovers, restoreCovers, siteName, startOpenCovers } from "./bilibili_sites.js";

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

// The model runs in a hidden page (offscreen.html) so page badges work with the side panel closed.
// A tab or side panel can start the page, which closes itself when unused.
let creating = null;
async function ensureHost() {
  if (!ext.offscreen) return; // Firefox: the host is part of this page (background_firefox.js)
  if (await ext.offscreen.hasDocument()) return;
  creating ??= ext.offscreen.createDocument({
    url: "offscreen.html", reasons: __PULSE_TEST__ || __PULSE_URL__ ? ["WORKERS", "LOCAL_STORAGE"] : ["WORKERS"],
    justification: "Runs the on-device text detection model so page badges can appear while the side panel is closed." +
      (__PULSE_TEST__ || __PULSE_URL__ ? " Unless the user has turned anonymous usage statistics off, it also reads the locally stored statistics queue to send scheduled batches." : ""),
  }).finally(() => { creating = null; });
  await creating;
}

// Keep one deadline, not a periodic wake-up for every idle installation. The alarm exists only while an
// installation that has not turned the statistics off has a batch to send (schedulePulse in offscreen.js), so
// nothing starts the hidden page at browser start for anyone who turned them off or has nothing waiting. If the
// browser drops the alarm (it may, on an update), the page sets it again the next time a detection starts it.
if ((__PULSE_TEST__ || __PULSE_URL__) && ext.alarms && ext.offscreen) {
  const name = "pulse-due";
  async function wake() {
    await ensureHost();
    // A newly created host also checks due batches on startup.
    await ext.runtime.sendMessage({type:name}).catch(()=>{});
  }
  ext.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === name) wake().catch(()=>{});
  });
  ext.runtime.onMessage.addListener((m,sender,respond)=>{
    if (m?.type!=="pulse-schedule" || sender.url!==ext.runtime.getURL("offscreen.html")) return;
    const pending = Number.isFinite(m.when)
      ? ext.alarms.create(name,{when:Math.max(Date.now()+30000,m.when)})
      : ext.alarms.clear(name);
    pending.then(()=>respond(true),()=>respond(false));
    return true;
  });
}

ext.runtime.onMessage.addListener((m, sender, respond) => {
  if (m?.type === "wake") {
    ensureHost().then(() => respond(true), (e) => { console.warn("model host failed to start", e); respond(false); });
    return true;
  }
  // 「有人申诉」 and 「认为误报？去申诉」, from a card's badge or the side panel: opened here, in a new tab, so no
  // platform page can see or stop it. Only the appeals board's own pages are opened, and a one-click appeal only
  // after its hand-off passed every check again (src/appeal_offer.js).
  if (m?.type === "open-appeal" || m?.type === "open-submit") {
    const url = openTarget(m, !!sender.tab, sender.tab ? sender.url ?? sender.tab.url ?? null : null);
    if (!url) { respond(false); return; }
    ext.tabs.create({ url, ...(sender.tab ? { index: sender.tab.index + 1, windowId: sender.tab.windowId } : {}) }).then(() => respond(true), () => respond(false));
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
// Only a registered feed represents an enabled feature. A declined first
// prompt or an old grant kept after switching off must not trigger a warning.
const supportsCovers = !__FIREFOX__ && !!ext.scripting?.registerContentScripts;
const registeredFeed = async () => (await ext.scripting.getRegisteredContentScripts({ ids: ["bili-feed"] }))[0];
async function markNews() {
  const feed = supportsCovers && await registeredFeed();
  const gap = feed?.matches?.length ? missingSites(feed.matches) : [];
  const text = gap.length ? "缺" : badgeFor(news(await getSeen(), VERSION).entries);
  try {
    await ext.action.setBadgeText({ text });
    if (supportsCovers) await ext.action.setTitle({ title: gap.length
      ? "人乎 · B 站" + gap.map(siteName).join("和") + "待授权"
      : ext.runtime.getManifest().action.default_title });
    if (text) { await ext.action.setBadgeBackgroundColor({ color: "#b3261e" }); await ext.action.setBadgeTextColor?.({ color: "#ffffff" }); }
  } catch (e) { console.warn("marking the icon failed", e); }
}
// One at a time, in order: an install records what it has seen before the mark is worked out.
let marking = Promise.resolve();
const mark = (before) => (marking = marking.then(before).then(markNews).catch((e) => console.warn("marking the icon failed", e)));
// A new install has no model yet: show how to get it; there is no news for someone who just arrived. Firefox
// reports "install" each time the add-on is loaded again, with its storage kept: a record already there stays.
// Only the first welcome tab can claim this once. No persisted permission to
// start downloads on restart, manual navigation, update or Firefox reload.
let firstWelcome, initialSettings;
// The install tab only makes the request. Finish handing it to the model host
// even if the reader closes that tab before the host has been created.
let prepareInstall = async (upgrade = false) => {
  // Avoid launching a hidden page on unrelated updates. The host checks
  // again because the user may have removed the model in the meantime.
  if (upgrade) {
    if (!__MODEL__.remote) return false;
    const manifest = await (await fetch(ext.runtime.getURL("models/model_manifest.json"))).json();
    if (!(await modelStatus(manifest)).upgrade) return false;
  }
  await ensureHost();
  return ext.runtime.sendMessage({ type: "prepare-install", upgrade });
};
export function useLocalHost(prepare) { prepareInstall = prepare; }
ext.runtime.onMessage.addListener((m, sender, respond) => {
  const settings = m?.type === "initial-settings";
  if ((!settings && m?.type !== "first-download") || sender.url !== ext.runtime.getURL("welcome.html")) return;
  // Only the install tab may claim each action once. A paused or bundled
  // model must not prevent the tab from initializing sharing defaults.
  const tab = settings ? initialSettings : firstWelcome;
  if (!tab) { respond(false); return; }
  tab.then(id => {
    const ok = id != null && sender.tab?.id === id && tab === (settings ? initialSettings : firstWelcome);
    if (!ok) { respond(false); return; }
    if (settings) {
      initialSettings = null;
      respond(true);
      return;
    }
    firstWelcome = null;
    if (!m.automatic) { respond(false); return; }
    prepareInstall().then(respond, () => respond(false));
  });
  return true;
});
ext.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  // No UI is required. The host checks for a completed, outdated install
  // and the same network restrictions as a fresh download.
  if (reason === "update" && previousVersion && previousVersion !== VERSION) {
    prepareInstall(true).catch(e => console.warn("checking the installed model failed", e));
  }
  if (reason === "install") {
    const fresh = getSeen();
    initialSettings = firstWelcome = ext.tabs.create({ url: ext.runtime.getURL("welcome.html") })
      .then(async tab => (await fresh) === null ? tab.id : null, () => null);
  }
  mark(reason === "install" ? async () => { if ((await getSeen()) === null) await setSeen(VERSION); } : undefined);
});
// An update drops the scripts the side panel registered: the 知乎专栏 one (src/zhihu_column.js), where the access is
// still held, and the B 站 cover one (src/bilibili_sites.js), for the sites still held where the switch is on. Both
// are registered again here, without waiting for the panel to be opened. The switch is read by the hidden page,
// which is started for it only when a B 站 site is held. Chrome only: Firefox declares no optional site.
if (supportsCovers) {
  const biliSwitch = async () => { await ensureHost(); return ext.runtime.sendMessage({ type: "bili-switch" }); };
  ext.runtime.onInstalled.addListener(({ reason }) => {
    if (reason !== "update") return;
    syncArticleAccess().catch((e) => console.warn("registering the 知乎专栏 script failed", e));
    withCovers(() => restoreCovers(ext, biliSwitch)).then(() => mark(), e => console.warn("restoring B 站 failed", e));
  });
  // Reconcile browser-menu grants or revocations even with the panel closed.
  const changed = () => withCovers(async () => {
    if (!await registeredFeed()) return;
    const added = await registerCovers(ext.scripting, await grantedSites(ext.permissions));
    if (added.length) await startOpenCovers(ext, added);
  }).then(() => mark(), e => console.warn("refreshing B 站 access failed", e));
  ext.permissions.onRemoved.addListener(changed);
  ext.permissions.onAdded.addListener(changed);
}
ext.runtime.onStartup.addListener(() => mark()); // the mark does not survive a restart of the browser by itself
// Acknowledging news never clears a missing permission.
ext.runtime.onMessage.addListener((m, sender) => {
  if (m?.type !== "news-seen" && m?.type !== "cover-mark") return;
  if ([ext.runtime.getURL("welcome.html"), ext.runtime.getURL("sidepanel.html")].includes(sender.url?.split("?")[0])) mark();
});
// Switching the extension off and on again loses the mark without either event above. Late enough for an
// install to have recorded itself first.
setTimeout(() => mark(), 1500);
