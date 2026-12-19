// The rules of the appeals board (src/appeal_rules.js): links into appeal keys, the fixed character table, excerpt
// checks and the one-click excerpt, the build allow-list, the list hash, request shapes, the public claim, and the
// fixed text. The website, the extension and the Apps Script endpoint all run this one file.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { Script } from "node:vm";
import { transformSync } from "esbuild";
import * as R from "../src/appeal_rules.js";
import { PLATFORMS as VOCAB, SCOPES as VOCAB_SCOPES, links, postKey } from "../src/post_record.js";
import { categories, table, digest, block, replaceBlock, VERSION as GEN_VERSION, PIN } from "../scripts/appeal-chars.mjs";

const SOURCE = readFileSync(new URL("../src/appeal_rules.js", import.meta.url), "utf8");
const U = (...cps) => String.fromCodePoint(...cps);
const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const han = (n, ch = "字") => ch.repeat(n);
const fails = (r, code, what) => assert.deepEqual(r && { ok: r.ok, code: r.code }, { ok: false, code }, what);

// 1. The copied part of the vocabulary is the vocabulary.
assert.deepEqual(R.SCOPES, VOCAB_SCOPES);
assert.deepEqual(Object.keys(R.PLATFORMS), Object.keys(VOCAB));
for (const [p, site] of Object.entries(R.PLATFORMS)) {
  assert.equal(site.name, VOCAB[p].name, p);
  assert.equal(site.id, VOCAB[p].id, p);
  assert.deepEqual(site.types, VOCAB[p].types, p);
  assert.deepEqual(Object.keys(site).sort(), ["id", "name", "types"], p);
}

// 2. The endpoint's build can inline the file the way it inlines src/post_record.js (backend stats/google/sources.mjs):
//    nothing imported, only `export const` and `export function`, every name declared once (strict mode), and the
//    text runs on its own once the exports are taken off, giving the same answers.
assert.ok(!/^\s*import\b/m.test(SOURCE), "appeal_rules.js imports nothing");
const found = [];
const body = SOURCE.replace(/^export\s+(const|function)\s+([A-Za-z_$][\w$]*)/gm, (_, kind, name) => { found.push(name); return kind + " " + name; });
assert.ok(!/^\s*export\b/m.test(body), "only export const and export function");
new Script("\"use strict\";{\n" + body + "\n}", { filename: "appeal_rules.js" });
const inlined = new Function("\"use strict\";\n" + body + "\nreturn {" + found.join(",") + "};")();
assert.deepEqual(found.slice().sort(), Object.keys(R).sort());
assert.equal(inlined.listHash("zhihu:answer:123"), R.listHash("zhihu:answer:123"));
assert.deepEqual(inlined.checkExcerpt("这是一段足够长的摘录文字，用来确认内联以后结果相同。"), R.checkExcerpt("这是一段足够长的摘录文字，用来确认内联以后结果相同。"));
assert.equal(inlined.rejectDigest(), R.REJECT_SHA);
// No URL, TextEncoder, TextDecoder, atob, btoa or Buffer: Apps Script has none of them.
assert.ok(!/\b(?:new URL|URLSearchParams|TextEncoder|TextDecoder|atob|btoa|Buffer|crypto\.)\b/.test(body.replace(/\/\/.*$/gm, "")), "no host APIs");
// Nothing newer than ES2019: lowering to ES2019 changes nothing.
const asIs = transformSync(SOURCE, { format: "esm", target: "esnext", charset: "utf8" }).code;
assert.equal(transformSync(SOURCE, { format: "esm", target: "es2019", charset: "utf8" }).code, asIs, "ES2019 syntax only");

// 3. Links into posts and appeal keys.
const posts = [
  ["https://www.zhihu.com/question/123/answer/456", "zhihu", "answer", "456"],
  ["http://www.zhihu.com/question/123/answer/456/?utm_source=wechat&utm_medium=social#comment", "zhihu", "answer", "456"],
  ["https://zhihu.com/answer/456", "zhihu", "answer", "456"],
  ["https://m.zhihu.com/question/123/answer/456?share_code=x", "zhihu", "answer", "456"],
  ["https://m.zhihu.com/answer/456/", "zhihu", "answer", "456"],
  ["www.zhihu.com/answer/456", "zhihu", "answer", "456"],
  ["  https://WWW.ZHIHU.COM/answer/456  ", "zhihu", "answer", "456"],
  ["https://zhuanlan.zhihu.com/p/789", "zhihu", "article", "789"],
  ["https://zhuanlan.zhihu.com/p/789/?utm_id=0#heading", "zhihu", "article", "789"],
  ["https://www.bilibili.com/video/BV1xx411c7mD", "bili", "video", "BV1xx411c7mD"],
  ["https://www.bilibili.com/video/BV1xx411c7mD/?p=3&spm_id_from=333.1007", "bili", "video", "BV1xx411c7mD"],
  ["https://m.bilibili.com/video/BV1xx411c7mD?p=2", "bili", "video", "BV1xx411c7mD"],
  ["http://bilibili.com/video/BV1xx411c7mD#reply", "bili", "video", "BV1xx411c7mD"],
  ["https://movie.douban.com/review/17948149/", "douban", "movie", "17948149"],
  ["https://book.douban.com/review/17940617", "douban", "book", "17940617"],
  ["https://music.douban.com/review/17954339/?from=tag", "douban", "music", "17954339"],
  ["https://www.douban.com/review/10589423/#comments", "douban", "www", "10589423"],
  ["https://m.douban.com/movie/review/17948149/", "douban", "movie", "17948149"],
  ["https://m.douban.com/book/review/17940617/?dt_dapp=1", "douban", "book", "17940617"],
];
for (const [href, p, t, id] of posts) assert.deepEqual(R.postFromUrl(href), { p, t, id }, href);
// The B 站 id keeps its case.
assert.equal(R.appealKey(R.postFromUrl("https://www.bilibili.com/video/BV1Xx411C7md")), "bili:video:BV1Xx411C7md");
for (const bad of [
  "https://b23.tv/AbCdEf1", "https://dxy.me/abc", "https://www.bilibili.com/video/av170001", "https://www.bilibili.com/video/BV1xx411c7m",
  "https://space.bilibili.com/12345", "https://www.zhihu.com/people/someone", "https://www.zhihu.com/question/123",
  "https://www.zhihu.com/search?q=answer/456", "https://www.zhihu.com/collection/123", "https://www.zhihu.com/pin/123",
  "https://zhuanlan.zhihu.com/c_123", "https://movie.douban.com/subject/1292052/", "https://www.douban.com/note/123/",
  "https://www.douban.com/group/topic/123/", "https://m.douban.com/review/17948149/", "https://www.douban.com/people/abc/reviews",
  "https://evil.example/www.zhihu.com/answer/456", "https://www.zhihu.com.evil.example/answer/456", "https://user@www.zhihu.com/answer/456",
  "https://www.zhihu.com:8443/answer/456", "ftp://www.zhihu.com/answer/456", "javascript:alert(1)", "zhihu.com", "", null, 42,
  "https://www.zhihu.com/answer/" + "1".repeat(25), "https://www.zhihu.com/answer/45%36", "https://www.zhihu.com/answer/456/comments",
]) assert.equal(R.postFromUrl(bad), null, String(bad));
assert.equal(R.postFromUrl("https://www.zhihu.com/answer/456?" + "x".repeat(R.LIMITS.url)), null, "too long");
// 知乎 and 豆瓣 numbers: leading zeros go before the key is made (one post, one appeal); zeros only are no post.
// B 站 ids are not numbers and keep every character.
for (const [href, p, t, id] of [["https://www.zhihu.com/answer/0123", "zhihu", "answer", "123"], ["https://www.zhihu.com/question/0042/answer/000456", "zhihu", "answer", "456"],
  ["https://zhuanlan.zhihu.com/p/0789", "zhihu", "article", "789"], ["https://movie.douban.com/review/017948149/", "douban", "movie", "17948149"],
  ["https://m.douban.com/book/review/00017940617/", "douban", "book", "17940617"], ["https://www.zhihu.com/answer/10", "zhihu", "answer", "10"],
  ["https://www.zhihu.com/answer/" + "0".repeat(20) + "1", "zhihu", "answer", "1"], ["https://www.bilibili.com/video/BV10x411c7mD", "bili", "video", "BV10x411c7mD"]])
  assert.deepEqual(R.postFromUrl(href), { p, t, id }, href);
