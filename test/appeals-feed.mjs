// The extension's side of the appeals board (spec 12), in plain Node: no list stops a detection any more; the model
// host tells a card 「有人申诉」 in a message of its own; and what is no longer anywhere in the extension (the
// one-click appeal and what the background opens: test/appeals-open.mjs). Run after `npm run build`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { initFeed } from "../src/feed.js";
import { cardOffer } from "../src/appeal_offer.js";
import { createAppealsStore } from "../src/appeals_store.js";
import { createHash } from "node:crypto";
import { APPEALED, APPEALED_TIP, APPEAL_GO, APPEAL_GO_TIP } from "../src/badges.js";
import * as R from "../src/appeal_rules.js";

const ROOT = new URL("..", import.meta.url).pathname;
let passed = 0;
const ok = (name) => { passed++; console.log("ok  ", name); };
const tick = () => new Promise((r) => setTimeout(r, 0));
const later = async (n = 5) => { for (let i = 0; i < n; i++) await tick(); };

// ---- a model host with a stand-in worker, and pages connected to it ----
function host(options = {}) {
  let onConnect = null;
  globalThis.chrome = { runtime: { onConnect: { addListener: (fn) => { onConnect = fn; } } } };
  const posted = [];
  const feed = initFeed({
    ensureWorker: async () => {}, postToWorker: (m) => posted.push(m), thresholds: () => ({ ai: 0.5, token: 0.5, strong: 0.9 }),
    chunkStats: () => ({ chars: 100, weakChars: 20, strongChars: 0, sents: 4, flagged: 1, strong: 0 }), isEnabled: () => true, bilingual: true, ...options,
  });
  delete globalThis.chrome;
  const page = (name = options.name ?? "zhihu-feed") => {
    const sent = []; let listener = null, gone = null;
    const port = { name, sender: { tab: { id: 1, incognito: false } }, postMessage: (m) => sent.push(m),
      onMessage: { addListener: (fn) => { listener = fn; } }, onDisconnect: { addListener: (fn) => { gone = fn; } } };
    onConnect(port);
    return { sent, say: (m) => listener(m), close: () => gone(), of: (type) => sent.filter((m) => m.type === type) };
  };
  // Answers every score request the worker has been given.
  async function run() {
    // One job at a time: the next is handed to the worker once the last is done.
    for (let idle = 0; idle < 3;) {
      await later();
      const m = posted.shift();
      if (!m) { idle++; continue; }
      idle = 0;
      if (m.type !== "score") continue;
      m.chunks.forEach((_, index) => feed.onWorkerMessage({ type: "chunk", job: m.job, index, ms: 1, result: { bodyTokens: 50, pAi: 0.3, sentences: [] } }));
      feed.onWorkerMessage({ type: "done", job: m.job });
    }
  }
  return { feed, page, run, posted };
}
const text = (c = "甲") => [`${c}这是一段用来测试的中文回答，写得很长。`.repeat(20)];
const listed = (...keys) => ({ lookup: async (post) => { const k = R.appealKey(post); return keys.includes(k) ? R.reviewUrl(k) : null; } });
const zhihuAppeal = (key) => { const m = /^(answer|article):(\d{1,24})$/.exec(key); return m ? { p: "zhihu", t: m[1], id: m[2] } : null; };
const biliAppeal = (key) => { const m = /^bili:(BV[A-Za-z0-9]{10})$/.exec(key); return m ? { p: "bili", t: "video", id: m[1] } : null; };
const doubanAppeal = (_key, meta) => (typeof meta.url === "string" ? R.postFromUrl(meta.url) : null);

