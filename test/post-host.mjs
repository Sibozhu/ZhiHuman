// The model host's part of a post record (src/feed.js): the page says what it shows, the host adds what the model
// found and never takes that from the page. No record for a cache hit, a first-part result, a private window, a
// request for sentences, or while the reader does not share post records.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { countTextChars } from "../src/text_length.js";
import { validRecord } from "../src/post_record.js";

let passed = 0; const ok = (name) => { passed++; console.log(`ok - ${name}`); };
let onConnect = null;
globalThis.chrome = { runtime: { onConnect: { addListener: (fn) => { onConnect = fn; } } }, tabs: { query: async () => [] } };
const { initFeed, hostRecord, textFingerprint } = await import("../src/feed.js");
const tick = () => new Promise((r) => setTimeout(r, 0));
const DAY = 86400000, today = () => Math.floor(Date.now() / DAY);
const sentence = "这是一段用来测试的中文,讲的是图书馆每天早上开门以后的事情。";
const short = (c) => [`${c}${sentence}`.repeat(14)];                                   // one chunk
const long = (c) => Array.from({ length: 12 }, () => `${c}${sentence}`.repeat(6));     // three chunks
// The fingerprint, worked out here without the extension's own SHA-256.
const fp = (paragraphs) => createHash("sha256").update(paragraphs.join("").replace(/\s+/g, "")).digest("hex").slice(0, 24);

function setup({ name, platform, scoreIdentity = null, remember = null, staged = true } = {}) {
  const posted = [], records = [], acts = [], usage = [], signals = []; let sharing = true;
  const feed = initFeed({ name, jobPrefix: `${platform}:`, staged, restDelayMs: 0, ensureWorker: async () => {}, postToWorker: (m) => posted.push(m), bilingual: true, scoreIdentity, remember,
    chunkStats: (r) => ({ chars: r.chars, weakChars: r.weak, strongChars: 0, sents: 2, flagged: 0, strong: 0 }), thresholds: () => ({ ai: 0.5, token: 0.4, strong: 0.8 }),
    isEnabled: () => true, onUsage: (n, pct, full) => { usage.push(n); if (full) signals.push(pct); }, platform, posts: () => sharing, onPost: (r) => records.push(r), onAct: (...a) => acts.push(a) });
  const connect = (incognito = false) => { const sent = []; let listener = null, gone = null;
    onConnect({ name, sender: { tab: { id: 1, incognito } }, postMessage: (m) => sent.push(m), onMessage: { addListener: (fn) => { listener = fn; } }, onDisconnect: { addListener: (fn) => { gone = fn; } } });
    return { sent, say: (m) => listener(m), close: () => gone(), results: () => sent.filter((m) => m.type === "result") }; };
  // The worker answers the job last posted. A fifth of every chunk is flagged, so the score is 20.
  const work = (truncated = false) => { const job = posted.at(-1); job.chunks.forEach((c, i) => feed.onWorkerMessage({ type: "chunk", job: job.job, index: i, ms: 1, result: { truncated, chars: c.length, weak: c.length / 5, pAi: 0.1, bodyTokens: 500, tokens: 512, sentences: [] } })); feed.onWorkerMessage({ type: "done", job: job.job }); };
  const finish = async () => { await tick(); while (feed.pending) { work(); await tick(); } };
  return { feed, posted, records, acts, usage, signals, connect, work, finish, share: (on) => { sharing = on; feed.setEnabled(); } };
}
const zhihuPage = (id, more = {}) => ({ p: "zhihu", t: "answer", id: String(id), title: "一个问题", author: { id: "someone", name: "某人" }, n: { like: 12000 }, approx: ["like"], scope: "full", where: "list", ...more });

{
  const h = setup({ name: "zhihu-feed", platform: "zhihu" });
  h.share(false);
  const reader = h.connect();
  for (const [i, sc] of ["head", "excerpt", undefined, "full", "full"].entries()) {
    reader.say({ type: "score", key: "k" + i, paragraphs: short("甲" + i), sc });
    await tick();
    h.work(i === 3);
  }
  assert.equal(h.usage.length, 5);
  assert.deepEqual(h.signals, [20]);
  assert.deepEqual(h.records, []);
  ok("only confirmed full results without truncation contribute a local bin, even with sharing off");
}

