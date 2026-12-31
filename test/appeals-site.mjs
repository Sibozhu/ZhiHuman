// The website, and the appeals board (申诉公示) on it: what scripts/site.mjs builds, and the three appeals pages in a
// real browser. The browser runs the pages as zhihuman.web.app serves them (the hosting rewrite of /review/**, the
// pages' CSP), against a stand-in of the endpoint contract (Apps Script, with its redirect to googleusercontent),
// a stand-in of the Firestore REST reads, and a stand-in of Turnstile that behaves like Cloudflare's documented test
// site keys. Nothing here reaches the network: every request the pages make is answered by this file or refused.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import puppeteer from "puppeteer";
import * as R from "../src/appeal_rules.js";
import { OFFLINE } from "./offline.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const T = R.TEXT;
let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log(`ok   ${name}`); };

// ---------------------------------------------------------------------------------------------------------------
// Builds.

const DEPLOYMENT = "AKfycb" + "Stand1nEndpo1nt_for-the-appeals-site-tests";
const ENDPOINT = `https://script.google.com/macros/s/${DEPLOYMENT}/exec`;
const PASS_KEY = "1x00000000000000000000AA", BLOCK_KEY = "2x00000000000000000000AB", DUMMY_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";
const WEBSITE = { SITE_URL: "https://zhihuman.web.app/", SITE_BASE: "/" };
const buildAt = (out, env) => {
  const { SITE_URL, SITE_BASE, CANONICAL_URL, REPO, APPEALS_DEPLOYMENT, TURNSTILE_SITEKEY, PULSE_DEPLOYMENT, ...rest } = process.env;
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "site.mjs"), out], { encoding: "utf8", env: { ...rest, ...env } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r;
};
const PAGES = ["", "roadmap/", "install/", "install/chrome/", "install/edge/", "install/firefox/", "install/tampermonkey/", "install/dsh/", "install/macos/", "allowlist/", "review/new/", "privacy/", "changelog/"];
const APPEAL_PAGES = ["allowlist/index.html", "review/claim.html", "review/new/index.html"];
const read = (out, f) => readFileSync(join(out, f), "utf8");
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const site = mkdtempSync(join(tmpdir(), "zh-appeals-site-"));
const blocked = mkdtempSync(join(tmpdir(), "zh-appeals-blocked-"));
const bare = mkdtempSync(join(tmpdir(), "zh-appeals-bare-"));
const mirror = mkdtempSync(join(tmpdir(), "zh-appeals-mirror-"));
process.on("exit", () => { for (const d of [site, blocked, bare, mirror]) rmSync(d, { recursive: true, force: true }); });
buildAt(site, { ...WEBSITE, APPEALS_DEPLOYMENT: DEPLOYMENT, TURNSTILE_SITEKEY: PASS_KEY });
buildAt(blocked, { ...WEBSITE, APPEALS_DEPLOYMENT: DEPLOYMENT, TURNSTILE_SITEKEY: BLOCK_KEY });
buildAt(bare, WEBSITE);
buildAt(mirror, {});

await test("the website builds its pages, the board's three pages and the files installed copies fetch", () => {
  for (const f of ["index.html", "404.html", "allowlist/index.html", "allowlist/schema.json", "allowlist.json", "review/claim.html", "review/new/index.html", "submit/index.html",
    "privacy/index.html", "assets/site.css", "assets/board.css", "assets/theme.js", "assets/grain.svg", "assets/appeals.js", "assets/submit.js", "assets/icon.svg", "assets/zhihu-question.png"]) {
    assert.ok(existsSync(join(site, f)), f);
  }
  // The old extension keeps the newer of its packed list and this one: empty, dated the day the allowlist ended.
  assert.deepEqual(JSON.parse(read(site, "allowlist.json")), { format: 1, updated: "2026-12-15", count: 0, entries: [] });
  assert.deepEqual(readFileSync(join(site, "allowlist", "schema.json")), readFileSync(join(ROOT, "allowlist", "schema.json")));
  // /appeals/ belongs to publish-index on the maintenance machine, never to this build.
  assert.ok(!existsSync(join(site, "appeals")));
  assert.ok(!existsSync(join(site, "assets", "allowlist.js")));
  assert.ok(read(site, "privacy/index.html").includes(readFileSync(join(ROOT, "site", "privacy.html"), "utf8")));
  for (const path of PAGES) {
    const html = read(site, path + "index.html");
    assert.ok(!html.includes('http-equiv="refresh"'), `${path}: the website's own pages are not redirects`);
    assert.ok(html.includes(`<link rel="canonical" href="https://zhihuman.web.app/${path}">`), path);
    assert.doesNotMatch(html, /github\.io/, `${path}: no link to the old copy`);
    // Navigation and footer, the same on every page.
    assert.ok(html.includes(">申诉公示</a>") && !/>白名单</.test(html), `${path}: navigation says 申诉公示`);
    assert.ok(html.includes(escHtml(T.footer) + "见<a href="), `${path}: footer`);
    assert.ok(!html.includes("申请加入白名单") && !html.includes("issues/new?template=allowlist.yml"), `${path}: no allowlist application`);
  }
  const home = read(site, "index.html");
  assert.ok(home.includes('<a href="./privacy/">隐私政策</a>'));
  assert.ok(home.includes('<a href="review/new/">放上申诉公示</a>') && home.includes('<a href="allowlist/">查看申诉公示</a>'));
  // An install guide's next steps lead to the board.
  assert.ok(read(site, "install/chrome/index.html").includes('<a href="../../allowlist/"><strong>被误报了'));
  // 知乎专栏 access is part of the 知乎 switch (as in the README): there is no 「授权专栏文章页」 to click any more.
  const zhihuGuide = read(site, "install/chrome/index.html").match(/<h2 id="zhihu">[\s\S]*?<h2 /)[0];
  assert.ok(!zhihuGuide.includes("授权专栏") && zhihuGuide.includes("重新打开知乎开关") &&
    zhihuGuide.includes("专栏文章页点<strong>检测当前页面</strong>"), zhihuGuide);
  for (const browser of ["chrome", "edge"]) {
    const guide = read(site, "install/" + browser + "/index.html");
    assert.match(guide, /一键授权[\s\S]+知乎专栏和 B 站主站、个人空间、搜索页/);
    assert.ok(guide.includes("稍后再说") && guide.includes("补齐授权") && !guide.includes("示例分数"));
  }
  assert.doesNotMatch(read(site, "install/firefox/index.html"), /一键授权|示例分数/);
  assert.match(home, /src="assets\/progress\.js\?v=[0-9a-f]{8}"/);
  assert.match(read(site, "404.html"), /href="\/assets\/site\.css\?v=[0-9a-f]{8}"[\s\S]*<a href="\/allowlist\/">申诉公示<\/a>/);
  const roadmap = JSON.parse(readFileSync(join(ROOT, "site", "roadmap.json"), "utf8"));
  for (const { image } of roadmap.platforms) assert.deepEqual(readFileSync(join(site, "assets", image)), readFileSync(join(ROOT, "docs", "assets", image)));
  const desktopVersion = JSON.parse(readFileSync(join(ROOT, "desktop", "package.json"), "utf8")).version;
  assert.ok(read(site, "install/macos/index.html").includes(`/releases/download/desktop-v${desktopVersion}/zhihuman-desktop-${desktopVersion}-arm64.dmg"`));
  for (const [file, url] of [["install/tampermonkey/index.html", "https://zhihuman.web.app/downloads/zhihuman-zhihu.user.js"], ["install/dsh/index.html", "https://zhihuman.web.app/downloads/zhihuman-dsh.tgz"]]) {
    assert.ok(read(site, file).includes(url), `${file} installs from ${url}`);
  }
});

