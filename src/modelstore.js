// Model files in the browser's private storage (OPFS). Runs in the worker.
// The package carries the graph and model_manifest.json; the manifest lists the files to keep here, each
// with its size and SHA-256. Missing or outdated files are downloaded from Hugging Face or ModelScope
// (whichever answers faster, switching and resuming if one stalls) and verified before use.
//
// Updating the model in a later version: publish the new files, replace model_manifest.json (and the graph).
// Files are tracked by hash, so an installed copy downloads only the files whose hash changed, keeps the
// rest, and drops what the new manifest no longer lists. A file is replaced only after its download verifies.
//
// A manifest with `assemble` names a training checkpoint in the model's own repository instead of ready-made files:
// the checkpoint is downloaded and verified the same way, the files listed under `assemble.outputs` are made from
// it here (assemble.js) and verified against their own hashes, and the checkpoint is then deleted.
import { Sha256 } from "./sha256.js";
import { runStep, stepInput } from "./assemble.js";

const DIR = "model-laya3-v1";
const STATE = "state.json";
const PROBE_BYTES = 256 * 1024, PROBE_MS = 8000, CONNECT_MS = 20000, STALL_MS = 20000, MAX_FAILS = 8;
const RUNTIME = { emb: "token_embeddings_fp16.bin", weights: "weights_fp16.bin", tok: "tokenizer.json", tokCfg: "tokenizer_config.json" };

const dir = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create: true });
async function readJson(d, name) { try { return JSON.parse(await (await (await d.getFileHandle(name)).getFile()).text()); } catch { return null; } }
async function writeJson(d, name, obj) {
  const h = await (await d.getFileHandle(name, { create: true })).createSyncAccessHandle();
  try { const b = new TextEncoder().encode(JSON.stringify(obj)); h.truncate(0); h.write(b, { at: 0 }); h.flush(); } finally { h.close(); }
}
async function remove(d, name) { try { await d.removeEntry(name); } catch { /* not there */ } }

// Which stored file holds each manifest file: its last path segment.
const local = (file) => file.path.split("/").pop();
// An unfinished download, named after the file's hash so that it is never resumed into another version of the file.
const partName = (file) => `${local(file)}.${file.sha256.slice(0, 12)}.part`;

// Hash of each stored file, by name. Versions up to 0.8.0 converted a float32 download in the browser and
// recorded only the weights hash; what they stored is byte-identical to the published FP16 files.
function storedHashes(st, manifest) {
  if (st?.files) return st.files;
  if (st?.prepared && st.prepared === manifest.weights?.sha256) return Object.fromEntries(manifest.files.map((f) => [local(f), f.sha256]));
  return {};
}
async function sizeOf(d, name) { try { return (await (await d.getFileHandle(name)).getFile()).size; } catch { return -1; } }
// The manifest files that still have to be downloaded.
async function missing(d, manifest) {
  const have = storedHashes(await readJson(d, STATE), manifest), out = [];
  for (const f of manifest.files) if (have[local(f)] !== f.sha256 || (await sizeOf(d, local(f))) !== f.size) out.push(f);
  return out;
}

// What has to be fetched for the files in `need`: the files themselves, or in place of those that are made from the
// checkpoint, the checkpoint (unless a verified copy is already stored).
async function toFetch(d, manifest, need, st) {
  const made = manifest.assemble ? need.filter((f) => manifest.assemble.outputs[f.path]) : [];
  if (!made.length) return { fetch: need, made, source: null };
  const source = manifest.assemble.source;
  const have = st?.source === source.sha256 && (await sizeOf(d, local(source))) === source.size;
  return { fetch: [...(have ? [] : [source]), ...need.filter((f) => !made.includes(f))], made, source };
}

// What the stored copy needs for this manifest. Cheap; also callable from the side panel page.
//   ready: every file is in place.  bytes: how much is left to download.  update: an older model is stored.
export async function modelStatus(manifest) {
  try {
    const d = await dir(), st = await readJson(d, STATE), need = await missing(d, manifest);
    const { fetch } = await toFetch(d, manifest, need, st);
    const partial = (await Promise.all(fetch.map(f => sizeOf(d, partName(f))))).some(n => n > 0);
    const upgrade = !!(st?.done || st?.prepared) && need.some(f => {
      const prior = st.files?.[local(f)] ?? (f.sha256 === manifest.weights?.sha256 ? st.prepared : null);
      return prior && prior !== f.sha256;
    });
    return { ready: need.length === 0, upgrade, bytes: fetch.reduce((a, f) => a + f.size, 0), partial, update: need.length > 0 && !!(st?.done || st?.had || st?.prepared) };
  } catch { return { ready: false, bytes: manifest.files.reduce((a, f) => a + f.size, 0), update: false }; }
}
export async function isPrepared(manifest) { return (await modelStatus(manifest)).ready; }

