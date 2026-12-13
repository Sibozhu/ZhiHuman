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
