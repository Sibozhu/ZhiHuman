// What a page says about one detected post: the page part of a record (src/post_record.js). One reader per
// platform. A reader looks only at what is already there: the card or page in the DOM, an object the page holds in
// memory, a response the extension fetched anyway to get the text. It never asks for anything, never throws into
// its caller, and leaves out whatever it cannot read. The model host adds the detection result (src/feed.js).
import { MAX, PLATFORMS, SCOPES, postKey, readCount, tidy, validRecord } from "./post_record.js";
import { cardMeta } from "./zhihu_cards.js";

const OURS = ".zhai-badge, .zhai-answer-badge-row, .zhb-badge, .zh-douban-badge";
// The text of an element without our own badges, which sit inside titles.
function textOf(el) {
  if (!el) return "";
  let out = "";
  (function walk(node) {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) out += c.nodeValue;
      else if (c.nodeType === 1 && !c.matches(OURS) && c.tagName !== "SCRIPT" && c.tagName !== "STYLE") walk(c);
    }
  })(el);
  return out;
}
const exact = (v) => (Number.isSafeInteger(v) && v >= 0 ? { value: v, approx: false } : null);
const first = (...found) => found.find(Boolean) ?? null;
// Seconds since 1970 from a number (seconds, or milliseconds) or an ISO date with a time in it.
function seconds(v) {
  if (Number.isSafeInteger(v) && v > 0) return v > 1e11 ? Math.floor(v / 1000) : v;
  if (typeof v !== "string" || !/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

// The contract decides field by field: what validRecord would refuse is left out, so one unreadable field never
// costs the record. `raw.n` holds { value, approx } per count, `raw.x` plain values. null when the post itself
// (platform, type, id) is not one the vocabulary has.
function assemble(raw) {
  const site = PLATFORMS[raw.p];
  const probe = { p: raw.p, t: raw.t, id: raw.id, s: 0, c: 1, scope: "full", where: "list", fp: "0".repeat(24), day: Math.floor(Date.now() / 86400000) };
  if (!site || !validRecord(probe)) return null;
  const ok = (extra) => validRecord({ ...probe, ...extra });
  const out = { p: raw.p, t: raw.t, id: raw.id };
  const title = tidy(raw.title, MAX.title);
  if (title && ok({ title })) out.title = title;
  const author = {}, name = tidy(raw.author?.name, MAX.name);
  if (typeof raw.author?.id === "string" && ok({ author: { id: raw.author.id } })) author.id = raw.author.id;
  if (name && ok({ author: { name } })) author.name = name;
  if (Object.keys(author).length) out.author = author;
  if (raw.at != null && ok({ at: raw.at })) out.at = raw.at;
  const n = {}, approx = [];
  for (const key of Object.keys(site.counts)) {
    const c = raw.n?.[key];
    if (!c || !ok({ n: { [key]: c.value } })) continue;
    n[key] = c.value;
    if (c.approx) approx.push(key);
  }
  if (Object.keys(n).length) out.n = n;
  if (approx.length) out.approx = approx;
  const x = {};
  for (const [key, def] of Object.entries(site.extra)) {
    let v = raw.x?.[key];
    // Only the shared counts can be marked as rounded. A rounded platform count is left out rather than kept as exact.
    if (def.kind === "count") v = v && !v.approx ? v.value : undefined;
    if (def.kind === "text") v = tidy(v, def.max) || undefined;
    if (v !== undefined && v !== null && ok({ x: { [key]: v } })) x[key] = v;
  }
  if (Object.keys(x).length) out.x = x;
  if (raw.total != null && ok({ total: raw.total })) out.total = raw.total;
  out.scope = SCOPES.includes(raw.scope) ? raw.scope : "full";
  out.where = raw.where === "page" ? "page" : "list";
  return out;
}

// A page part that came from somewhere else (another tab, through the model host) is put through the same check.
export function cleanPart(part) {
  try {
    if (!part || typeof part !== "object") return null;
    const marked = Array.isArray(part.approx) ? part.approx : [];
    const counts = (o) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).map(([k, v]) => [k, exact(v) && { value: v, approx: marked.includes(k) }]));
    const site = PLATFORMS[part.p], x = {};
    for (const [k, v] of Object.entries(part.x && typeof part.x === "object" ? part.x : {})) x[k] = site?.extra[k]?.kind === "count" ? exact(v) : v;
    return assemble({ ...part, n: counts(part.n), x });
  } catch { return null; }
}