{ // Every post is scored: what the old allowlist matched on (a key, an author, a date, an address) changes nothing.
  const h = host({ appeals: listed("zhihu:answer:123456789"), appealPost: zhihuAppeal });
  const p = h.page();
  const metas = [{ author: "example-writer", published: "2019-05-01T08:00:00+08:00" }, { url: "https://blog.example.com/posts/1" }, {}, "not an object"];
  ["answer:123456789", "answer:555", "article:42", "answer:777"].forEach((key, i) => p.say({ type: "score", key, paragraphs: text(String(i)), meta: metas[i] }));
  await h.run();
  assert.deepEqual(p.of("result").map((m) => m.key), ["answer:123456789", "answer:555", "article:42", "answer:777"], "all four are scored");
  assert.equal(p.sent.filter((m) => m.type === "allow" || m.type === "skip" || m.type === "hold").length, 0, "none is skipped or labelled");
  ok("every post is scored: no key, author, date or address stops a detection, and nothing says a post was reviewed");
}

{ // 「有人申诉」: after the score, in a message of its own; the result is the same with or without it.
  const run = async (appeals) => {
    const h = host(appeals ? { appeals, appealPost: zhihuAppeal } : {});
    const p = h.page();
    p.say({ type: "score", key: "answer:1", paragraphs: text("甲") }); p.say({ type: "score", key: "answer:2", paragraphs: text("乙") });
    await h.run();
    // The same text again on the page (another card of the same answer): from the cache.
    p.say({ type: "score", key: "answer:1", paragraphs: text("甲") });
    await later();
    return p.sent;
  };
  const without = await run(null), withList = await run(listed("zhihu:answer:1"));
  const appeal = withList.filter((m) => m.type === "appeal");
  assert.deepEqual(appeal, [{ type: "appeal", key: "answer:1", link: "https://zhihuman.web.app/review/zhihu/answer/1" }, { type: "appeal", key: "answer:1", link: "https://zhihuman.web.app/review/zhihu/answer/1" }]);
  assert.deepEqual(withList.filter((m) => m.type !== "appeal"), without, "the scores and everything else are as without the list");
  const first = withList.findIndex((m) => m.type === "result" && m.key === "answer:1");
  assert.ok(withList.findIndex((m) => m.type === "appeal") > first, "told after the score");
  ok("「有人申诉」 comes after the score as a message of its own, for the cached result too; the results are unchanged");
}

{ // The list arrives after the cards were scored: they are told then. Cards in two tabs, one tab closed meanwhile.
  const month = { format: 1, month: "2026-12", h: [R.listHash("zhihu:answer:1")] };
  const files = { "/appeals/index.json": { format: 1, submit: true, months: { "2026-12": "aaaaaaaaaaaa" } }, "/appeals/m/2026-12.json?h=aaaaaaaaaaaa": month };
  let fetches = 0;
  const store = createAppealsStore({ site: "https://zhihuman.web.app/", idb: null, channel: null, fetchFn: async (url) => {
    fetches++; const u = new URL(url), f = files[u.pathname + u.search];
    return f ? new Response(JSON.stringify(f)) : new Response("", { status: 404 });
  } });
  const h = host({ appeals: store, appealPost: zhihuAppeal });
  store.onChange(() => h.feed.recheckAppeals());
  const a = h.page(), b = h.page(), c = h.page();
  for (const p of [a, b, c]) p.say({ type: "score", key: "answer:1", paragraphs: text("甲") });
  a.say({ type: "score", key: "answer:2", paragraphs: text("乙") });
  await h.run();
  assert.equal(fetches, 0, "scoring asks nothing of the website");
  assert.deepEqual([a, b, c].map((p) => p.of("appeal").length), [0, 0, 0], "nothing before the list");
  c.close();
  await store.load();
  await later();
  assert.equal(fetches, 2);
  assert.deepEqual(a.of("appeal"), [{ type: "appeal", key: "answer:1", link: "https://zhihuman.web.app/review/zhihu/answer/1" }]);
  assert.deepEqual(b.of("appeal"), a.of("appeal"), "both tabs showing the post are told the same");
  assert.equal(c.of("appeal").length, 0, "not a closed page");
  // A later change of the list tells nobody twice.
  h.feed.recheckAppeals(); await later();
  assert.equal(a.of("appeal").length, 1);
  ok("the list loading after the scores: every card already showing one is told once, across tabs; not a closed tab; no request per post");
}

