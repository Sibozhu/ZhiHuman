import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const roadmap = JSON.parse(readFileSync(new URL("../site/roadmap.json", import.meta.url), "utf8"));
// Use the publication day as printed by the source, independent of the build machine's timezone.
export const about = JSON.parse(readFileSync(new URL("../site/about.json", import.meta.url), "utf8"));
for (const { url, published } of about) {
  if (new URL(url).protocol !== "https:") throw Error("site/about.json requires HTTPS links");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(published) || !Number.isFinite(Date.parse(published)) ||
      new Date(published).toISOString().slice(0, 10) !== published) {
    throw Error(`site/about.json: invalid publication date for ${url}`);
  }
}
about.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.published.localeCompare(a.published));
export const publicationDate = day => day.replaceAll("-", ".");

export function updateLink(update, github) {
  if (update.kind === "release") return { label: update.ref, href: github + "/releases/tag/" + update.ref };
  return { label: "PR #" + update.ref, href: github + "/pull/" + update.ref };
}

function newIssue(github, title, body) {
  return github + "/issues/new?" + new URLSearchParams({ title, body });
}

export function recommendLink(github) {
  return newIssue(github, "平台适配建议 · ", "平台与页面类型\n\n公开样本链接\n\n希望在哪看到标记\n\n是否愿意认领");
}

export function sampleLink(github) {
  return newIssue(github, "语种评测 · ", "语种\n\n公开样本链接\n\n文体和大致写作时间");
}

const begin = "<!-- roadmap:begin -->";
const end = "<!-- roadmap:end -->";

function readmeProgress(language, github, site) {
  const zh = language === "zh";
  const cells = roadmap.platforms.map((platform) => {
    const text = platform[language];
    const file = "docs/assets/" + platform.image;
    const guide = zh ? "使用说明" : "Usage guide";
    return `**${text.name}**　${text.scope} [${guide}](#${text.guide})\n\n[![${text.alt}](${file})](${file})\n`;
  });
  const news = roadmap.updates.map((update) => {
    const link = updateLink(update, github);
    const status = update.kind === "release" ? (zh ? "已发布" : "Released") : (zh ? "已提 PR" : "Pull request");
    return "| " + status + " | " + update[language].title + " | [" + link.label + "](" + link.href + ") |";
  });
  const tasks = roadmap.tasks.map((task) =>
    "[" + (zh ? task.name : task.englishName) + "](" + github + "/issues/" + task.issue + ")").join(" · ");

  return [
    begin,
    ...(zh ? [
      "## 了解人乎", "",
      ...about.map(({ title, url, author, source, published }) =>
        `- [${title}](${url})　<sub>${author} · ${source} · ${publicationDate(published)}</sub>`),
      "",
    ] : []),
    zh ? "## 已适配的平台" : "## Supported platforms",
    "",
    zh ? "下图为界面重绘，内容与分数均为示例。点击图片可放大。" :
      "Illustrations use fictional content and example scores. Select an image to enlarge it.",
    "",
    ...cells,
    zh ? "**怎么看标签？** 从排队到检测结束，三个圆点持续起伏。悬停可看进度。`67% AI…` 是初步分数，还会更新。`仅开头 67% AI` 表示检测中断，分数只覆盖开头。" :
      "**Reading the badges** · The dots move continuously through queuing, reading and inference. Hover for progress. A score like `67% AI…` is provisional. If processing stops early, `仅开头 67% AI` covers only the opening portion.",
    "",
    zh ? "## 平台与语种进展" : "## Platform and language progress",
    "",
    zh ? "| 状态 | 条目 | 进展 |" : "| Status | Work | Progress |",
    "| --- | --- | --- |",
    ...news,
    (zh ? "| 待认领 | 公开单篇适配 | " : "| Help wanted | Support public article pages | ") + tasks + " |",
    (zh ? "| 待评测 | 英文误报评测 | [提供样本]" : "| Evaluation | English false-positive testing | [Share samples]") +
      "(" + github + "/issues/" + roadmap.englishIssue + ") |",
    "",
    zh ? "当前提供中文检测。英文检测暂时关闭，欢迎提供可公开复测的英文及其他语种样本。" :
      "Detection currently supports Chinese. English detection is paused while we evaluate false positives. Public samples in English and other languages are welcome.",
    "",
    zh ? "[完整路线图](ROADMAP.md) · [查看官网进度](" + site + "roadmap/)" :
      "[Full roadmap in Chinese](ROADMAP.md) · [Progress on the project website](" + site + "roadmap/)",
    end,
  ].join("\n");
}