// Two readings of the same post: every field of `main` that was read, the others from `other`. A count that one
// of them read exactly is kept rather than the other's rounded one.
export function mergeParts(main, other) {
  if (!main || !other || postKey(main) !== postKey(other)) return main ?? other ?? null;
  const out = { ...other, ...main };
  for (const key of ["author", "n", "x"]) if (main[key] || other[key]) out[key] = { ...other[key], ...main[key] };
  const rounded = (part, k) => part.approx?.includes(k) === true, has = (part, k) => !!part.n && Object.hasOwn(part.n, k);
  const approx = [];
  for (const k of Object.keys(out.n ?? {})) {
    const from = has(main, k) && !(rounded(main, k) && has(other, k) && !rounded(other, k)) ? main : other;
    out.n[k] = from.n[k];
    if (rounded(from, k)) approx.push(k);
  }
  if (approx.length) out.approx = approx; else delete out.approx;
  return out;
}

// ---- 知乎: answers and column articles ----
// `card` is the card element (a list card, or the post's own page). `facts` is what the page's own data held about
// this answer or article (src/zhihu_main.js): exact numbers, preferred over the rounded text on the buttons.
// Microdata counts only when it belongs to the card itself, not to the author or question block nested in it.
export function zhihuPost(card, { type, id, where = "list", scope = "full", total = null, truncated = false, facts = null } = {}) {
  try {
    const f = facts && typeof facts === "object" && (facts.id == null || String(facts.id) === String(id)) ? facts : {};
    const num = (v) => (typeof v === "number" ? exact(v) : null), str = (v) => (typeof v === "string" && v ? v : null);
    const own = (name) => [...card.querySelectorAll(`meta[itemprop="${name}"]`)].find((m) => {
      const scope = m.parentElement?.closest("[itemscope]");
      return !scope || scope === card || !card.contains(scope);
    })?.content;
    const authorBox = card.querySelector('[itemprop="author"]'), questionBox = card.querySelector('[itemprop="zhihu:question"]');
    const within = (box, name) => box?.querySelector(`meta[itemprop="${name}"]`)?.content;
    let zop = null;
    try { zop = JSON.parse(card.getAttribute("data-zop") ?? "null"); } catch { /* not there */ }
    // The buttons under the post. On an article's own page they sit beside the article, not inside it.
    const area = where === "page" && type === "article" ? card.closest(".Post-content") ?? card : card;
    // Some buttons show only the number and keep the word in aria-label (收藏 370, 喜欢 6); others repeat the number
    // in both (aria-label "赞同 88", text "赞同 88"). Each button offers the readings that can carry one word and one
    // number: the aria-label when it has a number, the text alone, and the aria-label followed by the text. The first
    // reading that names the count is the one read, so an unrelated aria-label never hides the text.
    const labelOf = (b) => {
      const aria = tidy(b.getAttribute("aria-label") ?? "", 40), text = tidy(textOf(b), 40);
      return [/\d/.test(aria) ? aria : "", text, tidy(`${aria} ${text}`, 40)].filter(Boolean);
    };
    const labels = [...area.querySelectorAll(".ContentItem-actions button, .ContentItem-actions a, .Post-SideActions button, button.VoteButton")]
      .filter((b) => { const item = b.closest(".ContentItem, .CommentItemV2, .Comments-container"); return !item || item === card || item.contains(card); })
      .map(labelOf);
    const button = (pattern) => { for (const readings of labels) { const label = readings.find((text) => pattern.test(text)); if (label) return readCount(label); } return null; };
    const doc = card.ownerDocument, path = doc.location?.pathname ?? "";
    const title = str(f.title) ?? within(questionBox, "name") ?? (textOf(card.querySelector(".ContentItem-title, .Post-Title")).trim()
      || zop?.title || (type === "answer" ? textOf(doc.querySelector(".QuestionHeader-title")) : ""));
    const question = type !== "answer" ? null : first(str(f.question),
      ...[within(questionBox, "url"), own("url"), card.querySelector(".ContentItem-title a")?.getAttribute("href"), path].map((u) => /\/question\/(\d+)/.exec(u ?? "")?.[1]));
    return assemble({
      p: "zhihu", t: type, id: String(id ?? ""), where, scope, total, title,
      author: { id: str(f.author) ?? cardMeta(card).author,
        name: str(f.name) ?? within(authorBox, "name") ?? zop?.authorName ?? textOf(card.querySelector(".AuthorInfo-name, .AuthorInfo .UserLink-link")) },
      at: seconds(f.created) ?? seconds(own("dateCreated")) ?? seconds(own("datePublished")),
      n: { like: first(num(f.like), readCount(own("upvoteCount")), button(/^(?:已|取消)?赞同/)),
        comment: first(num(f.comment), readCount(own("commentCount")), button(/条评论$/)),
        save: first(num(f.save), button(/^(?:已|取消)?收藏/)) },
      x: { heart: first(num(f.heart), button(/^(?:已|取消)?喜欢/)), question, ...(truncated ? { truncated: true } : {}),
        edited: seconds(f.updated) ?? seconds(own("dateModified")),
        followers: first(num(f.followers), readCount(within(authorBox, "zhihu:followerCount"))) },
    });
  } catch { return null; }
}