await test("no word the evidence-based allowlist used is left on the website, in the READMEs or in .github", () => {
  const OLD = ["已核验", "已人工核验", "核验名单", "证明身份", "可核对的证据", "申请核验", "申请加入白名单"];
  for (const path of [...PAGES, "submit/"]) {
    const html = read(site, path + "index.html");
    for (const w of OLD) assert.ok(!html.includes(w), `${path}: ${w}`);
  }
  for (const f of ["README.md", "README.en.md", "BUILD.md", "BUILD.en.md", "allowlist/README.md"]) {
    const md = readFileSync(join(ROOT, f), "utf8");
    for (const w of [...OLD, "核验", "证据"]) assert.ok(!md.includes(w), `${f}: ${w}`);
    assert.doesNotMatch(md, /evidence|verified (entr|list)|reviewed allowlist/i, f);
  }
  assert.ok(/^## 申诉公示$/m.test(readFileSync(join(ROOT, "README.md"), "utf8")), "README.md has its 申诉公示 section");
  // The old list's process is gone from .github: no workflow, owners file or issue form of its own.
  for (const f of ["workflows/allowlist.yml", "CODEOWNERS", "ISSUE_TEMPLATE/allowlist.yml"]) assert.ok(!existsSync(join(ROOT, ".github", f)), f);
  assert.doesNotMatch(readFileSync(join(ROOT, ".github/workflows/pages.yml"), "utf8"), /allowlist\.(mjs|js)\b/);
  // The schema stays for old extensions (its fields as they were), but says it is the cancelled list's format and
  // names no script that is gone.
  const schema = JSON.parse(readFileSync(join(ROOT, "allowlist", "schema.json"), "utf8"));
  assert.ok(schema.title.includes("已取消") && schema.description.includes("2026-12-15") && schema.description.includes("旧版扩展"), "schema: the cancelled list's format");
  for (const w of [...OLD, "核验", "证据"]) assert.ok(!(schema.title + schema.description).includes(w), `schema: ${w}`);
  assert.doesNotMatch(readFileSync(join(ROOT, "allowlist", "schema.json"), "utf8"), /scripts\/allowlist|src\/allowlist/);
});

await test("the appeals pages are written for their CSP: no inline script, style or handler, scripts from the site only", () => {
  for (const f of [...APPEAL_PAGES, "submit/index.html", "privacy/index.html"]) {
    const html = read(site, f);
    assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/.test(html), `${f}: inline script`);
    assert.ok(!/\sstyle=/.test(html) && !/<style\b/.test(html), `${f}: inline style`);
    assert.ok(!/\son[a-z]+=/.test(html), `${f}: inline handler`);
    for (const [, src] of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) assert.match(src, /^(\/|\.\.\/)+assets\/(appeals|submit|header|theme)\.js(\?v=[0-9a-f]{8})?$/, `${f}: ${src}`);
    assert.ok(!html.includes("challenges.cloudflare.com"), `${f}: Turnstile is loaded only after consent, by the script`);
  }
  assert.ok(!/url\(\s*["']?data:/.test(read(site, "assets/site.css")), "the stylesheet asks for nothing img-src 'self' refuses");
});

await test("the pages' script is the shared rules and site/appeals.js, and renders text only as text", () => {
  const bundle = read(site, "assets/appeals.js"), own = readFileSync(join(ROOT, "site", "appeals.js"), "utf8");
  assert.ok(bundle.includes(own), "site/appeals.js as written");
  assert.ok(bundle.includes(`const REJECT_SHA = "${R.REJECT_SHA}";`), "the same character table as everywhere else");
  for (const name of Object.keys(R)) assert.match(bundle, new RegExp(`return \\{[^}]*\\b${name.replace("$", "\\$")}\\b`), `R.${name}`);
  for (const bad of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function"]) assert.ok(!bundle.includes(bad), bad);
  assert.ok(!/setInterval/.test(own), "nothing on a timer");
  // Settings: the endpoint and the site key reach the page; without a deployment the endpoint is empty.
  assert.ok(read(site, "review/claim.html").includes(`data-endpoint="${ENDPOINT}" data-sitekey="${PASS_KEY}"`));
  assert.ok(read(bare, "review/claim.html").includes('data-endpoint="" data-sitekey="0x4AAAAAAGwdWtphMnUBNYKF"'), "the public site key is the default");
});

await test("fixed text: titles, the board's rules word for word, red line 1 on all three pages and the script", () => {
  const titles = { "allowlist/index.html": T.boardPageTitle, "review/claim.html": T.claimPageTitle, "review/new/index.html": T.submitPageTitle };
  for (const [f, title] of Object.entries(titles)) assert.ok(read(site, f).includes(`<title>${escHtml(title)}</title>`), f);
  const boardHtml = read(site, "allowlist/index.html");
  assert.ok(boardHtml.includes(`<h1>${T.boardTitle}</h1>`) && boardHtml.includes(escHtml(T.lede)));
  for (const r of T.rules) assert.ok(boardHtml.includes(`<li>${escHtml(r)}</li>`), r);
  for (const k of ["claims", "votes", "today"]) assert.ok(boardHtml.includes(`<b data-stat="${k}"></b>`), k);
  for (const label of ["条申诉", "票", "今日新增", "投完自动下一条"]) assert.ok(boardHtml.includes(label));
  assert.ok(boardHtml.includes('id="how"') && boardHtml.includes('href="../review/new/"'));
  // Both of the extension's entries (decision 21): beside a list card's score and in the side panel.
  assert.ok(boardHtml.includes(`把指针停在列表卡片的检测标记上点「申诉」，或在侧边栏的检测结果下方点「${escHtml(T.appealButton)}」`), "how to appeal names the card (its chip on hover) and the side panel");
  // What the form says it will publish, and nothing to type but a link and an excerpt.
  const form = read(site, "review/new/index.html");
  assert.ok(form.includes(escHtml(T.excerptNote)) && form.includes(`placeholder="${escHtml(T.excerptHint)}"`));
  assert.equal(form.match(/<input\b/g).length, 1, "one input: the link");
  assert.equal(form.match(/<textarea\b/g).length, 1, "one text box: the excerpt");
  const words = APPEAL_PAGES.map((f) => read(site, f)).join("\n") + readFileSync(join(ROOT, "site", "appeals.js"), "utf8");
  assert.deepEqual(R.bannedIn(words.replaceAll("&quot;", '"')), [], "no word of red line 1 outside the fixed negations");
});

await test("the privacy page has the appeals section in place of the allowlist's", () => {
  const p = readFileSync(join(ROOT, "site", "privacy.html"), "utf8");
  assert.ok(p.includes('<h2 id="appeals">申诉公示</h2>'));
  assert.ok(!p.includes("<h2>白名单") && !p.includes("申请加入白名单") && !p.includes("申请核验"));
  // The section opens with what a reader decides on; the rest is behind its 「细节」 (test/site-notices.mjs checks the
  // page's shape).
  const section = p.slice(p.indexOf('<h2 id="appeals">'), p.indexOf("<h2", p.indexOf('<h2 id="appeals">') + 1));
  assert.match(section, /^<h2 id="appeals">申诉公示<\/h2>\n<p>[^\n]*公开显示[^\n]*Cloudflare[^\n]*Google[^\n]*<\/p>\n<details>\n<summary>细节<\/summary>/);
  // Keep both the original and shortened disclosures valid. Require the limits (只、不、没有)
  // alongside the actions they qualify, in the relevant paragraph of this disclosure.
  const details = section.slice(section.indexOf("<details>"), section.indexOf("</details>"));
  for (const s of ["Cloud Firestore", "Cloudflare, Inc.（美国）", "这个编号也不会交给 Cloudflare"]) assert.ok(details.includes(s), s);
  const paragraphs = Array.from(details.matchAll(/<p>([\s\S]*?)<\/p>/g), m => m[1].replace(/<[^>]+>|\s+/g, ""));
  const visibility = paragraphs.find(s => s.includes("撤下")) ?? "";
  assert.match(visibility, /撤下(?:后)?只(?:写|显示)「这条申诉已由维护者删除。?」(?:，不写原因)?。/, "撤下后只公开删除提示");
  assert.match(visibility, /不开放搜索收录|不让搜索引擎收录/, "申诉不开放搜索收录");
  assert.match(visibility, /不开放(?:搜索收录或)?导出|没有数据下载或导出接口/, "申诉不开放导出");

  const reporting = paragraphs.find(s => s.includes("举报") && s.includes("原因")) ?? "";
  assert.match(reporting, /(?:举报|[，。；])只选原因(?:，不写说明)?[，。]/, "举报只选原因");
  assert.match(reporting, /[，。；](?:保存原因|原因会保存)/, "保存举报原因");
  assert.match(reporting, /[，。；](?:由维护者处理|维护者核实(?:违法或侵权)?后删除)/, "举报由维护者处理");
  // How many reports hide an appeal, and what happens after, are not told (owner's decision of 2026-12-16).
  for (const s of ["自动隐藏", "只隐藏这一段", "只交给维护者", "3 个不同的浏览器", "3 个浏览器"]) assert.ok(!p.includes(s), s);
});

await test("/submit/ forwards: a one-click appeal or a form link to /review/new/ with its # part, anything else to how to appeal", () => {
  const html = read(site, "submit/index.html");
  assert.ok(html.includes('<script src="../assets/submit.js"></script>'));
  assert.ok(html.includes('<noscript><meta http-equiv="refresh" content="0; url=../allowlist/#how"></noscript>'));
  // The extension opens the form itself now; /submit/#d=… and #u=… are what older extensions and links still open.
  assert.ok(R.handoffUrl({ url: "https://www.zhihu.com/answer/1", text: "这是一段用来测试一键申诉的摘录，长度足够通过检查。", s: 50, sc: "full", m: R.MIN_BUILDS[0].m, x: R.MIN_BUILDS[0].x }).startsWith(R.SITE + "/review/new/#d="),
    "the extension's hand-off opens /review/new/");
  assert.ok(R.submitFormUrl("https://www.zhihu.com/answer/1").startsWith(R.SITE + "/review/new/#u="));
});

await test("the old GitHub Pages copy sends every page on to zhihuman.web.app, an appeal's address with its path", () => {
  const message = (to) => `<p>人乎的网站已经搬到 zhihuman.web.app：<a href="${to}">${to}</a></p>`;
  for (const path of [...PAGES, "submit/"]) {
    const html = read(mirror, path + "index.html"), to = `https://zhihuman.web.app/${path}`;
    assert.ok(html.includes(`<meta http-equiv="refresh" content="0; url=${to}">`), `${path}: refresh to ${to}`);
    assert.ok(html.includes(`<link rel="canonical" href="${to}">`), `${path}: canonical`);
    assert.ok(html.includes(message(to)), `${path}: the visible line`);
    assert.ok(html.includes(`<script>location.replace(${JSON.stringify(to)} + location.search + location.hash)</script>`), `${path}: keeps the anchor`);
    assert.equal(html.match(/<script\b/g).length, 1, `${path}: one script`);
    assert.ok(!/<(style|nav|header|footer|img)\b|stylesheet/.test(html), `${path}: nothing but the redirect`);
    assert.equal(html, readFileSync(join(ROOT, "docs", path, "index.html"), "utf8"), `docs/${path}index.html is up to date`);
  }
  assert.ok(!existsSync(join(mirror, "review", "claim.html")), "the old copy has no appeal page");
  const notFound = read(mirror, "404.html");
  assert.ok(notFound.includes('<meta http-equiv="refresh" content="0; url=https://zhihuman.web.app/">') && notFound.includes('<meta name="robots" content="noindex">'));
  assert.equal(notFound, readFileSync(join(ROOT, "docs", "404.html"), "utf8"));
  const go = /<script>([^<]+)<\/script>/.exec(notFound)[1];
  const where = (pathname) => { let to = null; new Function("location", go)({ pathname, search: "?q=1", hash: "#merged=2", replace: (u) => { to = u; } }); return to; };
  assert.equal(where("/ZhiHuman/review/bili/video/BV1xx411c7mD"), "https://zhihuman.web.app/review/bili/video/BV1xx411c7mD?q=1#merged=2");
  assert.equal(where("/ZhiHuman/whatever/page"), "https://zhihuman.web.app/?q=1#merged=2");
  assert.deepEqual(JSON.parse(read(mirror, "allowlist.json")), { format: 1, updated: "2026-12-15", count: 0, entries: [] });
  for (const f of ["detector/index.html", "detector/detector.js", "downloads/zhihuman-zhihu.user.js", "downloads/zhihuman-dsh.tgz"]) {
    assert.deepEqual(readFileSync(join(mirror, f)), readFileSync(join(ROOT, "docs", f)), f);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The stand-ins.

const CSP = "default-src 'none'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'self'; img-src 'self'; " +
  "connect-src https://script.google.com https://script.googleusercontent.com https://firestore.googleapis.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp" };
const CORS = { "access-control-allow-origin": "*" };
const json = (status, body, extra) => ({ status, headers: { ...CORS, ...extra }, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });

// Firestore REST values, the way the REST API writes them.
function toValue(v) {
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (Number.isInteger(v)) return { integerValue: String(v) };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (v && typeof v === "object") return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } };
  return { nullValue: null };
}
const DOCS = "projects/" + R.FIREBASE_PROJECT + "/databases/(default)/documents/";

// The endpoint as the contract describes it, kept in memory: claims, votes, passes, subs and reports.
class StandIn {
  constructor() {
    this.claims = new Map(); this.gone = new Map(); this.votes = new Map(); this.subs = new Set(); this.reports = new Set(); this.passes = new Map();
    this.paused = false; this.boardPaused = false; this.firestore = "ok"; this.answers = new Map(); this.held = new Map(); this.clock = Date.UTC(2026, 11, 20, 2);
    // legacyVote: the endpoint as deployed before a vote could bring a token (it answers such a vote invalid, as the
    // shape it knew does not have it). voteError: every vote refused with this code. submitClaim: the submit's answer
    // carries the public claim, for the page to draw at once.
    this.legacyVote = false; this.voteError = null; this.submitClaim = false;
  }
  seed(key, f = {}) {
    const k = R.parseKey(key);
    const c = { key, ...k, at: f.at ?? (this.clock -= 60000), nsub: f.nsub ?? 1, h: f.h ?? 0, a: f.a ?? 0, status: "open", rep: 0, rx: { ext: 0, web: 0 }, kept: false, xh: [], ...f };
    c.n = c.h + c.a;
    this.claims.set(key, c);
    return c;
  }
  open(c) { return c && c.status === "open"; }
  view(c) {
    const o = { key: c.key, p: c.p, t: c.t, id: c.id, at: c.at, nsub: c.nsub, h: c.h, a: c.a, n: c.n };
    if (c.t0) o.t0 = c.t0;
    if (c.xe) o.xe = c.xe;
    if (c.xw) o.xw = c.xw;
    if (c.xh.length) o.xh = c.xh;
    return { ...o, ...(c.extra || {}) };
  }
  // GET .../documents/claims/<key> and .../documents/pub/board, under the published security rules.
  firestoreAnswer(path) {
    if (this.firestore === "429") return json(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED" } });
    if (path === "pub/board") return this.boardPaused ? json(200, { name: DOCS + "pub/board", fields: { paused: { booleanValue: true } } }) : json(404, { error: { code: 404, status: "NOT_FOUND" } });
    const m = /^claims\/(.+)$/.exec(path), key = m && decodeURIComponent(m[1]), c = key && this.claims.get(key);
    if (!this.open(c)) return json(403, { error: { code: 403, status: "PERMISSION_DENIED" } });
    const { key: _, ...fields } = this.view(c);
    return json(200, { name: DOCS + "claims/" + key, fields: Object.fromEntries(Object.entries({ ...fields, status: "open", vis: true }).map(([k, v]) => [k, toValue(v)])), createTime: "2026-12-20T00:00:00Z", updateTime: "2026-12-20T00:00:00Z" });
  }
  get(q) {
    const op = q.get("op");
    if (op === "state") {
      const open = [...this.claims.values()].filter((c) => this.open(c));
      return { ok: true, claims: open.length, votes: open.reduce((s, c) => s + c.n, 0), today: 3, accepting: { submit: true, vote: true, report: true }, paused: this.paused };
    }
    if (this.paused) return { ok: false, error: "paused" };
    if (op === "list") {
      const sort = q.get("sort"), page = Number(q.get("page"));
      if (!R.LIST.sorts.includes(sort) || !Number.isInteger(page) || page < 1 || page > R.LIMITS.pages) return { ok: false, error: "invalid" };
      const by = { few: (x, y) => x.n - y.n || y.at - x.at, new: (x, y) => y.at - x.at, most: (x, y) => y.n - x.n || y.at - x.at }[sort];
      const all = [...this.claims.values()].filter((c) => this.open(c)).sort(by);
      const items = all.slice((page - 1) * R.LIMITS.page, page * R.LIMITS.page).map((c) => {
        const o = { key: c.key, p: c.p, t: c.t, at: c.at, nsub: c.nsub, h: c.h, a: c.a };
        if (c.t0) o.t0 = c.t0;
        return { ...o, ...(c.listExtra || {}) };
      });
      return { ok: true, sort, page, items, more: page < R.LIMITS.pages && page * R.LIMITS.page < all.length };
    }
    if (op === "claim") {
      const key = q.get("key");
      if (!R.parseKey(key)) return { ok: false, error: "notfound" };
      if (this.gone.has(key)) return { ok: true, state: "gone" };
      const c = this.claims.get(key);
      if (!c) return { ok: true, state: "none" };
      return this.open(c) ? { ok: true, state: "open", claim: this.view(c) } : { ok: true, state: "hidden" };
    }
    return { ok: false, error: "invalid" };
  }
  post(raw) {
    const r = R.checkRequest(raw);
    if (!r.ok) return { ok: false, error: r.code };
    if (this.paused) return { ok: false, error: "paused" };
    if (r.token !== undefined && r.token !== DUMMY_TOKEN) return { ok: false, error: "verify" };
    const newPass = (vid) => {
      const exp = Math.floor(Date.now() / 1000) + 7200, nonce = R.base64url([...randomBytes(16)]), sig = R.base64url([...randomBytes(32)]);
      const pass = exp + "." + nonce + "." + sig;
      this.passes.set(pass, { vid, left: R.LIMITS.passVotes });
      return { pass, exp, left: R.LIMITS.passVotes };
    };
    if (r.op === "pass") return { ok: true, ...newPass(r.vid) };
    // A vote with a token (no pass held): the pass is made here and answered with the vote, whatever the vote's fate.
    if (r.op === "vote" && r.token !== undefined) {
      if (this.legacyVote) return { ok: false, error: "invalid" };
      const made = newPass(r.vid), answer = this.post(JSON.stringify({ op: "vote", key: r.key, vid: r.vid, pass: made.pass, pick: r.pick, xb: R.XB, ...(r.prev ? { prev: r.prev } : {}) }));
      return { ...answer, pass: made.pass, exp: made.exp, left: this.passes.get(made.pass).left };
    }
    if (r.op === "vote") {
      if (this.voteError) return { ok: false, error: this.voteError };
      const p = this.passes.get(r.pass);
      if (!p || p.vid !== r.vid || p.left <= 0) return { ok: false, error: "verify" };
      const c = this.claims.get(r.key);
      if (!this.open(c)) return { ok: false, error: "notfound" };
      p.left--;
      const id = r.key + "|" + r.vid, was = this.votes.has(id) ? this.votes.get(id).pick : null;
      if (was) c[was]--;
      if (r.pick) c[r.pick]++;
      c.n = c.h + c.a;
      const ut = new Date(Date.now() + this.votes.size).toISOString(), rc = R.sha256Hex("rc|" + id + "|" + r.pick + "|" + ut);
      this.votes.set(id, { pick: r.pick, ut });
      return { ok: true, h: c.h, a: c.a, n: c.n, mine: r.pick, rc, ut };
    }
    if (r.op === "submit") {
      const g = this.gone.get(r.key);
      if (g && g.deny) return { ok: false, error: "notAccepted" };
      if (this.subs.has(r.key + "|" + r.vid)) return { ok: false, error: "already" };
      this.subs.add(r.key + "|" + r.vid);
      const slot = r.src === "ext" ? "xe" : "xw", other = r.src === "ext" ? "xw" : "xe";
      const excerpt = r.src === "ext" ? { text: r.text, ...r.score, at: this.clock } : { text: r.text, at: this.clock };
      let c = this.claims.get(r.key), merged = !!c, stored = false;
      if (!c) c = this.seed(r.key, r.appeal.t0 ? { t0: r.appeal.t0, nsub: 0 } : { nsub: 0 });
      c.nsub++;
      if (!c[slot] && !c.xh.includes(r.src) && !(c[other] && R.sameExcerpt(c[other].text, r.text))) { c[slot] = excerpt; stored = true; }
      return { ok: true, key: r.key, merged, nsub: c.nsub, stored, ...(this.submitClaim ? { claim: this.view(c) } : {}) };
    }
    if (r.op === "report") {
      const c = this.claims.get(r.key);
      if (!this.open(c)) return { ok: false, error: "notfound" };
      if (this.reports.has(r.key + "|" + r.vid)) return { ok: false, error: "already" };
      this.reports.add(r.key + "|" + r.vid);
      let hidden = false, partHidden = false;
      if (r.why === "mismatch") {
        c.rx[r.part]++;
        const slot = r.part === "ext" ? "xe" : "xw";
        if (c.rx[r.part] >= 3 && !c.kept && c[slot]) { delete c[slot]; c.xh = [...c.xh, r.part].sort(); partHidden = true; }
      } else if (++c.rep >= 3 && !c.kept) { c.status = "hidden"; hidden = true; }
      return { ok: true, hidden, partHidden };
    }
    return { ok: false, error: "invalid" };
  }
}

// Cloudflare's test site keys: 1x…AA always passes, 2x…AB always fails (the widget calls error-callback). The token
// is Cloudflare's documented dummy token. What each widget was asked for is kept for the tests to look at.
const TURNSTILE_JS = `window.turnstile = { _n: 0,
  render(el, o) { const id = "w" + (++this._n), all = JSON.parse(sessionStorage.getItem("__renders") || "[]");
    all.push({ sitekey: o.sitekey, action: o.action, appearance: o.appearance, size: o.size, width: el.parentElement ? el.parentElement.clientWidth : 0 }); sessionStorage.setItem("__renders", JSON.stringify(all));
    setTimeout(() => { if (o.sitekey === "${BLOCK_KEY}") o["error-callback"]("110200"); else o.callback("${DUMMY_TOKEN}"); }, 25); return id; },
  remove() {}, reset() {}, ready(cb) { cb(); } };`;

// What zhihuman.web.app answers: the build, with the hosting rules the appeals pages need (the private hosting
// configuration must have the same): /review and /review/ go to the board, /review/** is the appeal page, and the
// board's pages, the form, /submit/ and the privacy page carry the CSP above.
function hosting(dir, path) {
  if (path === "/review" || path === "/review/") return { status: 301, headers: { location: "/allowlist/" } };
  let file = path === "/review/new/" || path === "/review/new" ? "/review/new/index.html" : path.startsWith("/review/") ? "/review/claim.html" : path.endsWith("/") ? path + "index.html" : path;
  let status = 200;
  if (file.includes("..") || !existsSync(join(dir, file))) { file = "/404.html"; status = 404; }
  const headers = { "x-content-type-options": "nosniff" };
  if (/^\/(allowlist|review|submit|privacy)\//.test(path)) headers["content-security-policy"] = CSP;
  if (/^\/(allowlist|review)\//.test(path)) headers["x-robots-tag"] = "noindex";
  return { status, headers, contentType: TYPES[extname(file)] || "application/octet-stream", body: readFileSync(join(dir, file)) };
}

// OFFLINE: nothing but the loopback resolves, so that what interception does not see (a preconnect) reaches nothing.
const browser = await puppeteer.launch({ args: ["--no-sandbox", OFFLINE] });
process.on("exit", () => browser.process()?.kill());
const ctxs = [];
async function browserProfile() { const c = await browser.createBrowserContext(); ctxs.push(c); return c; }

// A tab of a separate browser profile (its own storage: another "browser" to the board). `log` holds every request.
async function tab(standIn, { dir = site, width = 1280, height = 900, dark = false, profile } = {}) {
  const ctx = profile || await browserProfile();
  const page = await ctx.newPage();
  const log = [], errors = [];
  page.log = log; page.errors = errors; page.profile = ctx;
  await page.setViewport({ width, height });
  // Reduced motion: no smooth scroll under a click (see "a tab's clicks land where they aim" below).
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: "reduce" }]);
  await page.evaluateOnNewDocument(() => {
    const realNow = Date.now;
    window.__shift = 0;
    Date.now = () => realNow() + window.__shift;
    window.__intervals = 0;
    const si = window.setInterval;
    window.setInterval = function () { window.__intervals++; return si.apply(this, arguments); };
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI));
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (process.env.DEBUG) console.log("console:", m.text()); });
  page.on("dialog", (d) => { errors.push("dialog: " + d.message()); d.dismiss(); });
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const u = new URL(req.url()), entry = { host: u.host, path: u.pathname, query: u.searchParams, method: req.method(), body: req.postData() };
    log.push(entry);
    if (req.method() === "OPTIONS") return req.respond({ status: 403, body: "" });
    if (u.host === "zhihuman.web.app" || u.host === "zhihuman.firebaseapp.com") return req.respond(hosting(dir, decodeURIComponent(u.pathname)));
    if (u.host === "firestore.googleapis.com") {
      const prefix = "/v1/" + DOCS;
      if (req.method() !== "GET" || !u.pathname.startsWith(prefix) || u.search) return req.respond(json(400, {}));
      return req.respond(standIn.firestoreAnswer(u.pathname.slice(prefix.length)));
    }
    if (u.host === "script.google.com" && u.pathname === `/macros/s/${DEPLOYMENT}/exec`) {
      entry.op = req.method() === "POST" ? (() => { try { return JSON.parse(req.postData()).op; } catch { return "?"; } })() : u.searchParams.get("op");
      // Apps Script answers on script.googleusercontent.com, after a redirect. `held` (op → promise): that request
      // is answered once the promise settles, from the state at that moment.
      const reply = () => {
        const answer = req.method() === "POST" ? standIn.post(req.postData() || "") : standIn.get(u.searchParams);
        entry.answer = answer;
        const id = String(standIn.answers.size + 1);
        standIn.answers.set(id, answer);
        return req.respond({ status: 302, headers: { ...CORS, location: `https://script.googleusercontent.com/macros/echo?user_content_key=${id}&lib=standin` }, body: "" });
      };
      const wait = req.method() === "POST" && standIn.held.get(entry.op);
      return wait ? wait.then(reply) : reply();
    }
    if (u.host === "script.googleusercontent.com" && u.pathname === "/macros/echo") return req.respond(json(200, standIn.answers.get(u.searchParams.get("user_content_key")) || { ok: false, error: "busy" }));
    if (u.href === "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit") return req.respond({ status: 200, contentType: "text/javascript", headers: CORS, body: TURNSTILE_JS });
    entry.refused = true;
    return req.abort();
  });
  return page;
}
const go = (page, path) => page.goto("https://zhihuman.web.app" + path, { waitUntil: "load" });
const text = (page) => page.evaluate(() => document.body.innerText);
// Every wait is for a condition. Its budget is generous: on a loaded machine (a build or another browser running
// beside the suite) Turnstile's stand-in, a forward or a request can take far longer than they do here alone, and a
// condition that is never met fails all the same.
const WAIT_MS = 30000;
const until = (page, fn, arg) => page.waitForFunction(fn, { timeout: WAIT_MS }, arg);
const untilText = (page, s) => until(page, (s) => document.body.innerText.includes(s), s);
const posts = (page, op) => page.log.filter((e) => e.host === "script.google.com" && e.method === "POST" && (!op || e.op === op));
const gets = (page, op) => page.log.filter((e) => e.host === "script.google.com" && e.method === "GET" && (!op || e.op === op));
const claimReads = (page) => page.log.filter((e) => e.host === "firestore.googleapis.com" && e.path.includes("/claims/"));
const cloudflare = (page) => page.log.filter((e) => e.host === "challenges.cloudflare.com");
async function clean(page) {
  assert.deepEqual(page.errors, [], "no script errors");
  assert.deepEqual(await page.evaluate(() => window.__csp), [], "nothing the CSP refuses");
  assert.deepEqual(page.log.filter((e) => e.refused || e.method === "OPTIONS").map((e) => e.method + " " + e.host + e.path), [], "no request outside the stand-ins, no preflight");
  for (const e of page.log.filter((x) => x.host === "script.google.com" && x.method === "POST")) assert.notEqual(e.answer?.error, "invalid", "every body the page sent passes checkRequest: " + e.body);
}
const click = async (page, sel) => { await page.waitForSelector(sel, { visible: true, timeout: WAIT_MS }); await page.click(sel); };
const clickText = async (page, selector, label) => {
  const handle = await until(page, ([sel, label]) => [...document.querySelectorAll(sel)].find((b) => b.textContent.trim() === label && b.offsetParent !== null) || null, [selector, label]);
  await handle.asElement().click();
};
const agree = (page) => click(page, "[data-agree]");
// A vote shows at once; this waits for its answer (the buttons are back).
const voted = (page) => until(page, () => { const b = document.querySelector(".pick"); return b && !b.disabled && !document.querySelector(".tally[data-pending]"); });
// Whether the reader sees it: a `hidden` attribute is not enough when a class gives the element a display.
const shownOn = (page, sel) => page.$eval(sel, (e) => e.offsetParent !== null && getComputedStyle(e).display !== "none");
const posted = (e) => JSON.parse(e.body);
// What the stand-in Turnstile was asked to render in this tab (kept across the tab's navigations).
const renders = async (page, fn) => JSON.parse(await page.evaluate(() => sessionStorage.getItem("__renders") || "[]")).map(fn);

