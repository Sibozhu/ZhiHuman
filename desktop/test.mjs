// Runs the widget in Electron and drives its window over the DevTools protocol.
//  - With no model anywhere: the page setup, the download prompt, the short-text and no-model messages, the
//    clipboard button, the pin switch, the selected-text shortcut without the Accessibility permission, and text
//    recognised in a framed part of the screen (an image stands in for the interactive capture). Then the first
//    launch as a new reader gets it: the 开始使用 guide, its steps, a check that only puts it away until the next
//    launch, closing it for good with its button, and opening it from the menu.
//  - With ZHIHUMAN_TEST_MODEL_DIR set to a folder holding what the model hubs publish (model.safetensors,
//    tokenizer/tokenizer.json, tokenizer/tokenizer_config.json) and the two files made from the checkpoint
//    (token_embeddings_fp16.bin, weights_fp16.bin; the extension makes them, see src/assemble.js):
//    a copy stored the way the browser extension stores it (numbered files in a profile folder) is found and
//    taken in without any download, and a text is checked end to end; a folder with only the checkpoint and
//    the tokenizer gives the same model without any download; then the download path (checkpoint, tokenizer,
//    making the two files here) is run against a local server.
// The model files themselves (downloads, checks, discovery) are tested without Electron in test-model.mjs.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, constants, createReadStream, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import puppeteer from "puppeteer";

const here = new URL("./", import.meta.url).pathname;
const electron = createRequire(import.meta.url)("electron");
const manifest = JSON.parse(readFileSync(new URL("../models_ms/model_manifest.json", import.meta.url), "utf8"));
const modelDir = process.env.ZHIHUMAN_TEST_MODEL_DIR;
const scratch = mkdtempSync(join(tmpdir(), "zhihuman-desktop-"));
let passed = 0;
const ok = (what) => { passed++; console.log("ok  ", what); };
const pbcopy = (text) => execFileSync("pbcopy", { input: text, env: { ...process.env, LANG: "en_US.UTF-8" } });
const helperBin = join(here, "bin", "zhihuman-helper");
// The test writes to the clipboard; what was on it is put back at the end.
const savedClipboard = process.platform === "darwin" ? execFileSync("pbpaste", { env: { ...process.env, LANG: "en_US.UTF-8" } }) : null;
const ZH = "我住的那条街上有一家开了二十年的修鞋铺。老板话不多，手上的活却从不含糊。鞋跟磨歪了，他会先看你走路的样子，再决定从哪一边补起。他说鞋子坏在哪里，往往说明人走路的习惯出了什么问题。"
  + "后来街道改造，修鞋铺搬到了菜市场的角落。新的位置更窄，光线也暗，但老顾客还是一个个找了过去。有人拎着皮鞋，有人抱着孩子的书包，排在小板凳前面，像是在等一个不会改变的约定。"
  + "这些年我搬过好几次家，每到一个新的地方，第一件事就是去找附近的早点摊和修鞋铺。它们不起眼，却让一条街有了温度，也让一个外来的人慢慢觉得，这里也可以算作自己的地方。";

