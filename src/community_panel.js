import { firefoxConsent } from "./firefox-consent.js";
import { PLATFORMS, postKey, links } from "./post_record.js";
import { mountReport } from "./report_diagnostics.js";
import { p95 } from "./pulse_study.js";
import { SHARE, PLATFORM_SHARE, discardPlatforms, POSTS, NOTICE, QUEUE, POST_QUEUE, independent, standalone, cloud, sharing, choice, posting, postsChoice, discardPosts, endpoint, unreachable, EXTRA, pilot, gate, accelerated } from "./community.js";
// Test builds with PULSE_SYNC=1 only: build.mjs drops every statement labelled PULSE_SYNC from any other build, and
// this module with it.
import { mountSyncNow } from "./sync_now.js";

const el = id => document.getElementById(id);
const make = (tag, text = "", cls = "") => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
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
  add("全文字数", r.total, "未发送");
  add("句子数", r.sents, "未发送");
  add("检测范围", pick(SCOPE, r.scope));
  add("你当时所在的页面", pick(WHERE, r.where));
  add("你的操作", pick(ACT, r.act), "没有记录");
  add("正文指纹", r.fp);
  add("检测日期（UTC）", new Date(r.day * 86400000).toISOString().slice(0, 10));
  add("版本和模型", build ? `${build.v} · ${build.model} · 阈值 ${build.th.join(" / ")}` : null);
  return rows;
}

