// Turns the Chrome manifest into the one Firefox loads. Kept separate from the build so the
// transformation can be tested without running esbuild or touching the file system.
//
// Firefox runs Manifest V3 extensions with an event page instead of an extension service worker,
// and it has no side panel API: the same page is declared as a sidebar. The remaining keys this
// drops are Chrome-only and would only produce "unexpected property" warnings in Firefox.

// The add-on id Firefox knows every install by. It is permanent: it only looks like the old website address, and a
// new id would leave every installed copy without updates.
export const GECKO_ID = "zhihuman@sibozhu.github.io";
// 128 is where content_scripts gained `world: "MAIN"`, which the zhihu page helper relies on.
export const GECKO_MIN_VERSION = "128.0";

const CHROME_ONLY_KEYS = ["minimum_chrome_version", "cross_origin_embedder_policy", "cross_origin_opener_policy", "side_panel"];
const CHROME_ONLY_PERMISSIONS = new Set(["sidePanel", "offscreen"]);

export function toFirefoxManifest(chromeManifest, reporting = false) {
  const source = structuredClone(chromeManifest);
  const panel = source.side_panel?.default_path;
  if (!panel) throw new Error("manifest has no side_panel.default_path to use as the sidebar");
  if (!source.action) throw new Error("manifest has no action to copy the sidebar icon and title from");

  const mf = {};
  for (const [key, value] of Object.entries(source)) {
    if (CHROME_ONLY_KEYS.includes(key) || key === "background") continue;
    mf[key] = value;
  }
  // A Firefox installation has a random extension origin. Signal presence
  // on the top-level landing page only, without exposing a resource URL.
  if (mf.web_accessible_resources) {
    mf.web_accessible_resources = mf.web_accessible_resources.filter(
      entry => !(entry.resources?.length === 1 && entry.resources[0] === "installed.txt"));
    if (!mf.web_accessible_resources.length) delete mf.web_accessible_resources;
  }
  (mf.content_scripts ??= []).push({
    matches: ["https://zhihuman.web.app/", "https://zhihuman.web.app/?*", "https://zhihuman.web.app/index.html", "https://zhihuman.web.app/index.html?*"],
    js: ["home-presence.js"], run_at: "document_end",
  });
  mf.permissions = (source.permissions ?? []).filter((p) => !CHROME_ONLY_PERMISSIONS.has(p));
  // Loaded as a document: Firefox has no extension service worker. The model host is bundled into it.
  mf.background = { scripts: ["background.js"] };
  mf.sidebar_action = {
    default_panel: panel,
    default_title: source.action.default_title,
    default_icon: source.action.default_icon,
    // Chrome shows the panel only after the icon is clicked; do the same here.
    open_at_install: false,
  };
  mf.browser_specific_settings = { gecko: { id: GECKO_ID, strict_min_version: GECKO_MIN_VERSION } };
  if (reporting) {
    mf.permissions.push("alarms");
    mf.browser_specific_settings.gecko.strict_min_version = "140.0";
    mf.browser_specific_settings.gecko.data_collection_permissions = {
      required: ["none"],
      optional: ["technicalAndInteraction", "browsingActivity", "websiteActivity", "websiteContent", "personallyIdentifyingInfo", "personalCommunications"],
    };
  }
  return mf;
}
