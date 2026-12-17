// Built by scripts/site.mjs from src/appeal_rules.js (sha256 1d21104669dc) and site/appeals.js.
(function () {
"use strict";
const R = (function () {
// The rules of the appeals board (申诉公示), in one place for everyone who applies them: the website's pages, the
// extension, and the Apps Script endpoint, whose build inlines this file the way it inlines src/post_record.js.
// The design is ~/zhihuman-design/review-board-spec-v2.md with the owner's decisions of 2026-12-15.
//
// Plain data and plain functions only: no imports, no DOM, no URL or TextEncoder (Apps Script has neither), nothing
// newer than ES2019, and only `export const` and `export function`, so the file runs on its own once the exports
// are taken off. It does not import src/post_record.js either: the part of the vocabulary it needs is copied below
// and test/appeal-rules.mjs holds the copy against the original.
//
// What is said to readers is fixed text here, checked word for word by the tests. The project says nothing about
// any appeal: no text below rates a post, and nothing chooses which words to show by their score.

// The vocabulary's platforms, as far as appeals need them (names, post types, their addresses, the id pattern).
const PLATFORMS = {
  zhihu: {
    name: "知乎",
    types: {
      answer: { name: "回答", url: "https://www.zhihu.com/answer/{id}" },
      article: { name: "专栏文章", url: "https://zhuanlan.zhihu.com/p/{id}" },
    },
    id: "^\\d{1,24}$",
  },
  bili: {
    name: "B 站",
    types: { video: { name: "视频", url: "https://www.bilibili.com/video/{id}" } },
    id: "^BV[A-Za-z0-9]{10}$",
  },
  douban: {
    name: "豆瓣",
    types: {
      movie: { name: "影评", url: "https://movie.douban.com/review/{id}/" },
      book: { name: "书评", url: "https://book.douban.com/review/{id}/" },
      music: { name: "乐评", url: "https://music.douban.com/review/{id}/" },
      www: { name: "长评", url: "https://www.douban.com/review/{id}/" },
    },
    id: "^\\d{1,24}$",
  },
};
// How much of the post a score is about: all of it, its first part, or only the folded excerpt (post_record.js).
const SCOPES = ["full", "head", "excerpt"];

const HOST = "zhihuman.web.app";
const SITE = "https://" + HOST;
// The Firebase project whose Firestore holds the board. The appeal page reads one public claim from it directly
// (owner's decision 8/9); everything else goes through the Apps Script endpoint.
const FIREBASE_PROJECT = "zhihuman-review";

// Sizes and counts. Excerpt lengths count characters (code points) with all white space removed.
const LIMITS = {
  // Bytes of one POST body (UTF-8). A submit with the longest address, token and excerpt the checks let through,
  // every character of them at its longest in JSON, fits (test/appeal-rules.mjs works it out).
  body: 8192,
  excerptMin: 20,
  excerptMax: 300,
  excerptLines: 12,
  excerptChars: 600, // all characters of one excerpt, white space included
  excerptInput: 20000, // longer input is refused before any work is done on it
  token: 2048, // characters of a Turnstile token
  url: 2048, // characters of a link pasted into the form or given to postFromUrl
  postUrl: 512, // characters of the post's address in a request: printable ASCII (the pages send postLink's)
  key: 64,
  handoff: 8000, // characters of the base64url data after #d=
  page: 20, // claims on one page of the list
  pages: 10, // pages of each order
  mine: 500, // the reader's own votes kept in localStorage
  passHours: 2,
  passVotes: 30, // votes, changes and withdrawals on one pass
  refocusMs: 15000, // the appeal page reads again on coming back to the front, at most this often
  refreshMs: 10000, // the 「刷新票数」 button answers at most this often
};
// Hourly ceilings of the endpoint (they are its defaults; ops.py may only lower them). With the appeal page reading
// Firestore directly (decision 8/9), claim reads through the endpoint are only the fallback, and the endpoint uses
// at most 160 UrlFetch calls an hour beside the statistics collector's 625. In UrlFetch calls, except
// votePerClaim (vote operations on one claim) and the counts of submit and report (requests).
const HOURLY = { claim: 20, list: 12, pass: 30, vote: 40, votePerClaim: 20, submit: 8, submitFetch: 24, report: 12, reportFetch: 24, external: 150, maintain: 10, total: 160 };
const LIST = { sorts: ["few", "new", "most"], sort: "few" };
const PICKS = ["h", "a"];
// Turnstile actions, one for each kind of request that carries a token. `vote` is a first vote that brings a token in
// place of a pass: the endpoint makes the pass in the same request and answers it with the vote.
const ACTIONS = { pass: "appeals_pass", vote: "appeals_vote", submit: "appeals_submit", report: "appeals_report" };
// Keys in the reader's own browser storage, all in localStorage. The pass is kept there too, for its two hours,
// across the tabs the extension opens (it is bound to the browser's vid, which is kept there already).
const STORAGE = { sort: "zh-appeals-sort", consent: "zh-appeals-consent", consentValue: "v1", vid: "zh-appeals-vid", mine: "zh-appeals-mine", pass: "zh-appeals-pass" };
// The consent version every write carries as `xb`.
const XB = "v1";

// The model and extension version pairs whose one-click appeals are taken (src=ext). Only released builds of 0.23.0
// and later: a name that was never a model cannot be written into the score line. Before a new version of the
// extension goes to the stores, its pair is added here and the endpoint and the website are deployed again
// (test/appeal-rules.mjs fails while the extension's own build is missing).
const BUILDS = [
  { m: "laya-multilingual-zh-ai-detector-023", x: "0.23.0" },
  { m: "laya-multilingual-zh-ai-detector-023", x: "0.24.0" },
  { m: "laya-multilingual-zh-ai-detector-023", x: "0.24.1" },
  { m: "laya-multilingual-zh-ai-detector-023", x: "0.24.2" },
];
const MIN_VERSION = "0.23.0";

// Report reasons (no 「其他」: decision 16). A report carries no note (decision 11). `mismatch` names the excerpt.
const REPORT_REASONS = {
  illegal: "违法",
  infringe: "侵犯著作权或其他权利",
  personal: "泄露个人信息",
  harass: "骚扰或人身攻击",
  spam: "垃圾信息",
  mismatch: "摘录不是原文或与原文不符",
};
const PARTS = { ext: "扩展一键的摘录", web: "网站表单的摘录" };
// Why a maintainer deleted an appeal. Seen in ops.py only, never on a page.
const DELETE_REASONS = ["illegal", "infringe", "personal", "spam"];

// ---------------------------------------------------------------------------------------------------------------
// Fixed text.

const TEXT = {
  boardTitle: "申诉公示",
  boardPageTitle: "申诉公示 · 人乎（ZhiHuman）",
  claimPageTitle: "申诉 · 人乎（ZhiHuman）",
  submitPageTitle: "提交申诉 · 人乎（ZhiHuman）",
  lede: "觉得人乎把一篇帖子误判成了 AI？可以把它放到这里，请读者凭感觉投票。人乎不评价、不下结论，也不会因为投票结果改变检测。",
  submitButton: "提交申诉",
  stats: { claims: "申诉数", votes: "累计投票数", today: "今天新增的申诉" },
  sorts: { few: "票数最少", new: "最新", most: "票数最多" },
  more: "加载更多",
  lastPage: "更早的申诉可以用上面的链接查找。",
  listNote: "列表在你翻页时票数仍在变，条目可能在页与页之间移动，偶尔重复或漏掉一条。",
  findLabel: "按链接查找",
  rulesTitle: "规则",
  rules: [
    "什么可以申诉：知乎回答、专栏文章，B 站视频，豆瓣影评、书评、乐评、长评。不论人乎给它打了多少分。",
    "提交是匿名的，提交人不写任何文字。每条申诉最多显示两段摘录（人乎扩展一键提交的一段、网站表单提交的一段），每段不超过 300 字，附原文链接。",
    "扩展一键提交的摘录，固定从扩展检测所用正文的开头取，不超过 300 字，在句末截断；开头有无法通过自动检查的内容时，从下一句起取。这个取法与分数无关。网站表单的摘录由提交人自己粘贴。本站都无法核对摘录是否与原文一致，请点原文链接自己看。",
    "投票只有「像人写」「像 AI」两个选项，每个浏览器每条一票，可以改，也可以撤回。投票永久开放，结果公开。",
    "人乎不评价、不建议、不下结论；票数不说明作者是否用了 AI，也不改变人乎的检测结果。",
    "作者要求删除的：只有内容违法或侵犯权利、并经维护者确认时才删除。其他情况不删除，作者可以和其他读者一样投票。",
  ],
  // One line in the footer of every page of the website.
  footer: "项目网站没有访问统计。浏览申诉公示和申诉页时，页面会从 Google 的服务器（美国）读取申诉和票数；提交、投票和举报还会用 Cloudflare 人机验证（美国）。",
  privacyLabel: "隐私政策",
  privacyHref: "/privacy/#appeals",
  // Shown once, in place of the button, before the first submit, vote or report.
  consent: "继续即表示同意：人机验证由 Cloudflare, Inc.（美国）提供，它会收到你的 IP 地址和浏览器信息；你提交的内容和投票存放在 Google LLC（美国）的服务器上，由人乎用于申诉公示。",
  consentAgree: "同意并继续",
  consentDecline: "不同意",
  turnstileError: "人机验证暂时不可用，请稍后再试。",
  // What a request is doing while the reader waits (the endpoint takes a second or more for each).
  verifying: "正在验证…",
  submitting: "正在提交…",
  opening: "已提交，正在打开申诉页…",
  voteSending: "正在记下你的选择…",
  voteUndone: "这一票没有记下，票数已恢复。",
  disclaimer: "这是读者凭感觉的投票，不是鉴定。人乎不评价、不建议、不下结论；票数不说明作者是否用了 AI，也不改变人乎的检测结果。",
  // The appeal page.
  firstAt: "首次申诉 {date}",
  count: "共收到 {n} 次申诉",
  listCount: "申诉 {n} 次",
  tally: "像人写 {h} · 像 AI {a}",
  total: "像人写 {h} · 像 AI {a} · 共 {n} 票",
  original: "原文链接",
  excerptExt: "摘录（人乎扩展一键提交）",
  excerptWeb: "摘录（网站表单提交）",
  sourceExt: "提交时附带：人乎扩展从原文取出并测得（本站无法核对）",
  sourceWeb: "提交人粘贴，未核对原文",
  excerptHidden: "这段摘录被多位读者举报与原文不符，已暂时隐藏，等待维护者处理。",
  question: "你觉得这篇像谁写的？",
  picks: { h: "像人写", a: "像 AI" },
  mine: "你的选择：{pick}",
  change: "改选",
  withdraw: "撤回",
  refresh: "刷新票数",
  report: "举报",
  reportWhy: "举报原因",
  reportPart: "是哪一段摘录",
  reportSend: "提交举报",
  reported: "已收到举报",
  reportedHidden: "已收到举报，这条申诉已暂时隐藏",
  reportedExcerpt: "已收到举报，这段摘录已暂时隐藏",
  hidden: "这条申诉被多位读者举报，已暂时隐藏，等待维护者处理。",
  gone: "这条申诉已由维护者删除。",
  none: "这篇帖子还没有人申诉。",
  paused: "申诉公示暂时停止显示，请稍后再来。",
  badAddress: "这不是一个有效的申诉地址",
  merged: "这篇帖子已经有人申诉过，你的申诉已并入（共 {n} 次）。",
  notStored: "这一来源已有摘录，你的摘录没有另外保存",
  // The submit page.
  submitLede: "提交是匿名的，你不用写任何话。提交后立即公开，所有人都能看到并投票。",
  willSend: "将要发送的内容",
  vidNote: "另外会发送本浏览器的随机编号，用来做到每个浏览器每条只算一次，见隐私政策",
  confirm: "确认提交",
  cancel: "不提交",
  send: "提交",
  handoffBroken: "扩展带来的内容不完整，可以改用下面的表单",
  handoffBuild: "这个扩展版本还没有登记，可以改用下面的表单",
  urlLabel: "帖子链接",
  excerptLabel: "摘录",
  excerptHint: "从原文里复制一段粘贴进来，不超过 300 字",
  excerptNote: "这段摘录会标为『提交人粘贴，未核对原文』公开显示。",
  strip: "去掉这些字符",
  charCount: "{n} / 300 字",
  // The extension.
  appealed: "有人申诉",
  appealedTip: "看读者的申诉和投票",
  appealButton: "认为误报？去申诉",
  appealGoTip: "打开人乎网站的提交页：先给你看将要发送的帖子链接、开头一段摘录和分数，你确认后才会发送",
  noExcerpt: "认为误报？到网站表单申诉",
};

// What each error code of the endpoint (and of the checks below) says. `already`, `notfound` and `quota` say
// something else for some requests: see errorText.
const ERRORS = {
  invalid: "提交的内容格式不对，请刷新页面后再试。",
  chars: "含有不可见或特殊字符，请删去（部分表情符号也含这类字符，例如 FE0F、零宽连接符）",
  length: "摘录去掉空白后要有 20 到 300 字，最多 12 行。",
  url: "只收知乎回答或专栏、B 站视频、豆瓣评论的帖子地址；短链请先在浏览器里打开，再复制地址栏里的地址。",
  link: "摘录里不能有网址。",
  personal: "摘录里不能有手机号、身份证号或邮箱。",
  build: "这个扩展版本还没有登记，可以改用网站表单提交。",
  notAccepted: "这篇帖子不再接受申诉。",
  already: "你已经申诉过这篇",
  verify: "人机验证没有通过，请再试一次。",
  quota: "这一小时的额度已经用完了，请稍后再来。",
  hot: "这条申诉这一小时的投票太多了，请稍后再来",
  frozen: "这一项暂时停止受理，请稍后再来。",
  paused: "申诉公示暂时停止显示，请稍后再来。",
  busy: "现在人多，请过一会儿再试。",
  notfound: "这条申诉已经不存在了。",
  stale: "请从第一页重新浏览",
  unavailable: "人机验证暂时不可用，请稍后再试。",
  network: "连不上服务器，请稍后再试。",
};
const ERRORS_FOR = { already: { report: "你已经举报过这条申诉" }, notfound: { claim: "这不是一个有效的申诉地址" } };
function errorText(code, op) {
  const own = Object.prototype.hasOwnProperty;
  if (op && own.call(ERRORS_FOR, code) && own.call(ERRORS_FOR[code], op)) return ERRORS_FOR[code][op];
  return own.call(ERRORS, code) ? ERRORS[code] : ERRORS.invalid;
}
// "{n}" and the like in TEXT, filled in.
function fill(template, values) {
  return template.replace(/\{([a-z]+)\}/g, (all, name) => (values && Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : all));
}

// Words no page, answer, console summary or extension text may contain (red line 1), escaped so that this file
// itself does not hold them. The fixed negations below are the only place they may stand; checks take those out
// first. bannedIn(text) lists the words found.
const BANNED = ["\u5df2\u6838\u9a8c", "\u5df2\u8ba4\u8bc1", "\u5224\u5b9a", "\u9274\u5b9a", "\u8ba4\u5b9a", "\u7ed3\u8bba", "\u7ed3\u6848", "\u591a\u6570\u8ba4\u4e3a", "\u8bfb\u8005\u8ba4\u5b9a", "\u5b98\u65b9", "\u591a\u6570"];
const NEGATIONS = [TEXT.disclaimer, TEXT.rules[4], TEXT.lede];
function bannedIn(text) {
  let rest = String(text);
  for (const n of NEGATIONS) rest = rest.split(n).join(" ");
  return BANNED.filter((w) => rest.indexOf(w) >= 0);
}

// ---------------------------------------------------------------------------------------------------------------
// Posts, keys and addresses.

const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const whole = (v, min, max) => typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const validId = (p, id) => typeof id === "string" && new RegExp(PLATFORMS[p].id).test(id);
// 知乎 and 豆瓣 number their posts: 0123 is post 123, so the leading zeros go before any key is made (one post, one
// appeal), and a number of zeros only is no post at all. null when there is no such post. B 站 ids stay as they are.
function canonicalId(p, id) {
  if (!validId(p, id)) return null;
  if (p !== "zhihu" && p !== "douban") return id;
  const n = id.replace(/^0+/, "");
  return n || null;
}

// The post a link names: { p, t, id } in the vocabulary's terms, or null. Accepted: http or https, the mobile hosts,
// a trailing slash, any query (tracking parameters, B 站's ?p= part number) and any #fragment. Not accepted: short
// links, av numbers, profiles, question pages, searches, collections, anything else. Parsed by hand: Apps Script
// has no URL.
function postFromUrl(href) {
  if (typeof href !== "string" || href.length > LIMITS.url) return null;
  let s = href.trim();
  if (!/^https?:\/\//i.test(s)) {
    if (!/^(?:[a-z0-9-]+\.)*(?:zhihu|bilibili|douban)\.com\//i.test(s)) return null;
    s = "https://" + s;
  }
  const m = /^https?:\/\/([^/?#]*)([^?#]*)(?:\?[^#]*)?(?:#.*)?$/i.exec(s);
  if (!m) return null;
  const host = m[1].toLowerCase(), path = m[2];
  if (!/^[a-z0-9.-]+$/.test(host)) return null; // no user name, password or port
  let r = null, g;
  if (host === "www.zhihu.com" || host === "zhihu.com" || host === "m.zhihu.com") {
    if ((g = /^\/(?:question\/\d{1,24}\/)?answer\/(\d{1,24})\/?$/.exec(path))) r = { p: "zhihu", t: "answer", id: g[1] };
  } else if (host === "zhuanlan.zhihu.com") {
    if ((g = /^\/p\/(\d{1,24})\/?$/.exec(path))) r = { p: "zhihu", t: "article", id: g[1] };
  } else if (host === "www.bilibili.com" || host === "bilibili.com" || host === "m.bilibili.com") {
    if ((g = /^\/video\/(BV[A-Za-z0-9]{10})\/?$/.exec(path))) r = { p: "bili", t: "video", id: g[1] };
  } else if ((g = /^(movie|book|music|www)\.douban\.com$/.exec(host)) || host === "douban.com") {
    const t = g ? g[1] : "www", h = /^\/review\/(\d{1,24})\/?$/.exec(path);
    if (h) r = { p: "douban", t: t, id: h[1] };
  } else if (host === "m.douban.com") {
    if ((g = /^\/(movie|book|music)\/review\/(\d{1,24})\/?$/.exec(path))) r = { p: "douban", t: g[1], id: g[2] };
  }
  const id = r ? canonicalId(r.p, r.id) : null;
  return id ? { p: r.p, t: r.t, id: id } : null;
}

// The key of an appeal is made from the canonical id (no leading zeros: canonicalId), so parseKey refuses any other
// spelling of it.
// A review on 豆瓣 has one number across the site: on any of movie., book., music. and www.douban.com it is the same
// review, and every host but its own redirects to its own (checked on real reviews, see test/appeal-rules.mjs).
// So an appeal about a 豆瓣 review is keyed `douban:www:<id>` whatever address it came by (decision 20), and the
// type it was first seen as is kept as `t0`, for showing 「豆瓣 · 影评」 and linking the review's own host.
function appealOf(post) {
  if (!plain(post) || typeof post.p !== "string" || !own(PLATFORMS, post.p)) return null;
  const site = PLATFORMS[post.p];
  const id = typeof post.t === "string" && own(site.types, post.t) ? canonicalId(post.p, post.id) : null;
  if (!id) return null;
  if (post.p === "douban") return { key: "douban:www:" + id, p: "douban", t: "www", id: id, t0: post.t };
  return { key: post.p + ":" + post.t + ":" + id, p: post.p, t: post.t, id: id };
}
function appealKey(post) {
  const a = appealOf(post);
  return a ? a.key : null;
}
// An appeal key as the endpoint, the page address and the list file use it: { p, t, id }, or null.
function parseKey(key) {
  if (typeof key !== "string" || key.length > LIMITS.key) return null;
  const parts = key.split(":");
  if (parts.length !== 3) return null;
  const a = appealOf({ p: parts[0], t: parts[1], id: parts[2] });
  return a && a.key === key ? { p: a.p, t: a.t, id: a.id } : null;
}
// The appeal page of a key, and back: zhihu:answer:123 is /review/zhihu/answer/123.
function reviewPath(key) {
  const k = parseKey(key);
  return k ? "/review/" + k.p + "/" + k.t + "/" + k.id : null;
}
function reviewUrl(key) {
  const path = reviewPath(key);
  return path ? SITE + path : null;
}
function keyFromPath(pathname) {
  const m = typeof pathname === "string" ? /^\/review\/([a-z]{1,16})\/([a-z]{1,16})\/([A-Za-z0-9]{1,24})\/?$/.exec(pathname) : null;
  return m && parseKey(m[1] + ":" + m[2] + ":" + m[3]) ? m[1] + ":" + m[2] + ":" + m[3] : null;
}
// The post's own address, from the vocabulary (never the address a submitter gave). `t0` picks the 豆瓣 host.
function postLink(claim) {
  const k = plain(claim) ? parseKey(claim.key || (claim.p + ":" + claim.t + ":" + claim.id)) : null;
  if (!k) return null;
  const t = k.p === "douban" && typeof claim.t0 === "string" && own(PLATFORMS.douban.types, claim.t0) ? claim.t0 : k.t;
  return PLATFORMS[k.p].types[t].url.replace("{id}", encodeURIComponent(k.id));
}
function linkHost(link) {
  const m = typeof link === "string" ? /^https:\/\/(?:www\.)?([^/]+)/.exec(link) : null;
  return m ? m[1] : "";
}
// 「知乎 · 回答」, 「B 站 · 视频」, 「豆瓣 · 影评」 (by t0).
function postLabel(claim) {
  if (!plain(claim) || !own(PLATFORMS, claim.p)) return "";
  const site = PLATFORMS[claim.p], t = claim.p === "douban" && own(site.types, claim.t0) ? claim.t0 : claim.t;
  return own(site.types, t) ? site.name + " · " + site.types[t].name : "";
}
// The submit page: /review/new/. The old /submit/ only forwards there, for older links and older extensions.
const SUBMIT_PATH = "/review/new/";
// The form of the submit page with a post's address filled in (no words): /review/new/#u=<address>.
function submitFormUrl(link) {
  return SITE + SUBMIT_PATH + (typeof link === "string" && postFromUrl(link) ? "#u=" + encodeURIComponent(link) : "");
}

// ---------------------------------------------------------------------------------------------------------------
// Characters an excerpt may not contain.

// BEGIN REJECT TABLE (generated by scripts/appeal-chars.mjs; do not edit by hand)
// Unicode 15.1.0, UnicodeData.txt sha256 2fc713e6a31a87c4850a37fe2caffa4218180fadb5de86b43a143ddb4581fb86.
// Inclusive ranges of refused code points, flat: start, end, start, end, ... sorted and merged.
const UNICODE_VERSION = "15.1.0";
const REJECT = [
  0x0, 0x9, 0xb, 0x1f, 0x7f, 0x9f, 0xad, 0xad, 0x378, 0x379, 0x380, 0x383, 0x38b, 0x38b, 0x38d, 0x38d,
  0x3a2, 0x3a2, 0x530, 0x530, 0x557, 0x558, 0x58b, 0x58c, 0x590, 0x590, 0x5c8, 0x5cf, 0x5eb, 0x5ee, 0x5f5, 0x605,
  0x61c, 0x61c, 0x6dd, 0x6dd, 0x70e, 0x70f, 0x74b, 0x74c, 0x7b2, 0x7bf, 0x7fb, 0x7fc, 0x82e, 0x82f, 0x83f, 0x83f,
  0x85c, 0x85d, 0x85f, 0x85f, 0x86b, 0x86f, 0x88f, 0x897, 0x8e2, 0x8e2, 0x984, 0x984, 0x98d, 0x98e, 0x991, 0x992,
  0x9a9, 0x9a9, 0x9b1, 0x9b1, 0x9b3, 0x9b5, 0x9ba, 0x9bb, 0x9c5, 0x9c6, 0x9c9, 0x9ca, 0x9cf, 0x9d6, 0x9d8, 0x9db,
  0x9de, 0x9de, 0x9e4, 0x9e5, 0x9ff, 0xa00, 0xa04, 0xa04, 0xa0b, 0xa0e, 0xa11, 0xa12, 0xa29, 0xa29, 0xa31, 0xa31,
  0xa34, 0xa34, 0xa37, 0xa37, 0xa3a, 0xa3b, 0xa3d, 0xa3d, 0xa43, 0xa46, 0xa49, 0xa4a, 0xa4e, 0xa50, 0xa52, 0xa58,
  0xa5d, 0xa5d, 0xa5f, 0xa65, 0xa77, 0xa80, 0xa84, 0xa84, 0xa8e, 0xa8e, 0xa92, 0xa92, 0xaa9, 0xaa9, 0xab1, 0xab1,
  0xab4, 0xab4, 0xaba, 0xabb, 0xac6, 0xac6, 0xaca, 0xaca, 0xace, 0xacf, 0xad1, 0xadf, 0xae4, 0xae5, 0xaf2, 0xaf8,
  0xb00, 0xb00, 0xb04, 0xb04, 0xb0d, 0xb0e, 0xb11, 0xb12, 0xb29, 0xb29, 0xb31, 0xb31, 0xb34, 0xb34, 0xb3a, 0xb3b,
  0xb45, 0xb46, 0xb49, 0xb4a, 0xb4e, 0xb54, 0xb58, 0xb5b, 0xb5e, 0xb5e, 0xb64, 0xb65, 0xb78, 0xb81, 0xb84, 0xb84,
  0xb8b, 0xb8d, 0xb91, 0xb91, 0xb96, 0xb98, 0xb9b, 0xb9b, 0xb9d, 0xb9d, 0xba0, 0xba2, 0xba5, 0xba7, 0xbab, 0xbad,
  0xbba, 0xbbd, 0xbc3, 0xbc5, 0xbc9, 0xbc9, 0xbce, 0xbcf, 0xbd1, 0xbd6, 0xbd8, 0xbe5, 0xbfb, 0xbff, 0xc0d, 0xc0d,
  0xc11, 0xc11, 0xc29, 0xc29, 0xc3a, 0xc3b, 0xc45, 0xc45, 0xc49, 0xc49, 0xc4e, 0xc54, 0xc57, 0xc57, 0xc5b, 0xc5c,
  0xc5e, 0xc5f, 0xc64, 0xc65, 0xc70, 0xc76, 0xc8d, 0xc8d, 0xc91, 0xc91, 0xca9, 0xca9, 0xcb4, 0xcb4, 0xcba, 0xcbb,
  0xcc5, 0xcc5, 0xcc9, 0xcc9, 0xcce, 0xcd4, 0xcd7, 0xcdc, 0xcdf, 0xcdf, 0xce4, 0xce5, 0xcf0, 0xcf0, 0xcf4, 0xcff,
  0xd0d, 0xd0d, 0xd11, 0xd11, 0xd45, 0xd45, 0xd49, 0xd49, 0xd50, 0xd53, 0xd64, 0xd65, 0xd80, 0xd80, 0xd84, 0xd84,
  0xd97, 0xd99, 0xdb2, 0xdb2, 0xdbc, 0xdbc, 0xdbe, 0xdbf, 0xdc7, 0xdc9, 0xdcb, 0xdce, 0xdd5, 0xdd5, 0xdd7, 0xdd7,
  0xde0, 0xde5, 0xdf0, 0xdf1, 0xdf5, 0xe00, 0xe3b, 0xe3e, 0xe5c, 0xe80, 0xe83, 0xe83, 0xe85, 0xe85, 0xe8b, 0xe8b,
  0xea4, 0xea4, 0xea6, 0xea6, 0xebe, 0xebf, 0xec5, 0xec5, 0xec7, 0xec7, 0xecf, 0xecf, 0xeda, 0xedb, 0xee0, 0xeff,
  0xf48, 0xf48, 0xf6d, 0xf70, 0xf98, 0xf98, 0xfbd, 0xfbd, 0xfcd, 0xfcd, 0xfdb, 0xfff, 0x10c6, 0x10c6, 0x10c8, 0x10cc,
  0x10ce, 0x10cf, 0x1249, 0x1249, 0x124e, 0x124f, 0x1257, 0x1257, 0x1259, 0x1259, 0x125e, 0x125f, 0x1289, 0x1289, 0x128e, 0x128f,
  0x12b1, 0x12b1, 0x12b6, 0x12b7, 0x12bf, 0x12bf, 0x12c1, 0x12c1, 0x12c6, 0x12c7, 0x12d7, 0x12d7, 0x1311, 0x1311, 0x1316, 0x1317,
  0x135b, 0x135c, 0x137d, 0x137f, 0x139a, 0x139f, 0x13f6, 0x13f7, 0x13fe, 0x13ff, 0x169d, 0x169f, 0x16f9, 0x16ff, 0x1716, 0x171e,
  0x1737, 0x173f, 0x1754, 0x175f, 0x176d, 0x176d, 0x1771, 0x1771, 0x1774, 0x177f, 0x17de, 0x17df, 0x17ea, 0x17ef, 0x17fa, 0x17ff,
  0x180e, 0x180e, 0x181a, 0x181f, 0x1879, 0x187f, 0x18ab, 0x18af, 0x18f6, 0x18ff, 0x191f, 0x191f, 0x192c, 0x192f, 0x193c, 0x193f,
  0x1941, 0x1943, 0x196e, 0x196f, 0x1975, 0x197f, 0x19ac, 0x19af, 0x19ca, 0x19cf, 0x19db, 0x19dd, 0x1a1c, 0x1a1d, 0x1a5f, 0x1a5f,
  0x1a7d, 0x1a7e, 0x1a8a, 0x1a8f, 0x1a9a, 0x1a9f, 0x1aae, 0x1aaf, 0x1acf, 0x1aff, 0x1b4d, 0x1b4f, 0x1b7f, 0x1b7f, 0x1bf4, 0x1bfb,
  0x1c38, 0x1c3a, 0x1c4a, 0x1c4c, 0x1c89, 0x1c8f, 0x1cbb, 0x1cbc, 0x1cc8, 0x1ccf, 0x1cfb, 0x1cff, 0x1f16, 0x1f17, 0x1f1e, 0x1f1f,
  0x1f46, 0x1f47, 0x1f4e, 0x1f4f, 0x1f58, 0x1f58, 0x1f5a, 0x1f5a, 0x1f5c, 0x1f5c, 0x1f5e, 0x1f5e, 0x1f7e, 0x1f7f, 0x1fb5, 0x1fb5,
  0x1fc5, 0x1fc5, 0x1fd4, 0x1fd5, 0x1fdc, 0x1fdc, 0x1ff0, 0x1ff1, 0x1ff5, 0x1ff5, 0x1fff, 0x1fff, 0x200b, 0x200f, 0x202a, 0x202e,
  0x2060, 0x206f, 0x2072, 0x2073, 0x208f, 0x208f, 0x209d, 0x209f, 0x20c1, 0x20cf, 0x20f1, 0x20ff, 0x218c, 0x218f, 0x2427, 0x243f,
  0x244b, 0x245f, 0x2b74, 0x2b75, 0x2b96, 0x2b96, 0x2cf4, 0x2cf8, 0x2d26, 0x2d26, 0x2d28, 0x2d2c, 0x2d2e, 0x2d2f, 0x2d68, 0x2d6e,
  0x2d71, 0x2d7e, 0x2d97, 0x2d9f, 0x2da7, 0x2da7, 0x2daf, 0x2daf, 0x2db7, 0x2db7, 0x2dbf, 0x2dbf, 0x2dc7, 0x2dc7, 0x2dcf, 0x2dcf,
  0x2dd7, 0x2dd7, 0x2ddf, 0x2ddf, 0x2e5e, 0x2e7f, 0x2e9a, 0x2e9a, 0x2ef4, 0x2eff, 0x2fd6, 0x2fef, 0x3040, 0x3040, 0x3097, 0x3098,
  0x3100, 0x3104, 0x3130, 0x3130, 0x318f, 0x318f, 0x31e4, 0x31ee, 0x321f, 0x321f, 0xa48d, 0xa48f, 0xa4c7, 0xa4cf, 0xa62c, 0xa63f,
  0xa6f8, 0xa6ff, 0xa7cb, 0xa7cf, 0xa7d2, 0xa7d2, 0xa7d4, 0xa7d4, 0xa7da, 0xa7f1, 0xa82d, 0xa82f, 0xa83a, 0xa83f, 0xa878, 0xa87f,
  0xa8c6, 0xa8cd, 0xa8da, 0xa8df, 0xa954, 0xa95e, 0xa97d, 0xa97f, 0xa9ce, 0xa9ce, 0xa9da, 0xa9dd, 0xa9ff, 0xa9ff, 0xaa37, 0xaa3f,
  0xaa4e, 0xaa4f, 0xaa5a, 0xaa5b, 0xaac3, 0xaada, 0xaaf7, 0xab00, 0xab07, 0xab08, 0xab0f, 0xab10, 0xab17, 0xab1f, 0xab27, 0xab27,
  0xab2f, 0xab2f, 0xab6c, 0xab6f, 0xabee, 0xabef, 0xabfa, 0xabff, 0xd7a4, 0xd7af, 0xd7c7, 0xd7ca, 0xd7fc, 0xf8ff, 0xfa6e, 0xfa6f,
  0xfada, 0xfaff, 0xfb07, 0xfb12, 0xfb18, 0xfb1c, 0xfb37, 0xfb37, 0xfb3d, 0xfb3d, 0xfb3f, 0xfb3f, 0xfb42, 0xfb42, 0xfb45, 0xfb45,
  0xfbc3, 0xfbd2, 0xfd90, 0xfd91, 0xfdc8, 0xfdce, 0xfdd0, 0xfdef, 0xfe00, 0xfe0f, 0xfe1a, 0xfe1f, 0xfe53, 0xfe53, 0xfe67, 0xfe67,
  0xfe6c, 0xfe6f, 0xfe75, 0xfe75, 0xfefd, 0xff00, 0xffbf, 0xffc1, 0xffc8, 0xffc9, 0xffd0, 0xffd1, 0xffd8, 0xffd9, 0xffdd, 0xffdf,
  0xffe7, 0xffe7, 0xffef, 0xfffb, 0xfffe, 0xffff, 0x1000c, 0x1000c, 0x10027, 0x10027, 0x1003b, 0x1003b, 0x1003e, 0x1003e, 0x1004e, 0x1004f,
  0x1005e, 0x1007f, 0x100fb, 0x100ff, 0x10103, 0x10106, 0x10134, 0x10136, 0x1018f, 0x1018f, 0x1019d, 0x1019f, 0x101a1, 0x101cf, 0x101fe, 0x1027f,
  0x1029d, 0x1029f, 0x102d1, 0x102df, 0x102fc, 0x102ff, 0x10324, 0x1032c, 0x1034b, 0x1034f, 0x1037b, 0x1037f, 0x1039e, 0x1039e, 0x103c4, 0x103c7,
  0x103d6, 0x103ff, 0x1049e, 0x1049f, 0x104aa, 0x104af, 0x104d4, 0x104d7, 0x104fc, 0x104ff, 0x10528, 0x1052f, 0x10564, 0x1056e, 0x1057b, 0x1057b,
  0x1058b, 0x1058b, 0x10593, 0x10593, 0x10596, 0x10596, 0x105a2, 0x105a2, 0x105b2, 0x105b2, 0x105ba, 0x105ba, 0x105bd, 0x105ff, 0x10737, 0x1073f,
  0x10756, 0x1075f, 0x10768, 0x1077f, 0x10786, 0x10786, 0x107b1, 0x107b1, 0x107bb, 0x107ff, 0x10806, 0x10807, 0x10809, 0x10809, 0x10836, 0x10836,
  0x10839, 0x1083b, 0x1083d, 0x1083e, 0x10856, 0x10856, 0x1089f, 0x108a6, 0x108b0, 0x108df, 0x108f3, 0x108f3, 0x108f6, 0x108fa, 0x1091c, 0x1091e,
  0x1093a, 0x1093e, 0x10940, 0x1097f, 0x109b8, 0x109bb, 0x109d0, 0x109d1, 0x10a04, 0x10a04, 0x10a07, 0x10a0b, 0x10a14, 0x10a14, 0x10a18, 0x10a18,
  0x10a36, 0x10a37, 0x10a3b, 0x10a3e, 0x10a49, 0x10a4f, 0x10a59, 0x10a5f, 0x10aa0, 0x10abf, 0x10ae7, 0x10aea, 0x10af7, 0x10aff, 0x10b36, 0x10b38,
  0x10b56, 0x10b57, 0x10b73, 0x10b77, 0x10b92, 0x10b98, 0x10b9d, 0x10ba8, 0x10bb0, 0x10bff, 0x10c49, 0x10c7f, 0x10cb3, 0x10cbf, 0x10cf3, 0x10cf9,
  0x10d28, 0x10d2f, 0x10d3a, 0x10e5f, 0x10e7f, 0x10e7f, 0x10eaa, 0x10eaa, 0x10eae, 0x10eaf, 0x10eb2, 0x10efc, 0x10f28, 0x10f2f, 0x10f5a, 0x10f6f,
  0x10f8a, 0x10faf, 0x10fcc, 0x10fdf, 0x10ff7, 0x10fff, 0x1104e, 0x11051, 0x11076, 0x1107e, 0x110bd, 0x110bd, 0x110c3, 0x110cf, 0x110e9, 0x110ef,
  0x110fa, 0x110ff, 0x11135, 0x11135, 0x11148, 0x1114f, 0x11177, 0x1117f, 0x111e0, 0x111e0, 0x111f5, 0x111ff, 0x11212, 0x11212, 0x11242, 0x1127f,
  0x11287, 0x11287, 0x11289, 0x11289, 0x1128e, 0x1128e, 0x1129e, 0x1129e, 0x112aa, 0x112af, 0x112eb, 0x112ef, 0x112fa, 0x112ff, 0x11304, 0x11304,
  0x1130d, 0x1130e, 0x11311, 0x11312, 0x11329, 0x11329, 0x11331, 0x11331, 0x11334, 0x11334, 0x1133a, 0x1133a, 0x11345, 0x11346, 0x11349, 0x1134a,
  0x1134e, 0x1134f, 0x11351, 0x11356, 0x11358, 0x1135c, 0x11364, 0x11365, 0x1136d, 0x1136f, 0x11375, 0x113ff, 0x1145c, 0x1145c, 0x11462, 0x1147f,
  0x114c8, 0x114cf, 0x114da, 0x1157f, 0x115b6, 0x115b7, 0x115de, 0x115ff, 0x11645, 0x1164f, 0x1165a, 0x1165f, 0x1166d, 0x1167f, 0x116ba, 0x116bf,
  0x116ca, 0x116ff, 0x1171b, 0x1171c, 0x1172c, 0x1172f, 0x11747, 0x117ff, 0x1183c, 0x1189f, 0x118f3, 0x118fe, 0x11907, 0x11908, 0x1190a, 0x1190b,
  0x11914, 0x11914, 0x11917, 0x11917, 0x11936, 0x11936, 0x11939, 0x1193a, 0x11947, 0x1194f, 0x1195a, 0x1199f, 0x119a8, 0x119a9, 0x119d8, 0x119d9,
  0x119e5, 0x119ff, 0x11a48, 0x11a4f, 0x11aa3, 0x11aaf, 0x11af9, 0x11aff, 0x11b0a, 0x11bff, 0x11c09, 0x11c09, 0x11c37, 0x11c37, 0x11c46, 0x11c4f,
  0x11c6d, 0x11c6f, 0x11c90, 0x11c91, 0x11ca8, 0x11ca8, 0x11cb7, 0x11cff, 0x11d07, 0x11d07, 0x11d0a, 0x11d0a, 0x11d37, 0x11d39, 0x11d3b, 0x11d3b,
  0x11d3e, 0x11d3e, 0x11d48, 0x11d4f, 0x11d5a, 0x11d5f, 0x11d66, 0x11d66, 0x11d69, 0x11d69, 0x11d8f, 0x11d8f, 0x11d92, 0x11d92, 0x11d99, 0x11d9f,
  0x11daa, 0x11edf, 0x11ef9, 0x11eff, 0x11f11, 0x11f11, 0x11f3b, 0x11f3d, 0x11f5a, 0x11faf, 0x11fb1, 0x11fbf, 0x11ff2, 0x11ffe, 0x1239a, 0x123ff,
  0x1246f, 0x1246f, 0x12475, 0x1247f, 0x12544, 0x12f8f, 0x12ff3, 0x12fff, 0x13430, 0x1343f, 0x13456, 0x143ff, 0x14647, 0x167ff, 0x16a39, 0x16a3f,
  0x16a5f, 0x16a5f, 0x16a6a, 0x16a6d, 0x16abf, 0x16abf, 0x16aca, 0x16acf, 0x16aee, 0x16aef, 0x16af6, 0x16aff, 0x16b46, 0x16b4f, 0x16b5a, 0x16b5a,
  0x16b62, 0x16b62, 0x16b78, 0x16b7c, 0x16b90, 0x16e3f, 0x16e9b, 0x16eff, 0x16f4b, 0x16f4e, 0x16f88, 0x16f8e, 0x16fa0, 0x16fdf, 0x16fe5, 0x16fef,
  0x16ff2, 0x16fff, 0x187f8, 0x187ff, 0x18cd6, 0x18cff, 0x18d09, 0x1afef, 0x1aff4, 0x1aff4, 0x1affc, 0x1affc, 0x1afff, 0x1afff, 0x1b123, 0x1b131,
  0x1b133, 0x1b14f, 0x1b153, 0x1b154, 0x1b156, 0x1b163, 0x1b168, 0x1b16f, 0x1b2fc, 0x1bbff, 0x1bc6b, 0x1bc6f, 0x1bc7d, 0x1bc7f, 0x1bc89, 0x1bc8f,
  0x1bc9a, 0x1bc9b, 0x1bca0, 0x1ceff, 0x1cf2e, 0x1cf2f, 0x1cf47, 0x1cf4f, 0x1cfc4, 0x1cfff, 0x1d0f6, 0x1d0ff, 0x1d127, 0x1d128, 0x1d173, 0x1d17a,
  0x1d1eb, 0x1d1ff, 0x1d246, 0x1d2bf, 0x1d2d4, 0x1d2df, 0x1d2f4, 0x1d2ff, 0x1d357, 0x1d35f, 0x1d379, 0x1d3ff, 0x1d455, 0x1d455, 0x1d49d, 0x1d49d,
  0x1d4a0, 0x1d4a1, 0x1d4a3, 0x1d4a4, 0x1d4a7, 0x1d4a8, 0x1d4ad, 0x1d4ad, 0x1d4ba, 0x1d4ba, 0x1d4bc, 0x1d4bc, 0x1d4c4, 0x1d4c4, 0x1d506, 0x1d506,
  0x1d50b, 0x1d50c, 0x1d515, 0x1d515, 0x1d51d, 0x1d51d, 0x1d53a, 0x1d53a, 0x1d53f, 0x1d53f, 0x1d545, 0x1d545, 0x1d547, 0x1d549, 0x1d551, 0x1d551,
  0x1d6a6, 0x1d6a7, 0x1d7cc, 0x1d7cd, 0x1da8c, 0x1da9a, 0x1daa0, 0x1daa0, 0x1dab0, 0x1deff, 0x1df1f, 0x1df24, 0x1df2b, 0x1dfff, 0x1e007, 0x1e007,
  0x1e019, 0x1e01a, 0x1e022, 0x1e022, 0x1e025, 0x1e025, 0x1e02b, 0x1e02f, 0x1e06e, 0x1e08e, 0x1e090, 0x1e0ff, 0x1e12d, 0x1e12f, 0x1e13e, 0x1e13f,
  0x1e14a, 0x1e14d, 0x1e150, 0x1e28f, 0x1e2af, 0x1e2bf, 0x1e2fa, 0x1e2fe, 0x1e300, 0x1e4cf, 0x1e4fa, 0x1e7df, 0x1e7e7, 0x1e7e7, 0x1e7ec, 0x1e7ec,
  0x1e7ef, 0x1e7ef, 0x1e7ff, 0x1e7ff, 0x1e8c5, 0x1e8c6, 0x1e8d7, 0x1e8ff, 0x1e94c, 0x1e94f, 0x1e95a, 0x1e95d, 0x1e960, 0x1ec70, 0x1ecb5, 0x1ed00,
  0x1ed3e, 0x1edff, 0x1ee04, 0x1ee04, 0x1ee20, 0x1ee20, 0x1ee23, 0x1ee23, 0x1ee25, 0x1ee26, 0x1ee28, 0x1ee28, 0x1ee33, 0x1ee33, 0x1ee38, 0x1ee38,
  0x1ee3a, 0x1ee3a, 0x1ee3c, 0x1ee41, 0x1ee43, 0x1ee46, 0x1ee48, 0x1ee48, 0x1ee4a, 0x1ee4a, 0x1ee4c, 0x1ee4c, 0x1ee50, 0x1ee50, 0x1ee53, 0x1ee53,
  0x1ee55, 0x1ee56, 0x1ee58, 0x1ee58, 0x1ee5a, 0x1ee5a, 0x1ee5c, 0x1ee5c, 0x1ee5e, 0x1ee5e, 0x1ee60, 0x1ee60, 0x1ee63, 0x1ee63, 0x1ee65, 0x1ee66,
  0x1ee6b, 0x1ee6b, 0x1ee73, 0x1ee73, 0x1ee78, 0x1ee78, 0x1ee7d, 0x1ee7d, 0x1ee7f, 0x1ee7f, 0x1ee8a, 0x1ee8a, 0x1ee9c, 0x1eea0, 0x1eea4, 0x1eea4,
  0x1eeaa, 0x1eeaa, 0x1eebc, 0x1eeef, 0x1eef2, 0x1efff, 0x1f02c, 0x1f02f, 0x1f094, 0x1f09f, 0x1f0af, 0x1f0b0, 0x1f0c0, 0x1f0c0, 0x1f0d0, 0x1f0d0,
  0x1f0f6, 0x1f0ff, 0x1f1ae, 0x1f1e5, 0x1f203, 0x1f20f, 0x1f23c, 0x1f23f, 0x1f249, 0x1f24f, 0x1f252, 0x1f25f, 0x1f266, 0x1f2ff, 0x1f6d8, 0x1f6db,
  0x1f6ed, 0x1f6ef, 0x1f6fd, 0x1f6ff, 0x1f777, 0x1f77a, 0x1f7da, 0x1f7df, 0x1f7ec, 0x1f7ef, 0x1f7f1, 0x1f7ff, 0x1f80c, 0x1f80f, 0x1f848, 0x1f84f,
  0x1f85a, 0x1f85f, 0x1f888, 0x1f88f, 0x1f8ae, 0x1f8af, 0x1f8b2, 0x1f8ff, 0x1fa54, 0x1fa5f, 0x1fa6e, 0x1fa6f, 0x1fa7d, 0x1fa7f, 0x1fa89, 0x1fa8f,
  0x1fabe, 0x1fabe, 0x1fac6, 0x1facd, 0x1fadc, 0x1fadf, 0x1fae9, 0x1faef, 0x1faf9, 0x1faff, 0x1fb93, 0x1fb93, 0x1fbcb, 0x1fbef, 0x1fbfa, 0x1ffff,
  0x2a6e0, 0x2a6ff, 0x2b73a, 0x2b73f, 0x2b81e, 0x2b81f, 0x2cea2, 0x2ceaf, 0x2ebe1, 0x2ebef, 0x2ee5e, 0x2f7ff, 0x2fa1e, 0x2ffff, 0x3134b, 0x3134f,
  0x323b0, 0x10ffff,
];
// SHA-256 of REJECT.join(",") (decimal numbers), first 16 hexadecimal digits: the same table everywhere.
const REJECT_SHA = "b55fef6c07d242c8";
// END REJECT TABLE

// Whether a code point is in the table (binary search over the ranges).
function isRejected(cp) {
  let lo = 0, hi = REJECT.length / 2 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, a = REJECT[2 * mid], b = REJECT[2 * mid + 1];
    if (cp < a) hi = mid - 1;
    else if (cp > b) lo = mid + 1;
    else return true;
  }
  return false;
}
// Line ends as one kind: CR LF, CR, U+2028 and U+2029 become LF.
const lineEnds = (s) => s.replace(/\r\n?|[\u2028\u2029]/g, "\n");
// The refused code points in a text, each once, in the order they first occur. A lone surrogate counts as itself.
function rejectedIn(text, max) {
  const out = [], limit = max || Infinity;
  for (const ch of lineEnds(String(text))) {
    const cp = ch.codePointAt(0);
    if (isRejected(cp) && out.indexOf(cp) < 0) { out.push(cp); if (out.length >= limit) break; }
  }
  return out;
}
// 「去掉这些字符」: every refused code point deleted, nothing else changed (line ends made one kind first).
function stripRejected(text) {
  let out = "";
  for (const ch of lineEnds(String(text))) if (!isRejected(ch.codePointAt(0))) out += ch;
  return out;
}
const codePointLabel = (cp) => "U+" + cp.toString(16).toUpperCase().padStart(4, "0");

// ---------------------------------------------------------------------------------------------------------------
// Excerpts.

// Line ends made one kind, NFC, white space trimmed at both ends, three or more line breaks in a row made two.
// Refused characters are not removed here: checkExcerpt refuses them before this changes anything.
function normalizeExcerpt(text) {
  return lineEnds(String(text)).normalize("NFC").trim().replace(/\n{3,}/g, "\n\n");
}
// How long an excerpt is: its characters with all white space removed.
const excerptLength = (text) => Array.from(String(text).replace(/\s+/g, "")).length;
const excerptLines = (text) => String(text).split("\n").length;
const PHONE = /(?<![0-9])1[3-9](?:[ -]?[0-9]){9}(?![0-9])/;
const ID_CARD = /(?<![0-9])[1-9][0-9]{5}(?:18|19|20)[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])[0-9]{3}[0-9Xx](?![0-9A-Za-z])/;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
// "www." only where a word starts: 「Awww.」 and 「wwwwww.」 are no address.
const LINK = /https?:\/\/|(?<![A-Za-z0-9])www\./i;
// The checks every excerpt passes, on the endpoint and before: { ok: true, text } with the text as it is kept, or
// { ok: false, code } with the first rule it breaks: chars, length, personal, link (invalid when it is no text).
// Personal details and links are looked for in the NFKC form too, so that full-width digits do not slip through.
function checkExcerpt(raw) {
  if (typeof raw !== "string") return { ok: false, code: "invalid" };
  if (raw.length > LIMITS.excerptInput) return { ok: false, code: "length" };
  const nfc = lineEnds(raw).normalize("NFC");
  if (rejectedIn(nfc, 1).length) return { ok: false, code: "chars" };
  const text = nfc.trim().replace(/\n{3,}/g, "\n\n"), n = excerptLength(text);
  if (n < LIMITS.excerptMin || n > LIMITS.excerptMax || excerptLines(text) > LIMITS.excerptLines || Array.from(text).length > LIMITS.excerptChars) return { ok: false, code: "length" };
  const wide = text.normalize("NFKC");
  if (PHONE.test(wide) || ID_CARD.test(wide) || EMAIL.test(wide)) return { ok: false, code: "personal" };
  if (LINK.test(wide)) return { ok: false, code: "link" };
  return { ok: true, text: text };
}
// Two excerpts that are the same words: NFC, white space runs made one space, trimmed (spec 3.2).
function sameExcerpt(a, b) {
  const squash = (s) => String(s).normalize("NFC").replace(/\s+/g, " ").trim();
  return squash(a) === squash(b);
}

// What \s matches, by code unit (the same set as JavaScript's own, without a regular expression per character).
const space = (c) => (c >= 9 && c <= 13) || c === 32 || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 ||
  c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff;
const ENDS = "。．！？!?", CLOSE = "”’」』）)】〕》〉\"'";
// Where sentences end in a text: after 。．！？!? (with the closing quotes and brackets that follow), after a "."
// followed by white space, and after a line break. Positions strictly inside the text.
function sentenceEnds(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    let end = -1;
    if (c === "\n") end = i + 1;
    else if (ENDS.indexOf(c) >= 0 || (c === "." && (i + 1 === s.length || /\s/.test(s[i + 1])))) {
      let j = i + 1;
      while (j < s.length && (ENDS.indexOf(s[j]) >= 0 || CLOSE.indexOf(s[j]) >= 0)) j++;
      end = j;
      i = j - 1;
    }
    if (end > 0 && end < s.length) out.push(end);
  }
  return out;
}
// The excerpt of a one-click appeal, from the start of the text that was scored (spec 12.3). The refused characters
// are deleted and the text normalised; from the start, the window grows sentence by sentence while it stays within
// 300 characters and 12 lines, and is cut at the end of a sentence (a text that short is taken whole). If that
// window fails checkExcerpt, the next window starts at the next sentence, until one passes. null when none does.
// It knows nothing of scores: the same text gives the same excerpt whatever model scored it, and how.
function excerptFromStart(body) {
  if (typeof body !== "string") return null;
  const s = normalizeExcerpt(stripRejected(body));
  if (!s) return null;
  const ends = sentenceEnds(s).concat([s.length]), starts = [0].concat(ends.slice(0, -1));
  // Characters other than white space, and line breaks, before each position.
  const solid = new Array(s.length + 1), breaks = new Array(s.length + 1);
  solid[0] = 0; breaks[0] = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i), low = c >= 0xdc00 && c < 0xe000 && i > 0 && s.charCodeAt(i - 1) >= 0xd800 && s.charCodeAt(i - 1) < 0xdc00;
    solid[i + 1] = solid[i] + (space(c) || low ? 0 : 1);
    breaks[i + 1] = breaks[i] + (c === 10 ? 1 : 0);
  }
  let e = 0;
  for (const start of starts) {
    while (e < ends.length && ends[e] <= start) e++;
    let best = -1;
    for (let j = e; j < ends.length; j++) {
      const end = ends[j];
      // Lines of the window once trimmed: a break it starts or ends with is not a line of its own.
      const lines = breaks[end] - breaks[start] + 1 - (s[end - 1] === "\n" ? 1 : 0) - (s[start] === "\n" ? 1 : 0);
      if (solid[end] - solid[start] > LIMITS.excerptMax || lines > LIMITS.excerptLines) break;
      best = end;
    }
    if (best < 0 || solid[best] - solid[start] < LIMITS.excerptMin) continue;
    const r = checkExcerpt(s.slice(start, best));
    if (r.ok) return r.text;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Scores and builds.

function versionAtLeast(v, min) {
  const re = /^\d{1,4}(\.\d{1,5}){1,3}$/;
  if (typeof v !== "string" || !re.test(v) || !re.test(min)) return false;
  const a = v.split(".").map(Number), b = min.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0, y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return true;
}
const MODEL_RE = /^[A-Za-z0-9_.:\/-]{1,80}$/;
const VERSION_RE = /^\d{1,4}(\.\d{1,5}){1,3}$/;
function knownBuild(m, x) {
  return typeof m === "string" && typeof x === "string" && MODEL_RE.test(m) && VERSION_RE.test(x) && versionAtLeast(x, MIN_VERSION) &&
    BUILDS.some((b) => b.m === m && b.x === x);
}
// 「提交人的人乎扩展测得：82% AI（模型 M，扩展 V；只测了开头）」: what was measured, said as a fact, the way the
// extension's badge says it. `xe` is an excerpt as stored: { s, sc, m, v }.
function scoreLine(xe) {
  if (!plain(xe) || !whole(xe.s, 0, 100) || SCOPES.indexOf(xe.sc) < 0) return "";
  const scope = xe.sc === "head" ? "；只测了开头" : xe.sc === "excerpt" ? "；只测了折叠摘要" : "";
  return "提交人的人乎扩展测得：" + xe.s + "% AI（模型 " + xe.m + "，扩展 " + xe.v + scope + "）";
}

// ---------------------------------------------------------------------------------------------------------------
// Bytes: UTF-8, base64url and SHA-256, by hand (Apps Script has no TextEncoder, and the list hash must be the same
// on every side).

function utf8(str) {
  const s = String(str), out = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) < 0xe000) {
      c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00);
    } else if (c >= 0xd800 && c < 0xe000) c = 0xfffd;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}
// Strict: null for anything that is not well-formed UTF-8 (overlong forms, surrogates, beyond U+10FFFF).
function fromUtf8(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    let need, cp, min;
    if (b < 0x80) { out += String.fromCharCode(b); i++; continue; }
    if (b >= 0xc2 && b < 0xe0) { need = 1; cp = b & 31; min = 0x80; }
    else if (b >= 0xe0 && b < 0xf0) { need = 2; cp = b & 15; min = 0x800; }
    else if (b >= 0xf0 && b < 0xf5) { need = 3; cp = b & 7; min = 0x10000; }
    else return null;
    if (i + need >= bytes.length) return null;
    for (let k = 1; k <= need; k++) {
      const c = bytes[i + k];
      if (typeof c !== "number" || (c & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (c & 63);
    }
    if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp < 0xe000)) return null;
    out += String.fromCodePoint(cp);
    i += need + 1;
  }
  return out;
}
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
function base64url(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    out += B64[n >> 18] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += B64[n & 63];
  }
  return out;
}
// null for anything but unpadded base64url whose unused bits are zero.
function fromBase64url(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const out = [];
  let acc = 0, bits = 0;
  for (let i = 0; i < text.length; i++) {
    acc = (acc << 6) | B64.indexOf(text[i]);
    bits += 6;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); }
    acc &= (1 << bits) - 1;
  }
  return acc === 0 ? out : null;
}

