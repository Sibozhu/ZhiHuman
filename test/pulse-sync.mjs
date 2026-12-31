// 「立即同步」 (PULSE_SYNC=1, test builds only): what one click sends, against a stand-in collector that keeps the
// real one's rules (one batch per installation and day, answered "limited" with retryAt; a batch recognised by its
// id and contents, not by who sent it; at least five detections). Then the builds: the flag makes a test build that
// says so, a build without it has none of its code, and packaging and the store check refuse it.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { OFFLINE } from "./offline.mjs"; // nothing reaches a live website (the appeals list, a collector)
import { acceptablePosts } from "../src/post_record.js";

const mem = new Map(), session = new Map();
const storage = (m) => ({ getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) });
globalThis.localStorage = storage(mem);
globalThis.sessionStorage = storage(session);
const URL_ = "https://script.google.com/macros/s/AKfycb" + "x".repeat(40) + "/exec";
globalThis.__PULSE_URL__ = URL_;
// The module without the flag first (a copy of it evaluated with nothing defined), then with it.
const off = await import("../src/sync_now.js?off");
globalThis.__PULSE_SYNC__ = true;
const sync = await import("../src/sync_now.js?on");
const store = await import("../src/community.js");
const { SHARE, POSTS, QUEUE, DAY } = store;
let time = Date.UTC(2026, 11, 16, 3);
const now = () => time;
const queue = () => JSON.parse(mem.get(QUEUE) ?? "null");
const build = { v: "0.23.0", model: "laya-test-023", th: [0.5, 0.4, 0.8] };
const record = (id) => ({ p: "zhihu", t: "answer", id: String(id), title: "一个问题", author: { id: "someone", name: "某人" }, n: { like: 3 },
  s: 40, c: 300, scope: "full", where: "list", fp: "ab".repeat(12), day: Math.floor(time / DAY) });

// The collector's rules, as stats/google/collector.js has them: the digest is the batch's contents without its id
// and installation; a receipt answers a replay before any limit is looked at; the limit is per installation.
function collector(forced = []) {
  const receipts = new Map(), limits = new Map(), calls = [];
  const send = async (url, opts) => {
    assert.equal(url, URL_);
    const b = JSON.parse(opts.body);
    calls.push(b);
    const f = forced.shift();
    if (f === "lost") throw Error("reply lost");
    if (f) return Response.json(f);
    if ("lastDay" in b) assert.ok(Number.isSafeInteger(b.lastDay) && b.lastDay >= 0 && b.lastDay <= 1000000);
    if (b.daily) {
      assert.ok(b.daily.length<=8 && b.daily.every(([day,n,x])=>Number.isSafeInteger(day)&&n>=1&&(x===0||x===1)));
      assert.ok(b.daily.reduce((sum,row)=>sum+row[1],0)<=b.detections);
    }
    const keys = Object.keys(b).filter(k => !["lastDay","daily","platforms"].includes(k)).sort().join();
    const ok = b.schema === 4 ? keys === "activeDays,chars,detections,id,install,manual,schema,scores" :
      b.schema === 6 && keys === "activeDays,builds,chars,detections,id,install,manual,posts,schema,scores" && acceptablePosts(b.posts, b.builds, b.detections, time);
    if (!ok || b.detections < 1 || b.id === b.install) return Response.json({ error: "invalid" });
    const { id, install, ...contents } = b, digest = JSON.stringify(contents);
    const answer = () => (b.schema === 6 ? { id, received: b.posts.length } : { id });
    if (receipts.has(id)) return Response.json(receipts.get(id) === digest ? answer() : { error: "conflict" });
    if ((limits.get(install) ?? 0) > time) return Response.json({ error: "limited", retryAt: limits.get(install) });
    limits.set(install, time + DAY);
    receipts.set(id, digest);
    return Response.json(answer());
  };
  // `used(install)`: that installation has sent a batch today.
  return { send, calls, receipts, used: (install) => limits.set(install, time + DAY) };
}
const add = (box, n) => { for (let i = 0; i < n; i++) box.add(300, 50); };