// Starts the app with its own data folder and returns its window. A new data folder is marked as having seen the
// 开始使用 guide (the same settings.json entry the app writes when the guide is closed), so the tests below start
// at the widget itself, as on every launch but the first; `guide: true` leaves the folder as a new reader has it.
// `userData`: start again on a folder from an earlier launch.
async function launch(env, { guide = false, userData = null } = {}) {
  const port = 9300 + Math.floor(Math.random() * 600);
  if (!userData) {
    userData = mkdtempSync(join(scratch, "user-"));
    if (!guide) writeFileSync(join(userData, "settings.json"), JSON.stringify({ guideSeen: true }));
  }
  const child = spawn(electron, [`--remote-debugging-port=${port}`, here], { env: { ...process.env, ZHIHUMAN_USER_DATA: userData, ZHIHUMAN_MODEL_SEARCH_ONLY: "1", ...env }, stdio: ["ignore", "ignore", "inherit"] });
  let browser;
  for (let i = 0; i < 150 && !browser; i++) {
    try { browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null, protocolTimeout: 0 }); } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  assert.ok(browser, "the app opened a debugging port");
  const page = await (await browser.waitForTarget((t) => t.url().startsWith("zhihuman://app/index.html"))).asPage();
  await page.waitForFunction(() => window.__zhDesktop);
  const close = async () => { child.kill(); browser.disconnect().catch(() => {}); await new Promise((r) => setTimeout(r, 300)); };
  // Opening the app again while it runs (Finder, Launchpad, Spotlight) hands the running copy a system event.
  const openAgain = () => new Promise((resolve) => spawn(electron, [here], { env: { ...process.env, ZHIHUMAN_USER_DATA: userData, ...env }, stdio: "ignore" }).on("exit", resolve));
  return { page, close, userData, openAgain };
}
// Puppeteer's selector helpers need an extra script world that an attached Electron page does not always get,
// so everything goes through evaluate.
const text = (page, id) => page.evaluate((id) => document.getElementById(id).textContent, id);
const prop = (page, id, key) => page.evaluate((id, key) => document.getElementById(id)[key], id, key);
const click = (page, id) => page.evaluate((id) => document.getElementById(id).click(), id);
const fill = (page, value) => page.evaluate((v) => { const t = document.getElementById("text"); t.value = v; t.dispatchEvent(new Event("input")); }, value);
const settled = (page) => page.waitForFunction(() => !window.__zhDesktop.preparing, { timeout: 300000, polling: 200 });
const run = async (page, fn) => {
  await page.evaluate(() => { document.body.dataset.state = ""; });
  await fn();
  await page.waitForFunction(() => ["done", "error"].includes(document.body.dataset.state), { timeout: 300000 });
  return text(page, "status");
};

// Text in an image, for the screen-text path.
const OCR_TEXT = ["我住的那条街上有一家开了二十年的修鞋铺。老板话不多，手上的活却从不含糊。", "后来街道改造，修鞋铺搬到了菜市场的角落。新的位置更窄，光线也暗。"];
const shot = join(scratch, "screen.png");
{
  const chrome = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  const p = await chrome.newPage();
  await p.setViewport({ width: 560, height: 200, deviceScaleFactor: 2 });
  await p.setContent(`<body style="margin:24px;font:16px/1.7 'PingFang SC',sans-serif;background:#fff;color:#111">${OCR_TEXT.map((t) => `<p>${t}</p>`).join("")}</body>`);
  await p.screenshot({ path: shot });
  await chrome.close();
}