export async function removeAll() { try { await (await navigator.storage.getDirectory()).removeEntry(DIR, { recursive: true }); } catch { /* nothing stored */ } }

async function fetchRange(url, from, to, signal) {
  const headers = from || to != null ? { Range: `bytes=${from}-${to ?? ""}` } : {};
  return fetch(url, { headers, signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", redirect: "follow" });
}

// Time each source on the first 256 KB of the big file; fastest first, unreachable ones last.
async function rankSources(sources, path, log) {
  const timed = await Promise.all(sources.map(async (s) => {
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), PROBE_MS), t0 = performance.now();
    try {
      const res = await fetchRange(s.base + path, 0, PROBE_BYTES - 1, ac.signal);
      if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader(); let n = 0;
      while (n < PROBE_BYTES) { const { done, value } = await reader.read(); if (done) break; n += value.length; }
      ac.abort();
      if (n < PROBE_BYTES) throw new Error("响应不完整");
      return { s, ms: performance.now() - t0 };
    } catch (e) { return { s, ms: Infinity, err: e?.name === "AbortError" ? "超时" : String(e?.message ?? e) }; } finally { clearTimeout(timer); }
  }));
  log(timed.map((t) => `${t.s.name}:${Number.isFinite(t.ms) ? `${Math.round(t.ms)} 毫秒` : `连不上(${t.err})`}`).join(";"));
  return timed.sort((a, b) => a.ms - b.ms).map((t) => t.s);
}

// SHA-256 of the first `size` bytes behind an open handle.
function hashOf(h, size) {
  const sha = new Sha256(), buf = new Uint8Array(4 << 20);
  for (let o = 0; o < size; o += buf.length) {
    const n = h.read(buf, { at: o });
    if (n <= 0) break;
    sha.update(n === buf.length ? buf : buf.subarray(0, n));
  }
  return sha.hex();
}

// Download one file into `<name>.part`, resuming from whatever is already there, then verify its hash.
async function download(d, file, order, onProgress, isCancelled) {
  const name = local(file), part = partName(file);
  const fh = await d.getFileHandle(part, { create: true });
  const h = await fh.createSyncAccessHandle();
  try {
    let off = h.getSize();
    if (off > file.size) { h.truncate(0); off = 0; }
    let fails = 0, si = 0, lastErr = "";
    while (off < file.size) {
      if (isCancelled()) throw Object.assign(new Error("已取消下载"), { cancelled: true });
      if (fails >= MAX_FAILS) throw new Error(`下载 ${file.path} 失败:${lastErr}`);
      const src = order[si % order.length];
      const ac = new AbortController();
      let timer = setTimeout(() => ac.abort(), CONNECT_MS);
      // A source that cannot serve part of a file (the package itself) is read from the start.
      if (src.range === false && off > 0) { h.truncate(0); off = 0; }
      const before = off, t0 = performance.now();
      try {
        const res = await fetchRange(src.base + file.path, off, null, ac.signal);
        if (res.status === 200 && off > 0) { h.truncate(0); off = 0; } // the server ignored the range: start over
        else if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
        const reader = res.body.getReader();
        for (;;) {
          clearTimeout(timer); timer = setTimeout(() => ac.abort(), STALL_MS);
          const { done, value } = await reader.read();
          if (done) break;
          if (off + value.length > file.size) throw new Error("文件比预期的长");
          h.write(value, { at: off }); off += value.length;
          onProgress({ file, done: off, source: src, speed: (off - before) / Math.max(0.2, (performance.now() - t0) / 1000) });
          if (isCancelled()) { ac.abort(); break; }
        }
        h.flush();
        if (off < file.size && !isCancelled()) throw new Error("连接中断");
      } catch (e) {
        if (isCancelled()) continue;
        lastErr = `${src.name}:${e?.name === "AbortError" ? "超时没有数据" : String(e?.message ?? e)}`;
        h.flush();
        // Progress made on this source resets the failure count; either way the next attempt uses the other source.
        fails = off > before ? 0 : fails + 1; si++;
        onProgress({ file, done: off, source: order[si % order.length], speed: 0, note: `${lastErr},换用 ${order[si % order.length].name} 续传` });
      } finally { clearTimeout(timer); }
    }
    onProgress({ file, done: off, verifying: true });
    if (hashOf(h, file.size) !== file.sha256) { h.truncate(0); throw new Error(`${file.path} 下载后校验不通过,已丢弃`); }
  } finally { h.close(); }
  // Verified: give it its final name.
  await remove(d, name);
  await fh.move(name);
}

