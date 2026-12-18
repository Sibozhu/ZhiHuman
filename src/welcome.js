import { ext } from "./ext.js";
import { endpoint, pilot } from "./community.js";
// Shown once after installing. The button opens the side panel and starts the model download there.
const MODEL = __MODEL__;
const $ = (id) => document.getElementById(id);
$("size").textContent = `约 ${MODEL.downloadMb} MB`;
let windowId = null;
ext.windows.getCurrent().then((w) => { windowId = w.id; }).catch(() => {});

$("start").addEventListener("click", async () => {
  // sidePanel.open must be the first thing in the click.
  try { await (ext.sidePanel ? ext.sidePanel.open({ windowId }) : ext.sidebarAction.open()); } catch (e) { $("note").textContent = "没能自动打开侧边栏。请点工具栏里的「人乎」图标,再点「下载模型」。"; return; }
  $("start").disabled = true;
  $("note").textContent = "下载在右侧的侧边栏里进行,可以暂停和续传。下载完成前请不要关闭侧边栏。";
  // The panel needs a moment to load before it can take the request.
  for (let i = 0; i < 20; i++) {
    try { if (await ext.runtime.sendMessage({ type: "start-download" })) break; } catch { /* panel not listening yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  $("next").hidden = false;
});
if (!MODEL.remote) { $("start").hidden = true; $("next").hidden = false; }
$("stats-note").hidden = !endpoint;
if(pilot)$("stats-note").firstChild.textContent="回传内测默认关闭。可在侧边栏同意通过 Cloudflare 向 Google 分享每日汇总，再到设置单独开启提前回传。";
// The same page the side panel's statistics card points to.
$("stats-what").href = new URL("privacy/#stats", __SITE__).href;
