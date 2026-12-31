import {googleEndpoint} from "./pulse-endpoint.mjs";
// Build the project website: the home page, the guides, and the appeals board (申诉公示).
//
//   node scripts/site.mjs [outdir]     (default _site)
//
// Static HTML with relative links. The website is zhihuman.web.app (SITE_URL=https://zhihuman.web.app/,
// SITE_BASE=/). Without SITE_URL this builds the old GitHub Pages copy at sibozhu.github.io/ZhiHuman/ (docs/ on
// main): every page there only sends the reader on to the same page on zhihuman.web.app, while the files that
// installed copies still fetch from it stay as they are (allowlist.json, the schema, the assets, detector/ and
// downloads/).
//
// The appeals pages (/allowlist/, /review/<p>/<t>/<id>, /review/new/) take everything they say and check from
// src/appeal_rules.js. Their script, assets/appeals.js, is that file and site/appeals.js in one function, built here
// in plain Node the way the endpoint's build inlines the same file. Two settings come from the environment:
// APPEALS_DEPLOYMENT (the Apps Script deployment id of the endpoint; without it the pages only read Firestore) and
// TURNSTILE_SITEKEY (public; the real key is the default). These pages need hosting rules that must be added to the
// private hosting configuration before they go live: the rewrite of /review/** to review/claim.html, the 301 of
// /review and /review/ to /allowlist/, the CSP and X-Robots-Tag. test/appeals-site.mjs serves the pages under exactly
// those rules (its hosting()).
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LIST, TEXT } from "../src/appeal_rules.js";
import { quietRelease, CHANGELOG, compareVersions } from "../src/changelog.js";
import { about, research, publicationDate, roadmap, updateLink, recommendLink, sampleLink, edgeListing, syncRoadmapDocs } from "./roadmap.mjs";

