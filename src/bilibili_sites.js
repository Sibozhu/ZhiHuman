// Only desktop sites with video covers. Keep optional grants, registration and host wakeups in sync.
const siteNames = new Map([
  ["https://www.bilibili.com/*", "主站"],
  ["https://space.bilibili.com/*", "个人空间"],
  ["https://search.bilibili.com/*", "搜索页"],
]);
export const BILI_SUBTITLE_PREFIX = "bili-subtitle-prefix";
export const BILI_SITES = [...siteNames.keys()];
export const siteName = site => siteNames.get(site);
export const coverSite = url => BILI_SITES.find(site => url?.startsWith(site.slice(0, -1)));

export async function grantedSites(permissions) {
  const allowed = await Promise.all(BILI_SITES.map(origin => permissions.contains({ origins: [origin] })));
  return BILI_SITES.filter((_, i) => allowed[i]);
}

// Older installations have just www. Never prompt during startup or drop existing access.
export async function registerCovers(scripting, matches) {
  const id = "bili-feed";
  const [old] = await scripting.getRegisteredContentScripts({ ids: [id] });
  if (!matches.length) {
    if (old) await scripting.unregisterContentScripts({ ids: [id] });
    return [];
  }
  const config = { id, matches, js: ["bilibili_feed.js"], css: ["bilibili_feed.css"], runAt: "document_idle", persistAcrossSessions: true };
  const added = matches.filter(url => !old?.matches.includes(url));
  if (!old) await scripting.registerContentScripts([config]);
  else if (added.length || old.matches.length !== matches.length) await scripting.updateContentScripts([config]);
  return added;
}

// Registration covers the next navigation. A tab can have finished loading before
// registration (especially during an update). Do not stack styles or restart a live
// feed. The probe only asks the extension in the top frame, never the page.
export async function startOpenCovers(api, sites) {
  if (!sites.length) return;
  const tabs = await api.tabs.query({ url: sites });
  await Promise.all(tabs.map(async tab => {
    if (tab.discarded || tab.frozen || !sites.includes(coverSite(tab.url))) return;
    const target = { tabId: tab.id };
    const live = await api.tabs.sendMessage(tab.id, { type: "bili-feed-live" }, { frameId: 0 }).catch(() => false);
    if (live === true) return;
    try {
      await api.scripting.insertCSS({ target, files: ["bilibili_feed.css"] });
      await api.scripting.executeScript({ target, files: ["bilibili_feed.js"] });
    } catch { /* tab closed, navigated or lost access */ }
  }));
}

// Chrome forgets the script registered above when the extension updates. The background registers it again then
// (src/background.js), so cover badges do not wait for the side panel to be opened: for the sites still held, and
// only where the switch is on. Access stays when the switch is turned off, and a script registered then would put
// 「未开启」 on every cover. `switchedOn` reads the switch (it lives in the extension pages' localStorage); it is
// asked only when a site is held. Resolves to { sites, on, registered }.
export async function restoreCovers(api, switchedOn) {
  const sites = await grantedSites(api.permissions);
  const on = sites.length > 0 && await switchedOn() === true;
  if (on) {
    await registerCovers(api.scripting, sites);
    await startOpenCovers(api, sites);
  }
  return { sites, on, registered: on };
}
