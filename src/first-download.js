// Only the tab opened by a fresh installation is eligible. A missing network hint
// is common on desktop and does not establish whether the connection is metered.
export function manualReason({ onLine, connection }) {
  if (onLine === false) return "当前离线，联网后可继续下载。";
  if (connection?.saveData) return "已开启省流模式，准备好后再下载。";
  if (connection?.type === "cellular") return "正在使用蜂窝网络，建议连接 Wi-Fi 后再下载。";
  return "";
}
