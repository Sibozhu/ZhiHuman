// 人乎 desktop widget: a menu bar (tray) icon with a small window under it, and two global shortcuts: one checks the
// text selected in any app, the other the text recognised in a framed part of the screen (both through the native
// helper on macOS; the clipboard is the fallback). The detection itself runs in the window, with the same worker and
// model as the browser extension; nothing is sent anywhere. The main process serves the pages and the model files,
// keeps the window, finds or downloads the model, and hands the text over.
const { app, BrowserWindow, Menu, Tray, clipboard, dialog, globalShortcut, ipcMain, nativeImage, net, protocol, screen, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");
const { ModelStore } = require("./model");

const SCHEME = "zhihuman";
const ORIGIN = `${SCHEME}://app`;
const APP_DIR = path.join(__dirname, "app");
const MAC = process.platform === "darwin";
// Two global shortcuts: one checks the text selected in any app (the clipboard where that cannot be read), the
// other lets you frame part of the screen and checks the text recognised in it (macOS). The reader picks a pair in
// the menu. ⌥⌘D is not among them: it is macOS's own shortcut for hiding the Dock, and registering it over that
// raises no error, so the clash would go unnoticed.
const KEY_SETS = MAC
  ? [{ id: "ctrl-opt-cmd", selection: "Control+Alt+Command+D", screen: "Control+Alt+Command+S" },
    { id: "opt", selection: "Alt+D", screen: "Alt+S", note: "和 Bob、Easydict 的默认快捷键相同，装了它们时会被占用" },
    { id: "ctrl-opt", selection: "Control+Alt+D", screen: "Control+Alt+S" }]
  : [{ id: "ctrl-alt", selection: "Control+Alt+D", screen: "Control+Alt+S" }];
const MOD_SIGNS = { Control: "⌃", Alt: "⌥", Shift: "⇧", Command: "⌘" }; // in the order macOS writes them
const keyLabel = (acc) => {
  const parts = acc.split("+"), key = parts.at(-1);
  return MAC ? Object.keys(MOD_SIGNS).filter((m) => parts.includes(m)).map((m) => MOD_SIGNS[m]).join("") + key : acc.replace("Control", "Ctrl");
};
const keySet = () => KEY_SETS.find((k) => k.id === settings.keys) ?? KEY_SETS[0];
const keyLabels = () => ({ selection: keyLabel(keySet().selection), screen: keyLabel(keySet().screen) });
const { execFile } = require("node:child_process");
const os = require("node:os");

// The pages are served from a secure custom origin, not file://, so they get the browser storage the model is
// kept in (OPFS), and cross-origin isolation for multi-threaded WASM.
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } }]);

// What tests use (the ZHIHUMAN_* variables, a debugging port, two extra messages from the page) exists only when the
// app runs from source. The packaged app ignores all of it.
const DEV = !app.isPackaged;
const env = DEV ? process.env : {};
if (!DEV) for (const sw of ["remote-debugging-port", "remote-debugging-pipe"]) app.commandLine.removeSwitch(sw);
// ZHIHUMAN_USER_DATA keeps a test run's settings and model apart from the installed app's.
if (env.ZHIHUMAN_USER_DATA) app.setPath("userData", env.ZHIHUMAN_USER_DATA);
if (!app.requestSingleInstanceLock()) { app.quit(); return; }

// ---- settings ----------------------------------------------------------------
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
// guideSeen: the 开始使用 guide was closed once; until then it opens with the widget.
const settings = { pinned: false, bounds: null, watch: false, keys: KEY_SETS[0].id, guideSeen: false };
try { Object.assign(settings, JSON.parse(fs.readFileSync(settingsFile(), "utf8"))); } catch { /* first run */ }
let saveTimer = null;
const writeSettings = () => { clearTimeout(saveTimer); saveTimer = null; try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch { /* read-only profile */ } };
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeSettings, 300);
}

