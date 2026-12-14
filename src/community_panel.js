import { types } from "./sample.js";
import { SAMPLE, DETAIL, detailed, discardDetails, SHARE, QUEUE, sharing, choice, endpoint } from "./community.js";

const el = id => document.getElementById(id);
const when = t => new Date(t).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const ACTIONS = { clicked: "点开过详情", expanded: "展开过", collapsed: "未展开", detail: "在详情页检测", unknown: "" };
const PAGE = 20;

// One row per post. The id can locate the post, so it stays hidden until asked for.
function row(x) {
  const box = document.createElement("div"), head = document.createElement("b"), mine = document.createElement("span");
  box.className = "cmp";
  head.textContent = types[x.type] + (x.topic === "未分类" ? "" : " · " + x.topic);
  mine.textContent = ["你这里 " + x.score + "%", ACTIONS[x.action], x.likes == null ? "" : x.likes + " 赞"].filter(Boolean).join(" · ");
  box.append(head, mine);
  const g = x.group;
  if (g) {
    const all = document.createElement("small");
    all.textContent = ["同帖 " + g.n + " 份", "均分 " + g.mean + "%", g.open == null ? "" : "展开 " + g.open + "%",
      g.click == null ? "" : "点开 " + g.click + "%", g.likes == null ? "" : "平均 " + g.likes + " 赞"].filter(Boolean).join(" · ");
    box.append(all);
  }
  const line = document.createElement("p"), reveal = document.createElement("button");
  reveal.className = "link";
  reveal.textContent = "显示编号";
  reveal.onclick = () => {
    const code = document.createElement("code"), copy = document.createElement("button");
    code.textContent = x.id;
    copy.className = "link";
    copy.textContent = "复制";
    copy.onclick = () => navigator.clipboard.writeText(x.id).then(() => { copy.textContent = "已复制"; }, () => {});
    reveal.replaceWith(code, copy);
  };
  line.append(reveal);
  box.append(line);
  return box;
}

export function mountCommunity({ openSettings = () => {}, privacy = "" } = {}) {
  if (!endpoint) return;
  el("share-what").href = privacy;
  const share = el("share-counts"), progress = el("share-progress"), detail = el("share-samples"), note = el("sample-progress");
  if (!DETAIL) el("detail-row").remove();
  // How many rows of each comparison list are shown survives a redraw, and a list is only redrawn when it changed.
  const shown = {}, drawn = {};
  function list(id, items, empty) {
    const box = el(id), key = JSON.stringify(items);
    shown[id] = Math.max(PAGE, shown[id] || 0);
    if (drawn[id] === key + shown[id]) return;
    drawn[id] = key + shown[id];
    box.replaceChildren(...items.slice(0, shown[id]).map(row));
    if (!items.length && empty) box.textContent = empty;
    if (items.length > shown[id]) {
      const more = document.createElement("button");
      more.className = "link";
      more.textContent = "再显示 " + Math.min(PAGE, items.length - shown[id]) + " 条（还有 " + (items.length - shown[id]) + " 条）";
      more.onclick = () => { shown[id] += PAGE; list(id, items, empty); };
      box.append(more);
    }
  }
  function decide(on) {
    localStorage.setItem(SHARE, on ? "1" : "0");
    if (!on) {
      localStorage.setItem(SAMPLE, "0");
      localStorage.removeItem(QUEUE);
    }
    refresh();
  }
  function refresh() {
    const on = sharing(), decided = choice() !== null;
    el("share-ask").hidden = decided;
    share.checked = on;
    progress.hidden = !on;
    let q;
    try { q = JSON.parse(localStorage.getItem(QUEUE)); } catch { /* damaged queue */ }
    const pending = q?.pending?.detections || 0;
    const state = (q?.confirmed ? "上次送达 " + when(q.confirmed) + (q.received ? "，" + q.received + " 次。" : "。") : "还没有发送过。") +
      (q?.batch ? "有 " + q.batch.detections + " 次已发出、等待确认，" + when(q.next) + " 后重试。" : "") +
      "待发 " + pending + " 次" + (q?.batch ? "。" : pending < 5 ? "，满 5 次后发送。" : "，最早 " + when(q.next) + " 发送。");
    progress.textContent = state;
    el("shared-state").textContent = on ? "基础统计已开启。" + state : decided ? "没有分享任何统计，以上数字只在这台设备上。" : "还没有选择是否分享统计，以上数字只在这台设备上。";
    if (!DETAIL) return;
    detail.disabled = !on;
    detail.checked = detailed();
    note.hidden = !detail.checked;
    const waiting = [...(q?.pending?.samples || []), ...(q?.batch?.samples || [])], synced = q?.comparisons || [];
    const ready = synced.filter(x => x.group), thin = synced.filter(x => !x.group);
    note.textContent = "待同步 " + waiting.length + " 条" + (q?.receivedDetails != null ? "，上一批送达 " + q.receivedDetails + " 条" : "") + "。在检测足迹里查看对照。";
    el("compare").hidden = !detail.checked;
    if (!detail.checked) return;
    el("compare-count").textContent = "可对照 " + ready.length + " 条";
    list("compare-ready", ready, "还没有可对照的帖子。同一个帖子累计收到 5 份结果后，这里会显示大家的均分。");
    for (const [id, items, label] of [["compare-thin", thin, "样本不足"], ["compare-waiting", waiting, "待同步"]]) {
      el(id).closest("details").hidden = !items.length;
      el(id + "-n").textContent = label + " " + items.length + " 条";
      list(id, items);
    }
  }
  el("share-yes").onclick = () => decide(true);
  el("share-no").onclick = () => decide(false);
  el("shared-settings").onclick = openSettings;
  share.disabled = false;
  share.onchange = () => decide(share.checked);
  if (DETAIL) detail.onchange = () => {
    localStorage.setItem(SAMPLE, detail.checked ? "1" : "0");
    if (!detail.checked) discardDetails();
    refresh();
  };
  window.addEventListener("storage", e => {
    if (!e.key || e.key === SHARE || e.key === SAMPLE || e.key === QUEUE) refresh();
  });
  refresh();
  el("community").hidden = false;
  el("shared").hidden = false;
}
