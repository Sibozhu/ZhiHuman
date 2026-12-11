// Build the project website for GitHub Pages, including guides and the reviewed allowlist.
//
//   node scripts/site.mjs [outdir]     (default _site)
//
// Static HTML with relative links, so it works at sibozhu.github.io/ZhiHuman/ and on a custom domain.
// It also publishes allowlist.json, which the extension downloads at most once a day.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildIndex, loadEntries, validateAll } from "./allowlist.mjs";
import { CONTENT_TYPES, REASON_LABEL, TYPE_LABEL } from "../src/allowlist.js";
import { CHANGELOG } from "../src/changelog.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = join(ROOT, "docs");
const REPO = process.env.REPO || "Sibozhu/ZhiHuman";
const GH = `https://github.com/${REPO}`;
const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const ZIP = `${GH}/releases/download/v${version}/zhihuman-chrome.zip`;
const FIREFOX_ZIP = `${GH}/releases/download/v${version}/zhihuman-firefox.zip`;
const CHROME_STORE = "https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio";
const ISSUE = `${GH}/issues/new?template=allowlist.yml`;
const [owner, repoName] = REPO.split("/");
const BASE = process.env.SITE_BASE || `/${repoName}/`;
const SITE = new URL((process.env.SITE_URL || `https://${owner.toLowerCase()}.github.io${BASE}`).replace(/\/?$/, "/"));
const SCRIPT_FILE = "downloads/zhihuman-zhihu.user.js";
const DSH_FILE = "downloads/zhihuman-dsh.tgz";
const SCRIPT_URL = new URL(SCRIPT_FILE, SITE).href;
const DSH_URL = new URL(DSH_FILE, SITE).href;
const dshVersion = JSON.parse(readFileSync(join(ROOT, "integrations/dsh/package.json"), "utf8")).engines.dsh;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ext = (href, text, cls = "") => `<a${cls ? ` class="${cls}"` : ""} href="${esc(href)}" target="_blank" rel="noopener">${text}</a>`;
const arrow = '<span class="arrow" aria-hidden="true">→</span>';