{ // A finished job can still cover only a prefix. Neither half is enough alone.
  const h = setup({ name: "zhihu-feed", platform: "zhihu" }), p = h.connect();
  for (const [i, [sc, page, cut]] of [
    ["head", {}], ["excerpt", {}], [undefined, {}], ["full", {}, true],
    ["full", {scope:"head"}], ["full", {scope:"excerpt"}],
    ["full", {x:{truncated:true}}], ["full", {total:9000}]
  ].entries()) {
    const key = "answer:" + i;
    p.say({type:"score", key, paragraphs:short("甲"+i), sc});
    await tick(); h.work(cut);
    p.say({type:"post",key,page:zhihuPage(i,page)});
    assert.equal(h.records.length,0, "unconfirmed or partial result " + i);
  }
  const key="answer:10";
  p.say({type:"score",key,paragraphs:short("首"),sc:"head"}); await h.finish();
  p.say({type:"post",key,page:zhihuPage(10,{scope:"head"})});
  p.say({type:"score",key,paragraphs:long("全"),sc:"full"}); await h.finish();
  p.say({type:"post",key,page:zhihuPage(10)});
  assert.deepEqual(h.records.map(r=>[r.id,r.scope]),[["10","full"]]);
  assert.equal(p.results().filter(r=>!r.partial).length,10);
  ok("prefix and truncated outputs stay local, a subsequent whole score can be shared");
}

{ // The record itself.
  const fact = { s: 37, c: 500, sents: 9, fp: "ab".repeat(12) }, now = Date.UTC(2026, 11, 15, 12);
  assert.deepEqual(hostRecord(zhihuPage(1), fact, now), { ...zhihuPage(1), s: 37, c: 500, sents: 9, fp: "ab".repeat(12), day: Math.floor(now / DAY) });
  // What only the host knows is the host's, whatever the page sent; what the contract does not know is not taken.
  const forged = hostRecord({ ...zhihuPage(1), s: 99, c: 1, sents: 1, fp: "f".repeat(24), day: 1, b: 3, text: "正文", url: "https://example.invalid/" }, fact, now);
  assert.deepEqual(forged, { ...zhihuPage(1), s: 37, c: 500, sents: 9, fp: "ab".repeat(12), day: Math.floor(now / DAY) });
  assert.deepEqual(Object.keys(hostRecord(zhihuPage(1, { total: 9000, scope: "head", act: "folded" }), fact, now)).sort(), ["act", "approx", "author", "c", "day", "fp", "id", "n", "p", "s", "scope", "sents", "t", "title", "total", "where"]);
  assert.equal(hostRecord(zhihuPage(1, { total: 499, scope: "head" }), fact, now).total, undefined, "a whole text shorter than what was scored says nothing");
  assert.equal(hostRecord(zhihuPage(1), { ...fact, sents: 0 }, now).sents, undefined);
  for (const bad of [null, "page", [], zhihuPage("x"), zhihuPage(1, { title: "长".repeat(121) }), zhihuPage(1, { n: { like: -1 } }), zhihuPage(1, { p: "weibo" }), { p: "zhihu", t: "answer", id: "1" }])
    assert.equal(hostRecord(bad, fact, now), null);
  assert.equal(hostRecord(zhihuPage(1), { ...fact, c: 200001 }, now), null, "a text above the ceiling of the counts makes no record");
  // The fingerprint: the same words give the same one however they are spaced or split, other words another.
  const words = "甲".repeat(30) + sentence;
  assert.equal(textFingerprint(words), fp([words]));
  assert.equal(textFingerprint(` ${words.slice(0, 10)}\n\n${words.slice(10, 20)}　\t${words.slice(20)} `), textFingerprint(words));
  assert.notEqual(textFingerprint(words + "。"), textFingerprint(words));
  assert.match(textFingerprint(words), /^[0-9a-f]{24}$/);
  ok("a record is the page's part plus the host's facts; the fingerprint ignores white space only");
}