// 0. The old-format records of earlier test builds (schema 5, which the collector refuses since 0.23.0): the privacy
// page (test/appeals-site.mjs checks that the built site carries it whole) and both READMEs say that new versions do not send them, the collector does not take
// them, and those it holds stay there unshown.
{
  const here = new URL("..", import.meta.url).pathname, read = (f) => readFileSync(join(here, f), "utf8");
  const readme = "测试版曾收集过一小批不带标题和作者的旧格式记录。新版不再发送这种记录，统计服务也不再接受；已经收到的仍保存在统计服务里，不显示出来。";
  for (const f of ["site/privacy.html", "README.md"]) {
    const zh = f === "site/privacy.html" ? "测试版旧记录无标题和作者，仍保存，已停收发和展示。" : readme;
    assert.equal(read(f).split(zh).length, 2, f);
    // On the privacy page it is a detail of 帖子信息, behind that section's 「细节」.
    if (f === "site/privacy.html") { const t = read(f), at = t.indexOf(zh); assert.ok(at > t.indexOf('<h3 id="posts">') && at > t.indexOf("<summary>细节</summary>", t.indexOf('<h3 id="posts">')) && at < t.indexOf('<h2 id="appeals">'), "in 帖子信息's details"); }
    assert.equal(read(f).includes("仍保存在接收端；新版不再发送这种记录"), false, f + ": the earlier sentence is gone");
  }
  assert.ok(read("README.en.md").includes("Test builds once collected a small set of records in an older format, without title or author. New versions no longer send them and the statistics service no longer accepts them; the ones already received remain stored there and are not shown."));
}
console.log("ok - the privacy page and the READMEs: old-format records are neither sent nor accepted any more; those kept are not shown");

// 1. Off, nothing waiting, fewer than five: nothing is sent, and the queue is left as it was.
{
  mem.clear();
  const c = collector(), box = store.outbox(URL_, c.send, now), go = sync.syncer(URL_, c.send, now);
  mem.set(SHARE, "0");
  assert.deepEqual(await go(), { state: "off", sent: [] });
  mem.set(SHARE, "1");
  assert.equal(sync.MIN, 5);
  assert.deepEqual(await go(), { state: "few", need: 5, sent: [] });
  add(box, 4);
  const before = mem.get(QUEUE);
  assert.deepEqual(await go(), { state: "few", need: 1, sent: [] });
  assert.equal(mem.get(QUEUE), before, "fewer than five: the queue is left as it was");
  assert.equal(c.calls.length, 0);
  assert.deepEqual(await sync.syncer("", c.send, now)(), { state: "off", sent: [] }, "no collector");
}
console.log("ok - off, nothing waiting or fewer than five: nothing is sent");

// 2. Five or more: frozen now (not half an hour after the first detection) and sent. The same day again: "limited", so a
// new installation id and the same batch again; the collector counts it once.
let install;
{
  mem.clear(); mem.set(SHARE, "1");
  const c = collector(), box = store.outbox(URL_, c.send, now), seen = [];
  const go = sync.syncer(URL_, c.send, now, (e) => seen.push([e.id, e.reply === undefined ? "leaving" : "answered"]));
  add(box, 6);
  assert.equal(queue().next - time, 30 * 60000, "the store build would wait half an hour");
  let r = await go();
  assert.equal(r.state, "sent");
  assert.deepEqual(r.sent.map((e) => [e.detections, e.posts, e.reply]), [[6, 0, { id: c.calls[0].id }]]);
  assert.deepEqual([c.calls.length, c.calls[0].schema, queue().batch, queue().received, queue().pending.detections], [1, 4, undefined, 6, 0]);
  assert.deepEqual(seen, [[c.calls[0].id, "leaving"], [c.calls[0].id, "answered"]], "told of each request as it leaves and when answered");
  install = queue().install;
  assert.equal(c.calls[0].install, install);
  add(box, 5);
  time += 60000;
  r = await go();
  assert.deepEqual(r.sent.map((e) => [e.reply.error ?? "delivered", !!e.rotated]), [["limited", true], ["delivered", false]]);
  const [limited, again] = c.calls.slice(1);
  assert.equal(limited.id, again.id, "the same batch");
  assert.equal(limited.install, install);
  assert.notEqual(again.install, install, "under a new installation id");
  assert.deepEqual([queue().install, queue().batch, c.receipts.size], [again.install, undefined, 2], "the new id stays; counted once");
  assert.ok(queue().next - time >= DAY + 30000, "the store schedule resumes after a delivery");
  install = again.install;
}
console.log("ok - five or more go at once; the same day again, limited: a new installation id, the same batch, counted once");

