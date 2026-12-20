// Run only on an editorial or model change. Use a disposable offline Chrome profile
// and the production worker and tokenizer. Never fall back to downloading a model.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import puppeteer from "puppeteer";
import { SOME_PCT } from "../src/feed.js";
import { MIN_TEXT_CHARS, countTextChars } from "../src/text_length.js";
import { sentenceLevel, summarizeChunk } from "../src/score_summary.js";

const read = path => JSON.parse(readFileSync(path, "utf8"));
const source = "site/examples.json";
const examples = read(source);
const dir = resolve("dist");
const mf = read(join(dir, "models/model_manifest.json"));
const config = read("models_ms/inference_config.json");
assert.deepEqual(mf, read("models_ms/model_manifest.json"), "Run npm run build first");
assert.equal(mf.model, config.name);
assert.ok(process.env.MODEL_FILES, "Point MODEL_FILES at the uncompressed model files");
const inputs = mf.files.map(f => resolve(process.env.MODEL_FILES, f.path));
for (const [i, f] of mf.files.entries()) {
  const hash = createHash("sha256");
  assert.equal(statSync(inputs[i]).size, f.size);
  for await (const chunk of createReadStream(inputs[i])) hash.update(chunk);
  assert.equal(hash.digest("hex"), f.sha256, f.path);
}
const texts = Object.values(examples.scores).map(v => v.text);
assert.ok(texts.every(t => countTextChars(t) >= MIN_TEXT_CHARS));
const browser = await puppeteer.launch({
  pipe: true, enableExtensions: true, protocolTimeout: 180000,
  args: ["--no-sandbox", "--disable-gpu", "--host-resolver-rules=MAP * ~NOTFOUND"],
});
try {
  const base = "chrome-extension://" + await browser.installExtension(dir) + "/";
  const intro = await (await browser.waitForTarget(t => t.url() === base + "welcome.html")).asPage();
  await intro.waitForFunction(() => ["manual", "failed"].includes(localStorage.getItem("model-download-state")));
  await intro.close();
  const page = await browser.newPage();
  await page.goto(base + "manifest.json");
  await page.evaluate(() => { document.body.innerHTML = '<input type="file" multiple>'; });
  await (await page.$("input")).uploadFile(...inputs);
  await page.evaluate(async files => {
    const storage = await (await navigator.storage.getDirectory()).getDirectoryHandle("model-laya3-v1", {create: true});
    const output = async name => (await storage.getFileHandle(name, {create: true})).createWritable();
    for (const file of document.querySelector("input").files) await file.stream().pipeTo(await output(file.name));
    const state = await output("state.json");
    await state.write(JSON.stringify({done: true, files}));
    await state.close();
  }, Object.fromEntries(mf.files.map(f => [basename(f.path), f.sha256])));
  const results = await page.evaluate(chunks => new Promise((resolve, reject) => {
    const w = new Worker("worker.js", {type: "module"}), results = [];
    w.onerror = e => reject(Error(e.message));
    w.onmessage = ({data: m}) => {
      if (m.type === "error") reject(Error(JSON.stringify(m)));
      if (m.type === "ready") w.postMessage({type: "score", job: 1, chunks});
      if (m.type === "chunk") results.push(m.result);
      if (m.type === "done") { w.terminate(); resolve(results); }
    };
    w.postMessage({type: "init", forceBackend: "wasm", allowDownload: false});
  }), texts);
  assert.equal(results.length, texts.length);
  examples.model = config.name.split("-").at(-1);
  const {token_threshold: token, strong_threshold: strong} = config;
  for (const [i, key] of Object.keys(examples.scores).entries()) {
    const r = results[i];
    assert.ok(!r.truncated && Number.isFinite(r.pAi), key);
    const {chars, weakChars, strongChars} = summarizeChunk(r, token, strong);
    const pct = Math.round(100 * (strongChars + weakChars) / chars);
    const level = r.pAi >= config.ai_threshold ? "ai" : pct >= SOME_PCT ? "some" : "clear";
    const marks = r.sentences.filter(x => x.mean >= token).map(x => [x.s, x.e, sentenceLevel(x.mean, token, strong)]);
    examples.scores[key] = {text: texts[i], pct, level, strongChars, chars, marks};
    console.log(key, pct, level);
  }
  if (process.argv.includes("--write")) writeFileSync(source, JSON.stringify(examples, null, 2) + "\n");
  else assert.deepEqual(examples, read(source));
} finally {
  await browser.close();
}