// ---- serving the pages ---------------------------------------------------------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".wasm": "application/wasm", ".png": "image/png", ".svg": "image/svg+xml", ".onnx": "application/octet-stream", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8" };
// connect-src: the page fetches only from this origin (the graph, the ORT wasm, the model files under /model/). The
// model download runs in this process (net.fetch below), not in the page.
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
function serve() {
  protocol.handle(SCHEME, async (req) => {
    const url = new URL(req.url), rel = decodeURIComponent(url.pathname);
    // /model/<name>: the checked model files in the app's data folder; everything else: the built pages.
    const file = rel.startsWith("/model/") ? model.file(rel.slice(7)) : path.normalize(path.join(APP_DIR, rel));
    if (url.host !== "app" || !file || (!rel.startsWith("/model/") && !file.startsWith(APP_DIR + path.sep))) return new Response("not found", { status: 404 });
    const st = await fs.promises.stat(file).catch(() => null);
    if (!st?.isFile()) return new Response("not found", { status: 404 });
    return new Response(Readable.toWeb(fs.createReadStream(file)), { headers: { "content-length": String(st.size),
      "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
      "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "same-origin",
      "content-security-policy": CSP, "x-content-type-options": "nosniff",
    } });
  });
}

// ---- the model -----------------------------------------------------------------------
// Test runs (from source only) can point the download elsewhere (ZHIHUMAN_MODEL_SOURCES, JSON as in the manifest) and add folders to
// search for an existing copy (ZHIHUMAN_MODEL_SEARCH; with ZHIHUMAN_MODEL_SEARCH_ONLY=1 nothing else is searched).
let model = null;
function createModelStore() {
  const manifest = JSON.parse(fs.readFileSync(path.join(APP_DIR, "models/model_manifest.json"), "utf8"));
  model = new ModelStore({ dir: path.join(app.getPath("userData"), "model"), manifest,
    sources: env.ZHIHUMAN_MODEL_SOURCES ? JSON.parse(env.ZHIHUMAN_MODEL_SOURCES) : undefined,
    extraSearch: (env.ZHIHUMAN_MODEL_SEARCH ?? "").split(path.delimiter).filter(Boolean), searchOnly: env.ZHIHUMAN_MODEL_SEARCH_ONLY === "1" });
}
let modelBusy = null; // one model operation at a time
const progress = (p) => win?.webContents.send("model-progress", p);
function modelOp(fn) {
  if (modelBusy) return Promise.reject(new Error("模型正在准备中"));
  modelBusy = fn().finally(() => { modelBusy = null; });
  return modelBusy;
}
// Use a copy already on this computer if there is one: [{ label }] tried in order until one checks out.
async function importFound(copies) {
  const failed = [];
  for (const copy of copies) {
    try { await model.importFrom(copy, progress); return { ready: true, from: copy.label }; } catch (e) { failed.push(e.message); }
  }
  return { ready: false, ...(await model.status()), missing: undefined, failed };
}
ipcMain.handle("model-status", async () => ({ ...(await model.status()), missing: undefined }));
ipcMain.handle("model-prepare", () => modelOp(async () => {
  const st = await model.status();
  if (st.ready) { await model.tidy(); return { ready: true }; } // also removes a checkpoint left by a quit right after converting
  progress({ text: "在这台电脑上查找已经下载过的模型…" });
  return importFound(await model.find());
}));
ipcMain.handle("model-folder", () => modelOp(async () => {
  const pick = await holding(() => dialog.showOpenDialog(win, { title: "选择存放人乎模型文件的文件夹", properties: ["openDirectory"] }));
  if (pick.canceled || !pick.filePaths.length) return { ready: false, canceled: true };
  const copies = await model.find(pick.filePaths);
  if (!copies.length) return { ready: false, failed: ["这个文件夹里没有找到完整的模型文件"] };
  return importFound(copies);
}));
ipcMain.handle("model-download", (_e, prefer) => modelOp(async () => {
  try { await model.download({ prefer, fetch: (url, init) => net.fetch(url, init) }, progress); return { ready: true }; }
  catch (e) { return { ready: false, error: e.message, cancelled: e.code === "cancelled" }; }
}));
ipcMain.handle("model-cancel", () => model.cancel());
ipcMain.handle("model-remove", async () => { if (modelBusy) return false; await model.remove(); return true; });

// Electron's clipboard may answer with a promise; this always gives the text.
const clipText = async () => String((await clipboard.readText()) ?? "");

