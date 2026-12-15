import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { appealsBoard, OFFLINE, useSite } from "./offline.mjs"; // nothing reaches a live website (the appeals list, a collector)
import { decodeHandoff, TEXT } from "../src/appeal_rules.js";

const opening = "影片用了持久而安静的铺垫，把人物的犹豫写得具体可信。";
const body = opening + "结尾有足够的余地去想象。".repeat(20);
const guest = '<div id="db-global-nav"><div class="top-nav-info"><a href="https://accounts.douban.com/passport/login">登录/注册</a></div></div>';
const member = '<div id="db-global-nav"><div class="top-nav-info">我的账号</div></div>';
const comments = '<div id="comments">这是另一位读者的文字。' + "回复".repeat(200) + '</div>';
const review = (text, nav = guest, extra = "") => `${nav}<div id="content"><h1><span property="v:summary">测试长评</span></h1><div id="link-report">
  <div class="review-content">${extra}<p id="opening">${text}</p></div></div>${comments}</div>`;
const foldedReview = (localBody) => `${guest}<div id="content"><h1>折叠的长评</h1><div id="link-report">
  <div class="short-content">${opening}</div><button id="unfold">展开全文</button>
  <div class="review-content" hidden><p>${localBody}</p></div></div>${comments}</div>`;
const topic = (nav) => `${nav}<div id="content"><h1>测试主帖</h1><div class="topic-doc">
  <p class="topic-author">发帖人</p><div class="topic-richtext"><p id="topic-text">${body}</p></div></div>${comments}</div>`;
const exclude = `<blockquote>${opening}</blockquote><span style="display:none">隐藏内容</span><span aria-hidden="true">辅助副本</span>`;
const movie = "https://movie.douban.com/review/101/?from=fixture";
const book = "https://book.douban.com/review/102/";
const music = "https://music.douban.com/review/103/";
const group = "https://www.douban.com/group/topic/104/?start=25";
const privateGroup = "https://www.douban.com/group/topic/105/";
const short = "https://book.douban.com/review/106/";
const folded = "https://movie.douban.com/review/107/";
const foldedLocal = "https://movie.douban.com/review/109/";
const shortMovie = "https://movie.douban.com/review/110/";
const privateBook = "https://book.douban.com/review/111/";
const list = "https://movie.douban.com/subject/108/reviews";
const pages = new Map([
  [movie, review(body, guest, exclude)],
  [book, review(body, member)],
  [privateBook, review(body, member, '<div class="note-private"></div>')],
  [music, review(body)],
  [group, topic(guest)],
  [privateGroup, topic(member)],
  [short, review("字".repeat(199), guest, `<blockquote>${body}</blockquote>`)],
  [folded, foldedReview("")],
  [foldedLocal, foldedReview(body)],
  [shortMovie, review("字".repeat(199))],
  [list, review(body)],
]);