assert.equal(R.appealKey(R.postFromUrl("https://www.zhihu.com/answer/0123")), R.appealKey(R.postFromUrl("https://www.zhihu.com/answer/123")), "one post, one key");
assert.equal(R.listHash(R.appealKey(R.postFromUrl("https://book.douban.com/review/042/"))), R.listHash("douban:www:42"), "one post, one list hash");
for (const zeros of ["https://www.zhihu.com/answer/0", "https://www.zhihu.com/answer/000", "https://zhuanlan.zhihu.com/p/00", "https://movie.douban.com/review/0/", "https://m.douban.com/music/review/0000/"])
  assert.equal(R.postFromUrl(zeros), null, zeros);
assert.deepEqual(R.appealOf({ p: "zhihu", t: "answer", id: "0123" }), { key: "zhihu:answer:123", p: "zhihu", t: "answer", id: "123" }, "a post named with zeros is the same post");
assert.deepEqual(R.appealOf({ p: "douban", t: "movie", id: "07" }), { key: "douban:www:7", p: "douban", t: "www", id: "7", t0: "movie" });
for (const id of ["0", "00", "000000000000000000000000"]) for (const p of ["zhihu", "douban"]) assert.equal(R.appealOf({ p, t: p === "zhihu" ? "answer" : "www", id }), null, p + " " + id);
for (const key of ["zhihu:answer:0123", "zhihu:article:0", "douban:www:007"]) assert.equal(R.parseKey(key), null, key + ": only the canonical spelling is a key");
for (const path of ["/review/zhihu/answer/0123", "/review/douban/www/0"]) assert.equal(R.keyFromPath(path), null, path);
// links() and postFromUrl are each other's inverse, for every type of the vocabulary.
for (const [p, site] of Object.entries(VOCAB)) for (const t of Object.keys(site.types)) {
  const id = p === "bili" ? "BV1xx411c7mD" : "1234567";
  assert.deepEqual(R.postFromUrl(links({ p, t, id }).post), { p, t, id }, p + ":" + t);
  const a = R.appealOf({ p, t, id });
  assert.equal(a.key, p === "douban" ? "douban:www:" + id : postKey({ p, t, id }));
  assert.equal(R.postLink(a), links({ p, t, id }).post, "the post's own address, by t0 on 豆瓣");
}
assert.equal(R.appealKey({ p: "zhihu", t: "answer", id: "12a" }), null);
assert.equal(R.appealKey({ p: "weibo", t: "post", id: "1" }), null);
assert.equal(R.appealKey({ p: "zhihu", t: "constructor", id: "1" }), null);

// 4. 豆瓣: one review, one number, on every host. Probed 2026-12-15 (curl, a desktop browser's User-Agent), for four
//    real reviews: on any host but its own, /review/<id>/ answers 302 to the review's own host (movie.douban.com
//    first sends a browser through its sec.douban.com check, then the same), and m.douban.com/<type>/review/<id>/
//    answers 302 to <type>.douban.com/review/<id>/. m.douban.com/review/<id>/ answers 404.
//      17948149  影评  book., music., www. -> movie.douban.com/review/17948149/
//      17940617  书评  music., www. -> book.douban.com (200 there)
//      17954339  乐评  book., www. -> music.douban.com (200 there)
//      10589423  长评 (a game's review)  book., music. -> www.douban.com (200 there)
//    So every address of a review is one appeal: douban:www:<id>, with the type it came by as t0 (decision 20).
const reviews = [["17948149", "movie"], ["17940617", "book"], ["17954339", "music"], ["10589423", "www"]];
for (const [id, own] of reviews) {
  const addresses = ["movie", "book", "music", "www"].map((h) => "https://" + h + ".douban.com/review/" + id + "/")
    .concat(["movie", "book", "music"].map((h) => "https://m.douban.com/" + h + "/review/" + id + "/"));
  for (const a of addresses) {
    const ap = R.appealOf(R.postFromUrl(a));
    assert.equal(ap.key, "douban:www:" + id, a);
    assert.equal(ap.t, "www");
    assert.ok(Object.keys(VOCAB.douban.types).includes(ap.t0), a);
  }
  const first = R.appealOf(R.postFromUrl("https://" + own + ".douban.com/review/" + id + "/"));
  assert.equal(first.t0, own);
  assert.equal(R.postLink(first), "https://" + own + ".douban.com/review/" + id + "/");
}
assert.equal(R.postLabel({ p: "douban", t: "www", t0: "movie" }), "豆瓣 · 影评");
assert.equal(R.postLabel({ p: "douban", t: "www" }), "豆瓣 · 长评");
assert.equal(R.postLabel({ p: "zhihu", t: "answer" }), "知乎 · 回答");
assert.equal(R.postLabel({ p: "zhihu", t: "article" }), "知乎 · 专栏文章");
assert.equal(R.postLabel({ p: "bili", t: "video" }), "B 站 · 视频");

// Keys, page addresses and the submit form.
assert.deepEqual(R.parseKey("zhihu:answer:123"), { p: "zhihu", t: "answer", id: "123" });
for (const bad of ["douban:movie:123", "zhihu:answer:", "zhihu:answer:1:2", "bili:video:av123", "zhihu:answer:12a", "test:x:1", "", null, "zhihu:answer:" + "1".repeat(60)])
  assert.equal(R.parseKey(bad), null, String(bad));
assert.equal(R.reviewPath("bili:video:BV1xx411c7mD"), "/review/bili/video/BV1xx411c7mD");
assert.equal(R.reviewUrl("zhihu:answer:123"), "https://zhihuman.web.app/review/zhihu/answer/123");
assert.equal(R.reviewUrl("douban:movie:123"), null);
assert.equal(R.keyFromPath("/review/zhihu/answer/123"), "zhihu:answer:123");
assert.equal(R.keyFromPath("/review/douban/www/17948149/"), "douban:www:17948149");
for (const bad of ["/review/douban/movie/123", "/review/zhihu/answer/12a", "/review/zhihu/answer", "/review/", "/review/zhihu/answer/123/x", "/allowlist/"])
  assert.equal(R.keyFromPath(bad), null, bad);
// The form is /review/new/ (the old /submit/ only forwards there, for older links and extensions).
assert.equal(R.SUBMIT_PATH, "/review/new/");
assert.equal(R.submitFormUrl("https://www.zhihu.com/answer/456"), "https://zhihuman.web.app/review/new/#u=" + encodeURIComponent("https://www.zhihu.com/answer/456"));
assert.equal(R.submitFormUrl("https://b23.tv/x"), "https://zhihuman.web.app/review/new/");
assert.equal(R.linkHost("https://www.zhihu.com/answer/1"), "zhihu.com");
assert.equal(R.linkHost("https://movie.douban.com/review/1/"), "movie.douban.com");

