// The speed figures of the side panel: batches, their summary, and the text copied for a report.
import assert from "node:assert/strict";
import { BATCH_GAP_MS, batches, began, exportText, secs, summarise, verdict, whole } from "../src/speed.js";

let passed = 0; const ok = (name) => { passed++; console.log(`ok - ${name}`); };
const rec = (at, over = {}) => ({ site: "bili", at, chars: 2400, chunks: 3, tokens: 1500, waitMs: 0, loadMs: 0, inferMs: 600, chunkMs: [200, 200, 200], totalMs: 600, backend: "webgpu", half: true, threads: null,
  page: { slotMs: 400, readMs: 400, beforeMs: 800 }, ...over });

{ // One screenful: six videos finishing one after another, then a second screenful a minute later.
  const T = 1e6, first = Array.from({ length: 6 }, (_, i) => rec(T + 1400 + i * 800)), later = [rec(T + 90e3), rec(T + 91e3)];
  const zhihu = { site: "zhihu", at: T + 2000, chars: 900, chunks: 2, tokens: 600, waitMs: 100, loadMs: 0, inferMs: 300, chunkMs: [150, 150], totalMs: 400, backend: "webgpu", page: null };
  const b = batches([...later, zhihu, ...first], "bili");
  assert.deepEqual(b.map((x) => x.length), [6, 2]); assert.equal(batches([zhihu, ...first], "zhihu").length, 1);
  const s = summarise(b[0]);
  assert.equal(s.count, 6); assert.equal(s.wallMs, 1400 + 5 * 800); assert.equal(s.firstMs, 1400);
  assert.equal(s.inferMs, 600); assert.equal(s.slotMs, 400); assert.equal(s.readMs, 400); assert.equal(s.queueMs, 0);
  assert.equal(Math.round(s.charsPerSec), 4000); assert.ok(Math.abs(s.modelBusy - 3600 / 5400) < 1e-9);
  ok("records are cut into batches where nothing finished for a while, and a batch is summarised from first queued to last badge");
}
{ // An item that waited a long time in the queue still belongs to its batch: the gap is counted from when it began.
  const T = 5e6, slow = rec(T + 40e3, { totalMs: 30e3, inferMs: 9000, waitMs: 21e3, page: { slotMs: 2000, readMs: 400, beforeMs: 9000 } });
  assert.equal(began(slow), T + 1000); assert.equal(whole(slow), 39e3);
  assert.equal(batches([rec(T), slow], "bili").length, 1); assert.equal(batches([rec(T), rec(T + BATCH_GAP_MS + 2000)], "bili").length, 2);
  assert.equal(summarise([slow]).queueMs, 39e3 - 9000 - 2000 - 400);
  ok("the pause between batches is measured to when an item entered the queue, not to when it finished");
}
{
  const busy = summarise(Array.from({ length: 4 }, (_, i) => rec(1e6 + (i + 1) * 9000, { inferMs: 8500, totalMs: 8500, page: { slotMs: 100, readMs: 400, beforeMs: 500 } })));
  assert.match(verdict(busy), /检测速度/);
  const idle = summarise(Array.from({ length: 4 }, (_, i) => rec(1e6 + (i + 1) * 2500, { inferMs: 300, totalMs: 300, page: { slotMs: 2000, readMs: 200, beforeMs: 2200 } })));
  assert.match(verdict(idle), /读取字幕的节奏/); assert.match(verdict(summarise([rec(1e6)])), /条数太少/);
  ok("the verdict names what limited the batch");
}
{ // Records that are not what they should be do not break the panel.
  const odd = [null, { site: "bili" }, { site: "bili", at: 1e6 }, { site: "bili", at: 2e6, inferMs: "x", totalMs: -5, page: { slotMs: NaN } }];
  const b = batches(odd, "bili"); assert.equal(b.length, 2);
  for (const x of b) { const s = summarise(x); for (const v of Object.values(s)) assert.ok(v == null || typeof v === "string" || typeof v === "boolean" || Number.isFinite(v), JSON.stringify(s)); }
  assert.equal(summarise([]), null); assert.equal(secs(1234), "1.2 秒"); assert.equal(secs(12345), "12 秒");
  ok("records with missing or odd fields give finite figures");
}
{
  const text = exportText([rec(Date.UTC(2026, 11, 10))], "9.9.9"), lines = text.split("\n");
  assert.equal(lines.length, 3); assert.equal(lines[1].split("\t").length, lines[2].split("\t").length);
  assert.ok(lines[2].includes("200+200+200") && lines[2].startsWith("bili\t2026-12-10T00:00:00.000Z"));
  assert.ok(!/BV|http|bilibili\.com|zhihu\.com/.test(text));
  ok("the copied text has one row per record and nothing that names a page");
}
console.log(`\n${passed} passed`);
