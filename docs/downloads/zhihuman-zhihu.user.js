// ==UserScript==
// @name         人乎 · ZhiHuman
// @namespace    https://sibozhu.github.io/ZhiHuman/
// @version      0.2.6
// @description  在浏览器本地检测知乎回答的 AI 写作信号
// @homepageURL  https://sibozhu.github.io/ZhiHuman/
// @supportURL   https://github.com/Sibozhu/ZhiHuman/issues
// @match        https://www.zhihu.com/*
// @noframes
// @run-at       document-idle
// @grant        GM_addStyle
// @downloadURL  https://sibozhu.github.io/ZhiHuman/downloads/zhihuman-zhihu.user.js
// @updateURL    https://sibozhu.github.io/ZhiHuman/downloads/zhihuman-zhihu.user.js
// @license      MIT
// ==/UserScript==

(() => {
  // src/badges.js
  var PROCESSING = "\u2026";
  function paintLabel(node, label) {
    if (label !== PROCESSING) {
      if (node.textContent !== label || node.firstElementChild) node.textContent = label;
      return;
    }
    if (node.firstElementChild?.hasAttribute("data-zh-dots")) return;
    const svg = (name) => node.ownerDocument.createElementNS("http://www.w3.org/2000/svg", name);
    const dots = svg("svg");
    dots.setAttribute("data-zh-dots", "");
    dots.setAttribute("aria-hidden", "true");
    dots.setAttribute("viewBox", "0 0 20 8");
    dots.setAttribute("width", "20");
    dots.setAttribute("height", "8");
    dots.style.cssText = "display:block;width:20px;height:8px;flex:none;pointer-events:none";
    for (let i = 0; i < 3; i++) {
      const dot = svg("circle");
      dot.setAttribute("cx", 3 + 7 * i);
      dot.setAttribute("cy", 4);
      dot.setAttribute("r", 2.25);
      dot.setAttribute("fill", "currentColor");
      dot.setAttribute("opacity", [0.45, 0.72, 1][i]);
      dots.append(dot);
    }
    node.replaceChildren(dots);
  }
  function previewLabel(pct, interrupted2 = false, excerpt = false) {
    return (excerpt ? "\u6458\u8981 " : "") + (interrupted2 ? "\u4EC5\u5F00\u5934 " : "") + pct + "% AI" + (interrupted2 ? "" : PROCESSING);
  }
  function badgeOwner(doc, site, changed) {
    const prefix = "zhihuman:" + site;
    const probe = prefix + ":owner", readyProbe = prefix + ":ready", available = prefix + ":available";
    let active = false, ready = false, stopped = false, timer;
    function listen(event) {
      if (!active) return;
      if (event.type === readyProbe && !ready) {
        active = false;
        changed(false);
        retry();
      } else event.preventDefault();
    }
    function retry() {
      clearTimeout(timer);
      if (!active && !stopped) timer = setTimeout(claim, 3e3);
    }
    function claim() {
      if (active || stopped) return;
      if (doc.dispatchEvent(new Event(ready ? readyProbe : probe, { cancelable: true }))) {
        active = true;
        changed(true);
      }
      retry();
    }
    const announce = () => doc.dispatchEvent(new Event(available));
    doc.addEventListener(probe, listen);
    doc.addEventListener(readyProbe, listen);
    doc.addEventListener(available, claim);
    return {
      get active() {
        return active;
      },
      start: claim,
      ready(value) {
        if (stopped || ready === value) return;
        ready = value;
        if (!active && ready) claim();
        else if (active && !ready) announce();
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        doc.removeEventListener(probe, listen);
        doc.removeEventListener(readyProbe, listen);
        doc.removeEventListener(available, claim);
        if (active) {
          active = false;
          changed(false);
          announce();
        }
      }
    };
  }

  // src/text_length.js
  var MIN_TEXT_CHARS = 200;
  var SHORT_TEXT_LABEL = "\u5B57\u6570\u4E0D\u8DB3";
  function countTextChars(text) {
    const withoutLinks = text.replace(/(?:https?:\/\/|www\.)[\x21-\x7e]+/gi, "");
    return withoutLinks.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  }
  function shortTextMessage(count) {
    return `${SHORT_TEXT_LABEL}\uFF08\u5F53\u524D ${count} \u5B57\uFF0C\u81F3\u5C11\u9700\u8981 ${MIN_TEXT_CHARS} \u5B57\uFF09\u3002`;
  }

  // src/zhihu_cards.js
  var FEED_CARDS = ".ContentItem.AnswerItem, .ContentItem.ArticleItem";
  var ANSWER_CARDS = ".AnswerItem";
  function questionRoute(pathname) {
    const route = /^\/question\/\d+(?:\/(.*))?$/.exec(pathname);
    if (!route) return null;
    return /^answer\/\d+\/?$/.test(route[1] ?? "") ? "answer" : "question";
  }
  function cardIdentity(card) {
    if (card.matches(".Post-Main, .Post-content") && location.hostname === "zhuanlan.zhihu.com") {
      const id2 = location.pathname.match(/^\/p\/(\d+)\/?$/)?.[1];
      return id2 ? { type: "article", id: id2 } : null;
    }
    let zop = null;
    try {
      zop = JSON.parse((card.getAttribute("data-zop") ?? "null").replace(/("itemId"\s*:\s*)(\d{16,})/, '$1"$2"'));
    } catch {
    }
    const type = zop?.type ?? (card.classList.contains("ArticleItem") ? "article" : "answer");
    const link = card.querySelector(".ContentItem-title a")?.getAttribute("href");
    const pattern = type === "article" ? /\/p\/(\d+)(?:[/?#]|$)/ : /\/answer\/(\d+)(?:[/?#]|$)/;
    const id = zop?.itemId ?? card.getAttribute("name") ?? card.dataset.answerId ?? [...card.querySelectorAll('meta[itemprop="url"]')].map((m) => m.content.match(pattern)?.[1]).find(Boolean) ?? link?.match(pattern)?.[1] ?? link;
    return id ? { type, id } : null;
  }
  function cardMeta(card) {
    if (!card) return { author: null, published: null };
    const own = (sel) => [...card.querySelectorAll(sel)].find((m) => {
      const scope = m.parentElement?.closest("[itemscope]");
      return !scope || scope === card || !card.contains(scope);
    });
    const href = card.querySelector('[itemprop="author"] meta[itemprop="url"]')?.content ?? card.querySelector('.AuthorInfo a[href*="/people/"], .UserLink-link[href*="/people/"]')?.getAttribute("href");
    let author = href?.match(/\/people\/([^/?#]+)/)?.[1] ?? null;
    try {
      if (author) author = decodeURIComponent(author);
    } catch {
    }
    const published = own('meta[itemprop="dateCreated"]')?.content ?? own('meta[itemprop="datePublished"]')?.content ?? null;
    return { author, published };
  }

  // src/text_ranges.js
  var strip = (t) => t.replace(/\s+/g, "");
  var SKIP_TEXT = /* @__PURE__ */ new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "TEMPLATE"]);
  function textIndex(root, filter = null) {
    const nodes = [], starts = [], shown = /* @__PURE__ */ new Map();
    let text = "";
    const mask = filter ? NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT : NodeFilter.SHOW_TEXT;
    const w = document.createTreeWalker(root, mask, filter);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType !== Node.TEXT_NODE) continue;
      const par = n.parentElement;
      if (!par || SKIP_TEXT.has(par.tagName)) continue;
      let vis = shown.get(par);
      if (vis === void 0) {
        vis = !!filter || !par.checkVisibility || par.checkVisibility();
        shown.set(par, vis);
      }
      if (!vis) continue;
      const t = strip(n.nodeValue);
      if (!t) continue;
      nodes.push(n);
      starts.push(text.length);
      text += t;
    }
    return { nodes, starts, text };
  }
  function pointAt(index, pos, isEnd) {
    let lo = 0, hi = index.nodes.length - 1;
    while (lo < hi) {
      const mid = lo + hi + 1 >> 1;
      if (index.starts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    if (isEnd && lo > 0 && index.starts[lo] === pos) lo--;
    const node = index.nodes[lo], raw = node.nodeValue;
    let need = pos - index.starts[lo], i = 0;
    for (; i < raw.length && need > 0; i++) if (!/\s/.test(raw[i])) need--;
    if (!isEnd) while (i < raw.length && /\s/.test(raw[i])) i++;
    return [node, i];
  }
  function rangeAt(index, at, length) {
    const range = document.createRange();
    range.setStart(...pointAt(index, at, false));
    range.setEnd(...pointAt(index, at + length, true));
    return range;
  }

  // src/zhihu_feed.js
  var MAX_CHARS = 2400;
  var DETAIL_MAX = 12e3;
  var BLOCKS = /* @__PURE__ */ new Set(["P", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "DIV", "UL", "OL", "FIGCAPTION", "TR", "HR", "SECTION"]);
  var SKIP = /* @__PURE__ */ new Set(["SCRIPT", "STYLE", "NOSCRIPT", "FIGURE", "IMG", "VIDEO", "SVG", "CODE", "PRE", "TABLE"]);
  function paragraphsOf(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const out = [];
    let cur = "";
    const flush = () => {
      const t = cur.replace(/\s+/g, " ").trim();
      if (t) out.push(t);
      cur = "";
    };
    (function walk(node) {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) cur += c.nodeValue;
        else if (c.nodeType === 1) {
          if (SKIP.has(c.tagName.toUpperCase()) || c.classList.contains("LinkCard") || c.classList.contains("video-box")) continue;
          if (c.tagName === "BR") {
            flush();
            continue;
          }
          const block = BLOCKS.has(c.tagName);
          if (block) flush();
          walk(c);
          if (block) flush();
        }
      }
    })(doc.body);
    flush();
    return out;
  }
  function clip(paragraphs, max) {
    const out = [];
    let n = 0, total = 0;
    for (const p of paragraphs) {
      total += p.length;
      if (n >= max) continue;
      const take = p.length <= max - n + 200 ? p : p.slice(0, max - n);
      out.push(take);
      n += take.length;
    }
    return { paragraphs: out, used: n, total };
  }
  var isExpanded = (card) => !card.querySelector(".RichContent.is-collapsed, .ContentItem-more");
  function readCard(card, max = MAX_CHARS) {
    if (card.matches(".Post-Main, .Post-content")) {
      const body = card.querySelector(".Post-RichText");
      if (!body?.textContent.trim()) return null;
      return { ...clip(paragraphsOf(body.innerHTML), max), scope: "full", via: "dom" };
    }
    let found = null;
    const on = (ev) => {
      try {
        found = JSON.parse(ev.detail);
      } catch {
        found = null;
      }
    };
    card.addEventListener("zhai:got", on, { once: true });
    card.dispatchEvent(new CustomEvent("zhai:get", { bubbles: true }));
    card.removeEventListener("zhai:got", on);
    if (found?.html) {
      return { ...clip(paragraphsOf(found.html), max), scope: found.truncated ? "preview" : "full", via: found.via };
    }
    const rich = card.querySelector(".RichContent-inner .RichText") ?? card.querySelector('.RichContent-inner, [itemprop="text"], .RichText.ztext');
    if (!rich?.hasChildNodes()) return null;
    const expanded = isExpanded(card);
    const text = expanded ? rich.innerText : rich.innerText.replace(/阅读全文\s*$/, "").replace(/^[^:：\n]{1,20}[:：]\s*/, "");
    return { ...clip(text.split(/\n+/).map((t) => t.trim()).filter(Boolean), max), scope: expanded ? "full" : "excerpt", via: "dom" };
  }
  var fallbackKeys = /* @__PURE__ */ new WeakMap();
  function keyOf(card) {
    const item = cardIdentity(card);
    if (item) return `${item.type}:${item.id}`;
    if (!questionRoute(location.pathname)) return null;
    if (!fallbackKeys.has(card)) fallbackKeys.set(card, `answer:${crypto.randomUUID()}`);
    return fallbackKeys.get(card);
  }
  var BADGE = "zhai-badge";
  var ANSWER_BADGE_ROW = "zhai-answer-badge-row";
  function badgeHost(card) {
    if (card.matches(".Post-Main, .Post-content")) return card.querySelector(".Post-Title");
    if (questionRoute(location.pathname) && card.matches(ANSWER_CARDS) || !card.querySelector(".ContentItem-title")) {
      let row = card.querySelector(`:scope > .${ANSWER_BADGE_ROW}`);
      if (!row) {
        row = document.createElement("div");
        row.className = ANSWER_BADGE_ROW;
      }
      const author = card.querySelector(":scope > .ContentItem-meta, :scope > .AuthorInfo, :scope > .AnswerItem-authorInfo");
      const before = author ? author.nextElementSibling : card.querySelector(':scope > .RichContent, :scope > .RichContent-inner, :scope > [itemprop="text"]') ?? card.firstElementChild;
      if (before !== row && (row.parentElement !== card || row.nextElementSibling !== before)) card.insertBefore(row, before);
      return row;
    }
    return card.querySelector(".ContentItem-title");
  }
  function pageCards() {
    if (questionRoute(location.pathname)) return document.querySelectorAll(ANSWER_CARDS);
    if (location.hostname === "zhuanlan.zhihu.com") {
      const post = document.querySelector(".Post-RichText")?.closest(".Post-Main, .Post-content");
      const host = post?.querySelector(".Post-Title") ? post : post?.closest(".Post-Main");
      return host?.querySelector(".Post-Title") ? [host] : [];
    }
    return [...document.querySelectorAll(FEED_CARDS)].filter((card) => !card.parentElement.closest(FEED_CARDS) && card.querySelector('.ContentItem-title, .RichContent-inner, [itemprop="text"], .RichText.ztext'));
  }
  function badgeOf(card) {
    const host = badgeHost(card);
    if (!host) return null;
    let b = card.querySelector(`.${BADGE}`);
    if (!b) {
      b = document.createElement("span");
      b.className = BADGE;
      b.setAttribute("role", "button");
      b.tabIndex = 0;
      const bar = document.createElement("span");
      bar.className = "zhai-bar";
      const weak = document.createElement("i");
      weak.className = "zhai-weak";
      const strong = document.createElement("i");
      strong.className = "zhai-strong";
      bar.append(weak, strong);
      const num = document.createElement("span");
      num.className = "zhai-num";
      b.append(bar, num);
    }
    if (b.parentElement !== host) {
      const previous = b.parentElement;
      if (host.matches(".Post-Title")) host.append(b);
      else host.prepend(b);
      if (previous?.classList.contains(ANSWER_BADGE_ROW)) previous.remove();
    }
    return b;
  }
  var SCOPE_NOTE = { full: "\u68C0\u6D4B\u8303\u56F4:\u5168\u6587", preview: "\u68C0\u6D4B\u8303\u56F4:\u8BD5\u8BFB\u90E8\u5206(\u4ED8\u8D39\u5185\u5BB9\u672A\u5C55\u5F00)", excerpt: "\u68C0\u6D4B\u8303\u56F4:\u53EA\u6709\u6298\u53E0\u65F6\u663E\u793A\u7684\u6458\u8981,\u6CA1\u80FD\u8BFB\u5230\u5168\u6587" };
  var HIGHLIGHTS_OFF = "\u8BF7\u5728\u4FA7\u680F\u6253\u5F00\u300C\u5728\u7F51\u9875\u4E2D\u9AD8\u4EAE\u300D\u3002";
  function paint(card, st) {
    const b = badgeOf(card);
    if (!b) return;
    const num = b.querySelector(".zhai-num"), weak = b.querySelector(".zhai-weak"), strong = b.querySelector(".zhai-strong");
    b.dataset.state = st.state;
    b.dataset.level = st.level ?? "";
    b.dataset.scope = st.scope ?? "";
    b.dataset.allow = st.allow?.mode ?? "";
    const pressed = highlightsVisible && !!st.hl;
    b.dataset.hl = pressed ? "on" : "";
    b.setAttribute("aria-pressed", String(pressed));
    const shown = pressed && st.flagged ? `${marks.get(card.dataset.zhaiKey)?.ranges.length ?? 0}/${st.flagged.length}` : "";
    b.dataset.hlShown = shown;
    let pctWeak = 0, pctStrong = 0, label = "", tip = "";
    if (st.partial && (st.state === "running" || st.state === "incomplete")) {
      label = previewLabel(st.partial.pct, st.state === "incomplete", st.scope === "excerpt");
      tip = st.state === "incomplete" ? "\u540E\u7EED\u68C0\u6D4B\u4E2D\u65AD\uFF0C\u4EC5\u68C0\u6D4B\u4E86\u5F00\u5934\u7247\u6BB5\u3002" : "\u4EC5\u6839\u636E\u5F00\u5934\u7247\u6BB5\u4F30\u7B97\uFF0C\u6B63\u5728\u68C0\u6D4B\u5176\u4F59\u6587\u5B57\u3002";
    } else if (st.state === "running" && st.pending && st.result) {
      label = previewLabel(st.result.pct, false, st.scope === "excerpt");
      tip = `\u539F\u8303\u56F4\u7EA6 ${st.used} \u5B57\uFF0C\u6B63\u5728\u66F4\u65B0\u53E5\u5B50\u9AD8\u4EAE\u3002`;
    } else if (st.state === "done") {
      const r = st.result;
      pctStrong = 100 * r.strongChars / Math.max(1, r.chars);
      pctWeak = 100 * (r.weakChars + r.strongChars) / Math.max(1, r.chars);
      label = `${st.scope === "excerpt" ? "\u6458\u8981 " : ""}${r.pct}% AI`;
      tip = `${r.sents} \u53E5\u4E2D ${r.flagged} \u53E5\u6709 AI \u4FE1\u53F7(\u5F3A\u4FE1\u53F7 ${r.strong} \u53E5),\u5360\u5DF2\u68C0\u6D4B\u6587\u5B57\u7684 ${r.pct}%\u3002
\u6574\u4F53\u5206\u7C7B\u5206\u6570 ${r.pAi.toFixed(2)}(\u9608\u503C ${r.aiThr.toFixed(2)},${r.pAi >= r.aiThr ? "\u5224\u4E3A AI" : "\u5224\u4E3A\u4EBA\u7C7B"})\u3002
${SCOPE_NOTE[st.scope]}${st.total > st.used ? `,\u53EA\u770B\u4E86\u524D ${st.used} \u5B57(\u5171 ${st.total} \u5B57)` : `,${st.used} \u5B57`}\u3002
\u6709 AI \u4FE1\u53F7\u4E0D\u7B49\u4E8E\u786E\u5B9A\u662F AI \u5199\u7684\u3002` + (st.allow ? `
${st.allow.text}` : "") + (shown ? `
\u5DF2\u5728\u9875\u9762\u91CC\u9AD8\u4EAE ${shown.replace("/", " / ")} \u53E5\u3002` : "") + (!highlightsVisible ? `
${HIGHLIGHTS_OFF}` : pressed ? "\n\u70B9\u51FB:\u53D6\u6D88\u8FD9\u4E00\u6761\u7684\u53E5\u5B50\u9AD8\u4EAE\u3002" : "\n\u5C55\u5F00\u5168\u6587\u65F6\u4F1A\u9AD8\u4EAE\u6709 AI \u4FE1\u53F7\u7684\u53E5\u5B50,\u4E5F\u53EF\u4EE5\u70B9\u8FD9\u91CC\u3002");
    } else if (st.state === "verified") {
      label = "\u5DF2\u6838\u9A8C";
      tip = `${st.allow.text}
\u6838\u9A8C\u540D\u5355:${st.allow.link}`;
    } else if (st.state === "queued") {
      label = PROCESSING;
      tip = "\u7B49\u5F85\u68C0\u6D4B";
    } else if (st.state === "running") {
      label = PROCESSING;
      tip = "\u6B63\u5728\u68C0\u6D4B";
    } else if (st.state === "idle" && port && enabled && st.paragraphs) {
      label = PROCESSING;
      tip = "\u7B49\u5F85\u68C0\u6D4B:\u79BB\u5C4F\u5E55\u4E2D\u95F4\u8FD1\u7684\u5148\u68C0\u6D4B";
      b.dataset.state = "queued";
    } else if (st.state === "idle") {
      label = reason === "model" ? "\u4E0B\u8F7D\u6A21\u578B" : "\u672A\u68C0\u6D4B";
      tip = (idleTip ?? (port ? "\u68C0\u6D4B\u6682\u65F6\u4E0D\u53EF\u7528" : "\u8FD8\u6CA1\u6709\u8FDE\u63A5\u5230\u68C0\u6D4B\u6A21\u578B")) + (hooks.openPanel ? "\n\u70B9\u51FB:\u6253\u5F00\u4EBA\u4E4E\u7684\u9762\u677F\u3002" : "");
    } else if (st.state === "skip") {
      label = st.label;
      tip = st.tip;
    } else if (st.state === "error") {
      label = "\u51FA\u9519";
      tip = st.tip ?? "\u68C0\u6D4B\u5931\u8D25";
    }
    b.dataset.processing = label === PROCESSING ? "true" : "false";
    weak.style.width = `${pctWeak}%`;
    strong.style.width = `${pctStrong}%`;
    paintLabel(num, label);
    b.title = tip;
    b.setAttribute("aria-label", label === PROCESSING ? tip : `AI \u68C0\u6D4B:${label}\u3002${tip}`);
  }
  var states = /* @__PURE__ */ new Map();
  var cards = /* @__PURE__ */ new Map();
  var waiting = [];
  var port = null;
  var enabled = true;
  var idleTip = null;
  var reason = null;
  var hooks = {};
  var highlightsVisible = true;
  var owner;
  function setState(key, st) {
    states.set(key, st);
    for (const el of cards.get(key) ?? []) if (el.isConnected) paint(el, st);
    reportSoon();
  }
  var reportTimer = null;
  function report() {
    reportTimer = null;
    if (!port || !owner.active) return;
    const page = pageCards();
    const n = { cards: page.length, read: 0, full: 0, excerpt: 0, done: 0, verified: 0, skip: 0, wait: 0, error: 0, via: {} };
    for (const key of new Set(Array.from(page, (card) => card.dataset.zhaiKey))) {
      const st = states.get(key);
      if (!st) continue;
      n.read++;
      if (st.scope === "excerpt") n.excerpt++;
      else n.full++;
      if (st.state === "done") n.done++;
      else if (st.state === "verified") n.verified++;
      else if (st.state === "skip") n.skip++;
      else if (st.state === "error" || st.state === "incomplete") n.error++;
      else n.wait++;
      if (st.via) n.via[st.via] = (n.via[st.via] ?? 0) + 1;
    }
    try {
      port.postMessage({ type: "stats", stats: n });
    } catch {
    }
  }
  function reportSoon() {
    if (reportTimer == null) reportTimer = setTimeout(report, 400);
  }
  function connect(openPort) {
    if (port) return;
    let p;
    try {
      p = openPort();
    } catch {
      return;
    }
    if (!p) return;
    port = p;
    p.onMessage.addListener((m) => {
      if (port !== p) return;
      if (m.type === "hello" || m.type === "enabled") {
        enabled = m.enabled !== false;
        idleTip = m.tip ?? null;
        reason = m.reason ?? null;
        owner.ready(enabled);
        setHighlightsVisible(m.highlights !== false);
        if (enabled) pump();
        else idleAll();
        repaintIdle();
        reportSoon();
      } else if (m.type === "hold") {
        const st = states.get(m.key);
        if (st && (st.state === "queued" || st.state === "running")) interrupted(m.key, st);
      } else if (m.type === "detail") {
        const st = states.get(m.key);
        if (!st) return;
        setState(m.key, { ...st, ...st.pending ?? {}, pending: null, state: "done", level: m.result.level, result: m.result, flagged: m.flagged });
        if (st.hl) showMarks(m.key);
        pump();
      } else if (m.type === "running") {
        const st = states.get(m.key);
        if (st) setState(m.key, { ...st, state: "running", sentAt: Date.now() });
      } else if (m.type === "allow") {
        const st = states.get(m.key);
        if (st) {
          setState(m.key, { ...st, ...m.mode === "verified" ? { state: "verified" } : {}, allow: { mode: m.mode, text: m.text, link: m.link } });
          if (m.mode === "verified") pump();
        }
      } else if (m.type === "partial-final") {
        const st = states.get(m.key);
        if (st?.partial) setState(m.key, { ...st, state: "incomplete" });
        pump();
      } else if (m.type === "result") {
        const st = states.get(m.key);
        if (st && m.partial) {
          setState(m.key, { ...st, state: "running", partial: m.result, sentAt: Date.now() });
        } else if (st) {
          setState(m.key, { ...st, partial: null, state: "done", level: m.result.level, result: m.result });
          const opened = st.scope === "excerpt" && [...cards.get(m.key) ?? []].find((card) => card.isConnected && isExpanded(card));
          if (opened) {
            states.delete(m.key);
            prepare(opened);
            if (st.want) onExpanded(opened);
          } else highlightExpanded(m.key, states.get(m.key));
        }
        pump();
      } else if (m.type === "skip") {
        const st = states.get(m.key);
        if (st) setState(m.key, { ...st, state: "skip", label: m.label, tip: m.tip });
        pump();
      } else if (m.type === "error") {
        const st = states.get(m.key);
        if (st?.pending || st?.partial) interrupted(m.key, st);
        else if (st) {
          dropMarks(m.key);
          setState(m.key, { ...st, state: "error", tip: m.message, hl: null, pending: null });
        }
        pump();
      }
    });
    p.onDisconnect.addListener(() => {
      if (port === p) {
        port = null;
        owner.ready(false);
        idleTip = null;
        reason = null;
        idleAll();
        repaintIdle();
      }
    });
  }
  function repaintIdle() {
    if (!owner.active) return;
    for (const [key, st] of states) if (st.state === "idle") setState(key, st);
    for (const card of pageCards()) if (!states.has(card.dataset.zhaiKey) && card.querySelector(`.${BADGE}`)) paint(card, { state: "idle" });
  }
  function interrupted(key, st) {
    dropMarks(key);
    if (st.pending && st.result) {
      setState(key, { ...st, state: "done", hl: null, pending: null });
    } else if (st.partial) {
      setState(key, { ...st, state: "incomplete" });
    } else {
      setState(key, { ...st, state: "idle", hl: null, pending: null });
      if (!waiting.includes(key)) waiting.push(key);
    }
  }
  var ANSWER_MS = 12e4;
  var retryTimer = setInterval(() => {
    let freed = false;
    const now = Date.now();
    for (const [key, st] of states) if ((st.state === "queued" || st.state === "running") && now - (st.sentAt ?? now) > ANSWER_MS) {
      interrupted(key, st);
      freed = true;
    }
    if (freed || waiting.length) pump();
  }, 5e3);
  function idleAll() {
    for (const [key, st] of states) if (st.state === "queued" || st.state === "running") {
      interrupted(key, st);
    }
  }
  var MAX_OUT = 2;
  function distance(key) {
    let best = Infinity;
    for (const el of cards.get(key) ?? []) {
      if (!el.isConnected) continue;
      const r = el.getBoundingClientRect();
      if (!r.height || !r.width || r.bottom < -600 || r.top > innerHeight + 1200) continue;
      best = Math.min(best, r.bottom < 0 ? innerHeight - r.bottom : Math.max(0, r.top));
    }
    return best;
  }
  function pump() {
    if (!owner.active) return;
    if (!port) {
      if (waiting.length) tryConnect();
      return;
    }
    if (!enabled || document.hidden) return;
    let out = 0, previews = 0;
    for (const st of states.values()) {
      if (st.state === "running" && st.partial) previews++;
      else if (st.state === "queued" || st.state === "running") out++;
    }
    if (previews >= 4) return;
    while (out < MAX_OUT && waiting.length) {
      let bi = -1, bd = Infinity;
      for (let i = 0; i < waiting.length; i++) {
        const d = distance(waiting[i]);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      }
      if (bi < 0) break;
      const key = waiting.splice(bi, 1)[0], st = states.get(key);
      if (!st || st.state !== "idle") continue;
      setState(key, { ...st, state: "queued", sentAt: Date.now() });
      try {
        port.postMessage({ type: "score", key, paragraphs: st.paragraphs, meta: st.meta });
        out++;
      } catch {
        setState(key, { ...st, partial: null, state: "idle" });
        waiting.push(key);
        return;
      }
    }
  }
  function prepare(card) {
    const key = card.dataset.zhaiKey;
    if (!owner.active || !card.isConnected || !key || states.has(key)) return;
    const t = readCard(card);
    if (!t) return;
    const base = { scope: t.scope, via: t.via, used: t.used, total: t.total, paragraphs: t.paragraphs, meta: cardMeta(card) };
    const chars = countTextChars(t.paragraphs.join("\n"));
    if (chars < MIN_TEXT_CHARS) {
      const scopeNote = t.scope === "excerpt" ? "\u5F53\u524D\u53EA\u8BFB\u5230\u6458\u8981\uFF0C\u5C55\u5F00\u5168\u6587\u540E\u4F1A\u91CD\u65B0\u68C0\u67E5\u3002" : t.scope === "preview" ? "\u5F53\u524D\u53EA\u8BFB\u5230\u8BD5\u8BFB\u90E8\u5206\u3002" : "";
      setState(key, { ...base, state: "skip", label: SHORT_TEXT_LABEL, tip: shortTextMessage(chars) + scopeNote });
      return;
    }
    setState(key, { ...base, state: "idle" });
    waiting.push(key);
    queueMicrotask(pump);
  }
  var near = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) {
      near.unobserve(e.target);
      prepare(e.target);
    }
  }, { rootMargin: "600px 0px 1200px 0px" });
  var wasCollapsed = /* @__PURE__ */ new Map();
  function adopt(card) {
    const key = keyOf(card);
    if (!key) return;
    const host = badgeHost(card);
    if (!host) return;
    let changed = card.dataset.zhaiKey !== key;
    if (changed) {
      cards.get(card.dataset.zhaiKey)?.delete(card);
      card.dataset.zhaiKey = key;
    }
    if (!cards.has(key)) cards.set(key, /* @__PURE__ */ new Set());
    if (!cards.get(key).has(card)) {
      cards.get(key).add(card);
      changed = true;
    }
    const expanded = isExpanded(card), opened = wasCollapsed.get(key) === true && expanded;
    wasCollapsed.set(key, !expanded);
    const st = states.get(key);
    if (st?.scope === "excerpt" && st.state !== "queued" && st.state !== "running" && isExpanded(card)) {
      dropMarks(key);
      states.delete(key);
      prepare(card);
      if (opened) onExpanded(card);
      return;
    }
    if (changed || !host.querySelector(`:scope > .${BADGE}`)) paint(card, st ?? { state: "idle" });
    if (opened) onExpanded(card);
    if (!st) near.observe(card);
  }
  var scanTimer = null;
  function scan() {
    scanTimer = null;
    if (!owner.active) return;
    for (const card of pageCards()) adopt(card);
    for (const [key, set] of cards) {
      for (const el of set) if (!el.isConnected) {
        near.unobserve(el);
        set.delete(el);
      }
      if (!set.size) {
        cards.delete(key);
        const st = states.get(key);
        if (st && (st.state === "queued" || st.state === "running") && !st.pending) {
          try {
            port?.postMessage({ type: "score-withdraw", key });
          } catch {
          }
          states.delete(key);
        }
        const i = waiting.indexOf(key);
        if (i >= 0) {
          waiting.splice(i, 1);
          states.delete(key);
        }
      }
    }
    if (states.size > 256) for (const [key, st] of states) {
      if (!cards.has(key) && !["queued", "running"].includes(st.state)) {
        dropMarks(key);
        states.delete(key);
        wasCollapsed.delete(key);
      }
      if (states.size <= 192) break;
    }
    for (const [key, st] of states) if (st.hl && st.flagged && st.state === "done") applyMarks(key);
    reportSoon();
  }
  var HL = { weak: "zhai-card-weak", strong: "zhai-card-strong" };
  var marks = /* @__PURE__ */ new Map();
  function registry(level) {
    const name = HL[level] ?? HL.weak;
    let hl = CSS.highlights.get(name);
    if (!hl) {
      hl = new Highlight();
      hl.priority = level === "strong" ? 2 : 1;
      CSS.highlights.set(name, hl);
    }
    return hl;
  }
  function dropMarks(key) {
    const m = marks.get(key);
    if (!m) return;
    for (const r of m.ranges) for (const name of Object.values(HL)) globalThis.CSS?.highlights?.get(name)?.delete(r);
    marks.delete(key);
  }
  function setHighlightsVisible(visible) {
    if (highlightsVisible === visible) return;
    highlightsVisible = visible;
    if (!visible) for (const key of marks.keys()) dropMarks(key);
    for (const [key, st] of states) {
      if (st.state !== "done") continue;
      if (visible && st.hl) applyMarks(key);
      setState(key, st);
      highlightExpanded(key, st);
    }
  }
  function applyMarks(key) {
    const st = states.get(key), before = marks.get(key);
    if (!highlightsVisible || !st?.hl || !st.flagged || !globalThis.CSS?.highlights || typeof Highlight !== "function") return 0;
    const roots = [...cards.get(key) ?? []].filter((card) => card.isConnected).map((card) => card.querySelector(".Post-RichText, .RichContent") ?? card);
    const indexes = roots.map((root) => textIndex(root)), nodes = indexes.flatMap((i) => i.nodes), text = indexes.map((i) => i.text).join("\n");
    if (before && before.text === text && before.nodes.length === nodes.length && before.nodes.every((n, i) => n === nodes[i])) return before.ranges.length;
    dropMarks(key);
    const ranges = [];
    for (const index of indexes) {
      let from = 0;
      for (const f of st.flagged) {
        const needle = strip(f.text);
        if (needle.length < 2) continue;
        let at = index.text.indexOf(needle, from);
        if (at < 0) at = index.text.indexOf(needle);
        if (at < 0) continue;
        from = at + needle.length;
        try {
          const r = rangeAt(index, at, needle.length);
          registry(f.level).add(r);
          ranges.push(r);
        } catch {
        }
      }
    }
    marks.set(key, { ranges, nodes, text });
    if ((before?.ranges.length ?? 0) !== ranges.length) setState(key, st);
    return ranges.length;
  }
  function hint(key, text) {
    for (const card of cards.get(key) ?? []) {
      const b = card.querySelector(`.${BADGE}`);
      if (!b) continue;
      b.dataset.hint = text;
      clearTimeout(b._zhaiHint);
      b._zhaiHint = setTimeout(() => {
        delete b.dataset.hint;
      }, 3200);
    }
  }
  function showMarks(key) {
    const st = states.get(key);
    if (!highlightsVisible || !st?.hl) return;
    if (!globalThis.CSS?.highlights) {
      setState(key, { ...st, hl: null });
      hint(key, "\u8FD9\u4E2A\u6D4F\u89C8\u5668\u4E0D\u652F\u6301\u53E5\u5B50\u9AD8\u4EAE");
      return;
    }
    if (!st.flagged.length) {
      setState(key, { ...st, hl: null });
      hint(key, "\u8FD9\u4E00\u6761\u6CA1\u6709\u88AB\u6807\u8BB0\u7684\u53E5\u5B50");
      return;
    }
    const n = applyMarks(key);
    if (n >= st.flagged.length) return;
    const collapsed = [...cards.get(key) ?? []].some((card) => card.isConnected && !isExpanded(card));
    if (collapsed) hint(key, "\u5C55\u5F00\u5168\u6587\u540E\u4F1A\u663E\u793A\u5168\u90E8\u53E5\u5B50\u9AD8\u4EAE");
    else if (n === 0) hint(key, "\u6CA1\u80FD\u5728\u9875\u9762\u91CC\u627E\u5230\u88AB\u6807\u8BB0\u7684\u53E5\u5B50");
  }
  function requestMarks(card) {
    const key = card.dataset.zhaiKey, st = states.get(key);
    if (!highlightsVisible || !st || st.state !== "done" || !port || !enabled) return;
    const full = readCard(card, DETAIL_MAX);
    if (st.flagged && (!full || full.used <= st.used)) {
      setState(key, { ...st, hl: true, want: false });
      showMarks(key);
      return;
    }
    if (!full) return;
    setState(key, { ...st, hl: true, want: false, state: "running", sentAt: Date.now(), pending: { scope: full.scope, via: full.via, used: full.used, total: full.total } });
    try {
      port.postMessage({ type: "detail", key, paragraphs: full.paragraphs, meta: st.meta });
    } catch {
      setState(key, { ...st, hl: null });
    }
  }
  function highlightExpanded(key, st) {
    if (!highlightsVisible || !st.want || !st.result.flagged) return;
    const card = [...cards.get(key) ?? []].find((c) => c.isConnected && isExpanded(c));
    if (card) requestMarks(card);
  }
  function onExpanded(card) {
    const key = card.dataset.zhaiKey, st = states.get(key);
    if (!highlightsVisible || !st || st.hl || st.off) return;
    if (st.state === "done") {
      if (st.result.flagged > 0) requestMarks(card);
    } else if (st.state === "idle" || st.state === "queued" || st.state === "running") setState(key, { ...st, want: true });
  }
  function onBadge(card) {
    const key = card.dataset.zhaiKey, st = states.get(key);
    if (!port || !enabled) {
      Promise.resolve(hooks.openPanel?.()).then((opened) => {
        if (opened === false) hint(key, "\u8BF7\u70B9\u6D4F\u89C8\u5668\u5DE5\u5177\u680F\u91CC\u7684\u300C\u4EBA\u4E4E\u300D\u56FE\u6807");
      }, () => {
      });
      return;
    }
    if (!st) return;
    if (!highlightsVisible && st.state === "done") {
      hint(key, HIGHLIGHTS_OFF);
      return;
    }
    if (st.hl) {
      dropMarks(key);
      setState(key, { ...st, hl: null, off: true });
      return;
    }
    if (st.state === "queued" || st.state === "running" || st.state === "idle") {
      hint(key, "\u68C0\u6D4B\u5B8C\u6210\u540E\u518D\u70B9,\u53EF\u4EE5\u9AD8\u4EAE\u53E5\u5B50");
      return;
    }
    if (st.state !== "done") return;
    setState(key, { ...st, off: false });
    requestMarks(card);
  }
  function badgeEvent(e) {
    if (!owner.active) return;
    const b = e.target instanceof Element ? e.target.closest(`.${BADGE}`) : null;
    if (!b) {
      const card2 = e.type === "click" && e.target instanceof Element ? e.target.closest(".ContentItem") : null;
      const key = card2?.dataset.zhaiKey;
      if (key && states.get(key)?.hl) for (const ms of [400, 1200, 3e3]) setTimeout(() => {
        if (states.get(key)?.hl && states.get(key).flagged) applyMarks(key);
      }, ms);
      return;
    }
    if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
    const card = b.closest("[data-zhai-key]");
    if (!card) return;
    e.preventDefault();
    e.stopPropagation();
    onBadge(card);
  }
  var openPortFn = null;
  var waking = false;
  var lastTry = 0;
  function tryConnect(force = false) {
    if (port || waking || !openPortFn) return;
    if (!force && Date.now() - lastTry < 5e3) return;
    lastTry = Date.now();
    if (!hooks.wake) {
      connect(openPortFn);
      return;
    }
    waking = true;
    Promise.resolve().then(() => hooks.wake()).catch(() => {
    }).then(() => {
      waking = false;
      if (openPortFn) connect(openPortFn);
    });
  }
  function startZhihuFeed(openPort, options = {}) {
    openPortFn = openPort;
    hooks = options;
    const observer = new MutationObserver((records) => {
      const own = ".zhai-badge, .zhai-answer-badge-row";
      const repairs = /* @__PURE__ */ new Set();
      for (const r of records) {
        if (r.type !== "attributes" && ![...r.removedNodes].some((n) => n.nodeType === 1 && (n.matches(own) || n.querySelector(own)))) continue;
        const card = r.target.closest?.("[data-zhai-key]");
        if (card?.isConnected && (r.type === "attributes" || !card.querySelector(".zhai-badge"))) repairs.add(card);
      }
      for (const card of repairs) adopt(card);
      if (scanTimer == null && records.some((r) => !(r.target.parentElement?.closest(own) || r.target.closest?.(own)) && (r.type === "attributes" || r.type === "characterData" || r.removedNodes.length || [...r.addedNodes].some((n) => !n.matches?.(own)))))
        scanTimer = setTimeout(scan, 80);
    });
    owner = badgeOwner(document, "zhihu", (active) => {
      if (active) {
        observer.observe(document.documentElement, {
          childList: true,
          characterData: true,
          subtree: true,
          attributeFilter: ["data-zop", "data-answer-id", "name"]
        });
        scan();
      } else {
        observer.disconnect();
        near.disconnect();
        clearTimeout(scanTimer);
        scanTimer = null;
        for (const key of marks.keys()) dropMarks(key);
        for (const set of cards.values()) for (const card of set)
          card.querySelectorAll(".zhai-badge, .zhai-answer-badge-row").forEach((el) => el.remove());
        cards.clear();
        states.clear();
        wasCollapsed.clear();
        waiting.length = 0;
      }
    });
    let frame2 = null;
    const resume = () => {
      if (waiting.length && frame2 == null) frame2 = requestAnimationFrame(() => {
        frame2 = null;
        pump();
      });
    };
    document.addEventListener("visibilitychange", resume);
    document.addEventListener("scroll", resume, { passive: true });
    document.addEventListener("click", badgeEvent, true);
    document.addEventListener("keydown", badgeEvent, true);
    const reconnect2 = () => tryConnect(true);
    reconnect2.stop = () => {
      clearInterval(retryTimer);
      observer.disconnect();
      near.disconnect();
      clearTimeout(scanTimer);
      clearTimeout(reportTimer);
      if (frame2 != null) cancelAnimationFrame(frame2);
      document.removeEventListener("visibilitychange", resume);
      document.removeEventListener("scroll", resume);
      document.removeEventListener("click", badgeEvent, true);
      document.removeEventListener("keydown", badgeEvent, true);
      openPortFn = null;
      enabled = false;
      const old = port;
      port = null;
      old?.disconnect();
      owner.stop();
    };
    owner.start();
    reconnect2();
    return reconnect2;
  }

  // static/badge-motion.css
  var badge_motion_default = '/* Only active work moves. Keep the resting SVG visible in queues and reduced motion. */\n@media (prefers-reduced-motion: no-preference) {\n  @keyframes zhihuman-dot-wave {\n    0%, 50%, 100% { transform: translateY(0); opacity: .58; }\n    25% { transform: translateY(-1.5px); opacity: 1; }\n  }\n  :is(.zhai-badge, .zhb-badge, .zh-douban-badge):is([data-state="reading"], [data-state="running"]) [data-zh-dots] > circle {\n    animation: zhihuman-dot-wave 1.4s ease-in-out infinite backwards;\n    animation-delay: var(--zh-dot-delay, 0s);\n  }\n  [data-zh-dots] > circle:nth-child(2) { --zh-dot-delay: .16s; }\n  [data-zh-dots] > circle:nth-child(3) { --zh-dot-delay: .32s; }\n}\n';

  // static/zhihu_feed.css
  var zhihu_feed_default = `/* The title and badge share a row when both have room. On narrow cards the badge wraps right. */
.ContentItem-title:has(> .zhai-badge) {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 4px 12px;
}
.ContentItem-title:has(> .zhai-badge),
.ContentItem-title:has(> .zhai-badge) a {
  white-space: normal;
  overflow-wrap: anywhere;
}
.ContentItem-title:has(> .zhai-badge) > :not(.zhai-badge) {
  flex: 1 1 10rem;
  min-inline-size: 0;
  max-inline-size: max-content;
}
.ContentItem-title > .zhai-badge { order: 1; margin-block-start: 4px; margin-inline-start: auto; }

/* Question pages have native author controls. Give the badge its own right-aligned line. */
.zhai-answer-badge-row { display: flex; justify-content: flex-end; clear: both; margin-block-start: 4px; }

.zhai-badge {
  --zhai-fg: #6b7280; --zhai-track: #e5e7eb; --zhai-bd: #d9dce1; --zhai-bg: #ffffff; --zhai-weak: #e0a021; --zhai-strong: #d5392c;
  display: inline-flex; flex: none; align-items: center; gap: 6px; box-sizing: border-box;
  height: 20px; padding: 0 7px; border: 1px solid var(--zhai-bd); border-radius: 10px; background: var(--zhai-bg);
  font: 500 11px/1 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; color: var(--zhai-fg);
  font-variant-numeric: tabular-nums; white-space: nowrap; cursor: pointer; user-select: none; position: relative;
}
.zhai-badge:focus-visible { outline: 2px solid #1d4f9c; outline-offset: 2px; }
.zhai-badge[data-state="verified"], .zhai-badge[data-state="skip"], .zhai-badge[data-state="error"] { cursor: default; }
html[data-theme="dark"] .zhai-badge { --zhai-fg: #9aa0a8; --zhai-track: #3a3d42; --zhai-bd: #3a3d42; --zhai-bg: #1f2125; --zhai-weak: #d79a2b; --zhai-strong: #e5584c; }
.zhai-bar { position: relative; width: 44px; height: 6px; border-radius: 3px; background: var(--zhai-track); overflow: hidden; }
.zhai-bar i { position: absolute; left: 0; top: 0; bottom: 0; width: 0; transition: width .3s; }
.zhai-weak { background: var(--zhai-weak); }
.zhai-strong { background: var(--zhai-strong); }
.zhai-num { min-width: 26px; text-align: right; }
/* Levels: the model's whole-text verdict is AI / some sentences flagged / nothing notable. */
.zhai-badge[data-level="ai"] { --zhai-fg: #b3261e; --zhai-bd: #e9a59f; --zhai-bg: #fdeceb; }
.zhai-badge[data-level="some"] { --zhai-fg: #8a5200; --zhai-bd: #ecc98a; --zhai-bg: #fff6e2; }
.zhai-badge[data-level="clear"] { --zhai-fg: #2f6f3e; }
html[data-theme="dark"] .zhai-badge[data-level="ai"] { --zhai-fg: #ff9a90; --zhai-bd: #7a3530; --zhai-bg: #3a1f1d; }
html[data-theme="dark"] .zhai-badge[data-level="some"] { --zhai-fg: #f0b95a; --zhai-bd: #6b5220; --zhai-bg: #33290f; }
html[data-theme="dark"] .zhai-badge[data-level="clear"] { --zhai-fg: #7fcf93; }
/* Not scored yet: quiet, no bar fill. */
.zhai-badge[data-state="idle"], .zhai-badge[data-state="skip"], .zhai-badge[data-state="queued"] { opacity: .6; }
.zhai-badge[data-state="idle"] .zhai-bar, .zhai-badge[data-state="skip"] .zhai-bar, .zhai-badge[data-state="error"] .zhai-bar { display: none; }
.zhai-badge[data-processing="true"], .zhai-badge[data-state="running"], .zhai-badge[data-state="incomplete"] {
  min-inline-size: 100px; justify-content: center; opacity: 1;
}
.zhai-badge[data-state="running"] .zhai-bar, .zhai-badge[data-processing="true"] .zhai-bar,
.zhai-badge[data-state="incomplete"] .zhai-bar { display: none; }
.zhai-badge[data-state="incomplete"], .zhai-badge[data-state="running"][data-processing="false"] { border-style: dashed; }
@media (prefers-reduced-motion: reduce) { .zhai-bar i { transition: none; } }
/* On the reviewed allowlist: not scored, a check mark instead of the bar. */
.zhai-badge[data-state="verified"] { --zhai-fg: #2f6f3e; --zhai-bd: #a9d3b4; --zhai-bg: #ecf7ef; }
html[data-theme="dark"] .zhai-badge[data-state="verified"] { --zhai-fg: #7fcf93; --zhai-bd: #2f5a3a; --zhai-bg: #19291e; }
.zhai-badge[data-state="verified"] .zhai-bar { display: none; }
.zhai-badge[data-state="verified"] .zhai-num::before, .zhai-badge[data-allow="noted"] .zhai-num::after { content: "\u2713"; font-weight: 700; color: #2f6f3e; }
.zhai-badge[data-state="verified"] .zhai-num::before { margin-right: 3px; color: inherit; }
.zhai-badge[data-allow="noted"] .zhai-num::after { margin-left: 3px; }
html[data-theme="dark"] .zhai-badge[data-allow="noted"] .zhai-num::after { color: #7fcf93; }
/* Only the collapsed excerpt could be read: dashed outline. */
.zhai-badge[data-state="done"][data-scope="excerpt"] { border-style: dashed; }
/* Sentence highlights of one card are on: the badge reads as pressed. */
.zhai-badge[data-hl="on"] { box-shadow: 0 0 0 2px color-mix(in srgb, var(--zhai-fg) 45%, transparent); }
::highlight(zhai-card-weak) { background-color: rgba(255, 196, 0, 0.38); }
::highlight(zhai-card-strong) { background-color: rgba(230, 60, 45, 0.32); }
/* A short note for a click that has no visible effect yet. */
.zhai-badge[data-hint]::after {
  content: attr(data-hint); position: absolute; right: 0; top: calc(100% + 6px); z-index: 20;
  padding: 5px 8px; border-radius: 6px; background: #1f2125; color: #fff; font: 400 12px/1.3 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; white-space: nowrap; pointer-events: none;
}
.Post-Title > .zhai-badge { margin-inline-start: 12px; vertical-align: middle; white-space: nowrap; }

.zhai-badge[data-processing="true"] .zhai-num { display: flex; justify-content: center; }
`;

  // integrations/tampermonkey.css
  var tampermonkey_default = "#zhihuman-toggle, #zhihuman-panel {\n  position: fixed;\n  right: 20px;\n  z-index: 900;\n  color-scheme: light dark;\n  color: CanvasText;\n  background: Canvas;\n  border: 1px solid GrayText;\n  border-radius: 10px;\n  box-shadow: 0 4px 20px #0002;\n  font: 14px/1.4 system-ui, sans-serif;\n}\n#zhihuman-toggle {\n  bottom: 24px;\n  padding: 8px 12px;\n  cursor: pointer;\n}\n#zhihuman-panel {\n  bottom: 72px;\n  width: min(27rem, calc(100vw - 40px));\n  overflow: hidden;\n}\n#zhihuman-panel[hidden] { display: none; }\n#zhihuman-panel > p { margin: 0; padding: 8px 12px; }\n#zhihuman-panel > iframe {\n  display: block;\n  width: 100%;\n  height: min(20rem, 65vh);\n  border: 0;\n}\n";

  // integrations/tampermonkey.js
  var detector = new URL("detector/?mode=zhihu", "https://sibozhu.github.io/ZhiHuman/");
  var toggle = document.createElement("button");
  toggle.type = "button";
  toggle.id = "zhihuman-toggle";
  toggle.textContent = "\u4EBA\u4E4E";
  toggle.setAttribute("aria-controls", "zhihuman-panel");
  toggle.setAttribute("aria-expanded", "false");
  var panel = document.createElement("aside");
  panel.id = "zhihuman-panel";
  panel.hidden = true;
  panel.setAttribute("aria-label", "\u4EBA\u4E4E\u672C\u5730\u68C0\u6D4B");
  var status = document.createElement("p");
  status.textContent = "\u6B63\u5728\u8FDE\u63A5\u68C0\u6D4B\u9762\u677F\u2026";
  panel.append(status);
  var frame;
  var bridge;
  var disconnect;
  var reconnect = startZhihuFeed(() => {
    if (!bridge) return null;
    const port2 = bridge;
    return {
      postMessage: (value) => port2.postMessage(value),
      onMessage: { addListener: (listener) => {
        port2.onmessage = ({ data }) => {
          if (data.type === "hello") status.hidden = true;
          listener(data);
        };
      } },
      onDisconnect: { addListener: (listener) => {
        disconnect = listener;
      } }
    };
  }, {
    // A click on a badge that cannot be scored yet opens the panel, where the model is prepared.
    openPanel: () => {
      if (panel.hidden) toggle.click();
    }
  });
  toggle.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute("aria-expanded", String(!panel.hidden));
    if (frame) return;
    frame = document.createElement("iframe");
    frame.title = "\u4EBA\u4E4E\u68C0\u6D4B\u6A21\u578B";
    frame.referrerPolicy = "no-referrer";
    frame.allow = "webgpu";
    frame.addEventListener("load", () => {
      bridge?.close();
      disconnect?.();
      const { port1, port2 } = new MessageChannel();
      bridge = port1;
      reconnect();
      frame.contentWindow.postMessage({ type: "zhihuman:connect" }, detector.origin, [port2]);
    });
    frame.src = detector.href;
    panel.append(frame);
    setTimeout(() => {
      if (status.hidden) return;
      status.textContent = "\u68C0\u6D4B\u9762\u677F\u8FDE\u63A5\u8D85\u65F6\uFF0C\u53EF\u5237\u65B0\u77E5\u4E4E\u9875\u9762\u91CD\u8BD5\u3002";
    }, 8e3);
  });
  GM_addStyle([zhihu_feed_default, badge_motion_default, tampermonkey_default].join("\n"));
  document.body.append(panel, toggle);
})();