// 5. The character table: one fixed Unicode version, the same table everywhere.
assert.equal(R.UNICODE_VERSION, "15.1.0");
assert.equal(GEN_VERSION, "15.1.0");
assert.match(SOURCE, /\/\/ Unicode 15\.1\.0, UnicodeData\.txt sha256 [0-9a-f]{64}\./);
assert.ok(SOURCE.includes(PIN));
assert.equal(R.rejectDigest(), R.REJECT_SHA, "the table's fingerprint is its own");
assert.equal(sha(R.REJECT.join(",")).slice(0, 16), R.REJECT_SHA);
assert.equal(digest(R.REJECT), R.REJECT_SHA);
for (let i = 0; i < R.REJECT.length; i += 2) {
  assert.ok(R.REJECT[i] <= R.REJECT[i + 1], "a range");
  if (i) assert.ok(R.REJECT[i] > R.REJECT[i - 1] + 1, "sorted and merged");
}
const refused = {
  "Cf zero width space": 0x200b, "Cf zero width joiner": 0x200d, "Cf left-to-right mark": 0x200e, "Cf right-to-left override": 0x202e,
  "Cf word joiner": 0x2060, "Cf first strong isolate": 0x2068, "Cf byte order mark": 0xfeff, "Cf soft hyphen": 0xad, "Cf Arabic letter mark": 0x61c,
  "Co private use": 0xe000, "Co plane 15": 0xf0000, "Co plane 16": 0x10fffd, "Cn unassigned": 0x378, "Cn noncharacter": 0xfffe, "Cn plane 3 edge": 0x3134b,
  "Cs high surrogate": 0xd800, "Cs low surrogate": 0xdfff, "variation selector 16": 0xfe0f, "variation selector 1": 0xfe00, "variation selector 17": 0xe0100,
  "variation selector 256": 0xe01ef, "tag": 0xe0041, "language tag": 0xe0001, "cancel tag": 0xe007f, "C0 NUL": 0, "C0 tab": 9, "C0 carriage return": 0xd,
  "C0 escape": 0x1b, "DEL": 0x7f, "C1 next line": 0x85, "C1 last": 0x9f,
  // Assigned in Unicode 16.0, so unassigned in 15.1.0: refused although a newer engine knows it (a known cost).
  "new in 16.0 (ARABIC PEPET)": 0x897,
};
for (const [what, cp] of Object.entries(refused)) {
  assert.ok(R.isRejected(cp), what);
  // A carriage return is in the table, but every check first reads it as the line end it is (CR LF, lone CR).
  if (cp === 0xd) { assert.equal(R.checkExcerpt(han(10) + "\r" + han(10)).text, han(10) + "\n" + han(10)); continue; }
  const text = "这是一段足够长的摘录文字，" + String.fromCharCode(...(cp > 0xffff ? [] : [cp])) + (cp > 0xffff ? U(cp) : "") + "后面还有一些普通的文字。";
  fails(R.checkExcerpt(text), "chars", what);
  assert.deepEqual(R.rejectedIn(text), [cp], what);
}
const allowed = "人乎把一篇帖子误判成了 AI，，。！？：；“”‘’（）《》【】、……——～ABC abc 123 ０１２ 　\n第二行 😀 中文" + U(0x20000) + U(0x31349);
for (const ch of allowed) assert.ok(!R.isRejected(ch.codePointAt(0)), "allowed: " + R.codePointLabel(ch.codePointAt(0)));
assert.equal(R.isRejected(0xa), false, "the line feed");
assert.equal(R.codePointLabel(0x200b), "U+200B");
assert.equal(R.codePointLabel(0xe0041), "U+E0041");
// Against this engine's own Unicode data: whatever it refuses, the table refuses; what the table refuses beyond it
// are exactly the characters assigned after 15.1.0 (5,185 in Unicode 16.0).
{
  const re = /^[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}]$/u, more = { "15.1": 0, "16.0": 5185 };
  let onlyEngine = 0, onlyTable = 0;
  for (let c = 0; c < 0x110000; c++) {
    const engine = (c !== 10 && re.test(String.fromCodePoint(c))) || (c >= 0xfe00 && c <= 0xfe0f) || (c >= 0xe0000 && c <= 0xe01ef && (c <= 0xe007f || c >= 0xe0100));
    const t = R.isRejected(c);
    if (engine && !t) onlyEngine++;
    if (t && !engine) onlyTable++;
  }
  const v = process.versions.unicode;
  if (R.versionAtLeast(v, "15.1")) assert.equal(onlyEngine, 0, "refused by Unicode " + v + " but not by the table");
  if (Object.prototype.hasOwnProperty.call(more, v)) assert.equal(onlyTable, more[v], "assigned after 15.1.0, by Unicode " + v);
}
// The generator reads First/Last ranges and leaves unlisted code points unassigned.
{
  const ucd = ["0000;<control>;Cc;0;BN;;;;;N;NULL;;;;", "000A;<control>;Cc;0;B;;;;;N;LINE FEED (LF);;;;", "0041;LATIN CAPITAL LETTER A;Lu;0;L;;;;;N;;;;0061;",
    "4E00;<CJK Ideograph, First>;Lo;0;L;;;;;N;;;;;", "9FFF;<CJK Ideograph, Last>;Lo;0;L;;;;;N;;;;;", "E000;<Private Use, First>;Co;0;L;;;;;N;;;;;",
    "F8FF;<Private Use, Last>;Co;0;L;;;;;N;;;;;"].join("\n");
  const flat = table(categories(ucd));
  assert.deepEqual(flat.slice(0, 6), [0, 9, 0xb, 0x40, 0x42, 0x4dff]);
  assert.ok(flat.includes(0xa000) && !flat.includes(0x4e00));
  assert.equal(replaceBlock("a\n// BEGIN REJECT TABLE x\nold\n// END REJECT TABLE\nb", "NEW"), "a\nNEW\nb");
  assert.throws(() => replaceBlock("no block", "NEW"));
}
// With the real UnicodeData.txt at hand (UNICODE_DATA, or the generator's cache), the table is what it gives.
{
  const file = process.env.UNICODE_DATA || homedir() + "/.cache/zhihuman/UnicodeData-15.1.0.txt";
  if (existsSync(file)) {
    const data = readFileSync(file);
    assert.equal(sha(data), PIN, file);
    assert.ok(SOURCE.includes(block(table(categories(data.toString("utf8"))))), "the table is what Unicode 15.1.0 gives");
  } else console.log("appeal-rules: no UnicodeData.txt 15.1.0 at hand; the table was checked against this engine's Unicode " + process.versions.unicode + " instead");
}
// 「去掉这些字符」: deterministic deletion with the same table; what remains passes the character check.
{
  const dirty = "ZWJ 家庭👨" + U(0x200d) + "👩" + U(0x200d) + "👧，红心❤" + U(0xfe0f) + "，标签" + U(0xe0067, 0xe0062) + "，\t制表\r\n回车" + String.fromCharCode(0xd800) + "孤" + U(0x202e) + "反向" + U(0x897) + "。";
  const once = R.stripRejected(dirty);
  assert.equal(once, "ZWJ 家庭👨👩👧，红心❤，标签，制表\n回车孤反向。");
  assert.equal(R.stripRejected(dirty), once, "the same input gives the same output");
  assert.equal(R.stripRejected(once), once, "nothing left to strip");
  assert.deepEqual(R.rejectedIn(once), []);
  assert.deepEqual(R.rejectedIn(dirty), [0x200d, 0xfe0f, 0xe0067, 0xe0062, 9, 0xd800, 0x202e, 0x897]);
  assert.equal(R.checkExcerpt(once + "再加一些字，好让长度够。").ok, true);
}

// 6. Normalisation and length.
assert.equal(R.normalizeExcerpt("  a\r\nb\rc" + U(0x2028) + "d\n\n\n\n\ne  "), "a\nb\nc\nd\n\ne");
assert.equal(R.normalizeExcerpt("e" + U(0x301)), U(0xe9), "NFC");
assert.equal(R.excerptLength(" 一 二\n三\t四　五 "), 5);
assert.equal(R.excerptLength("𠮷𠮷"), 2, "characters, not code units");
assert.equal(R.checkExcerpt(han(19)).code, "length");
assert.deepEqual(R.checkExcerpt(han(20)), { ok: true, text: han(20) });
assert.equal(R.checkExcerpt(han(300)).ok, true);
assert.equal(R.checkExcerpt(han(301)).code, "length", "not cut short: refused");
assert.equal(R.checkExcerpt("  " + han(10) + "\n \n" + han(10) + "  ").ok, true, "white space does not count");
assert.equal(R.checkExcerpt(han(150, "𠮷") + han(150)).ok, true);
assert.equal(R.checkExcerpt(han(301, "𠮷")).code, "length");
const lines = (n) => Array.from({ length: n }, (_, i) => "第" + i + "行文字").join("\n");
assert.equal(R.checkExcerpt(lines(12)).ok, true);
assert.equal(R.checkExcerpt(lines(13)).code, "length");
assert.equal(R.checkExcerpt(lines(6) + "\n\n\n\n\n\n" + lines(6)).ok, false, "13 lines once blank runs are two breaks");
assert.equal(R.checkExcerpt(lines(6) + "\n\n\n\n" + lines(5)).ok, true, "a run of breaks becomes one blank line");
assert.equal(R.checkExcerpt(han(20) + " ".repeat(R.LIMITS.excerptChars)).ok, true, "trailing white space is trimmed");
assert.equal(R.checkExcerpt(han(10) + " ".repeat(R.LIMITS.excerptChars) + han(10)).code, "length", "all characters are bounded too");
assert.equal(R.checkExcerpt("x".repeat(R.LIMITS.excerptInput + 1)).code, "length");
assert.equal(R.checkExcerpt(42).code, "invalid");
assert.deepEqual(R.checkExcerpt("\n\n  " + han(20) + "\n\n\n\n" + han(5) + "  \n"), { ok: true, text: han(20) + "\n\n" + han(5) });

