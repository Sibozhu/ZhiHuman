// Uploads release/zhihuman-chrome-web-store.zip to the Chrome Web Store and submits it for review (API v2).
//
//   node scripts/publish-store.mjs status              read-only: what the store has published / in review
//   node scripts/publish-store.mjs check               status + verify the local ZIP could be submitted
//   node scripts/publish-store.mjs submit --confirm    upload the ZIP and submit it for review
//
// Credentials, one of:
//   CWS_ACCESS_TOKEN                      a short-lived OAuth token with the chromewebstore scope (e.g. from CI)
//   CWS_SERVICE_ACCOUNT_KEY=/path/key.json  a service-account key; default ~/.config/zhihuman/cws-key.json
// The service account must be added under Publisher > Settings > Service account in the developer dashboard.
// The publisher ID comes from CWS_PUBLISHER_ID or ~/.config/zhihuman/publisher-id; CWS_ITEM_ID overrides the item (for forks).
import { createSign } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG = join(homedir(), ".config", "zhihuman");
const PUBLISHER = process.env.CWS_PUBLISHER_ID || (existsSync(join(CONFIG, "publisher-id")) ? readFileSync(join(CONFIG, "publisher-id"), "utf8").trim() : "");
const ITEM = process.env.CWS_ITEM_ID || "lpipdnncdhocbkjcdcmdbfnfmcbogdio";
const NAME = `publishers/${PUBLISHER}/items/${ITEM}`;
const API = process.env.CWS_API_BASE || "https://chromewebstore.googleapis.com"; // overridden only by the mock in tests
const SCOPE = "https://www.googleapis.com/auth/chromewebstore";
const ZIP = join(ROOT, "release", "zhihuman-chrome-web-store.zip");

const fail = (message) => { console.error(message); process.exit(1); };
if (!PUBLISHER) fail(`Set CWS_PUBLISHER_ID, or write the publisher ID (developer dashboard > Publisher > Settings) to ${join(CONFIG, "publisher-id")}.`);
const b64url = (value) => Buffer.from(value).toString("base64url");

