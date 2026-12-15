// What the extension opens on the appeals board (spec 12.2, 12.3), in plain Node: the side panel's one-click appeal
// (src/appeal_offer.js), what the background agrees to open, and the built background script doing it with
// tabs.create. Run after `npm run build`.
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { appealOffer, openTarget } from "../src/appeal_offer.js";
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
  assert.match(o.button, /^https:\/\/zhihuman\.web\.app\/submit\/#d=[A-Za-z0-9_-]+$/);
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
  assert.deepEqual(none, { key: "zhihu:article:42", post: { p: "zhihu", t: "article", id: "42" }, review: "https://zhihuman.web.app/review/zhihu/article/42", button: null, form: "https://zhihuman.web.app/submit/#u=" + encodeURIComponent("https://zhuanlan.zhihu.com/p/42") });
  // A build the board does not take, a score that is no score, an address that is no post: nothing to open.
  assert.equal(appealOffer({ url: "https://www.zhihu.com/answer/1", body, s: 82, sc: "full", m: "verified-human", x: "0.23.0" }).button, null);
  assert.equal(appealOffer({ url: "https://www.zhihu.com/answer/1", body, s: 82, sc: "full", m: build.m, x: "0.22.9" }).button, null);
  assert.equal(appealOffer({ url: "https://www.zhihu.com/answer/1", body, s: 82.5, sc: "full", ...build }).button, null);
  assert.equal(appealOffer({ url: "https://www.zhihu.com/answer/1", body, s: 82, sc: "all", ...build }).button, null);
  for (const url of ["https://www.zhihu.com/question/1", "https://b23.tv/abc", "https://example.com/a", "https://www.douban.com/note/42/", null]) assert.equal(appealOffer({ url, body, s: 1, sc: "full", ...build }), null, String(url));
  // The URL is bounded: the excerpt by the rules, the whole well inside what a tab's address takes.
  const long = appealOffer({ url: "https://www.zhihu.com/answer/1", body: "很".repeat(299) + "。" + "长".repeat(5000), s: 100, sc: "full", ...build });
  assert.ok(long.button.length < 3000, `${long.button.length} characters`);
  assert.equal(fetches, 0, "nothing was sent anywhere");
  globalThis.fetch = realFetch;
  ok("the one-click appeal: the post's own address, an excerpt from the start (≤ 300, ended at a sentence, same whatever the score), the score, scope, model and version; no button without an excerpt or a known build; no request");
}

{ // What the background agrees to open.
  const review = "https://zhihuman.web.app/review/zhihu/answer/1";
  assert.equal(openTarget({ type: "open-appeal", link: review }, true), review);
  assert.equal(openTarget({ type: "open-appeal", link: "https://zhihuman.web.app/review/douban/www/9" }, false), "https://zhihuman.web.app/review/douban/www/9");
  for (const link of [review + "/", review + "?x=1", review + "#x", "https://zhihuman.web.app/review/douban/movie/9", "https://zhihuman.web.app/review/zhihu/answer/x",
    "https://evil.example/review/zhihu/answer/1", "http://zhihuman.web.app/review/zhihu/answer/1", "javascript:alert(1)", "https://zhihuman.web.app/submit/", null, 5])
    assert.equal(openTarget({ type: "open-appeal", link }, true), null, String(link));
  const body = "第一句是开头，讲的是图书馆的事情，写得很平常。第二句接着讲，书架之间的距离太窄了。";
  const { button, form } = { button: appealOffer({ url: "https://www.zhihu.com/answer/1", body, s: 5, sc: "full", m: "laya-multilingual-zh-ai-detector-023", x: "0.23.0" }).button, form: R.submitFormUrl("https://www.zhihu.com/answer/1") };
  assert.equal(openTarget({ type: "open-submit", url: button }, false), button);
  assert.equal(openTarget({ type: "open-submit", url: form }, false), form);
  assert.equal(openTarget({ type: "open-submit", url: button }, true), null, "a platform page never opens the submit page");
  const tampered = R.SITE + "/submit/#d=" + R.base64url(R.utf8(JSON.stringify({ v: 1, url: "https://www.zhihu.com/answer/1", text: body, s: 5, sc: "full", m: "verified-human", x: "0.23.0" })));
  for (const url of [tampered, button + "x", R.SITE + "/submit/#u=" + encodeURIComponent("https://example.com/"), R.SITE + "/submit/", "https://example.com/submit/#d=x", R.SITE + "/submit/#u=%E0%A4%A"])
    assert.equal(openTarget({ type: "open-submit", url }, false), null, url);
  assert.equal(openTarget({ type: "open-panel" }, false), null);
  ok("the background opens only appeal pages of valid keys, and (from the side panel only) a submit page whose hand-off passes every check");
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
  assert.equal(await ask({ type: "open-submit", url: button }, tab), false);
  assert.equal(await ask({ type: "open-submit", url: button }, {}), true);
  assert.deepEqual(created.at(-1), { url: button });
  assert.equal(created.length, 2);
  delete globalThis.chrome;
  ok("the background script opens the appeal page next to the page and the side panel's submit page, with tabs.create, and nothing for any other message");
}

console.log(`${passed} appeals open tests passed`);