// 7. Personal details and links.
const around = (s) => "这段摘录里面写着" + s + "，后面还有别的普通文字。";
for (const s of ["13812345678", "138 1234 5678", "138-1234-5678", "电话１３８１２３４５６７８", "19912345678"]) assert.equal(R.checkExcerpt(around(s)).code, "personal", s);
for (const s of ["11010519491231002X", "110105194912310021", "110105200001010013"]) assert.equal(R.checkExcerpt(around(s)).code, "personal", s);
for (const s of ["someone@example.com", "a.b+c@mail.qq.com", "ｓｏｍｅｏｎｅ＠ｅｘａｍｐｌｅ．ｃｏｍ"]) assert.equal(R.checkExcerpt(around(s)).code, "personal", s);
for (const s of ["https://example.com/x", "http://x.cn", "www.example.com", "WWW.EXAMPLE.COM", "ｈｔｔｐｓ：／／ｅｘａｍｐｌｅ．ｃｏｍ", "ｗｗｗ．ｅｘａｍｐｌｅ．ｃｏｍ"])
  assert.equal(R.checkExcerpt(around(s)).code, "link", s);
// Like them, but not them.
for (const s of ["商品编号 10012345678", "订单 12345678901", "138123456789", "编号 2138123456789", "1.5 万次播放", "第 12 期", "20231231",
  "ISBN 9787020002207", "身份证要带好", "邮箱@", "user at example dot com", "www", "http 协议", "5.0 版", "110105194913310021",
  // "www." in the middle of a word is no address.
  "Awww. 真可爱", "wwwwww. 笑死", "AWWW.", "Twww.", "1www.", "ｗｗｗｗ．哈哈"])
  assert.equal(R.checkExcerpt(around(s)).ok, true, s);
assert.equal(R.checkExcerpt("Awww. 这只猫真的太可爱了，我看了好几遍都没看够呢。").ok, true);
assert.equal(R.checkExcerpt("…他一直在说 wwwwww. 笑死我了，这个视频真的太好笑了吧哈哈。").ok, true);
// … and where a word starts, it is one: after a space, punctuation, a Chinese character, or at the very start.
for (const s of ["看www.example.com", " www.x.cn", "（www.x.cn）", "：www.x.cn", "Awww. 和 www.x.cn"]) assert.equal(R.checkExcerpt(around(s)).code, "link", s);
assert.equal(R.checkExcerpt("www.example.com 这个网站上面有很多内容，值得去看一看的。").code, "link");

// 8. Known models accept their first supported extension version and later versions.
{
  const model = JSON.parse(readFileSync(new URL("../models_ms/inference_config.json", import.meta.url), "utf8")).name;
  const version = JSON.parse(readFileSync(new URL("../static/manifest.json", import.meta.url), "utf8")).version;
  assert.ok(R.knownBuild(model, version), "the current extension can appeal with this model");
  assert.equal(new Set(R.MIN_BUILDS.map((b) => b.m)).size, R.MIN_BUILDS.length, "one minimum per model");
  for (const b of R.MIN_BUILDS) {
    assert.ok(R.versionAtLeast(b.x, "0.23.0"), b.x);
    assert.ok(R.knownBuild(b.m, b.x), "the first compatible version is included");
  }
  for (const v of ["0.23.0", "0.23.1", "0.24.2", "0.100.0", "1.0", "1.0.0.65535"])
    assert.equal(R.knownBuild("laya-multilingual-zh-ai-detector-023", v), true, v);
  for (const v of ["0.9.100", "0.22.65535", "0.023.1", "0.24.65536", "0.24.2-beta", "1.0.0.0.0", "", null, 23])
    assert.equal(R.knownBuild(model, v), false, String(v));
  assert.equal(R.knownBuild("zhihuman-AI-text-detect-0.9", "1.5.9"), false);
  assert.equal(R.knownBuild("zhihuman-AI-text-detect-0.9", "1.6.0"), true);
  assert.equal(R.knownBuild("zhihuman-AI-text-detect-0.9", "1.10.0"), true);
  const model08 = "zhihuman-AI-text-detect-0.8";
  for (const v of ["0.25.0", "0.25.1", "0.100.0", "1.0.0"])
    assert.equal(R.knownBuild(model08, v), true, v);
  for (const v of ["0.23.0", "0.24.65535", "0.025.0", "0.25.0-beta", "0.25.65536"])
    assert.equal(R.knownBuild(model08, v), false, String(v));
  assert.equal(R.knownBuild(model08.toLowerCase(), "0.25.0"), false);
  assert.equal(R.knownBuild("verified-human", version), false);
  assert.equal(R.knownBuild(model, "0.22.9"), false);
  assert.equal(R.knownBuild(model + "x", version), false);
  assert.equal(R.knownBuild(null, version), false);
  assert.ok(R.versionAtLeast("0.23.0", "0.23.0") && R.versionAtLeast("0.23.0.1", "0.23") && R.versionAtLeast("1.0", "0.23.0"));
  assert.ok(!R.versionAtLeast("0.22.10", "0.23.0") && !R.versionAtLeast("0.23", "0.23.1") && !R.versionAtLeast("v0.23.0", "0.23.0"));
}