{ // 知乎: whole results only, once each, with the host's numbers.
  const h = setup({ name: "zhihu-feed", platform: "zhihu" }), p = h.connect(), secret = h.connect(true);
  assert.deepEqual([p.sent[0].type, p.sent[0].posts, secret.sent[0].posts], ["hello", true, false], "a private window is never told to send");
  const text = short("a");
  p.say({ type: "score", sc: "full", key: "answer:1", paragraphs: text, meta: {} }); await h.finish();
  assert.deepEqual(p.results().map((m) => [m.key, !!m.partial, !!m.cached, m.result.pct]), [["answer:1", false, false, 20]]);
  assert.deepEqual(h.records, [], "nothing until the page says what it shows");
  p.say({ type: "post", key: "answer:1", page: zhihuPage(1, { s: 99, text: "正文" }) });
  const expected = { ...zhihuPage(1), s: 20, c: countTextChars(text.join("\n")), sents: 2, fp: fp(text), day: today() };
  assert.deepEqual(h.records, [expected]);
  assert.ok(validRecord(h.records[0]));
  p.say({ type: "post", key: "answer:1", page: zhihuPage(1) });
  assert.equal(h.records.length, 1, "one record per result");
  // Asked again: the host has the result already. No new detection, no record.
  p.say({ type: "score", sc: "full", key: "answer:1", paragraphs: text, meta: {} }); await tick();
  assert.equal(p.results().at(-1).cached, true);
  p.say({ type: "post", key: "answer:1", page: zhihuPage(1) });
  assert.equal(h.records.length, 1, "a cache hit makes no record");
  // The same words spaced and split differently are another detection with the same fingerprint; other words are not.
  const respaced = [` ${text[0].slice(0, 300)}  `, `${text[0].slice(300)}　`];
  p.say({ type: "score", sc: "full", key: "answer:2", paragraphs: respaced, meta: {} }); await h.finish();
  p.say({ type: "post", key: "answer:2", page: zhihuPage(2) });
  p.say({ type: "score", sc: "full", key: "answer:3", paragraphs: short("b"), meta: {} }); await h.finish();
  p.say({ type: "post", key: "answer:3", page: zhihuPage(3) });
  assert.deepEqual(h.records.map((r) => r.id), ["1", "2", "3"]);
  assert.equal(h.records[1].fp, expected.fp); assert.notEqual(h.records[2].fp, expected.fp);
  // A long text: its first part is shown early, and only the whole result makes a record, about the whole text.
  const whole = long("c");
  p.say({ type: "score", sc: "full", key: "answer:4", paragraphs: whole, meta: {} }); await tick(); h.work(); await tick();
  assert.equal(p.results().at(-1).partial, true);
  p.say({ type: "post", key: "answer:4", page: zhihuPage(4) });
  assert.equal(h.records.length, 3, "a first-part result makes no record");
  await h.finish();
  assert.deepEqual([p.results().at(-1).key, !!p.results().at(-1).partial], ["answer:4", false]);
  p.say({ type: "post", key: "answer:4", page: zhihuPage(4) });
  assert.deepEqual([h.records.length, h.records[3].c, h.records[3].fp, h.records[3].total, h.records[3].sents], [4, countTextChars(whole.join("\n")), fp(whole), undefined, 6]);
  // The page must be talking about the post it asked to have scored, on this platform.
  p.say({ type: "score", sc: "full", key: "answer:5", paragraphs: short("d"), meta: {} }); await h.finish();
  p.say({ type: "post", key: "answer:5", page: zhihuPage(6) });
  p.say({ type: "post", key: "answer:5", page: zhihuPage(5) });
  p.say({ type: "score", sc: "full", key: "answer:6", paragraphs: short("e"), meta: {} }); await h.finish();
  p.say({ type: "post", key: "answer:6", page: { p: "douban", t: "movie", id: "6", scope: "full", where: "list" } });
  p.say({ type: "score", sc: "full", key: "answer:7", paragraphs: short("f"), meta: {} }); await h.finish();
  p.say({ type: "post", key: "answer:7", page: zhihuPage(7, { title: "长".repeat(121) }) });
  p.say({ type: "post", key: "answer:8", page: zhihuPage(8) });
  p.say({ type: "post", key: 5, page: zhihuPage(5) }); p.say({ type: "post" });
  assert.equal(h.records.length, 4, "another post, another platform, a page part the contract refuses, a key never scored: no record, and the facts are used up");
  // A private window: scored, shown, never recorded, never counted.
  const counted = h.usage.length;
  secret.say({ type: "score", sc: "full", key: "answer:9", paragraphs: short("g"), meta: {} }); await h.finish();
  assert.equal(secret.results().length, 1);
  secret.say({ type: "post", key: "answer:9", page: zhihuPage(9) });
  assert.deepEqual([h.records.length, h.usage.length], [4, counted]);
  // The reader asked for a card's sentences: that is not a detection.
  p.say({ type: "detail", key: "answer:10", paragraphs: short("h"), meta: {} }); await h.finish();
  assert.equal(p.sent.at(-1).type, "detail");
  p.say({ type: "post", key: "answer:10", page: zhihuPage(10) });
  assert.equal(h.records.length, 4);
  // Two tabs showing the same answer share one detection; each may say what it shows (the queue keeps one per post).
  const tab = h.connect(), same = short("i");
  p.say({ type: "score", sc: "full", key: "answer:11", paragraphs: same, meta: {} }); tab.say({ type: "score", sc: "full", key: "answer:11", paragraphs: same, meta: {} }); await h.finish();
  p.say({ type: "post", key: "answer:11", page: zhihuPage(11) }); tab.say({ type: "post", key: "answer:11", page: zhihuPage(11, { where: "page" }) });
  assert.deepEqual(h.records.slice(4).map((r) => [r.id, r.where]), [["11", "list"], ["11", "page"]]);
  // What the reader did afterwards.
  p.say({ type: "post-act", post: "zhihu:answer:11", act: "expanded" });
  p.say({ type: "post-act", post: "zhihu:answer:11", act: "folded" });
  p.say({ type: "post-act", post: "bili:video:BV1xx411c7mD", act: "clicked" });
  p.say({ type: "post-act", post: 11, act: "clicked" });
  secret.say({ type: "post-act", post: "zhihu:answer:11", act: "clicked" });
  assert.deepEqual(h.acts, [["zhihu:answer:11", "expanded"]]);
  // The reader stops sharing: pages are told, and a result that was waiting for its page part is forgotten. Two
  // results wait. The page part of the first arrives while sharing is off, which uses its facts up either way;
  // nothing is said about the second until sharing is on again, so only the forgetting stands between it and a record.
  p.say({ type: "score", sc: "full", key: "answer:12", paragraphs: short("j"), meta: {} }); await h.finish();
  p.say({ type: "score", sc: "full", key: "answer:15", paragraphs: short("m"), meta: {} }); await h.finish();
  h.share(false);
  assert.deepEqual([p.sent.at(-1).type, p.sent.at(-1).posts], ["enabled", false]);
  p.say({ type: "post", key: "answer:12", page: zhihuPage(12) });
  p.say({ type: "post-act", post: "zhihu:answer:11", act: "clicked" });
  h.share(true);
  assert.equal(p.sent.at(-1).posts, true);
  p.say({ type: "post", key: "answer:12", page: zhihuPage(12) });
  p.say({ type: "post", key: "answer:15", page: zhihuPage(15) });
  assert.equal(h.records.length, 6, "what was scored before the reader stopped sharing makes no record after sharing is on again");
  p.say({ type: "score", sc: "full", key: "answer:13", paragraphs: short("k"), meta: {} }); await h.finish();
  h.share(false);
  p.say({ type: "score", sc: "full", key: "answer:14", paragraphs: short("l"), meta: {} }); await h.finish();
  p.say({ type: "post", key: "answer:14", page: zhihuPage(14) });
  assert.deepEqual([h.records.length, h.acts.length], [6, 1], "nothing while off, nothing afterwards for what was scored before or while it was off");
  p.close(); tab.close(); secret.close();
  ok("zhihu: one record per whole result computed now; none for cache hits, first parts, private windows, sentences, or while off");
}