// Make one file from the stored checkpoint, step by step, and verify it before it takes its name.
async function assemble(d, source, file, steps, onProgress) {
  const tmp = `${local(file)}.build`;
  const src = await (await d.getFileHandle(local(source))).createSyncAccessHandle();
  let out = null;
  try {
    const fh = await d.getFileHandle(tmp, { create: true });
    out = await fh.createSyncAccessHandle(); out.truncate(0);
    const sha = new Sha256();
    let at = 0;
    const read = (offset, bytes) => { const buf = new Uint8Array(bytes); if (src.read(buf, { at: offset }) !== bytes) throw new Error(`读取 ${source.path} 失败`); return buf; };
    const full = () => new Error("保存模型的空间不够了:转换时需要约 1.3 GB 的可用磁盘空间。腾出空间后再点一次,已下载的部分不用重下。");
    const write = (bytes) => {
      sha.update(bytes);
      let n; try { n = out.write(bytes, { at }); } catch (e) { throw e?.name === "QuotaExceededError" ? full() : e; }
      if (n !== bytes.length) throw full();
      at += bytes.length;
    };
    for (const step of steps) {
      const input = stepInput(step);
      // A copy can be the 390 MB embedding table: it goes through in pieces.
      if (step[0] === "copy") for (let o = 0; o < input[1]; o += 4 << 20) { write(read(input[0] + o, Math.min(4 << 20, input[1] - o))); onProgress(at); }
      else write(runStep(step, input ? read(input[0], input[1]) : null));
      onProgress(at);
    }
    out.flush();
    if (at !== file.size || sha.hex() !== file.sha256) throw new Error(`${file.path} 转换后校验不通过`);
    out.close(); out = null;
    await remove(d, local(file));
    await fh.move(local(file));
  } catch (e) {
    out?.close(); out = null;
    await remove(d, tmp); // what was written so far is of no use
    throw e;
  } finally { src.close(); out?.close(); }
}

// Remove what this manifest does not use: files of an older model, and downloads an older version left unfinished.
async function tidy(d, manifest) {
  const keep = new Set([STATE, ...[...manifest.files, ...(manifest.assemble ? [manifest.assemble.source] : [])].flatMap((f) => [local(f), partName(f)])]);
  for await (const name of d.keys()) if (!keep.has(name)) await remove(d, name);
}

async function readAll(d, name) {
  const h = await (await d.getFileHandle(name)).createSyncAccessHandle();
  try {
    const size = h.getSize(), out = new Uint8Array(size);
    for (let o = 0; o < size;) { const n = h.read(out.subarray(o, Math.min(size, o + (64 << 20))), { at: o }); if (!n) throw new Error(`读取 ${name} 失败`); o += n; }
    return out;
  } finally { h.close(); }
}