// 9. The one-click excerpt: from the start, at most 300 characters, cut at a sentence end, nothing to do with scores.
{
  const short = "这篇回答不长，只有两句话。第二句也在这里！";
  assert.equal(R.excerptFromStart(short), short, "a short text is taken whole");
  const sentence = (i) => "这是第" + i + "句话，里面写了一些普通的内容。";
  const long = Array.from({ length: 60 }, (_, i) => sentence(i)).join("");
  const ex = R.excerptFromStart(long);
  assert.ok(long.startsWith(ex), "from the start");
  assert.ok(R.excerptLength(ex) <= 300 && R.excerptLength(ex + sentence(99)) > 300, "as far as 300 characters allow");
  assert.ok(ex.endsWith("。"), "cut at a sentence end");
  // The same text gives the same excerpt whatever the score and the model.
  const h = { url: "https://www.zhihu.com/answer/456", text: ex, s: 82, sc: "full", m: R.MIN_BUILDS[0].m, x: R.MIN_BUILDS[0].x };
  assert.equal(R.checkHandoff({ ...h, v: 1, s: 3 }).text, R.checkHandoff({ ...h, v: 1, s: 97, sc: "head" }).text);
  assert.equal(R.excerptFromStart(long), ex);
  // A first sentence with a telephone number or a link: from the next sentence on.
  const phone = "有事打我电话13812345678。" + long;
  assert.equal(R.excerptFromStart(phone), ex);
  const link = "原文见 https://example.com/a\n" + short;
  assert.equal(R.excerptFromStart(link), short);
  // Line breaks end sentences; closing quotes stay with theirs; English sentences end at ". ".
  assert.equal(R.excerptFromStart("“这句话很长很长，带着引号，一直到这里才结束了。”" + "x".repeat(400)), "“这句话很长很长，带着引号，一直到这里才结束了。”");
  assert.equal(R.excerptFromStart("Version 2.5 of the model was released today. " + "word ".repeat(80)), "Version 2.5 of the model was released today.");
  assert.equal(R.excerptFromStart("第一行没有标点但是足够长足够长足够长足够长\n" + "y".repeat(400)), "第一行没有标点但是足够长足够长足够长足够长");
  // Refused characters are deleted before anything else; the excerpt passes the endpoint's check as it is.
  assert.equal(R.excerptFromStart("零宽" + U(0x200b) + "字符也会被删掉，剩下的文字就是这次的摘录。"), "零宽字符也会被删掉，剩下的文字就是这次的摘录。");
  // Nothing passes: null (the extension shows the form link instead).
  assert.equal(R.excerptFromStart("太短。"), null);
  assert.equal(R.excerptFromStart("x".repeat(5000)), null, "no sentence end within 300 characters");
  assert.equal(R.excerptFromStart("电话13812345678，邮箱a@b.cn，网址www.example.com，都在这一段里面。"), null);
  assert.equal(R.excerptFromStart(""), null);
  assert.equal(R.excerptFromStart(null), null);
  assert.equal(R.excerptFromStart(lines(30)), lines(12), "at most 12 lines");
  // A long text whose every window fails ends in reasonable time.
  const t0 = Date.now();
  assert.equal(R.excerptFromStart(("号码13812345678。").repeat(5000)), null);
  assert.ok(Date.now() - t0 < 5000, "bounded work");
}
// Property: 10,000 random texts. What comes out passes the endpoint's full check unchanged, and stands in the text.
{
  let seed = 20261215;
  const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
  const pieces = ["人乎", "检测", "这篇回答", "我觉得", "其实", "AI", "写的", "。", "！", "？", "，", "\n", "\n\n\n", " ", "　", "“", "”", "Hello", ". ", "world",
    "13812345678", "a@b.com", "https://x.cn", "www.x.cn", U(0x200b), U(0xfe0f), U(0x200d), U(0xe0041), "\t", "\r\n", String.fromCharCode(0xd800), U(0x897),
    "e" + U(0x301), "😀", "𠮷", "１３８１２３４５６７８", "１２３", "123", "——", "……", "」", "（）", U(0x2028)];
  let found = 0;
  for (let i = 0; i < 10000; i++) {
    let text = "";
    const n = 1 + rand(i % 10 === 0 ? 400 : 60);
    for (let k = 0; k < n; k++) text += pieces[rand(pieces.length)] + (rand(3) ? "字".repeat(rand(12)) : "");
    const ex = R.excerptFromStart(text);
    if (ex === null) continue;
    found++;
    const c = R.checkExcerpt(ex);
    assert.ok(c.ok && c.text === ex, "passes as it is: " + JSON.stringify(text).slice(0, 200));
    assert.ok(R.normalizeExcerpt(R.stripRejected(text)).includes(ex), "taken from the text");
  }
  assert.ok(found > 3000, "most random texts give an excerpt (" + found + ")");
}

