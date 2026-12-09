// Which languages are scored. English is off for now: the current model flags a large share of human-written
// English (papers from before language models among it), so mostly-English text is not scored at all until a
// model that handles it ships. Make ENGLISH true to score English again.
// ENGLISH=1 npm run build makes a build that scores English, for trying a model on it.
export const ENGLISH = typeof __ENGLISH__ !== "undefined" && __ENGLISH__ === true;
// With English off, text is scored only when its Chinese share (see hanShare) is at least this.
export const MIN_HAN = 0.3;
export const ENGLISH_OFF_TEXT = "这段文字主要不是中文。英文检测暂时关闭:当前模型在英文上误报偏高,改进后会重新开放。";

// The Chinese share of a text, counting a Chinese character and a word in another script as one unit each.
// Counting letters instead would weigh one English word like five characters, and turn away Chinese writing
// that uses English terms.
export function hanShare(text) {
  const han = (text.match(/\p{Script=Han}/gu) ?? []).length;
  const words = (text.replace(/\p{Script=Han}/gu, " ").match(/[\p{L}\p{N}]+/gu) ?? []).length;
  return han / (han + words || 1);
}

// Which kind of text the model is told it is reading: English when it has Latin letters and most of it is not Chinese.
export const textTypeOf = (text) => (/\p{Script=Latin}/u.test(text) && hanShare(text) < 0.5 ? "en" : "zh");