// ---------------------------------------------------------------------------------------------------------------
// The appeal page.

const EXT_TEXT = "这是扩展从检测正文开头取出的一段摘录，用来看申诉页怎样显示它。第二句也在这里。";
const WEB_TEXT = "这是提交人从原文里复制粘贴的一段文字，网站表单提交的摘录。";
const BUILD = { m: R.MIN_BUILDS[0].m, x: "0.100.1" }; // A future compatible build, never enumerated.

await test("an appeal page: the post, both excerpts with their labels, the score as measured, the vote, no title or author", async () => {
  const s = new StandIn();
  s.seed("zhihu:answer:4242", { nsub: 3, h: 12, a: 7, xe: { text: EXT_TEXT, s: 82, sc: "head", m: BUILD.m, v: BUILD.x, at: Date.UTC(2026, 11, 20, 3) }, xw: { text: WEB_TEXT, at: Date.UTC(2026, 11, 21, 3) } });
  const page = await tab(s);
  await go(page, "/review/zhihu/answer/4242");
  await untilText(page, T.question);
  const body = await text(page);
  for (const want of ["知乎 · 回答", T.original, "（zhihu.com）", R.fill(T.firstAt, { date: "2026-12-20" }), R.fill(T.count, { n: 3 }), T.excerptExt, EXT_TEXT, T.sourceExt,
    `提交人的人乎扩展测得：82% AI（模型 ${BUILD.m}，扩展 ${BUILD.x}；只测了开头）`, T.excerptWeb, WEB_TEXT, T.sourceWeb, "2026-12-21",
    R.fill(T.total, { h: 12, a: 7, n: 19 }), T.refresh, T.disclaimer, T.report, T.picks.h, T.picks.a]) assert.ok(body.includes(want), want);
  assert.ok(body.indexOf(EXT_TEXT) < body.indexOf(WEB_TEXT), "the one-click excerpt first");
  assert.equal(await page.title(), T.claimPageTitle);
  assert.deepEqual(await page.$$eval("h1", (hs) => hs.map((x) => x.textContent)), ["知乎 · 回答"], "the post's kind is the page's one heading");
  const link = await page.$eval(".appeal-link a", (a) => ({ href: a.href, rel: a.rel, target: a.target }));
  assert.deepEqual(link, { href: "https://www.zhihu.com/answer/4242", rel: "noopener noreferrer nofollow ugc", target: "_blank" });
  // The same two buttons: same size, same colours, the 「像人写」 one on the left, nothing marked as ahead.
  const looks = await page.$$eval(".pick", (bs) => bs.map((b) => { const c = getComputedStyle(b), r = b.getBoundingClientRect();
    return { label: b.textContent, left: r.left, look: [r.width, r.height, c.color, c.backgroundColor, c.borderColor, c.fontSize, c.fontWeight, c.boxShadow].join("|") }; }));
  assert.deepEqual(looks.map((l) => l.label), [T.picks.h, T.picks.a]);
  assert.ok(looks[0].left < looks[1].left);
  assert.equal(looks[0].look, looks[1].look);
  assert.ok(!body.includes("多数"));
  assert.deepEqual(R.bannedIn(body), []);
  // One direct read of the claim and of the board switch; the endpoint is not asked.
  assert.equal(claimReads(page).length, 1);
  assert.equal(page.log.filter((e) => e.host === "firestore.googleapis.com" && e.path.endsWith("/pub/board")).length, 1);
  assert.equal(gets(page).length, 0);
  assert.equal(cloudflare(page).length, 0, "only reading loads nothing from Cloudflare");
  await clean(page);
});

