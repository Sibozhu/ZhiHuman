// Where the builds send people and where they fetch from: zhihuman.web.app. The old GitHub Pages address
// (sibozhu.github.io/ZhiHuman/) stays only where an installed copy needs it to stay (see the list at the end).
// Run after `npm run build`, which builds dist/ with the default addresses.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { NAMESPACE, userscriptMetadata } from "../scripts/userscript-meta.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const WEB = "https://zhihuman.web.app/";
let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`ok   ${name}`); };

test("the extension fetches the appeals list from and links to zhihuman.web.app", () => {
  const dist = join(ROOT, "dist");
  const panel = readFileSync(join(dist, "sidepanel.js"), "utf8");
  // (esbuild may number the name: the shared appeals module has a SITE of its own.)
  assert.match(panel, new RegExp(`\\bSITE\\d* = "${WEB.replaceAll(".", "\\.")}"`), "dist/sidepanel.js: the website is zhihuman.web.app (built with SITE_URL set?)");
  assert.ok(readFileSync(join(dist, "offscreen.js"), "utf8").includes(`createAppealsStore({ site: "${WEB}" })`), "dist/offscreen.js: the list comes from zhihuman.web.app");
  assert.ok(readFileSync(join(dist, "sidepanel.html"), "utf8").includes(`href="${WEB}changelog/"`), "the news card's link");
  for (const file of readdirSync(dist, { recursive: true })) {
    if (!/\.(js|html|json)$/.test(file)) continue;
    assert.doesNotMatch(readFileSync(join(dist, file), "utf8"), /sibozhu\.github\.io/, `dist/${file} has no old address`);
  }
});

test("the userscript keeps its namespace and takes every address from the website", () => {
  const meta = userscriptMetadata(WEB, "9.9.9");
  const tag = (name) => new RegExp(`^// @${name}\\s+(.+)$`, "m").exec(meta)?.[1];
  // Tampermonkey knows the installed script by @name and @namespace: they must not change.
  assert.equal(tag("name"), "人乎 · ZhiHuman");
  assert.match(tag("namespace"), /^https:\/\/sibozhu\.github\.io\/ZhiHuman\/$/);
  assert.equal(NAMESPACE, tag("namespace"));
  assert.equal(tag("homepageURL"), WEB);
  assert.equal(tag("downloadURL"), `${WEB}downloads/zhihuman-zhihu.user.js`);
  assert.equal(tag("updateURL"), `${WEB}downloads/zhihuman-zhihu.user.js`);
  assert.equal(tag("version"), "9.9.9");
  // The script that was published with the old addresses has the same name and namespace.
  const shipped = readFileSync(join(ROOT, "docs", "downloads", "zhihuman-zhihu.user.js"), "utf8");
  assert.match(shipped, new RegExp(`^// @namespace\\s+${NAMESPACE.replaceAll(".", "\\.")}$`, "m"));
  assert.match(shipped, /^\/\/ @name\s+人乎 · ZhiHuman$/m);
});

test("the build scripts default to zhihuman.web.app", () => {
  assert.match(readFileSync(join(ROOT, "build.mjs"), "utf8"), /const SITE = process\.env\.SITE_URL \|\| "https:\/\/zhihuman\.web\.app\/"/);
  assert.match(readFileSync(join(ROOT, "scripts", "build-integrations.mjs"), "utf8"), /process\.env\.SITE_URL \|\| "https:\/\/zhihuman\.web\.app\/"/);
});

// Outside docs/ (the old copy itself), the old address may appear only here: the Firefox add-on id, the
// userscript's namespace, the default of the Pages build, and comments that explain them.
test("no other link to the old address", () => {
  const r = spawnSync("git", ["grep", "-n", "github[.]io", "--", ":!docs", ":!node_modules"], { cwd: ROOT, encoding: "utf8" });
  if (r.error || r.status > 1) { console.log("skip no git"); return; }
  const allowed = [
    /^scripts\/firefox\.mjs:\d+:export const GECKO_ID = "zhihuman@sibozhu\.github\.io";$/,
    /^scripts\/userscript-meta\.mjs:\d+:export const NAMESPACE = "https:\/\/sibozhu\.github\.io\/ZhiHuman\/";$/,
    /^scripts\/site\.mjs:\d+:const SITE = new URL\(\(process\.env\.SITE_URL \|\| `https:\/\/\$\{owner\.toLowerCase\(\)\}\.github\.io\$\{BASE\}`\)/,
    /^[^:]+:\d+:\s*(\/\/|#)/, // a comment
  ];
  const left = r.stdout.split("\n").filter(Boolean).filter((line) => !allowed.some((re) => re.test(line)));
  assert.deepEqual(left, []);
});

console.log(`${n} link tests passed`);
