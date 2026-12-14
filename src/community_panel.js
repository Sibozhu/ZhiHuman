import { BASIC, DETAIL, SHARE, QUEUE, READING, enabled, endpoint } from "./community.js";
import { day } from "./activity.js";

export function mountCommunity(sync) {
  const el = id => document.getElementById(id);
  const basic = el("basic-local"), detail = el("reading-local"), share = el("share-counts");
  function render() {
    basic.checked = enabled(BASIC);
    detail.checked = enabled(DETAIL);
    share.disabled = !endpoint || !basic.checked;
    share.checked = !!endpoint && basic.checked && enabled(SHARE);
    el("share-state").hidden = !!endpoint;
    el("reading-result").hidden = !detail.checked;
    if (!detail.checked) return;
    let rows = {};
    try { rows = JSON.parse(localStorage.getItem(READING) || "{}") || {}; } catch {}
    const now = new Date();
    const n = Array.from({ length: 30 }, (_,i) => rows[day(now,-i)]?.opened || 0).reduce((a,b) => a+b,0);
    el("reading-result").textContent = "近 30 天 · 知乎卡片展开 " + n.toLocaleString() + " 次";
  }
  basic.onchange = detail.onchange = share.onchange = event => {
    if (event.target === basic) localStorage.setItem(BASIC, basic.checked ? "1" : "0");
    if (event.target === detail) {
      localStorage.setItem(DETAIL, detail.checked ? "1" : "0");
      if (!detail.checked) localStorage.removeItem(READING);
    }
    if (!enabled(BASIC) || (event.target === share && !share.checked)) {
      localStorage.removeItem(SHARE);
      localStorage.removeItem(QUEUE);
    } else if (event.target === share && endpoint) localStorage.setItem(SHARE, "1");
    render();
    sync();
  };
  window.addEventListener("storage", e => { if ([BASIC, DETAIL, SHARE, READING, null].includes(e.key)) render(); });
  el("community").hidden = false;
  render();
}
