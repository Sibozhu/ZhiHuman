// Token ids for one text, laid out as the model was trained: <bos>, the prefix, the body, <eos>.
// The prefix says what kind of text follows (inference_config.json lists one per kind). It is put in front of the
// body as a plain string and the two are tokenized together, so the last prefix token can swallow the start of the
// body: after the English prefix, which ends in "AI", the body "I walked" becomes "▁A", "II", "▁walked". The model
// was trained to pool and score only the tokens that start inside the body, so `head` is the first of those.

// Index of the first token that starts at or after `prefixLength` characters of `full`. `pieces` are the token
// strings, special tokens at both ends. Spaces become "▁", and every word gets one in front even without a space.
function bodyStart(pieces, full, prefixLength) {
  if (!prefixLength) return 1;
  const norm = full.replaceAll(" ", "▁");
  let pos = 0;
  for (let i = 1; i < pieces.length - 1; i++) {
    if (pos >= prefixLength) return i;
    let piece = pieces[i];
    if (piece.startsWith("▁") && norm[pos] !== "▁") piece = piece.slice(1);
    if (!norm.startsWith(piece, pos)) throw new Error("分词结果的前缀布局与预期不符,无法构造池化掩码");
    pos += piece.length;
  }
  return pieces.length - 1;
}

// { ids, head, bodyTokens, truncated, pieces }: `head` tokens come before the body, `pieces` are the body's token strings.
export function encodeText(tokenizer, { bosId, eosId }, prefix, text, maxLength) {
  // The JS tokenizer lets a literal "<mask>" swallow the line break before it (and with it the prefix layout); break the literal up.
  const full = prefix + text.replaceAll("<mask>", "< mask>");
  let ids, pieces;
  if (!full.includes("▁")) ({ ids, tokens: pieces } = tokenizer.encode(full));
  else {
    // The JS tokenizer ignores Metaspace split:true, so BPE merges across a literal U+2581.
    // Encode piece by piece on the same word boundaries the Python tokenizer uses.
    ids = [bosId]; pieces = [""];
    for (const piece of full.match(/▁{2,}|[ ▁]?[^ ▁]+|[ ▁]/g) ?? []) {
      const e = tokenizer.encode(piece, { add_special_tokens: false });
      ids.push(...e.ids); pieces.push(...e.tokens);
    }
    ids.push(eosId); pieces.push("");
  }
  if (ids[0] !== bosId || ids[ids.length - 1] !== eosId) throw new Error("分词结果的前缀布局与预期不符,无法构造池化掩码");
  if (pieces.length < ids.length) throw new Error("分词器没有返回 token 文本");
  const head = bodyStart(pieces, full, prefix.length);
  let truncated = false;
  if (ids.length > maxLength) { ids = [...ids.slice(0, maxLength - 1), eosId]; truncated = true; }
  const bodyTokens = ids.length - head - 1;
  if (bodyTokens < 1) throw Object.assign(new Error("文本为空"), { emptyBody: true });
  return { ids, head, bodyTokens, truncated, pieces: pieces.slice(head, head + bodyTokens) };
}