{ // B 站: a result the host already knew (peek) is told too. 豆瓣: by the review's address, any host, any scope.
  const saved = {};
  const h = host({ name: "bili-feed", jobPrefix: "bili:", appeals: listed("bili:video:BV1xx411c7mD"), appealPost: biliAppeal,
    remember: { load: () => saved, put: () => {}, clear: () => {}, statusTtlMs: 1e9 } });
  const a = h.page("bili-feed");
  a.say({ type: "score", key: "bili:BV1xx411c7mD", paragraphs: text("甲"), meta: { url: "https://www.bilibili.com/video/BV1xx411c7mD/" } });
  await h.run();
  const b = h.page("bili-feed");
  b.say({ type: "peek", keys: ["bili:BV1xx411c7mD", "bili:BV1xx411c7mE"] });
  await later();
  assert.equal(b.of("known").length, 1);
  assert.deepEqual([a, b].map((p) => p.of("appeal").map((m) => m.link)), [["https://zhihuman.web.app/review/bili/video/BV1xx411c7mD"], ["https://zhihuman.web.app/review/bili/video/BV1xx411c7mD"]]);

  const d = host({ name: "douban-feed", jobPrefix: "douban:", appeals: listed("douban:www:42"), appealPost: doubanAppeal, scoreIdentity: (chunks, meta) => JSON.stringify([meta.scope, chunks]) });
  const p = d.page("douban-feed");
  p.say({ type: "score", key: "n:1", paragraphs: text("甲"), meta: { url: "https://movie.douban.com/review/42/", scope: "full" } });
  p.say({ type: "score", key: "n:2", paragraphs: text("乙"), meta: { url: "https://book.douban.com/review/42/", scope: "excerpt" } });
  p.say({ type: "score", key: "n:3", paragraphs: text("丙"), meta: { url: null, scope: "full" } });
  p.say({ type: "score", key: "n:4", paragraphs: text("丁"), meta: { url: "https://www.douban.com/note/42/", scope: "full" } });
  await d.run();
  assert.deepEqual(p.of("appeal").map((m) => [m.key, m.link]), [["n:1", "https://zhihuman.web.app/review/douban/www/42"], ["n:2", "https://zhihuman.web.app/review/douban/www/42"]]);
  // Sentences asked for (detail) are not a score shown on a card.
  const z = host({ appeals: listed("zhihu:answer:9"), appealPost: zhihuAppeal });
  const q = z.page();
  q.say({ type: "detail", key: "answer:9", paragraphs: text("戊") });
  await z.run();
  assert.equal(q.of("detail").length, 1); assert.equal(q.of("appeal").length, 0);
  ok("B 站 results the host already knew are told too; 豆瓣 reviews by their address on any host and scope; notes and comments never; sentences are no score");
}

