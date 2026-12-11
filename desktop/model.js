// The detection model on this computer. The desktop app keeps it as plain files in its own data folder, each
// checked against the SHA-256 in model_manifest.json, and serves them to the widget page.
//
// Nothing is downloaded while a copy already exists on this computer: the 人乎 browser extension keeps the
// same files in the browser profile it was installed in (Chrome, Edge, Brave, …), and the Hugging Face and
// ModelScope tools keep them in their caches. A copy found there is cloned (copy-on-write on APFS, so it
// takes no extra space), checked, and used. Only what no copy provides is downloaded, with the same
// sources, resuming and checks as the extension.
//
// As in the extension (src/modelstore.js), a manifest with `assemble` means the two big files are not published:
// the training checkpoint (model.safetensors) is downloaded, or taken from a copy on this computer, the files
// are made from it here with the extension's own step code, verified, and the checkpoint is deleted.
const fs = require("node:fs");
const fsp = fs.promises;
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");
const { pathToFileURL } = require("node:url");

const STATE = "state.json";
const PROBE_BYTES = 256 * 1024, PROBE_MS = 8000, STALL_MS = 20000, MAX_FAILS = 8;
const name = (file) => path.posix.basename(file.path);
// An unfinished download, named after the file's hash so that it is never resumed into another version of the file.
const partName = (file) => `${name(file)}.${file.sha256.slice(0, 12)}.part`;
const sum = (files) => files.reduce((a, f) => a + f.size, 0);
const cancelled = () => Object.assign(new Error("已暂停"), { code: "cancelled" });

// The steps that make the files from the checkpoint are the extension's (src/assemble.js, an ES module).
// build.mjs writes it into app/ as CommonJS, which loads from inside the packaged app like any other file of it;
// a checkout that was never built has the original.
let stepCode = null;
const loadSteps = () => stepCode ??= (async () => {
  try { return require("./app/assemble.cjs"); } catch { return import(pathToFileURL(path.join(__dirname, "../src/assemble.js")).href); }
})();

async function sha256(file, onBytes) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 4 << 20 })) { hash.update(chunk); onBytes?.(chunk.length); }
  return hash.digest("hex");
}
const statOf = async (p) => { try { return await fsp.stat(p); } catch { return null; } };
const readJson = async (p) => { try { return JSON.parse(await fsp.readFile(p, "utf8")); } catch { return null; } };

// ---- where copies may already be ----------------------------------------------------
function browserRoots() {
  const home = os.homedir();
  const list = process.platform === "darwin"
    ? [["Chrome", "Google/Chrome"], ["Chrome Beta", "Google/Chrome Beta"], ["Chrome Canary", "Google/Chrome Canary"], ["Chrome for Testing", "Google/Chrome for Testing"],
      ["Chromium", "Chromium"], ["Edge", "Microsoft Edge"], ["Brave", "BraveSoftware/Brave-Browser"], ["Arc", "Arc/User Data"], ["Vivaldi", "Vivaldi"]].map(([n, p]) => [n, path.join(home, "Library/Application Support", p)])
    : process.platform === "win32"
    ? [["Chrome", "Google/Chrome/User Data"], ["Edge", "Microsoft/Edge/User Data"], ["Brave", "BraveSoftware/Brave-Browser/User Data"], ["Chromium", "Chromium/User Data"], ["Vivaldi", "Vivaldi/User Data"]]
      .map(([n, p]) => [n, path.join(process.env.LOCALAPPDATA ?? path.join(home, "AppData/Local"), p)])
    : [["Chrome", ".config/google-chrome"], ["Chromium", ".config/chromium"], ["Edge", ".config/microsoft-edge"], ["Brave", ".config/BraveSoftware/Brave-Browser"]].map(([n, p]) => [n, path.join(home, p)]);
  return list;
}
const firefoxProfiles = () => {
  const home = os.homedir();
  return process.platform === "darwin" ? path.join(home, "Library/Application Support/Firefox/Profiles")
    : process.platform === "win32" ? path.join(process.env.APPDATA ?? path.join(home, "AppData/Roaming"), "Mozilla/Firefox/Profiles") : path.join(home, ".mozilla/firefox");
};

