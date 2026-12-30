// The Firefox build: what Firefox loads must not carry Chrome-only keys, must run the background as
// an event page instead of a service worker, and must declare the side panel page as a sidebar.
import { readFileSync } from "node:fs";
import { toFirefoxManifest } from "../scripts/firefox.mjs";

let bad = 0; const check = (ok, what) => { console.log(ok ? "ok  " : "FAIL", what); if (!ok) bad++; };
const chromeManifest = JSON.parse(readFileSync(new URL("../static/manifest.json", import.meta.url), "utf8"));
const ff = toFirefoxManifest(chromeManifest);

check(ff.manifest_version === 3, "still manifest v3");
check(ff.background?.scripts?.join() === "background.js", "background runs as an event page");
check(!("service_worker" in (ff.background ?? {})), "no service worker: Firefox has none for extensions");
check(!("side_panel" in ff), "no side_panel key");
check(!ff.permissions.includes("sidePanel") && !ff.permissions.includes("offscreen"), "no sidePanel or offscreen permission");
check(ff.sidebar_action?.default_panel === "sidepanel.html", "the sidebar shows the side panel page");
check(ff.sidebar_action?.default_icon?.["16"] === chromeManifest.action.default_icon["16"], "the sidebar copies the toolbar icon");
check(ff.sidebar_action?.default_title === chromeManifest.action.default_title, "the sidebar copies the toolbar title");
check(ff.sidebar_action?.open_at_install === false, "the sidebar stays closed until the icon is clicked, as on Chrome");
for (const key of ["minimum_chrome_version", "cross_origin_embedder_policy", "cross_origin_opener_policy"]) {
  check(!(key in ff), `drops ${key}`);
}
check(ff.browser_specific_settings?.gecko?.strict_min_version === "128.0", "minimum version covers world: MAIN content scripts");
check(/^[^@\s]+@[^@\s]+$/.test(ff.browser_specific_settings?.gecko?.id ?? ""), "gecko id is set: " + ff.browser_specific_settings?.gecko?.id);
check(ff.permissions.join() === chromeManifest.permissions.filter((p) => p !== "sidePanel" && p !== "offscreen").join(), "keeps every permission except sidePanel and offscreen: " + ff.permissions.join());
check(ff.host_permissions.join() === chromeManifest.host_permissions.join(), "host permissions carry over");
check(ff.content_scripts.length === chromeManifest.content_scripts.length + 1 && ff.content_scripts[0].world === "MAIN", "content scripts carry over, including the MAIN-world page helper");
check(!ff.web_accessible_resources && ff.content_scripts.at(-1).js[0] === "home-presence.js", "Firefox signals presence only on the homepage");
check(ff.content_scripts.at(-1).matches.every(p => /^https:\/\/zhihuman\.web\.app\/(index\.html)?(\?\*)?$/.test(p)), "no script on admin, appeals or other paths");
check(ff.action.default_title === chromeManifest.action.default_title, "the toolbar button carries over");
check(chromeManifest.background.service_worker === "background.js" && chromeManifest.side_panel, "the Chrome manifest is left alone");
process.exit(bad ? 1 : 0);