{ // B 站: a video is read by one tab. A second tab that asks for the same video rides along and gets no facts.
  const BV = "BV1xx411c7mD", page = (more = {}) => ({ p: "bili", t: "video", id: BV, title: "在家做面包", n: { view: 120000, like: 0 }, x: { subtitle: "asr" }, scope: "full", where: "list", ...more });
  const h = setup({ name: "bili-feed", platform: "bili", remember: { load: () => ({}), put: () => {}, clear: () => {}, statusTtlMs: 1e9 } });
  const reader = h.connect(), rider = h.connect(), text = short("v");
  reader.say({ type: "score", sc: "full", key: `bili:${BV}`, paragraphs: text, meta: {} }); await tick();
  rider.say({ type: "score", sc: "full", key: `bili:${BV}`, paragraphs: text, meta: {} }); await h.finish();
  assert.equal(h.posted.length, 1, "scored once");
  assert.deepEqual([reader.results().length, rider.results().length], [1, 1]);
  rider.say({ type: "post", key: `bili:${BV}`, page: page({ title: "别的标题" }) });
  assert.deepEqual(h.records, []);
  reader.say({ type: "post", key: `bili:${BV}`, page: page({ where: "page" }) });
  assert.deepEqual(h.records, [{ ...page({ where: "page" }), s: 20, c: countTextChars(text.join("\n")), sents: 2, fp: fp(text), day: today() }]);
  reader.say({ type: "score", sc: "full", key: "bili:BV1xx411c7mE", paragraphs: short("w"), meta: {} }); await h.finish();
  reader.say({ type: "post", key: "bili:BV1xx411c7mE", page: page() });
  assert.equal(h.records.length, 1, "the record must name the video that was scored");
  reader.say({ type: "post-act", post: `bili:video:${BV}`, act: "clicked" });
  assert.deepEqual(h.acts, [[`bili:video:${BV}`, "clicked"]]);
  ok("bilibili: the tab that read the video makes the record");
}