const K256 = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
// SHA-256 of a string's UTF-8, as 64 lowercase hexadecimal digits.
function sha256Hex(str) {
  const bytes = utf8(str), len = bytes.length, total = Math.ceil((len + 9) / 64) * 64;
  for (let i = len; i < total; i++) bytes.push(0);
  bytes[len] = 0x80;
  const bitsHi = Math.floor(len / 0x20000000), bitsLo = (len * 8) >>> 0;
  for (let i = 0; i < 4; i++) { bytes[total - 8 + i] = (bitsHi >>> (24 - 8 * i)) & 255; bytes[total - 4 + i] = (bitsLo >>> (24 - 8 * i)) & 255; }
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], w = new Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = (bytes[o + 4 * i] << 24) | (bytes[o + 4 * i + 1] << 16) | (bytes[o + 4 * i + 2] << 8) | bytes[o + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      w[i] = (w[i - 16] + (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + w[i - 7] + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10))) | 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + k) | 0;
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
// What the public list (/appeals/m/<month>.json) holds for an appeal key: SHA-256("zh-appeal|" + key), the first
// 12 hexadecimal digits (spec 11.1). The extension may hash with crypto.subtle instead: listHashInput gives the
// text, and the first 12 digits of its SHA-256 must equal this.
const listHashInput = (key) => "zh-appeal|" + key;
const listHash = (key) => sha256Hex(listHashInput(key)).slice(0, 12);
// The table's own fingerprint, computed: equal to REJECT_SHA wherever this file is the same file.
const rejectDigest = () => sha256Hex(REJECT.join(",")).slice(0, 16);

