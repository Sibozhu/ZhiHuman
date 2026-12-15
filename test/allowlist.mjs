// The reviewed allowlist: URL keys, entry validation, the index, matching, the side-panel feed, and the website.
// Runs in plain Node without npm dependencies, so the pull-request check can run it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contentKey, createMatcher, describeMatch, normalizeUrl } from "../src/allowlist.js";
import { CHANGELOG, compareVersions } from "../src/changelog.js";
import { ENUMS, buildIndex, checkWellKnown, loadEntries, validateAll, validateEntry } from "../scripts/allowlist.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const EXAMPLES = join(ROOT, "allowlist", "examples");
let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log(`ok   ${name}`); };

await test("URLs are normalized to one spelling per page", () => {
  assert.equal(normalizeUrl("HTTP://WWW.Example.com/a//b/?utm_source=x&b=2&a=1#top"), "https://example.com/a/b?a=1&b=2");
  assert.equal(normalizeUrl("https://example.com/"), "https://example.com/");
  assert.equal(normalizeUrl("https://example.com:8443/p/%e4%b8%ad"), "https://example.com:8443/p/%E4%B8%AD");
  assert.equal(normalizeUrl("https://mp.weixin.qq.com/s?sn=abc&__biz=MzA%3D%3D&mid=1&idx=2&chksm=zz&scene=21#wechat_redirect"),
    "https://mp.weixin.qq.com/s?__biz=MzA%3D%3D&idx=2&mid=1&sn=abc");
  assert.equal(normalizeUrl("ftp://example.com/x"), null);
  assert.equal(normalizeUrl("not a url"), null);
});

await test("Zhihu answers and articles are keyed by id, whatever the URL form", () => {
  for (const u of ["https://www.zhihu.com/question/987654321/answer/123456789?utm_psn=1", "https://www.zhihu.com/answer/123456789/", "http://zhihu.com/question/1/answer/123456789#comment"]) {
    assert.equal(contentKey(u), "zhihu-answer:123456789", u);
  }
  assert.equal(contentKey("https://zhuanlan.zhihu.com/p/42/"), "zhihu-article:42");
  assert.equal(contentKey("https://www.zhihu.com/question/1"), "url:https://zhihu.com/question/1");
  assert.equal(contentKey("https://example.com/post?id=7&utm_medium=feed"), "url:https://example.com/post?id=7");
});

await test("the JSON Schema lists the same values as the checker", () => {
  const schema = JSON.parse(readFileSync(join(ROOT, "allowlist", "schema.json"), "utf8"));
  assert.deepEqual(schema.properties.type.enum, ENUMS.TYPES);
  assert.deepEqual(schema.properties.reason.enum, ENUMS.REASONS);
  assert.deepEqual(schema.properties.ownership.properties.method.enum, ENUMS.OWNERSHIP_METHODS);
  assert.deepEqual(schema.allOf[0].if.properties.type.enum, ENUMS.AUTHOR_TYPES);
});

const examples = loadEntries(EXAMPLES);
const base = examples.find((i) => i.entry.id === "zhihu-answer-123456789").entry;
const author = examples.find((i) => i.entry.type === "zhihu-author").entry;
const site = examples.find((i) => i.entry.type === "site").entry;

await test("the example entries are valid", () => {
  assert.equal(examples.length, 3);
  assert.deepEqual(validateAll(examples), []);
});

await test("invalid entries get a message a contributor can act on", () => {
  const errs = (e, file) => validateEntry(e, file).join("\n");
  assert.match(errs(base, "/x/other.json"), /文件名必须是 zhihu-answer-123456789\.json/);
  assert.match(errs({ ...base, extra: 1 }), /不认识的字段 "extra"/);
  assert.match(errs({ ...base, target: "12a" }), /数字 id/);
  assert.match(errs({ ...base, submitted_at: "2999-01-01" }), /将来/);
  assert.match(errs({ ...base, submitted_at: "2026-02-30" }), /YYYY-MM-DD/);
  assert.match(errs({ ...base, evidence: [] }), /evidence 至少 1 条/);
  assert.match(errs({ ...base, evidence: [{ url: "javascript:alert(1)" }] }), /evidence\[0\]\.url/);
  assert.match(errs({ ...base, covers_until: "2020-01-01" }), /covers_until 只用于/);
  assert.match(errs({ ...base, reason: "author-verified" }), /必须提供 ownership/);
  const { covers_until, ownership, ...bare } = author;
  assert.match(errs(bare), /必须写 covers_until/);
  assert.match(errs(bare), /必须提供 ownership/);
  assert.match(errs({ ...author, covers_until: "2027-01-01" }), /不能晚于 submitted_at/);
  assert.match(errs({ ...author, ownership: { method: "well-known" } }), /well-known 只能用于 site/);
  assert.match(errs({ ...author, ownership: { method: "profile" } }), /proof_url/);
  assert.match(errs({ ...site, target: "https://www.zhihu.com/people/x" }), /zhihu-author/);
  assert.match(errs({ ...site, target: "https://medium.com/" }), /很多作者/);
  assert.match(errs({ ...site, target: "https://medium.com/@me" }), /不是你自己的域名/);
  assert.deepEqual(validateEntry({ ...site, id: "site-medium.com-me", target: "https://medium.com/@me", ownership: { method: "profile", proof_url: "https://medium.com/@me/about" } }), []);
  assert.match(errs({ ...base, revoked: { date: "2026-12-01" } }), /revoked 必须是/);
});

