import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { buildSite } from "./site.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const docs = join(root, "docs");
const site = new URL(process.env.SITE_URL || "https://sibozhu.github.io/ZhiHuman/").href;
const siteUrl = site.endsWith("/") ? site : site + "/";
const scratch = mkdtempSync(join(tmpdir(), "zhihuman-ports-"));

try {
  const detector = join(scratch, "detector");
  const downloads = join(scratch, "downloads");
  const dsh = join(scratch, "dsh");
  const { version } = JSON.parse(readFileSync(join(root, "integrations/dsh/package.json"), "utf8"));
  const userscriptVersion = "0.2.5"; // Updated independently of the DSH package.
  const scriptUrl = new URL("downloads/zhihuman-zhihu.user.js", siteUrl).href;
  const metadata = `// ==UserScript==
// @name         人乎 · ZhiHuman
// @namespace    ${siteUrl}
// @version      ${userscriptVersion}
// @description  在浏览器本地检测知乎回答的 AI 写作信号
// @homepageURL  ${siteUrl}
// @supportURL   https://github.com/Sibozhu/ZhiHuman/issues
// @match        https://www.zhihu.com/*
// @noframes
// @run-at       document-idle
// @grant        GM_addStyle
// @downloadURL  ${scriptUrl}
// @updateURL    ${scriptUrl}
// @license      MIT
// ==/UserScript==
`;
  mkdirSync(join(detector, "ort"), { recursive: true });
  mkdirSync(downloads, { recursive: true });
  cpSync(join(root, "integrations/dsh"), dsh, { recursive: true });
  copyFileSync(join(root, "LICENSE"), join(dsh, "LICENSE"));
  for (const name of ["index.html", "detector.css"]) {
    copyFileSync(join(root, "integrations/detector", name), join(detector, name));
  }
  for (const name of ["LICENSE", "LICENSES", "THIRD_PARTY_NOTICES.md"]) {
    cpSync(join(root, name), join(detector, name), { recursive: true });
  }
  mkdirSync(join(detector, "models"));
  for (const name of ["encoder_graph.onnx", "encoder_graph_fp16.onnx", "inference_config.json", "model_manifest.json", "self_check.json"]) {
    copyFileSync(join(root, "models_ms", name), join(detector, "models", name));
  }
  for (const name of ["ort.webgpu.min.mjs", "ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"]) {
    copyFileSync(join(root, "node_modules/onnxruntime-web/dist", name), join(detector, "ort", name));
  }

  const browser = { absWorkingDir: root, target: "chrome121", bundle: true, preserveSymlinks: true };
  const define = { __SITE__: JSON.stringify(siteUrl) };
  await Promise.all([
    build({ ...browser, entryPoints: ["src/worker.js"], outfile: join(detector, "worker.js"), format: "esm", external: ["./ort/ort.webgpu.min.mjs"] }),
    build({ ...browser, entryPoints: ["integrations/detector/detector.js"], outfile: join(detector, "detector.js"), format: "esm" }),
    build({ ...browser, entryPoints: ["integrations/tampermonkey.js"], outfile: join(downloads, "zhihuman-zhihu.user.js"), format: "iife", loader: { ".css": "text" }, define, banner: { js: metadata } }),
    build({ ...browser, entryPoints: ["integrations/dsh/client.js"], outfile: join(dsh, "client.js"), format: "iife", define }),
  ]);
  const [pack] = JSON.parse(execFileSync("npm", ["pack", dsh, "--json", "--pack-destination", scratch, "--ignore-scripts"], { encoding: "utf8" }));
  copyFileSync(join(scratch, pack.filename), join(downloads, "zhihuman-dsh.tgz"));

  if (process.argv.includes("--userscript-only")) {
    copyFileSync(join(downloads, "zhihuman-zhihu.user.js"), join(docs, "downloads/zhihuman-zhihu.user.js"));
    console.log(`Built ZhiHuman userscript v${userscriptVersion}`);
  } else {
    cpSync(detector, join(docs, "detector"), { recursive: true });
    cpSync(downloads, join(docs, "downloads"), { recursive: true });
    buildSite(docs);
    console.log(`Built DSH v${version} and userscript v${userscriptVersion} in docs/`);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