// ---------------------------------------------------------------------------------------------------------------
// The one-click hand-off: what the extension puts after #d= of /review/new/, and what the page reads back.

// The excerpt, score, scope and build of a one-click appeal, checked and encoded; null if any of it would be
// refused (the extension shows no button then).
// `h` is { url, text, s, sc, m, x }.
function encodeHandoff(h) {
  if (!plain(h)) return null;
  const c = checkHandoff({ v: 1, url: h.url, text: h.text, s: h.s, sc: h.sc, m: h.m, x: h.x });
  if (!c.ok) return null;
  return base64url(utf8(JSON.stringify({ v: 1, url: h.url, text: c.text, s: h.s, sc: h.sc, m: h.m, x: h.x })));
}
function handoffUrl(h) {
  const d = encodeHandoff(h);
  return d ? SITE + SUBMIT_PATH + "#d=" + d : null;
}
// The data of a #d= fragment (with or without the "#d="), or null.
function decodeHandoff(fragment) {
  if (typeof fragment !== "string") return null;
  const d = fragment.replace(/^#?d=/, "");
  if (!d || d.length > LIMITS.handoff) return null;
  const bytes = fromBase64url(d), text = bytes && fromUtf8(bytes);
  if (text === null || text === undefined) return null;
  try { const o = JSON.parse(text); return plain(o) ? o : null; } catch (e) { return null; }
}
// { ok: true, key, post, appeal, text, s, sc, m, x } or { ok: false, code }: `build` when only the model and
// version pair is unknown, `invalid` for anything else (the page says the hand-off is incomplete).
function checkHandoff(h) {
  if (!plain(h) || Object.keys(h).sort().join() !== "m,s,sc,text,url,v,x" || h.v !== 1) return { ok: false, code: "invalid" };
  const post = postFromUrl(h.url), appeal = post && appealOf(post), ex = checkExcerpt(h.text);
  if (!appeal || !ex.ok || !whole(h.s, 0, 100) || SCOPES.indexOf(h.sc) < 0) return { ok: false, code: "invalid" };
  if (typeof h.m !== "string" || typeof h.x !== "string" || !MODEL_RE.test(h.m) || !VERSION_RE.test(h.x)) return { ok: false, code: "invalid" };
  if (!knownBuild(h.m, h.x)) return { ok: false, code: "build" };
  return { ok: true, key: appeal.key, post: post, appeal: appeal, text: ex.text, s: h.s, sc: h.sc, m: h.m, x: h.x };
}

// ---------------------------------------------------------------------------------------------------------------
// Requests to the endpoint (POST, Content-Type text/plain, a JSON body). The endpoint runs these first; the pages
// build their bodies so that they pass.

const VID_RE = /^[A-Za-z0-9_-]{22}$/;
const TOKEN_RE = /^[\x21-\x7e]{1,2048}$/;
// exp (seconds since 1970) . nonce (16 bytes) . HMAC-SHA256 (32 bytes), base64url without padding.
const PASS_RE = /^\d{10}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/;
// Firestore's updateTime of a vote document, and the receipt: HMAC-SHA256 as 64 hexadecimal digits.
const UT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const RC_RE = /^[0-9a-f]{64}$/;
// How many bytes a string takes as UTF-8.
const byteLength = (s) => utf8(s).length;
const exactly = (o, need, may) => plain(o) && need.every((k) => own(o, k)) && Object.keys(o).every((k) => need.indexOf(k) >= 0 || (may || []).indexOf(k) >= 0);
const pickOk = (p) => p === "h" || p === "a" || p === null;

// The body of a POST, as the endpoint receives it: { ok: true, op, ... } with what each request needs, or
// { ok: false, code }. Codes: invalid (size, shape, any key too many or missing), url, chars, length, personal,
// link, build. Nothing here looks at state (frozen, quota, Turnstile): that is the endpoint's.
function checkRequest(raw) {
  if (typeof raw !== "string" || raw.length > LIMITS.body || byteLength(raw) > LIMITS.body) return { ok: false, code: "invalid" };
  let b;
  try { b = JSON.parse(raw); } catch (e) { return { ok: false, code: "invalid" }; }
  if (!plain(b) || typeof b.op !== "string") return { ok: false, code: "invalid" };
  if (b.op === "submit") return checkSubmit(b);
  if (b.op === "pass") return exactly(b, ["op", "vid", "token", "xb"]) && b.xb === XB && VID_RE.test(b.vid) && TOKEN_RE.test(b.token)
    ? { ok: true, op: "pass", vid: b.vid, token: b.token } : { ok: false, code: "invalid" };
  if (b.op === "vote") return checkVote(b);
  if (b.op === "report") return checkReport(b);
  return { ok: false, code: "invalid" };
}
// submit: { op, src: "ext"|"web", url, text, vid, token, xb } and, for src "ext" only, s, sc, m, x.
function checkSubmit(b) {
  const base = ["op", "src", "url", "text", "vid", "token", "xb"], ext = base.concat(["s", "sc", "m", "x"]);
  if (!plain(b) || b.op !== "submit" || (b.src !== "ext" && b.src !== "web") || !exactly(b, b.src === "ext" ? ext : base)) return { ok: false, code: "invalid" };
  if (b.xb !== XB || typeof b.vid !== "string" || !VID_RE.test(b.vid) || typeof b.token !== "string" || !TOKEN_RE.test(b.token)) return { ok: false, code: "invalid" };
  // The address is bounded on its own: the pages send the post's own address (postLink), a few dozen characters.
  const post = typeof b.url === "string" && b.url.length <= LIMITS.postUrl && /^[\x21-\x7e]+$/.test(b.url) ? postFromUrl(b.url) : null, appeal = post && appealOf(post);
  if (!appeal) return { ok: false, code: "url" };
  const ex = checkExcerpt(b.text);
  if (!ex.ok) return { ok: false, code: ex.code };
  const out = { ok: true, op: "submit", src: b.src, key: appeal.key, appeal: appeal, text: ex.text, vid: b.vid, token: b.token };
  if (b.src === "ext") {
    if (!whole(b.s, 0, 100) || SCOPES.indexOf(b.sc) < 0 || typeof b.m !== "string" || !MODEL_RE.test(b.m) || typeof b.x !== "string" || !VERSION_RE.test(b.x)) return { ok: false, code: "invalid" };
    if (!knownBuild(b.m, b.x)) return { ok: false, code: "build" };
    out.score = { s: b.s, sc: b.sc, m: b.m, v: b.x };
  }
  return out;
}
// vote: { op, key, vid, pass, pick: "h"|"a"|null, xb } and, when the browser holds a receipt, prev: { pick, ut, rc }.
// A browser that holds no pass sends `token` (Turnstile, ACTIONS.vote) in place of `pass`, never both: the endpoint
// then makes the pass and answers it ({ pass, exp, left }) with the vote, also when the vote itself is refused.
function checkVote(b) {
  const withToken = plain(b) && own(b, "token");
  if (!exactly(b, ["op", "key", "vid", withToken ? "token" : "pass", "pick", "xb"], ["prev"]) || b.op !== "vote" || b.xb !== XB) return { ok: false, code: "invalid" };
  if (!parseKey(b.key) || typeof b.vid !== "string" || !VID_RE.test(b.vid) || !pickOk(b.pick)) return { ok: false, code: "invalid" };
  if (withToken ? typeof b.token !== "string" || !TOKEN_RE.test(b.token) : typeof b.pass !== "string" || !PASS_RE.test(b.pass)) return { ok: false, code: "invalid" };
  const out = { ok: true, op: "vote", key: b.key, vid: b.vid, pick: b.pick };
  if (withToken) out.token = b.token; else out.pass = b.pass;
  if (own(b, "prev")) {
    const p = b.prev;
    if (!exactly(p, ["pick", "ut", "rc"]) || !pickOk(p.pick) || p.pick === b.pick || typeof p.ut !== "string" || !UT_RE.test(p.ut) || typeof p.rc !== "string" || !RC_RE.test(p.rc)) return { ok: false, code: "invalid" };
    out.prev = { pick: p.pick, ut: p.ut, rc: p.rc };
  }
  return out;
}
// report: { op, key, vid, token, why, xb } and part ("ext"|"web") exactly when why is "mismatch". No note.
function checkReport(b) {
  const mismatch = plain(b) && b.why === "mismatch";
  if (!exactly(b, ["op", "key", "vid", "token", "why", "xb"].concat(mismatch ? ["part"] : [])) || b.op !== "report" || b.xb !== XB) return { ok: false, code: "invalid" };
  if (!parseKey(b.key) || typeof b.vid !== "string" || !VID_RE.test(b.vid) || typeof b.token !== "string" || !TOKEN_RE.test(b.token)) return { ok: false, code: "invalid" };
  if (typeof b.why !== "string" || !own(REPORT_REASONS, b.why) || (mismatch && !own(PARTS, b.part))) return { ok: false, code: "invalid" };
  const out = { ok: true, op: "report", key: b.key, vid: b.vid, token: b.token, why: b.why };
  if (mismatch) out.part = b.part;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The public claim: what claims/<key> holds in Firestore (readable when vis is true), what ?op=claim answers, and
// what the appeal page draws. Nothing else of a claim is public; its private fields are in claimsPriv/<key>.

const PUBLIC_FIELDS = ["p", "t", "id", "t0", "status", "vis", "at", "nsub", "h", "a", "n", "xe", "xw", "xh"];
// The Firestore REST address of one claim (a GET of it is all the page does there).
function claimDocUrl(key, apiKey) {
  if (!parseKey(key)) return null;
  return "https://firestore.googleapis.com/v1/projects/" + FIREBASE_PROJECT + "/databases/(default)/documents/claims/" + encodeURIComponent(key) +
    (typeof apiKey === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(apiKey) ? "?key=" + apiKey : "");
}
// The one other public document: pub/board, { paused }. ops.py writes it beside the endpoint's own pause switch,
// so that a page reading claims directly also stops showing them. Missing or unreadable means not paused.
const boardDocUrl = () => "https://firestore.googleapis.com/v1/projects/" + FIREBASE_PROJECT + "/databases/(default)/documents/pub/board";
function boardFromDoc(doc) {
  const f = plain(doc) && plain(doc.fields) ? fromFirestore({ mapValue: { fields: doc.fields } }) : {};
  return { paused: f.paused === true };
}
// A Firestore REST value as plain JSON: integers as numbers (null when beyond the safe range), maps and arrays
// inside out. Anything else (bytes, references, geo points) is null.
function fromFirestore(v) {
  if (!plain(v)) return null;
  if (own(v, "stringValue")) return typeof v.stringValue === "string" ? v.stringValue : null;
  if (own(v, "integerValue")) { const n = Number(v.integerValue); return Number.isSafeInteger(n) && /^-?\d+$/.test(String(v.integerValue)) ? n : null; }
  if (own(v, "doubleValue")) return typeof v.doubleValue === "number" ? v.doubleValue : null;
  if (own(v, "booleanValue")) return v.booleanValue === true;
  if (own(v, "nullValue")) return null;
  if (own(v, "timestampValue")) return typeof v.timestampValue === "string" ? v.timestampValue : null;
  if (own(v, "mapValue")) {
    const f = plain(v.mapValue) && plain(v.mapValue.fields) ? v.mapValue.fields : {}, out = {};
    for (const k of Object.keys(f)) out[k] = fromFirestore(f[k]);
    return out;
  }
  if (own(v, "arrayValue")) return (plain(v.arrayValue) && Array.isArray(v.arrayValue.values) ? v.arrayValue.values : []).map(fromFirestore);
  return null;
}
// A claim as it may be shown: { key, p, t, id, t0?, at, nsub, h, a, n, xe?, xw?, xh? }, or null when `o` is not
// one (wrong key, a field of the wrong kind, not open). `o` is the decoded document (with `key`, or with the
// document's name) or the endpoint's `claim`. Unknown fields are dropped, so nothing private passes on by mistake.
function publicClaim(o) {
  if (!plain(o)) return null;
  let key = o.key;
  if (typeof key !== "string" && typeof o.name === "string") {
    try { key = decodeURIComponent(o.name.slice(o.name.lastIndexOf("/") + 1)); } catch (e) { return null; }
  }
  const k = parseKey(key);
  if (!k || (own(o, "p") && o.p !== k.p) || (own(o, "t") && o.t !== k.t) || (own(o, "id") && o.id !== k.id)) return null;
  if ((own(o, "vis") && o.vis !== true) || (own(o, "status") && o.status !== "open")) return null;
  const n0 = (v) => whole(v, 0, Number.MAX_SAFE_INTEGER);
  if (!n0(o.at) || !whole(o.nsub, 1, Number.MAX_SAFE_INTEGER) || !n0(o.h) || !n0(o.a) || !n0(o.n)) return null;
  const out = { key: key, p: k.p, t: k.t, id: k.id };
  if (k.p === "douban") {
    if (own(o, "t0") && !own(PLATFORMS.douban.types, o.t0)) return null;
    if (own(o, "t0")) out.t0 = o.t0;
  } else if (own(o, "t0")) return null;
  out.at = o.at; out.nsub = o.nsub; out.h = o.h; out.a = o.a; out.n = o.n;
  const text = (s) => typeof s === "string" && s.length >= 1 && Array.from(s).length <= LIMITS.excerptChars;
  if (own(o, "xe") && o.xe !== null) {
    const x = o.xe;
    if (!plain(x) || !text(x.text) || !whole(x.s, 0, 100) || SCOPES.indexOf(x.sc) < 0 || typeof x.m !== "string" || !MODEL_RE.test(x.m) ||
      typeof x.v !== "string" || !VERSION_RE.test(x.v) || !n0(x.at)) return null;
    out.xe = { text: x.text, s: x.s, sc: x.sc, m: x.m, v: x.v, at: x.at };
  }
  if (own(o, "xw") && o.xw !== null) {
    const x = o.xw;
    if (!plain(x) || !text(x.text) || !n0(x.at)) return null;
    out.xw = { text: x.text, at: x.at };
  }
  if (own(o, "xh") && o.xh !== null) {
    if (!Array.isArray(o.xh) || !o.xh.every((p) => own(PARTS, p)) || new Set(o.xh).size !== o.xh.length) return null;
    if (o.xh.length) out.xh = o.xh.slice().sort();
  }
  return out;
}
// A Firestore REST document of claims/<key> (the body of the page's GET), as publicClaim gives it.
function claimFromDoc(doc) {
  if (!plain(doc) || typeof doc.name !== "string" || !plain(doc.fields)) return null;
  const o = fromFirestore({ mapValue: { fields: doc.fields } });
  o.name = doc.name;
  return publicClaim(o);
}
// A UTC+8 date for showing: 「2026-12-20」.
function dayOf(ms) {
  if (!whole(ms, 0, 8.64e15)) return "";
  const d = new Date(ms + 8 * 3600000);
  return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
}

return { PLATFORMS, SCOPES, HOST, SITE, FIREBASE_PROJECT, LIMITS, HOURLY, LIST, PICKS, ACTIONS, STORAGE, XB, BUILDS, MIN_VERSION, REPORT_REASONS, PARTS, DELETE_REASONS, TEXT, ERRORS, errorText, fill, BANNED, NEGATIONS, bannedIn, postFromUrl, appealOf, appealKey, parseKey, reviewPath, reviewUrl, keyFromPath, postLink, linkHost, postLabel, SUBMIT_PATH, submitFormUrl, UNICODE_VERSION, REJECT, REJECT_SHA, isRejected, rejectedIn, stripRejected, codePointLabel, normalizeExcerpt, excerptLength, excerptLines, checkExcerpt, sameExcerpt, excerptFromStart, versionAtLeast, MODEL_RE, VERSION_RE, knownBuild, scoreLine, utf8, fromUtf8, base64url, fromBase64url, sha256Hex, listHashInput, listHash, rejectDigest, encodeHandoff, handoffUrl, decodeHandoff, checkHandoff, VID_RE, TOKEN_RE, PASS_RE, UT_RE, RC_RE, byteLength, checkRequest, checkSubmit, checkVote, checkReport, PUBLIC_FIELDS, claimDocUrl, boardDocUrl, boardFromDoc, fromFirestore, publicClaim, claimFromDoc, dayOf };
})();
// The appeals pages (申诉公示): the board (/allowlist/), one appeal (/review/<p>/<t>/<id>) and the form
// (/review/new/), told apart by data-page on #appeals. scripts/site.mjs builds assets/appeals.js from
// src/appeal_rules.js (as R) and this file, in one strict function: every rule, check and sentence shown comes from R.
//
// Everything that comes from the endpoint or from Firestore goes into the page with textContent, never as HTML.
// Nothing loads from Cloudflare before the reader agrees to the one-time notice, nothing is sent before a button is
// pressed, and nothing is read on a timer. Once this browser has agreed, the appeal page and the form start
// Turnstile as soon as they open, so that the token is ready when the button is pressed (the owner's decision of
// 12-15); the token is still sent only with that request.

