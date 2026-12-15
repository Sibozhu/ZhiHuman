// The record of one detected post: what the vocabulary allows, what the extension may send, and what the collector
// lets through without knowing the vocabulary.
import assert from "node:assert/strict";
import { PLATFORMS, CORE, MAX, ACCEPT, SCOPES, WHERE, ACTS, readCount, tidy, validRecord, validBuilds, acceptablePost, acceptablePosts, inWindow, postKey, authorKey, links, fingerprint, forFingerprint } from "../src/post_record.js";

const now = Date.UTC(2026, 11, 15, 12), day = Math.floor(now / 86400000);
const fp = "0123456789abcdef01234567";
const base = { p: "zhihu", t: "answer", id: "123456789", s: 37, c: 1800, scope: "full", where: "list", fp, day };

// 1. The vocabulary is plain data (the collector receives it as JSON) and every platform maps onto the shared counts.
assert.deepEqual(JSON.parse(JSON.stringify(PLATFORMS)), PLATFORMS);
for (const [key, site] of Object.entries(PLATFORMS)) {
  assert.match(key, /^[a-z][a-z0-9_]{0,15}$/);
  assert.ok(Object.keys(site.counts).every((k) => CORE.includes(k)), key);
  assert.ok(Object.keys(site.types).length >= 1 && Object.values(site.types).every((t) => t.name && t.url.includes("{id}")), key);
  assert.ok(Object.keys(site.extra).every((k) => !CORE.includes(k) && /^[a-z][a-z0-9_]{0,15}$/.test(k)), key);
  new RegExp(site.id); new RegExp(site.author.id);
}

// 2. Counts as pages write them.
const counts = [["1,234", 1234, false], ["赞同 1.2 万", 12000, true], ["12.3万", 123000, true], ["10万+", 100000, true], ["3回应", 3, false],
  ["有用 12", 12, false], ["  0 ", 0, false], ["1.5亿", 150000000, true], ["2.5k", 2500, true], ["999+", 999, true], [42, 42, false], ["12 条评论", 12, false]];
for (const [label, value, approx] of counts) assert.deepEqual(readCount(label), { value, approx }, String(label));
for (const none of ["赞同", "", "—", "1.5", "12/34", null, undefined, -1, 1.5, "1e99亿"]) assert.equal(readCount(none), null, String(none));

// 3. Titles and names are kept as one tidy line of bounded length.
assert.equal(tidy("  第一行\n第二行\u200b\t尾 ", 120), "第一行 第二行 尾");
assert.equal([...tidy("𠮷".repeat(200), MAX.title)].length, MAX.title);
assert.equal(tidy(null, 10), "");

// 4. Records the extension may send.
const full = {
  ...base, title: "为什么天空是蓝色的？", author: { id: "some-one_1", name: "某人" }, at: 1700000000, total: 5200, sents: 41,
  n: { like: 12000, comment: 30, save: 7 }, approx: ["like"], x: { heart: 3, question: "987654", truncated: false, edited: 1700003600, followers: 120 }, b: 0,
};
const video = { p: "bili", t: "video", id: "BV1xx411c7mD", s: 5, c: 900, scope: "head", where: "page", fp, day,
  author: { id: "12345" }, n: { like: 1, comment: 2, save: 3, share: 4, view: 5 }, x: { danmaku: 9, coin: 1, duration: 600, zone: "科技", subtitle: "asr" } };
