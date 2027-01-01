// What may be said about one detected post, and how. The extension, the collector and the console all read this
// file: the extension builds records from it, the collector's hourly fold files them by it, and the console draws
// its columns from it. Adding a platform, or a number a platform shows, is an entry here and a reader for it.
//
// Plain data and plain functions only (no imports, no DOM, nothing newer than ES2019): the collector runs it too.
//
// What is fixed once a release is out is the shape of a record below, because older versions keep sending it.
// How records are summed up afterwards is not, and can be redone from the stored batches.

// Counts every platform has some word for. A platform lists the ones it shows, under its own name for them.
export const CORE = ["like", "comment", "save", "share", "view"];

// kind: "count" (a whole number shown on the page), "id", "text", "flag", "time" (seconds since 1970),
//       "int" (min..max) or "enum".
export const PLATFORMS = {
  zhihu: {
    name: "知乎",
    types: {
      answer: { name: "回答", url: "https://www.zhihu.com/answer/{id}" },
      article: { name: "专栏文章", url: "https://zhuanlan.zhihu.com/p/{id}" },
    },
    id: "^\\d{1,24}$",
    author: { id: "^[A-Za-z0-9_.-]{1,64}$", url: "https://www.zhihu.com/people/{id}" },
    counts: { like: "赞同", comment: "评论", save: "收藏" },
    extra: {
      heart: { name: "喜欢", kind: "count" },
      question: { name: "所属问题", kind: "id", pattern: "^\\d{1,24}$", url: "https://www.zhihu.com/question/{id}" },
      truncated: { name: "试读截断", kind: "flag" },
      edited: { name: "编辑时间", kind: "time" },
      followers: { name: "作者关注者", kind: "count" },
    },
  },
  bili: {
    name: "B 站",
    types: { video: { name: "视频", url: "https://www.bilibili.com/video/{id}" } },
    id: "^BV[A-Za-z0-9]{10}$",
    author: { id: "^\\d{1,20}$", url: "https://space.bilibili.com/{id}" },
    counts: { like: "点赞", comment: "评论", save: "收藏", share: "分享", view: "播放" },
    extra: {
      danmaku: { name: "弹幕", kind: "count" },
      coin: { name: "投币", kind: "count" },
      duration: { name: "时长（秒）", kind: "int", min: 0, max: 864000 },
      zone: { name: "分区", kind: "text", max: 20 },
      // Whose words were scored: the uploader's own subtitles, the site's speech recognition, or its translation.
      subtitle: { name: "字幕来源", kind: "enum", values: { uploaded: "UP 主上传", asr: "语音识别", mt: "机器翻译" } },
    },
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
    author: { id: "^[A-Za-z0-9_.-]{1,64}$", url: "https://www.douban.com/people/{id}/" },
    counts: { like: "有用", comment: "回应" },
    extra: {
      useless: { name: "没用", kind: "count" },
      stars: { name: "评分（星）", kind: "int", min: 1, max: 5 },
      subject: { name: "所属作品", kind: "id", pattern: "^\\d{1,24}$" },
    },
  },
};

// How much of the post the score is about: all of it, its first part (long posts), or only the folded excerpt.
export const SCOPES = ["full", "head", "excerpt"];
// The page the reader was on when the post was scored: a list (a feed, a search, a work's page of reviews) or the
// post's own page. It does not say where each number was read: a list card whose own page was fetched for its
// text is still "list", and then carries numbers that only that page shows.
export const WHERE = ["list", "page"];
// What the reader did with the post, where the page lets that be seen. "folded": it was shown folded and was scored
// that way; "expanded": the reader opened it in place; "clicked": the reader followed it from a list to its own
// page. Absent when nothing of the kind was observed (a post already open, or read on its own page).
export const ACTS = ["folded", "expanded", "clicked"];
export const MAX = { title: 120, name: 40, count: 1e12, chars: 200000, posts: 500, builds: 8 };
const KEYS = ["p", "t", "id", "title", "author", "at", "n", "approx", "x", "s", "c", "total", "sents", "scope", "where", "act", "fp", "day", "bj", "b"];
const NEEDED = ["p", "t", "id", "s", "c", "scope", "where", "fp", "day"];

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const whole = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const count = (v) => whole(v, 0, MAX.count);
// A time a post can have: after 2000, and not in the future by more than the two days clocks and zones disagree.
const time = (v, now) => whole(v, 946684800, Math.floor(now / 1000) + 172800);
const text = (v, max) => typeof v === "string" && v.length >= 1 && [...v].length <= max && v === tidy(v, max);