// ---- B 站: videos ----
// `view` is the `data` of the video-details response the extension fetched to find the subtitles (src/bilibili.js),
// and `subtitle` says which track was scored. A tab that did not read the video itself has neither, and does not
// know how much of the subtitles was scored: its script sends nothing (src/bilibili_feed.js), and nothing is read
// from the page's markup.
export function biliPost(bvid, { view = null, subtitle = null, where = "list", scope = "full", total = null } = {}) {
  try {
    const v = view && typeof view === "object" ? view : {}, stat = v.stat && typeof v.stat === "object" ? v.stat : {}, owner = v.owner && typeof v.owner === "object" ? v.owner : {};
    const num = (value) => (typeof value === "number" ? exact(value) : null);
    return assemble({
      p: "bili", t: "video", id: String(bvid ?? ""), where, scope, total, title: v.title,
      author: { id: Number.isSafeInteger(owner.mid) ? String(owner.mid) : null, name: owner.name },
      at: seconds(v.pubdate),
      n: { like: num(stat.like), comment: num(stat.reply), save: num(stat.favorite), share: num(stat.share), view: num(stat.view) },
      x: { danmaku: num(stat.danmaku), coin: num(stat.coin), duration: typeof v.duration === "number" ? v.duration : null, zone: v.tname, subtitle },
    });
  } catch { return null; }
}

