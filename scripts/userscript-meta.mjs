// The userscript's metadata block (scripts/build-integrations.mjs builds the script with it).
//
// @namespace is not an address that is visited: together with @name it is how Tampermonkey tells which installed
// script a download replaces. It stays the old GitHub Pages address that the first versions were built with; a new
// one would install a second copy next to the first. Every address the script does use is on `siteUrl`.
export const NAMESPACE = "https://sibozhu.github.io/ZhiHuman/";
export const SCRIPT_FILE = "downloads/zhihuman-zhihu.user.js";

export function userscriptMetadata(siteUrl, version) {
  const scriptUrl = new URL(SCRIPT_FILE, siteUrl).href;
  return `// ==UserScript==
// @name         人乎 · ZhiHuman
// @namespace    ${NAMESPACE}
// @version      ${version}
// @description  在浏览器本地检测知乎回答的 AI 写作信号
// @homepageURL  ${siteUrl}
// @supportURL   https://github.com/Sibozhu/ZhiHuman/issues
// @match        https://www.zhihu.com/*
// @noframes
// @run-at       document-idle
// @grant        GM_addStyle
// @downloadURL  ${scriptUrl}
// @updateURL    ${scriptUrl}
// @license      MIT
// ==/UserScript==
`;
}
