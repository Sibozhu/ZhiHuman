import { publicUrl } from "./douban_routes.js";

// Legacy personal review lists use sibling list items. A profile can link to
// another origin. In that case only the displayed excerpt is eligible.
export function* extraCards(content, kind) {
  if (kind === "profile" || kind === "search") {
    for (const snippet of content.querySelectorAll("li.clst .review-short, .result .content")) {
      if (snippet.closest(".review-item")) continue;
      const card = snippet.closest(".result, ul");
      const anchor = card?.querySelector("h3, h2, li.pl2.clst");
      const link = anchor?.querySelector("a[href*='/review/']");
      if (!link || !publicUrl(link.href)) continue;
      const full = card.querySelector(".review-full [id$='_full_content']");
      yield { card, anchor, href: link.href, body: full, excerpt: snippet.matches(".content") ? snippet.querySelector("p") : snippet };
    }
  }
  for (const note of content.querySelectorAll(".reading-note")) {
    const card = note.closest("li");
    const anchor = card?.querySelector("h3");
    const link = anchor?.querySelector("a[href*='/annotation/']");
    if (link) yield { card, anchor, href: link.href, body: note.querySelector(".full, .full-content"), excerpt: note.querySelector(".short") };
  }
}

// Community text is scoped to one author. Only direct topic/diary links
// participate in anonymous reads. Reposts, actions and replies stay separate.
export function* communityCards(content, kind) {
  if (kind === "group") {
    for (const card of content.querySelectorAll("table.olt tr, .topics .channel-item, .topic-list .topic-item")) {
      const anchor = card.querySelector("td.title, h3, .topic-title");
      const href = anchor?.querySelector("a[href*='/group/topic/']")?.href;
      if (href) yield { card, anchor, href, excerpt: card.querySelector(".block p, .topic-abstract") };
    }
  }
  if (kind === "topic") {
    for (const card of content.querySelectorAll(".reply-doc, .comment-item:not(:has(.reply-doc))")) {
      if (card.closest(".topic-doc, .quote, .reply-quote, blockquote")) continue;
      const body = card.querySelector(".reply-content, .comment-content, .reply-text");
      yield { card, body, anchor: card.querySelector("h4, .reply-author, .comment-info") ?? body, longOnly: true };
    }
  }
  if (kind === "stream" || kind === "profile" || kind === "search") {
    for (const card of content.querySelectorAll(".status-item, .topic-content:not(.status-item *)")) {
      if (card.closest(".reshared, .reshare, .status-ref, .quote") || card.parentElement.closest(".status-item")) continue;
      const body = card.querySelector(".status-content .status-text, .status-content, .topic-richtext, .topic-text");
      if (!body || body.closest(".reshared, .reshare, .status-ref, .quote")) continue;
      const anchor = card.querySelector(".bd > p.text, .status-author, h3, h1") ?? body;
      if (card.querySelector(".unfold, .expand, .show-more, [data-collapsed='true']")) {
        yield { card, anchor, excerpt: body, longOnly: true };
      } else yield { card, anchor, body, longOnly: true };
    }
    for (const card of content.querySelectorAll(".note-item, .note-list .note, .notes .note, .doulist-note, .note-header, .result, .notes li, .channel-item")) {
      const anchor = card.querySelector(".title, h3, h2") ?? (card.matches(".note-header") ? card : null);
      const link = anchor?.querySelector("a[href*='/note/'], a[href*='/group/topic/']");
      const excerpt = card.querySelector(".abstract, .note-abstract, .note-summary, .content p, .block p");
      if (link) yield { card, anchor, href: link.href, excerpt };
      else if (card.matches(".doulist-note")) yield { card, anchor, excerpt, longOnly: true };
    }
  }
  if (kind === "doulist") {
    yield { card: content, anchor: content.querySelector("h1"), body: content.querySelector(".doulist-about"), longOnly: true };
    for (const card of content.querySelectorAll(".doulist-item")) {
      yield { card, anchor: card.querySelector(".title"), body: card.querySelector(".ft blockquote.comment, .ft .recommendation"), longOnly: true };
    }
  }
  if (kind === "event") {
    const body = content.querySelector("#edesc, #edesc_s, .event-description, [itemprop='description']");
    const anchor = content.querySelector(".detail-wrapper h2, h1");
    const folded = body?.id === "edesc_s" && content.querySelector("#edesc_f, #edesc_l");
    yield { card: content, anchor, body: folded ? null : body, excerpt: folded ? body : null, longOnly: true };
    if (folded) yield { card: content, anchor, body: folded, longOnly: true };
  }
}
