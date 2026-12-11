// The desktop app's model files (model.js), without Electron: `node desktop/test-model.mjs`.
// A small made-up checkpoint and manifest stand in for the real ones, with every kind of assembly step, and a local
// server stands in for the model hubs. Like them, it publishes the checkpoint and the tokenizer, never the two
// files that are made from the checkpoint.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const scratch = mkdtempSync(join(tmpdir(), "zhihuman-model-"));
// Nothing of the real home folder is searched: browsers and hub caches are looked for under an empty one.
process.env.HOME = process.env.USERPROFILE = join(scratch, "home");
process.env.LOCALAPPDATA = join(scratch, "home", "AppData", "Local"); process.env.APPDATA = join(scratch, "home", "AppData", "Roaming");
process.env.HF_HUB_CACHE = join(scratch, "hf"); process.env.MODELSCOPE_CACHE = join(scratch, "ms");
mkdirSync(process.env.HOME, { recursive: true });
const { ModelStore } = createRequire(import.meta.url)("./model.js");

let passed = 0;
const ok = (what) => { passed++; console.log("ok  ", what); };
const sha = (b) => createHash("sha256").update(b).digest("hex");
const entry = (path, bytes) => ({ path, size: bytes.length, sha256: sha(bytes) });

// ---- a model: checkpoint, the files made from it (worked out here, not with src/assemble.js), tokenizer, manifest ----
const halfValue = (h) => { const s = h >> 15 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 0 ? s * f * 2 ** -24 : s * (1 + f / 1024) * 2 ** (e - 15); };
function makeModel(seed) {
  const ckpt = randomBytes(8192); ckpt[0] = seed;
  // Float16 numbers for the widening step at 6000: zeros, subnormals, ordinary values, the largest; no NaN or infinity.
  const halves = Uint16Array.of(0, 0x8000, 1, 0x03ff, 0x0400, 0x3c00, 0xbc00, 0x3555, 0x7bff, 0xfbff, 0x4248, 0x0200);
  ckpt.set(new Uint8Array(halves.buffer), 6000);
  const ROWS = 6, COLS = 4, T_AT = 5001; // an odd offset: tensors in a checkpoint are not aligned
  const m = new Uint16Array(ckpt.buffer.slice(ckpt.byteOffset + T_AT, ckpt.byteOffset + T_AT + ROWS * COLS * 2)), t = new Uint16Array(ROWS * COLS);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) t[c * ROWS + r] = m[r * COLS + c];
  const lit = Buffer.from([1, 2, 3, 255, 0]);
  const emb = Buffer.from(ckpt.subarray(64, 64 + 4096));
  const weights = Buffer.concat([ckpt.subarray(4500, 4500 + 300), Buffer.from(t.buffer), Buffer.from(Float32Array.from(halves, halfValue).buffer), lit, ckpt.subarray(7000, 7007)]);
  const tok = Buffer.from(JSON.stringify({ vocab: "词".repeat(200), seed: 1 })), tokCfg = Buffer.from(JSON.stringify({ model_max_length: 512 }));
  const manifest = {
    files: [entry("token_embeddings_fp16.bin", emb), entry("weights_fp16.bin", weights), entry("tokenizer/tokenizer.json", tok), entry("tokenizer/tokenizer_config.json", tokCfg)],
    // Where the hub caches are looked up; downloads in this test go to the local server instead.
    sources: [{ id: "hf", name: "Hugging Face", base: "https://huggingface.co/some-org/some-model/resolve/main/" }, { id: "ms", name: "魔搭", base: "https://modelscope.cn/models/some-org/some-model/resolve/master/" }],
    assemble: { source: entry("model.safetensors", ckpt), outputs: {
      "token_embeddings_fp16.bin": [["copy", 64, 4096]],
      "weights_fp16.bin": [["copy", 4500, 300], ["t", T_AT, ROWS, COLS], ["f32", 6000, halves.length], ["lit", lit.toString("base64")], ["copy", 7000, 7]] } },
  };
  const published = { "model.safetensors": ckpt, "tokenizer/tokenizer.json": tok, "tokenizer/tokenizer_config.json": tokCfg };
  return { manifest, published, built: { "token_embeddings_fp16.bin": emb, "weights_fp16.bin": weights } };
}
const A = makeModel(1), B = makeModel(2); // B: the same sizes with other contents, as a model update is
assert.deepEqual(A.manifest.files.map((f) => f.size), B.manifest.files.map((f) => f.size));
assert.notEqual(A.manifest.files[0].sha256, B.manifest.files[0].sha256);

