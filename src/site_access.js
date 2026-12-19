// The panel, welcome tab and update handler share one registration per feature.
// Serialise read/modify/write across windows. Never request access from here:
// that belongs in the click event, before the first await.
import { ext } from "./ext.js";
import { BILI_SITES, grantedSites, registerCovers, startOpenCovers } from "./bilibili_sites.js";
import { COLUMN_ID, COLUMN_PAGES, restoreColumn } from "./zhihu_column.js";

export const withCovers = work => navigator.locks.request("zhihuman-covers", work);
export const missingSites = sites => BILI_SITES.filter(site => !sites.includes(site));

export function syncArticleAccess() {
  return navigator.locks.request("zhihuman-column", async () => {
    const { granted, registered, added } = await restoreColumn(ext);
    if (added) {
      for (const tab of await ext.tabs.query({ url: COLUMN_PAGES })) {
        if (tab.discarded || tab.frozen) continue;
        const target = { tabId: tab.id };
        await ext.scripting.insertCSS({ target, files: ["zhihu_feed.css"] }).catch(() => {});
        await ext.scripting.executeScript({ target, files: ["zhihu_feed.js"] }).catch(() => {});
      }
    } else if (registered && !granted) {
      await ext.scripting.unregisterContentScripts({ ids: [COLUMN_ID] });
      for (const tab of await ext.tabs.query({ url: COLUMN_PAGES })) {
        ext.tabs.sendMessage(tab.id, { type: "column-stop" }).catch(() => {});
      }
    }
    return granted;
  });
}

// No argument means reconcile an existing preference, never opt a reader in.
// An explicit switch change also updates already open tabs without reloading.
export function syncCoverAccess(want) {
  return withCovers(async () => {
    const wasOn = localStorage.getItem("bili-feed") === "1";
    if (want == null && !wasOn) return [];
    const sites = want === false ? [] : await grantedSites(ext.permissions);
    const active = sites.length > 0;
    await registerCovers(ext.scripting, sites);
    if (active !== wasOn || want != null) localStorage.setItem("bili-feed", active ? "1" : "0");
    ext.runtime.sendMessage({ type: "cover-mark" }).catch(() => {});
    if (active) await startOpenCovers(ext, sites).catch(() => {});
    else for (const tab of await ext.tabs.query({ url: BILI_SITES }).catch(() => [])) {
      ext.tabs.sendMessage(tab.id, { type: "bili-feed-off" }).catch(() => {});
    }
    return sites;
  });
}