let app = null, server = null;
try {
  // ---- no model on this computer --------------------------------------------------------------------------
  app = await launch(process.platform === "darwin" ? { ZHIHUMAN_TEST_CAPTURE: shot } : {});
  let { page } = app;
  const env = await page.evaluate(() => ({ isolated: crossOriginIsolated, secure: isSecureContext, gpu: !!navigator.gpu, bridge: typeof window.zhihumanDesktop, node: typeof require }));
  assert.deepEqual(env, { isolated: true, secure: true, gpu: true, bridge: "object", node: "undefined" });
  ok("the widget is a secure, cross-origin isolated page with WebGPU and no Node access");
  if (process.platform === "darwin") {
    // A menu bar with no room left hides the icon (macOS then reports it at the left end); the widget says how else
    // to open it. Which case this Mac is in depends on how full its menu bar is.
    await new Promise((r) => setTimeout(r, 4000));
    const g = await page.evaluate(() => window.zhihumanDesktop.geometry());
    if (g.iconFound) {
      assert.doesNotMatch(await page.evaluate(() => document.getElementById("notice-text").textContent), /菜单栏放不下/);
      ok("the menu bar icon is in place, and no notice about it is shown");
    } else {
      await page.waitForFunction(() => /菜单栏放不下/.test(document.getElementById("notice-text").textContent) && !document.getElementById("notice").hidden, { timeout: 5000, polling: 200 });
      ok(`the menu bar icon is hidden here (reported at ${g.tray?.x},${g.tray?.y}), so the widget says how else to open it`);
    }
    const s = await page.evaluate(() => window.zhihumanDesktop.state());
    assert.deepEqual(s.keys, { selection: "⌃⌥⌘D", screen: "⌃⌥⌘S" });
    ok(`the default shortcuts are ⌃⌥⌘D and ⌃⌥⌘S, not macOS's own ⌥⌘D for hiding the Dock (registered: ${JSON.stringify(s.keysOk)})`);
  }
  await settled(page);
  assert.match(await text(page, "model-msg"), /^这台电脑上还没有人乎的模型/);
  assert.match(await run(page, () => page.evaluate(() => window.__zhDesktop.detect("太短了。", { kind: "box" }))), /^字数不足/);
  if (process.platform === "darwin") { pbcopy(" "); assert.equal(await run(page, () => click(page, "btn-check")), "剪贴板里没有文字。"); }
  await fill(page, ZH);
  assert.equal(await run(page, () => click(page, "btn-check")), "模型还没有准备好（见上方）。");
  ok("with no copy found, the download is offered; short text, an empty clipboard and a missing model each get their message");
  if (process.platform === "darwin") {
    pbcopy("剪贴板里的一句话。");
    await fill(page, "");
    assert.equal(await text(page, "btn-check"), "粘贴并检测");
    await run(page, () => click(page, "btn-check"));
    assert.equal(await prop(page, "text", "value"), "剪贴板里的一句话。");
    ok("with the box empty, the one button reads the clipboard through the app");

    const DRAFT = "我还在写的一段草稿，还没有点检测。";
    await page.evaluate(() => window.zhihumanDesktop.setWatch(true));
    await fill(page, DRAFT);
    await page.evaluate(() => window.zhihumanDesktop.hide());
    await new Promise((r) => setTimeout(r, 1000));
    pbcopy(ZH + "\n复制的另一段。");
    await page.waitForFunction(async () => (await window.zhihumanDesktop.lastResult())?.verdict?.includes("还没检测"), { timeout: 10000, polling: 300 });
    assert.equal(await prop(page, "text", "value"), DRAFT);
    await page.evaluate(() => window.zhihumanDesktop.setWatch(false));
    ok("复制后自动检测 leaves a draft that is still being written in the box alone, and the menu bar says why");

    const trusted = JSON.parse(execFileSync(helperBin, ["trust"], { encoding: "utf8" })).accessibility;
    pbcopy("选中失败时退回到剪贴板。");
    await run(page, () => page.evaluate(() => window.zhihumanDesktop.checkSelection()));
    if (!trusted) {
      assert.equal(await prop(page, "text", "value"), "选中失败时退回到剪贴板。");
      assert.equal(await prop(page, "notice", "hidden"), false);
      assert.match(await text(page, "notice-text"), /辅助功能/);
      ok("without the Accessibility permission, the selection shortcut falls back to the clipboard and says how to allow it");
    } else ok("the selection shortcut runs (Accessibility is allowed here, so what it reads depends on the frontmost app)");

    await run(page, () => page.evaluate(() => window.zhihumanDesktop.checkScreen()));
    // Vision's reading differs a little between macOS versions (a 的 dropped here and there): nearly all of it, in order.
    const seen = (await prop(page, "text", "value")).replace(/\s/g, ""), want = OCR_TEXT.join("").replace(/\s/g, "");
    let hit = 0, from = 0;
    for (const ch of want) { const at = seen.indexOf(ch, from); if (at >= 0 && at - from < 4) { hit++; from = at + 1; } }
    assert.ok(hit >= want.length * 0.9 && seen.length <= want.length * 1.1, `recognised: ${seen}`);
    ok("text framed on the screen is recognised on this Mac (Vision) and put up for checking");
  }
  const pinned = await page.evaluate(() => document.getElementById("btn-pin").getAttribute("aria-pressed"));
  await click(page, "btn-pin");
  await page.waitForFunction((was) => document.getElementById("btn-pin").getAttribute("aria-pressed") !== was, {}, pinned);
  assert.equal((await page.evaluate(() => window.zhihumanDesktop.state())).pinned, pinned !== "true");
  ok("the pin button switches 总在最前");
  if (pinned !== "true") {
    // Pinned where it stands, the panel stays put when a shortcut opens it, instead of following the pointer.
    const before = await page.evaluate(() => [window.screenX, window.screenY]);
    await page.evaluate(() => window.zhihumanDesktop.checkSelection());
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(await page.evaluate(() => [window.screenX, window.screenY]), before);
    await click(page, "btn-pin");
    ok("a pinned panel keeps its place when a shortcut opens it");
  }
  await page.evaluate(() => window.zhihumanDesktop.hide());
  await page.waitForFunction(async () => !(await window.zhihumanDesktop.state()).visible, { timeout: 5000 });
  const shownBefore = (await page.evaluate(() => window.zhihumanDesktop.geometry())).shown;
  await app.openAgain();
  // Counted rather than read from visibility: if another app takes the focus right away, the popover hides again.
  await page.waitForFunction(async (n) => (await window.zhihumanDesktop.geometry()).shown > n, { timeout: 10000, polling: 200 }, shownBefore);
  ok("opening the app again while it runs brings the widget back (the system's event is not taken for a position)");
  const geo = await page.evaluate(() => window.zhihumanDesktop.geometry());
  if (process.platform === "darwin") {
    const { tray: t, window: w } = geo;
    if (geo.iconFound) {
      assert.ok(Math.abs(w.x + w.width / 2 - (t.x + t.width / 2)) <= w.width / 2 && w.y >= t.y + t.height && w.y <= t.y + t.height + 40, `under the icon: ${JSON.stringify(geo)}`);
      ok("the widget opens right under its menu bar icon");
    } else {
      const inside = (d) => geo.cursor.x >= d.bounds.x && geo.cursor.x < d.bounds.x + d.bounds.width && geo.cursor.y >= d.bounds.y && geo.cursor.y < d.bounds.y + d.bounds.height;
      const wa = (geo.displays.find(inside) ?? geo.displays.find((d) => d.primary)).workArea;
      assert.deepEqual([w.x, w.y], [wa.x + wa.width - w.width - 12, wa.y + 8], `top right: ${JSON.stringify(geo)}`);
      ok("with the icon hidden, the widget opens at the top right of the screen, not over the app menus");
    }
  }
  await app.close(); app = null;

  // ---- the first launch: the 开始使用 guide ------------------------------------------------------------------
  app = await launch({}, { guide: true });
  ({ page } = app);
  await settled(page);
  const guide = () => page.evaluate(() => {
    const step = (id) => { const li = document.getElementById(id); return li.hidden ? null : { status: li.dataset.status, badge: li.querySelector(".badge").textContent, text: li.textContent }; };
    const shown = (id) => getComputedStyle(document.getElementById(id)).display !== "none";
    return { open: !document.getElementById("guide").hidden, model: step("g-model"), selection: step("g-sel"), screen: step("g-scr"),
      setupInStep: document.getElementById("g-model").contains(document.getElementById("setup")), setupShown: shown("setup"), compose: shown("compose"), where: document.getElementById("g-where").textContent };
  });
  await page.waitForFunction(() => !document.getElementById("guide").hidden, { timeout: 5000 });
  let g = await guide();
  assert.equal(g.model.status, "todo");
  assert.match(g.model.badge, /^需要下载约 \d+ MB$/);
  assert.match(g.model.text, /1\.3 GB/);
  assert.deepEqual([g.setupInStep, g.setupShown, g.compose], [true, true, false]);
  assert.match(await text(page, "model-msg"), /^这台电脑上还没有人乎的模型/);
  ok(`a new data folder opens with the guide; its first step says the model needs a download (${g.model.badge}) and holds the download card`);
  if (process.platform === "darwin") {
    // The same question the app asks, put by the test: both run under the same terminal, so they get the same answer.
    const trust = JSON.parse(execFileSync(helperBin, ["trust"], { encoding: "utf8" }));
    await page.waitForFunction(() => !document.getElementById("g-sel").hidden && !document.getElementById("g-scr").hidden, { timeout: 10000, polling: 200 });
    g = await guide();
    assert.deepEqual(await page.evaluate(() => window.zhihumanDesktop.permissions()), { accessibility: trust.accessibility, screen: trust.screen });
    assert.deepEqual([g.selection.status, g.screen.status], [trust.accessibility ? "ok" : "todo", trust.screen ? "ok" : "todo"]);
    assert.deepEqual([g.selection.badge, g.screen.badge], [trust.accessibility ? "已允许" : "未允许", trust.screen ? "已允许" : "未允许"]);
    assert.ok(g.selection.text.includes("⌃⌥⌘D") && g.selection.text.includes("辅助功能") && g.screen.text.includes("⌃⌥⌘S") && g.screen.text.includes("屏幕录制"));
    assert.deepEqual(await page.evaluate(() => ["g-sel-todo", "g-scr-todo", "g-scr-re"].map((id) => document.getElementById(id).hidden)), [trust.accessibility, trust.screen, trust.screen]);
    // Which of the two lines about finding the widget again is shown depends on how full this Mac's menu bar is.
    await new Promise((r) => setTimeout(r, 4000));
    const { iconFound } = await page.evaluate(() => window.zhihumanDesktop.geometry());
    assert.match((await guide()).where, iconFound ? /菜单栏里：点图标打开/ : /菜单栏放不下.*再点一次人乎/);
    assert.equal(await prop(page, "notice", "hidden"), true);
    ok(`the two permission steps show what macOS reports (辅助功能 ${g.selection.badge}, 屏幕录制 ${g.screen.badge}) with the shortcuts in use, and the guide says where the widget is found again (icon ${iconFound ? "in place" : "hidden"})`);
  } else {
    assert.equal(await page.evaluate(() => window.zhihumanDesktop.permissions()), null);
    assert.deepEqual([g.selection, g.screen], [null, null]);
    ok("where there is no permission to grant, the guide leaves the two permission steps out");
  }
  // A check started while the guide is open puts the guide away, but only 开始使用 records it as seen.
  await page.evaluate(() => window.__zhDesktop.detect("太短了。", { kind: "box" }));
  g = await guide();
  assert.deepEqual([g.open, g.compose, g.setupInStep], [false, true, false]);
  assert.equal((await page.evaluate(() => window.zhihumanDesktop.state())).guide, true);
  const firstRunData = app.userData;
  await app.close();
  let seen = false; try { seen = JSON.parse(readFileSync(join(firstRunData, "settings.json"), "utf8")).guideSeen === true; } catch { /* no settings written yet */ }
  assert.equal(seen, false);
  app = await launch({}, { userData: firstRunData });
  ({ page } = app);
  await settled(page);
  await page.waitForFunction(() => !document.getElementById("guide").hidden, { timeout: 5000 });
  ok("a check started while the guide is open puts it away without recording it as seen; the next launch opens with the guide again");
  await click(page, "g-start");
  g = await guide();
  assert.deepEqual([g.open, g.compose, g.setupInStep, g.setupShown], [false, true, false, true]);
  assert.equal(await page.evaluate(() => document.getElementById("setup").parentElement.tagName + ":" + document.getElementById("setup").nextElementSibling.id), "MAIN:compose");
  await page.waitForFunction(async () => !(await window.zhihumanDesktop.state()).guide, { timeout: 5000 });
  assert.equal(JSON.parse(readFileSync(join(app.userData, "settings.json"), "utf8")).guideSeen, true);
  ok("开始使用 closes the guide without anything having been granted or downloaded, and the widget is as before");
  await app.close();
  app = await launch({}, { userData: firstRunData });
  ({ page } = app);
  await settled(page);
  assert.equal((await page.evaluate(() => window.zhihumanDesktop.state())).guide, false);
  assert.equal((await guide()).open, false);
  ok("the next launch on the same data folder starts at the widget, not the guide");
  assert.equal(await page.evaluate(() => window.zhihumanDesktop.menuClick("使用指引")), true);
  await page.waitForFunction(() => !document.getElementById("guide").hidden, { timeout: 5000 });
  g = await guide();
  assert.deepEqual([g.model.status, g.setupInStep, g.compose], ["todo", true, false]);
  await click(page, "g-start");
  assert.equal((await guide()).open, false);
  ok("「使用指引」 in the ⋯ menu opens the guide again");
  await app.close(); app = null;

  if (modelDir) {
    // ---- a copy already on this computer, stored the way the browser extension stores it ----------------------
    const profile = join(scratch, "Profile 3", "File System", "017", "t", "00");
    mkdirSync(profile, { recursive: true });
    manifest.files.forEach((f, i) => copyFileSync(join(modelDir, f.path), join(profile, `0000000${i + 1}`), constants.COPYFILE_FICLONE));
    // Another file of the same size as the smallest one, listed before it: files are told apart by hash, not by size.
    writeFileSync(join(profile, "00000000"), Buffer.alloc(Math.min(...manifest.files.map((f) => f.size)), 32));
    app = await launch({ ZHIHUMAN_MODEL_SEARCH: join(scratch, "Profile 3") });
    ({ page } = app);
    await settled(page);
    assert.equal(await prop(page, "setup", "hidden"), true);
    assert.match(await text(page, "status"), /下载过的模型，没有重新下载/);
    for (const f of manifest.files) assert.equal(statSync(join(app.userData, "model", f.path.split("/").pop())).size, f.size);
    ok("a model stored by the browser extension (numbered files) is found by size, checked by hash and used without downloading");
    await fill(page, ZH);
    assert.equal(await run(page, () => click(page, "btn-check")), ""); // a finished check leaves no status line
    assert.equal(await page.evaluate(() => document.body.dataset.state), "done");
    const res = await page.evaluate(() => ({ line: document.getElementById("sum-line").textContent, gauge: document.getElementById("g-num").textContent, text: document.getElementById("result").textContent, marks: document.querySelectorAll("#result mark").length, info: window.__zhDesktop.info }));
    assert.match(res.gauge, /^\d+%$/);
    assert.equal(res.text.replace(/\s+/g, ""), ZH.replace(/\s+/g, ""));
    ok(`a text is checked end to end on ${res.info.backend}${res.info.half ? " (float16)" : ""}: ${res.line}; ${res.marks} sentences marked`);
    if (process.platform === "darwin") {
      await page.evaluate(async () => { await window.zhihumanDesktop.setWatch(true); await window.zhihumanDesktop.hide(); });
      await new Promise((r) => setTimeout(r, 1000));
      pbcopy(ZH + "\n这一段是新复制的。");
      await page.waitForFunction(async () => (await window.zhihumanDesktop.lastResult())?.pct != null, { timeout: 60000, polling: 300 });
      const last = await page.evaluate(() => window.zhihumanDesktop.lastResult());
      assert.equal(await prop(page, "source", "textContent"), "刚复制的文字");
      ok(`复制后自动检测: copied text is checked in the background and the menu bar shows ${last.pct}% (${last.verdict})`);
    }
    await app.close(); app = null;

    // What the hubs publish: the checkpoint and the tokenizer, not the two files made from the checkpoint.
    const published = [manifest.assemble.source, ...manifest.files.filter((f) => !manifest.assemble.outputs[f.path])];
    const hashes = () => manifest.files.map((f) => execFileSync("shasum", ["-a", "256", join(app.userData, "model", f.path.split("/").pop())], { encoding: "utf8" }).split(" ")[0]);

    // ---- a checkpoint already on this computer (as in a model hub's cache): the two files are made from it ------
    const cache = join(scratch, "cache");
    for (const f of published) { mkdirSync(join(cache, f.path, ".."), { recursive: true }); copyFileSync(join(modelDir, f.path), join(cache, f.path), constants.COPYFILE_FICLONE); }
    app = await launch({ ZHIHUMAN_MODEL_SEARCH: cache });
    ({ page } = app);
    await settled(page);
    assert.equal(await prop(page, "setup", "hidden"), true);
    assert.deepEqual(hashes(), manifest.files.map((f) => f.sha256));
    ok("with model.safetensors and the tokenizer in a folder, the two model files are made from the checkpoint and verified, without downloading");
    await app.close(); app = null;

    // ---- nothing on this computer: download (from a local server standing in for Hugging Face) -----------------
    server = createServer((req, res) => {
      const rel = decodeURIComponent(new URL(req.url, "http://x").pathname).slice(1), file = join(modelDir, rel);
      let st; try { if (!published.some((f) => f.path === rel)) throw new Error("not published"); st = statSync(file); } catch { res.writeHead(404); res.end(); return; }
      const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
      if (m) { const a = Number(m[1]), b = m[2] ? Number(m[2]) : st.size - 1; res.writeHead(206, { "content-length": b - a + 1, "content-range": `bytes ${a}-${b}/${st.size}` }); createReadStream(file, { start: a, end: b }).pipe(res); }
      else { res.writeHead(200, { "content-length": st.size }); createReadStream(file).pipe(res); }
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    app = await launch({ ZHIHUMAN_MODEL_SOURCES: JSON.stringify([{ id: "local", name: "本地测试源", base: `http://127.0.0.1:${server.address().port}/` }]) });
    ({ page } = app);
    await settled(page);
    await click(page, "btn-model");
    await page.waitForFunction(() => document.getElementById("setup").hidden, { timeout: 600000, polling: 500 });
    assert.equal(await text(page, "status"), "");
    assert.deepEqual(hashes(), manifest.files.map((f) => f.sha256));
    ok("with nothing to reuse, the checkpoint and the tokenizer download, the two model files are made from the checkpoint, and every file is checked");
  }
} finally {
  await app?.close();
  server?.close();
  rmSync(scratch, { recursive: true, force: true });
  if (savedClipboard) execFileSync("pbcopy", { input: savedClipboard, env: { ...process.env, LANG: "en_US.UTF-8" } });
}
console.log(`${passed} desktop tests passed`);