await test("two live entries for the same content are rejected; a revoked one is not counted", () => {
  const dup = { ...base, id: "zhihu-answer-123456789-again", type: "url", target: "https://www.zhihu.com/question/1/answer/123456789" };
  const problems = validateAll([...examples, { file: "/x/zhihu-answer-123456789-again.json", entry: dup }]);
  assert.equal(problems.length, 1);
  assert.match(problems[0].message, /指向同一个内容\(zhihu-answer:123456789\)/);
  const revoked = { ...dup, revoked: { date: "2026-11-30", reason: "重复" } };
  assert.deepEqual(validateAll([...examples, { file: "/x/zhihu-answer-123456789-again.json", entry: revoked }]), []);
});

await test("the index keeps live entries only and dates the latest change", () => {
  const revoked = { ...base, id: "url-revoked", type: "url", target: "https://example.com/gone", revoked: { date: "2026-12-01", reason: "证据失效" } };
  const index = buildIndex([...examples, { file: "x", entry: revoked }]);
  assert.equal(index.format, 1);
  assert.equal(index.count, 3);
  assert.equal(index.updated, "2026-12-01");
  assert.deepEqual(index.entries.map((e) => e.id), ["site-blog.example.com", "zhihu-answer-123456789", "zhihu-author-example-writer"]);
  assert.ok(!("evidence" in index.entries[0]), "the extension does not carry evidence");
  assert.deepEqual(buildIndex([]), { format: 1, updated: null, count: 0, entries: [] });
});

const index = buildIndex(examples);
const m = createMatcher(index);

await test("content entries match by key or by any URL form, and are verified", () => {
  assert.equal(m.size, 3);
  assert.equal(m.match({ key: "zhihu-answer:123456789" }).mode, "verified");
  assert.equal(m.match({ url: "https://www.zhihu.com/question/9/answer/123456789?utm_source=wechat" }).entry.id, "zhihu-answer-123456789");
  assert.equal(m.match({ key: "zhihu-answer:1" }), null);
  assert.equal(m.match({}), null);
  assert.equal(createMatcher(null).match({ key: "zhihu-answer:123456789" }), null);
});

await test("author and site entries cover content up to their cut-off date", () => {
  assert.equal(m.match({ author: "example-writer", published: "2019-05-01T08:00:00+08:00" }).mode, "verified");
  assert.equal(m.match({ author: "example-writer", published: 1557000000 }).mode, "verified");
  assert.equal(m.match({ author: "example-writer", published: "2026-11-30" }).mode, "verified");
  assert.equal(m.match({ author: "example-writer", published: "2026-12-01" }).mode, "noted");
  assert.equal(m.match({ author: "example-writer" }).mode, "noted");
  assert.equal(m.match({ author: "someone-else", published: "2019-01-01" }), null);
  assert.equal(m.match({ url: "https://blog.example.com/posts/1", published: "2020-01-01" }).mode, "verified");
  assert.equal(m.match({ url: "https://blog.example.com/posts/1" }).mode, "noted");
  assert.equal(m.match({ url: "https://example.com/posts/1", published: "2020-01-01" }), null);
  // A section prefix does not match a sibling path that merely starts with the same letters.
  const section = createMatcher(buildIndex([{ file: "x", entry: { ...site, target: "https://example.org/posts" } }]));
  assert.equal(section.match({ url: "https://example.org/posts/a", published: "2020-01-01" }).mode, "verified");
  assert.equal(section.match({ url: "https://example.org/postscript", published: "2020-01-01" }), null);
});

