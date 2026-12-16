// Runs in the page's own JavaScript world on zhihu.com. A collapsed card shows only an excerpt, but the
// page's React component already holds the full answer/article HTML in its props; this hands it to the
// extension's content script on request, with the counts and names the same object carries. It only reads what
// the page has in memory: it asks the site for nothing and never changes page state.
import { cardIdentity } from "./zhihu_cards.js";

(() => {
  const fiberOf = (el) => { for (const k in el) if (k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$")) return el[k]; return null; };
  const str = (v) => (typeof v === "string" && v.length ? v : null);

  // Walk up the component tree from a DOM node and return the first full-content HTML found.
  function contentFrom(el, maxDepth) {
    let f = fiberOf(el);
    for (let d = 0; f && d < maxDepth; d++, f = f.return) {
      const p = f.memoizedProps;
      if (!p || typeof p !== "object") continue;
      // The RichContent component: `html` is the full body, `excerpt` the collapsed preview.
      if ("excerpt" in p && str(p.html)) return { html: p.html, via: "html", truncated: p.contentNeedTruncated === true };
      for (const key of ["item", "answer", "article", "data"]) {
        const o = p[key];
        if (o && typeof o === "object" && str(o.content)) return { html: o.content, via: key, truncated: o.contentNeedTruncated === true, object: o };
      }
    }
    return null;
  }

  // What the object says about the post besides its text. The property names are the ones zhihu's API and store
  // are believed to use, in both spellings; none is relied on, and a value of the wrong type is not taken.
  const count = (...values) => values.find((v) => Number.isSafeInteger(v) && v >= 0);
  const word = (...values) => values.find((v) => typeof v === "string" && v.length > 0 && v.length <= 300);
  const ident = (v) => (Number.isSafeInteger(v) && v > 0 ? String(v) : typeof v === "string" && /^\d{1,24}$/.test(v) ? v : undefined);
  function factsOf(o) {
    if (!o || typeof o !== "object") return null;
    const a = o.author && typeof o.author === "object" ? o.author : {}, q = o.question && typeof o.question === "object" ? o.question : {};
    const all = {
      like: count(o.voteupCount, o.voteup_count), comment: count(o.commentCount, o.comment_count),
      save: count(o.favlistsCount, o.favlists_count, o.favoriteCount, o.favorite_count),
      heart: count(o.thanksCount, o.thanks_count, o.likedCount, o.liked_count),
      created: count(o.createdTime, o.created_time, o.created), updated: count(o.updatedTime, o.updated_time, o.updated),
      title: word(q.title, o.title), question: ident(q.id),
      author: word(a.urlToken, a.url_token), name: word(a.name), followers: count(a.followerCount, a.follower_count),
    };
    const out = {};
    for (const [key, value] of Object.entries(all)) if (value !== undefined) out[key] = value;
    return Object.keys(out).length ? out : null;
  }

  // The page's data store (redux): API responses are normalised into entities.answers / entities.articles by id.
  let store = null;
  function findStore() {
    if (store) return store;
    const root = document.getElementById("root");
    let start = null;
    if (root) for (const k in root) if (k.startsWith("__reactContainer$")) { start = root[k]; break; }
    if (!start && root?._reactRootContainer) start = root._reactRootContainer._internalRoot?.current ?? root._reactRootContainer.current;
    // The store provider sits near the top of the tree: follow first children only, with a few siblings.
    const seen = []; let f = start;
    for (let d = 0; f && d < 60; d++) { seen.push(f); f = f.child; }
    for (const n of seen) for (let s = n, i = 0; s && i < 6; s = s.sibling, i++) {
      const st = s.memoizedProps?.store ?? s.memoizedProps?.value?.store;
      if (st && typeof st.getState === "function") return (store = st);
    }
    return null;
  }
  function entity(card) {
    const item = cardIdentity(card);
    if (!item) return null;
    const ent = findStore()?.getState()?.entities;
    const o = ent ? (item.type === "article" ? ent.articles : ent.answers)?.[item.id] : null;
    return o && typeof o === "object" ? o : null;
  }
  function contentFromStore(card) {
    const o = entity(card);
    return o && str(o.content) ? { html: o.content, via: "store", truncated: o.contentNeedTruncated === true, object: o } : null;
  }

  document.addEventListener("zhai:get", (ev) => {
    const card = ev.target;
    if (!(card instanceof Element)) return;
    let found = null;
    try {
      const rich = card.querySelector(".RichContent");
      found = (rich && contentFrom(rich, 12)) || contentFrom(card, 8);
    } catch { found = null; }
    if (!found) { try { found = contentFromStore(card); } catch { found = null; } }
    // The object the text came from, else the store's entry for this card, and only if it names this very post.
    // (The page may hold a long id as a number that has lost its last digits: then the card's id as a number is the same one.)
    let post = null;
    try {
      const id = String(cardIdentity(card)?.id ?? "");
      const about = (o) => !!o && typeof o === "object" && !!id && (String(o.id) === id || (typeof o.id === "number" && o.id === Number(id)));
      const source = [found?.object, found?.object ? null : entity(card)].find(about);
      post = source ? factsOf(source) : null;
    } catch { post = null; }
    const answer = found ? { html: found.html, via: found.via, truncated: found.truncated } : post ? { html: null } : null;
    card.dispatchEvent(new CustomEvent("zhai:got", { detail: JSON.stringify(answer && post ? { ...answer, post } : answer) }));
  });
})();
