// Builds the widget's pages into desktop/app/: the widget itself, the same inference worker the extension
// uses (../src/worker.js), onnxruntime-web and the model graph. The weights are not packaged: the widget
// downloads and verifies them on first use, as the extension does. Uses the repository's own node_modules,
// so run `npm ci` at the repository root first.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const here = fileURLToPath(new URL("./", import.meta.url));
const out = `${here}app`;
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/ort`, { recursive: true }); mkdirSync(`${out}/models`, { recursive: true });

const models = `${root}models_ms`;
const cfg = JSON.parse(readFileSync(`${models}/inference_config.json`, "utf8"));
const manifest = JSON.parse(readFileSync(`${models}/model_manifest.json`, "utf8"));
const MODEL = { name: cfg.name, downloadMb: Math.round(((manifest.assemble?.source.size ?? 0)
  + manifest.files.filter((f) => !manifest.assemble?.outputs[f.path]).reduce((a, f) => a + f.size, 0)) / 1e6) };
const VERSION = JSON.parse(readFileSync(`${here}package.json`, "utf8")).version;

const common = { absWorkingDir: root, bundle: true, minify: false, format: "esm", target: "chrome140", logLevel: "warning" };
// The shared code in ../src reads the same build-time names as in the extension's build (../build.mjs); here they
// are fixed: no test or bench build, English off as in the released extension, and the desktop app's own version.
const define = { __MODEL__: JSON.stringify(MODEL), __VERSION__: JSON.stringify(VERSION), __TEST__: "false", __BENCH__: "false", __ENGLISH__: "false", __FIREFOX__: "false" };
await build({ ...common, define, entryPoints: [`${here}src/widget.js`], outfile: `${out}/widget.js` });
await build({ ...common, define, entryPoints: [`${root}src/worker.js`], outfile: `${out}/worker.js`, external: ["./ort/ort.webgpu.min.mjs"] });

// The steps that make the two big model files from the checkpoint, for the main process (model.js).
await build({ ...common, format: "cjs", platform: "node", entryPoints: [`${root}src/assemble.js`], outfile: `${out}/assemble.cjs` });

cpSync(`${here}static`, out, { recursive: true });
for (const f of ["ort.webgpu.min.mjs", "ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"]) {
  copyFileSync(`${root}node_modules/onnxruntime-web/dist/${f}`, `${out}/ort/${f}`);
}
// The graph, its config, the download manifest and the self-check; never the downloaded weights.
for (const f of readdirSync(models)) if (statSync(`${models}/${f}`).size < 50e6 && !f.endsWith(".bin")) copyFileSync(`${models}/${f}`, `${out}/models/${f}`);
for (const f of ["LICENSE", "THIRD_PARTY_NOTICES.md", "LICENSES"]) cpSync(`${root}${f}`, `${out}/${f}`, { recursive: true });
copyFileSync(`${root}static/icons/icon128.png`, `${out}/icon128.png`);
// macOS: the native helper (selected text, screen text), as one binary for Apple silicon and Intel.
if (process.platform === "darwin") {
  const src = `${here}native/helper.swift`, bin = `${here}bin/zhihuman-helper`;
  let stale = true; try { stale = statSync(bin).mtimeMs < statSync(src).mtimeMs; } catch { /* not built yet */ }
  if (stale) {
    mkdirSync(`${here}bin`, { recursive: true });
    // A failed compile fails the build: an app without the helper has no selected-text or screen-text check.
    try {
      for (const arch of ["arm64", "x86_64"]) execFileSync("swiftc", ["-O", "-target", `${arch}-apple-macos12.0`, "-o", `${here}bin/helper-${arch}`, src], { stdio: "inherit" });
      execFileSync("lipo", ["-create", "-output", bin, `${here}bin/helper-arm64`, `${here}bin/helper-x86_64`]);
    } catch (e) { throw new Error(`could not build the native helper (needs Xcode's command line tools): ${e.message}`); }
    finally { for (const arch of ["arm64", "x86_64"]) rmSync(`${here}bin/helper-${arch}`, { force: true }); }
  }
}
console.log(`built desktop/app (widget ${VERSION}, model ${MODEL.name})`);
