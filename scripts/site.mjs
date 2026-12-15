import {googleEndpoint} from "./pulse-endpoint.mjs";
// Build the project website for GitHub Pages, including guides and the reviewed allowlist.
//
//   node scripts/site.mjs [outdir]     (default _site)
//
// Static HTML with relative links, so it works at sibozhu.github.io/ZhiHuman/ and on a custom domain.
// It also publishes allowlist.json, which the extension downloads at most once a day.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildIndex, loadEntries, validateAll } from "./allowlist.mjs";
import { CONTENT_TYPES, REASON_LABEL, TYPE_LABEL } from "../src/allowlist.js";
import { CHANGELOG, compareVersions } from "../src/changelog.js";
import { roadmap, updateLink, recommendLink, sampleLink, syncRoadmapDocs } from "./roadmap.mjs";

const pulseUrl = process.env.PULSE_TEST==="1"?"http://127.0.0.1:8787/community.json":googleEndpoint(process.env.PULSE_DEPLOYMENT);
// The totals as they stand when the site is built: the first screen shows them at once and then follows the
// collector. A visitor who cannot reach the collector keeps these, dated. Never invented: without an answer there
// is no snapshot and the page starts from a dash. The date is the reader's: China Standard Time.
const snapshot = pulseUrl ? await fetch(pulseUrl, { signal: AbortSignal.timeout(20000), redirect: "follow" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((t) =>
  ["detections", "chars", "activeDays"].every((k) => Number.isSafeInteger(t[k]) && t[k] >= 0)
    ? { detections: t.detections, chars: t.chars, activeDays: t.activeDays, at: new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10) } : null).catch(() => null) : null;
if (pulseUrl) console.log(snapshot ? `totals at build: ${snapshot.detections} detections, ${snapshot.chars} characters, ${snapshot.activeDays} active days` : "totals at build: unavailable, the page will start empty");
const chars = (n) => n >= 100000000 ? (n / 1e8).toLocaleString("zh-CN", { maximumFractionDigits: 1 }) + " 亿" : n.toLocaleString("zh-CN");
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = join(ROOT, "docs");
const REPO = process.env.REPO || "Sibozhu/ZhiHuman";
const GH = `https://github.com/${REPO}`;
const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
// The newest version that has been published: the first release in the roadmap's updates. package.json runs ahead
// of it between releases, and a link to a tag that does not exist yet is a 404.
const RELEASED = roadmap.updates.find((u) => u.kind === "release")?.ref;
if (!/^v\d+\.\d+\.\d+$/.test(RELEASED ?? "")) throw Error("site/roadmap.json: the first release in updates needs a ref like v0.21.0");
// The line drawing behind the first screen, inline as in the design so that its two halves take their own colours.
const INK = readFileSync(join(ROOT, "site/ink.svg"), "utf8").trim().replace(/^<svg[^>]*>/, '<svg class="art" viewBox="0 0 1440 760" preserveAspectRatio="none" fill="none" aria-hidden="true">');
if (!INK.startsWith('<svg class="art"')) throw Error("site/ink.svg must start with its <svg> tag");
// A page and its stylesheet or script are cached for an hour each. The address carries the file's hash, so a page
// never meets the other release's file.
const stamp = (file) => createHash("sha1").update(readFileSync(join(ROOT, "site", file))).digest("hex").slice(0, 8);
const CSS_V = stamp("site.css"), JS_V = stamp("progress.js"), INSTALL_V = stamp("install.js");
// The newest published extension release, whatever version main has reached. Desktop releases are published with
// --latest=false, so "latest" is always an extension release.
const ZIP = `${GH}/releases/latest/download/zhihuman-chrome.zip`;
const FIREFOX_ZIP = `${GH}/releases/latest/download/zhihuman-firefox.zip`;
const CHROME_STORE = "https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio";
const ISSUE = `${GH}/issues/new?template=allowlist.yml`;
const [owner, repoName] = REPO.split("/");
const BASE = process.env.SITE_BASE || `/${repoName}/`;
const SITE = new URL((process.env.SITE_URL || `https://${owner.toLowerCase()}.github.io${BASE}`).replace(/\/?$/, "/"));
const CANONICAL = new URL(process.env.CANONICAL_URL || (REPO === "Sibozhu/ZhiHuman" ? "https://zhihuman.web.app/" : SITE.href));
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

// One navigation for every page, the home page's. The brand links home; applying for the allowlist starts on the
// allowlist page. 安装 leads to the overview of the ways to install, except on the home page, where those ways are
// further down the same page. An item is marked on its own page ("page") and on the pages that belong to it
// ("true"): the install guides under 安装, the how-to-apply page under 白名单.
const NAV = [["install/", "安装", /^install\/./, "#other-installs"], ["#platforms", "效果"], ["#progress", "参与开发"], ["roadmap/", "路线图"], ["allowlist/", "白名单", /^submit\//]];
const current = (p, path, within) => (p === path ? ' aria-current="page"' : within?.test(path) ? ' aria-current="true"' : "");
function page({ path, title, description, body, scripts = "", up = "../".repeat(path.split("/").filter(Boolean).length) || "./" }) {
  const nav = NAV.map(([p, label, within, onHome]) => `<a href="${!path ? onHome ?? (p.startsWith("#") ? p : up + p) : up + p}"${current(p, path, within)}>${label}</a>`).join("");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${path === "404" ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${new URL(path, CANONICAL).href}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="人乎（ZhiHuman）">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${new URL(path, CANONICAL).href}">
<meta property="og:image" content="${new URL("assets/zhihu-hero.jpg", CANONICAL).href}">`}
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#10141b" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${up}assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${up}assets/site.css?v=${CSS_V}">
</head>
<body${path === "" ? ' class="v2"' : ""}>
<a class="skip" href="#main">跳到正文</a>
<header class="top">
  <div class="wrap top-in">
    <a class="brand" href="${up}"><img src="${up}assets/icon.svg" width="28" height="28" alt=""><span>人乎（ZhiHuman）</span></a>
    <nav aria-label="网站导航">${nav}${ext(GH, "GitHub", "gh")}</nav>
  </div>
</header>
<script>{const h=document.querySelector("header.top"),s=()=>document.documentElement.style.setProperty("--header-h",h.offsetHeight+"px");s();if(window.ResizeObserver)new ResizeObserver(s).observe(h)}</script>
<main id="main">
${body}
</main>
<footer class="bottom">
  <div class="wrap">
    <p class="pull">检测结果只是阅读参考，请不要把它当作指控任何人的依据。</p>
    <p class="links"><a href="${up}privacy/">隐私政策</a>${ext(GH, "源码")}<a href="${up}changelog/">更新记录</a>${ext(`${GH}/issues`, "问题反馈")}${ext(`${GH}/blob/main/LICENSE`, "MIT 许可证")}</p>
    <p class="fine">项目网站没有访问统计。</p>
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

const progressScript = (base = "") => `<script src="${base}assets/progress.js?v=${JS_V}" defer></script>`;
const installScript = (base = "") => `<script src="${base}assets/install.js?v=${INSTALL_V}" defer></script>`;

// On a phone, above the way to install: 人乎 runs on a computer, so the reader can take this page's address there.
// Hidden everywhere else (site.css), so it takes no room on a computer. The button appears with its script.
const phoneHint = () => `<p class="phone-hint"><span>人乎运行在电脑上的 Chrome / Firefox 里</span><button type="button" data-copy-link hidden>复制链接</button><input class="copy-link" readonly aria-label="这个页面的链接" hidden><span class="copy-status" role="status"></span></p>`;

function platformGallery() {
  const tabs = roadmap.platforms.map(({ zh }, i) =>
    `<button type="button" data-example="${i}" aria-pressed="${i === 0}">${esc(zh.name)}</button>`);
  const panels = roadmap.platforms.map(({ image, width, height, zh }, i) => `
    <div data-panel="${i}">
      <a class="platform-shot" href="assets/${esc(image)}" aria-label="放大${esc(zh.name)}示例图" data-shot>
        <img src="assets/${esc(image)}" width="${width}" height="${height}" alt="${esc(zh.alt)}" loading="lazy" decoding="async">
      </a>
      <p>${esc(zh.alt)}。</p>
    </div>`);
  return `<div class="gallery" id="platforms">
    <div class="example-tabs" hidden>${tabs.join("")}</div>
    ${panels.join("").trim()}
    <small>界面重绘 · 内容与分数均为示例 · 点击图片放大</small>
  </div>`;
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

function home() {
  return page({
    path: "", title: "人乎（ZhiHuman） · 在本机查看 AI 写作信号",
    description: "人乎在本机查看 AI 写作信号，已适配知乎、B 站和豆瓣作品与社区。",
    scripts: progressScript() + installScript(),
    body: `
<section class="scene">${INK}<div class="wrap"><span class="eyebrow"><span aria-hidden="true">人 乎　 /　 开 源 文 本 检 测</span><span class="sr">人乎 / 开源文本检测</span></span><h1>字里行间，<wbr><span style="white-space:nowrap">读出 AI 的痕迹。</span></h1><div class="desc">在知乎、B 站和豆瓣，边读边看 AI 写作信号。<br>本机推理，正文留在浏览器里。</div>${phoneHint()}<div class="home-actions">${chromeStoreButton()}<a href="#start" class="btn">开始使用 ↘</a></div>
      <p class="home-note"><a href="install/chrome/#manual-install">手动安装 ZIP</a>　${ext(`${GH}/releases/tag/${RELEASED}`, `GitHub ${RELEASED}`, "channel-version")}</p>${pulseUrl ? `<div class="metric" role="group" aria-label="检测统计" data-pulse="${pulseUrl}"${snapshot ? ` data-snapshot="${esc(JSON.stringify(snapshot))}"` : ""}><div>全网已经完成的检测次数 <span class="demo-tag" data-status>${snapshot ? "正在更新" : "正在读取"}</span></div><span class="number" data-count>${snapshot ? snapshot.detections.toLocaleString("zh-CN") : "—"}</span><div class="aux"><span><b data-chars>${snapshot ? chars(snapshot.chars) : "—"}</b>累计检测字数</span><span><b data-active>${snapshot ? snapshot.activeDays.toLocaleString("zh-CN") : "—"}</b>累计活跃设备日</span></div><a href="#method" class="caption">自愿分享 · 每日汇总 · 查看口径 ↘</a></div>` : ""}</div></section><section class="wrap home-hero" id="other-installs" aria-label="平台示例和其他安装方式">
  <div class="product">
    <div>
      <strong>知乎　/　B 站　/　豆瓣</strong>
      <h2>分数就在内容旁边。</h2>
      <p>从一条回答、一段字幕，到一篇长评。每条内容单独检测，点击示例切换平台。</p>
      <p class="home-note">首次下载约 653 MB 模型 · 200 字起 · 本机推理</p>
    </div>
    ${platformGallery()}
  </div>
  <nav class="channel-strip" aria-label="其他安装方式">
    <a href="install/firefox/"><strong>Firefox ${arrow}</strong><span>临时载入扩展</span></a>
    <a href="install/tampermonkey/"><strong>油猴 ${arrow}</strong><span>在知乎逐条标记</span></a>
    <a href="install/dsh/"><strong>DSH Web ${arrow}</strong><span>在面板检测粘贴文字</span></a>
    <a href="install/macos/"><strong>macOS 桌面版 ${arrow}</strong><span>检测选区和屏幕文字</span></a>
  </nav>
</section>

<section class="wrap progress-section" id="start">
  <div class="progress-heading"><h2>开始使用</h2><a href="install/chrome/">Chrome 安装指南 →</a></div>
  <p>安装后打开侧边栏，下载模型。在「自动标记」管理平台并按需授权。将鼠标移到三个圆点上可查看处理阶段。</p>
  <div class="platform-grid">${roadmap.platforms.map(({ zh }) =>
    `<article class="platform-card platform-copy"><h3>${esc(zh.name)}</h3><p>${esc(zh.scope)}</p>
    <a href="install/chrome/#${platformSection(zh.name)}">详细指南 →</a></article>`).join("")}</div>
</section>

<section class="wrap progress-section split" id="read">
  <div>
    <h2>怎么读检测结果</h2>
    <p>卡片上的百分比表示有 AI 写作信号的句子占已检测文字的比例。「67% AI…」为初步结果，「仅开头」表示后续检测中断。少于 200 字会显示「字数不足」。检测可能误报或漏报，结果仅供阅读参考。</p>
  </div>
  <div>
    <h2>内容被误报了？</h2>
    <p>有写作记录等可核对的证据时，可以<a href="submit/">申请核验</a>。审核通过的内容会标为「已核验」。</p>
    <a href="allowlist/">查看白名单</a>
  </div>
</section>

<section class="wrap progress-section" id="progress">
  <div class="progress-heading">
    <h2>下一站，你来接手？</h2>
    <a href="roadmap/">完整路线图 →</a>
  </div>
  <p>在 Issue 留言认领，或提供能公开复测的样本。英文检测因误报偏高暂时关闭。</p>
  <div class="tickets">${[...roadmap.tasks, { name: "英文评测", issue: roadmap.englishIssue, scope: "提供有公开出处的英文原文，帮助排查误报。" }].map(({name, issue, scope}) =>
    `<a href="${GH}/issues/${issue}"><small>Issue #${issue} ↗</small><h3>${esc(name)}</h3>${esc(scope)}</a>`).join("")}</div>
</section>
<dialog class="shot-dialog" aria-label="扩展演示截图">
  <form method="dialog"><button>关闭</button></form>
  <img alt="">
</dialog>${pulseUrl ? `
<details id="method" class="wrap insights"><summary>社区数字怎样计算？</summary><p>仅计入分享了统计的浏览器里的有效检测，实际完成的检测比这里多。长文预览与最终结果合计一次，缓存复用不计。活跃设备日按浏览器配置统计，同一配置一天有检测计一日，不能用来推算人数。统计按收件日汇总，可能包含离线补发。数字入库后，本页十几秒内跟上。<a href="privacy/#stats">隐私说明</a></p></details>` : ""}`,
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

// Where each platform is explained in the Chrome guide, for the home page's cards.
const PLATFORM_SECTION = { "知乎": "zhihu", "B 站": "bilibili", "豆瓣作品与社区": "douban" };
function platformSection(name) {
  if (!PLATFORM_SECTION[name]) throw Error(`scripts/site.mjs: no Chrome guide section for the platform ${name}`);
  return PLATFORM_SECTION[name];
}

// The ways to install, in the order of the overview page: who each one suits, in one sentence.
const CHANNELS = [
  { channel: "chrome", name: "Chrome 扩展", suits: "适合大多数人：从商店安装、自动更新，在知乎、B 站和豆瓣边读边看分数。", recommended: true },
  { channel: "firefox", name: "Firefox 版", suits: "适合用 Firefox 的人：功能和 Chrome 版相近，还没有上架，重启 Firefox 后要重新载入。" },
  { channel: "tampermonkey", name: "油猴脚本", suits: "适合已经装了 Tampermonkey、只想在知乎逐条标记回答的人。" },
  { channel: "dsh", name: "DSH Web 插件", suits: "适合用 DeepSeek Harness Web 的人：在它的面板里粘贴文字检测。" },
  { channel: "macos", name: "macOS 桌面版", suits: "适合要检测浏览器以外文字的人：微信、备忘录、PDF 阅读器，或者屏幕上不能复制的文字。" },
];

function installIndex() {
  return page({
    path: "install/", title: "安装 · 人乎（ZhiHuman）",
    description: "人乎的五种安装方式：Chrome 扩展、Firefox 版、油猴脚本、DSH Web 插件和 macOS 桌面版，各适合谁。",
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
      <a href="${channel}/">${name}安装指南 ${arrow}</a>
    </li>`).join("")}
  </ul>
</section>`,
  });
}

function installGuide({ channel, title, intro, actions = "", body, copy = false, hint = false }) {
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
</section>
<section class="wrap prose guide-body">
${body}
</section>
<section class="wrap next-steps" aria-labelledby="next-steps">
  <h2 id="next-steps">下一步</h2>
  <nav class="channel-strip" aria-label="下一步">
    <a href="../../#read"><strong>怎么读检测结果 ${arrow}</strong><span>百分比、初步结果和「仅开头」各是什么意思</span></a>
    <a href="../../submit/"><strong>被误报了 ${arrow}</strong><span>带上能核对的证据，申请核验</span></a>
    ${ext(`${GH}/issues`, "<strong>反馈问题 ↗</strong><span>到 GitHub 提一个 Issue</span>")}
  </nav>
</section>`,
    scripts: copy || hint ? installScript("../../") : "",
  });
}