const pulseUrl = process.env.PULSE_TEST==="1"?"http://127.0.0.1:8787/community.json":googleEndpoint(process.env.PULSE_DEPLOYMENT);
// The totals as they stand when the site is built: the first screen shows them at once and then follows the
// collector. A visitor who cannot reach the collector keeps these, dated. Never invented: without an answer there
// is no snapshot and the page starts from a dash. The date is the reader's: China Standard Time.
const snapshot = pulseUrl ? await fetch(pulseUrl, { signal: AbortSignal.timeout(20000), redirect: "follow" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((t) =>
  ["detections", "chars", "activeDays"].every((k) => Number.isSafeInteger(t[k]) && t[k] >= 0)
    ? { detections: t.detections, chars: t.chars, activeDays: t.activeDays,
        ...(t.detections > 0 && Number.isSafeInteger(t.signalSum) && Number.isSafeInteger(t.signal80) &&
          t.signal80 >= 0 && t.signal80 <= t.detections && t.signalSum >= 80*t.signal80 &&
          t.signalSum <= 79*t.detections + 21*t.signal80 ? {signalSum:t.signalSum,signal80:t.signal80} : {}),
        at: new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10) } : null).catch(() => null) : null;
if (pulseUrl) console.log(snapshot ? `totals at build: ${snapshot.detections} detections, ${snapshot.chars} characters, ${snapshot.activeDays} active days` : "totals at build: unavailable, the page will start empty");
const chars = (n) => n >= 100000000 ? (n / 1e8).toLocaleString("zh-CN", { maximumFractionDigits: 1 }) + " 亿" : n.toLocaleString("zh-CN");
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = join(ROOT, "docs");
const REPO = process.env.REPO || "Sibozhu/ZhiHuman";
const GH = `https://github.com/${REPO}`;
const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
// The newest version that has been published: the first release in the roadmap's updates. package.json runs ahead
// of it between releases, and a link to a tag that does not exist yet is a 404.
const RELEASED = roadmap.quietRelease || roadmap.updates.find((u) => u.kind === "release")?.ref;
if (!/^v\d+\.\d+\.\d+$/.test(RELEASED ?? "")) throw Error("site/roadmap.json: the first release in updates needs a ref like v0.21.0");
// A page and its stylesheet or script are cached for an hour each. The address carries the file's hash, so a page
// never meets the other release's file.
const stamp = (file) => createHash("sha1").update(readFileSync(join(ROOT, "site", file))).digest("hex").slice(0, 8);
// Use the extension's badge layout, colours and motion. Only the home page needs them.
const examplesCSS = ["zhihu_feed.css", "bilibili_feed.css", "douban_feed.css", "badge-motion.css"]
  .map(file => readFileSync(join(ROOT, "static", file), "utf8")).join("\n")
  .replaceAll('html[data-theme="dark"]', 'html[data-tone="dark"]') + "\n" + readFileSync(join(ROOT, "site", "examples.css"), "utf8");
const examplesV = createHash("sha1").update(examplesCSS).digest("hex").slice(0, 8);
const readingSamples = JSON.parse(readFileSync(join(ROOT, "site", "examples.json"), "utf8"));
const examplesJS = readFileSync(join(ROOT, "site", "examples.js"), "utf8")
  .replace("/* readingSamples */", () => JSON.stringify(readingSamples));
const exampleCodeV = createHash("sha1").update(examplesJS).digest("hex").slice(0, 8);
const CSS_V = stamp("site.css"), JS_V = stamp("progress.js"), INSTALL_V = stamp("install.js"), HEADER_V = stamp("header.js");

// ---- appeals (申诉公示) settings ----
// Whether search engines may index the board and the appeal pages (owner's answer to question 1: no). It writes the
// robots <meta>; the private hosting configuration must send the same as X-Robots-Tag.
export const APPEALS_INDEXABLE = false;
const APPEALS_ENDPOINT = googleEndpoint(process.env.APPEALS_DEPLOYMENT);
// Public by design (it is in every page that shows the widget). Cloudflare's test keys are used by the tests.
const TURNSTILE_SITEKEY = process.env.TURNSTILE_SITEKEY || "0x4AAAAAAGwdWtphMnUBNYKF";
if (!/^[0-9A-Za-z_-]{10,64}$/.test(TURNSTILE_SITEKEY)) throw Error("TURNSTILE_SITEKEY does not look like a Turnstile site key");
// The board's own fixed answer to the old extension's allowlist download: empty, dated the day the allowlist ended,
// so that every old installation, which keeps the newer of its packed and its downloaded list, takes this one.
export const EMPTY_ALLOWLIST = { format: 1, updated: "2026-12-15", count: 0, entries: [] };

// assets/appeals.js: the shared rules as `R`, then the pages' own script, in one strict function. The rules file has
// only `export const` and `export function` (its header says so); anything else is refused here rather than
// shipped half-converted.
export function appealsBundle() {
  const rules = readFileSync(join(ROOT, "src", "appeal_rules.js"), "utf8");
  const names = [...rules.matchAll(/^export (?:const|function) ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  const body = rules.replace(/^export (const|function) /gm, "$1 ");
  if (/^\s*export\b/m.test(body) || /^\s*import\b/m.test(body)) throw Error("src/appeal_rules.js: only `export const` and `export function` can be bundled");
  const sha = createHash("sha256").update(rules).digest("hex").slice(0, 12);
  const own = readFileSync(join(ROOT, "site", "appeals.js"), "utf8");
  const code = `// Built by scripts/site.mjs from src/appeal_rules.js (sha256 ${sha}) and site/appeals.js.\n(function () {\n"use strict";\n` +
    `const R = (function () {\n${body}\nreturn { ${names.join(", ")} };\n})();\n${own}\n})();\n`;
  new Function(code); // a syntax error stops the build, not the page
  return code;
}
const APPEALS_JS = appealsBundle();
const APPEALS_V = createHash("sha1").update(APPEALS_JS).digest("hex").slice(0, 8);
const appealsScript = (up) => `<script src="${up}assets/appeals.js?v=${APPEALS_V}" defer></script>`;
const appealsData = () => `data-endpoint="${esc(APPEALS_ENDPOINT)}" data-sitekey="${esc(TURNSTILE_SITEKEY)}"`;
// The newest published extension release, whatever version main has reached. Desktop releases are published with
// --latest=false, so "latest" is always an extension release.
const ZIP = `${GH}/releases/latest/download/zhihuman-chrome.zip`;
const EDGE_ZIP = `${GH}/releases/latest/download/zhihuman-edge.zip`;
const EDGE_STORE = edgeListing();
const FIREFOX_STORE = "https://addons.mozilla.org/zh-CN/firefox/addon/%E4%BA%BA%E4%B9%8E/";
const FIREFOX_ZIP = `${GH}/releases/latest/download/zhihuman-firefox.zip`;
const CHROME_STORE = "https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio";
const [owner, repoName] = REPO.split("/");
const BASE = process.env.SITE_BASE || `/${repoName}/`;
const SITE = new URL((process.env.SITE_URL || `https://${owner.toLowerCase()}.github.io${BASE}`).replace(/\/?$/, "/"));
const CANONICAL = new URL(process.env.CANONICAL_URL || (REPO === "Sibozhu/ZhiHuman" ? "https://zhihuman.web.app/" : SITE.href));
// A build for another address than the website's own is the old copy: its pages are redirects (see the top).
const MIRROR = SITE.href !== CANONICAL.href;
// Search Console rechecks ownership. Keep the tag on the production homepage only.
const verification = SITE.href === "https://zhihuman.web.app/"
  ? '\n<meta name="google-site-verification" content="jXZ6Ix_XFqH8UAVKYGkX7DMToBJYHYrC9HbAYMaylXM" />' : "";
// Opt in only after both aggregate documents are being updated. Old deployments and local previews
// keep their original readers, which also serve as a fallback when streams are blocked.
const live = !MIRROR && process.env.SITE_LIVE === "1";
const stream = live ? (await import("esbuild")).buildSync({
  entryPoints: [join(ROOT, "site", "stream.js")], format: "esm", platform: "browser",
  target: "es2020", minify: true, bundle: true, write: false, legalComments: "eof",
}).outputFiles[0].contents : null;
const streamHash = live && createHash("sha1").update(stream).digest("hex").slice(0, 8);
const feedScript = (base = "") => live ?
  `<script src="${base}assets/live.js?v=${stamp("live.js")}" data-stream="${BASE}assets/stream.js?v=${streamHash}" defer></script>` : "";
const SCRIPT_FILE = "downloads/zhihuman-zhihu.user.js";
const DSH_FILE = "downloads/zhihuman-dsh.tgz";
const SCRIPT_URL = new URL(SCRIPT_FILE, SITE).href;
const DSH_URL = new URL(DSH_FILE, SITE).href;
const dshVersion = JSON.parse(readFileSync(join(ROOT, "integrations/dsh/package.json"), "utf8")).engines.dsh;
// The desktop app has its own version and its own release tag (desktop-v<version>); file names follow artifactName in desktop/package.json.
const desktopVersion = JSON.parse(readFileSync(join(ROOT, "desktop/package.json"), "utf8")).version;
const desktopDmg = (arch) => `${GH}/releases/download/desktop-v${desktopVersion}/zhihuman-desktop-${desktopVersion}-${arch}.dmg`;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ext = (href, text, cls = "") => `<a${cls ? ` class="${cls}"` : ""} href="${esc(href)}" target="_blank" rel="noopener">${text}</a>`;
const arrow = '<span class="arrow" aria-hidden="true">→</span>';
// Not for screening papers and coursework (owner, 2026-12-16): the home page under the install links, every page's
// footer, the long notice in the Chrome guide (#academic, before 讨论页 and PDF) and both READMEs under the badges.
const CAP = '<svg class="cap" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 9.5 12 4.5l10 5-10 5z"/><path d="M6 11.6v4.6c1.8 1.5 3.9 2.3 6 2.3s4.2-.8 6-2.3v-4.6"/><path d="M22 9.5v5"/></svg>';
export const ACADEMIC = {
  short: "人乎不支持用于学术论文和作业的审查，检测结果不能作为认定学术不端的依据。",
  footer: "检测结果只是阅读参考，请不要把它当作指控任何人的依据，也不要用来审查学术论文和作业。",
  guide: "<strong>人乎不支持用于学术审查。</strong>论文照样能检测，但人乎是读帖子时的参考，不为审查学术论文、学位论文和作业而做；请不要用结果判断一篇论文或一份作业是不是 AI 写的，也不要据此举报或处分任何人。",
};

// Inline just the characters in the home page wordmark. Other pages allow no fonts in their CSP.
const wordmarkFonts = [["Noto Serif SC Wordmark", "notoserifsc", 700]];
const wordmarkStyle = wordmarkFonts.map(([family, file, weight]) => {
  const data = readFileSync(join(ROOT, "site", "fonts", file + ".woff2")).toString("base64");
  return `@font-face { font-family: "${family}"; font-weight: ${weight}; font-display: swap; src: url("data:font/woff2;base64,${data}") format("woff2"); }`;
}).join("\n");

const homeStyles = wordmarkStyle + "\n" + ["valley.css", "research.css", "contributors.css"]
  .map(file => readFileSync(join(ROOT, "site", file), "utf8")).join("");

// Keep the original #platforms and roadmap/ targets accessible from the grouped home sections.
const appearance = readFileSync(join(ROOT, "site", "appearance.html"), "utf8").trim();
const NAV = [
  ["install/", "安装与使用", /^install\/./, "#install"],
  ["#progress", "开发进展", /^(roadmap|changelog)\//],
  ["#reading", "了解人乎"],
  ["allowlist/", TEXT.boardTitle, /^(review|submit)\//],
];
const current = (p, path, within) => (p === path ? ' aria-current="page"' : within?.test(path) ? ' aria-current="true"' : "");
// `robots: false` asks search engines not to index the page; `canonical: false` leaves out the canonical address
// and the sharing tags (the appeal page answers for every appeal's address). `csp: true` is for the pages served
// with script-src 'self' (the hosting configuration): the header's height comes from assets/header.js, not inline.
function page({ path, title, description, body, scripts = "", up = "../".repeat(path.split("/").filter(Boolean).length) || "./", robots = true, canonical = path !== "404", csp = false }) {
  const nav = NAV.map(([p, label, within, onHome]) => `<a href="${!path ? onHome ?? (p.startsWith("#") ? p : up + p) : up + p}"${current(p, path, within)}>${esc(label)}</a>`).join("");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">${path === "" ? verification : ""}
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${path === "404" || !robots ? '<meta name="robots" content="noindex">' + (canonical ? "\n" : "") : ""}${!canonical ? "" : `<link rel="canonical" href="${new URL(path, CANONICAL).href}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="人乎（ZhiHuman）">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${new URL(path, CANONICAL).href}">
<meta property="og:image" content="${new URL("assets/share-zh.jpg", CANONICAL).href}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="人乎 ZhiHuman · 在两条示例回答旁标出不同的 AI 写作信号占比">`}
<meta name="theme-color" content="#ffffff">${live && (!path || path === "allowlist/") ? '\n<link rel="preconnect" href="https://firestore.googleapis.com" crossorigin>' : ""}
<script src="${up}assets/theme.js?v=${stamp("theme.js")}"></script>
<link rel="icon" href="${up}assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${up}assets/site.css?v=${CSS_V}">${path === "allowlist/" ? `\n<link rel="stylesheet" href="${up}assets/board.css?v=${stamp("board.css")}">` : ""}${path ? "" : `\n<link rel="stylesheet" href="assets/examples.css?v=${examplesV}">\n<style>${homeStyles}</style>`}
</head>
<body>
<a class="skip" href="#main">跳到正文</a>
<header class="top">
  <div class="wrap top-in">
    <a class="brand" href="${up}" aria-label="人乎 ZhiHuman 首页"><img src="${up}assets/icon.svg" width="24" height="24" alt=""><span>人乎</span></a>
    <nav aria-label="网站导航"><div class="section-links">${nav}</div>${ext(GH, "GitHub", "gh")}</nav>
    ${appearance}
  </div>
</header>
${csp ? `<script src="${up}assets/header.js?v=${HEADER_V}"></script>` : HEADER_SCRIPT}
<main id="main">
${body}
</main>
<footer class="bottom">
  <div class="wrap">
    <p class="pull">${ACADEMIC.footer}</p>
    <p class="links"><a href="${up}privacy/">隐私政策</a>${ext(GH, "源码")}<a href="${up}changelog/">更新记录</a>${ext(`${GH}/issues`, "问题反馈")}${ext(`${GH}/blob/main/LICENSE`, "MIT 许可证")}<a href="${path ? up : ""}#reading">了解人乎</a></p>
    <p class="fine">${esc(TEXT.footer)}见<a href="${up}privacy/#appeals">${esc(TEXT.privacyLabel)}</a>。</p>
  </div>
</footer>
${scripts}
</body>
</html>
`;
}

function chromeStoreButton() {
  return ext(CHROME_STORE, `从 Chrome 商店安装 ${arrow}`, "btn primary");
}

// The header's height, for the scroll padding of #anchors (site.css). Inline on most pages, so it runs before the
// first paint; from assets/header.js, the same file, on the pages whose CSP refuses inline script.
const HEADER_SCRIPT = `<script>${readFileSync(join(ROOT, "site", "header.js"), "utf8").trim()}</script>`;

const progressScript = (base = "") => `<script src="${base}assets/progress.js?v=${JS_V}" defer></script>`;
const installScript = (base = "") => `<script src="${base}assets/install.js?v=${INSTALL_V}" defer></script>`;

// On a phone, above the way to install: 人乎 runs on a computer, so the reader can take this page's address there.
// Hidden everywhere else (site.css), so it takes no room on a computer. The button appears with its script.
const phoneHint = () => `<p class="phone-hint"><span>人乎运行在电脑上的 Chrome、Edge 或 Firefox 里</span><button type="button" data-copy-link hidden>复制链接</button><input class="copy-link" readonly aria-label="这个页面的链接" hidden><span class="copy-status" role="status"></span></p>`;

// Draw both covers at build time. Opening the page never contacts the linked platforms.
function landscapeCover(night) {
  const sky = night
    ? '<circle cx="202" cy="61" r="21" stroke="currentColor" stroke-width="1.4" fill="none"/><path fill="currentColor" d="M202 40a21 21 0 1 1 0 42a28 28 0 0 0 0-42Z"/>'
    : '<circle cx="384" cy="53" r="23" fill="currentColor"/>';
  const lines = Array.from({ length: 38 }, (_, i) => {
    const t = i / 37;
    const y = delta => Math.round(10 * (204 + (delta - 96) * t)) / 10;
    return night
      ? `M-6 ${y(-4)} C82 ${y(-32)} 163 ${y(101)} 275 ${y(-6)} S383 ${y(57)} 469 ${y(-34)} S568 ${y(-67)} 657 ${y(-21)}`
      : `M-6 ${y(8)} C78 ${y(-40)} 98 ${y(-88)} 206 ${y(-36)} S346 ${y(65)} 489 ${y(-15)} Q570 ${y(-60)} 654 ${y(-50)}`;
  });
  return `<svg viewBox="0 0 644 177" aria-hidden="true">${sky}<path fill="none" stroke="currentColor" opacity=".76" d="${lines.join(" ")}"/></svg>`;
}

function researchLink(url, title, source, icon) {
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">
      <svg class="mark" aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="${icon}"/></svg>
      <span><strong>${esc(title)}<svg class="out" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.6"><path d="M2 14 14 2M3.6 2H14v10.4"/></svg></strong>
      <small>${esc(source)}</small></span>
    </a>`;
}

// Public GitHub portraits, served locally. Keep project credits separate from article bylines.
const contributors = ["LC1332.png", "saltyfishtree.png", "Sibozhu.jpg", "SirlyDreamer.jpg"]
  .map(file => ({ file, name: file.split(".")[0] }))
  .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));

function projectCredits() {
  const links = contributors.map(({ name, file }) => `
      <li><a href="https://github.com/${name}" target="_blank" rel="noopener noreferrer" aria-label="@${name} 的 GitHub 主页">
        <img src="assets/contributors/${file}?v=${stamp("contributors/" + file)}" width="44" height="44" loading="lazy" decoding="async" alt="">
        <span class="handle"><span>@</span>${name}<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 14 14 2M3.6 2H14v10.4"/></svg></span>
      </a></li>`);
  return `<div class="contributors">
    ${readFileSync(join(ROOT, "site", "contributors.svg"), "utf8").trim()}
    <div class="contributors-heading">
      <h3 id="contributors-title">人乎项目核心贡献者</h3>
      <small id="contributors-order">按 GitHub 用户名的字母顺序排列</small>
    </div>
    <ol role="list" aria-labelledby="contributors-title" aria-describedby="contributors-order">${links.join("")}
    </ol>
  </div>`;
}

function aboutSection() {
  const items = about.map(({ topic, title, author, source, url, published }, i) => `
    <li><a class="work" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
      <div class="jacket">${landscapeCover(i % 2 === 1)}<span>${esc(topic)}</span>
        <svg class="jump" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19 19 5M6 5h13v13"/></svg>
      </div>
      <div class="credit">${esc(author)}　·　${esc(source)}　·　<time datetime="${published}">${publicationDate(published)}</time></div>
      <h3>${esc(title)}</h3>
    </a></li>`);
  return `<section class="wrap progress-section" id="reading" aria-labelledby="reading-title">
  <h2 id="reading-title">了解人乎</h2>
  ${projectCredits()}
  <ul>${items.join("")}
  </ul>
  <div class="research-index" role="group" aria-label="研究资料">
    ${researchLink(research.repo, "模型研究与引用", "GitHub · LC1332",
      "M24 14Q15 7 3 9V36Q15 34 24 40Q33 34 45 36V9Q33 7 24 14V40 M7 15Q13 14 20 18 M7 20Q13 19 20 23 M7 25Q13 24 20 28 M28 18Q34 14 41 15 M28 23Q34 19 41 20 M28 28Q34 24 41 25")}
    ${researchLink(research.weights, "插件模型权重", "ModelScope · " + research.version,
      "M24 4 45 15 24 26 3 15Z M3 23 24 34 45 23 M3 31 24 42 45 31 M10 11.5 31 22.5 M17 7.5 38 18.5 M10 18.5 31 7.5 M17 22.5 38 11.5")}
    ${researchLink(research.dataset, "公开数据集", "Hugging Face",
      "M6 12 24 4 42 12 24 20Z M6 12V35L24 44 42 35V12 M24 20V44 M12 15V38 M18 17V41 M24 28L42 20 M24 36L42 28 M15 8 33 16")}
  </div>
</section>`;
}

function progressRow({ type, status, track = "platform", title, detail, link }) {
  return `<li class="progress-row" data-track="${track}">
    <span class="progress-status" data-status="${type}">${status}</span>
    <div><h3>${esc(title)}</h3><p>${esc(detail)}</p></div>
    <div class="progress-link">${link}</div>
  </li>`;
}

function progressBoard(full = false) {
  const updates = roadmap.updates.map((update) => {
    const link = updateLink(update, GH);
    return progressRow({
      type: update.kind,
      status: update.kind === "release" ? "已发布" : "已提 PR",
      ...update.zh,
      link: ext(link.href, esc(link.label) + " ↗"),
    });
  });
  const tasks = full ? roadmap.tasks.map((task) => progressRow({
    type: "task", status: "待认领", title: task.name, detail: task.scope,
    link: ext(`${GH}/issues/${task.issue}`, `Issue #${task.issue} ↗`),
  })) : [progressRow({
    type: "task", status: "待认领", title: roadmap.tasks.map((task) => task.name).join("、"),
    detail: "从公开单篇开始，欢迎认领或提供页面样本。",
    link: '<a href="roadmap/#recent-tasks">查看任务 →</a>',
  })];
  const languages = progressRow({
    type: "study", track: "language", status: "待评测", title: "英文误报评测",
    detail: "英文检测暂时关闭，欢迎提供有公开出处的样本。",
    link: `<a href="${full ? "" : "roadmap/"}#languages">语种计划 →</a>`,
  });
  return `<div class="progress-board" data-progress-board>
    <div class="progress-board-head">
      <span>平台与语种</span>
      <div role="group" aria-label="筛选进展" data-filters hidden>
        <button type="button" data-filter="all" aria-pressed="true">全部</button>
        <button type="button" data-filter="platform" aria-pressed="false">平台</button>
        <button type="button" data-filter="language" aria-pressed="false">语种</button>
      </div>
    </div>
    <ul class="progress-rows">${[...updates, ...tasks, languages].join("\n")}</ul>
  </div>`;
}

// Keep the three values together, including when the snapshot predates signal totals.
function homeTotals() {
  if (!pulseUrl) return "";
  const letters = snapshot ? chars(snapshot.chars) : "—";
  const count = snapshot ? snapshot.detections.toLocaleString("zh-CN") : "—";
  const signals = snapshot?.signalSum !== undefined;
  const mean = signals ? (snapshot.signalSum / snapshot.detections).toFixed(1) : "";
  return `<div class="usage" role="group" aria-label="累计使用数据" data-pulse="${pulseUrl}"${snapshot ? ` data-snapshot="${esc(JSON.stringify(snapshot))}"` : ""}>
      <div class="dateline"><span title="人乎用户已同步的检测，按检测次数统计">用户实测</span><span data-status>${snapshot ? "更新中" : "读取中"}</span></div>
      <div class="figures">
        <div class="tally-item volume"><b data-count style="--digits:${count.length}">${count}</b><span>累计检测次数</span></div>
        <div class="tally-item letters"><b data-chars style="--digits:${letters.length}">${letters}</b><span>累计检测字数</span></div>
        <div class="tally-item mean-reading"><b><span data-mean>${mean || "—"}</span><small${signals ? "" : " hidden"}>%</small></b><span>AI 信号均值</span></div>
      </div>
    </div>`;
}

function home() {
  return page({
    path: "", title: "ZhiHuman · 检测中文里的 AI 写作痕迹",
    description: "人乎是一款在电脑上检测中文 AI 写作痕迹的工具。安装浏览器扩展，在知乎、B 站和豆瓣查看结果。",
    scripts: feedScript() + progressScript() + installScript() + `<script src="assets/valley.js?v=${stamp("valley.js")}" defer></script>` +
      `<script src="assets/examples.js?v=${exampleCodeV}" defer></script>`,
    body: `
<section class="landscape" aria-labelledby="hero-title">
  <canvas class="valley" aria-hidden="true"></canvas>
  <div class="summit">
    <div class="identity">
      <h1 id="hero-title"><span>人乎</span> <span lang="en">ZhiHuman</span></h1>
      <div class="go" id="stores" data-edge="${esc(EDGE_STORE || "install/edge/")}" data-chrome="${CHROME_STORE}" data-firefox="${FIREFOX_STORE}">
        <a class="btn primary" href="install/">查看安装方式 →</a>
      </div>
      <p id="compat"></p>
      <dialog id="choose" aria-labelledby="choose-label">
        <div class="sheet-head"><span id="choose-label">其他版本</span><button type="button" class="x" aria-label="关闭">×</button></div>
        <div id="choices"></div><div class="feedback" role="status"></div>
      </dialog>
    </div>
    ${homeTotals()}
  </div>
</section>
<div id="snack" role="status"></div>
<template id="academic-info"><p class="explain">${ACADEMIC.guide}</p></template>
<section class="scene" id="install">
  <div class="wrap stage">
    <div id="install-copy">
      <h2>这么多条，先读哪一条？</h2>
      <p class="desc">先看 AI 写作信号占比，再决定点开哪条。<br>检测中文，正文留在本机。首次从魔搭下载约 653 MB。</p>
      <div class="home-actions"><a class="btn primary" href="install/chrome/">Chrome 安装指南 ${arrow}</a><a href="#other-installs" class="btn">其他版本 ↓</a></div>
      <p class="home-note"><a href="install/chrome/#manual-install">商店打不开？用 ZIP 安装</a>　${ext(`${GH}/releases/latest`, "GitHub 最新版 ↗", "channel-version")}</p>
      <details class="setup">
        <summary>安装后，怎么开启自动标记？</summary>
        <div>模型就绪后，打开知乎推荐页或豆瓣影评。满 200 字开始检测，悬停三个圆点可看进度。Chrome 和 Edge 可在引导页点「一键授权」开启知乎专栏和 B 站标记。<a href="install/chrome/#auto-mark">设置指南 →</a></div>
      </details>
      <p class="academic-note">${CAP}<span>${ACADEMIC.short}<a href="install/chrome/#academic">为什么 →</a></span></p>
    </div>
    <section id="platforms" aria-label="平台交互示例">
      <div id="example-controls" hidden>
        <div id="toolbar">
          <div class="platform-choices" role="group" aria-label="切换平台">
            <button data-site="z">知乎<small>推荐</small></button>
            <button data-site="b">B 站<small>视频字幕</small></button>
            <button data-site="d">豆瓣<small>影评</small></button>
          </div>
          <button role="switch" aria-checked="true" class="mode-toggle"><i aria-hidden="true"></i>显示人乎标记</button>
        </div>
        <div id="scene-list"></div>
        <div class="footline"><span id="caption"></span><span class="sample-notice">模拟页面 · 模型 ${esc(readingSamples.model)} 预先检测</span></div>
        <span class="sr" id="announce" role="status"></span>
      </div>
      <noscript><a href="install/chrome/#zhihu">知乎指南</a> · <a href="install/chrome/#bilibili">B 站指南</a> · <a href="install/chrome/#douban">豆瓣指南</a></noscript>
    </section>
  </div>
</section>
<section class="wrap home-hero" id="start" aria-label="其他安装方式">
  <nav id="other-installs" class="channel-strip" aria-label="其他安装方式">
    <a href="install/edge/"><strong>Microsoft Edge ${arrow}</strong><span>${EDGE_STORE ? "商店或 ZIP 安装" : "下载 ZIP 安装"}</span></a>
    <a href="install/firefox/"><strong>Firefox ${arrow}</strong><span>从 Firefox 附加组件商店安装</span></a>
    <a href="install/tampermonkey/" data-channel="tampermonkey"><strong>油猴 ${arrow}</strong><span>在知乎逐条标记</span></a>
    <a href="install/dsh/" data-channel="dsh"><strong>DSH Web ${arrow}</strong><span>在面板检测粘贴文字</span></a>
    <a href="install/macos/" data-channel="macos"><strong>macOS 桌面版 ${arrow}</strong><span>检测选区和屏幕文字</span></a>
  </nav>
</section>

<section class="wrap progress-section split" id="read">
  <div>
    <h2>怎么读检测结果</h2>
    <p>「67% AI」表示已检测的文字中，约 67% 来自带有 AI 写作信号的句子。它不代表作者有 67% 的概率使用了 AI。</p>
    <p>带「…」的是初步结果。「仅开头」表示后续检测中断。</p>
    <p>B 站的分数只看中文字幕。「B 站标注 · 含 AI」来自平台，悬停可看字幕分数。</p>
  </div>
  <div>
    <h2>内容被误报了？</h2>
    <p>任何人都可以把帖子<a href="review/new/">放上申诉公示</a>，请读者投票：像人写，还是像 AI。人乎不做评价。</p>
    <a href="allowlist/">查看申诉公示</a>
  </div>
</section>

<section class="wrap progress-section" id="progress">
  <div class="progress-heading">
    <h2>开发进展</h2>
    <a href="roadmap/">完整路线图 →</a>
  </div>
  <div class="latest-update">
    <a href="changelog/">${esc(roadmap.updates[0].zh.title)} <small>${esc(updateLink(roadmap.updates[0], GH).label)} ↗</small></a>
    <p>${esc(roadmap.updates[0].zh.detail)}</p>
  </div>
  <p><strong>参与开发</strong>选一个平台，在 GitHub 留言认领。英文检测因误报偏高暂时关闭，欢迎提供公开样本。</p>
  <div class="tickets">${[...roadmap.tasks, { name: "英文评测", issue: roadmap.englishIssue }].map(({name, issue}) =>
    `<a href="${GH}/issues/${issue}">${esc(name)} <small>#${issue} ↗</small></a>`).join("")}</div>
</section>
${aboutSection()}
<dialog id="reader" aria-labelledby="reader-title">
  <div class="reader-head"><span id="reader-title"></span><button aria-label="关闭" autofocus>×</button></div>
  <div id="reader-body"></div>
</dialog>`,
  });
}

function roadmapPage() {
  return page({
    path: "roadmap/", title: "适配路线图 · 人乎（ZhiHuman）",
    description: "查看人乎的平台与语种适配进展，提供页面样本或认领任务。",
    scripts: progressScript("../"),
    body: `
<section class="wrap page-head roadmap-head">
  <h1>适配路线图</h1>
  <p class="lead">查看平台与语种进展。欢迎提供公开样本、认领任务或提交 PR。</p>
  <nav class="roadmap-links" aria-label="路线图目录">
    <a href="#recent-tasks">近期可认领</a>
    <a href="#candidates">候选平台</a>
    <a href="#languages">语种计划</a>
    <a href="../#platforms">已适配平台</a>
  </nav>
</section>
<section class="wrap progress-section roadmap-board">
  <div class="progress-heading"><h2>公开进度</h2></div>
  ${progressBoard(true)}
</section>
<section class="wrap progress-section" id="recent-tasks">
  <div class="progress-heading"><h2>近期可认领</h2></div>
  <div class="platform-grid">${roadmap.tasks.map((task) => `
    <article class="platform-card platform-copy">
      <h3>${esc(task.name)}</h3>
      <p>${esc(task.scope)}</p>
      ${ext(`${GH}/issues/${task.issue}`, `查看任务 #${task.issue} ↗`)}
    </article>`).join("")}
  </div>
</section>
<section class="wrap progress-section" id="candidates">
  <div class="progress-heading">
    <h2>候选平台</h2>
    ${ext(recommendLink(GH), "推荐或认领候选平台 ↗")}
  </div>
  <dl class="candidate-list">${roadmap.candidates.map(({ name, scope, issue }) => {
    const link = issue ? " " + ext(`${GH}/issues/${issue}`, `Issue #${issue} ↗`) : "";
    return `
    <div><dt>${esc(name)}</dt><dd>${esc(scope)}${link}</dd></div>`;
  }).join("")}
  </dl>
</section>
<section class="wrap progress-section" id="languages">
  <div class="progress-heading"><h2>语种计划</h2></div>
  <p>当前提供中文检测。英文检测暂时关闭，欢迎提供有公开来源的英文文章，帮助评估误报。也可以提交其他语种的公开样本，标明语种和文体。</p>
  <nav class="roadmap-links" aria-label="提供语种样本">
    ${ext(`${GH}/issues/${roadmap.englishIssue}`, "提供英文评测样本 ↗")}
    ${ext(sampleLink(GH), "提供其他语种样本 ↗")}
  </nav>
</section>`,
  });
}

function copyBox(id, text, label) {
  return `<div class="copy-box">
    <pre id="${id}"><code>${esc(text)}</code></pre>
    <div class="copy-actions"><button class="btn" type="button" data-copy="${id}" hidden>${label}</button><span class="copy-status" role="status"></span></div>
  </div>`;
}

// The ways to install, in the order of the overview page: who each one suits, in one sentence.
const CHANNELS = [
  { channel: "chrome", name: "Chrome 扩展", suits: "从商店安装并自动更新，在知乎、B 站和豆瓣边读边看分数。", recommended: true },
  { channel: "edge", name: "Microsoft Edge", suits: EDGE_STORE ? "从 Microsoft Edge Add-ons 安装并自动更新，也可手动安装 ZIP。" : "下载并解压 ZIP，在 Edge 扩展页加载。手动安装后需自行更新。" },
  { channel: "firefox", name: "Firefox 版", suits: "桌面 Firefox 140 及以上可从商店安装。在知乎和豆瓣自动标记，在 B 站视频页用侧栏检测字幕。" },
  { channel: "tampermonkey", name: "油猴脚本", suits: "适合已经装了 Tampermonkey、只想在知乎逐条标记回答的人。" },
  { channel: "dsh", name: "DSH Web 插件", suits: "在 DeepSeek Harness Web 的面板里粘贴中文检测。" },
  { channel: "macos", name: "macOS 桌面版", suits: "可检查微信、备忘录、PDF 阅读器和屏幕上不能复制的文字。" },
];

function installIndex() {
  return page({
    path: "install/", title: "安装 · 人乎（ZhiHuman）",
    description: "在 Chrome、Microsoft Edge 和 Firefox 安装人乎，也可选择油猴脚本、DSH Web 插件或 macOS 桌面版。",
    body: `
<section class="wrap page-head">
  <h1>安装人乎</h1>
  <p class="lead">人乎运行在电脑上。按你用的浏览器或要检测的地方选一种，每种都有一步一步的安装指南。</p>
</section>
<section class="wrap">
  <ul class="install-cards">${CHANNELS.map(({ channel, name, suits, recommended }) => `
    <li class="path${recommended ? " primary" : ""}">${recommended ? '<span class="tag">推荐</span>' : ""}
      <h2 class="card-title">${name}</h2>
      <p>${suits}</p>
      <a href="${channel}/">${name} 安装指南 ${arrow}</a>
    </li>`).join("")}
  </ul>
</section>`,
  });
}

function installGuide({ channel, title, intro, actions = "", body, copy = false, hint = false, shortcuts = [] }) {
  return page({
    path: `install/${channel}/`, title: `${title} · 人乎（ZhiHuman）`,
    description: intro,
    body: `
<section class="wrap page-head guide-head">
  <a class="guide-back" href="../">← 所有安装方式</a>
  <h1>${title}</h1>
  <p class="lead">${intro}</p>
  ${hint ? phoneHint() : ""}
  ${actions ? `<div class="install-actions">${actions}</div>` : ""}
  ${shortcuts.length ? `<nav class="guide-shortcuts" aria-label="本页导航">${shortcuts.map(([id, label]) =>
    `<a href="#${esc(id)}">${esc(label)}</a>`).join("")}</nav>` : ""}
</section>
<section class="wrap prose guide-body">
${body}
</section>
<section class="wrap next-steps" aria-labelledby="next-steps">
  <h2 id="next-steps">下一步</h2>
  <nav class="channel-strip" aria-label="下一步">
    <a href="../../#read"><strong>怎么读检测结果 ${arrow}</strong><span>百分比、初步结果和「仅开头」各是什么意思</span></a>
    <a href="../../allowlist/"><strong>被误报了 ${arrow}</strong><span>到申诉公示请读者投票</span></a>
    ${ext(`${GH}/issues`, "<strong>反馈问题 ↗</strong><span>到 GitHub 提一个 Issue</span>")}
  </nav>
</section>`,
    scripts: copy || hint ? installScript("../../") : "",
  });
}

const firstDownload = `<li>首次安装后打开引导页，通常会自动从魔搭下载模型，约 653 MB。</li>
    <li>点工具栏的<strong>人乎</strong>，在侧边栏查看进度、暂停或续传。关闭引导页和侧边栏后仍会下载。退出浏览器后，重新打开侧边栏点<strong>继续下载</strong>。</li>
    <li>浏览器报告省流模式、蜂窝网络或离线时，请联网后在侧边栏点<strong>下载模型</strong>。部分手机热点无法识别，使用热点时请留意流量。</li>`;

const firstAccess = `<li>在引导页点<strong>一键授权</strong>，确认浏览器提示，即可开启知乎专栏和 B 站主站、个人空间、搜索页的标记。点<strong>稍后再说</strong>仍可使用知乎主站和豆瓣，之后可在侧边栏的<strong>自动标记</strong>中设置。</li>
    <li>升级后如果人乎图标出现<strong>缺</strong>，点图标打开侧边栏，再点<strong>补齐授权</strong>。已打开的 B 站页面无需刷新。读取中文字幕需要登录 B 站。</li>`;

function chromeGuide() {
  return installGuide({
    channel: "chrome", title: "安装 Chrome 扩展",
    shortcuts: [["first-use", "首次使用"], ["auto-mark", "自动标记"], ["zhihu", "知乎"], ["bilibili", "B 站"], ["douban", "豆瓣"], ["pdf", "PDF"], ["update", "更新"]],
    intro: "需要 Chrome 121 或更新版本。当前检测中文，首次需从魔搭下载约 653 MB 的模型。",
    hint: true,
    actions: `${chromeStoreButton()}<a href="#manual-install">商店打不开？用 ZIP 安装</a>`,
    body: `
  <h2 id="store">从 Chrome 商店安装</h2>
  <ol>
    <li>打开上方的商店页面，点<strong>添加至 Chrome</strong>。</li>
    <li>在确认对话框里点<strong>添加扩展程序</strong>，接着<a href="#first-use">准备模型</a>。</li>
  </ol>

  <h2 id="manual-install">用 ZIP 手动安装</h2>
  <p>如果无法打开 Chrome 商店，可以从 GitHub 下载正式版。手动安装需要自己<a href="#update">更新扩展</a>。</p>
  <ol>
    <li><a href="${esc(ZIP)}">下载 Chrome 正式版 ZIP</a> 并解压，保留解压出的 <code>dist/</code> 文件夹。</li>
    <li>在地址栏打开 <code>chrome://extensions</code>，开启<strong>开发者模式</strong>。</li>
    <li>点<strong>加载已解压的扩展程序</strong>，选择包含 <code>manifest.json</code> 的 <code>dist/</code>。若已安装商店版，请先停用，避免重复标记。</li>
  </ol>

  <h2 id="first-use">首次使用</h2>
  <ol>
    ${firstDownload}
    ${firstAccess}
    <li>下载时可以<a href="../../#install">试读官网示例</a>。模型就绪后打开<a href="https://www.zhihu.com/" target="_blank" rel="noopener noreferrer">知乎推荐页</a>，在满 200 字的回答旁看标记。也可以打开文章，点<strong>检测当前页面</strong>，或把文字粘贴到侧边栏。</li>
  </ol>

  <p>正式版默认分享使用统计，包含分日及分平台汇总。自 1.7.0 起还包含浏览器类别。新版还会按插件和模型版本汇总检测次数，记录首次活跃或活跃日间隔。可在侧边栏关闭。帖子分享默认关闭，新版单独开启后不随使用统计关闭。<a href="../../privacy/#stats">查看分享范围</a></p>
  <p><strong>英文检测暂时关闭。</strong>当前模型在英文上误报偏高，主要不是中文的文字目前不检测，改进后会重新开放。英文的讨论页和论文会提示这一点，中文的照常检测。</p>
  <p class="notice academic" id="academic">${CAP}<span>${ACADEMIC.guide}</span></p>
  <h2 id="openreview">讨论页</h2>
  <p>在 OpenReview 的论文页点<strong>检测当前页面</strong>，投稿正文、每份 review、每条回复会分开检测并各自汇总。不足 200 字的发言不检测。</p>

  <h2 id="pdf">PDF 和论文</h2>
  <p>在 Chrome 里打开 PDF（比如 arXiv 论文），点工具栏的人乎图标，再点<strong>检测当前页面</strong>。侧边栏读取整个 PDF（最多前 80 页），略过页眉页脚、公式、表格和参考文献后检测，结果只显示在侧边栏。网页里嵌入的 PDF 预览也能检测。电脑上的 PDF 可以点<strong>打开 PDF</strong>或拖进侧边栏。arXiv 的 HTML 全文按网页检测，可以在网页里高亮。</p>

  <h2 id="auto-mark">管理自动标记</h2>
  <p>点侧边栏底部的<strong>自动标记</strong>，分别管理知乎、B 站（开关名为<strong>哔哩哔哩</strong>）和豆瓣。后台检测也可以在这里关闭。</p>
  <p>自动标记中，「…」表示等待或处理中，悬停可查看具体阶段。「67% AI…」表示初步分数，还会更新。「仅开头 67% AI」表示后续检测中断，分数只覆盖已检测的开头。</p>
  <h2 id="bilibili">在 B 站浏览</h2>
  <p>「字幕 32% AI」表示检测到的字幕中，带有 AI 写作信号的句段约占 32% 的字数。视频标注含 AI 时，优先显示红色「B 站标注 · 含 AI」。悬停可看字幕实测分。播放页标记在播放量和发布时间旁，悬停可申诉。</p>
  <p>登录 B 站。如果跳过了引导页的授权，请在<strong>自动标记</strong>里开启<strong>哔哩哔哩</strong>并授权访问主站、个人空间和搜索页。扩展按顺序读取可见视频的中文字幕，所有标签页共用请求限速。</p>
  <h2 id="zhihu">在知乎浏览</h2>
  <p>如果还未授权知乎专栏，可在<strong>自动标记</strong>中重新打开知乎开关，或到专栏文章页点<strong>检测当前页面</strong>。确认授权后，专栏标题旁也会显示标记。长文分块检测时先显示预览，随后自动更新为本次检测范围内的分数。</p>
  <p>模型准备好后，推荐页、搜索结果和问题页会逐条标记新显示的内容，不用开着侧边栏。模型在后台运行，十分钟没有检测就释放占用的内存。只想在侧边栏打开时检测，可以在侧边栏关闭<strong>关闭侧边栏后继续检测</strong>。</p>
  <p>在推荐流，分数跟着标题走。打开问题页，分数在每条回答的作者栏下方。</p>
  <details><summary>查看问题页和高亮示例</summary>
    <img src="../../assets/zhihu-answer.webp" loading="lazy" width="700" style="width:100%;height:auto" alt="知乎问题页示例，关注按钮下方有分数，正文中标出有信号的句子">
    <p class="fine">模拟页面，分数来自同一段示例文字。展开后可点分数切换高亮。</p>
  </details>
  <p>在侧栏开启<strong>在网页中高亮</strong>后，点<strong>阅读全文</strong>展开一条已检测的回答，有 AI 信号的句子会自动高亮。回答已展开时，点检测标记即可高亮，再点一次取消。长回答的标记只看开头约 2400 字，点击后会多检测一段。</p>
  <p>「67% AI…」为初步结果，「仅开头」表示后续检测中断。少于 200 字会显示「字数不足」。还没下载模型时，标记显示「下载模型」，点它会打开侧边栏。</p>

  <h2 id="douban">在豆瓣浏览作品与社区</h2>
  <p>作品页、短评页和长评列表会优先检测屏幕里的评论。打开单篇影评、书评、乐评、游戏评测、攻略或剧评后，标题旁会显示检测标记。超过 6000 字符的长评先显示初步分数，全文完成后自动更新。</p>
  <p>还可以查看读书笔记、日记、广播、首页动态、活动详情和豆列长文。小组列表按需读取公开主帖，详情页仅在能确认访客可读时分别检测主帖与长回复。小组单帖明确要求登录时会跳过该帖。遇到限流时，悬停「暂缓读取」查看预计恢复时间。搜索页会标记可识别的长文和摘要，跳过普通作品条目。「摘要」表示只检测了页面显示的片段。通过侧边栏的<strong>自动标记 → 豆瓣</strong>可以关闭这项功能。</p>

  <h2 id="update">更新扩展</h2>
  <p>商店版由 Chrome 自动检查更新，并在扩展空闲时安装。已装好旧模型的用户会自动在后台更新模型。从人乎 0.8 升级到 0.9 约需下载 618 MB，进度、暂停和续传都在侧边栏。离线、检测到省流模式或蜂窝网络时，请稍后手动更新。</p>
  <p>手动安装版更新时，把新版 <code>dist/</code> 放到原安装目录，在 <code>chrome://extensions</code> 重新加载扩展，再刷新已打开的页面。</p>`,
  });
}

function edgeGuide() {
  const zip = `<a class="btn${EDGE_STORE ? "" : " primary"}" href="${esc(EDGE_ZIP)}">下载 Edge ZIP ${arrow}</a>`;
  return installGuide({
    channel: "edge", title: "安装 Microsoft Edge 扩展",
    intro: "使用电脑上的 Microsoft Edge 检测中文。首次使用需从魔搭下载约 653 MB 的模型。",
    hint: true,
    actions: EDGE_STORE ? ext(EDGE_STORE, `从 Microsoft Edge Add-ons 安装 ${arrow}`, "btn primary") + zip : zip,
    body: `
  <p>${EDGE_STORE ? "从商店安装后，Edge 会自动更新扩展。也可以选择下方的手动安装方式。" : "Microsoft Edge Add-ons 暂未上架。现在可用 GitHub 正式版 ZIP 手动安装。"}</p>
  <h2 id="manual-install">用 ZIP 手动安装</h2>
  <ol>
    <li>解压 <code>zhihuman-edge.zip</code>，将文件夹放在可以长期保留的位置。</li>
    <li>在地址栏打开 <code>edge://extensions</code>，开启<strong>开发人员模式</strong>。</li>
    <li>点<strong>加载解压缩的扩展</strong>，选择直接包含 <code>manifest.json</code> 的文件夹。刷新已打开的网页。</li>
  </ol>
  <h2 id="first-use">首次使用</h2>
  <ol>
    ${firstDownload}
    ${firstAccess}
    <li>模型就绪后打开知乎或豆瓣，在满 200 字的内容旁查看分数。</li>
  </ol>
  <p>使用统计默认开启，包含分日及分平台汇总。自 1.7.0 起还包含浏览器类别。新版还会按插件和模型版本汇总检测次数，记录首次活跃或活跃日间隔。可在侧边栏关闭。帖子分享默认关闭，新版单独开启后不随使用统计关闭。<a href="../../privacy/edge/">查看 Edge 版隐私政策</a></p>
  <h2 id="update">更新与切换版本</h2>
  <p>手动版需要自行更新。用新版 ZIP 解压出的文件替换原文件夹内容，回到 <code>edge://extensions</code> 点击人乎卡片上的重新加载按钮，再刷新网页。已装好的旧模型会在后台更新。0.8 升到 0.9 约需 618 MB，可在侧边栏查看进度或手动续传。</p>
  <p>如果改用商店版，请先停用手动版，避免重复标记。两份扩展的设置、足迹和模型可能不互通。</p>`,
  });
}

function firefoxGuide() {
  return installGuide({
    channel: "firefox", title: "安装 Firefox 版",
    intro: "适用于桌面 Firefox 140 及以上版本。商店版由 Firefox 自动更新，重启后无需重新载入。",
    hint: true,
    actions: ext(FIREFOX_STORE, `从 Firefox 附加组件商店安装 ${arrow}`, "btn primary") + '<a href="#manual-install">临时载入 ZIP</a>',
    body: `
  <h2 id="store">从商店安装</h2>
  <p>在商店里点<strong>添加到 Firefox</strong>，确认权限后完成安装。如果之前临时载入过 ZIP，先重启 Firefox，再安装商店版。切换后请在侧栏确认模型状态和设置。</p>
  <p>使用统计须经 Firefox 允许，帖子分享默认关闭。<a href="../../privacy/#firefox">查看 Firefox 隐私说明</a></p>

  <h2 id="first-use">首次使用</h2>
  <ol>
    ${firstDownload}
    <li>准备好后，点工具栏图标可以检测当前页面、选区或粘贴文字。</li>
    <li>在知乎和豆瓣，支持的回答和长评旁会自动出现检测标记。在侧栏开启<strong>在网页中高亮</strong>后，展开一条回答或点它的标记即可高亮其中有 AI 信号的句子。</li>
  </ol>

  <h2>与 Chrome 版的差别</h2>
  <ul>
    <li>使用单线程 CPU 检测，长文可能需要多等一会儿。</li>
    <li>在 B 站登录并打开视频页，用侧栏检测可用的中文字幕。此版本不在视频封面自动打分。</li>
    <li>点知乎上的「下载模型」或「未检测」标记不能直接打开侧边栏，需要点工具栏里的人乎图标。</li>
  </ul>

  <h2 id="manual-install">临时载入 ZIP</h2>
  <p>Firefox 128 及以上版本可用此方式临时试用。临时包不发送使用统计或帖子信息。</p>
  <ol>
    <li>${ext(FIREFOX_ZIP, "下载 Firefox 临时安装包")}，不用解压。</li>
    <li>在地址栏打开 <code>about:debugging#/runtime/this-firefox</code>，点<strong>临时载入附加组件</strong>，选择下载的 ZIP。</li>
  </ol>
  <p>临时包在重启 Firefox 后会被移除，需重复第 2 步。更新临时包时，请重新下载并载入新版 ZIP。</p>`,
  });
}

function tampermonkeyGuide() {
  return installGuide({
    channel: "tampermonkey", title: "安装油猴脚本",
    intro: "需要 Tampermonkey。脚本用来在知乎浏览时逐条标记回答。",
    actions: `<a class="btn" href="../../${SCRIPT_FILE}" download>下载脚本文件 ${arrow}</a>`,
    copy: true,
    body: `
  <h2>导入脚本</h2>
  <ol>
    <li>在 Chrome 的油猴扩展详情中开启用户脚本权限。不同版本的步骤见 ${ext("https://www.tampermonkey.net/faq.php?locale=zh_CN&q=Q209", "油猴权限说明")}。</li>
    <li>在油猴的<strong>管理面板 → 实用工具 → 从 URL 导入</strong>粘贴下方地址并确认安装。</li>
  </ol>
  ${copyBox("script-url", SCRIPT_URL, "复制脚本地址")}
  <p>也可以下载脚本文件，在同一页通过<strong>从文件导入</strong>安装。</p>

  <h2>首次使用</h2>
  <ol>
    <li>打开知乎，或刷新已打开的知乎页面。</li>
    <li>点网页右下角的<strong>人乎</strong>，再点<strong>准备模型</strong>。首次下载约 653 MB。</li>
    <li>模型就绪后继续浏览，回答会按条标记。展开折叠卡片可检测更多正文。</li>
  </ol>
  <p>少于 200 字的内容会显示「字数不足」。后续由油猴按其更新设置从同一个脚本地址检查版本。</p>`,
  });
}

function dshGuide() {
  const installCommands = `dsh plugin --profile zhihuman-web add ${DSH_URL}
dsh --profile zhihuman-web`;
  return installGuide({
    channel: "dsh", title: "安装 DSH Web 插件",
    intro: `需要 DeepSeek Harness Web，已验证 ${esc(dshVersion)}。`,
    actions: `<a class="btn" href="../../${DSH_FILE}" download>下载 DSH 安装包 ${arrow}</a>`,
    copy: true,
    body: `
  <h2>添加到 Web 配置</h2>
  <p>已有 Web 配置时，把命令里的 <code>zhihuman-web</code> 换成它的名称，运行下面两条命令。</p>
  ${copyBox("dsh-install", installCommands, "复制安装命令")}
  <p>想使用独立的 Web 配置时，先用一个新的配置名运行下面这条命令，再执行上面的安装和启动命令。</p>
  ${copyBox("dsh-profile", "dsh --profile zhihuman-web --from-default-profile web --dump-config", "复制创建命令")}
  <p>如果已下载安装包，可在添加插件的命令里把 URL 换成本地的 <code>./zhihuman-dsh.tgz</code>。</p>

  <h2>首次使用</h2>
  <ol>
    <li>打开启动命令给出的 Web 地址，在左侧选<strong>人乎 · ZhiHuman</strong>。</li>
    <li>点<strong>准备模型</strong>，首次下载约 653 MB。</li>
    <li>粘贴至少 200 字，点<strong>检测文字</strong>。面板会标出检测到 AI 写作信号的句子。</li>
  </ol>
  <p>检测在浏览器内完成。粘贴的文字和结果留在推理面板。</p>`,
  });
}

const kbd = (keys) => [...keys].map((k) => `<kbd>${k}</kbd>`).join("");

function macosGuide() {
  const keyD = kbd("⌃⌥⌘D"), keyS = kbd("⌃⌥⌘S");
  return installGuide({
    channel: "macos", title: "安装 macOS 桌面版",
    shortcuts: [["first-open", "首次打开"], ["damaged", "提示已损坏"], ["first-run", "设置模型和权限"], ["use", "日常使用"], ["update", "更新"], ["uninstall", "卸载"]],
    intro: "菜单栏里的小组件，在任何应用里检测文字。Apple 芯片和 Intel 的 Mac 都可以用。安装后要在系统设置里放行一次，再按需要打开两项权限，下面一步一步说明。",
    actions: `<a class="btn primary" href="${esc(desktopDmg("arm64"))}">下载 Apple 芯片版 v${esc(desktopVersion)} ${arrow}</a><a class="btn" href="${esc(desktopDmg("x64"))}">下载 Intel 版 ${arrow}</a><a href="#download">我的 Mac 是哪一种？</a>`,
    copy: true,
    body: `
  <h2>它是什么，什么时候选它</h2>
  <p>桌面版是一个停在屏幕顶部菜单栏里的小组件，没有程序坞图标。它和浏览器扩展用同一个模型，检测全部在这台 Mac 上完成。</p>
  <ul>
    <li>想检测浏览器以外的文字，比如微信、备忘录、Word、PDF 阅读器里的内容，选桌面版。</li>
    <li>想检测图片、扫描件或不能复制的页面，选桌面版：它可以框选屏幕上的一块区域，识别出文字再检测。</li>
    <li>只在浏览器里看文章、刷知乎，用<a href="../chrome/">浏览器扩展</a>更省事：商店安装，不需要下面这些授权步骤，还能在网页里逐条标记和高亮。</li>
  </ul>
  <p>两个可以同时装。装过扩展并下载过模型的话，桌面版会直接用那一份，不再下载。</p>

  <h2>需要什么</h2>
  <ul>
    <li>一台 Mac，Apple 芯片或 Intel 都可以。需要 macOS 13 或更新版本。</li>
    <li>约 1.3 GB 可用空间，用来准备模型。准备好以后模型占约 650 MB。</li>
    <li>需要下载模型时要联网（约 653 MB）。之后检测不需要联网。</li>
  </ul>

  <h2 id="download">下载</h2>
  <p>先看这台 Mac 是哪一种：点屏幕左上角的<strong>苹果菜单 → 关于本机</strong>。</p>
  <ul>
    <li>写着<strong>芯片</strong>：Apple M1、M2、M3……，下载 <a href="${esc(desktopDmg("arm64"))}">Apple 芯片版（zhihuman-desktop-${esc(desktopVersion)}-arm64.dmg）</a>。</li>
    <li>写着<strong>处理器</strong>：Intel……，下载 <a href="${esc(desktopDmg("x64"))}">Intel 版（zhihuman-desktop-${esc(desktopVersion)}-x64.dmg）</a>。</li>
  </ul>
  <p>所有版本都在 ${ext(`${GH}/releases`, "GitHub 的发布页")}，桌面版的标签以 <code>desktop-v</code> 开头。</p>

  <h2>安装</h2>
  <ol>
    <li>双击下载的 <code>.dmg</code> 文件，会打开一个窗口。</li>
    <li>把窗口里的<strong>人乎</strong>图标拖到旁边的<strong>应用程序</strong>文件夹。</li>
    <li>关掉这个窗口。在访达侧边栏里点「人乎 ${esc(desktopVersion)}」旁边的推出按钮，之后下载的 <code>.dmg</code> 就可以删了。</li>
  </ol>

  <h2 id="first-open">第一次打开：macOS 会拦一次</h2>
  <p>第一次打开时，macOS 会提示无法打开，或者说无法验证开发者。这是因为人乎桌面版没有购买 Apple 的开发者签名，也没有经过 Apple 公证，系统对这类从网上下载的应用一律先拦下。应用的${ext(`${GH}/tree/main/desktop`, "源码是公开的")}，安装包由源码打包而成。放行只需要做一次。</p>
  <p>不同版本的 macOS 提示文字略有不同，按系统版本选一种做法：</p>
  <h3>macOS 15 及更新版本</h3>
  <ol>
    <li>在<strong>应用程序</strong>里双击<strong>人乎</strong>。系统弹出无法打开的提示，关掉这个提示（不要选「移到废纸篓」）。</li>
    <li>打开<strong>系统设置 → 隐私与安全性</strong>，往下滚到<strong>安全性</strong>这一部分。</li>
    <li>那里会有一行说明「人乎」已被阻止，点旁边的<strong>仍要打开</strong>。</li>
    <li>按提示确认，可能要输入开机密码。</li>
  </ol>
  <h3>macOS 13 和 14</h3>
  <ol>
    <li>在<strong>应用程序</strong>里按住 <kbd>Control</kbd> 点<strong>人乎</strong>（或右键点它），选<strong>打开</strong>。</li>
    <li>在弹出的窗口里确认打开。</li>
  </ol>
  <h3 id="damaged">提示「已损坏，无法打开」</h3>
  <p>文件并没有损坏，这是系统对没有公证的应用的另一种说法。不要点「移到废纸篓」。打开<strong>终端</strong>（在启动台里搜「终端」），粘贴下面这一行，按回车，然后再打开人乎。</p>
  ${copyBox("xattr-command", "xattr -cr /Applications/人乎.app", "复制这行命令")}
  <p>这行命令的作用是去掉系统给下载文件加的「来自互联网」标记，不改动应用本身。</p>

  <h2 id="first-run">打开以后：跟着「开始使用」做三件事</h2>
  <p>打开后程序坞里不会出现图标。人乎在屏幕顶部的菜单栏里，第一次打开会弹出小组件，里面是「开始使用」指引，带着你做三件事：「检测模型」「选中文字检测」「框选屏幕文字」。后两件是权限，都可以跳过，以后随时再开。</p>
  <p>点指引底部的<strong>开始使用</strong>之前，每次打开人乎都会显示它。之后想再看：点菜单栏里的人乎图标打开小组件，再点小组件右上角的 <strong>⋯</strong> 菜单 →<strong>使用指引</strong>。</p>
  <h3>第一步：检测模型</h3>
  <ul>
    <li>人乎先在这台 Mac 上找已经下载过的模型，比如浏览器扩展里的那一份。这时 macOS 可能会问是否允许人乎访问其他应用的数据：允许，才能找到并直接使用那一份；不允许也没关系，改为下载。</li>
    <li>没有找到时点<strong>下载模型</strong>。下载约 653 MB，可以暂停，下次接着下。网络慢时可以在旁边换一个下载源。</li>
    <li>下载完会在本机转换一次，测试用的 M1 Mac 上大约 2 分钟。显示准备好就可以用了。</li>
  </ul>
  <h3 id="accessibility">第二步：选中文字检测（辅助功能，可选）</h3>
  <p>打开辅助功能，人乎才能直接读到你在其他应用里选中的文字。不打开也能用：快捷键会改为检测你刚复制的文字。</p>
  <ol>
    <li>在指引里点<strong>打开辅助功能设置</strong>，或者自己打开<strong>系统设置 → 隐私与安全性 → 辅助功能</strong>。</li>
    <li>在列表里找到<strong>人乎</strong>，打开它右边的开关。按提示确认，可能要输入开机密码。</li>
    <li>列表里没有人乎时，点列表下方的 <strong>+</strong>，在<strong>应用程序</strong>里选中人乎，把它加进来。</li>
  </ol>
  <h3 id="screen-recording">第三步：框选屏幕文字（屏幕录制，可选）</h3>
  <p>打开屏幕录制，人乎才能框选屏幕上的一块区域并识别里面的文字。人乎只在你框选时截取框住的那一块，识别完就删除，不会录屏。用不到框选的话可以不开。</p>
  <ol>
    <li>在指引里点<strong>打开屏幕录制设置</strong>，或者自己打开<strong>系统设置 → 隐私与安全性 → 录屏与系统录音</strong>（较早的系统里叫<strong>屏幕录制</strong>）。</li>
    <li>打开<strong>人乎</strong>右边的开关。</li>
    <li>系统通常会提示退出并重新打开人乎，照做即可。没有提示而框选仍然不能用时，在指引里点<strong>重新打开人乎</strong>。</li>
  </ol>
  <p>粘贴文字、把 .txt 或 .md 文件拖进小组件，这两种用法不需要任何权限。</p>

  <h2 id="use">日常使用</h2>
  <ul>
    <li><strong>检测选中的文字：</strong>在任何应用里选中文字，按 ${keyD}（Control、Option、Command 和 D 一起按）。结果弹在鼠标旁边。没有选中文字或没开辅助功能时，检测的是剪贴板里的文字。</li>
    <li><strong>框选屏幕：</strong>按 ${keyS}，拖动鼠标框住要检测的区域。一台 Mac 上第一次识别可能要等半分钟左右，之后不到一秒。</li>
    <li><strong>菜单栏图标：</strong>点一下打开小组件，可以粘贴文字或拖入文件。在别处点一下或按 <kbd>Esc</kbd> 收起。</li>
    <li><strong>图钉：</strong>点小组件右上角的图钉，把它固定成浮动窗口，一直留在最前面，可以拖到任何位置。</li>
    <li><strong>复制后自动检测：</strong>在 ⋯ 菜单里打开。之后每次复制 200 字以上的文字，菜单栏图标旁会直接显示有 AI 信号的比例。密码管理器里复制的内容会跳过。</li>
    <li><strong>换快捷键、登录时启动：</strong>都在 ⋯ 菜单里。</li>
  </ul>
  <p>结果先给一句结论和有 AI 信号的文字占比，再标出具体的句子。少于 200 字不检测。检测可能误报或漏报，结果仅供阅读参考。</p>

  <h2 id="update">更新</h2>
  <ol>
    <li>从 ⋯ 菜单点<strong>退出人乎</strong>。</li>
    <li>下载新版的 <code>.dmg</code>，把里面的人乎拖到<strong>应用程序</strong>，系统询问时选择替换原来的那一个。</li>
    <li>打开新版。系统再次拦下时，按<a href="#first-open">第一次打开</a>的步骤放行。</li>
    <li>先试一次快捷键。两项权限都还能用的话，到这里就更新完了。</li>
    <li>如果按 ${keyD} 检测的是剪贴板而不是选中的文字，或者框选不能用，通常是因为 macOS 把新版当成了另一个应用，以前的授权不再算数。这时在<strong>系统设置 → 隐私与安全性</strong>的<strong>辅助功能</strong>和<strong>录屏与系统录音</strong>里，选中列表里原来的<strong>人乎</strong>，点列表下方的 <strong>−</strong> 把它移除，再按<a href="#accessibility">上面的步骤</a>重新添加。</li>
  </ol>
  <p>会这样是因为人乎没有 Apple 的开发者签名，系统可能认不出新版和旧版是同一个应用。列表里原来的那一条可能看起来还开着，但对新版不起作用，所以要先移除。已经准备好的模型会保留，不用重新下载。</p>
  <p>桌面版目前不会自动检查更新，新版本在 ${ext(`${GH}/releases`, "GitHub 的发布页")}发布。</p>

  <h2 id="uninstall">卸载</h2>
  <ol>
    <li>打开过「登录时启动」的话，先在 ⋯ 菜单里把它关掉。然后点<strong>退出人乎</strong>。</li>
    <li>在<strong>应用程序</strong>里把<strong>人乎</strong>拖进废纸篓。</li>
    <li>删除模型和设置（约 650 MB）：在访达的菜单栏点<strong>前往 → 前往文件夹</strong>，粘贴下面的路径，按回车，把打开的<strong>人乎</strong>文件夹拖进废纸篓。</li>
  </ol>
  ${copyBox("data-folder", "~/Library/Application Support/人乎", "复制路径")}
  <p>浏览器扩展里的模型是另外一份，不受影响。想把权限列表也清干净，可以在系统设置的辅助功能和录屏与系统录音里选中人乎，点 <strong>−</strong>。</p>

  <h2 id="troubleshooting">遇到问题</h2>
  <h3>菜单栏里找不到图标</h3>
  <p>菜单栏放不下时，系统会把图标藏起来，带刘海的 MacBook 上常见。在启动台或<strong>应用程序</strong>里再打开一次人乎，小组件就会出现；快捷键不受影响。想让图标露出来，可以退出几个不常用的菜单栏程序。</p>
  <h3>按快捷键没有反应</h3>
  <ul>
    <li>先确认人乎在运行：在启动台里再打开一次，小组件会弹出来。</li>
    <li>快捷键可能被别的程序占用了。这时小组件里会有提示，在 ⋯ 菜单的<strong>快捷键</strong>里换一组。</li>
    <li>按了以后检测的是剪贴板而不是选中的文字：<a href="#accessibility">辅助功能</a>还没有打开，或者更新后需要<a href="#update">重新授权</a>。</li>
    <li>框选的快捷键没有反应：<a href="#screen-recording">屏幕录制</a>权限打开以后，可能要退出并重新打开人乎。</li>
  </ul>
  <h3>提示「已损坏，无法打开」</h3>
  <p>见<a href="#damaged">上面的说明</a>，在终端里运行一行命令即可。</p>
  <h3>英文没有检测</h3>
  <p>英文检测暂时关闭，和浏览器扩展一样。当前模型在英文上误报偏高，主要不是中文的文字目前不检测，改进后会重新开放。</p>
  <h3>第一次框选识别很慢</h3>
  <p>文字识别用的是 macOS 自带的功能。一台 Mac 上第一次用它时可能要等半分钟左右，之后每次不到一秒，不用重装或重启。</p>
  <h3>模型下载很慢或失败</h3>
  <p>下载可以暂停和继续，已下载的部分会保留。可以换一个下载源再试。手头已经有模型文件时，点<strong>从文件夹导入</strong>。</p>
  <p>其他问题可以到 ${ext(`${GH}/issues`, "GitHub 反馈")}。</p>

  <h2 id="privacy">隐私</h2>
  <p>检测和屏幕文字识别都在这台 Mac 上完成，你检测的文字、截取的屏幕区域和结果都不会上传。人乎只在下载模型时联网（Hugging Face 或魔搭），没有账号，也没有使用统计。</p>
  <ul>
    <li><strong>辅助功能</strong>只用来在你按快捷键时读取当前选中的文字。</li>
    <li><strong>屏幕录制</strong>只用来在你框选时截取框住的那一块，识别完文字就删除这张图片。</li>
    <li><strong>剪贴板</strong>只在你要求时读取（按快捷键、点「粘贴并检测」），或者在你打开了「复制后自动检测」以后读取。</li>
  </ul>
  <p>完整说明见<a href="../../privacy/#macos">隐私政策</a>。</p>`,
  });
}

// ---- appeals (申诉公示) ----
// The pages carry no inline script or style (their CSP is script-src 'self', style-src 'self'). What comes from the
// endpoint or Firestore is filled in by assets/appeals.js with textContent; what is written here is fixed text.
const vidNote = (up) => TEXT.vidNote.endsWith(TEXT.privacyLabel)
  ? `${esc(TEXT.vidNote.slice(0, -TEXT.privacyLabel.length))}<a href="${up}privacy/#appeals">${esc(TEXT.privacyLabel)}</a>。`
  : esc(TEXT.vidNote);

// /allowlist/: the board. Its address stays: the navigation, the link at the foot of the old extension's side panel and its
// allowlist/#<entry> links all lead here.
function boardPage() {
  return page({
    path: "allowlist/", title: TEXT.boardPageTitle, robots: APPEALS_INDEXABLE, csp: true,
    description: TEXT.lede,
    scripts: feedScript("../") + appealsScript("../"),
    body: `
<section class="wrap board" id="appeals" data-page="board" ${appealsData()}>
  <div class="board-title">
    <h1>${esc(TEXT.boardTitle)}</h1>
    <div class="board-numbers" data-totals hidden aria-busy="true" aria-label="申诉统计">
      <span><b data-stat="claims"></b> 条申诉</span>
      <span><b data-stat="votes"></b> 票</span>
      <span>今日新增 <b data-stat="today"></b> 条</span>
    </div>
    <div class="board-actions">
      <button type="button" class="lookup" aria-expanded="false" aria-controls="find-claim" aria-label="查找申诉">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></svg><span>查找申诉</span>
      </button>
      <a class="btn primary" href="../review/new/"><span aria-hidden="true">＋</span>${esc(TEXT.submitButton)}</a>
    </div>
  </div>
  <p class="board-intro">挑一条申诉，看看你是否认同人乎的判断。 <a href="#rules">了解规则</a></p>
  <p class="fine" data-count-error role="status"></p>
  <form class="find" id="find-claim" data-find novalidate hidden>
    <label for="find-url">查找申诉</label>
    <div class="find-row"><input id="find-url" type="text" autocomplete="off" spellcheck="false" placeholder="粘贴帖子链接，或搜索已读取的目录摘录"><button class="btn" type="submit">查找</button></div>
    <p class="field-note" data-find-note role="status"></p>
  </form>
  <div class="board-tools" hidden>
    <div class="board-sites" role="group" aria-label="按平台筛选已加载的申诉"></div>
    <select aria-label="申诉排序" data-order>${LIST.sorts.map((s) => `<option value="${s}">${esc(s === "new" ? "最新申诉" : TEXT.sorts[s])}</option>`).join("")}</select>
  </div>
  <p class="board-status" data-status role="status"></p>
  <div class="board-spread" hidden>
    <aside class="board-list" aria-label="申诉摘录">
      <ol class="claims" data-list></ol>
    </aside>
    <section class="board-pane" aria-label="阅读申诉">
      <div class="reader-nav">
        <button type="button" data-directory aria-expanded="false">☰ 目录</button>
        <span class="reader-pos" aria-live="polite"></span>
        <button type="button" data-stay hidden>4 秒后下一条 · 停留</button>
        <button type="button" role="switch" aria-checked="true" data-auto>投完自动下一条</button>
        <button type="button" data-step="-1" aria-label="上一条" title="上一条（← 或 K）">←</button>
        <button type="button" data-step="1" aria-label="下一条" title="下一条（→ 或 J）">→</button>
      </div>
      <div class="reader-body"></div>
      <div class="reader-foot"><span class="reader-tip"><kbd>←</kbd> <kbd>→</kbd> 切换申诉</span><span class="swipe-tip">左右滑动切换</span>
      </div>
    </section>
  </div>
  <div class="board-more"><button type="button" class="btn small" data-more hidden>${esc(TEXT.more)}</button></div>
  <p class="fine" data-last hidden>${esc(TEXT.lastPage)}</p>
  <p class="fine" data-paging hidden>平台筛选和条数仅限已加载的申诉。${esc(TEXT.listNote)}</p>
  <div class="reader-note"><span>${esc(TEXT.disclaimer)}</span> <a href="#how">怎么提交申诉</a></div>
  <noscript><p class="empty">申诉列表需要浏览器允许运行脚本。</p></noscript>
</section>
<section class="wrap prose appeals-how" id="how">
  <h2>怎么提交申诉</h2>
  <p>${esc(TEXT.submitLede)}</p>
  <ul>
    <li><strong>从人乎扩展：</strong>把指针停在列表卡片的检测标记上点「申诉」，或在侧边栏的检测结果下方点「${esc(TEXT.appealButton)}」。扩展会打开提交页，带上帖子链接、从检测正文开头取出的一段摘录和测得的分数；你看过以后点「${esc(TEXT.confirm)}」才会发送。</li>
    <li><strong>用网站表单：</strong>贴上帖子链接，再从原文里复制一段粘贴进来。</li>
  </ul>
  <p><a class="btn primary" href="../review/new/">${esc(TEXT.submitButton)} ${arrow}</a></p>
</section>
<section class="wrap prose appeals-rules" id="rules">
  <h2>${esc(TEXT.rulesTitle)}</h2>
  <ol class="rules">${TEXT.rules.map((r) => `
    <li>${esc(r)}</li>`).join("")}
  </ol>
</section>`,
  });
}

// /review/claim.html answers every /review/<p>/<t>/<id>: the address is the appeal's key, read by the script. The
// title never carries anything of the post.
function claimPage() {
  return page({
    path: "review/claim.html", up: BASE, robots: APPEALS_INDEXABLE, canonical: false, csp: true,
    title: TEXT.claimPageTitle, description: "读者对一篇帖子的申诉和投票。",
    scripts: appealsScript(BASE),
    body: `
<section class="wrap appeal" id="appeals" data-page="claim" ${appealsData()}>
  <noscript><p class="empty">申诉页需要浏览器允许运行脚本。</p></noscript>
</section>`,
  });
}

// /review/new/: the website form, and the page the extension's one-click appeal opens (/submit/#d=… forwards here).
function newAppealPage() {
  return page({
    path: "review/new/", title: TEXT.submitPageTitle, robots: APPEALS_INDEXABLE, csp: true,
    description: TEXT.submitLede,
    scripts: appealsScript("../../"),
    body: `
<section class="wrap page-head appeals-head">
  <h1>${esc(TEXT.submitButton)}</h1>
  <p class="lead">${esc(TEXT.submitLede)}</p>
</section>
<section class="wrap appeal-new" id="appeals" data-page="new" ${appealsData()}>
  <p class="notice" data-notice role="status" hidden></p>
  <div class="handoff" data-handoff hidden>
    <h2>${esc(TEXT.willSend)}</h2>
    <div data-preview></div>
    <p class="fine">${vidNote("../../")}</p>
    <div class="actions" data-actions><button class="btn primary" type="button" data-confirm>${esc(TEXT.confirm)}</button><button class="btn" type="button" data-cancel>${esc(TEXT.cancel)}</button></div>
    <p class="field-error" data-error role="status"></p>
    <div class="ts" data-ts></div>
  </div>
  <form class="appeal-form" data-form novalidate>
    <div class="field">
      <label for="post-url">${esc(TEXT.urlLabel)}</label>
      <input id="post-url" type="text" inputmode="url" autocomplete="off" spellcheck="false" maxlength="2048" placeholder="https://www.zhihu.com/question/…/answer/…">
      <p class="field-note" data-url-note role="status"></p>
    </div>
    <div class="field">
      <div class="field-row"><label for="excerpt">${esc(TEXT.excerptLabel)}</label><span class="count" data-count>${esc(TEXT.charCount.replace("{n}", "0"))}</span></div>
      <textarea id="excerpt" rows="8" spellcheck="false" placeholder="${esc(TEXT.excerptHint)}"></textarea>
      <p class="field-note" data-text-note role="status"></p>
      <p><button class="btn small" type="button" data-strip hidden>${esc(TEXT.strip)}</button></p>
      <p class="fine">${esc(TEXT.excerptNote)}</p>
    </div>
    <p class="fine">${vidNote("../../")}</p>
    <div class="actions" data-actions><button class="btn primary" type="submit" data-send disabled>${esc(TEXT.send)}</button></div>
    <p class="field-error" data-error role="status"></p>
    <div class="ts" data-ts></div>
  </form>
  <noscript><p class="empty">提交申诉需要浏览器允许运行脚本。</p></noscript>
</section>`,
  });
}

// /submit/ was the allowlist's GitHub form. The form now lives at /review/new/ (decisions, 实施中定下的); /submit/ only
// forwards, for old links and older extensions: a one-click appeal (#d=…) or a form link (#u=…) goes on to
// /review/new/ with the part after # as it is (it never reaches a server, and a hosting redirect would drop it).
// Anything else goes to how to appeal on the board.
function submitForward() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(TEXT.submitPageTitle)}</title>
<meta name="robots" content="noindex">
<script src="../assets/submit.js"></script>
<noscript><meta http-equiv="refresh" content="0; url=../allowlist/#how"></noscript>
</head>
<body>
<p>误报的帖子可以到<a href="../allowlist/#how">申诉公示</a>提交申诉。</p>
</body>
</html>
`;
}

function notFound() {
  return page({ path: "404", up: BASE, title: "找不到页面 · 人乎（ZhiHuman）", description: "找不到页面", body: `
<section class="wrap page-head">
  <p class="eyebrow">404</p>
  <h1>找不到这个页面</h1>
  <p class="lead">链接可能已经失效。可以去<a href="${BASE}">首页</a>、<a href="${BASE}install/">安装</a>或<a href="${BASE}changelog/">更新记录</a>，也可以${ext(`${GH}/issues`, "到 GitHub 反馈失效的链接 ↗")}。</p>
</section>` });
}

// A page of the old copy: straight on to the same page of the website, keeping the query and the #anchor (an old
// extension links allowlist/#<entry>); without script, the refresh goes to the page itself. The 404 page goes home,
// except for the address of an appeal (/review/<p>/<t>/<id>), which keeps its path.
function moved(path) {
  const to = new URL(path === "404" ? "" : path, CANONICAL).href;
  const go = path === "404"
    ? `var p=location.pathname.slice(${JSON.stringify(BASE)}.length);location.replace(${JSON.stringify(to)} + (/^review\\/[a-z]+\\/[a-z]+\\/[A-Za-z0-9]+\\/?$/.test(p) ? p : "") + location.search + location.hash)`
    : `location.replace(${JSON.stringify(to)} + location.search + location.hash)`;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>人乎的网站已经搬到 ${esc(CANONICAL.host)}</title>
${path === "404" ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(to)}">`}
<script>${go}</script>
<meta http-equiv="refresh" content="0; url=${esc(to)}">
</head>
<body>
<p>人乎的网站已经搬到 ${esc(CANONICAL.host)}：<a href="${esc(to)}">${esc(to)}</a></p>
</body>
</html>
`;
}

// The policy text lives in site/privacy.html; the Chrome Web Store listing links to /privacy/.
function changelogPage() {
  // Versions after the newest release (site/roadmap.json, the same source as the version on the home page) are
  // written but not out yet: they are listed, marked, until the release exists.
  const out = RELEASED.slice(1);
  if (!quietRelease(out) && !CHANGELOG.some((e) => e.version === out)) throw Error(`src/changelog.js has no entry for the released ${RELEASED}`);
  const pending = (e) => compareVersions(e.version, out) > 0;
  return page({
    path: "changelog/", title: "更新记录 · 人乎（ZhiHuman）",
    description: "人乎（ZhiHuman）每个版本改了什么。",
    body: `