export function mountCommunity({ privacy = "", extension, model } = {}) {
  if (!endpoint) return;
  for (const a of document.querySelectorAll("a.stats-what")) a.href = privacy;
  const share = el("share-counts"), progress = el("share-progress"), posts = el("share-posts");
  // Post records exist only with the cloud collector; the loopback trial sends counts.
  if (!cloud) { el("posts-row").remove(); el("posts-ask").remove(); }
  const ask = el("posts-ask");
  let extra, summary, help;
  // Existing explicit refusals survive the migration to one aggregate control.
  if (cloud && !pilot && localStorage.getItem(PLATFORM_SHARE)==="0") {
    el("share-counts-about").append(" 已保留旧版选择，分平台数据不发送。");
  }
  if(pilot){
    const notice=el("stats-note");
    notice.querySelector("h2").textContent="参加回传内测？";
    const text="开启后，检测次数、字数、分数分布、最近检测日期和随机编号等汇总经 Cloudflare 发往 Google，每 24 小时最多一批。额外回传需在设置中单独开启。";
    notice.querySelector("p").firstChild.textContent=text;
    el("share-counts-about").firstChild.textContent=text;
    el("note-ok").textContent="同意分享汇总";
    el("note-off").textContent="不用了";
  }
  if(pilot){
    const row=make("label","","sw");
    extra=make("input","","tog");
    extra.type="checkbox";extra.id="pilot-extra";
    row.append(make("span","允许提前回传一批"),extra);
    help=make("p","","hint");
    help.id="pilot-help";extra.setAttribute("aria-describedby",help.id);
    progress.after(row,help);
    const study=make("details","","more");
    summary=make("div","","hint");
    study.append(make("summary","本机内测记录"),summary);
    help.after(study);
    extra.onchange=()=>{localStorage.setItem(EXTRA,extra.checked?"1":"0");refresh();};
  }
  if (gate) for (const el of [document.querySelector("#stats-note p"),document.querySelector("#share-counts-about")]) {
    el.firstChild.textContent=el.firstChild.textContent.replace("每天最多发一次","每天最多发两批");
  }
  const preview = independent ? mountReport(extension,model) : null;
  const about = el("share-posts-about");
  if (independent) {
    ask.querySelector("p").firstChild.textContent += "每 24 小时最多单独发一批，关闭使用统计后仍会分享。";
  }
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
    const remove = make("button", sentOut ? "删除（可能已送达）" : "删除这条", "link");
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
  const more = make("button", "", "link");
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
    if (items.length > shown) {
      more.textContent = "显示更多";
      if (!more.isConnected) box.append(more);
    } else more.remove();
    if (!active || document.activeElement === active) return;
    const same = active.isConnected ? active : next.find((e) => e.dataset.slot === from?.dataset.slot)?.querySelector(role === "summary" ? "summary" : role === "a" ? "a, summary" : "button");
    const target = same ?? next[Math.min(index, next.length - 1)]?.querySelector("summary") ?? el("waiting-title");
    target.focus();
  }
  async function decide(on) {
    if (on && firefoxConsent.active && !await firefoxConsent.request(false)) { refresh(); return; }
    localStorage.setItem(SHARE, on ? "1" : "0");
    if (!on) {
      if (cloud && !pilot) discardPlatforms();
      if(pilot) localStorage.removeItem(EXTRA);
      if (postsChoice() && !standalone()) {
        localStorage.setItem(POSTS, "0");
        discardPosts();
      }
      localStorage.removeItem(QUEUE);
    }
    refresh(); preview?.();
  }
  async function decidePosts(on) {
    if (on && firefoxConsent.active && (!await firefoxConsent.request(true) || (!independent && !sharing()))) { refresh(); return; }
    localStorage.setItem(POSTS, on ? independent ? "independent" : "1" : "0");
    if (!on) discardPosts();
    refresh(); preview?.();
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
    // Once per notice revision, including upgrades. Never present it as enabled after opting out.
    const telling = (pilot ? choice() === null : on) && localStorage.getItem(NOTICE) !== "1";
    if (telling) noticed = true;
    el("stats-note").hidden = !telling && !leaving;
    share.checked = on;
    let q = null;
    try { q = JSON.parse(localStorage.getItem(QUEUE)); } catch { /* damaged queue */ }
    if (!q || typeof q !== "object") q = null;
    // Nothing about when batches leave or how much is waiting (the owner, 2026-12-16): the line under the switch is
    // there only for a problem the reader should know of. The privacy page promises that the settings say so while
    // the collector cannot be reached.
    const problem = !on ? "" : unreachable(q) ? "暂时连不上统计服务。" :
      q?.capped ? "本批统计达到上限，后续检测只记在本机。" : "";
    progress.textContent = problem;
    progress.hidden = !problem;
    if (!cloud) return;
    const sharingPosts = posting(), asking = on && postsChoice() === null && !noticed;
    if(pilot){
      extra.checked=accelerated();
      extra.disabled=!on || sharingPosts;
      const phase=sharingPosts?"分享帖子信息期间暂停。":!q?.earlyAvailable?"观察期只按常规回传，勾选后将在试发开放时生效。":"试发已开放。";
      help.textContent=phase+"仅限纯汇总，满 50 次后等 15～30 分钟，每 24 小时最多额外一批，两批至少相隔 2 小时。";
      const s=q?.study;
      const pending=(q?.pending?.detections||0)+(q?.batch?.detections||0);
      summary.replaceChildren(make("p",`首批之后已观察 ${s?.windows||0} 个完整周期。累计发出 ${q?.requests||0} 次请求，确认 ${q?.acks||0} 批，其中提前 ${q?.boosts||0} 批。待确认 ${pending} 次检测。`));
      for(const [key,r] of Object.entries(q?.measured||{})){
        if(!r.total)continue;
        const label=key==="trial"?"试发期间":"常规期间";
        summary.append(make("p",`${label}实测 · ${r.total} 次检测，平均等 ${(r.minutes/r.total/60).toFixed(1)} 小时，95% 在 ${p95(r)} 小时以内（封顶）。每千次请求 ${(r.requests*1000/r.total).toFixed(1)} 次。超过 7 天未确认或已放弃 ${r.late} 次。`));
      }
      if(s?.windows)summary.append(make("b",`本机模拟 · ${s.detections} 次检测`));
      if(s?.windows)for(const [k,row] of Object.entries(s.rows)){
        const label=k==="0"?"常规":k+" 次";
        summary.append(make("p",`${label} · 平均等 ${(row.minutes/s.detections/60).toFixed(1)} 小时 · ${row.batches} 批 · 余 ${row.tail} 次`));
      }
      summary.append(make("p","实测不含首批，按小时估算确认耗时。模拟按分钟计算理想发送时间，余数为未满 5 次的检测。两者最长计 24 小时。记录不上传，清空足迹或关闭统计即可删除。"));
    }
    if (asking && ask.hidden) moved();
    ask.hidden = !asking;
    posts.disabled = !independent && !on;
    if (independent) {
      const legacy=sharingPosts && !standalone();
      about.firstChild.textContent="分享标题、作者、赞评数、检测分数、正文指纹和展开或点开操作，不含正文。这会让人乎知道你读过哪些帖子，用于改进模型。每 24 小时最多一批。" +
        (legacy?"沿用旧版选择，关闭使用统计会同时关闭帖子分享。":"默认关闭。开启后独立发送，关闭使用统计不会停止帖子分享。");
    }
    posts.checked = sharingPosts;
    const details = el("waiting"), items = sharingPosts ? waiting(q) : [];
    if (independent && sharingPosts) {
      try { items.push(...waiting(JSON.parse(localStorage.getItem(POST_QUEUE)))); } catch { /* damaged queue */ }
    }
    if (!items.length) {
      if (details.contains(document.activeElement)) posts.focus();
      details.open = false;
    }
    details.hidden = !items.length;
    el("waiting-clear").hidden = !items.length;
    // Leave titles and author details out of the DOM until the disclosure is opened.
    if (details.open) list(items);
    else el("waiting-list").replaceChildren();
  }
  // A click from the keyboard (detail 0) has no pointer that something could move under.
  el("note-ok").onclick = (e) => { if (e.detail) leave(); localStorage.setItem(NOTICE, "1"); if(pilot)decide(true);else refresh(); };
  el("note-off").onclick = (e) => { if (e.detail) leave(); localStorage.setItem(NOTICE, "1"); decide(false); };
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
    el("waiting").ontoggle = refresh;
    el("waiting-clear").onclick = () => {
      if (!confirm("删除本机全部待发送的帖子信息？")) return;
      discardPosts(null, null, true);
      refresh(); preview?.();
      posts.focus();
    };
  }
  window.addEventListener("storage", e => {
    if (!e.key || [SHARE, POSTS, NOTICE, QUEUE, POST_QUEUE, EXTRA, PLATFORM_SHARE].includes(e.key)) refresh();
    if (!e.key || [SHARE, POSTS].includes(e.key)) preview?.();
  });
  if (firefoxConsent.active) {
    const text = "经 Firefox 允许后，每天最多发两批，含浏览器类别、插件和模型版本、检测次数、日期、字数、分数分布和随机编号。分平台统计还需浏览活动授权。";
    el("share-counts-about").firstChild.textContent=text;
    el("stats-note").querySelector("p").firstChild.textContent=text;
    firefoxConsent.watch(() => { refresh(); preview?.(); });
  }
  el("community").hidden = false;
  PULSE_SYNC: mountSyncNow({ url: cloud, section: el("community") });
  refresh();
}