await test("voting: the one-time notice first, then the first vote with its token (the pass comes back with it); change, withdraw and vote again", async () => {
  const s = new StandIn();
  s.seed("bili:video:BV1xx411c7mD", { h: 2, a: 5, xw: { text: WEB_TEXT, at: s.clock } });
  const page = await tab(s);
  await go(page, "/review/bili/video/BV1xx411c7mD");
  await untilText(page, R.fill(T.total, { h: 2, a: 5, n: 7 }));
  await click(page, '.pick[data-pick="h"]');
  await untilText(page, T.consent);
  assert.ok((await text(page)).includes(T.privacyLabel));
  assert.equal(await page.$eval(".picks", (p) => p.hidden), true, "the notice stands in place of the buttons");
  assert.equal(await shownOn(page, ".picks"), false, "and the buttons are out of sight, not only marked hidden");
  // A second click while the notice is up (by script: the buttons cannot be reached) brings no second notice.
  await page.$eval('.pick[data-pick="a"]', (b) => b.click());
  assert.equal((await page.$$(".consent")).length, 1, "one notice");
  await click(page, "[data-decline]");
  assert.equal(await page.$(".consent"), null);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.pick), "h", "the keyboard is back on the buttons");
  assert.equal(cloudflare(page).length, 0, "declined: nothing loaded");
  assert.equal(posts(page).length, 0);
  // Again by keyboard: Enter on 「像人写」, Enter on 「同意并继续」. While the vote is sent the buttons are disabled
  // (focus drops to <body>); once it is in, the keyboard is back on the button that started it.
  const focused = () => page.evaluate(() => { const a = document.activeElement; return a === document.body ? "BODY" : a.dataset.pick ? "pick " + a.dataset.pick : Object.keys(a.dataset).join() || a.tagName; });
  await page.keyboard.press("Enter");
  await untilText(page, T.consent);
  assert.equal(await focused(), "agree", "the notice takes the keyboard");
  assert.equal(cloudflare(page).length, 0, "nothing before agreeing");
  await page.keyboard.press("Enter");
  await untilText(page, R.fill(T.total, { h: 3, a: 5, n: 8 }));
  await untilText(page, R.fill(T.mine, { pick: T.picks.h }));
  await voted(page);
  assert.equal(await focused(), "pick h", "agreed and voted: the keyboard is on 「像人写」 again");
  assert.equal(cloudflare(page).length, 1);
  assert.ok(await page.$('link[rel="preconnect"][href="https://challenges.cloudflare.com"]'), "agreed: the connections are opened ahead");
  // One request: the vote brings the token (action appeals_vote) in place of a pass, and the pass comes back with it.
  assert.deepEqual(await renders(page, (r) => [r.sitekey, r.action, r.appearance, r.size]), [[PASS_KEY, R.ACTIONS.vote, "interaction-only", "normal"]]);
  assert.deepEqual(posts(page).map((e) => e.op), ["vote"]);
  const first = posted(posts(page, "vote")[0]);
  assert.deepEqual(Object.keys(first).sort(), ["key", "op", "pick", "token", "vid", "xb"]);
  const kept = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), R.STORAGE.pass));
  assert.equal(kept.pass, posts(page, "vote")[0].answer.pass, "the pass is kept in this browser (localStorage)");
  assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), R.STORAGE.pass), null);
  assert.equal(first.pick, "h");
  assert.equal(first.key, "bili:video:BV1xx411c7mD");
  assert.equal(first.vid, await page.evaluate((k) => localStorage.getItem(k), R.STORAGE.vid));
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), R.STORAGE.consent), R.STORAGE.consentValue);
  assert.deepEqual(await page.$$eval(".pick", (bs) => bs.map((b) => b.getAttribute("aria-pressed"))), ["true", "false"]);
  // 改选: the other pick, with the receipt of the vote held.
  await click(page, "[data-change]");
  await untilText(page, R.fill(T.total, { h: 2, a: 6, n: 8 }));
  await untilText(page, R.fill(T.mine, { pick: T.picks.a }));
  await voted(page);
  assert.equal(await focused(), "change", "on 改选, drawn again");
  const change = posted(posts(page, "vote")[1]);
  assert.equal(change.pass, kept.pass, "then the pass");
  assert.equal(change.pick, "a");
  assert.equal(change.prev.pick, "h");
  assert.match(change.prev.ut, R.UT_RE);
  assert.match(change.prev.rc, R.RC_RE);
  // 撤回, then a vote again: from a withdrawn vote the receipt says null.
  await click(page, "[data-withdraw]");
  await untilText(page, R.fill(T.total, { h: 2, a: 5, n: 7 }));
  await voted(page);
  assert.equal(await page.$("[data-withdraw]"), null);
  assert.equal(await focused(), "pick a", "撤回 is gone: on the pick that was withdrawn");
  assert.deepEqual(await page.$$eval(".pick", (bs) => bs.map((b) => b.getAttribute("aria-pressed"))), ["false", "false"]);
  assert.equal(posted(posts(page, "vote")[2]).pick, null);
  await click(page, '.pick[data-pick="a"]');
  await untilText(page, R.fill(T.total, { h: 2, a: 6, n: 8 }));
  await voted(page);
  assert.equal(posted(posts(page, "vote")[3]).prev.pick, null);
  assert.deepEqual([posts(page, "pass").length, posts(page, "vote").filter((e) => posted(e).token).length], [0, 1], "one token for all four");
  assert.equal(cloudflare(page).length, 1);
  // Clicking the pick already held sends nothing.
  await page.click('.pick[data-pick="a"]');
  assert.equal(posts(page, "vote").length, 4);
  // Another visit (a new tab, as the extension opens them): no notice again, the reader's pick is shown from this
  // browser's own record, and the pass of the first tab is used: no Turnstile, one request.
  const tab2 = await tab(s, { profile: page.profile });
  await go(tab2, "/review/bili/video/BV1xx411c7mD");
  await untilText(tab2, R.fill(T.mine, { pick: T.picks.a }));
  await click(tab2, "[data-change]");
  await untilText(tab2, R.fill(T.total, { h: 3, a: 5, n: 8 }));
  await voted(tab2);
  assert.equal(await tab2.$(".consent"), null, "agreed once, not asked again");
  assert.deepEqual([posts(tab2).map((e) => e.op), posted(posts(tab2, "vote")[0]).pass, cloudflare(tab2).length], [["vote"], kept.pass, 0], "a new tab uses the pass this browser holds");
  // A second browser has its own vote.
  const other = await tab(s);
  await go(other, "/review/bili/video/BV1xx411c7mD");
  await click(other, '.pick[data-pick="a"]');
  await agree(other);
  await untilText(other, R.fill(T.total, { h: 3, a: 6, n: 9 }));
  await voted(other);
  assert.notEqual(posted(posts(other, "vote")[0]).vid, first.vid);
  for (const p of [page, tab2, other]) await clean(p);
});

await test("a 320 px phone: the widget is the compact one where the normal one would not fit", async () => {
  const s = new StandIn();
  s.seed("bili:video:BV1xx411c7mD", { h: 2, a: 5, xw: { text: WEB_TEXT, at: s.clock } });
  for (const [width, size] of [[320, "compact"], [390, "normal"]]) {
    const page = await tab(s, { width, height: 800 });
    await go(page, "/review/bili/video/BV1xx411c7mD");
    await click(page, '.pick[data-pick="h"]');
    await agree(page);
    await untilText(page, R.fill(T.mine, { pick: T.picks.h }));
    await voted(page);
    const [r] = await renders(page, (x) => x);
    assert.equal(r.size, size, `${width}: ${r.width} px for the widget`);
    assert.equal(r.width < 300, size === "compact");
    await clean(page);
    await page.close();
  }
});

await test("a used-up pass is renewed once (by a vote with a token) and the vote goes through; a blocked Turnstile sends nothing", async () => {
  const s = new StandIn();
  s.seed("zhihu:article:77", { xe: { text: EXT_TEXT, s: 15, sc: "full", m: BUILD.m, v: BUILD.x, at: s.clock } });
  const page = await tab(s);
  await go(page, "/review/zhihu/article/77");
  await click(page, '.pick[data-pick="h"]');
  await agree(page);
  await untilText(page, R.fill(T.total, { h: 1, a: 0, n: 1 }));
  await voted(page);
  for (const p of s.passes.values()) p.left = 0;
  await click(page, "[data-change]");
  await untilText(page, R.fill(T.total, { h: 0, a: 1, n: 1 }));
  await voted(page);
  assert.deepEqual(posts(page).map((e) => [e.op, posted(e).token ? "token" : "pass", e.answer.error ?? "ok"]), [["vote", "token", "ok"], ["vote", "pass", "verify"], ["vote", "token", "ok"]]);
  assert.equal(await page.$eval(".tally [data-tally]", (t) => t.textContent), R.fill(T.total, { h: 0, a: 1, n: 1 }));
  assert.ok(!(await text(page)).includes(R.ERRORS.verify));
  await clean(page);

  const no = await tab(s, { dir: blocked });
  await go(no, "/review/zhihu/article/77");
  await click(no, '.pick[data-pick="a"]');
  await agree(no);
  await untilText(no, T.turnstileError);
  assert.ok((await text(no)).includes(T.voteUndone), "shown at once, then put back");
  assert.equal(await no.$eval(".tally [data-tally]", (t) => t.textContent), R.fill(T.total, { h: 0, a: 1, n: 1 }));
  assert.deepEqual(await no.$$eval(".pick", (bs) => bs.map((b) => b.getAttribute("aria-pressed"))), ["false", "false"]);
  assert.equal(await no.evaluate(() => document.activeElement?.dataset.pick), "a", "failed: the keyboard is back on the button");
  assert.equal(posts(no).length, 0, "no token, no request");
  assert.equal(s.claims.get("zhihu:article:77").n, 1);
  await clean(no);
});

await test("a vote shows at once while it is sent, with words for the wait; refused, it is put back and the reason said", async () => {
  const s = new StandIn();
  s.seed("zhihu:answer:51", { h: 4, a: 2, xw: { text: WEB_TEXT, at: s.clock } });
  const page = await tab(s);
  await go(page, "/review/zhihu/answer/51");
  await untilText(page, R.fill(T.total, { h: 4, a: 2, n: 6 }));
  await page.evaluate((k, v) => localStorage.setItem(k, v), R.STORAGE.consent, R.STORAGE.consentValue);
  let release;
  s.held.set("vote", new Promise((r) => { release = r; }));
  await click(page, '.pick[data-pick="a"]');
  // Before the endpoint has answered: the new counts, the pick pressed, a line saying it is on its way.
  await untilText(page, R.fill(T.total, { h: 4, a: 3, n: 7 }));
  assert.deepEqual(await page.$$eval(".pick", (bs) => bs.map((b) => b.getAttribute("aria-pressed"))), ["false", "true"]);
  await until(page, (t) => { const e = document.querySelector(".vote [role=status]"); return e.textContent === t && e.hasAttribute("data-progress"); }, T.voteSending);
  assert.equal(await page.$eval(".tally", (t) => t.hasAttribute("data-pending")), true);
  for (let i = 0; i < 100 && !posts(page, "vote").length; i++) await new Promise((r) => setTimeout(r, 30));
  assert.equal(posts(page, "vote").length, 1, "sent, and held");
  assert.equal(await page.$eval(".tally [data-tally]", (t) => t.textContent), R.fill(T.total, { h: 4, a: 3, n: 7 }), "still shown as made");
  s.held.delete("vote"); release();
  await voted(page);
  assert.equal(await page.$eval(".vote [role=status]", (e) => e.textContent), "");
  assert.equal(await page.$eval(".tally [data-tally]", (t) => t.textContent), R.fill(T.total, { h: 4, a: 3, n: 7 }));
  // Refused (too many votes on it this hour): back to what it was, and why.
  s.voteError = "hot";
  await click(page, "[data-change]");
  await untilText(page, T.voteUndone + R.ERRORS.hot);
  assert.equal(await page.$eval(".tally [data-tally]", (t) => t.textContent), R.fill(T.total, { h: 4, a: 3, n: 7 }));
  assert.deepEqual(await page.$$eval(".pick", (bs) => bs.map((b) => b.getAttribute("aria-pressed"))), ["false", "true"], "the pick held before");
  assert.equal(await page.$eval(".vote [role=status]", (e) => e.hasAttribute("data-progress")), false, "said as an error");
  assert.equal(s.claims.get("zhihu:answer:51").a, 3);
  await clean(page);
});