function appeals() {
  // The website is zhihuman.web.app: Turnstile only answers for that host. Any other address of the same site
  // (zhihuman.firebaseapp.com) goes there with its path, query and # part (a loopback address is a local build).
  if (location.hostname !== R.HOST && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
    location.replace(R.SITE + location.pathname + location.search + location.hash);
    return;
  }
  const root = document.getElementById("appeals");
  if (!root) return;
  const ENDPOINT = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(root.dataset.endpoint || "") ? root.dataset.endpoint : "";
  const SITEKEY = root.dataset.sitekey || "";
  const T = R.TEXT;

  // ---------------------------------------------------------------------------------------------------------------
  // Small things.

  // An element with text children only: strings become text nodes. `props` sets attributes, a class, listeners.
  function h(tag, props) {
    const e = document.createElement(tag);
    for (const k of Object.keys(props || {})) {
      const v = props[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") e.className = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : String(v));
    }
    for (let i = 2; i < arguments.length; i++) {
      const kids = [].concat(arguments[i]);
      for (const c of kids) if (c !== null && c !== undefined && c !== false) e.append(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return e;
  }
  const $ = (sel, from) => (from || root).querySelector(sel);
  const say = (node, text) => { if (node) { node.textContent = text || ""; delete node.dataset.progress; } };
  // What a request is doing while the reader waits, in the line where its error would be said: plainly, not as one.
  const progress = (node, text) => { if (node) { node.textContent = text; node.dataset.progress = ""; } };
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const outLink = (href, kids) => h("a", { href: href, target: "_blank", rel: "noopener noreferrer nofollow ugc" }, kids);
  const number = (n) => (Number.isSafeInteger(n) && n >= 0 ? n.toLocaleString("zh-CN") : "—");

  // Browser storage: every access may throw (blocked site data, private windows), and the page works without it.
  function storage(session) { try { return session ? window.sessionStorage : window.localStorage; } catch (e) { return null; } }
  function load(key, session) { try { const s = storage(session); return s ? s.getItem(key) : null; } catch (e) { return null; } }
  function save(key, value, session) { try { const s = storage(session); if (s) { s.setItem(key, value); return true; } } catch (e) { /* not kept */ } return false; }
  function drop(key, session) { try { const s = storage(session); if (s) s.removeItem(key); } catch (e) { /* nothing kept */ } }
  function loadJson(key, session) { try { const v = load(key, session); return v ? JSON.parse(v) : null; } catch (e) { return null; } }

  // The browser's random number (16 bytes): one vote, one appeal and one report per browser and appeal. Only here.
  let memoryVid = null;
  function vid() {
    const kept = load(R.STORAGE.vid);
    if (kept && R.VID_RE.test(kept)) return kept;
    if (!memoryVid) memoryVid = R.base64url(Array.from(crypto.getRandomValues(new Uint8Array(16))));
    save(R.STORAGE.vid, memoryVid);
    return memoryVid;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The endpoint. GET with a query, POST with a JSON body as text/plain (no preflight), never with credentials or a
  // referrer. The answer is { ok: true, ... } or { ok: false, error }; anything else is `network`. A request that
  // carries no Turnstile token is tried once more after `busy` (the endpoint does not queue).
  const QUIET = { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", redirect: "follow" };
  async function ask(query, body) {
    if (!ENDPOINT) return { ok: false, error: "network" };
    const url = body ? ENDPOINT : ENDPOINT + "?" + Object.keys(query).map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(query[k])).join("&");
    for (let attempt = 0; ; attempt++) {
      let answer = null;
      try {
        const r = await fetch(url, body ? Object.assign({ method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }, QUIET) : QUIET);
        answer = await r.json();
      } catch (e) { answer = null; }
      if (!answer || typeof answer !== "object" || !(answer.ok === true || (answer.ok === false && typeof answer.error === "string"))) answer = { ok: false, error: "network" };
      if (answer.ok || answer.error !== "busy" || attempt > 0 || (body && body.token)) return answer;
      await sleep(2000 + Math.random() * 2000);
    }
  }
  // A POST body is checked by the same function the endpoint runs first; one it would refuse is not sent.
  async function post(body) {
    const c = R.checkRequest(JSON.stringify(body));
    if (!c.ok) return { ok: false, error: c.code };
    return ask(null, body);
  }
  // A Firestore REST document, read directly (owner's decision 8/9): { status, json? }.
  async function readDoc(url) {
    try {
      const r = await fetch(url, QUIET);
      return r.status === 200 ? { status: 200, json: await r.json() } : { status: r.status };
    } catch (e) { return { status: 0 }; }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The one-time notice and Turnstile.

  function agreed() { return load(R.STORAGE.consent) === R.STORAGE.consentValue; }
  // Shown in place of `spot` (the buttons that asked): resolves true once the reader agrees (and remembers it when
  // the browser keeps it; otherwise it asks again next time), false if they do not. Nothing is loaded meanwhile.
  // One notice on the page at a time: asking again while it is shown gets the same answer, never a second notice.
  // Another spot that asks meanwhile (the report while the vote waits) takes the notice over, so it stands where the
  // reader now is, and the one answer goes to every request that asked. Callers check again after the answer
  // whether another click got there first.
  let asking = null;
  function consent(spot) {
    if (agreed()) return Promise.resolve(true);
    // A notice the page drew over (a redraw of the appeal) answers no: nothing can be agreed to on it any more.
    if (asking && !asking.box.isConnected) asking.end(false);
    if (asking) {
      if (asking.spot !== spot) asking.place(spot);
      return asking.answer;
    }
    let resolve;
    const state = { spot: null, answer: new Promise((r) => { resolve = r; }) };
    state.end = (yes) => {
      if (asking !== state) return;
      asking = null;
      if (yes) save(R.STORAGE.consent, R.STORAGE.consentValue);
      state.box.remove();
      state.spot.hidden = false;
      // The keyboard stays where the reader was: on the buttons the notice stood in for.
      const back = state.spot.querySelector("button:not([disabled])") || state.spot.querySelector("button");
      if (back && state.spot.isConnected) back.focus();
      resolve(yes);
    };
    state.place = (next) => {
      if (state.spot) state.spot.hidden = false;
      state.spot = next;
      next.hidden = true;
      next.after(state.box);
      const first = state.box.querySelector("button");
      if (first) first.focus();
    };
    state.box = h("div", { class: "consent", role: "group", "aria-label": "人机验证和境外处理" },
      h("p", null, T.consent, h("a", { href: T.privacyHref }, T.privacyLabel)),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "btn primary", "data-agree": true, onclick: () => state.end(true) }, T.consentAgree),
        h("button", { type: "button", class: "btn", "data-decline": true, onclick: () => state.end(false) }, T.consentDecline)));
    asking = state;
    state.place(spot);
    return state.answer;
  }

  // After a request, the keyboard goes back to where the reader started it: the button is disabled while it is sent,
  // which drops focus to <body>, and a redraw can take it away. `starts` are tried in order (functions, so that a
  // button drawn again is found anew), then `line`, a role=status line made focusable for this.
  // Each request takes a ticket when it starts (`started()`): the element that had focus then, and its place among
  // the page's requests. Only focus still on <body> or still on that element is moved: focus the reader has moved
  // somewhere else meanwhile stays there. <body> counts only while no later request has started: that one's button
  // dropped focus there too, and the reader went on from this one to it, so this one does not pull them back.
  let requests = 0;
  function started() { return { at: document.activeElement, n: ++requests }; }
  function refocus(ticket, starts, line) {
    const now = document.activeElement, idle = !now || now === document.body;
    if (!(idle ? ticket.n === requests : now === ticket.at)) return;
    for (const find of starts) {
      const e = typeof find === "function" ? find() : find;
      if (e && e.isConnected && !e.disabled && e.getClientRects().length) return e.focus();
    }
    if (line && line.isConnected && line.textContent && line.getClientRects().length) {
      line.tabIndex = -1;
      line.focus();
    }
  }

  let turnstileReady = null;
  function turnstile() {
    if (!turnstileReady) {
      turnstileReady = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        s.async = true;
        s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile")));
        s.onerror = () => { turnstileReady = null; reject(new Error("turnstile")); };
        document.head.append(s);
      });
    }
    return turnstileReady;
  }
  // The connections a request will need, opened while the reader is still choosing (they close after a few idle
  // seconds, so this is done again when it may be needed). Only after the notice was agreed to: before that the
  // form contacts neither Google nor Cloudflare.
  const warmedAt = {};
  function warm() {
    if (!agreed()) return;
    const hosts = [["https://challenges.cloudflare.com", null]];
    if (ENDPOINT) hosts.push(["https://script.google.com", "anonymous"], ["https://script.googleusercontent.com", "anonymous"]);
    for (const [href, cors] of hosts) {
      if (Date.now() - (warmedAt[href] || 0) < 8000) continue;
      warmedAt[href] = Date.now();
      const old = document.head.querySelector('link[rel="preconnect"][href="' + href + '"]');
      if (old) old.remove();
      document.head.append(h("link", { rel: "preconnect", href: href, crossorigin: cors }));
    }
  }

  // One token for one request, from a widget that shows itself only when Cloudflare wants the reader to act. null
  // when there is none (the caller says TEXT.turnstileError); there is no way around it. `started(stop)` is given a
  // function that gives the request up (its widget goes).
  async function token(action, holder, started) {
    let api;
    try { api = await turnstile(); } catch (e) { return null; }
    return new Promise((resolve) => {
      const box = h("div", { class: "ts-widget" });
      holder.append(box);
      let id = null, settled = false;
      const end = (value) => {
        if (settled) return;
        settled = true;
        try { if (id !== null && id !== undefined) api.remove(id); } catch (e) { /* already gone */ }
        box.remove();
        resolve(value);
      };
      if (started) started(() => end(null));
      if (settled) return;
      try {
        // Below 300 px (a 320 px phone) the normal widget would not fit: the compact one is 150 px wide.
        id = api.render(box, {
          sitekey: SITEKEY, action: action, appearance: "interaction-only", size: (holder.clientWidth || 0) < 300 ? "compact" : "normal", "response-field": false, "refresh-expired": "never",
          callback: (t) => end(typeof t === "string" && R.TOKEN_RE.test(t) ? t : null),
          "error-callback": () => { end(null); return true; },
          "expired-callback": () => end(null),
          "timeout-callback": () => end(null),
        });
      } catch (e) { end(null); }
    });
  }
  // A token asked for ahead, when the page that will need it opens (only in a browser that has agreed): { action,
  // holder, promise, at, done, stop }. The first request of that kind in that place takes it; Cloudflare's tokens
  // last 300 s, so one older than 270 s is not used. Any other request gives it up and asks for its own.
  let early = null;
  function prefetch(action, holder) {
    if (!agreed() || !SITEKEY || early) return;
    warm();
    const e = { action: action, holder: holder, at: 0, done: false, stop: null };
    e.promise = token(action, holder, (stop) => { e.stop = stop; if (e.dropped) stop(); }).then((t) => { e.done = true; e.at = Date.now(); return t; });
    early = e;
  }
  async function takeToken(action, holder) {
    const e = early;
    early = null;
    warm();
    if (e && e.action === action && e.holder === holder) {
      const t = await e.promise;
      if (t && Date.now() - e.at < 270000) return t;
    } else if (e && !e.done) {
      e.dropped = true;
      if (e.stop) e.stop();
    }
    return token(action, holder);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The board: /allowlist/.

  function board() {
    const list = $("[data-list]"), status = $("[data-status]"), more = $("[data-more]"), last = $("[data-last]");
    const buttons = Array.from(root.querySelectorAll("[data-sort]"));
    let sort = R.LIST.sorts.indexOf(load(R.STORAGE.sort)) >= 0 ? load(R.STORAGE.sort) : R.LIST.sort, pageNo = 0, loading = false, run = 0;

    const totals = document.querySelector("[data-totals]"), warning = document.querySelector("[data-count-error]");
    const sorts = $(".sorts"), paging = $("[data-paging]");
    const keys = ["claims", "votes", "today"];
    function retry(node, action) {
      node.append(" ", h("button", { type: "button", class: "linkish", onclick: action }, "重试"));
    }
    // The counts and the list have different update schedules. Neither can stand in for the other.
    async function counts() {
      say(warning, "");
      totals.hidden = false;
      totals.setAttribute("aria-busy", "true");
      const s = await ask({ op: "state" });
      totals.setAttribute("aria-busy", "false");
      if (s.ok && keys.every(k => Number.isSafeInteger(s[k]) && s[k] >= 0)) {
        for (const k of keys) say($('[data-stat="' + k + '"]', totals), number(s[k]));
      } else {
        totals.hidden = true;
        say(warning, "统计暂时无法读取。");
        retry(warning, counts);
      }
      if (s.paused === true) paused();
    }
    function paused() {
      run++; // A list request can still be in flight when the state response arrives.
      loading = false;
      sorts.hidden = paging.hidden = true;
      list.textContent = "";
      more.hidden = true;
      last.hidden = true;
      say(status, T.paused);
    }
    function item(raw) {
      // A list item is a claim without excerpts: the same check, with its total. Unknown fields are not taken.
      if (!raw || typeof raw !== "object") return null;
      const o = { n: raw.h + raw.a };
      for (const k of ["key", "p", "t", "id", "t0", "at", "nsub", "h", "a"]) if (Object.prototype.hasOwnProperty.call(raw, k)) o[k] = raw[k];
      const c = R.publicClaim(o);
      if (!c) return null;
      return h("li", null, h("a", { href: R.reviewPath(c.key) },
        h("span", { class: "kind" }, R.postLabel(c)),
        h("span", { class: "meta" },
          h("span", null, R.fill(T.listCount, { n: c.nsub })),
          h("span", null, R.fill(T.tally, { h: c.h, a: c.a })),
          h("span", null, R.dayOf(c.at)))));
    }
    async function next() {
      if (loading || pageNo >= R.LIMITS.pages) return;
      loading = true;
      more.disabled = true;
      if (!pageNo) progress(status, "正在读取申诉…");
      const mine = ++run, want = pageNo + 1;
      const r = await ask({ op: "list", sort: sort, page: want });
      if (mine !== run) return;
      loading = false;
      more.disabled = false;
      if (!r.ok) {
        if (r.error === "paused") return paused();
        if (r.error === "network") {
          say(status, "申诉列表暂时无法读取。");
          retry(status, next);
        } else say(status, R.errorText(r.error, "list"));
        if (r.error === "stale") {
          status.append(" ", h("button", { type: "button", class: "linkish", onclick: () => restart() }, "回到第一页"));
        }
        return;
      }
      const rows = Array.isArray(r.items) ? r.items.map(item).filter(Boolean) : null;
      if (!rows || (r.items.length && !rows.length)) {
        say(status, "申诉列表数据异常。");
        retry(status, next);
        return;
      }
      pageNo = want;
      list.append(...rows);
      const empty = !list.children.length && !r.more;
      say(status, empty ? "暂无申诉。" : "");
      sorts.hidden = empty;
      more.hidden = r.more !== true || pageNo >= R.LIMITS.pages;
      last.hidden = pageNo < R.LIMITS.pages;
      paging.hidden = empty || (pageNo === 1 && more.hidden);
    }
    function restart() {
      run++;
      loading = false;
      pageNo = 0;
      paging.hidden = true;
      list.textContent = "";
      more.hidden = true;
      last.hidden = true;
      for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.sort === sort));
      next();
    }
    for (const b of buttons) b.addEventListener("click", () => {
      if (b.dataset.sort === sort) return;
      sort = b.dataset.sort;
      save(R.STORAGE.sort, sort);
      restart();
    });
    more.addEventListener("click", next);

    // Find by link: the shared parser makes the key, and the appeal page says itself whether there is an appeal.
    const find = $("[data-find]"), input = $("#find-url"), note = $("[data-find-note]");
    find.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const post = R.postFromUrl(input.value), key = post && R.appealKey(post);
      if (!key) return say(note, R.ERRORS.url);
      location.assign(R.reviewPath(key));
    });
    input.addEventListener("input", () => say(note, ""));

    let midnight, previous;
    function original() {
      clearTimeout(midnight);
      sorts.hidden = false;
      counts();
      restart();
    }
    if (!window.followTotals) return original();

    // Only a confirmed empty board can skip the list. Non-empty lists still pass through the
    // endpoint's moderation filters. A vote updates the totals without moving rows under the pointer.
    sorts.hidden = true;
    progress(status, "正在读取申诉…");
    window.followTotals("board", null, s => {
      const day = 86400000, shift = 8 * 3600000, now = Date.now() + shift;
      const today = Math.floor(now / day) === s.day ? s.today : 0;
      totals.hidden = false;
      totals.setAttribute("aria-busy", "false");
      for (const k of keys) say($('[data-stat="' + k + '"]', totals), number(k === "today" ? today : s[k]));
      clearTimeout(midnight);
      if (today) midnight = setTimeout(() => say($('[data-stat="today"]', totals), "0"), day - now % day);
      const before = previous;
      previous = s;
      if (s.paused) return paused();
      if (!s.claims) {
        run++;
        pageNo = 0;
        loading = false;
        sorts.hidden = more.hidden = paging.hidden = last.hidden = true;
        list.textContent = "";
        say(status, "暂无申诉。");
      } else if (!before || before.paused || before.claims !== s.claims) {
        sorts.hidden = false;
        restart();
      }
    }, original);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // One appeal: /review/<p>/<t>/<id>.

  // `after` (a submit just made on this page, drawn here without loading the page again): { merged, stored, claim }
  // with the endpoint's answer; its claim, when it brings one, is drawn at once and read again behind it.
  function claimPage(after) {
    if (/^\/review\/?$/.test(location.pathname)) { location.replace("/allowlist/"); return; }
    const key = R.keyFromPath(location.pathname);
    if (!key) return show(h("h1", { class: "state" }, T.badAddress));
    const first = after ? mergedLine(after.merged, after.stored) : mergedNotice();
    let claim = null, lastRead = 0, reading = null, voting = false, sent = null;
    // An endpoint deployed before votes could bring a token answers such a vote `invalid`: then the old way, a pass.
    let tokenVotes = true;

    // Started once everything below is defined.
    const given = after && after.claim ? R.publicClaim(after.claim) : null;
    Promise.resolve().then(() => {
      if (!given || given.key !== key) return read(true);
      claim = given;
      lastRead = Date.now();
      drawClaim(first);
      read(false, true);
    }).then(() => {
      // Drawn in place of the form: the keyboard goes to what the page now says first.
      if (!after) return;
      const to = root.querySelector(".notice") || root.querySelector("h1");
      if (to) { to.tabIndex = -1; to.focus(); }
    });
    // Fresh numbers without a timer: when the tab comes back to the front (at most every 15 s) and on the button.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && Date.now() - lastRead >= R.LIMITS.refocusMs) read(false);
    });

    function show() {
      root.textContent = "";
      for (const n of arguments) if (n) root.append(n);
    }
    // After a submit, the form sends the reader here with #merged=<n>[&stored=0]; the address is cleaned at once.
    function mergedNotice() {
      const m = /^#merged=(\d{1,9})(&stored=0)?$/.exec(location.hash);
      if (location.hash) history.replaceState(null, "", location.pathname + location.search);
      return m ? mergedLine(Number(m[1]), !m[2]) : null;
    }
    function mergedLine(n, stored) {
      if (!Number.isSafeInteger(n)) return null;
      return h("p", { class: "notice", role: "status" }, R.fill(T.merged, { n: n }) + (stored === false ? T.notStored : ""));
    }
    // Firestore first (claims/<key> is readable while it is open, and pub/board says whether the board is paused);
    // anything but a readable open claim asks the endpoint, which also tells hidden, deleted and missing apart.
    async function fetchClaim() {
      const both = await Promise.all([readDoc(R.claimDocUrl(key)), readDoc(R.boardDocUrl())]);
      const doc = both[0], boardDoc = both[1];
      if (boardDoc.status === 200 && R.boardFromDoc(boardDoc.json).paused) return { state: "paused" };
      if (doc.status === 200) {
        const c = R.claimFromDoc(doc.json);
        if (c && c.key === key) return { state: "open", claim: c };
      }
      const a = await ask({ op: "claim", key: key });
      if (!a.ok) return a.error === "paused" ? { state: "paused" } : { state: "error", error: a.error };
      if (a.state === "open") {
        const c = R.publicClaim(a.claim);
        return c && c.key === key ? { state: "open", claim: c } : { state: "error", error: "network" };
      }
      return a.state === "hidden" || a.state === "gone" || a.state === "none" ? { state: a.state } : { state: "error", error: "network" };
    }
    // A read already under way is not started again; whoever asks waits for it (a vote answered notfound does).
    // `quiet`: the read behind a page drawn from the submit's answer, which a failed read leaves as it is.
    async function read(whole, quiet) {
      if (reading) return reading;
      lastRead = Date.now();
      reading = fetchClaim();
      const r = await reading;
      reading = null;
      if (quiet && r.state === "error") return;
      if (r.state === "open" && !whole && claim) {
        claim = r.claim;
        return drawVotes();
      }
      if (r.state === "open") {
        claim = r.claim;
        return drawClaim(whole ? first : null);
      }
      claim = null;
      drawState(r, whole ? first : null);
    }
    function drawState(r, notice) {
      if (r.state === "paused") return show(notice, h("h1", { class: "state" }, T.paused));
      if (r.state === "hidden") return show(notice, h("h1", { class: "state" }, T.hidden));
      if (r.state === "gone") return show(notice, h("h1", { class: "state" }, T.gone));
      if (r.state === "none") {
        const link = R.postLink(R.parseKey(key));
        return show(notice, h("h1", { class: "state" }, T.none), h("p", null, h("a", { class: "btn primary", href: R.submitFormUrl(link), "data-submit": true }, T.submitButton)));
      }
      show(notice, h("h1", { class: "state" }, R.errorText(r.error, "claim")),
        h("p", null, h("button", { type: "button", class: "btn", onclick: () => read(true) }, "再试一次")));
    }

    // The page, top to bottom: the post, the excerpts with their labels, the vote, the disclaimer and the report.
    let tallyNode, barH, barA, mineNode, pickButtons, voteStatus, voteSpot, tsVote;
    function drawClaim(notice) {
      const link = R.postLink(claim);
      const head = h("header", { class: "appeal-head" },
        h("h1", { class: "appeal-kind" }, R.postLabel(claim)),
        h("p", { class: "appeal-link" }, outLink(link, [T.original + " ↗"]), h("span", { class: "host" }, "（" + R.linkHost(link) + "）")),
        h("p", { class: "appeal-meta" }, R.fill(T.firstAt, { date: R.dayOf(claim.at) }) + " · " + R.fill(T.count, { n: claim.nsub })));
      const excerpts = h("section", { class: "excerpts", "aria-label": "摘录" });
      drawExcerpts(excerpts);

      pickButtons = ["h", "a"].map((p) => h("button", { type: "button", class: "pick", "data-pick": p, "aria-pressed": "false", onclick: () => vote(p, () => $('.pick[data-pick="' + p + '"]')) }, T.picks[p]));
      voteSpot = h("div", { class: "picks" }, pickButtons);
      tallyNode = h("span", { "data-tally": true });
      barH = h("span", { class: "bar-h" });
      barA = h("span", { class: "bar-a" });
      mineNode = h("p", { class: "mine" });
      voteStatus = h("p", { class: "field-error", role: "status" });
      tsVote = h("div", { class: "ts" });
      const refresh = h("button", { type: "button", class: "linkish", "data-refresh": true, onclick: () => {
        if (Date.now() - lastRead >= R.LIMITS.refreshMs) read(false);
      } }, T.refresh);
      const votes = h("section", { class: "vote", "aria-label": "投票" },
        h("h2", null, T.question), voteSpot,
        h("p", { class: "tally" }, tallyNode, " ", refresh),
        h("div", { class: "bar", "aria-hidden": "true" }, barH, barA),
        mineNode, voteStatus, tsVote);
      const foot = h("section", { class: "disclaimer" }, h("p", null, T.disclaimer), reportBox());
      show(notice, h("article", { class: "appeal-card" }, head, excerpts, votes, foot));
      drawVotes();
      // Agreed before, and no pass held: the first vote's token is asked for now, while the reader reads.
      if (!heldPass() && tokenVotes) prefetch(R.ACTIONS.vote, tsVote);
      for (const b of pickButtons) for (const ev of ["pointerenter", "focus"]) b.addEventListener(ev, warm);
    }
    function drawExcerpts(box) {
      box.textContent = "";
      const hidden = claim.xh || [];
      for (const part of ["ext", "web"]) {
        const x = part === "ext" ? claim.xe : claim.xw;
        if (hidden.indexOf(part) >= 0) {
          box.append(h("figure", { class: "excerpt", "data-part": part }, h("figcaption", null, part === "ext" ? T.excerptExt : T.excerptWeb), h("p", { class: "excerpt-hidden" }, T.excerptHidden)));
        } else if (x) {
          box.append(h("figure", { class: "excerpt", "data-part": part },
            h("figcaption", null, part === "ext" ? T.excerptExt : T.excerptWeb),
            h("blockquote", null, x.text),
            h("p", { class: "source" }, part === "ext" ? T.sourceExt : T.sourceWeb),
            part === "ext" ? h("p", { class: "score" }, R.scoreLine(x)) : null,
            h("p", { class: "date" }, R.dayOf(x.at))));
        }
      }
      box.hidden = !box.children.length;
    }

    // The reader's own votes: { key: { pick, ut, rc, t } } for at most LIMITS.mine appeals, the oldest dropped.
    function mine() {
      const all = loadJson(R.STORAGE.mine), m = all && typeof all === "object" ? all[key] : null;
      return m && (m.pick === "h" || m.pick === "a" || m.pick === null) && R.UT_RE.test(m.ut) && R.RC_RE.test(m.rc) ? m : null;
    }
    function keepMine(m) {
      let all = loadJson(R.STORAGE.mine);
      if (!all || typeof all !== "object" || Array.isArray(all)) all = {};
      all[key] = { pick: m.pick, ut: m.ut, rc: m.rc, t: Date.now() };
      const keys = Object.keys(all).sort((x, y) => (all[x].t || 0) - (all[y].t || 0));
      while (keys.length > R.LIMITS.mine) delete all[keys.shift()];
      save(R.STORAGE.mine, JSON.stringify(all));
    }
    // While a vote is on its way (`sent`), the page shows it as made: the counts with it, the pick pressed. The
    // answer then puts the endpoint's numbers in their place, or a refusal puts back what was there.
    function drawVotes() {
      if (!tallyNode) return;
      const c = sent || claim;
      say(tallyNode, R.fill(T.total, { h: c.h, a: c.a, n: c.n }));
      tallyNode.parentElement.toggleAttribute("data-pending", !!sent);
      barH.style.width = c.n ? (100 * c.h / c.n) + "%" : "0";
      barA.style.width = c.n ? (100 * c.a / c.n) + "%" : "0";
      const m = mine(), pick = sent ? sent.pick : m ? m.pick : null;
      for (const b of pickButtons) { b.setAttribute("aria-pressed", String(b.dataset.pick === pick)); b.disabled = voting; }
      mineNode.textContent = "";
      if (pick) {
        mineNode.append(R.fill(T.mine, { pick: T.picks[pick] }) + " · ",
          h("button", { type: "button", class: "linkish", "data-change": true, disabled: voting, onclick: () => vote(pick === "h" ? "a" : "h", () => $("[data-change]")) }, T.change),
          " / ",
          h("button", { type: "button", class: "linkish", "data-withdraw": true, disabled: voting, onclick: () => vote(null, () => $("[data-withdraw]")) }, T.withdraw));
      }
    }

    // A pass (one Turnstile for 30 votes in 2 hours), kept in this browser for its two hours, so that the tabs the
    // extension opens use it too: { pass, exp, vid }.
    function heldPass() {
      const p = loadJson(R.STORAGE.pass);
      return p && typeof p.pass === "string" && R.PASS_RE.test(p.pass) && Number.isSafeInteger(p.exp) && p.exp * 1000 > Date.now() + 30000 && p.vid === vid() ? p.pass : null;
    }
    function keepPass(r) {
      if (typeof r.pass !== "string" || !R.PASS_RE.test(r.pass) || !Number.isSafeInteger(r.exp)) return false;
      save(R.STORAGE.pass, JSON.stringify({ pass: r.pass, exp: r.exp, vid: vid() }));
      return true;
    }
    async function newPass() {
      const t = await takeToken(R.ACTIONS.pass, tsVote);
      if (!t) return { error: "turnstile" };
      const r = await post({ op: "pass", vid: vid(), token: t, xb: R.XB });
      if (!r.ok) return { error: r.error };
      if (!keepPass(r)) return { error: "network" };
      return { pass: r.pass };
    }
    // `from` finds the button that started the vote once it is over (改选 and 撤回 are drawn again). A withdrawn vote
    // has no 撤回 any more: the keyboard goes to the button of the pick that was withdrawn.
    async function vote(pick, from) {
      if (voting || !claim) return;
      const before = mine(), was = before ? before.pick : null;
      if (pick === was) return;
      say(voteStatus, "");
      const at = document.activeElement;
      if (!(await consent(voteSpot)) || voting || !claim) return;
      const ticket = started();
      ticket.at = at;
      voting = true;
      // Shown at once as made; the request goes on behind it.
      const d = (p) => (pick === p) - (was === p);
      sent = { pick: pick, h: claim.h + d("h"), a: claim.a + d("a"), n: claim.n + (pick !== null) - (was !== null) };
      drawVotes();
      progress(voteStatus, T.voteSending);
      const error = await sendVote(pick, before);
      voting = false;
      sent = null;
      if (claim) drawVotes();
      say(voteStatus, error ? T.voteUndone + (error === "turnstile" ? T.turnstileError : R.errorText(error, "vote")) : "");
      // The appeal is no longer open: the page is drawn again with its state, and the keyboard goes to that heading.
      if (error === "notfound") {
        await read(true);
        const heading = root.querySelector("h1.state");
        if (heading) return refocus(ticket, [], heading);
      }
      refocus(ticket, [from, () => $('.pick[data-pick="' + (was || pick) + '"]')], voteStatus);
    }
    // With a pass held, the vote. Without one, the first vote brings a Turnstile token in its place and the endpoint
    // answers the pass with it (one request, not a pass and then the vote); an endpoint that does not take that yet
    // gets a pass first, as before.
    async function sendVote(pick, before) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const body = { op: "vote", key: key, vid: vid(), pick: pick, xb: R.XB };
        if (before) body.prev = { pick: before.pick, ut: before.ut, rc: before.rc };
        const held = heldPass();
        if (held) body.pass = held;
        else if (tokenVotes) {
          const t = await takeToken(R.ACTIONS.vote, tsVote);
          if (!t) return "turnstile";
          body.token = t;
        } else {
          const p = await newPass();
          if (p.error) return p.error;
          body.pass = p.pass;
        }
        const r = await post(body);
        if (body.token) {
          // The pass comes back with the vote, also when the vote itself was refused.
          keepPass(r);
          if (r.error === "invalid") { tokenVotes = false; continue; }
        }
        if (r.ok) {
          const ok = ["h", "a", "n"].every((k) => Number.isSafeInteger(r[k]) && r[k] >= 0) && r.h + r.a === r.n &&
            (r.mine === "h" || r.mine === "a" || r.mine === null) && R.UT_RE.test(r.ut) && R.RC_RE.test(r.rc);
          if (!ok) return "network";
          claim.h = r.h; claim.a = r.a; claim.n = r.n;
          keepMine({ pick: r.mine, ut: r.ut, rc: r.rc });
          return null;
        }
        // An expired or used-up pass (or a refused token): one new pass, one more try.
        if (r.error === "verify" && attempt === 0) { if (body.pass) drop(R.STORAGE.pass); continue; }
        return r.error;
      }
      return "verify";
    }

    // Report: fixed reasons only, no note (decisions 11 and 16); 「摘录不是原文」 names the excerpt.
    function reportBox() {
      const wrap = h("div", { class: "report" });
      const open = h("button", { type: "button", class: "linkish", "data-report": true, "aria-expanded": "false" }, T.report);
      const visible = ["ext", "web"].filter((p) => (p === "ext" ? claim.xe : claim.xw) && (claim.xh || []).indexOf(p) < 0);
      const reasons = Object.keys(R.REPORT_REASONS).filter((w) => w !== "mismatch" || visible.length);
      const why = h("fieldset", null, h("legend", null, T.reportWhy), reasons.map((w) => h("label", { class: "choice" },
        h("input", { type: "radio", name: "why", value: w }), " " + R.REPORT_REASONS[w])));
      const parts = h("fieldset", { "data-parts": true, hidden: true }, h("legend", null, T.reportPart), visible.map((p, i) => h("label", { class: "choice" },
        h("input", { type: "radio", name: "part", value: p, checked: visible.length === 1 && i === 0 }), " " + R.PARTS[p])));
      const send = h("button", { type: "submit", class: "btn" }, T.reportSend);
      const spot = h("div", { class: "actions" }, send);
      const status = h("p", { class: "field-error", role: "status" });
      const ts = h("div", { class: "ts" });
      const form = h("form", { class: "report-form", hidden: true, novalidate: true }, why, parts, spot, status, ts);
      open.addEventListener("click", () => {
        form.hidden = !form.hidden;
        open.setAttribute("aria-expanded", String(!form.hidden));
      });
      form.addEventListener("change", () => {
        const w = form.querySelector('input[name="why"]:checked');
        parts.hidden = !w || w.value !== "mismatch";
        say(status, "");
      });
      let sending = false;
      form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        if (sending) return;
        const w = form.querySelector('input[name="why"]:checked'), p = form.querySelector('input[name="part"]:checked');
        if (!w) return say(status, "请选择举报原因。");
        if (w.value === "mismatch" && !p) return say(status, "请选择是哪一段摘录。");
        const at = document.activeElement;
        if (!(await consent(spot)) || sending) return;
        const ticket = started();
        ticket.at = at;
        sending = true;
        send.disabled = true;
        progress(status, T.verifying);
        const t = await token(R.ACTIONS.report, ts);
        const body = { op: "report", key: key, vid: vid(), token: t || "", why: w.value, xb: R.XB };
        if (w.value === "mismatch") body.part = p.value;
        if (t) progress(status, T.submitting);
        const r = t ? await post(body) : { ok: false, error: "turnstile" };
        say(status, "");
        sending = false;
        send.disabled = false;
        if (!r.ok) {
          say(status, r.error === "turnstile" ? T.turnstileError : R.errorText(r.error, "report"));
          return refocus(ticket, [send], status);
        }
        // Sent: the form goes away, and the keyboard goes to the line that says what became of the report.
        const done = (text) => h("p", { class: "notice", role: "status" }, text);
        let said;
        if (r.hidden === true) {
          claim = null;
          drawState({ state: "hidden" }, said = done(T.reportedHidden));
          return refocus(ticket, [], said);
        }
        form.hidden = true;
        open.hidden = true;
        if (r.partHidden === true && w.value === "mismatch") {
          claim.xh = (claim.xh || []).concat([p.value]).sort();
          drawExcerpts(root.querySelector(".excerpts"));
          wrap.append(said = done(T.reportedExcerpt));
        } else wrap.append(said = done(T.reported));
        refocus(ticket, [], said);
      });
      wrap.append(open, form);
      return wrap;
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The form: /review/new/, with #d=… (one-click from the extension, forwarded by /submit/) or #u=… (a link only).

  function newAppeal() {
    const notice = $("[data-notice]"), handoff = $("[data-handoff]"), form = $("[data-form]");
    const url = $("#post-url"), text = $("#excerpt"), count = $("[data-count]"), urlNote = $("[data-url-note]"), textNote = $("[data-text-note]");
    const strip = $("[data-strip]"), sendButton = $("[data-send]");
    let sending = false;

    // What came after # never stays in the address bar (it may hold someone else's words) and never reaches a server.
    const hash = location.hash;
    if (hash) history.replaceState(null, "", location.pathname + location.search);
    if (/^#d=/.test(hash)) {
      const data = R.decodeHandoff(hash), checked = data ? R.checkHandoff(data) : { ok: false, code: "invalid" };
      if (checked.ok) preview(checked);
      else {
        tell(checked.code === "build" ? T.handoffBuild : T.handoffBroken);
        if (data && typeof data.url === "string" && R.postFromUrl(data.url)) url.value = data.url;
      }
    } else if (/^#u=/.test(hash)) {
      try { const u = decodeURIComponent(hash.slice(3)); if (u.length <= R.LIMITS.url) url.value = u; } catch (e) { /* not a link */ }
    }
    function tell(message) { say(notice, message); notice.hidden = !message; }

    // (a) The one-click appeal: shown as it will be sent, read-only. Nothing is sent before 「确认提交」.
    function preview(c) {
      form.hidden = true;
      handoff.hidden = false;
      const link = R.postLink(c.appeal);
      const box = $("[data-preview]", handoff);
      box.append(
        h("p", { class: "appeal-kind" }, R.postLabel(c.appeal)),
        h("p", { class: "appeal-link" }, outLink(link, [T.original + " ↗"]), h("span", { class: "host" }, "（" + R.linkHost(link) + "）")),
        h("figure", { class: "excerpt", "data-part": "ext" },
          h("figcaption", null, T.excerptExt),
          h("blockquote", null, c.text),
          h("p", { class: "source" }, T.sourceExt),
          h("p", { class: "score" }, R.scoreLine({ s: c.s, sc: c.sc, m: c.m, v: c.x }))));
      const actions = $("[data-actions]", handoff), error = $("[data-error]", handoff), ts = $("[data-ts]", handoff);
      $("[data-cancel]", handoff).addEventListener("click", () => {
        box.textContent = "";
        handoff.hidden = true;
        tell("没有发送任何内容。");
        form.hidden = false;
      });
      $("[data-confirm]", handoff).addEventListener("click", async () => {
        say(error, "");
        const body = { op: "submit", src: "ext", url: link, text: c.text, s: c.s, sc: c.sc, m: c.m, x: c.x };
        await submit(body, actions, error, ts);
      });
      // The reader came here to send this: in a browser that has agreed before, Turnstile starts now.
      prefetch(R.ACTIONS.submit, ts);
      for (const ev of ["pointerenter", "focusin"]) actions.addEventListener(ev, warm);
    }

    // (b) The website form: a link and a pasted excerpt, checked as they are typed with the endpoint's own checks.
    function check() {
      const u = url.value.trim(), post = u ? R.postFromUrl(u) : null, appeal = post && R.appealOf(post);
      say(urlNote, !u ? "" : appeal ? R.postLabel(appeal) : R.ERRORS.url);
      urlNote.classList.toggle("bad", !!u && !appeal);
      const raw = text.value, ex = R.checkExcerpt(raw);
      say(count, R.fill(T.charCount, { n: R.excerptLength(R.normalizeExcerpt(raw)) }));
      let message = "";
      if (!ex.ok && raw.trim()) {
        message = R.errorText(ex.code);
        if (ex.code === "chars") message += "（" + R.rejectedIn(raw, 6).map(R.codePointLabel).join("、") + "）";
      }
      say(textNote, message);
      textNote.classList.toggle("bad", !!message);
      strip.hidden = ex.code !== "chars";
      sendButton.disabled = sending || !appeal || !ex.ok;
      // The post's own address, as the shared rules write it, not the pasted one with its tracking query.
      return appeal && ex.ok ? { url: R.postLink(appeal), text: ex.text } : null;
    }
    url.addEventListener("input", check);
    text.addEventListener("input", check);
    // 「去掉这些字符」: the shared table's deterministic removal; the reader looks again before sending.
    strip.addEventListener("click", () => {
      text.value = R.stripRejected(text.value);
      check();
      text.focus();
    });
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const ok = check();
      if (!ok || sending) return;
      await submit({ op: "submit", src: "web", url: ok.url, text: ok.text }, $("[data-actions]", form), $("[data-error]", form), $("[data-ts]", form));
    });
    check();
    if (handoff.hidden) {
      prefetch(R.ACTIONS.submit, $("[data-ts]", form));
      for (const ev of ["pointerenter", "focusin"]) $("[data-actions]", form).addEventListener(ev, warm);
    }

    // Notice, Turnstile, send; on success the appeal page, drawn here from the answer (or loaded, with #merged=…
    // when it joined an earlier appeal, where the page cannot be drawn in place). Each step says what it is doing.
    async function submit(fields, spot, error, ts) {
      if (sending) return;
      const at = document.activeElement;
      if (!(await consent(spot)) || sending) return;
      const ticket = started();
      ticket.at = at;
      sending = true;
      for (const b of spot.querySelectorAll("button")) b.disabled = true;
      spot.setAttribute("aria-busy", "true");
      progress(error, T.verifying);
      const t = await takeToken(R.ACTIONS.submit, ts);
      if (t) progress(error, T.submitting);
      const r = t ? await post(Object.assign({}, fields, { vid: vid(), token: t, xb: R.XB })) : { ok: false, error: "turnstile" };
      sending = false;
      spot.removeAttribute("aria-busy");
      for (const b of spot.querySelectorAll("button")) b.disabled = false;
      if (fields.src === "web") check();
      if (r.ok && R.parseKey(r.key) && Number.isSafeInteger(r.nsub) && r.nsub >= 1) {
        progress(error, T.opening);
        const merged = r.merged === true ? r.nsub : null, stored = r.stored !== false;
        if (!openInPlace(r.key, { merged: merged, stored: stored, claim: r.claim })) {
          location.assign(R.reviewPath(r.key) + (merged ? "#merged=" + r.nsub + (stored ? "" : "&stored=0") : ""));
        }
        return;
      }
      // Only the fixed reason; what was sent is not repeated. The keyboard goes back to 「确认提交」 or 「提交申诉」.
      say(error, r.ok ? R.errorText("network") : r.error === "turnstile" ? T.turnstileError : R.errorText(r.error, "submit"));
      refocus(ticket, [() => spot.querySelector("button")], error);
    }
  }

  // The appeal page, drawn in place of the form after a submit: the address becomes the appeal's. The page's links
  // and its icon are made absolute first, since they are relative to the form's address; a link within the page
  // (「跳到正文」, #main) stays as it is, so that it still leads within the page. false where the browser cannot change
  // the address.
  function openInPlace(key, after) {
    try {
      for (const a of document.querySelectorAll("a[href], link[href]")) if (a.getAttribute("href").charAt(0) !== "#") a.setAttribute("href", a.href);
      // The form page names itself as canonical; the claim page drawn here is another page (claim.html has none).
      for (const m of document.querySelectorAll('link[rel="canonical"], meta[property="og:url"]')) m.remove();
      history.pushState(null, "", R.reviewPath(key));
      shownPath = location.pathname;
    } catch (e) { return false; }
    const head = root.previousElementSibling;
    if (head && head.classList.contains("page-head")) head.remove();
    root.className = "wrap appeal";
    root.dataset.page = "claim";
    root.textContent = "";
    document.title = T.claimPageTitle;
    window.scrollTo(0, 0);
    claimPage(after);
    return true;
  }

  // Back and Forward between an appeal page drawn in place and the form it replaced stay within one document: the page
  // that was there is loaded again whenever the address leads to another page than the one shown (on the form loaded
  // again by Back, Forward leads to the appeal page). A link within the page (#main) changes only the fragment.
  let shownPath = location.pathname;
  window.addEventListener("popstate", () => { if (location.pathname !== shownPath) location.reload(); });

  // Last, once everything above is defined.
  const page = root.dataset.page;
  if (page === "board") board();
  else if (page === "claim") claimPage();
  else if (page === "new") newAppeal();
}
appeals();

})();
