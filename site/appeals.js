// The appeals pages (申诉公示): the board (/allowlist/), one appeal (/review/<p>/<t>/<id>) and the form
// (/review/new/), told apart by data-page on #appeals. scripts/site.mjs builds assets/appeals.js from
// src/appeal_rules.js (as R) and this file, in one strict function: every rule, check and sentence shown comes from R.
//
// Everything that comes from the endpoint or from Firestore goes into the page with textContent, never as HTML.
// Nothing loads from Cloudflare before the reader agrees to the one-time notice, nothing is sent before a button is
// pressed, and nothing is read on a timer. Once this browser has agreed, the appeal page and the form start
// Turnstile as soon as they open, so that the token is ready when the button is pressed (the owner's decision of
// 12-15); the token is still sent only with that request.

function appeals() {
  // The website is zhihuman.web.app: Turnstile only answers for that host. Any other address of the same site
  // (zhihuman.firebaseapp.com) goes there with its path, query and # part (a loopback address is a local build).
  if (location.hostname !== R.HOST && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
    location.replace(R.SITE + location.pathname + location.search + location.hash);
    return;
  }
  const root = document.getElementById("appeals");
  if (!root) return;
  const ENDPOINT = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(root.dataset.endpoint || "") ? root.dataset.endpoint : "";
  const SITEKEY = root.dataset.sitekey || "";
  const T = R.TEXT;

  // ---------------------------------------------------------------------------------------------------------------
  // Small things.

  // An element with text children only: strings become text nodes. `props` sets attributes, a class, listeners.
  function h(tag, props) {
    const e = document.createElement(tag);
    for (const k of Object.keys(props || {})) {
      const v = props[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") e.className = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : String(v));
    }
    for (let i = 2; i < arguments.length; i++) {
      const kids = [].concat(arguments[i]);
      for (const c of kids) if (c !== null && c !== undefined && c !== false) e.append(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return e;
  }
  const $ = (sel, from) => (from || root).querySelector(sel);
  const say = (node, text) => { if (node) { node.textContent = text || ""; delete node.dataset.progress; } };
  // What a request is doing while the reader waits, in the line where its error would be said: plainly, not as one.
  const progress = (node, text) => { if (node) { node.textContent = text; node.dataset.progress = ""; } };
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const outLink = (href, kids) => h("a", { href: href, target: "_blank", rel: "noopener noreferrer nofollow ugc" }, kids);
  const number = (n) => (Number.isSafeInteger(n) && n >= 0 ? n.toLocaleString("zh-CN") : "—");

  // Browser storage: every access may throw (blocked site data, private windows), and the page works without it.
  function storage(session) { try { return session ? window.sessionStorage : window.localStorage; } catch (e) { return null; } }
  function load(key, session) { try { const s = storage(session); return s ? s.getItem(key) : null; } catch (e) { return null; } }
  function save(key, value, session) { try { const s = storage(session); if (s) { s.setItem(key, value); return true; } } catch (e) { /* not kept */ } return false; }
  function drop(key, session) { try { const s = storage(session); if (s) s.removeItem(key); } catch (e) { /* nothing kept */ } }
  function loadJson(key, session) { try { const v = load(key, session); return v ? JSON.parse(v) : null; } catch (e) { return null; } }

  // The browser's random number (16 bytes): one vote, one appeal and one report per browser and appeal. Only here.
  let memoryVid = null;
  function vid() {
    const kept = load(R.STORAGE.vid);
    if (kept && R.VID_RE.test(kept)) return kept;
    if (!memoryVid) memoryVid = R.base64url(Array.from(crypto.getRandomValues(new Uint8Array(16))));
    save(R.STORAGE.vid, memoryVid);
    return memoryVid;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The endpoint. GET with a query, POST with a JSON body as text/plain (no preflight), never with credentials or a
  // referrer. The answer is { ok: true, ... } or { ok: false, error }; anything else is `network`. A request that
  // carries no Turnstile token is tried once more after `busy` (the endpoint does not queue).
  const QUIET = { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", redirect: "follow" };
  async function ask(query, body) {
    if (!ENDPOINT) return { ok: false, error: "network" };
    const url = body ? ENDPOINT : ENDPOINT + "?" + Object.keys(query).map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(query[k])).join("&");
    for (let attempt = 0; ; attempt++) {
      let answer = null;
      try {
        const r = await fetch(url, body ? Object.assign({ method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }, QUIET) : QUIET);
        answer = await r.json();
      } catch (e) { answer = null; }
      if (!answer || typeof answer !== "object" || !(answer.ok === true || (answer.ok === false && typeof answer.error === "string"))) answer = { ok: false, error: "network" };
      if (answer.ok || answer.error !== "busy" || attempt > 0 || (body && body.token)) return answer;
      await sleep(2000 + Math.random() * 2000);
    }
  }
  // A POST body is checked by the same function the endpoint runs first; one it would refuse is not sent.
  async function post(body) {
    const c = R.checkRequest(JSON.stringify(body));
    if (!c.ok) return { ok: false, error: c.code };
    return ask(null, body);
  }
  // A Firestore REST document, read directly (owner's decision 8/9): { status, json? }.
  async function readDoc(url, signal) {
    try {
      const r = await fetch(url, { ...QUIET, signal });
      return r.status === 200 ? { status: 200, json: await r.json() } : { status: r.status };
    } catch (e) { return { status: 0 }; }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The one-time notice and Turnstile.

  function agreed() { return load(R.STORAGE.consent) === R.STORAGE.consentValue; }
  // Shown in place of `spot` (the buttons that asked): resolves true once the reader agrees (and remembers it when
  // the browser keeps it; otherwise it asks again next time), false if they do not. Nothing is loaded meanwhile.
  // One notice on the page at a time: asking again while it is shown gets the same answer, never a second notice.
  // Another spot that asks meanwhile (the report while the vote waits) takes the notice over, so it stands where the
  // reader now is, and the one answer goes to every request that asked. Callers check again after the answer
  // whether another click got there first.
  let asking = null;
  function consent(spot) {
    if (agreed()) return Promise.resolve(true);
    // A notice the page drew over (a redraw of the appeal) answers no: nothing can be agreed to on it any more.
    if (asking && !asking.box.isConnected) asking.end(false);
    if (asking) {
      if (asking.spot !== spot) asking.place(spot);
      return asking.answer;
    }
    let resolve;
    const state = { spot: null, answer: new Promise((r) => { resolve = r; }) };
    state.end = (yes) => {
      if (asking !== state) return;
      asking = null;
      if (yes) save(R.STORAGE.consent, R.STORAGE.consentValue);
      state.box.remove();
      state.spot.hidden = false;
      // The keyboard stays where the reader was: on the buttons the notice stood in for.
      const back = state.spot.querySelector("button:not([disabled])") || state.spot.querySelector("button");
      if (back && state.spot.isConnected) back.focus();
      resolve(yes);
    };
    state.place = (next) => {
      if (state.spot) state.spot.hidden = false;
      state.spot = next;
      next.hidden = true;
      next.after(state.box);
      const first = state.box.querySelector("button");
      if (first) first.focus();
    };
    state.box = h("div", { class: "consent", role: "group", "aria-label": "人机验证和境外处理" },
      h("p", null, T.consent, h("a", { href: T.privacyHref }, T.privacyLabel)),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "btn primary", "data-agree": true, onclick: () => state.end(true) }, T.consentAgree),
        h("button", { type: "button", class: "btn", "data-decline": true, onclick: () => state.end(false) }, T.consentDecline)));
    asking = state;
    state.place(spot);
    return state.answer;
  }

  // After a request, the keyboard goes back to where the reader started it: the button is disabled while it is sent,
  // which drops focus to <body>, and a redraw can take it away. `starts` are tried in order (functions, so that a
  // button drawn again is found anew), then `line`, a role=status line made focusable for this.
  // Each request takes a ticket when it starts (`started()`): the element that had focus then, and its place among
  // the page's requests. Only focus still on <body> or still on that element is moved: focus the reader has moved
  // somewhere else meanwhile stays there. <body> counts only while no later request has started: that one's button
  // dropped focus there too, and the reader went on from this one to it, so this one does not pull them back.
  let requests = 0;
  function started() { return { at: document.activeElement, n: ++requests }; }
  function refocus(ticket, starts, line) {
    const now = document.activeElement, idle = !now || now === document.body;
    if (!(idle ? ticket.n === requests : now === ticket.at)) return;
    for (const find of starts) {
      const e = typeof find === "function" ? find() : find;
      if (e && e.isConnected && !e.disabled && e.getClientRects().length) return e.focus();
    }
    if (line && line.isConnected && line.textContent && line.getClientRects().length) {
      line.tabIndex = -1;
      line.focus();
    }
  }

  let turnstileReady = null;
  function turnstile() {
    if (!turnstileReady) {
      turnstileReady = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        s.async = true;
        s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile")));
        s.onerror = () => { turnstileReady = null; reject(new Error("turnstile")); };
        document.head.append(s);
      });
    }
    return turnstileReady;
  }
  // The connections a request will need, opened while the reader is still choosing (they close after a few idle
  // seconds, so this is done again when it may be needed). Only after the notice was agreed to: before that the
  // form contacts neither Google nor Cloudflare.
  const warmedAt = {};
  function warm() {
    if (!agreed()) return;
    const hosts = [["https://challenges.cloudflare.com", null]];
    if (ENDPOINT) hosts.push(["https://script.google.com", "anonymous"], ["https://script.googleusercontent.com", "anonymous"]);
    for (const [href, cors] of hosts) {
      if (Date.now() - (warmedAt[href] || 0) < 8000) continue;
      warmedAt[href] = Date.now();
      const old = document.head.querySelector('link[rel="preconnect"][href="' + href + '"]');
      if (old) old.remove();
      document.head.append(h("link", { rel: "preconnect", href: href, crossorigin: cors }));
    }
  }

  // One token for one request, from a widget that shows itself only when Cloudflare wants the reader to act. null
  // when there is none (the caller says TEXT.turnstileError); there is no way around it. `started(stop)` is given a
  // function that gives the request up (its widget goes).
  async function token(action, holder, started) {
    let api;
    try { api = await turnstile(); } catch (e) { return null; }
    return new Promise((resolve) => {
      const box = h("div", { class: "ts-widget" });
      holder.append(box);
      let id = null, settled = false;
      const end = (value) => {
        if (settled) return;
        settled = true;
        try { if (id !== null && id !== undefined) api.remove(id); } catch (e) { /* already gone */ }
        box.remove();
        resolve(value);
      };
      if (started) started(() => end(null));
      if (settled) return;
      try {
        // Below 300 px (a 320 px phone) the normal widget would not fit: the compact one is 150 px wide.
        id = api.render(box, {
          sitekey: SITEKEY, action: action, appearance: "interaction-only", size: (holder.clientWidth || 0) < 300 ? "compact" : "normal", "response-field": false, "refresh-expired": "never",
          callback: (t) => end(typeof t === "string" && R.TOKEN_RE.test(t) ? t : null),
          "error-callback": () => { end(null); return true; },
          "expired-callback": () => end(null),
          "timeout-callback": () => end(null),
        });
      } catch (e) { end(null); }
    });
  }
  // A token asked for ahead, when the page that will need it opens (only in a browser that has agreed): { action,
  // holder, promise, at, done, stop }. The first request of that kind in that place takes it; Cloudflare's tokens
  // last 300 s, so one older than 270 s is not used. Any other request gives it up and asks for its own.
  let early = null;
  function prefetch(action, holder) {
    if (!agreed() || !SITEKEY || early) return;
    warm();
    const e = { action: action, holder: holder, at: 0, done: false, stop: null };
    e.promise = token(action, holder, (stop) => { e.stop = stop; if (e.dropped) stop(); }).then((t) => { e.done = true; e.at = Date.now(); return t; });
    early = e;
  }
  async function takeToken(action, holder) {
    const e = early;
    early = null;
    warm();
    if (e && e.action === action && e.holder === holder) {
      const t = await e.promise;
      if (t && Date.now() - e.at < 270000) return t;
    } else if (e && !e.done) {
      e.dropped = true;
      if (e.stop) e.stop();
    }
    return token(action, holder);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The board: /allowlist/.

  function board() {
    // Older cached HTML has no reading pane. Offer a fresh load without an automatic reload loop.
    if (!$(".board-spread")) {
      const link = h("a", { href: "/allowlist/?view=reader" }, "打开新版申诉公示");
      $("[data-status]")?.replaceChildren(link);
      return;
    }
    const list = $("[data-list]"), status = $("[data-status]"), more = $("[data-more]"), last = $("[data-last]");
    // Reuse the detail reader. Only a deliberately opened claim can use the endpoint fallback.
    // Previews use public, visible Firestore documents, two at a time, never persisted.
    const spread = $(".board-spread"), pane = $(".reader-body"), directory = $("[data-directory]");
    const position = $(".reader-pos"), sites = $(".board-sites"), order = $("[data-order]");
    const prev = $('[data-step="-1"]'), forward = $('[data-step="1"]'), toggle = $("[data-auto]"), stay = $("[data-stay]");
    const autoKey = "zh-appeals-auto-next";
    toggle.setAttribute("aria-checked", String(load(autoKey) !== "off"));
    const rows = new Map(), visible = new Set(), reads = new Map();
    const locked = () => !!reader?.busy();
    let current = null, reader = null, filter = "", timer = 0, previewCount = 0, continueFrom = null;
    const savedOrder = load(R.STORAGE.sort);
    let sort = R.LIST.sorts.includes(savedOrder) ? savedOrder : "new", pageNo = 0, loading = false, run = 0;
    const totals = $("[data-totals]"), warning = $("[data-count-error]");
    const sorts = $(".board-tools"), paging = $("[data-paging]");
    const keys = ["claims", "votes", "today"];
    const observer = window.IntersectionObserver && new IntersectionObserver(entries => {
      for (const e of entries) {
        const row = rows.get(e.target.dataset.key);
        if (!row || row.li !== e.target) continue;
        if (e.isIntersecting) visible.add(row);
        else visible.delete(row);
      }
      pump();
    }, { root: $(".board-list") });

    // A visible preview can supply the first read of its pane. Consume it once, never
    // reuse it for a refresh or a second visit, and forget it when leaving this tab.
    function documentFor(key) {
      const row = rows.get(key);
      if (row?.fresh) {
        const { value, expires } = row.fresh;
        row.fresh = null;
        if (expires > Date.now()) return Promise.resolve(value);
      }
      if (!reads.has(key)) {
        const p = readDoc(R.claimDocUrl(key), AbortSignal.timeout?.(5000)).then(doc => {
          const c = doc.status === 200 && R.claimFromDoc(doc.json);
          return c && c.key === key ? c : null;
        }).finally(() => { if (reads.get(key) === p) reads.delete(key); });
        reads.set(key, p);
      }
      return reads.get(key);
    }
    function preview(row, c) {
      const hidden = c.xh || [];
      const part = (!hidden.includes("ext") && c.xe) || (!hidden.includes("web") && c.xw);
      say(row.preview, part ? Array.from(part.text).slice(0, 88).join("") : hidden.length ? "摘录已暂时隐藏" : "没有公开摘录，可查看原文");
      row.loaded = true;
      if (!find.hidden && input.value) matches();
    }
    function pump() {
      if (document.hidden || !reader) return;
      for (const row of visible) {
        if (previewCount >= 2) return;
        if (row === current || row.li.hidden || row.loaded || row.pending) continue;
        row.pending = true;
        previewCount++;
        documentFor(row.key).then(c => {
          if (rows.get(row.key) !== row || row === current || row.loaded) return;
          if (c) {
            preview(row, c);
            if (!document.hidden && !c.xh) row.fresh = { value: c, expires: Date.now() + R.LIMITS.refocusMs };
          } else {
            row.loaded = true;
            say(row.preview, "选择后查看申诉");
          }
        }).finally(() => { previewCount--; row.pending = false; pump(); });
      }
    }
    function stop() {
      clearTimeout(timer);
      stay.hidden = true;
    }
    function closeReader() {
      stop();
      reader?.dispose();
      reader = current = continueFrom = null;
      pane.replaceChildren();
    }
    function clearRows() {
      closeReader();
      observer?.disconnect();
      visible.clear();
      rows.clear();
      say($("[data-find-note]"), "");
      reads.clear();
      list.replaceChildren();
      spread.hidden = true;
      directory.setAttribute("aria-expanded", "false");
    }
    function selection() { return Array.from(rows.values()).filter(row => !row.li.hidden); }
    function updateNav() {
      const all = selection(), index = all.indexOf(current);
      prev.disabled = index <= 0;
      forward.disabled = index < 0 || (index === all.length - 1 && (more.hidden || loading));
      position.replaceChildren(h("b", null, String(index + 1).padStart(2, "0")), " / " + all.length);
    }
    function afterVote() {
      stop();
      if (locked() || $(".report-form:not([hidden])") || toggle.getAttribute("aria-checked") !== "true" || document.hidden) return;
      const all = selection(), next = all[all.indexOf(current) + 1];
      if (!next) return;
      stay.hidden = false;
      function tick(seconds) {
        if (seconds > 0) {
          say(stay, seconds + " 秒后下一条 · 停留");
          timer = setTimeout(() => tick(seconds - 1), 1000);
          return;
        }
        stop();
        if (!document.hidden && !next.li.hidden && rows.get(next.key) === next) openRow(next, true);
      }
      tick(4);
    }
    function openRow(row, scroll = false) {
      if (!row || locked()) return;
      const opened = directory.getAttribute("aria-expanded") === "true";
      if (current) current.link.removeAttribute("aria-current");
      closeReader();
      directory.setAttribute("aria-expanded", "false");
      current = row;
      row.link.setAttribute("aria-current", "true");
      updateNav();
      const rail = $(".board-list"), rect = rail.getBoundingClientRect(), box = row.li.getBoundingClientRect();
      if (box.top < rect.top || box.bottom > rect.bottom) rail.scrollTop += box.top - rect.top - 10;
      if (box.left < rect.left || box.right > rect.right) rail.scrollLeft += box.left - rect.left;
      if (scroll && (opened || $(".board-pane").getBoundingClientRect().top < document.querySelector(".top").offsetHeight)) {
        $(".board-pane").scrollIntoView({ block: "start", behavior: "instant" });
      }
      const host = h("div", { class: "inline-claim" }, h("p", { class: "muted", role: "status" }, "正在读取摘录…"));
      pane.replaceChildren(host);
      reader = claimPage(null, {
        key: row.key, host, documentFor, stop, afterVote,
        update(c) { preview(row, c); },
        unavailable(state) {
          if (state === "paused") return paused();
          row.loaded = true;
          say(row.preview, state === "error" ? "暂时无法读取" : "申诉已不可见");
          if (!find.hidden) matches();
        },
      });
      pump();
    }
    function step(delta) {
      if (locked()) return;
      stop();
      const all = selection(), index = all.indexOf(current), next = all[index + delta];
      if (next) openRow(next, true);
      else if (delta > 0 && !more.hidden && !loading) { continueFrom = current; loadMore(); }
    }
    function renderTabs() {
      const all = Array.from(rows.values());
      const partial = !more.hidden || !last.hidden;
      sites.replaceChildren(...["", "zhihu", "douban", "bili"].map(p => {
        const count = all.filter(r => !p || r.p === p).length;
        return h("button", { type: "button", "data-site": p, "aria-pressed": String(p === filter), onclick: () => {
          if (locked() || filter === p) return;
          continueFrom = null;
          filter = p;
          renderTabs();
          applyFilter();
          $('.board-sites [data-site="' + p + '"]').focus({ preventScroll: true });
        } }, p ? R.PLATFORMS[p].name : partial ? "已加载" : "全部", h("small", null, number(count)));
      }));
    }
    function applyFilter() {
      for (const row of rows.values()) row.li.hidden = !!filter && row.p !== filter;
      const shown = selection();
      spread.hidden = !shown.length;
      if (!shown.length) {
        if (current) current.link.removeAttribute("aria-current");
        closeReader();
        return say(status, more.hidden ? "没有这个平台的申诉。" : "已加载的申诉中没有这个平台，可以加载更多。");
      }
      say(status, "");
      if (!shown.includes(current)) openRow(shown[0]);
      else updateNav();
      pump();
    }
    function item(raw) {
      if (!raw || typeof raw !== "object") return null;
      const o = { n: raw.h + raw.a };
      for (const k of ["key", "p", "t", "id", "t0", "at", "nsub", "h", "a"]) if (Object.hasOwn(raw, k)) o[k] = raw[k];
      return R.publicClaim(o);
    }
    function addRow(c) {
      if (rows.has(c.key)) return;
      const line = h("span", { class: "row-excerpt" }, "读取摘录…");
      const link = h("a", { href: R.reviewPath(c.key), onclick: ev => {
        if (ev.button || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
        ev.preventDefault();
        openRow(row, true);
      } }, h("span", { class: "row-title" }, h("b", null, R.postLabel(c)), h("time", null, R.dayOf(c.at))), line);
      const li = h("li", { "data-key": c.key }, link);
      const row = { key: c.key, p: c.p, li, link, preview: line };
      rows.set(c.key, row);
      list.append(li);
      if (observer) observer.observe(li);
      else say(line, "选择后查看申诉");
    }
    for (const button of [prev, forward]) button.addEventListener("click", () => step(Number(button.dataset.step)));
    stay.addEventListener("click", stop);
    toggle.addEventListener("click", () => {
      const enabled = toggle.getAttribute("aria-checked") !== "true";
      toggle.setAttribute("aria-checked", String(enabled));
      save(autoKey, enabled ? "on" : "off");
      stop();
    });
    directory.addEventListener("click", () => {
      stop();
      const open = directory.getAttribute("aria-expanded") !== "true";
      directory.setAttribute("aria-expanded", String(open));
      if (open) $(".board-list").scrollIntoView({ block: "start", behavior: "instant" });
    });
    document.addEventListener("visibilitychange", () => {
      stop();
      if (document.hidden) {
        for (const row of rows.values()) row.fresh = null;
        return;
      }
      reader?.refresh();
      pump();
    });
    document.addEventListener("keydown", ev => {
      stop();
      if (ev.defaultPrevented || ev.isComposing || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey ||
          locked() || !current || ev.target.closest("input,textarea,select,[contenteditable],.appearance,.report-form,.consent") ||
          window.getSelection()?.toString() || spread.getBoundingClientRect().bottom < 90) return;
      const key = ev.key.toLowerCase();
      if (!["arrowleft", "arrowright", "j", "k"].includes(key)) return;
      ev.preventDefault();
      step(key === "arrowleft" || key === "k" ? -1 : 1);
    });
    let touch;
    pane.addEventListener("touchstart", ev => {
      const t = ev.touches[0];
      touch = ev.touches.length === 1 && !ev.target.closest("button,a,summary,input,label") &&
        t.clientX > 18 && t.clientX < innerWidth - 18 ? t : null;
    }, { passive: true });
    pane.addEventListener("touchcancel", () => { touch = null; });
    pane.addEventListener("touchend", ev => {
      const from = touch; touch = null;
      if (!from || window.getSelection()?.toString()) return;
      const t = ev.changedTouches[0], dx = t.clientX - from.clientX;
      if (Math.abs(dx) >= 60 && Math.abs(dx) > 2 * Math.abs(t.clientY - from.clientY)) step(dx < 0 ? 1 : -1);
    }, { passive: true });
    document.addEventListener("pointerdown", ev => { if (!stay.contains(ev.target)) stop(); });

    function retry(node, action) {
      node.append(" ", h("button", { type: "button", class: "linkish", onclick: action }, "重试"));
    }
    // The counts and the list have different update schedules. Neither can stand in for the other.
    async function counts() {
      say(warning, "");
      totals.hidden = false;
      totals.setAttribute("aria-busy", "true");
      const s = await ask({ op: "state" });
      totals.setAttribute("aria-busy", "false");
      if (s.ok && keys.every(k => Number.isSafeInteger(s[k]) && s[k] >= 0)) {
        for (const k of keys) say($('[data-stat="' + k + '"]', totals), number(s[k]));
      } else {
        totals.hidden = true;
        say(warning, "统计暂时无法读取。");
        retry(warning, counts);
      }
      if (s.paused === true) paused();
      else if (s.ok && s.claims === 0 && current) {
        run++;
        clearRows();
        sorts.hidden = more.hidden = paging.hidden = last.hidden = true;
        say(status, "暂无申诉。");
      }
    }
    function paused() {
      run++; // A list request can still be in flight when the state response arrives.
      loading = false;
      sorts.hidden = paging.hidden = true;
      clearRows();
      more.hidden = true;
      last.hidden = true;
      say(status, T.paused);
    }
    async function loadMore() {
      if (loading || pageNo >= R.LIMITS.pages) return;
      loading = true;
      more.disabled = true;
      if (!pageNo) progress(status, "正在读取申诉…");
      const mine = ++run, want = pageNo + 1;
      const r = await ask({ op: "list", sort: sort, page: want });
      if (mine !== run) return;
      loading = false;
      more.disabled = false;
      if (!r.ok) {
        continueFrom = null;
        updateNav();
        if (r.error === "paused") return paused();
        if (r.error === "network") {
          say(status, "申诉列表暂时无法读取。");
          retry(status, loadMore);
        } else say(status, R.errorText(r.error, "list"));
        if (r.error === "stale") {
          status.append(" ", h("button", { type: "button", class: "linkish", onclick: () => { if (!locked()) restart(); } }, "回到第一页"));
        }
        return;
      }
      const items = Array.isArray(r.items) ? r.items.map(item).filter(Boolean) : null;
      if (!items || (r.items.length && !items.length)) {
        continueFrom = null;
        updateNav();
        say(status, "申诉列表数据异常。");
        retry(status, loadMore);
        return;
      }
      pageNo = want;
      items.forEach(addRow);
      const empty = !rows.size && !r.more;
      say(status, empty ? "暂无申诉。" : "");
      sorts.hidden = empty;
      more.hidden = r.more !== true || pageNo >= R.LIMITS.pages;
      last.hidden = pageNo < R.LIMITS.pages;
      paging.hidden = empty || (pageNo === 1 && more.hidden);
      if (!empty) {
        renderTabs();
        applyFilter();
        if (continueFrom === current && current) {
          const all = selection();
          openRow(all[all.indexOf(current) + 1], true);
        }
      }
      continueFrom = null;
    }
    function restart() {
      run++;
      loading = false;
      pageNo = 0;
      paging.hidden = true;
      clearRows();
      more.hidden = last.hidden = true;
      order.value = sort;
      loadMore();
    }
    order.addEventListener("change", () => {
      if (locked()) { order.value = sort; return; }
      sort = order.value;
      save(R.STORAGE.sort, sort);
      restart();
    });
    more.addEventListener("click", loadMore);

    // Find by link: the shared parser makes the key, and the appeal page says itself whether there is an appeal.
    const find = $("[data-find]"), input = $("#find-url"), note = $("[data-find-note]");
    const lookup = $(".lookup");
    function showFind(open) {
      find.hidden = !open;
      if (!open) { input.value = ""; say(note, ""); }
      lookup.setAttribute("aria-expanded", String(open));
      (open ? input : lookup).focus();
    }
    lookup.addEventListener("click", () => showFind(find.hidden));
    document.addEventListener("keydown", ev => {
      if (ev.key === "Escape" && !find.hidden) showFind(false);
      if (ev.key === "/" && !ev.isComposing && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.target.closest("input,textarea,select,[contenteditable]")) {
        ev.preventDefault();
        showFind(true);
      }
    });
    find.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const post = R.postFromUrl(input.value), key = post && R.appealKey(post);
      if (!key && $("button.match")) return $("button.match").click();
      if (!key) return say(note, R.ERRORS.url);
      location.assign(R.reviewPath(key));
    });
    // Keyword lookup stays in this tab. It only examines public previews already read.
    input.addEventListener("input", matches);
    function matches() {
      say(note, "");
      const q = input.value.trim().toLowerCase();
      if (!q || /^https?:/i.test(q)) return;
      for (const row of rows.values()) {
        if (row.loaded && row.preview.textContent.toLowerCase().includes(q)) {
          note.append(h("button", { type: "button", class: "match", onclick: () => {
            if (locked() || rows.get(row.key) !== row) return;
            filter = "";
            renderTabs();
            for (const item of rows.values()) item.li.hidden = false;
            spread.hidden = false;
            say(status, "");
            showFind(false);
            openRow(row, true);
          } }, R.PLATFORMS[row.p].name + " · " + row.preview.textContent));
        }
      }
      if (!note.children.length) say(note, "已读取的目录摘录中没有匹配。也可以粘贴帖子链接查找。");
    }

    let midnight, previous;
    function original() {
      clearTimeout(midnight);
      sorts.hidden = false;
      counts();
      if (!current) restart();
    }
    if (!window.followTotals) return original();

    // Only a confirmed empty board can skip the list. Non-empty lists still pass through the
    // endpoint's moderation filters. A vote updates the totals without moving rows under the pointer.
    sorts.hidden = true;
    progress(status, "正在读取申诉…");
    window.followTotals("board", null, s => {
      const day = 86400000, shift = 8 * 3600000, now = Date.now() + shift;
      const today = Math.floor(now / day) === s.day ? s.today : 0;
      totals.hidden = false;
      totals.setAttribute("aria-busy", "false");
      for (const k of keys) say($('[data-stat="' + k + '"]', totals), number(k === "today" ? today : s[k]));
      clearTimeout(midnight);
      if (today) midnight = setTimeout(() => say($('[data-stat="today"]', totals), "0"), day - now % day);
      const before = previous;
      previous = s;
      if (s.paused) return paused();
      if (!s.claims) {
        run++;
        pageNo = 0;
        loading = false;
        sorts.hidden = more.hidden = paging.hidden = last.hidden = true;
        clearRows();
        say(status, "暂无申诉。");
      } else if (before && current && before.claims < s.claims) {
        say(status, "申诉列表有更新。");
        status.append(h("button", { type: "button", class: "linkish", onclick: () => { if (!locked()) restart(); } }, "刷新列表"));
      } else if (!before || before.paused || before.claims !== s.claims) {
        sorts.hidden = false;
        restart();
      }
    }, original);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // One appeal: /review/<p>/<t>/<id>.

  // `after` (a submit just made on this page, drawn here without loading the page again): { merged, stored, claim }
  // with the endpoint's answer; its claim, when it brings one, is drawn at once and read again behind it.
  function claimPage(after, pane) {
    const root = pane ? pane.host : document.getElementById("appeals");
    const $ = (selector, from = root) => from.querySelector(selector);
    let reveal, revealed = false;
    let tallyNode, barH, barA, mineNode, pickButtons, voteStatus, voteSpot, tsVote;
    let reporting = false, revision = 0;
    const busy = () => voting || reporting;
    if (/^\/review\/?$/.test(location.pathname)) { location.replace("/allowlist/"); return; }
    const key = pane ? pane.key : R.keyFromPath(location.pathname);
    if (!key) return show(h("h1", { class: "state" }, T.badAddress));
    const first = pane ? null : after ? mergedLine(after.merged, after.stored) : mergedNotice();
    let claim = null, lastRead = 0, reading = null, voting = false, sent = null;
    // An endpoint deployed before votes could bring a token answers such a vote `invalid`: then the old way, a pass.
    let tokenVotes = true;

    // Started once everything below is defined.
    const given = after && after.claim ? R.publicClaim(after.claim) : null;
    Promise.resolve().then(() => {
      if (!given || given.key !== key) return read(true);
      claim = given;
      lastRead = Date.now();
      drawClaim(first);
      read(false, true);
    }).then(() => {
      // Drawn in place of the form: the keyboard goes to what the page now says first.
      if (!after) return;
      const to = root.querySelector(".notice") || root.querySelector("h1");
      if (to) { to.tabIndex = -1; to.focus(); }
    });
    // Fresh numbers without a timer: when the tab comes back to the front (at most every 15 s) and on the button.
    function refresh() {
      if (!busy() && document.visibilityState === "visible" && Date.now() - lastRead >= R.LIMITS.refocusMs) read(false);
    }
    if (pane) return {
      refresh, busy,
      dispose() { if (asking && root.contains(asking.box)) asking.end(false); },
    };
    document.addEventListener("visibilitychange", refresh);

    function show() {
      root.textContent = "";
      for (const n of arguments) if (n) root.append(n);
    }
    // After a submit, the form sends the reader here with #merged=<n>[&stored=0]; the address is cleaned at once.
    function mergedNotice() {
      const m = /^#merged=(\d{1,9})(&stored=0)?$/.exec(location.hash);
      if (location.hash) history.replaceState(null, "", location.pathname + location.search);
      return m ? mergedLine(Number(m[1]), !m[2]) : null;
    }
    function mergedLine(n, stored) {
      if (!Number.isSafeInteger(n)) return null;
      return h("p", { class: "notice", role: "status" }, R.fill(T.merged, { n: n }) + (stored === false ? T.notStored : ""));
    }
    // Firestore first (claims/<key> is readable while it is open, and pub/board says whether the board is paused);
    // anything but a readable open claim asks the endpoint, which also tells hidden, deleted and missing apart.
    async function fetchClaim() {
      if (pane) {
        // The board already checks pause on list and on each live update.
        const c = await pane.documentFor(key);
        if (!root.isConnected) return { state: "cancelled" };
        if (c) return { state: "open", claim: c };
      } else {
        const [doc, boardDoc] = await Promise.all([readDoc(R.claimDocUrl(key)), readDoc(R.boardDocUrl())]);
        if (boardDoc.status === 200 && R.boardFromDoc(boardDoc.json).paused) return { state: "paused" };
        if (doc.status === 200) {
          const c = R.claimFromDoc(doc.json);
          if (c && c.key === key) return { state: "open", claim: c };
        }
      }
      const a = await ask({ op: "claim", key: key });
      if (!a.ok) return a.error === "paused" ? { state: "paused" } : { state: "error", error: a.error };
      if (a.state === "open") {
        const c = R.publicClaim(a.claim);
        return c && c.key === key ? { state: "open", claim: c } : { state: "error", error: "network" };
      }
      return a.state === "hidden" || a.state === "gone" || a.state === "none" ? { state: a.state } : { state: "error", error: "network" };
    }
    // A read already under way is not started again; whoever asks waits for it (a vote answered notfound does).
    // `quiet`: the read behind a page drawn from the submit's answer, which a failed read leaves as it is.
    async function read(whole, quiet) {
      if (reading) return reading;
      lastRead = Date.now();
      const beforeWrite = revision;
      reading = fetchClaim();
      const r = await reading;
      reading = null;
      if (!root.isConnected || (quiet && r.state === "error") || (pane && (busy() || beforeWrite !== revision))) return;
      if (pane && r.state === "open") {
        pane.update(r.claim);
        if (claim && JSON.stringify([claim.xe, claim.xw, claim.xh]) !== JSON.stringify([r.claim.xe, r.claim.xw, r.claim.xh])) whole = true;
      }
      if (r.state === "open" && !whole && claim) {
        claim = r.claim;
        return drawVotes();
      }
      if (r.state === "open") {
        claim = r.claim;
        return drawClaim(whole ? first : null);
      }
      claim = null;
      drawState(r, whole ? first : null);
    }
    function drawState(r, notice) {
      if (pane) { pane.stop(); pane.unavailable(r.state); }
      if (r.state === "paused") return show(notice, h("h1", { class: "state" }, T.paused));
      if (r.state === "hidden") return show(notice, h("h1", { class: "state" }, T.hidden));
      if (r.state === "gone") return show(notice, h("h1", { class: "state" }, T.gone));
      if (r.state === "none") {
        const link = R.postLink(R.parseKey(key));
        return show(notice, h("h1", { class: "state" }, T.none), h("p", null, h("a", { class: "btn primary", href: R.submitFormUrl(link), "data-submit": true }, T.submitButton)));
      }
      show(notice, h("h1", { class: "state" }, R.errorText(r.error, "claim")),
        h("p", null, h("button", { type: "button", class: "btn", onclick: () => read(true) }, "再试一次")));
    }

    // The page, top to bottom: the post, the excerpts with their labels, the vote, the disclaimer and the report.
    function drawClaim(notice) {
      const link = R.postLink(claim);
      const head = pane ? h("header", { class: "reader-head" },
        h("h2", null, R.postLabel(claim)), h("time", null, R.dayOf(claim.at)),
        outLink(link, ["看原文 ↗"]), h("a", { href: R.reviewPath(key), title: "单独打开这条申诉" }, "详情"))
        : h("header", { class: "appeal-head" },
        h("h1", { class: "appeal-kind" }, R.postLabel(claim)),
        h("p", { class: "appeal-link" }, outLink(link, [T.original + " ↗"]), h("span", { class: "host" }, "（" + R.linkHost(link) + "）")),
        h("p", { class: "appeal-meta" }, R.fill(T.firstAt, { date: R.dayOf(claim.at) }) + " · " + R.fill(T.count, { n: claim.nsub })));
      const excerpts = h("section", { class: "excerpts", "aria-label": "摘录" });
      drawExcerpts(excerpts);

      pickButtons = ["h", "a"].map((p) => h("button", { type: "button", class: "pick", "data-pick": p, "aria-pressed": "false", onclick: () => vote(p, () => $('.pick[data-pick="' + p + '"]')) }, T.picks[p]));
      voteSpot = h("div", { class: "picks" }, pickButtons);
      tallyNode = h("span", { "data-tally": true });
      barH = h("span", { class: "bar-h" });
      barA = h("span", { class: "bar-a" });
      mineNode = h("p", { class: "mine" });
      voteStatus = h("p", { class: "field-error", role: "status" });
      tsVote = h("div", { class: "ts" });
      const refresh = h("button", { type: "button", class: "linkish", "data-refresh": true, onclick: () => {
        if ((!pane || !busy()) && Date.now() - lastRead >= R.LIMITS.refreshMs) read(false);
      } }, T.refresh);
      reveal = pane && h("button", { type: "button", class: "linkish", "data-reveal": true, onclick: () => {
        revealed = true;
        drawVotes();
        refresh.focus({ preventScroll: true });
      } }, "查看票数");
      const votes = h("section", { class: "vote", "aria-label": "投票" },
        h("h2", null, T.question), voteSpot, reveal,
        h("p", { class: "tally" }, tallyNode, " ", refresh),
        h("div", { class: "bar", "aria-hidden": "true" }, barH, barA),
        mineNode, voteStatus, tsVote);
      const foot = h("section", { class: "disclaimer" }, !pane && h("p", null, T.disclaimer), reportBox());
      show(notice, h("article", { class: "appeal-card" }, head, excerpts, votes, foot));
      drawVotes();
      // Agreed before, and no pass held: the first vote's token is asked for now, while the reader reads.
      if (!pane && !heldPass() && tokenVotes) prefetch(R.ACTIONS.vote, tsVote);
      for (const b of pickButtons) for (const ev of ["pointerenter", "focus"]) b.addEventListener(ev, warm);
    }
    function drawExcerpts(box) {
      box.textContent = "";
      const hidden = claim.xh || [];
      for (const part of ["ext", "web"]) {
        const x = part === "ext" ? claim.xe : claim.xw;
        if (hidden.indexOf(part) >= 0) {
          box.append(h("figure", { class: "excerpt", "data-part": part }, h("figcaption", null, part === "ext" ? T.excerptExt : T.excerptWeb), h("p", { class: "excerpt-hidden" }, T.excerptHidden)));
        } else if (x && pane) {
          const ext = part === "ext";
          const scope = x.sc === "head" ? " · 仅开头" : x.sc === "excerpt" ? " · 仅摘要" : "";
          box.append(h("figure", { class: "excerpt", "data-part": part },
            h("figcaption", null,
              ext && h("span", { class: "reader-score" }, claim.p === "bili" ? "字幕 AI 信号 " : "AI 信号 ", h("b", null, x.s + "%"), scope),
              h("details", null,
                h("summary", null, ext ? "扩展摘录 · 未核对原文" : T.sourceWeb),
                h("p", null, ext ? R.scoreLine(x) : T.excerptWeb, " · ", R.dayOf(x.at), " · ", R.fill(T.count, { n: claim.nsub })))),
            h("blockquote", null, x.text)));
        } else if (x) {
          box.append(h("figure", { class: "excerpt", "data-part": part },
            h("figcaption", null, part === "ext" ? T.excerptExt : T.excerptWeb),
            h("blockquote", null, x.text),
            h("p", { class: "source" }, part === "ext" ? T.sourceExt : T.sourceWeb),
            part === "ext" ? h("p", { class: "score" }, R.scoreLine(x)) : null,
            h("p", { class: "date" }, R.dayOf(x.at))));
        }
      }
      if (pane && !box.children.length) box.append(h("p", { class: "muted" }, "这条申诉没有公开摘录，请先查看原文。"));
      box.hidden = !box.children.length;
    }

    // The reader's own votes: { key: { pick, ut, rc, t } } for at most LIMITS.mine appeals, the oldest dropped.
    function mine() {
      const all = loadJson(R.STORAGE.mine), m = all && typeof all === "object" ? all[key] : null;
      return m && (m.pick === "h" || m.pick === "a" || m.pick === null) && R.UT_RE.test(m.ut) && R.RC_RE.test(m.rc) ? m : null;
    }
    function keepMine(m) {
      let all = loadJson(R.STORAGE.mine);
      if (!all || typeof all !== "object" || Array.isArray(all)) all = {};
      all[key] = { pick: m.pick, ut: m.ut, rc: m.rc, t: Date.now() };
      const keys = Object.keys(all).sort((x, y) => (all[x].t || 0) - (all[y].t || 0));
      while (keys.length > R.LIMITS.mine) delete all[keys.shift()];
      save(R.STORAGE.mine, JSON.stringify(all));
    }
    // While a vote is on its way (`sent`), the page shows it as made: the counts with it, the pick pressed. The
    // answer then puts the endpoint's numbers in their place, or a refusal puts back what was there.
    function drawVotes() {
      if (!tallyNode) return;
      const c = sent || claim;
      say(tallyNode, R.fill(T.total, { h: c.h, a: c.a, n: c.n }));
      tallyNode.parentElement.toggleAttribute("data-pending", !!sent);
      barH.style.width = c.n ? (100 * c.h / c.n) + "%" : "0";
      barA.style.width = c.n ? (100 * c.a / c.n) + "%" : "0";
      if (pane) {
        if (mine()?.pick) revealed = true;
        tallyNode.parentElement.hidden = barH.parentElement.hidden = !revealed;
        reveal.hidden = revealed;
      }
      const m = mine(), pick = sent ? sent.pick : m ? m.pick : null;
      for (const b of pickButtons) { b.setAttribute("aria-pressed", String(b.dataset.pick === pick)); b.disabled = voting; }
      mineNode.textContent = "";
      if (pick) {
        mineNode.append(R.fill(T.mine, { pick: T.picks[pick] }) + " · ",
          h("button", { type: "button", class: "linkish", "data-change": true, disabled: voting, onclick: () => vote(pick === "h" ? "a" : "h", () => $("[data-change]")) }, T.change),
          " / ",
          h("button", { type: "button", class: "linkish", "data-withdraw": true, disabled: voting, onclick: () => vote(null, () => $("[data-withdraw]")) }, T.withdraw));
      }
    }

    // A pass (one Turnstile for 30 votes in 2 hours), kept in this browser for its two hours, so that the tabs the
    // extension opens use it too: { pass, exp, vid }.
    function heldPass() {
      const p = loadJson(R.STORAGE.pass);
      return p && typeof p.pass === "string" && R.PASS_RE.test(p.pass) && Number.isSafeInteger(p.exp) && p.exp * 1000 > Date.now() + 30000 && p.vid === vid() ? p.pass : null;
    }
    function keepPass(r) {
      if (typeof r.pass !== "string" || !R.PASS_RE.test(r.pass) || !Number.isSafeInteger(r.exp)) return false;
      save(R.STORAGE.pass, JSON.stringify({ pass: r.pass, exp: r.exp, vid: vid() }));
      return true;
    }
    async function newPass() {
      const t = await takeToken(R.ACTIONS.pass, tsVote);
      if (!t) return { error: "turnstile" };
      const r = await post({ op: "pass", vid: vid(), token: t, xb: R.XB });
      if (!r.ok) return { error: r.error };
      if (!keepPass(r)) return { error: "network" };
      return { pass: r.pass };
    }
    // `from` finds the button that started the vote once it is over (改选 and 撤回 are drawn again). A withdrawn vote
    // has no 撤回 any more: the keyboard goes to the button of the pick that was withdrawn.
    async function vote(pick, from) {
      if (voting || !claim || (pane && reporting)) return;
      pane?.stop();
      const before = mine(), was = before ? before.pick : null;
      if (pick === was) return;
      say(voteStatus, "");
      const at = document.activeElement;
      if (!(await consent(voteSpot)) || voting || !claim || !root.isConnected || (pane && reporting)) return;
      const ticket = started();
      ticket.at = at;
      voting = true;
      revision++;
      // Shown at once as made; the request goes on behind it.
      const d = (p) => (pick === p) - (was === p);
      sent = { pick: pick, h: claim.h + d("h"), a: claim.a + d("a"), n: claim.n + (pick !== null) - (was !== null) };
      drawVotes();
      progress(voteStatus, T.voteSending);
      const error = await sendVote(pick, before);
      voting = false;
      sent = null;
      if (!root.isConnected) return;
      if (!error && pick && pane) { revealed = true; pane.afterVote(); }
      if (claim) drawVotes();
      say(voteStatus, error ? T.voteUndone + (error === "turnstile" ? T.turnstileError : R.errorText(error, "vote")) : "");
      // The appeal is no longer open: the page is drawn again with its state, and the keyboard goes to that heading.
      if (error === "notfound") {
        await read(true);
        const heading = root.querySelector("h1.state");
        if (heading) return refocus(ticket, [], heading);
      }
      refocus(ticket, [from, () => $('.pick[data-pick="' + (was || pick) + '"]')], voteStatus);
    }
    // With a pass held, the vote. Without one, the first vote brings a Turnstile token in its place and the endpoint
    // answers the pass with it (one request, not a pass and then the vote); an endpoint that does not take that yet
    // gets a pass first, as before.
    async function sendVote(pick, before) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const body = { op: "vote", key: key, vid: vid(), pick: pick, xb: R.XB };
        if (before) body.prev = { pick: before.pick, ut: before.ut, rc: before.rc };
        const held = heldPass();
        if (held) body.pass = held;
        else if (tokenVotes) {
          const t = await takeToken(R.ACTIONS.vote, tsVote);
          if (!t) return "turnstile";
          body.token = t;
        } else {
          const p = await newPass();
          if (p.error) return p.error;
          body.pass = p.pass;
        }
        const r = await post(body);
        if (body.token) {
          // The pass comes back with the vote, also when the vote itself was refused.
          keepPass(r);
          if (r.error === "invalid") { tokenVotes = false; continue; }
        }
        if (r.ok) {
          const ok = ["h", "a", "n"].every((k) => Number.isSafeInteger(r[k]) && r[k] >= 0) && r.h + r.a === r.n &&
            (r.mine === "h" || r.mine === "a" || r.mine === null) && R.UT_RE.test(r.ut) && R.RC_RE.test(r.rc);
          if (!ok) return "network";
          if (claim) { claim.h = r.h; claim.a = r.a; claim.n = r.n; }
          keepMine({ pick: r.mine, ut: r.ut, rc: r.rc });
          return null;
        }
        // An expired or used-up pass (or a refused token): one new pass, one more try.
        if (r.error === "verify" && attempt === 0) { if (body.pass) drop(R.STORAGE.pass); continue; }
        return r.error;
      }
      return "verify";
    }

    // Report: fixed reasons only, no note (decisions 11 and 16); 「摘录不是原文」 names the excerpt.
    function reportBox() {
      const wrap = h("div", { class: "report" });
      const open = h("button", { type: "button", class: "linkish", "data-report": true, "aria-expanded": "false" }, T.report);
      const visible = ["ext", "web"].filter((p) => (p === "ext" ? claim.xe : claim.xw) && (claim.xh || []).indexOf(p) < 0);
      const reasons = Object.keys(R.REPORT_REASONS).filter((w) => w !== "mismatch" || visible.length);
      const why = h("fieldset", null, h("legend", null, T.reportWhy), reasons.map((w) => h("label", { class: "choice" },
        h("input", { type: "radio", name: "why", value: w }), " " + R.REPORT_REASONS[w])));
      const parts = h("fieldset", { "data-parts": true, hidden: true }, h("legend", null, T.reportPart), visible.map((p, i) => h("label", { class: "choice" },
        h("input", { type: "radio", name: "part", value: p, checked: visible.length === 1 && i === 0 }), " " + R.PARTS[p])));
      const send = h("button", { type: "submit", class: "btn" }, T.reportSend);
      const spot = h("div", { class: "actions" }, send);
      const status = h("p", { class: "field-error", role: "status" });
      const ts = h("div", { class: "ts" });
      const form = h("form", { class: "report-form", hidden: true, novalidate: true }, why, parts, spot, status, ts);
      open.addEventListener("click", () => {
        pane?.stop();
        form.hidden = !form.hidden;
        open.setAttribute("aria-expanded", String(!form.hidden));
      });
      form.addEventListener("change", () => {
        const w = form.querySelector('input[name="why"]:checked');
        parts.hidden = !w || w.value !== "mismatch";
        say(status, "");
      });
      form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        if (reporting || (pane && voting)) return;
        const w = form.querySelector('input[name="why"]:checked'), p = form.querySelector('input[name="part"]:checked');
        if (!w) return say(status, "请选择举报原因。");
        if (w.value === "mismatch" && !p) return say(status, "请选择是哪一段摘录。");
        const at = document.activeElement;
        if (!(await consent(spot)) || reporting || !root.isConnected || (pane && voting)) return;
        const ticket = started();
        ticket.at = at;
        reporting = true;
        revision++;
        send.disabled = true;
        progress(status, T.verifying);
        const t = await token(R.ACTIONS.report, ts);
        const body = { op: "report", key: key, vid: vid(), token: t || "", why: w.value, xb: R.XB };
        if (w.value === "mismatch") body.part = p.value;
        if (t) progress(status, T.submitting);
        const r = t ? await post(body) : { ok: false, error: "turnstile" };
        say(status, "");
        reporting = false;
        if (!root.isConnected) return;
        send.disabled = false;
        if (!r.ok) {
          say(status, r.error === "turnstile" ? T.turnstileError : R.errorText(r.error, "report"));
          return refocus(ticket, [send], status);
        }
        // Sent: the form goes away, and the keyboard goes to the line that says what became of the report.
        const done = (text) => h("p", { class: "notice", role: "status" }, text);
        let said;
        if (r.hidden === true) {
          claim = null;
          drawState({ state: "hidden" }, said = done(T.reportedHidden));
          return refocus(ticket, [], said);
        }
        form.hidden = true;
        open.hidden = true;
        if (r.partHidden === true && w.value === "mismatch") {
          claim.xh = (claim.xh || []).concat([p.value]).sort();
          drawExcerpts(root.querySelector(".excerpts"));
          pane?.update(claim);
          wrap.append(said = done(T.reportedExcerpt));
        } else wrap.append(said = done(T.reported));
        refocus(ticket, [], said);
      });
      wrap.append(open, form);
      return wrap;
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The form: /review/new/, with #d=… (one-click from the extension, forwarded by /submit/) or #u=… (a link only).

  function newAppeal() {
    const notice = $("[data-notice]"), handoff = $("[data-handoff]"), form = $("[data-form]");
    const url = $("#post-url"), text = $("#excerpt"), count = $("[data-count]"), urlNote = $("[data-url-note]"), textNote = $("[data-text-note]");
    const strip = $("[data-strip]"), sendButton = $("[data-send]");
    let sending = false;

    // What came after # never stays in the address bar (it may hold someone else's words) and never reaches a server.
    const hash = location.hash;
    if (hash) history.replaceState(null, "", location.pathname + location.search);
    if (/^#d=/.test(hash)) {
      const data = R.decodeHandoff(hash), checked = data ? R.checkHandoff(data) : { ok: false, code: "invalid" };
      if (checked.ok) preview(checked);
      else {
        tell(checked.code === "build" ? T.handoffBuild : T.handoffBroken);
        if (data && typeof data.url === "string" && R.postFromUrl(data.url)) url.value = data.url;
      }
    } else if (/^#u=/.test(hash)) {
      try { const u = decodeURIComponent(hash.slice(3)); if (u.length <= R.LIMITS.url) url.value = u; } catch (e) { /* not a link */ }
    }
    function tell(message) { say(notice, message); notice.hidden = !message; }

    // (a) The one-click appeal: shown as it will be sent, read-only. Nothing is sent before 「确认提交」.
    function preview(c) {
      form.hidden = true;
      handoff.hidden = false;
      const link = R.postLink(c.appeal);
      const box = $("[data-preview]", handoff);
      box.append(
        h("p", { class: "appeal-kind" }, R.postLabel(c.appeal)),
        h("p", { class: "appeal-link" }, outLink(link, [T.original + " ↗"]), h("span", { class: "host" }, "（" + R.linkHost(link) + "）")),
        h("figure", { class: "excerpt", "data-part": "ext" },
          h("figcaption", null, T.excerptExt),
          h("blockquote", null, c.text),
          h("p", { class: "source" }, T.sourceExt),
          h("p", { class: "score" }, R.scoreLine({ s: c.s, sc: c.sc, m: c.m, v: c.x }))));
      const actions = $("[data-actions]", handoff), error = $("[data-error]", handoff), ts = $("[data-ts]", handoff);
      $("[data-cancel]", handoff).addEventListener("click", () => {
        box.textContent = "";
        handoff.hidden = true;
        tell("没有发送任何内容。");
        form.hidden = false;
      });
      $("[data-confirm]", handoff).addEventListener("click", async () => {
        say(error, "");
        const body = { op: "submit", src: "ext", url: link, text: c.text, s: c.s, sc: c.sc, m: c.m, x: c.x };
        await submit(body, actions, error, ts);
      });
      // The reader came here to send this: in a browser that has agreed before, Turnstile starts now.
      prefetch(R.ACTIONS.submit, ts);
      for (const ev of ["pointerenter", "focusin"]) actions.addEventListener(ev, warm);
    }

    // (b) The website form: a link and a pasted excerpt, checked as they are typed with the endpoint's own checks.
    function check() {
      const u = url.value.trim(), post = u ? R.postFromUrl(u) : null, appeal = post && R.appealOf(post);
      say(urlNote, !u ? "" : appeal ? R.postLabel(appeal) : R.ERRORS.url);
      urlNote.classList.toggle("bad", !!u && !appeal);
      const raw = text.value, ex = R.checkExcerpt(raw);
      say(count, R.fill(T.charCount, { n: R.excerptLength(R.normalizeExcerpt(raw)) }));
      let message = "";
      if (!ex.ok && raw.trim()) {
        message = R.errorText(ex.code);
        if (ex.code === "chars") message += "（" + R.rejectedIn(raw, 6).map(R.codePointLabel).join("、") + "）";
      }
      say(textNote, message);
      textNote.classList.toggle("bad", !!message);
      strip.hidden = ex.code !== "chars";
      sendButton.disabled = sending || !appeal || !ex.ok;
      // The post's own address, as the shared rules write it, not the pasted one with its tracking query.
      return appeal && ex.ok ? { url: R.postLink(appeal), text: ex.text } : null;
    }
    url.addEventListener("input", check);
    text.addEventListener("input", check);
    // 「去掉这些字符」: the shared table's deterministic removal; the reader looks again before sending.
    strip.addEventListener("click", () => {
      text.value = R.stripRejected(text.value);
      check();
      text.focus();
    });
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const ok = check();
      if (!ok || sending) return;
      await submit({ op: "submit", src: "web", url: ok.url, text: ok.text }, $("[data-actions]", form), $("[data-error]", form), $("[data-ts]", form));
    });
    check();
    if (handoff.hidden) {
      prefetch(R.ACTIONS.submit, $("[data-ts]", form));
      for (const ev of ["pointerenter", "focusin"]) $("[data-actions]", form).addEventListener(ev, warm);
    }

    // Notice, Turnstile, send; on success the appeal page, drawn here from the answer (or loaded, with #merged=…
    // when it joined an earlier appeal, where the page cannot be drawn in place). Each step says what it is doing.
    async function submit(fields, spot, error, ts) {
      if (sending) return;
      const at = document.activeElement;
      if (!(await consent(spot)) || sending) return;
      const ticket = started();
      ticket.at = at;
      sending = true;
      for (const b of spot.querySelectorAll("button")) b.disabled = true;
      spot.setAttribute("aria-busy", "true");
      progress(error, T.verifying);
      const t = await takeToken(R.ACTIONS.submit, ts);
      if (t) progress(error, T.submitting);
      const r = t ? await post(Object.assign({}, fields, { vid: vid(), token: t, xb: R.XB })) : { ok: false, error: "turnstile" };
      sending = false;
      spot.removeAttribute("aria-busy");
      for (const b of spot.querySelectorAll("button")) b.disabled = false;
      if (fields.src === "web") check();
      if (r.ok && R.parseKey(r.key) && Number.isSafeInteger(r.nsub) && r.nsub >= 1) {
        progress(error, T.opening);
        const merged = r.merged === true ? r.nsub : null, stored = r.stored !== false;
        if (!openInPlace(r.key, { merged: merged, stored: stored, claim: r.claim })) {
          location.assign(R.reviewPath(r.key) + (merged ? "#merged=" + r.nsub + (stored ? "" : "&stored=0") : ""));
        }
        return;
      }
      // Only the fixed reason; what was sent is not repeated. The keyboard goes back to 「确认提交」 or 「提交申诉」.
      say(error, r.ok ? R.errorText("network") : r.error === "turnstile" ? T.turnstileError : R.errorText(r.error, "submit"));
      refocus(ticket, [() => spot.querySelector("button")], error);
    }
  }

  // The appeal page, drawn in place of the form after a submit: the address becomes the appeal's. The page's links
  // and its icon are made absolute first, since they are relative to the form's address; a link within the page
  // (「跳到正文」, #main) stays as it is, so that it still leads within the page. false where the browser cannot change
  // the address.
  function openInPlace(key, after) {
    try {
      for (const a of document.querySelectorAll("a[href], link[href]")) if (a.getAttribute("href").charAt(0) !== "#") a.setAttribute("href", a.href);
      // The form page names itself as canonical; the claim page drawn here is another page (claim.html has none).
      for (const m of document.querySelectorAll('link[rel="canonical"], meta[property="og:url"]')) m.remove();
      history.pushState(null, "", R.reviewPath(key));
      shownPath = location.pathname;
    } catch (e) { return false; }
    const head = root.previousElementSibling;
    if (head && head.classList.contains("page-head")) head.remove();
    root.className = "wrap appeal";
    root.dataset.page = "claim";
    root.textContent = "";
    document.title = T.claimPageTitle;
    window.scrollTo(0, 0);
    claimPage(after);
    return true;
  }

  // Back and Forward between an appeal page drawn in place and the form it replaced stay within one document: the page
  // that was there is loaded again whenever the address leads to another page than the one shown (on the form loaded
  // again by Back, Forward leads to the appeal page). A link within the page (#main) changes only the fragment.
  let shownPath = location.pathname;
  window.addEventListener("popstate", () => { if (location.pathname !== shownPath) location.reload(); });

  // Last, once everything above is defined.
  const page = root.dataset.page;
  if (page === "board") board();
  else if (page === "claim") claimPage();
  else if (page === "new") newAppeal();
}
appeals();