const review = { p: "douban", t: "movie", id: "1234567", s: 80, c: 3000, scope: "excerpt", where: "list", fp, day, n: { like: 3, comment: 1 }, x: { useless: 0, stars: 4, subject: "1292052" } };
for (const ok of [base, full, video, review]) assert.equal(validRecord(ok, now), true, JSON.stringify(ok));
const bad = [
  { ...base, p: "weibo" }, { ...base, t: "video" }, { ...base, id: "abc" }, { ...base, s: 101 }, { ...base, c: 0 }, { ...base, scope: "all" },
  { ...base, where: "feed" }, { ...base, fp: "xyz" }, { ...base, day: day + 3 }, { ...base, url: "https://example.com" }, { ...base, b: 1 },
  { ...base, title: " 前后有空格 " }, { ...base, title: "两\n行" }, { ...base, title: "字".repeat(121) }, { ...base, title: "" },
  { ...base, author: {} }, { ...base, author: { id: "有中文" } }, { ...base, author: { name: "某人", fans: 3 } }, { ...base, at: now },
  { ...base, n: {} }, { ...base, n: { view: 3 } }, { ...base, n: { like: -1 } }, { ...base, n: { like: 1.5 } }, { ...base, approx: ["like"] },
  { ...base, n: { like: 1 }, approx: ["comment"] }, { ...base, n: { like: 1 }, approx: ["like", "like"] },
  { ...base, x: { coin: 3 } }, { ...base, x: { question: "abc" } }, { ...base, x: { truncated: 1 } }, { ...base, total: 100 },
  { ...video, x: { subtitle: "human" } }, { ...video, x: { duration: -1 } }, { ...video, x: { zone: "区".repeat(21) } }, { ...review, x: { stars: 6 } },
  (() => { const r = { ...base }; delete r.fp; return r; })(), null, [], "x",
];
for (const r of bad) assert.equal(validRecord(r, now), false, JSON.stringify(r));
assert.equal(validRecord({ ...base, b: 1 }, now, 2), true);
for (const act of ["folded", "expanded", "clicked"]) assert.equal(validRecord({ ...base, act }, now), true, act);
for (const act of ["detail", "unknown", "", 1, null]) assert.equal(validRecord({ ...base, act }, now), false, String(act));
assert.equal(acceptablePost({ ...base, act: "clicked" }), true);

// 5. Builds.
const builds = [{ v: "0.23.0", model: "laya-multilingual-v3", th: [0.5, 0.42, 0.9] }];
assert.equal(validBuilds(builds), true);
for (const b of [[], [{ v: "0.23.0", model: "m" }], [{ ...builds[0], th: [0.5, 2, 0.1] }], [{ ...builds[0], v: "next" }], [{ ...builds[0], extra: 1 }], Array(9).fill(builds[0])])
  assert.equal(validBuilds(b), false, JSON.stringify(b));

// 6. The collector accepts by shape. A platform or field it has never heard of gets through; junk does not.
for (const ok of [base, full, video, review]) assert.equal(acceptablePost(ok), true);
const later = { p: "xiaohongshu", t: "note", id: "65a1b2c3d4e5f6a7b8c9d0e1", s: 12, c: 400, scope: "full", where: "page", fp, day,
  n: { like: 3, comment: 1, save: 9 }, x: { tags: 4, city: "上海" }, approx: ["like"], seen: true };
assert.equal(acceptablePost(later), true);
assert.equal(validRecord(later, now), false, "the extension itself never sends what its own vocabulary does not have");
for (const r of [{ ...base, s: 200 }, { ...base, id: "a b" }, { ...base, id: "x".repeat(65) }, { ...base, title: "字".repeat(241) }, { ...base, n: { like: { deep: 1 } } },
  { ...base, n: Object.fromEntries(Array.from({ length: 17 }, (_, i) => ["k" + i, 1])) }, { ...base, x: { "Bad-Key": 1 } }, { ...base, note: null },
  { ...base, approx: ["有中文"] }, { ...base, b: 1 }, { ...base, P: 1 }, Object.assign({ ...base }, Object.fromEntries(Array.from({ length: 20 }, (_, i) => ["k" + i, 1])))])
  assert.equal(acceptablePost(r), false, JSON.stringify(r));
assert.equal(acceptablePosts([base, video], builds, 5), true);
assert.equal(acceptablePosts([base, { ...base }], builds, 5), false, "one record for a post in a batch");
assert.equal(acceptablePosts([base, video], builds, 1), false, "never more posts than detections");
assert.equal(acceptablePosts([], builds, 5), false);
assert.equal(acceptablePosts([base], [], 5), false);
assert.equal(acceptablePosts(Array.from({ length: MAX.posts + 1 }, (_, i) => ({ ...base, id: String(i + 1) })), builds, 2000), false);

