import { firefoxConsent } from "./firefox-consent.js";
import { DOWNLOAD_STATE, downloadState, manualReason } from "./first-download.js";
import { ext } from "./ext.js";
import { statsPrivacyPath, endpoint, pilot, gate, independent, sharing, SHARE, NOTICE } from "./community.js";
import { COUNT_TIME } from "./report_dates.js";
import { setDatedSharing, usageText } from "./sharing_settings.js";
import { modelStatus } from "./modelstore.js";
import { BILI_SITES, grantedSites } from "./bilibili_sites.js";
import { COLUMN_ORIGINS } from "./zhihu_column.js";
import { missingSites, syncArticleAccess, syncCoverAccess } from "./site_access.js";

const MODEL = __MODEL__;
const $ = id => document.getElementById(id);
const optional = !__FIREFOX__ && !!ext.scripting?.registerContentScripts;
const initial = $("lead").cloneNode(true);
let state, missing = [], skipped = false, busy = false, sequence = 0, complete = false;
function error(text) {
  $("error").textContent = text;
  $("error").hidden = !text;
}
async function panel() {
  $("details").close();
  try {
    if (ext.sidebarAction) await ext.sidebarAction.open();
    else if (!await ext.runtime.sendMessage({type:"open-panel"})) throw Error();
  } catch { error("请点浏览器工具栏的「人乎」图标打开侧边栏。"); }
}
for (const id of ["open-panel", "download", "resume", "settings"]) $(id).addEventListener("click", panel);

function render() {
  const ready = state === "ready", running = state === "started";
  $("title").textContent = complete ? (ready ? "三站自动标记已开启" : "三站已授权") : "人乎已安装";
  $("ask").hidden = !optional || complete;
  $("ask").disabled = busy;
  $("ask").className = skipped ? "ghost" : "primary";
  $("ask").querySelector("span").textContent = skipped ? "补齐站点授权" : "一键授权";
  $("later").hidden = $("ask").hidden || skipped || busy;
  $("resume").hidden = !(complete || !optional) || !state || ready || running;
  $("hint").hidden = !(complete || !optional) || !$("resume").hidden;
  if (!optional) $("lead").textContent = "在知乎和豆瓣自动标出 AI 写作信号。";
  else if (complete) $("lead").textContent = ready ? "打开常看的站点，就能在内容旁看到分数。" :
    running ? "模型正在后台下载，可以先去逛逛。" :
    state === "paused" ? "模型下载已暂停，继续下载后即可使用。" : "在侧边栏查看本机模型，下载完成后即可使用。";
  else if (skipped) $("lead").textContent = "已保留原有设置，随时可以补齐授权。";
  else $("lead").replaceChildren(...initial.cloneNode(true).childNodes);
}

function status(key, label) {
  const el = $("site-" + key).querySelector("em");
  el.className = label === "已授权" ? "yes" : label === "已关闭" ? "off" : "";
  el.querySelector("span").textContent = label;
}
async function refresh() {
  const seq = ++sequence;
  const [column, sites] = optional ? await Promise.all([
    ext.permissions.contains({ origins: COLUMN_ORIGINS }), grantedSites(ext.permissions)
  ]) : [false, []];
  if (seq !== sequence) return;
  const zh = localStorage.getItem("feed") !== "0";
  const db = localStorage.getItem("douban-feed") !== "0";
  const bili = localStorage.getItem("bili-feed");
  missing = [...(column ? [] : COLUMN_ORIGINS), ...missingSites(sites)];
  status("z", !zh ? "已关闭" : optional && !column ? "专栏待授权" : "已授权");
  if (optional) status("b", bili === "0" ? "已关闭" : !sites.length ? "待授权" :
    sites.length < BILI_SITES.length ? "部分授权" : bili === "1" ? "已授权" : "待开启");
  status("d", db ? "已授权" : "已关闭");
  complete = optional && !missing.length && bili === "1" && zh && db;
  render();
  // A previously disabled feature stays off. Do not re-enable it as a
  // side effect of opening this page or granting a different site's access.
  if (!complete && optional && !missing.length) {
    $("ask").hidden = $("later").hidden = true;
    $("lead").textContent = "站点已授权。可在侧边栏的「自动标记」中管理开关。";
    $("hint").hidden = false;
  }
}
function readAccess() {
  refresh().catch(() => error("暂时无法读取授权，请在侧边栏检查自动标记。"));
}
$("later").addEventListener("click", () => { skipped = true; render(); $("ask").focus(); });
$("ask").addEventListener("click", async () => {
  if (!optional || busy || !missing.length) return;
  busy = true;
  error("");
  const origins = missing;
  const previouslyOff = localStorage.getItem("bili-feed") === "0";
  try {
    // Native prompt once, in this user gesture. Never request <all_urls>.
    const approval = ext.permissions.request({ origins });
    render();
    skipped = !await approval;
    if (!skipped) {
      await syncArticleAccess();
      if (!previouslyOff && localStorage.getItem("bili-feed") !== "0") await syncCoverAccess(true);
    }
  } catch {
    skipped = true;
    error("未能完成授权，可重试或在侧边栏检查自动标记。");
  } finally {
    busy = false;
    readAccess();
  }
});
if (optional) {
  ext.permissions.onAdded.addListener(readAccess);
  ext.permissions.onRemoved.addListener(readAccess);
} else {
  $("site-b").remove();
  $("site-z").querySelector(".scope").textContent = "首页、回答";
  document.querySelector(".portals").classList.add("two");
}
readAccess();

