// The extension's side of the appeals board (spec 12), in plain Node: no list stops a detection any more; the model
// host tells a card 「有人申诉」 in a message of its own; and what is no longer anywhere in the extension (the
// one-click appeal and what the background opens: test/appeals-open.mjs). Run after `npm run build`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { initFeed } from "../src/feed.js";
import { createAppealsStore } from "../src/appeals_store.js";
import { APPEALED, APPEALED_TIP } from "../src/badges.js";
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
    remember: { load: () => saved, save: () => {}, ttlMs: 1e9, statusTtlMs: 1e9, max: 10 } });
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
  // The badge's words and the side panel's are the shared module's.
  assert.equal(APPEALED, R.TEXT.appealed); assert.equal(APPEALED_TIP, R.TEXT.appealedTip);
  const panel = readFileSync(join(ROOT, "static", "sidepanel.html"), "utf8");
  for (const [id, words] of [["appeal-seen", R.TEXT.appealed], ["appeal-go", R.TEXT.appealButton], ["appeal-form", R.TEXT.noExcerpt]])
    assert.match(panel, new RegExp(`id="${id}"[^>]*>(<a href="#">)?${words.replace(/[？?]/g, "\\$&")}<`), id);
  assert.ok(panel.includes(`title="${R.TEXT.appealedTip}"`));
  // src/extract.js and src/post_record.js are as this work found them (the statistics' record contract).
  const r = spawnSync("git", ["diff", "--quiet", "ea2d633", "--", "src/extract.js", "src/post_record.js"], { cwd: ROOT });
  if (r.error || r.status > 1) console.log("     (no git: extract.js and post_record.js not compared)");
  else assert.equal(r.status, 0, "src/extract.js and src/post_record.js unchanged");
  ok("no 已核验, no allowlist store or data, no forbidden words in src/ and static/; content scripts never ask the website; the words are the shared module's");
}

console.log(`${passed} appeals feed tests passed`);
