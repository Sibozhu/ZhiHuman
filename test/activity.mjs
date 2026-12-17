import assert from "node:assert/strict";
import { activity, record, day, sourceOf, distribution } from "../src/activity.js";
const db = new Map();
globalThis.localStorage = { getItem: k => db.get(k), setItem: (k, v) => db.set(k, v), removeItem: k => db.delete(k) };
for (let i = 0; i < 100; i++) record("zhihu", 300, new Date(2026, 0, i + 1));
const now = new Date(2026, 0, 100);
record(sourceOf("subtitles"), 500, now, true);
record("reuse");
record("https://example.org", 500);
const data = activity();
assert.equal(data.total, 101);
assert.equal(data.reuse, 1);
assert.deepEqual([data.manual,data.automatic],[1,100]);
assert.equal(data.chars, 30500);
assert.deepEqual(data.sources, { zhihu: 100, bili: 1 });
// Every day is kept (the owner, 2026-12-16): all hundred of them, the first one too.
assert.equal(Object.keys(data.days).length, 100);
assert.equal(data.days["2026-01-01"], 1);
assert.equal(data.days[day(now)], 2);
// Day 200 after a first day still has the first one beside it.
for (let i = 100; i < 200; i++) record("douban", 100, new Date(2026, 0, i + 1));
const later = activity();
assert.equal(Object.keys(later.days).length, 200);
assert.deepEqual([later.days["2026-01-01"], later.days[day(new Date(2026, 0, 200))]], [1, 1]);
assert.equal(day(new Date(2026, 0, 1), -1), "2025-12-31");
assert.equal(sourceOf("pdf-file"), "input");
record("clear");
assert.equal(db.size, 0);
assert.equal(activity().total, 0);
console.log("ok - local daily totals, every day kept, cache, clear");

const today = day(now);
record("zhihu", 500, now, true); // Upgrading does not assign old results a range.
for (const pct of [0, 1, 49, 50, 100, -1, 101, false, 0.5, null]) record("zhihu", 300, now, false, pct);
for (const site of ["input", "web", "reuse", "unknown"]) record(site, 300, now, true, 0);
record("bili", 900, now, true, 5);
record("douban", 600, now, false, 0);
assert.deepEqual(activity().signals, { [today]: { zhihu: [1, 2, 2], bili: [0, 1, 0], douban: [1, 0, 0] } });
assert.deepEqual(distribution(activity(), [today]).totals, [2, 3, 2]);
assert.equal(distribution(activity(), [day(now, -1)]).n, 0);
record("zhihu", 300, new Date(2026, 0, 127), false, 33);
assert.equal(Object.keys(activity().signals).length, 2);
record("web", 300, new Date(2026, 0, 128));
assert.deepEqual(activity().signals, { [day(now, 27)]: { zhihu: [0, 1, 0] } });
assert.equal(activity().days[today], 15);
record("clear");
assert.equal(db.size, 0);
console.log("ok - private signal bins, boundaries, legacy totals and 28 days");
