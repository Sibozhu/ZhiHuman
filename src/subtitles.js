// Video subtitles as text to score. Spoken Chinese subtitles carry almost no punctuation, one short phrase per cue,
// and how cues are put together decides what the model sees. In a test on 16 AI-written video scripts and the
// subtitles of 11 videos uploaded before ChatGPT, cues joined with spaces into paragraphs of at least 80 characters
// flagged 11 of the scripts and none of the videos. One cue per line read as AI to the model whatever was said (5 of
// the 11 videos), and cues run together with no separator hid the signal (1 of 16 scripts). Chatty speech pauses
// often, so a pause starts a new paragraph only once the current one is long enough.

// Sound and music marks that are not speech: [音乐] [笑声] (掌声) ♪ …
const NOT_SPEECH = /^[[(（【［].{0,8}[\])）】］]$|^[♪♫♩\s]+$/u;
// Uploaded subtitles are often punctuated, and wrap long lines inside a cue. A wrap between Chinese characters is not
// a pause and goes; after Chinese punctuation, the next cue follows without a space.
const WRAP = /(?<=[\p{Script=Han}，。、；：？！…”」』）])[ \t]*\n\s*(?=[\p{Script=Han}“「『（])/gu;
const CJK_PUNCT_END = /[，。、；：？！…”」』）]$/u;

// Paragraphs of { text, start, marks } from cues ({ start, end, text }, times in ms). A pause of `gapMs` or more starts
// a new paragraph once the current one has `minChars`; reaching `maxChars` always does. `marks` lists [offset, ms]:
// where each cue starts in the paragraph's text, and when it is spoken.
export function paragraphsFromCues(cues, { gapMs = 1500, minChars = 80, maxChars = 300 } = {}) {
  const out = [];
  let cur = null, lastEnd = -Infinity;
  const close = () => { if (cur) out.push({ text: cur.text, start: cur.marks[0][1], marks: cur.marks }); cur = null; };
  for (const cue of cues) {
    const text = String(cue.text).replace(/♪/g, "").replace(WRAP, "").replace(/\s+/g, " ").trim();
    if (!text || NOT_SPEECH.test(text)) continue;
    if (cur && ((cue.start - lastEnd >= gapMs && cur.text.length >= minChars) || cur.text.length + text.length > maxChars)) close();
    const join = cur && CJK_PUNCT_END.test(cur.text) ? "" : " ";
    if (cur) { cur.marks.push([cur.text.length + join.length, cue.start]); cur.text += join + text; }
    else cur = { text, marks: [[0, cue.start]] };
    lastEnd = Math.max(lastEnd, cue.end || cue.start);
  }
  close();
  return out;
}

// When the text at `offset` in chunk `index` is spoken, in ms. The chunks are the paragraphs' texts as makeChunks put
// them together: in order, joined by line breaks, a long paragraph possibly cut into pieces on several lines.
export function timeAt(paragraphs, chunks, index, offset) {
  let pi = 0, po = 0;
  for (let c = 0; c <= index && c < chunks.length; c++) {
    let lineStart = 0;
    for (const line of chunks[c].split("\n")) {
      const para = paragraphs[pi];
      if (!para) return null;
      if (c === index && offset <= lineStart + line.length) {
        const within = po + Math.max(0, offset - lineStart);
        let ms = para.start;
        for (const [at, t] of para.marks) { if (at <= within) ms = t; else break; }
        return ms;
      }
      po += line.length;
      if (po >= para.text.length) { pi++; po = 0; }
      lineStart += line.length + 1;
    }
  }
  return null;
}

// "1:05" or "1:02:05" for a time in ms.
export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
