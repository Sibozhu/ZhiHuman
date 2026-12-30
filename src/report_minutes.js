// Beijing minute of the day only. Keep no date, post key, event order or
// clock value. Aggregate separately inside each existing outbox segment.
export function tick(part, ms) {
  if (!Number.isSafeInteger(ms) || ms < 0) return;
  const index = (Math.floor(ms / 60000) + 480) % 1440;
  const counts = part.clock ??= {};
  counts[index] = (counts[index] || 0) + 1;
}

// A sparse, canonical list. The wire format may include fewer observations
// than the batch size when an update straddles two extension versions.
export function validMinutes(rows, total) {
  if (!Array.isArray(rows) || rows.length > 1440 || !Number.isSafeInteger(total)) return false;
  let prev = -1, sum = 0;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 2) return false;
    const [i, n] = row;
    if (!Number.isInteger(i) || i <= prev || i >= 1440 ||
        !Number.isSafeInteger(n) || n < 1 || (sum += n) > total) return false;
    prev = i;
  }
  return sum >= 5;
}

export function freezeMinutes(part, batch, total) {
  if (!part.clock) return;
  const rows = Object.entries(part.clock).map(([i,n]) => [Number(i),n]);
  if (validMinutes(rows, total)) batch.minutes = rows;
}

export function restoreMinutes(pending, rows) {
  if (!rows) return;
  const counts = pending.clock ??= {};
  for (const [i,n] of rows) counts[i] = (counts[i] || 0) + n;
}