const NAV = [["", "首页"], ["#other-installs", "安装"], ["allowlist/", "白名单"], ["submit/", "申请加入白名单"]];
function page({ path, title, description, body, scripts = "", up = "../".repeat(path.split("/").filter(Boolean).length) || "./" }) {
  const nav = NAV.map(([p, label]) => `<a href="${up}${p}"${p === path ? ' aria-current="page"' : ""}>${label}</a>`).join("");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#f4efe4" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#10141b" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${up}assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${up}assets/site.css">
</head>
<body>
<header class="top">
  <div class="wrap top-in">
    <a class="brand" href="${up}"><img src="${up}assets/icon.svg" width="28" height="28" alt=""><span>人乎（ZhiHuman）</span></a>
    <nav aria-label="网站导航">${nav}${ext(GH, "GitHub", "gh")}</nav>
  </div>
</header>
<main>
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

function home() {
  return page({
    path: "", title: "人乎（ZhiHuman） · 在浏览器本地查看 AI 写作信号",
    description: "人乎在浏览器本地查看 AI 写作信号。可使用 Chrome 扩展、Firefox 版、油猴脚本或 DeepSeek Harness Web 插件。",
    body: `
<section class="wrap install-overview" id="other-installs" aria-label="安装方式">
  <h1>在本机查看 AI 写作信号</h1>
  <p class="lead">模型在浏览器里运行，文字留在本机。</p>
  <div class="install-grid">
    <article class="install-card">
      <h2>Chrome 扩展 <span class="channel-version">v${esc(version)}</span></h2>
      <p>检测网页、选区和知乎回答。</p>
      <div class="install-actions">${chromeStoreButton()}</div>
      <a class="install-secondary" href="install/chrome/">Chrome 安装与使用指南</a>
    </article>
    <article class="install-card">
      <h2>Firefox <span class="channel-version">v${esc(version)}</span></h2>
      <p>检测网页、选区和知乎回答。需临时载入。</p>
      <div class="install-actions"><a class="btn" href="install/firefox/">查看 Firefox 安装步骤 ${arrow}</a></div>
      <a class="install-secondary" href="${esc(FIREFOX_ZIP)}">下载 Firefox 安装包</a>
    </article>
    <article class="install-card">
      <h2>油猴 <span class="channel-name">Tampermonkey</span></h2>
      <p>已有油猴，刷知乎时逐条标记回答。</p>
      <div class="install-actions"><a class="btn" href="install/tampermonkey/">查看脚本导入步骤 ${arrow}</a></div>
      <a class="install-secondary" href="${SCRIPT_FILE}" download>下载脚本文件</a>
    </article>
    <article class="install-card">
      <h2>DSH Web</h2>
      <p>在 DSH 面板检测粘贴文字。</p>
      <div class="install-actions"><a class="btn" href="install/dsh/">查看 DSH 安装命令 ${arrow}</a></div>
      <a class="install-secondary" href="${DSH_FILE}" download>下载 DSH 安装包</a>
    </article>
  </div>
  <p class="fine install-note">首次准备模型需下载约 653 MB。</p>
</section>

<section class="wrap section">
  <div class="section-head">
    <h2>在知乎逐条查看回答标记</h2>
    <p class="lead">列表页的标记在标题右侧，问题页的标记在回答的作者信息下方。滚动时会检测新加载的回答。</p>
  </div>
  <figure class="frame">
    <img class="demo" src="assets/zhihu-hero.jpg" width="1600" height="1000" alt="注意力很贵，不如留给人写的文字。人乎在知乎列表的每个标题旁显示 AI 写作信号的标记，并在回答正文里逐句高亮" loading="lazy">
    <figcaption>图中的界面和回答是演示样例。<a href="assets/zhihu-question.png">查看 Chrome 扩展的实测截图</a></figcaption>
  </figure>
</section>

<section class="wrap section split">
  <div>
    <h2>怎么读检测结果</h2>
    <p>卡片上的百分比表示有 AI 写作信号的句子占已检测文字的比例。少于 200 字会显示「字数不足」。检测可能误报或漏报，结果仅供阅读参考。</p>
  </div>
  <div>
    <h2>内容被误报了？</h2>
    <p>有写作记录等可核对的证据时，可以<a href="submit/">申请加入白名单</a>。审核通过的内容会标为「已核验」。</p>
    <a href="allowlist/">查看白名单</a>
  </div>
</section>`,
  });
}

function copyBox(id, text, label) {
  return `<div class="copy-box">
    <pre id="${id}"><code>${esc(text)}</code></pre>
    <div class="copy-actions"><button class="btn" type="button" data-copy="${id}" hidden>${label}</button><span class="copy-status" role="status"></span></div>
  </div>`;
}

function installGuide({ channel, title, intro, actions = "", body, copy = false }) {
  return page({
    path: `install/${channel}/`, title: `${title} · 人乎（ZhiHuman）`,
    description: intro,
    body: `
<section class="wrap page-head guide-head">
  <a class="guide-back" href="../../#other-installs">← 所有安装方式</a>
  <h1>${title}</h1>
  <p class="lead">${intro}</p>
  ${actions ? `<div class="install-actions">${actions}</div>` : ""}
</section>
<section class="wrap prose guide-body">
${body}
</section>`,
    scripts: copy ? '<script src="../../assets/install.js" defer></script>' : "",
  });
}

function chromeGuide() {
  return installGuide({
    channel: "chrome", title: "安装 Chrome 扩展",
    intro: "需要 Chrome 121 或更新版本。",
    actions: `${chromeStoreButton()}<a href="#manual-install">手动安装 ZIP</a>`,
    body: `
  <h2>从 Chrome 商店安装</h2>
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
  <h2>讨论页</h2>
  <p>在 OpenReview 的论文页点<strong>检测当前页面</strong>，投稿正文、每份 review、每条回复会分开检测并各自汇总。不足 200 字的发言不检测。</p>

  <h2>PDF 和论文</h2>
  <p>在 Chrome 里打开 PDF（比如 arXiv 论文），点工具栏的人乎图标，再点<strong>检测当前页面</strong>。侧边栏读取整个 PDF（最多前 80 页），略过页眉页脚、公式、表格和参考文献后检测，结果只显示在侧边栏。网页里嵌入的 PDF 预览也能检测。电脑上的 PDF 可以点<strong>打开 PDF</strong>或拖进侧边栏。arXiv 的 HTML 全文按网页检测，可以在网页里高亮。</p>

  <h2>在知乎浏览</h2>
  <p>模型准备好后，推荐页、搜索结果和问题页会逐条标记新显示的内容，不用开着侧边栏。模型在后台运行，十分钟没有检测就释放占用的内存。只想在侧边栏打开时检测，可以在侧边栏关闭<strong>侧边栏关闭时也检测</strong>。</p>
  <p>在侧栏开启<strong>在网页中高亮</strong>后，点<strong>阅读全文</strong>展开一条已检测的回答，有 AI 信号的句子会自动高亮。回答已展开时，点检测标记即可高亮，再点一次取消。长回答的标记只看开头约 2400 字，点击后会多检测一段。</p>
  <p>少于 200 字会显示「字数不足」。还没下载模型时，标记显示「下载模型」，点它会打开侧边栏。</p>

  <h2 id="manual-install">手动安装 ZIP</h2>
  <ol>
    <li>下载<a href="${esc(ZIP)}">扩展安装包 v${esc(version)}</a>并解压。</li>
    <li>在地址栏打开 <code>chrome://extensions</code>，开启<strong>开发者模式</strong>。</li>
    <li>点<strong>加载已解压的扩展程序</strong>，选择解压出的 <code>dist/</code> 文件夹，然后按<a href="#first-use">首次使用</a>准备模型。</li>
  </ol>

  <h2>更新扩展</h2>
  <p>商店版由 Chrome 自动检查更新，并在扩展空闲时安装。</p>
  <p>手动安装版更新时，把新版 <code>dist/</code> 放到原安装目录，在 <code>chrome://extensions</code> 重新加载扩展，再刷新已打开的知乎页面。</p>`,
  });
}

function firefoxGuide() {
  return installGuide({
    channel: "firefox", title: "安装 Firefox 版",
    intro: "需要 Firefox 128 或更新版本。Firefox 版还没有上架附加组件商店，用临时载入的方式安装。",
    actions: `<a class="btn primary" href="${esc(FIREFOX_ZIP)}">下载 Firefox 安装包 v${esc(version)} ${arrow}</a>`,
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

function allowlistPage(items, index) {
  const entries = items.map((i) => i.entry).sort((a, b) => (b.submitted_at > a.submitted_at ? 1 : b.submitted_at < a.submitted_at ? -1 : a.id < b.id ? -1 : 1));
  const revoked = entries.filter((e) => e.revoked).length;
  const options = Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
  return page({
    path: "allowlist/", title: "白名单 · 人乎（ZhiHuman）",
    description: "经过人工核验、有证据表明是人写的内容、作者和网站。扩展遇到它们会显示「已核验」。",
    body: `
<section class="wrap page-head">
  <p class="kicker rise" style="--i:0">公开档案</p>
  <h1 class="rise" style="--i:1">白名单</h1>
  <p class="lead rise" style="--i:2">这些内容有证据表明是人写的。Chrome 扩展和油猴版会把白名单中的内容标为「已核验」。作者和网站类的记录只覆盖核验日期及以前发布的内容。</p>
  <div class="stats rise" style="--i:3">
    <div class="stat"><b>${index.count}</b><span>条生效</span></div>
${revoked ? `    <div class="stat"><b>${revoked}</b><span>条已撤销</span></div>` : ""}
    <div class="stat"><b>${esc(index.updated ?? "—")}</b><span>最近更新</span></div>
    <div class="stat"><b>JSON</b><a href="../allowlist.json">下载名单</a></div>
  </div>
  <div class="cta rise" style="--i:4"><a class="btn primary" href="../submit/">申请加入白名单 ${arrow}</a></div>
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
  <p id="none" class="empty" hidden>没有符合条件的记录。</p>` : `<div class="empty"><p>名单里还没有记录。如果你的文章被误判，<a href="../submit/">可以申请加入白名单</a>。</p></div>`}
</section>`,
    scripts: entries.length ? '<script src="../assets/allowlist.js"></script>' : "",
  });
}

// ---- how to apply ----
function submitPage() {
  return page({
    path: "submit/", title: "申请加入白名单 · 人乎（ZhiHuman）",
    description: "文章被误判为 AI 写作？提交证据，审核通过后收进白名单。",
    body: `
<section class="wrap page-head">
  <p class="kicker rise" style="--i:0">误报申诉</p>
  <h1 class="rise" style="--i:1">申请加入白名单</h1>
  <p class="lead rise" style="--i:2">如果你能证明某篇内容是人写的，可以申请收进白名单。名单和每条申请都在 GitHub 上公开，任何人都可以查看和核对。</p>
</section>
<section class="wrap paths">
  <article class="path primary rise" style="--i:3">
    <span class="tag">推荐 · 不需要会用 Git</span>
    <h2>填申请表</h2>
    <p>填好网址和证据，维护者审核后代你添加。在 Chrome 扩展的检测结果下方，可以直接打开预填了网址和标题的申请表。</p>
    <div>${ext(ISSUE, `打开申请表 ${arrow}`, "btn primary")}</div>
  </article>
  <article class="path rise" style="--i:4">
    <span class="tag">会用 Git</span>
    <h2>提交 Pull Request</h2>
    <p>在 <code>allowlist/entries/</code> 里新建一个 JSON 文件。PR 上的自动检查会核对格式、重复记录和身份证明。</p>
    <div>${ext(`${GH}/blob/main/allowlist/README.md`, `查看文件格式 ${arrow}`, "btn")}</div>
  </article>
</section>
<section class="wrap prose">
  <h2><span class="n">01</span>可以申请哪些内容</h2>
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

  <h2><span class="n">02</span>什么证据有用</h2>
  <ul>
    <li><strong>发布时间早于大语言模型普及：</strong>2022 年 11 月 30 日（ChatGPT 发布）以前的存档快照，比如 ${ext("https://web.archive.org/", "Wayback Machine")}。</li>
    <li><strong>写作过程记录：</strong>草稿的版本历史、仓库提交记录、手稿照片。</li>
    <li><strong>作者本人申请：</strong>按下面的方法证明你就是作者。</li>
  </ul>
  <p>证据要能让陌生人自己核对。只说“这是我自己写的”不算证据。</p>

  <h2><span class="n">03</span>证明身份</h2>
  <p>申请作者或网站类记录时需要证明身份，两种方式任选一种：</p>
  <ul>
    <li><strong>自己的域名：</strong>放一个 <code>/.well-known/aitext-detector.txt</code> 文件，里面写一行 <code>github: 你的GitHub用户名</code>。自动检查会读取这个文件。</li>
    <li><strong>个人主页：</strong>在知乎个人简介或博客的“关于”页上写 <code>aitext-detector:你的GitHub用户名</code>。由维护者人工确认，合并后可以删掉。</li>
  </ul>

  <h2><span class="n">04</span>审核流程</h2>
  <ol class="steps">
    <li><span>提交申请表或 Pull Request。</span></li>
    <li><span>自动检查格式、重复记录和身份证明。</span></li>
    <li><span>维护者核对证据，合并即生效。</span></li>
    <li><span>网站发布新名单后，扩展会在下次同步时读取它。</span></li>
  </ol>
  <p>如果发现某条记录有问题，任何人都可以提 Pull Request 撤销它。撤销的记录保留在名单里，并标明原因。</p>
  <p class="fine">核验只说明“有证据表明这篇是人写的”，不代表对内容质量或观点的认可。</p>
</section>`,
  });
}

function notFound() {
  return page({ path: "404", up: BASE, title: "找不到页面 · 人乎（ZhiHuman）", description: "找不到页面", body: `
<section class="wrap page-head">
  <p class="kicker">404</p>
  <h1>找不到这个页面</h1>
  <p class="lead">链接可能已经失效。可以回到<a href="${BASE}">首页</a>，或者查看<a href="${BASE}allowlist/">白名单</a>。</p>
</section>` });
}

// The policy text lives in site/privacy.html; the Chrome Web Store listing links to /privacy/.
function changelogPage() {
  return page({
    path: "changelog/", title: "更新记录 · 人乎（ZhiHuman）",
    description: "人乎（ZhiHuman）每个版本改了什么。",
    body: `
<section class="wrap page-head guide-head">
  <h1>更新记录</h1>
  <p class="lead">0.12.3 以来每个版本改了什么。更早的版本和安装包在 ${ext(`${GH}/releases`, "GitHub 的发布页")}。</p>
</section>
<section class="wrap prose guide-body">
${CHANGELOG.map((e) => `  <h2 id="v${esc(e.version)}">${esc(e.version)} <small>${esc(e.date)}</small></h2>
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
  for (const d of ["assets", "allowlist", "submit", "privacy", "changelog", "install/chrome", "install/firefox", "install/tampermonkey", "install/dsh"]) mkdirSync(join(out, d), { recursive: true });
  writeFileSync(join(out, "index.html"), home());
  writeFileSync(join(out, "install/chrome/index.html"), chromeGuide());
  writeFileSync(join(out, "install/firefox/index.html"), firefoxGuide());
  writeFileSync(join(out, "install/tampermonkey/index.html"), tampermonkeyGuide());
  writeFileSync(join(out, "install/dsh/index.html"), dshGuide());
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
  copyFileSync(join(ROOT, "static", "icons", "icon.svg"), join(out, "assets", "icon.svg"));
  copyFileSync(join(DOCS, "zhihu-question.png"), join(out, "assets", "zhihu-question.png"));
  copyFileSync(join(DOCS, "zhihu-hero.jpg"), join(out, "assets", "zhihu-hero.jpg"));
  if (!publishingDocs) {
    for (const path of ["detector", "downloads"]) {
      if (existsSync(join(DOCS, path))) cpSync(join(DOCS, path), join(out, path), { recursive: true });
    }
  }
  return index;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = resolve(process.argv[2] ?? join(ROOT, "_site"));
  const index = buildSite(out);
  console.log(`site written to ${out} (${index.count} allowlist entries)`);
}