// Makes sure the files exist (downloading what is missing, if allowed) and returns their contents.
export async function loadModel(manifest, { allowDownload, prefer, sources, status, isCancelled = () => false }) {
  const d = await dir();
  const need = await missing(d, manifest), before = await readJson(d, STATE);
  // Rewrite a record left by 0.8.0 or earlier, so a later model update can tell which files it may keep.
  if (!need.length && !before?.files) await writeJson(d, STATE, { files: storedHashes(before, manifest), done: true, at: Date.now() });
  if (!need.length && manifest.assemble) {
    // Everything is in place. A checkpoint still here was left when the last run was cut off right at its end.
    const source = manifest.assemble.source;
    if ((await sizeOf(d, local(source))) >= 0) await remove(d, local(source));
    await remove(d, partName(source));
    if (before?.files && !before.done) await writeJson(d, STATE, { files: before.files, done: true, at: Date.now() });
  }
  if (need.length) {
    // A checkpoint that is stored but not on record (the run was cut off between the two) is checked here, not downloaded again.
    const src = manifest.assemble?.source;
    let known = before;
    if (src && before?.source !== src.sha256 && (await sizeOf(d, local(src))) === src.size) {
      status({ stage: "verify", text: `校验 ${src.path}…` });
      const h = await (await d.getFileHandle(local(src))).createSyncAccessHandle();
      let ok; try { ok = hashOf(h, src.size) === src.sha256; } finally { h.close(); }
      if (ok) { known = { ...before, source: src.sha256 }; await writeJson(d, STATE, { ...known, files: storedHashes(before, manifest), done: undefined, had: !!(before?.done || before?.had || before?.prepared), at: Date.now() }); }
      else await remove(d, local(src));
    }
    const plan = await toFetch(d, manifest, need, known);
    // With the checkpoint stored, what is left is work on this machine: no download, nothing to allow.
    if (plan.fetch.length && !allowDownload) throw Object.assign(new Error("检测模型还没有下载"), { code: "need-model" });
    await tidy(d, manifest); // free the space first
    try { await navigator.storage.persist?.(); } catch { /* best effort */ }
    const all = sources ?? manifest.sources;
    if (plan.fetch.length && !all?.length) throw new Error("这个安装包没有写明检测模型的下载地址");
    let order = all ?? [];
    const chosen = order.find((s) => s.id === prefer);
    if (chosen) order = [chosen, ...all.filter((s) => s !== chosen)];
    else if (plan.fetch.length) {
      status({ stage: "probe", text: "测试下载源…" });
      let note = ""; order = await rankSources(all, plan.fetch[0].path, (t) => { note = t; });
      status({ stage: "probe", text: "开始下载…", note: `下载源测速:${note}` });
    }
    // Start the record over in the current format, keeping only what this manifest still uses.
    const kept = storedHashes(before, manifest);
    const had = !!(before?.done || before?.had || before?.prepared); // a complete model was stored before: this is an update
    const files = Object.fromEntries(manifest.files.filter((f) => !need.includes(f)).map((f) => [local(f), kept[local(f)]]));
    // Keep completed files in the denominator when resuming this model.
    // A model upgrade, in contrast, counts just the files that changed.
    const remaining = plan.fetch.reduce((a, f) => a + f.size, 0);
    const totalBytes = had ? remaining : (await toFetch(d, manifest, manifest.files, null)).fetch.reduce((a, f) => a + f.size, 0);
    const source = plan.source && { source: plan.source.sha256 }; // recorded once the checkpoint is stored and verified
    let base = totalBytes - remaining, haveSource = plan.source && !plan.fetch.includes(plan.source);
    for (const file of plan.fetch) {
      await download(d, file, order, (p) => {
        const mb = (x) => (x / 1e6).toFixed(0);
        status({ stage: "download", progress: (base + p.done) / totalBytes,
          text: p.verifying ? `校验 ${file.path}…` : `下载模型 ${mb(base + p.done)} / ${mb(totalBytes)} MB · ${p.source.name}` + (p.speed ? ` · ${(p.speed / 1e6).toFixed(1)} MB/s` : ""), note: p.note });
      }, isCancelled);
      if (file === plan.source) haveSource = true; else files[local(file)] = file.sha256;
      await writeJson(d, STATE, { files, had, ...(haveSource ? source : {}), at: Date.now() });
      base += file.size;
    }
    // The checkpoint is here and verified: an older copy of what is about to be made only takes up room.
    for (const file of plan.made) await remove(d, local(file));
    for (const file of plan.made) {
      status({ stage: "convert", progress: 0, text: `转换模型 ${file.path}…` });
      await assemble(d, plan.source, file, manifest.assemble.outputs[file.path], (done) => status({ stage: "convert", progress: done / file.size, text: `转换模型 ${file.path}…` }));
      files[local(file)] = file.sha256;
      await writeJson(d, STATE, { files, had, ...source, at: Date.now() });
    }
    if (plan.source) await remove(d, local(plan.source)); // the checkpoint has done its work
    await writeJson(d, STATE, { files, done: true, at: Date.now() });
  }
  status({ stage: "embeddings", text: "读取词表向量…" });
  const emb = await readAll(d, RUNTIME.emb);
  status({ stage: "model", text: "读取模型权重…" });
  const weights = await readAll(d, RUNTIME.weights);
  const text = async (name) => new TextDecoder().decode(await readAll(d, name));
  return { emb, weights, tokenizerJson: JSON.parse(await text(RUNTIME.tok)), tokenizerConfig: JSON.parse(await text(RUNTIME.tokCfg)) };
}

// The same files kept outside the browser, as plain files the page can fetch (the desktop app checks them
// against the manifest before it serves them). `base` is the URL of their folder.
export async function loadModelFrom(base, manifest, { status }) {
  const get = async (name, what) => {
    const file = manifest.files.find((f) => local(f) === name);
    status(what);
    const res = await fetch(new URL(name, base));
    if (!res.ok) throw Object.assign(new Error(`检测模型还没有准备好(${name}:HTTP ${res.status})`), { code: "need-model" });
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (file && bytes.byteLength !== file.size) throw Object.assign(new Error(`模型文件 ${name} 大小不对`), { code: "need-model" });
    return bytes;
  };
  const emb = await get(RUNTIME.emb, { stage: "embeddings", text: "读取词表向量…" });
  const weights = await get(RUNTIME.weights, { stage: "model", text: "读取模型权重…" });
  const text = async (name) => JSON.parse(new TextDecoder().decode(await get(name, { stage: "tokenizer", text: "加载分词器…" })));
  return { emb, weights, tokenizerJson: await text(RUNTIME.tok), tokenizerConfig: await text(RUNTIME.tokCfg) };
}