function chromeGuide() {
  return installGuide({
    channel: "chrome", title: "安装 Chrome 扩展",
    intro: "需要 Chrome 121 或更新版本。",
    hint: true,
    actions: `${chromeStoreButton()}<a href="#manual-install">手动安装 ZIP</a>`,
    body: `
  <h2 id="store">从 Chrome 商店安装</h2>
  <ol>
    <li>打开上方的商店页面，点<strong>添加至 Chrome</strong>。</li>
    <li>在确认对话框里点<strong>添加扩展程序</strong>。</li>
  </ol>

  <h2 id="first-use">首次使用</h2>
  <ol>
    <li>安装后会打开引导页，点<strong>打开侧边栏并下载</strong>。也可以在 Chrome 工具栏的扩展程序菜单点<strong>人乎</strong>，打开侧边栏。</li>
    <li>在侧边栏点击<strong>下载模型</strong>（从引导页进入时会自动开始）。首次下载约 653 MB，校验后保存在浏览器里。</li>
    <li>打开文章，点<strong>检测当前页面</strong>。也可以先选中文字，或把文字粘贴到侧边栏。</li>
  </ol>

  <p><strong>英文检测暂时关闭。</strong>当前模型在英文上误报偏高，主要不是中文的文字目前不检测，改进后会重新开放。英文的讨论页和论文会提示这一点，中文的照常检测。</p>
  <h2 id="openreview">讨论页</h2>
  <p>在 OpenReview 的论文页点<strong>检测当前页面</strong>，投稿正文、每份 review、每条回复会分开检测并各自汇总。不足 200 字的发言不检测。</p>

  <h2 id="pdf">PDF 和论文</h2>
  <p>在 Chrome 里打开 PDF（比如 arXiv 论文），点工具栏的人乎图标，再点<strong>检测当前页面</strong>。侧边栏读取整个 PDF（最多前 80 页），略过页眉页脚、公式、表格和参考文献后检测，结果只显示在侧边栏。网页里嵌入的 PDF 预览也能检测。电脑上的 PDF 可以点<strong>打开 PDF</strong>或拖进侧边栏。arXiv 的 HTML 全文按网页检测，可以在网页里高亮。</p>

  <h2 id="auto-mark">管理自动标记</h2>
  <p>点侧边栏底部的<strong>自动标记</strong>，分别管理知乎、B 站（开关名为<strong>哔哩哔哩</strong>）和豆瓣。后台检测也可以在这里关闭。</p>
  <p>新版自动标记中，「…」表示等待或处理中，悬停可查看具体阶段。「67% AI…」表示初步分数，还会更新。「仅开头 67% AI」表示后续检测中断，分数只覆盖已检测的开头。</p>
  <h2 id="bilibili">在 B 站浏览</h2>
  <p>登录 B 站，开启<strong>哔哩哔哩</strong>（B 站）并授权访问主站、个人空间和搜索页。已开启的用户可点<strong>补齐个人空间和搜索页授权</strong>。扩展按顺序读取可见视频的中文字幕，所有标签页共用请求限速。</p>
  <h2 id="zhihu">在知乎浏览</h2>
  <p>在知乎下点<strong>授权专栏文章页</strong>，即可在专栏标题旁查看标记。长文分块检测时先显示预览，随后自动更新为本次检测范围内的分数。</p>
  <p>模型准备好后，推荐页、搜索结果和问题页会逐条标记新显示的内容，不用开着侧边栏。模型在后台运行，十分钟没有检测就释放占用的内存。只想在侧边栏打开时检测，可以在侧边栏关闭<strong>关闭侧边栏后继续检测</strong>。</p>
  <p>在侧栏开启<strong>在网页中高亮</strong>后，点<strong>阅读全文</strong>展开一条已检测的回答，有 AI 信号的句子会自动高亮。回答已展开时，点检测标记即可高亮，再点一次取消。长回答的标记只看开头约 2400 字，点击后会多检测一段。</p>
  <p>「67% AI…」为初步结果，「仅开头」表示后续检测中断。少于 200 字会显示「字数不足」。还没下载模型时，标记显示「下载模型」，点它会打开侧边栏。</p>

  <h2 id="douban">在豆瓣浏览作品与社区</h2>
  <p>作品页、短评页和长评列表会优先检测屏幕里的评论。打开单篇影评、书评、乐评、游戏评测、攻略或剧评后，标题旁会显示检测标记。超过 6000 字符的长评先显示初步分数，全文完成后自动更新。</p>
  <p>还可以查看读书笔记、日记、广播、首页动态、活动详情和豆列长文。小组列表按需读取公开主帖，详情页仅在能确认访客可读时分别检测主帖与长回复。小组单帖明确要求登录时会跳过该帖。遇到限流时，悬停「暂缓读取」查看预计恢复时间。搜索页会标记可识别的长文和摘要，跳过普通作品条目。「摘要」表示只检测了页面显示的片段。通过侧边栏的<strong>自动标记 → 豆瓣</strong>可以关闭这项功能。</p>

  <h2 id="manual-install">手动安装 ZIP</h2>
  <ol>
    <li>下载<a href="${esc(ZIP)}">最新的扩展安装包</a>并解压。</li>
    <li>在地址栏打开 <code>chrome://extensions</code>，开启<strong>开发者模式</strong>。</li>
    <li>点<strong>加载已解压的扩展程序</strong>，选择解压出的 <code>dist/</code> 文件夹，然后按<a href="#first-use">首次使用</a>准备模型。</li>
  </ol>

  <h2 id="update">更新扩展</h2>
  <p>商店版由 Chrome 自动检查更新，并在扩展空闲时安装。升级到 v0.20.0 时，Chrome 可能提示允许访问 <code>book.douban.com</code>、<code>music.douban.com</code> 和 <code>www.douban.com</code>，用于标记作品评论和社区长文。</p>
  <p>手动安装版更新时，把新版 <code>dist/</code> 放到原安装目录，在 <code>chrome://extensions</code> 重新加载扩展，再刷新已打开的页面。</p>`,
  });
}

