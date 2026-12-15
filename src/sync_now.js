// 「立即同步」: test builds only (PULSE_SYNC=1). A store build sends at most one batch a day, the first a day after
// counting starts; a maintainer who has just run a test playbook wants the data on the admin dashboard now. Nothing
// of this file is in a build without the flag: the only call to it is a statement labelled PULSE_SYNC, which
// build.mjs drops (esbuild's dropLabels), and with it this module. test/pulse-sync.mjs checks the built bundle.
//
// It uses the outbox of the store build as it is: the same batch, the same checks, the same handling of every
// answer. All it does is make the queue due now, and when the collector answers "limited" (this installation sent
// a batch today), give the installation a new random id and send the same batch again. The collector keys its
// daily limit by the installation id and recognises a batch by its id and contents, so the batch keeps its id.
import { QUEUE, outbox, sharing } from "./community.js";

const ON = typeof __PULSE_SYNC__ !== "undefined" && __PULSE_SYNC__ === true;
// The collector refuses a batch of fewer detections (src/community.js waits for as many).
export const MIN = 5;
// Batches sent from this panel since it opened, kept for the panel's session (a reload keeps them).
export const LOG = "pulse-sync-log-v1";
// At most this many requests per click: the batch already waiting, the one frozen from what is pending, and one
// new installation id for each.
const ROUNDS = 4;

const read = () => { try { return JSON.parse(localStorage.getItem(QUEUE)); } catch { return null; } };
const save = (q) => localStorage.setItem(QUEUE, JSON.stringify(q));
const done = (e) => e.reply?.id === e.id || e.reply?.error === "conflict";

// One click. `report(entry)` is told of every request as it leaves and again when its answer is in. Resolves to
// { state, need?, sent }: "off" (no collector or the counts are switched off), "few" (nothing waiting and fewer than
// MIN detections pending: `need` more), "sent" (see `sent` for each answer).
export function syncer(url, send = fetch, now = Date.now, report = () => {}) {
  let running = null;
  const sent = [];
  const box = outbox(url, async (to, options) => {
    const body = JSON.parse(options.body);
    const entry = { id: body.id, install: body.install, detections: body.detections, posts: Array.isArray(body.posts) ? body.posts.length : 0, at: now(), reply: undefined };
    sent.push(entry);
    report(entry);
    try {
      const r = await send(to, options);
      entry.reply = r.ok ? await r.clone().json().catch(() => ({ http: r.status })) : { http: r.status };
      return r;
    } catch (error) {
      entry.reply = { failed: true };
      throw error;
    } finally { report(entry); }
  }, now);
  async function run() {
    if (!url || !sharing()) return { state: "off", sent: [] };
    const from = sent.length;
    const rotated = new Set();
    for (let round = 0; round < ROUNDS; round++) {
      const q = read();
      if (!q || typeof q !== "object" || (!q.batch && !(q.pending?.detections >= MIN))) {
        if (sent.length === from) return { state: "few", need: MIN - (q?.pending?.detections || 0), sent: [] };
        break;
      }
      q.next = now();
      save(q);
      const before = sent.length;
      // A request that got no answer rejects; its entry says so.
      try { await box.flush(); } catch { /* see the entry */ }
      if (sent.length === before) break;
      const last = sent.at(-1);
      if (last.reply?.error === "limited" && !rotated.has(last.id)) {
        const latest = read();
        if (latest?.batch?.id !== last.id) break;
        rotated.add(last.id);
        last.rotated = true;
        latest.install = crypto.randomUUID();
        latest.batch.install = latest.install;
        save(latest);
        continue;
      }
      if (!done(last)) break;
    }
    return { state: "sent", sent: sent.slice(from) };
  }
  // A second click while one is running gets the same answer.
  return () => (running ??= run().finally(() => { running = null; }));
}