// ---- 豆瓣: long reviews ----
// The review a link names: only /review/<id>/ on the four hosts the vocabulary has.
export function doubanReview(url) {
  try {
    const u = new URL(url);
    const t = /^(movie|book|music|www)\.douban\.com$/.exec(u.hostname)?.[1], id = /^\/review\/(\d{1,24})\/?$/.exec(u.pathname)?.[1];
    return t && id ? { t, id } : null;
  } catch { return null; }
}
export const doubanKey = (url) => { const r = doubanReview(url); return r ? `douban:${r.t}:${r.id}` : null; };
// `root` is a card in a list, the document of the review's own page, or the parsed HTML of that page when the
// extension fetched it for the text. `listUrl` is the address of the page a list card is on (a work's page names
// the work).
export function doubanPost(root, { url, where = "list", scope = "full", total = null, listUrl = null } = {}) {
  try {
    const review = doubanReview(url);
    if (!review || !root) return null;
    const { id } = review, page = where === "page";
    const head = root.querySelector("header.main-hd, .main-hd");
    const heading = root.querySelector('[property="v:summary"]') ?? (page ? root.querySelector("#content h1, .article h1, h1")
      : [...root.querySelectorAll("h2 a, h3 a")].find((a) => /\/review\/\d+/.test(a.getAttribute("href") ?? "")) ?? root.querySelector("h2, h3"));
    const people = [...(head ?? root).querySelectorAll('a[href*="/people/"]')].filter((a) => !a.closest("#comments, .comment-item, .review-content, .short-content"));
    const who = people.find((a) => textOf(a).trim()) ?? people[0];
    // Douban writes times as China Standard Time, with no zone.
    const when = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(textOf((head ?? root).querySelector(".main-meta, [property='v:dtreviewed']")));
    const label = (...selectors) => { for (const s of selectors) { const el = root.querySelector(s); const c = el && readCount(tidy(textOf(el), 40)); if (c) return c; } return null; };
    const stars = /(?:^|\s)allstar([1-5])0(?:\s|$)/.exec((head ?? root).querySelector('[class*="allstar"]')?.className ?? "")?.[1];
    const work = (u) => /\/subject\/(\d{1,24})(?:\/|$)/.exec(u ?? "")?.[1];
    const subject = [...((page ? head : root)?.querySelectorAll('a[href*="/subject/"]') ?? [])].map((a) => work(a.getAttribute("href"))).find(Boolean) ?? work(listUrl ? new URL(listUrl).pathname : null);
    return assemble({
      p: "douban", t: review.t, id, where, scope, total, title: textOf(heading),
      author: { id: /\/people\/([^/?#]+)/.exec(who?.getAttribute("href") ?? "")?.[1] ?? null, name: textOf(who) },
      at: when ? Math.floor(Date.UTC(+when[1], when[2] - 1, +when[3], when[4] - 8, +when[5], +(when[6] ?? 0)) / 1000) : null,
      n: { like: label(`[id="r-useful_count-${id}"]`, "button.useful_count", ".action .action-btn.up", ".vote-up .vote-count", ".up-count"),
        comment: label(".action a.reply", "a.reply") },
      x: { useless: label(`[id="r-useless_count-${id}"]`, "button.useless_count", ".action .action-btn.down"),
        stars: stars ? Number(stars) : null, subject: subject ?? null },
    });
  } catch { return null; }
}

// ---- what a content script sends ----
// One "post" message per complete result that was computed now, and a "post-act" when the reader later expands or
// clicks a post that was sent. Only what was scored since the reader agreed is remembered; a card drawn again is
// not a reading. `send` posts to the model host, which decides whether anything is kept.
export function postLog(send) {
  const sent = new Set(), early = new Map();
  let active = false;
  const say = (m) => { try { send(m); } catch { /* the host is gone */ } };
  return {
    set(on) { active = !!on; if (!active) { sent.clear(); early.clear(); } },
    get active() { return active; },
    // `read()` returns the page part (or null); `act` is what could be seen when the post was scored.
    result(key, read, act = null) {
      if (!active) return;
      let page = null;
      try { page = read(); } catch { /* a card that left the page */ }
      if (!page) return;
      const id = postKey(page), did = early.get(id) ?? act;
      early.delete(id);
      sent.add(id);
      if (sent.size > 200) sent.delete(sent.values().next().value);
      say({ type: "post", key, page: did ? { ...page, act: did } : page });
    },
    // `id` is the post's key (postKey). The post may be opened while its first result is on its way.
    event(id, act) {
      if (!active || !id) return;
      if (sent.has(id)) say({ type: "post-act", post: id, act });
      else { early.set(id, act); if (early.size > 100) early.delete(early.keys().next().value); }
    },
  };
}
