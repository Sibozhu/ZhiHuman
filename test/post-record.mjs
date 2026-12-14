// The record of one detected post: what the vocabulary allows, what the extension may send, and what the collector
// lets through without knowing the vocabulary.
import assert from "node:assert/strict";
import { PLATFORMS, CORE, MAX, readCount, tidy, validRecord, validBuilds, acceptablePost, acceptablePosts, postKey, authorKey, links, fingerprint, forFingerprint } from "../src/post_record.js";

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
  { ...base, approx: ["有中文"] }, { ...base, big: 1e16 }, { ...base, b: 1 }, { ...base, P: 1 }, Object.assign({ ...base }, Object.fromEntries(Array.from({ length: 20 }, (_, i) => ["k" + i, 1])))])
  assert.equal(acceptablePost(r), false, JSON.stringify(r));
assert.equal(acceptablePosts([base, video], builds, 5), true);
assert.equal(acceptablePosts([base, { ...base }], builds, 5), false, "one record for a post in a batch");
assert.equal(acceptablePosts([base, video], builds, 1), false, "never more posts than detections");
assert.equal(acceptablePosts([], builds, 5), false);
assert.equal(acceptablePosts([base], [], 5), false);
assert.equal(acceptablePosts(Array.from({ length: MAX.posts + 1 }, (_, i) => ({ ...base, id: String(i + 1) })), builds, 2000), false);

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
console.log("Post records: vocabulary, counts as written, strict records, shape-only acceptance, keys and links passed.");
