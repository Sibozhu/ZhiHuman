import { COUNT_TIME, POST_TIME, allowedSince } from "./report_dates.js";

// Before the two switches were merged, a missing start meant undated only.
// Reading settings (including after an update) must never grant a start.
export function setDatedSharing(key, on) {
  if (!on) localStorage.removeItem(key);
  else if (allowedSince(key) === Infinity) localStorage.setItem(key, String(Date.now()));
}

export function usageText(on, firefox) {
  const timing = on && allowedSince(COUNT_TIME) === Infinity
    ? "沿用旧版设置，分钟分布不带日期。重新开启后按北京日期和分钟汇总。"
    : "按北京日期和分钟汇总次数，分日时段保留 90 天。";
  return "帮我们了解人乎用得怎么样：每天最多发两批汇总，含检测次数、字数、分数分布、各平台次数和分数总和、客户端类别、插件和模型版本、活跃日间隔、随机编号。不含正文和网址。" +
    timing + (firefox ? "需 Firefox 允许，分平台统计还需浏览活动授权。" : "");
}

export function postTimeText(on) {
  return on && allowedSince(POST_TIME) === Infinity
    ? "沿用旧版设置，分钟分布不带日期。重新开启后按北京日期和分钟另发汇总。"
    : "按北京日期和分钟另发汇总，不逐帖标时，分日时段保留 90 天。";
}