// Files under `root`, at most `depth` folders down, whose size is one of `sizes`. Links are not followed.
async function filesBySize(root, sizes, depth) {
  const out = [];
  async function walk(dir, d) {
    let entries; try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (d > 0) await walk(p, d - 1); }
      else if (e.isFile()) { const st = await statOf(p); if (st && sizes.has(st.size)) out.push({ path: p, size: st.size, dir }); }
    }
  }
  await walk(root, depth);
  return out;
}

class ModelStore {
  constructor({ dir, manifest, sources, extraSearch = [], searchOnly = false }) {
    this.dir = dir; this.manifest = manifest; this.sources = sources ?? manifest.sources;
    this.extraSearch = extraSearch; this.searchOnly = searchOnly;
    this.cancelled = false;
    this.source = manifest.assemble?.source ?? null; // the checkpoint the big files are made from
    this.steps = manifest.assemble?.outputs ?? {};
  }

  // The manifest file a served name refers to, or null.
  file(served) { return this.manifest.files.find((f) => name(f) === served) ? path.join(this.dir, served) : null; }

  // Whether the stored file is the one that was checked against this hash.
  async checked(f, rec) {
    const s = await statOf(path.join(this.dir, name(f)));
    return !!s && s.size === f.size && rec?.sha256 === f.sha256 && rec.size === s.size && rec.mtimeMs === s.mtimeMs;
  }
  // What has to be fetched for the files in `missing`: the files themselves, or in place of those that are made
  // from the checkpoint, the checkpoint (unless a checked copy is already stored).
  async plan(missing, st) {
    const made = this.source ? missing.filter((f) => this.steps[f.path]) : [];
    if (!made.length) return { fetch: missing, made };
    return { fetch: [...((await this.checked(this.source, st?.source)) ? [] : [this.source]), ...missing.filter((f) => !made.includes(f))], made };
  }
  // Free disk space the download and the conversion need at their peak (the checkpoint next to what is made from it), as text.
  diskNeed(made) { return `${(Math.ceil((this.source.size + sum(made)) / 1e8) / 10).toFixed(1)} GB`; }
  full(made = []) { return new Error(`磁盘空间不够了${made.length ? `：下载并转换模型期间需要约 ${this.diskNeed(made)} 可用空间` : ""}，腾出空间后再试一次，已下载的部分不用重下`); }

  // ready: every file is here and was checked. bytes: what a download would still fetch. update: an older model is stored.
  async status() {
    const st = (await readJson(path.join(this.dir, STATE))) ?? {}, recs = st.files ?? {};
    const missing = [];
    for (const f of this.manifest.files) if (!(await this.checked(f, recs[name(f)]))) missing.push(f);
    const plan = await this.plan(missing, st);
    let bytes = 0;
    for (const f of plan.fetch) bytes += f.size - Math.min(f.size, (await statOf(path.join(this.dir, partName(f))))?.size ?? 0);
    return { ready: !missing.length, missing, bytes, update: missing.some((f) => recs[name(f)] && recs[name(f)].sha256 !== f.sha256) };
  }