// A title or a name as it is kept: one line, no control characters, cut to length by characters, not code units.
export function tidy(raw, max) {
  if (typeof raw !== "string") return "";
  const one = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  return [...one].slice(0, max).join("").trim();
}

// A count as the page writes it: "1,234", "赞同 1.2 万", "12.3万", "10万+", "3回应", "有用 12".
// Returns { value, approx } or null when there is no number to read. A rounded display gives an approximate value.
export function readCount(label) {
  if (typeof label === "number") return count(label) ? { value: label, approx: false } : null;
  if (typeof label !== "string") return null;
  const m = /^[^\d.]*?(\d+(?:\.\d+)?)(万|亿|[wWkK])?(\+)?[^\d]*$/.exec(label.replace(/[,，\s]/g, ""));
  if (!m) return null;
  const unit = { "万": 1e4, w: 1e4, W: 1e4, "亿": 1e8, k: 1e3, K: 1e3 }[m[2]] || 1;
  const value = Math.round(Number(m[1]) * unit);
  if (!count(value) || (unit === 1 && m[1].includes("."))) return null;
  return { value, approx: unit !== 1 || !!m[3] };
}

function field(def, v, now) {
  if (def.kind === "count") return count(v);
  if (def.kind === "flag") return v === true || v === false;
  if (def.kind === "time") return time(v, now);
  if (def.kind === "int") return whole(v, def.min, def.max);
  if (def.kind === "id") return typeof v === "string" && new RegExp(def.pattern).test(v);
  if (def.kind === "text") return text(v, def.max);
  if (def.kind === "enum") return typeof v === "string" && own(def.values, v);
  return false;
}

// A record this version knows how to read, exactly: the extension sends nothing else, and the fold files nothing
// else. `builds` is how many builds the batch names (see validBatchPosts).
export function validRecord(r, now = Date.now(), builds = 1) {
  if (!plain(r) || !Object.keys(r).every((k) => KEYS.includes(k)) || !NEEDED.every((k) => own(r, k))) return false;
  const site = typeof r.p === "string" && own(PLATFORMS, r.p) ? PLATFORMS[r.p] : null;
  if (!site || typeof r.t !== "string" || !own(site.types, r.t) || typeof r.id !== "string" || !new RegExp(site.id).test(r.id)) return false;
  if (!whole(r.s, 0, 100) || !whole(r.c, 1, MAX.chars) || !SCOPES.includes(r.scope) || !WHERE.includes(r.where)) return false;
  if (own(r,"bj") && r.bj !== 1) return false;
  if (typeof r.fp !== "string" || !/^[0-9a-f]{24}$/.test(r.fp) || !whole(r.day, 10957, Math.floor(now / 86400000) + 2)) return false;
  if (own(r, "b") && !whole(r.b, 0, builds - 1)) return false;
  if (own(r, "act") && !ACTS.includes(r.act)) return false;
  if (own(r, "total") && (!whole(r.total, 1, 1e8) || r.total < r.c)) return false;
  if (own(r, "sents") && !whole(r.sents, 1, MAX.chars)) return false;
  if (own(r, "title") && !text(r.title, MAX.title)) return false;
  if (own(r, "at") && !time(r.at, now)) return false;
  if (own(r, "author")) {
    const a = r.author, keys = plain(a) ? Object.keys(a) : [];
    if (!keys.length || !keys.every((k) => k === "id" || k === "name")) return false;
    if (own(a, "id") && (typeof a.id !== "string" || !new RegExp(site.author.id).test(a.id))) return false;
    if (own(a, "name") && !text(a.name, MAX.name)) return false;
  }
  if (own(r, "n")) {
    const keys = plain(r.n) ? Object.keys(r.n) : [];
    if (!keys.length || !keys.every((k) => own(site.counts, k) && count(r.n[k]))) return false;
  }
  // Which of the counts above were read from a rounded display ("1.2 万").
  if (own(r, "approx")) {
    const a = r.approx;
    if (!Array.isArray(a) || !a.length || !own(r, "n") || new Set(a).size !== a.length || !a.every((k) => typeof k === "string" && own(r.n, k))) return false;
  }
  if (own(r, "x")) {
    const keys = plain(r.x) ? Object.keys(r.x) : [];
    if (!keys.length || !keys.every((k) => own(site.extra, k) && field(site.extra[k], r.x[k], now))) return false;
  }
  return true;
}

