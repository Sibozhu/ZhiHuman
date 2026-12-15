// The old reviewed allowlist's files. The extension matches nothing against it since 0.23.0 (test/appeals-feed.mjs);
// the website shows the board 申诉公示 in its place (test/appeals-site.mjs).
// Runs in plain Node without npm dependencies, so the pull-request check can run it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contentKey, normalizeUrl } from "../src/allowlist.js";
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

console.log(`${n} allowlist tests passed`);