// ---- the native helper (macOS): selected text, screen text ------------------------------
const HELPER = app.isPackaged ? path.join(process.resourcesPath, "bin", "zhihuman-helper") : path.join(__dirname, "bin", "zhihuman-helper");
const hasHelper = () => MAC && fs.existsSync(HELPER);
// After `timeout` the helper is asked to stop (SIGTERM). It may take that as "finish up": while it puts the clipboard
// back it ignores the signal, and while the screen is being framed it closes the crosshair first. Only a helper
// that is still there 10 s later is killed outright. (Not execFile's own timeout: that also throws away what the
// helper prints afterwards.)
function helper(args, timeout = 10000) {
  // The answer is the first line it prints. After a ⌘C that brought nothing the helper stays a few seconds longer to
  // put the clipboard back should the copy still arrive; `exited` settles when it has really gone.
  let gone;
  const exited = new Promise((r) => { gone = r; });
  const answer = new Promise((resolve) => {
    let buf = "";
    const child = execFile(HELPER, args, { maxBuffer: 32 << 20 }, (err, out) => {
      clearTimeout(soft); clearTimeout(hard); gone();
      try { resolve(JSON.parse(String(out).split("\n")[0])); } catch { resolve({ error: err?.message ?? "helper failed" }); }
    });
    child.stdout.on("data", (d) => {
      buf += d; const end = buf.indexOf("\n");
      if (end >= 0) try { resolve(JSON.parse(buf.slice(0, end))); } catch {}
    });
    const soft = setTimeout(() => child.kill("SIGTERM"), timeout), hard = setTimeout(() => child.kill("SIGKILL"), timeout + 10000);
  });
  return Object.assign(answer, { exited });
}
let selectionRun = 0;
// One shortcut at a time: a second press while the first is still reading (or the screen is being framed) does nothing.
let checking = false;
const oneAtATime = (fn) => async () => { if (checking) return; checking = true; try { await fn(); } finally { checking = false; } };
const countText = (t) => (t.replace(/(?:https?:\/\/|www\.)\S+/gi, "").match(/[\p{L}\p{N}]/gu) ?? []).length;

// What to check, and where it came from: the selection in the frontmost app, else the clipboard.
const checkSelection = oneAtATime(async () => {
  const at = screen.getCursorScreenPoint();
  // The helper may copy and put the clipboard back; that is not the reader copying. Ignored for as long as it runs,
  // and until the watch below has seen the clipboard once more.
  ignoreClipboardUntil = Infinity;
  let r = null;
  // Read before our window takes the focus. The helper's own worst case is about 6 s (two Accessibility calls of
  // 1 s, 0.8 s for the keys to be let go, 2 s for the copy, the restore); the timeout is well past it.
  const mine = ++selectionRun, run = hasHelper() ? helper(["selection"], 15000) : null;
  const release = () => { if (mine === selectionRun) ignoreClipboardUntil = Date.now() + 2000; };
  try { r = await run; } finally { if (run) run.exited.then(release); else release(); }
  if (r?.text) { send("detect", { text: r.text, from: { kind: "selection", app: r.app, via: r.via } }, at); return; }
  // r.unsafe: the clipboard could not be saved in full, so the helper did not press ⌘C; the page gets the clipboard as it is.
  const reason = !hasHelper() ? null : r?.trusted === false ? "no-permission" : "no-selection";
  send("detect", { text: await clipText(), from: { kind: "clipboard", app: r?.app, reason, unsafe: r?.unsafe === true } }, at);
});
const checkScreen = oneAtATime(async () => {
  if (!hasHelper()) return;
  // ZHIHUMAN_TEST_CAPTURE: an image to use instead of framing the screen, for tests.
  const testImage = env.ZHIHUMAN_TEST_CAPTURE;
  const trust = testImage ? { screen: true } : await helper(["trust"]);
  if (!trust.screen) {
    await helper(["trust", "--prompt", "--screen"]);
    send("notice", { kind: "screen-permission" });
    return;
  }
  const wasVisible = win?.isVisible();
  win?.hide();
  const file = path.join(os.tmpdir(), `zhihuman-${process.pid}-${Date.now()}.png`);
  // The picture of the screen never outlives the check, whatever happens on the way.
  try {
    // Two minutes to frame something; after that the helper closes the crosshair (see helper()).
    const cap = testImage ? (await fs.promises.copyFile(testImage, file), { captured: true }) : await helper(["capture", file], 120000);
    const at = screen.getCursorScreenPoint();
    if (!cap.captured) { if (wasVisible) showWindow(); return; }
    const r = await helper(["ocr", file], 120000); // the very first recognition on a Mac can take half a minute; later ones well under a second
    send("detect", { text: r.text ?? "", from: { kind: "screen", lines: r.lines ?? 0, error: r.error } }, at);
  } finally { await fs.promises.rm(file, { force: true }).catch(() => {}); }
});
// Shows the window (near `at` for a shortcut) and hands the page a message once it is loaded.
function send(channel, payload, at = null) {
  showWindow(at);
  const go = () => win.webContents.send(channel, payload);
  if (win.webContents.isLoading()) win.webContents.once("did-finish-load", go); else go();
}

