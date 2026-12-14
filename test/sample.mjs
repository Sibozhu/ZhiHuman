// What a card says about itself for the optional statistics (src/sample.js), read from real elements in Chrome.
// The cards are made up: they carry the vote markup the selectors in sample.js look for, not a copy of any site.
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import puppeteer from "puppeteer";

const code = buildSync({ entryPoints: ["src/sample.js"], bundle: true, write: false, format: "iife", globalName: "Sample" }).outputFiles[0].text;
const button = (text) => `<button class="VoteButton VoteButton--up"><span>\u200b<svg width="10" height="10"></svg></span>${text}</button>`;
const zhihu = (inner, title = "社区图书馆") => `<div class="ContentItem AnswerItem"><h2 class="ContentItem-title">${title}</h2>${inner}</div>`;
// [what the card shows, the card, the count that is recorded]
const cases = [
  ["a plain count", zhihu(button("赞同 12")), 12],
  ["thousands separators", zhihu(button("赞同 1,234")), 1234],
  ["ten thousands with a decimal", zhihu(button("赞同 1.2 万")), 12000],
  ["ten thousands, whole", zhihu(button("赞同 3万")), 30000],
  ["a decimal that is not exact in binary", zhihu(button("赞同 1.1 万")), 11000],
  ["a count of zero in the button", zhihu(button("赞同 0")), 0],
  ["a count of zero in the page's metadata", zhihu(`<meta itemprop="upvoteCount" content="0">${button("赞同")}`), 0],
  ["the metadata's exact count rather than the rounded one beside it", zhihu(`<meta itemprop="upvoteCount" content="12345">${button("赞同 1.2 万")}`), 12345],
  ["a button with no count", zhihu(button("赞同")), null],
  ["no vote element", zhihu("<p>正文</p>"), null],
  ["an open-ended count", zhihu(button("赞同 10万+")), null],
  ["a decimal without a unit", zhihu(button("赞同 1.5")), null],
  ["letters for thousands, which none of the supported sites is known to write", zhihu(button("1.2k")), null],
  ["a video's likes in ten thousands", `<div><h1 class="video-title">游戏实况</h1><span class="video-like-info">1.2万</span></div>`, 12000],
  ["a video nobody liked yet", `<div><h1 class="video-title">游戏实况</h1><span class="video-like-info">点赞</span></div>`, null],
  ["a review's useful count of zero", `<div><h2>影评</h2><span class="vote-up"><span class="vote-count">0</span></span></div>`, 0],
  ["a review's useful count", `<div><h2>影评</h2><span class="up-count">有用 7</span></div>`, 7],
];

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><meta charset="utf-8">${cases.map(([, html], i) => `<section id="c${i}">${html}</section>`).join("")}`);
  await page.addScriptTag({ content: code });
  const got = await page.evaluate((n) => Array.from({ length: n }, (_, i) => Sample.metadata("answer:12345", document.querySelector(`#c${i}`).firstElementChild, 37, "collapsed")), cases.length);
  for (const [i, [what, , likes]] of cases.entries()) {
    assert.ok(got[i], `${what}: a sample is made`);
    assert.strictEqual(got[i].likes, likes, what);
  }
  assert.deepEqual(got[2], { type: "answer", id: "12345", likes: 12000, score: 37, topic: "图书", action: "collapsed" });
  assert.equal(got[13].topic, "游戏"); assert.equal(got[15].topic, "未分类");
  // A card that has left the page, or a key that is not a public identifier, gives nothing.
  assert.deepEqual(await page.evaluate(() => {
    const card = document.querySelector("#c0").firstElementChild, gone = card.cloneNode(true);
    return [Sample.metadata("answer:12345", gone, 37, "collapsed"), Sample.metadata("answer:not-a-number", card, 37, "collapsed"), Sample.metadata(null, card, 37, "collapsed")];
  }), [null, null, null]);
  console.log(`Like counts: ${cases.length} cards read; 万 is understood, zero stays zero, and a count that cannot be read is unknown.`);
} finally { await browser.close(); }
