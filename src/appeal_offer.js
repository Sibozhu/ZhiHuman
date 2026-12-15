// The extension's two ways onto the appeals board (spec 12.2, 12.3), worked out on this device and opened only by
// the background script, with tabs.create: 「有人申诉」 opens a post's appeal page, and the side panel's
// 「认为误报？去申诉」 opens /submit/ with the one-click appeal after the # (which no server is sent). Nothing is
// sent anywhere until the reader confirms on that page.
import { appealOf, checkHandoff, decodeHandoff, handoffUrl, excerptFromStart, keyFromPath, postFromUrl, postLink, reviewUrl, SITE, submitFormUrl } from "./appeal_rules.js";

// What the side panel can offer for a result. `url` is the address the result is about, `body` the text that was
// scored (the excerpt is taken from its start), `s` the score shown (0 to 100), `sc` how much of the post it covers
// (full, head or excerpt), `m` and `x` the model and the extension version. null when the address is not a post of
// the vocabulary. Otherwise:
//   key     the appeal key (豆瓣 reviews normalised);
//   review  the post's appeal page (shown only when the list has it);
//   button  the /submit/#d=… address of the one-click appeal, or null when no excerpt passes the checks or the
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

// The address the background opens for a message, or null. A page (sender.tab) may only open an appeal page; the
// side panel may also open the submit page, with a one-click appeal that passes every check or a form with a post's
// address. Nothing else is opened, whatever a message says.
export function openTarget(m, fromTab) {
  if (!m || typeof m !== "object") return null;
  if (m.type === "open-appeal") {
    const link = m.link;
    if (typeof link !== "string" || !link.startsWith(SITE + "/review/")) return null;
    const key = keyFromPath(link.slice(SITE.length));
    return key && reviewUrl(key) === link ? link : null;
  }
  if (m.type === "open-submit" && !fromTab && typeof m.url === "string") {
    const url = m.url, base = SITE + "/submit/#";
    if (!url.startsWith(base)) return null;
    if (url.startsWith(base + "d=")) {
      const h = decodeHandoff(url.slice(base.length)), c = h && checkHandoff(h);
      return c?.ok && handoffUrl(h) === url ? url : null;
    }
    if (url.startsWith(base + "u=")) {
      let link = null;
      try { link = decodeURIComponent(url.slice(base.length + 2)); } catch { return null; }
      return submitFormUrl(link) === url && postFromUrl(link) ? url : null;
    }
  }
  return null;
}
