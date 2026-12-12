export const FEED_CARDS = ".ContentItem.AnswerItem, .ContentItem.ArticleItem";
export const ANSWER_CARDS = ".AnswerItem";

// Every page under /question/<id> lists answers: the default order, /answers/updated (by time), and
// whatever order zhihu adds next. Only /answer/<id> names a single answer.
export function questionRoute(pathname) {
  const route = /^\/question\/\d+(?:\/(.*))?$/.exec(pathname);
  if (!route) return null;
  return /^answer\/\d+\/?$/.test(route[1] ?? "") ? "answer" : "question";
}

export function cardIdentity(card) {
  if (card.matches(".Post-Main, .Post-content") && location.hostname === "zhuanlan.zhihu.com") {
    const id = location.pathname.match(/^\/p\/(\d+)\/?$/)?.[1];
    return id ? { type: "article", id } : null;
  }
  let zop = null;
  try { zop = JSON.parse((card.getAttribute("data-zop") ?? "null").replace(/("itemId"\s*:\s*)(\d{16,})/, '$1"$2"')); } catch { /* use the DOM attributes */ }
  const type = zop?.type ?? (card.classList.contains("ArticleItem") ? "article" : "answer");
  const link = card.querySelector(".ContentItem-title a")?.getAttribute("href");
  const pattern = type === "article" ? /\/p\/(\d+)(?:[/?#]|$)/ : /\/answer\/(\d+)(?:[/?#]|$)/;
  const id = zop?.itemId ?? card.getAttribute("name") ?? card.dataset.answerId
    ?? [...card.querySelectorAll('meta[itemprop="url"]')].map(m => m.content.match(pattern)?.[1]).find(Boolean)
    ?? link?.match(pattern)?.[1] ?? link;
  return id ? { type, id } : null;
}

// The author's profile token and the publish date, read from the card's microdata when it has them.
// Only metadata that belongs to the card itself counts, not that of a nested author or question block.
export function cardMeta(card) {
  if (!card) return { author: null, published: null };
  const own = (sel) => [...card.querySelectorAll(sel)].find((m) => {
    const scope = m.parentElement?.closest("[itemscope]");
    return !scope || scope === card || !card.contains(scope);
  });
  const href = card.querySelector('[itemprop="author"] meta[itemprop="url"]')?.content
    ?? card.querySelector('.AuthorInfo a[href*="/people/"], .UserLink-link[href*="/people/"]')?.getAttribute("href");
  let author = href?.match(/\/people\/([^/?#]+)/)?.[1] ?? null;
  try { if (author) author = decodeURIComponent(author); } catch { /* keep as is */ }
  const published = own('meta[itemprop="dateCreated"]')?.content ?? own('meta[itemprop="datePublished"]')?.content ?? null;
  return { author, published };
}