// What a batch says about the builds that made its scores: version of the extension, name of the model, and the
// three thresholds the percentage depends on. A record points at one with `b` (the first when it has none).
export function validBuilds(list) {
  return Array.isArray(list) && list.length >= 1 && list.length <= MAX.builds && list.every((b) =>
    plain(b) && Object.keys(b).sort().join() === "model,th,v" && typeof b.v === "string" && /^\d{1,4}(\.\d{1,5}){1,3}$/.test(b.v) &&
    typeof b.model === "string" && /^[A-Za-z0-9_.:\/-]{1,80}$/.test(b.model) &&
    Array.isArray(b.th) && b.th.length === 3 && b.th.every((v) => typeof v === "number" && v >= 0 && v <= 1));
}

// The collector's check. It is deliberately about shape and size only, not about which platforms and fields
// exist: a version of the extension that knows a newer platform must not have its batches refused, and what the
// fold does not understand yet stays in the stored batch until it does.
//
// Shape and size are real bounds, though, because whatever passes is stored as it was sent. Free text has two
// places, a title and an author's name, each one tidy line; everything else is a number, a flag or a short token.
// Everything validRecord accepts passes (test/post-record.mjs holds the two against each other), with room to
// grow: twice the title and name the vocabulary allows today, and four keys this version has never heard of.
export const ACCEPT = { title: 240, name: 80, text: 64, token: 32, unknown: 4, bytes: 2000, before: 9, after: 2 };
const WORD = /^[a-z][a-z0-9_]{0,15}$/, IDENT = /^[A-Za-z0-9_.:-]{1,64}$/;
const SHORT = /^[a-z][a-z0-9_-]{0,15}$/, TOKEN = /^[A-Za-z0-9_.:-]{1,32}$/;
const number = (v) => typeof v === "number" && isFinite(v);
const flag = (v) => v === true || v === false;
const short = (v) => typeof v === "string" && SHORT.test(v);
// What a key this version does not know may hold.
const loose = (v) => number(v) || flag(v) || (typeof v === "string" && TOKEN.test(v));
// How many bytes a string takes when stored (UTF-8). Half a surrogate pair counts as the three bytes of U+FFFD.
function bytes(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00 && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) < 0xe000) { n += 4; i++; }
    else n += 3;
  }
  return n;
}
// A map of up to sixteen named values, each of which `ok` accepts.
function named(o, ok) {
  const keys = plain(o) ? Object.keys(o) : [];
  return keys.length >= 1 && keys.length <= 16 && keys.every((k) => WORD.test(k) && ok(o[k]));
}
export function acceptablePost(r, builds = 1) {
  if (!plain(r)) return false;
  const keys = Object.keys(r);
  if (!keys.every((k) => WORD.test(k)) || !NEEDED.every((k) => own(r, k))) return false;
  if (keys.filter((k) => !KEYS.includes(k)).length > ACCEPT.unknown) return false;
  if (typeof r.p !== "string" || !WORD.test(r.p) || typeof r.t !== "string" || !WORD.test(r.t) || typeof r.id !== "string" || !IDENT.test(r.id)) return false;
  if (own(r,"bj") && r.bj !== 1) return false;
  if (!whole(r.s, 0, 100) || !whole(r.c, 1, MAX.chars) || typeof r.fp !== "string" || !/^[0-9a-f]{24}$/.test(r.fp) || !whole(r.day, 10957, 99999)) return false;
  if (!short(r.scope) || !short(r.where) || (own(r, "act") && !short(r.act))) return false;
  if (own(r, "b") && !whole(r.b, 0, builds - 1)) return false;
  for (const k of ["at", "total", "sents"]) if (own(r, k) && !whole(r[k], 0, 1e15)) return false;
  if (own(r, "title") && !text(r.title, ACCEPT.title)) return false;
  if (own(r, "author")) {
    const a = r.author, names = plain(a) ? Object.keys(a) : [];
    if (names.length < 1 || names.length > 4 || !names.every((k) => WORD.test(k))) return false;
    if (!names.every((k) => (k === "id" ? typeof a.id === "string" && IDENT.test(a.id) : k === "name" ? text(a.name, ACCEPT.name) : loose(a[k])))) return false;
  }
  if (own(r, "n") && !named(r.n, (v) => whole(v, 0, Number.MAX_SAFE_INTEGER))) return false;
  if (own(r, "approx") && !(Array.isArray(r.approx) && r.approx.length >= 1 && r.approx.length <= 16 && r.approx.every((s) => typeof s === "string" && WORD.test(s)))) return false;
  if (own(r, "x") && !named(r.x, (v) => number(v) || flag(v) || text(v, ACCEPT.text))) return false;
  if (!keys.every((k) => KEYS.includes(k) || loose(r[k]))) return false;
  return bytes(JSON.stringify(r)) <= ACCEPT.bytes;
}
// A batch is refused for its shape only. The day a record is about is not part of that: see inWindow.
export function acceptablePosts(posts, builds, detections) {
  if (!validBuilds(builds) || !Array.isArray(posts) || posts.length < 1 || posts.length > Math.min(MAX.posts, detections)) return false;
  const seen = new Set();
  return posts.every((r) => acceptablePost(r, builds.length) && !seen.has(observationKey(r)) && !!seen.add(observationKey(r)));
}
// Whether a record is about a day that is still kept when it arrives at `now` (milliseconds): from ACCEPT.before
// days before that day (UTC) to the ACCEPT.after days clocks and zones disagree by after it. A record can honestly
// be older: its day is the day the post was scored, and a computer can be closed for any number of days before its
// batch leaves, or a batch can wait for a week of retries. So a record outside the window costs nothing but itself:
// the extension leaves it out of the batch it makes, and the collector drops what still arrives one by one and
// stores the rest of the batch.
export function inWindow(r, now) {
  if (r?.bj===1) {
    const today = Math.floor((now + 28800000) / 86400000);
    return plain(r) && Number.isSafeInteger(r.day) && r.day>=today-120 && r.day<=today;
  }
  const today = Math.floor(now / 86400000);
  return plain(r) && Number.isSafeInteger(r.day) && r.day >= today - ACCEPT.before && r.day <= today + ACCEPT.after;
}

