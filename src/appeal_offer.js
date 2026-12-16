// The extension's ways onto the appeals board (spec 12.2, 12.3, decision 21), worked out on this device and opened
// only by the background script, with tabs.create: 「有人申诉」 opens a post's appeal page, and 「认为误报？去申诉」
// (in the side panel, and beside a finished score on 知乎, B 站 and 豆瓣 cards) opens /review/new/ with the
// one-click appeal after the # (which no server is sent). Nothing is sent anywhere until the reader confirms on that
// page.
import { appealOf, checkHandoff, decodeHandoff, handoffUrl, excerptFromStart, keyFromPath, postFromUrl, postLink, reviewUrl, SITE, SUBMIT_PATH, submitFormUrl } from "./appeal_rules.js";

// What the side panel can offer for a result. `url` is the address the result is about, `body` the text that was
// scored (the excerpt is taken from its start), `s` the score shown (0 to 100), `sc` how much of the post it covers
// (full, head or excerpt), `m` and `x` the model and the extension version. null when the address is not a post of
// the vocabulary. Otherwise:
//   key     the appeal key (豆瓣 reviews normalised);
//   review  the post's appeal page (shown only when the list has it);
//   button  the /review/new/#d=… address of the one-click appeal, or null when no excerpt passes the checks or the
//           build is not one the board takes;
//   form    when no excerpt could be taken: the form with only the post's address filled in.
export function appealOffer({ url, body, s, sc, m, x }) {
  const post = typeof url === "string" ? postFromUrl(url) : null, appeal = post && appealOf(post);
  if (!appeal) return null;
  const link = postLink(appeal), text = excerptFromStart(typeof body === "string" ? body : "");
  return {
    key: appeal.key, post, review: reviewUrl(appeal.key),
    button: text ? handoffUrl({ url: link, text, s, sc, m, x }) : null,
    form: text ? null : submitFormUrl(link),
  };
}

// The one-click appeal of a card (decision 21): the same hand-off as the side panel's button, for the post a card
// is (`post`, { p, t, id }), with `text` the excerpt excerptFromStart took from the start of the text the card was
// scored on (the model host keeps only that). null when there is none to offer: no excerpt passed the checks, the
// build is not one the board takes, the score or scope is not one. A card offers no form link: it shows the entry
// only when the whole hand-off is there.
export function cardOffer({ post, text, s, sc, m, x }) {
  const appeal = post && appealOf(post);
  return appeal && typeof text === "string" ? handoffUrl({ url: postLink(appeal), text, s, sc, m, x }) : null;
}

// Which platform a page of the extension's content scripts is on, by its address: a card's one-click appeal is
// about a post of the site it was shown on.
function siteOf(url) {
  const m = typeof url === "string" ? /^https:\/\/([a-z0-9.-]+)(?:[/?#]|$)/i.exec(url) : null;
  const host = m ? m[1].toLowerCase() : "";
  const under = (domain) => host === domain || host.endsWith("." + domain);
  return under("zhihu.com") ? "zhihu" : under("bilibili.com") ? "bili" : under("douban.com") ? "douban" : null;
}

// The address the background opens for a message, or null. A page (sender.tab; `tabUrl` is the address of the page
// that sent it) may open an appeal page, and a one-click appeal about a post of its own site; the side panel may
// also open the form with a post's address. A one-click appeal is decoded and checked again here (every check the
// website and the endpoint make), and opened only when it names the post by its own address and encoding it again
// gives exactly the address received.
// Nothing else is opened, whatever a message says.
export function openTarget(m, fromTab, tabUrl = null) {
  if (!m || typeof m !== "object") return null;
  if (m.type === "open-appeal") {
    const link = m.link;
    if (typeof link !== "string" || !link.startsWith(SITE + "/review/")) return null;
    const key = keyFromPath(link.slice(SITE.length));
    return key && reviewUrl(key) === link ? link : null;
  }
  if (m.type === "open-submit" && typeof m.url === "string") {
    const url = m.url, base = SITE + SUBMIT_PATH + "#";
    if (!url.startsWith(base)) return null;
    if (url.startsWith(base + "d=")) {
      const h = decodeHandoff(url.slice(base.length)), c = h && checkHandoff(h);
      // The extension always names the post by its own address (postLink): anything else was not made here.
      if (!c?.ok || h.url !== postLink(c.appeal) || handoffUrl(h) !== url) return null;
      return !fromTab || siteOf(tabUrl) === c.appeal.p ? url : null;
    }
    if (url.startsWith(base + "u=") && !fromTab) {
      let link = null;
      try { link = decodeURIComponent(url.slice(base.length + 2)); } catch { return null; }
      return submitFormUrl(link) === url && postFromUrl(link) ? url : null;
    }
  }
  return null;
}