await test("agreed before: the appeal page asks Turnstile for the first vote's token as it opens, and the vote uses it; with a pass held, nothing is asked", async () => {
  const s = new StandIn();
  s.seed("zhihu:answer:52", { xw: { text: WEB_TEXT, at: s.clock } });
  const page = await tab(s);
  await go(page, "/allowlist/");
  await page.evaluate((k, v) => localStorage.setItem(k, v), R.STORAGE.consent, R.STORAGE.consentValue);
  await go(page, "/review/zhihu/answer/52");
  await untilText(page, T.question);
  // Before any click: Turnstile is there, its token waiting; nothing is sent.
  await until(page, () => JSON.parse(sessionStorage.getItem("__renders") || "[]").length === 1);
  assert.deepEqual(await renders(page, (r) => r.action), [R.ACTIONS.vote]);
  assert.equal(posts(page).length, 0, "nothing sent before the button");
  assert.ok(await page.$('link[rel="preconnect"][href="https://script.google.com"][crossorigin="anonymous"]'), "the endpoint's connection opened ahead");
  await click(page, '.pick[data-pick="h"]');
  await voted(page);
  assert.deepEqual(await renders(page, (r) => r.action), [R.ACTIONS.vote], "the token asked for ahead, not a second one");
  assert.deepEqual(posts(page).map((e) => [e.op, posted(e).token]), [["vote", DUMMY_TOKEN]]);
  assert.equal(await page.$eval(".consent", () => true).catch(() => false), false, "no notice: agreed before");
  // A tab opened later in the same browser: the pass is held, so Turnstile is not loaded at all.
  const tab2 = await tab(s, { profile: page.profile });
  await go(tab2, "/review/zhihu/answer/52");
  await untilText(tab2, R.fill(T.mine, { pick: T.picks.h }));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(cloudflare(tab2).length, 0);
  // A browser that has not agreed: nothing from Cloudflare, no connection opened, until the reader agrees.
  const fresh = await tab(s);
  await go(fresh, "/review/zhihu/answer/52");
  await untilText(fresh, T.question);
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual([cloudflare(fresh).length, await fresh.$$eval('link[rel="preconnect"]', (l) => l.length)], [0, 0]);
  for (const p of [page, tab2, fresh]) await clean(p);
});

await test("an endpoint from before votes took a token answers such a vote invalid: then a pass and the vote, as before", async () => {
  const s = new StandIn();
  s.legacyVote = true;
  s.seed("zhihu:answer:53", { xw: { text: WEB_TEXT, at: s.clock } });
  const page = await tab(s);
  await go(page, "/review/zhihu/answer/53");
  await click(page, '.pick[data-pick="a"]');
  await agree(page);
  await untilText(page, R.fill(T.mine, { pick: T.picks.a }));
  await voted(page);
  assert.equal(await page.$eval(".tally [data-tally]", (t) => t.textContent), R.fill(T.total, { h: 0, a: 1, n: 1 }));
  assert.deepEqual(posts(page).map((e) => [e.op, e.answer.error ?? "ok"]), [["vote", "invalid"], ["pass", "ok"], ["vote", "ok"]]);
  assert.deepEqual(await renders(page, (r) => r.action), [R.ACTIONS.vote, R.ACTIONS.pass]);
  // The rest of this page's votes go the old way at once.
  await click(page, "[data-change]");
  await voted(page);
  assert.deepEqual(posts(page).map((e) => e.op), ["vote", "pass", "vote", "vote"]);
  assert.ok(!(await text(page)).includes(R.ERRORS.invalid));
  assert.deepEqual(page.errors, []);
});

await test("no polling: one read on opening, one when the tab comes back after 15 s, the button at most every 10 s", async () => {
  const s = new StandIn();
  s.seed("douban:www:1234567", { t0: "movie", h: 1, a: 1, xw: { text: WEB_TEXT, at: s.clock } });
  const page = await tab(s);
  await go(page, "/review/douban/www/1234567");
  await untilText(page, "豆瓣 · 影评");
  assert.equal(await page.$eval(".appeal-link a", (a) => a.href), "https://movie.douban.com/review/1234567/", "豆瓣 links the review's own host (t0)");
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(claimReads(page).length, 1);
  const back = () => page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange")); });
  await back();
  assert.equal(claimReads(page).length, 1, "back within 15 s: no read");
  await page.evaluate((ms) => { window.__shift += ms; }, R.LIMITS.refocusMs + 1000);
  s.claims.get("douban:www:1234567").h = 5;
  s.claims.get("douban:www:1234567").n = 6;
  await back();
  await untilText(page, R.fill(T.total, { h: 5, a: 1, n: 6 }));
  assert.equal(claimReads(page).length, 2);
  await page.click("[data-refresh]");
  assert.equal(claimReads(page).length, 2, "the button within 10 s of the last read: nothing");
  await page.evaluate((ms) => { window.__shift += ms; }, R.LIMITS.refreshMs + 1000);
  await page.click("[data-refresh]");
  await page.click("[data-refresh]");
  await until(page, () => true);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(claimReads(page).length, 3);
  assert.equal(await page.evaluate(() => window.__intervals), 0);
  assert.equal(gets(page, "claim").length, 0);
  await clean(page);
});

await test("reporting: fixed reasons, no note; three browsers hide the appeal, three 「摘录不是原文」 hide only that excerpt", async () => {
  const s = new StandIn();
  s.seed("zhihu:answer:999", { xe: { text: EXT_TEXT, s: 60, sc: "full", m: BUILD.m, v: BUILD.x, at: s.clock }, xw: { text: WEB_TEXT, at: s.clock } });
  s.seed("zhihu:answer:998", { xw: { text: WEB_TEXT, at: s.clock } });
  const report = async (page, why, part) => {
    await click(page, "[data-report]");
    await page.click(`input[name="why"][value="${why}"]`);
    if (part) await page.click(`input[name="part"][value="${part}"]`);
    await clickText(page, ".report-form button", T.reportSend);
    if (!(await page.evaluate(() => !!document.querySelector(".consent")))) return;
    await agree(page);
  };
  const first = await tab(s);
  await go(first, "/review/zhihu/answer/999");
  await click(first, "[data-report]");
  const labels = await first.$$eval(".report-form label", (ls) => ls.map((l) => l.textContent.trim()));
  assert.deepEqual(labels.slice(0, 6), Object.values(R.REPORT_REASONS));
  assert.ok(!labels.includes("其他"));
  assert.equal(await first.$(".report-form textarea, .report-form input[type=text]"), null, "no note");
  assert.equal(await first.$eval("[data-parts]", (f) => f.hidden), true);
  await first.click('input[name="why"][value="mismatch"]');
  assert.equal(await first.$eval("[data-parts]", (f) => f.hidden), false);
  assert.deepEqual(await first.$$eval("[data-parts] label", (ls) => ls.map((l) => l.textContent.trim())), [R.PARTS.ext, R.PARTS.web]);
  await first.click('input[name="part"][value="web"]');
  await clickText(first, ".report-form button", T.reportSend);
  await agree(first);
  await untilText(first, T.reported);
  assert.deepEqual(await first.evaluate(() => [document.activeElement.getAttribute("role"), document.activeElement.textContent, document.activeElement.tabIndex]), ["status", T.reported, -1],
    "the form is gone: the keyboard is on the line that says the report came in");
  const sent = posted(posts(first, "report")[0]);
  assert.deepEqual(Object.keys(sent).sort(), ["key", "op", "part", "token", "vid", "why", "xb"]);
  assert.deepEqual([sent.why, sent.part, sent.token], ["mismatch", "web", DUMMY_TOKEN]);
  assert.deepEqual(await renders(first, (r) => r.action), [R.ACTIONS.report]);
  // The same browser again: already.
  const firstAgain = await tab(s, { profile: first.profile });
  await go(firstAgain, "/review/zhihu/answer/999");
  await report(firstAgain, "spam");
  await untilText(firstAgain, R.errorText("already", "report"));
  assert.equal(await firstAgain.evaluate(() => document.activeElement.textContent), T.reportSend, "refused: back on 「发送举报」");
  // Two more browsers on the same excerpt: only that excerpt is hidden, the vote goes on.
  for (let i = 0; i < 2; i++) {
    const p = await tab(s);
    await go(p, "/review/zhihu/answer/999");
    await report(p, "mismatch", "web");
    await untilText(p, i === 1 ? T.reportedExcerpt : T.reported);
    if (i === 1) {
      const t = await text(p);
      assert.ok(t.includes(T.excerptHidden) && !t.includes(WEB_TEXT) && t.includes(EXT_TEXT));
    }
    await clean(p);
  }
  const later = await tab(s);
  await go(later, "/review/zhihu/answer/999");
  await untilText(later, T.excerptHidden);
  assert.ok(!(await text(later)).includes(WEB_TEXT));
  assert.ok(await later.$(".pick"), "voting goes on");
  // Three browsers with another reason hide the whole appeal.
  for (let i = 0; i < 3; i++) {
    const p = await tab(s);
    await go(p, "/review/zhihu/answer/998");
    await report(p, ["spam", "illegal", "harass"][i]);
    await untilText(p, i === 2 ? T.reportedHidden : T.reported);
    if (i === 2) {
      const t = await text(p);
      assert.ok(t.includes(T.hidden) && !t.includes(WEB_TEXT) && !t.includes(T.question));
      assert.equal(await p.$(".pick, [data-report], .appeal-link"), null);
    }
    await clean(p);
  }
  for (const p of [first, firstAgain, later]) await clean(p);
});

await test("one notice on the page at a time: the report takes it over from the vote, and one yes sends both", async () => {
  const s = new StandIn();
  s.seed("zhihu:answer:31", { xw: { text: WEB_TEXT, at: s.clock } });
  const page = await tab(s);
  await go(page, "/review/zhihu/answer/31");
  await click(page, '.pick[data-pick="h"]');
  await untilText(page, T.consent);
  await click(page, "[data-report]");
  await page.click('input[name="why"][value="spam"]');
  await clickText(page, ".report-form button", T.reportSend);
  assert.equal((await page.$$(".consent")).length, 1, "one notice, not two");
  assert.equal(await page.$eval(".consent", (c) => !!c.closest(".report-form")), true, "it moved to where the reader now is");
  assert.equal(await shownOn(page, ".picks"), true, "the vote buttons are back in sight");
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-agree")), true);
  assert.equal(cloudflare(page).length + posts(page).length, 0);
  await agree(page);
  await untilText(page, T.reported);
  await untilText(page, R.fill(T.mine, { pick: T.picks.h }));
  assert.equal((await page.$$(".consent")).length, 0, "the one yes answered both");
  await voted(page);
  assert.deepEqual(posts(page).map((e) => e.op).sort(), ["report", "vote"]);
  await clean(page);
});

await test("focus after a request: a later request elsewhere is not pulled back; focus left where the request started moves on", async () => {
  const s = new StandIn();
  s.seed("zhihu:answer:41", { xw: { text: WEB_TEXT, at: s.clock } });
  const page = await tab(s);
  await go(page, "/review/zhihu/answer/41");
  await untilText(page, T.question);
  await page.evaluate((k, v) => localStorage.setItem(k, v), R.STORAGE.consent, R.STORAGE.consentValue);
  const hold = (op) => { let release; s.held.set(op, new Promise((r) => { release = r; })); return () => { s.held.delete(op); release(); }; };
  const focused = () => page.evaluate(() => { const a = document.activeElement; return a === document.body ? "BODY" : a.dataset.pick ? "pick " + a.dataset.pick : a.getAttribute("role") === "status" ? "status " + a.textContent : a.textContent; });
  // The vote by keyboard, held at the endpoint; meanwhile the reader goes on to the report and sends it, held too.
  const vote = hold("vote"), report = hold("report");
  await page.focus('.pick[data-pick="h"]');
  await page.keyboard.press("Enter");
  await until(page, () => document.querySelector(".pick").disabled);
  await click(page, "[data-report]");
  await page.click('input[name="why"][value="spam"]');
  await clickText(page, ".report-form button", T.reportSend);
  await until(page, () => [...document.querySelectorAll(".report-form button")].some((b) => b.disabled));
  // Chrome moves focus off a button that became disabled at its next rendering step, not at once.
  await until(page, () => document.activeElement === document.body);
  assert.equal(await focused(), "BODY", "both buttons are disabled");
  // The vote comes in first: the reader is on the report now, and the vote does not take the keyboard back.
  vote();
  await untilText(page, R.fill(T.mine, { pick: T.picks.h }));
  await voted(page);
  assert.equal(await focused(), "BODY", "the earlier request leaves focus to the later one");
  report();
  await untilText(page, T.reported);
  assert.equal(await focused(), "status " + T.reported, "the later request puts it on its own line");
  // Sent with Enter from a reason (focus stays on the radio button, which is not disabled): refused, the keyboard goes
  // to 「发送举报」. Focus on the element the request started from is moved like focus on <body>.
  const again = await tab(s, { profile: page.profile });
  await go(again, "/review/zhihu/answer/41");
  await click(again, "[data-report]");
  await again.click('input[name="why"][value="illegal"]');
  await again.focus('input[name="why"][value="illegal"]');
  await again.keyboard.press("Enter");
  await untilText(again, R.errorText("already", "report"));
  assert.equal(await again.evaluate(() => document.activeElement.textContent), T.reportSend, "from the reason it was sent from, on to 「发送举报」");
  assert.equal(posts(again, "report").length, 1);
  // A request that finds focus somewhere else the reader put it leaves it there.
  await again.click('input[name="why"][value="spam"]');
  const third = hold("report");
  await clickText(again, ".report-form button", T.reportSend);
  await until(again, () => [...document.querySelectorAll(".report-form button")].some((b) => b.disabled));
  await again.focus("[data-refresh]");
  third();
  await until(again, () => ![...document.querySelectorAll(".report-form button")].some((b) => b.disabled));
  assert.equal(await again.evaluate(() => document.activeElement.hasAttribute("data-refresh")), true);
  for (const p of [page, again]) await clean(p);
});

