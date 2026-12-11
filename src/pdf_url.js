// Telling a PDF by its address, where the file itself cannot be looked at: a tab that cannot be scripted, or
// a frame from another site.
const arxivPath = (url, re) => { try { const u = new URL(url); return /(^|\.)arxiv\.org$/.test(u.hostname) && re.test(u.pathname); } catch { return false; } };

// arXiv's PDF addresses have no extension (arxiv.org/pdf/2401.00001).
export const looksLikePdf = (url) => { try { return /\.pdf$/i.test(new URL(url).pathname) || arxivPath(url, /^\/pdf\//); } catch { return false; } };
export const isArxivAbstract = (url) => arxivPath(url, /^\/abs\//);

// The address to download a PDF from. arXiv answers /pdf/<id>.pdf with a redirect that a request from another
// origin may not follow; /pdf/<id> is the file itself, served to any origin.
export function directPdfUrl(url) {
  if (!arxivPath(url, /^\/pdf\/.+\.pdf$/i)) return url;
  const u = new URL(url);
  u.pathname = u.pathname.replace(/\.pdf$/i, "");
  return u.href;
}

// The PDF's own address when a tab shows it through another extension's viewer page
// (chrome-extension://…/viewer.html?pdfurl=https%3A%2F%2F…), or null.
export function viewerPdfUrl(url) {
  try {
    const u = new URL(url);
    if (!/^(chrome|moz)-extension:$/.test(u.protocol)) return null;
    for (const v of u.searchParams.values()) if (/^https?:\/\//i.test(v)) return v;
    const rest = decodeURIComponent(u.pathname.slice(1));
    return /^https?:\/\//i.test(rest) ? rest + u.search : null;
  } catch { return null; }
}