// 6a. The bounds of that shape, each at its edge: what is stored is stored as sent, so free text has exactly two
// places (a title, an author's name), each one tidy line, and nothing else is longer than a token.
const size = (r) => Buffer.byteLength(JSON.stringify(r));
const edges = [
  [{ title: "字".repeat(ACCEPT.title) }, { title: "字".repeat(ACCEPT.title + 1) }],
  [{ title: "一行" }, { title: "两\n行" }], [{ title: "a b" }, { title: " a b" }], [{ title: "a" }, { title: "a b" }], [{ title: "a" }, { title: 7 }],
  [{ author: { name: "名".repeat(ACCEPT.name) } }, { author: { name: "名".repeat(ACCEPT.name + 1) } }],
  [{ author: { name: "某人" } }, { author: { name: "某\t人" } }], [{ author: { id: "a".repeat(64) } }, { author: { id: "a".repeat(65) } }],
  [{ author: { id: "some-one_1" } }, { author: { id: "有 空格" } }], [{ author: { id: "12345" } }, { author: { id: 12345 } }],
  [{ author: { id: "a", name: "b", verified: true, level: 3 } }, { author: { id: "a", name: "b", verified: true, level: 3, more: 1 } }],
  [{ author: { id: "a", badge: "gold" } }, { author: { id: "a", bio: "一段 自我介绍" } }], [{ author: { id: "a" } }, { author: {} }],
  [{ scope: "a".repeat(16) }, { scope: "a".repeat(17) }], [{ scope: "new-scope_2" }, { scope: "Full" }], [{ scope: "full" }, { scope: "full text" }], [{ scope: "full" }, { scope: 1 }],
  [{ where: "side-bar" }, { where: "列表" }], [{ where: "list" }, { where: "a\nb" }], [{ act: "shared" }, { act: "did something" }],
  [{ n: { like: Number.MAX_SAFE_INTEGER } }, { n: { like: Number.MAX_SAFE_INTEGER + 1 } }], [{ n: { like: 0 } }, { n: { like: -1 } }], [{ n: { like: 1 } }, { n: { like: 1.5 } }],
  [{ n: { like: 1 } }, { n: { like: "1" } }], [{ n: { like: 1 } }, { n: { like: true } }], [{ n: { like: 1 } }, { n: {} }],
  [{ x: { zone: "区".repeat(ACCEPT.text) } }, { x: { zone: "区".repeat(ACCEPT.text + 1) } }], [{ x: { zone: "一 行" } }, { x: { zone: "两\n行" } }],
  [{ x: { rate: 4.5, low: -3, on: false } }, { x: { rate: [4.5] } }], [{ x: { rate: 1 } }, { x: { rate: null } }], [{ x: { rate: 1 } }, { x: { rate: { v: 1 } } }], [{ x: { rate: 1e300 } }, { x: { rate: Infinity } }],
  [{ k1: 1, k2: true, k3: "v1.2:b", k4: -0.5 }, { k1: 1, k2: true, k3: "v1.2:b", k4: -0.5, k5: 1 }],
  [{ note: "a".repeat(ACCEPT.token) }, { note: "a".repeat(ACCEPT.token + 1) }], [{ note: "ok" }, { note: "两个 词" }], [{ note: "ok" }, { note: "" }],
  [{ note: 1 }, { note: [1] }], [{ note: 1 }, { note: { a: 1 } }], [{ note: 1e16 }, { note: NaN }],
  [{ at: 0 }, { at: -1 }], [{ total: 1e15 }, { total: 1.5 }], [{ sents: 3 }, { sents: "3" }], [{ approx: ["like"] }, { approx: ["Like"] }],
  [{ day: 99999 }, { day: 100000 }],
];
for (const [ok, bad] of edges) {
  assert.equal(acceptablePost({ ...base, ...ok }), true, JSON.stringify(ok));
  assert.equal(acceptablePost({ ...base, ...bad }), false, JSON.stringify(bad));
}
// One record is at most 2,000 bytes as stored, whatever it is made of.
const wide = { ...base, at: 1700000000, total: 100000000, title: "😀".repeat(ACCEPT.title), author: { id: "a".repeat(64), name: "😀".repeat(ACCEPT.name) }, x: { a: "区".repeat(64), b: "区".repeat(64) } };
const fits = (extra) => ({ ...wide, x: { ...wide.x, c: "c".repeat(extra) } });
let room = 0;
while (room < 64 && size(fits(room + 1)) <= ACCEPT.bytes) room++;
assert.ok(room > 0 && room < 64 && size(fits(room)) <= ACCEPT.bytes && size(fits(room + 1)) > ACCEPT.bytes, "the record above can be padded to the byte");
assert.deepEqual([acceptablePost(fits(room)), acceptablePost(fits(room + 1))], [true, false]);
// The day a record names, against the day its batch arrives: a record outside the window is left out by itself,
// and never costs the batch it came in (a computer can be closed for weeks before its batch leaves).
const first = now - (now % 86400000), last = first + 86399999;
for (const [d, ok] of [[day, true], [day + ACCEPT.after, true], [day + ACCEPT.after + 1, false], [day - ACCEPT.before, true], [day - ACCEPT.before - 1, false],
  [day - 30, false], [10957, false]]) {
  for (const at of [first, now, last]) assert.equal(inWindow({ ...base, day: d }, at), ok, "day " + (d - day) + " at " + new Date(at).toISOString());
  assert.equal(acceptablePosts([{ ...base, day: d }, video], builds, 5, now), true, "day " + (d - day) + ": the batch is not refused for it");
}
// The edges move with the UTC day of arrival, to the millisecond.
assert.deepEqual([inWindow({ ...base, day: day - ACCEPT.before }, last + 1), inWindow({ ...base, day: day + ACCEPT.after + 1 }, last + 1)], [false, true]);
assert.deepEqual([inWindow({ ...base, day: day + ACCEPT.after }, first - 1), inWindow({ ...base, day: day - ACCEPT.before - 1 }, first - 1)], [false, true]);
for (const odd of [null, [], "x", { ...base, day: String(day) }, { ...base, day: day + 0.5 }, (() => { const r = { ...base }; delete r.day; return r; })()])
  assert.equal(inWindow(odd, now), false, JSON.stringify(odd));