  // Copies already on this computer, the likeliest first: [{ label, browser, files: { name: [absolute paths] } }].
  // Files are recognised by size alone here, so each name lists every file that could be it (the checkpoint
  // included); importFrom() tells them apart by hash.
  async find(folders = null) {
    const wanted = [...this.manifest.files, ...(this.source ? [this.source] : [])];
    const sizes = new Set(wanted.map((f) => f.size));
    // A copy is worth trying when it has one of the big files. A small file of the right size alone is not one:
    // the tokenizer's config is 572 bytes, and so are many other files.
    const BIG = Math.max(...sizes) / 100;
    const found = [];
    const add = (hits, label, browser = false) => {
      // Files that sit in one folder with a big one first: that is how a real copy is stored.
      const together = new Set(hits.filter((h) => h.size >= BIG).map((h) => h.dir));
      const sorted = [...hits.filter((h) => together.has(h.dir)), ...hits.filter((h) => !together.has(h.dir))];
      const files = {};
      for (const f of wanted) { const c = [...new Set(sorted.filter((h) => h.size === f.size).map((h) => h.path))]; if (c.length) files[name(f)] = c; }
      if (wanted.some((f) => f.size >= BIG && files[name(f)])) found.push({ label, browser, files });
    };
    // The layout the model hubs use: the manifest's own relative paths under one folder.
    const byLayout = async (dir) => {
      const hits = [];
      for (const f of wanted) {
        const p = path.join(dir, ...f.path.split("/")), s = await statOf(p);
        if (s?.isFile() && s.size === f.size) hits.push({ path: p, size: s.size, dir });
      }
      return hits;
    };
    for (const dir of folders ?? this.extraSearch) add([...(await byLayout(dir)), ...(await filesBySize(dir, sizes, 4))], folders ? "所选的文件夹" : dir);
    if (folders || this.searchOnly) return found;

    // The browser extension's private storage, in every profile of every Chromium browser.
    for (const [browser, root] of browserRoots()) {
      if (!(await statOf(root))) continue;
      const names = (await readJson(path.join(root, "Local State")))?.profile?.info_cache ?? {};
      let profiles = []; try { profiles = (await fsp.readdir(root)).filter((p) => p === "Default" || /^Profile \d+$/.test(p)); } catch { /* unreadable */ }
      for (const p of profiles) {
        const who = names[p]?.name ? `${names[p].name}` : p;
        for (const sub of ["File System", "WebStorage"]) add(await filesBySize(path.join(root, p, sub), sizes, 6), `${browser}「${who}」里的人乎扩展`, true);
      }
    }
    try {
      for (const p of await fsp.readdir(firefoxProfiles())) add(await filesBySize(path.join(firefoxProfiles(), p, "storage/default"), sizes, 6), "Firefox 里的人乎扩展", true);
    } catch { /* no Firefox */ }
    // Hugging Face and ModelScope caches. They hold what the hubs publish: the checkpoint and the tokenizer.
    const hf = process.env.HF_HUB_CACHE ?? path.join(process.env.HF_HOME ?? path.join(os.homedir(), ".cache/huggingface"), "hub");
    const repo = this.manifest.sources.find((s) => s.id === "hf")?.base.match(/huggingface\.co\/([^/]+)\/([^/]+)\//);
    if (repo) {
      const snaps = path.join(hf, `models--${repo[1]}--${repo[2]}`, "snapshots");
      try { for (const s of await fsp.readdir(snaps)) add(await byLayout(path.join(snaps, s)), "Hugging Face 缓存"); } catch { /* not cached */ }
    }
    const ms = process.env.MODELSCOPE_CACHE ?? path.join(os.homedir(), ".cache/modelscope/hub");
    const msRepo = this.manifest.sources.find((s) => s.id === "ms")?.base.match(/modelscope\.cn\/models\/([^/]+)\/([^/]+)\//);
    if (msRepo) for (const d of [path.join(ms, msRepo[1], msRepo[2]), path.join(ms, "models", msRepo[1], msRepo[2])]) add(await byLayout(d), "魔搭缓存");
    return found;
  }

  // Takes from a found copy every missing file it really has: each candidate is cloned in and checked against
  // the manifest's hash, and the first that matches is kept. Files that are made from the checkpoint are made
  // here when the copy has the checkpoint. What was taken stays even when the copy turns out incomplete, so a
  // later copy or a download only has to supply the rest. Throws unless the model is complete afterwards.
  // onProgress({ text, progress }).
  async importFrom(copy, onProgress) {
    this.cancelled = false;
    await fsp.mkdir(this.dir, { recursive: true });
    await this.tidy();
    let { missing } = await this.status();
    const total = sum(missing) || 1, differs = [];
    let done = 0;
    const take = async (f) => {
      const dst = path.join(this.dir, name(f)), tmp = dst + ".import";
      for (const from of copy.files[name(f)] ?? []) {
        if (this.cancelled) throw cancelled();
        onProgress({ text: `从${copy.label}导入 ${name(f)}…`, progress: Math.min(1, done / total) });
        // Copy-on-write where the disk supports it (APFS, ReFS), a plain copy elsewhere.
        try { await fsp.copyFile(from, tmp, fs.constants.COPYFILE_FICLONE); }
        catch (e) { if (e?.code === "ENOSPC") throw this.full(missing.filter((m) => this.steps[m.path])); continue; } // unreadable, or gone since it was listed
        const ok = (await statOf(tmp))?.size === f.size
          && (await sha256(tmp, (n) => { done += n; onProgress({ text: `校验 ${name(f)}…`, progress: Math.min(1, done / total) }); })) === f.sha256;
        if (ok) { await fsp.rename(tmp, dst); await this.record(f); return true; }
        await fsp.rm(tmp, { force: true });
      }
      return false;
    };
    for (const f of missing) if (!(await take(f)) && copy.files[name(f)]) differs.push(f);
    const made = (await this.status()).missing.filter((f) => this.steps[f.path]);
    if (made.length && this.source) {
      const st = await readJson(path.join(this.dir, STATE));
      if ((await this.checked(this.source, st?.source)) || (await take(this.source))) await this.make(made, onProgress);
    }
    ({ missing } = await this.status());
    if (!missing.length) { await this.tidy(); return; }
    const names = missing.map(name).join("、");
    // Files of the right sizes with other contents in a browser: the extension there still has the model of its previous version.
    if (copy.browser && missing.some((f) => this.steps[f.path] && differs.includes(f))) {
      throw new Error(`${copy.label}存的还是上一个版本的模型（${names} 与新版不同）。可以先在浏览器里打开扩展把模型更新好再回来，也可以直接在这里下载`);
    }
    throw new Error(missing.some((f) => differs.includes(f)) ? `${copy.label}里的 ${names} 与模型清单不符` : `${copy.label}里没有 ${names}`);
  }

  // Notes that the stored file was checked against the manifest's hash (the checkpoint apart from the model's files).
  async record(f) {
    const p = path.join(this.dir, STATE), st = (await readJson(p)) ?? {};
    st.files ??= {};
    const s = await fsp.stat(path.join(this.dir, name(f)));
    const rec = { sha256: f.sha256, size: s.size, mtimeMs: s.mtimeMs };
    if (f === this.source) st.source = rec; else st.files[name(f)] = rec;
    await fsp.writeFile(p, JSON.stringify(st, null, 1));
  }

  // Removes what this manifest does not use: unfinished downloads of another model (their names carry its hash),
  // half-made or half-imported files, and, once every file is in place, a checkpoint that is still here.
  async tidy() {
    const wanted = [...this.manifest.files, ...(this.source ? [this.source] : [])];
    const keep = new Set([STATE, ...wanted.flatMap((f) => [name(f), partName(f)])]);
    let names = []; try { names = await fsp.readdir(this.dir); } catch { return; }
    for (const n of names) if (!keep.has(n)) await fsp.rm(path.join(this.dir, n), { recursive: true, force: true });
    if (this.source && (await this.status()).ready) await this.dropSource();
  }
  async dropSource() {
    for (const n of [name(this.source), partName(this.source)]) await fsp.rm(path.join(this.dir, n), { force: true });
    const p = path.join(this.dir, STATE), st = await readJson(p);
    if (st?.source) { delete st.source; await fsp.writeFile(p, JSON.stringify(st, null, 1)); }
  }

  // Downloads one file into its .part, resuming from what is there, and checks its hash before it takes its name.
  // report(bytes of this file so far, source, bytes per second, note).
  async fetchFile(f, order, fetch, report, made) {
    const dst = path.join(this.dir, name(f)), part = path.join(this.dir, partName(f));
    let fails = 0, si = 0, last = "", best = 0;
    for (;;) {
      if (this.cancelled) throw cancelled();
      let have = (await statOf(part))?.size ?? 0;
      if (have > f.size) { await fsp.rm(part, { force: true }); have = 0; }
      if (have === f.size) break;
      if (fails >= MAX_FAILS) throw new Error(`下载 ${f.path} 失败：${last}`);
      const src = order[si % order.length], ac = new AbortController(), t0 = Date.now();
      let timer = setTimeout(() => ac.abort(), STALL_MS), got = have, out = null;
      this.abort = () => ac.abort();
      try {
        const res = await fetch(src.base + f.path, { headers: have ? { Range: `bytes=${have}-` } : {}, signal: ac.signal });
        if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
        // A length that is not what is left of this file (an error page sent with 200, a range answered wrongly) is
        // refused before anything already downloaded is touched.
        const len = res.headers.get("content-length"), whole = res.status === 200;
        if (len != null && Number(len) !== (whole ? f.size : f.size - have)) throw new Error("服务器返回的长度不对");
        if (whole && have) got = 0; // the server ignored the range: start over
        if (!res.body) throw new Error("响应是空的");
        out = await fsp.open(part, got ? "a" : "w");
        for await (const chunk of Readable.fromWeb(res.body)) {
          clearTimeout(timer); timer = setTimeout(() => ac.abort(), STALL_MS);
          // More than the file holds is not this file: nothing of it is kept.
          if (got + chunk.length > f.size) throw Object.assign(new Error("文件比预期的长"), { discard: true });
          await out.write(chunk); got += chunk.length;
          report(got, src, (got - have) / Math.max(0.2, (Date.now() - t0) / 1000));
          if (this.cancelled) break;
        }
        // A body that ends early without an error (a 200 with nothing in it, a proxy's cut) is a failure, not a reason to ask again forever.
        if (got < f.size && !this.cancelled) throw new Error("连接中断");
      } catch (e) {
        await out?.close().catch(() => {}); out = null;
        if (this.cancelled) continue;
        if (e?.code === "ENOSPC") throw this.full(made);
        if (e?.discard) { await fsp.rm(part, { force: true }); got = 0; }
        last = `${src.name}:${e?.name === "AbortError" ? "超时没有数据" : e?.message ?? e}`;
        // Progress made on this source resets the failure count; either way the next attempt uses the other source.
        // "Progress" is getting further than this file ever was: a source that starts over each time does not count.
        fails = got > Math.max(have, best) ? 0 : fails + 1; best = Math.max(best, got, have); si++;
        report(got, order[si % order.length], 0, `${last}，换用 ${order[si % order.length].name} 续传`);
      } finally { clearTimeout(timer); await out?.close().catch(() => {}); ac.abort(); }
    }
    report(f.size, order[si % order.length], 0, `校验 ${f.path}…`);
    if ((await sha256(part)) !== f.sha256) { await fsp.rm(part, { force: true }); throw new Error(`${f.path} 下载后校验不通过，已丢弃`); }
    await fsp.rename(part, dst);
    await this.record(f);
  }

  // Makes one file from the stored checkpoint, step by step, and checks it before it takes its name. The largest
  // step of the real model reads 3.5 MB, and a plain copy goes through in pieces, so memory stays small.
  async build(file, onBytes, made) {
    const { runStep, stepInput } = await loadSteps();
    const dst = path.join(this.dir, name(file)), tmp = dst + ".build";
    const src = await fsp.open(path.join(this.dir, name(this.source)), "r");
    let out = null;
    try {
      out = await fsp.open(tmp, "w");
      const hash = crypto.createHash("sha256");
      let at = 0;
      const read = async (offset, bytes) => {
        const buf = Buffer.alloc(bytes);
        if ((await src.read(buf, 0, bytes, offset)).bytesRead !== bytes) throw new Error(`读取 ${this.source.path} 失败`);
        return buf;
      };
      const write = async (bytes) => {
        hash.update(bytes);
        if ((await out.write(bytes)).bytesWritten !== bytes.length) throw this.full(made);
        at += bytes.length; onBytes(at);
      };
      for (const step of this.steps[file.path]) {
        if (this.cancelled) throw cancelled();
        const input = stepInput(step);
        if (step[0] === "copy") for (let o = 0; o < input[1]; o += 4 << 20) await write(await read(input[0] + o, Math.min(4 << 20, input[1] - o)));
        else await write(runStep(step, input ? await read(input[0], input[1]) : null));
      }
      await out.close(); out = null;
      if (at !== file.size || hash.digest("hex") !== file.sha256) throw new Error(`${file.path} 转换后校验不通过`);
      await fsp.rename(tmp, dst);
    } catch (e) {
      await out?.close().catch(() => {}); out = null;
      await fsp.rm(tmp, { force: true }); // what was written so far is of no use
      throw e?.code === "ENOSPC" ? this.full(made) : e;
    } finally { await src.close(); }
  }
  // Makes the files in `made` from the stored, checked checkpoint, then deletes the checkpoint.
  async make(made, onProgress) {
    // An older copy of what is about to be made only takes up room.
    for (const f of made) await fsp.rm(path.join(this.dir, name(f)), { force: true });
    const total = sum(made);
    let base = 0;
    for (const f of made) {
      const text = `在本机转换模型 ${name(f)}…（不用联网，转换期间共需约 ${this.diskNeed(made)} 磁盘空间）`;
      onProgress({ text, progress: base / total });
      await this.build(f, (at) => onProgress({ text, progress: (base + at) / total }), made);
      await this.record(f);
      base += f.size;
    }
    await this.dropSource(); // the checkpoint has done its work
  }

  // Downloads what is missing, from the fastest source (or `prefer`), resuming partial files, and makes the files
  // that come from the checkpoint. Same limits as the extension.
  async download({ prefer, fetch }, onProgress) {
    this.cancelled = false;
    await fsp.mkdir(this.dir, { recursive: true });
    await this.tidy(); // free the space first
    const { missing } = await this.status();
    if (!missing.length) return;
    const plan = await this.plan(missing, await readJson(path.join(this.dir, STATE)));
    if (plan.fetch.length && !this.sources?.length) throw new Error("这个安装包没有写明检测模型的下载地址");
    let order = this.sources ?? [];
    const chosen = order.find((s) => s.id === prefer);
    if (chosen) order = [chosen, ...order.filter((s) => s !== chosen)];
    else if (plan.fetch.length && order.length > 1) {
      onProgress({ text: plan.made.length ? `测试下载源…（下载后在本机转换，期间共需约 ${this.diskNeed(plan.made)} 可用磁盘空间）` : "测试下载源…" });
      // Time each source on the first 256 KB; fastest first, unreachable ones last.
      const timed = await Promise.all(order.map(async (s) => {
        const ac = new AbortController(), t0 = Date.now(), timer = setTimeout(() => ac.abort(), PROBE_MS);
        try {
          const r = await fetch(s.base + plan.fetch[0].path, { headers: { Range: `bytes=0-${PROBE_BYTES - 1}` }, signal: ac.signal });
          if (r.status !== 206 && r.status !== 200) throw new Error();
          const want = Math.min(PROBE_BYTES, plan.fetch[0].size);
          let n = 0;
          for await (const chunk of Readable.fromWeb(r.body)) { n += chunk.length; if (n >= want) break; } // a server that ignores the range is not read to the end
          if (n < want) throw new Error();
          return { s, ms: Date.now() - t0 };
        } catch { return { s, ms: Infinity }; } finally { clearTimeout(timer); ac.abort(); }
      }));
      order = timed.sort((a, b) => a.ms - b.ms).map((t) => t.s);
    }
    const total = sum(plan.fetch);
    let base = 0;
    for (const f of plan.fetch) {
      await this.fetchFile(f, order, fetch, (got, src, speed, note) => onProgress({ progress: (base + got) / total,
        text: note ?? `下载模型 ${Math.round((base + got) / 1e6)} / ${Math.round(total / 1e6)} MB · ${src.name} · ${(speed / 1e6).toFixed(1)} MB/s` }), plan.made);
      base += f.size;
    }
    if (plan.made.length) await this.make(plan.made, onProgress);
    await this.tidy();
  }
  cancel() { this.cancelled = true; this.abort?.(); }

  async remove() { await fsp.rm(this.dir, { recursive: true, force: true }); }
}

module.exports = { ModelStore };