await test("a vote answered notfound: the page says what became of the appeal, and the keyboard is on that heading", async () => {
  const s = new StandIn();
  s.seed("zhihu:answer:42", { xw: { text: WEB_TEXT, at: s.clock } });
  const page = await tab(s);
  await go(page, "/review/zhihu/answer/42");
  await untilText(page, T.question);
  await page.evaluate((k, v) => localStorage.setItem(k, v), R.STORAGE.consent, R.STORAGE.consentValue);
  // Hidden by reports while the page was open.
  s.claims.get("zhihu:answer:42").status = "hidden";
  await page.focus('.pick[data-pick="a"]');
  await page.keyboard.press("Enter");
  await untilText(page, T.hidden);
  assert.deepEqual(posts(page).map((e) => [e.op, e.answer.error]), [["vote", "notfound"]]);
  assert.deepEqual(await page.evaluate(() => [document.activeElement.tagName, document.activeElement.className, document.activeElement.tabIndex, document.activeElement.textContent]), ["H1", "state", -1, T.hidden]);
  await clean(page);
});

await test("hidden, deleted, missing and paused appeals, a bad address, and Firestore out of reads", async () => {
  const s = new StandIn();
  s.seed("zhihu:answer:1", { status: "hidden", xw: { text: WEB_TEXT, at: s.clock } });
  s.gone.set("zhihu:answer:2", { why: "infringe", deny: true });
  s.seed("zhihu:answer:3", { h: 4, a: 4, xw: { text: WEB_TEXT, at: s.clock } });
  const state = async (path, want) => {
    const page = await tab(s);
    await go(page, path);
    await untilText(page, want);
    return page;
  };
  let p = await state("/review/zhihu/answer/1", T.hidden);
  assert.ok(!(await text(p)).includes(WEB_TEXT) && !(await p.$(".pick, .appeal-link, [data-report]")));
  assert.deepEqual(await p.$$eval("h1", (hs) => hs.map((x) => x.textContent)), [T.hidden], "the state is the page's heading");
  await clean(p);
  // A submit merged into a hidden appeal still says so (the endpoint answers ok, the form comes here with #merged).
  p = await state("/review/zhihu/answer/1#merged=5", T.hidden);
  assert.ok((await text(p)).includes(R.fill(T.merged, { n: 5 })), "the merge notice above the state");
  assert.deepEqual(gets(p).map((e) => e.op), ["claim"], "Firestore cannot read it: the endpoint says why");
  await clean(p);
  p = await state("/review/zhihu/answer/2", T.gone);
  const goneText = await p.$eval("#appeals", (e) => e.innerText.trim());
  assert.equal(goneText, T.gone, "no reason, ever");
  await clean(p);
  p = await state("/review/zhihu/answer/5", T.none);
  assert.equal(await p.$eval("[data-submit]", (a) => a.href), R.submitFormUrl("https://www.zhihu.com/answer/5"));
  await clean(p);
  s.boardPaused = true;
  p = await state("/review/zhihu/answer/3", T.paused);
  assert.equal(gets(p).length, 0);
  assert.ok(!(await text(p)).includes(WEB_TEXT));
  await clean(p);
  s.boardPaused = false;
  for (const bad of ["/review/zhihu/answer/12a", "/review/zhihu/people/3", "/review/douban/movie/5", "/review/zhihu/answer/%3Cscript%3E", "/review/a/b/c/d"]) {
    p = await state(bad, T.badAddress);
    assert.equal(p.log.filter((e) => e.host !== "zhihuman.web.app").length, 0, bad + ": nothing asked");
    await clean(p);
  }
  s.firestore = "429";
  p = await state("/review/zhihu/answer/3", R.fill(T.total, { h: 4, a: 4, n: 8 }));
  assert.deepEqual(gets(p).map((e) => e.op), ["claim"], "out of Firestore reads: the endpoint answers");
  await clean(p);
  s.firestore = "ok";
  s.paused = true;
  s.firestore = "429";
  p = await state("/review/zhihu/answer/3", T.paused);
  await clean(p);
  s.paused = false;
  s.firestore = "ok";
  // Another address of the same site goes to zhihuman.web.app with its path, query and #.
  p = await tab(s);
  await p.goto("https://zhihuman.firebaseapp.com/review/zhihu/answer/3?from=x#merged=2", { waitUntil: "load" });
  await until(p, () => location.host === "zhihuman.web.app");
  await untilText(p, R.fill(T.merged, { n: 2 }));
  assert.equal(p.log.find((e) => e.host === "zhihuman.web.app" && e.path === "/review/zhihu/answer/3").query.get("from"), "x");
  assert.equal(await p.evaluate(() => location.hash), "", "the notice's # is cleaned at once");
});

await test("what the endpoint or Firestore holds stays text: markup in excerpts, fields that are not public, list items", async () => {
  const s = new StandIn();
  const evil = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script><a href="javascript:window.__pwned=3">点我</a>';
  s.seed("zhihu:answer:666", { xw: { text: evil, at: s.clock }, xe: { text: "</blockquote><b>粗体</b>" + EXT_TEXT, s: 99, sc: "excerpt", m: BUILD.m, v: BUILD.x, at: s.clock },
    extra: { title: "<b>不该出现的标题</b>", author: "不该出现的作者", rep: 7 } });
  const page = await tab(s);
  await go(page, "/review/zhihu/answer/666");
  await untilText(page, T.question);
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.equal(await page.$$eval(".excerpt img, .excerpt script, .excerpt b, .excerpt a, main img", (e) => e.length), 0);
  assert.deepEqual(await page.$$eval(".excerpt blockquote", (b) => b.map((x) => x.textContent)), ["</blockquote><b>粗体</b>" + EXT_TEXT, evil]);
  const body = await text(page);
  assert.ok(!body.includes("不该出现") && body.includes("；只测了折叠摘要"));
  // The fallback answer goes through the same check: a claim with a wrong key or a bad field is not shown.
  s.firestore = "429";
  s.seed("zhihu:answer:667", { h: -1 });
  const bad = await tab(s);
  await go(bad, "/review/zhihu/answer/667");
  await untilText(bad, R.ERRORS.network);
  s.firestore = "ok";
  for (const p of [page, bad]) await clean(p);
});

// ---------------------------------------------------------------------------------------------------------------
// The board.

await test("board: confirmed zero totals, empty list and independent failures are different states", async () => {
  const s = new StandIn();
  let noStats = false, noList = false;
  s.get = query => {
    if (query.get("op") === "state") return noStats ? { ok: false, error: "network" } : { ok: true, claims: 0, votes: 0, today: 0 };
    return noList ? { ok: false, error: "network" } : { ok: true, items: [], more: false };
  };
  const page = await tab(s);
  const stats = () => page.$$eval("[data-stat]", els => els.map(el => el.innerText));
  await go(page, "/allowlist/");
  await untilText(page, "暂无申诉。");
  await until(page, () => document.querySelector("[data-totals]").ariaBusy === "false");
  assert.deepEqual(await stats(), ["0", "0", "0"]);
  const empty = await text(page);
  for (const label of [T.listNote, T.sorts.new, T.more, R.ERRORS.network]) assert.ok(!empty.includes(label));
  assert.equal(gets(page, "list").length, 1);
  assert.equal(gets(page, "state").length, 1);
  noList = true;
  await go(page, "/allowlist/");
  await untilText(page, "申诉列表暂时无法读取");
  assert.ok(!(await text(page)).includes("暂无申诉"));
  noList = false;
  await page.click("[data-status] button");
  await untilText(page, "暂无申诉。");
  noStats = true;
  await go(page, "/allowlist/");
  await untilText(page, "统计暂时无法读取");
  await untilText(page, "暂无申诉。");
  assert.equal(await page.$eval("[data-totals]", el => el.hidden), true);
  noStats = false;
  await page.click("[data-count-error] button");
  await until(page, () => document.querySelector("[data-stat]").innerText === "0");
  assert.deepEqual(await stats(), ["0", "0", "0"]);
  await clean(page);
});

await test("the board: newest first, the order remembered, visible public previews only, ten pages at most, find by link", async () => {
  const s = new StandIn();
  for (let i = 0; i < 230; i++) s.seed("zhihu:answer:" + (100000 + i), { h: i % 7, a: (i * 3) % 5, nsub: 1 + (i % 3), xw: { text: "目录预览文字" + i + WEB_TEXT, at: s.clock } });
  s.seed("douban:www:31415", { t0: "book", h: 0, a: 0, at: Date.UTC(2026, 11, 25), listExtra: { title: "<b>不该出现</b>" } });
  const page = await tab(s);
  await go(page, "/allowlist/");
  await until(page, () => document.querySelectorAll(".claims li").length === 20);
  assert.equal(await page.title(), T.boardPageTitle);
  assert.equal(gets(page, "list")[0].query.get("sort"), "new");
  assert.equal(gets(page, "list")[0].query.get("page"), "1");
  await untilText(page, (230 + 1).toLocaleString("zh-CN"));
  await untilText(page, "目录预览文字");
  assert.ok(claimReads(page).length < 10, "no fan-out across the page");
  assert.equal(gets(page, "claim").length, 0);
  assert.equal(await page.$eval("[data-order]", el => el.value), "new");
  const firstItem = await page.$eval(".claims li a", (a) => ({ href: a.getAttribute("href"), text: a.innerText }));
  assert.equal(firstItem.href, "/review/douban/www/31415");
  for (const want of ["豆瓣 · 书评", "2026-12-25"]) assert.ok(firstItem.text.includes(want), want);
  assert.ok(!(await text(page)).includes("不该出现"), "untrusted fields on the list are ignored");
  await page.select("[data-order]", "most");
  await until(page, () => document.querySelector("[data-order]").value === "most" && document.querySelectorAll(".claims li").length === 20);
  assert.equal(gets(page, "list").at(-1).query.get("sort"), "most");
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), R.STORAGE.sort), "most");
  const again = await tab(s, { profile: page.profile });
  await go(again, "/allowlist/");
  await until(again, () => document.querySelectorAll(".claims li").length === 20);
  assert.equal(gets(again, "list")[0].query.get("sort"), "most");
  // Load more, up to page 10, then the line that says where the rest are.
  for (let p = 2; p <= 10; p++) {
    await click(again, "[data-more]");
    await until(again, (k) => document.querySelectorAll(".claims li").length === k, p * 20);
  }
  assert.equal(await again.$eval("[data-more]", (b) => b.hidden), true);
  assert.equal(await shownOn(again, "[data-more]"), false, "「加载更多」 is gone from sight at page 10");
  assert.equal(await again.$eval("[data-last]", (p) => p.hidden), false);
  assert.ok((await text(again)).includes(T.lastPage) && (await text(again)).includes(T.listNote));
  assert.deepEqual(gets(again, "list").map((e) => e.query.get("page")), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  // Find by link: the shared parser, straight to the appeal page, nothing asked.
  const asked = gets(again).length;
  await click(again, ".lookup");
  await again.type("#find-url", "nonsense");
  await again.keyboard.press("Enter");
  await untilText(again, R.ERRORS.url);
  await again.$eval("#find-url", (i) => { i.value = ""; });
  await again.type("#find-url", "https://m.douban.com/movie/review/31415/?from=share");
  await Promise.all([again.waitForNavigation({ waitUntil: "load" }), again.keyboard.press("Enter")]);
  assert.equal(new URL(again.url()).pathname, "/review/douban/www/31415");
  assert.equal(again.log.filter((e) => e.host === "script.google.com" && e.query.get("op") === "list").length, 10);
  assert.ok(gets(again).length >= asked);
  assert.equal(cloudflare(page).length + cloudflare(again).length, 0);
  await clean(page);
  await clean(again);
});

await test("reading pane: the current case owns the vote, only confirmed votes can advance", async () => {
  const s = new StandIn();
  s.seed("zhihu:answer:123", { h: 8, a: 1, xe: { text: EXT_TEXT, s: 82, sc: "head", m: BUILD.m, v: BUILD.x, at: s.clock } });
  s.seed("douban:www:321", { t0: "book", xw: { text: WEB_TEXT, at: s.clock } });
  s.seed("zhihu:article:88", { xw: { text: "不可公开的摘录", at: s.clock }, xh: ["web"] });
  const page = await tab(s);
  await go(page, "/allowlist/");
  await untilText(page, "82%");
  await untilText(page, "仅开头");
  await untilText(page, "摘录已暂时隐藏");
  await untilText(page, WEB_TEXT.slice(0, 12));
  const previews = claimReads(page).length;
  await page.keyboard.press("/");
  await page.type("#find-url", WEB_TEXT.slice(0, 8));
  await until(page, () => !!document.querySelector("button.match"));
  await click(page, "button.match");
  await until(page, () => !!document.querySelector(".reader-body [data-part=web]"));
  assert.equal(claimReads(page).length, previews, "a freshly read preview is consumed once");
  await page.keyboard.press("k");
  await untilText(page, "82%");
  assert.ok(!(await text(page)).includes("不可公开的摘录"));
  assert.equal(await shownOn(page, ".tally"), false);
  await click(page, "[data-reveal]");
  assert.equal(await shownOn(page, ".tally"), true);
  await click(page, ".pick");
  await untilText(page, T.consent);
  await click(page, '[data-step="1"]');
  await untilText(page, WEB_TEXT);
  assert.equal(await page.$(".consent"), null);
  assert.equal(await page.$(".reader-score"), null);
  assert.equal(cloudflare(page).length + posts(page).length, 0);
  await page.keyboard.press("k");
  await untilText(page, "82%");
  let release;
  s.held.set("vote", new Promise(resolve => { release = resolve; }));
  await click(page, ".pick");
  await agree(page);
  await until(page, () => !!document.querySelector(".tally[data-pending]"));
  await click(page, '[data-step="1"]');
  assert.equal(await shownOn(page, "[data-stay]"), false);
  assert.ok((await text(page)).includes("82%"));
  release();
  s.held.delete("vote");
  await until(page, () => !document.querySelector("[data-stay]").hidden);
  assert.equal(posts(page, "vote").length, 1);
  assert.equal(await shownOn(page, ".tally"), true);
  await click(page, "[data-stay]");
  await click(page, "[data-withdraw]");
  await voted(page);
  assert.equal(await shownOn(page, "[data-stay]"), false);
  s.voteError = "busy";
  await click(page, ".pick");
  await untilText(page, T.voteUndone);
  assert.equal(await shownOn(page, "[data-stay]"), false);
  s.voteError = null;
  await click(page, '[data-pick="a"]');
  await until(page, () => !document.querySelector("[data-stay]").hidden);
  await until(page, () => document.querySelector(".reader-head h2")?.textContent.includes("豆瓣"));
  assert.equal(await shownOn(page, ".tally"), false);
  await click(page, '[data-site="zhihu"]');
  await untilText(page, "82%");
  assert.equal(await shownOn(page, ".tally"), true);
  await click(page, "[data-auto]");
  await click(page, "[data-change]");
  await voted(page);
  assert.equal(await shownOn(page, "[data-stay]"), false);
  assert.equal(new URL(page.url()).pathname, "/allowlist/");
  await clean(page);
});

