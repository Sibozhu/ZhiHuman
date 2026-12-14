import { cloud, SAMPLE, detailed, discardDetails, SHARE, QUEUE, sharing, endpoint } from "./community.js";

export function mountCommunity() {
  if (!endpoint) return;
  const share = document.getElementById("share-counts");
  const progress = document.getElementById("share-progress");
  const detail = document.getElementById("share-samples");
  const note = document.getElementById("sample-progress");
  if (cloud) {
    detail.closest("label").remove();
    share.closest("label").querySelector("small").textContent =
      "开启后，每日最多向人乎的 Google 服务发送一次检测次数、主动次数、字数、活跃天数和分数分布，用于产品统计和官网累计数字。随机安装标识用于限流，关闭即清除标识及待发数据。不含帖子、站点、正文或阅读动作。已汇总数据保留。";
  }
  detail.disabled = false;
  detail.onchange = () => {
    localStorage.setItem(SAMPLE,detail.checked ? "1":"0");
    if (!detail.checked) discardDetails();
    refresh();
  };
  function refresh() {
    detail.disabled = !sharing();
    detail.checked = detailed();
    note.hidden = !detail.checked;
    share.checked = sharing();
    progress.hidden = !share.checked;

    let q;
    try { q = JSON.parse(localStorage.getItem(QUEUE)); } catch { /* damaged queue */ }
    note.textContent = "待发明细 " + ((q?.pending?.samples?.length || 0)+(q?.batch?.samples?.length || 0)) + " 条，每批最多 100 条。";
    const pending = q?.pending?.detections || 0;
    const status = q?.batch ? "等待确认 " + q.batch.detections + " 次。" :
      q?.confirmed ? "上次接收成功 " + new Date(q.confirmed).toLocaleString() + "。" : "";
    progress.textContent = status + "待汇总 " + pending + " 次。" +
      (pending < 5 ? "累计 5 次后按日发送。" : "下一次发送最早在 " + new Date(q.next).toLocaleString() + "。");
  }
  refresh();
  share.disabled = false;
  share.onchange = () => {
    if (share.checked) localStorage.setItem(SHARE, "1");
    else {
      localStorage.setItem(SHARE, "0");
      localStorage.setItem(SAMPLE,"0");
      localStorage.removeItem(QUEUE);
    }
    refresh();
  };
  window.addEventListener("storage", e => {
    if (!e.key || e.key === SHARE || e.key === SAMPLE || e.key === QUEUE) refresh();
  });
  document.getElementById("community").hidden = false;
}
