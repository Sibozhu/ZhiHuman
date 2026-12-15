// What a page says about a detected post (src/post_read.js, src/zhihu_main.js), read from real elements in Chrome.
//
// Where the markup comes from matters, because these tests never run against the live sites:
//   "repo"     the cards the other tests of this repository already use (test/question-fixture.mjs,
//              test/douban-feed.mjs, the video-details answer of test/bilibili.mjs). They carry little.
//   "recalled" written for this test from what the sites' pages and answers are remembered to look like. It shows
//              that the readers do what they were written to do, not that the sites still look like this.
//   "real"     copied from the live site by the owner, with the date it was seen.
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import puppeteer from "puppeteer";
import { answers, answerHtml } from "./question-fixture.mjs";
import { validRecord } from "../src/post_record.js";

const bundle = (entry, globalName) => buildSync({ entryPoints: [entry], bundle: true, write: false, format: "iife", ...(globalName ? { globalName } : {}) }).outputFiles[0].text;
const utc = (...a) => Date.UTC(...a) / 1000;

// ---- 知乎 ----
const button = (text, cls = "") => `<button class="${cls}"><span>\u200b<svg width="10" height="10"></svg></span>${text}</button>`;
const actions = (...labels) => `<div class="ContentItem-actions">${button(labels[0], "VoteButton VoteButton--up")}${button("", "VoteButton VoteButton--down")}${labels.slice(1).map((l) => button(l)).join("")}</div>`;
const plain = (id, labels) => `<div class="ContentItem AnswerItem" name="${id}"><h2 class="ContentItem-title"><a href="/question/55/answer/${id}">标题<span class="zhai-badge">12% AI</span></a></h2>
  <div class="AuthorInfo"><a class="UserLink-link" href="//www.zhihu.com/people/some-one">写的人</a></div>${labels ? actions(...labels) : ""}</div>`;
