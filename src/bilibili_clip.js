import { countTextChars } from "./text_length.js";
import { paragraphsFromCues } from "./subtitles.js";

export const MAX_SUBTITLE_CHARS = 2400;
// The first paragraphs of the subtitles, up to `max` characters.
export function clipParagraphs(cues, max = MAX_SUBTITLE_CHARS) {
  const all = paragraphsFromCues(cues), out = [];
  let used = 0;
  for (const p of all) { if (used >= max) break; out.push(p.text); used += p.text.length; }
  const text = all.map((p) => p.text).join("");
  // `chars`: the length of all the subtitles as texts are counted elsewhere, when only their beginning is taken.
  return { paragraphs: out, used, total: text.length, punctuated: (text.match(/[。！？!?]/g) ?? []).length >= text.length / 100,
    chars: text.length > used ? countTextChars(all.map((p) => p.text).join("\n")) : null, sc: text.length > used ? "head" : "full" };
}
