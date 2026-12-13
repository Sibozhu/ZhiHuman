// Keep content script registration, panel routing and the anonymous read gate in sync.
const WWW = "www.douban.com";
const BOOK = "book.douban.com";
const sites = ["movie.douban.com", BOOK, "music.douban.com", WWW];
export const DOUBAN_ORIGINS = sites.map(host => "https://" + host);
export const DOUBAN_MATCHES = sites.flatMap(host => {
  const paths = ["review/*", "people/*", "search*", "reviews*"];
  if (host === WWW) paths.push("game/*", "location/drama/*", "group/*", "note/*", "topic/*", "event/*", "doulist/*", "", "?*");
  else paths.push("subject/*");
  if (host === BOOK) paths.push("annotation/*");
  return paths.map(path => "https://" + host + "/" + path);
});

export function route(url) {
  if (!url) return "";
  const { origin, hostname, pathname: path, searchParams } = new URL(url);
  if (!DOUBAN_ORIGINS.includes(origin)) return "";
  if (/^\/review\/\d+\/?$/.test(path)) return "review";
  if (hostname === BOOK && /^\/annotation\/\d+\/?$/.test(path)) return "annotation";
  if (hostname === WWW) {
    if (/^\/group\/topic\/\d+\/?$/.test(path)) return "topic";
    if (/^\/group\/(?:[\w.-]+(?:\/(?:discussion|discuss|topics))?\/?)?$/.test(path)) return "group";
    if (/^\/note\/\d+\/?$/.test(path)) return "diary";
    if (/^\/event\/\d+\/?$/.test(path)) return "event";
    if (/^\/doulist\/\d+\/?$/.test(path)) return "doulist";
    if (path === "/" || /^\/(?:topic\/\d+|people\/[^/]+\/(?:statuses(?:\/\d+)?|notes))\/?$/.test(path)) return "stream";
    if (/^\/location\/drama\/review\/\d+\/?$/.test(path)) return "drama";
    if (/^\/(?:game|location\/drama)\/\d+(?:\/(?:comments|reviews))?\/?$/.test(path))
      return searchParams.get("rtype") === "G" ? "" : "work";
  } else if (/^\/subject\/\d+(?:\/(?:comments|reviews)|\/annotation)?\/?$/.test(path)) return "work";
  if (/^\/(?:reviews?|review\/(?:best|latest|new|recent|popular|hot))\/?$/.test(path)) return "chart";
  if (/^\/people\/[^/]+(?:\/(?:reviews?|annotation|annotations))?\/?$/.test(path)) return "profile";
  if (/^\/search\/?$/.test(path)) return "search";
  return "";
}

export const isDoubanWork = url => ["work", "chart", "profile", "search"].includes(route(url));

export function publicUrl(href, pageOrigin) {
  if (!href) return null;
  try {
    const u = new URL(href, pageOrigin);
    if (u.username || u.password || (pageOrigin && u.origin !== pageOrigin)) return null;
    if (!["review", "drama", "annotation", "topic", "diary"].includes(route(u))) return null;
    return u.origin + u.pathname.replace(/\/?$/, "/");
  } catch { return null; }
}

export function doubanReviewUrl(href, origin) {
  const url = publicUrl(href, origin);
  return url && ["review", "drama"].includes(route(url)) ? url : null;
}
