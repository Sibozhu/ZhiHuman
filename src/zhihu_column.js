// 知乎专栏 (zhuanlan.zhihu.com) is not a required site, so its content script is registered at run time, wherever
// the access is held (src/sidepanel.js). Chrome forgets scripts registered that way when the extension updates; the
// background registers it again then (src/background.js), so column badges do not wait for the side panel to open.
export const COLUMN_ID = "zhihu-column";
export const COLUMN_ORIGINS = ["https://zhuanlan.zhihu.com/*"];
export const COLUMN_PAGES = ["https://zhuanlan.zhihu.com/p/*"];
export const COLUMN_SCRIPT = { id: COLUMN_ID, matches: COLUMN_PAGES, js: ["zhihu_feed.js"], css: ["zhihu_feed.css"], runAt: "document_idle" };

// Registers the script if the access is held and it is not registered. Resolves to what it found and did:
// { granted, registered, added }.
export async function restoreColumn(api) {
  const registered = (await api.scripting.getRegisteredContentScripts({ ids: [COLUMN_ID] })).length > 0;
  const granted = await api.permissions.contains({ origins: COLUMN_ORIGINS });
  if (granted && !registered) await api.scripting.registerContentScripts([COLUMN_SCRIPT]);
  return { granted, registered, added: granted && !registered };
}