await test("a match is explained in one line that names the record", () => {
  assert.match(describeMatch(m.match({ key: "zhihu-answer:123456789" })), /已人工核验为人写.*zhihu-answer-123456789/);
  assert.match(describeMatch(m.match({ author: "example-writer", published: "2020-01-01" })), /发布于 2020-01-01/);
  assert.match(describeMatch(m.match({ author: "example-writer" })), /发布日期未知,所以仍照常检测/);
});

await test("site ownership is read from the site's .well-known file", async () => {
  const reply = (status, body) => async (url) => { assert.equal(url, "https://blog.example.com/.well-known/aitext-detector.txt"); return { ok: status === 200, status, text: async () => body }; };
  assert.equal(await checkWellKnown(site, reply(200, "# ZhiHuman\ngithub: OctoCat\n")), null);
  assert.match(await checkWellKnown(site, reply(200, "github: someone-else")), /没有 "github: octocat"/);
  assert.match(await checkWellKnown(site, reply(404, "")), /HTTP 404/);
});

await test("the checker's command line reports problems and a wrong submitter", () => {
  const run = (...args) => spawnSync(process.execPath, [join(ROOT, "scripts", "allowlist.mjs"), ...args], { encoding: "utf8", env: { ...process.env, ALLOWLIST_DIR: EXAMPLES, GITHUB_ACTIONS: "" } });
  let r = run("check");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /3 条记录/);
  r = run("check", "--pr-author", "someone-else", "--added", "allowlist/examples/zhihu-answer-123456789.json", "--modified", "allowlist/examples/zhihu-author-example-writer.json");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /submitted_by 应该是提交这个 PR 的账号 someone-else/);
  assert.match(r.stdout, /需要维护者人工确认/);
  r = run("check", "--pr-author", "octocat", "--added", "allowlist/examples/zhihu-answer-123456789.json");
  assert.equal(r.status, 0, r.stdout);
});

await test("the side panel skips reviewed Zhihu cards and notes reviewed authors", async () => {
  let onConnect = null;
  globalThis.chrome = { runtime: { onConnect: { addListener: (fn) => { onConnect = fn; } } } };
  const { initFeed } = await import("../src/feed.js");
  const posted = [], sent = [];
  const feed = initFeed({
    ensureWorker: async () => {}, postToWorker: (msg) => posted.push(msg), chunkStats: () => ({}), thresholds: () => ({ ai: 0.5 }),
    isEnabled: () => true, bilingual: true, allowlist: () => m, allowLink: (id) => `https://site/allowlist/#${id}`,
  });
  let listener = null;
  onConnect({ name: "zhihu-feed", sender: {}, postMessage: (msg) => sent.push(msg), onMessage: { addListener: (fn) => { listener = fn; } }, onDisconnect: { addListener() {} } });
  const text = ["这是一段用来测试的中文回答。".repeat(30)];
  listener({ type: "score", key: "answer:123456789", paragraphs: text, meta: { author: null, published: null } });
  assert.deepEqual(sent.at(-1), { type: "allow", key: "answer:123456789", mode: "verified", text: describeMatch(m.match({ key: "zhihu-answer:123456789" })), link: "https://site/allowlist/#zhihu-answer-123456789" });
  assert.equal(feed.pending, 0, "verified content is not queued");
  listener({ type: "score", key: "answer:555", paragraphs: text, meta: { author: "example-writer", published: "2026-12-05T00:00:00Z" } });
  assert.equal(sent.at(-1).type, "allow");
  assert.equal(sent.at(-1).mode, "noted");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(feed.pending, 1, "a noted card is still scored");
  assert.equal(posted.at(-1)?.type, "score");
  listener({ type: "score", key: "answer:777", paragraphs: text, meta: "not an object" });
  assert.ok(!sent.some((s) => s.key === "answer:777" && s.type === "allow"));
  delete globalThis.chrome;
});