{ // 「认为误报？去申诉」 on cards (decision 21): the host makes the one-click appeal from the start of the text the card
  // sent, with the score it was told and the scope the page gave, and tells the card in a message of its own after a
  // whole result, only while the list's switch is on and the build is one the board takes. Nothing is fetched.
  const realFetch = globalThis.fetch; let fetches = 0;
  globalThis.fetch = async () => { fetches++; throw new Error("no requests"); };
  const BUILD = R.MIN_BUILDS[0];
  let on = true, build = BUILD;
  const offer = { excerpt: R.excerptFromStart, url: (o) => cardOffer({ ...o, m: build.m, x: build.x }), on: () => on };
  const body = (c) => [`${c}第一句是开头，讲的是图书馆的事情。`, "第二句接着讲，书架之间的距离太窄了，推车过不去。", "后面还有很多很多的内容，一直写下去。".repeat(30)];
  const decode = (m) => R.decodeHandoff(m.url.split("#")[1]);
  const run = async (options, say) => { const h = host(options); const p = h.page(options.name); say(p); await h.run(); await later(); return { h, p }; };

  // 知乎: a whole result, its offer after it; the offer is the side panel's hand-off for the same text and score.
  const { h, p } = await run({ appeals: listed(), appealPost: zhihuAppeal, offer }, (p) => {
    p.say({ type: "score", key: "answer:11", paragraphs: body("甲"), sc: "full" });
    p.say({ type: "score", key: "article:12", paragraphs: body("乙"), sc: "excerpt" });
    p.say({ type: "score", key: "answer:13", paragraphs: body("丙") }); // no scope said: no offer
  });
  const offers = p.of("appeal-offer");
  assert.deepEqual(offers.map((m) => m.key), ["answer:11", "article:12"]);
  const result = p.sent.find((m) => m.type === "result" && m.key === "answer:11");
  assert.ok(p.sent.indexOf(result) < p.sent.indexOf(offers[0]), "after the score");
  assert.deepEqual(decode(offers[0]), { v: 1, url: "https://www.zhihu.com/answer/11", text: R.excerptFromStart(body("甲").join("\n")), s: result.result.pct, sc: "full", m: BUILD.m, x: BUILD.x });
  assert.deepEqual([decode(offers[1]).url, decode(offers[1]).sc], ["https://zhuanlan.zhihu.com/p/12", "excerpt"]);
  assert.ok(body("甲").join("\n").startsWith(decode(offers[0]).text), "the excerpt is the start of the text the card sent");
  assert.equal(R.checkHandoff(decode(offers[0])).ok, true);
  // The same text again (another card of the answer): from the cache, with its offer.
  p.say({ type: "score", key: "answer:11", paragraphs: body("甲"), sc: "full" });
  await later();
  assert.deepEqual(p.of("appeal-offer").slice(-1), [offers[0]], "the cached result is offered too");
  // The switch goes off: the cards that have an offer are told it is gone; on again: told again.
  on = false; h.feed.recheckAppeals(); await later();
  const byKey = (list) => list.map((m) => [m.key, m.url]).sort((a, b) => a[0].localeCompare(b[0]));
  assert.deepEqual(byKey(p.of("appeal-offer").slice(-2)), [["answer:11", null], ["article:12", null]]);
  h.feed.recheckAppeals(); await later();
  assert.equal(p.of("appeal-offer").length, 5, "nothing twice");
  on = true; h.feed.recheckAppeals(); await later();
  assert.deepEqual(byKey(p.of("appeal-offer").slice(-2)), [["answer:11", offers[0].url], ["article:12", offers[1].url]]);
  // The scores and everything else are as without any offer.
  const { p: plain } = await run({ appeals: listed(), appealPost: zhihuAppeal }, (p) => {
    p.say({ type: "score", key: "answer:11", paragraphs: body("甲"), sc: "full" });
    p.say({ type: "score", key: "article:12", paragraphs: body("乙"), sc: "excerpt" });
    p.say({ type: "score", key: "answer:13", paragraphs: body("丙") });
  });
  assert.deepEqual(p.sent.filter((m) => m.type !== "appeal-offer").slice(0, plain.sent.length), plain.sent, "the results are unchanged");
  assert.equal(plain.of("appeal-offer").length, 0, "no offer without the host's offer maker");

  // Switch off from the start, a build the board does not take, a text with no excerpt that passes: nothing.
  for (const [what, set] of [["switch off", () => { on = false; }], ["unknown build", () => { build = { m: "verified-human", x: "0.23.0" }; }]]) {
    on = true; build = BUILD; set();
    const { p: q } = await run({ appeals: listed(), appealPost: zhihuAppeal, offer }, (q) => q.say({ type: "score", key: "answer:21", paragraphs: body("丁"), sc: "full" }));
    assert.deepEqual([q.of("result").length, q.of("appeal-offer").length], [1, 0], what);
  }
  on = true; build = BUILD;
  const phones = Array.from({ length: 30 }, (_, i) => `请拨打电话 1380013${String(8000 + i).padStart(4, "0")} 联系我们的客服人员。`);
  const { p: r } = await run({ appeals: listed(), appealPost: zhihuAppeal, offer }, (r) => r.say({ type: "score", key: "answer:22", paragraphs: phones, sc: "full" }));
  assert.deepEqual([r.of("result").length, r.of("appeal-offer").length], [1, 0], "no excerpt passes: no offer, no form link");

  // A first part is no finished score: the offer comes with the whole result, and a card scored again (a first part
  // once more) has it taken away until its whole result is there.
  const long = (c) => body(c).concat(["再写一段新的内容，这样就超过了一块的长度。".repeat(60)]);
  const staged = host({ appeals: listed(), appealPost: zhihuAppeal, offer, staged: true, restDelayMs: 0 });
  const s1 = staged.page();
  s1.say({ type: "score", key: "answer:31", paragraphs: long("戊"), sc: "head" });
  await staged.run(); await later();
  const kinds = s1.sent.filter((m) => m.key === "answer:31").map((m) => (m.type === "result" ? (m.partial ? "part" : "whole") : m.type));
  assert.deepEqual(kinds.filter((k) => k !== "running"), ["part", "whole", "appeal-offer"]);
  assert.equal(decode(s1.of("appeal-offer")[0]).sc, "head");
  s1.say({ type: "score", key: "answer:31", paragraphs: long("己"), sc: "full" });
  await staged.run(); await later();
  assert.deepEqual(s1.of("appeal-offer").map((m) => (m.url ? decode(m).sc : null)), ["head", null, "full"], "taken away at the first part, offered again with the whole result");

  // Sentences asked for (detail) change the score a card shows: its offer follows; a card never shown a score gets none.
  const d = host({ appeals: listed(), appealPost: zhihuAppeal, offer });
  const dp = d.page();
  dp.say({ type: "score", key: "answer:41", paragraphs: body("庚"), sc: "head" });
  await d.run();
  dp.say({ type: "detail", key: "answer:41", paragraphs: body("庚").concat(body("辛")), sc: "full" });
  dp.say({ type: "detail", key: "answer:42", paragraphs: body("壬"), sc: "full" });
  await d.run(); await later();
  assert.deepEqual(dp.of("appeal-offer").map((m) => [m.key, decode(m).sc]), [["answer:41", "head"], ["answer:41", "full"]]);

  // B 站: the video's own address and the scope the page gave. A result the host already knew (a video page opened
  // from a cover scored before, also after the host restarted) offers the same: the excerpt taken when it was scored
  // is kept with the remembered result, on this device only, and never sent to a page (the owner's decision of 12-15).
  let saved = {};
  const remember = { load: () => saved, put: (key, entry) => { saved = { ...saved, [key]: JSON.parse(JSON.stringify(entry)) }; }, clear: () => { saved = {}; }, statusTtlMs: 1e9 };
  const b = host({ name: "bili-feed", jobPrefix: "bili:", appeals: listed(), appealPost: biliAppeal, offer, remember });
  const ba = b.page("bili-feed");
  ba.say({ type: "score", key: "bili:BV1xx411c7mD", paragraphs: body("癸"), meta: { declaredAi: true, url: "https://www.bilibili.com/video/BV1xx411c7mD/" }, sc: "head" });
  await b.run(); await later();
  const scored = decode(ba.of("appeal-offer")[0]);
  assert.deepEqual([scored.url, scored.sc], ["https://www.bilibili.com/video/BV1xx411c7mD", "head"]);
  assert.equal(scored.declaredAi, undefined);
  assert.equal(saved["bili:BV1xx411c7mD"].declaredAi, true);
  const kept = saved["bili:BV1xx411c7mD"].x;
  assert.deepEqual(kept, { text: scored.text, sc: "head" }, "the excerpt and its scope are kept with the result");
  assert.ok(R.excerptLength(kept.text) <= R.LIMITS.excerptMax && body("癸").join("\n").startsWith(kept.text), "only the opening excerpt, not the text");
  const bb = b.page("bili-feed");
  bb.say({ type: "peek", keys: ["bili:BV1xx411c7mD"] });
  await later();
  assert.deepEqual([bb.of("known").length, bb.of("appeal-offer").length], [1, 1], "known: the same entry");
  assert.equal(bb.of("appeal-offer")[0].url, ba.of("appeal-offer")[0].url, "the same hand-off as the page that scored it");
  assert.equal(bb.of("known")[0].x, undefined, "the page is told the result, not the excerpt");
  assert.ok(!JSON.stringify(bb.of("known")).includes(kept.text.slice(0, 12)));
  // The host started again: the remembered result still has its entry.
  const b2 = host({ name: "bili-feed", jobPrefix: "bili:", appeals: listed(), appealPost: biliAppeal, offer, remember });
  const bc = b2.page("bili-feed");
  bc.say({ type: "peek", keys: ["bili:BV1xx411c7mD"] });
  await later();
  assert.deepEqual([bc.of("known").length, bc.of("appeal-offer").length], [1, 1], "after a restart too");
  // 「清空记录」 in the footprint (and the store's own clearing, src/cover_store.js): the results and their excerpts are
  // forgotten, in memory and in storage.
  const kept2 = JSON.parse(JSON.stringify(saved));
  let cleared = 0;
  const wiped = host({ name: "bili-feed", jobPrefix: "bili:", appeals: listed(), appealPost: biliAppeal, offer, remember: { ...remember, load: () => kept2, clear: () => { cleared++; } } });
  wiped.feed.forget();
  assert.equal(cleared, 1, "the stored record is removed");
  const wp = wiped.page("bili-feed");
  wp.say({ type: "peek", keys: ["bili:BV1xx411c7mD"] });
  await later();
  assert.deepEqual([wp.of("known").length, wp.of("unknown").length, wp.of("appeal-offer").length], [0, 1, 0], "forgotten: nothing known, no excerpt to offer");
  b2.feed.forget();
  assert.deepEqual(saved, {}, "the store is cleared");
  const bc2 = b2.page("bili-feed");
  bc2.say({ type: "peek", keys: ["bili:BV1xx411c7mD"] });
  await later();
  assert.deepEqual([bc2.of("known").length, bc2.of("appeal-offer").length], [0, 0], "and the host that remembered it knows nothing of it");
  saved = kept2;
  // A remembered entry from before (no excerpt) or a damaged one offers nothing, as before.
  saved["bili:BV1xx411c7mD"].x = { text: "x".repeat(R.LIMITS.excerptChars + 1), sc: "head" };
  saved["bili:BV1yy411c7mD"] = { result: saved["bili:BV1xx411c7mD"].result, at: Date.now() };
  const b3 = host({ name: "bili-feed", jobPrefix: "bili:", appeals: listed(), appealPost: biliAppeal, offer, remember });
  const bd = b3.page("bili-feed");
  bd.say({ type: "peek", keys: ["bili:BV1xx411c7mD", "bili:BV1yy411c7mD"] });
  await later();
  assert.deepEqual([bd.of("known").length, bd.of("appeal-offer").length], [2, 0], "known without an excerpt: no offer");
  // A page that follows another page's job (the same video in two tabs) gets the entry with the whole result.
  saved = {};
  const f = host({ name: "bili-feed", jobPrefix: "bili:", appeals: listed(), appealPost: biliAppeal, offer, remember, staged: true });
  const fa = f.page("bili-feed"), fb = f.page("bili-feed");
  fa.say({ type: "score", key: "bili:BV1zz411c7mD", paragraphs: body("子").concat(body("丑")), meta: { url: "https://www.bilibili.com/video/BV1zz411c7mD/" }, sc: "full" });
  await later();
  fb.say({ type: "score", key: "bili:BV1zz411c7mD", paragraphs: body("子").concat(body("丑")), meta: { url: "https://www.bilibili.com/video/BV1zz411c7mD/" }, sc: "full" });
  await f.run(); await later();
  assert.equal(fb.of("result").filter((m) => !m.partial).length, 1, "the follower has the whole result");
  assert.equal(fb.of("appeal-offer").filter((m) => m.url).length, 1, "and its entry");
  assert.equal(fb.of("appeal-offer").at(-1).url, fa.of("appeal-offer").at(-1).url);
  // 豆瓣: by the review's address (its own host), never for a note or a comment.
  const db = host({ name: "douban-feed", jobPrefix: "douban:", appeals: listed(), appealPost: doubanAppeal, offer, scoreIdentity: (chunks, meta) => JSON.stringify([meta.scope, chunks]) });
  const dq = db.page("douban-feed");
  dq.say({ type: "score", key: "n:1", paragraphs: body("子"), meta: { url: "https://book.douban.com/review/042/", scope: "full" }, sc: "full" });
  dq.say({ type: "score", key: "n:2", paragraphs: body("丑"), meta: { url: "https://www.douban.com/note/42/", scope: "full" }, sc: "full" });
  dq.say({ type: "score", key: "n:3", paragraphs: body("寅"), meta: { url: null, scope: "full" }, sc: "full" });
  await db.run(); await later();
  assert.deepEqual(dq.of("appeal-offer").map((m) => [m.key, decode(m).url]), [["n:1", "https://book.douban.com/review/42/"]], "the review's own host, its number without zeros");
  assert.equal(fetches, 0, "nothing was asked of any website");
  globalThis.fetch = realFetch;
  ok("「认为误报？去申诉」 on cards: after a whole result, from the start of the card's text, its score and scope; the cache too; the switch takes it away and back; nothing without the switch, a known build, an excerpt or a scope; a first part takes it away; sentences update it; no request");
}

