// What the extension opens on the appeals board (spec 12.2, 12.3), in plain Node: the side panel's one-click appeal
// (src/appeal_offer.js), what the background agrees to open, and the built background script doing it with
// tabs.create. Run after `npm run build`.
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { appealOffer, cardOffer, openTarget } from "../src/appeal_offer.js";
import * as R from "../src/appeal_rules.js";

const ROOT = new URL("..", import.meta.url).pathname;
let passed = 0;
const ok = (name) => { passed++; console.log("ok  ", name); };

{ // What the one-click appeal carries (spec 12.3), worked out on this device without a request.
  const realFetch = globalThis.fetch; let fetches = 0;
  globalThis.fetch = async () => { fetches++; throw new Error("no requests"); };
  const body = "第一句是开头，讲的是图书馆的事情，写得很平常。第二句接着讲，书架之间的距离太窄了，推车过不去。" + "后面还有很多很多的内容，一直写下去。".repeat(40);
  const build = { m: "laya-multilingual-zh-ai-detector-023", x: "0.23.0" };
  const o = appealOffer({ url: "https://www.zhihu.com/question/987654321/answer/1234567?utm_source=wechat#comment", body, s: 82, sc: "full", ...build });
  assert.equal(o.key, "zhihu:answer:1234567"); assert.equal(o.review, "https://zhihuman.web.app/review/zhihu/answer/1234567"); assert.equal(o.form, null);
  assert.match(o.button, /^https:\/\/zhihuman\.web\.app\/review\/new\/#d=[A-Za-z0-9_-]+$/);
  const d = R.decodeHandoff(o.button.split("#")[1]);
  assert.deepEqual(Object.keys(d), ["v", "url", "text", "s", "sc", "m", "x"], "the fields, in their order");
  assert.deepEqual({ ...d, text: null }, { v: 1, url: "https://www.zhihu.com/answer/1234567", text: null, s: 82, sc: "full", ...build }, "the post's own address from the vocabulary, the score, its scope and the build");
  assert.equal(d.text, R.excerptFromStart(body)); assert.ok(body.startsWith(d.text), "the excerpt is the start of the scored text");
  assert.ok(R.excerptLength(d.text) <= 300 && /[。！？]$/.test(d.text), "at most 300 characters, ended at a sentence");
  assert.equal(R.checkHandoff(d).ok, true, "it passes every check the website and the endpoint make");
  // Not the score's business: another score, scope or model gives the same excerpt.
  const other = appealOffer({ url: "https://www.zhihu.com/answer/1234567", body, s: 3, sc: "head", ...build });
  assert.equal(R.decodeHandoff(other.button.split("#")[1]).text, d.text);
  assert.deepEqual([R.decodeHandoff(other.button.split("#")[1]).s, R.decodeHandoff(other.button.split("#")[1]).sc], [3, "head"]);
  // B 站: a part number is the same video; 豆瓣: the review's own host, the key normalised.
  const bili = appealOffer({ url: "https://www.bilibili.com/video/BV1xx411c7mD/?p=2", body, s: 10, sc: "head", ...build });
  assert.equal(R.decodeHandoff(bili.button.split("#")[1]).url, "https://www.bilibili.com/video/BV1xx411c7mD");
  const douban = appealOffer({ url: "https://book.douban.com/review/42/", body, s: 10, sc: "full", ...build });
  assert.equal(douban.key, "douban:www:42"); assert.equal(R.decodeHandoff(douban.button.split("#")[1]).url, "https://book.douban.com/review/42/");
  // A text whose every window fails the checks: no button, the form with only the address.
  const phones = Array.from({ length: 30 }, (_, i) => `请拨打电话 1380013${String(8000 + i).padStart(4, "0")} 联系我们的客服人员。`).join("");
  const none = appealOffer({ url: "https://zhuanlan.zhihu.com/p/42", body: phones, s: 50, sc: "full", ...build });
  assert.deepEqual(none, { key: "zhihu:article:42", post: { p: "zhihu", t: "article", id: "42" }, review: "https://zhihuman.web.app/review/zhihu/article/42", button: null, form: "https://zhihuman.web.app/review/new/#u=" + encodeURIComponent("https://zhuanlan.zhihu.com/p/42") });
  // A build the board does not take, a score that is no score, an address that is no post: nothing to open.
  assert.equal(appealOffer({ url: "https://www.zhihu.com/answer/1", body, s: 82, sc: "full", m: "verified-human", x: "0.23.0" }).button, null);
  assert.equal(appealOffer({ url: "https://www.zhihu.com/answer/1", body, s: 82, sc: "full", m: build.m, x: "0.22.9" }).button, null);
  assert.equal(appealOffer({ url: "https://www.zhihu.com/answer/1", body, s: 82.5, sc: "full", ...build }).button, null);
  assert.equal(appealOffer({ url: "https://www.zhihu.com/answer/1", body, s: 82, sc: "all", ...build }).button, null);
  for (const url of ["https://www.zhihu.com/question/1", "https://b23.tv/abc", "https://example.com/a", "https://www.douban.com/note/42/", null]) assert.equal(appealOffer({ url, body, s: 1, sc: "full", ...build }), null, String(url));
  // The URL is bounded: the excerpt by the rules, the whole well inside what a tab's address takes.
  const long = appealOffer({ url: "https://www.zhihu.com/answer/1", body: "很".repeat(299) + "。" + "长".repeat(5000), s: 100, sc: "full", ...build });
  assert.ok(long.button.length < 3000, `${long.button.length} characters`);
  // A card's offer (decision 21) is the same hand-off as the side panel's, for the same post, text, score and scope.
  const excerpt = R.excerptFromStart(body);
  assert.equal(cardOffer({ post: { p: "zhihu", t: "answer", id: "1234567" }, text: excerpt, s: 82, sc: "full", ...build }), o.button);
  assert.equal(cardOffer({ post: { p: "douban", t: "book", id: "042" }, text: excerpt, s: 10, sc: "full", ...build }), douban.button, "豆瓣: the review's own host, zeros dropped");
  for (const bad of [{ post: null }, { post: { p: "zhihu", t: "question", id: "1" } }, { text: null }, { text: "短" }, { s: 101 }, { sc: "all" }, { m: "verified-human" }, { x: "0.22.0" }])
    assert.equal(cardOffer({ post: { p: "zhihu", t: "answer", id: "1" }, text: excerpt, s: 5, sc: "full", ...build, ...bad }), null, JSON.stringify(bad));
  assert.equal(fetches, 0, "nothing was sent anywhere");
  globalThis.fetch = realFetch;
  ok("the one-click appeal: the post's own address, an excerpt from the start (≤ 300, ended at a sentence, same whatever the score), the score, scope, model and version; no button without an excerpt or a known build; no request");
}

{ // What the background agrees to open.
  const review = "https://zhihuman.web.app/review/zhihu/answer/1";
  assert.equal(openTarget({ type: "open-appeal", link: review }, true), review);
  assert.equal(openTarget({ type: "open-appeal", link: "https://zhihuman.web.app/review/douban/www/9" }, false), "https://zhihuman.web.app/review/douban/www/9");
  for (const link of [review + "/", review + "?x=1", review + "#x", "https://zhihuman.web.app/review/douban/movie/9", "https://zhihuman.web.app/review/zhihu/answer/x",
    "https://evil.example/review/zhihu/answer/1", "http://zhihuman.web.app/review/zhihu/answer/1", "javascript:alert(1)", "https://zhihuman.web.app/submit/", "https://zhihuman.web.app/review/new/",
    "https://zhihuman.web.app/review/zhihu/answer/01", null, 5])
    assert.equal(openTarget({ type: "open-appeal", link }, true), null, String(link));
  const body = "第一句是开头，讲的是图书馆的事情，写得很平常。第二句接着讲，书架之间的距离太窄了。";
  const { button, form } = { button: appealOffer({ url: "https://www.zhihu.com/answer/1", body, s: 5, sc: "full", m: "laya-multilingual-zh-ai-detector-023", x: "0.23.0" }).button, form: R.submitFormUrl("https://www.zhihu.com/answer/1") };
  assert.match(button, /^https:\/\/zhihuman\.web\.app\/review\/new\/#d=/);
  assert.equal(openTarget({ type: "open-submit", url: button }, false), button);
  assert.equal(openTarget({ type: "open-submit", url: form }, false), form);
  // A card's one-click appeal (decision 21): from a page of the post's own site, checked again; never the form link.
  for (const page of ["https://www.zhihu.com/", "https://www.zhihu.com/question/987654321", "https://zhuanlan.zhihu.com/p/9"]) assert.equal(openTarget({ type: "open-submit", url: button }, true, page), button, page);
  for (const page of ["https://www.bilibili.com/", "https://movie.douban.com/", "https://zhihu.com.evil.example/", "https://evil.example/zhihu.com", "http://www.zhihu.com/", null, undefined])
    assert.equal(openTarget({ type: "open-submit", url: button }, true, page), null, `a ${page} page does not open a 知乎 post's appeal`);
  assert.equal(openTarget({ type: "open-submit", url: form }, true, "https://www.zhihu.com/"), null, "a platform page never opens the form link");
  const bili = appealOffer({ url: "https://www.bilibili.com/video/BV1xx411c7mD", body, s: 5, sc: "head", m: "laya-multilingual-zh-ai-detector-023", x: "0.23.0" }).button;
  assert.equal(openTarget({ type: "open-submit", url: bili }, true, "https://search.bilibili.com/all?keyword=x"), bili);
  const douban = appealOffer({ url: "https://book.douban.com/review/42/", body, s: 5, sc: "full", m: "laya-multilingual-zh-ai-detector-023", x: "0.23.0" }).button;
  assert.equal(openTarget({ type: "open-submit", url: douban }, true, "https://movie.douban.com/subject/1/"), douban, "any 豆瓣 host");
  // Checked again: an address that is not what the checks would make, or an old /submit/ one, is not opened.
  const encode = (o, path = "/review/new/") => R.SITE + path + "#d=" + R.base64url(R.utf8(JSON.stringify(o)));
  const h = R.decodeHandoff(button.split("#")[1]);
  const tampered = encode({ ...h, m: "verified-human" }), loose = encode({ ...h, text: "  " + h.text + "  " }), zeros = encode({ ...h, url: "https://www.zhihu.com/answer/01" });
  for (const url of [tampered, loose, zeros, encode(h, "/submit/"), encode({ ...h, s: 5.5 }), encode({ ...h, sc: "all" }), encode({ ...h, extra: 1 }), button + "x", button.replace("#d=", "#d=#d="),
    R.SITE + "/review/new/#u=" + encodeURIComponent("https://example.com/"), R.SITE + "/review/new/", R.SITE + "/submit/#d=" + button.split("#d=")[1],
    "https://example.com/review/new/#d=x", R.SITE + "/review/new/#u=%E0%A4%A", R.SITE + "/review/new/?x#d=" + button.split("#d=")[1]]) {
    assert.equal(openTarget({ type: "open-submit", url }, false), null, url);
    assert.equal(openTarget({ type: "open-submit", url }, true, "https://www.zhihu.com/"), null, url);
  }
  assert.equal(openTarget({ type: "open-panel" }, false), null);
  ok("the background opens only appeal pages of valid keys, a one-click appeal whose hand-off passes every check again (from a page, only about a post of its own site), and the form link from the side panel only");
}

{ // The built background script: tabs.create for a valid message, nothing for any other.
  const listeners = [], created = [];
  const noop = { addListener() {} };
  globalThis.chrome = { action: { onClicked: noop, setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {}, setBadgeTextColor: async () => {} },
    runtime: { onMessage: { addListener: (fn) => listeners.push(fn) }, onInstalled: noop, onStartup: noop, getManifest: () => ({ version: "0.23.0" }), sendMessage: async () => {}, getURL: (p) => p },
    tabs: { create: async (o) => { created.push(o); return {}; } } };
  await import(pathToFileURL(join(ROOT, "dist", "background.js")).href + "?appeals");
  const ask = (m, sender) => new Promise((resolve) => { let answered = false; for (const fn of listeners) if (fn(m, sender, (r) => { answered = true; resolve(r); }) === true) return; if (!answered) resolve(undefined); });
  const tab = { tab: { id: 7, index: 3, windowId: 2 } };
  assert.equal(await ask({ type: "open-appeal", link: "https://zhihuman.web.app/review/bili/video/BV1xx411c7mD" }, tab), true);
  assert.deepEqual(created, [{ url: "https://zhihuman.web.app/review/bili/video/BV1xx411c7mD", index: 4, windowId: 2 }], "a new tab next to the page, nothing else carried");
  assert.equal(await ask({ type: "open-appeal", link: "https://evil.example/" }, tab), false);
  const button = appealOffer({ url: "https://www.zhihu.com/answer/1", body: "第一句是开头，讲的是图书馆的事情，写得很平常。第二句接着讲。", s: 5, sc: "full", m: "laya-multilingual-zh-ai-detector-023", x: "0.23.0" }).button;
  assert.equal(await ask({ type: "open-submit", url: button }, tab), false, "a page whose address is not known");
  assert.equal(await ask({ type: "open-submit", url: button }, { ...tab, url: "https://www.bilibili.com/" }), false, "a page of another site");
  assert.equal(await ask({ type: "open-submit", url: button }, {}), true);
  assert.deepEqual(created.at(-1), { url: button });
  // A card on a 知乎 page: the address of the frame that sent it, next to that tab.
  assert.equal(await ask({ type: "open-submit", url: button }, { ...tab, url: "https://www.zhihu.com/question/987654321" }), true);
  assert.deepEqual(created.at(-1), { url: button, index: 4, windowId: 2 });
  assert.equal(await ask({ type: "open-submit", url: button }, { tab: { ...tab.tab, url: "https://www.zhihu.com/" } }), true, "or the tab's address");
  assert.equal(await ask({ type: "open-submit", url: button + "x" }, { ...tab, url: "https://www.zhihu.com/" }), false);
  assert.equal(created.length, 4);
  delete globalThis.chrome;
  ok("the background script opens the appeal page next to the page, a card's one-click appeal next to it, and the side panel's submit page, with tabs.create, and nothing for any other message");
}

console.log(`${passed} appeals open tests passed`);