function firefoxGuide() {
  return installGuide({
    channel: "firefox", title: "安装 Firefox 版",
    intro: "需要 Firefox 128 或更新版本。Firefox 版还没有上架附加组件商店，用临时载入的方式安装。",
    actions: `<a class="btn primary" href="${esc(FIREFOX_ZIP)}">下载最新的 Firefox 安装包 ${arrow}</a>`,
    body: `
  <h2>临时载入</h2>
  <ol>
    <li>下载上方的安装包，不用解压。</li>
    <li>在地址栏打开 <code>about:debugging#/runtime/this-firefox</code>，点<strong>临时载入附加组件</strong>，选择下载的 ZIP。</li>
  </ol>
  <p>临时载入的附加组件在重启 Firefox 后会被移除，按第 2 步重新载入即可，已下载的模型会保留。</p>

  <h2>首次使用</h2>
  <ol>
    <li>安装后会打开一个引导页，点<strong>打开侧边栏并下载</strong>。也可以点工具栏里的<strong>人乎</strong>图标，在侧边栏里点<strong>下载模型</strong>。首次下载约 653 MB。</li>
    <li>准备好后，点工具栏图标可以检测当前页面、选区或粘贴文字。</li>
    <li>刷知乎时，回答旁会自动出现检测标记。在侧栏开启<strong>在网页中高亮</strong>后，展开一条回答或点它的标记即可高亮其中有 AI 信号的句子。</li>
  </ol>

  <h2>与 Chrome 版的差别</h2>
  <ul>
    <li>检测以单线程 CPU 运行，比 Chrome 上的显卡路径慢。</li>
    <li>点知乎上的「下载模型」或「未检测」标记不能直接打开侧边栏，需要点工具栏里的人乎图标。</li>
    <li>更新时下载新的安装包，按上面的步骤重新载入。</li>
  </ul>`,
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

// ---- allowlist ----
const targetUrl = (e) => ({
  "zhihu-answer": `https://www.zhihu.com/answer/${e.target}`,
  "zhihu-article": `https://zhuanlan.zhihu.com/p/${e.target}`,
  "zhihu-author": `https://www.zhihu.com/people/${e.target}`,
})[e.type] ?? e.target;
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

function entryCard(e) {
  const scope = CONTENT_TYPES.includes(e.type) ? "content" : "author";
  const search = [e.id, e.title, e.target, e.submitted_by, TYPE_LABEL[e.type]].join(" ").toLowerCase();
  const rows = [
    ["依据", esc(REASON_LABEL[e.reason] ?? e.reason)],
    e.covers_until ? ["覆盖范围", `${esc(e.covers_until)} 及以前发布的内容`] : null,
    ["证据", `<ul>${e.evidence.map((ev) => `<li>${ext(ev.url, esc(ev.note || hostOf(ev.url)))}</li>`).join("")}</ul>`],
    e.ownership ? ["身份证明", e.ownership.method === "well-known"
      ? ext(new URL("/.well-known/aitext-detector.txt", targetUrl(e)).href, "站点 .well-known 文件")
      : ext(e.ownership.proof_url, "作者主页上的验证文字")] : null,
    ["提交", `${ext(`https://github.com/${e.submitted_by}`, esc(e.submitted_by))} · ${esc(e.submitted_at)}`],
    e.revoked ? ["撤销原因", `${esc(e.revoked.date)}：${esc(e.revoked.reason)}`] : null,
    e.note ? ["备注", esc(e.note)] : null,
  ].filter(Boolean);
  return `<li class="entry" id="${esc(e.id)}" data-type="${esc(e.type)}" data-scope="${scope}"${e.revoked ? " data-revoked" : ""} data-search="${esc(search)}">
  <span class="stamp${e.revoked ? " void" : ""}" aria-hidden="true">${e.revoked ? "已撤销" : "已核验"}</span>
  <div class="entry-head">
    <span class="type">${esc(TYPE_LABEL[e.type] ?? e.type)}</span>
    <a class="anchor" href="#${esc(e.id)}" aria-label="这条记录的链接">#${esc(e.id)}</a>
  </div>
  <h3>${ext(targetUrl(e), esc(e.title))}</h3>
  <dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
  <p class="files">${ext(`${GH}/blob/main/allowlist/entries/${e.id}.json`, "记录文件")} · ${ext(`${GH}/commits/main/allowlist/entries/${e.id}.json`, "修改历史")}</p>
</li>`;
}

// Under an empty list: what a record will look like. Greyed, marked as an example, and linking nowhere.
function sampleCard() {
  const rows = [["依据", "发布时间早于大语言模型普及"], ["证据", "2021 年的网页存档快照"], ["提交", "提交人的 GitHub 用户名 · 提交日期"]];
  return `<figure class="entry sample" data-scope="content" aria-label="示例记录，不是真实记录">
  <span class="stamp" aria-hidden="true">已核验</span>
  <div class="entry-head"><span class="type">知乎回答</span><span class="anchor">示例 · 不是真实记录</span></div>
  <h3>一篇 2021 年发布的知乎回答</h3>
  <dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
  <p class="files">记录文件 · 修改历史</p>
</figure>`;
}

// How a request is reviewed: the rules of allowlist/README.md (审核和撤销), sentence for sentence (test/allowlist.mjs
// holds the page to them), with the forms that go with them.
const REVIEW_ISSUE = `${GH}/issues/new?template=allowlist-review.yml`;
function reviewSection() {
  return `<section class="wrap review" id="review">
  <h2>审核怎么做</h2>
  <p class="muted">申请和审核都在 GitHub 上公开进行，任何人都可以查看。</p>
  <dl>
    <div><dt>只认能核对的证据</dt><dd>2022 年 11 月 30 日以前的存档快照、草稿的版本历史、手稿照片这类陌生人自己能核对的材料，或者作者本人按申请页的方法证明身份。只说“是我写的”、读者觉得像人写，或者检测分数低，都不能作为依据。</dd></div>
    <div><dt>通常一周内回复</dt><dd>维护者通常在一周内回复申请：收录、请你补充材料，或者说明为什么不收录。</dd></div>
    <div><dt>随时可以撤回</dt><dd>申请还没处理时，关闭自己提交的 Issue 就算撤回。已经收录的记录，作者本人可以填${ext(REVIEW_ISSUE, "撤回或复核表")}提一个 Issue 撤下。任何人发现记录有问题，都可以提 PR，给它加上 <code>revoked</code>。撤销的记录不会删除，标明“已撤销”和原因，历史保留在网站和 Git 里。</dd></div>
    <div><dt>可以申请第二人复核</dt><dd>不同意审核结果时，任何人都可以填${ext(REVIEW_ISSUE, "撤回或复核表")}，写明理由。有其他项目成员时，由没有参加第一次审核的成员复核；暂时没有时，会在 Issue 里说明。</dd></div>
    <div><dt>读者的 👍 只用来排顺序</dt><dd>觉得申请里的内容是人写的读者，可以给申请的 Issue 点 👍。👍 只用来安排审核的先后，不决定是否收录。</dd></div>
  </dl>
</section>`;
}

function allowlistPage(items, index) {
  const entries = items.map((i) => i.entry).sort((a, b) => (b.submitted_at > a.submitted_at ? 1 : b.submitted_at < a.submitted_at ? -1 : a.id < b.id ? -1 : 1));
  const revoked = entries.filter((e) => e.revoked).length;
  const options = Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
  return page({
    path: "allowlist/", title: "白名单 · 人乎（ZhiHuman）",
    description: "经过人工核验、有证据表明是人写的内容、作者和网站。扩展遇到它们会显示「已核验」。",
    body: `
<section class="wrap page-head">
  <p class="eyebrow">公开档案</p>
  <h1>白名单</h1>
  <p class="lead">这些内容有证据表明是人写的。Chrome 扩展和油猴版会把白名单中的内容标为「已核验」。作者和网站类的记录只覆盖核验日期及以前发布的内容。</p>
  <div class="aux">
    <span><b>${index.count}</b>条生效</span>
${revoked ? `    <span><b>${revoked}</b>条已撤销</span>\n` : ""}    <span><b>${esc(index.updated ?? "暂无")}</b>最近更新</span>
    <span><b>JSON</b><a href="../allowlist.json">下载名单</a></span>
  </div>
  <div class="cta"><a class="btn primary" href="../submit/">被误报了？申请核验 ${arrow}</a></div>
</section>
<section class="wrap">
  ${entries.length ? `<form class="filter" role="search" onsubmit="return false">
    <label class="sr" for="q">搜索</label>
    <input id="q" type="search" placeholder="搜索标题、网址、作者或 GitHub 用户名" autocomplete="off">
    <label class="sr" for="t">类型</label>
    <select id="t"><option value="">全部类型</option>${options}</select>
  </form>
  <p id="shown" class="fine" aria-live="polite"></p>
  <ol class="entries">${entries.map(entryCard).join("\n")}</ol>
  <p id="none" class="empty" hidden>没有符合条件的记录。</p>` : `<div class="empty"><p>名单里还没有记录。收录以后，每条记录会像下面的示例一样，写明内容链接、依据、证据和提交人，并附上修改历史。</p></div>
  ${sampleCard()}`}
</section>
${reviewSection()}`,
    scripts: entries.length ? '<script src="../assets/allowlist.js"></script>' : "",
  });
}

// ---- how to apply ----
function submitPage() {
  return page({
    path: "submit/", title: "申请核验 · 人乎（ZhiHuman）",
    description: "文章被误报为 AI 写作？提交证据，审核通过后收进白名单。",
    body: `
<section class="wrap page-head">
  <p class="eyebrow">白名单</p>
  <h1>申请核验</h1>
  <p class="lead">如果你能证明某篇内容是人写的，可以申请核验，通过后收进白名单。名单和每条申请都在 GitHub 上公开，任何人都可以查看和核对。</p>
</section>
<section class="wrap paths">
  <article class="path primary">
    <span class="tag">推荐 · 不需要会用 Git</span>
    <h2 class="card-title">填申请表</h2>
    <p>填好网址和证据，维护者审核后代你添加。在 Chrome 扩展的检测结果下方，可以直接打开预填了网址和标题的申请表。</p>
    <div>${ext(ISSUE, `打开申请表 ${arrow}`, "btn primary")}</div>
  </article>
  <article class="path">
    <span class="tag">会用 Git</span>
    <h2 class="card-title">提交 Pull Request</h2>
    <p>在 <code>allowlist/entries/</code> 里新建一个 JSON 文件。PR 上的自动检查会核对格式、重复记录和身份证明。</p>
    <div>${ext(`${GH}/blob/main/allowlist/README.md`, `查看文件格式 ${arrow}`, "btn")}</div>
  </article>
</section>
<section class="wrap prose">
  <h2><span class="n" aria-hidden="true">01</span>可以申请哪些内容</h2>
  <div class="table">
  <table>
    <thead><tr><th>类型</th><th>范围</th><th>谁可以申请</th></tr></thead>
    <tbody>
      <tr><td>知乎回答、知乎文章、网页</td><td>一篇具体的内容</td><td>任何人</td></tr>
      <tr><td>知乎作者</td><td>这位作者在核验日期及以前发布的回答和文章</td><td>作者本人</td></tr>
      <tr><td>网站</td><td>这个网站或栏目在核验日期及以前发布的文章</td><td>作者或站长本人</td></tr>
    </tbody>
  </table>
  </div>
  <p>作者和网站类的记录不覆盖之后发布的内容：那些内容照常检测，标记上会附带说明“作者已核验”。</p>

  <h2><span class="n" aria-hidden="true">02</span>什么证据有用</h2>
  <ul>
    <li><strong>发布时间早于大语言模型普及：</strong>2022 年 11 月 30 日（ChatGPT 发布）以前的存档快照，比如 ${ext("https://web.archive.org/", "Wayback Machine")}。</li>
    <li><strong>写作过程记录：</strong>草稿的版本历史、仓库提交记录、手稿照片。</li>
    <li><strong>作者本人申请：</strong>按下面的方法证明你就是作者。</li>
  </ul>
  <p>证据要能让陌生人自己核对。只说“这是我自己写的”不算证据。</p>

  <h2><span class="n" aria-hidden="true">03</span>证明身份</h2>
  <p>申请作者或网站类记录时需要证明身份，两种方式任选一种：</p>
  <ul>
    <li><strong>自己的域名：</strong>放一个 <code>/.well-known/aitext-detector.txt</code> 文件，里面写一行 <code>github: 你的GitHub用户名</code>。自动检查会读取这个文件。</li>
    <li><strong>个人主页：</strong>在知乎个人简介或博客的“关于”页上写 <code>aitext-detector:你的GitHub用户名</code>。由维护者人工确认，合并后可以删掉。</li>
  </ul>

  <h2><span class="n" aria-hidden="true">04</span>审核流程</h2>
  <ol class="steps">
    <li><span>提交申请表或 Pull Request。</span></li>
    <li><span>自动检查格式、重复记录和身份证明。</span></li>
    <li><span>维护者核对证据，合并即生效。</span></li>
    <li><span>网站发布新名单后，扩展会在下次同步时读取它。</span></li>
  </ol>
  <p>如果发现某条记录有问题，任何人都可以提 Pull Request 撤销它。撤销的记录保留在名单里，并标明原因。审核标准、回复时间、怎样撤回和申请复核，见白名单页的<a href="../allowlist/#review">审核怎么做</a>。</p>
  <p class="fine">核验只说明“有证据表明这篇是人写的”，不代表对内容质量或观点的认可。</p>
</section>`,
  });
}

function notFound() {
  return page({ path: "404", up: BASE, title: "找不到页面 · 人乎（ZhiHuman）", description: "找不到页面", body: `
<section class="wrap page-head">
  <p class="eyebrow">404</p>
  <h1>找不到这个页面</h1>
  <p class="lead">链接可能已经失效。可以去<a href="${BASE}">首页</a>、<a href="${BASE}install/">安装</a>或<a href="${BASE}changelog/">更新记录</a>，也可以${ext(`${GH}/issues`, "到 GitHub 反馈失效的链接 ↗")}。</p>
</section>` });
}

// The policy text lives in site/privacy.html; the Chrome Web Store listing links to /privacy/.
function changelogPage() {
  // Versions after the newest release (site/roadmap.json, the same source as the version on the home page) are
  // written but not out yet: they are listed, marked, until the release exists.
  const out = RELEASED.slice(1);
  if (!CHANGELOG.some((e) => e.version === out)) throw Error(`src/changelog.js has no entry for the released ${RELEASED}`);
  const pending = (e) => compareVersions(e.version, out) > 0;
  return page({
    path: "changelog/", title: "更新记录 · 人乎（ZhiHuman）",
    description: "人乎（ZhiHuman）每个版本改了什么。",
    body: `
<section class="wrap page-head guide-head">
  <h1>更新记录</h1>
  <p class="lead">0.12.3 以来每个版本改了什么。更早的版本和安装包在 ${ext(`${GH}/releases`, "GitHub 的发布页")}。</p>
  <p class="muted">新版本先列在这里，标为「尚未发布」，随后发布到 GitHub 和 Chrome 商店。商店需要审核，通常会晚几天。目前最新的发布版是 ${ext(`${GH}/releases/tag/${RELEASED}`, esc(RELEASED))}。</p>
</section>
<section class="wrap prose guide-body">
${CHANGELOG.map((e) => `  <h2 id="v${esc(e.version)}">${esc(e.version)} <small>${esc(e.date)}</small>${pending(e) ? ' <span class="unreleased">尚未发布</span>' : ""}</h2>
  <ul>${e.items.map((i) => `<li>${esc(i.text)}</li>`).join("")}</ul>`).join("\n")}
</section>`,
  });
}
function privacyPage() {
  return page({
    path: "privacy/", title: "隐私政策 · 人乎（ZhiHuman）",
    description: "人乎（ZhiHuman）处理哪些数据、保存在哪里、会连接哪些外部服务。",
    body: `
<section class="wrap page-head guide-head">
  <h1>隐私政策</h1>
</section>
<section class="wrap prose guide-body policy">
${readFileSync(join(ROOT, "site", "privacy.html"), "utf8")}
</section>`,
  });
}

export function buildSite(out) {
  const items = loadEntries();
  const problems = validateAll(items);
  if (problems.length) throw new Error(`allowlist has ${problems.length} problem(s); run node scripts/allowlist.mjs check`);
  const index = buildIndex(items);
  const publishingDocs = resolve(out) === DOCS;
  if (!publishingDocs) rmSync(out, { recursive: true, force: true });
  for (const d of ["assets", "allowlist", "submit", "privacy", "changelog", "roadmap", "install/chrome", "install/firefox", "install/tampermonkey", "install/dsh", "install/macos"]) mkdirSync(join(out, d), { recursive: true });
  // Nothing refers to this file any more (the drawing is inline). It stays for one release: a stylesheet cached from
  // the previous one still asks for it.
  copyFileSync(join(ROOT,"site","ink.svg"),join(out,"assets","ink.svg"));
  writeFileSync(join(out, "index.html"), home());
  writeFileSync(join(out, "roadmap/index.html"), roadmapPage());
  writeFileSync(join(out, "install/index.html"), installIndex());
  writeFileSync(join(out, "install/chrome/index.html"), chromeGuide());
  writeFileSync(join(out, "install/firefox/index.html"), firefoxGuide());
  writeFileSync(join(out, "install/tampermonkey/index.html"), tampermonkeyGuide());
  writeFileSync(join(out, "install/dsh/index.html"), dshGuide());
  writeFileSync(join(out, "install/macos/index.html"), macosGuide());
  writeFileSync(join(out, "allowlist", "index.html"), allowlistPage(items, index));
  writeFileSync(join(out, "submit", "index.html"), submitPage());
  writeFileSync(join(out, "privacy", "index.html"), privacyPage());
  writeFileSync(join(out, "changelog", "index.html"), changelogPage());
  writeFileSync(join(out, "404.html"), notFound());
  writeFileSync(join(out, "allowlist.json"), JSON.stringify(index));
  copyFileSync(join(ROOT, "allowlist", "schema.json"), join(out, "allowlist", "schema.json"));
  copyFileSync(join(ROOT, "site", "site.css"), join(out, "assets", "site.css"));
  copyFileSync(join(ROOT, "site", "allowlist.js"), join(out, "assets", "allowlist.js"));
  copyFileSync(join(ROOT, "site", "install.js"), join(out, "assets", "install.js"));
  copyFileSync(join(ROOT, "site", "progress.js"), join(out, "assets", "progress.js"));
  copyFileSync(join(ROOT, "static", "icons", "icon.svg"), join(out, "assets", "icon.svg"));
  copyFileSync(join(DOCS, "zhihu-question.png"), join(out, "assets", "zhihu-question.png"));
  copyFileSync(join(DOCS, "zhihu-hero.jpg"), join(out, "assets", "zhihu-hero.jpg"));
  if (!publishingDocs) {
    for (const { image } of roadmap.platforms) copyFileSync(join(DOCS, "assets", image), join(out, "assets", image));
    // Everything else GitHub Pages serves from docs/, so that both hosts answer the same paths.
    for (const path of ["detector", "downloads", "zhihu-hero.jpg", "zhihu-hero-en.jpg", "zhihu-question.png"]) {
      if (existsSync(join(DOCS, path))) cpSync(join(DOCS, path), join(out, path), { recursive: true });
    }
  }
  return index;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = resolve(process.argv[2] ?? join(ROOT, "_site"));
  const index = buildSite(out);
  if (out === DOCS) syncRoadmapDocs(ROOT, GH, CANONICAL.href);
  console.log(`site written to ${out} (${index.count} allowlist entries)`);
}