// ---- 复制后自动检测: optional; copied text of 200+ characters is checked quietly, the menu bar shows the result ----
let watchTimer = null, lastClip = "", ignoreClipboardUntil = 0, lastResult = null;
// What password managers and other tools mark as not meant to be read or kept (nspasteboard.org); our helper marks
// the clipboard it puts back the same way. clipboard.has takes the pasteboard's own type names on macOS.
const PRIVATE_TYPES = ["org.nspasteboard.ConcealedType", "org.nspasteboard.TransientType", "org.nspasteboard.AutoGeneratedType"];
async function clipIsPrivate() {
  if (!MAC) return false;
  for (const t of PRIVATE_TYPES) { try { if (await clipboard.has(t)) return true; } catch { /* not answered: treated as an ordinary copy */ } }
  return false;
}
function applyWatch() {
  clearInterval(watchTimer); watchTimer = null;
  if (!settings.watch) { tray?.setTitle(""); return; }
  clipText().then((t) => { lastClip = t; });
  watchTimer = setInterval(async () => {
    const text = await clipText();
    if (text === lastClip) return;
    lastClip = text;
    if (Date.now() < ignoreClipboardUntil || countText(text) < 200 || win?.isFocused() || await clipIsPrivate()) return;
    tray?.setTitle(MAC ? " …" : ""); tray?.setToolTip("人乎 · 正在检测刚复制的文字");
    const go = () => win.webContents.send("detect", { text, from: { kind: "clipboard", auto: true }, quiet: true });
    if (win.webContents.isLoading()) win.webContents.once("did-finish-load", go); else go();
  }, 800);
}
ipcMain.handle("result", (_e, r) => {
  if (!settings.watch || !r) return;
  tray?.setTitle(MAC && r.pct != null ? ` ${r.pct}%` : "");
  lastResult = r;
  tray?.setToolTip(r.pct != null ? `人乎 · 刚复制的文字：${r.verdict}。点一下查看`
    : typeof r.verdict === "string" && r.verdict ? `人乎 · 没有自动检测：${r.verdict.slice(0, 80)}` : "人乎");
});

// ---- the widget window -----------------------------------------------------------
// It behaves like a menu bar popover: it opens under the menu bar icon (or the tray icon on Windows) and goes
// away when you click elsewhere or press Esc. Pinned, it becomes a floating panel that stays on top, can be
// moved anywhere and keeps its place.
let win = null, tray = null, quitting = false, shortcutOk = {}, holdOpen = false;
const SIZE = { width: 360, height: 560 };

