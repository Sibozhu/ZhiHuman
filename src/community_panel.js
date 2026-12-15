import { PLATFORMS, postKey, links } from "./post_record.js";
import { SHARE, POSTS, NOTICE, QUEUE, cloud, sharing, choice, posting, postsChoice, discardPosts, endpoint, unreachable } from "./community.js";
// Test builds with PULSE_SYNC=1 only: build.mjs drops every statement labelled PULSE_SYNC from any other build, and
// this module with it.
import { mountSyncNow } from "./sync_now.js";

const el = id => document.getElementById(id);
const make = (tag, text = "", cls = "") => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
const when = t => new Date(t).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const date = s => new Date(s * 1000).toLocaleString("zh-CN", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const SCOPE = { full: "全文", head: "开头部分", excerpt: "折叠时的摘要" };
// The page the reader was on when the post was scored, not where each number was read.
const WHERE = { list: "列表", page: "帖子自己的页面" };
const ACT = { folded: "折叠着检测，没有展开", expanded: "展开过", clicked: "点开过" };
// A field the page did not give is not sent. The row says so instead of disappearing.
const ABSENT = "未读到";
const PAGE = 20;
const UNREADABLE = "无法显示的记录";
// Records come from storage: a name is looked up among a table's own entries only.
const pick = (table, key) => (typeof key === "string" && Object.hasOwn(table, key) ? table[key] : null);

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
  const site = pick(PLATFORMS, r?.p), rows = [];
  if (!site) return rows;
  const add = (name, value, absent = ABSENT) => rows.push([name, value == null || value === "" ? absent : String(value)]);
  add("平台", site.name);
  add("类型", pick(site.types, r.t)?.name ?? r.t);
  add("帖子编号", r.id);
  add("标题", r.title);
  add("作者昵称", r.author?.name);
  add("作者主页编号", r.author?.id);
  add("发布时间", r.at == null ? null : date(r.at));
  for (const [key, name] of Object.entries(site.counts)) add(name, r.n?.[key] == null ? null : (r.approx?.includes(key) ? "约 " : "") + r.n[key]);
  for (const [key, def] of Object.entries(site.extra)) rows.push([def.name, extra(def, r.x?.[key])]);
  add("检测分数", r.s + "%");
  add("检测的字数", r.c);
  add("全文字数", r.total, "未发送（只在检测了开头部分、并且知道全文多长时才有）");
  add("句子数", r.sents, "未发送");
  add("检测范围", pick(SCOPE, r.scope));
  add("你当时所在的页面", pick(WHERE, r.where));
  add("你的操作", pick(ACT, r.act), "没有记录");
  add("正文指纹", r.fp);
  add("检测日期（UTC）", new Date(r.day * 86400000).toISOString().slice(0, 10));
  add("版本和模型", build ? `${build.v} · ${build.model} · 阈值 ${build.th.join(" / ")}` : null);
  return rows;
}

