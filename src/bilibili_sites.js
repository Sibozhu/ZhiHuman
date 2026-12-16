// Only desktop sites with video covers. Keep optional grants, registration and host wakeups in sync.
export const BILI_SITES = ["https://www.bilibili.com/*", "https://space.bilibili.com/*", "https://search.bilibili.com/*"];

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

// Chrome forgets the script registered above when the extension updates. The background registers it again then
// (src/background.js), so cover badges do not wait for the side panel to be opened: for the sites still held, and
// only where the switch is on. Access stays when the switch is turned off, and a script registered then would put
// 「未开启」 on every cover. `switchedOn` reads the switch (it lives in the extension pages' localStorage); it is
// asked only when a site is held. Resolves to { sites, on, registered }.
export async function restoreCovers(api, switchedOn) {
  const sites = await grantedSites(api.permissions);
  const on = sites.length > 0 && await switchedOn() === true;
  if (on) await registerCovers(api.scripting, sites);
  return { sites, on, registered: on };
}