// 10. The list hash and the bytes under it.
assert.equal(R.listHash("zhihu:answer:123"), "f0133e241453");
assert.equal(R.listHash("bili:video:BV1xx411c7mD"), "f657072ef929");
assert.equal(R.listHash("douban:www:17948149"), "b6c1505cfcb8");
assert.equal(R.listHashInput("zhihu:answer:123"), "zh-appeal|zhihu:answer:123");
for (const s of ["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(63), "a".repeat(64), "a".repeat(119), "人乎".repeat(100), "𠮷😀", "孤" + String.fromCharCode(0xd800) + "x", "x".repeat(5000)])
  assert.equal(R.sha256Hex(s), sha(s), JSON.stringify(s).slice(0, 30));
for (const s of ["", "a", "人乎", "𠮷😀", "x".repeat(1000)]) {
  assert.deepEqual(R.utf8(s), [...Buffer.from(s, "utf8")]);
  assert.equal(R.fromUtf8(R.utf8(s)), s);
  assert.equal(R.base64url(R.utf8(s)), Buffer.from(s, "utf8").toString("base64url"));
  assert.deepEqual(R.fromBase64url(Buffer.from(s, "utf8").toString("base64url")), [...Buffer.from(s, "utf8")]);
}
for (const bad of [[0xc0, 0x80], [0xe0, 0x80, 0x80], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0xe4, 0xb8], [0x80], [0xff]]) assert.equal(R.fromUtf8(bad), null, String(bad));
for (const bad of ["a", "ab=", "a+b/", "ab$", "aB"]) assert.equal(R.fromBase64url(bad), null, bad);

// 11. The one-click hand-off.
{
  const text = "这是扩展从正文开头取出的摘录，长度够了，也没有特殊字符。";
  const h = { url: "https://www.zhihu.com/question/1/answer/456", text, s: 82, sc: "head", m: R.MIN_BUILDS[0].m, x: R.MIN_BUILDS[0].x };
  const url = R.handoffUrl(h);
  assert.ok(url.startsWith("https://zhihuman.web.app/review/new/#d="));
  const back = R.decodeHandoff(url.slice(url.indexOf("#")));
  assert.deepEqual(back, { v: 1, url: h.url, text, s: 82, sc: "head", m: h.m, x: h.x });
  assert.deepEqual(Object.keys(back), ["v", "url", "text", "s", "sc", "m", "x"]);
  assert.deepEqual(R.decodeHandoff(url.slice(url.indexOf("#") + 3)), back, "without the #d=");
  const ok = R.checkHandoff(back);
  assert.equal(ok.ok, true); assert.equal(ok.key, "zhihu:answer:456"); assert.equal(ok.text, text);
  assert.equal(R.checkHandoff({ ...back, m: "verified-human" }).code, "build");
  assert.equal(R.checkHandoff({ ...back, x: "0.22.0" }).code, "build");
  const beta = { ...back, m: "zhihuman-AI-text-detect-0.8", x: "0.25.0" };
  assert.equal(R.checkHandoff(beta).ok, true);
  assert.equal(R.checkHandoff({ ...beta, x: "0.24.2" }).code, "build");
  assert.ok(R.checkHandoff({ ...back, x: "0.100.1" }).ok);
  for (const bad of [{ ...back, v: 2 }, { ...back, extra: 1 }, { ...back, s: 101 }, { ...back, s: 8.5 }, { ...back, sc: "all" }, { ...back, url: "https://b23.tv/x" },
    { ...back, text: "短" }, { ...back, text: text + U(0x200b) }, { ...back, m: "bad model name" }, (({ s, ...rest }) => rest)(back), null, []])
    assert.equal(R.checkHandoff(bad).code, "invalid", JSON.stringify(bad));
  assert.equal(R.encodeHandoff({ ...h, text: "短" }), null);
  for (const bad of ["", "#d=", "#d=!!", "#d=" + "A".repeat(R.LIMITS.handoff + 1), "#d=" + Buffer.from("[1]").toString("base64url"), "#d=" + Buffer.from("{").toString("base64url"), null])
    assert.equal(R.decodeHandoff(bad), null, String(bad).slice(0, 20));
}

// 12. Request bodies the endpoint takes.
{
  const vid = "AAAAAAAAAAAAAAAAAAAAAA", token = "XXXX.DUMMY.TOKEN.XXXX", pass = "1765800000." + "n".repeat(22) + "." + "s".repeat(43);
  const text = "从原文里复制的一段文字，长度够二十个字了吧，应该够了。";
  const web = { op: "submit", src: "web", url: "https://zhuanlan.zhihu.com/p/789?utm=1", text, vid, token, xb: "v1" };
  const ext = { ...web, src: "ext", url: "https://movie.douban.com/review/17948149/", s: 82, sc: "full", m: R.MIN_BUILDS[0].m, x: R.MIN_BUILDS[0].x };
  const req = (o) => R.checkRequest(JSON.stringify(o));
  assert.deepEqual(req(web), { ok: true, op: "submit", src: "web", key: "zhihu:article:789", appeal: { key: "zhihu:article:789", p: "zhihu", t: "article", id: "789" }, text, vid, token });
  const e = req(ext);
  assert.equal(e.key, "douban:www:17948149"); assert.equal(e.appeal.t0, "movie");
  assert.deepEqual(e.score, { s: 82, sc: "full", m: R.MIN_BUILDS[0].m, v: R.MIN_BUILDS[0].x });
  fails(req({ ...web, s: 82 }), "invalid", "a score from the form");
  fails(req({ ...ext, m: "verified-human" }), "build");
  fails(req({ ...ext, x: "0.22.0" }), "build");
  const model08 = "zhihuman-AI-text-detect-0.8";
  fails(req({ ...ext, m: model08, x: "0.24.2" }), "build");
  for (const x of ["0.25.0", "0.26.0", "1.0.0"])
    assert.deepEqual(req({ ...ext, m: model08, x }).score, { ...e.score, m: model08, v: x });
  assert.deepEqual(req({ ...ext, x: "0.100.1" }).score, { ...e.score, v: "0.100.1" });
  fails(req({ ...ext, s: 100.5 }), "invalid");
  fails(req({ ...web, url: "https://b23.tv/abc" }), "url");
  fails(req({ ...web, text: "短" }), "length");
  fails(req({ ...web, text: text + U(0x200b) }), "chars");
  fails(req({ ...web, text: text + "13812345678" }), "personal");
  fails(req({ ...web, text: text + "www.example.com" }), "link");
  fails(req({ ...web, xb: "v0" }), "invalid");
  fails(req({ ...web, vid: "short" }), "invalid");
  fails(req({ ...web, token: "x".repeat(2049) }), "invalid");
  fails(req({ ...web, token: "with space" }), "invalid");
  fails(req({ ...web, title: "x" }), "invalid", "no other field");
  fails(req({ ...web, note: "x" }), "invalid");
  fails(R.checkRequest(JSON.stringify(web).slice(0, -1)), "invalid");
  fails(R.checkRequest(JSON.stringify({ ...web, text: "字".repeat(1400) })), "length", "within the body limit, the excerpt is too long");
  fails(R.checkRequest(JSON.stringify({ ...web, text: text + " ".repeat(R.LIMITS.body) })), "invalid", "over the body limit");
  // The post's address in a request: printable ASCII, at most LIMITS.postUrl characters (the pages send postLink's).
  fails(req({ ...web, url: "https://www.zhihu.com/answer/456?" + "x".repeat(R.LIMITS.postUrl) }), "url", "too long an address");
  fails(req({ ...web, url: "https://www.zhihu.com/answer/456?q=中文" }), "url", "not ASCII");
  fails(req({ ...web, url: "https://www.zhihu.com/answer/456? x" }), "url", "a space");
  fails(req({ ...web, url: 456 }), "url");
  fails(req({ ...web, url: "https://www.zhihu.com/answer/0" }), "url", "zeros only");
  assert.equal(req({ ...web, url: "https://www.zhihu.com/answer/0456" }).key, "zhihu:answer:456", "leading zeros");
  // The longest submit the checks let through, every part at its longest in JSON, fits the body limit: an address of
  // LIMITS.postUrl characters each escaped (a quotation mark), a token of LIMITS.token the same, an excerpt of
  // excerptMax characters of four bytes and the rest of excerptChars white space of three (U+3000), lines and all,
  // and the longest model name and version.
  {
    const link = "https://www.zhihu.com/answer/" + "9".repeat(24) + "?";
    const url = link + '"'.repeat(R.LIMITS.postUrl - link.length), token = '"'.repeat(R.LIMITS.token);
    // 12 lines of 25 four-byte characters, white space between them: 300 + 289 + 11 line breaks = 600 characters.
    const text = Array.from({ length: R.LIMITS.excerptLines }, (_, i) => "\u{1F600}".repeat(13) + "\u3000".repeat(i < 11 ? 24 : 25) + "\u{1F600}".repeat(12)).join("\n");
    const kept = R.checkExcerpt(text);
    assert.equal(kept.ok, true, "the longest excerpt passes");
    assert.deepEqual([R.excerptLength(kept.text), Array.from(kept.text).length, R.excerptLines(kept.text), R.byteLength(kept.text)],
      [R.LIMITS.excerptMax, R.LIMITS.excerptChars, R.LIMITS.excerptLines, 300 * 4 + 289 * 3 + 11]);
    const body = { op: "submit", src: "ext", url, text: kept.text, vid, token, xb: "v1", s: 100, sc: "excerpt", m: "m".repeat(80), x: "9999.99999.99999.99999" };
    const raw = JSON.stringify(body);
    assert.ok(R.MODEL_RE.test(body.m) && R.VERSION_RE.test(body.x) && R.TOKEN_RE.test(token) && R.postFromUrl(url));
    assert.ok(R.byteLength(raw) <= R.LIMITS.body, `${R.byteLength(raw)} bytes within ${R.LIMITS.body}`);
    const r = R.checkRequest(raw);
    assert.equal(r.ok ? "ok" : r.code, R.knownBuild(body.m, body.x) ? "ok" : "build", "every check up to the build passes: the size is not what refuses it");
    // A bound worked out, not only one example: each part at most its limit times the longest JSON form of a character.
    const parts = R.LIMITS.postUrl * 2 + R.LIMITS.token * 2 + R.LIMITS.excerptMax * 4 + (R.LIMITS.excerptChars - R.LIMITS.excerptMax) * 3 + 80 + 22 + 22 + 7 + 3 + 3 + 2;
    const keys = JSON.stringify({ op: "", src: "", url: "", text: "", vid: "", token: "", xb: "", s: 0, sc: "", m: "", x: "" }).length;
    assert.ok(parts + keys <= R.LIMITS.body, `${parts + keys} bytes at most, within ${R.LIMITS.body}`);
  }
  fails(R.checkRequest("[]"), "invalid");
  fails(R.checkRequest(null), "invalid");
  fails(req({ op: "export" }), "invalid");
  assert.deepEqual(req({ op: "pass", vid, token, xb: "v1" }), { ok: true, op: "pass", vid, token });
  fails(req({ op: "pass", vid, token, xb: "v1", cdata: "x" }), "invalid");
  const vote = { op: "vote", key: "zhihu:answer:456", vid, pass, pick: "h", xb: "v1" };
  assert.deepEqual(req(vote), { ok: true, op: "vote", key: "zhihu:answer:456", vid, pass, pick: "h" });
  const prev = { pick: "h", ut: "2026-12-20T08:00:00.123456Z", rc: "a".repeat(64) };
  assert.deepEqual(req({ ...vote, pick: "a", prev }).prev, prev);
  assert.equal(req({ ...vote, pick: null, prev }).ok, true, "withdraw");
  assert.equal(req({ ...vote, pick: "h", prev: { ...prev, pick: null } }).ok, true, "vote again after a withdrawal");
  fails(req({ ...vote, prev }), "invalid", "the same pick again");
  fails(req({ ...vote, pick: "x" }), "invalid");
  fails(req({ ...vote, key: "douban:movie:1" }), "invalid");
  fails(req({ ...vote, pass: "bad" }), "invalid");
  fails(req({ ...vote, pick: "a", prev: { ...prev, rc: "A".repeat(64) } }), "invalid");
  fails(req({ ...vote, pick: "a", prev: { ...prev, ut: "yesterday" } }), "invalid");
  fails(req({ ...vote, pick: "a", prev: { ...prev, extra: 1 } }), "invalid");
  // A first vote without a pass brings a Turnstile token in its place (ACTIONS.vote): one or the other, never both.
  const { pass: _, ...noPass } = vote;
  assert.deepEqual(req({ ...noPass, token }), { ok: true, op: "vote", key: "zhihu:answer:456", vid, token, pick: "h" });
  assert.deepEqual(req({ ...noPass, token, pick: "a", prev }).prev, prev, "a vote changed from a receipt kept from an earlier pass");
  fails(req({ ...vote, token }), "invalid", "a pass and a token");
  fails(req(noPass), "invalid", "neither");
  fails(req({ ...noPass, token: "" }), "invalid");
  fails(req({ ...noPass, token: "a b" }), "invalid");
  fails(req({ ...noPass, token: 7 }), "invalid");
  assert.equal(R.ACTIONS.vote, "appeals_vote");
  assert.equal(new Set(Object.values(R.ACTIONS)).size, Object.keys(R.ACTIONS).length, "an action for each kind of token");
  const report = { op: "report", key: "bili:video:BV1xx411c7mD", vid, token, why: "spam", xb: "v1" };
  assert.deepEqual(req(report), { ok: true, op: "report", key: report.key, vid, token, why: "spam" });
  assert.deepEqual(req({ ...report, why: "mismatch", part: "ext" }).part, "ext");
  fails(req({ ...report, why: "mismatch" }), "invalid", "which excerpt");
  fails(req({ ...report, part: "ext" }), "invalid", "a part only with mismatch");
  fails(req({ ...report, why: "other" }), "invalid", "no 「其他」");
  fails(req({ ...report, note: "说明" }), "invalid", "no note (decision 11)");
  assert.equal(R.byteLength("人乎a"), 7);
}

// 13. The public claim: a Firestore document as the page reads it directly, and the endpoint's answer.
{
  const doc = {
    name: "projects/zhihuman-review/databases/(default)/documents/claims/douban%3Awww%3A17948149",
    fields: {
      p: { stringValue: "douban" }, t: { stringValue: "www" }, id: { stringValue: "17948149" }, t0: { stringValue: "movie" },
      status: { stringValue: "open" }, vis: { booleanValue: true }, at: { integerValue: "1797696000000" }, nsub: { integerValue: "3" },
      h: { integerValue: "12" }, a: { integerValue: "7" }, n: { integerValue: "19" },
      xe: { mapValue: { fields: { text: { stringValue: "扩展取出的摘录" }, s: { integerValue: "82" }, sc: { stringValue: "head" }, m: { stringValue: R.MIN_BUILDS[0].m }, v: { stringValue: "0.23.0" }, at: { integerValue: "1797696000000" } } } },
      xh: { arrayValue: { values: [{ stringValue: "web" }] } },
      rep: { integerValue: "2" }, kept: { booleanValue: true },
    },
    createTime: "2026-12-20T08:00:00Z", updateTime: "2026-12-21T08:00:00Z",
  };
  const claim = R.claimFromDoc(doc);
  assert.deepEqual(claim, { key: "douban:www:17948149", p: "douban", t: "www", id: "17948149", t0: "movie", at: 1797696000000, nsub: 3, h: 12, a: 7, n: 19,
    xe: { text: "扩展取出的摘录", s: 82, sc: "head", m: R.MIN_BUILDS[0].m, v: "0.23.0", at: 1797696000000 }, xh: ["web"] });
  assert.deepEqual(R.publicClaim(claim), claim, "the endpoint's claim passes as it is");
  assert.equal(R.claimFromDoc({ ...doc, fields: { ...doc.fields, vis: { booleanValue: false } } }), null);
  assert.equal(R.claimFromDoc({ ...doc, fields: { ...doc.fields, status: { stringValue: "hidden" } } }), null);
  assert.equal(R.claimFromDoc({ ...doc, name: doc.name.replace("www", "movie") }), null, "not an appeal key");
  assert.equal(R.claimFromDoc({ ...doc, name: doc.name + "%E0%A4%A" }), null, "a broken name");
  assert.equal(R.claimFromDoc({ ...doc, fields: { ...doc.fields, p: { stringValue: "zhihu" } } }), null);
  assert.equal(R.claimFromDoc({ ...doc, fields: { ...doc.fields, xe: { mapValue: { fields: { text: { stringValue: "x" } } } } } }), null);
  assert.equal(R.claimFromDoc({ ...doc, fields: { ...doc.fields, h: { integerValue: "-1" } } }), null);
  assert.equal(R.publicClaim({ ...claim, key: "zhihu:answer:1", p: "zhihu", t: "answer", id: "1", t0: "movie" }), null);
  assert.equal(R.claimDocUrl("douban:www:17948149"), "https://firestore.googleapis.com/v1/projects/zhihuman-review/databases/(default)/documents/claims/douban%3Awww%3A17948149");
  assert.equal(R.claimDocUrl("zhihu:answer:1", "AIzaSyDUMMYDUMMYDUMMYDUMMYDUMMYDUMMY12"), "https://firestore.googleapis.com/v1/projects/zhihuman-review/databases/(default)/documents/claims/zhihu%3Aanswer%3A1?key=AIzaSyDUMMYDUMMYDUMMYDUMMYDUMMYDUMMY12");
  assert.equal(R.claimDocUrl("douban:movie:1"), null);
  assert.equal(R.fromFirestore({ integerValue: "9007199254740993" }), null);
  assert.equal(R.boardDocUrl(), "https://firestore.googleapis.com/v1/projects/zhihuman-review/databases/(default)/documents/pub/board");
  assert.deepEqual(R.boardFromDoc({ name: "x", fields: { paused: { booleanValue: true } } }), { paused: true });
  assert.deepEqual(R.boardFromDoc({ name: "x", fields: { paused: { stringValue: "true" } } }), { paused: false });
  assert.deepEqual(R.boardFromDoc(null), { paused: false });
  assert.equal(R.scoreLine(claim.xe), "提交人的人乎扩展测得：82% AI（模型 " + R.MIN_BUILDS[0].m + "，扩展 0.23.0；只测了开头）");
  assert.equal(R.scoreLine({ s: 5, sc: "full", m: "m", v: "0.23.0" }), "提交人的人乎扩展测得：5% AI（模型 m，扩展 0.23.0）");
  assert.equal(R.scoreLine({ s: 60, sc: "excerpt", m: "m", v: "0.23.0" }), "提交人的人乎扩展测得：60% AI（模型 m，扩展 0.23.0；只测了折叠摘要）");
  assert.equal(R.dayOf(1797696000000), "2026-12-20");
  assert.equal(R.dayOf(Date.UTC(2026, 11, 20, 16, 30)), "2026-12-21", "Beijing time");
  assert.equal(R.FIREBASE_PROJECT, "zhihuman-review");
}

// 14. Fixed text, word for word, and no word that rates a post outside the fixed negations.
assert.equal(R.TEXT.consent, "继续即表示同意：人机验证由 Cloudflare, Inc.（美国）提供，它会收到你的 IP 地址和浏览器信息；你提交的内容和投票存放在 Google LLC（美国）的服务器上，由人乎用于申诉公示。");
assert.equal(R.TEXT.consentAgree, "同意并继续"); assert.equal(R.TEXT.consentDecline, "不同意");
assert.equal(R.TEXT.disclaimer, "这是读者凭感觉的投票，不是鉴定。人乎不评价、不建议、不下结论；票数不说明作者是否用了 AI，也不改变人乎的检测结果。");
assert.equal(R.TEXT.sourceExt, "提交时附带：人乎扩展从原文取出并测得（本站无法核对）");
assert.equal(R.TEXT.sourceWeb, "提交人粘贴，未核对原文");
assert.equal(R.TEXT.gone, "这条申诉已由维护者删除。");
assert.equal(R.TEXT.hidden, "这条申诉被多位读者举报，已暂时隐藏，等待维护者处理。");
assert.equal(R.TEXT.none, "这篇帖子还没有人申诉。");
assert.equal(R.TEXT.paused, "申诉公示暂时停止显示，请稍后再来。");
assert.equal(R.TEXT.badAddress, "这不是一个有效的申诉地址");
assert.equal(R.TEXT.lede, "觉得人乎把一篇帖子误判成了 AI？可以把它放到这里，请读者凭感觉投票。人乎不评价、不下结论，也不会因为投票结果改变检测。");
assert.equal(R.TEXT.turnstileError, "人机验证暂时不可用，请稍后再试。");
assert.equal(R.TEXT.boardPageTitle, "申诉公示 · 人乎（ZhiHuman）");
assert.equal(R.TEXT.claimPageTitle, "申诉 · 人乎（ZhiHuman）");
assert.equal(R.TEXT.appealedTip, "看读者的申诉和投票");
assert.equal(R.TEXT.appealButton, "认为误报？去申诉");
assert.equal(R.TEXT.noExcerpt, "认为误报？到网站表单申诉");
assert.deepEqual(R.TEXT.picks, { h: "像人写", a: "像 AI" });
assert.deepEqual(R.TEXT.sorts, { few: "票数最少", new: "最新", most: "票数最多" });
assert.equal(R.TEXT.rules.length, 6);
assert.equal(R.TEXT.rules[2], "扩展一键提交的摘录，固定从扩展检测所用正文的开头取，不超过 300 字，在句末截断；开头有无法通过自动检查的内容时，从下一句起取。这个取法与分数无关。网站表单的摘录由提交人自己粘贴。本站都无法核对摘录是否与原文一致，请点原文链接自己看。");
assert.equal(R.TEXT.rules[4], "人乎不评价、不建议、不下结论；票数不说明作者是否用了 AI，也不改变人乎的检测结果。");
// The other rules, word for word too (the board shows all six).
assert.equal(R.TEXT.rules[0], "什么可以申诉：知乎回答、专栏文章，B 站视频，豆瓣影评、书评、乐评、长评。不论人乎给它打了多少分。");
assert.equal(R.TEXT.rules[1], "提交是匿名的，提交人不写任何文字。每条申诉最多显示两段摘录（人乎扩展一键提交的一段、网站表单提交的一段），每段不超过 300 字，附原文链接。");
assert.equal(R.TEXT.rules[3], "投票只有「像人写」「像 AI」两个选项，每个浏览器每条一票，可以改，也可以撤回。投票永久开放，结果公开。");
assert.equal(R.TEXT.rules[5], "作者要求删除的：只有内容违法或侵犯权利、并经维护者确认时才删除。其他情况不删除，作者可以和其他读者一样投票。");
// Readers are not told when a report hides something or what happens after (owner's decision of 2026-12-16): no
// fixed text names a number of reports, hiding on its own, or reports that go to the maintainers only.
for (const [k, v] of Object.entries(R.TEXT)) for (const t of [v].flat()) if (typeof t === "string") {
  assert.ok(!/\d\s*(个|位)?(不同的)?(浏览器|读者|人)举报|[两三四五]个(不同的)?(浏览器|读者)|自动隐藏|只交给维护者|不经人工审核/.test(t), "TEXT." + k + " states how reports are handled: " + t);
}
assert.equal(R.TEXT.appealGoTip, "打开人乎网站的提交页：先给你看将要发送的帖子链接、开头一段摘录和分数，你确认后才会发送");
assert.equal(R.fill(R.TEXT.merged, { n: 3 }), "这篇帖子已经有人申诉过，你的申诉已并入（共 3 次）。");
assert.equal(R.fill(R.TEXT.total, { h: 12, a: 7, n: 19 }), "像人写 12 · 像 AI 7 · 共 19 票");
assert.equal(R.fill("{n} {x}", { n: 1 }), "1 {x}");
assert.deepEqual(R.REPORT_REASONS, { illegal: "违法", infringe: "侵犯著作权或其他权利", personal: "泄露个人信息", harass: "骚扰或人身攻击", spam: "垃圾信息", mismatch: "摘录不是原文或与原文不符" });
assert.deepEqual(R.PARTS, { ext: "扩展一键的摘录", web: "网站表单的摘录" });
assert.deepEqual(R.DELETE_REASONS, ["illegal", "infringe", "personal", "spam"]);
// Every error code has its sentence; the endpoint's codes are these and no others.
const CODES = ["invalid", "chars", "length", "url", "link", "personal", "build", "notAccepted", "already", "verify", "quota", "hot", "frozen", "paused", "busy", "notfound", "stale", "unavailable", "network"];
assert.deepEqual(Object.keys(R.ERRORS).sort(), CODES.slice().sort());
assert.equal(R.errorText("chars"), "含有不可见或特殊字符，请删去（部分表情符号也含这类字符，例如 FE0F、零宽连接符）");
assert.equal(R.errorText("url"), "只收知乎回答或专栏、B 站视频、豆瓣评论的帖子地址；短链请先在浏览器里打开，再复制地址栏里的地址。");
assert.equal(R.errorText("already"), "你已经申诉过这篇");
assert.equal(R.errorText("already", "report"), "你已经举报过这条申诉");
assert.equal(R.errorText("hot"), "这条申诉这一小时的投票太多了，请稍后再来");
assert.equal(R.errorText("stale"), "请从第一页重新浏览");
assert.equal(R.errorText("notfound", "claim"), "这不是一个有效的申诉地址");
// Every sentence, word for word.
assert.deepEqual(R.ERRORS, {
  invalid: "提交的内容格式不对，请刷新页面后再试。",
  chars: "含有不可见或特殊字符，请删去（部分表情符号也含这类字符，例如 FE0F、零宽连接符）",
  length: "摘录去掉空白后要有 20 到 300 字，最多 12 行。",
  url: "只收知乎回答或专栏、B 站视频、豆瓣评论的帖子地址；短链请先在浏览器里打开，再复制地址栏里的地址。",
  link: "摘录里不能有网址。",
  personal: "摘录里不能有手机号、身份证号或邮箱。",
  build: "当前模型或扩展版本不支持一键申诉，可以改用网站表单提交。",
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
});
assert.equal(R.errorText("no-such-code"), R.ERRORS.invalid);
assert.equal(R.errorText("constructor"), R.ERRORS.invalid);
// Red line 1.
assert.deepEqual(R.BANNED, ["已核验", "已认证", "判定", "鉴定", "认定", "结论", "结案", "多数认为", "读者认定", "官方", "多数"]);
const words = (o) => (typeof o === "string" ? [o] : Array.isArray(o) ? o.flatMap(words) : o && typeof o === "object" ? Object.values(o).flatMap(words) : []);
for (const t of words([R.TEXT, R.ERRORS, R.REPORT_REASONS, R.PARTS])) assert.deepEqual(R.bannedIn(t), [], t);
assert.deepEqual(R.bannedIn(SOURCE), [], "the file holds no such word outside the fixed negations");
assert.deepEqual(R.bannedIn("申诉的" + R.BANNED[5] + "：像 AI"), [R.BANNED[5]]);
assert.deepEqual(R.bannedIn(R.TEXT.disclaimer + R.TEXT.lede), []);
// And none of the words the extension's tests look for (src/ must not hold them).
for (const w of ["已核验", "已人工核验", "核验名单"]) assert.ok(!SOURCE.includes(w), w);

// 15. Limits and constants the pages and the endpoint share.
assert.deepEqual([R.LIMITS.body, R.LIMITS.excerptMin, R.LIMITS.excerptMax, R.LIMITS.excerptLines, R.LIMITS.page, R.LIMITS.pages, R.LIMITS.mine, R.LIMITS.passHours, R.LIMITS.passVotes], [8192, 20, 300, 12, 20, 10, 500, 2, 30]);
assert.deepEqual([R.LIMITS.url, R.LIMITS.postUrl, R.LIMITS.token, R.LIMITS.excerptChars, R.LIMITS.handoff], [2048, 512, 2048, 600, 8000]);
assert.equal(R.HOURLY.claim + R.HOURLY.list + R.HOURLY.pass + R.HOURLY.vote + R.HOURLY.submitFetch + R.HOURLY.reportFetch, R.HOURLY.external);
assert.equal(R.HOURLY.external + R.HOURLY.maintain, R.HOURLY.total);
assert.ok((R.HOURLY.total + 625) * 24 <= 20000 - 1160, "with the collector's 625 an hour, within the account's 20,000 a day less the reserve");
assert.equal(R.HOURLY.submitFetch, R.HOURLY.submit * 3); assert.equal(R.HOURLY.reportFetch, R.HOURLY.report * 2);
assert.deepEqual(R.STORAGE, { sort: "zh-appeals-sort", consent: "zh-appeals-consent", consentValue: "v1", vid: "zh-appeals-vid", mine: "zh-appeals-mine", pass: "zh-appeals-pass" });
assert.deepEqual(R.LIST, { sorts: ["few", "new", "most"], sort: "few" });
assert.equal(R.SITE, "https://zhihuman.web.app");

console.log("appeal rules: ok");