function explain(next) {
  state = next;
  $("note").textContent = ({
    ready: "模型已就绪", started: "后台下载模型", paused: "下载已暂停",
    failed: "下载未完成", interrupted: "待继续下载", removed: "模型已删除", manual: "待下载模型"
  })[state] || "检查模型";
  $("size").hidden = state === "ready";
  document.querySelector(".dot").className = "dot " + (state === "ready" ? "ok" : state === "started" ? "working" : "stop");
  readAccess();
}
async function prepare() {
  if (!MODEL.remote) return explain("ready");
  const reason = manualReason(navigator);
  const automatic = !reason && !document.hidden && performance.getEntriesByType("navigation")[0]?.type === "navigate";
  const requested = await ext.runtime.sendMessage({ type:"first-download", automatic }).catch(() => false);
  if (requested) return explain(downloadState());
  try {
    const manifest = await (await fetch(ext.runtime.getURL("models/model_manifest.json"))).json();
    if ((await modelStatus(manifest)).ready) return explain("ready");
  } catch { /* The panel can report an unavailable model. */ }
  const saved = downloadState();
  if (reason) error(reason + "请在侧边栏手动下载。");
  explain(saved === "started" && !await ext.offscreen?.hasDocument?.() ? "interrupted" : saved || "manual");
}
$("size").textContent = " · 约 " + MODEL.downloadMb + " MB";
prepare();

function privacy() {
  if (!endpoint) return;
  const active = sharing();
  $("privacy").hidden = $("privacy").previousElementSibling.hidden = false;
  $("privacy").querySelector("span").textContent = active ? "使用统计已开启" : "使用统计已关闭";
  $("stats-note").hidden = false;
  if (independent && active) {
    $("stats-note").firstChild.textContent = "使用统计已开启，" + usageText(true, firefoxConsent.active) + "不想分享，可以在侧边栏关闭。";
    return;
  }
  if (firefoxConsent.active) {
    $("stats-note").firstChild.textContent = active ? "经 Firefox 允许，使用统计包含浏览器类别、插件和模型版本、活跃日间隔、检测次数、日期、分钟分布、字数、分数分布和随机编号。可在侧边栏关闭。帖子分享需单独开启。" : "未分享使用统计。可以在侧边栏设置中开启，需 Firefox 允许。";
    return;
  }
  $("stats-note").firstChild.textContent = pilot ? "回传内测默认关闭。可在侧边栏同意通过 Cloudflare 向 Google 分享每日汇总，再到设置单独开启提前回传。" :
    !active ? "使用统计已关闭。你可以在侧边栏设置中更改。" :
    defaultNote.replace("每天最多发一次", gate ? "每天最多发两批" : "每天最多发一次");
}
const defaultNote = $("stats-note").firstChild.textContent;
$("stats-what").href = new URL(statsPrivacyPath(navigator.userAgent) + "#stats", __SITE__).href;
$("privacy").addEventListener("click", () => $("details").showModal());
async function initializeSharing() {
  if (!independent || !await ext.runtime.sendMessage({type:"initial-settings"})) return;
  if (firefoxConsent.active && !await firefoxConsent.read()) return;
  if (sharing() && localStorage.getItem(SHARE) === null && localStorage.getItem(NOTICE) === null) {
    setDatedSharing(COUNT_TIME, true);
    privacy();
  }
}
initializeSharing().catch(() => {}); // No install proof or storage: keep existing defaults.
if (firefoxConsent.active) firefoxConsent.watch(privacy);
privacy();
window.addEventListener("storage", e => {
  if (e.key === DOWNLOAD_STATE) explain(e.newValue || "removed");
  if (e.key === SHARE || e.key === COUNT_TIME || !e.key) privacy();
  if (["feed", "bili-feed", "douban-feed"].includes(e.key) || !e.key) readAccess();
});