await test("the website builds with the allowlist and the privacy policy", async () => {
  const out = mkdtempSync(join(tmpdir(), "aitext-site-"));
  try {
    const r = spawnSync(process.execPath, [join(ROOT, "scripts", "site.mjs"), out], { encoding: "utf8", env: { ...process.env, ALLOWLIST_DIR: EXAMPLES } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    for (const f of ["index.html", "allowlist/index.html", "submit/index.html", "404.html", "allowlist.json", "allowlist/schema.json", "assets/site.css", "assets/allowlist.js", "assets/icon.svg", "assets/zhihu-question.png"]) {
      assert.ok(existsSync(join(out, f)), f);
    }
    assert.deepEqual(JSON.parse(readFileSync(join(out, "allowlist.json"), "utf8")), index);
    assert.deepEqual(readFileSync(join(out, "privacy", "index.html")), readFileSync(join(ROOT, "docs", "privacy", "index.html")));
    const home = readFileSync(join(out, "index.html"), "utf8");
    const storeLink = 'href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"';
    assert.ok(home.includes('<a href="./privacy/">隐私政策</a>'));
    assert.ok(home.includes('id="other-installs"'));
    assert.ok(home.includes(storeLink));
    assert.ok(!home.includes("zhihuman-chrome.zip"));
    assert.ok(home.includes('id="platforms"'));
    assert.ok(home.includes('href="roadmap/"'));
    assert.match(home, /src="assets\/progress\.js\?v=[0-9a-f]{8}"/);
    assert.deepEqual(readFileSync(join(out, "assets", "progress.js")), readFileSync(join(ROOT, "site", "progress.js")));
    const progress = JSON.parse(readFileSync(join(ROOT, "site", "roadmap.json"), "utf8"));
    for (const { image } of progress.platforms) {
      assert.ok(home.includes('src="assets/' + image + '"'), image);
      assert.deepEqual(readFileSync(join(out, "assets", image)), readFileSync(join(ROOT, "docs", "assets", image)));
    }
    const roadmap = readFileSync(join(out, "roadmap", "index.html"), "utf8");
    assert.ok(roadmap.includes('id="recent-tasks"'));
    assert.ok(roadmap.includes('id="languages"'));
    const linkedIssues = [...progress.tasks, ...progress.candidates].map(({ issue }) => issue).filter(Boolean);
    for (const issue of [...linkedIssues, progress.englishIssue]) {
      assert.ok(roadmap.includes('/issues/' + issue + '"'), String(issue));
    }
    // The overview of the ways to install: one card per guide, and every guide leads back to it and on to what next.
    const installs = readFileSync(join(out, "install", "index.html"), "utf8");
    const cards = [...installs.matchAll(/<li class="path[^"]*">[\s\S]*?<\/li>/g)].map(([c]) => c);
    assert.equal(cards.length, 5);
    for (const channel of ["chrome", "firefox", "tampermonkey", "dsh", "macos"]) {
      assert.equal(cards.filter((c) => c.includes(`href="${channel}/"`)).length, 1, channel);
      if (channel !== "chrome") assert.ok(home.includes(`href="install/${channel}/"`));
      const guide = readFileSync(join(out, "install", channel, "index.html"), "utf8");
      assert.match(guide, /href="\.\.\/\.\.\/assets\/site\.css\?v=[0-9a-f]{8}"/);
      assert.ok(guide.includes('<a class="guide-back" href="../">← 所有安装方式</a>'), channel);
      const next = guide.match(/<section class="wrap next-steps"[\s\S]*?<\/section>/)?.[0] ?? "";
      assert.match(next, /<h2 id="next-steps">下一步<\/h2>/, channel);
      assert.match(next, /href="\.\.\/\.\.\/#read"><strong>怎么读检测结果/, channel);
      assert.match(next, /href="\.\.\/\.\.\/allowlist\/#review"><strong>被误报了/, channel);
      assert.match(next, /href="https:\/\/github\.com\/[^"]+\/issues"[^>]*><strong>反馈问题/, channel);
    }
    for (const c of cards) assert.equal((c.match(/<p>[^<]+<\/p>/g) ?? []).length, 1, "one sentence on who it suits");
    assert.match(home, /<section class="wrap progress-section split" id="read">\s*<div>\s*<h2>怎么读检测结果<\/h2>/);
    // The home page's cards lead to their part of the Chrome guide, on this site.
    const startCards = home.match(/<section class="wrap progress-section" id="start">[\s\S]*?<\/section>/)[0];
    const sections = [...startCards.matchAll(/<a href="install\/chrome\/#([\w-]+)">详细指南 →<\/a>/g)].map(([, id]) => id);
    assert.deepEqual(sections, ["zhihu", "bilibili", "douban"]);
    assert.ok(!startCards.includes("README.md"));
    // On a phone, the first screen and the Chrome guide say where 人乎 runs; the hint copies the page's address.
    const hint = '<p class="phone-hint"><span>人乎运行在电脑上的 Chrome / Firefox 里</span><button type="button" data-copy-link hidden>复制链接</button>';
    assert.ok(home.includes(hint));
    assert.ok(home.indexOf(hint) < home.indexOf('<div class="home-actions">'), "above the install button");
    assert.match(home, /src="assets\/install\.js\?v=[0-9a-f]{8}"/);
    const css = readFileSync(join(ROOT, "site", "site.css"), "utf8");
    assert.match(css, /\.phone-hint \{ display: none; \}\n@media \(pointer: coarse\) and \(max-width: 700px\)/);
    assert.match(readFileSync(join(ROOT, "site", "install.js"), "utf8"), /navigator\.clipboard\.writeText\(address\)[\s\S]*catch[\s\S]*field\.select\(\)/);
    const chromeGuide = readFileSync(join(out, "install", "chrome", "index.html"), "utf8");
    assert.ok(chromeGuide.includes(hint));
    assert.match(chromeGuide, /src="\.\.\/\.\.\/assets\/install\.js\?v=[0-9a-f]{8}"/);
    for (const id of ["store", "first-use", "zhihu", "bilibili", "douban", "manual-install", "update"]) assert.match(chromeGuide, new RegExp(`<h2 id="${id}">`), id);
    assert.ok(chromeGuide.includes(storeLink));
    assert.ok(chromeGuide.includes('href="#manual-install"'));
    assert.match(chromeGuide, /id="manual-install"[\s\S]*href="[^"]+\/zhihuman-chrome\.zip"/);
    assert.ok(existsSync(join(out, "assets", "install.js")));
    const macGuide = readFileSync(join(out, "install", "macos", "index.html"), "utf8");
    const desktopVersion = JSON.parse(readFileSync(join(ROOT, "desktop", "package.json"), "utf8")).version;
    for (const arch of ["arm64", "x64"]) {
      assert.ok(macGuide.includes(`/releases/download/desktop-v${desktopVersion}/zhihuman-desktop-${desktopVersion}-${arch}.dmg"`), arch);
    }
    for (const id of ["download", "first-open", "first-run"]) assert.ok(macGuide.includes(`id="${id}"`), id);
    const list = readFileSync(join(out, "allowlist", "index.html"), "utf8");
    for (const e of examples) assert.match(list, new RegExp(`id="${e.entry.id.replaceAll(".", "\\.")}"`));
    assert.match(list, /href="https:\/\/www\.zhihu\.com\/answer\/123456789"/);
    assert.match(readFileSync(join(out, "404.html"), "utf8"), /href="\/ZhiHuman\/assets\/site\.css\?v=[0-9a-f]{8}"/);
    // One navigation everywhere, the home page's, with the page (or the part of the site it belongs to) marked.
    const navOf = (html) => [...html.match(/<nav aria-label="网站导航">([\s\S]*?)<\/nav>/)[1].matchAll(/<a([^>]*)>([^<]*)<\/a>/g)].map(([, attrs, label]) => ({ label, current: attrs.match(/aria-current="(\w+)"/)?.[1] ?? null }));
    const pages = { "": home, "install/": installs, "roadmap/": roadmap, "allowlist/": list, "submit/": readFileSync(join(out, "submit", "index.html"), "utf8"),
      "privacy/": readFileSync(join(out, "privacy", "index.html"), "utf8"), "changelog/": readFileSync(join(out, "changelog", "index.html"), "utf8"),
      "install/chrome/": chromeGuide, "install/macos/": macGuide, "404": readFileSync(join(out, "404.html"), "utf8") };
    const marked = { "install/": ["安装", "page"], "roadmap/": ["路线图", "page"], "allowlist/": ["白名单", "page"], "submit/": ["白名单", "true"], "install/chrome/": ["安装", "true"], "install/macos/": ["安装", "true"] };
    for (const [path, html] of Object.entries(pages)) {
      const nav = navOf(html);
      assert.deepEqual(nav.map((a) => a.label), ["安装", "效果", "参与开发", "路线图", "白名单", "GitHub"], path);
      assert.deepEqual(nav.filter((a) => a.current).map((a) => [a.label, a.current]), marked[path] ? [marked[path]] : [], path);
      // 安装 is the overview page, except on the home page, where the ways to install are on the page itself.
      const install = html.match(/<nav aria-label="网站导航"><a href="([^"]*)"/)[1];
      assert.equal(install, path === "" ? "#other-installs" : path === "404" ? "/ZhiHuman/install/" : "../".repeat(path.split("/").filter(Boolean).length) + "install/", path);
    }
    // "Install" lands on the section that holds the other ways to install, not on the first screen.
    assert.match(home, /<section class="wrap home-hero" id="other-installs"[^>]*>[\s\S]*?class="channel-strip"/);
    assert.ok(!/<section class="scene"[^>]*id=/.test(home));
    // Applying starts on the allowlist page, once, and the page says how a request is reviewed.
    const applyLinks = (html) => (html.match(/href="\.\.\/submit\/"/g) ?? []).length;
    assert.equal(applyLinks(list), 1);
    assert.match(list, /<a class="btn primary" href="\.\.\/submit\/">被误报了？申请核验/);
    // 审核怎么做 says what allowlist/README.md (审核和撤销) says, sentence for sentence, and covers what the README commits to.
    const text = (html) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
    const readme = readFileSync(join(ROOT, "allowlist", "README.md"), "utf8");
    const rules = readme.split(/^## 审核和撤销$/m)[1].split(/^## /m)[0].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*|`/g, "");
    const review = list.match(/<section class="wrap review" id="review">([\s\S]*?)<\/section>/)[1];
    const said = [...review.matchAll(/<(dt|dd|p)[^>]*>([\s\S]*?)<\/\1>/g)].flatMap(([, , inner]) => text(inner).split(/(?<=[。；])/)).map((s) => s.replace(/[；。]$/, "")).filter(Boolean);
    assert.ok(said.length >= 12, said.join("|"));
    for (const sentence of said) assert.ok(rules.includes(sentence), `not in allowlist/README.md: ${sentence}`);
    for (const words of ["通常一周内回复", "可以申请第二人复核", "作者本人按申请页的方法证明身份", "由没有参加第一次审核的成员复核；暂时没有时，会在 Issue 里说明", "作者本人可以填撤回或复核表提一个 Issue 撤下", "任何人发现记录有问题，都可以提 PR，给它加上 revoked"]) {
      assert.ok(text(review).includes(words), words);
    }
    assert.ok(review.includes('href="https://github.com/Sibozhu/ZhiHuman/issues/new?template=allowlist-review.yml"'));
    assert.ok(existsSync(join(ROOT, ".github", "ISSUE_TEMPLATE", "allowlist-review.yml")));
    // One name for the action: 申请核验, on the home page, the privacy page and the GitHub form.
    const form = readFileSync(join(ROOT, ".github", "ISSUE_TEMPLATE", "allowlist.yml"), "utf8");
    assert.match(form, /^name: 申请核验$/m);
    assert.match(form, /^description: .*误报.*申请核验/m);
    assert.ok(!/误判|申请加入白名单/.test(form));
    assert.match(form, /👍。👍 只用来安排审核的先后，不决定是否收录。/);
    assert.match(home, /可以<a href="allowlist\/#review">申请核验<\/a>/);
    assert.ok(!home.includes('href="submit/"'), "the home page leads to the allowlist page, not straight to the form");
    for (const [path, html] of Object.entries(pages)) assert.ok(!html.includes("申请加入白名单"), path);
    assert.match(pages["privacy/"], /<strong>申请核验。<\/strong>/);
    // Versions after the newest release are listed as not out yet.
    const released = progress.updates.find((u) => u.kind === "release").ref.slice(1);
    const changelog = pages["changelog/"];
    for (const e of CHANGELOG) {
      const head = changelog.match(new RegExp(`<h2 id="v${e.version.replaceAll(".", "\\.")}">.*?</h2>`))[0];
      assert.equal(head.includes("尚未发布"), compareVersions(e.version, released) > 0, e.version);
    }
    const empty = spawnSync(process.execPath, [join(ROOT, "scripts", "site.mjs"), out], { encoding: "utf8", env: { ...process.env, ALLOWLIST_DIR: join(out, "none") } });
    assert.equal(empty.status, 0, empty.stderr);
    const emptyList = readFileSync(join(out, "allowlist", "index.html"), "utf8");
    assert.match(emptyList, /名单里还没有记录/);
    assert.equal(applyLinks(emptyList), 1, "the empty list does not ask again");
    assert.match(emptyList, /class="entry sample"[^>]*aria-label="示例记录，不是真实记录"/);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

console.log(`${n} allowlist tests passed`);
