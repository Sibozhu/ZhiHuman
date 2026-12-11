// Making the files the browser runs from a published training checkpoint (model.safetensors, float16).
// The manifest's `assemble.outputs` lists, for each output file, the steps that produce it in order. A step reads
// one tensor's bytes from the checkpoint and writes them out, changed in one of three mechanical ways:
//   ["copy", offset, bytes]        as they are
//   ["t", offset, rows, cols]      a float16 matrix of rows x cols, written transposed (cols x rows)
//   ["f32", offset, count]         `count` float16 numbers, written as float32 (the same values)
//   ["lit", base64]                bytes carried by the manifest itself (nothing is read)
// The result is checked against the output's SHA-256, so a wrong step cannot go unnoticed.

// Where a step reads in the checkpoint: [offset, bytes], or null.
export function stepInput(step) {
  const [op, a, b, c] = step;
  if (op === "copy") return [a, b];
  if (op === "t") return [a, b * c * 2];
  if (op === "f32") return [a, b * 2];
  if (op === "lit") return null;
  throw new Error(`unknown step ${op}`);
}
export function stepOutput(step) {
  const [op, a, b, c] = step;
  if (op === "copy") return b;
  if (op === "t") return b * c * 2;
  if (op === "f32") return b * 4;
  if (op === "lit") return Math.floor(a.length * 3 / 4) - (a.endsWith("==") ? 2 : a.endsWith("=") ? 1 : 0);
  throw new Error(`unknown step ${op}`);
}

// The float32 with the value of a float16, both as bit patterns.
function widenBits(h) {
  const sign = (h & 0x8000) << 16, exp = (h >> 10) & 0x1f, frac = h & 0x3ff;
  if (exp === 0) {
    if (frac === 0) return sign;
    let e = -1, f = frac; // subnormal: shift the leading one up to bit 10
    do { e++; f <<= 1; } while (!(f & 0x400));
    return (sign | ((112 - e) << 23) | ((f & 0x3ff) << 13)) >>> 0;
  }
  if (exp === 31) return (sign | 0x7f800000 | (frac << 13)) >>> 0;
  return (sign | ((exp + 112) << 23) | (frac << 13)) >>> 0;
}

// `input`: the bytes stepInput names (a Uint8Array; little-endian, as the checkpoint and every browser are).
export function runStep(step, input) {
  const [op, a, b, c] = step;
  if (op === "copy") return input;
  if (op === "lit") return Uint8Array.from(atob(a), (ch) => ch.charCodeAt(0));
  const src = new Uint16Array(input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength));
  if (op === "t") {
    const rows = b, cols = c, out = new Uint16Array(rows * cols);
    for (let r = 0; r < rows; r++) for (let k = 0, at = r * cols; k < cols; k++) out[k * rows + r] = src[at + k];
    return new Uint8Array(out.buffer);
  }
  if (op === "f32") {
    const out = new Uint32Array(b);
    for (let i = 0; i < b; i++) out[i] = widenBits(src[i]);
    return new Uint8Array(out.buffer);
  }
  throw new Error(`unknown step ${op}`);
}
