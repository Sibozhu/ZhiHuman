// Test per-answer messaging and badge layout in Chrome without downloading a model.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import puppeteer from "puppeteer";
import { questionRoute } from "../src/zhihu_cards.js";
import { answerHtml, answerParagraphs, answers, questionHtml, questionUrl } from "./question-fixture.mjs";

// Every listing of a question's answers is a question page, whatever its sort order.
for (const [path, want] of [["/question/529098791", "question"], ["/question/529098791/", "question"], ["/question/529098791/answers/updated", "question"],
  ["/question/529098791/answer/123", "answer"], ["/question/529098791/answer/123/", "answer"], ["/people/someone/answers", null], ["/", null]]) {
  assert.equal(questionRoute(path), want, path);
}

const bundle = (name) => readFileSync(new URL(`../dist/${name}`, import.meta.url), "utf8");
const later = { ...answers[1], id: 204, name: "稍后加载" };
const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1040, height: 800 });
  await page.setRequestInterception(true);
  page.on("request", (r) => r.url() === questionUrl
    ? r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: questionHtml() }) : r.abort());
  await page.goto(questionUrl);
  await page.evaluate(() => {
    const scores = window.fixtureScores = [];
    window.details=[];
    let listener;
    const port = {
      onMessage: { addListener(fn) { listener = fn; queueMicrotask(() => fn({ type: "hello", enabled: true, research:true })); } },
      onDisconnect: { addListener() {} },
      postMessage(message) {
        if(message.type==="research") window.details.push(message.sample);
        if (message.type === "detail") {
          // The reader asked for a card's sentences: flag its first two.
          const flagged = message.paragraphs.join("").match(/[^。！？]+[。！？]/g).slice(0, 2).map((text) => ({ text, level: "weak" }));
          const result = { pct: 30, pAi: 0.3, aiThr: 0.5, chars: 200, weakChars: 60, strongChars: 0, sents: 5, flagged: 2, strong: 0, level: "some" };
          queueMicrotask(() => listener({ type: "detail", key: message.key, result, flagged }));
          return;
        }
        if (message.type !== "score") return;
        scores.push(message);
        // The panel found 202 on the reviewed allowlist, and 201's author reviewed only up to an earlier date.
        if (message.key === "answer:202") { queueMicrotask(() => listener({ type: "allow", key: message.key, mode: "verified", text: "这篇内容已人工核验为人写", link: "https://site/allowlist/#x" })); return; }
        if (message.key === "answer:201") queueMicrotask(() => listener({ type: "allow", key: message.key, mode: "noted", text: "作者已人工核验,但这篇较新" }));
        const pct = Number(message.key.split(":")[1]) - 200;
        const result = { pct, pAi: 0.3, aiThr: 0.5, chars: 200, weakChars: 2 * pct, strongChars: 0, sents: 5, flagged: 1, strong: 0, level: "clear" };
        queueMicrotask(() => listener({ type: "result", key: message.key, result }));
      },
    };
    chrome.runtime = { id: "fixture", connect: () => port, onMessage: { addListener() {} } };
  });
  await page.addStyleTag({ content: bundle("zhihu_feed.css") });
  for (const name of ["zhihu_main.js", "zhihu_feed.js", "extract.js"]) await page.addScriptTag({ content: bundle(name) });
  await page.waitForFunction(() => document.querySelectorAll('.zhai-answer-badge-row > .zhai-badge[data-state="done"], .zhai-answer-badge-row > .zhai-badge[data-state="verified"]').length === 2);
  assert.equal(await page.$eval('[name="203"] .zhai-badge', (b) => b.textContent), "字数不足");
  assert.deepEqual(await page.evaluate(()=>window.details.map(d=>[d.type,d.id,d.score])),[["answer","201",1]]);
  const verified = await page.$eval('[name="202"] .zhai-badge', (b) => ({ state: b.dataset.state, text: b.textContent, tip: b.title, bar: getComputedStyle(b.querySelector(".zhai-bar")).display, mark: getComputedStyle(b.querySelector(".zhai-num"), "::before").content }));
  assert.deepEqual(verified, { state: "verified", text: "已核验", tip: "这篇内容已人工核验为人写\n核验名单:https://site/allowlist/#x", bar: "none", mark: '"✓"' });
  const noted = await page.$eval('[name="201"] .zhai-badge', (b) => ({ state: b.dataset.state, allow: b.dataset.allow, tip: b.title, mark: getComputedStyle(b.querySelector(".zhai-num"), "::after").content }));
  assert.equal(noted.state, "done"); assert.equal(noted.allow, "noted"); assert.equal(noted.mark, '"✓"');
  assert.match(noted.tip, /有 AI 信号不等于确定是 AI 写的。\n作者已人工核验,但这篇较新\n展开全文时会高亮有 AI 信号的句子,也可以点这里。$/);
  assert.deepEqual(await page.evaluate(() => window.fixtureScores.map((m) => m.meta)),
    [{ author: "writer-201", published: "2021-03-01T10:00:00.000Z" }, { author: "writer-202", published: "2021-03-02T10:00:00.000Z" }]);
  const first = await page.evaluate(() => Object.fromEntries(window.fixtureScores.map((m) => [m.key, m.paragraphs.join("\n")])));
  assert.deepEqual(first, Object.fromEntries(answers.slice(0, 2).map((a) => [`answer:${a.id}`, a.text])));
  const extract = () => page.evaluate(() => window.__zhAiDetectPage.extract());
  let out = await extract();
  assert.equal(out.listKind, "question");
  assert.equal(out.list, 3);
  assert.deepEqual(out.paragraphs, []);
  console.log("Question route scores two title-less answers separately and skips the short one.");
  console.log("A reviewed answer shows 已核验 without a score, and a reviewed author's newer answer keeps its score with a note.");

  for (const width of [1040, 360]) {
    await page.setViewport({ width, height: 800 });
    const layout = await page.$eval('[name="201"]', (card) => {
      const follow = card.querySelector(".FollowButton");
      const button = follow.getBoundingClientRect();
      const author = card.querySelector(".ContentItem-meta").getBoundingClientRect();
      const badge = card.querySelector(".zhai-badge").getBoundingClientRect();
      return {
        belowAuthor: badge.top >= Math.max(button.bottom, author.bottom),
        rightAligned: Math.abs(badge.right - author.right) < 1,
        followReceivesClicks: follow.contains(document.elementFromPoint(button.x + button.width / 2, button.y + button.height / 2)),
      };
    });
    assert.deepEqual(layout, { belowAuthor: true, rightAligned: true, followReceivesClicks: true }, `question layout at ${width}px`);
  }
  await page.$eval(".FollowButton", (button) => button.addEventListener("click", () => { button.textContent = "已关注"; }));
  await page.click(".FollowButton");
  assert.equal(await page.$eval(".FollowButton", (button) => button.textContent), "已关注");
  console.log("The answer badge is right-aligned below the author at desktop and narrow widths. The follow button receives a click.");

  await page.setViewport({ width: 1040, height: 800 });
  await page.evaluate((html) => {
    document.querySelector(".answers").insertAdjacentHTML("beforeend", `<div style="height:2400px"></div>${html}`);
    document.querySelector('meta[content$="/204"]').parentElement.id = "later-answer";
  }, answerHtml(later, { loading: true, metadataOnly: true }));
  await page.waitForSelector("#later-answer .zhai-badge");
  await page.$eval("#later-answer", (a) => a.scrollIntoView());
  assert.equal(await page.$eval("#later-answer .zhai-badge", (b) => b.dataset.state), "idle");
  await page.$eval("#later-answer .RichText", (body, html) => { body.innerHTML = html; }, answerParagraphs(later.text));
  await page.waitForSelector('#later-answer .zhai-badge[data-state="done"]');
  assert.equal(await page.$eval("#later-answer .zhai-badge", (b) => b.textContent), "4% AI");
  assert.equal(await page.evaluate(() => window.fixtureScores.filter((m) => m.key === "answer:204").length), 1);
  console.log("A newly loaded answer is detected after scrolling and hydration, using its answer URL as the key.");

  await page.evaluate(() => history.pushState(null, "", `${location.pathname}/answer/201`));
  assert.equal((await extract()).list, 4);
  await page.evaluate(() => {
    const range = new Range();
    range.selectNodeContents(document.querySelector('[name="201"] .RichText'));
    getSelection().addRange(range);
  });
  out = await extract();
  assert.equal(out.source, "selection");
  assert.equal(out.paragraphs.join("\n"), answers[0].text);
  console.log("An answer permalink with more responses still uses per-answer mode, and selections take priority.");

  await page.evaluate(() => {
    getSelection().removeAllRanges();
    history.pushState(null, "", "/");
    window.scrollTo(0, 0);
    for (const [id, title] of [[201, "图书馆"], [202, "一个很长的推荐页标题".repeat(8) + "UnbrokenWord".repeat(15)]]) {
      const heading = document.createElement("h2");
      heading.className = "ContentItem-title";
      const wrapper = document.createElement("div");
      const link = document.createElement("a");
      link.href = `/question/987654321/answer/${id}`;
      link.textContent = title;
      wrapper.append(link);
      heading.append(wrapper);
      document.querySelector(`[name="${id}"]`).prepend(heading);
    }
  });
  await page.waitForSelector('[name="202"] .ContentItem-title > .zhai-badge');
  const measureTitle = (id) => page.$eval(`[name="${id}"] .ContentItem-title`, (title) => {
    const range = new Range();
    range.selectNodeContents(title.querySelector("a"));
    const lines = [...range.getClientRects()];
    const badge = title.querySelector(".zhai-badge").getBoundingClientRect();
    return {
      rightAligned: Math.abs(badge.right - title.getBoundingClientRect().right) < 1,
      overlapsText: lines.some((r) => r.left < badge.right && r.right > badge.left && r.top < badge.bottom && r.bottom > badge.top),
      wraps: lines.length > 1,
      nearTop: badge.top - title.getBoundingClientRect().top <= 8,
      belowTitle: badge.top >= lines.at(-1).bottom,
    };
  });
  assert.deepEqual(await measureTitle(201), { rightAligned: true, overlapsText: false, wraps: false, nearTop: true, belowTitle: false });
  assert.deepEqual(await measureTitle(202), { rightAligned: true, overlapsText: false, wraps: true, nearTop: true, belowTitle: false });
  assert.equal(await page.$$('[name="202"] .zhai-answer-badge-row').then((rows) => rows.length), 0);
  await page.setViewport({ width: 300, height: 800 });
  assert.deepEqual(await measureTitle(201), { rightAligned: true, overlapsText: false, wraps: false, nearTop: true, belowTitle: false });
  assert.deepEqual(await measureTitle(202), { rightAligned: true, overlapsText: false, wraps: true, nearTop: false, belowTitle: true });
  console.log("Feed badges stay top-right beside short and long titles. On a narrow card, the badge wraps below the title.");

  // Highlights requested on a collapsed feed card, then 阅读全文. The page's own helper hands over the full
  // body, as zhihu's React props do; the expanded body is then mounted twice with the same text, as React
  // does when it re-renders the content after expanding. Ranges over the first copy collapse onto its
  // parent and must not be taken for highlights that are still shown.
  await page.setViewport({ width: 1040, height: 800 });
  const fullBody = answerParagraphs(answers[0].text);
  await page.evaluate((html) => {
    document.addEventListener("zhai:get", (ev) => {
      if (ev.target.getAttribute("name") !== "201") return;
      ev.stopImmediatePropagation();
      ev.target.dispatchEvent(new CustomEvent("zhai:got", { detail: JSON.stringify({ html, via: "html", truncated: false }) }));
    }, true);
    const card = document.querySelector('[name="201"]');
    window.fixtureBody = (expanded) => {
      const rich = document.createElement("div");
      rich.className = expanded ? "RichContent" : "RichContent is-collapsed";
      rich.innerHTML = expanded ? `<div class="RichContent-inner"><div class="RichText ztext" itemprop="text">${html}</div></div><button class="ContentItem-less">收起</button>`
        : `<div class="RichContent-inner"><span class="RichText ztext">读者小记：${card.querySelector(".RichText").textContent.slice(0, 15)}…</span><button class="ContentItem-more">阅读全文</button></div>`;
      card.querySelector(".RichContent").replaceWith(rich);
      rich.querySelector("button").addEventListener("click", () => {
        window.fixtureBody(!expanded);
        setTimeout(() => window.fixtureBody(!expanded), 600); // the second commit: same text, new nodes
      });
    };
    window.fixtureBody(false);
  }, fullBody);
  const marked = () => page.evaluate(() => {
    const card = document.querySelector('[name="201"]'), b = card.querySelector(".zhai-badge");
    const ranges = ["zhai-card-weak", "zhai-card-strong"].flatMap((name) => [...(CSS.highlights.get(name) ?? [])]);
    return { hl: b.dataset.hl, shown: b.dataset.hlShown, painted: ranges.filter((r) => !r.collapsed && card.contains(r.startContainer) && r.startContainer.nodeType === 3).map((r) => r.toString()) };
  });
  await page.click('[name="201"] .zhai-badge');
  await page.waitForFunction(() => document.querySelector('[name="201"] .zhai-badge').dataset.hl === "on" && document.querySelector('[name="201"] .zhai-badge').dataset.hlShown);
  assert.equal((await marked()).painted.length, 0);
  const flagged = answers[0].text.match(/[^。！？]+[。！？]/g).slice(0, 2);
  for (const step of ["阅读全文", "收起", "阅读全文"]) {
    await page.click(`[name="201"] .ContentItem-${step === "收起" ? "less" : "more"}`);
    await new Promise((r) => setTimeout(r, 1800));
    const now = await marked();
    if (step === "收起") { assert.equal(now.hl, "on"); continue; }
    assert.deepEqual(now, { hl: "on", shown: "2/2", painted: flagged }, `highlights after ${step}`);
  }
  await page.click('[name="201"] .zhai-badge');
  assert.deepEqual(await marked(), { hl: "", shown: "", painted: [] });
  assert.ok(await page.evaluate(()=>window.details.some(x=>x.id==="201" && x.action==="expanded")));
  console.log("Highlights requested on a collapsed feed card appear after 阅读全文, survive a re-render, 收起 and expanding again, and a second click removes them.");
  await page.evaluate((text) => {
    history.replaceState({}, "", "/people/example/answers");
    window.fixtureScores.length = 0;
    document.body.innerHTML = `<div class="ContentItem AnswerItem" data-zop='{"type":"answer","itemId":1900000000000000001}'>
      <div class="RichContent-inner">${text}</div></div>
      <div class="ContentItem ArticleItem"><meta itemprop="url" content="https://zhuanlan.zhihu.com/p/245">
      <div class="RichContent-inner">${text}</div></div>`;
  }, answers[0].text);
  await page.waitForFunction(() => window.fixtureScores.length === 2);
  assert.deepEqual(await page.evaluate(() => window.fixtureScores.map(m => m.key)), ["answer:1900000000000000001", "article:245"]);
  assert.equal((await extract()).list, 2);

  const column = await browser.newPage();
  await column.setRequestInterception(true);
  column.on("request", r => r.respond({ status: 200, contentType: "text/html; charset=utf-8",
    body: `<div class="Post-Main"><h1 class="Post-Title">文章标题</h1><div class="Post-RichText"><p>${answers[0].text}</p></div></div>` }));
  await column.goto("https://zhuanlan.zhihu.com/p/245");
  await column.evaluate(() => {
    let receive;
    const port = {
      onMessage: { addListener(fn) { receive = fn; fn({ type: "hello", enabled: true }); } },
      onDisconnect: { addListener() {} }, disconnect() {},
      postMessage(m) {
        if (m.type !== "score") return;
        window.requested = m;
        window.finish = () => receive({ type: "result", key: m.key, result: { pct: 12, pAi: .2, aiThr: .5, chars: 200, weakChars: 24, strongChars: 0 } });
        queueMicrotask(() => receive({ type: "result", key: m.key, partial: true, result: { pct: 22 } }));
      },
    };
    chrome.runtime = { id: "fixture", connect: () => port, onMessage: { addListener(fn) { window.message = fn; } } };
  });
  await column.addScriptTag({ content: bundle("zhihu_feed.js") });
  await column.waitForFunction(() => document.querySelector(".Post-Title .zhai-badge")?.textContent === "22% AI…");
  assert.equal(await column.evaluate(() => requested.key), "article:245");
  assert.equal(await column.evaluate(() => requested.paragraphs.join("")), answers[0].text.replace(/\s+/g, " ").trim());
  await column.evaluate(() => window.finish());
  assert.equal(await column.$eval(".Post-Title .zhai-badge", el => el.textContent), "12% AI");
  await column.evaluate(() => window.message({ type: "column-stop" }));
  assert.equal((await column.$$(".zhai-badge")).length, 0);
  console.log("Titleless cards, exact long IDs and Zhihu column preview, replacement and teardown passed.");
} finally { await browser.close(); }