// Where macOS (or the Windows taskbar) shows our icon, or null while that is not known: right after launch the
// icon has not been laid out and reports a place off every screen. When the menu bar has no room left for it
// (common on MacBooks with a notch) macOS hides it and reports a place at the left end of the menu bar, over the
// app menus, where status icons never are.
function trayBounds() {
  const t = tray?.getBounds();
  if (!t || !t.width || !t.height) return null;
  const mid = { x: t.x + t.width / 2, y: t.y + t.height / 2 };
  const d = screen.getAllDisplays().find((d) => mid.x >= d.bounds.x && mid.x < d.bounds.x + d.bounds.width && mid.y >= d.bounds.y && mid.y < d.bounds.y + d.bounds.height);
  if (!d) return null;
  if (MAC && t.y > d.bounds.y + 60) return null; // a macOS menu bar icon sits at the top of its screen
  if (MAC && mid.x < d.bounds.x + d.bounds.width / 2) return null; // … and on its right half
  return { t, display: d };
}
function underTray() {
  const { width, height } = win ? win.getBounds() : SIZE;
  const found = trayBounds();
  if (!found) {
    // Not known (yet): the top right of the screen the pointer is on, where the menu bar icons are.
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    return { x: wa.x + wa.width - width - 12, y: wa.y + 8 };
  }
  const { t, display } = found, wa = display.workArea;
  const x = Math.min(Math.max(Math.round(t.x + t.width / 2 - width / 2), wa.x + 8), wa.x + wa.width - width - 8);
  // The macOS menu bar is at the top; a Windows taskbar is usually at the bottom.
  const below = t.y < wa.y + wa.height / 2;
  return { x, y: below ? Math.max(wa.y + 6, t.y + t.height + 6) : t.y - height - 6 };
}
function savedPlace() {
  const b = settings.bounds;
  return b && screen.getAllDisplays().some((d) => b.x >= d.workArea.x - 40 && b.y >= d.workArea.y - 40 && b.x + 80 < d.workArea.x + d.workArea.width && b.y + 40 < d.workArea.y + d.workArea.height) ? b : null;
}

