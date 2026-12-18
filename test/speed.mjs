// The speed figures of the side panel: batches, their summary, and the text copied for a report.
import assert from "node:assert/strict";
import { BATCH_GAP_MS, batches, began, exportText, secs, steps, summarise, valid, verdict, whole } from "../src/speed.js";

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
  const odd = [null, "x", { site: "bili" }, { site: "bili", at: 1e6 }, { site: "bili", at: 2e6, inferMs: "x", totalMs: -5 }, { site: "evil", at: 1, totalMs: 1, inferMs: 1 },
    { site: "bili", at: 3e6, totalMs: 5, inferMs: 1, chunkMs: 7 }, { site: "bili", at: 1e6, totalMs: 10, inferMs: 4 }, { site: "bili", at: 2e6, totalMs: -5, inferMs: 3, page: { slotMs: NaN } }];
  assert.equal(odd.filter(valid).length, 2); assert.equal(exportText(odd, "1").split("\n").length, 4);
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
{ // A reload starts a new batch even when it follows at once; time in the page's line is its own step.
  const T = 7e6, a = rec(T, { load: 1 }), b = rec(T + 3000, { load: 2 }), c = rec(T + 4000, { load: 2, totalMs: 900, page: { lineMs: 5000, slotMs: 300, readMs: 400, beforeMs: 6000 } });
  const d = rec(T + 3500, { load: 1 });
  assert.deepEqual(batches([a, b, d, c], "bili"), [[a, d], [b, c]]);
  const st = steps(c); assert.equal(st.lineMs, 5000); assert.equal(st.queueMs, 6900 - 5000 - 300 - 400 - 600);
  assert.equal(st.lineMs + st.slotMs + st.readMs + st.queueMs + st.inferMs + st.loadMs, whole(c));
  ok("a page load is a batch of its own, and the steps of a record add up to its whole");
}
{ // Loading the model, and sites with no reading step, get their own sentence.
  const cold = summarise([rec(1e6 + 26e3, { loadMs: 25e3, totalMs: 26500, inferMs: 1500 }), rec(1e6 + 28e3, { inferMs: 1500, totalMs: 27e3, waitMs: 25500 }), rec(1e6 + 30e3, { inferMs: 1500, totalMs: 29e3, waitMs: 27e3 })]);
  assert.match(verdict(cold), /加载模型/);
  const z = summarise(Array.from({ length: 4 }, (_, i) => ({ site: "zhihu", at: 1e6 + i * 10e3, chars: 900, inferMs: 1000, totalMs: 1000, page: null })));
  assert.equal(z.count, 4); assert.match(verdict(z), /内容出现的节奏/); assert.doesNotMatch(verdict(z), /读取/);
  ok("the verdict does not blame reading for a model that was loading, or on a site with nothing to read");
}
{
  const T = 1e6;
  const local = rec(T + 800, { site: "douban", totalMs: 600, page: { lineMs: 200, beforeMs: 200 } });
  const shared = rec(T + 2500, { site: "douban", totalMs: 100, inferMs: 0, reuse: "shared", page: { slotMs: 2400, readMs: null, beforeMs: 2400 } });
  const read = rec(T + 5100, { site: "douban", page: { lineMs: 400, slotMs: 3600, readMs: 500, beforeMs: 4500 } });
  const s = summarise(batches([local, shared, read], "douban")[0]);
  assert.equal(s.firstMs, 800); assert.equal(s.completedIn5s, 2); assert.equal(s.reused, 1);
  assert.equal(s.slotMs, 3000); assert.equal(s.readMs, 500);
  assert.equal(s.inferMs, 600); assert.equal(s.inferSumMs, 1200); assert.equal(s.charsPerSec, 4000);
  assert.match(verdict(s, "douban"), /读取长评/);
  assert.match(exportText([shared], "1", { total: 3, refused: 1 }), /读取 3 次，遭拒或限流 1 次/);
  ok("Douban reports first-five-second results and shared waits without charging reused results as inference time");
}
{
  const samples = Array.from({length: 4}, (_, i) => rec(100000 + i*3000, {
    page: {lineMs: 5000, slotMs: 2100, readMs: 300, beforeMs: 7400},
    partMs: 300, totalMs: 900, inferMs: 890
  }));
  const s = summarise(samples);
  assert.equal(s.badgeMedianMs, 7700);
  assert.equal(s.wholeMedianMs, 8300);
  assert.match(verdict(s,"bili"), /读取名额/);
  const report = exportText(samples,"1.2.1",{}, {total:20, refused:1, errors:1, skipped:4, fast:9, cautious:true});
  assert.match(report, /20 次，遭拒或限流 1 次（5.0%）.*加速读取 9 次.*保守模式/);
  assert.equal(report.split("\n")[1], exportText(samples,"1.2.1").split("\n")[1]);
  ok("arrival-to-preview and full latency, local-only refusal rate, unchanged TSV columns");
}
console.log(`\n${passed} passed`);
