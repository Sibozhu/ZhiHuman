// Test per-answer messaging and badge layout in Chrome without downloading a model.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import puppeteer from "puppeteer";
import { questionRoute } from "../src/zhihu_cards.js";
import { answerHtml, answerParagraphs, answers, questionHtml, questionUrl } from "./question-fixture.mjs";
import { TEXT } from "../src/appeal_rules.js";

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
    window.posts = []; window.acts = []; window.sent = [];
    let listener;
    const port = {
      onMessage: { addListener(fn) { listener = fn; window.fixtureHost = fn; queueMicrotask(() => fn({ type: "hello", enabled: true, posts: true })); } },
      onDisconnect: { addListener() {} },
      postMessage(message) {
        if (message.type === "post") window.posts.push(message);
        if (message.type === "post-act") window.acts.push(message);
        if (message.type === "detail") {
          // The reader asked for a card's sentences: flag its first two.
          const flagged = message.paragraphs.join("").match(/[^。！？]+[。！？]/g).slice(0, 2).map((text) => ({ text, level: "weak" }));
          const result = { pct: 30, pAi: 0.3, aiThr: 0.5, chars: 200, weakChars: 60, strongChars: 0, sents: 5, flagged: 2, strong: 0, level: "some" };
          queueMicrotask(() => listener({ type: "detail", key: message.key, result, flagged }));
          return;
        }
        if (message.type !== "score") return;
        scores.push(message);
        const pct = Number(message.key.split(":")[1]) - 200;
        const result = { pct, pAi: 0.3, aiThr: 0.5, chars: 200, weakChars: 2 * pct, strongChars: 0, sents: 5, flagged: 1, strong: 0, level: "clear" };
        // A result the host already had is marked as such.
        queueMicrotask(() => listener({ type: "result", key: message.key, result, ...(window.fixtureCached === message.key ? { cached: true } : {}) }));
      },
    };
    chrome.runtime = { id: "fixture", connect: () => port, onMessage: { addListener() {} },
      sendMessage: (m) => { window.sent.push(m); return Promise.resolve(m.type === "wake"); } };
  });
  await page.addStyleTag({ content: bundle("zhihu_feed.css") });
  for (const name of ["zhihu_main.js", "zhihu_feed.js", "extract.js"]) await page.addScriptTag({ content: bundle(name) });
  await page.waitForFunction(() => document.querySelectorAll('.zhai-answer-badge-row > .zhai-badge[data-state="done"]').length === 2);
  assert.equal(await page.$eval('[name="203"] .zhai-badge', (b) => b.textContent), "字数不足");
  // What the page says about the answers that got a score, read from the fixture's own markup: no score, no text.
  // The short answer has no score, so nothing is said about it.
  const record = (id, day) => ({ type: "post", key: `answer:${id}`,
    page: { p: "zhihu", t: "answer", id: String(id), author: { id: `writer-${id}` }, at: Date.UTC(2021, 2, day, 10) / 1000, x: { question: "987654321" }, scope: "full", where: "list" } });
  assert.deepEqual(await page.evaluate(() => window.posts), [record(201, 1), record(202, 2)]);
  // No list stops a detection or labels a post any more: both answers are scored and say nothing of a review.
  for (const id of [201, 202]) {
    const b = await page.$eval(`[name="${id}"] .zhai-badge`, (b) => ({ state: b.dataset.state, allow: b.dataset.allow, tip: b.title, before: getComputedStyle(b.querySelector(".zhai-num"), "::before").content, after: getComputedStyle(b.querySelector(".zhai-num"), "::after").content }));
    assert.deepEqual({ ...b, tip: null, allow: b.allow ?? null }, { state: "done", allow: null, tip: null, before: "none", after: "none" }, `answer ${id}`);
    assert.match(b.tip, /有 AI 信号不等于确定是 AI 写的。\n展开全文时会高亮有 AI 信号的句子,也可以点这里。$/);
    assert.doesNotMatch(b.tip, /核验/);
  }

  // 「有人申诉」: the host says so in a message of its own after the score. The badge's one chip, shown on a hover or
  // the keyboard (static/badge-offer.css, part of the built zhihu_feed.css), which
  // changes nothing about the score, its colour or its bar; a click is handed to the extension, never followed
  // by the page, and is not the badge's own click (no sentences are asked for).
  const look = (sel) => page.$eval(sel, (b) => {
    const css = getComputedStyle(b), num = b.querySelector(".zhai-num");
    return { state: b.dataset.state, level: b.dataset.level, scope: b.dataset.scope, num: num.textContent, numColor: getComputedStyle(num).color, tip: b.title, label: b.getAttribute("aria-label"),
      weak: b.querySelector(".zhai-weak").style.width, strong: b.querySelector(".zhai-strong").style.width, color: css.color, bg: css.backgroundColor, border: css.borderColor, pressed: b.getAttribute("aria-pressed") };
  });
  const before = await look('[name="202"] .zhai-badge');
  const review = "https://zhihuman.web.app/review/zhihu/answer/202";
  await page.evaluate((link) => window.fixtureHost({ type: "appeal", key: "answer:202", link }), review);
  await page.waitForSelector('[name="202"] .zhai-badge > .zhai-appeal');
  assert.deepEqual(await look('[name="202"] .zhai-badge'), before, "the score, its colour and its bar are as without the appeal");
  assert.deepEqual(await page.$eval('[name="202"] .zhai-appeal', (a) => ({ tag: a.tagName, text: a.textContent, title: a.title, role: a.getAttribute("role"), href: a.getAttribute("href"), tab: a.tabIndex })),
    { tag: "SPAN", text: TEXT.appealed, title: TEXT.appealedTip, role: "link", href: null, tab: 0 });
  assert.equal(await page.$('[name="201"] .zhai-appeal'), null, "an answer nobody appealed has no link");
  const scoresBefore = await page.evaluate(() => window.fixtureScores.length);
  const asked = () => page.evaluate(() => window.sent.filter((m) => m.type !== "wake"));
  // Nothing of it on screen at rest; a hover brings it out beside the badge.
  const shown = () => page.$eval('[name="202"] .zhai-appeal', (a) => { const r = a.getBoundingClientRect(); return r.width > 0 && getComputedStyle(a).opacity === "1"; });
  assert.equal(await shown(), false, "「有人申诉」 is not on screen at rest");
  await page.hover('[name="202"] .zhai-badge');
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(await shown(), true, "a hover on the badge shows it");
  await page.click('[name="202"] .zhai-appeal');
  assert.deepEqual(await asked(), [{ type: "open-appeal", link: review }]);
  await page.focus('[name="202"] .zhai-appeal'); await page.keyboard.press("Enter");
  assert.deepEqual(await asked(), [{ type: "open-appeal", link: review }, { type: "open-appeal", link: review }]);
  assert.equal(await page.$eval('[name="202"] .zhai-badge', (b) => b.dataset.hl), "", "the click on the link is not a click on the badge");
  assert.equal(await page.evaluate(() => window.fixtureScores.length), scoresBefore);
  // A later message about the same card (a repaint, a new result) keeps the link; a message for a card that is not
  // there, or without a link, is ignored.
  await page.evaluate(() => { window.fixtureHost({ type: "appeal", key: "answer:999", link: "x" }); window.fixtureHost({ type: "appeal", key: "answer:201" }); });
  assert.equal(await page.$('[name="201"] .zhai-appeal'), null);
  assert.equal(await page.$$eval('[name="202"] .zhai-appeal', (a) => a.length), 1);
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
  console.log("Every answer is scored, whatever any list says. 「有人申诉」 is the badge's chip without changing its score, and its click goes to the extension.");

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

  // An answer's own address, with more answers listed below it (as 知乎 always shows them): that one answer, read
  // whole as a single post, so that the side panel shows its result and appeal entry (the owner's decisions of 12-15).
  await page.evaluate(() => history.pushState(null, "", `${location.pathname}/answer/201`));
  out = await extract();
  assert.equal(out.list, undefined);
  assert.deepEqual([out.source, out.url, out.paragraphs.join("\n")], ["zhihu", `${questionUrl}/answer/201`, answers[0].text]);
  // Folded (阅读全文), or an address naming no answer on the page: the list, as before.
  await page.$eval('[name="201"] .RichContent', (r) => r.classList.add("is-collapsed"));
  assert.equal((await extract()).list, 4);
  await page.$eval('[name="201"] .RichContent', (r) => r.classList.remove("is-collapsed"));
  await page.evaluate(() => history.replaceState(null, "", location.pathname.replace(/201$/, "999")));
  assert.equal((await extract()).list, 4);
  await page.evaluate(() => history.replaceState(null, "", location.pathname.replace(/999$/, "201")));
  await page.evaluate(() => {
    const range = new Range();
    range.selectNodeContents(document.querySelector('[name="201"] .RichText'));
    getSelection().addRange(range);
  });
  out = await extract();
  assert.equal(out.source, "selection");
  assert.equal(out.paragraphs.join("\n"), answers[0].text);
  console.log("An answer permalink with more responses is read as that one answer (not while folded), and selections take priority.");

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
      window.fixtureCommits = (window.fixtureCommits ?? 0) + 1;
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
  // Each step waits for what it needs rather than for a fixed time (a loaded machine can be slow): both commits of
  // the page (the second mounts the same text anew), then the content script's scan of them, which counts the
  // highlights shown: none while collapsed, both when expanded.
  const until = (fn, ...args) => page.waitForFunction(fn, { timeout: 20000, polling: 50 }, ...args);
  for (const step of ["阅读全文", "收起", "阅读全文"]) {
    const commits = await page.evaluate(() => window.fixtureCommits);
    await page.click(`[name="201"] .ContentItem-${step === "收起" ? "less" : "more"}`);
    await until((n) => window.fixtureCommits >= n + 2, commits);
    await until((shown) => document.querySelector('[name="201"] .zhai-badge').dataset.hlShown === shown, step === "收起" ? "0/2" : "2/2");
    if (step === "阅读全文") await until((n) => {
      const card = document.querySelector('[name="201"]');
      return ["zhai-card-weak", "zhai-card-strong"].flatMap((name) => [...(CSS.highlights.get(name) ?? [])]).filter((r) => !r.collapsed && card.contains(r.startContainer) && r.startContainer.nodeType === 3).length >= n;
    }, flagged.length);
    const now = await marked();
    if (step === "收起") { assert.equal(now.hl, "on"); continue; }
    assert.deepEqual(now, { hl: "on", shown: "2/2", painted: flagged }, `highlights after ${step}`);
  }
  await page.click('[name="201"] .zhai-badge');
  assert.deepEqual(await marked(), { hl: "", shown: "", painted: [] });
  assert.deepEqual(await page.evaluate(() => window.acts[0]), { type: "post-act", post: "zhihu:answer:201", act: "expanded" }, "expanding a post whose record was sent is reported");
  console.log("Highlights requested on a collapsed feed card appear after 阅读全文, survive a re-render, 收起 and expanding again, and a second click removes them.");
  // "Expanded" is said of the reader's own hand only. The two real clicks on 阅读全文 above were reported.
  const acts = () => page.evaluate(() => window.acts.map((m) => `${m.post} ${m.act}`));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await until(() => window.acts.length >= 2);
  assert.deepEqual(await acts(), Array(2).fill("zhihu:answer:201 expanded"));
  // A script collapses the card and expands it again (a userscript that opens every answer; the site re-rendering),
  // some time after the reader last touched it: nothing is reported.
  await wait(5200);
  await page.evaluate(() => window.fixtureBody(false));
  await wait(400);
  await page.evaluate(() => window.fixtureBody(true));
  await wait(400);
  assert.equal((await acts()).length, 2, "a card expanded by a script is not the reader expanding it");
  // … nor is a click made by a script on the page's own button.
  await page.evaluate(() => window.fixtureBody(false));
  await wait(400);
  await page.evaluate(() => document.querySelector('[name="201"] .ContentItem-more').click());
  await wait(1200);
  assert.equal((await acts()).length, 2, "a click made by a script is not the reader's");
  // By keyboard it is the reader: Enter on the focused button.
  await page.evaluate(() => window.fixtureBody(false));
  await wait(400);
  await page.focus('[name="201"] .ContentItem-more');
  await page.keyboard.press("Enter");
  await until(() => window.acts.length >= 3);
  await wait(300);
  assert.equal((await acts()).length, 3, "expanding with the keyboard is reported");
  // A card that left the page is forgotten. The reader clicks in the collapsed card (not on the button), the page
  // moves on and takes the card away, and the same answer is then shown in full: nobody expanded it. (The address
  // is put back so that only the forgetting stands between this and a report.)
  await wait(700);
  await page.evaluate(() => window.fixtureBody(false));
  await wait(400);
  await page.click('[name="201"] .RichText');
  await page.evaluate(() => {
    history.replaceState({}, "", "?elsewhere");
    const card = document.querySelector('[name="201"]');
    window.fixtureHome = [card.parentNode, card.nextSibling, card];
    card.remove();
  });
  await wait(400);
  await page.evaluate(() => {
    history.replaceState({}, "", location.pathname);
    const [parent, next, card] = window.fixtureHome;
    parent.insertBefore(card, next);
    window.fixtureBody(true);
  });
  await wait(600);
  assert.equal((await acts()).length, 3, "the same answer shown in full after its card had left the page was not expanded by the reader");
  // The reader's real click on 阅读全文, after which the site takes the card out of the page and, a moment later, puts
  // a new element in its place (React mounting the expanded answer afresh, without anything of ours on it): that is
  // the reader expanding it.
  await wait(5200);
  await page.evaluate(() => window.fixtureBody(false));
  await wait(400);
  await page.evaluate((html) => {
    document.querySelector('[name="201"] .ContentItem-more').addEventListener("click", (e) => {
      e.stopImmediatePropagation();
      const old = e.target.closest('[name="201"]'), card = old.cloneNode(true);
      for (const el of card.querySelectorAll('[class*="zhai-"]')) el.remove();
      for (const el of [card, ...card.querySelectorAll("*")]) for (const { name } of [...el.attributes]) if (name.startsWith("data-zhai")) el.removeAttribute(name);
      card.querySelector(".RichContent").outerHTML = `<div class="RichContent"><div class="RichContent-inner"><div class="RichText ztext" itemprop="text">${html}</div></div><button class="ContentItem-less">收起</button></div>`;
      const [parent, next] = [old.parentNode, old.nextSibling];
      old.remove();
      setTimeout(() => parent.insertBefore(card, next), 300);
      window.fixtureReplaced = old;
    }, { capture: true });
  }, fullBody);
  await page.click('[name="201"] .ContentItem-more');
  await until(() => window.acts.length >= 4 && !!document.querySelector('[name="201"] .ContentItem-less'));
  await wait(300);
  assert.equal(await page.evaluate(() => !!window.fixtureReplaced && !window.fixtureReplaced.isConnected && !!document.querySelector('[name="201"] .ContentItem-less')), true, "the card element was replaced");
  assert.deepEqual((await acts()).slice(3), ["zhihu:answer:201 expanded"], "a real click on 阅读全文 that replaced the whole card");
  console.log("Zhihu reports an expansion only after the reader's own click or key press in that card, also when the site replaces the card, and forgets a card that left the page.");
  const told = await page.evaluate(() => { window.fixtureHost({ type: "enabled", enabled: true, posts: false }); return [window.posts.length, window.acts.length]; });
  // Leave the pointer off the replacement list when testing plain reading
  // order. Hover and focus have their own priority cases.
  await page.mouse.move(0, 0);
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
  // The page's side of "nothing before the yes": the host said post records are off before these two cards came,
  // so their results made no "post", whatever the host would do with one. Nor does a result the host already
  // had, once records are on again; a result computed then does.
  await page.waitForFunction(() => document.querySelectorAll('.zhai-badge[data-state="done"]').length === 2);
  assert.deepEqual(await page.evaluate(() => [window.posts.length, window.acts.length]), told, "while post records are off, the page says nothing about posts");
  await page.evaluate((text) => {
    window.fixtureHost({ type: "enabled", enabled: true, posts: true });
    window.fixtureCached = "answer:1900000000000000002";
    for (const id of ["1900000000000000002", "1900000000000000003"])
      document.body.insertAdjacentHTML("beforeend", `<div class="ContentItem AnswerItem" data-zop='{"type":"answer","itemId":${id}}'><div class="RichContent-inner">${text}</div></div>`);
  }, answers[0].text);
  await page.waitForFunction(() => document.querySelectorAll('.zhai-badge[data-state="done"]').length === 4);
  assert.deepEqual(await page.evaluate((from) => window.posts.slice(from).map((m) => m.key), told[0]), ["answer:1900000000000000003"], "a reused result makes no post; one computed now does");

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

  // ---- The card script against the real model host (src/feed.js), with a stand-in for the worker ----
  // What is counted is what the worker is asked to score, and what the badges say at each step.
  const hostCode = buildSync({ entryPoints: ["src/feed.js"], bundle: true, write: false, format: "iife", globalName: "ZhHost" }).outputFiles[0].text;
  const line = "社区图书馆在入口设置了一张简洁明了的楼层图，突出服务台、热门书区和无障碍通道，周末还安排志愿者轮值，为首次来馆的读者提供引导。";
  const long = (id) => ({ id, name: `读者 ${id}`, initials: "读", text: Array.from({ length: 18 }, (_, i) => `回答${id}的第${i + 1}段。${line}${line}`).join("\n") }); // three chunks
  async function hosted(ids) {
    const p = await browser.newPage();
    await p.setViewport({ width: 1040, height: 2400 });
    await p.setRequestInterception(true);
    p.on("request", (r) => r.url() === questionUrl ? r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: questionHtml(ids.map(long)) }) : r.abort());
    p.on("pageerror", (e) => { throw e; });
    await p.goto(questionUrl);
    await p.addScriptTag({ content: hostCode });
    await p.evaluate(() => {
      // A port and its other end, delivering as the browser does: later, and a copy.
      const link = () => {
        const ends = [0, 1].map(() => ({ heard: [], gone: [], open: true }));
        return [0, 1].map((i) => ({ name: "zhihu-feed", sender: { tab: { id: 1, incognito: false } },
          onMessage: { addListener: (fn) => ends[i].heard.push(fn) }, onDisconnect: { addListener: (fn) => ends[i].gone.push(fn) },
          postMessage(m) { if (!ends[i].open) throw new Error("port closed"); const copy = structuredClone(m); setTimeout(() => { if (ends[1 - i].open) for (const fn of ends[1 - i].heard) fn(copy); }, 0); },
          disconnect() { if (!ends[i].open) return; ends[0].open = ends[1].open = false; setTimeout(() => { for (const fn of ends[1 - i].gone) fn(); }, 0); } }));
      };
      const host = window.host = { posted: [], scores: [], ports: [], opened: 0, on: true, feed: null,
        start() {
          this.feed = ZhHost.initFeed({ name: "zhihu-feed", jobPrefix: `feed${this.ports.length}:`, staged: true, restDelayMs: 0, bilingual: true, ensureWorker: async () => {},
            postToWorker: (m) => { if (m.type === "score") host.posted.push(m); }, thresholds: () => ({ ai: 0.5, token: 0.4, strong: 0.8 }),
            chunkStats: (r) => ({ chars: r.chars, weakChars: r.weak, strongChars: 0, sents: 1, flagged: 0, strong: 0 }),
            isEnabled: () => host.on, disabledReason: () => (host.on ? null : "panel"), disabledTip: () => (host.on ? null : "打开人乎侧栏后继续检测。") });
        },
        enable(on) { this.on = on; this.feed.setEnabled(); },
        // The worker answers the job it was given last. A first chunk has no flagged text, a later one is half flagged.
        work() {
          const job = this.posted.at(-1), say = (m) => this.feed.onWorkerMessage({ ...m, job: job.job });
          if (job.notifyStart) say({ type: "started" });
          job.chunks.forEach((c, index) => say({ type: "chunk", index, ms: 5, result: { chars: c.length, weak: job.priority === 1 ? 0 : Math.round(c.length / 2), pAi: 0.1, bodyTokens: c.length, tokens: c.length + 2, sentences: [] } }));
          say({ type: "done" });
        },
        // A backend failure, as the model host handles it: the job is told, and the worker is started afresh.
        fail() { this.feed.onWorkerMessage({ type: "error", job: this.posted.at(-1).job, message: "device lost", fatal: true }); this.feed.onWorkerReset(); },
        // The host's document closes (nothing is kept) and a new one takes its place.
        close() { for (const end of this.ports.splice(0)) end.disconnect(); this.start(); },
      };
      host.start();
      chrome.runtime = { id: "fixture", onMessage: { addListener(fn) { window.message = fn; } },
        sendMessage: async (m) => { if (m.type === "open-panel") host.opened++; return true; },
        connect() {
          const [mine, theirs] = link(), post = mine.postMessage;
          mine.postMessage = (m) => { if (m.type === "score") host.scores.push(structuredClone(m)); post(m); };
          host.ports.push(theirs); host.feed.attachPort(theirs);
          return mine;
        } };
    });
    await p.addStyleTag({ content: bundle("zhihu_feed.css") });
    await p.addScriptTag({ content: bundle("zhihu_feed.js") });
    const view = { p,
      // Wait until the worker has been given its n-th job, then answer it (or fail it).
      async work(n, how = "work") { await p.waitForFunction((n) => host.posted.length === n, { timeout: 8000 }, n); await p.evaluate((how) => host[how](), how); },
      async posted(n) { await p.waitForFunction((n) => host.posted.length === n, { timeout: 8000 }, n); },
      badge: (id) => p.$eval(`[name="${id}"] .zhai-badge`, (b) => ({ state: b.dataset.state, text: b.textContent, tip: b.title })),
      shows: (id, state, text) => p.waitForFunction((id, state, text) => { const b = document.querySelector(`[name="${id}"] .zhai-badge`); return b?.dataset.state === state && (text == null || b.textContent === text); }, { timeout: 8000 }, id, state, text)
        .catch(async () => assert.fail(`answer ${id} should show ${state} ${text ?? ""}, shows ${JSON.stringify(await view.badge(id))}`)),
      keys: () => p.evaluate(() => host.scores.map((m) => m.key.split(":")[1]).join(" ")),
      chunks: (id) => p.evaluate((id) => host.posted.flatMap((j) => j.chunks).filter((c) => c.includes(`回答${id}的`)), id),
      quiet: async (ms = 400) => { const before = await p.evaluate(() => [host.posted.length, host.scores.length]); await new Promise((r) => setTimeout(r, ms)); assert.deepEqual(await p.evaluate(() => [host.posted.length, host.scores.length]), before, "nothing is asked for meanwhile"); } };
    return view;
  }
  const whole = (id, found, used) => { // every chunk of the text once, in order, and nothing twice
    assert.equal(found.length, 3, `answer ${id}: three chunks`); assert.equal(new Set(found).size, 3, `answer ${id}: no chunk twice`);
    assert.equal(found.join("\n"), used.join("\n"), `answer ${id}: the whole text`);
  };

  { // Detection is switched off while two answers have only their first result, and on again.
    const v = await hosted([301, 302, 303]);
    await v.work(1); await v.work(2); await v.work(3); // the first chunk of each
    await v.work(4); await v.work(5);                 // the rest of 301
    await v.posted(6);                                // 302's second chunk is with the worker
    await v.shows(301, "done", "33% AI"); await v.shows(302, "running", "0% AI…"); await v.shows(303, "running", "0% AI…");
    await v.p.evaluate(() => host.enable(false));
    for (const id of [302, 303]) {
      await v.shows(id, "incomplete", "仅开头 0% AI");
      assert.match((await v.badge(id)).tip, /^检测已暂停，仅检测了开头片段。恢复检测后会继续检测其余文字。$/);
    }
    await v.work(6);                                  // the chunk in flight comes back; the host keeps what it has
    await v.p.waitForFunction(() => host.feed.pending === 0);
    await v.quiet();
    assert.equal(await v.keys(), "301 302 303"); assert.equal((await v.badge(302)).text, "仅开头 0% AI");
    await v.p.evaluate(() => host.enable(true));
    await v.work(7);                                  // 302's last chunk: its first two are not scored again
    await v.shows(302, "done", "33% AI"); assert.equal((await v.badge(303)).text, "0% AI…");
    await v.work(8); await v.work(9);
    await v.shows(303, "done", "33% AI");
    assert.equal(await v.keys(), "301 302 303 302 303");
    const scores = await v.p.evaluate(() => host.scores);
    assert.deepEqual(scores[3], scores[1]); assert.deepEqual(scores[4], scores[2]); // asked for again exactly as the first time
    for (const [i, id] of [301, 302, 303].entries()) whole(id, await v.chunks(id), scores[i].paragraphs);
    assert.equal(await v.p.evaluate(() => host.posted.length), 9);
    assert.match((await v.badge(303)).tip, /^3 句中 0 句有 AI 信号/);
    await v.quiet();
    await v.p.close();
    console.log("Zhihu: first results held while detection is off are taken up again when it is back; no chunk is scored twice.");
  }
  { // The side panel is closed, the model host goes away with what it had, and the panel is opened again.
    const v = await hosted([401, 402]);
    await v.work(1); await v.work(2); await v.posted(3);
    await v.p.evaluate(() => host.enable(false));
    await v.shows(401, "incomplete", "仅开头 0% AI"); await v.shows(402, "incomplete", "仅开头 0% AI");
    await v.p.evaluate(() => { host.close(); host.posted.length = 0; });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await v.badge(401)).text, "仅开头 0% AI"); assert.equal(await v.keys(), "401 402");
    await v.p.evaluate(() => { host.on = true; window.message({ type: "zhihu-feed-panel-ready" }); });
    await v.work(1); await v.shows(401, "running", "0% AI…"); // the new host starts over; the badge stays a preview meanwhile
    await v.work(2); await v.work(3); await v.work(4); await v.shows(401, "done", "33% AI");
    await v.work(5); await v.work(6); await v.shows(402, "done", "33% AI");
    assert.equal(await v.keys(), "401 402 401 402");
    const scores = await v.p.evaluate(() => host.scores);
    for (const [i, id] of [401, 402].entries()) whole(id, await v.chunks(id), scores[i].paragraphs);
    await v.quiet();
    await v.p.close();
    console.log("Zhihu: after the model host was closed and started again, held first results are scored to the end.");
  }
  { // A backend failure: the cards it hit say so, and stay as they are until the reader clicks them.
    const v = await hosted([501, 502, 503]);
    await v.work(1, "fail");                          // 501's first chunk; starting the worker afresh costs 502 its turn as well
    await v.shows(501, "error", "出错"); await v.shows(502, "error", "出错");
    assert.deepEqual([(await v.badge(501)).tip, (await v.badge(502)).tip], ["device lost\n点击:重新检测。", "推理线程已重置\n点击:重新检测。"]);
    await v.work(2); await v.shows(503, "running", "0% AI…");
    await v.work(3, "fail");                          // the rest of 503
    await v.shows(503, "incomplete", "仅开头 0% AI");
    assert.equal((await v.badge(503)).tip, "后续检测中断，仅检测了开头片段。\n点击:继续检测其余文字。");
    await v.quiet(5600);                              // longer than the script's own timer: nothing is asked again by itself
    assert.equal(await v.keys(), "501 502 503");
    // With detection off a click opens the panel, as on any badge, and sends nothing; switching it on again sends nothing either.
    await v.p.evaluate(() => host.enable(false));
    await v.p.waitForFunction(() => document.querySelector('[name="501"] .zhai-badge').title.startsWith("device lost"));
    await v.p.click('[name="501"] .zhai-badge');
    await v.p.waitForFunction(() => host.opened === 1);
    await v.quiet();
    await v.p.evaluate(() => host.enable(true));
    await v.quiet();
    assert.deepEqual([(await v.badge(501)).text, (await v.badge(502)).text, (await v.badge(503)).text], ["出错", "出错", "仅开头 0% AI"]);
    // A click asks for that card, and only for that one.
    await v.p.click('[name="501"] .zhai-badge');
    await v.work(4); await v.shows(501, "running", "0% AI…");
    await v.work(5); await v.work(6); await v.shows(501, "done", "33% AI");
    await v.quiet();
    assert.equal(await v.keys(), "501 502 503 501");
    assert.deepEqual([(await v.badge(502)).text, (await v.badge(503)).text], ["出错", "仅开头 0% AI"]);
    await v.p.click('[name="503"] .zhai-badge');
    await v.shows(503, "running", "0% AI…");          // still a preview while it is scored again
    await v.work(7); await v.work(8); await v.work(9); await v.shows(503, "done", "33% AI");
    await v.p.focus('[name="502"] .zhai-badge'); await v.p.keyboard.press("Enter");
    await v.work(10); await v.work(11); await v.work(12); await v.shows(502, "done", "33% AI");
    assert.equal(await v.keys(), "501 502 503 501 503 502");
    assert.equal(await v.p.evaluate(() => host.opened), 1);
    await v.quiet();
    await v.p.close();
    console.log("Zhihu: after a backend failure the cards show it, nothing is asked again by itself, and a click on a badge asks for that card once more.");
  }
} finally { await browser.close(); }