export const postKey = (r) => r.p + ":" + r.t + ":" + r.id;
export const authorKey = (r) => (r.author && r.author.id ? r.p + ":" + r.author.id : null);
// Where the post and its author can be looked at. null for anything the vocabulary cannot place.
export function links(r) {
  const site = own(PLATFORMS, r.p) ? PLATFORMS[r.p] : null, type = site && own(site.types, r.t) ? site.types[r.t] : null;
  const fill = (url, id) => url.replace("{id}", encodeURIComponent(id));
  return {
    post: type && new RegExp(site.id).test(r.id) ? fill(type.url, r.id) : null,
    author: site && r.author && typeof r.author.id === "string" && new RegExp(site.author.id).test(r.author.id) ? fill(site.author.url, r.author.id) : null,
  };
}

// The fingerprint of the words that were scored: enough to tell that a post was edited, or that the same words
// stand in two places, and nothing that the words can be recovered from. `hex` is the SHA-256 of the scored text
// with all white space removed, as 64 hexadecimal digits; twelve bytes of it are kept.
export const fingerprint = (hex) => hex.slice(0, 24);
export const forFingerprint = (scored) => scored.replace(/\s+/g, "");

// A post is still one catalog item. A separate delivery key preserves
// observations on either side of midnight within a single batch.
export const observationKey = r => r.bj===1 ? postKey(r)+"@"+r.day : postKey(r);
