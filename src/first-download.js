// A restart must never turn an interrupted transfer into permission to use the
// network. This flag only chooses the label for the next manual action.
export const DOWNLOAD_STATE = "model-download-state";
export function downloadState() { try { return localStorage.getItem(DOWNLOAD_STATE); } catch { return null; } }
export function rememberDownload(state) {
  try { if (state) localStorage.setItem(DOWNLOAD_STATE, state); else localStorage.removeItem(DOWNLOAD_STATE); } catch { /* OPFS still retains the partial files. */ }
}

// Only the tab opened by a fresh installation is eligible. A missing network hint
// is common on desktop and does not establish whether the connection is metered.
export function manualReason({ onLine, connection }) {
  if (onLine === false) return "当前离线，联网后可继续下载。";
  if (connection?.saveData) return "已开启省流模式，准备好后再下载。";
  if (connection?.type === "cellular") return "正在使用蜂窝网络，建议连接 Wi-Fi 后再下载。";
  return "";
}