const zhihu = {
  // repo: the question page's answer card.
  repo: answerHtml(answers[0]),
  // recalled: a feed card with the microdata zhihu writes on answers.
  rich: `<div class="ContentItem AnswerItem" itemscope name="301" data-zop='{"authorName":"读者小记","itemId":301,"title":"社区图书馆怎么改进？","type":"answer"}'>
    <h2 class="ContentItem-title"><div itemprop="zhihu:question" itemscope><meta itemprop="url" content="https://www.zhihu.com/question/987654321"><meta itemprop="name" content="社区图书馆怎么改进？"><a href="/question/987654321/answer/301">社区图书馆怎么改进？</a></div></h2>
    <meta itemprop="upvoteCount" content="12345"><meta itemprop="commentCount" content="0"><meta itemprop="dateCreated" content="2024-05-06T07:08:09.000Z"><meta itemprop="dateModified" content="2024-05-07T07:08:09.000Z">
    <meta itemprop="url" content="https://www.zhihu.com/question/987654321/answer/301">
    <div class="AuthorInfo" itemprop="author" itemscope><meta itemprop="name" content="读者小记"><meta itemprop="url" content="https://www.zhihu.com/people/reader-notes"><meta itemprop="zhihu:followerCount" content="321"><meta itemprop="dateCreated" content="2015-01-01T00:00:00.000Z"></div>
    ${actions("赞同 1.2 万", "添加评论", "分享", "收藏", "喜欢")}</div>`,
  // recalled: the same kind of card with nothing but its buttons.
  buttons: plain(302, ["已赞同 1.2 万", "12 条评论", "分享", "收藏", "喜欢 7"]),
  // real: the buttons as they were on www.zhihu.com in Chrome on 2026-12-15 (reported by the owner, classes cut
  // short). 收藏 and 喜欢 show only the number; the word is in aria-label. 反对 has no number and is no count.
  real: `<div class="ContentItem AnswerItem" name="308"><h2 class="ContentItem-title"><a href="/question/55/answer/308">标题</a></h2>
    <div class="AuthorInfo"><a class="UserLink-link" href="//www.zhihu.com/people/some-one">写的人</a></div>
    <div class="ContentItem-actions"><span><button class="Button VoteButton VoteButton--up" aria-label="赞同 88 ">赞同 88</button><button class="Button VoteButton VoteButton--down" aria-label="反对"></button></span>
    <button class="Button ContentItem-action">4 条评论</button><button class="Button ContentItem-action css-0" aria-label="收藏"><svg class="Zi Zi--Star" width="10" height="10"></svg>370</button>
    <button class="Button ContentItem-action" aria-label="喜欢"><svg class="Zi Zi--Heart" width="10" height="10"></svg>6</button><button class="Button ContentItem-action">分享</button></div></div>`,
  // recalled: the same after the reader saved and liked it, labels of the "already done" kind.
  done: `<div class="ContentItem AnswerItem" name="309"><div class="ContentItem-actions"><button class="Button VoteButton VoteButton--up is-active" aria-label="已赞同 89">已赞同 89</button>
    <button class="Button ContentItem-action" aria-label="取消收藏"><svg class="Zi Zi--Star"></svg>371</button><button class="Button ContentItem-action" aria-label="已喜欢"><svg class="Zi Zi--Heart"></svg>7</button></div></div>`,
  // An aria-label that names something else must not hide the count in the text.
  other: `<div class="ContentItem AnswerItem" name="310"><div class="ContentItem-actions"><button class="Button VoteButton VoteButton--up" aria-label="点赞">赞同 88</button>
    <button class="Button ContentItem-action" aria-label="添加到收藏夹">收藏 370</button><button class="Button ContentItem-action" aria-label="举报 12">举报</button></div></div>`,
  zero: plain(305, ["赞同 0", "添加评论"]),
  open: plain(306, ["赞同 10万+", "1,234 条评论"]),
  bare: plain(307, null),
  anonymous: `<div class="ContentItem AnswerItem" itemscope name="303"><meta itemprop="url" content="https://www.zhihu.com/question/55/answer/303">
    <div class="AuthorInfo" itemprop="author" itemscope><meta itemprop="name" content="匿名用户"><meta itemprop="url" content=""></div></div>`,
  // recalled: a column article's own page. The votes of a comment under it are not the article's.
  article: `<div class="Post-content"><div class="Post-Main"><h1 class="Post-Title">文章标题</h1>
    <div class="AuthorInfo" itemprop="author" itemscope><meta itemprop="name" content="专栏作者"><meta itemprop="url" content="https://www.zhihu.com/people/columnist"></div>
    <div class="Post-RichText"><p>正文</p></div><div class="ContentItem-time">发布于 2024-05-06 21:30</div></div>
    <div class="Post-SideActions">${button("赞同 87", "VoteButton")}</div><div class="ContentItem-actions">${button("3 条评论")}${button("收藏 0")}</div>
    <div class="Comments-container"><div class="CommentItemV2">${button("赞同 5", "VoteButton")}</div></div></div>`,
  // For src/zhihu_main.js: a collapsed card whose text and numbers are in an object the page holds.
  held: `<div class="ContentItem AnswerItem" name="304" data-zop='{"itemId":304,"type":"answer"}'><div class="RichContent is-collapsed"><div class="RichContent-inner">摘要</div></div></div>`,
};
const base = { p: "zhihu", t: "answer", scope: "full", where: "list" };
const fromButtons = { ...base, id: "302", title: "标题", author: { id: "some-one", name: "写的人" }, n: { like: 12000, comment: 12 }, approx: ["like"], x: { heart: 7, question: "55" } };
const facts = { like: 12345, comment: 8, save: 99, heart: 5, created: 1714979289, updated: 1714979999, title: "问题标题", question: "987", author: "fact-author", name: "事实作者", followers: 321 };

// ---- B 站 ----
const BV = "BV1xx411c7mD";
const view = { title: "在家做面包", pubdate: 1700000000, tname: "知识", duration: 754, owner: { mid: 12345, name: "某位 UP" },
  stat: { view: 120000, danmaku: 300, reply: 45, favorite: 0, coin: 12, share: 3, like: 6789 } };

