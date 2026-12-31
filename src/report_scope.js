// "done" only means the worker finished its input. A paywall, a teaser,
// the first part of a video or a token limit can still hide the rest.
export function wholePost(r) {
  return r?.scope === "full" && !r.x?.truncated && (r.total == null || r.total === r.c);
}