// ---- the hub: serves `published`, honouring ranges, unless `misbehave` answers first ---------------------------
let published = A.published, misbehave = null, requests = [];
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname.slice(1)), range = req.headers.range ?? null;
  requests.push({ path, range });
  const body = published[path];
  if (!body) { res.writeHead(404); res.end(); return; }
  if (misbehave?.(req, res, body, path)) return;
  const m = /bytes=(\d+)-(\d*)/.exec(range ?? "");
  if (m) { const a = Number(m[1]), b = m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1; res.writeHead(206, { "content-length": b - a + 1, "content-range": `bytes ${a}-${b}/${body.length}` }); res.end(body.subarray(a, b + 1)); }
  else { res.writeHead(200, { "content-length": body.length }); res.end(body); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const sources = [{ id: "local", name: "本地测试源", base: `http://127.0.0.1:${server.address().port}/` }];
const reset = (model = A, bad = null) => { published = model.published; misbehave = bad; requests = []; };

let n = 0;
const newDir = () => join(scratch, `data-${++n}`, "model");
const store = (model, dir, extra = {}) => new ModelStore({ dir, manifest: model.manifest, sources, searchOnly: true, ...extra });
const download = async (s, log = []) => { await s.download({ fetch }, (p) => log.push(p)); return log; };
const put = (file, bytes) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, bytes); };
// The data folder holds exactly the model's four files, each with the manifest's hash, and the record.
function assertComplete(dir, model) {
  assert.deepEqual(readdirSync(dir).sort(), ["state.json", "token_embeddings_fp16.bin", "tokenizer.json", "tokenizer_config.json", "weights_fp16.bin"]);
  for (const f of model.manifest.files) assert.equal(sha(readFileSync(join(dir, f.path.split("/").pop()))), f.sha256, f.path);
}