// ---- 豆瓣 ----
// repo: the review card of test/douban-feed.mjs.
const repoCard = `<div class="main review-item" id="first"><div class="main-bd"><h2><a href="/review/101/?from=fixture">测试影评</a></h2>
  <div class="review-short"><div class="short-content">电影用几个缓慢的镜头交代了故事的背景。 <a class="unfold" href="#">（展开）</a></div></div></div></div>`;
// repo: a review's own page as that test serves it.
const repoPage = `<div id="content"><div class="article"><h1 id="cached-review">从列表打开的影评</h1><div id="link-report"><div class="review-content" itemprop="reviewBody"><p>正文</p></div></div>
  <div id="comments"><div class="comment-item"><a href="https://www.douban.com/people/someone_else/">别人</a></div></div></div></div>`;
// recalled: a card of a review list.
const card = (id, { name = "看电影的人", who = "viewer_a", when = "2024-05-06 21:30:05", stars = "allstar40", useful = "1203", useless = "0", reply = "45回应", title = "一部慢电影" } = {}) => `<div class="main review-item" id="${id}">
  <header class="main-hd"><a href="https://www.douban.com/people/${who}/" class="avator"><img width="24" height="24"></a><a href="https://www.douban.com/people/${who}/" class="name">${name}</a>
    ${stars ? `<span class="${stars} main-title-rating" title="推荐"></span>` : ""}<span content="2024-05-06" class="main-meta">${when}</span></header>
  <div class="main-bd"><h2><a href="https://movie.douban.com/review/${id}/">${title}<span class="zh-douban-badge">50% AI</span></a></h2>
    <div class="review-short" data-rid="${id}"><div class="short-content">摘要 <a class="unfold" href="#">展开</a></div></div>
    <div class="action"><a class="action-btn up" data-rid="${id}"><span id="r-useful_count-${id}">${useful}</span></a><a class="action-btn down" data-rid="${id}"><span id="r-useless_count-${id}">${useless}</span></a>
      <a href="https://movie.douban.com/review/${id}/#comments" class="reply">${reply}</a></div></div></div>`;
// recalled: the review's own page, as fetched for its text.
const fullPage = `<!doctype html><html><head><title>一部慢电影（慢电影）影评</title></head><body><div id="content"><h1><span property="v:summary">一部慢电影</span></h1><div class="article"><div class="main">
  <header class="main-hd"><a href="https://www.douban.com/people/viewer_a/"><span>看电影的人</span></a> <a href="https://movie.douban.com/subject/6078003/">慢电影</a>
    <span class="allstar50 main-title-rating" title="力荐"></span><span class="main-meta" content="2024-05-06">2024-05-06 21:30:05</span></header>
  <div id="link-report"><div class="review-content"><p>正文里提到 <a href="https://www.douban.com/people/mentioned/">另一个人</a></p></div></div>
  <div class="main-panel-useful"><button class="btn useful_count">有用 1.2万</button><button class="btn useless_count">没用 3</button></div></div>
  <div id="comments"><div class="comment-item"><a href="https://www.douban.com/people/someone_else/">别人</a></div></div></div></div></body></html>`;
const listed = { p: "douban", t: "movie", id: "9001", title: "一部慢电影", author: { id: "viewer_a", name: "看电影的人" }, at: utc(2024, 4, 6, 13, 30, 5),
  n: { like: 1203, comment: 45 }, x: { useless: 0, stars: 4, subject: "6078003" }, scope: "excerpt", where: "list" };