async function accessToken() {
  if (process.env.CWS_ACCESS_TOKEN) return process.env.CWS_ACCESS_TOKEN;
  const path = process.env.CWS_SERVICE_ACCOUNT_KEY || join(CONFIG, "cws-key.json");
  if (!existsSync(path)) fail(`No credentials: set CWS_ACCESS_TOKEN, or put a service-account key at ${path} (or point CWS_SERVICE_ACCOUNT_KEY at it).`);
  if (statSync(path).mode & 0o077) fail(`${path} is readable by other users. Run: chmod 600 ${path}`);
  const key = JSON.parse(readFileSync(path, "utf8"));
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: key.token_uri, iat: now, exp: now + 600 }))}`;
  const assertion = `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(key.private_key).toString("base64url")}`;
  const res = await fetch(key.token_uri, { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) fail(`Could not get an access token (HTTP ${res.status}): ${body.error_description || body.error || "no details"}`);
  return body.access_token;
}

async function call(token, method, path, body) {
  const res = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body && !(body instanceof Uint8Array) ? { "Content-Type": "application/json" } : {}) }, body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  if (!res.ok) fail(`${method} ${path} failed (HTTP ${res.status}):\n${text}`);
  return json ?? {};
}

const versions = (revision) => (revision?.distributionChannels ?? []).map((c) => c.crxVersion).filter(Boolean);
// Chrome compares versions as up to four dot-separated integers.
function compare(a, b) {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 4; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return Math.sign(d); }
  return 0;
}

function describe(status) {
  const pub = status.publishedItemRevisionStatus, sub = status.submittedItemRevisionStatus;
  console.log(`published: ${pub ? `${pub.state} ${versions(pub).join(", ") || "(no version reported)"}` : "nothing"}`);
  console.log(`submitted: ${sub ? `${sub.state} ${versions(sub).join(", ") || "(no version reported)"}` : "nothing since the last publish"}`);
  if (status.lastAsyncUploadState) console.log(`last async upload: ${status.lastAsyncUploadState}`);
  if (status.takenDown) console.log("The item is taken down.");
  if (status.warned) console.log("The item has a policy warning.");
}

// The version and permissions of the ZIP, read from the manifest at its root.
function localPackage() {
  if (!existsSync(ZIP)) fail("release/zhihuman-chrome-web-store.zip is missing. Run: npm run build && python3 scripts/package.py");
  const entry = (name) => JSON.parse(execFileSync("python3", ["-c", "import sys,zipfile;sys.stdout.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]).decode())", ZIP, name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  let manifest, info;
  try { manifest = entry("manifest.json"); }
  catch { fail("The ZIP has no manifest.json at its root, so the store would reject it."); }
  // What is uploaded is this file, whatever dist/ holds now: an older ZIP of the same version, made with the other
  // statistics setting or as a test build, must not go out because packaging was refused later.
  try { info = entry("build-info.json"); }
  catch { fail("The ZIP does not say how it was built (no build-info.json). Rebuild and repackage."); }
  if (info.channel !== "release" || info.quickFirstBatch || info.syncNow) fail("The ZIP is a test build. Rebuild with a plain `npm run build` and repackage.");
  // … nor one built from the earlier code of this version, in which statistics asked first (build.mjs).
  if (info.countsDefault !== "on") fail("The ZIP was built from older code (statistics that ask first, or another default). Rebuild and repackage.");
  const intended = process.env.RELEASE_STATS;
  if (!["on", "off"].includes(intended) || (intended === "on") !== info.statistics)
    fail(`The ZIP was built ${info.statistics ? "with" : "without"} the statistics collector. Set RELEASE_STATS=on or RELEASE_STATS=off to say which one this release is meant to be; they must agree.`);
  if ((manifest.host_permissions ?? []).includes("<all_urls>")) fail("The ZIP is a test build (it grants every site up front). Rebuild without TEST_GRANT_ALL_SITES.");
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  if (manifest.version !== pkg.version) fail(`The ZIP is v${manifest.version} but package.json is v${pkg.version}. Rebuild and repackage.`);
  return manifest;
}

function checkSubmittable(status, manifest) {
  const known = [...versions(status.publishedItemRevisionStatus), ...versions(status.submittedItemRevisionStatus)];
  const newest = known.sort(compare).at(-1);
  if (newest && compare(manifest.version, newest) <= 0) fail(`The ZIP is v${manifest.version}; the store already has v${newest}. Raise the version in package.json and static/manifest.json.`);
  if (status.submittedItemRevisionStatus?.state === "PENDING_REVIEW") fail("A submission is already in review. Wait for it, or cancel it in the developer dashboard.");
  console.log(`local ZIP: v${manifest.version}, statistics ${process.env.RELEASE_STATS}, ${(statSync(ZIP).size / 1e6).toFixed(2)} MB — can be submitted.`);
}

const [command, ...flags] = process.argv.slice(2);
if (!["status", "check", "submit"].includes(command)) fail("Usage: node scripts/publish-store.mjs status | check | submit --confirm");
const token = await accessToken();
const status = await call(token, "GET", `/v2/${NAME}:fetchStatus`);
describe(status);
if (command === "status") process.exit(0);
const manifest = localPackage();
checkSubmittable(status, manifest);
if (command === "check") process.exit(0);
if (!flags.includes("--confirm")) fail("Nothing was sent. Add --confirm to upload this ZIP and submit it for review.");

let upload = await call(token, "POST", `/upload/v2/${NAME}:upload`, readFileSync(ZIP));
let state = upload.uploadState;
for (let i = 0; state === "IN_PROGRESS" && i < 60; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  state = (await call(token, "GET", `/v2/${NAME}:fetchStatus`)).lastAsyncUploadState ?? state;
}
if (state !== "SUCCEEDED") fail(`The upload did not succeed (state ${state}):\n${JSON.stringify(upload, null, 2)}`);
console.log(`uploaded v${upload.crxVersion ?? manifest.version}`);
const published = await call(token, "POST", `/v2/${NAME}:publish`);
for (const w of published.warningInfo?.warnings ?? []) console.log(`warning: ${w.reason} ${w.description ?? ""}`);
console.log(`submitted: ${published.state ?? "(no state reported)"}. Chrome publishes it once review passes.`);