await test("compact directory, swiping, lookup shortcuts and no endpoint fan-out when Firestore fails", async () => {
  const s = new StandIn();
  s.firestore = "429";
  s.seed("zhihu:answer:7", { xw: { text: WEB_TEXT, at: s.clock } });
  s.seed("zhihu:article:8", { xw: { text: "<i>按原样显示的文字</i>", at: s.clock } });
  const page = await tab(s, { width: 390, height: 844 });
  await go(page, "/allowlist/");
  await untilText(page, WEB_TEXT);
  assert.equal(gets(page, "claim").length, 1);
  await click(page, "[data-directory]");
  await click(page, ".claims li:nth-child(2) a");
  await untilText(page, "<i>按原样显示的文字</i>");
  assert.equal(await page.$(".reader-body i"), null);
  await page.$eval("blockquote", el => {
    for (const name of ["touchstart", "touchend"]) {
      const t = new Touch({identifier: 1, target: el, clientX: name === "touchstart" ? 75 : 245, clientY: 150});
      el.dispatchEvent(new TouchEvent(name, {bubbles: true, touches: name === "touchstart" ? [t] : [], changedTouches: [t]}));
    }
  });
  await untilText(page, WEB_TEXT);
  await page.keyboard.press("/");
  await page.keyboard.press("ArrowRight");
  assert.equal(gets(page, "claim").length, 3);
  await page.keyboard.press("Escape");
  assert.equal(await shownOn(page, "#find-url"), false);
  assert.equal(posts(page).length + cloudflare(page).length, 0);
  await clean(page);
});

await test("the board when paused, and an old extension's allowlist/#<entry> link", async () => {
  const s = new StandIn();
  s.seed("zhihu:answer:5");
  s.paused = true;
  const page = await tab(s);
  await go(page, "/allowlist/#zhihu-answer-123456789");
  await untilText(page, T.paused);
  assert.equal(await page.$$eval(".claims li", (l) => l.length), 0);
  assert.ok((await text(page)).includes(T.rules[0]), "an old link still lands on the board and its rules");
  await clean(page);
});

// ---------------------------------------------------------------------------------------------------------------
// The form: /review/new/ and /submit/.

await test("the website form: live checks from the shared rules, 「去掉这些字符」, the notice, Turnstile, then the appeal page drawn in place", async () => {
  const s = new StandIn();
  const page = await tab(s);
  await go(page, "/review/new/");
  assert.equal(await page.title(), T.submitPageTitle);
  assert.equal(await page.$eval("[data-send]", (b) => b.disabled), true);
  assert.equal(await shownOn(page, "[data-strip]"), false, "「去掉这些字符」 is out of sight until there is something to strip");
  await page.type("#post-url", "https://b23.tv/abc");
  await untilText(page, R.ERRORS.url);
  await page.$eval("#post-url", (i) => { i.value = ""; });
  await page.type("#post-url", "https://www.zhihu.com/question/123/answer/4567?utm_source=x");
  await untilText(page, "知乎 · 回答");
  const typed = "这一段文字是从原文里复制的​摘录，里面混进了一个零宽空格‍，还有一些别的字。";
  await page.$eval("#excerpt", (t, v) => { t.value = v; t.dispatchEvent(new Event("input")); }, typed);
  await untilText(page, R.ERRORS.chars);
  assert.ok((await text(page)).includes("U+200B、U+200D"));
  assert.equal(await page.$eval("[data-send]", (b) => b.disabled), true, "refused characters: no sending");
  assert.equal(await shownOn(page, "[data-strip]"), true);
  await page.click("[data-strip]");
  assert.equal(await page.$eval("#excerpt", (t) => t.value), R.stripRejected(typed));
  assert.equal(await page.$eval("[data-send]", (b) => b.disabled), false);
  assert.equal(await page.$eval("[data-count]", (c) => c.textContent), R.fill(T.charCount, { n: R.excerptLength(R.normalizeExcerpt(R.stripRejected(typed))) }));
  assert.ok((await text(page)).includes(T.excerptNote));
  // Nothing kept in this browser: no draft.
  assert.ok(!(await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))).includes("复制的"));
  assert.equal(posts(page).length + cloudflare(page).length, 0);
  await page.click("[data-send]");
  await untilText(page, T.consent);
  await agree(page);
  // The appeal page is drawn here from the answer: the address changes, the page is not loaded again.
  await until(page, () => location.pathname === "/review/zhihu/answer/4567");
  await untilText(page, R.stripRejected(typed));
  assert.ok((await text(page)).includes(T.sourceWeb));
  assert.equal(page.log.filter((e) => e.host === "zhihuman.web.app" && e.path.startsWith("/review/zhihu/")).length, 0, "no second page load");
  assert.equal(await page.title(), T.claimPageTitle);
  assert.deepEqual(await page.$$eval("h1", (hs) => hs.map((x) => x.textContent)), ["知乎 · 回答"], "the form's heading is gone, the post's kind is the one heading");
  assert.equal(await page.$eval("footer a[href$='privacy/']", (a) => a.href), "https://zhihuman.web.app/privacy/", "the page's links still lead where they did");
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "H1", "the keyboard is on what the page now says");
  // The page's icon is the site's, not one relative to the new address (which the hosting would answer with the page).
  assert.equal(await page.$eval("link[rel=icon]", (l) => l.getAttribute("href")), "https://zhihuman.web.app/assets/icon.svg");
  assert.equal(page.log.filter((e) => e.host === "zhihuman.web.app" && e.path.startsWith("/review/") && /\.(svg|ico|png|css|js)$/.test(e.path)).length, 0, "nothing asked for relative to the new address");
  // 「跳到正文」 still leads within the page: the appeal stays, the address keeps its path, nothing is loaded.
  await page.evaluate(() => { window.__drawn = true; });
  assert.equal(await page.$eval("a.skip", (a) => a.getAttribute("href")), "#main");
  assert.equal(await page.$$eval('link[rel="canonical"], meta[property="og:url"]', (l) => l.length), 0, "the claim drawn in place does not name the form as its address");
  await page.focus("a.skip"); await page.keyboard.press("Enter");
  await until(page, () => location.hash === "#main");
  assert.deepEqual(await page.evaluate(() => [location.pathname, window.__drawn === true, !!document.querySelector("main:target")]), ["/review/zhihu/answer/4567", true, true]);
  assert.ok((await text(page)).includes(R.stripRejected(typed)), "the appeal is still on the page");
  // Back from #main: the same page, not loaded again.
  await page.goBack();
  await until(page, () => location.hash === "");
  assert.deepEqual(await page.evaluate(() => [location.pathname, window.__drawn === true]), ["/review/zhihu/answer/4567", true]);
  const renderedHere = (await renders(page, (r) => r.action)).length;
  // Back: the form again.
  await page.goBack({ waitUntil: "load" });
  await until(page, () => location.pathname === "/review/new/" && !!document.querySelector("[data-form]"));
  // Forward: the appeal page, loaded (the form loaded again by Back has no drawing of it), and Back the form again.
  await page.goForward({ waitUntil: "load" });
  await until(page, (t) => location.pathname === "/review/zhihu/answer/4567" && !document.querySelector("[data-form]") && document.body.innerText.includes(t), R.stripRejected(typed));
  assert.equal(await page.title(), T.claimPageTitle);
  await page.goBack({ waitUntil: "load" });
  await until(page, () => location.pathname === "/review/new/" && !!document.querySelector("[data-form]"));
  await until(page, (n) => JSON.parse(sessionStorage.getItem("__renders") || "[]").length === n, renderedHere + 3);
  const sent = posted(posts(page, "submit")[0]);
  assert.deepEqual(Object.keys(sent).sort(), ["op", "src", "text", "token", "url", "vid", "xb"], "no score from the form");
  assert.equal(sent.src, "web");
  assert.equal(sent.url, R.postLink(R.appealOf(R.postFromUrl("https://www.zhihu.com/question/123/answer/4567?utm_source=x"))), "the post's own address, not the pasted one");
  assert.ok(!sent.url.includes("utm_source"));
  // The submit's token; then, agreed now, the appeal page drawn in place asked ahead for its first vote's, and the
  // form, loaded again by Back, for its next submit's.
  assert.deepEqual(await renders(page, (r) => r.action), [R.ACTIONS.submit, R.ACTIONS.vote, R.ACTIONS.submit, R.ACTIONS.vote, R.ACTIONS.submit]);
  // The same browser again: already (sent with the token the form asked for as it opened). Another browser: merged
  // into the same appeal, its excerpt not kept.
  await go(page, "/review/new/");
  await until(page, () => JSON.parse(sessionStorage.getItem("__renders") || "[]").length === 6);
  await page.type("#post-url", "https://zhihu.com/answer/4567");
  await page.$eval("#excerpt", (t, v) => { t.value = v; t.dispatchEvent(new Event("input")); }, WEB_TEXT);
  await page.click("[data-send]");
  await untilText(page, R.errorText("already", "submit"));
  assert.equal((await renders(page, (r) => r.action)).length, 6, "no Turnstile after the click");
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-send")), true, "refused: the keyboard is back on 「提交申诉」");
  assert.ok(!(await page.$eval("[data-form] [data-error]", (e) => e.textContent)).includes(WEB_TEXT), "the reason only, not what was sent");
  const other = await tab(s);
  await go(other, "/review/new/");
  await other.type("#post-url", "https://m.zhihu.com/answer/4567");
  await other.$eval("#excerpt", (t, v) => { t.value = v; t.dispatchEvent(new Event("input")); }, WEB_TEXT);
  await other.click("[data-send]");
  await agree(other);
  await until(other, () => location.pathname === "/review/zhihu/answer/4567");
  await untilText(other, R.fill(T.merged, { n: 2 }) + T.notStored);
  assert.equal(await other.evaluate(() => location.hash), "");
  assert.equal(await other.evaluate(() => document.activeElement.className), "notice", "the keyboard is on the notice");
  for (const p of [page, other]) await clean(p);
});

await test("the website form when Turnstile fails: nothing sent, the reason said, the keyboard back on 「提交申诉」", async () => {
  const s = new StandIn();
  const page = await tab(s, { dir: blocked });
  await go(page, "/review/new/");
  await page.type("#post-url", "https://www.zhihu.com/answer/4568");
  await page.$eval("#excerpt", (t, v) => { t.value = v; t.dispatchEvent(new Event("input")); }, WEB_TEXT);
  await page.focus("[data-send]");
  await page.keyboard.press("Enter");
  await untilText(page, T.consent);
  await page.keyboard.press("Enter");
  await untilText(page, T.turnstileError);
  assert.equal(posts(page).length, 0, "no token, no request");
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-send")), true, "not on <body>");
  assert.equal(await page.$eval("[data-send]", (b) => b.disabled), false);
  await clean(page);
});

// The pages scroll smoothly (site.css: html { scroll-behavior: smooth }), and the one-time notice, which takes the
// buttons' place, focuses 「同意并继续」: below the fold, that starts a smooth scroll to it. A tab's click reads where
// the element is, then sends the mouse there; while such a scroll is still going the mouse lands on whatever has
// moved under that point, the notice stays, and the test waits in vain for what agreeing leads to (「正在提交…」 in the
// one-click test, the appeal page in the website form's second browser, 「已收到举报」 in reporting: a few runs in a
// hundred alone, one in six with two more suites running beside it). So the tabs ask for reduced motion, which
// site.css answers with scroll-behavior: auto: the scroll is over by the time the notice is there.
await test("a tab's clicks land where they aim: a button the page scrolls into view is already in its place when shown", async () => {
  const s = new StandIn();
  const body = "这是一篇被检测的回答。" + "开头这一段会被扩展取作摘录，和分数无关。".repeat(3) + "后面还有很多很多文字。".repeat(40);
  const page = await tab(s);
  await page.goto(R.handoffUrl({ url: "https://www.zhihu.com/answer/8081", text: R.excerptFromStart(body), s: 82, sc: "head", m: BUILD.m, x: BUILD.x }), { waitUntil: "load" });
  await untilText(page, T.willSend);
  assert.equal(await page.evaluate(() => scrollY), 0);
  await click(page, "[data-confirm]");
  const agreeButton = await page.waitForSelector("[data-agree]", { visible: true, timeout: WAIT_MS });
  const box = await agreeButton.boundingBox();
  // Aimed now, sent once anything the notice set moving has stopped.
  await new Promise((r) => setTimeout(r, 1000));
  assert.ok(await page.evaluate(() => scrollY > 0), "the notice was below the fold: the page scrolled to it");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await page.$(".consent"), null, "the click was on 「同意并继续」");
  await until(page, () => location.pathname === "/review/zhihu/answer/8081");
  await clean(page);
});

