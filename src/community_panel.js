import { SHARE, QUEUE, sharing, endpoint } from "./community.js";

export function mountCommunity() {
  if (!endpoint) return;
  const share = document.getElementById("share-counts");
  share.checked = sharing();
  share.disabled = false;
  share.onchange = () => {
    if (share.checked) localStorage.setItem(SHARE, "1");
    else {
      localStorage.removeItem(SHARE);
      localStorage.removeItem(QUEUE);
    }
  };
  window.addEventListener("storage", e => {
    if (!e.key || e.key === SHARE) share.checked = sharing();
  });
  document.getElementById("community").hidden = false;
}
