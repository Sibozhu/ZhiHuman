import { RemoteWorker } from "./engine_client.js";
import { manualReason } from "./first-download.js";
import { ext } from "./ext.js";
import { endpoint, pilot, gate } from "./community.js";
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

const start = $("start"), pause = $("pause"), bar = $("progress"), note = $("note");
let active, checking = true;
function idle(message, button = "继续下载") {
  active?.release();
  active = null;
  pause.hidden = bar.hidden = true;
  start.textContent = button;
  start.hidden = false;
  $("next").hidden = true;
  note.textContent = message;
}
function ready() {
  idle("模型已就绪。去知乎或豆瓣，看看满 200 字的内容旁有哪些标记。");
  start.hidden = true;
  $("next").hidden = false;
}
function download() {
  if (active || checking) return;
  if (!navigator.onLine) return idle(manualReason(navigator), "重新尝试");
  start.hidden = true;
  pause.hidden = bar.hidden = false;
  pause.disabled = false;
  bar.removeAttribute("value");
  note.textContent = "正在准备模型，请保持此页打开。";
  const client = active = new RemoteWorker();
  const failed = () => {
    if (active === client) idle("模型准备失败。请检查网络和可用空间，或在侧边栏重试。", "重试");
  };
  client.addEventListener("error", failed);
  client.addEventListener("message", ({data:m}) => {
    if (client !== active) return;
    if (m.type === "ready") ready();
    else if (m.type === "error") {
      if (m.code === "cancelled") idle("下载已暂停，已下载的部分会保留。");
      else failed();
    } else if (m.type === "status" && !pause.disabled) {
      note.textContent = m.text;
      if (typeof m.progress === "number") bar.value = m.progress;
      else bar.removeAttribute("value");
      pause.hidden = !["probe","download","verify"].includes(m.stage);
    }
  });
  client.postMessage({ type: "init", allowDownload: true, prefer: "ms" });
}
start.addEventListener("click", download);
pause.addEventListener("click", () => {
  pause.disabled = true;
  note.textContent = "正在暂停…";
  active?.postMessage({ type:"stop-loading" });
});
async function prepare() {
  if (!MODEL.remote) return ready();
  const first = await ext.runtime.sendMessage({type:"first-download"}).catch(() => false);
  let st;
  try {
    const manifest = await (await fetch(ext.runtime.getURL("models/model_manifest.json"))).json();
    st = await modelStatus(manifest);
  } catch { /* A failed check should never trigger an automatic download. */ }
  checking = false;
  if (st?.ready) return ready();
  const reason = manualReason(navigator);
  if (first && st && !st.update && !reason && !document.hidden && performance.getEntriesByType("navigation")[0]?.type === "navigate") download();
  else idle(reason || "下载期间可以先试试下面两条示例。", st?.update ? "更新模型" : "下载模型");
}
prepare();
ext.runtime.onMessage.addListener((m, sender) => {
  if (sender.url?.split("?")[0] !== ext.runtime.getURL("sidepanel.html")) return;
  if (m?.type === "model-removed") idle("本机模型已删除。", "重新下载");
  if (m?.type === "model-ready" && !active) ready();
});

$("stats-note").hidden = !endpoint;
if (gate) $("stats-note").firstChild.textContent=$("stats-note").firstChild.textContent.replace("每天最多发一次","默认每天最多发一次");
if (pilot) $("stats-note").firstChild.textContent = "回传内测默认关闭。可在侧边栏同意通过 Cloudflare 向 Google 分享每日汇总，再到设置单独开启提前回传。";
$("stats-what").href = new URL("privacy/#stats", __SITE__).href;
