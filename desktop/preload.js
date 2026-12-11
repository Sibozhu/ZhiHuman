// What the widget page can ask of the app: the clipboard text, the selected text or screen text (through the native
// helper), whether the window floats, the menu, and the model files. Everything else stays in the page.
const { contextBridge, ipcRenderer } = require("electron");
// Set by the app only when it runs from source (main.js); the packaged app has no test hooks.
const DEV = process.argv.includes("--zhihuman-dev");

contextBridge.exposeInMainWorld("zhihumanDesktop", {
  readClipboard: () => ipcRenderer.invoke("clipboard-text"),
  state: () => ipcRenderer.invoke("state"),
  setPinned: (on) => ipcRenderer.invoke("set-pinned", !!on),
  showMenu: () => ipcRenderer.invoke("menu"),
  hide: () => ipcRenderer.invoke("hide"),
  onDetect: (fn) => ipcRenderer.on("detect", (_e, m) => fn(m)),
  onNotice: (fn) => ipcRenderer.on("notice", (_e, m) => fn(m)),
  checkSelection: () => ipcRenderer.invoke("check-selection"),
  checkScreen: () => ipcRenderer.invoke("check-screen"),
  askPermission: (which) => ipcRenderer.invoke("ask-permission", which === "screen" ? "screen" : "accessibility"),
  permissions: () => ipcRenderer.invoke("permissions"),
  guideSeen: () => ipcRenderer.invoke("guide-seen"),
  relaunch: () => ipcRenderer.invoke("relaunch"),
  reportResult: (r) => ipcRenderer.invoke("result", r),
  ...(DEV ? { dev: true, lastResult: () => ipcRenderer.invoke("last-result"), geometry: () => ipcRenderer.invoke("geometry"), menuClick: (label) => ipcRenderer.invoke("menu-click", String(label)) } : {}),
  setWatch: (on) => ipcRenderer.invoke("set-watch", !!on),
  onState: (fn) => ipcRenderer.on("state", (_e, s) => fn(s)),
  onCommand: (fn) => ipcRenderer.on("command", (_e, c) => fn(String(c))),
  model: {
    status: () => ipcRenderer.invoke("model-status"),
    prepare: () => ipcRenderer.invoke("model-prepare"),
    fromFolder: () => ipcRenderer.invoke("model-folder"),
    download: (prefer) => ipcRenderer.invoke("model-download", prefer ? String(prefer) : null),
    cancel: () => ipcRenderer.invoke("model-cancel"),
    remove: () => ipcRenderer.invoke("model-remove"),
    onProgress: (fn) => ipcRenderer.on("model-progress", (_e, p) => fn(p)),
  },
});
