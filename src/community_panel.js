import { PLATFORMS, postKey, links } from "./post_record.js";
import { SHARE, POSTS, NOTICE, QUEUE, cloud, sharing, choice, posting, postsChoice, discardPosts, endpoint } from "./community.js";

const el = id => document.getElementById(id);
const make = (tag, text = "", cls = "") => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
const when = t => new Date(t).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const date = s => new Date(s * 1000).toLocaleString("zh-CN", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const SCOPE = { full: "全文", head: "开头部分", excerpt: "折叠时的摘要" };
const WHERE = { list: "列表里的卡片", page: "帖子自己的页面" };
const ACT = { folded: "折叠着检测，没有展开", expanded: "展开过", clicked: "点开过" };
// A field the page did not give is not sent. The row says so instead of disappearing.
const ABSENT = "未读到";
const PAGE = 20;

// What a platform-specific field holds, in words.
function extra(def, v) {
  if (v === undefined) return def.kind === "flag" ? "否" : ABSENT;
  if (def.kind === "flag") return v ? "是" : "否";
  if (def.kind === "time") return date(v);
  if (def.kind === "enum") return def.values[v] ?? String(v);
  return String(v);
}

// Every field of one waiting record, as it will leave. `build` is the version, model and thresholds it points at.
export function fields(r, build) {
  const site = PLATFORMS[r.p], rows = [];
  if (!site) return rows;
  const add = (name, value, absent = ABSENT) => rows.push([name, value == null || value === "" ? absent : String(value)]);
  add("平台", site.name);
  add("类型", site.types[r.t]?.name ?? r.t);
  add("帖子编号", r.id);
  add("标题", r.title);
  add("作者昵称", r.author?.name);
  add("作者主页编号", r.author?.id);
  add("发布时间", r.at == null ? null : date(r.at));
  for (const [key, name] of Object.entries(site.counts)) add(name, r.n?.[key] == null ? null : (r.approx?.includes(key) ? "约 " : "") + r.n[key]);
  for (const [key, def] of Object.entries(site.extra)) rows.push([def.name, extra(def, r.x?.[key])]);
  add("检测分数", r.s + "%");
  add("检测的字数", r.c);
  add("全文字数", r.total, "未发送（只在检测了开头部分时才有）");
  add("句子数", r.sents, "未发送");
  add("检测范围", SCOPE[r.scope]);
  add("读取位置", WHERE[r.where]);
  add("你的操作", ACT[r.act], "没有记录");
  add("正文指纹", r.fp);
  add("检测日期（UTC）", new Date(r.day * 86400000).toISOString().slice(0, 10));
  add("版本和模型", build ? `${build.v} · ${build.model} · 阈值 ${build.th.join(" / ")}` : null);
  return rows;
}

export function mountCommunity({ openSettings = () => {}, privacy = "" } = {}) {
  if (!endpoint) return;
  el("share-what").href = el("posts-what").href = privacy;
  const share = el("share-counts"), progress = el("share-progress"), posts = el("share-posts"), note = el("posts-progress");
  // Post records exist only with the cloud collector; the loopback trial sends counts.
  if (!cloud) { el("posts-row").remove(); el("posts-ask").remove(); el("waiting").remove(); }
  let shown = PAGE, drawn = null;

  // One record: a line that says which post, and under it everything that will be sent about it.
  function row({ r, build, sentOut }) {
    const box = make("details", "", "post"), head = make("summary"), key = postKey(r);
    box.dataset.key = key;
    head.append(make("b", [PLATFORMS[r.p]?.name, PLATFORMS[r.p]?.types[r.t]?.name, r.s + "%"].filter(Boolean).join(" · ")),
      make("span", r.title ?? "标题" + ABSENT), ...(sentOut ? [make("small", "已发出，等待确认")] : []));
    const list = make("dl");
    for (const [name, value] of fields(r, build)) list.append(make("dt", name), make("dd", value));
    const line = make("p"), open = links(r).post, remove = make("button", "删除这条", "link");
    if (open) { const a = make("a", "打开这个帖子", "link"); a.href = open; a.target = "_blank"; a.rel = "noopener"; line.append(a); }
    remove.onclick = () => { discardPosts([key]); refresh(); };
    line.append(remove);
    box.append(head, list, line);
    return box;
  }
  function list(items) {
    const box = el("waiting-list"), key = JSON.stringify(items) + shown;
    if (drawn === key) return;
    drawn = key;
    const open = new Set([...box.querySelectorAll("details[open]")].map(d => d.dataset.key));
    box.replaceChildren(...items.slice(0, shown).map(row));
    for (const d of box.children) if (open.has(d.dataset.key)) d.open = true;
    if (!items.length) box.textContent = "现在没有等待发送的记录。自动检测完一个帖子后，它会出现在这里。";
    if (items.length > shown) {
      const more = make("button", "再显示 " + Math.min(PAGE, items.length - shown) + " 条（还有 " + (items.length - shown) + " 条）", "link");
      more.onclick = () => { shown += PAGE; list(items); };
      box.append(more);
    }
  }
  function decide(on) {
    localStorage.setItem(SHARE, on ? "1" : "0");
    if (!on) {
      if (postsChoice()) localStorage.setItem(POSTS, "0");
      localStorage.removeItem(QUEUE);
    }
    refresh();
  }
  function decidePosts(on) {
    localStorage.setItem(POSTS, on ? "1" : "0");
    if (!on) discardPosts();
    refresh();
  }
  function refresh() {
    const on = sharing();
    // The card that says the counts are on is for a reader who has not chosen: shown until it is answered.
    el("stats-note").hidden = choice() !== null || localStorage.getItem(NOTICE) === "1";
    share.checked = on;
    progress.hidden = !on;
    let q;
    try { q = JSON.parse(localStorage.getItem(QUEUE)); } catch { /* damaged queue */ }
    const pending = q?.pending?.detections || 0;
    const state = (q?.confirmed ? "上次送达 " + when(q.confirmed) + (q.received ? "，" + q.received + " 次。" : "。") : "还没有发送过。") +
      (q?.batch ? "有 " + q.batch.detections + " 次已发出、等待确认，" + when(q.next) + " 后重试。" : "") +
      "待发 " + pending + " 次" + (q?.batch ? "。" : pending < 5 ? "，满 5 次后发送。" : "，最早 " + when(q.next) + " 发送。");
    progress.textContent = state;
    el("shared-state").textContent = on ? "基础统计已开启。" + state : "没有分享任何统计，以上数字只在这台设备上。";
    if (!cloud) return;
    const sharingPosts = posting();
    el("posts-ask").hidden = !on || postsChoice() !== null;
    posts.disabled = !on;
    posts.checked = sharingPosts;
    note.hidden = !sharingPosts;
    el("waiting").hidden = !sharingPosts;
    if (!sharingPosts) { drawn = null; return; }
    const items = [...(q?.batch?.posts || []).map(r => ({ r, build: q.batch.builds?.[r.b ?? 0], sentOut: true })),
      ...(q?.pending?.posts || []).map(r => ({ r, build: q.pending.builds?.[r.b ?? 0], sentOut: false }))];
    note.textContent = "待发 " + items.length + " 条" + (q?.receivedPosts != null ? "，上一批送达 " + q.receivedPosts + " 条" : "") + "。在检测足迹里能逐条查看和删除。";
    el("waiting-count").textContent = items.length + " 条";
    el("waiting-clear").hidden = !items.length;
    list(items);
  }
  el("note-ok").onclick = () => { localStorage.setItem(NOTICE, "1"); refresh(); };
  el("note-off").onclick = () => { localStorage.setItem(NOTICE, "1"); decide(false); };
  el("shared-settings").onclick = openSettings;
  share.disabled = false;
  share.onchange = () => decide(share.checked);
  if (cloud) {
    el("posts-yes").onclick = () => decidePosts(true);
    el("posts-no").onclick = () => decidePosts(false);
    posts.onchange = () => decidePosts(posts.checked);
    el("waiting-clear").onclick = () => { discardPosts(); refresh(); };
  }
  window.addEventListener("storage", e => {
    if (!e.key || [SHARE, POSTS, NOTICE, QUEUE].includes(e.key)) refresh();
  });
  refresh();
  el("community").hidden = false;
  el("shared").hidden = false;
}