// 3. Post records go only where the reader agreed. Agreed: schema 6 with them. Withdrawn by another page before the
// click (no event reached this one): the click removes them and sends the counts.
{
  const c = collector(), box = store.outbox(URL_, c.send, now), go = sync.syncer(URL_, c.send, now);
  c.used(install);
  mem.set(POSTS, "1");
  add(box, 5);
  box.post(record(1), build); box.post(record(2), build);
  let r = await go();
  assert.deepEqual(r.sent.map((e) => [e.posts, e.reply.error ?? e.reply.received]), [[2, "limited"], [2, 2]]);
  assert.deepEqual([c.calls[1].schema, c.calls[1].posts.length, queue().receivedPosts], [6, 2, 2]);
  add(box, 5);
  box.post(record(3), build);
  assert.equal(queue().pending.posts.length, 1);
  mem.set(POSTS, "0");
  time += 60000;
  r = await go();
  assert.deepEqual(c.calls.slice(2).map((b) => [b.schema, b.posts]), [[4, undefined], [4, undefined]], "no yes, no records");
  assert.equal(r.sent.at(-1).reply.id, c.calls.at(-1).id);
  mem.delete(POSTS);
}
console.log("ok - post records only with the reader's yes, also when it was withdrawn elsewhere");

// 4. A batch already waiting (its reply was lost) goes first, under its own id and as it was; then what is pending.
// A refusal stops the click; a second "limited" after a new id does not make a third.
{
  mem.clear(); mem.set(SHARE, "1");
  const c = collector(["lost"]), box = store.outbox(URL_, c.send, now), go = sync.syncer(URL_, c.send, now);
  add(box, 5);
  time = queue().next;
  await assert.rejects(box.flush(), /reply lost/);
  const waiting = queue().batch;
  assert.equal(c.calls.length, 1);
  add(box, 7);
  time += 1000;
  let r = await go();
  assert.deepEqual(r.sent.map((e) => [e.id === waiting.id, e.detections, e.reply.error ?? "delivered"]), [[true, 5, "delivered"], [false, 7, "limited"], [false, 7, "delivered"]],
    "the waiting batch first (the collector never stored it), then the pending ones, under a new id: the first one used today's");
  // The stand-in lost the first reply before storing anything: the waiting batch went in on this click.
  assert.deepEqual(c.calls[1], c.calls[0], "sent as it was");
  add(box, 5);
  const refusing = collector([{ error: "quota" }]);
  r = await sync.syncer(URL_, refusing.send, now)();
  assert.deepEqual([r.sent.length, r.sent[0].reply.error, refusing.calls.length, !!queue().batch], [1, "quota", 1, true], "quota: one request, the batch waits");
  const stubborn = collector([{ error: "limited", retryAt: time + DAY }, { error: "limited", retryAt: time + DAY }]);
  r = await sync.syncer(URL_, stubborn.send, now)();
  assert.deepEqual(r.sent.map((e) => [e.reply.error, !!e.rotated]), [["limited", true], ["limited", false]], "one new id per batch and click");
  assert.equal(stubborn.calls.length, 2);
  const failing = sync.syncer(URL_, async () => { throw Error("offline"); }, now);
  r = await failing();
  assert.deepEqual(r.sent.map((e) => e.reply), [{ failed: true }]);
  // Two clicks at once are one click.
  const slow = collector();
  let calls = 0;
  const once = sync.syncer(URL_, async (u, o) => { calls++; await new Promise((r) => setTimeout(r, 20)); return slow.send(u, o); }, now);
  const [a, b] = await Promise.all([once(), once()]);
  assert.equal(a, b);
  assert.equal(calls, a.sent.length);
}
console.log("ok - a waiting batch goes first under its own id; refusals and a second limited stop the click; two clicks at once are one");

