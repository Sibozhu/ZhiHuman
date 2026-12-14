// The statistics parts of the side panel in a real Chrome, for the three kinds of build: without a collector
// (nothing is shown), the store build (opt-in counts only) and a test build (plus the per-post experiment).
// Nothing is sent: the first batch is a day away and the collector id is made up.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";

const temp = mkdtempSync(join(tmpdir(), "zh-stats-"));
const variant = (name, env) => {
  const out = join(temp, name);
  execFileSync("node", ["build.mjs"], { env: { ...process.env, OUT_DIR: out, PULSE_DEPLOYMENT: "AKfycb" + "t".repeat(40), ...env }, stdio: "ignore" });
  return out;
};
const shots = process.env.SHOTS;
async function open(dir, run) {
  const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox"] });
  try {
    const id = await browser.installExtension(dir);
    const welcome = await (await browser.waitForTarget(t => t.url() === `chrome-extension://${id}/welcome.html`)).asPage();
    const note = await welcome.$eval("#stats-note", e => e.hidden ? null : e.textContent);
    await welcome.close();
    const panel = await browser.newPage(), errors = [];
    panel.on("pageerror", e => errors.push(e.message));
    await panel.setViewport({ width: 360, height: 760 });
    await panel.goto(`chrome-extension://${id}/sidepanel.html`);
    await panel.waitForFunction(() => document.querySelector("#btn-page"));
    await new Promise(r => setTimeout(r, 600));
    await run(panel, note);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
const visible = (panel, sel) => panel.$eval(sel, e => !!(e.offsetWidth || e.offsetHeight)).catch(() => false);
const text = (panel, sel) => panel.$eval(sel, e => e.textContent);
const store = (panel, key) => panel.evaluate(k => localStorage.getItem(k), key);
try {
  // 1. No collector in the build: no question, no settings section, no note on the welcome page.
  await open(new URL("../dist/", import.meta.url).pathname, async (panel, note) => {
    assert.equal(note, null);
    assert.equal(await visible(panel, "#share-ask"), false);
    await panel.click("#btn-settings");
    assert.equal(await visible(panel, "#community"), false);
  });
  console.log("ok - a build without a collector shows nothing about statistics");

  // 2. The store build.
  const info = dir => JSON.parse(readFileSync(join(dir, "build-info.json"), "utf8"));
  const release = variant("store", {});
  assert.deepEqual(info(release), { channel: "release", statistics: true, postComparison: false, quickFirstBatch: false });
  const manifest = JSON.parse(readFileSync(join(release, "manifest.json"), "utf8"));
  assert.ok(!manifest.host_permissions.some(h => h.includes("google")), "the collector needs no host permission");
  assert.ok(manifest.permissions.includes("alarms") && !manifest.version_name && manifest.name === "__MSG_extensionName__");
  await open(release, async (panel, note) => {
    assert.match(note, /默认关闭/);
    // The question is asked once, below the main action, and nothing exists before the answer.
    assert.equal(await visible(panel, "#share-ask"), true);
    const [main, ask] = await panel.evaluate(() => ["#btn-page", "#share-ask"].map(s => document.querySelector(s).getBoundingClientRect().top));
    assert.ok(main < 260 && main < ask, `the main button stays on top (${main}, ${ask})`);
    assert.deepEqual([await store(panel, "share-cloud-v4"), await store(panel, "outbox-cloud-v4")], [null, null]);
    assert.match(await panel.$eval("#share-what", e => e.href), /privacy\/#stats$/);
    if (shots) await panel.screenshot({ path: join(shots, "panel-ask.png"), fullPage: true });
    await panel.click("#share-no");
    assert.deepEqual([await visible(panel, "#share-ask"), await store(panel, "share-cloud-v4"), await store(panel, "outbox-cloud-v4")], [false, "0", null]);
    await panel.click("#btn-settings");
    assert.deepEqual([await visible(panel, "#community"), await panel.$eval("#share-counts", e => e.checked), await panel.$("#share-samples")], [true, false, null]);
    assert.match(await text(panel, "#community"), /默认关闭/);
    await panel.click("#share-counts");
    assert.deepEqual([await store(panel, "share-cloud-v4"), await visible(panel, "#share-progress")], ["1", true]);
    assert.match(await text(panel, "#share-progress"), /还没有发送过。待发 0 次，满 5 次后发送。/);
    if (shots) await panel.screenshot({ path: join(shots, "panel-settings.png"), fullPage: true });
    await panel.click("#share-counts");
    assert.deepEqual([await store(panel, "share-cloud-v4"), await store(panel, "outbox-cloud-v4")], ["0", null]);
    // Keyboard: the settings open with focus on the back button, and Escape leaves them.
    // An off switch is visible on its own: 3.4:1 against the page (the colour settles after a short transition).
    await panel.waitForFunction(() => getComputedStyle(document.querySelector("#share-counts")).backgroundColor === "rgb(134, 140, 149)", { timeout: 3000 });
    await panel.keyboard.press("Escape");
    assert.deepEqual([await visible(panel, "#settings"), await visible(panel, "#main"), await panel.evaluate(() => document.activeElement.id)], [false, true, "btn-settings"]);
    await panel.click("#btn-settings");
    assert.equal(await panel.evaluate(() => document.activeElement.id), "btn-back");
    await panel.reload();
    await panel.waitForFunction(() => document.querySelector("#btn-page"));
    assert.equal(await visible(panel, "#share-ask"), false, "a no is remembered");
  });
  console.log("ok - store build: asked once, nothing before a yes, off deletes, no per-post switch, no Google host permission");

  // 3. A test build with the per-post experiment.
  const trial = variant("trial", { PULSE_DETAIL: "1" });
  assert.deepEqual([info(trial).channel, info(trial).postComparison], ["test", true]);
  const tm = JSON.parse(readFileSync(join(trial, "manifest.json"), "utf8"));
  assert.deepEqual([tm.name, /test \(post comparison\)/.test(tm.version_name)], ["人乎 · 测试版", true]);
  await open(trial, async (panel) => {
    await panel.click("#share-yes");
    assert.equal(await store(panel, "share-cloud-v4"), "1");
    await panel.click("#btn-settings");
    assert.equal(await panel.$eval("#share-samples", e => e.checked || e.disabled), false, "the experiment is off until switched on");
    await panel.click("#share-samples");
    assert.equal(await store(panel, "post-comparison-v1"), "1");
    // A queue as the outbox leaves it: two posts waiting, three from the last batch of which one is comparable.
    const post = (id, extra = {}) => ({ type: "answer", id, topic: "科技", score: 72, likes: null, action: "expanded", ...extra });
    await panel.evaluate((q) => { localStorage.setItem("outbox-cloud-v4", JSON.stringify(q)); dispatchEvent(new StorageEvent("storage", { key: "outbox-cloud-v4" })); }, {
      next: Date.now() + 3600000, confirmed: Date.now() - 60000, received: 12, receivedDetails: 3, install: "x",
      pending: { detections: 7, manual: 0, chars: 900, activeDays: 1, scores: [], samples: [post("111"), post("222", { type: "bili", id: "BV1xx411c7mD", topic: "未分类", likes: 0, action: "unknown" })] },
      comparisons: [post("333", { group: { n: 6, mean: 70, open: 80, click: null, likes: 12 } }), post("444", { group: null }), post("555", { group: null, likes: 3 })] });
    await panel.click("#btn-back");
    await panel.click("#activity");
    assert.equal(await visible(panel, "#compare"), true);
    assert.equal(await text(panel, "#compare-count"), "可对照 1 条");
    assert.deepEqual([await text(panel, "#compare-thin-n"), await text(panel, "#compare-waiting-n")], ["样本不足 2 条", "待同步 2 条"]);
    assert.deepEqual(await panel.$$eval("#compare-ready .cmp", els => els.map(e => e.querySelector("small").textContent)), ["同帖 6 份 · 均分 70% · 展开 80% · 平均 12 赞"]);
    // The two long lists are folded, and no post id is on screen until asked for.
    assert.deepEqual(await panel.$$eval("#compare details", els => els.map(e => e.open)), [false, false, false]);
    assert.equal(await panel.evaluate(() => /333|444|BV1xx/.test(document.querySelector("#footprint").innerText)), false);
    await panel.click("#compare-ready .cmp .link");
    assert.equal(await text(panel, "#compare-ready .cmp code"), "333");
    // Unknown likes are left out; a real zero is shown.
    await panel.$eval("#compare-waiting", e => { e.closest("details").open = true; });
    assert.deepEqual(await panel.$$eval("#compare-waiting .cmp span", els => els.map(e => e.textContent)), ["你这里 72% · 展开过", "你这里 72% · 0 赞"]);
    // A redraw (the queue is written all the time) keeps what the user opened.
    await panel.evaluate(() => dispatchEvent(new StorageEvent("storage", { key: "outbox-cloud-v4" })));
    assert.deepEqual([await panel.$eval("#compare-waiting", e => e.closest("details").open), await text(panel, "#compare-ready .cmp code")], [true, "333"]);
    assert.match(await text(panel, "#shared-state"), /基础统计已开启。上次送达 .*，12 次。待发 7 次，最早 .* 发送。/);
    assert.equal(await panel.evaluate(() => /两千字|相当于/.test(document.querySelector("#footprint").innerText)), false);
    assert.equal(await panel.$$eval("#foot-week > div", els => els.length), 7);
    if (shots) await panel.screenshot({ path: join(shots, "panel-footprint.png"), fullPage: true });
    // Switching the experiment off removes every per-post record from this computer.
    await panel.click("#shared-settings");
    assert.equal(await visible(panel, "#settings"), true);
    await panel.click("#share-samples");
    const left = await store(panel, "outbox-cloud-v4");
    assert.equal(/111|333|BV1xx|comparisons|samples/.test(left), false, left);
    assert.equal(JSON.parse(left).pending.detections, 7, "the counts stay");
    await panel.click("#btn-back");
    await panel.click("#activity");
    assert.equal(await visible(panel, "#compare"), false);
  });
  console.log("ok - test build: per-post comparison is opt-in, folded, ids hidden, survives redraws, and is erased when switched off");
} finally { rmSync(temp, { recursive: true, force: true }); }