{ // What is gone from the extension, and what it must not have.
  const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  const files = [...walk("src"), ...walk("static")].filter((f) => /\.(js|html|css|json)$/.test(f));
  for (const f of files) {
    const t = readFileSync(join(ROOT, f), "utf8");
    for (const word of ["已核验", "已人工核验", "核验名单"]) assert.ok(!t.includes(word), `${f} has ${word}`);
    assert.deepEqual(R.bannedIn(t), [], `${f}: red line 1`);
    assert.doesNotMatch(t, /allowlist_store|__ALLOWLIST__/, f);
  }
  assert.ok(!existsSync(join(ROOT, "src", "allowlist_store.js")));
  assert.doesNotMatch(readFileSync(join(ROOT, "build.mjs"), "utf8"), /allowlist\.mjs|allowlist\.js|__ALLOWLIST__|buildIndex|loadEntries/, "the build carries no allowlist");
  // The old list's code is gone; the website writes its fixed empty allowlist.json for older installs itself.
  for (const f of ["src/allowlist.js", "scripts/allowlist.mjs"]) assert.ok(!existsSync(join(ROOT, f)), f);
  for (const f of walk("src")) assert.doesNotMatch(readFileSync(join(ROOT, f), "utf8"), /from "\.\/allowlist\.js"/, f);
  // The built extension: no allowlist download, and content scripts ask nothing of the website (spec 12.4).
  const dist = join(ROOT, "dist");
  for (const f of readdirSync(dist).filter((f) => f.endsWith(".js"))) assert.doesNotMatch(readFileSync(join(dist, f), "utf8"), /allowlist\.json/, f);
  for (const f of ["zhihu_feed.js", "zhihu_main.js", "bilibili_feed.js", "bilibili_main.js", "douban_feed.js", "extract.js"]) {
    const t = readFileSync(join(dist, f), "utf8");
    assert.doesNotMatch(t, /zhihuman\.web\.app|appeals\//, `dist/${f} names neither the website nor the list`);
  }
  for (const f of ["offscreen.js", "sidepanel.js"]) assert.match(readFileSync(join(dist, f), "utf8"), /appeals\/index\.json/, f);
  // The built extension refuses the same characters as the website and the endpoint (spec 16.1): the code-point table
  // in every bundle that checks an excerpt has the shared fingerprint. The content scripts carry no table: the
  // model host makes a card's one-click appeal.
  const table = (t) => { const m = /\bREJECT\d*\s*=\s*\[([^\]]*)\]/.exec(t); return m ? m[1].split(",").map((n) => n.trim()).filter(Boolean).map(Number) : null; };
  for (const f of ["background.js", "sidepanel.js", "offscreen.js"]) {
    const numbers = table(readFileSync(join(dist, f), "utf8"));
    assert.ok(numbers && numbers.length === R.REJECT.length && numbers.every(Number.isSafeInteger), `dist/${f} has the table`);
    assert.equal(createHash("sha256").update(numbers.join(",")).digest("hex").slice(0, 16), R.REJECT_SHA, `dist/${f}: the table's fingerprint is REJECT_SHA`);
  }
  for (const f of ["zhihu_feed.js", "bilibili_feed.js", "douban_feed.js"]) assert.equal(table(readFileSync(join(dist, f), "utf8")), null, `dist/${f} carries no table`);
  // The badge's words and the side panel's are the shared module's.
  assert.equal(APPEALED, R.TEXT.appealed); assert.equal(APPEALED_TIP, R.TEXT.appealedTip);
  assert.equal(APPEAL_GO, R.TEXT.appealButton); assert.equal(APPEAL_GO_TIP, R.TEXT.appealGoTip);
  const panel = readFileSync(join(ROOT, "static", "sidepanel.html"), "utf8");
  for (const [id, words] of [["appeal-seen", R.TEXT.appealed], ["appeal-go", R.TEXT.appealButton], ["appeal-form", R.TEXT.noExcerpt]])
    assert.match(panel, new RegExp(`id="${id}"[^>]*>(<a href="#">)?${words.replace(/[？?]/g, "\\$&")}<`), id);
  assert.ok(panel.includes(`title="${R.TEXT.appealedTip}"`));
  // src/post_record.js is as this work found it (the statistics' record contract), and src/extract.js still reads
  // what the records use (the author and the date): its only change since is the answer permalink read as one post
  // (the owner's decisions of 12-15), which takes nothing away.
  // Only in a checkout of this repository that has that commit: elsewhere (a copy from git archive, a shallow clone)
  // git diff would compare against the working directory as plain files (--no-index) and say they differ.
  const git = (...a) => spawnSync("git", a, { cwd: ROOT, encoding: "utf8" });
  const top = git("rev-parse", "--show-toplevel");
  const repo = !top.error && top.status === 0 && realpathSync(top.stdout.trim()) === realpathSync(ROOT) && git("cat-file", "-e", "ea2d633^{commit}").status === 0;
  const r = repo && git("show", "ea2d633:src/post_record.js");
  if (!repo || r.error || r.status > 1) console.log("     (not a git checkout with ea2d633: extract.js and post_record.js not compared)");
  else {
    assert.equal(r.status, 0);
    const current = readFileSync(join(ROOT, "src", "post_record.js"), "utf8");
    // v1.13 only adds a calendar discriminant. No new fields are read from a page.
    const fields = code => code.match(/^const KEYS = .+$/m)[0];
    assert.equal(fields(current), fields(r.stdout).replace('"day", "b"', '"day", "bj", "b"'));
    assert.equal(current.split("const KEYS =")[0], r.stdout.split("const KEYS =")[0]);
    const was = spawnSync("git", ["show", "ea2d633:src/extract.js"], { cwd: ROOT, encoding: "utf8" }).stdout;
    const now = readFileSync(join(ROOT, "src", "extract.js"), "utf8");
    for (const word of ["author", "published", "cardMeta(", "pageMeta(", "dateCreated", "datePublished"]) {
      assert.equal(now.split(word).length, was.split(word).length, `src/extract.js reads ${word} as it did`);
    }
  }
  ok("no 已核验, no allowlist store or data, no forbidden words in src/ and static/; content scripts never ask the website; the words are the shared module's");
}

console.log(`${passed} appeals feed tests passed`);
