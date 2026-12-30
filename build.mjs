import { createHash } from "node:crypto";
import {googleEndpoint,pilotEndpoint} from "./scripts/pulse-endpoint.mjs";
import { DOUBAN_MATCHES } from "./src/douban_routes.js";
import { build } from "esbuild";
import { readFileSync, writeFileSync, cpSync, mkdirSync, rmSync, readdirSync, linkSync, copyFileSync, existsSync, statSync } from "node:fs";
import { toFirefoxManifest } from "./scripts/firefox.mjs";
// BROWSER=firefox (or --firefox) writes dist-firefox/ instead, so the Chrome package is unchanged.
const BROWSER = process.env.BROWSER === "firefox" || process.argv.includes("--firefox") ? "firefox" : "chrome";
// PULSE_PILOT=<workers.dev origin> is an opt-in internal build. No second
// endpoint and no test-only fast first batch or installation reset.
const PILOT=!!process.env.PULSE_PILOT;
if(PILOT && (BROWSER!=="chrome" || process.env.PULSE_DEPLOYMENT || process.env.PULSE_SYNC==="1" ||
   process.env.PULSE_QUICK==="1"))throw Error("Use a dedicated Chrome pilot build");
// Only the AMO build opts into the production collector. The plain ZIP remains local.
const AMO = BROWSER === "firefox" && process.env.PULSE_FIREFOX === "1";
if (AMO && (!process.env.PULSE_DEPLOYMENT || !process.env.PULSE_GATE || process.env.PULSE_QUICK || process.env.PULSE_SYNC)) throw Error("Firefox store builds require the regular and signed production routes");
const collector = PILOT?pilotEndpoint(process.env.PULSE_PILOT):(BROWSER==="chrome"||AMO)?googleEndpoint(process.env.PULSE_DEPLOYMENT):"";
if (collector && process.env.PULSE_TEST==="1") throw Error("Use only one collector");
// Statistics in a build, none unless asked for:
//   PULSE_DEPLOYMENT=<id>  the daily counts go to this collector unless the reader switches them off, and the
//                          reader may also choose to share records of detected posts (the store build has it)
//   PULSE_QUICK=1          first batch after a minute instead of half an hour: test builds only, never packaged for a store
//   PULSE_SYNC=1           a 立即同步 button in the statistics settings (src/sync_now.js): sends what is waiting now,
//                          and under a new installation id when this one already sent today. Test builds only: no
//                          other build has any of its code, and packaging and the store check refuse it
//   PULSE_TEST=1           the loopback trial against a local gateway
const QUICK = process.env.PULSE_QUICK === "1";
if (QUICK && !collector) throw Error("PULSE_QUICK needs PULSE_DEPLOYMENT (Chrome build)");
const SYNC = process.env.PULSE_SYNC === "1";
if (SYNC && !collector) throw Error("PULSE_SYNC needs PULSE_DEPLOYMENT (Chrome build)");
const CHANNEL = PILOT || QUICK || SYNC || process.env.PULSE_TEST === "1" || process.env.TEST_GRANT_ALL_SITES || process.env.MODEL_FILES ? "test" : "release";
// OUT_DIR: build somewhere else, for tests that need a variant without touching dist/.
const OUT = process.env.OUT_DIR || (process.env.PULSE_TEST === "1" ? "release/pulse-chrome" : BROWSER === "firefox" ? "dist-firefox" : "dist");
// The output directory is emptied first. Only ever a previous build, or nothing at all: OUT_DIR=. or OUT_DIR=src
// must not delete the project.
const built = (dir) => existsSync(`${dir}/build-info.json`) || existsSync(`${dir}/manifest.json`) && existsSync(`${dir}/ort`);
if (existsSync(OUT) && !built(OUT) && (!statSync(OUT).isDirectory() || readdirSync(OUT).length))
  throw Error(`${OUT} exists and is not a previous build of this extension. Choose an empty or new directory.`);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/ort`, { recursive: true }); mkdirSync(`${OUT}/models`, { recursive: true });
// MODEL=ms (default): the three-head laya-multilingual model; only its graph is packaged, the weights are downloaded on first use.
// MODEL=seq (the older four-head model, ~620 MB packaged) or MODEL=rbt3 (~80 MB packaged, many false positives on human Chinese prose).
const MODEL = process.env.MODEL || "ms";
const src = `models_${MODEL}`;
if (!existsSync(`${src}/inference_config.json`)) throw new Error(`missing ${src}/`);
const mcfg = JSON.parse(readFileSync(`${src}/inference_config.json`, "utf8"));
const sizeMb = Math.round(readdirSync(src).reduce((a, f) => a + statSync(`${src}/${f}`).size, 0) / 1e6);
const man = existsSync(`${src}/model_manifest.json`) ? JSON.parse(readFileSync(`${src}/model_manifest.json`, "utf8")) : null;
// A checkpoint replaces the generated files on the wire. Count it once, alongside the tokenizer.
const downloadFiles = man?.assemble && !process.env.MODEL_FILES
  ? [man.assemble.source, ...man.files.filter(f => !man.assemble.outputs[f.path])]
  : man?.files ?? [];
const modelInfo = { remote: !!man, downloadMb: Math.round(downloadFiles.reduce((a, f) => a + f.size, 0) / 1e6), storedMb: man ? Math.round(man.files.reduce((a, f) => a + f.size, 0) / 1e6) : 0, modelAi: mcfg.model_ai_threshold, kind: mcfg.kind ?? "seq", name: mcfg.name ?? "laya-seqxgpt-zh-ai-detector", sizeMb, token: mcfg.token_threshold, strong: mcfg.strong_threshold ?? 0.9, ai: mcfg.ai_threshold };
// The project website, zhihuman.web.app: the extension downloads the public list of appealed posts from it (only
// hashes, once a day at most) and links its pages (privacy policy, appeals board, changelog). A fork can point
// SITE_URL / REPO at its own. Nothing of the old allowlist is built in: since 0.23.0 no list stops a detection.
const SITE = process.env.SITE_URL || "https://zhihuman.web.app/", REPO = process.env.REPO || "Sibozhu/ZhiHuman";
const common = { define: { __PULSE_URL__: JSON.stringify(collector), __PULSE_TEST__: JSON.stringify(process.env.PULSE_TEST === "1"), __PULSE_QUICK__: JSON.stringify(QUICK), __PULSE_SYNC__: JSON.stringify(SYNC), __MODEL__: JSON.stringify(modelInfo), __TEST__: JSON.stringify(!!process.env.TEST_GRANT_ALL_SITES), __ENGLISH__: JSON.stringify(process.env.ENGLISH === "1"), __FIREFOX__: JSON.stringify(BROWSER === "firefox"), __VERSION__: JSON.stringify(JSON.parse(readFileSync("static/manifest.json", "utf8")).version), __SITE__: JSON.stringify(SITE), __REPO__: JSON.stringify(REPO) }, dropLabels: SYNC ? [] : ["PULSE_SYNC"], bundle: true, minify: false, target: BROWSER === "firefox" ? "firefox128" : "chrome121", logLevel: "info" };
common.define.__PULSE_PILOT__=JSON.stringify(PILOT);
// The release keeps its original Google queue. Only eligible pure
// aggregates can use the signed gateway. Add no mandatory host permission.
const gate = process.env.PULSE_GATE && (BROWSER==="chrome"||AMO) ? pilotEndpoint(process.env.PULSE_GATE) : "";
if (gate && (!collector || CHANNEL!=="release")) throw Error("PULSE_GATE needs a regular Chrome statistics build");
common.define.__PULSE_GATE__=JSON.stringify(gate);
// Cache by the scoring contract instead of the extension version. The manifest
// pins weights and tokenizer. Include both graphs and the actual scoring code.
// Change the format prefix if the saved entry or subtitle clipping changes.
const coverDigest = createHash("sha256");
for (const path of [
  ...readdirSync(src).filter(f => f.endsWith(".onnx") || f.endsWith(".json")).sort().map(f => `${src}/${f}`),
  ...["bilibili", "bilibili_clip", "subtitles", "chunk", "encode", "sentences", "feed", "worker", "wordpiece",
      "score_summary", "text_length", "language"].map(f => `src/${f}.js`)
]) {
  coverDigest.update(path).update("\0").update(readFileSync(path)).update("\0");
}
const locked = JSON.parse(readFileSync("package-lock.json")).packages;
coverDigest.update(JSON.stringify([process.env.ENGLISH === "1",
  ...["@huggingface/tokenizers", "onnxruntime-web"].map(name => locked["node_modules/" + name].version)]));
const coverKey = man ? "bili-1:" + coverDigest.digest("hex") : "standalone:" + JSON.parse(common.define.__VERSION__);
common.define.__COVER_KEY__ = JSON.stringify(coverKey);
if (BROWSER === "firefox") {
  await build({ ...common, entryPoints: ["src/sidepanel.js", "src/welcome.js"], outdir: OUT, format: "esm" });
  // Firefox runs the background as a classic event page, and the model host lives in it.
  await build({ ...common, entryPoints: { background: "src/background_firefox.js" }, outdir: OUT, format: "iife" });
} else await build({ ...common, entryPoints: ["src/sidepanel.js", "src/background.js", "src/offscreen.js", "src/welcome.js"], outdir: OUT, format: "esm" });
await build({ ...common, entryPoints: ["src/worker.js"], outdir: OUT, format: "esm", external: ["./ort/ort.webgpu.min.mjs"] });
// The PDF reader (pdf.js) is its own file, loaded by the side panel only when a PDF is read. Its worker and the
// CMaps for CJK PDFs are copied as published.
await build({ ...common, entryPoints: { pdfread: "src/pdf_reader.js" }, outdir: OUT, format: "esm" });
await build({ ...common, entryPoints: { extract: "src/extract.js", zhihu_main: "src/zhihu_main.js", zhihu_feed: "src/zhihu_content.js", bilibili_main: "src/bilibili_main.js", bilibili_feed: "src/bilibili_content.js", douban_feed: "src/douban_content.js" }, outdir: OUT, format: "iife" });
cpSync("static", OUT, { recursive: true });
// Same renderer and ridge geometry as the home page, always loaded locally.
for (const file of ["valley.js", "valley.css", "ink.svg"]) copyFileSync("site/" + file, OUT + "/" + file);
mkdirSync(OUT + "/LICENSES", { recursive: true });
copyFileSync("site/fonts/notoserifsc-OFL.txt", OUT + "/LICENSES/notoserifsc-OFL.txt");
const douban = JSON.parse(readFileSync("static/manifest.json", "utf8")).content_scripts.find(entry => entry.js.includes("douban_feed.js"));
if (JSON.stringify(douban.matches) !== JSON.stringify(DOUBAN_MATCHES)) throw new Error("Sync static/manifest.json with DOUBAN_MATCHES");
// Reuse each site's existing CSS registration, including optional Bilibili access.
// The dots' motion and the one-click appeal's chip are the same on every platform.
const motion = readFileSync("static/badge-motion.css", "utf8") + "\n" + readFileSync("static/badge-offer.css", "utf8");
for (const site of ["zhihu", "bilibili", "douban"]) {
  const file = site + "_feed.css";
  writeFileSync(OUT + "/" + file, readFileSync("static/" + file, "utf8") + "\n" + motion);
}
if (BROWSER === "firefox") {
  writeFileSync(`${OUT}/manifest.json`, JSON.stringify(toFirefoxManifest(JSON.parse(readFileSync(`${OUT}/manifest.json`, "utf8")), AMO), null, 2));
  rmSync(`${OUT}/offscreen.html`, { force: true });
  rmSync(OUT + "/installed.txt");
  copyFileSync("src/home-presence.js", OUT + "/home-presence.js");
}
for (const name of ["LICENSE", "THIRD_PARTY_NOTICES.md", "LICENSES"]) {
  cpSync(name, `${OUT}/${name}`, { recursive: true });
}
if ((collector || process.env.PULSE_TEST === "1") && BROWSER !== "firefox") {
  const path = OUT + "/manifest.json";
  const mf = JSON.parse(readFileSync(path, "utf8"));
  mf.permissions.push("alarms");
  if(PILOT){
    mf.host_permissions.push(new URL(collector).origin+"/*");
    mf.name=mf.short_name="人乎 · 回传内测";
    mf.version_name=mf.version+" (adaptive sync pilot)";
  }
  writeFileSync(path, JSON.stringify(mf, null, 2));
}
if (process.env.TEST_GRANT_ALL_SITES) {
  // Test-only build: grant the optional site access up front, because a headless browser cannot click the permission prompt.
  const mf = JSON.parse(readFileSync(`${OUT}/manifest.json`, "utf8"));
  mf.host_permissions = [...new Set([...(mf.host_permissions ?? []), ...mf.optional_host_permissions])]; delete mf.optional_host_permissions;
  writeFileSync(`${OUT}/manifest.json`, JSON.stringify(mf, null, 2));
}
const pdfDist = "node_modules/pdfjs-dist";
mkdirSync(`${OUT}/pdf`, { recursive: true });
copyFileSync(`${pdfDist}/legacy/build/pdf.worker.min.mjs`, `${OUT}/pdf/pdf.worker.mjs`);
cpSync(`${pdfDist}/cmaps`, `${OUT}/pdf/cmaps`, { recursive: true });
const ortDist = "node_modules/onnxruntime-web/dist";
for (const f of ["ort.webgpu.min.mjs", "ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"]) copyFileSync(`${ortDist}/${f}`, `${OUT}/ort/${f}`);
for (const f of readdirSync(src)) {
  // Hard-link large files so the build does not duplicate them on disk.
  if (statSync(`${src}/${f}`).size > 50e6) linkSync(`${src}/${f}`, `${OUT}/models/${f}`); else copyFileSync(`${src}/${f}`, `${OUT}/models/${f}`);
}
// MODEL_FILES=<dir>: a build that carries the model files itself (the files/ directory scripts/build_web_model.py
// writes), for trying a model before its files are published. "Downloading" the model then copies it out of the package.
if (process.env.MODEL_FILES) {
  const manifest = JSON.parse(readFileSync(`${OUT}/models/model_manifest.json`, "utf8"));
  for (const f of manifest.files) {
    mkdirSync(`${OUT}/models/files/${f.path}`.replace(/\/[^/]*$/, ""), { recursive: true });
    try { linkSync(`${process.env.MODEL_FILES}/${f.path}`, `${OUT}/models/files/${f.path}`); } catch { copyFileSync(`${process.env.MODEL_FILES}/${f.path}`, `${OUT}/models/files/${f.path}`); }
  }
  manifest.sources = [{ id: "package", name: "安装包", base: "models/files/", range: false }];
  delete manifest.assemble; // the finished files are in the package: nothing is made from a checkpoint
  writeFileSync(`${OUT}/models/model_manifest.json`, JSON.stringify(manifest));
  const mf = JSON.parse(readFileSync(`${OUT}/manifest.json`, "utf8"));
  mf.version_name = `${mf.version} (${manifest.model}, model in package)`;
  writeFileSync(`${OUT}/manifest.json`, JSON.stringify(mf, null, 2));
}
if (QUICK || SYNC) {
  // A test build must be impossible to mistake for the store version, in chrome://extensions and in the toolbar.
  const mf = JSON.parse(readFileSync(`${OUT}/manifest.json`, "utf8"));
  mf.name = mf.short_name = "人乎 · 测试版";
  mf.version_name = `${mf.version} test (${[QUICK && "quick first batch", SYNC && "sync now"].filter(Boolean).join(", ")})`;
  writeFileSync(`${OUT}/manifest.json`, JSON.stringify(mf, null, 2));
}
// What this build is. scripts/package.py refuses to package anything but a release build, and wants to be told
// whether statistics are meant to be in it. `countsDefault` says how the counts start in this code ("on": counted
// until switched off). Earlier code of the same version number asked first and wrote no such field: a build or a
// ZIP left over from it is refused by scripts/package.py and scripts/publish-store.mjs. Change the value whenever
// that default changes. `syncNow`: the 立即同步 button (PULSE_SYNC), refused by both as well.
writeFileSync(`${OUT}/build-info.json`, JSON.stringify({ channel: CHANNEL, statistics: !!collector, ...(gate ? {adaptive:true} : {}), countsDefault: PILOT?"off":AMO?"browser":"on", quickFirstBatch: QUICK, syncNow: SYNC }));
console.log("built", OUT, "browser", BROWSER, "model", MODEL, "| channel", CHANNEL, "| statistics", collector ? "collector configured" : "none", SYNC ? "| 立即同步 (test)" : "");
