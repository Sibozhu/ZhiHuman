// The steps that make the browser's model files from a checkpoint (src/assemble.js).
import assert from "node:assert/strict";
import { runStep, stepInput, stepOutput } from "../src/assemble.js";

// float16 -> float32: every one of the 65536 bit patterns, against the platform's own conversion.
{
  const all = Uint16Array.from({ length: 65536 }, (_, i) => i);
  const out = new Uint32Array(runStep(["f32", 0, 65536], new Uint8Array(all.buffer)).buffer);
  const value = (h) => { const sg = h >> 15 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 0 ? sg * f * 2 ** -24 : e === 31 ? (f ? NaN : sg * Infinity) : sg * (1 + f / 1024) * 2 ** (e - 15); };
  const want = new Uint32Array(Float32Array.from(all, value).buffer);
  want[0x8000] = 0x80000000; // minus zero
  let bad = 0;
  for (let i = 0; i < 65536; i++) {
    const nan = (i & 0x7c00) === 0x7c00 && (i & 0x3ff) !== 0; // NaN payloads: only that it stays a NaN of the same sign
    if (nan ? (out[i] & 0x7f800000) !== 0x7f800000 || !(out[i] & 0x7fffff) || (out[i] >>> 31) !== (i >> 15) : out[i] !== want[i]) bad++;
  }
  assert.equal(bad, 0);
  assert.deepEqual(stepInput(["f32", 10, 3]), [10, 6]); assert.equal(stepOutput(["f32", 10, 3]), 12);
}
// A 2 x 3 matrix comes out as 3 x 2; a view into a larger buffer at an odd offset is read correctly.
{
  const buf = new Uint8Array(13); new Uint8Array(buf.buffer, 1, 12).set(new Uint8Array(Uint16Array.of(1, 2, 3, 4, 5, 6).buffer));
  assert.deepEqual([...new Uint16Array(runStep(["t", 0, 2, 3], buf.subarray(1)).buffer)], [1, 4, 2, 5, 3, 6]);
  assert.deepEqual(stepInput(["t", 7, 2, 3]), [7, 12]); assert.equal(stepOutput(["t", 7, 2, 3]), 12);
}
{
  const bytes = Uint8Array.of(9, 8, 7);
  assert.equal(runStep(["copy", 0, 3], bytes), bytes); assert.deepEqual(stepInput(["copy", 4, 3]), [4, 3]);
  assert.deepEqual([...runStep(["lit", "AQID/w=="], null)], [1, 2, 3, 255]); assert.equal(stepInput(["lit", "AQID/w=="]), null); assert.equal(stepOutput(["lit", "AQID/w=="]), 4);
  assert.throws(() => runStep(["nope"], bytes)); assert.throws(() => stepInput(["nope"]));
}
console.log("assemble steps ok");
