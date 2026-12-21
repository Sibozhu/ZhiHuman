// The statistics parts of the side panel in a real Chrome, for the kinds of build: without a collector (nothing is
// shown, nothing is kept) and the store build (the counts are on and said to be, post records need their own yes).
// Then the whole way once: a fixture page of a review, the real content script and model host with a stand-in
// model, and the record that ends up waiting in the queue. Nothing is sent: the first batch is ten minutes away and
// the collector id is made up.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { OFFLINE } from "./offline.mjs"; // nothing reaches a live website (the appeals list, a collector)

const temp = mkdtempSync(join(tmpdir(), "zh-stats-"));
const build = (name, env) => {
  const out = join(temp, name);
  execFileSync("node", ["build.mjs"], { env: { ...process.env, OUT_DIR: out, PULSE_DEPLOYMENT: "AKfycb" + "t".repeat(40), ...env }, stdio: "ignore" });
  return out;
};
const shots = process.env.SHOTS;
const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
async function open(dir, run) {
  const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
  try {
    const id = await browser.installExtension(dir);
    const welcome = await (await browser.waitForTarget(t => t.url() === `chrome-extension://${id}/welcome.html`)).asPage();
    const note = await welcome.$eval("#stats-note", e => e.hidden ? null : e.textContent);
    if (note) {
      await welcome.setViewport({ width: 360, height: 760 });
      assert.equal(await welcome.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the welcome page fits 360 px");
      if (shots) await welcome.screenshot({ path: join(shots, "welcome-360.png"), fullPage: true });
    }
    await welcome.close();
    const panel = await browser.newPage(), errors = [];
    panel.on("pageerror", e => errors.push(e.message));
    await panel.setViewport({ width: 360, height: 760 });
    await panel.goto(`chrome-extension://${id}/sidepanel.html`);
    await panel.waitForFunction(() => document.querySelector("#btn-page"));
    await new Promise(r => setTimeout(r, 600));
    await run(panel, note, browser);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
const visible = (panel, sel) => panel.$eval(sel, e => !!(e.offsetWidth || e.offsetHeight) && getComputedStyle(e).visibility !== "hidden").catch(() => false);
const text = (panel, sel) => panel.$eval(sel, e => e.textContent);
const store = (panel, key) => panel.evaluate(k => localStorage.getItem(k), key);
const stored = (panel) => Promise.all(["share-cloud-v4", "share-posts-v1", "stats-notice-v2", "outbox-cloud-v4"].map(k => store(panel, k)));
const queue = async (panel) => JSON.parse(await store(panel, "outbox-cloud-v4"));
const put = (panel, q) => panel.evaluate((q) => { localStorage.setItem("outbox-cloud-v4", JSON.stringify(q)); dispatchEvent(new StorageEvent("storage", { key: "outbox-cloud-v4" })); }, q);
const fits = (panel) => panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const shot = async (panel, name) => { if (shots) await panel.screenshot({ path: join(shots, name), fullPage: true }); };
// What the reader is shown about statistics says what is sent and why, never when or how much: no "上次送达", no
// "待发 N 次", no "满 5 次", no "下次" (the owner, 2026-12-16). The batch list of the test build's 立即同步 is not here.
const TIMING = /上次|下次|待发 ?\d|满 ?\d|\d+ ?次|\d+ ?条|小时|分钟|送达/;
const quiet = async (panel) => {
  const words = await panel.evaluate(() => ["#share-counts-about", "#share-posts-about", "#share-progress", "#waiting-title", "#stats-note", "#posts-ask"].map((s) => document.querySelector(s)?.textContent ?? "").join(" | "));
  assert.equal(TIMING.test(words.replaceAll("每 24 小时","")), false, words);
};
const pause = (ms) => new Promise(r => setTimeout(r, ms));
const reopen = async (panel) => { await panel.reload(); await panel.waitForFunction(() => document.querySelector("#btn-page")); await pause(300); };
// The yes to post records is not taken from a click that follows the card's appearing or moving by less than 700 ms
// (scrolling it into view moves it): a reader's click comes later than that, and so does this one.
const yes = async (panel) => { await panel.$eval("#posts-yes", e => e.scrollIntoView({ block: "center" })); await pause(800); await panel.click("#posts-yes"); };
// A real mouse click at a point, as the first, second … click of a multiple click.
const press = async (panel, x, y, nth = 1) => { await panel.mouse.move(x, y); await panel.mouse.down({ clickCount: nth }); await panel.mouse.up({ clickCount: nth }); };
// A stand-in for the model: ready at once, and a text that starts with 甲 is human, anything else AI.
const standIn = `self.onmessage = ({ data: m }) => {
  if (m.type === "init") postMessage({ type: "ready", modelName: "fixture", info: { backend: "wasm", threads: 1 }, aiThreshold: 0.5, tokenThreshold: 0.5, strongThreshold: 0.9 });
  if (m.type !== "score") return;
  if (m.notifyStart) postMessage({ type: "started", job: m.job });
  m.chunks.forEach((text, index) => { const p = text.startsWith("甲") ? 0.01 : 0.99; postMessage({ type: "chunk", job: m.job, index, result: { bodyTokens: text.length, pAi: p, sentences: [{ s: 0, e: text.length, mean: p }] } }); });
  postMessage({ type: "done", job: m.job });
};`;
const withStandIn = (from, name) => {
  const dir = join(temp, name);
  cpSync(from, dir, { recursive: true });
  writeFileSync(join(dir, "models", "model_manifest.json"), '{"files":[]}');
  writeFileSync(join(dir, "worker.js"), standIn);
  return dir;
};
const middle = (panel, sel, part = 0.5) => panel.$eval(sel, (e, part) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height * part]; }, part);
try {
  // An old history is still readable. No distribution is inferred from it.
  await open(new URL("../dist/", import.meta.url).pathname, async panel => {
    await panel.setViewport({ width: 320, height: 760 });
    const seed = async mode => panel.evaluate(mode => {
      const now = new Date();
      const key = offset => {
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12);
        return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
      };
      const days = Object.fromEntries([18, 51, 25, 44, 49, 23, 37].map((n, i) => [key(i - 6), n]));
      days[key(-7)] = 40;
      const dist = [[12,4,2],[28,16,7],[18,6,1],[25,12,7],[31,13,5],[13,6,4],[26,4,0]];
      const signals = { [key(-7)]: { zhihu: [0, 0, 40] } };
      if (mode === "sample") signals[key(0)] = { zhihu: [18, 1, 0] };
      if (mode === "ready") dist.forEach((v, i) => { signals[key(i-6)] = { [["zhihu","bili","douban"][i % 3]]: v }; });
      const data = { days, total: 287, chars: 362513, manual: 34, automatic: 253, sources: { zhihu: 132, bili: 100, douban: 48, web: 7 }, reuse: 33 };
      if (mode !== "legacy") data.signals = signals;
      localStorage.setItem("activity-v1", JSON.stringify(data));
      dispatchEvent(new StorageEvent("storage", { key: "activity-v1" }));
    }, mode);
    await seed("legacy");
    await panel.waitForFunction(() => document.querySelector("#today").textContent === "37");
    const height = () => panel.$eval("#activity", e => e.offsetHeight);
    const tall = await height();
    assert.ok(await panel.evaluate(() => document.querySelector("#activity").getBoundingClientRect().bottom <= document.querySelector("#btn-page").getBoundingClientRect().top));
    await shot(panel, "signals-home.png");
    for (const id of ["summary", "answer-list"]) {
      await panel.evaluate(id => { document.getElementById(id).hidden = false; }, id);
      assert.ok(await height() < tall * 0.7);
      assert.equal(await visible(panel, "#all-time"), false);
      assert.equal(await fits(panel), true);
      await panel.evaluate(id => { document.getElementById(id).hidden = true; }, id);
      assert.equal(await height(), tall);
    }
    await panel.click("#activity");
    assert.equal(await visible(panel, "#signal-empty"), true);
    assert.equal(await text(panel, "#foot-count"), "287");
    assert.equal(await panel.$("#footprint #waiting, #shared"), null);
    await seed("sample");
    await panel.waitForFunction(() => document.querySelector("#signal-progress").value === 19);
    await shot(panel, "signals-empty.png");
    await seed("ready");
    await panel.waitForSelector("#signal-report", { visible: true });
    const summary = () => panel.$$eval("#signal-bands tr", rows => rows.map(row => Array.from(row.cells, c => c.textContent)));
    const matrix = () => panel.$$eval("#signal-rows tr", rows => rows.map(row => [
      row.dataset.site, row.querySelector("small").textContent,
      ...Array.from(row.querySelectorAll("td"), cell => cell.textContent + (cell.classList.contains("win") ? "*" : ""))
    ]));
    assert.equal(await text(panel, "#signal-total"), "240");
    assert.deepEqual(await summary(), [
      ["显示为 0%", "153 次", "64%"], ["不到一半 · 1–49%", "61 次", "25%"], ["至少一半 · 50–100%", "26 次", "11%"]
    ]);
    assert.deepEqual(await matrix(), [
      ["zhihu", "92 次", "63 次*", "20 次", "9 次"],
      ["bili", "100 次", "59 次*", "29 次", "12 次"],
      ["douban", "48 次", "31 次*", "12 次", "5 次"]
    ]);
    assert.match(await text(panel, "#signal-coverage"), /7 次未计入分布/);
    assert.equal(await fits(panel), true);
    await shot(panel, "signals-320.png");
    await panel.click("#signal-report summary");
    await panel.click("#signal-period button:nth-child(2)");
    assert.equal(await text(panel, "#signal-total"), "280");
    assert.deepEqual((await summary()).map(r => r[2]), ["55%", "22%", "24%"]);
    assert.deepEqual((await matrix())[0], ["zhihu", "132 次", "63 次*", "20 次", "49 次"]);
    assert.equal(await panel.$eval("#signal-report details", e => e.open), true);
    await panel.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
    assert.equal(await fits(panel), true);
    await shot(panel, "signals-dark.png");
    await seed("legacy");
    await panel.waitForSelector("#signal-empty", { visible: true });
    await panel.evaluate(() => {
      const data = JSON.parse(localStorage.getItem("activity-v1"));
      data.signals = { [Object.keys(data.days)[1]]: { zhihu: [20, 0, 0] } };
      localStorage.setItem("activity-v1", JSON.stringify(data));
      dispatchEvent(new StorageEvent("storage", { key: "activity-v1" }));
    });
    await panel.waitForSelector("#signal-report", { visible: true });
    assert.deepEqual((await summary()).map(r => r[2]), ["100%", "0%", "0%"]);
    assert.deepEqual(await matrix(), [["zhihu", "20 次", "20 次*", "0 次", "0 次"]]);
    await panel.click("#signal-period button:first-child");
    // 0% is the result for one check, 48% the frequency of such results. Show all bands at once.
    const update = bins => panel.evaluate(bins => {
      const data = JSON.parse(localStorage.getItem("activity-v1"));
      const today = Object.keys(data.days).sort().at(-1);
      data.signals = { [today]: bins };
      data.sources = Object.fromEntries(Object.entries(bins).map(([site, row]) => [site, row.reduce((a, b) => a + b)]));
      data.total = Object.values(data.sources).reduce((a, b) => a + b);
      data.days = { [today]: data.total };
      localStorage.setItem("activity-v1", JSON.stringify(data));
      dispatchEvent(new StorageEvent("storage", { key: "activity-v1" }));
    }, bins);
    await update({ zhihu: [7, 4, 5], bili: [6, 3, 2] });
    await panel.waitForFunction(() => document.querySelector("#signal-total").textContent === "27");
    assert.deepEqual((await summary()).map(r => r.slice(1)), [["13 次", "48%"], ["7 次", "26%"], ["7 次", "26%"]]);
    assert.deepEqual(await matrix(), [["zhihu", "16 次", "7 次*", "4 次", "5 次"], ["bili", "11 次", "6 次*", "3 次", "2 次"]]);
    assert.equal(await visible(panel, "#signal-coverage"), false);
    await update({ zhihu: [7, 7, 2], bili: [6, 0, 5] });
    await panel.waitForFunction(() => document.querySelectorAll("#signal-rows .win").length === 3);
    assert.deepEqual((await matrix())[0], ["zhihu", "16 次", "7 次*", "7 次*", "2 次"]);
    await update({ zhihu: [3, 3, 3], bili: [0, 1, 8], douban: [0, 8, 1] });
    await panel.waitForFunction(() => document.querySelectorAll("#signal-rows .win").length === 5);
    assert.deepEqual(await matrix(), [
      ["zhihu", "9 次", "3 次*", "3 次*", "3 次*"],
      ["bili", "9 次", "0 次", "1 次", "8 次*"],
      ["douban", "9 次", "0 次", "8 次*", "1 次"]
    ]);
    assert.equal(await fits(panel), true);
    await panel.keyboard.press("Escape");
    assert.equal(await panel.evaluate(() => document.activeElement.id), "activity");
    assert.equal(await store(panel, "outbox-cloud-v4"), null);
  });
  console.log("ok - signal distribution: upgrade, 19/20 boundary, live update, period, simultaneous bands, ties, compact results and dark 320 px");

  // 1. No collector in the build: no card, no question, no settings section, no note on the welcome page, and
  // nothing kept, whatever the storage of an earlier build says.
  await open(new URL("../dist/", import.meta.url).pathname, async (panel, note) => {
    assert.equal(note, null);
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask")], [false, false]);
    await panel.click("#btn-settings");
    assert.equal(await visible(panel, "#community"), false);
    // What goes out, in one line: nothing about statistics in a build that sends none.
    assert.equal(await text(panel, "#foot-net"), "联网只用于下载模型、每天更新一次被申诉帖子的名单，以及读取你要检测的 PDF、B 站字幕和豆瓣正文。详情");
    await panel.click("#btn-back");
    await panel.click("#activity");
    const cleared = [];
    panel.once("dialog", d => { cleared.push(d.message()); d.dismiss(); });
    await panel.click("#foot-clear");
    assert.deepEqual(cleared, ["清空本机检测足迹？"]);
    await panel.click("#foot-back");
    await panel.evaluate(() => { for (const k of ["share-cloud-v4", "share-counts-v3", "share-posts-v1"]) localStorage.setItem(k, "1"); });
    await panel.reload();
    await panel.waitForFunction(() => document.querySelector("#btn-page"));
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask"), await store(panel, "outbox-cloud-v4"), await store(panel, "outbox-v3")], [false, false, null, null]);
  });
  console.log("ok - a build without a collector shows nothing about statistics and does nothing");

  // 2. The store build.
  const info = dir => JSON.parse(readFileSync(join(dir, "build-info.json"), "utf8"));
  const trial=build("pilot",{PULSE_DEPLOYMENT:"",PULSE_PILOT:"https://gate.example.workers.dev"});
  const trialInfo=JSON.parse(readFileSync(join(trial,"build-info.json")));
  assert.equal(trialInfo.channel,"test");
  assert.equal(trialInfo.countsDefault,"off");
  await open(trial,async(panel,note)=>{
    assert.match(note,/内测默认关闭/);
    assert.match(await text(panel,"#stats-note"),/Cloudflare/);
    assert.equal(await store(panel,"pilot-share-v1"),null);
    await panel.click("#note-ok");
    await pause(400);
    await panel.click("#btn-settings");
    assert.equal(await store(panel,"pilot-share-v1"),"1");
    assert.match(await text(panel,"#pilot-help"),/观察期只按常规回传/);
    assert.equal(await panel.$eval("#pilot-extra",e=>e.checked),false);
    await panel.click("#pilot-extra");
    assert.equal(await store(panel,"pilot-early-v1"),"1");
    await panel.click("#share-posts");
    assert.equal(await panel.$eval("#pilot-extra",e=>e.disabled),true);
    assert.ok(await fits(panel));
    await panel.click("#share-counts");
    assert.equal(await store(panel,"pilot-early-v1"),null);
    assert.equal(await store(panel,"pilot-posts-v1"),"0");
    await reopen(panel);
    assert.equal(await visible(panel,"#stats-note"),false);
  });
  const release = build("store", { PULSE_GATE: "https://gate.example.workers.dev" });
  assert.deepEqual(info(release), { channel: "release", statistics: true, adaptive: true, countsDefault: "on", quickFirstBatch: false, syncNow: false });
  // What the build tells Chrome the hidden page is for is true of counts that are on until switched off.
  const background = readFileSync(join(release, "background.js"), "utf8");
  assert.ok(background.includes("Unless the user has turned anonymous usage statistics off, it also reads the locally stored statistics queue to send scheduled batches.") && !/opted in/i.test(background));
  const manifest = JSON.parse(readFileSync(join(release, "manifest.json"), "utf8"));
  assert.ok(!manifest.host_permissions.some(h => h.includes("google")), "the collector needs no host permission");
  assert.ok(manifest.permissions.includes("alarms") && !manifest.version_name && manifest.name === "__MSG_extensionName__");
  // The switch of the retired experiment builds nothing any more; the quick first batch is still a test build.
  const quick = build("quick", { PULSE_QUICK: "1", PULSE_DETAIL: "1" });
  assert.deepEqual(info(quick), { channel: "test", statistics: true, countsDefault: "on", quickFirstBatch: true, syncNow: false });
  const qm = JSON.parse(readFileSync(join(quick, "manifest.json"), "utf8"));
  assert.deepEqual([qm.name, qm.version_name], ["人乎 · 测试版", `${version} test (quick first batch)`]);
  assert.throws(() => build("bad", { PULSE_QUICK: "1", PULSE_DEPLOYMENT: "" }), "a quick first batch needs a collector");
  for (const file of ["offscreen.js", "sidepanel.js", "sidepanel.html"]) assert.equal(/PULSE_DETAIL|share-samples|同帖对照/.test(readFileSync(join(quick, file), "utf8")), false, file);

  // 2x. The same version number was built before from code that asked first and counted nothing by default. A
  // dist/ or a store ZIP left over from it must not be packaged or submitted: both scripts want countsDefault "on".
  // They run on a copy of the tree (they read dist/ and release/ next to themselves) against a stand-in store.
  {
    const tree = join(temp, "tree"), at = (p) => new URL(p, import.meta.url).pathname;
    mkdirSync(join(tree, "scripts"), { recursive: true });
    for (const f of ["scripts/package.py", "scripts/publish-store.mjs", "package.json"]) cpSync(at("../" + f), join(tree, f));
    cpSync(release, join(tree, "dist"), { recursive: true });
    const run = (cmd, args, env = {}) => new Promise(done => execFile(cmd, args, { cwd: tree, env: { ...process.env, RELEASE_STATS: "on", ...env } }, (error, stdout, stderr) => done({ code: error ? error.code : 0, text: stdout + stderr })));
    const stamp = (fields) => writeFileSync(join(tree, "dist", "build-info.json"), JSON.stringify(fields));
    const current = info(release), { countsDefault, ...older } = current;
    const store = createServer((request, reply) => { reply.setHeader("Content-Type", "application/json"); reply.end("{}"); });
    await new Promise(r => store.listen(0, "127.0.0.1", r));
    const cws = { CWS_API_BASE: `http://127.0.0.1:${store.address().port}`, CWS_ACCESS_TOKEN: "t", CWS_PUBLISHER_ID: "p" };
    try {
      let packed = await run("python3", ["scripts/package.py"]);
      assert.deepEqual([packed.code, /zhihuman-chrome-web-store\.zip/.test(packed.text)], [0, true], packed.text);
      let checked = await run("node", ["scripts/publish-store.mjs", "check"], cws);
      assert.deepEqual([checked.code, /can be submitted/.test(checked.text)], [0, true], checked.text);
      // The ZIP is from the earlier code: refused, whatever dist/ holds now.
      for (const [fields, why] of [[older, "no field"], [{ ...current, countsDefault: "ask" }, "another value"]]) {
        stamp(fields);
        packed = await run("python3", ["scripts/package.py"]);
        assert.deepEqual([packed.code, /built from older code/.test(packed.text)], [1, true], `package.py, ${why}: ${packed.text}`);
      }
      // package.py refused, so the good ZIP is still there; now put an older one in its place.
      stamp(older);
      execFileSync("python3", ["-c", "import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1],'w')\nfor n in ('manifest.json','build-info.json'): z.write(sys.argv[2]+'/'+n,n)\nz.close()", join(tree, "release", "zhihuman-chrome-web-store.zip"), join(tree, "dist")]);
      checked = await run("node", ["scripts/publish-store.mjs", "check"], cws);
      assert.deepEqual([checked.code, /built from older code/.test(checked.text)], [1, true], `publish-store: ${checked.text}`);
    } finally { store.close(); }
  }
  console.log("ok - packaging and the store check refuse a build of this version that did not have the counts on by default");

  // 2a. Nobody chose anything: the counts are on, and the panel says so once, first thing, with a way out right
  // there. The question about posts is a separate matter and is not on screen with it: it comes the next time the
  // panel opens. "知道了", then "不用".
  await open(release, async (panel, note) => {
    assert.equal(note, "使用统计已开启，帮我们了解人乎用得怎么样：每天最多发两批汇总，含北京日期和次数、字数、分数分布、各平台次数和分数总和、客户端类别、插件和模型版本、活跃日间隔、随机编号。不含正文和网址。不想分享，可以在侧边栏关闭。详情");
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask")], [true, false], "one card at a time");
    const tops = () => panel.evaluate(() => ["header", "#stats-note", "#btn-page", "#note-off"].map(s => document.querySelector(s).getBoundingClientRect()).map((r, i) => i === 3 ? r.bottom : r.top));
    const [head, card, main, end] = await tops();
    assert.ok(head < card && card < 80 && card < main && end < 760, `the notice is the first thing in the panel (${head}, ${card}, ${main}, ${end})`);
    // … also when the panel is full of results: it does not depend on scrolling to the end.
    await panel.evaluate(() => { document.querySelector("#summary").hidden = false; const li = document.createElement("li"); li.style.height = "2400px"; document.querySelector("#chunks").append(li); });
    assert.deepEqual([(await tops())[1], (await tops())[3]], [card, end], "results do not move the notice");
    await panel.evaluate(() => { document.querySelector("#summary").hidden = true; document.querySelector("#chunks").replaceChildren(); });
    assert.deepEqual(await stored(panel), [null, null, null, null], "nothing is written by looking");
    assert.equal(await panel.$eval("#stats-note h2", e => e.textContent), "使用统计已开启");
    // What is sent and what for, in one sentence (the store asks for both on the card itself); the rest is on the
    // privacy page behind 「详情」.
    assert.equal(await text(panel, "#stats-note p"), "帮我们了解人乎用得怎么样：每天最多发两批汇总，含北京日期和次数、字数、分数分布、各平台次数和分数总和、客户端类别、插件和模型版本、活跃日间隔、随机编号。不含正文和网址。不想分享，点「关闭」就好。详情");
    assert.equal(/匿名/.test(await text(panel, "#main") + await text(panel, "#settings") + await text(panel, "#footprint")), false, "a batch with an installation number is not called anonymous");
    assert.deepEqual(await panel.$$eval("#stats-note button", els => els.map(e => e.textContent)), ["知道了", "关闭"]);
    assert.deepEqual(await panel.$$eval("a.stats-what", els => els.map(e => [e.parentElement.closest("[id]").id, e.textContent, /privacy\/#stats$/.test(e.href)])),
      [["stats-note", "详情", true], ["posts-ask", "详情", true], ["share-counts-about", "详情", true], ["share-posts-about", "详情", true]]);
    await shot(panel, "panel-cards.png");
    // 320 px wide, and in the dark: nothing runs off the side.
    await panel.setViewport({ width: 320, height: 760 });
    assert.equal(await fits(panel), true, "the card fits 320 px");
    await panel.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
    await shot(panel, "panel-cards-320-dark.png");
    await panel.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
    await panel.setViewport({ width: 360, height: 760 });
    // The settings say the same: the first switch on, the second off and free to use.
    await panel.click("#btn-settings");
    assert.equal(await text(panel, "#community h3"), "使用统计与帖子信息");
    // 怎么读这个结果: with statistics on by default, the line about the network says they go out too, and the first
    // line speaks of the text checked, not of all page text (titles and authors go out with post records).
    assert.deepEqual(await panel.$$eval("#how + ul > li:nth-child(-n+2)", els => els.map(e => e.textContent)),
      ["检测全部在本机完成，正文不会上传。", "除了使用统计和你选择分享的帖子信息，联网只用于下载模型、每天更新一次被申诉帖子的名单，以及读取你要检测的 PDF、B 站字幕和豆瓣正文。详情"]);
    assert.match(await panel.$eval("#foot-net a", e => e.href), /^https:\/\/zhihuman\.web\.app\/privacy\/$/);
    assert.equal(await text(panel, "#foot-train"), "当前模型：zhihuman-AI-text-detect-0.9，训练数据来自知乎、论文等，其他文体未经独立验证；英文检测暂时关闭。");
    assert.deepEqual(await panel.$$eval("#share-counts, #share-posts", els => els.map(e => [e.checked, e.disabled])), [[true, false], [false, false]]);
    assert.equal(await panel.$("#pilot-extra"),null,"no standalone early switch");
    assert.equal(await panel.$("#pilot-help"),null,"no extra settings paragraph");
    assert.equal(await panel.$("#share-platforms"),null,"one switch for aggregate usage");
    assert.equal(await store(panel, "share-posts-v1"), null);
    assert.match(await text(panel, "#community"), /分享使用统计\s*帮我们了解人乎用得怎么样：.*分享检测过的帖子信息\s*分享标题、.*默认关闭。.*详情/s);
    assert.equal(/基础统计/.test(await text(panel, "#main") + await text(panel, "#settings") + await text(panel, "#footprint")), false, "one name for the counts");
    assert.equal(await text(panel, "#share-counts-about"), "帮我们了解人乎用得怎么样：每天最多发两批汇总，含北京日期和次数、字数、分数分布、各平台次数和分数总和、客户端类别、插件和模型版本、活跃日间隔、随机编号。不含正文和网址。详情");
    await panel.setViewport({width:320,height:760});
    await panel.evaluate(()=>{
      Object.defineProperty(navigator,"clipboard",{value:{writeText:async s=>{window.copied=s;}}});
    });
    assert.equal(await fits(panel),true);
    assert.equal(await panel.$("#report-diagnostics textarea,#report-preview,#report-refresh"),null);
    assert.equal(await panel.evaluate(()=>window.copied),undefined);
    const beforeCopy=await stored(panel);
    await panel.click("#report-copy");
    await panel.waitForFunction(()=>document.getElementById("report-status").textContent==="已复制");
    const copy=await panel.evaluate(()=>window.copied);
    assert.match(copy,/等待首批常规回执/);
    assert.match(copy,/帖子分享 · 关闭/);
    assert.match(copy,/后台调度/);
    assert.match(copy,/自动标记/);
    assert.doesNotMatch(copy,/https?:|chrome-extension|Mozilla|script.google|outbox-/);
    assert.deepEqual(await stored(panel),beforeCopy);
    assert.equal(await fits(panel),true);
    assert(!(await text(panel,"#settings")).includes("等待首批常规回执"));
    await shot(panel,"report-copy.png");
    await panel.evaluate(()=>Object.defineProperty(navigator.clipboard,"writeText",{configurable:true,value:async()=>{throw Error("denied");}}));
    await panel.click("#report-copy");
    await panel.waitForFunction(()=>document.getElementById("report-status").textContent.includes("未能复制"));
    assert.equal(await panel.$("#report-diagnostics textarea"),null);
    assert.equal(await fits(panel),true);
    await panel.evaluate(()=>Object.defineProperty(navigator.clipboard,"writeText",{value:async s=>{window.copied=s;}}));
    await panel.click("#report-copy");
    await panel.waitForFunction(()=>document.getElementById("report-status").textContent==="已复制");
    await panel.setViewport({width:360,height:760});
    // The second place where post records are agreed to says what the question says: the reader's own acts, the
    // fingerprint, and what it is for.
    assert.equal(await text(panel, "#share-posts-about"), "分享标题、作者、赞评数、检测分数、正文指纹和展开或点开操作，不含正文。这会让人乎知道你读过哪些帖子，用于改进模型。每 24 小时最多一批。默认关闭。开启后独立发送，关闭使用统计不会停止帖子分享。详情");
    assert.equal(/公开帖子|不含你的账号|不带安装编号/.test(await text(panel, "#community")), false);
    // No status line while nothing is wrong: nothing about when the first batch leaves or how much is waiting.
    assert.deepEqual([await visible(panel, "#share-progress"), await visible(panel, "#waiting-title"), await text(panel, "#share-progress")], [false, false, ""]);
    await quiet(panel);
    // Only the switch and its title switch it. The long explanation is text to read: a click in it changes nothing.
    assert.deepEqual(await panel.$$eval("#share-counts, #share-posts", els => els.map(e => [[...e.labels].map(l => l.textContent), document.getElementById(e.getAttribute("aria-describedby")).closest("label")])), [[["分享使用统计"], null], [["分享检测过的帖子信息"], null]]);
    for (const about of ["#share-counts-about", "#share-posts-about"]) {
      await panel.click(about, { offset: { x: 30, y: 30 } });
      assert.deepEqual([await stored(panel), await panel.$$eval("#share-counts, #share-posts", els => els.map(e => e.checked))], [[null, null, null, null], [true, false]], `a click on the words of ${about} is not a choice`);
    }
    // Nor does a click in the empty part of the row, between the title and the switch. A screen reader names each
    // switch by its title, as before.
    for (const [sw, name] of [["#share-counts", "分享使用统计"], ["#share-posts", "分享检测过的帖子信息"]]) {
      const [gx, gy, width] = await panel.$eval(sw, e => { const t = (e.labels[0].querySelector("span") ?? e.labels[0]).getBoundingClientRect(), s = e.getBoundingClientRect(); return [(t.right + s.left) / 2, s.top + s.height / 2, s.left - t.right]; });
      assert.ok(width > 40, `there is a gap to click in (${width} px)`);
      await press(panel, gx, gy);
      assert.deepEqual([await stored(panel), await panel.$$eval("#share-counts, #share-posts", els => els.map(e => e.checked))], [[null, null, null, null], [true, false]], `a click between the title and ${sw} is not a choice`);
      const node = await panel.accessibility.snapshot({ root: await panel.$(sw) });
      assert.deepEqual([node.role, node.name], ["checkbox", name]);
    }
    // The title and the switch itself do switch it.
    const flips = async (sel, sw) => { const was = await panel.$eval(sw, e => e.checked); await panel.click(sel); return [was, await panel.$eval(sw, e => e.checked)]; };
    assert.deepEqual([await flips("label[for=share-posts]", "#share-posts"), await flips("#share-posts", "#share-posts"), await flips("label[for=share-counts]", "#share-counts"), await flips("#share-counts", "#share-counts")],
      [[false, true], [true, false], [true, false], [false, true]]);
    await panel.evaluate(() => { for (const k of ["share-cloud-v4", "share-posts-v1", "outbox-cloud-v4"]) localStorage.removeItem(k); dispatchEvent(new StorageEvent("storage", {})); });
    assert.deepEqual([await stored(panel), await panel.$$eval("#share-counts, #share-posts", els => els.map(e => [e.checked, e.disabled]))], [[null, null, null, null], [[true, false], [false, false]]]);
    await panel.click("#btn-back");
    // By keyboard: from the link in the card, Tab reaches "知道了", and Enter presses it.
    await panel.focus("#share-what");
    await panel.keyboard.press("Tab");
    assert.equal(await panel.evaluate(() => document.activeElement.id), "note-ok");
    await panel.keyboard.press("Enter");
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask"), ...await stored(panel)], [false, false, null, null, "1", null], "read and kept on: the choice itself stays open, and the question does not take the card's place");
    await pause(900);
    assert.equal(await visible(panel, "#posts-ask"), false, "not later in the same panel either");
    // The next time the panel opens, the question is there.
    await reopen(panel);
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask")], [false, true]);
    assert.equal(await panel.$eval("#posts-ask h2", e => e.textContent), "也分享检测过的帖子信息？");
    assert.deepEqual(await panel.$$eval("#posts-ask p", els => els.map(e => e.textContent.trim())), ["愿意的话，也请帮我们把模型调得更准：分享自动检测过的帖子的标题、作者、赞评数、检测分数，以及你有没有展开或点开过。不含正文，只留一个无法还原的指纹；这也会让人乎知道你刷到过哪些帖子，随时可以在设置里关掉。每 24 小时最多单独发一批，关闭使用统计后仍会分享。详情"]);
    await quiet(panel);
    assert.equal(/公开帖子|不含你的账号/.test(await text(panel, "#posts-ask")), false);
    assert.deepEqual(await panel.$$eval("#posts-ask button", els => els.map(e => [e.textContent, e.className])), [["分享帖子信息", ""], ["不用", ""]], "neither answer is the highlighted one");
    assert.equal(await fits(panel), true);
    await shot(panel, "panel-question.png");
    await panel.focus("#posts-yes");
    await panel.keyboard.press("Tab");
    assert.equal(await panel.evaluate(() => document.activeElement.id), "posts-no");
    await panel.keyboard.press("Enter");
    assert.deepEqual([await visible(panel, "#posts-ask"), ...await stored(panel)], [false, null, "0", "1", null]);
    // In the settings: post records on, then the counts off, which leaves explicitly authorized sharing on.
    await panel.click("#btn-settings");
    await panel.click("#share-posts");
    assert.deepEqual([await store(panel, "share-posts-v1"), await visible(panel, "#waiting")], ["independent", false], "an empty queue has no UI");
    await shot(panel, "panel-settings.png");
    await panel.click("#share-counts");
    assert.deepEqual(await stored(panel), ["0", "independent", "1", null]);
    assert.deepEqual(await panel.$$eval("#share-counts, #share-posts", els => els.map(e => [e.checked, e.disabled])), [[false, false], [true, false]], "an explicit standalone choice persists");
    assert.deepEqual([await visible(panel, "#share-progress"), await visible(panel, "#waiting-title")], [false, false]);
    // Keyboard: the settings open with focus on the back button, and Escape leaves them.
    // An off switch is visible on its own: 3.4:1 against the page (the colour settles after a short transition).
    await panel.waitForFunction(() => getComputedStyle(document.querySelector("#share-counts")).backgroundColor === "rgb(134, 140, 149)", { timeout: 3000 });
    await panel.keyboard.press("Escape");
    assert.deepEqual([await visible(panel, "#settings"), await visible(panel, "#main"), await panel.evaluate(() => document.activeElement.id)], [false, true, "btn-settings"]);
    await panel.click("#btn-settings");
    assert.equal(await panel.evaluate(() => document.activeElement.id), "btn-back");
    await panel.reload();
    await panel.waitForFunction(() => document.querySelector("#btn-page"));
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask")], [false, false], "neither is shown again");
    await panel.click("#activity");
    assert.equal(await panel.$("#shared, #footprint #waiting"), null);
    assert.equal(await text(panel, "#foot-local"), "本机统计");
    await panel.evaluate(() => { localStorage.setItem("share-cloud-v4", "1"); dispatchEvent(new StorageEvent("storage", { key: "share-cloud-v4" })); });
    assert.equal(await panel.$("#shared, #footprint #waiting"), null);
  });
  console.log("ok - store build: counts on and said so once, first thing; the posts question on its own the next time, unhighlighted; explanations do not switch; off deletes; keyboard, 320 px, no Google host permission");

  // 2a'. The yes to post records is never taken from a click that was meant for something else. A real double
  // click on "知道了", at several widths (in the earlier layout its second click landed on "分享帖子信息"); then the
  // three things the button itself refuses: a click right after the card appeared, right after it moved, and the
  // second click of a double click.
  await open(release, async (panel) => {
    const fresh = async (keys = {}) => {
      await panel.evaluate((keys) => { for (const k of ["share-cloud-v4", "share-posts-v1", "stats-notice-v2"]) localStorage.removeItem(k); for (const [k, v] of Object.entries(keys)) localStorage.setItem(k, v); }, keys);
      await reopen(panel);
    };
    for (const width of [320, 360, 424, 480, 600, 792]) {
      await panel.setViewport({ width, height: 900 });
      await fresh();
      const [x, y] = await middle(panel, "#note-ok", 0.75);
      await press(panel, x, y, 1); await pause(120); await press(panel, x, y, 2);
      assert.deepEqual([...await stored(panel), await visible(panel, "#stats-note"), await visible(panel, "#posts-ask")], [null, null, "1", null, false, false], `a double click on 知道了 at ${width} px is not a yes to post records`);
      await pause(900);
      await press(panel, x, y, 1);
      assert.equal(await store(panel, "share-posts-v1"), null, `nor is a later click in the same place (${width} px)`);
    }
    await panel.setViewport({ width: 424, height: 1500 }); // tall enough to show the question without scrolling
    // Appearing: the counts are switched on elsewhere, the question comes up, and a click lands on it at once.
    await fresh({ "stats-notice-v2": "1", "share-cloud-v4": "0" });
    assert.equal(await visible(panel, "#posts-ask"), false);
    await panel.evaluate(() => { localStorage.setItem("share-cloud-v4", "1"); dispatchEvent(new StorageEvent("storage", { key: "share-cloud-v4" })); });
    let [x, y] = await middle(panel, "#posts-yes");
    await press(panel, x, y);
    assert.deepEqual([await visible(panel, "#posts-ask"), await store(panel, "share-posts-v1")], [true, null], "a click within 700 ms of the question appearing is ignored");
    // … and the button shows it: aria-disabled and faded while it waits, until a timer ends that.
    const waits = () => panel.$eval("#posts-yes", e => [e.getAttribute("aria-disabled"), getComputedStyle(e).opacity]);
    assert.deepEqual(await waits(), ["true", "0.5"]);
    await pause(800);
    assert.deepEqual(await waits(), [null, "1"]);
    await press(panel, x, y);
    assert.deepEqual([await visible(panel, "#posts-ask"), await store(panel, "share-posts-v1")], [false, "independent"], "the same click later is a yes");
    // Moving: something above the question grows, and the button is now where something else was.
    await fresh({ "stats-notice-v2": "1" });
    await pause(800);
    await panel.$eval("#status", e => { e.style.height = "90px"; });
    await panel.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    [x, y] = await middle(panel, "#posts-yes");
    await press(panel, x, y);
    assert.equal(await store(panel, "share-posts-v1"), null, "a click within 700 ms of the question moving is ignored");
    // … scrolling moves it as well.
    await pause(800);
    await panel.evaluate(() => { document.body.style.minHeight = "2400px"; scrollBy(0, 60); });
    await panel.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    [x, y] = await middle(panel, "#posts-yes");
    await press(panel, x, y);
    assert.equal(await store(panel, "share-posts-v1"), null, "a click right after scrolling is ignored");
    // The second click of a double click, wherever the first one went.
    await pause(800);
    await press(panel, x, y, 2);
    assert.equal(await store(panel, "share-posts-v1"), null, "the second click of a double click is ignored");
    await pause(800);
    await press(panel, x, y);
    assert.equal(await store(panel, "share-posts-v1"), "independent");
    // Focusing the button scrolls it into view. That scroll is the reader's own doing, not the button moving under
    // the pointer: Enter right after it is a yes.
    await fresh({ "stats-notice-v2": "1" });
    await panel.evaluate(() => { document.body.style.minHeight = "4000px"; scrollTo(0, scrollY + document.querySelector("#posts-yes").getBoundingClientRect().bottom + 300); });
    await pause(800);
    const top = await panel.evaluate(() => [scrollY, document.querySelector("#posts-yes").getBoundingClientRect().bottom < 0, document.querySelector("#posts-yes").getAttribute("aria-disabled")]);
    assert.deepEqual(top.slice(1), [true, null], "the button is above the view and its guard is over");
    await panel.evaluate(() => new Promise(r => { addEventListener("scroll", () => requestAnimationFrame(r), { once: true }); document.querySelector("#posts-yes").focus(); }));
    assert.ok(await panel.evaluate(() => scrollY) < top[0], "focusing it scrolled the panel");
    assert.equal(await panel.$eval("#posts-yes", e => e.getAttribute("aria-disabled")), null, "and the guard did not start again");
    await panel.keyboard.press("Enter");
    assert.equal(await store(panel, "share-posts-v1"), "independent", "Enter on the focused button is a yes");
  });
  console.log("ok - store build: a double click on 知道了 is never a yes to post records (320 to 792 px); the yes ignores clicks right after appearing, moving or scrolling, and second clicks, and shows that it does");

  // 2a''. With the model downloaded, as most readers see the panel. Answering the card with a double click: its second
  // click must not land on what moves up into the card's place (the switch 切换页面时自动检测, which asks for access
  // to every site, or the button that opens the footprint page). The card keeps its place, invisible, until the
  // pointer leaves it or a second has passed, and second clicks in the panel are swallowed meanwhile.
  await open(withStandIn(release, "ready"), async (panel) => {
    const fresh = async () => {
      await panel.evaluate(() => { for (const k of ["share-cloud-v4", "share-posts-v1", "stats-notice-v2", "outbox-cloud-v4", "follow"]) localStorage.removeItem(k); });
      await reopen(panel);
      // The model is on this computer: the panel offers no download (it loads the model when it first needs it).
      await pause(300);
      assert.equal(await panel.$eval("#model-box", e => e.hidden), true);
      await panel.evaluate(() => { window.asked = 0; for (const api of [globalThis.chrome, globalThis.browser]) if (api?.permissions) api.permissions.request = async () => { window.asked++; return false; }; });
    };
    const state = () => panel.evaluate(() => [document.querySelector("#opt-follow").checked, localStorage.getItem("follow"), document.querySelector("#footprint").hidden, window.asked]);
    for (const button of ["#note-ok", "#note-off"]) for (let width = 300; width <= 700; width += 40) {
      await panel.setViewport({ width, height: 760 });
      await fresh();
      assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask"), await state()], [true, false, [false, null, true, 0]], `before, at ${width} px`);
      const [x, y] = await middle(panel, button, 0.6);
      await press(panel, x, y, 1); await pause(120); await press(panel, x, y, 2);
      await pause(200);
      assert.deepEqual([await visible(panel, "#stats-note"), await panel.$eval("#stats-note", e => e.inert), await state()], [false, true, [false, null, true, 0]], `a double click on ${button} at ${width} px: the card is gone from sight, its place is kept`);
      await pause(1000);
      assert.deepEqual([await panel.$eval("#stats-note", e => e.hidden), await state(), await store(panel, "share-posts-v1")], [true, [false, null, true, 0], null], `a second later at ${width} px (${button})`);
    }
    // The pointer leaving the card ends the wait at once. If it slipped off between the two clicks, the second
    // click is still not taken by what moved up: here the switch below.
    await panel.setViewport({ width: 600, height: 760 });
    await fresh();
    const [x, y] = await middle(panel, "#note-ok", 0.6);
    await press(panel, x, y);
    await pause(100);
    assert.equal(await panel.$eval("#stats-note", e => e.hidden), false);
    await panel.mouse.move(x, 2);
    await pause(100);
    assert.equal(await panel.$eval("#stats-note", e => e.hidden), true, "the pointer left the card");
    const [fx, fy] = await middle(panel, "#opt-follow");
    await press(panel, fx, fy, 2);
    await pause(200);
    assert.deepEqual(await state(), [false, null, true, 0], "a second click that slipped off the card");
    // A second later a click is an ordinary click again.
    await pause(1000);
    await press(panel, fx, fy);
    await pause(200);
    assert.deepEqual((await state()).slice(0, 2), [false, "0"], "the switch was clicked (access was refused here)");
    assert.equal((await state())[3], 1);
    // A result: the note under it. The current model (laya3) is not the one the spot check found to flag human prose
    // and reporting (RBT3), so the note does not say it does.
    await panel.type("#text", "乙".repeat(240));
    await panel.click("#btn-page");
    await panel.waitForFunction(() => document.body.dataset.state === "done" && document.querySelector("#sum-scope").textContent, { timeout: 15000 });
    assert.equal(await text(panel, "#sum-scope"), "有 AI 信号不等于 AI 写的，结果请谨慎看待。");
  });
  console.log("ok - store build, model downloaded: a double click on 知道了 or 关闭 (300 to 700 px) switches nothing below the card, opens nothing and asks for no permission");

  // 2b. "关闭" on the card. Later the counts are switched on in the settings and post records are agreed to; then
  // the list of what is waiting.
  await open(release, async (panel, note, browser) => {
    await panel.click("#note-off");
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask"), ...await stored(panel)], [false, false, "0", null, "1", null]);
    await panel.click("#btn-settings");
    assert.deepEqual(await panel.$$eval("#share-counts, #share-posts", els => els.map(e => [e.checked, e.disabled])), [[false, false], [false, false]]);
    // The yes given to the comparison experiment of an earlier build is not a yes to post records.
    await panel.evaluate(() => { localStorage.setItem("post-comparison-v1", "1"); dispatchEvent(new StorageEvent("storage", {})); });
    await panel.click("#share-counts");
    assert.deepEqual([await store(panel, "share-cloud-v4"), await panel.$eval("#share-posts", e => [e.checked, e.disabled])], ["1", [false, false]]);
    await panel.click("#btn-back");
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask")], [false, false], "the card was answered in this panel: the question waits for the next time");
    await reopen(panel);
    assert.deepEqual([await visible(panel, "#stats-note"), await visible(panel, "#posts-ask")], [false, true], "the counts were chosen, so only the question about posts is left");
    await yes(panel);
    assert.deepEqual([await visible(panel, "#posts-ask"), await store(panel, "share-posts-v1")], [false, "independent"]);

    // A queue as the outbox leaves it: one record in a batch that is waiting for its confirmation, 26 not sent yet.
    const day = Math.floor(Date.now() / 86400000), made = { v: version, model: "laya-test-023", th: [0.5, 0.4, 0.8] }, uuid = (n) => `0f8fad5b-d9cb-469f-a165-7086772895${n}`;
    const zhihu = { p: "zhihu", t: "answer", id: "111", title: "社区图书馆怎么改进？", author: { id: "reader-notes", name: "读者小记" }, at: 1714979289, n: { like: 12000, comment: 0 }, approx: ["like"],
      x: { question: "987654321", truncated: true }, s: 72, c: 2400, total: 9000, sents: 40, scope: "head", where: "list", act: "expanded", fp: "ab".repeat(12), day };
    const bili = { p: "bili", t: "video", id: "BV1xx411c7mD", s: 3, c: 600, scope: "full", where: "page", fp: "cd".repeat(12), day, b: 1 };
    const douban = { p: "douban", t: "movie", id: "9001", title: "一部慢电影", n: { like: 1203 }, x: { stars: 4 }, s: 50, c: 1320, scope: "full", where: "list", act: "folded", fp: "ef".repeat(12), day };
    const more = Array.from({ length: 24 }, (_, i) => ({ p: "zhihu", t: "article", id: String(500 + i), s: i, c: 300, scope: "full", where: "page", fp: "01".repeat(12), day }));
    const waiting = { next: Date.now() + 3600000, frozen: Date.now() - 60000, confirmed: Date.now() - 86400000, received: 12, receivedPosts: 3, attempt: 1, install: uuid(10),
      batch: { schema: 6, id: uuid(11), install: uuid(10), detections: 6, manual: 0, activeDays: 1, chars: 1800, scores: Array(101).fill(0), builds: [made], posts: [douban] },
      pending: { detections: 30, manual: 0, chars: 9000, activeDays: 1, scores: Array(101).fill(0), builds: [made, { ...made, v: "0.23.1" }], posts: [zhihu, bili, ...more] } };
    await put(panel, waiting);
    await panel.click("#activity");
    assert.equal(await visible(panel, "#waiting"), false);
    assert.equal(await panel.$$eval("#foot-week > div", els => els.length), 7);
    await panel.click("#foot-back");
    await panel.click("#btn-settings");
    assert.equal(await panel.$eval("#waiting", details => details.open), false);
    assert.equal(await panel.$("#waiting-list .post"), null);
    await panel.click("#waiting-title");
    await panel.waitForSelector("#waiting-list .post");
    assert.deepEqual([await visible(panel, "#waiting"), await text(panel, "#waiting-title"), await visible(panel, "#waiting-clear")], [true, "查看并删除待发记录", true]);
    const heads = () => panel.$$eval("#waiting-list .post > summary", els => els.map(e => [...e.children].map(c => c.textContent)));
    assert.deepEqual((await heads()).slice(0, 3), [["豆瓣 · 影评 · 50%", "一部慢电影", "已发出，等待确认"], ["知乎 · 回答 · 72%", "社区图书馆怎么改进？"], ["B 站 · 视频 · 3%", "标题未读到"]]);
    assert.deepEqual([(await heads()).length, await panel.$$eval("#waiting-list .post", els => els.filter(e => e.open).length), await text(panel, "#waiting-list > button")], [20, 0, "显示更多"]);
    // Everything a record holds, field by field; what was not read is said to be absent, not left out.
    const rows = (n) => panel.$eval(`#waiting-list .post:nth-of-type(${n}) dl`, dl => { const out = []; for (const dt of dl.querySelectorAll("dt")) out.push([dt.textContent, dt.nextElementSibling.textContent]); return out; });
    const when = (s) => panel.evaluate((s) => new Date(s * 1000).toLocaleString("zh-CN", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }), s);
    const date = new Date(day * 86400000).toISOString().slice(0, 10);
    assert.deepEqual(await rows(2), [["平台", "知乎"], ["类型", "回答"], ["帖子编号", "111"], ["标题", "社区图书馆怎么改进？"], ["作者昵称", "读者小记"], ["作者主页编号", "reader-notes"], ["发布时间", await when(1714979289)],
      ["赞同", "约 12000"], ["评论", "0"], ["收藏", "未读到"], ["喜欢", "未读到"], ["所属问题", "987654321"], ["试读截断", "是"], ["编辑时间", "未读到"], ["作者关注者", "未读到"],
      ["检测分数", "72%"], ["检测的字数", "2400"], ["全文字数", "9000"], ["句子数", "40"], ["检测范围", "开头部分"], ["你当时所在的页面", "列表"], ["你的操作", "展开过"], ["正文指纹", "ab".repeat(12)],
      ["检测日期（UTC）", date], ["版本和模型", `${version} · laya-test-023 · 阈值 0.5 / 0.4 / 0.8`]]);
    assert.deepEqual(await rows(3), [["平台", "B 站"], ["类型", "视频"], ["帖子编号", "BV1xx411c7mD"], ["标题", "未读到"], ["作者昵称", "未读到"], ["作者主页编号", "未读到"], ["发布时间", "未读到"],
      ["点赞", "未读到"], ["评论", "未读到"], ["收藏", "未读到"], ["分享", "未读到"], ["播放", "未读到"], ["弹幕", "未读到"], ["投币", "未读到"], ["时长（秒）", "未读到"], ["分区", "未读到"], ["字幕来源", "未读到"],
      ["检测分数", "3%"], ["检测的字数", "600"], ["全文字数", "未发送"], ["句子数", "未发送"], ["检测范围", "全文"], ["你当时所在的页面", "帖子自己的页面"], ["你的操作", "没有记录"], ["正文指纹", "cd".repeat(12)],
      ["检测日期（UTC）", date], ["版本和模型", "0.23.1 · laya-test-023 · 阈值 0.5 / 0.4 / 0.8"]]);
    assert.deepEqual((await rows(1)).filter(([k]) => ["有用", "没用", "回应", "评分（星）", "所属作品", "你的操作"].includes(k)), [["有用", "1203"], ["回应", "未读到"], ["没用", "未读到"], ["评分（星）", "4"], ["所属作品", "未读到"], ["你的操作", "折叠着检测，没有展开"]]);
    // Opened by keyboard; a redraw (the queue is written all the time) keeps what the reader opened.
    await panel.focus("#waiting-list .post:nth-of-type(2) > summary");
    await panel.keyboard.press("Enter");
    await panel.evaluate(() => dispatchEvent(new StorageEvent("storage", { key: "outbox-cloud-v4" })));
    await put(panel, { ...waiting, pending: { ...waiting.pending, detections: 31 } });
    assert.deepEqual(await panel.$$eval("#waiting-list .post", els => els.map((e, i) => e.open && i).filter(Boolean)), [1]);
    assert.equal(await visible(panel, "#waiting-list .post:nth-of-type(2) dl"), true);
    // … and the keyboard focus: on a row that did not change, and on one that was drawn again because its record
    // changed (the reader clicked the post in another tab). Rows that did not change are the same elements as before.
    const focus = () => panel.evaluate(() => { const a = document.activeElement, row = a.closest?.("#waiting-list .post"); return [row ? [...row.parentNode.children].indexOf(row) : null, a.tagName, a.tagName === "SUMMARY" ? a.firstChild.textContent : a.id || a.textContent]; });
    assert.deepEqual(await focus(), [1, "SUMMARY", "知乎 · 回答 · 72%"]);
    await panel.evaluate(() => { for (const e of document.querySelectorAll("#waiting-list .post")) e.was = true; });
    await put(panel, { ...waiting, pending: { ...waiting.pending, detections: 32, posts: [{ ...zhihu, act: "clicked" }, { ...bili, s: 4 }, ...more] } });
    assert.deepEqual([await focus(), await panel.$$eval("#waiting-list .post", els => els.map((e, i) => !e.was && i).filter(n => n !== false)), await panel.$$eval("#waiting-list .post", els => els.map((e, i) => e.open && i).filter(Boolean))],
      [[1, "SUMMARY", "知乎 · 回答 · 72%"], [1, 2], [1]], "only the two changed rows were made again; focus and the open row stayed");
    assert.deepEqual((await rows(2)).filter(([k]) => k === "你的操作"), [["你的操作", "点开过"]]);
    await panel.keyboard.press("Tab"); // the link to the post
    await panel.keyboard.press("Tab"); // the delete button of the open row
    assert.deepEqual(await focus(), [1, "BUTTON", "删除这条"]);
    await put(panel, { ...waiting, pending: { ...waiting.pending, detections: 31 } });
    assert.deepEqual(await focus(), [1, "BUTTON", "删除这条"], "focus on a button of a row that is drawn again stays on that button");
    await panel.focus("#waiting-list .post:nth-of-type(2) > summary");
    await panel.setViewport({ width: 320, height: 760 });
    assert.equal(await fits(panel), true, "the list fits 320 px");
    await shot(panel, "panel-waiting-320.png");
    await panel.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
    await shot(panel, "panel-waiting-320-dark.png");
    await panel.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
    await panel.setViewport({ width: 360, height: 760 });
    // A batch out and not confirmed, an earlier delivery, 31 detections waiting: none of it is the reader's to watch.
    assert.equal(await panel.$("#shared-state"), null);
    await quiet(panel);
    // One record deleted: gone from this computer, the others stay.
    assert.deepEqual(await panel.$$eval("#waiting-list .post:nth-of-type(2) p > *", els => els.map(e => [e.textContent, e.tagName, e.getAttribute("href")])), [["打开这个帖子", "A", "https://www.zhihu.com/answer/111"], ["删除这条", "BUTTON", null]]);
    // By keyboard, the way a reader deletes several in a row: focus moves to the row that took the deleted one's place.
    await panel.focus("#waiting-list .post:nth-of-type(2) p button");
    await panel.keyboard.press("Enter");
    let q = await queue(panel);
    assert.deepEqual([q.pending.posts.length, q.pending.posts[0].id, q.batch.posts.length, JSON.stringify(q).includes('"111"'), await text(panel, "#waiting-title")], [25, "BV1xx411c7mD", 1, false, "查看并删除待发记录"]);
    assert.deepEqual(await focus(), [1, "SUMMARY", "B 站 · 视频 · 3%"], "after a delete, focus is on the next row");
    // "再显示": focus goes to the first of the rows that were added.
    await panel.focus("#waiting-list > button");
    await panel.keyboard.press("Enter");
    assert.equal((await heads()).length, 26);
    assert.deepEqual((await focus()).slice(0, 2), [20, "SUMMARY"]);
    // The one in the batch that is waiting. Its button and the note above the list say what deleting it can and
    // cannot do: it may have arrived already. The batch keeps its id and its counts and goes without records.
    assert.equal(await panel.$("#footprint #waiting, #waiting > .hint"), null);
    assert.deepEqual(await panel.$$eval("#waiting-list .post:nth-of-type(-n+2) p button", els => els.map(e => e.textContent)), ["删除（可能已送达）", "删除这条"]);
    await panel.click("#waiting-list .post:nth-of-type(1) > summary");
    await panel.click("#waiting-list .post:nth-of-type(1) p button");
    q = await queue(panel);
    assert.deepEqual([q.batch.schema, q.batch.posts, q.batch.builds, q.batch.id, q.batch.detections, q.pending.posts.length], [4, undefined, undefined, uuid(11), 6, 25]);
    // 清空记录 deletes the whole queue, post records included, and says so.
    await panel.click("#btn-back");
    await panel.click("#activity");
    const clearing = [];
    panel.once("dialog", d => { clearing.push(d.message()); d.dismiss(); });
    await panel.click("#foot-clear");
    assert.deepEqual([clearing, (await queue(panel)).pending.posts.length], [["清空本机检测足迹和全部待发送的内容？"], 25]);
    await panel.click("#foot-back");
    await panel.click("#btn-settings");
    // "取消" deletes nothing.
    const asked = [];
    panel.once("dialog", d => { asked.push(d.message()); d.dismiss(); });
    await panel.click("#waiting-clear");
    assert.deepEqual([asked, (await queue(panel)).pending.posts.length], [["删除本机全部待发送的帖子信息？"], 25]);
    panel.once("dialog", d => d.accept());
    await panel.focus("#waiting-clear");
    await panel.keyboard.press("Enter");
    assert.equal(await panel.evaluate(() => document.activeElement.id), "share-posts", "focus returns to the switch when the list goes away");
    q = await queue(panel);
    assert.deepEqual([q.pending.posts, q.pending.builds, q.pending.detections, await text(panel, "#waiting-title"), await visible(panel, "#waiting-clear")], [undefined, undefined, 31, "查看并删除待发记录", false]);
    assert.equal(await visible(panel, "#waiting"), false);
    assert.equal(await text(panel, "#waiting-list"), "");
    // Switching post records off removes every record from this computer, wherever it was waiting.
    await put(panel, waiting);
    await panel.click("#waiting-title");
    await panel.waitForSelector("#waiting-list .post");
    assert.equal((await heads()).length, 27, "how many are shown survives a redraw");
    assert.equal(await visible(panel, "#settings"), true);
    // What the collector said of the last batch (how many it kept, or "conflict") is not the reader's business here:
    // the line stays the same.
    for (const last of [{ receivedPosts: undefined, receivedMore: true }, { receivedPosts: 0 }]) {
      await put(panel, { ...waiting, ...last });
      assert.equal(await text(panel, "#waiting-title"), "查看并删除待发记录");
    }
    // The collector's host cannot be reached from this network: said in the status line, as the privacy page
    // promises.
    // A normal rollover stays quiet. Only exhaustion of the local buffer
    // warrants a warning. A prolonged outage takes precedence.
    await put(panel, { ...waiting, overflow: [waiting.pending] });
    assert.equal(await visible(panel, "#share-progress"), false);
    await put(panel, { ...waiting, capped: true });
    assert.deepEqual([await visible(panel, "#share-progress"), await text(panel, "#share-progress")], [true, "待发统计已满，腾出空间前新增检测只记在本机。"]);
    await put(panel, { ...waiting, capped: true, unreached: 2 });
    assert.deepEqual([await visible(panel, "#share-progress"), await text(panel, "#share-progress")], [true, "暂时连不上统计服务。"]);
    await shot(panel, "panel-settings-unreachable.png");
    await put(panel, { ...waiting, unreached: 1 });
    assert.deepEqual([await visible(panel, "#share-progress"), await text(panel, "#share-progress")], [false, ""]);
    // Whatever the queue says otherwise (never delivered, a little or nothing waiting, a batch on its way), the line
    // stays away.
    const few = { detections: 2, manual: 0, chars: 600, activeDays: 1, scores: Array(101).fill(0) };
    for (const q of [{ next: Date.now() + 86400000, pending: few }, { next: Date.now() - 1, pending: { ...few, detections: 0, chars: 0, activeDays: 0 } },
      { next: Date.now() + 86400000, batch: { schema: 4, id: uuid(12), install: uuid(10), detections: 5, manual: 0, activeDays: 1, chars: 1500, scores: Array(101).fill(0) }, pending: few }]) {
      await put(panel, q);
      assert.deepEqual([await visible(panel, "#share-progress"), await text(panel, "#share-progress")], [false, ""], JSON.stringify(q));
      await quiet(panel);
    }
    // Switching post records off in the panel removes every record at once. (Click and reading in one step, so
    // that the model host, which removes them as well when it hears of the switch, cannot be the one that did it.)
    await put(panel, waiting);
    const left = await panel.evaluate(() => { document.querySelector("#share-posts").click(); return localStorage.getItem("outbox-cloud-v4"); });
    assert.equal(/"111"|BV1xx|9001|"posts"|"builds"|receivedPosts/.test(left), false, left);
    assert.deepEqual([JSON.parse(left).pending.detections, JSON.parse(left).batch.detections, JSON.parse(left).batch.schema, await store(panel, "share-posts-v1")], [30, 6, 4, "0"], "the counts stay");
    await panel.click("#btn-back");
    await panel.click("#activity");
    assert.equal(await visible(panel, "#waiting"), false);
    // Switching the counts off in the panel, with a queue that is not empty: the queue and its installation number
    // are gone at once, and post records are switched off with them.
    await panel.evaluate(() => localStorage.setItem("share-posts-v1", "1"));
    await put(panel, waiting);
    assert.deepEqual(await panel.evaluate(() => { document.querySelector("#share-counts").click(); return ["share-cloud-v4", "share-posts-v1", "outbox-cloud-v4"].map(k => localStorage.getItem(k)); }), ["0", "0", null]);
    // The same two switches thrown somewhere else (another window's panel): the model host hears of it and removes
    // what was waiting, without this panel's help.
    const other = await browser.newPage();
    await other.goto(new URL("welcome.html", panel.url()).href);
    const elsewhere = (values) => other.evaluate((values) => { for (const [k, v] of Object.entries(values)) localStorage.setItem(k, v); }, values);
    await elsewhere({ "share-cloud-v4": "1", "share-posts-v1": "1", "outbox-cloud-v4": JSON.stringify(waiting) });
    await elsewhere({ "share-posts-v1": "0" });
    await other.waitForFunction(() => { const q = localStorage.getItem("outbox-cloud-v4"); return q && !/"posts"|"builds"/.test(q) && JSON.parse(q).pending.detections === 30; }, { timeout: 5000 });
    await elsewhere({ "share-posts-v1": "1", "outbox-cloud-v4": JSON.stringify(waiting) });
    await elsewhere({ "share-cloud-v4": "0" });
    await other.waitForFunction(() => localStorage.getItem("outbox-cloud-v4") === null, { timeout: 5000 });
    await other.close();
  });
  console.log("ok - store build: 关闭 on the card, post records only after their own yes, every waiting record shown field by field with focus kept, deleted one by one, all at once after a question, or by switching off here or elsewhere; nothing is said about deliveries or what is waiting, only outages and exhausted capacity");

  // 2c. A queue with records this version cannot draw (damaged storage, another version's). The settings still
  // show both switches, the other records are listed, and each bad one has a line of its own that deletes it. Each
  // has a day in the collector's window: a record without one is invalid and the queue drops it at its next flush
  // or added record (test/community-cloud.mjs), so it is not something the panel can be counted on to show.
  // The model host checks the queue 1.5 s after it starts (and on every alarm). Records it drops then vanish from the
  // list wherever the test happens to be: before 7760d6d's day window the day-less records of this queue went at
  // that moment, which broke the queue assertions below or a click ("Node is detached from document") depending on
  // the timing. So the host is asked to check the queue first, the way the alarm asks it, and has to keep all six.
  await open(release, async (panel, note, browser) => {
    const waitingPosts = async () => JSON.parse(await store(panel,"outbox-posts-v1")).pending.posts;
    const day = Math.floor(Date.now() / 86400000), made = { v: version, model: "laya-test-023", th: [0.5, 0.4, 0.8] };
    const good = (id) => ({ p: "zhihu", t: "article", id: String(id), title: "一篇专栏 " + id, s: 10, c: 300, scope: "full", where: "page", fp: "01".repeat(12), day });
    const bad = [{ p: "constructor", t: "x", id: "1", s: 1, day }, { p: "bili", t: "constructor", id: "BV1", s: 5, day }, { p: "zhihu", t: "toString", id: "7", day }, { p: "valueOf", t: "answer", id: "3", day }];
    const all = [good(1), bad[0], bad[1], good(2), bad[2], bad[3]];
    await panel.evaluate((q) => { localStorage.setItem("share-cloud-v4", "1"); localStorage.setItem("share-posts-v1", "1"); localStorage.setItem("stats-notice-v2", "1"); localStorage.setItem("outbox-posts-v1",JSON.stringify({next:q.next,pending:{builds:q.pending.builds,posts:q.pending.posts}}));
      delete q.pending.builds;delete q.pending.posts;
      localStorage.setItem("outbox-cloud-v4", JSON.stringify(q)); },
      { next: Date.now() + 3600000, pending: { detections: 9, manual: 0, chars: 2700, activeDays: 1, scores: Array(101).fill(0), builds: [made], posts: all } });
    const worker = await (await browser.waitForTarget(t => t.type() === "service_worker" && t.url().endsWith("/background.js"))).worker();
    await worker.evaluate(() => chrome.runtime.sendMessage({ type: "pulse-due" }).catch(() => {}));
    await pause(300);
    assert.deepEqual(await waitingPosts(), all, "the model host's check of the queue keeps every record with a day in the window");
    await reopen(panel);
    await panel.click("#btn-settings");
    assert.deepEqual([await visible(panel, "#community"), await panel.$$eval("#share-counts, #share-posts", els => els.map(e => [e.checked, e.disabled])), await text(panel, "#waiting-title")],
      [true, [[true, false], [true, false]], "查看并删除待发记录"], "the switches are there whatever the queue holds");
    await panel.click("#waiting-title");
    await panel.waitForSelector("#waiting-list .post");
    const lines = () => panel.$$eval("#waiting-list .post", els => els.map(e => [e.querySelector("summary").textContent, [...e.querySelectorAll("button")].map(b => b.textContent).join()]));
    assert.deepEqual(await lines(), [["知乎 · 专栏文章 · 10%一篇专栏 1", "删除这条"], ["无法显示的记录", "删除这条"], ["无法显示的记录", "删除这条"], ["知乎 · 专栏文章 · 10%一篇专栏 2", "删除这条"], ["无法显示的记录", "删除这条"], ["无法显示的记录", "删除这条"]]);
    // A good one is deleted next to them, then each bad one by its own button.
    await panel.click("#waiting-list .post:nth-of-type(1) > summary");
    await panel.click("#waiting-list .post:nth-of-type(1) button");
    assert.deepEqual(await waitingPosts(), [bad[0], bad[1], good(2), bad[2], bad[3]]);
    await panel.click("#waiting-list .post:nth-of-type(2) > summary");
    await panel.click("#waiting-list .post:nth-of-type(2) button");
    assert.deepEqual(await waitingPosts(), [bad[0], good(2), bad[2], bad[3]]);
    for (const n of [1, 2, 2]) { await panel.click(`#waiting-list .post:nth-of-type(${n}) > summary`); await panel.click(`#waiting-list .post:nth-of-type(${n}) button`); }
    assert.deepEqual([await waitingPosts(), (await queue(panel)).pending.detections, await lines()], [[good(2)], 9, [["知乎 · 专栏文章 · 10%一篇专栏 2", "删除这条"]]]);
    // A queue that is no queue at all: the switches stay, and the first one still deletes it.
    await panel.evaluate(() => { localStorage.setItem("outbox-cloud-v4", JSON.stringify({ pending: { posts: 5 }, batch: "x" })); dispatchEvent(new StorageEvent("storage", { key: "outbox-cloud-v4" })); });
    await panel.keyboard.press("Escape");
    await panel.click("#btn-settings");
    assert.deepEqual([await visible(panel, "#community"), await panel.$eval("#share-counts", e => [e.checked, e.disabled])], [true, [true, false]]);
    await panel.click("#share-counts");
    assert.deepEqual(await stored(panel), ["0", "0", "1", null]);
  });
  console.log("ok - store build: records that cannot be drawn do not take the settings away; each has a line and can be deleted");

  // 3. The whole way, in the store build: a list of reviews on a fixture page (markup recalled, not copied from the
  // site), the real content script, the real model host, a stand-in model.
  {
    const modelName = JSON.parse(readFileSync(join(release, "models", "model_manifest.json"), "utf8")).model;
    const dir = withStandIn(release, "whole");
    const origin = "https://movie.douban.com", body = "乙".repeat(300), inPlace = "甲".repeat(260);
    const item = (id, { useful, reply, extra = "" }) => `<div class="main review-item" id="r${id}">
      <header class="main-hd"><a href="https://www.douban.com/people/viewer_${id}/" class="name">看电影的人 ${id}</a><span class="allstar40 main-title-rating" title="推荐"></span><span content="2024-05-06" class="main-meta">2024-05-06 21:30:05</span></header>
      <div class="main-bd"><h2><a href="${origin}/review/${id}/">一部慢电影 ${id}</a></h2>
      <div class="review-short" data-rid="${id}"><div class="short-content">电影用几个缓慢的镜头交代了故事的背景和主角的处境。 <a class="unfold" href="#">（展开）</a></div></div>${extra}
      <div class="action"><a class="action-btn up" data-rid="${id}"><span id="r-useful_count-${id}">${useful}</span></a><a class="action-btn down" data-rid="${id}"><span id="r-useless_count-${id}"></span></a><a href="${origin}/review/${id}/#comments" class="reply">${reply}</a></div></div></div>`;
    const wrap = (html) => `<!doctype html><html lang="zh"><meta charset="utf-8"><div id="content"><div class="article">${html}</div></div></html>`;
    const list = wrap(`<div class="comment-item" id="short"><div class="comment"><h3><span class="comment-info">观众</span></h3><p class="comment-content"><span class="short">${"乙".repeat(220)}</span></p></div></div>
      <div class="review-list">${item(9001, { useful: "1203", reply: "45回应" })}
      ${item(9002, { useful: "", reply: "0回应", extra: `<div class="full-content" hidden><div class="review-content"><p>${inPlace}</p></div></div>` })}</div>`);
    const full = wrap(`<h1><span property="v:summary">一部慢电影 9001</span></h1><div class="main"><header class="main-hd"><a href="https://www.douban.com/people/viewer_9001/"><span>看电影的人 9001</span></a> <a href="${origin}/subject/6078003/">慢电影</a>
      <span class="allstar50 main-title-rating"></span><span class="main-meta">2024-05-06 21:30:05</span></header>
      <div id="link-report"><div class="review-content" itemprop="reviewBody"><p>${body}</p></div></div>
      <div class="main-panel-useful"><button class="btn useful_count">有用 1.2万</button><button class="btn useless_count">没用 3</button></div></div>`);
    // A review's own page, with a link to itself (the next page of its comments).
    const alone = wrap(`<h1><span property="v:summary">一部慢电影 9003</span></h1><div class="main"><header class="main-hd"><a href="https://www.douban.com/people/viewer_9003/"><span>看电影的人 9003</span></a> <a href="${origin}/subject/6078003/">慢电影</a>
      <span class="allstar30 main-title-rating"></span><span class="main-meta">2024-05-06 21:30:05</span></header>
      <div id="link-report"><div class="review-content" itemprop="reviewBody"><p>${"乙".repeat(320)}</p></div></div>
      <div id="comments"><a id="more-comments" href="${origin}/review/9003/?start=100#comments">后页</a></div></div>`);
    const fingerprint = (words) => createHash("sha256").update(words).digest("hex").slice(0, 24);
    // The card that says the counts are on is answered; the question about posts is there the next time the panel
    // opens, and gets its yes.
    const agree = async (panel) => { await panel.click("#note-ok"); await reopen(panel); await yes(panel); };
    // A profile of its own each time: the panel, and a way to open the list. `asked` is what the page requested besides itself.
    async function session(run) {
      const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
      try {
        const id = await browser.installExtension(dir);
        await (await (await browser.waitForTarget(t => t.url() === `chrome-extension://${id}/welcome.html`)).asPage()).close();
        const panel = await browser.newPage(), asked = [];
        await panel.setViewport({ width: 360, height: 900 });
        await panel.goto(`chrome-extension://${id}/sidepanel.html`);
        await panel.waitForFunction(() => document.querySelector("#btn-page"));
        const visit = async (path = "/subject/6078003/reviews") => {
          const page = await browser.newPage();
          await page.setViewport({ width: 900, height: 900 });
          await page.setRequestInterception(true);
          page.on("request", (request) => {
            const url = new URL(request.url());
            if (url.origin !== origin) return request.abort();
            if (request.isNavigationRequest() && url.pathname === "/subject/6078003/reviews") return request.respond({ status: 200, contentType: "text/html; charset=utf-8", body: list });
            if (request.isNavigationRequest() && url.pathname === "/review/9003/") return request.respond({ status: 200, contentType: "text/html; charset=utf-8", body: alone });
            if (url.pathname !== "/favicon.ico") asked.push(url.pathname);
            if (url.pathname === "/j/review/9001/full") return request.respond({ status: 404, contentType: "application/json; charset=utf-8", body: "{}" });
            if (url.pathname === "/review/9001/" && !request.isNavigationRequest()) return request.respond({ status: 200, contentType: "text/html; charset=utf-8", body: full });
            return request.abort();
          });
          await page.goto(origin + path);
          if (path === "/subject/6078003/reviews") for (const [row, label] of [["r9001", "100% AI"], ["r9002", "0% AI"], ["short", "100% AI"]])
            await page.waitForFunction((row, label) => document.querySelector(`#${row} .zh-douban-badge`)?.textContent === label, { timeout: 20000 }, row, label);
          return page;
        };
        await run(panel, visit, asked);
      } finally { await browser.close(); }
    }
    // The reader has not been asked yet, or has not answered: detections are counted (the counts are on), nothing
    // about posts is kept, and nothing leaves for ten minutes. After a yes, results the host already has make no record.
    await session(async (panel, visit) => {
      const first = await visit();
      await panel.waitForFunction(() => JSON.parse(localStorage.getItem("outbox-cloud-v4"))?.pending.detections === 3, { timeout: 5000 });
      const q = await queue(panel);
      assert.deepEqual(q.pending.versions, [{extensionVersion:version,modelVersion:modelName.split("-").at(-1),count:3}]);
      assert.deepEqual([q.pending.posts, q.pending.builds, q.batch, q.install], [undefined, undefined, undefined, undefined], "counted, nothing about posts, no installation id yet");
      const wait = q.next - Date.now();
      assert.ok(wait > 9 * 60000 && wait <= 10 * 60000, `the first batch ten minutes after the first counted detection (${wait} ms)`);
      await first.close();
      await panel.bringToFront();
      await agree(panel);
      assert.equal(await store(panel, "share-posts-v1"), "independent");
      const again = await visit();
      await new Promise(r => setTimeout(r, 800));
      const later = await queue(panel);
      assert.deepEqual([later.pending.posts, later.pending.detections], [undefined, 3], "reused results are neither detections nor records");
      await again.close();
    });
    const postQueue=async panel=>JSON.parse(await store(panel,"outbox-posts-v1"));
    // The reader agreed first and reads afterwards.
    await session(async (panel, visit, asked) => {
      await agree(panel);
      const page = await visit();
      await panel.waitForFunction(() => JSON.parse(localStorage.getItem("outbox-posts-v1"))?.pending.posts?.length === 2, { timeout: 5000 });
      const q = await postQueue(panel), day = Math.floor(Date.now() / 86400000), at = Date.UTC(2024, 4, 6, 13, 30, 5) / 1000;
      const byId = Object.fromEntries(q.pending.posts.map(r => [r.id, r]));
      assert.deepEqual([...asked].sort(), ["/j/review/9001/full", "/review/9001/"], "only the two reads the text needed: nothing was asked for the record");
      assert.deepEqual(q.pending.builds, [{ v: version, model: modelName, th: [0.5, 0.5, 0.9] }]);
      // The card whose whole page was fetched: the card's exact count rather than the page's rounded one, the
      // page's numbers where the card has none, and it is still a card in a list that was shown folded.
      assert.deepEqual(byId["9001"], { p: "douban", t: "movie", id: "9001", title: "一部慢电影 9001", author: { id: "viewer_9001", name: "看电影的人 9001" }, at, n: { like: 1203, comment: 45 },
        x: { useless: 3, stars: 5, subject: "6078003" }, s: 100, c: 300, sents: 1, scope: "full", where: "list", act: "folded", fp: fingerprint(body), day });
      // The card whose text was in the page already: an empty count is absent, a zero is a zero.
      assert.deepEqual(byId["9002"], { p: "douban", t: "movie", id: "9002", title: "一部慢电影 9002", author: { id: "viewer_9002", name: "看电影的人 9002" }, at, n: { comment: 0 },
        x: { stars: 4, subject: "6078003" }, s: 0, c: 260, sents: 1, scope: "full", where: "list", act: "folded", fp: fingerprint(inPlace), day });
      assert.deepEqual([(await queue(panel)).pending.detections, q.batch, q.install], [3, undefined, undefined], "the short comment is counted and has no record; nothing has been sent");
      // A click the page cancelled opened nothing: the record stays as it was.
      await page.evaluate(() => document.querySelector("#r9002 h2 a").addEventListener("click", (e) => e.preventDefault()));
      await page.click("#r9002 h2 a");
      await pause(500);
      assert.equal((await postQueue(panel)).pending.posts.find(r => r.id === "9002").act, "folded", "a cancelled click is not a visit");
      // The reader follows the first review to its own page: the waiting record says so.
      await page.click("#r9001 h2 a");
      await panel.waitForFunction(() => JSON.parse(localStorage.getItem("outbox-posts-v1")).pending.posts.find(r => r.id === "9001").act === "clicked", { timeout: 5000 });
      // And the reader's own view of both. (A tab in the background is not drawn, and a click waits for that.)
      await panel.bringToFront();
      assert.deepEqual(Object.values(JSON.parse(await store(panel, "activity-v1")).signals), [{ douban: [1, 0, 2] }], "the complete short comment counts locally too, independently of post sharing");
      assert.ok(!JSON.stringify(await postQueue(panel)).includes('"signals"'));
      await panel.click("#btn-settings");
      await panel.click("#waiting-title");
      await panel.waitForSelector("#waiting-list .post");
      assert.equal(await text(panel, "#waiting-title"), "查看并删除待发记录");
      await quiet(panel);
      // In the order they were scored: the one whose text was in the page went first.
      assert.deepEqual(await panel.$$eval("#waiting-list .post > summary", els => els.map(e => [...e.children].map(c => c.textContent))), [["豆瓣 · 影评 · 0%", "一部慢电影 9002"], ["豆瓣 · 影评 · 100%", "一部慢电影 9001"]]);
      assert.deepEqual(await panel.$eval("#waiting-list .post:nth-of-type(2) dl", dl => [...dl.querySelectorAll("dt")].map(dt => [dt.textContent, dt.nextElementSibling.textContent]).filter(([k]) => ["有用", "回应", "没用", "评分（星）", "你的操作"].includes(k))),
        [["有用", "1203"], ["回应", "45"], ["没用", "3"], ["评分（星）", "5"], ["你的操作", "点开过"]]);
      await shot(panel, "panel-waiting-real.png");
      // A review read on its own page: the reader was on that page, and a link there that leads to the review
      // itself (more of its comments) is not "followed from a list".
      const single = await visit("/review/9003/");
      await panel.waitForFunction(() => JSON.parse(localStorage.getItem("outbox-posts-v1")).pending.posts.some(r => r.id === "9003"), { timeout: 20000, polling: 200 }); // the panel is in the background now: no frames to wait on
      const own = () => postQueue(panel).then(q => q.pending.posts.find(r => r.id === "9003"));
      assert.deepEqual([(await own()).where, (await own()).act, (await own()).x], ["page", undefined, { stars: 3, subject: "6078003" }]);
      await single.bringToFront();
      await single.click("#more-comments");
      await pause(800);
      assert.equal((await own()).act, undefined, "a link to the page's own review is not a click from a list");
      await single.close();
    });
    console.log("ok - the whole way: a review list in Chrome gives two records with the host's score, length and fingerprint; none before the yes, none for reused results; nothing sent");
  }
} finally { rmSync(temp, { recursive: true, force: true }); }
