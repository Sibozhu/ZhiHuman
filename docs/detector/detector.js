// src/language.js
var ENGLISH = typeof __ENGLISH__ !== "undefined" && __ENGLISH__ === true;
var MIN_HAN = 0.3;
var ENGLISH_OFF_TEXT = "\u8FD9\u6BB5\u6587\u5B57\u4E3B\u8981\u4E0D\u662F\u4E2D\u6587\uFF0C\u82F1\u6587\u68C0\u6D4B\u6682\u65F6\u5173\u95ED\u3002";
function hanShare(text2) {
  const han = (text2.match(new RegExp("\\p{Script=Han}", "gu")) ?? []).length;
  const words = (text2.replace(new RegExp("\\p{Script=Han}", "gu"), " ").match(/[\p{L}\p{N}]+/gu) ?? []).length;
  return han / (han + words || 1);
}

// src/chunk.js
var SENTENCE_END = /(?<=[。！？!?；;…])|(?<=\.["'”’)\]]?)(?=\s)/u;
function splitLong(p, hardMax) {
  if (p.length <= hardMax) return [p];
  const out = [];
  let cur = "";
  for (let s of p.split(SENTENCE_END)) {
    if (cur && cur.length + s.length > hardMax) {
      out.push(cur);
      cur = "";
    }
    while (s.length > hardMax) {
      let k = s.lastIndexOf(" ", hardMax);
      if (k <= 0) k = hardMax;
      out.push(s.slice(0, k));
      s = s.slice(k);
    }
    cur += s;
  }
  if (cur) out.push(cur);
  return out;
}
function normalize(paragraphs) {
  return paragraphs.map((p) => String(p).replace(/\r\n?/g, "\n").replace(/\s+/g, " ").trim()).filter((p) => /[^\s\p{C}\uFFFD]/u.test(p));
}
function makeChunks(paragraphs, target) {
  const hardMax = Math.max(target, 200) * 1.5;
  const parts = normalize(paragraphs).flatMap((p) => splitLong(p, hardMax));
  const chunks = [];
  let cur = [], n = 0;
  for (const p of parts) {
    if (cur.length && n + p.length > hardMax) {
      chunks.push(cur.join("\n"));
      cur = [];
      n = 0;
    }
    cur.push(p);
    n += p.length;
    if (n >= target) {
      chunks.push(cur.join("\n"));
      cur = [];
      n = 0;
    }
  }
  if (cur.length) {
    const tail = cur.join("\n");
    if (chunks.length && tail.length < Math.min(120, target / 3)) chunks[chunks.length - 1] += "\n" + tail;
    else chunks.push(tail);
  }
  return chunks;
}

// src/sha256.js
var K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
var Sha256 = class {
  constructor() {
    this.h = new Uint32Array([1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225]);
    this.buf = new Uint8Array(64);
    this.n = 0;
    this.len = 0;
    this.w = new Uint32Array(64);
  }
  #block(p, o) {
    const w = this.w, h = this.h;
    for (let i = 0; i < 16; i++, o += 4) w[i] = p[o] << 24 | p[o + 1] << 16 | p[o + 2] << 8 | p[o + 3];
    for (let i = 16; i < 64; i++) {
      const a2 = w[i - 15], b2 = w[i - 2];
      w[i] = w[i - 16] + ((a2 >>> 7 | a2 << 25) ^ (a2 >>> 18 | a2 << 14) ^ a2 >>> 3) + w[i - 7] + ((b2 >>> 17 | b2 << 15) ^ (b2 >>> 19 | b2 << 13) ^ b2 >>> 10) | 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
    for (let i = 0; i < 64; i++) {
      const t1 = k + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + K[i] + w[i] | 0;
      const t2 = ((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c ^ b & c) | 0;
      k = g;
      g = f;
      f = e;
      e = d + t1 | 0;
      d = c;
      c = b;
      b = a;
      a = t1 + t2 | 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += k;
  }
  update(p) {
    this.len += p.length;
    let o = 0;
    if (this.n) {
      const take = Math.min(64 - this.n, p.length);
      this.buf.set(p.subarray(0, take), this.n);
      this.n += take;
      o = take;
      if (this.n < 64) return this;
      this.#block(this.buf, 0);
      this.n = 0;
    }
    for (; o + 64 <= p.length; o += 64) this.#block(p, o);
    if (o < p.length) {
      this.buf.set(p.subarray(o), 0);
      this.n = p.length - o;
    }
    return this;
  }
  hex() {
    const bits = this.len * 8, pad = new Uint8Array((this.n + 9 + 63 & ~63) - this.n);
    pad[0] = 128;
    const dv = new DataView(pad.buffer);
    dv.setUint32(pad.length - 8, Math.floor(bits / 2 ** 32));
    dv.setUint32(pad.length - 4, bits >>> 0);
    const len = this.len;
    this.update(pad);
    this.len = len;
    return [...this.h].map((x) => x.toString(16).padStart(8, "0")).join("");
  }
};

// src/text_length.js
var MIN_TEXT_CHARS = 200;
var SHORT_TEXT_LABEL = "\u5B57\u6570\u4E0D\u8DB3";
function countTextChars(text2) {
  const withoutLinks = text2.replace(/(?:https?:\/\/|www\.)[\x21-\x7e]+/gi, "");
  return withoutLinks.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
}
function shortTextMessage(count2) {
  return `${SHORT_TEXT_LABEL}\uFF08\u5F53\u524D ${count2} \u5B57\uFF0C\u81F3\u5C11\u9700\u8981 ${MIN_TEXT_CHARS} \u5B57\uFF09\u3002`;
}

// src/score_summary.js
function sentenceLevel(mean, token, strong) {
  return mean == null ? "none" : mean >= strong ? "strong" : mean >= token ? "weak" : "below";
}
function summarizeChunk(result, token, strong) {
  const stats = { chars: 0, weakChars: 0, strongChars: 0, sents: 0, flagged: 0, strong: 0 };
  for (const sentence of result.sentences) {
    const level = sentenceLevel(sentence.mean, token, strong);
    if (level === "none") continue;
    const length = sentence.e - sentence.s;
    stats.sents++;
    stats.chars += length;
    if (level === "strong") {
      stats.strong++;
      stats.flagged++;
      stats.strongChars += length;
    } else if (level === "weak") {
      stats.flagged++;
      stats.weakChars += length;
    }
  }
  stats.level = stats.strong ? "strong" : stats.flagged ? "weak" : "below";
  return stats;
}

// src/post_record.js
var PLATFORMS = {
  zhihu: {
    name: "\u77E5\u4E4E",
    types: {
      answer: { name: "\u56DE\u7B54", url: "https://www.zhihu.com/answer/{id}" },
      article: { name: "\u4E13\u680F\u6587\u7AE0", url: "https://zhuanlan.zhihu.com/p/{id}" }
    },
    id: "^\\d{1,24}$",
    author: { id: "^[A-Za-z0-9_.-]{1,64}$", url: "https://www.zhihu.com/people/{id}" },
    counts: { like: "\u8D5E\u540C", comment: "\u8BC4\u8BBA", save: "\u6536\u85CF" },
    extra: {
      heart: { name: "\u559C\u6B22", kind: "count" },
      question: { name: "\u6240\u5C5E\u95EE\u9898", kind: "id", pattern: "^\\d{1,24}$", url: "https://www.zhihu.com/question/{id}" },
      truncated: { name: "\u8BD5\u8BFB\u622A\u65AD", kind: "flag" },
      edited: { name: "\u7F16\u8F91\u65F6\u95F4", kind: "time" },
      followers: { name: "\u4F5C\u8005\u5173\u6CE8\u8005", kind: "count" }
    }
  },
  bili: {
    name: "B \u7AD9",
    types: { video: { name: "\u89C6\u9891", url: "https://www.bilibili.com/video/{id}" } },
    id: "^BV[A-Za-z0-9]{10}$",
    author: { id: "^\\d{1,20}$", url: "https://space.bilibili.com/{id}" },
    counts: { like: "\u70B9\u8D5E", comment: "\u8BC4\u8BBA", save: "\u6536\u85CF", share: "\u5206\u4EAB", view: "\u64AD\u653E" },
    extra: {
      danmaku: { name: "\u5F39\u5E55", kind: "count" },
      coin: { name: "\u6295\u5E01", kind: "count" },
      duration: { name: "\u65F6\u957F\uFF08\u79D2\uFF09", kind: "int", min: 0, max: 864e3 },
      zone: { name: "\u5206\u533A", kind: "text", max: 20 },
      // Whose words were scored: the uploader's own subtitles, the site's speech recognition, or its translation.
      subtitle: { name: "\u5B57\u5E55\u6765\u6E90", kind: "enum", values: { uploaded: "UP \u4E3B\u4E0A\u4F20", asr: "\u8BED\u97F3\u8BC6\u522B", mt: "\u673A\u5668\u7FFB\u8BD1" } }
    }
  },
  douban: {
    name: "\u8C46\u74E3",
    types: {
      movie: { name: "\u5F71\u8BC4", url: "https://movie.douban.com/review/{id}/" },
      book: { name: "\u4E66\u8BC4", url: "https://book.douban.com/review/{id}/" },
      music: { name: "\u4E50\u8BC4", url: "https://music.douban.com/review/{id}/" },
      www: { name: "\u957F\u8BC4", url: "https://www.douban.com/review/{id}/" }
    },
    id: "^\\d{1,24}$",
    author: { id: "^[A-Za-z0-9_.-]{1,64}$", url: "https://www.douban.com/people/{id}/" },
    counts: { like: "\u6709\u7528", comment: "\u56DE\u5E94" },
    extra: {
      useless: { name: "\u6CA1\u7528", kind: "count" },
      stars: { name: "\u8BC4\u5206\uFF08\u661F\uFF09", kind: "int", min: 1, max: 5 },
      subject: { name: "\u6240\u5C5E\u4F5C\u54C1", kind: "id", pattern: "^\\d{1,24}$" }
    }
  }
};
var SCOPES = ["full", "head", "excerpt"];
var WHERE = ["list", "page"];
var ACTS = ["folded", "expanded", "clicked"];
var MAX = { title: 120, name: 40, count: 1e12, chars: 2e5, posts: 500, builds: 8 };
var KEYS = ["p", "t", "id", "title", "author", "at", "n", "approx", "x", "s", "c", "total", "sents", "scope", "where", "act", "fp", "day", "b"];
var NEEDED = ["p", "t", "id", "s", "c", "scope", "where", "fp", "day"];
var own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
var plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
var whole = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
var count = (v) => whole(v, 0, MAX.count);
var time = (v, now) => whole(v, 946684800, Math.floor(now / 1e3) + 172800);
var text = (v, max) => typeof v === "string" && v.length >= 1 && [...v].length <= max && v === tidy(v, max);
function tidy(raw, max) {
  if (typeof raw !== "string") return "";
  const one = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  return [...one].slice(0, max).join("").trim();
}
function field(def, v, now) {
  if (def.kind === "count") return count(v);
  if (def.kind === "flag") return v === true || v === false;
  if (def.kind === "time") return time(v, now);
  if (def.kind === "int") return whole(v, def.min, def.max);
  if (def.kind === "id") return typeof v === "string" && new RegExp(def.pattern).test(v);
  if (def.kind === "text") return text(v, def.max);
  if (def.kind === "enum") return typeof v === "string" && own(def.values, v);
  return false;
}
function validRecord(r, now = Date.now(), builds = 1) {
  if (!plain(r) || !Object.keys(r).every((k) => KEYS.includes(k)) || !NEEDED.every((k) => own(r, k))) return false;
  const site = typeof r.p === "string" && own(PLATFORMS, r.p) ? PLATFORMS[r.p] : null;
  if (!site || typeof r.t !== "string" || !own(site.types, r.t) || typeof r.id !== "string" || !new RegExp(site.id).test(r.id)) return false;
  if (!whole(r.s, 0, 100) || !whole(r.c, 1, MAX.chars) || !SCOPES.includes(r.scope) || !WHERE.includes(r.where)) return false;
  if (typeof r.fp !== "string" || !/^[0-9a-f]{24}$/.test(r.fp) || !whole(r.day, 10957, Math.floor(now / 864e5) + 2)) return false;
  if (own(r, "b") && !whole(r.b, 0, builds - 1)) return false;
  if (own(r, "act") && !ACTS.includes(r.act)) return false;
  if (own(r, "total") && (!whole(r.total, 1, 1e8) || r.total < r.c)) return false;
  if (own(r, "sents") && !whole(r.sents, 1, MAX.chars)) return false;
  if (own(r, "title") && !text(r.title, MAX.title)) return false;
  if (own(r, "at") && !time(r.at, now)) return false;
  if (own(r, "author")) {
    const a = r.author, keys = plain(a) ? Object.keys(a) : [];
    if (!keys.length || !keys.every((k) => k === "id" || k === "name")) return false;
    if (own(a, "id") && (typeof a.id !== "string" || !new RegExp(site.author.id).test(a.id))) return false;
    if (own(a, "name") && !text(a.name, MAX.name)) return false;
  }
  if (own(r, "n")) {
    const keys = plain(r.n) ? Object.keys(r.n) : [];
    if (!keys.length || !keys.every((k) => own(site.counts, k) && count(r.n[k]))) return false;
  }
  if (own(r, "approx")) {
    const a = r.approx;
    if (!Array.isArray(a) || !a.length || !own(r, "n") || new Set(a).size !== a.length || !a.every((k) => typeof k === "string" && own(r.n, k))) return false;
  }
  if (own(r, "x")) {
    const keys = plain(r.x) ? Object.keys(r.x) : [];
    if (!keys.length || !keys.every((k) => own(site.extra, k) && field(site.extra[k], r.x[k], now))) return false;
  }
  return true;
}
var fingerprint = (hex) => hex.slice(0, 24);
var forFingerprint = (scored) => scored.replace(/\s+/g, "");

// src/appeal_rules.js
var HOST = "zhihuman.web.app";
var SITE = "https://" + HOST;
var LIMITS = {
  // Bytes of one POST body (UTF-8). A submit with the longest address, token and excerpt the checks let through,
  // every character of them at its longest in JSON, fits (test/appeal-rules.mjs works it out).
  body: 8192,
  excerptMin: 20,
  excerptMax: 300,
  excerptLines: 12,
  excerptChars: 600,
  // all characters of one excerpt, white space included
  excerptInput: 2e4,
  // longer input is refused before any work is done on it
  token: 2048,
  // characters of a Turnstile token
  url: 2048,
  // characters of a link pasted into the form or given to postFromUrl
  postUrl: 512,
  // characters of the post's address in a request: printable ASCII (the pages send postLink's)
  key: 64,
  handoff: 8e3,
  // characters of the base64url data after #d=
  page: 20,
  // claims on one page of the list
  pages: 10,
  // pages of each order
  mine: 500,
  // the reader's own votes kept in localStorage
  passHours: 2,
  passVotes: 30,
  // votes, changes and withdrawals on one pass
  refocusMs: 15e3,
  // the appeal page reads again on coming back to the front, at most this often
  refreshMs: 1e4
  // the 「刷新票数」 button answers at most this often
};
var TEXT = {
  boardTitle: "\u7533\u8BC9\u516C\u793A",
  boardPageTitle: "\u7533\u8BC9\u516C\u793A \xB7 \u4EBA\u4E4E\uFF08ZhiHuman\uFF09",
  claimPageTitle: "\u7533\u8BC9 \xB7 \u4EBA\u4E4E\uFF08ZhiHuman\uFF09",
  submitPageTitle: "\u63D0\u4EA4\u7533\u8BC9 \xB7 \u4EBA\u4E4E\uFF08ZhiHuman\uFF09",
  lede: "\u89C9\u5F97\u4EBA\u4E4E\u628A\u4E00\u7BC7\u5E16\u5B50\u8BEF\u5224\u6210\u4E86 AI\uFF1F\u53EF\u4EE5\u628A\u5B83\u653E\u5230\u8FD9\u91CC\uFF0C\u8BF7\u8BFB\u8005\u51ED\u611F\u89C9\u6295\u7968\u3002\u4EBA\u4E4E\u4E0D\u8BC4\u4EF7\u3001\u4E0D\u4E0B\u7ED3\u8BBA\uFF0C\u4E5F\u4E0D\u4F1A\u56E0\u4E3A\u6295\u7968\u7ED3\u679C\u6539\u53D8\u68C0\u6D4B\u3002",
  submitButton: "\u63D0\u4EA4\u7533\u8BC9",
  stats: { claims: "\u7533\u8BC9\u6570", votes: "\u7D2F\u8BA1\u6295\u7968\u6570", today: "\u4ECA\u5929\u65B0\u589E\u7684\u7533\u8BC9" },
  sorts: { few: "\u7968\u6570\u6700\u5C11", new: "\u6700\u65B0", most: "\u7968\u6570\u6700\u591A" },
  more: "\u52A0\u8F7D\u66F4\u591A",
  lastPage: "\u66F4\u65E9\u7684\u7533\u8BC9\u53EF\u4EE5\u7528\u4E0A\u9762\u7684\u94FE\u63A5\u67E5\u627E\u3002",
  listNote: "\u5217\u8868\u5728\u4F60\u7FFB\u9875\u65F6\u7968\u6570\u4ECD\u5728\u53D8\uFF0C\u6761\u76EE\u53EF\u80FD\u5728\u9875\u4E0E\u9875\u4E4B\u95F4\u79FB\u52A8\uFF0C\u5076\u5C14\u91CD\u590D\u6216\u6F0F\u6389\u4E00\u6761\u3002",
  findLabel: "\u6309\u94FE\u63A5\u67E5\u627E",
  rulesTitle: "\u89C4\u5219",
  rules: [
    "\u4EC0\u4E48\u53EF\u4EE5\u7533\u8BC9\uFF1A\u77E5\u4E4E\u56DE\u7B54\u3001\u4E13\u680F\u6587\u7AE0\uFF0CB \u7AD9\u89C6\u9891\uFF0C\u8C46\u74E3\u5F71\u8BC4\u3001\u4E66\u8BC4\u3001\u4E50\u8BC4\u3001\u957F\u8BC4\u3002\u4E0D\u8BBA\u4EBA\u4E4E\u7ED9\u5B83\u6253\u4E86\u591A\u5C11\u5206\u3002",
    "\u63D0\u4EA4\u662F\u533F\u540D\u7684\uFF0C\u63D0\u4EA4\u4EBA\u4E0D\u5199\u4EFB\u4F55\u6587\u5B57\u3002\u6BCF\u6761\u7533\u8BC9\u6700\u591A\u663E\u793A\u4E24\u6BB5\u6458\u5F55\uFF08\u4EBA\u4E4E\u6269\u5C55\u4E00\u952E\u63D0\u4EA4\u7684\u4E00\u6BB5\u3001\u7F51\u7AD9\u8868\u5355\u63D0\u4EA4\u7684\u4E00\u6BB5\uFF09\uFF0C\u6BCF\u6BB5\u4E0D\u8D85\u8FC7 300 \u5B57\uFF0C\u9644\u539F\u6587\u94FE\u63A5\u3002",
    "\u6269\u5C55\u4E00\u952E\u63D0\u4EA4\u7684\u6458\u5F55\uFF0C\u56FA\u5B9A\u4ECE\u6269\u5C55\u68C0\u6D4B\u6240\u7528\u6B63\u6587\u7684\u5F00\u5934\u53D6\uFF0C\u4E0D\u8D85\u8FC7 300 \u5B57\uFF0C\u5728\u53E5\u672B\u622A\u65AD\uFF1B\u5F00\u5934\u6709\u65E0\u6CD5\u901A\u8FC7\u81EA\u52A8\u68C0\u67E5\u7684\u5185\u5BB9\u65F6\uFF0C\u4ECE\u4E0B\u4E00\u53E5\u8D77\u53D6\u3002\u8FD9\u4E2A\u53D6\u6CD5\u4E0E\u5206\u6570\u65E0\u5173\u3002\u7F51\u7AD9\u8868\u5355\u7684\u6458\u5F55\u7531\u63D0\u4EA4\u4EBA\u81EA\u5DF1\u7C98\u8D34\u3002\u672C\u7AD9\u90FD\u65E0\u6CD5\u6838\u5BF9\u6458\u5F55\u662F\u5426\u4E0E\u539F\u6587\u4E00\u81F4\uFF0C\u8BF7\u70B9\u539F\u6587\u94FE\u63A5\u81EA\u5DF1\u770B\u3002",
    "\u6295\u7968\u53EA\u6709\u300C\u50CF\u4EBA\u5199\u300D\u300C\u50CF AI\u300D\u4E24\u4E2A\u9009\u9879\uFF0C\u6BCF\u4E2A\u6D4F\u89C8\u5668\u6BCF\u6761\u4E00\u7968\uFF0C\u53EF\u4EE5\u6539\uFF0C\u4E5F\u53EF\u4EE5\u64A4\u56DE\u3002\u6295\u7968\u6C38\u4E45\u5F00\u653E\uFF0C\u7ED3\u679C\u516C\u5F00\u3002",
    "\u4EBA\u4E4E\u4E0D\u8BC4\u4EF7\u3001\u4E0D\u5EFA\u8BAE\u3001\u4E0D\u4E0B\u7ED3\u8BBA\uFF1B\u7968\u6570\u4E0D\u8BF4\u660E\u4F5C\u8005\u662F\u5426\u7528\u4E86 AI\uFF0C\u4E5F\u4E0D\u6539\u53D8\u4EBA\u4E4E\u7684\u68C0\u6D4B\u7ED3\u679C\u3002",
    "\u5185\u5BB9\u63D0\u4EA4\u540E\u7ACB\u5373\u516C\u5F00\uFF0C\u4E0D\u7ECF\u4EBA\u5DE5\u5BA1\u6838\uFF0C\u4E5F\u4E0D\u6838\u5BF9\u5E16\u5B50\u662F\u5426\u5B58\u5728\u30023 \u4E2A\u4E0D\u540C\u7684\u6D4F\u89C8\u5668\u4E3E\u62A5\u540E\u81EA\u52A8\u9690\u85CF\uFF0C\u7531\u7EF4\u62A4\u8005\u67E5\u770B\u540E\u6062\u590D\u6216\u5220\u9664\uFF1B\u7EF4\u62A4\u8005\u6062\u590D\u8FC7\u7684\u7533\u8BC9\uFF0C\u4E4B\u540E\u7684\u4E3E\u62A5\u53EA\u4EA4\u7ED9\u7EF4\u62A4\u8005\u67E5\u770B\u3002\u67D0\u4E00\u6BB5\u6458\u5F55\u88AB 3 \u4E2A\u4E0D\u540C\u7684\u6D4F\u89C8\u5668\u4E3E\u62A5\u300C\u6458\u5F55\u4E0D\u662F\u539F\u6587\u6216\u4E0E\u539F\u6587\u4E0D\u7B26\u300D\u65F6\uFF0C\u53EA\u9690\u85CF\u8FD9\u4E00\u6BB5\u3002",
    "\u4F5C\u8005\u8981\u6C42\u5220\u9664\u7684\uFF1A\u53EA\u6709\u5185\u5BB9\u8FDD\u6CD5\u6216\u4FB5\u72AF\u6743\u5229\u3001\u5E76\u7ECF\u7EF4\u62A4\u8005\u786E\u8BA4\u65F6\u624D\u5220\u9664\u3002\u5176\u4ED6\u60C5\u51B5\u4E0D\u5220\u9664\uFF0C\u4F5C\u8005\u53EF\u4EE5\u548C\u5176\u4ED6\u8BFB\u8005\u4E00\u6837\u6295\u7968\u3002"
  ],
  // One line in the footer of every page of the website.
  footer: "\u9879\u76EE\u7F51\u7AD9\u6CA1\u6709\u8BBF\u95EE\u7EDF\u8BA1\u3002\u6D4F\u89C8\u7533\u8BC9\u516C\u793A\u548C\u7533\u8BC9\u9875\u65F6\uFF0C\u9875\u9762\u4F1A\u4ECE Google \u7684\u670D\u52A1\u5668\uFF08\u7F8E\u56FD\uFF09\u8BFB\u53D6\u7533\u8BC9\u548C\u7968\u6570\uFF1B\u63D0\u4EA4\u3001\u6295\u7968\u548C\u4E3E\u62A5\u8FD8\u4F1A\u7528 Cloudflare \u4EBA\u673A\u9A8C\u8BC1\uFF08\u7F8E\u56FD\uFF09\u3002",
  privacyLabel: "\u9690\u79C1\u653F\u7B56",
  privacyHref: "/privacy/#appeals",
  // Shown once, in place of the button, before the first submit, vote or report.
  consent: "\u7EE7\u7EED\u5373\u8868\u793A\u540C\u610F\uFF1A\u4EBA\u673A\u9A8C\u8BC1\u7531 Cloudflare, Inc.\uFF08\u7F8E\u56FD\uFF09\u63D0\u4F9B\uFF0C\u5B83\u4F1A\u6536\u5230\u4F60\u7684 IP \u5730\u5740\u548C\u6D4F\u89C8\u5668\u4FE1\u606F\uFF1B\u4F60\u63D0\u4EA4\u7684\u5185\u5BB9\u548C\u6295\u7968\u5B58\u653E\u5728 Google LLC\uFF08\u7F8E\u56FD\uFF09\u7684\u670D\u52A1\u5668\u4E0A\uFF0C\u7531\u4EBA\u4E4E\u7528\u4E8E\u7533\u8BC9\u516C\u793A\u3002",
  consentAgree: "\u540C\u610F\u5E76\u7EE7\u7EED",
  consentDecline: "\u4E0D\u540C\u610F",
  turnstileError: "\u4EBA\u673A\u9A8C\u8BC1\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002",
  // What a request is doing while the reader waits (the endpoint takes a second or more for each).
  verifying: "\u6B63\u5728\u9A8C\u8BC1\u2026",
  submitting: "\u6B63\u5728\u63D0\u4EA4\u2026",
  opening: "\u5DF2\u63D0\u4EA4\uFF0C\u6B63\u5728\u6253\u5F00\u7533\u8BC9\u9875\u2026",
  voteSending: "\u6B63\u5728\u8BB0\u4E0B\u4F60\u7684\u9009\u62E9\u2026",
  voteUndone: "\u8FD9\u4E00\u7968\u6CA1\u6709\u8BB0\u4E0B\uFF0C\u7968\u6570\u5DF2\u6062\u590D\u3002",
  disclaimer: "\u8FD9\u662F\u8BFB\u8005\u51ED\u611F\u89C9\u7684\u6295\u7968\uFF0C\u4E0D\u662F\u9274\u5B9A\u3002\u4EBA\u4E4E\u4E0D\u8BC4\u4EF7\u3001\u4E0D\u5EFA\u8BAE\u3001\u4E0D\u4E0B\u7ED3\u8BBA\uFF1B\u7968\u6570\u4E0D\u8BF4\u660E\u4F5C\u8005\u662F\u5426\u7528\u4E86 AI\uFF0C\u4E5F\u4E0D\u6539\u53D8\u4EBA\u4E4E\u7684\u68C0\u6D4B\u7ED3\u679C\u3002",
  // The appeal page.
  firstAt: "\u9996\u6B21\u7533\u8BC9 {date}",
  count: "\u5171\u6536\u5230 {n} \u6B21\u7533\u8BC9",
  listCount: "\u7533\u8BC9 {n} \u6B21",
  tally: "\u50CF\u4EBA\u5199 {h} \xB7 \u50CF AI {a}",
  total: "\u50CF\u4EBA\u5199 {h} \xB7 \u50CF AI {a} \xB7 \u5171 {n} \u7968",
  original: "\u539F\u6587\u94FE\u63A5",
  excerptExt: "\u6458\u5F55\uFF08\u4EBA\u4E4E\u6269\u5C55\u4E00\u952E\u63D0\u4EA4\uFF09",
  excerptWeb: "\u6458\u5F55\uFF08\u7F51\u7AD9\u8868\u5355\u63D0\u4EA4\uFF09",
  sourceExt: "\u63D0\u4EA4\u65F6\u9644\u5E26\uFF1A\u4EBA\u4E4E\u6269\u5C55\u4ECE\u539F\u6587\u53D6\u51FA\u5E76\u6D4B\u5F97\uFF08\u672C\u7AD9\u65E0\u6CD5\u6838\u5BF9\uFF09",
  sourceWeb: "\u63D0\u4EA4\u4EBA\u7C98\u8D34\uFF0C\u672A\u6838\u5BF9\u539F\u6587",
  excerptHidden: "\u8FD9\u6BB5\u6458\u5F55\u88AB\u591A\u4F4D\u8BFB\u8005\u4E3E\u62A5\u4E0E\u539F\u6587\u4E0D\u7B26\uFF0C\u5DF2\u6682\u65F6\u9690\u85CF\uFF0C\u7B49\u5F85\u7EF4\u62A4\u8005\u5904\u7406\u3002",
  question: "\u4F60\u89C9\u5F97\u8FD9\u7BC7\u50CF\u8C01\u5199\u7684\uFF1F",
  picks: { h: "\u50CF\u4EBA\u5199", a: "\u50CF AI" },
  mine: "\u4F60\u7684\u9009\u62E9\uFF1A{pick}",
  change: "\u6539\u9009",
  withdraw: "\u64A4\u56DE",
  refresh: "\u5237\u65B0\u7968\u6570",
  report: "\u4E3E\u62A5",
  reportWhy: "\u4E3E\u62A5\u539F\u56E0",
  reportPart: "\u662F\u54EA\u4E00\u6BB5\u6458\u5F55",
  reportSend: "\u63D0\u4EA4\u4E3E\u62A5",
  reported: "\u5DF2\u6536\u5230\u4E3E\u62A5",
  reportedHidden: "\u5DF2\u6536\u5230\u4E3E\u62A5\uFF0C\u8FD9\u6761\u7533\u8BC9\u5DF2\u6682\u65F6\u9690\u85CF",
  reportedExcerpt: "\u5DF2\u6536\u5230\u4E3E\u62A5\uFF0C\u8FD9\u6BB5\u6458\u5F55\u5DF2\u6682\u65F6\u9690\u85CF",
  hidden: "\u8FD9\u6761\u7533\u8BC9\u88AB\u591A\u4F4D\u8BFB\u8005\u4E3E\u62A5\uFF0C\u5DF2\u6682\u65F6\u9690\u85CF\uFF0C\u7B49\u5F85\u7EF4\u62A4\u8005\u5904\u7406\u3002",
  gone: "\u8FD9\u6761\u7533\u8BC9\u5DF2\u7531\u7EF4\u62A4\u8005\u5220\u9664\u3002",
  none: "\u8FD9\u7BC7\u5E16\u5B50\u8FD8\u6CA1\u6709\u4EBA\u7533\u8BC9\u3002",
  paused: "\u7533\u8BC9\u516C\u793A\u6682\u65F6\u505C\u6B62\u663E\u793A\uFF0C\u8BF7\u7A0D\u540E\u518D\u6765\u3002",
  badAddress: "\u8FD9\u4E0D\u662F\u4E00\u4E2A\u6709\u6548\u7684\u7533\u8BC9\u5730\u5740",
  merged: "\u8FD9\u7BC7\u5E16\u5B50\u5DF2\u7ECF\u6709\u4EBA\u7533\u8BC9\u8FC7\uFF0C\u4F60\u7684\u7533\u8BC9\u5DF2\u5E76\u5165\uFF08\u5171 {n} \u6B21\uFF09\u3002",
  notStored: "\u8FD9\u4E00\u6765\u6E90\u5DF2\u6709\u6458\u5F55\uFF0C\u4F60\u7684\u6458\u5F55\u6CA1\u6709\u53E6\u5916\u4FDD\u5B58",
  // The submit page.
  submitLede: "\u63D0\u4EA4\u662F\u533F\u540D\u7684\uFF0C\u4F60\u4E0D\u7528\u5199\u4EFB\u4F55\u8BDD\u3002\u63D0\u4EA4\u540E\u7ACB\u5373\u516C\u5F00\uFF0C\u6240\u6709\u4EBA\u90FD\u80FD\u770B\u5230\u5E76\u6295\u7968\u3002",
  willSend: "\u5C06\u8981\u53D1\u9001\u7684\u5185\u5BB9",
  vidNote: "\u53E6\u5916\u4F1A\u53D1\u9001\u672C\u6D4F\u89C8\u5668\u7684\u968F\u673A\u7F16\u53F7\uFF0C\u7528\u6765\u505A\u5230\u6BCF\u4E2A\u6D4F\u89C8\u5668\u6BCF\u6761\u53EA\u7B97\u4E00\u6B21\uFF0C\u89C1\u9690\u79C1\u653F\u7B56",
  confirm: "\u786E\u8BA4\u63D0\u4EA4",
  cancel: "\u4E0D\u63D0\u4EA4",
  send: "\u63D0\u4EA4",
  handoffBroken: "\u6269\u5C55\u5E26\u6765\u7684\u5185\u5BB9\u4E0D\u5B8C\u6574\uFF0C\u53EF\u4EE5\u6539\u7528\u4E0B\u9762\u7684\u8868\u5355",
  handoffBuild: "\u8FD9\u4E2A\u6269\u5C55\u7248\u672C\u8FD8\u6CA1\u6709\u767B\u8BB0\uFF0C\u53EF\u4EE5\u6539\u7528\u4E0B\u9762\u7684\u8868\u5355",
  urlLabel: "\u5E16\u5B50\u94FE\u63A5",
  excerptLabel: "\u6458\u5F55",
  excerptHint: "\u4ECE\u539F\u6587\u91CC\u590D\u5236\u4E00\u6BB5\u7C98\u8D34\u8FDB\u6765\uFF0C\u4E0D\u8D85\u8FC7 300 \u5B57",
  excerptNote: "\u8FD9\u6BB5\u6458\u5F55\u4F1A\u6807\u4E3A\u300E\u63D0\u4EA4\u4EBA\u7C98\u8D34\uFF0C\u672A\u6838\u5BF9\u539F\u6587\u300F\u516C\u5F00\u663E\u793A\u3002",
  strip: "\u53BB\u6389\u8FD9\u4E9B\u5B57\u7B26",
  charCount: "{n} / 300 \u5B57",
  // The extension.
  appealed: "\u6709\u4EBA\u7533\u8BC9",
  appealedTip: "\u770B\u8BFB\u8005\u7684\u7533\u8BC9\u548C\u6295\u7968",
  appealButton: "\u8BA4\u4E3A\u8BEF\u62A5\uFF1F\u53BB\u7533\u8BC9",
  appealGoTip: "\u6253\u5F00\u4EBA\u4E4E\u7F51\u7AD9\u7684\u63D0\u4EA4\u9875\uFF1A\u5148\u7ED9\u4F60\u770B\u5C06\u8981\u53D1\u9001\u7684\u5E16\u5B50\u94FE\u63A5\u3001\u5F00\u5934\u4E00\u6BB5\u6458\u5F55\u548C\u5206\u6570\uFF0C\u4F60\u786E\u8BA4\u540E\u624D\u4F1A\u53D1\u9001",
  noExcerpt: "\u8BA4\u4E3A\u8BEF\u62A5\uFF1F\u5230\u7F51\u7AD9\u8868\u5355\u7533\u8BC9"
};
var NEGATIONS = [TEXT.disclaimer, TEXT.rules[4], TEXT.lede];

// src/feed.js
var CHUNK = 800;
var CACHE_MAX = 500;
var PAUSED_MAX = 16;
var FACTS_MAX = 64;
var SHOWN_MAX = 200;
var EXCERPT_MAX = LIMITS.excerptChars;
var PAGE_KEYS = ["p", "t", "id", "title", "author", "at", "n", "approx", "x", "total", "scope", "where", "act"];
function hostRecord(page, fact, now = Date.now()) {
  if (!page || typeof page !== "object" || Array.isArray(page)) return null;
  const r = {};
  for (const key of PAGE_KEYS) if (Object.hasOwn(page, key)) r[key] = page[key];
  Object.assign(r, { s: fact.s, c: fact.c, fp: fact.fp, day: Math.floor(now / 864e5) });
  if (fact.sents >= 1) r.sents = fact.sents;
  if (Object.hasOwn(r, "total") && !(r.total >= r.c)) delete r.total;
  return validRecord(r, now) ? r : null;
}
var textFingerprint = (text2) => fingerprint(new Sha256().update(new TextEncoder().encode(forFingerprint(text2))).hex());
var SOME_PCT = 10;
function initFeed({ name = "zhihu-feed", jobPrefix = "feed:", tabsUrl = "https://www.zhihu.com/*", remember = null, gate = null, scoreIdentity = null, ensureWorker, postToWorker, chunkStats, thresholds: thresholds2, isEnabled, highlightsOn, onStats, bilingual, minHan = 0.1, nonChineseTip = "\u8FD9\u6BB5\u6587\u5B57\u57FA\u672C\u4E0D\u662F\u4E2D\u6587,\u5F53\u524D\u6A21\u578B\u53EA\u9002\u7528\u4E8E\u4E2D\u6587,\u6CA1\u6709\u68C0\u6D4B\u3002", disabledTip, disabledReason, appeals = null, appealPost = null, offer = null, onActivity, onTiming, onUsage, platform = null, posts, onPost, onAct, staged = false, restDelayMs = 150 }) {
  const zhihu2 = name === "zhihu-feed";
  const facts = /* @__PURE__ */ new Map();
  const sharesPosts = (port) => port.sender?.tab?.incognito === false && !!posts?.();
  function noteFacts(job2, result) {
    const to = recipients(job2).filter(({ port }) => ports.has(port) && sharesPosts(port));
    if (!to.length) return;
    const fact = { s: result.pct, c: job2.chars, sents: result.sents, fp: textFingerprint(job2.chunks.join("")) };
    for (const { port, key } of to) {
      const mine = facts.get(port) ?? /* @__PURE__ */ new Map();
      facts.set(port, mine);
      mine.delete(key);
      mine.set(key, fact);
      if (mine.size > FACTS_MAX) mine.delete(mine.keys().next().value);
    }
  }
  const namesKey = (page, key) => page?.p === platform && (platform === "zhihu" ? `${page.t}:${page.id}` === key : platform === "bili" ? `bili:${page.id}` === key : true);
  const shown = /* @__PURE__ */ new Map();
  function noteShown(port, key, meta, fact) {
    if (!appeals || !appealPost || typeof key !== "string") return;
    let post = null;
    try {
      post = appealPost(key, meta && typeof meta === "object" ? meta : {});
    } catch {
      post = null;
    }
    if (!post) return;
    const mine = shown.get(port) ?? /* @__PURE__ */ new Map();
    shown.set(port, mine);
    const had = mine.get(key), entry = had?.post && JSON.stringify(had.post) === JSON.stringify(post) ? had : { post, link: null, fact: null, offered: null };
    mine.delete(key);
    mine.set(key, entry);
    if (mine.size > SHOWN_MAX) mine.delete(mine.keys().next().value);
    if (entry.link) send(port, { type: "appeal", key, link: entry.link });
    else lookUp(port, key, entry);
    if (fact !== void 0) entry.fact = fact;
    offerTo(port, key, entry, true);
  }
  function noteDetail(port, key, fact) {
    const entry = typeof key === "string" ? shown.get(port)?.get(key) : null;
    if (!entry) return;
    entry.fact = fact;
    offerTo(port, key, entry, true);
  }
  function offerTo(port, key, entry, again) {
    let url = null;
    try {
      url = entry.fact && offer?.on() ? offer.url({ post: entry.post, ...entry.fact }) : null;
    } catch {
      url = null;
    }
    if (typeof url !== "string") url = null;
    if (url ? again || url !== entry.offered : entry.offered) send(port, { type: "appeal-offer", key, url });
    entry.offered = url;
  }
  function factOf(text2, sc) {
    if (!offer || !appeals || !appealPost) return null;
    let excerpt = null;
    try {
      excerpt = offer.excerpt(text2);
    } catch {
      excerpt = null;
    }
    return typeof excerpt === "string" ? { text: excerpt, sc: typeof sc === "string" ? sc : null } : null;
  }
  const withScore = (f, result) => f && Number.isSafeInteger(result?.pct) ? { text: f.text, sc: f.sc, s: result.pct } : null;
  const keptExcerpt = (x) => x && typeof x.text === "string" && x.text.length > 0 && x.text.length <= EXCERPT_MAX && (x.sc === null || typeof x.sc === "string") ? { text: x.text, sc: x.sc } : null;
  function lookUp(port, key, entry) {
    Promise.resolve().then(() => appeals.lookup(entry.post)).then((link) => {
      if (typeof link !== "string" || entry.link || !ports.has(port) || shown.get(port)?.get(key) !== entry) return;
      entry.link = link;
      send(port, { type: "appeal", key, link });
    }).catch(() => {
    });
  }
  function recheckAppeals() {
    for (const [port, mine] of shown) for (const [key, entry] of mine) {
      if (!entry.link) lookUp(port, key, entry);
      offerTo(port, key, entry, false);
    }
  }
  const digest = (chunks) => new Sha256().update(new TextEncoder().encode(JSON.stringify(chunks))).hex();
  const ports = /* @__PURE__ */ new Set();
  const queue = [];
  const cache = /* @__PURE__ */ new Map();
  let current = null, seq2 = 0, loads = 0;
  const rest = [];
  const paused = /* @__PURE__ */ new Map();
  let lastFirst = -Infinity, restTimer = null;
  const known = remember ? /* @__PURE__ */ new Map() : null;
  let backlog = null, forgotten = 0;
  if (remember) {
    const fill = (all, when) => {
      if (when !== forgotten || !all || typeof all !== "object") return;
      for (const [key, entry] of Object.entries(all)) if (!known.has(key)) known.set(key, entry);
    };
    const drain = () => {
      const list = backlog ?? [];
      backlog = null;
      for (const run of list) {
        try {
          run();
        } catch {
        }
      }
    };
    let loaded = null;
    try {
      loaded = remember.load();
    } catch {
      loaded = null;
    }
    if (typeof loaded?.then === "function") {
      backlog = [];
      const when = forgotten;
      loaded.then((all) => fill(all, when), () => {
      }).finally(drain);
    } else fill(loaded, forgotten);
  }
  const unsaved = /* @__PURE__ */ new Map();
  const fresh = (e) => e && (!e.status || Date.now() - e.at < remember.statusTtlMs) ? e : null;
  const recall = (key) => fresh(unsaved.get(key)) ?? fresh(known?.get(key));
  function keep(key, entry, quiet) {
    if (!known) return;
    const into = quiet ? unsaved : known, kept = { ...entry, at: Date.now() };
    unsaved.delete(key);
    into.delete(key);
    into.set(key, kept);
    if (!quiet) {
      try {
        remember.put(key, kept);
      } catch {
      }
    }
  }
  function summarise(results2) {
    const tot = { chars: 0, weakChars: 0, strongChars: 0, sents: 0, flagged: 0, strong: 0 };
    let tokens = 0, pAiSum = 0;
    for (const r of results2) {
      const st = chunkStats(r);
      for (const k of Object.keys(tot)) tot[k] += st[k];
      tokens += r.bodyTokens;
      pAiSum += r.pAi * r.bodyTokens;
    }
    const { ai } = thresholds2();
    const pAi = pAiSum / Math.max(1, tokens), pct = Math.round(100 * (tot.weakChars + tot.strongChars) / Math.max(1, tot.chars));
    return { ...tot, pct, pAi, aiThr: ai, level: pAi >= ai ? "ai" : pct >= SOME_PCT ? "some" : "clear" };
  }
  function flaggedOf(chunks, results2) {
    const { token, strong } = thresholds2(), out = [];
    results2.forEach((r, i) => {
      for (const x of r?.sentences ?? []) {
        const level = sentenceLevel(x.mean, token, strong);
        if (level === "weak" || level === "strong") out.push({ text: chunks[i].slice(x.s, x.e), level });
      }
    });
    return out;
  }
  const settings = (enabled = isEnabled(), tip = disabledTip?.() ?? null, reason = disabledReason?.() ?? null) => ({ enabled, tip, reason, highlights: highlightsOn?.() !== false });
  const halfDone = (is) => [current, ...rest].find((j) => j && j.results?.[0] && (j !== current || j.from > 0) && !j.detail && is(j)) ?? null;
  const send = (port, m) => {
    try {
      port.postMessage(m);
    } catch {
    }
  };
  const recipients = (job2) => job2.readers ?? [job2];
  const tell = (job2, m) => {
    const scored = m.type === "result", whole2 = scored && !m.partial;
    for (const r of recipients(job2)) {
      send(r.port, { ...m, key: r.key });
      if (scored) noteShown(r.port, r.key, r.meta, whole2 ? withScore(r.fact, m.result) : null);
      else if (m.type === "detail") noteDetail(r.port, r.key, withScore(r.fact, m.result));
    }
    for (const port of job2.followers ?? []) if (port !== job2.port) {
      send(port, { ...m, key: job2.key });
      if (scored) noteShown(port, job2.key, job2.meta, whole2 ? withScore(job2.fact, m.result) ?? void 0 : null);
    }
  };
  const partialMessage = (job2) => ({ type: "result", partial: true, result: summarise([job2.results[0]]) });
  const ms = (x) => Math.max(0, Math.round(x));
  function timing(reader, fields) {
    try {
      if (!reader.quiet) onTiming?.({ at: Date.now(), load: reader.load, totalMs: ms(performance.now() - reader.queuedAt), page: reader.timing, ...fields });
    } catch {
    }
  }
  function pauseRest(job2) {
    if (!job2.results?.[0] || job2.results.length >= job2.chunks.length) return;
    paused.set(job2.cacheKey, job2.results);
    if (paused.size > PAUSED_MAX) paused.delete(paused.keys().next().value);
  }
  function withdraw(port, key) {
    for (const job2 of [current, ...queue, ...rest]) {
      job2?.followers?.delete(port);
      if (job2?.followers?.size && job2.port === port) job2.port = job2.followers.values().next().value;
      if (job2?.readers) job2.readers = job2.readers.filter((r) => r.port !== port || key != null && r.key !== key);
    }
    for (let i = rest.length - 1; i >= 0; i--) {
      if (rest[i].readers?.length === 0) pauseRest(rest.splice(i, 1)[0]);
    }
    for (let i = queue.length - 1; i >= 0; i--) {
      const job2 = queue[i];
      if (job2.readers ? !job2.readers.length : key == null && job2.port === port) queue.splice(i, 1);
    }
    if (current?.readers?.length === 0 && current.dispatched && !current.started && !current.cancelling) {
      current.cancelling = true;
      postToWorker({ type: "cancel", job: current.id });
    }
  }
  async function next() {
    if (current || !(queue.length || rest.length)) return;
    if (!isEnabled()) {
      for (const q of queue.splice(0)) tell(q, { type: "hold" });
      for (let i = rest.length - 1; i >= 0; i--) {
        if (!rest[i].readers) continue;
        const [job2] = rest.splice(i, 1);
        pauseRest(job2);
        tell(job2, { type: "hold" });
      }
      if (!rest.length) return;
    }
    onActivity?.();
    const second = !queue.length;
    if (second) {
      const wait = lastFirst + restDelayMs - performance.now();
      if (wait > 0) {
        clearTimeout(restTimer);
        restTimer = setTimeout(next, wait);
        return;
      }
    }
    const item = second ? rest.shift() : queue.shift();
    if (!second && !(item.readers ? item.readers.length : ports.has(item.port))) return next();
    const id = `${jobPrefix}${++seq2}`, now = performance.now();
    current = second ? { ...item, id, startedAt: item.startedAt ?? now, from: item.to, to: item.to + 1, dispatched: false, started: false, cancelling: false } : { ...item, id, results: [], startedAt: now, chunkMs: [], from: 0, to: item.split ? 1 : item.chunks.length };
    const mine = current;
    try {
      await ensureWorker();
      mine.loadedAt ??= performance.now();
    } catch (e) {
      if (current === mine) {
        current = null;
        tell(mine, second ? { type: "partial-final" } : { type: "error", message: `\u6A21\u578B\u52A0\u8F7D\u5931\u8D25:${e.message}` });
      }
      return next();
    }
    if (current !== mine) return;
    if (mine.readers?.length === 0) {
      current = null;
      pauseRest(mine);
      return next();
    }
    if (!second && !mine.readers) tell(mine, { type: "running" });
    mine.dispatched = true;
    postToWorker({
      type: "score",
      priority: mine.detail ? 0 : second ? 2 : 1,
      job: mine.id,
      chunks: mine.chunks.slice(mine.from, mine.to),
      textType: mine.textType,
      ...mine.readers ? { notifyStart: true } : {}
    });
  }
  function onWorkerMessage2(m) {
    if (typeof m.job !== "string" || !m.job.startsWith(jobPrefix)) return false;
    if (!current || m.job !== current.id) return true;
    if (m.type === "started") {
      current.started = true;
      if (current.from === 0) tell(current, { type: "running" });
    } else if (m.type === "chunk") {
      current.results[current.from + m.index] = m.result;
      current.chunkMs[current.from + m.index] = Number(m.ms) || 0;
    } else {
      const c = current;
      current = null;
      if (m.type === "done" && c.to < c.chunks.length) {
        if (c.readers?.length === 0) pauseRest(c);
        else if (c.from > 0) rest.unshift(c);
        else if (c.results[0]) {
          lastFirst = c.partAt = performance.now();
          tell(c, partialMessage(c));
          rest.push(c);
        } else tell(c, { type: "error", message: "\u6A21\u578B\u6CA1\u6709\u8FD4\u56DE\u7ED3\u679C" });
      } else if (m.type === "done") {
        const entry = { result: summarise(c.results.filter(Boolean)), flagged: c.readers && !zhihu2 ? [] : flaggedOf(c.chunks, c.results) };
        const counted = !c.quiet && !c.detail && !c.cancelling && c.results.filter(Boolean).length === c.chunks.length;
        if (counted) onUsage?.(c.chars, entry.result.pct);
        if (counted) {
          try {
            noteFacts(c, entry.result);
          } catch {
          }
        }
        paused.delete(c.cacheKey);
        cache.set(c.cacheKey, entry);
        const x = keptExcerpt(c.fact);
        keep(c.key, { result: entry.result, used: c.used, ...x ? { x } : {} }, c.quiet);
        while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
        tell(c, c.detail ? { type: "detail", ...entry } : { type: "result", result: entry.result });
        const start = c.resumeAt ?? 0, chunkMs = c.chunkMs.slice(start);
        const chars = start ? c.chunks.slice(start).join("").length : c.used;
        for (const [index, reader] of recipients(c).entries()) {
          const reuse = index > 0;
          timing(reader, {
            chars,
            chunks: c.chunks.length - start,
            tokens: c.results.slice(start).reduce((n, r) => n + (r?.tokens ?? 0), 0),
            waitMs: ms(c.startedAt - reader.queuedAt),
            loadMs: reuse ? 0 : ms((c.loadedAt ?? c.startedAt) - c.startedAt),
            inferMs: reuse ? 0 : ms(chunkMs.reduce((a, b) => a + (b || 0), 0)),
            chunkMs: reuse ? [] : chunkMs.map(ms),
            ...reuse ? { reuse: "shared" } : {},
            ...c.partAt ? { partMs: ms(c.partAt - reader.queuedAt) } : {}
          });
        }
      } else if (c.readers?.length === 0) pauseRest(c);
      else if (c.from > 0) tell(c, { type: "partial-final" });
      else if (m.type === "error") tell(c, { type: "error", message: m.message });
      next();
    }
    return true;
  }
  function onWorkerReset() {
    if (current) {
      if (current.readers?.length === 0) pauseRest(current);
      else if (current.from > 0 && !current.again) rest.unshift({ ...current, to: current.from, again: true });
      else if (current.from > 0) tell(current, { type: "partial-final" });
      else tell(current, { type: "error", message: "\u63A8\u7406\u7EBF\u7A0B\u5DF2\u91CD\u7F6E" });
      current = null;
    }
    next();
  }
  function setEnabled(on = isEnabled(), tip = disabledTip?.() ?? null, reason = disabledReason?.() ?? null) {
    const message = { type: "enabled", ...settings(on, tip, reason) };
    for (const p of ports) send(p, { ...message, posts: on && sharesPosts(p) });
    if (!posts?.()) facts.clear();
    if (!on) queue.length = 0;
    next();
  }
  function attachPort(port) {
    if (port.name !== name) return;
    ports.add(port);
    gate?.attach(port);
    const load = ++loads, quiet = port.sender?.tab?.incognito === true;
    send(port, { type: "hello", ...settings(), posts: isEnabled() && sharesPosts(port), ...gate?.hello(port) });
    port.onMessage.addListener((m) => {
      if (backlog) backlog.push(() => {
        if (ports.has(port)) onPage(m);
      });
      else onPage(m);
    });
    function onPage(m) {
      if (m?.type === "post") {
        const fact = typeof m.key === "string" ? facts.get(port)?.get(m.key) : null;
        if (fact) facts.get(port).delete(m.key);
        try {
          const record = fact && sharesPosts(port) && namesKey(m.page, m.key) ? hostRecord(m.page, fact) : null;
          if (record) onPost?.(record);
        } catch {
        }
        return;
      }
      if (m?.type === "post-act") {
        try {
          if (sharesPosts(port) && typeof m.post === "string" && m.post.startsWith(`${platform}:`) && (m.act === "expanded" || m.act === "clicked")) onAct?.(m.post, m.act);
        } catch {
        }
        return;
      }
      if (m?.type === "stats" && m.stats) {
        onStats?.(port.sender?.tab?.id, m.stats);
        return;
      }
      if (gate?.message(port, m)) return;
      if (m?.type === "score-withdraw" && (scoreIdentity || zhihu2) && typeof m.key === "string") {
        withdraw(port, m.key);
        return;
      }
      if (m?.type === "peek" && Array.isArray(m.keys)) {
        if (!isEnabled()) {
          for (const key of m.keys) send(port, { type: "hold", key });
          return;
        }
        for (const key of m.keys.map(String)) {
          const e = recall(key), half = e ? null : halfDone((j) => !j.readers && j.key === key);
          if (half) {
            if (!remember || !ports.has(half.port)) half.port = port;
            else if (half.port !== port) (half.followers ??= /* @__PURE__ */ new Set()).add(port);
            send(port, { ...partialMessage(half), key });
            noteShown(port, key, null, null);
          } else {
            if (e?.result && !quiet) onUsage?.(0);
            const { x, ...told } = e ?? {};
            send(port, e ? { type: "known", key, ...told } : { type: "unknown", key });
            if (e?.result) noteShown(port, key, null, withScore(keptExcerpt(x), e.result) ?? void 0);
          }
        }
        return;
      }
      if (m?.type === "note" && typeof m.key === "string" && typeof m.status === "string") {
        keep(m.key, { status: m.status.slice(0, 20), ...typeof m.label === "string" ? { label: m.label.slice(0, 20) } : {}, ...typeof m.tip === "string" ? { tip: m.tip.slice(0, 300) } : {} }, quiet);
        return;
      }
      if (m?.type !== "score" && m?.type !== "detail" || typeof m.key !== "string" || !Array.isArray(m.paragraphs)) return;
      const detail = m.type === "detail";
      if (!isEnabled()) {
        send(port, { type: "hold", key: m.key });
        return;
      }
      const meta = m.meta && typeof m.meta === "object" ? m.meta : {};
      const paragraphs = m.paragraphs.map(String);
      const text2 = paragraphs.join("\n"), chars = countTextChars(text2);
      if (chars < MIN_TEXT_CHARS) {
        send(port, { type: "skip", key: m.key, label: SHORT_TEXT_LABEL, tip: shortTextMessage(chars) });
        return;
      }
      const chunks = makeChunks(paragraphs, CHUNK);
      const used = chunks.join("").length;
      const textType = typeof m.textType === "string" ? m.textType : void 0;
      const num = (x) => Number.isFinite(x) && x >= 0 && x < 36e5 ? Math.round(x) : null;
      const pageTiming = m.timing && typeof m.timing === "object" ? { lineMs: num(m.timing.lineMs), slotMs: num(m.timing.slotMs), readMs: num(m.timing.readMs), beforeMs: num(m.timing.beforeMs) } : null;
      const reader = { port, key: m.key, queuedAt: performance.now(), timing: pageTiming, load, quiet, meta, fact: factOf(text2, m.sc) };
      const share = (scoreIdentity || zhihu2) && !detail;
      const cacheKey = zhihu2 ? `${quiet}|${m.key}|${digest(chunks)}` : share ? `${quiet}|${scoreIdentity(chunks, meta, textType)}` : `${m.key}|${used}`;
      if (cache.has(cacheKey)) {
        const hit = cache.get(cacheKey);
        if (!quiet && !detail) onUsage?.(0);
        send(port, detail ? { type: "detail", key: m.key, ...hit } : { type: "result", key: m.key, cached: true, result: hit.result });
        if (!detail) noteShown(port, m.key, meta, withScore(reader.fact, hit.result));
        else noteDetail(port, m.key, withScore(reader.fact, hit.result));
        if (share) timing(reader, { chars: used, chunks: chunks.length, inferMs: 0, loadMs: 0, waitMs: 0, reuse: "cache" });
        return;
      }
      if (!bilingual) {
        if (hanShare(chunks.join("")) < minHan) {
          send(port, { type: "skip", key: m.key, label: "\u975E\u4E2D\u6587", tip: nonChineseTip });
          return;
        }
      }
      if (!chunks.length) {
        send(port, { type: "error", key: m.key, message: "\u6CA1\u6709\u53EF\u68C0\u6D4B\u7684\u6587\u5B57" });
        return;
      }
      const same = detail ? null : [current, ...rest, ...share ? queue : []].find((j) => j && j.cacheKey === cacheKey && !j.detail && !j.cancelling);
      if (same) {
        const part = !!same.partAt;
        if (same.readers) {
          if (!same.readers.some((r) => r.port === port && r.key === m.key)) same.readers.push(reader);
          if (!part && !same.started) return;
        } else if (remember && same.port !== port && ports.has(same.port)) {
          (same.followers ??= /* @__PURE__ */ new Set()).add(port);
        } else same.port = port;
        send(port, { ...part ? partialMessage(same) : { type: "running" }, key: m.key });
        if (part) noteShown(port, m.key, meta, null);
        return;
      }
      const split = !detail && chunks.length > 1 && (typeof staged === "function" ? staged(text2, meta) : staged);
      const job2 = { ...reader, chars, chunks, cacheKey, used, textType, split, detail, readers: share ? [reader] : null };
      const saved = share ? paused.get(cacheKey) : null;
      if (saved) {
        paused.delete(cacheKey);
        const resumed = { ...job2, results: saved, to: saved.length, resumeAt: saved.length, chunkMs: [], partAt: reader.queuedAt };
        rest.push(resumed);
        tell(resumed, partialMessage(resumed));
      } else if (detail) queue.unshift(job2);
      else queue.push(job2);
      next();
    }
    port.onDisconnect.addListener(() => {
      ports.delete(port);
      facts.delete(port);
      shown.delete(port);
      gate?.disconnect(port);
      onStats?.(port.sender?.tab?.id, null);
      withdraw(port);
    });
  }
  const extension = globalThis.chrome;
  extension?.runtime?.onConnect?.addListener(attachPort);
  extension?.tabs?.query({ url: tabsUrl }).then((tabs) => {
    for (const tab of tabs) extension.tabs.sendMessage(tab.id, { type: `${name}-panel-ready` }).catch(() => {
    });
  }).catch(() => {
  });
  function forget() {
    if (!known) return;
    forgotten++;
    known.clear();
    unsaved.clear();
    try {
      remember.clear();
    } catch {
    }
  }
  return { attachPort, onWorkerMessage: onWorkerMessage2, onWorkerReset, setEnabled, recheckAppeals, forget, get pending() {
    return queue.length + rest.length + (current ? 1 : 0);
  }, get ports() {
    return ports.size;
  } };
}

// integrations/detector/detector.js
var ZHIHU = "https://www.zhihu.com";
var zhihu = new URLSearchParams(location.search).get("mode") === "zhihu";
var el = (id) => document.getElementById(id);
var prepare = el("prepare");
var progress = el("progress");
var modelStatus = el("model-status");
var form = el("paste");
var check = el("check");
var scoreStatus = el("score-status");
var results = el("results");
var worker;
var thresholds;
var job;
var seq = 0;
var forceBackend;
var noHalf = false;
el("browse").hidden = !zhihu;
form.hidden = zhihu;
var feed = initFeed({
  isEnabled: () => Boolean(thresholds),
  disabledTip: () => thresholds ? null : "\u70B9\u300C\u4EBA\u4E4E\u300D\u51C6\u5907\u68C0\u6D4B\u6A21\u578B",
  disabledReason: () => thresholds ? null : "model",
  bilingual: ENGLISH,
  ...ENGLISH ? {} : { minHan: MIN_HAN, nonChineseTip: ENGLISH_OFF_TEXT },
  ensureWorker: async () => {
    if (!thresholds) throw new Error("\u8BF7\u5148\u51C6\u5907\u68C0\u6D4B\u6A21\u578B");
  },
  postToWorker: (message) => worker.postMessage(message),
  chunkStats: (result) => summarizeChunk(result, thresholds.token, thresholds.strong),
  thresholds: () => thresholds
});
if (zhihu && window.parent !== window) {
  window.addEventListener("message", function attach(event) {
    if (event.source !== parent || event.origin !== ZHIHU || event.data?.type !== "zhihuman:connect" || event.ports.length !== 1) return;
    window.removeEventListener("message", attach);
    const [port] = event.ports;
    feed.attachPort({
      name: "zhihu-feed",
      postMessage: (message) => port.postMessage(message),
      onMessage: { addListener: (fn) => {
        port.onmessage = (message) => fn(message.data);
      } },
      onDisconnect: { addListener: (fn) => window.addEventListener("pagehide", fn, { once: true }) }
    });
  });
}
function resetModel(message) {
  if (thresholds?.half) noHalf = true;
  else if (thresholds?.backend === "webgpu") forceBackend = "wasm";
  thresholds = null;
  worker?.terminate();
  worker = null;
  progress.hidden = true;
  prepare.disabled = false;
  modelStatus.textContent = message;
  feed.setEnabled(false, "\u70B9\u300C\u4EBA\u4E4E\u300D\u91CD\u65B0\u52A0\u8F7D\u6A21\u578B");
  feed.onWorkerReset();
  if (job) stopScore(message);
}
prepare.addEventListener("click", async () => {
  prepare.disabled = true;
  modelStatus.textContent = "\u6B63\u5728\u51C6\u5907\u6A21\u578B\u2026";
  try {
    worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
    worker.addEventListener("message", ({ data }) => onWorkerMessage(data));
    worker.addEventListener("error", () => resetModel("\u63A8\u7406\u7EBF\u7A0B\u542F\u52A8\u5931\u8D25\u3002\u8BF7\u4F7F\u7528\u8F83\u65B0\u7684 Chrome \u540E\u91CD\u8BD5\u3002"));
    worker.postMessage({ type: "init", allowDownload: true, forceBackend, noHalf });
  } catch (error) {
    resetModel(error.message);
  }
});
function onWorkerMessage(message) {
  if (message.type === "status" && !thresholds) {
    modelStatus.textContent = message.text;
    progress.hidden = typeof message.progress !== "number";
    if (!progress.hidden) progress.value = message.progress;
    return;
  }
  if (message.type === "ready") {
    const { aiThreshold: ai, tokenThreshold: token, strongThreshold: strong, info: { backend, half } } = message;
    thresholds = { ai, token, strong, backend, half };
    progress.hidden = true;
    modelStatus.textContent = `\u6A21\u578B\u5C31\u7EEA\uFF08${backend === "webgpu" ? "WebGPU" : "CPU"}\uFF09`;
    feed.setEnabled(true);
    return;
  }
  if (message.type === "error" && message.phase === "init") {
    resetModel(`\u6A21\u578B\u52A0\u8F7D\u5931\u8D25\u3002 ${message.message}`);
    return;
  }
  if (feed.onWorkerMessage(message)) {
    if (message.fatal) resetModel(message.message);
    return;
  }
  if (!job || message.job !== job.id) return;
  if (message.type === "chunk") job.results[message.index] = message.result;
  if (message.type === "done") renderResults();
  if (message.type === "error") {
    stopScore(message.message);
    if (message.fatal) resetModel(message.message);
  }
}
function stopScore(text2) {
  job = null;
  check.disabled = false;
  scoreStatus.textContent = text2;
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (job) return;
  const text2 = el("text").value;
  const count2 = countTextChars(text2);
  results.replaceChildren();
  if (count2 < MIN_TEXT_CHARS) {
    scoreStatus.textContent = shortTextMessage(count2);
    return;
  }
  if (!ENGLISH && hanShare(text2) < MIN_HAN) {
    scoreStatus.textContent = ENGLISH_OFF_TEXT;
    return;
  }
  if (!thresholds) {
    scoreStatus.textContent = "\u8BF7\u5148\u51C6\u5907\u6A21\u578B\u3002";
    return;
  }
  const chunks = makeChunks(text2.split(/\n+/), 800);
  check.disabled = true;
  scoreStatus.textContent = "\u6B63\u5728\u68C0\u6D4B\u2026";
  job = { id: `paste:${++seq}`, chunks, results: [] };
  worker.postMessage({ type: "score", job: job.id, chunks });
});
function renderResults() {
  let flagged = 0;
  for (const [i, text2] of job.chunks.entries()) {
    const paragraph = document.createElement("p");
    let end = 0;
    for (const sentence of job.results[i].sentences) {
      const level = sentenceLevel(sentence.mean, thresholds.token, thresholds.strong);
      if (level !== "strong" && level !== "weak") continue;
      const mark = document.createElement("mark");
      mark.className = level;
      mark.title = `${level === "strong" ? "\u5F3A" : "\u5F31"} AI \u4FE1\u53F7 \xB7 ${sentence.mean.toFixed(2)}`;
      mark.textContent = text2.slice(sentence.s, sentence.e);
      paragraph.append(text2.slice(end, sentence.s), mark);
      end = sentence.e;
      flagged++;
    }
    paragraph.append(text2.slice(end));
    results.append(paragraph);
  }
  stopScore(`\u68C0\u6D4B\u5B8C\u6210\uFF0C\u6807\u51FA ${flagged} \u53E5\u6709 AI \u5199\u4F5C\u4FE1\u53F7\u7684\u6587\u5B57\u3002\u7ED3\u679C\u4EC5\u4F9B\u9605\u8BFB\u53C2\u8003\u3002`);
}
