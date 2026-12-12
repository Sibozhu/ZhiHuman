// Runnable chunks from all sites share one lane. No timer waits for a batch to fill.
// Promote a waiting job by one tier every four turns, including long background reviews.
export function chooseTurn(queue, turn) {
  const rank = item => Math.max(0, item.priority - Math.floor((turn - item.since) / 4));
  return queue.reduce((best, item) => rank(item) < rank(best) ? item : best);
}

// The Laya graph can return NaN for padded rows. Batch equal token lengths only.
export function fitsBatch(lengths, next, limit = 4) {
  if (lengths.length >= limit) return false;
  const sizes = [...lengths, next], width = Math.max(...sizes);
  return width * width * sizes.length <= 2 * 768 ** 2 && width === Math.min(...sizes);
}

export function sameLogits(a, b, tolerance) {
  return a.length === b.length && a.every((row, i) =>
    Math.abs(row.prop - b[i].prop) <= tolerance && ["bin", "seg"].every(key =>
      row[key].length === b[i][key].length && row[key].every((v, j) => Math.abs(v - b[i][key][j]) <= tolerance)));
}