// A batch that mixes records of today with records from a month ago is accepted; the collector keeps today's.
const mixed = [base, video, { ...review, day: day - 30 }, { ...base, id: "42", day: day - ACCEPT.before - 1 }, { ...base, id: "43", day: day + ACCEPT.after + 1 }];
assert.equal(acceptablePosts(mixed, builds, 5, now), true);
assert.deepEqual(mixed.filter((r) => inWindow(r, now)), [base, video]);
// … but what is wrong with its shape still refuses the batch, whatever its day.
assert.equal(acceptablePosts([base, { ...review, day: day - 30, title: "两\n行" }], builds, 5, now), false);
assert.equal(acceptablePosts([{ ...base, day: day - 30 }, { ...base, day: day - 30 }], builds, 5, now), false, "one record for a post, old or not");

// 6b. Whatever the vocabulary accepts, the collector accepts: for the platforms of today, and for one a later
// version might add (its own names for counts, every kind of extra field, the longest values each allows).
let seed = 20261214;
const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (list) => list[Math.floor(rnd() * list.length)], maybe = (p) => rnd() < p, upto = (n) => Math.floor(rnd() * (n + 1));
// A string the pattern accepts, for the patterns the vocabulary uses: ^\d{1,24}$, ^[A-Za-z0-9_.-]{1,64}$, ^BV[A-Za-z0-9]{10}$ …
function matching(pattern, longest) {
  const m = /^\^(.*?)\[(.+?)\]\{(\d+)(?:,(\d+))?\}\$$/.exec(pattern.replace("\\d", "[0-9]"));
  assert.ok(m, "a pattern this test can write strings for: " + pattern);
  const set = m[2].replace(/([A-Za-z0-9])-([A-Za-z0-9])/g, (_, a, b) => { let s = ""; for (let c = a.charCodeAt(0); c <= b.charCodeAt(0); c++) s += String.fromCharCode(c); return s; });
  const min = Number(m[3]), max = Number(m[4] || m[3]), n = longest ? max : min + upto(max - min);
  const out = m[1] + Array.from({ length: n }, () => pick([...set])).join("");
  assert.match(out, new RegExp(pattern));
  return out;
}
const glyph = () => pick(["字", "a", "😀", "é", "𠮷", "\ud83d", "ー"]);
const words = (max, longest) => { const n = longest ? max : 1 + upto(max - 1); return Array.from({ length: n }, glyph).join(""); };
function value(def, longest) {
  if (def.kind === "count") return longest ? MAX.count : upto(1e6);
  if (def.kind === "flag") return maybe(0.5);
  if (def.kind === "time") return longest ? Math.floor(now / 1000) + 172800 : 946684800 + upto(1e8);
  if (def.kind === "int") return longest ? def.max : def.min + upto(def.max - def.min);
  if (def.kind === "id") return matching(def.pattern, longest);
  if (def.kind === "text") return words(def.max, longest);
  return pick(Object.keys(def.values));
}
function honest(p, longest) {
  const site = PLATFORMS[p], r = { p, t: pick(Object.keys(site.types)), id: matching(site.id, longest), s: upto(100), c: longest ? MAX.chars : 1 + upto(5000),
    scope: pick(SCOPES), where: pick(WHERE), fp: Array.from({ length: 24 }, () => pick([..."0123456789abcdef"])).join(""), day: day + 2 - upto(11) };
  const all = longest || maybe(0.3), some = (q) => all || maybe(q);
  if (some(0.7)) r.title = words(MAX.title, longest);
  if (some(0.7)) { r.author = {}; if (some(0.8)) r.author.id = matching(site.author.id, longest); if (some(0.6) || !("id" in r.author)) r.author.name = words(MAX.name, longest); }
  if (some(0.4)) r.at = longest ? Math.floor(now / 1000) + 172800 : 946684800 + upto(8e8);
  if (some(0.5)) r.total = longest ? 1e8 : r.c + upto(900);
  if (some(0.5)) r.sents = longest ? MAX.chars : 1 + upto(80);
  if (some(0.8)) { r.n = {}; for (const k of Object.keys(site.counts)) if (some(0.6)) r.n[k] = longest ? MAX.count : upto(1e6); if (!Object.keys(r.n).length) r.n[Object.keys(site.counts)[0]] = 0;
    const rounded = Object.keys(r.n).filter(() => some(0.3)); if (rounded.length) r.approx = rounded; }
  if (some(0.6)) { r.x = {}; for (const k of Object.keys(site.extra)) if (some(0.6)) r.x[k] = value(site.extra[k], longest); if (!Object.keys(r.x).length) delete r.x; }
  if (some(0.5)) r.act = pick(ACTS);
  if (some(0.3)) r.b = 0;
  return r;
}
const cleaned = (v, max) => { assert.equal(tidy(v, max), v, "the generator writes tidy text"); return v; };
// The widest platform the vocabulary could describe: sixteen counts under its own names, sixteen extras of every kind.
const future = { name: "以后的平台", types: { note: { name: "笔记", url: "https://example.invalid/{id}" }, long_read: { name: "长文", url: "https://example.invalid/l/{id}" } },
  id: "^[A-Za-z0-9_.:-]{1,64}$", author: { id: "^[A-Za-z0-9_.:-]{1,64}$", url: "https://example.invalid/u/{id}" },
  counts: Object.fromEntries(["like", "comment", "save", "share", "view", "repost", "quote", "gift", "vote", "reward", "follow", "mark", "pin", "boost", "tip", "echo"].map((k) => [k, k])),
  extra: { tags: { name: "标签", kind: "count" }, city: { name: "城市", kind: "text", max: 20 }, pinned: { name: "置顶", kind: "flag" }, edited: { name: "编辑时间", kind: "time" },
    level: { name: "等级", kind: "int", min: -5, max: 5 }, topic: { name: "话题", kind: "id", pattern: "^[A-Za-z0-9_.:-]{1,64}$" }, kind: { name: "类型", kind: "enum", values: { image: "图文", video: "视频" } },
    ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => ["more" + i, { name: "数 " + i, kind: "count" }])) } };