await test("the one-click appeal: /review/new/#d=… (and /submit/#d=… forwarded), the data leaves the address bar, nothing is sent before 「确认提交」", async () => {
  const s = new StandIn();
  const body = "这是一篇被检测的回答。" + "开头这一段会被扩展取作摘录，和分数无关。".repeat(3) + "后面还有很多很多文字。".repeat(40);
  const hand = { url: "https://www.zhihu.com/answer/8080", text: R.excerptFromStart(body), s: 82, sc: "head", m: BUILD.m, x: BUILD.x };
  const url = R.handoffUrl(hand);
  assert.ok(url.startsWith(R.SITE + "/review/new/#d="));
  // What an older extension opens: /submit/#d=…, forwarded with its # part.
  const old = await tab(s);
  await old.goto(R.SITE + "/submit/" + url.slice(url.indexOf("#")), { waitUntil: "load" });
  await until(old, () => location.pathname === "/review/new/");
  await untilText(old, T.willSend);
  assert.ok(old.log.some((e) => e.path === "/submit/"), "it came by /submit/");
  assert.ok((await text(old)).includes(hand.text));
  await clean(old);
  const page = await tab(s);
  await page.goto(url, { waitUntil: "load" });
  await untilText(page, T.willSend);
  assert.equal(new URL(page.url()).pathname, "/review/new/");
  assert.equal(new URL(page.url()).hash, "", "#d= is gone from the address bar");
  assert.ok(!page.log.some((e) => e.path === "/submit/"), "straight to the form");
  const shown = await text(page);
  for (const want of ["知乎 · 回答", hand.text, T.sourceExt, `提交人的人乎扩展测得：82% AI（模型 ${BUILD.m}，扩展 ${BUILD.x}；只测了开头）`, "另外会发送本浏览器的随机编号", T.confirm, T.cancel]) assert.ok(shown.includes(want), want);
  assert.equal(await page.$eval("[data-form]", (f) => f.hidden), true, "no form, nothing to edit");
  assert.equal(await page.$$eval("[data-handoff] textarea, [data-handoff] input", (e) => e.length), 0);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(page.log.filter((e) => e.host === "script.google.com").length + cloudflare(page).length, 0, "nothing sent, nothing loaded");
  await page.click("[data-cancel]");
  assert.ok(!(await text(page)).includes(hand.text));
  assert.equal(page.log.filter((e) => e.host === "script.google.com").length + cloudflare(page).length, 0, "「不提交」: nothing sent");
  await clean(page);
  // Again, confirmed.
  const yes = await tab(s);
  await yes.goto(url, { waitUntil: "load" });
  await untilText(yes, T.willSend);
  await click(yes, "[data-confirm]");
  await yes.$eval("[data-confirm]", (b) => b.click()); // a second click while the notice is up
  assert.equal((await yes.$$(".consent")).length, 1, "one notice for two clicks");
  // While it is sent, the page says what it is doing, plainly.
  let release;
  s.held.set("submit", new Promise((r) => { release = r; }));
  await agree(yes);
  await until(yes, (t) => { const e = document.querySelector("[data-handoff] [data-error]"); return e.textContent === t && e.hasAttribute("data-progress"); }, T.submitting);
  assert.equal(await yes.$eval("[data-handoff] [data-actions]", (a) => a.getAttribute("aria-busy")), "true");
  assert.notEqual(await yes.$eval("[data-handoff] [data-error]", (e) => getComputedStyle(e).color), await yes.$eval(".field-error:not([data-progress])", (e) => getComputedStyle(e).color).catch(() => ""), "not in an error's colour");
  s.held.delete("submit"); release();
  await until(yes, () => location.pathname === "/review/zhihu/answer/8080");
  assert.equal(posts(yes, "submit").length, 1, "one submit for two clicks");
  await untilText(yes, hand.text);
  const sent = posted(posts(yes, "submit")[0]);
  assert.deepEqual({ src: sent.src, url: sent.url, text: sent.text, s: sent.s, sc: sent.sc, m: sent.m, x: sent.x }, { src: "ext", ...hand });
  assert.ok((await text(yes)).includes("；只测了开头"));
  await clean(yes);
});

await test("agreed before: the one-click page starts Turnstile as it opens and 「确认提交」 uses that token; the answer's claim is drawn at once", async () => {
  const s = new StandIn();
  s.submitClaim = true;
  const hand = { url: "https://www.bilibili.com/video/BV1xx411c7mD", text: EXT_TEXT, s: 30, sc: "full", m: BUILD.m, x: BUILD.x };
  const page = await tab(s);
  await go(page, "/allowlist/");
  await page.evaluate((k, v) => localStorage.setItem(k, v), R.STORAGE.consent, R.STORAGE.consentValue);
  await page.goto(R.handoffUrl(hand), { waitUntil: "load" });
  await untilText(page, T.willSend);
  await until(page, () => JSON.parse(sessionStorage.getItem("__renders") || "[]").length === 1);
  assert.deepEqual(await renders(page, (r) => r.action), [R.ACTIONS.submit]);
  assert.equal(posts(page).length, 0, "nothing sent before 「确认提交」");
  // Firestore is held: the page is drawn from the answer, before any read comes back.
  s.firestore = "429";
  await click(page, "[data-confirm]");
  await until(page, () => location.pathname === "/review/bili/video/BV1xx411c7mD");
  await untilText(page, EXT_TEXT);
  await untilText(page, R.fill(T.total, { h: 0, a: 0, n: 0 }));
  assert.equal(await page.$(".consent"), null);
  assert.deepEqual(await renders(page, (r) => r.action), [R.ACTIONS.submit, R.ACTIONS.vote], "the submit's token asked for ahead; then the appeal page's for a first vote");
  assert.deepEqual(posts(page).map((e) => [e.op, posted(e).token]), [["submit", DUMMY_TOKEN]]);
  await clean(page);
});

await test("a hand-off from an unknown model, a broken one, a form link, and /submit/ on its own", async () => {
  const s = new StandIn();
  const encode = (o) => R.SITE + "/submit/#d=" + R.base64url(R.utf8(JSON.stringify(o)));
  const page = await tab(s);
  await page.goto(encode({ v: 1, url: "https://www.bilibili.com/video/BV1xx411c7mD", text: EXT_TEXT, s: 40, sc: "full", m: "verified-human", x: "0.23.0" }), { waitUntil: "load" });
  await untilText(page, T.handoffBuild);
  assert.equal(await page.$eval("#post-url", (i) => i.value), "https://www.bilibili.com/video/BV1xx411c7mD", "the link only, no words");
  assert.equal(await page.$eval("#excerpt", (t) => t.value), "");
  assert.equal(await page.$eval("[data-handoff]", (h) => h.hidden), true);
  await page.goto(R.SITE + "/submit/#d=not-base64-json", { waitUntil: "load" });
  await untilText(page, T.handoffBroken);
  // A form link, as the shared rules write it now (/review/new/#u=…), and as older links still are (/submit/#u=…). In
  // a tab of its own: from /review/new/ itself it would only change the # part, and the form reads it on loading.
  for (const link of [R.submitFormUrl("https://book.douban.com/review/271828/"), R.SITE + "/submit/#u=" + encodeURIComponent("https://book.douban.com/review/271828/")]) {
    const form = await tab(s);
    await form.goto(link, { waitUntil: "load" });
    await until(form, () => location.pathname === "/review/new/" && document.querySelector("#post-url").value !== "");
    assert.equal(await form.$eval("#post-url", (i) => i.value), "https://book.douban.com/review/271828/", link);
    assert.equal(new URL(form.url()).hash, "");
    assert.equal(posts(form).length + cloudflare(form).length, 0);
    await clean(form);
  }
  await page.goto(R.SITE + "/submit/", { waitUntil: "load" });
  await until(page, () => location.pathname === "/allowlist/" && location.hash === "#how");
  assert.equal(posts(page).length + cloudflare(page).length, 0, "nothing sent, nothing loaded from Cloudflare");
  await clean(page);
});

// ---------------------------------------------------------------------------------------------------------------
// Layout.

await test("320, 390 and 1440 wide, light and dark: nothing wider than the screen, the theme followed", async () => {
  const s = new StandIn();
  const longExt = R.excerptFromStart("第一句话比较长，用来撑满整段摘录的宽度，看看在窄屏上会不会溢出。".repeat(12));
  s.seed("bili:video:BV1Ab411c7Zz", { nsub: 123456, h: 98765, a: 43210, xe: { text: longExt, s: 100, sc: "excerpt", m: BUILD.m, v: BUILD.x, at: s.clock },
    xw: { text: "Averyveryverylongwordwithoutanyspacesthatmustwrapsomewhereinsteadofoverflowing" + "字".repeat(30), at: s.clock } });
  for (let i = 0; i < 25; i++) s.seed("douban:www:" + (5000 + i), { t0: "music", h: i, a: 2 * i });
  const hand = R.handoffUrl({ url: "https://www.bilibili.com/video/BV1Ab411c7Zz", text: longExt, s: 7, sc: "full", m: BUILD.m, x: BUILD.x });
  const backgrounds = {};
  for (const dark of [false, true]) for (const width of [320, 390, 1440]) {
    for (const [name, open] of [
      ["board", (p) => go(p, "/allowlist/").then(() => until(p, () => document.querySelectorAll(".claims li").length === 20))],
      ["claim", async (p) => { await go(p, "/review/bili/video/BV1Ab411c7Zz"); await click(p, '.pick[data-pick="a"]'); await untilText(p, T.consent); await p.click("[data-report]"); }],
      ["form", async (p) => { await go(p, "/review/new/"); await p.type("#post-url", "nonsense"); await untilText(p, R.ERRORS.url); }],
      ["hand-off", (p) => p.goto(hand, { waitUntil: "load" }).then(() => untilText(p, T.willSend))],
    ]) {
      const page = await tab(s, { width, height: 800, dark });
      await open(page);
      const wide = await page.evaluate(() => {
        const w = document.documentElement.clientWidth, out = [];
        for (const el of document.querySelectorAll("body *")) {
          const r = el.getBoundingClientRect();
          if (r.width && r.height && (r.right > w + 0.5 || r.left < -0.5) && !el.closest(".sr") && !(el.closest(".claims") && getComputedStyle(el.closest(".board-list")).overflowX === "auto")) out.push(el.tagName.toLowerCase() + "." + el.className + " " + Math.round(r.left) + "–" + Math.round(r.right));
        }
        return { w, scroll: document.documentElement.scrollWidth, out: out.slice(0, 6) };
      });
      assert.deepEqual(wide.out, [], `${name} at ${width}${dark ? " dark" : ""}`);
      assert.ok(wide.scroll <= wide.w, `${name} at ${width}${dark ? " dark" : ""}: no horizontal scroll`);
      // Every piece of text the reader sees, the small print included, has WCAG AA contrast against what is behind
      // it (4.5:1; 3:1 from 24 px, or 18.66 px bold). A disabled button is exempt, as WCAG has it.
      const faint = await page.evaluate(() => {
        // rgb()/rgba() in 0–255, or color(srgb …) in 0–1 (what color-mix() computes to).
        const rgb = (c) => {
          const k = c.startsWith("color(srgb") ? 255 : 1, m = c.replace(/^color\(srgb/, "").match(/[\d.]+/g).map(Number);
          return { r: m[0] * k, g: m[1] * k, b: m[2] * k, a: m.length > 3 ? m[3] : 1 };
        };
        const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
        const lum = (c) => [c.r, c.g, c.b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
        const behind = (el) => {
          const layers = [];
          for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.a > 0) layers.push(c); if (c.a === 1) break; }
          return layers.reverse().reduce((b, c) => over(c, b), { r: 255, g: 255, b: 255, a: 1 });
        };
        const out = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let t = walker.nextNode(); t; t = walker.nextNode()) {
          const el = t.parentElement;
          if (!t.textContent.trim() || !el || el.closest(".sr, [disabled], [aria-hidden=true], noscript") || !el.getClientRects().length) continue;
          const st = getComputedStyle(el);
          if (st.visibility === "hidden" || Number(st.opacity) === 0) continue;
          const bg = behind(el), fg = over(rgb(st.color), bg), size = parseFloat(st.fontSize), bold = Number(st.fontWeight) >= 700;
          const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a), ratio = (hi + 0.05) / (lo + 0.05);
          const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
          if (ratio < need) out.push(`${el.tagName.toLowerCase()}.${el.className} ${size}px ${ratio.toFixed(2)}:1 「${t.textContent.trim().slice(0, 16)}」`);
        }
        return [...new Set(out)].slice(0, 8);
      });
      assert.deepEqual(faint, [], `${name} at ${width}${dark ? " dark" : ""}: text below AA contrast`);
      backgrounds[dark] = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      // APPEALS_SHOTS=<dir> keeps a picture of each, for looking at the design.
      if (process.env.APPEALS_SHOTS) await page.screenshot({ path: join(process.env.APPEALS_SHOTS, `${name}-${width}${dark ? "-dark" : ""}.png`), fullPage: true });
      await clean(page);
      await page.close();
    }
  }
  assert.notEqual(backgrounds.false, backgrounds.true, "dark mode has its own paper");
});

for (const c of ctxs) await c.close().catch(() => {});
await browser.close();
console.log(`${n} appeals site tests passed`);