{ // 豆瓣: results are shared by text, across cards and tabs.
  const page = (id, more = {}) => ({ p: "douban", t: "movie", id: String(id), title: "一部慢电影", author: { id: "viewer_a", name: "看电影的人" }, n: { like: 1203, comment: 0 }, x: { stars: 4, subject: "6078003" }, scope: "full", where: "list", ...more });
  const h = setup({ name: "douban-feed", platform: "douban", staged: false, scoreIdentity: (chunks, meta) => JSON.stringify([meta.scope, chunks]) });
  const p = h.connect(), secret = h.connect(true), text = long("r");
  p.say({ type: "score", sc: "full", key: "card-1", paragraphs: text, meta: { scope: "full" } }); await h.finish();
  p.say({ type: "post", key: "card-1", page: page(101, { act: "folded" }) });
  assert.deepEqual(h.records, [{ ...page(101, { act: "folded" }), s: 20, c: countTextChars(text.join("\n")), sents: 6, fp: fp(text), day: today() }]);
  // The review's own page, opened next: the same text, already scored.
  p.say({ type: "score", sc: "full", key: "page-1", paragraphs: text, meta: { scope: "full" } }); await tick();
  assert.equal(p.results().at(-1).cached, true);
  p.say({ type: "post", key: "page-1", page: page(101, { where: "page" }) });
  secret.say({ type: "score", sc: "full", key: "card-2", paragraphs: short("s"), meta: { scope: "full" } }); await h.finish();
  secret.say({ type: "post", key: "card-2", page: page(102) });
  p.say({ type: "score", sc: "excerpt", key: "card-3", paragraphs: short("t"), meta: { scope: "excerpt" } }); await h.finish();
  p.say({ type: "post", key: "card-3", page: zhihuPage(3) });
  assert.equal(h.records.length, 1);
  ok("douban: a record for the detection, none for its reuse, a private window or another platform's post");
}
console.log(`${passed} post record host tests passed`);
