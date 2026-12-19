import { DOWNLOAD_STATE, downloadState, manualReason } from "./first-download.js";
import { ext } from "./ext.js";
import { statsPrivacyPath, endpoint, pilot, gate } from "./community.js";
import { readingSamples } from "./reading-samples.js";
import { modelStatus } from "./modelstore.js";

const MODEL = __MODEL__;
const $ = (id) => document.getElementById(id);
$("size").textContent = `约 ${MODEL.downloadMb} MB`;

$("sample-model").textContent = readingSamples.model;

// Same fictional passages and full-text scores as the site. No detector, network or history entry.
for (const [key, title, author] of readingSamples.items) {
  const { text, pct, marks } = readingSamples.scores[key];
  const row = $("sample").content.cloneNode(true);
  row.querySelector("h3").textContent = title;
  const badge = row.querySelector("button");
  badge.textContent = `${pct}% AI`;
  badge.dataset.level = pct ? "signal" : "clear";
  const excerpt = row.querySelector("p");
  const end = text.indexOf("。", text.indexOf("。") + 1) + 1;
  excerpt.append(author + "　");
  let pos = 0;
  for (const [a, b, level] of marks) {
    if (a >= end) break;
    const mark = document.createElement("mark");
    mark.className = level;
    mark.textContent = text.slice(a, Math.min(b, end));
    excerpt.append(text.slice(pos, a), mark);
    pos = b;
  }
  excerpt.append(text.slice(pos, end), "…");
  const rowNote = row.querySelector("small");
  badge.addEventListener("click", () => {
    const on = badge.getAttribute("aria-pressed") !== "true";
    badge.setAttribute("aria-pressed", String(on));
    excerpt.classList.toggle("highlight", on);
    rowNote.textContent = !on ? "" : pct
      ? "这篇示例中，每句话都带有 AI 写作信号。再点一次取消高亮。"
      : "这篇示例没有检测到带信号的句子。0% 也无法证明作者身份。";
    rowNote.hidden = !on;
  });
  $("answers").append(row);
}

const note = $("note"), open = $("open-panel");
const hint = "点浏览器工具栏的「人乎」图标，随时打开侧边栏。";
function explain(message, ready = false) {
  $("next").hidden = !ready;
  note.textContent = message;
}
function explainState(state) {
  if (state === "ready") explain("模型已就绪。去知乎或豆瓣，看看满 200 字的内容旁有哪些标记。", true);
  else if (state === "started") explain("正在后台下载，可以关闭此页。点工具栏的「人乎」查看进度或暂停。");
  else if (state === "paused") explain("下载已暂停。打开侧边栏可继续下载。");
  else if (state === "failed" || state === "interrupted") explain("下载未完成。请打开侧边栏重试。");
  else explain("本机模型已删除。如需重新下载，请打开侧边栏。");
}
open.addEventListener("click", async () => {
  try {
    if (ext.sidebarAction) await ext.sidebarAction.open();
    else if (!await ext.runtime.sendMessage({type:"open-panel"})) note.textContent = hint;
  } catch { note.textContent = hint; }
});
async function prepare() {
  if (!MODEL.remote) return explainState("ready");
  const reason = manualReason(navigator);
  const automatic = !reason && !document.hidden && performance.getEntriesByType("navigation")[0]?.type === "navigate";
  const requested = await ext.runtime.sendMessage({type:"first-download",automatic}).catch(() => false);
  if (requested) return explainState(downloadState());
  try {
    const manifest = await (await fetch(ext.runtime.getURL("models/model_manifest.json"))).json();
    if ((await modelStatus(manifest)).ready) return explainState("ready");
  } catch { /* The panel can report an unavailable model. */ }
  if (["ready","paused","failed","interrupted"].includes(downloadState())) explainState(downloadState());
  else explain(reason ? reason + "打开侧边栏后可手动下载。" : "在侧边栏查看进度、暂停或继续下载。" + hint);
}
window.addEventListener("storage", e => {
  if (e.key === DOWNLOAD_STATE) explainState(e.newValue);
});
prepare();

$("stats-note").hidden = !endpoint;
if (gate) $("stats-note").firstChild.textContent=$("stats-note").firstChild.textContent.replace("每天最多发一次","默认每天最多发一次");
if (pilot) $("stats-note").firstChild.textContent = "回传内测默认关闭。可在侧边栏同意通过 Cloudflare 向 Google 分享每日汇总，再到设置单独开启提前回传。";
$("stats-what").href = new URL(statsPrivacyPath(navigator.userAgent)+"#stats", __SITE__).href;
