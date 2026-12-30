import { firefoxConsent } from "./firefox-consent.js";
import { mountReport } from "./report_diagnostics.js";
import { p95 } from "./pulse_study.js";
import { COUNT_TIME, POST_TIME, allowedSince } from "./report_dates.js";
import { discardTiming, SHARE, PLATFORM_SHARE, discardPlatforms, POSTS, NOTICE, QUEUE, independent, standalone, cloud, sharing, choice, posting, postsChoice, discardPosts, endpoint, unreachable, EXTRA, pilot, gate, accelerated } from "./community.js";
// Test builds with PULSE_SYNC=1 only: build.mjs drops every statement labelled PULSE_SYNC from any other build, and
// this module with it.
import { mountSyncNow } from "./sync_now.js";

const el = id => document.getElementById(id);
const make = (tag, text = "", cls = "") => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };

export function mountCommunity({ privacy = "", extension, model, diagnostics } = {}) {
  if (!endpoint) return;
  for (const a of document.querySelectorAll("a.stats-what")) a.href = privacy;
  const share = el("share-counts"), progress = el("share-progress"), posts = el("share-posts");
  // Post records exist only with the cloud collector; the loopback trial sends counts.
  if (!cloud) { el("posts-row").remove(); el("posts-ask").remove(); }
  const ask = el("posts-ask");
  const timing=independent ? [[COUNT_TIME,"counts"],[POST_TIME,"posts"]] : [];
  for(const [key,scope] of timing){
    const toggle=el("time-"+scope);
    toggle.onchange=()=>{
      if(toggle.checked && (scope==="counts"?sharing():posting()))localStorage.setItem(key,String(Date.now()));
      else {localStorage.removeItem(key);discardTiming(key);}
      refresh();
    };
  }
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
  if (independent) mountReport(extension, model, diagnostics);
  const about = el("share-posts-about");
  if (independent) {
    ask.querySelector("p").firstChild.textContent += "另按北京分钟汇总次数，不逐帖标时。每 24 小时最多单独发一批，关闭使用统计后仍会分享。";
  }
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
    refresh();
  }
  async function decidePosts(on) {
    if (on && firefoxConsent.active && (!await firefoxConsent.request(true) || (!independent && !sharing()))) { refresh(); return; }
    localStorage.setItem(POSTS, on ? independent ? "independent" : "1" : "0");
    if (!on) discardPosts();
    refresh();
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
      q?.capped ? "待发统计已满，腾出空间前新增检测只记在本机。" : "";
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
      about.firstChild.textContent="分享标题、作者、赞评数、检测分数、正文指纹和展开或点开操作，不含正文。另按北京分钟汇总次数，不逐帖标时。这会让人乎知道你读过哪些帖子，用于改进模型。每 24 小时最多一批。" +
        (legacy?"沿用旧版选择，关闭使用统计会同时关闭帖子分享。":"默认关闭。开启后独立发送，关闭使用统计不会停止帖子分享。");
    }
    posts.checked = sharingPosts;
    for(const [key,scope] of timing){
      const active=scope==="counts"?on:sharingPosts;
      const toggle=el("time-"+scope);
      el("time-"+scope+"-row").hidden=!active;
      if(!active && allowedSince(key)!==Infinity){
        localStorage.removeItem(key);discardTiming(key);
      }
      toggle.checked=active && allowedSince(key)!==Infinity;
    }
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
  }
  window.addEventListener("storage", e => {
    if (!e.key || [SHARE, POSTS, NOTICE, QUEUE, EXTRA, PLATFORM_SHARE, COUNT_TIME, POST_TIME].includes(e.key)) refresh();
  });
  if (firefoxConsent.active) {
    const text = "经 Firefox 允许后，每天最多发两批，含浏览器类别、插件和模型版本、活跃日间隔、检测次数、日期、分钟分布、字数、分数分布和随机编号。分平台统计还需浏览活动授权。";
    el("share-counts-about").firstChild.textContent=text;
    el("stats-note").querySelector("p").firstChild.textContent=text;
    firefoxConsent.watch(() => { refresh(); });
  }
  el("community").hidden = false;
  PULSE_SYNC: mountSyncNow({ url: cloud, section: el("community") });
  refresh();
}
