// Called only for visible candidates. The site decides which jobs are eligible,
// when a turn becomes real, and what work can be withdrawn. No pointer tracking.
export const attention = card => card.matches(":focus-within") ? 2 : card.matches(":hover") ? 1 : 0;

// Input is in the site's usual reading order. Rank 3 is the opened item.
// Commit only when taking the job, never when merely checking a pending slot.
export function readingOrder() {
  let jumped = false;
  return (candidates, now = performance.now()) => {
    if (!candidates.length) return null;
    let best = candidates[0], oldest = best;
    for (const item of candidates) {
      if (item.rank > best.rank) best = item;
      if (item.since < oldest.since) oldest = item;
    }
    if (best.rank < 3 && jumped && now - oldest.since >= 5000) best = oldest;
    const bypass = best.rank > 0 && best !== oldest;
    return { value: best.value, commit() { jumped = bypass; } };
  };
}