<section class="wrap page-head guide-head">
  <h1>更新记录</h1>
  <p class="lead">0.12.3 以来的主要更新。更早的版本和安装包在 ${ext(`${GH}/releases`, "GitHub 的发布页")}。</p>
  <p class="muted">可在 ${ext(`${GH}/releases/latest`, "GitHub 下载最新发布版")}。各浏览器商店独立审核，在架版本可能不同。</p>
</section>
<section class="wrap prose guide-body">
${CHANGELOG.map((e) => `  <h2 id="v${esc(e.version)}">${esc(e.version)} <small>${esc(e.date)}</small>${pending(e) ? ' <span class="unreleased">开发中</span>' : ""}</h2>
  <ul>${e.items.map((i) => `<li>${esc(i.text)}</li>`).join("")}</ul>`).join("\n")}
</section>`,
  });
}
function privacyPage(edge = false) {
  const heading = edge ? "Microsoft Edge 版隐私政策" : "隐私政策";
  return page({
    path: edge ? "privacy/edge/" : "privacy/", title: heading + " · 人乎（ZhiHuman）", csp: true,
    description: edge ? "Microsoft Edge 版人乎的本机检测、使用统计、帖子分享、公开申诉和删除方式。" : "人乎（ZhiHuman）处理哪些数据、保存在哪里、会连接哪些外部服务。",
    body: `
