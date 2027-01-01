// What changed in each version, newest first. This file is the one source: the card in the side panel after an
// update, the mark on the toolbar icon, the notes of the GitHub release (scripts/release-notes.mjs) and the page
// on the website are all made from it. It starts at 0.12.3; the version being released must have an entry
// (test/changelog.mjs checks).
//
//   kind  "action"   the reader has to do something before the extension works as before: icon marked "!"
//         "feature"  something new worth pointing out: icon marked "新"
//         "fix"      small corrections: listed in the history only, no mark and no card
//   items one line each, in the reader's words, at most three per version. An item may carry `action`, a button
//         in the card: "bili" switches the Bilibili badges on.
// Explicit exceptions keep an accidental missing entry a release failure.
export const quietRelease = version => version === "1.10.0" || version === "1.11.0" || version === "1.11.1" || version === "1.12.0" || version === "1.12.1" || version === "1.13.0";
export const CHANGELOG = [
  { version: "1.9.0", date: "2026-12-30", kind: "feature", items: [
    { text: "官网认出已启用的人乎时，首页会显示「欢迎回来，老朋友。」和更新记录入口。" },
    { text: "开启相应分享后，使用统计和帖子分享会分别汇总北京时间每分钟的次数，了解大家常在哪些时段使用人乎。单条帖子不标注检测时刻。" },
  ] },
  { version: "1.8.1", date: "2026-12-21", kind: "feature", items: [
    { text: "在设置的「哔哩哔哩」下，可以隐藏分数前的「字幕」。默认显示，检测范围和 B 站的「含 AI」标注保持不变。", chromium: true },
    { text: "修复使用统计满一批后，后续检测可能漏记的问题。新记录会另存到下一批，发送频率和分享设置保持不变。" },
  ] },
  { version: "1.8.0", date: "2026-12-20", kind: "feature", items: [
    { text: "在设置里一键复制诊断信息，排查模型、授权或回传问题。只复制到剪贴板。" },
    { text: "使用统计和帖子分享可以分别开关、分别发送。帖子分享默认关闭，旧选择不自动扩大范围。" },
    { text: "使用统计增加插件和模型版本、活跃日间隔。检测较多时可提前汇总，每 24 小时最多多发一批。" },
  ] },
  { version: "1.7.0", date: "2026-12-19", kind: "feature", items: [
    { text: "开启使用统计后，新批次会附上浏览器类别，方便按客户端比较检测情况。" },
    { text: "Firefox 商店版遵循浏览器的数据授权。分享帖子信息仍需单独开启，可在侧边栏随时关闭。" },
  ] },
  { version: "1.6.1", date: "2026-12-19", kind: "fix", items: [
    { text: "B 站播放页的申诉按钮优先在字幕分数右侧展开，右侧放不下时才向左展开。", chromium: true },
  ] },
  { version: "1.6.0", date: "2026-12-19", kind: "feature", items: [
    { text: "检测模型升级到人乎 0.9。已装好旧模型时，扩展会在后台自动更新。可以在侧边栏查看进度或暂停。" },
    { text: "B 站分数前加了「字幕」，只衡量字幕文字的 AI 写作信号。" },
    { text: "视频标注含 AI 时，优先显示红色「B 站标注 · 含 AI」。悬停可看字幕实测分。播放页的标记移到播放量旁，悬停可申诉。", chromium: true },
  ] },
  { version: "1.5.0", date: "2026-12-19", kind: "feature", items: [
    { text: "安装后可以从引导页直接去常看的站点。模型下载进度仍在侧边栏。" },
    { text: "Chrome 和 Edge 的「一键授权」可同时开启知乎专栏和 B 站封面标记。也可以稍后再说。", chromium: true },
    { text: "已开启 B 站标记但缺少部分站点权限时，工具栏会显示「缺」。点开侧边栏补齐授权，已打开的个人空间和搜索页无需刷新。", chromium: true },
  ] },
  { version: "1.4.1", date: "2026-12-19", kind: "fix", items: [
    { text: "提前回传随「分享使用统计」一起开关。分享帖子信息仍需单独同意。" },
  ] },
  { version: "1.4.0", date: "2026-12-19", kind: "feature", items: [
    { text: "「分享使用统计」默认开启。新检测会按北京日期汇总次数，另外按平台汇总次数和分数总和，随原批次发送。不会补传本机足迹。" },
    { text: "在设置中关闭使用统计可清空待发数据。保留以前的关闭选择。此版本的提前回传和帖子信息需单独开启。" },
  ] },
  { version: "1.3.0", date: "2026-12-19", kind: "feature", items: [
    { text: "1.3.0 首次提供分平台汇总，当时需单独开启。1.4.0 起并入使用统计。" },
  ] },
  { version: "1.2.2", date: "2026-12-18", kind: "feature", items: [
    { text: "知乎、B 站和豆瓣优先检测鼠标停留或键盘选中的内容。B 站会优先处理正在播放的视频。" },
    { text: "等字幕或豆瓣长评时提前加载本机模型。检测规则不变时，升级后可沿用本周的 B 站封面结果。" },
    { text: "在侧边栏查看模型下载进度、暂停或继续。关闭引导页和侧边栏后仍会下载，退出浏览器后可手动续传。" },
  ] },
  { version: "1.2.0", date: "2026-12-18", kind: "feature", items: [
    { text: "在设置的「使用统计与帖子信息」里，可以单独开启「允许提前回传一批」。默认关闭，原来的统计选择不变。" },
    { text: "开启后，累计 50 次新检测可提前发一批汇总，每 24 小时最多额外一批。分享帖子信息时暂停提前回传。" },
  ] },
  { version: "1.1.0", date: "2026-12-18", kind: "feature", items: [
    { text: "首次安装后，引导页会自动从魔搭下载约 653 MB 的模型。可以暂停和续传。检测到省流模式、蜂窝网络或离线时，会等你手动开始。" },
    { text: "下载时就能试读两条示例回答，点分数查看哪些句子带有 AI 写作信号。示例不计入检测足迹。" },
    { text: "已装好人乎 0.8 模型的用户无需重新下载。" },
  ] },
  { version: "1.0.0", date: "2026-12-18", kind: "action", items: [
    { text: "检测模型升级到人乎 0.8。请在侧边栏点「更新模型」，从魔搭下载约 618 MB。支持断点续传，检测仍在本机完成。" },
    { text: "开启使用统计时，每批汇总会附上这批最近一次检测的北京日期，用于区分当天使用与补报。只发日期，不发具体时刻。发送频率不变，仍可在设置中关闭。" },
    { text: "新旧模型的检测结果都支持一键申诉，后续兼容更新无需逐版等待登记。" },
  ] },
  { version: "0.24.1", date: "2026-12-17", kind: "fix", items: [
    { text: "检测足迹把单次 AI 信号占比、检测次数和占总次数的比例分列显示。三档结果一眼看全，无需切换。" },
    { text: "知乎、B 站和豆瓣各占一行。每个平台次数最多的一档会高亮，并列时一起高亮。" },
  ] },
  { version: "0.24.0", date: "2026-12-17", kind: "feature", items: [
    { text: "「今日检测」移到侧边栏顶部，有结果时收成一行。点开可查看近 7 天或 28 天的 AI 信号分布，按知乎、B 站、豆瓣分别看。" },
    { text: "每个时段有 20 次全文检测后显示分布。新版从现在起在本机按天、平台和信号档位记次数，不上传这份汇总。原有检测足迹保留。" },
    { text: "使用统计和帖子信息的选项仍在设置里。" },
  ] },
  { version: "0.23.0", date: "2026-12-16", kind: "feature", items: [
    { text: "Chrome 版默认开启使用统计，只发送检测次数、字数和分数分布等汇总，附一个随机编号用来去重和限流，不含账号、正文和网址。侧边栏会用一张卡片说明，点「关闭」或在设置里都能关掉。「分享检测过的帖子信息」默认关闭，侧边栏会单独问一次，同意后才发送。" },
    { text: "新增官网的「申诉公示」，任何帖子都照常检测。知乎、B 站和豆瓣的标记悬停时显示「有人申诉」或「申诉」，侧边栏的检测结果下方直接显示这些入口，你在网页上确认后才会提交。人乎不支持用于学术论文和作业的审查。" },
    { text: "检测足迹显示近 7 天的次数、来源以及主动和自动检测各有多少。Chrome 版开启知乎自动标记时一并授权知乎专栏。B 站封面的检测结果每周清空一次。知乎和豆瓣的标记出错后可以点击重试。" },
  ] },
  { version: "0.21.0", date: "2026-12-14", kind: "feature", items: [
    { text: "侧边栏新增七日趋势卡，查看今日和累计检测次数。点击卡片可查看近 13 周热力图、累计字数、来源分布和缓存复用次数。" },
    { text: "检测足迹从本次升级后开始统计，仅保存在本机，可随时清空。无痕窗口不计入。" },
  ] },
  { version: "0.20.0", date: "2026-12-13", kind: "feature", items: [
    { text: "豆瓣新增读书、音乐、游戏和舞台剧评论标记，也支持游戏攻略、读书笔记和搜索结果中的长文。" },
    { text: "公开小组、日记、广播、活动详情和豆列长文可在页面中查看结果。小组详情仅在能确认访客可读时自动标记。" },
    { text: "如浏览器提示，请允许访问 book.douban.com、music.douban.com 和 www.douban.com。统一开关在「自动标记 → 豆瓣」。" },
  ] },
  { version: "0.19.4", date: "2026-12-12", kind: "fix", items: [
    { text: "知乎、B 站和豆瓣的三个圆点从排队开始就持续起伏，读取与检测切换时动画不中断。悬停可查看具体阶段。" },
    { text: "开启系统「减少动态效果」后仍显示静态圆点。" },
  ] },
  { version: "0.19.3", date: "2026-12-12", kind: "fix", items: [
    { text: "知乎、B 站和豆瓣的三圆点在排队时保持静止，读取或检测时依次轻轻起伏。悬停可查看当前阶段。" },
    { text: "系统开启「减少动态效果」时，圆点始终静止。" },
  ] },
  { version: "0.19.2", date: "2026-12-12", kind: "fix", items: [
    { text: "知乎、B 站和豆瓣的等待标签改为居中的三个静态圆点。悬停可查看当前阶段，初步分数仍带省略号。" },
    { text: "官网和中英文 README 更新了三站示例图、安装入口和可认领任务。" },
  ] },
  { version: "0.19.1", date: "2026-12-12", kind: "fix", items: [
    { text: "修复知乎、B 站和豆瓣在页面重绘或多个新版实例同时运行时检测标签闪烁的问题。" },
    { text: "排队、读取和检测统一显示静态「…」，悬停可查看具体进度。" },
    { text: "初步分数后显示「…」。如果后续检测中断，标签会注明「仅开头」，避免误读为完整结果。" },
  ] },
  { version: "0.19.0", date: "2026-12-12", kind: "feature", items: [
    { text: "侧边栏只保留网页高亮和切换页面时自动检测。点「自动标记」管理知乎、B 站和豆瓣，原有开关选择会保留。" },
    { text: "知乎长回答先显示预览分数，随后更新。支持更多无标题卡片，Chrome 用户还可在知乎设置项下授权专栏文章页。" },
    { text: "B 站封面标记新增个人空间和搜索页。已开启的用户可以在「自动标记」中补齐授权。三站共用推理队列，优先处理手动检测和首屏内容。" },
  ] },
  { version: "0.18.0", date: "2026-12-11", kind: "feature", items: [
    { text: "豆瓣电影作品页逐条标记短评和影评，打开影评后在标题旁显示分数。超过 6000 字符的影评先显示初步分数，全文检测完成后自动更新。" },
    { text: "豆瓣优先检测屏幕里的评论，多个标签页可以复用同一篇影评的读取和检测。侧边栏「检测速度」新增豆瓣统计。" },
    { text: "修复 B 站视频播放页的顶部导航可能消失的问题。" },
  ] },
  { version: "0.17.0", date: "2026-12-11", kind: "feature", items: [
    { text: "B站封面上的检测标记出得更快:先显示字幕开头一段的初步结果(虚线边框的「X% AI…」),整段检测完再更新成最终数字。" },
  ] },
  { version: "0.16.0", date: "2026-12-10", kind: "feature", items: [
    { text: "侧边栏的设置里多了「检测速度」:最近一批标记用了多久,时间花在读取还是检测上。数字只存在本机。" },
    { text: "打开 B站页面后,一整屏视频的检测标记都能较快出来(之前是前几个)。" },
  ] },
  { version: "0.15.2", date: "2026-12-10", kind: "fix", items: [
    { text: "打开 B站页面后,前几个视频的检测标记出得更快;之后仍按原来的节奏读取。" },
    { text: "关掉再打开检测后,已经读过字幕的视频不再重新读取。" },
  ] },
  { version: "0.15.1", date: "2026-12-10", kind: "fix", items: [
    { text: "B站首页的推广视频(封面右下角带小火箭)现在也会显示检测标记。" },
    { text: "B站封面标记出结果更快:检测一个视频时就开始读下一个的字幕。" },
  ] },
  { version: "0.15.0", date: "2026-12-10", kind: "fix", items: [
    { text: "扩展更新后,新功能会列在侧边栏里,工具栏图标上有「新」字提示。" },
  ] },
  { version: "0.14.2", date: "2026-12-10", kind: "fix", items: [
    { text: "后台检测的开关改名为「关掉侧边栏也继续检测」,对知乎和 B站都生效。" },
  ] },
  { version: "0.14.1", date: "2026-12-10", kind: "fix", items: [
    { text: "B站封面上的标记统一写成「X% AI」,和知乎一致。" },
  ] },
  { version: "0.14.0", date: "2026-12-09", kind: "feature", items: [
    { text: "B站视频封面上可以显示字幕的 AI 信号占比(试验,默认关闭)。", action: "bili" },
    { text: "检测模型换成了新版,对没有标点的视频字幕更准。" },
    { text: "页面上的句子高亮改为默认关闭,可以用「在网页中高亮」打开。" },
  ] },
  { version: "0.13.0", date: "2026-12-05", kind: "feature", items: [
    { text: "在 B站视频页打开侧边栏,可以检测这个视频的字幕。" },
  ] },
  { version: "0.12.5", date: "2026-12-04", kind: "fix", items: [
    { text: "修复了「在网页中高亮」开关的问题。" },
  ] },
  { version: "0.12.4", date: "2026-12-03", kind: "fix", items: [
    { text: "网站不肯把 PDF 交给扩展时,提示改为先下载再用「打开 PDF」。" },
  ] },
  { version: "0.12.3", date: "2026-12-03", kind: "fix", items: [
    { text: "暂时只检测中文;英文检测等模型改进后再开放。" },
  ] },
];