// 5. What the list says of each answer, with the collector's own word in it.
{
  const e = (reply, more = {}) => sync.answer({ id: "b", posts: 0, reply, ...more });
  assert.equal(e(undefined), "发送中…");
  assert.equal(e({ id: "b" }), "已送达");
  assert.equal(e({ id: "b", received: 1 }, { posts: 3 }), "已送达，帖子记录收下 1 条");
  assert.equal(e({ error: "conflict" }), "conflict：统计服务已有这一批，算作已送达");
  assert.equal(e({ error: "limited" }, { rotated: true }), "limited：这个安装今天已经发过一批，已换一个新的随机安装编号重发");
  assert.match(e({ error: "quota" }), /^quota：.*没有存下$/);
  assert.match(e({ http: 403 }), /^HTTP 403/);
  assert.match(e({ failed: true }), /没有收到回复/);
}
// Without the flag the module draws nothing, wherever it is called from.
off.mountSyncNow({ url: URL_, section: { append() { throw Error("drawn"); } } });
console.log("ok - each answer in words; without the flag nothing is drawn");

// 6. The builds. PULSE_SYNC=1 is a test build that says so in build-info.json and in its name; it needs a collector.
// The store build has none of it, by any of its words, and neither script that ships packages takes a sync build.
const temp = mkdtempSync(join(tmpdir(), "zh-sync-"));
const root = new URL("..", import.meta.url).pathname;
const make = (name, env) => {
  const out = join(temp, name);
  execFileSync("node", ["build.mjs"], { cwd: root, env: { ...process.env, OUT_DIR: out, PULSE_DEPLOYMENT: "AKfycb" + "t".repeat(40), ...env }, stdio: "ignore" });
  return out;
};
const info = (dir) => JSON.parse(readFileSync(join(dir, "build-info.json"), "utf8"));
const manifest = (dir) => JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
// Every text file of a build, with esbuild's \uXXXX escapes of Chinese text read back.
const texts = (dir) => readdirSync(dir, { recursive: true }).filter((f) => /\.(js|mjs|html|json|css)$/.test(f) && statSync(join(dir, f)).isFile())
  .map((f) => [f, readFileSync(join(dir, f), "utf8").replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))]);
