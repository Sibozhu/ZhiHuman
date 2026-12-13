import { linesFromBlocks } from "./page_text.js";

const GROUP_TOPIC = /^\/group\/topic\/\d+\/?$/;
const REVIEW = /^\/review\/\d+\/?$/;
const SUBJECT = /^\/subject\/\d+(?:\/(?:comments|reviews))?\/?$/;
const REVIEW_LABELS = new Map([
  ["movie.douban.com", "豆瓣影视长评正文"],
  ["book.douban.com", "豆瓣书评正文"],
  ["music.douban.com", "豆瓣乐评正文"],
]);
export const DOUBAN_ORIGINS = [...REVIEW_LABELS.keys()].map(host => "https://" + host);
export const DOUBAN_MATCHES = DOUBAN_ORIGINS.flatMap(origin => [origin + "/subject/*", origin + "/review/*"]);
const TOPIC_BODIES = [".topic-doc .topic-richtext", "#link-report .topic-richtext", ".topic-doc #link-report"];
const REVIEW_BODIES = ["#link-report .review-content", "[itemprop='reviewBody']", ".review-content"];
const FULL_BODIES = [".full-content [itemprop='reviewBody']", ".full-content .review-content", ".full-content", ...REVIEW_BODIES];
const REPLIES = "#comments, #popular-comments, .comment-list, .review-comments, .comment-item, .reply-doc, .reply-content";
const QUOTES = "blockquote, .quote, .reply-quote, .quoted";
const EXPAND_LINKS = "a.unfold, .unfold a, a.expand, .expand a";
const OMIT = `${REPLIES}, ${QUOTES}, .review-list, .related-reviews, .spoiler-tip, .copyright-notice, .zh-douban-badge, ${EXPAND_LINKS}, `
  + "script, style, noscript, template, nav, header, footer, button, [role='button'], input, textarea, figcaption, .post-author, .topic-author";
const EXCERPT = ".short-content, .is-truncated";
const FOLDED = `${EXCERPT}, .is-collapsed, .is-folded, [data-collapsed='true'], details:not([open])`;
const OPEN_FULL_TEXT = /^[（(]?(?:展开全文|阅读全文|查看全文|显示全文|展开正文|展开全部正文)[\s。…▶›>）)]*$/;
const SIGN_IN = "#db-global-nav .top-nav-info :is(a.nav-login, a[href*='/accounts/login'], a[href*='/passport/login'])";

export function isDoubanPage(url) {
  if (!url) return false;
  const { protocol, hostname } = new URL(url);
  return (protocol === "https:" || protocol === "http:") && (hostname === "douban.com" || hostname.endsWith(".douban.com"));
}

export function isDoubanWork(url) {
  if (!url) return false;
  const { origin, pathname } = new URL(url);
  return DOUBAN_ORIGINS.includes(origin) && SUBJECT.test(pathname);
}

export function doubanReviewUrl(href, pageOrigin) {
  if (!href) return null;
  try {
    const { origin, pathname, username, password } = new URL(href, pageOrigin);
    if (username || password || !DOUBAN_ORIGINS.includes(origin) || (pageOrigin && origin !== pageOrigin)) return null;
    return REVIEW.test(pathname) ? origin + pathname.replace(/\/?$/, "/") : null;
  } catch { return null; }
}

export function doubanReviewLinks(card, heading, preview) {
  const href = heading?.querySelector("a[href*='/review/']")?.getAttribute("href");
  const marker = preview?.closest("[data-rid]");
  const dataId = (card.contains(marker ?? null) ? marker.dataset.rid : null) ?? card.dataset.cid;
  // Do not follow a cross-site review link or default an ID-only card to the film host.
  const origin = new URL(card.ownerDocument.URL).origin;
  const url = doubanReviewUrl(href ?? (/^\d+$/.test(dataId ?? "") ? `/review/${dataId}/` : null), origin);
  if (!url) return { url: null, expandUrl: null };
  const id = new URL(url).pathname.split("/")[2];
  const hasExpand = preview?.matches(".short-content") && (dataId === id || preview.querySelector(EXPAND_LINKS));
  return { url, expandUrl: hasExpand ? `${origin}/j/review/${id}/full` : null };
}