function createWindow() {
  win = new BrowserWindow({
    ...SIZE, minWidth: 320, minHeight: 380, show: false, frame: false, title: "人乎", resizable: true,
    fullscreenable: false, maximizable: false, minimizable: false, skipTaskbar: true,
    ...(MAC ? { vibrancy: "popover", visualEffectState: "active", backgroundColor: "#00000000", roundedCorners: true }
      : { backgroundColor: "#f5f5f7", icon: path.join(APP_DIR, "icon128.png") }),
    webPreferences: { preload: path.join(__dirname, "preload.js"), additionalArguments: DEV ? ["--zhihuman-dev"] : [], contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  });
  applyPinned();
  win.loadURL(`${ORIGIN}/index.html`);
  win.once("ready-to-show", () => firstShow());
  const remember = () => { if (settings.pinned && !win.isDestroyed()) { settings.bounds = win.getBounds(); save(); } };
  win.on("moved", remember); win.on("resized", remember);
  // A popover goes away when you click elsewhere; a pinned panel stays.
  win.on("blur", () => { if (!settings.pinned && !holdOpen && !quitting && !win.webContents.isDevToolsOpened()) win.hide(); });
  // Closing hides it: the widget lives in the menu bar until you quit.
  win.on("close", (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  // Links open in the default browser; the window itself never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(ORIGIN + "/")) e.preventDefault(); });
}

function applyPinned() {
  if (!win) return;
  win.setAlwaysOnTop(settings.pinned, "floating");
  win.setMovable(settings.pinned);
  if (MAC) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  if (settings.pinned) { const b = savedPlace(); if (b) win.setBounds(b); }
  win.webContents.send("state", state());
}

// Under the menu bar icon, or next to the pointer when a shortcut was used (`at`); a pinned panel keeps its place.
function nearPointer(at) {
  const wa = screen.getDisplayNearestPoint(at).workArea, { width, height } = win.getBounds();
  const x = Math.min(Math.max(at.x - 40, wa.x + 8), wa.x + wa.width - width - 8);
  const y = at.y + 18 + height <= wa.y + wa.height ? at.y + 18 : Math.max(wa.y + 8, at.y - height - 18);
  return { x, y };
}
let shown = 0; // times the window was shown, for tests: it may be hidden again at once if another app takes the focus
function showWindow(at = null) {
  if (!Number.isFinite(at?.x) || !Number.isFinite(at?.y)) at = null; // only a screen point places the window
  if (!win) createWindow();
  const place = () => { if (!settings.pinned || !savedPlace()) { const { x, y } = at ? nearPointer(at) : underTray(); win.setPosition(x, y); } };
  place();
  tray?.setTitle("");
  win.show(); win.focus(); shown++;
  place(); // macOS may move a window as it is shown; put it back where it belongs
}
// At launch, wait (briefly) for the menu bar icon to have a place before the first show. Opened by the system at
// login, the widget stays in the menu bar until it is called.
async function firstShow() {
  if (MAC && app.getLoginItemSettings().wasOpenedAtLogin) return;
  for (let i = 0; i < 20 && !trayBounds(); i++) await new Promise((r) => setTimeout(r, 50));
  showWindow();
  // With the icon hidden in a full menu bar and no Dock icon, the widget can only be opened by a shortcut or by
  // opening the app again: the page says so.
  if (MAC) setTimeout(() => { if (!trayBounds()) win?.webContents.send("notice", { kind: "tray-hidden", keys: keyLabels() }); }, 2500);
}
function toggleWindow() { if (win?.isVisible()) win.hide(); else showWindow(); }

const state = () => ({ visible: !!win?.isVisible(), pinned: settings.pinned, watch: settings.watch, keys: keyLabels(), keysOk: shortcutOk, screen: hasHelper(), platform: process.platform, guide: !settings.guideSeen });

// (Re)registers the chosen pair of global shortcuts and tells the page which of them work.
function registerKeys() {
  globalShortcut.unregisterAll();
  const k = keySet();
  shortcutOk = { selection: globalShortcut.register(k.selection, () => checkSelection()), ...(hasHelper() ? { screen: globalShortcut.register(k.screen, () => checkScreen()) } : {}) };
  tray?.setToolTip(`人乎 · 选中文字后按 ${keyLabels().selection} 检测`);
  win?.webContents.send("state", state());
}

// While a menu or dialog of ours is open the popover must not take the lost focus as a click elsewhere.
async function holding(fn) { holdOpen = true; try { return await fn(); } finally { holdOpen = false; win?.focus(); } }
// Pinning keeps the panel where it is now, until it is dragged elsewhere.
function setPinned(on) { settings.pinned = !!on; if (on && win) settings.bounds = win.getBounds(); save(); applyPinned(); }

// ---- menus: the ⋯ button and a right click on the menu bar icon ----------------------
function appMenu() {
  return Menu.buildFromTemplate([
    { label: hasHelper() ? "检测选中的文字" : "检测剪贴板里的文字", accelerator: keySet().selection, registerAccelerator: false, click: () => checkSelection() },
    ...(hasHelper() ? [{ label: "框选屏幕上的文字检测", accelerator: keySet().screen, registerAccelerator: false, click: () => checkScreen() }] : []),
    { type: "separator" },
    { label: "复制后自动检测", type: "checkbox", checked: settings.watch, click: (item) => { settings.watch = item.checked; save(); applyWatch(); win?.webContents.send("state", state()); } },
    { label: "固定为浮动窗口", type: "checkbox", checked: settings.pinned, click: (item) => setPinned(item.checked) },
    { label: "登录时启动", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin, enabled: app.isPackaged, click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }) },
    ...(KEY_SETS.length > 1 ? [{ label: "快捷键", submenu: KEY_SETS.map((k) => ({
      label: (hasHelper() ? `${keyLabel(k.selection)} 检测选中的文字，${keyLabel(k.screen)} 框选屏幕` : `${keyLabel(k.selection)} 检测剪贴板`) + (k.note ? `（${k.note}）` : ""),
      type: "radio", checked: k === keySet(), click: () => { settings.keys = k.id; save(); registerKeys(); } })) }] : []),
    ...Object.entries(shortcutOk).filter(([, ok]) => !ok).map(([k]) => ({ label: `快捷键 ${keyLabels()[k]} 被其他程序占用，可以在「快捷键」里换一组`, enabled: false })),
    { type: "separator" },
    { label: "删除已下载的模型…", click: () => holding(async () => {
      const { response } = await dialog.showMessageBox(win, { type: "warning", buttons: ["删除", "取消"], defaultId: 1, cancelId: 1,
        message: "删除人乎桌面版下载的检测模型？", detail: "只删除这个应用里的模型文件，浏览器扩展里的那一份不受影响。之后再检测需要重新准备模型。" });
      if (response === 0) win.webContents.send("command", "remove-model");
    }) },
    { label: "使用指引", click: () => send("command", "guide") },
    { label: "项目主页与隐私说明", click: () => shell.openExternal("https://sibozhu.github.io/ZhiHuman/install/macos/#privacy") },
    { type: "separator" },
    { label: "退出人乎", role: "quit" },
  ]);
}
function createTray() {
  const icon = MAC ? nativeImage.createFromPath(path.join(APP_DIR, "trayTemplate.png")) : nativeImage.createFromPath(path.join(APP_DIR, "icon128.png")).resize({ width: 16, height: 16 });
  if (MAC) icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip(`人乎 · 选中文字后按 ${keyLabels().selection} 检测`);
  tray.on("click", () => toggleWindow());
  tray.on("right-click", () => holding(() => tray.popUpContextMenu(appMenu())));
}

// ---- messages from the window ------------------------------------------------------
ipcMain.handle("clipboard-text", () => clipText());
ipcMain.handle("state", () => state());
ipcMain.handle("set-pinned", (_e, on) => { setPinned(on); return state(); });
ipcMain.handle("menu", () => holding(() => new Promise((resolve) => appMenu().popup({ window: win, callback: resolve }))));
ipcMain.handle("hide", () => win?.hide());
if (DEV) {
  ipcMain.handle("last-result", () => lastResult); // for tests: what the menu bar shows
  // For tests: where the menu bar icon, the window and the displays are; iconFound: whether the icon's reported
  // place is taken as real (else the widget opens at the top right of the screen).
  // For tests: choose an item of the ⋯ menu by its label (a native menu cannot be clicked from the page).
  ipcMain.handle("menu-click", (_e, label) => { const item = appMenu().items.find((i) => i.label === label); item?.click(); return !!item; });
  ipcMain.handle("geometry", () => ({ tray: tray?.getBounds() ?? null, iconFound: !!trayBounds(), window: win?.getBounds() ?? null, cursor: screen.getCursorScreenPoint(), shown,
    displays: screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, workArea: d.workArea, scale: d.scaleFactor, primary: d.id === screen.getPrimaryDisplay().id })) }));
}
ipcMain.handle("set-watch", (_e, on) => { settings.watch = !!on; save(); applyWatch(); return state(); });
ipcMain.handle("check-selection", () => checkSelection());
ipcMain.handle("check-screen", () => checkScreen());
// Asking for a permission: the system's own prompt, which also puts 人乎 on the list in System Settings, and that
// list itself. macOS shows the Screen Recording prompt only once; after that the list is the only way in.
ipcMain.handle("ask-permission", async (_e, which) => {
  if (!hasHelper()) return null;
  const r = await helper(which === "screen" ? ["trust", "--prompt", "--screen"] : ["trust", "--prompt"]);
  if (which === "screen" ? !r.screen : !r.accessibility) shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${which === "screen" ? "Privacy_ScreenCapture" : "Privacy_Accessibility"}`);
  return r;
});
// Which of the two optional permissions are granted, without asking for either: { accessibility, screen }, or null
// where there is nothing to grant (not macOS, or no helper). The guide asks every couple of seconds while it is
// open; with the window hidden the last answer is given again instead of starting the helper each time.
let lastPermissions = null;
ipcMain.handle("permissions", async () => {
  if (!hasHelper()) return null;
  if (lastPermissions && !win?.isVisible()) return lastPermissions;
  const r = await helper(["trust"]);
  if (!r.error) lastPermissions = { accessibility: r.accessibility === true, screen: r.screen === true };
  return lastPermissions;
});
// Written at once, not after save()'s delay: the app may be quit right after the guide is closed.
ipcMain.handle("guide-seen", () => { settings.guideSeen = true; writeSettings(); });
// macOS may apply a newly granted Screen Recording permission only to an app started after the grant.
// Not while a model is being found, downloaded or converted: quitting would break that off.
ipcMain.handle("relaunch", () => { if (modelBusy) return false; writeSettings(); app.relaunch(); app.exit(0); return true; });

// ---- lifetime ----------------------------------------------------------------------
// Electron passes its own arguments (an event, argv, …) to these handlers; none of them is a position.
app.on("second-instance", () => showWindow());
app.on("activate", () => showWindow());
app.on("before-quit", () => { quitting = true; });
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("window-all-closed", () => { /* stays in the menu bar */ });

app.whenReady().then(() => {
  if (MAC) app.dock?.hide(); // a menu bar utility: no Dock icon (the packaged app also sets LSUIElement)
  // Copy, paste, undo and select-all key equivalents need an application menu, even a hidden one.
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]));
  createModelStore();
  serve();
  createWindow();
  createTray();
  registerKeys();
  applyWatch();
  win.webContents.once("did-finish-load", () => win.webContents.send("state", state()));
});