const WORDS = ["立即同步", "sync_now", "syncNow(", "mountSyncNow", "PULSE_SYNC", "pulse-sync-log", "sync-now", "随机安装编号重发"];
try {
  const tested = make("sync", { PULSE_SYNC: "1" });
  assert.deepEqual(info(tested), { channel: "test", statistics: true, countsDefault: "on", quickFirstBatch: false, syncNow: true });
  assert.deepEqual([manifest(tested).name, manifest(tested).short_name, manifest(tested).version_name], ["人乎 · 测试版", "人乎 · 测试版", `${version} test (sync now)`]);
  assert.ok(texts(tested).some(([f, t]) => f === "sidepanel.js" && t.includes("立即同步") && t.includes("src/sync_now.js")), "the flag builds the button");
  const both = make("both", { PULSE_SYNC: "1", PULSE_QUICK: "1" });
  assert.deepEqual([info(both).quickFirstBatch, info(both).syncNow, manifest(both).version_name], [true, true, `${version} test (quick first batch, sync now)`]);
  assert.throws(() => make("bare", { PULSE_SYNC: "1", PULSE_DEPLOYMENT: "" }), "the button needs a collector");
  const release = make("release", {});
  assert.deepEqual(info(release), { channel: "release", statistics: true, countsDefault: "on", quickFirstBatch: false, syncNow: false });
  for (const [file, text] of texts(release)) for (const w of WORDS) assert.equal(text.includes(w), false, `${w} in the store build's ${file}`);
  const plain = make("plain", { PULSE_DEPLOYMENT: "" });
  for (const [file, text] of texts(plain)) for (const w of WORDS) assert.equal(text.includes(w), false, `${w} in the build without statistics, ${file}`);
  console.log("ok - PULSE_SYNC=1 is a 测试版 that says so in build-info.json; the store build and the plain build have none of its code");

  // package.py and publish-store.mjs, on a copy of the tree: the release build passes, the sync build does not, nor
  // a build-info that says release but carries the flag.
  const tree = join(temp, "tree");
  mkdirSync(join(tree, "scripts"), { recursive: true });
  for (const f of ["scripts/package.py", "scripts/publish-store.mjs", "package.json"]) cpSync(join(root, f), join(tree, f));
  const run = (cmd, args, env = {}) => new Promise(done => execFile(cmd, args, { cwd: tree, env: { ...process.env, RELEASE_STATS: "on", ...env } }, (error, stdout, stderr) => done({ code: error ? error.code : 0, text: stdout + stderr })));
  const zip = () => execFileSync("python3", ["-c", "import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1],'w')\nfor n in ('manifest.json','build-info.json'): z.write(sys.argv[2]+'/'+n,n)\nz.close()", join(tree, "release", "zhihuman-chrome-web-store.zip"), join(tree, "dist")]);
  const cws = createServer((request, reply) => { reply.setHeader("Content-Type", "application/json"); reply.end("{}"); });
  await new Promise(r => cws.listen(0, "127.0.0.1", r));
  const env = { CWS_API_BASE: `http://127.0.0.1:${cws.address().port}`, CWS_ACCESS_TOKEN: "t", CWS_PUBLISHER_ID: "p" };
  try {
    const put = (from, edit) => {
      rmSync(join(tree, "dist"), { recursive: true, force: true });
      cpSync(from, join(tree, "dist"), { recursive: true });
      if (edit) edit(join(tree, "dist"));
    };
    put(release);
    let packed = await run("python3", ["scripts/package.py"]), checked = await run("node", ["scripts/publish-store.mjs", "check"], env);
    assert.deepEqual([packed.code, checked.code], [0, 0], packed.text + checked.text);
    const forged = (dir) => {
      const i = info(dir); i.syncNow = true;
      execFileSync("python3", ["-c", "import json,sys\nopen(sys.argv[1],'w').write(sys.argv[2])", join(dir, "build-info.json"), JSON.stringify(i)]);
    };
    for (const [why, from, edit] of [["the sync build", tested], ["release with the flag", release, forged]]) {
      put(from, edit);
      packed = await run("python3", ["scripts/package.py"]);
      assert.deepEqual([packed.code, /test build/.test(packed.text)], [1, true], `package.py, ${why}: ${packed.text}`);
      zip();
      checked = await run("node", ["scripts/publish-store.mjs", "check"], env);
      assert.deepEqual([checked.code, /test build/.test(checked.text)], [1, true], `publish-store, ${why}: ${checked.text}`);
    }
  } finally { cws.close(); }
  console.log("ok - scripts/package.py and scripts/publish-store.mjs refuse a build with 立即同步");

  // 7. In Chrome: the button in the statistics settings of the sync build, none in the store build. The collector is
  // the stand-in above, answering the panel's requests; the queue is written the way the model host writes it.
  const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
  try {
    const panelOf = async (dir) => {
      const id = await browser.installExtension(dir);
      const welcome = await (await browser.waitForTarget(t => t.url() === `chrome-extension://${id}/welcome.html`)).asPage();
      await welcome.close();
      const panel = await browser.newPage();
      panel.errors = [];
      panel.on("pageerror", e => panel.errors.push(e.message));
      await panel.setViewport({ width: 360, height: 760 });
      await panel.goto(`chrome-extension://${id}/sidepanel.html`);
      await panel.waitForFunction(() => document.querySelector("#btn-page"));
      // The model host looks at the queue 1.5 s after it starts: let it, before the queue is written here.
      await new Promise(r => setTimeout(r, 2500));
      await panel.click("#btn-settings");
      return { panel, id };
    };
    const shown = (panel, sel) => panel.$eval(sel, e => !!(e.offsetWidth || e.offsetHeight)).catch(() => false);
    const { panel: storePanel, id: storeId } = await panelOf(release);
    assert.deepEqual([await shown(storePanel, "#community"), await storePanel.$("#sync-now, #sync-now-btn"), /立即同步/.test(await storePanel.$eval("body", b => b.innerText))], [true, null, false]);
    await storePanel.close();
    await browser.uninstallExtension(storeId);

    const { panel } = await panelOf(tested);
    const stand = collector(), bodies = [];
    let forced = [];
    await panel.setRequestInterception(true);
    panel.on("request", async (request) => {
      if (!request.url().startsWith("https://script.google.com/")) return request.continue();
      bodies.push(JSON.parse(request.postData()));
      time = Date.now();
      const reply = forced.length ? Response.json(forced.shift()) : await stand.send(URL_, { body: request.postData() });
      request.respond({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: await reply.text() });
    });
    const put = (detections) => panel.evaluate((n) => {
      const scores = Array(101).fill(0); scores[50] = n;
      const q = JSON.parse(localStorage.getItem("outbox-cloud-v4") || "null") ?? { next: Date.now() + 86400000 };
      q.wholeOnly = true;
      q.pending = { detections: n, manual: 0, chars: 300 * n, activeDays: 1, scores };
      localStorage.setItem("outbox-cloud-v4", JSON.stringify(q));
      dispatchEvent(new StorageEvent("storage", { key: "outbox-cloud-v4" }));
    }, detections);
    const state = () => panel.$eval("#sync-now-state", e => e.textContent);
    const rows = () => panel.$$eval("#sync-now-log li", ls => ls.map(l => [l.querySelector("code").textContent, l.textContent]));
    const press = async () => { await panel.click("#sync-now-btn"); await panel.waitForFunction(() => !document.querySelector("#sync-now-btn").disabled && document.querySelector("#sync-now-state").textContent !== "正在发送…"); };
    assert.equal(await panel.$eval("#sync-now-btn", b => b.textContent), "立即同步");
    assert.equal(await panel.$eval("#sync-now", e => e.parentElement.id), "community", "in the statistics settings");
    assert.match(await panel.$eval("#sync-now-about", e => e.textContent), /^测试版专用：立刻发出待发的统计，遇到当天已发过会换一个安装编号重发；下面列出每批的批次号和回答。$/);
    assert.deepEqual(await rows(), []);
    put(4);
    await press();
    assert.equal(await state(), "检测还不够一批，暂时没有可发送的。", "fewer than five: nothing sent, and no count said");
    assert.equal(bodies.length, 0);
    put(6);
    await press();
    assert.equal(await state(), "发出 1 次请求，最后一批已送达。");
    assert.deepEqual([bodies.length, bodies[0].schema, bodies[0].detections], [1, 4, 6]);
    let list = await rows();
    assert.equal(list.length, 1);
    assert.equal(list[0][0], bodies[0].id);
    assert.match(list[0][1], /批次号 [0-9a-f-]{36} · 6 次检测 · 已送达$/);
    // The batch list is the test build's own: the reader's settings say nothing of deliveries or of what is waiting.
    assert.deepEqual(await panel.$eval("#share-progress", e => [e.hidden, e.textContent]), [true, ""], "no delivery status in the settings");
    // The same day again: limited, a new installation id, delivered.
    put(5);
    await press();
    assert.equal(await state(), "发出 2 次请求，最后一批已送达。");
    assert.deepEqual([bodies[1].id === bodies[2].id, bodies[1].install === bodies[0].install, bodies[2].install === bodies[0].install], [true, true, false]);
    list = await rows();
    assert.deepEqual(list.map(r => r[0]), [bodies[0].id, bodies[1].id, bodies[1].id]);
    assert.match(list[1][1], /limited：这个安装今天已经发过一批，已换一个新的随机安装编号重发$/);
    assert.match(list[2][1], /已送达$/);
    // A refusal is listed with the collector's word, and the batch waits.
    put(5);
    forced = [{ error: "quota" }];
    await press();
    assert.equal(await state(), "发出 1 次请求，最后一批没有送达，见下面的回答。");
    assert.match((await rows())[3][1], /quota：统计服务的额度暂时用完，没有存下$/);
    // The list is this panel's session: a reload keeps it.
    await panel.reload();
    await panel.waitForFunction(() => document.querySelector("#btn-page"));
    await panel.click("#btn-settings");
    assert.deepEqual((await rows()).map(r => r[0]), [bodies[0].id, bodies[1].id, bodies[1].id, bodies[3].id]);
    await panel.setViewport({ width: 320, height: 760 });
    assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "fits 320 px");
    if (process.env.SHOTS) { await panel.$eval("#sync-now", e => e.scrollIntoView()); await panel.screenshot({ path: join(process.env.SHOTS, "sync-now-320.png") }); }
    assert.deepEqual(panel.errors, []);
  } finally { await browser.close(); }
  console.log("ok - in Chrome: 立即同步 in the sync build's statistics settings (fewer than five, sent, limited and a new id, refused, kept on reload, 320 px); none in the store build");
} finally { rmSync(temp, { recursive: true, force: true }); }