const fetched = { p: "douban", t: "movie", id: "9001", title: "一部慢电影", author: { id: "viewer_a", name: "看电影的人" }, at: utc(2024, 4, 6, 13, 30, 5),
  n: { like: 12000 }, approx: ["like"], x: { useless: 3, stars: 5, subject: "6078003" }, scope: "full", where: "page" };

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
let checked = 0;
// A page part is a record without the detection: with one added, the contract must take it.
const fits = (part) => validRecord({ ...part, s: 1, c: 200, fp: "0".repeat(24), day: Math.floor(Date.now() / 86400000) });
const same = (got, want, what) => { assert.deepEqual(got, want, what); if (want) assert.ok(fits(got), `${what}: fits the contract`); checked++; };
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => { throw e; });
  await page.setContent(`<!doctype html><meta charset="utf-8"><h1 class="QuestionHeader-title">页面上的问题标题</h1>
    ${Object.entries(zhihu).map(([k, html]) => `<section id="z-${k}">${html}</section>`).join("")}
    <section id="d-repo">${repoCard}</section><section id="d-page">${repoPage}</section><section id="d-card">${card(9001)}</section>
    <section id="d-thin">${card(9002, { name: "读书的人", who: "reader_b", when: "2024-05-06", stars: "", useful: "", useless: "", reply: "0回应", title: "一本书" })}</section>`);
  await page.addScriptTag({ content: bundle("src/post_read.js", "PostRead") });
  await page.addScriptTag({ content: bundle("src/zhihu_main.js") });
  // The card is what the content script would hand over: the list card, or .Post-Main on an article's own page.
  const z = (name, opts) => page.evaluate((name, opts) => {
    const section = name ? document.querySelector(`#z-${name}`) : null;
    return PostRead.zhihuPost(section ? section.querySelector(".Post-Main") ?? section.firstElementChild : null, opts);
  }, name, opts);

  // 知乎, repo markup: the id, the author's token, the date and the question the answer's own address names. The
  // title is the page's (the card has none), the name is not in a place the reader looks at.
  same(await z("repo", { type: "answer", id: "201" }), { ...base, id: "201", title: "页面上的问题标题", author: { id: "writer-201" }, at: utc(2021, 2, 1, 10), x: { question: "987654321" } }, "zhihu repo card");
  // 知乎, recalled markup. Exact numbers from the microdata rather than the rounded ones on the buttons; a zero stays a
  // zero; a button without a number is no count; the author's own dateCreated is not the answer's.
  same(await z("rich", { type: "answer", id: "301" }), { ...base, id: "301", title: "社区图书馆怎么改进？", author: { id: "reader-notes", name: "读者小记" }, at: utc(2024, 4, 6, 7, 8, 9),
    n: { like: 12345, comment: 0 }, x: { question: "987654321", edited: utc(2024, 4, 7, 7, 8, 9), followers: 321 } }, "zhihu microdata");
  same(await z("buttons", { type: "answer", id: "302" }), fromButtons, "zhihu buttons: 1.2 万 is 12000 and marked as rounded, our own badge is not part of the title");
  same(await z("real", { type: "answer", id: "308" }), { ...base, id: "308", title: "标题", author: { id: "some-one", name: "写的人" }, n: { like: 88, comment: 4, save: 370 }, x: { heart: 6, question: "55" } },
    "zhihu, the buttons of 2026-12-15: the word from aria-label, one number from 赞同 88 written twice, 反对 ignored");
  same(await z("done", { type: "answer", id: "309" }), { ...base, id: "309", title: "页面上的问题标题", n: { like: 89, save: 371 }, x: { heart: 7 } }, "zhihu: 已赞同, 取消收藏 and 已喜欢 are still the counts");
  same(await z("other", { type: "answer", id: "310" }), { ...base, id: "310", title: "页面上的问题标题", n: { like: 88, save: 370 } }, "zhihu: an unrelated aria-label leaves the text to be read");
  same(await z("zero", { type: "answer", id: "305" }), { ...base, id: "305", title: "标题", author: { id: "some-one", name: "写的人" }, n: { like: 0 }, x: { question: "55" } }, "zhihu: a zero, and 添加评论 is no count");
  same(await z("open", { type: "answer", id: "306" }), { ...base, id: "306", title: "标题", author: { id: "some-one", name: "写的人" }, n: { like: 100000, comment: 1234 }, approx: ["like"], x: { question: "55" } }, "zhihu: 10万+ and 1,234");
  same(await z("bare", { type: "answer", id: "307" }), { ...base, id: "307", title: "标题", author: { id: "some-one", name: "写的人" }, x: { question: "55" } }, "zhihu: no buttons, no counts");
  same(await z("anonymous", { type: "answer", id: "303" }), { ...base, id: "303", title: "页面上的问题标题", author: { name: "匿名用户" }, x: { question: "55" } }, "zhihu: an anonymous author has a name and no id");
  // A paid answer of which the site gives the beginning only.
  same(await z("anonymous", { type: "answer", id: "303", scope: "head", truncated: true }), { ...base, id: "303", title: "页面上的问题标题", author: { name: "匿名用户" }, x: { question: "55", truncated: true }, scope: "head" }, "zhihu: a truncated answer");
  same(await z("buttons", { type: "answer", id: "302", scope: "head", total: 9000 }), { ...fromButtons, scope: "head", total: 9000 }, "zhihu: only the beginning scored");
  same(await z("article", { type: "article", id: "245", where: "page" }), { p: "zhihu", t: "article", id: "245", title: "文章标题", author: { id: "columnist", name: "专栏作者" }, n: { like: 87, comment: 3, save: 0 }, scope: "full", where: "page" },
    "zhihu article page: the buttons beside it, not a comment's votes, and no date guessed from 发布于");
  // What the page's own data held wins over the DOM, value by value, and only values of the right kind.
  same(await z("buttons", { type: "answer", id: "302", facts }), { ...base, id: "302", title: "问题标题", author: { id: "fact-author", name: "事实作者" }, at: 1714979289,
    n: { like: 12345, comment: 8, save: 99 }, x: { heart: 5, question: "987", edited: 1714979999, followers: 321 } }, "zhihu: exact numbers from the page's data");
  same(await z("buttons", { type: "answer", id: "302", facts: { like: "12", comment: -1, created: "yesterday", author: 5, followers: 1.5, title: 7 } }), fromButtons, "zhihu: values of the wrong kind are not taken");
  same(await z("buttons", { type: "answer", id: "302", facts: { id: "999", like: 1, title: "别的帖子" } }), fromButtons, "zhihu: data about another post is not taken");
  same(await z(null, { type: "answer", id: "302" }), null, "zhihu: no card, no record, no exception");
  same(await z("buttons", { type: "answer", id: "not-a-number" }), null, "zhihu: an id the vocabulary does not allow");
  same(await z("buttons", { type: "pin", id: "302" }), null, "zhihu: a type the vocabulary does not have");

  // src/zhihu_main.js in the page: the object React holds for the card. The property names are assumed (both the
  // camelCase of the page's store and the snake_case of the API are tried); the test shows the plumbing only.
  const held = (item) => page.evaluate((item) => {
    const cardEl = document.querySelector("#z-held").firstElementChild, rich = cardEl.querySelector(".RichContent");
    for (const k of Object.keys(rich)) if (k.startsWith("__reactFiber$")) delete rich[k];
    if (item) rich.__reactFiber$fixture = { memoizedProps: {}, return: { memoizedProps: { item }, return: null } };
    let out;
    cardEl.addEventListener("zhai:got", (e) => { out = JSON.parse(e.detail); }, { once: true });
    cardEl.dispatchEvent(new CustomEvent("zhai:get", { bubbles: true }));
    return out;
  }, item);
  const item = { id: 304, content: "<p>全文</p>", contentNeedTruncated: true, voteupCount: 12345, commentCount: 0, favlistsCount: 9, thanksCount: 4, createdTime: 1714979289, updatedTime: 1714979999,
    question: { id: 987, title: "问题标题" }, author: { urlToken: "fact-author", name: "事实作者", followerCount: 321, headline: "不取" }, excerpt: "不取", relationship: { voting: 1 } };
  assert.deepEqual(await held(item), { html: "<p>全文</p>", via: "item", truncated: true,
    post: { like: 12345, comment: 0, save: 9, heart: 4, created: 1714979289, updated: 1714979999, title: "问题标题", question: "987", author: "fact-author", name: "事实作者", followers: 321 } });
  assert.deepEqual(await held({ id: "304", content: "<p>全文</p>", voteup_count: 7, comment_count: 1, created_time: 1714979289, author: { url_token: "x-y" } }),
    { html: "<p>全文</p>", via: "item", truncated: false, post: { like: 7, comment: 1, created: 1714979289, author: "x-y" } });
  assert.deepEqual(await held({ id: 999, content: "<p>全文</p>", voteupCount: 7 }), { html: "<p>全文</p>", via: "item", truncated: false }, "an object about another post gives its text as before and no numbers");
  assert.deepEqual(await held({ id: 304, content: "<p>全文</p>", voteupCount: "很多", author: "nobody" }), { html: "<p>全文</p>", via: "item", truncated: false }, "nothing readable: no post part");
  assert.equal(await held(null), null);
  checked += 5;

  // B 站. recalled: the names of the video-details answer (data.stat, data.owner, data.tname, data.pubdate).
  const b = (...args) => page.evaluate((args) => PostRead.biliPost(...args), args);
  same(await b(BV, { view, subtitle: "asr", where: "page", scope: "head", total: 9000 }), { p: "bili", t: "video", id: BV, title: "在家做面包", author: { id: "12345", name: "某位 UP" }, at: 1700000000,
    n: { like: 6789, comment: 45, save: 0, share: 3, view: 120000 }, x: { danmaku: 300, coin: 12, duration: 754, zone: "知识", subtitle: "asr" }, total: 9000, scope: "head", where: "page" }, "bili with stat");
  // repo: the answer of test/bilibili.mjs has a title and a duration and neither stat nor owner.
  same(await b(BV, { view: { title: "在家做面包", duration: 300, owner: {}, stat: {} }, subtitle: "uploaded" }), { p: "bili", t: "video", id: BV, title: "在家做面包", x: { duration: 300, subtitle: "uploaded" }, scope: "full", where: "list" }, "bili without stat");
  same(await b(BV, { view: { title: "长".repeat(200), pubdate: "1700000000", tname: "区".repeat(30), duration: 9e6, owner: { mid: "12345", name: 5 }, stat: { like: "1.2万", reply: -1, view: 1.5, coin: null } } }),
    { p: "bili", t: "video", id: BV, title: "长".repeat(120), x: { zone: "区".repeat(20) }, scope: "full", where: "list" }, "bili: values of the wrong kind are left out, long texts are cut");
  same(await b(BV), { p: "bili", t: "video", id: BV, scope: "full", where: "list" }, "bili: nothing but the id");
  same(await b("BV-not-one", { view }), null, "bili: not a video id");

  // 豆瓣.
  const d = (sel, opts, asTemplate) => page.evaluate((sel, opts, html) => {
    let root = sel === "document" ? document : sel ? document.querySelector(sel).firstElementChild : null;
    if (html) { const t = document.createElement("template"); t.innerHTML = html; root = t.content; }
    return PostRead.doubanPost(root, opts);
  }, sel, opts, asTemplate ?? null);
  same(await d("#d-repo", { url: "https://movie.douban.com/review/101/", scope: "excerpt", listUrl: "https://movie.douban.com/subject/6078003/" }),
    { p: "douban", t: "movie", id: "101", title: "测试影评", x: { subject: "6078003" }, scope: "excerpt", where: "list" }, "douban repo card: the title, and the work its list is about");
  same(await d("#d-page", { url: "https://movie.douban.com/review/206/", where: "page" }), { p: "douban", t: "movie", id: "206", title: "从列表打开的影评", scope: "full", where: "page" }, "douban repo page: the title; a commenter is not the author");
  same(await d("#d-card", { url: "https://movie.douban.com/review/9001/", scope: "excerpt", listUrl: "https://movie.douban.com/subject/6078003/reviews" }), listed, "douban list card");
  same(await d("#d-thin", { url: "https://book.douban.com/review/9002/", listUrl: "https://book.douban.com/people/reader_b/reviews" }),
    { p: "douban", t: "book", id: "9002", title: "一本书", author: { id: "reader_b", name: "读书的人" }, n: { comment: 0 }, scope: "full", where: "list" }, "douban: 0回应 is zero; an empty count, a date without a time and a missing rating are absent");
  same(await d(null, { url: "https://movie.douban.com/review/9001/", where: "page" }, fullPage), fetched, "douban fetched page: 有用 1.2万 is rounded; the work is the one its header links");
  same(await d("#d-card", { url: "https://www.douban.com/note/123/" }), null, "douban: a note is not a review");
  same(await d("#d-card", { url: "https://outside.invalid/review/9001/" }), null, "douban: another host");
  same(await d(null, { url: "https://movie.douban.com/review/9001/" }), null, "douban: nothing to read from");
  assert.deepEqual(await page.evaluate(() => [PostRead.doubanKey("https://movie.douban.com/review/101/?from=fixture"), PostRead.doubanKey("https://music.douban.com/review/7/"), PostRead.doubanKey("https://movie.douban.com/subject/1/"), PostRead.doubanKey("nonsense")]),
    ["douban:movie:101", "douban:music:7", null, null]);

  // A list card and the page fetched for it are one reading: the exact count wins over the rounded one, and what
  // came through another tab is checked again, key by key.
  const merged = await page.evaluate((fetched, listed) => PostRead.mergeParts(PostRead.cleanPart({ ...fetched, scope: "excerpt", where: "list", text: "正文", s: 99 }), listed), fetched, listed);
  same(merged, { ...listed, x: { useless: 3, stars: 5, subject: "6078003" } }, "douban: card and fetched page merged");
  assert.deepEqual(await page.evaluate((fetched) => [PostRead.cleanPart({ ...fetched, n: { like: "12000" }, x: { stars: 9, subject: "6078003" } }), PostRead.cleanPart(null), PostRead.cleanPart({ p: "douban", t: "movie", id: "x" }), PostRead.cleanPart("text")], fetched),
    [{ ...fetched, n: undefined, approx: undefined, x: { subject: "6078003" } }, null, null, null].map((v) => (v ? JSON.parse(JSON.stringify(v)) : v)));
  assert.deepEqual(await page.evaluate((listed) => [PostRead.mergeParts(null, listed), PostRead.mergeParts(listed, null), PostRead.mergeParts(listed, { ...listed, id: "1", title: "别的" })], listed), [listed, listed, listed]);
  checked += 3;

  // What a content script sends: one message per result while the reader shares, with what the reader did.
  const said = await page.evaluate(() => {
    const out = [], log = PostRead.postLog((m) => out.push(m)), part = (id) => ({ p: "zhihu", t: "answer", id, scope: "full", where: "list" });
    log.result("answer:0", () => part("0"));
    log.event("zhihu:answer:0", "expanded");
    log.set(true);
    log.event("zhihu:answer:1", "expanded");
    log.result("answer:1", () => part("1"), "folded");
    log.event("zhihu:answer:1", "clicked");
    log.result("answer:2", () => { throw new Error("gone"); });
    log.result("answer:3", () => null);
    log.result("answer:4", () => part("4"), "folded");
    log.result("answer:5", () => part("5"));
    log.set(false);
    log.event("zhihu:answer:4", "expanded");
    log.set(true);
    log.event("zhihu:answer:4", "expanded");
    log.result("answer:4", () => part("4"));
    // What the reader did while not sharing is not kept for later: a post clicked then, and scored after the
    // reader agreed, has no "clicked" in its record.
    log.set(false);
    log.event("zhihu:answer:6", "clicked");
    log.result("answer:6", () => part("6"));
    log.set(true);
    log.result("answer:6", () => part("6"));
    return out;
  });
  const part = (id, act) => ({ p: "zhihu", t: "answer", id, scope: "full", where: "list", ...(act ? { act } : {}) });
  assert.deepEqual(said, [{ type: "post", key: "answer:1", page: part("1", "expanded") }, { type: "post-act", post: "zhihu:answer:1", act: "clicked" },
    { type: "post", key: "answer:4", page: part("4", "folded") }, { type: "post", key: "answer:5", page: part("5") }, { type: "post", key: "answer:4", page: part("4", "expanded") }, { type: "post", key: "answer:6", page: part("6") }]);
  checked++;
  console.log(`Post readers: ${checked} readings in Chrome (zhihu cards, article page and the page's own data; bilibili with and without stat; douban card, page and fetched page). Fixture markup only, never the live sites.`);
} finally { await browser.close(); }