try {
  // ---- download, assembly, hashes ------------------------------------------------------------------------------
  {
    reset();
    const dir = newDir(), s = store(A, dir);
    const before = await s.status();
    assert.deepEqual({ ready: before.ready, update: before.update }, { ready: false, update: false });
    assert.equal(before.bytes, 8192 + A.published["tokenizer/tokenizer.json"].length + A.published["tokenizer/tokenizer_config.json"].length);
    const log = await download(s);
    assertComplete(dir, A);
    assert.deepEqual(readFileSync(join(dir, "weights_fp16.bin")), A.built["weights_fp16.bin"]);
    assert.deepEqual(readFileSync(join(dir, "token_embeddings_fp16.bin")), A.built["token_embeddings_fp16.bin"]);
    assert.deepEqual((await s.status()), { ready: true, missing: [], bytes: 0, update: false });
    assert.deepEqual([...new Set(requests.map((r) => r.path))].sort(), ["model.safetensors", "tokenizer/tokenizer.json", "tokenizer/tokenizer_config.json"]);
    assert.ok(log.some((p) => /^下载模型 /.test(p.text)) && log.some((p) => /^校验 model\.safetensors/.test(p.text)));
    assert.ok(log.some((p) => /^在本机转换模型 weights_fp16\.bin.*约 [\d.]+ GB 磁盘空间/.test(p.text)), "the assembly step is announced with the disk space it needs");
    assert.ok(log.every((p) => p.progress == null || (p.progress >= 0 && p.progress <= 1)));
    assert.equal(s.file("weights_fp16.bin"), join(dir, "weights_fp16.bin")); assert.equal(s.file("model.safetensors"), null);
    ok("a fresh download fetches the checkpoint and the tokenizer, makes the two files (copy, transpose, widen, literal), checks every hash and deletes the checkpoint");

    // A second call has nothing to do; a file changed behind the app's back is noticed and made good.
    reset(); await download(s); assert.equal(requests.length, 0);
    writeFileSync(join(dir, "tokenizer_config.json"), "{}");
    assert.equal((await s.status()).bytes, A.manifest.files[3].size);
    await download(s); assertComplete(dir, A);
    assert.deepEqual(requests.map((r) => r.path), ["tokenizer/tokenizer_config.json"]);
    ok("a complete model asks the network for nothing; a damaged file alone is fetched again");
  }

  // ---- a model update: the old files in the data folder are replaced -----------------------------------------------
  {
    reset(A);
    const dir = newDir();
    await download(store(A, dir));
    const s = store(B, dir);
    const st = await s.status();
    assert.deepEqual({ ready: st.ready, update: st.update, bytes: st.bytes }, { ready: false, update: true, bytes: 8192 }); // the tokenizer did not change
    reset(B); await download(s);
    assertComplete(dir, B);
    assert.deepEqual(requests.map((r) => r.path), ["model.safetensors"]);
    ok("after a model change the old files are reported as an update, only the checkpoint is fetched, and the two files are made anew");
  }

  // ---- a body cut off halfway is resumed -------------------------------------------------------------------------
  {
    let cut = 0;
    reset(A, (req, res, body, path) => {
      if (path !== "model.safetensors" || cut++) return false;
      res.writeHead(200, { "content-length": body.length }); res.write(body.subarray(0, 3000), () => setTimeout(() => res.destroy(), 100)); // once the bytes have arrived
      return true;
    });
    const dir = newDir(), log = await download(store(A, dir));
    assertComplete(dir, A);
    assert.deepEqual(requests.filter((r) => r.path === "model.safetensors").map((r) => r.range), [null, "bytes=3000-"]);
    assert.ok(log.some((p) => /续传/.test(p.text)));
    ok("a download cut off after 3000 bytes continues from byte 3000");
  }

  // ---- an error page sent with 200 does not cost what is already here ---------------------------------------------
  {
    let n = 0;
    reset(A, (req, res, body, path) => {
      if (path !== "model.safetensors") return false;
      n++;
      if (n === 1) { res.writeHead(200, { "content-length": body.length }); res.write(body.subarray(0, 3000), () => setTimeout(() => res.destroy(), 100)); return true; }
      if (n === 2) { res.writeHead(200, { "content-length": 9 }); res.end("try later"); return true; } // the range ignored, and not the file
      return false;
    });
    const dir = newDir();
    await download(store(A, dir));
    assertComplete(dir, A);
    assert.deepEqual(requests.filter((r) => r.path === "model.safetensors").map((r) => r.range), [null, "bytes=3000-", "bytes=3000-"], "the 3000 bytes were kept");
    ok("a 200 that is not the whole file leaves the part alone, and the next attempt goes on from it");
  }
  // ...and so is one that was stopped by the user, on the next call.
  {
    reset(A, (req, res, body, path) => {
      if (path !== "model.safetensors" || req.headers.range) return false;
      res.writeHead(200, { "content-length": body.length }); res.write(body.subarray(0, 2000)); // and then nothing more
      return true;
    });
    const dir = newDir(), s = store(A, dir);
    await assert.rejects(s.download({ fetch }, (p) => { if (/^下载模型/.test(p.text)) s.cancel(); }), { code: "cancelled" });
    assert.equal((await s.status()).bytes, 8192 - 2000 + A.manifest.files[2].size + A.manifest.files[3].size);
    await download(s); assertComplete(dir, A);
    assert.equal(requests.filter((r) => r.path === "model.safetensors").at(-1).range, "bytes=2000-");
    ok("a paused download keeps its part, the status counts what is left, and the next call resumes it");
  }

  // ---- a body longer than the file ------------------------------------------------------------------------------
  {
    reset(A, (req, res, body, path) => {
      if (path !== "model.safetensors") return false;
      res.writeHead(200); res.write(body); res.end(Buffer.alloc(1 << 20, 7)); // a megabyte too much, on every attempt
      return true;
    });
    const dir = newDir();
    await assert.rejects(download(store(A, dir)), /下载 model\.safetensors 失败：.*文件比预期的长/);
    assert.equal(requests.filter((r) => r.path === "model.safetensors").length, 8);
    assert.deepEqual(readdirSync(dir).filter((f) => f !== "state.json"), [], "nothing of the over-long body is kept");
    ok("a body longer than the file is not written past the file's size, nothing of it is kept, and the download gives up after 8 attempts");
  }

  // ---- a 200 or 206 with too little in it ----------------------------------------------------------------------
  {
    reset(A, (req, res, body, path) => { if (path !== "model.safetensors") return false; res.writeHead(req.headers.range ? 206 : 200, { "content-length": 0 }); res.end(); return true; });
    const dir = newDir();
    await assert.rejects(download(store(A, dir)), /下载 model\.safetensors 失败：.*长度不对/);
    assert.equal(requests.filter((r) => r.path === "model.safetensors").length, 8);
    // The same with no length announced: the body simply ends.
    reset(A, (req, res, body, path) => { if (path !== "model.safetensors") return false; res.writeHead(200); res.end(); return true; });
    await assert.rejects(download(store(A, newDir())), /下载 model\.safetensors 失败：.*连接中断/);
    assert.equal(requests.filter((r) => r.path === "model.safetensors").length, 8);
    // The first half over and over, whatever range was asked for: no attempt gets further than the one before.
    reset(A, (req, res, body, path) => { if (path !== "model.safetensors") return false; res.writeHead(200, { "content-length": 4096 }); res.end(body.subarray(0, 4096)); return true; });
    await assert.rejects(download(store(A, newDir())), /下载 model\.safetensors 失败/);
    assert.ok(requests.length <= 9, `${requests.length} requests`);
    ok("an empty 200 and a short body that never gets further each count as failures, and the download stops after 8 of them");
  }

  // ---- unfinished downloads of another model --------------------------------------------------------------------
  {
    reset(A);
    const dir = newDir(), src = A.manifest.assemble.source;
    put(join(dir, `model.safetensors.${B.manifest.assemble.source.sha256.slice(0, 12)}.part`), B.published["model.safetensors"].subarray(0, 5000));
    put(join(dir, "model.safetensors.part"), Buffer.alloc(5000, 1)); // as versions before this one named it
    put(join(dir, "weights_fp16.bin.part"), Buffer.alloc(100, 1));
    put(join(dir, "weights_fp16.bin.build"), Buffer.alloc(100, 1));
    put(join(dir, "tokenizer.json.import"), Buffer.alloc(100, 1));
    await download(store(A, dir));
    assertComplete(dir, A);
    assert.equal(requests.find((r) => r.path === "model.safetensors").range, null);
    // The same model's own part is resumed, and a part that turns out wrong is thrown away, not kept forever.
    reset(A);
    const dir2 = newDir();
    put(join(dir2, `model.safetensors.${src.sha256.slice(0, 12)}.part`), A.published["model.safetensors"].subarray(0, 5000));
    await download(store(A, dir2)); assertComplete(dir2, A);
    assert.equal(requests.find((r) => r.path === "model.safetensors").range, "bytes=5000-");
    reset(A);
    const dir3 = newDir();
    put(join(dir3, `model.safetensors.${src.sha256.slice(0, 12)}.part`), Buffer.alloc(5000, 1));
    await assert.rejects(download(store(A, dir3)), /校验不通过/);
    assert.equal(existsSync(join(dir3, `model.safetensors.${src.sha256.slice(0, 12)}.part`)), false);
    await download(store(A, dir3)); assertComplete(dir3, A);
    ok("parts of another model (named by its hash, or unnamed as before) and half-made files are removed, not resumed; the model's own part is");
  }

  // ---- a copy in a folder, stored the way a browser stores it: numbered files, told apart by hash ----------------
  {
    reset(A);
    const folder = join(scratch, "picked", "File System", "017", "t", "00");
    const files = [...A.manifest.files.map((f) => [f, A.built[f.path] ?? A.published[f.path]])];
    let i = 0;
    // Before each real file, two others of the same size: the previous model's, and something unrelated.
    for (const [f, bytes] of files) {
      put(join(folder, `0000000${++i}`), B.built[f.path] ?? randomBytes(f.size));
      put(join(folder, "..", "01", `0000000${++i}`), randomBytes(f.size));
      put(join(folder, `000000${10 + ++i}`), bytes);
    }
    const dir = newDir(), s = store(A, dir);
    const copies = await s.find([join(scratch, "picked")]);
    assert.equal(copies.length, 1);
    assert.equal(copies[0].files["weights_fp16.bin"].length, 3);
    await s.importFrom(copies[0], () => {});
    assertComplete(dir, A);
    assert.equal(requests.length, 0);
    ok("among files of the same size, the one with the manifest's hash is found for every file, without any download");
  }

  // ---- the extension in a browser still holds the previous model ---------------------------------------------------
  {
    reset(A);
    const chrome = process.platform === "darwin" ? "Library/Application Support/Google/Chrome" : process.platform === "win32" ? "AppData/Local/Google/Chrome/User Data" : ".config/google-chrome";
    const opfs = join(process.env.HOME, chrome, "Default", "File System", "003", "t", "00");
    put(join(process.env.HOME, chrome, "Local State"), JSON.stringify({ profile: { info_cache: { Default: { name: "工作" } } } }));
    put(join(opfs, "00000001"), B.built["token_embeddings_fp16.bin"]); put(join(opfs, "00000002"), B.built["weights_fp16.bin"]);
    put(join(opfs, "00000003"), A.published["tokenizer/tokenizer.json"]); put(join(opfs, "00000004"), A.published["tokenizer/tokenizer_config.json"]);
    put(join(opfs, "00000005"), randomBytes(A.manifest.files[3].size)); // the same size as the tokenizer's config
    const dir = newDir(), s = store(A, dir, { searchOnly: false });
    const copies = await s.find();
    assert.deepEqual(copies.map((c) => c.label), ["Chrome「工作」里的人乎扩展"]);
    await assert.rejects(s.importFrom(copies[0], () => {}), (e) => {
      assert.match(e.message, /^Chrome「工作」里的人乎扩展存的还是上一个版本的模型/); assert.match(e.message, /扩展.*更新/); assert.match(e.message, /在这里下载/);
      return true;
    });
    assert.deepEqual(readdirSync(dir).sort(), ["state.json", "tokenizer.json", "tokenizer_config.json"]);
    const st = await s.status();
    assert.deepEqual({ ready: st.ready, update: st.update, bytes: st.bytes }, { ready: false, update: false, bytes: 8192 });
    assert.equal(requests.length, 0);
    await download(s); assertComplete(dir, A);
    assert.deepEqual(requests.map((r) => r.path), ["model.safetensors"]);
    ok("a browser copy of the previous model (same sizes, other hashes) is named as such, its tokenizer is kept, and only the checkpoint is left to download");
    rmSync(join(process.env.HOME, chrome), { recursive: true });
  }

  // ---- a checkpoint already on this computer ----------------------------------------------------------------------
  {
    reset(A);
    const snap = join(process.env.HF_HUB_CACHE, "models--some-org--some-model", "snapshots", "abc123");
    for (const [path, bytes] of Object.entries(A.published)) put(join(snap, path), bytes);
    put(join(process.env.HF_HUB_CACHE, "models--some-org--some-model", "snapshots", "old000", "model.safetensors"), B.published["model.safetensors"]); // an older revision
    const dir = newDir(), s = store(A, dir, { searchOnly: false });
    const copies = await s.find();
    assert.deepEqual(copies.map((c) => c.label), ["Hugging Face 缓存", "Hugging Face 缓存"]);
    const log = [], failed = [];
    let from = null;
    for (const c of copies) { try { await s.importFrom(c, (p) => log.push(p)); from = c; break; } catch (e) { failed.push(e.message); } } // as main.js does
    assert.ok(from, failed.join(";"));
    assertComplete(dir, A);
    assert.equal(requests.length, 0);
    assert.ok(log.some((p) => /^在本机转换模型/.test(p.text)));
    ok("a model.safetensors in the Hugging Face cache is checked, the two files are made from it, and the network is not used");

    // A picked folder with just the checkpoint: the two files are made, and the tokenizer is what is left to fetch.
    const picked = join(scratch, "ckpt-only"); put(join(picked, "sub", "model.safetensors"), A.published["model.safetensors"]);
    const dir2 = newDir(), s2 = store(A, dir2);
    const [copy] = await s2.find([picked]);
    await assert.rejects(s2.importFrom(copy, () => {}), /所选的文件夹里没有 tokenizer\.json、tokenizer_config\.json/);
    assert.equal((await s2.status()).bytes, A.manifest.files[2].size + A.manifest.files[3].size);
    assert.deepEqual(readdirSync(dir2).sort(), ["state.json", "token_embeddings_fp16.bin", "weights_fp16.bin"]);
    await download(s2); assertComplete(dir2, A);
    assert.deepEqual(requests.map((r) => r.path).sort(), ["tokenizer/tokenizer.json", "tokenizer/tokenizer_config.json"]);
    // A folder with nothing but a small file of a matching size is not a copy.
    const stray = join(scratch, "stray"); put(join(stray, "x"), randomBytes(A.manifest.files[3].size));
    assert.deepEqual(await s2.find([stray]), []);
    ok("a picked folder holding only the checkpoint supplies the two big files; the tokenizer is then all that is downloaded");
  }
} finally {
  server.closeAllConnections(); server.close();
  rmSync(scratch, { recursive: true, force: true });
}
console.log(`${passed} model tests passed`);