// Versions before this one were never announced in the extension: whoever has no record of what they have seen
// is shown what came after it.
export const UNANNOUNCED_SINCE = "0.13.0";
const MAX_VERSIONS = 3;

export function compareVersions(a, b) {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d < 0 ? -1 : 1; }
  return 0;
}

// What to tell a reader who last saw `seen` (null: no record) and now runs `current`: the entries in between that
// are worth a card, newest first, at most three versions; `more` counts the older ones left out.
// `seen` undefined means the record could not be read: say nothing, sooner than say it at every start.
// Items whose switch this build does not have (the Bilibili badges on Firefox) are left out.
const NO_BILI = typeof __FIREFOX__ !== "undefined" && __FIREFOX__;
export function news(seen, current, log = CHANGELOG, noBili = NO_BILI) {
  if (seen === undefined) return { entries: [], more: 0 };
  const from = seen ?? UNANNOUNCED_SINCE;
  const all = log.filter((e) => e.kind !== "fix" && compareVersions(e.version, from) > 0 && compareVersions(e.version, current) <= 0)
    .map((e) => (noBili ? { ...e, items: e.items.filter((i) => i.action !== "bili" && !i.chromium) } : e)).filter((e) => e.items.length);
  return { entries: all.slice(0, MAX_VERSIONS), more: Math.max(0, all.length - MAX_VERSIONS) };
}
// The mark on the toolbar icon for those entries.
export const badgeFor = (entries) => (entries.some((e) => e.kind === "action") ? "!" : entries.length ? "新" : "");

// The notes of one version's GitHub release.
export function releaseNotes(version, log = CHANGELOG) {
  const e = log.find((x) => x.version === version);
  if (!e && quietRelease(version)) return "";
  if (!e) throw new Error(`no changelog entry for ${version}`);
  return e.items.map((i) => `- ${i.text}`).join("\n") + "\n";
}

// ---- what the reader has seen: one value, kept where the background worker and the pages can both read it ----
const DB = "zhihuman-notes", STORE = "kv", KEY = "changelog-seen";
function store(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
// null: nothing recorded. undefined: the record could not be read.
export const getSeen = () => store("readonly", (s) => s.get(KEY)).then((v) => (typeof v === "string" ? v : null), () => undefined);
export const setSeen = (version) => store("readwrite", (s) => s.put(version, KEY)).then(() => true, () => false);