function hidden(el, inheritedVisibility = null) {
  if (el.matches("[hidden], [aria-hidden='true'], .hidden")) return true;
  const style = el.ownerDocument.defaultView?.getComputedStyle(el) ?? el.style;
  if (!style) return false;
  const { display, visibility, contentVisibility, opacity } = style;
  const explicit = el.style?.visibility;
  const invisible = (visibility === "hidden" || visibility === "collapse")
    && (visibility !== inheritedVisibility || explicit === "hidden" || explicit === "collapse");
  return display === "none" || invisible || contentVisibility === "hidden" || opacity === "0";
}

export function doubanVisible(el) {
  for (let node = el; node; node = node.parentElement) {
    if (hidden(node) || (node !== el && node.matches("details:not([open])"))) return false;
  }
  return true;
}

function textFilter(inheritedVisibility) {
  return {
    acceptNode(node) {
      return node.nodeType === Node.ELEMENT_NODE && (node.matches(`${OMIT}, ${FOLDED}`) || hidden(node, inheritedVisibility))
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  };
}
// Both extraction and highlighting walk the same visible, single-author text.
export const doubanTextFilter = textFilter();

function hasCollapsedBody(root, wrapper, readFolded = false) {
  if (root?.closest(readFolded ? EXCERPT : FOLDED)) return true;
  if (!wrapper) return false;
  const controls = wrapper.querySelectorAll(`.short-content, ${EXPAND_LINKS}, button, [role='button']`);
  return [...controls].some((el) => {
    if (el.closest(`${REPLIES}, ${QUOTES}`) || (!readFolded && !doubanVisible(el))) return false;
    const text = el.textContent.trim();
    return el.matches(".short-content") || OPEN_FULL_TEXT.test(text) || (el.matches(EXPAND_LINKS) && text === "展开");
  });
}

export function doubanReviewText(root, { readFolded = false, fragment = false, onlyFolded = false } = {}) {
  const eligible = (el) => {
    if (root.contains(el.closest(OMIT))) return false;
    if (onlyFolded) return Boolean(el.closest(".full-content")) || !doubanVisible(el);
    return readFolded || doubanVisible(el);
  };
  let foundBody = false;
  // A fold can hide a populated .full-content next to the preview. Read that body in place.
  for (const selector of FULL_BODIES) {
    const bodies = [...root.querySelectorAll(selector)].filter(eligible);
    if (bodies.length > 1) return "";
    const [body] = bodies;
    if (!body) continue;
    foundBody = true;
    if (hasCollapsedBody(body, body, readFolded)) continue;
    // When the whole body is folded with CSS visibility, its children inherit that value.
    const visibility = readFolded ? body.ownerDocument.defaultView?.getComputedStyle(body).visibility : null;
    const filter = visibility === "hidden" || visibility === "collapse" ? textFilter(visibility) : doubanTextFilter;
    const bodyText = linesFromBlocks(body, filter).join("\n");
    if (bodyText) return bodyText;
  }
  // The native expand response can be the review paragraphs without the outer review wrapper.
  return fragment && !foundBody && !hasCollapsedBody(null, root) ? linesFromBlocks(root, doubanTextFilter).join("\n") : "";
}

export function doubanTarget(doc) {
  if (!isDoubanPage(doc.URL)) return null;
  const { hostname, pathname, origin } = new URL(doc.URL);
  const topic = hostname === "www.douban.com" && GROUP_TOPIC.test(pathname);
  const label = topic ? "豆瓣小组主帖正文" : REVIEW.test(pathname) && REVIEW_LABELS.get(hostname);
  if (!label) return { status: isDoubanWork(doc.URL) ? "feed" : "select" };

  // An actual signed-out view can establish that a group topic is readable without membership access.
  const guest = [...doc.querySelectorAll(SIGN_IN)].some(doubanVisible);
  if (topic && !guest) return { status: "group-access" };

  let root = null, foundHidden = false;
  for (const selector of topic ? TOPIC_BODIES : REVIEW_BODIES) {
    const candidates = [...doc.querySelectorAll(selector)].filter((el) => !el.closest(OMIT));
    const shown = candidates.filter(doubanVisible);
    if (shown.length > 1) return { status: "missing" };
    if (shown.length === 1) { [root] = shown; break; }
    foundHidden ||= candidates.length > 0;
  }
  const wrapper = root?.closest("#link-report, .topic-doc, .review-wrapper") ?? root
    ?? doc.querySelector(topic ? ".topic-doc" : "#link-report, .review-wrapper");
  const key = origin + pathname.replace(/\/?$/, "/"), url = guest ? key : null;
  if (hasCollapsedBody(root, wrapper) || (!root && foundHidden)) return { status: "expand", wrapper, url };
  if (!root) return { status: "missing" };

  return { root, label, key, url };
}