assert.equal(MAX.title <= ACCEPT.title && MAX.name <= ACCEPT.name, true);
let checked = 0, largest = 0;
PLATFORMS.later_site = future;
try {
  for (const [p, site] of Object.entries(PLATFORMS)) {
    assert.ok(Object.keys(site.counts).length <= 16 && Object.keys(site.extra).length <= 16, p + ": a record names at most sixteen counts and sixteen extras");
    for (const def of Object.values(site.extra)) {
      if (def.kind === "text") assert.ok(def.max <= ACCEPT.text, p + ": a text field longer than the collector takes");
      if (def.kind === "enum") for (const k of Object.keys(def.values)) assert.equal(tidy(k, ACCEPT.text), k, p);
    }
    for (let i = 0; i < 4000; i++) {
      const r = honest(p, i < 40);
      if (r.title) cleaned(r.title, MAX.title);
      assert.equal(validRecord(r, now), true, "the generator writes records the vocabulary accepts: " + JSON.stringify(r));
      assert.equal(acceptablePost(r), true, JSON.stringify(r));
      assert.equal(acceptablePosts([r], builds, 5, now) && inWindow(r, now), true, JSON.stringify(r));
      largest = Math.max(largest, size(r));
      checked++;
    }
  }
  // …and the other way round: one thing wrong with such a record, of a kind the vocabulary would refuse too, and the
  // collector refuses it. (What the collector lets through that the vocabulary does not is everything in section 6.)
  const spoil = [(r) => { r.title = "两\n行"; }, (r) => { r.title = "字".repeat(ACCEPT.title + 1); }, (r) => { r.author = { name: " 前后有空格 " }; }, (r) => { r.author = { id: "有 空格" }; },
    (r) => { r.n = { like: -1 }; }, (r) => { r.n = { like: 1.5 }; }, (r) => { r.x = { city: "区".repeat(ACCEPT.text + 1) }; }, (r) => { r.x = { deep: { v: 1 } }; }, (r) => { r.scope = "all of it"; },
    (r) => { r.where = ""; }, (r) => { r.s = 101; }, (r) => { r.c = 0; }, (r) => { r.fp = "xyz"; }, (r) => { r.id = "a b"; }, (r) => { delete r.day; }, (r) => { r.body = "正文的一段，不该出现在这里"; },
    (r) => { r.url = "https://example.com/a?b=c"; }, (r) => { for (let i = 0; i < 5; i++) r["k" + i] = i; }];
  for (let i = 0; i < 4000; i++) {
    const r = honest(pick(Object.keys(PLATFORMS)), false), how = pick(spoil);
    how(r);
    assert.equal(validRecord(r, now), false, JSON.stringify(r));
    assert.equal(acceptablePost(r), false, how + " " + JSON.stringify(r));
  }
} finally { delete PLATFORMS.later_site; }
assert.ok(checked === 16000 && largest > 1400 && largest <= ACCEPT.bytes, "the largest record the vocabulary allows is " + largest + " bytes");

// 7. Keys and links.
assert.deepEqual([postKey(full), authorKey(full), authorKey(base)], ["zhihu:answer:123456789", "zhihu:some-one_1", null]);
assert.deepEqual(links(full), { post: "https://www.zhihu.com/answer/123456789", author: "https://www.zhihu.com/people/some-one_1" });
assert.deepEqual(links(video), { post: "https://www.bilibili.com/video/BV1xx411c7mD", author: "https://space.bilibili.com/12345" });
assert.deepEqual(links(review), { post: "https://movie.douban.com/review/1234567/", author: null });
assert.deepEqual(links(later), { post: null, author: null });
assert.deepEqual(links({ ...base, id: "../x" }), { post: null, author: null });

// 8. The fingerprint ignores white space and keeps twelve bytes.
assert.equal(forFingerprint("一 二\n三\t"), "一二三");
assert.equal(fingerprint("ab".repeat(32)), "ab".repeat(12));
console.log("Post records: vocabulary, counts as written, strict records, bounded acceptance by shape (" + checked + " generated records, largest " + largest + " bytes), keys and links passed.");