function fullRoadmap(github, site) {
  const supported = roadmap.platforms.map(({ zh }) => zh.name).join("、");
  const updates = roadmap.updates.map((update) => {
    const link = updateLink(update, github);
    return "- **" + update.zh.title + "。** " + update.zh.detail + " [" + link.label + "](" + link.href + ")";
  });
  const tasks = roadmap.tasks.map((task) =>
    "| " + task.name + " | " + task.scope + " | [#" + task.issue + "](" + github + "/issues/" + task.issue + ") |");
  const candidates = roadmap.candidates.map(({ name, scope, issue }) => {
    const link = issue ? " [Issue #" + issue + "](" + github + "/issues/" + issue + ")" : "";
    return "- **" + name + "** · " + scope + link;
  });
  return [
    "<!-- 此文件由 site/roadmap.json 生成。更新后运行 npm run site:docs。 -->",
    "# 适配路线图",
    "",
    "人乎目前已适配" + supported + "。[已适配范围与截图](README.md#已适配的平台) · [官网进度](" + site + "roadmap/)",
    "",
    "## 最近进展",
    "",
    ...updates,
    "",
    "## 近期可认领",
    "",
    "欢迎在 Issue 里留言认领。可以先提供公开页面样本和期望的标签位置，也可以提交正文提取或页面测试的 PR。首批从公开单篇开始，再根据实测评估列表标记。",
    "",
    "| 平台 | 第一份 PR 的范围 | Issue |",
    "| --- | --- | --- |",
    ...tasks,
    "",
    "## 候选平台",
    "",
    ...candidates,
    "",
    "欢迎带公开页面样本，说明你希望在哪里看到标记。[推荐或认领候选平台](" + recommendLink(github) + ")",
    "",
    "## 语种计划",
    "",
    "当前提供中文检测。英文检测暂时关闭，下一步是补误报评测。欢迎附上公开来源、文体和大致写作时间。[提供英文评测样本](" + github + "/issues/" + roadmap.englishIssue + ") · [提供其他语种样本](" + sampleLink(github) + ")",
    "",
  ].join("\n");
}

// Switch published on only after the public store lists this CRX, then run npm run site:docs.
// The version on Microsoft Edge Add-ons can lag behind the GitHub ZIP.
export function edgeListing({ id, published } = roadmap.edgeStore) {
  if (!/^[a-p]{32}$/.test(id) || typeof published !== "boolean") throw Error("Invalid Edge listing");
  return published ? "https://microsoftedge.microsoft.com/addons/detail/" + id : "";
}

export function edgeBadge(lang, site, store = roadmap.edgeStore) {
  const listing = edgeListing(store);
  const label = "Microsoft Edge Add-ons";
  const status = lang === "zh" ? "待上架" : "Coming soon";
  const data = "https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/" + store.id;
  const badge = listing
    ? "badge/dynamic/json?url=" + encodeURIComponent(data) + "&query=%24.version&prefix=v&label=Microsoft%20Edge%20Add-ons&color=087f83&style=flat-square&cacheSeconds=300"
    : "badge/Microsoft%20Edge%20Add--ons-" + encodeURIComponent(status) + "-64748b?style=flat-square";
  return '<a href="' + (listing || site + "install/edge/") + '"><img src="https://img.shields.io/' +
    badge + '" alt="' + label + (listing ? "" : " · " + status) + '"></a>';
}

export function syncRoadmapDocs(root, github, site) {
  for (const [file, lang] of [["README.md", "zh"], ["README.en.md", "en"]]) {
    const path = join(root, file);
    const text = readFileSync(path, "utf8").replace(/<!-- edge:begin -->.*?<!-- edge:end -->/,
      "<!-- edge:begin -->" + edgeBadge(lang, site) + "<!-- edge:end -->");
    const startIndex = text.indexOf(begin);
    const endIndex = text.indexOf(end);
    if (startIndex < 0 || endIndex < startIndex) throw new Error(file + " is missing its roadmap markers");
    writeFileSync(path, text.slice(0, startIndex) + readmeProgress(lang, github, site) + text.slice(endIndex + end.length));
  }
  writeFileSync(join(root, "ROADMAP.md"), fullRoadmap(github, site));
}
