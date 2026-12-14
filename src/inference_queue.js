// Runnable chunks from all sites share one lane, one chunk per forward pass.
// Promote a waiting job by one tier every four turns, including long background reviews.
export function chooseTurn(queue, turn) {
  const rank = item => Math.max(0, item.priority - Math.floor((turn - item.since) / 4));
  return queue.reduce((best, item) => rank(item) < rank(best) ? item : best);
}