<section class="wrap page-head guide-head">
  <h1>${edge ? "Edge 版隐私政策" : heading}</h1>
</section>
<section class="wrap prose guide-body policy">
${readFileSync(join(ROOT, "site", edge ? "privacy-edge.html" : "privacy.html"), "utf8")}
</section>`,
  });
}

export function buildSite(out) {
  const publishingDocs = resolve(out) === DOCS;
  if (!publishingDocs) rmSync(out, { recursive: true, force: true });
  for (const d of ["assets", "allowlist", "submit", "review/new", "privacy", "privacy/edge", "changelog", "roadmap", "install", "install/chrome", "install/edge", "install/firefox", "install/tampermonkey", "install/dsh", "install/macos"]) mkdirSync(join(out, d), { recursive: true });
  // Keep the license URL for older cached copies of the home page.
  for (const notice of ["notoserifsc-OFL.txt", "caveat-OFL.txt"]) {
    copyFileSync(join(ROOT, "site", "fonts", notice), join(out, "assets", notice));
  }
  if (live) {
    copyFileSync(join(ROOT, "site", "live.js"), join(out, "assets", "live.js"));
    writeFileSync(join(out, "assets", "stream.js"), stream);
  }
  // The static CSS mask and optional homepage motion use the same ink.svg.
  if (!MIRROR) copyFileSync(join(ROOT, "site", "valley.js"), join(out, "assets", "valley.js"));
  if (!MIRROR) {
    const dir = join(out, "assets", "contributors");
    mkdirSync(dir, { recursive: true });
    for (const { file } of contributors) copyFileSync(join(ROOT, "site", "contributors", file), join(dir, file));
  }
  copyFileSync(join(ROOT,"site","ink.svg"),join(out,"assets","ink.svg"));
  const pages = [["", home], ["roadmap/", roadmapPage], ["install/", installIndex], ["install/chrome/", chromeGuide], ["install/edge/", edgeGuide], ["install/firefox/", firefoxGuide],
    ["install/tampermonkey/", tampermonkeyGuide], ["install/dsh/", dshGuide], ["install/macos/", macosGuide],
    ["allowlist/", boardPage], ["review/new/", newAppealPage], ["submit/", submitForward], ["privacy/", privacyPage], ["privacy/edge/", () => privacyPage(true)], ["changelog/", changelogPage]];
  for (const [path, render] of pages) writeFileSync(join(out, path, "index.html"), MIRROR ? moved(path) : render());
  // Every appeal's address is answered by this one page (the hosting rewrite of /review/**). The old copy has none:
  // its 404 page sends an appeal's address on.
  if (!MIRROR) writeFileSync(join(out, "review", "claim.html"), claimPage());
  writeFileSync(join(out, "404.html"), MIRROR ? moved("404") : notFound());
  writeFileSync(join(out, "allowlist.json"), JSON.stringify(EMPTY_ALLOWLIST));
  // Installed copies and the hosting checks still ask for the schema of the old list.
  copyFileSync(join(ROOT, "allowlist", "schema.json"), join(out, "allowlist", "schema.json"));
  copyFileSync(join(ROOT, "site", "board.css"), join(out, "assets", "board.css"));
  copyFileSync(join(ROOT, "site", "site.css"), join(out, "assets", "site.css"));
  copyFileSync(join(ROOT, "site", "grain.svg"), join(out, "assets", "grain.svg"));
  writeFileSync(join(out, "assets", "appeals.js"), APPEALS_JS);
  copyFileSync(join(ROOT, "site", "submit.js"), join(out, "assets", "submit.js"));
  copyFileSync(join(ROOT, "site", "install.js"), join(out, "assets", "install.js"));
  if (!MIRROR) copyFileSync(join(ROOT, "site", "theme.js"), join(out, "assets", "theme.js"));
  copyFileSync(join(ROOT, "site", "header.js"), join(out, "assets", "header.js"));
  if (!MIRROR) {
    writeFileSync(join(out, "assets", "examples.css"), examplesCSS);
    writeFileSync(join(out, "assets", "examples.js"), examplesJS);
  }
  copyFileSync(join(ROOT, "site", "progress.js"), join(out, "assets", "progress.js"));
  copyFileSync(join(ROOT, "static", "icons", "icon.svg"), join(out, "assets", "icon.svg"));
  copyFileSync(join(DOCS, "zhihu-question.png"), join(out, "assets", "zhihu-question.png"));
  copyFileSync(join(DOCS, "zhihu-hero.jpg"), join(out, "assets", "zhihu-hero.jpg"));
  if (!publishingDocs) {
    for (const image of ["share-zh.jpg", "zhihu-answer.webp"]) copyFileSync(join(DOCS, "assets", image), join(out, "assets", image));
    for (const { image } of roadmap.platforms) copyFileSync(join(DOCS, "assets", image), join(out, "assets", image));
    // Everything else GitHub Pages serves from docs/, so that both hosts answer the same paths.
    for (const path of ["detector", "downloads", "zhihu-hero.jpg", "zhihu-hero-en.jpg", "zhihu-question.png"]) {
      if (existsSync(join(DOCS, path))) cpSync(join(DOCS, path), join(out, path), { recursive: true });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = resolve(process.argv[2] ?? join(ROOT, "_site"));
  buildSite(out);
  if (out === DOCS) syncRoadmapDocs(ROOT, GH, CANONICAL.href);
  console.log(`site written to ${out}${MIRROR ? " (the GitHub Pages copy)" : APPEALS_ENDPOINT ? "" : " (no APPEALS_DEPLOYMENT: the appeals pages only read Firestore)"}`);
}