// What an answer was, in words. The collector's own word stays in it, for the maintainer.
export function answer(e) {
  const r = e.reply;
  if (r === undefined) return "发送中…";
  if (r.failed) return "没有收到回复（网络不通或超时），批次留在本机，之后照常重试";
  if (r.http) return "HTTP " + r.http + "：不是统计服务的回答";
  if (r.id === e.id) return "已送达" + (e.posts ? "，帖子记录收下 " + (Number.isInteger(r.received) ? r.received : e.posts) + " 条" : "");
  if (r.error === "conflict") return "conflict：统计服务已有这一批，算作已送达";
  if (r.error === "limited") return "limited：这个安装今天已经发过一批" + (e.rotated ? "，已换一个新的随机安装编号重发" : "");
  const words = { quota: "统计服务的额度暂时用完", busy: "统计服务忙", unavailable: "统计服务出错", size: "这一批太大", invalid: "统计服务不接受这一批的格式" };
  return (r.error ? r.error + "：" + (words[r.error] ?? "统计服务拒收") : "看不懂的回答") + "，没有存下";
}

function remembered() {
  try { const v = JSON.parse(sessionStorage.getItem(LOG)); return Array.isArray(v) ? v : []; } catch { return []; }
}
function remember(list) { try { sessionStorage.setItem(LOG, JSON.stringify(list.slice(-50))); } catch { /* the list on screen stays */ } }

// The button, its line and the list, at the end of the statistics part of the settings.
export function mountSyncNow({ url, section, send = fetch }) {
  if (!ON || !url || !section) return;
  const make = (tag, text = "", props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);
  const box = make("div", "", { id: "sync-now" });
  box.style.marginTop = "12px";
  const button = make("button", "立即同步", { id: "sync-now-btn", type: "button" });
  const about = make("p", "测试版专用：把现在待发的统计立刻打成一批发出，不等每天一批的时间。一批至少要有 " + MIN +
    " 次检测；帖子信息只在你同意分享时才带上。统计服务说这个安装今天已经发过时，换一个新的随机安装编号再发同一批。下面列出这次打开侧边栏以来发出的批次号和统计服务的回答，维护者可以凭批次号在后台找到并撤回。", { className: "hint", id: "sync-now-about" });
  const state = make("p", "", { className: "hint", id: "sync-now-state" });
  state.setAttribute("role", "status");
  const list = make("ol", "", { id: "sync-now-log" });
  list.style.cssText = "margin:4px 0;padding-left:18px;font-size:12px;overflow-wrap:anywhere";
  box.append(button, about, state, list);
  section.append(box);
  // Earlier entries of this session as they were stored, and this panel's own entries themselves: their answers
  // and rotations are written into them as they come.
  const log = remembered();
  function draw() {
    list.replaceChildren(...log.map((e) => {
      const li = make("li");
      const id = make("code", e.id);
      id.style.userSelect = "all";
      li.append(new Date(e.at).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }) + " · 批次号 ", id,
        " · " + e.detections + " 次检测" + (e.posts ? "、" + e.posts + " 条帖子记录" : "") + " · " + answer(e));
      return li;
    }));
    list.hidden = !log.length;
    remember(log);
  }
  const changed = () => dispatchEvent(new StorageEvent("storage", { key: QUEUE }));
  const go = syncer(url, send, Date.now, (entry) => {
    if (!log.includes(entry)) log.push(entry);
    draw();
    changed();
  });
  button.onclick = async () => {
    button.disabled = true;
    state.textContent = "正在发送…";
    try {
      const r = await go(), last = r.sent.at(-1);
      state.textContent = r.state === "off" ? "基础统计已关闭，没有可发送的。" :
        r.state === "few" ? "待发 " + (MIN - r.need) + " 次检测，还差 " + r.need + " 次才能发送（统计服务要求一批至少 " + MIN + " 次）。" :
        !last ? "没有发出请求：等待的数据凑不成一批（太久没送达的一批已放弃，或这个版本读不懂已清掉），见上面的待发状态。" :
        "发出 " + r.sent.length + " 次请求，" + (done(last) ? "最后一批已送达。" : "最后一批没有送达，见下面的回答。");
    } catch (e) {
      state.textContent = "同步失败：" + (e?.message || e);
    } finally {
      draw();
      button.disabled = false;
      changed();
    }
  };
  draw();
}