// The appeals list's switch is on (a stand-in on the loopback): a review's one-click appeal shows where it may.
const board = await appealsBoard({ submit: true });
const scratch = mkdtempSync(join(tmpdir(), "zhihuman-douban-"));
const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
try {
  cpSync(new URL("../dist/", import.meta.url), scratch, { recursive: true });
  useSite(scratch, board.site);
  // 「切换页面时自动检测」 asks for every site; a headless browser cannot answer the prompt, so it is granted here.
  const mf = JSON.parse(readFileSync(join(scratch, "manifest.json"), "utf8"));
  mf.host_permissions = [...new Set([...mf.host_permissions, ...mf.optional_host_permissions])]; delete mf.optional_host_permissions;
  writeFileSync(join(scratch, "manifest.json"), JSON.stringify(mf));
  writeFileSync(join(scratch, "models", "model_manifest.json"), '{"files":[]}');
  writeFileSync(join(scratch, "worker.js"), String.raw`
    self.onmessage = ({ data: m }) => {
      if (m.type === "init") {
        postMessage({ type: "ready", modelName: "fixture", info: { backend: "wasm", threads: 1, loadMs: 0 },
          aiThreshold: 0.5, tokenThreshold: 0.5, strongThreshold: 0.9 });
      } else if (m.type === "score") {
        if (m.notifyStart) postMessage({ type: "started", job: m.job });
        m.chunks.forEach((text, index) => {
          const end = text.includes("。") ? text.indexOf("。") + 1 : text.length;
          postMessage({ type: "chunk", job: m.job, index, ms: 1,
            result: { bodyTokens: text.length, pAi: 0.6, proportion: 0.3, sentences: [{ s: 0, e: end, mean: 0.98 }] } });
        });
        postMessage({ type: "done", job: m.job });
      }
    };
  `);
  const id = await browser.installExtension(scratch);
  const extension = (await browser.extensions()).get(id);
  const welcome = await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/welcome.html`);
  await (await welcome.asPage()).close();

  const page = await browser.newPage();
  const headingBadge = "#content h1 > .zh-douban-badge";
  const waitForBadge = (state, label) => page.waitForFunction((selector, state, label) => {
    const badge = document.querySelector(selector);
    return badge?.dataset.state === state && (!label || badge.textContent === label);
  }, { timeout: 5000 }, headingBadge, state, label ?? "");
  const extraRequests = [];
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    const html = pages.get(r.url());
    if (!html) return r.abort();
    if (!r.isNavigationRequest()) extraRequests.push(r.url());
    return r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: `<!doctype html>${html}` });
  });
  await page.goto(movie);
  await waitForBadge("done");
  assert.match(await page.$eval(headingBadge, (badge) => badge.title), /正文（\d+ 字）/);
  assert.equal(await page.$$(".zh-douban-badge").then((badges) => badges.length), 1);
  await extension.triggerAction(page);
  const panel = await (await browser.waitForTarget((t) => t.url() === `chrome-extension://${id}/sidepanel.html`)).asPage();
  await panel.waitForSelector("#model-box[hidden]");

  const waitForResult = (label) => panel.waitForFunction((label) => document.body.dataset.state === "done"
    && window.__zhAiDetect.job?.sourceLabel === label, { timeout: 5000 }, label);
  const waitForNotice = (text) => panel.waitForFunction((text) => document.body.dataset.state === "done"
    && document.querySelector("#status").textContent.includes(text) && !window.__zhAiDetect.job, { timeout: 5000 }, text);
  const visit = async (url) => { await page.goto(url); await extension.triggerAction(page); };
  const analysed = () => panel.evaluate(() => window.__zhAiDetect.lastInput.paragraphs.join("\n"));
  const hasHighlight = () => [...(CSS.highlights.get("zh-ai-strong") ?? [])].some((r) => r.startContainer.parentElement.id === "opening");

  await panel.click("#btn-page");
  await waitForResult("豆瓣影视长评正文");
  assert.equal(await analysed(), body);
  assert.equal(await panel.evaluate(() => window.__zhAiDetect.job.title), "测试长评");
  await panel.waitForFunction(() => window.__zhAiDetect.job?.hl.some(Boolean), { timeout: 5000 });
  assert.deepEqual(await panel.evaluate(() => window.__zhAiDetect.job.hl), [{ found: 1, missed: 0 }]);
  assert.equal(await page.evaluate(hasHighlight), false);
  // The address the side panel's appeal parts are about (the GitHub request form is gone with the allowlist).
  assert.equal(await panel.evaluate(() => window.__zhAiDetect.job.url), "https://movie.douban.com/review/101/");
  await panel.click("#opt-hl");
  assert.equal(await panel.$eval("#opt-hl", (el) => el.checked), true);
  await page.waitForFunction(hasHighlight, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => [...CSS.highlights.get("zh-ai-strong")].map((r) => r.startContainer.parentElement.id)), ["opening"]);
  await page.$eval("#content h1", (title) => {
    window.originalTitleBadge = title.querySelector(".zh-douban-badge");
    const next = title.cloneNode(true);
    next.style.width = "180px";
    next.firstElementChild.textContent = "这条很长的长评标题用来确认换行之后标题文字和检测标签还是可以一起阅读";
    title.replaceWith(next);
  });
  await page.waitForFunction((selector) => document.querySelector(selector) === window.originalTitleBadge
    && document.querySelectorAll(selector).length === 1, { timeout: 5000 }, headingBadge);
  const layout = await page.$eval("#content h1", (title) => {
    const range = document.createRange();
    range.selectNodeContents(title.firstElementChild);
    const badge = title.querySelector(".zh-douban-badge"), bounds = badge.getBoundingClientRect();
    const text = [...range.getClientRects()], heading = title.getBoundingClientRect();
    return {
      overlap: text.some((r) => r.left < bounds.right && r.right > bounds.left && r.top < bounds.bottom && r.bottom > bounds.top),
      wraps: text.length > 1,
      inHeading: bounds.left >= heading.left && bounds.right <= heading.right && bounds.bottom <= heading.bottom,
      position: getComputedStyle(badge).position,
    };
  });
  // Positioned only so that its appeal chip can stand beside it (static/badge-offer.css); it stays in the line.
  assert.deepEqual(layout, { overlap: false, wraps: true, inHeading: true, position: "relative" });
  console.log("A Douban film review gets one inline title badge, including after a narrow heading re-renders.");
  console.log("Douban film reviews score the visible review body and highlight its own sentences only.");

  for (const [url, label] of [[book, "豆瓣书评正文"], [music, "豆瓣乐评正文"], [group, "豆瓣小组主帖正文"]]) {
    await visit(url);
    if (url !== group) await waitForBadge("done");
    await waitForResult(label);
    assert.equal(await analysed(), body);
    // Signed in, a review is still public by its address (the owner's decision of 12-15): the panel and the title
    // badge both have the one-click appeal for it.
    if (url === book) {
      await panel.waitForSelector("#appeal-go:not([hidden])", { timeout: 5000 });
      assert.deepEqual(await panel.evaluate(() => [window.__zhAiDetect.job.url, ...["#appeal-seen", "#appeal-go", "#appeal-form"].map((s) => document.querySelector(s).hidden)]), [book, true, false, true]);
      await page.waitForSelector(`${headingBadge} > .zh-douban-offer`, { timeout: 5000 });
      assert.deepEqual(await page.$eval(`${headingBadge} > .zh-douban-offer`, (a) => [a.textContent, a.getAttribute("aria-label"), a.parentElement.dataset.zhSide]), ["申诉", TEXT.appealButton, "end"]);
      // The chip comes out on a hover, to the right of the badge, and opens the hand-off for the review's address.
      await page.hover(headingBadge);
      await page.waitForFunction((sel) => getComputedStyle(document.querySelector(sel)).visibility === "visible", { timeout: 2000 }, `${headingBadge} > .zh-douban-offer`);
      const opened = new Promise((resolve) => browser.once("targetcreated", (t) => resolve(t.url())));
      await page.click(`${headingBadge} > .zh-douban-offer`);
      const handoff = decodeHandoff((await opened).split("#")[1]);
      assert.deepEqual([handoff.url, body.startsWith(handoff.text)], ["https://book.douban.com/review/102/", true]);
      await page.bringToFront();
    }
  }
  // Signed in, on a review the page marks private: no address, and so no appeal entry anywhere.
  await visit(privateBook);
  await waitForBadge("done");
  await waitForResult("豆瓣书评正文");
  assert.deepEqual(await panel.evaluate(() => [window.__zhAiDetect.job.url, ...["#appeal-go", "#appeal-form"].map((s) => document.querySelector(s).hidden)]), [null, true, true]);
  assert.equal(await page.$(`${headingBadge} > .zh-douban-offer`), null);
  console.log("Douban book reviews, music reviews and the first post on a paginated group topic use their own scopes; a review signed in has its appeal entry in the panel and on its badge, unless the page marks it private.");

  await visit(short);
  await waitForNotice("字数不足（当前 199 字");
  await page.$eval("#opening", (el) => { el.textContent += "字"; });
  await panel.click("#btn-page");
  await waitForResult("豆瓣书评正文");
  assert.equal(await analysed(), "字".repeat(200));

  await visit(folded);
  await waitForBadge("hold", "展开后检测");
  await waitForNotice("请先在豆瓣展开全文");
  await page.evaluate((text) => {
    document.querySelector(".short-content").remove();
    document.querySelector("#unfold").remove();
    const review = document.querySelector(".review-content");
    review.querySelector("p").textContent = text;
    review.hidden = false;
  }, body);
  await waitForBadge("done");
  await panel.click("#btn-page");
  await waitForResult("豆瓣影视长评正文");
  assert.equal(await analysed(), body);

  await visit(foldedLocal);
  await waitForBadge("done");
  assert.equal(await page.$eval(".review-content", (el) => el.hidden), true);
  await visit(shortMovie);
  await waitForBadge("short", "字数不足");
  assert.match(await page.$eval(headingBadge, (badge) => badge.title), /当前 199 字/);
  console.log("Detail badges recognise local folded bodies, wait for unloaded text, and enforce the 200-character threshold.");

  await visit(list);
  await waitForNotice("检测标记显示在豆瓣的每条短评和长评旁");
  await visit(privateGroup);
  await waitForNotice("当前无法确认主帖公开");
  await page.$eval("#topic-text", (el) => getSelection().selectAllChildren(el));
  await panel.click("#btn-page");
  await waitForResult("页面选中的文字");
  assert.equal(await analysed(), body);
  assert.deepEqual(extraRequests, []);
  console.log("Douban keeps manual page detection scoped to single posts and reviews. Selection still works.");

  // 「切换页面时自动检测」: a single review is read by itself, with its result and appeal entry; a list page is not.
  await panel.click("#opt-follow");
  await panel.waitForFunction(() => document.querySelector("#opt-follow").checked);
  await page.goto(music);
  await waitForResult("豆瓣乐评正文");
  await panel.waitForSelector("#appeal-go:not([hidden])", { timeout: 5000 });
  assert.equal(await panel.evaluate(() => window.__zhAiDetect.job.url), music);
  await page.goto(list);
  await waitForNotice("检测标记显示在豆瓣的每条短评和长评旁");
  console.log("With automatic detection on, a Douban review page is scored in the panel by itself, with its appeal entry; a list page only says where its marks are.");
} finally {
  await browser.close();
  rmSync(scratch, { recursive: true, force: true });
  await board.close();
}