export function mountCommunity({ openSettings = () => {}, privacy = "" } = {}) {
  if (!endpoint) return;
  for (const a of document.querySelectorAll("a.stats-what")) a.href = privacy;
  const share = el("share-counts"), progress = el("share-progress"), posts = el("share-posts"), note = el("posts-progress");
  // Post records exist only with the cloud collector; the loopback trial sends counts.
  if (!cloud) { el("posts-row").remove(); el("posts-ask").remove(); el("waiting").remove(); }
  const ask = el("posts-ask");
  let shown = PAGE;
  // The card that says the counts are on was on screen in this panel. The question about posts is then left for
  // the next time the panel opens: the two are never shown together, and never one in the place of the other.
  let noticed = false;
  // Until this moment a click on the yes is not an answer: the card has just appeared or moved, and the click
  // was aimed at whatever stood there before. The button says so while it lasts (aria-disabled, faded). Focusing
  // the button scrolls it into view: that scroll is the reader's own doing, not a move under the pointer.
  const yes = el("posts-yes");
  let steady = 0, calm = 0, focusedAt = -Infinity;
  const moved = () => {
    steady = performance.now() + 700;
    yes?.setAttribute("aria-disabled", "true");
    clearTimeout(calm);
    calm = setTimeout(() => yes?.removeAttribute("aria-disabled"), 700);
  };
  const scrolled = () => { if (performance.now() - focusedAt > 250) moved(); };
  // The card that says the counts are on, answered with the pointer: it keeps its place, invisible and inert, until the
  // pointer has left it or a second has passed, so that what lies below it does not move up under the pointer
  // between the two clicks of a double click. For that second, the second click of a double click is taken by
  // nothing in the panel, also where the pointer slipped off the card in between.
  let leaving = false;
  function leave() {
    const card = el("stats-note"), main = el("main");
    if (leaving || card.hidden) return;
    const box = card.getBoundingClientRect();
    const outside = (e) => { if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) done(); };
    const swallow = (e) => { if (e.detail > 1) { e.preventDefault(); e.stopImmediatePropagation(); } };
    setTimeout(() => { main.removeEventListener("click", swallow, true); done(); }, 1000);
    function done() {
      if (!leaving) return;
      removeEventListener("pointermove", outside, true);
      card.inert = false; card.style.visibility = "";
      leaving = false;
      refresh();
    }
    addEventListener("pointermove", outside, true);
    main.addEventListener("click", swallow, true);
    card.inert = true; card.style.visibility = "hidden";
    leaving = true;
  }

  // One record: a line that says which post, and under it everything that will be sent about it. A record this
  // version cannot draw (a damaged queue, another version's) still gets a line, and can be deleted.
  function row({ r, build, sentOut }) {
    const box = make("details", "", "post"), head = make("summary"), line = make("p");
    const remove = make("button", sentOut ? "从本机删除（可能已经送达）" : "删除这条", "link");
    const waits = () => (sentOut ? [make("small", "已发出，等待确认")] : []);
    let key = null;
    try {
      const site = pick(PLATFORMS, r.p), type = site && pick(site.types, r.t);
      if (!type) throw new Error("not a post this version knows");
      key = postKey(r);
      head.append(make("b", [site.name, type.name, r.s + "%"].join(" · ")), make("span", r.title ?? "标题" + ABSENT), ...waits());
      const list = make("dl");
      for (const [name, value] of fields(r, build)) list.append(make("dt", name), make("dd", value));
      const open = links(r).post;
      if (open) { const a = make("a", "打开这个帖子", "link"); a.href = open; a.target = "_blank"; a.rel = "noopener"; line.append(a); }
      box.append(head, list, line);
    } catch {
      key = null;
      head.replaceChildren(make("b", UNREADABLE), ...waits());
      line.replaceChildren();
      box.replaceChildren(head, line);
    }
    remove.onclick = () => { if (key) discardPosts([key]); else discardPosts(null, [JSON.stringify(r)]); refresh(); };
    line.append(remove);
    return box;
  }
  const part = (focused) => (!focused ? null : focused.tagName === "SUMMARY" ? "summary" : focused.tagName === "A" ? "a" : "button");
  const none = make("span", "现在没有等待发送的记录。自动检测完一个帖子后，它会出现在这里。"), more = make("button", "", "link");
  more.onclick = () => {
    const from = shown;
    shown += PAGE;
    refresh();
    el("waiting-list").querySelectorAll(":scope > .post")[from]?.querySelector("summary").focus();
  };
  // The queue is written all the time. Only the rows that changed are made again: the others keep their place,
  // what the reader opened, and the keyboard focus. Focus on a row that is gone moves to the row that took its place.
  function list(items) {
    const box = el("waiting-list"), old = [...box.querySelectorAll(":scope > .post")];
    const active = box.contains(document.activeElement) && document.activeElement !== more ? document.activeElement : null;
    const from = active?.closest(".post"), index = old.indexOf(from), role = part(active);
    const have = new Map(old.map((e) => [e.dataset.slot, e])), taken = new Set(), next = [];
    for (const item of items.slice(0, shown)) {
      // A row is the same row while it stands for the same post; a record that names no post, while it is the same record.
      const names = [item.r?.p, item.r?.t, item.r?.id];
      let slot = (item.sentOut ? "sent " : "waiting ") + JSON.stringify(names.every((v) => typeof v === "string") ? names : item.r ?? null);
      while (taken.has(slot)) slot += "+";
      taken.add(slot);
      const text = JSON.stringify([item.r, item.build]);
      let node = have.get(slot);
      if (node?.dataset.text !== text) {
        const fresh = row(item);
        fresh.dataset.slot = slot; fresh.dataset.text = text;
        if (node?.open) fresh.open = true;
        node = fresh;
      }
      next.push(node);
    }
    for (const e of old) if (!next.includes(e)) e.remove();
    next.forEach((node, i) => { if (box.children[i] !== node) box.insertBefore(node, box.children[i] ?? null); });
    if (items.length) none.remove(); else if (!none.isConnected) box.prepend(none);
    if (items.length > shown) {
      more.textContent = "再显示 " + Math.min(PAGE, items.length - shown) + " 条（还有 " + (items.length - shown) + " 条）";
      if (!more.isConnected) box.append(more);
    } else more.remove();
    if (!active || document.activeElement === active) return;
    const same = active.isConnected ? active : next.find((e) => e.dataset.slot === from?.dataset.slot)?.querySelector(role === "summary" ? "summary" : role === "a" ? "a, summary" : "button");
    const target = same ?? next[Math.min(index, next.length - 1)]?.querySelector("summary") ?? el("waiting-title");
    target.focus();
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
  // Everything waiting, as it stands in the queue: first what a batch already took along, then the rest.
  function waiting(q) {
    const of = (from, sentOut) => (Array.isArray(from?.posts) ? from.posts : []).map((r) => ({ r, build: from.builds?.[r?.b ?? 0], sentOut }));
    return [...of(q?.batch, true), ...of(q?.pending, false)];
  }
  // A queue this version cannot read must not take the switches away.
  function refresh() { try { paint(); } catch (e) { console.warn("statistics panel", e); } }
  function paint() {
    const on = sharing();
    // The card that says the counts are on is for a reader who has not chosen: shown until it is answered.
    const telling = choice() === null && localStorage.getItem(NOTICE) !== "1";
    if (telling) noticed = true;
    el("stats-note").hidden = !telling && !leaving;
    share.checked = on;
    progress.hidden = !on;
    // "Only on this device" is true of the footprint page while nothing of it is counted for sending.
    el("foot-local").hidden = on;
    let q = null;
    try { q = JSON.parse(localStorage.getItem(QUEUE)); } catch { /* damaged queue */ }
    if (!q || typeof q !== "object") q = null;
    const pending = q?.pending?.detections || 0;
    // The queue is deleted by switching off and by clearing the footprint, and what it knew of earlier
    // deliveries goes with it: "none yet" is said of the time since then only.
    const state = (q?.confirmed ? "上次送达 " + when(q.confirmed) + (q.received ? "，" + q.received + " 次。" : "。") : "开启或上次清空以来，还没有发送过。") +
      (unreachable(q) ? "统计服务暂时连不上，每天再试一次。" : "") +
      (q?.batch ? "有 " + q.batch.detections + " 次已发出、等待确认，" + when(q.next) + " 后重试。" : "") +
      "待发 " + pending + " 次" + (q?.batch ? "。" : pending < 5 ? "，满 5 次后发送。" : "，最早 " + when(q.next) + " 发送。");
    progress.textContent = state;
    el("shared-state").textContent = on ? "基础统计已开启。" + state : "没有分享任何统计，以上数字只在这台设备上。";
    if (!cloud) return;
    const sharingPosts = posting(), asking = on && postsChoice() === null && !noticed;
    if (asking && ask.hidden) moved();
    ask.hidden = !asking;
    posts.disabled = !on;
    posts.checked = sharingPosts;
    note.hidden = !sharingPosts;
    el("waiting").hidden = !sharingPosts;
    if (!sharingPosts) return;
    const items = waiting(q);
    // After "conflict" the collector holds the batch as it first arrived, with post records that were no longer on
    // this computer when it was confirmed: no number is known for it.
    note.textContent = "待发 " + items.length + " 条" + (q?.receivedMore ? "，上一批已送达；其中有在确认前已不在这台设备上的帖子记录，它们可能已经送到" :
      q?.receivedPosts != null ? "，上一批送达 " + q.receivedPosts + " 条" : "") + "。在检测足迹里能逐条查看和删除。";
    el("waiting-count").textContent = items.length + " 条";
    el("waiting-clear").hidden = !items.length;
    list(items);
  }
  // A click from the keyboard (detail 0) has no pointer that something could move under.
  el("note-ok").onclick = (e) => { if (e.detail) leave(); localStorage.setItem(NOTICE, "1"); refresh(); };
  el("note-off").onclick = (e) => { if (e.detail) leave(); localStorage.setItem(NOTICE, "1"); decide(false); };
  el("shared-settings").onclick = openSettings;
  share.disabled = false;
  share.onchange = () => decide(share.checked);
  if (cloud) {
    // Anything above the question that changes size moves it; so does scrolling, and showing it at all.
    const watch = new ResizeObserver(moved);
    for (let e = ask; e; e = e.previousElementSibling) watch.observe(e);
    addEventListener("scroll", scrolled, { passive: true, capture: true });
    addEventListener("resize", moved);
    yes.addEventListener("focus", () => { focusedAt = performance.now(); });
    // The second click of a double click is not an answer either, wherever its first click landed.
    yes.onclick = (e) => { if (e.detail > 1 || performance.now() < steady) return; decidePosts(true); };
    el("posts-no").onclick = () => decidePosts(false);
    posts.onchange = () => decidePosts(posts.checked);
    el("waiting-clear").onclick = () => {
      let q = null;
      try { q = JSON.parse(localStorage.getItem(QUEUE)); } catch { /* damaged queue */ }
      if (!confirm("删除这台设备上全部 " + waiting(q).length + " 条待发送的帖子信息？已发出的可能已经送达。基础统计不受影响，此操作无法撤销。")) return;
      discardPosts();
      refresh();
      el("waiting-title").focus();
    };
  }
  window.addEventListener("storage", e => {
    if (!e.key || [SHARE, POSTS, NOTICE, QUEUE].includes(e.key)) refresh();
  });
  el("community").hidden = false;
  el("shared").hidden = false;
  PULSE_SYNC: mountSyncNow({ url: cloud, section: el("community") });
  refresh();
}
