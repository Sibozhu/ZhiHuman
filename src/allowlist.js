// The entry format of the old reviewed allowlist, cancelled on 2026-12-15 (the appeals board replaced it). The
// extension no longer matches anything against it: since 0.23.0 no list stops a detection or labels a post. What is
// left is only for the website's builder (scripts/site.mjs, scripts/allowlist.mjs), which goes on publishing the
// allowlist.json that installed copies of older versions download; it goes with the builder's own allowlist code.
// Nothing here talks to the network.

// Entry types. Content entries name one piece of writing; author entries cover an author's or a site's
// writing published on or before the entry's `covers_until` date.
export const CONTENT_TYPES = ["zhihu-answer", "zhihu-article", "url"];
export const AUTHOR_TYPES = ["zhihu-author", "site"];
export const TYPES = [...CONTENT_TYPES, ...AUTHOR_TYPES];
export const REASONS = ["published-before-llm", "author-verified", "manual-review"];
export const OWNERSHIP_METHODS = ["well-known", "profile"];
export const REASON_LABEL = {
  "published-before-llm": "发布于大语言模型普及之前",
  "author-verified": "作者本人申请并证明了身份",
  "manual-review": "维护者根据提交的证据人工审核",
};
export const TYPE_LABEL = { "zhihu-answer": "知乎回答", "zhihu-article": "知乎文章", url: "网页", "zhihu-author": "知乎作者", site: "网站" };

// Query parameters that only track how a link was shared; they never change which article a URL shows.
const TRACKING = /^(utm_[a-z_]+|spm|fbclid|gclid|msclkid|mc_cid|mc_eid|igshid|share_[a-z_]+|sharer_[a-z_]+|scene|srcid|chksm|clicktime|enterid|isappinstalled|from|ref|ref_src|vd_source|xsec_token|xsec_source)$/i;
// A WeChat article link is identified by these four parameters; the rest describe the reader's session.
const WEIXIN_KEEP = new Set(["__biz", "mid", "idx", "sn"]);

// One spelling per page: https, no "www.", no fragment, no trailing slash, no tracking parameters,
// remaining parameters sorted. Returns null for anything that is not an http(s) URL.
export function normalizeUrl(href) {
  let u;
  try { u = new URL(String(href).trim()); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (!host) return null;
  let path = u.pathname.replace(/\/{2,}/g, "/").replace(/%[0-9a-f]{2}/gi, (m) => m.toUpperCase());
  if (path.length > 1) path = path.replace(/\/+$/, "");
  const keep = host === "mp.weixin.qq.com" && path === "/s" ? (k) => WEIXIN_KEEP.has(k) : (k) => !TRACKING.test(k);
  const params = [...u.searchParams].filter(([k]) => keep(k))
    .sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0));
  const qs = params.length ? `?${new URLSearchParams(params)}` : "";
  return `https://${host}${u.port ? `:${u.port}` : ""}${path}${qs}`;
}

// The key a piece of content is filed under. Zhihu answers and articles use their ids, so every URL
// form of the same answer (question permalink, short answer link, mobile link) matches one entry.
export function contentKey(href) {
  const n = normalizeUrl(href);
  if (!n) return null;
  const u = new URL(n);
  if (u.hostname === "zhihu.com" || u.hostname === "m.zhihu.com") {
    const a = /^\/(?:question\/\d+\/)?answer\/(\d+)$/.exec(u.pathname);
    if (a) return `zhihu-answer:${a[1]}`;
  }
  if (u.hostname === "zhuanlan.zhihu.com") {
    const p = /^\/p\/(\d+)$/.exec(u.pathname);
    if (p) return `zhihu-article:${p[1]}`;
  }
  return `url:${n}`;
}

// The URL without its query string, for site prefixes.
const pathOf = (n) => n.replace(/\?.*$/, "");

// Where an entry is filed. Content and author entries get a lookup key; sites get a URL prefix.
export function entryKey(e) {
  if (e.type === "zhihu-answer" || e.type === "zhihu-article") return { key: `${e.type}:${e.target}` };
  if (e.type === "url") return { key: contentKey(e.target) };
  if (e.type === "zhihu-author") return { key: `zhihu-author:${e.target}` };
  if (e.type === "site") { const n = normalizeUrl(e.target); return { prefix: n && pathOf(n) }; }
  return {};
}

// The compact form the published allowlist.json carries.
export function indexEntry(e) {
  const where = entryKey(e);
  return {
    id: e.id, type: e.type, scope: CONTENT_TYPES.includes(e.type) ? "content" : "author", ...where,
    title: e.title, reason: e.reason, submitted_at: e.submitted_at, ...(e.covers_until ? { covers_until: e.covers_until } : {}),
  };
}
