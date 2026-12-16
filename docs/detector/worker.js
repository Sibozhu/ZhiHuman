// src/worker.js
import * as ort from "./ort/ort.webgpu.min.mjs";

// node_modules/@huggingface/tokenizers/dist/tokenizers.mjs
var DictionarySplitter = class {
  /**
   * @param dictionary The dictionary of words to use for splitting.
   */
  constructor(dictionary) {
    this.trie = this._build_trie(dictionary);
  }
  /**
   * Builds a trie from the given dictionary.
   * @param dictionary The dictionary of words to build the trie from.
   * @returns The root node of the trie.
   * @private
   */
  _build_trie(dictionary) {
    const trie = /* @__PURE__ */ Object.create(null);
    for (const word of dictionary) {
      let node = trie;
      for (let i = 0; i < word.length; ++i) {
        const char = word[i];
        node = node[char] ??= /* @__PURE__ */ Object.create(null);
      }
      node.end = word;
    }
    return trie;
  }
  /**
   * Splits the input text into tokens based on the dictionary.
   * @param text The input text to split.
   * @returns An array of tokens.
   */
  split(text) {
    const result = [];
    const n = text.length;
    let start = 0;
    let i = 0;
    while (i < n) {
      let node = this.trie;
      let match = null;
      let j = i;
      while (j < n && (node = node[text[j]])) {
        if (node.end) {
          match = node.end;
        }
        ++j;
      }
      if (match) {
        if (i > start) {
          result.push(text.slice(start, i));
        }
        result.push(match);
        i += match.length;
        start = i;
      } else {
        ++i;
      }
    }
    if (start < n) {
      result.push(text.slice(start));
    }
    return result;
  }
};
var DictionarySplitter_default = DictionarySplitter;
var AddedToken = class {
  /**
   * Creates a new instance of AddedToken.
   * @param config Added token configuration object.
   */
  constructor(config) {
    this.content = config.content;
    this.id = config.id;
    this.single_word = config.single_word ?? false;
    this.lstrip = config.lstrip ?? false;
    this.rstrip = config.rstrip ?? false;
    this.special = config.special ?? false;
    this.normalized = config.normalized ?? !this.special;
  }
};
var AddedToken_default = AddedToken;
var compile_unicode_regexp = (source, flags) => {
  try {
    return new RegExp(source, flags);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    const property_names = /* @__PURE__ */ new Map();
    const rewritten = source.replace(
      /(\\[pP])\{([^}=]+)\}/g,
      (text, p, n, offset) => {
        let preceding_backslashes = 0;
        for (let i = offset - 1; i >= 0 && source[i] === "\\"; --i) {
          ++preceding_backslashes;
        }
        if (preceding_backslashes % 2 === 1) return text;
        let property_name = property_names.get(n);
        if (property_name === void 0) {
          try {
            new RegExp(`\\p{${n}}`, "u");
            property_name = n;
          } catch {
            property_name = `Script=${n}`;
          }
          property_names.set(n, property_name);
        }
        return `${p}{${property_name}}`;
      }
    );
    if (rewritten === source) throw error;
    try {
      return new RegExp(rewritten, flags);
    } catch {
      throw error;
    }
  }
};
var clean_up_tokenization = (text) => text.replace(/ \./g, ".").replace(/ \?/g, "?").replace(/ \!/g, "!").replace(/ ,/g, ",").replace(/ \' /g, "'").replace(/ n't/g, "n't").replace(/ 'm/g, "'m").replace(/ 's/g, "'s").replace(/ 've/g, "'ve").replace(/ 're/g, "'re");
var create_pattern = (pattern, invert = true) => {
  if (pattern.Regex !== void 0) {
    const regex = rewrite_oniguruma_to_js(
      normalize_bloom_split_char_class(pattern.Regex)
    );
    return compile_unicode_regexp(regex, "gu");
  } else if (pattern.String !== void 0) {
    const escaped = escape_reg_exp(pattern.String);
    return new RegExp(invert ? escaped : `(${escaped})`, "gu");
  } else {
    console.warn("Unknown pattern type:", pattern);
    return null;
  }
};
var UNICODE_WORD_CHARS_IN_CLASS = "\\p{Alphabetic}\\p{M}\\p{Nd}\\p{Pc}";
var UNICODE_WORD_CHARS = `${UNICODE_WORD_CHARS_IN_CLASS}\\u00B2\\u00B3\\u00B9\\u00BC-\\u00BE`;
var UNICODE_WORD_CLASS = `[${UNICODE_WORD_CHARS}]`;
var UNICODE_NON_WORD_CLASS = `[^${UNICODE_WORD_CHARS}]`;
var UNICODE_WORD_BOUNDARY = `(?:(?<!${UNICODE_WORD_CLASS})(?=${UNICODE_WORD_CLASS})|(?<=${UNICODE_WORD_CLASS})(?!${UNICODE_WORD_CLASS}))`;
var UNICODE_NON_WORD_BOUNDARY = `(?:(?<!${UNICODE_WORD_CLASS})(?!${UNICODE_WORD_CLASS})|(?<=${UNICODE_WORD_CLASS})(?=${UNICODE_WORD_CLASS}))`;
var LINE_START_ANCHOR = "(?:(?<![\\s\\S])|(?<=\\n))";
var LINE_END_ANCHOR = "(?:(?=\\n)|(?![\\s\\S]))";
var HEX_DIGIT_CHARS = "0-9A-Fa-f";
var ESCAPE_REWRITES = /* @__PURE__ */ new Map([
  ["A", "(?<![\\s\\S])"],
  ["z", "(?![\\s\\S])"],
  ["Z", "(?=\\n?(?![\\s\\S]))"],
  // \Z permits a single optional final \n (not \r\n)
  ["h", `[${HEX_DIGIT_CHARS}]`],
  ["H", `[^${HEX_DIGIT_CHARS}]`],
  ["w", UNICODE_WORD_CLASS],
  ["W", UNICODE_NON_WORD_CLASS],
  ["d", "\\p{Nd}"],
  ["D", "\\P{Nd}"],
  ["s", "\\p{White_Space}"],
  // JS \s wrongly adds U+FEFF and misses \x85
  ["S", "\\P{White_Space}"],
  ["b", UNICODE_WORD_BOUNDARY],
  ["B", UNICODE_NON_WORD_BOUNDARY],
  ["a", "\\x07"],
  ["e", "\\x1B"]
]);
var CLASS_ESCAPE_REWRITES = /* @__PURE__ */ new Map([
  ["h", HEX_DIGIT_CHARS],
  ["w", UNICODE_WORD_CHARS_IN_CLASS],
  ["d", "\\p{Nd}"],
  ["D", "\\P{Nd}"],
  ["s", "\\p{White_Space}"],
  ["S", "\\P{White_Space}"],
  ["a", "\\x07"],
  ["e", "\\x1B"]
]);
var CLASS_COMPLEMENT_ALTERNATIVES = /* @__PURE__ */ new Map([
  ["W", `[^${UNICODE_WORD_CHARS_IN_CLASS}]`],
  ["H", `[^${HEX_DIGIT_CHARS}]`]
]);
var RAW_WHITESPACE_ESCAPES = /* @__PURE__ */ new Map([
  ["\n", "\\n"],
  ["\r", "\\r"],
  ["	", "\\t"],
  ["\f", "\\f"],
  ["\v", "\\v"]
]);
var POSIX_CLASS_FRAGMENTS = /* @__PURE__ */ new Map([
  ["alpha", "\\p{Alphabetic}"],
  ["alnum", "\\p{Alphabetic}\\p{Nd}"],
  ["digit", "\\p{Nd}"],
  ["lower", "\\p{Lowercase}"],
  ["upper", "\\p{Uppercase}"],
  ["space", "\\p{White_Space}"],
  ["blank", "\\t\\p{Zs}"],
  ["punct", "\\p{P}\\p{S}"],
  ["cntrl", "\\p{Cc}"],
  ["word", UNICODE_WORD_CHARS_IN_CLASS],
  ["xdigit", HEX_DIGIT_CHARS]
]);
var JS_SYNTAX_CHARS = "^$\\.*+?()[]{}|/";
var GROUP_PREFIX_RE = /^\(\?(?:<[=!]|<[A-Za-z_][A-Za-z0-9_]*>|[:=!>])/;
var BRACED_ESCAPE_RE = /^\\([pPxu])\{([^}]*)\}/;
var QUANTIFIER_BRACE_RE = /^\{(\d+(?:,\d*)?|,\d+)\}/;
var POSIX_BRACKET_RE = new RegExp("^\\[:(\\^?)(\\p{Alphabetic}+):\\]", "u");
var EMPTY_NEGATED_POSIX_BRACKET_RE = /^\[:\^:\]/;
var UNSUPPORTED_POSIX_BRACKET_RE = /^\[(?:\.[^\]]*\.\]|=[^\]]*=\])/;
var FIXED_WIDTH_ESCAPE_RE = /^(?:\\x[0-9A-Fa-f]{2}|\\u[0-9A-Fa-f]{4}|\\c[A-Za-z])/;
var is_ascii_letter = (char) => char >= "A" && char <= "Z" || char >= "a" && char <= "z";
var character_at = (text, index) => String.fromCodePoint(text.codePointAt(index));
var get_ascii_folded_hex_atom = (hex) => {
  if (!/^[0-9A-Fa-f]{1,8}$/.test(hex)) return null;
  const code_point = Number.parseInt(hex, 16);
  if (code_point > 127) return null;
  const letter = String.fromCharCode(code_point);
  return is_ascii_letter(letter) ? `[${letter.toLowerCase()}${letter.toUpperCase()}]` : null;
};
var normalize_bloom_split_char_class = (regex) => regex.replace(/\[\^\(\\s\|\[([^\]]+)\]\)\]/g, "[^()|\\s$1]");
var ANY_CODE_POINT = "[\\s\\S]";
var MAX_CHARACTER_CLASS_NESTING_DEPTH = 256;
var create_character_class_operand = () => ({
  fragment: "",
  alternatives: [],
  tail: null,
  contains_complex_set: false
});
var throw_character_class_range_error = (index) => {
  throw new SyntaxError(
    `Unsupported range with a set-valued character-class operand at index ${index}`
  );
};
var add_character_class_atom = (operand, atom, index, contains_complex_set = true) => {
  if (operand.tail === "range") throw_character_class_range_error(index);
  operand.alternatives.push(atom);
  operand.tail = "set";
  operand.contains_complex_set = operand.contains_complex_set || contains_complex_set;
};
var append_character_class_fragment = (operand, fragment, set_valued = false, index = -1) => {
  if (set_valued && operand.tail === "range") {
    throw_character_class_range_error(index);
  }
  if (operand.tail === "range") {
    operand.fragment += fragment;
    operand.tail = "complete_range";
    return;
  }
  operand.fragment += fragment;
  operand.tail = set_valued ? "set" : "scalar";
  operand.contains_complex_set = operand.contains_complex_set || set_valued;
};
var rewrite_character_class_escape = (regex, index, operand) => {
  const braced = BRACED_ESCAPE_RE.exec(regex.slice(index));
  if (braced) {
    const [text, kind2, body] = braced;
    if (kind2 === "P" && body === "Word") {
      add_character_class_atom(
        operand,
        `[^${UNICODE_WORD_CHARS_IN_CLASS}]`,
        index
      );
    } else {
      const replacement2 = kind2 === "x" ? `\\u{${body}}` : kind2 === "p" && body === "Word" ? UNICODE_WORD_CHARS_IN_CLASS : text;
      append_character_class_fragment(
        operand,
        replacement2,
        kind2 === "p" || kind2 === "P",
        index
      );
    }
    return index + text.length;
  }
  const fixed_width = FIXED_WIDTH_ESCAPE_RE.exec(regex.slice(index));
  if (fixed_width) {
    append_character_class_fragment(operand, fixed_width[0]);
    return index + fixed_width[0].length;
  }
  if (index + 1 >= regex.length) {
    throw new SyntaxError(
      `Unterminated escape in character class at index ${index}`
    );
  }
  const next = character_at(regex, index + 1);
  const next_end = index + 1 + next.length;
  const raw_whitespace = RAW_WHITESPACE_ESCAPES.get(next);
  if (raw_whitespace !== void 0) {
    append_character_class_fragment(operand, raw_whitespace);
    return next_end;
  }
  const complement = CLASS_COMPLEMENT_ALTERNATIVES.get(next);
  if (complement !== void 0) {
    add_character_class_atom(operand, complement, index);
    return next_end;
  }
  const rewrite = CLASS_ESCAPE_REWRITES.get(next);
  let replacement;
  let set_valued = false;
  if (rewrite !== void 0) {
    replacement = rewrite;
    set_valued = next !== "a" && next !== "e";
  } else if (/[A-Za-z0-9]/.test(next)) {
    replacement = `\\${next}`;
  } else if (JS_SYNTAX_CHARS.includes(next) || next === "-") {
    replacement = `\\${next}`;
  } else {
    replacement = next;
  }
  append_character_class_fragment(operand, replacement, set_valued, index);
  return next_end;
};
var compile_character_set_union = (pieces) => {
  if (pieces.length === 1) return pieces[0];
  return `(?:(?=(?:${pieces.join("|")}))${ANY_CODE_POINT})`;
};
var compile_character_class_operand = (operand) => {
  const pieces = operand.fragment.length === 0 ? operand.alternatives : [`[${operand.fragment}]`, ...operand.alternatives];
  return compile_character_set_union(pieces);
};
var get_ascii_fold_additions = (positive_atom) => {
  const membership = compile_unicode_regexp(`^(?:${positive_atom})$`, "u");
  let additions = "";
  for (let offset = 0; offset < 26; ++offset) {
    const upper = String.fromCharCode(65 + offset);
    const lower = String.fromCharCode(97 + offset);
    const has_upper = membership.test(upper);
    const has_lower = membership.test(lower);
    if (has_upper !== has_lower) additions += has_upper ? lower : upper;
  }
  return additions;
};
var parse_character_class = (regex, start, ascii_fold, apply_ascii_fold = true, nesting_depth = 1) => {
  if (nesting_depth > MAX_CHARACTER_CLASS_NESTING_DEPTH) {
    throw new SyntaxError(
      `Maximum character-class nesting depth of ${MAX_CHARACTER_CLASS_NESTING_DEPTH} exceeded at index ${start}`
    );
  }
  let i = start + 1;
  const negated = regex[i] === "^";
  if (negated) ++i;
  const first_content_index = i;
  const operands = [create_character_class_operand()];
  let operand = operands[0];
  let contains_nested_negated_complex_set = false;
  while (i < regex.length) {
    const char = character_at(regex, i);
    if (char === "\\") {
      i = rewrite_character_class_escape(regex, i, operand);
      continue;
    }
    if (char === "]") {
      if (i === first_content_index) {
        append_character_class_fragment(operand, "\\]");
        ++i;
        continue;
      }
      if (operand.tail === null) {
        if (operands.length > 1) {
          throw new SyntaxError(
            `Malformed character-class intersection with an empty operand at index ${i}`
          );
        }
        throw new SyntaxError(`Empty character class at index ${start}`);
      }
      const contains_complex_set = operands.some(
        (candidate) => candidate.contains_complex_set
      );
      if (negated && operands.length > 1 && contains_nested_negated_complex_set) {
        throw new SyntaxError(
          `Unsupported outer-negated character-class intersection with a nested negated class containing a Unicode property, POSIX class, or shorthand at index ${start}`
        );
      }
      const first_atom = compile_character_class_operand(operands[0]);
      let positive_atom = first_atom;
      if (operands.length > 1) {
        let lookaheads = "";
        for (let j = 1; j < operands.length; ++j) {
          lookaheads += `(?=${compile_character_class_operand(operands[j])})`;
        }
        positive_atom = `(?:${lookaheads}${first_atom})`;
      }
      const is_direct_class = operands.length === 1 && operand.alternatives.length === 0;
      let direct_fragment = operand.fragment;
      if (ascii_fold && apply_ascii_fold) {
        const additions = get_ascii_fold_additions(positive_atom);
        if (additions.length > 0) {
          if (is_direct_class) {
            direct_fragment += additions;
            positive_atom = `[${direct_fragment}]`;
          } else {
            positive_atom = compile_character_set_union([
              positive_atom,
              `[${additions}]`
            ]);
          }
        }
      }
      const atom = negated ? is_direct_class ? `[^${direct_fragment}]` : `(?:(?!${positive_atom})${ANY_CODE_POINT})` : positive_atom;
      return {
        atom,
        end: i + 1,
        negated,
        contains_complex_set,
        contains_nested_negated_complex_set
      };
    }
    if (regex.startsWith("&&", i)) {
      if (operand.tail === null) {
        throw new SyntaxError(
          `Malformed character-class intersection with an empty operand at index ${i}`
        );
      }
      operand = create_character_class_operand();
      operands.push(operand);
      i += 2;
      continue;
    }
    if (char === "[") {
      const suffix = regex.slice(i);
      if (EMPTY_NEGATED_POSIX_BRACKET_RE.test(suffix)) {
        throw new SyntaxError(
          `Malformed empty negated POSIX character class at index ${i}`
        );
      }
      const posix = POSIX_BRACKET_RE.exec(suffix);
      if (posix) {
        const [, posix_negated, name] = posix;
        const fragment = POSIX_CLASS_FRAGMENTS.get(name);
        if (fragment === void 0) {
          throw new SyntaxError(
            `Unsupported POSIX character class "${name}" at index ${i}`
          );
        }
        if (ascii_fold && posix_negated && (name === "lower" || name === "upper")) {
          throw new SyntaxError(
            `Unsupported negated POSIX ${name} class inside an inline case-insensitive group`
          );
        }
        if (posix_negated) {
          add_character_class_atom(operand, `[^${fragment}]`, i);
        } else {
          append_character_class_fragment(operand, fragment, true, i);
        }
        i += posix[0].length;
        continue;
      }
      if (UNSUPPORTED_POSIX_BRACKET_RE.test(suffix)) {
        throw new SyntaxError(
          `Unsupported POSIX collating or equivalence bracket expression at index ${i}`
        );
      }
      const nested = parse_character_class(
        regex,
        i,
        ascii_fold,
        false,
        nesting_depth + 1
      );
      add_character_class_atom(
        operand,
        nested.atom,
        i,
        nested.contains_complex_set
      );
      contains_nested_negated_complex_set ||= nested.contains_nested_negated_complex_set || nested.negated && nested.contains_complex_set;
      i = nested.end;
      continue;
    }
    if (char === "-") {
      const is_terminal_literal = regex[i + 1] === "]" || regex.startsWith("&&", i + 1);
      if (operand.tail === "set" && !is_terminal_literal) {
        throw_character_class_range_error(i);
      }
      if (operand.tail === null || operand.tail === "range" || operand.tail === "complete_range" || is_terminal_literal) {
        append_character_class_fragment(operand, "\\-");
      } else {
        operand.fragment += "-";
        operand.tail = "range";
      }
      ++i;
      continue;
    }
    append_character_class_fragment(
      operand,
      char === "^" && operand.fragment.length === 0 ? "\\^" : char
    );
    i += char.length;
  }
  throw new SyntaxError(
    `${operands.length > 1 ? "Unterminated character-class intersection" : "Unterminated character class"} at index ${start}`
  );
};
var rewrite_oniguruma_to_js = (regex) => {
  let out = "";
  let atom_start = -1;
  let last_was_quantifier = false;
  let ascii_fold = false;
  const group_states = [];
  const emit_atom = (text) => {
    atom_start = out.length;
    out += text;
    last_was_quantifier = false;
  };
  for (let i = 0; i < regex.length; ) {
    const char = character_at(regex, i);
    if (char === "\\") {
      const braced = BRACED_ESCAPE_RE.exec(regex.slice(i));
      if (braced) {
        const [text, kind2, body] = braced;
        let replacement2 = text;
        if (kind2 === "x") {
          const code_point_escape = `\\u{${body}}`;
          replacement2 = ascii_fold ? get_ascii_folded_hex_atom(body) ?? code_point_escape : code_point_escape;
        } else if (body === "Word") {
          replacement2 = kind2 === "p" ? UNICODE_WORD_CLASS : UNICODE_NON_WORD_CLASS;
        }
        emit_atom(replacement2);
        i += text.length;
        continue;
      }
      const fixed_width = FIXED_WIDTH_ESCAPE_RE.exec(regex.slice(i));
      if (fixed_width) {
        const text = fixed_width[0];
        const replacement2 = ascii_fold && text[1] !== "c" ? get_ascii_folded_hex_atom(text.slice(2)) ?? text : text;
        emit_atom(replacement2);
        i += text.length;
        continue;
      }
      if (i + 1 >= regex.length) {
        out += char;
        break;
      }
      const next = character_at(regex, i + 1);
      i += 1 + next.length;
      if (next === "G") {
        continue;
      }
      const raw_whitespace = RAW_WHITESPACE_ESCAPES.get(next);
      if (raw_whitespace !== void 0) {
        emit_atom(raw_whitespace);
        continue;
      }
      const rewrite = ESCAPE_REWRITES.get(next);
      let replacement;
      if (rewrite !== void 0) {
        replacement = rewrite;
      } else if (/[A-Za-z0-9]/.test(next)) {
        replacement = `\\${next}`;
      } else if (JS_SYNTAX_CHARS.includes(next)) {
        replacement = `\\${next}`;
      } else {
        replacement = next;
      }
      emit_atom(replacement);
      continue;
    }
    switch (char) {
      case "[": {
        const parsed = parse_character_class(regex, i, ascii_fold);
        emit_atom(parsed.atom);
        i = parsed.end;
        continue;
      }
      case "]":
        emit_atom("\\]");
        ++i;
        continue;
      case ".":
        emit_atom("[^\\n]");
        ++i;
        continue;
      case "^":
        emit_atom(LINE_START_ANCHOR);
        ++i;
        continue;
      case "$":
        emit_atom(LINE_END_ANCHOR);
        ++i;
        continue;
      case "(": {
        const inline_case_insensitive = regex.startsWith("(?i:", i);
        const source_prefix = inline_case_insensitive ? "(?i:" : GROUP_PREFIX_RE.exec(regex.slice(i))?.[0] ?? "(";
        const output_prefix = inline_case_insensitive ? "(?:" : source_prefix === "(?>" ? "(?:" : source_prefix;
        group_states.push([out.length, ascii_fold]);
        if (inline_case_insensitive) ascii_fold = true;
        out += output_prefix;
        last_was_quantifier = false;
        i += source_prefix.length;
        continue;
      }
      case ")":
        out += char;
        [atom_start, ascii_fold] = group_states.pop() ?? [-1, false];
        last_was_quantifier = false;
        ++i;
        continue;
      case "|":
        out += char;
        atom_start = -1;
        last_was_quantifier = false;
        ++i;
        continue;
      case "{": {
        const quant = QUANTIFIER_BRACE_RE.exec(regex.slice(i));
        if (!quant || atom_start < 0) {
          emit_atom("\\{");
          ++i;
          continue;
        }
        const body = quant[1].startsWith(",") ? `0${quant[1]}` : quant[1];
        i += quant[0].length;
        const following = regex[i];
        if (following === "+" || following === "*") {
          out = `${out.slice(0, atom_start)}(?:${out.slice(atom_start)}{${body}})${following}`;
          ++i;
        } else {
          out += `{${body}}`;
        }
        last_was_quantifier = true;
        continue;
      }
      case "}":
        emit_atom("\\}");
        ++i;
        continue;
      case "+":
        if (last_was_quantifier) {
          ++i;
          continue;
        }
        out += char;
        last_was_quantifier = true;
        ++i;
        continue;
      case "*":
      case "?":
        out += char;
        last_was_quantifier = true;
        ++i;
        continue;
      default:
        emit_atom(
          ascii_fold && is_ascii_letter(char) ? `[${char.toLowerCase()}${char.toUpperCase()}]` : char
        );
        i += char.length;
        continue;
    }
  }
  return out;
};
var escape_reg_exp = (string) => string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var fuse_unk = (arr, tokens_to_ids, unk_token_id) => {
  const fused = [];
  let i = 0;
  while (i < arr.length) {
    fused.push(arr[i]);
    const token_id = tokens_to_ids.get(arr[i]) ?? unk_token_id;
    if (token_id !== unk_token_id) {
      ++i;
      continue;
    }
    while (++i < arr.length && (tokens_to_ids.get(arr[i]) ?? unk_token_id) === unk_token_id) {
      if (tokens_to_ids.get(fused.at(-1)) !== unk_token_id) {
        fused[fused.length - 1] += arr[i];
      }
    }
  }
  return fused;
};
var is_chinese_char = (cp) => cp >= 19968 && cp <= 40959 || cp >= 13312 && cp <= 19903 || cp >= 131072 && cp <= 173791 || cp >= 173824 && cp <= 177983 || cp >= 177984 && cp <= 178207 || cp >= 178208 && cp <= 183983 || cp >= 63744 && cp <= 64255 || cp >= 194560 && cp <= 195103;
var is_integral_number = (x) => Number.isInteger(x) || typeof x === "bigint";
var len = (s) => {
  let length = 0;
  for (const c of s) ++length;
  return length;
};
var lowercase_and_remove_accents = (text) => remove_accents(text.toLowerCase());
var merge_arrays = (...arrs) => Array.prototype.concat.apply([], arrs);
var object_to_map = (obj) => new Map(Object.entries(obj));
var regex_split = (text, regex) => {
  const result = [];
  let prev = 0;
  for (const match of text.matchAll(regex)) {
    const full_match = match[0];
    if (prev < match.index) {
      result.push(text.slice(prev, match.index));
    }
    if (full_match.length > 0) {
      result.push(full_match);
    }
    prev = match.index + full_match.length;
  }
  if (prev < text.length) {
    result.push(text.slice(prev));
  }
  return result;
};
var remove_accents = (text) => text.replace(new RegExp("\\p{M}", "gu"), "");
var validate_object = (obj, name, required_keys = []) => {
  if (!obj || Array.isArray(obj) || typeof obj !== "object") {
    return `${name} must be a valid object`;
  }
  for (const key of required_keys) {
    if (!(key in obj)) {
      return `${name} must contain a "${key}" property`;
    }
  }
  return null;
};
var whitespace_split = (text) => text.match(/\S+/g) || [];
var Callable = class {
  /**
   * Creates a new instance of the Callable class.
   */
  constructor() {
    const closure = function(...args) {
      return closure._call(...args);
    };
    return Object.setPrototypeOf(closure, new.target.prototype);
  }
};
var Callable_default = Callable;
var Normalizer = class extends Callable_default {
  /**
   * @param config The configuration object for the normalizer.
   */
  constructor(config) {
    super();
    this.config = config;
  }
  /**
   * Alias for {@link Normalizer#normalize}.
   * @param text The text to normalize.
   * @returns The normalized text.
   */
  _call(text) {
    return this.normalize(text);
  }
};
var Normalizer_default = Normalizer;
var BertNormalizer = class extends Normalizer_default {
  /**
   * Adds whitespace around any CJK (Chinese, Japanese, or Korean) character in the input text.
   *
   * @param text The input text to tokenize.
   * @returns The tokenized text with whitespace added around CJK characters.
   */
  tokenize_chinese_chars(text) {
    const output = [];
    for (let i = 0; i < text.length; ++i) {
      const char = text[i];
      const cp = char.charCodeAt(0);
      if (is_chinese_char(cp)) {
        output.push(" ");
        output.push(char);
        output.push(" ");
      } else {
        output.push(char);
      }
    }
    return output.join("");
  }
  /**
   * Strips accents from the given text.
   * @param text The text to strip accents from.
   * @returns The text with accents removed.
   */
  strip_accents(text) {
    return text.normalize("NFD").replace(new RegExp("\\p{Mn}", "gu"), "");
  }
  /**
   * Checks whether `char` is a control character.
   * @param char The character to check.
   * @returns Whether `char` is a control character.
   */
  is_control(char) {
    switch (char) {
      case "	":
      case "\n":
      case "\r":
        return false;
      default:
        return new RegExp("^\\p{Cc}|\\p{Cf}|\\p{Co}|\\p{Cs}$", "u").test(char);
    }
  }
  /**
   * Performs invalid character removal and whitespace cleanup on text.
   * @param text The text to clean.
   * @returns The cleaned text.
   */
  clean_text(text) {
    const output = [];
    for (const char of text) {
      const cp = char.charCodeAt(0);
      if (cp === 0 || cp === 65533 || this.is_control(char)) {
        continue;
      }
      if (/^\s$/.test(char)) {
        output.push(" ");
      } else {
        output.push(char);
      }
    }
    return output.join("");
  }
  /**
   * Normalizes the given text based on the configuration.
   * @param text The text to normalize.
   * @returns The normalized text.
   */
  normalize(text) {
    if (this.config.clean_text) {
      text = this.clean_text(text);
    }
    if (this.config.handle_chinese_chars) {
      text = this.tokenize_chinese_chars(text);
    }
    if (this.config.lowercase) {
      text = text.toLowerCase();
      if (this.config.strip_accents !== false) {
        text = this.strip_accents(text);
      }
    } else if (this.config.strip_accents) {
      text = this.strip_accents(text);
    }
    return text;
  }
};
var BertNormalizer_default = BertNormalizer;
var Precompiled = class extends Normalizer_default {
  /**
   * Create a new instance of Precompiled normalizer.
   * @param config The configuration object.
   */
  constructor(config) {
    super(config);
    this.charsmap = config.precompiled_charsmap ?? null;
  }
  /**
   * Normalizes the given text by applying the precompiled charsmap.
   * @param text The text to normalize.
   * @returns The normalized text.
   */
  normalize(text) {
    text = text.replace(
      /[\u0001-\u0008\u000B\u000E-\u001F\u007F\u008F\u009F]/gm,
      ""
    );
    text = text.replace(
      /[\u0009\u000A\u000C\u000D\u00A0\u1680\u2000-\u200F\u2028\u2029\u202F\u205F\u2581\u3000\uFEFF\uFFFD]/gm,
      " "
    );
    if (text.includes("\uFF5E")) {
      const parts = text.split("\uFF5E");
      text = parts.map((part) => part.normalize("NFKC")).join("\uFF5E");
    } else {
      text = text.normalize("NFKC");
    }
    return text;
  }
};
var Precompiled_default = Precompiled;
var Sequence = class extends Normalizer_default {
  /**
   * Create a new instance of NormalizerSequence.
   * @param config The configuration object.
   */
  constructor(config) {
    super(config);
    this.normalizers = (config.normalizers ?? []).map(
      (x) => create_normalizer_default(x)
    );
  }
  /**
   * Apply a sequence of Normalizers to the input text.
   * @param text The text to normalize.
   * @returns The normalized text.
   */
  normalize(text) {
    return this.normalizers.reduce((t, normalizer) => {
      return normalizer ? normalizer.normalize(t) : t;
    }, text);
  }
};
var Sequence_default = Sequence;
var Replace = class extends Normalizer_default {
  /**
   * @param config The configuration object for the normalizer.
   */
  constructor(config) {
    super(config);
    this.pattern = create_pattern(this.config.pattern ?? {});
  }
  /**
   * Normalize the input text by replacing the pattern with the content.
   * @param text The input text to be normalized.
   * @returns The normalized text after replacing the pattern with the content.
   */
  normalize(text) {
    return this.pattern === null ? text : text.replaceAll(this.pattern, this.config.content ?? "");
  }
};
var Replace_default = Replace;
var UnicodeNormalizer = class extends Normalizer_default {
  constructor() {
    super(...arguments);
    this.form = "NFC";
  }
  /**
   * Normalize the input text by applying Unicode normalization.
   * @param text The input text to be normalized.
   * @returns The normalized text.
   */
  normalize(text) {
    text = text.normalize(this.form);
    return text;
  }
};
var UnicodeNormalizer_default = UnicodeNormalizer;
var NFC = class extends UnicodeNormalizer_default {
  constructor() {
    super(...arguments);
    this.form = "NFC";
  }
};
var NFC_default = NFC;
var NFD = class extends UnicodeNormalizer_default {
  constructor() {
    super(...arguments);
    this.form = "NFD";
  }
};
var NFD_default = NFD;
var NFKC = class extends UnicodeNormalizer_default {
  constructor() {
    super(...arguments);
    this.form = "NFKC";
  }
};
var NFKC_default = NFKC;
var NFKD = class extends UnicodeNormalizer_default {
  constructor() {
    super(...arguments);
    this.form = "NFKD";
  }
};
var NFKD_default = NFKD;
var Strip = class extends Normalizer_default {
  /**
   * Strip leading and/or trailing whitespace from the input text.
   * @param text The input text.
   * @returns The normalized text.
   */
  normalize(text) {
    if (this.config.strip_left && this.config.strip_right) {
      text = text.trim();
    } else {
      if (this.config.strip_left) {
        text = text.trimStart();
      }
      if (this.config.strip_right) {
        text = text.trimEnd();
      }
    }
    return text;
  }
};
var Strip_default = Strip;
var StripAccents = class extends Normalizer_default {
  /**
   * Remove all accents from the text.
   * @param text The input text.
   * @returns The normalized text without accents.
   */
  normalize(text) {
    return remove_accents(text);
  }
};
var StripAccents_default = StripAccents;
var Lowercase = class extends Normalizer_default {
  /**
   * Lowercases the input string.
   * @param {string} text The text to normalize.
   * @returns {string} The normalized text.
   */
  normalize(text) {
    return text.toLowerCase();
  }
};
var Lowercase_default = Lowercase;
var Prepend = class extends Normalizer_default {
  /**
   * Prepends the input string.
   * @param text The text to normalize.
   * @returns The normalized text.
   */
  normalize(text) {
    text = this.config.prepend + text;
    return text;
  }
};
var Prepend_default = Prepend;
function create_normalizer(config) {
  if (config === null) return null;
  switch (config.type) {
    case "BertNormalizer":
      return new BertNormalizer_default(config);
    case "Precompiled":
      return new Precompiled_default(config);
    case "Sequence":
      return new Sequence_default(config);
    case "Replace":
      return new Replace_default(config);
    case "NFC":
      return new NFC_default(config);
    case "NFD":
      return new NFD_default(config);
    case "NFKC":
      return new NFKC_default(config);
    case "NFKD":
      return new NFKD_default(config);
    case "Strip":
      return new Strip_default(config);
    case "StripAccents":
      return new StripAccents_default(config);
    case "Lowercase":
      return new Lowercase_default(config);
    case "Prepend":
      return new Prepend_default(config);
    default:
      throw new Error(`Unknown Normalizer type: ${config.type}`);
  }
}
var create_normalizer_default = create_normalizer;
var PreTokenizer = class extends Callable_default {
  /**
   * Tokenizes the given text into pre-tokens.
   * @param text The text or array of texts to pre-tokenize.
   * @param options Additional options for the pre-tokenization logic.
   * @returns An array of pre-tokens.
   */
  pre_tokenize(text, options) {
    return (Array.isArray(text) ? text.map((x) => this.pre_tokenize_text(x, options)) : this.pre_tokenize_text(text, options)).flat();
  }
  /**
   * Alias for {@link PreTokenizer#pre_tokenize}.
   * @param text The text or array of texts to pre-tokenize.
   * @param options Additional options for the pre-tokenization logic.
   * @returns An array of pre-tokens.
   */
  _call(text, options) {
    return this.pre_tokenize(text, options);
  }
};
var PreTokenizer_default = PreTokenizer;
var BYTES_TO_UNICODE = (() => {
  const bs = [
    ...Array.from(
      { length: "~".charCodeAt(0) - "!".charCodeAt(0) + 1 },
      (_, i) => i + "!".charCodeAt(0)
    ),
    ...Array.from(
      { length: "\xAC".charCodeAt(0) - "\xA1".charCodeAt(0) + 1 },
      (_, i) => i + "\xA1".charCodeAt(0)
    ),
    ...Array.from(
      { length: "\xFF".charCodeAt(0) - "\xAE".charCodeAt(0) + 1 },
      (_, i) => i + "\xAE".charCodeAt(0)
    )
  ];
  const cs = bs.slice();
  let n = 0;
  for (let b = 0; b < 256; ++b) {
    if (!bs.includes(b)) {
      bs.push(b);
      cs.push(256 + n);
      n += 1;
    }
  }
  const ccs = cs.map((n2) => String.fromCharCode(n2));
  return Object.fromEntries(bs.map((b, i) => [b, ccs[i]]));
})();
var reverse_dictionary = (data) => Object.fromEntries(Object.entries(data).map(([key, value]) => [value, key]));
var UNICODE_TO_BYTES = reverse_dictionary(BYTES_TO_UNICODE);
var PUNCTUATION_REGEX = "\\p{P}\\u0021-\\u002F\\u003A-\\u0040\\u005B-\\u0060\\u007B-\\u007E";
var ByteLevel = class extends PreTokenizer_default {
  /**
   * Creates a new instance of the `ByteLevelPreTokenizer` class.
   * @param config The configuration object.
   */
  constructor(config) {
    super();
    this.config = config;
    this.add_prefix_space = this.config.add_prefix_space ?? false;
    this.trim_offsets = this.config.trim_offsets ?? false;
    this.use_regex = this.config.use_regex ?? true;
    this.pattern = new RegExp("'s|'t|'re|'ve|'m|'ll|'d| ?\\p{L}+| ?\\p{N}+| ?[^\\s\\p{L}\\p{N}]+|\\s+(?!\\S)|\\s+", "gu");
    this.byte_encoder = BYTES_TO_UNICODE;
    this.text_encoder = new TextEncoder();
  }
  /**
   * Tokenizes a single piece of text using byte-level tokenization.
   * @param text The text to tokenize.
   * @param options Additional options for the pre-tokenization logic.
   * @returns An array of tokens.
   */
  pre_tokenize_text(text, options) {
    if (this.add_prefix_space && !text.startsWith(" ")) {
      text = " " + text;
    }
    const tokens = this.use_regex ? text.match(this.pattern) || [] : [text];
    return tokens.map(
      (token) => Array.from(
        this.text_encoder.encode(token),
        (byte) => this.byte_encoder[byte]
      ).join("")
    );
  }
};
var ByteLevel_default = ByteLevel;
var Whitespace = class extends PreTokenizer_default {
  /**
   * Pre-tokenizes the input text by splitting it on word boundaries.
   * @param text The text to be pre-tokenized.
   * @param options Additional options for the pre-tokenization logic.
   * @returns An array of tokens produced by splitting the input text on whitespace.
   */
  pre_tokenize_text(text, options) {
    return text.match(/\w+|[^\w\s]+/g) || [];
  }
};
var Whitespace_default = Whitespace;
var Metaspace = class extends PreTokenizer_default {
  /**
   * @param config The configuration object for the MetaspacePreTokenizer.
   */
  constructor(config) {
    super();
    this.replacement = config.replacement ?? "\u2581";
    this.str_rep = config.str_rep || this.replacement;
    this.prepend_scheme = config.prepend_scheme ?? "always";
  }
  /**
   * This method takes a string, replaces spaces with the replacement character,
   * adds a prefix space if requested, and returns a new list of tokens.
   * @param text The text to pre-tokenize.
   * @param options The options for the pre-tokenization.
   * @returns A new list of pre-tokenized tokens.
   */
  pre_tokenize_text(text, options) {
    const { section_index = void 0 } = options ?? {};
    let normalized = text.replaceAll(" ", this.str_rep);
    if (
      // We add a prefix space if:
      //  (1) The normalized token does not already start with the replacement character.
      !normalized.startsWith(this.replacement) && // and (2) either:
      //  (a) prepend_scheme is 'always'
      //  (b) prepend_scheme is 'first' and this is the first section
      (this.prepend_scheme === "always" || this.prepend_scheme === "first" && section_index === 0)
    ) {
      normalized = this.str_rep + normalized;
    }
    return [normalized];
  }
};
var Metaspace_default = Metaspace;
var Split = class extends PreTokenizer_default {
  /**
   * @param config The configuration options for the pre-tokenizer.
   */
  constructor(config) {
    super();
    this.config = config;
    this.pattern = create_pattern(
      this.config.pattern ?? {},
      this.config.invert ?? true
    );
  }
  /**
   * Tokenizes text by splitting it using the given pattern.
   * @param text The text to tokenize.
   * @returns An array of tokens.
   */
  pre_tokenize_text(text) {
    if (this.pattern === null) {
      return [];
    }
    if (this.config.invert) {
      return (text.match(this.pattern) || []).filter((x) => x);
    } else if (this.config.behavior?.toLowerCase() === "removed") {
      return text.split(this.pattern).filter((x) => x);
    } else {
      return regex_split(text, this.pattern);
    }
  }
};
var Split_default = Split;
var Punctuation = class extends PreTokenizer_default {
  /**
   * @param config The configuration options for the pre-tokenizer.
   */
  constructor(config) {
    super();
    this.config = config;
    this.pattern = new RegExp(
      `[^${PUNCTUATION_REGEX}]+|[${PUNCTUATION_REGEX}]+`,
      "gu"
    );
  }
  /**
   * Tokenizes text by splitting it using the given pattern.
   * @param text The text to tokenize.
   * @returns An array of tokens.
   */
  pre_tokenize_text(text) {
    return text.match(this.pattern) || [];
  }
};
var Punctuation_default = Punctuation;
var Digits = class extends PreTokenizer_default {
  /**
   * @param config The configuration options for the pre-tokenizer.
   */
  constructor(config) {
    super();
    this.config = config;
    const digit_pattern = `[^\\d]+|\\d${this.config.individual_digits ? "" : "+"}`;
    this.pattern = new RegExp(digit_pattern, "gu");
  }
  /**
   * Tokenizes text by splitting it using the given pattern.
   * @param text The text to tokenize.
   * @returns An array of tokens.
   */
  pre_tokenize_text(text) {
    return text.match(this.pattern) || [];
  }
};
var Digits_default = Digits;
var BertPreTokenizer = class extends PreTokenizer_default {
  /**
   * A PreTokenizer that splits text into wordpieces using a basic tokenization scheme
   * similar to that used in the original implementation of BERT.
   */
  constructor() {
    super();
    this.pattern = new RegExp(
      `[^\\s${PUNCTUATION_REGEX}]+|[${PUNCTUATION_REGEX}]`,
      "gu"
    );
  }
  /**
   * Tokenizes a single text using the BERT pre-tokenization scheme.
   *
   * @param text The text to tokenize.
   * @param options Additional options for the pre-tokenization logic.
   * @returns An array of tokens.
   */
  pre_tokenize_text(text, options) {
    return text.trim().match(this.pattern) || [];
  }
};
var BertPreTokenizer_default = BertPreTokenizer;
var Replace2 = class extends PreTokenizer_default {
  /**
   * @param config The configuration options for the pre-tokenizer.
   */
  constructor(config) {
    super();
    this.config = config;
    this.pattern = create_pattern(this.config.pattern ?? {});
    this.content = this.config.content ?? "";
  }
  /**
   * Pre-tokenizes the input text by replacing certain characters.
   * @param text The text to be pre-tokenized.
   * @returns An array of tokens produced by replacing certain characters.
   */
  pre_tokenize_text(text) {
    if (this.pattern === null) {
      return [text];
    }
    return [text.replaceAll(this.pattern, this.config.content ?? "")];
  }
};
var Replace_default2 = Replace2;
var Sequence2 = class extends PreTokenizer_default {
  /**
   * Creates an instance of PreTokenizerSequence.
   * @param config The configuration object for the pre-tokenizer sequence.
   */
  constructor(config) {
    super();
    this.tokenizers = (config.pretokenizers ?? []).map(
      (x) => create_pre_tokenizer_default(x)
    );
  }
  /**
   * Applies each pre-tokenizer in the sequence to the input text in turn.
   * @param text The text to pre-tokenize.
   * @param options Additional options for the pre-tokenization logic.
   * @returns The pre-tokenized text.
   */
  pre_tokenize_text(text, options) {
    return this.tokenizers.reduce(
      (pre_tokenized_text, tokenizer2) => {
        return tokenizer2 ? tokenizer2.pre_tokenize(pre_tokenized_text, options) : pre_tokenized_text;
      },
      [text]
    );
  }
};
var Sequence_default2 = Sequence2;
var WhitespaceSplit = class extends PreTokenizer_default {
  /**
   * Pre-tokenizes the input text by splitting it on whitespace characters.
   * @param text The text to be pre-tokenized.
   * @returns An array of tokens produced by splitting the input text on whitespace.
   */
  pre_tokenize_text(text) {
    return whitespace_split(text);
  }
};
var WhitespaceSplit_default = WhitespaceSplit;
var FixedLength = class extends PreTokenizer_default {
  /**
   * @param config The configuration options for the pre-tokenizer.
   */
  constructor(config) {
    super();
    this.config = config;
    this._length = config.length;
  }
  /**
   * Pre-tokenizes the input text by splitting it into fixed-length tokens.
   * @param text The text to be pre-tokenized.
   * @returns An array of tokens produced by splitting the input text into fixed-length tokens.
   */
  pre_tokenize_text(text) {
    const tokens = [];
    for (let i = 0; i < text.length; i += this._length) {
      tokens.push(text.slice(i, i + this._length));
    }
    return tokens;
  }
};
var FixedLength_default = FixedLength;
function create_pre_tokenizer(config) {
  if (config === null) return null;
  switch (config.type) {
    case "BertPreTokenizer":
      return new BertPreTokenizer_default();
    case "Sequence":
      return new Sequence_default2(config);
    case "Whitespace":
      return new Whitespace_default();
    case "WhitespaceSplit":
      return new WhitespaceSplit_default();
    case "Metaspace":
      return new Metaspace_default(config);
    case "ByteLevel":
      return new ByteLevel_default(config);
    case "Split":
      return new Split_default(config);
    case "Punctuation":
      return new Punctuation_default(config);
    case "Digits":
      return new Digits_default(config);
    case "Replace":
      return new Replace_default2(config);
    case "FixedLength":
      return new FixedLength_default(config);
    default:
      throw new Error(`Unknown PreTokenizer type: ${config.type}`);
  }
}
var create_pre_tokenizer_default = create_pre_tokenizer;
var TokenizerModel = class extends Callable_default {
  /**
   * Creates a new instance of TokenizerModel.
   * @param config The configuration object for the TokenizerModel.
   */
  constructor(config) {
    super();
    this.config = config;
    this.vocab = [];
    this.tokens_to_ids = /* @__PURE__ */ new Map();
    this.unk_token_id = void 0;
    this.unk_token = void 0;
    this.end_of_word_suffix = void 0;
    this.fuse_unk = this.config.fuse_unk ?? false;
  }
  /**
   * Internal function to call the TokenizerModel instance.
   * @param tokens The tokens to encode.
   * @returns The encoded tokens.
   */
  _call(tokens) {
    let result = this.encode(tokens);
    if (this.fuse_unk) {
      result = fuse_unk(result, this.tokens_to_ids, this.unk_token_id);
    }
    return result;
  }
};
var TokenizerModel_default = TokenizerModel;
var WordPieceTokenizer = class extends TokenizerModel_default {
  /**
   * @param config The configuration object.
   */
  constructor(config) {
    super(config);
    this.max_input_chars_per_word = 100;
    this.tokens_to_ids = object_to_map(config.vocab);
    this.unk_token_id = this.tokens_to_ids.get(config.unk_token);
    this.unk_token = config.unk_token;
    this.max_input_chars_per_word = config.max_input_chars_per_word ?? 100;
    this.vocab = new Array(this.tokens_to_ids.size);
    for (const [key, value] of this.tokens_to_ids) {
      this.vocab[value] = key;
    }
  }
  /**
   * Encodes an array of tokens using WordPiece encoding.
   * @param tokens The tokens to encode.
   * @returns An array of encoded tokens.
   */
  encode(tokens) {
    const output_tokens = [];
    for (const token of tokens) {
      const chars = [...token];
      if (chars.length > this.max_input_chars_per_word) {
        output_tokens.push(this.unk_token);
        continue;
      }
      let is_unknown = false;
      let start = 0;
      const sub_tokens = [];
      while (start < chars.length) {
        let end = chars.length;
        let current_substring = null;
        while (start < end) {
          let substr = chars.slice(start, end).join("");
          if (start > 0) {
            substr = this.config.continuing_subword_prefix + substr;
          }
          if (this.tokens_to_ids.has(substr)) {
            current_substring = substr;
            break;
          }
          --end;
        }
        if (current_substring === null) {
          is_unknown = true;
          break;
        }
        sub_tokens.push(current_substring);
        start = end;
      }
      if (is_unknown) {
        output_tokens.push(this.unk_token);
      } else {
        output_tokens.push(...sub_tokens);
      }
    }
    return output_tokens;
  }
};
var WordPiece_default = WordPieceTokenizer;
var CharTrieNode = class _CharTrieNode {
  /**
   * Create a new CharTrieNode.
   * @param is_leaf Whether the node is a leaf node or not.
   * @param children A map containing the node's children, where the key is a character and the value is a `CharTrieNode`.
   */
  constructor(is_leaf, children) {
    this.is_leaf = is_leaf;
    this.children = children;
  }
  /**
   * Returns a new `CharTrieNode` instance with default values.
   * @returns A new `CharTrieNode` instance with `is_leaf` set to `false` and an empty `children` map.
   */
  static default() {
    return new _CharTrieNode(false, /* @__PURE__ */ new Map());
  }
};
var CharTrie = class {
  constructor() {
    this.root = CharTrieNode.default();
  }
  /**
   * Adds one or more `texts` to the trie.
   * @param texts The strings to add to the trie.
   */
  extend(texts) {
    for (const text of texts) {
      this.push(text);
    }
  }
  /**
   * Adds text to the trie.
   * @param text The string to add to the trie.
   */
  push(text) {
    let node = this.root;
    for (const ch of text) {
      let child = node.children.get(ch);
      if (child === void 0) {
        child = CharTrieNode.default();
        node.children.set(ch, child);
      }
      node = child;
    }
    node.is_leaf = true;
  }
  /**
   * Searches the trie for stored strings that match `chars` starting at `start`.
   * @param chars The input characters to search.
   * @param start The index to start searching from.
   * @yields Each stored string that is a prefix of `chars` starting at `start`.
   */
  *common_prefix_search(chars, start = 0) {
    let node = this.root;
    if (node === void 0) return;
    let prefix = "";
    for (let i = start; i < chars.length; ++i) {
      const ch = chars[i];
      prefix += ch;
      node = node.children.get(ch);
      if (node === void 0) return;
      if (node.is_leaf) {
        yield prefix;
      }
    }
  }
};
var CharTrie_default = CharTrie;
var TokenLatticeNode = class _TokenLatticeNode {
  /**
   * Represents a node in a token lattice for a given sentence.
   * @param token_id The ID of the token associated with this node.
   * @param node_id The ID of this node.
   * @param pos The starting position of the token in the sentence.
   * @param length The length of the token.
   * @param score The score associated with the token.
   */
  constructor(token_id, node_id, pos, length, score) {
    this.token_id = token_id;
    this.node_id = node_id;
    this.pos = pos;
    this.length = length;
    this.score = score;
    this.prev = null;
    this.backtrace_score = 0;
  }
  /**
   * Returns a clone of this node.
   * @returns A clone of this node.
   */
  clone() {
    const n = new _TokenLatticeNode(
      this.token_id,
      this.node_id,
      this.pos,
      this.length,
      this.score
    );
    n.prev = this.prev;
    n.backtrace_score = this.backtrace_score;
    return n;
  }
};
var TokenLattice = class {
  /**
   * Creates a new TokenLattice instance.
   *
   * @param sentence The input sentence to be tokenized.
   * @param bos_token_id The beginning-of-sequence token ID.
   * @param eos_token_id The end-of-sequence token ID.
   */
  constructor(sentence, bos_token_id, eos_token_id) {
    this.chars = Array.from(sentence);
    this.len = this.chars.length;
    this.bos_token_id = bos_token_id;
    this.eos_token_id = eos_token_id;
    this.nodes = [];
    this.begin_nodes = Array.from(
      { length: this.len + 1 },
      () => []
    );
    this.end_nodes = Array.from({ length: this.len + 1 }, () => []);
    const bos = new TokenLatticeNode(this.bos_token_id ?? 0, 0, 0, 0, 0);
    const eos = new TokenLatticeNode(
      this.eos_token_id ?? 0,
      1,
      this.len,
      0,
      0
    );
    this.nodes.push(bos.clone());
    this.nodes.push(eos.clone());
    this.begin_nodes[this.len].push(eos);
    this.end_nodes[0].push(bos);
  }
  /**
   * Inserts a new token node into the token lattice.
   *
   * @param pos The starting position of the token.
   * @param length The length of the token.
   * @param score The score of the token.
   * @param token_id The token ID of the token.
   */
  insert(pos, length, score, token_id) {
    const node_id = this.nodes.length;
    const node = new TokenLatticeNode(token_id, node_id, pos, length, score);
    this.begin_nodes[pos].push(node);
    this.end_nodes[pos + length].push(node);
    this.nodes.push(node);
  }
  /**
   * Implements the Viterbi algorithm to compute the most likely sequence of tokens.
   *
   * @returns The most likely sequence of tokens.
   */
  viterbi() {
    const len2 = this.len;
    let pos = 0;
    while (pos <= len2) {
      if (this.begin_nodes[pos].length == 0) {
        return [];
      }
      for (let rnode of this.begin_nodes[pos]) {
        rnode.prev = null;
        let best_score = 0;
        let best_node = null;
        for (let lnode of this.end_nodes[pos]) {
          const score = lnode.backtrace_score + rnode.score;
          if (best_node === null || score > best_score) {
            best_node = lnode.clone();
            best_score = score;
          }
        }
        if (best_node !== null) {
          rnode.prev = best_node;
          rnode.backtrace_score = best_score;
        } else {
          return [];
        }
      }
      ++pos;
    }
    const results = [];
    const root = this.begin_nodes[len2][0];
    const prev = root.prev;
    if (prev === null) {
      return [];
    }
    let node = prev.clone();
    while (node.prev !== null) {
      results.push(node.clone());
      const n = node.clone();
      node = n.prev.clone();
    }
    results.reverse();
    return results;
  }
  /**
   * Get the text piece for a given node.
   * @param node The node to get the piece for.
   * @returns The array of nodes representing the most likely sequence of tokens.
   */
  piece(node) {
    return this.chars.slice(node.pos, node.pos + node.length).join("");
  }
  /**
   * @returns The most likely sequence of tokens.
   */
  tokens() {
    const nodes = this.viterbi();
    return nodes.map((x) => this.piece(x));
  }
  /**
   * @returns The most likely sequence of token ids.
   */
  token_ids() {
    const nodes = this.viterbi();
    return nodes.map((x) => x.token_id);
  }
};
var TokenLattice_default = TokenLattice;
function min(arr) {
  if (arr.length === 0) throw new Error("Array must not be empty");
  let min_value = arr[0];
  let index_of_min = 0;
  for (let i = 1; i < arr.length; ++i) {
    if (arr[i] < min_value) {
      min_value = arr[i];
      index_of_min = i;
    }
  }
  return [min_value, index_of_min];
}
var Unigram = class extends TokenizerModel_default {
  /**
   * Create a new Unigram tokenizer model.
   * @param config The configuration object for the Unigram model.
   * @param eos_token
   */
  constructor(config, eos_token) {
    super(config);
    const vocab_size = config.vocab.length;
    this.vocab = new Array(vocab_size);
    this.scores = new Array(vocab_size);
    for (let i = 0; i < vocab_size; ++i) {
      [this.vocab[i], this.scores[i]] = config.vocab[i];
    }
    this.unk_token_id = config.unk_id;
    this.unk_token = this.vocab[config.unk_id];
    this.tokens_to_ids = new Map(this.vocab.map((x, i) => [x, i]));
    this.bos_token = " ";
    this.bos_token_id = this.tokens_to_ids.get(this.bos_token);
    this.eos_token = eos_token;
    this.eos_token_id = this.tokens_to_ids.get(this.eos_token);
    this.unk_token = this.vocab[this.unk_token_id];
    this.min_score = min(this.scores)[0];
    this.unk_score = this.min_score - 10;
    this.scores[this.unk_token_id] = this.unk_score;
    this.trie = new CharTrie_default();
    this.trie.extend(this.vocab);
    this.fuse_unk = true;
  }
  /**
   * Populates lattice nodes.
   * @param lattice The token lattice to populate with nodes.
   */
  populate_nodes(lattice) {
    const chars = lattice.chars;
    const mblen = 1;
    let begin_pos = 0;
    while (begin_pos < chars.length) {
      let has_single_node = false;
      const prefixed_tokens = this.trie.common_prefix_search(chars, begin_pos);
      for (const token of prefixed_tokens) {
        const token_id = this.tokens_to_ids.get(token);
        const token_score = this.scores[token_id];
        const n = len(token);
        lattice.insert(begin_pos, n, token_score, token_id);
        if (!has_single_node && n === mblen) {
          has_single_node = true;
        }
      }
      if (!has_single_node) {
        lattice.insert(begin_pos, mblen, this.unk_score, this.unk_token_id);
      }
      begin_pos += mblen;
    }
  }
  /**
   * Encodes an array of tokens into an array of subtokens using the unigram model.
   *
   * @param normalized The normalized string.
   * @returns An array of subtokens obtained by encoding the input tokens using the unigram model.
   */
  tokenize(normalized) {
    const lattice = new TokenLattice_default(
      normalized,
      this.bos_token_id,
      this.eos_token_id
    );
    this.populate_nodes(lattice);
    return lattice.tokens();
  }
  /**
   * Encodes an array of tokens using Unigram encoding.
   * @param tokens The tokens to encode.
   * @returns An array of encoded tokens.
   */
  encode(tokens) {
    const to_return = [];
    for (const token of tokens) {
      const tokenized = this.tokenize(token);
      to_return.push(...tokenized);
    }
    return to_return;
  }
};
var Unigram_default = Unigram;
var PriorityQueue = class {
  /**
   * Create a new PriorityQueue.
   * @param comparator Comparator function to determine priority. Defaults to a MaxHeap.
   * @param max_size Maximum size of the queue. Defaults to Infinity.
   */
  constructor(comparator = (a, b) => a > b, max_size = Infinity) {
    this._heap = [];
    this._comparator = comparator;
    this._max_size = max_size;
  }
  /**
   * The size of the queue
   */
  get size() {
    return this._heap.length;
  }
  /**
   * Check if the queue is empty.
   * @returns `true` if the queue is empty, `false` otherwise.
   */
  is_empty() {
    return this.size === 0;
  }
  /**
   * Return the element with the highest priority in the queue.
   * @returns The highest priority element in the queue.
   */
  peek() {
    return this._heap[0];
  }
  /**
   * Add one or more elements to the queue.
   * @param values The values to push into the queue.
   * @returns The new size of the queue.
   */
  push(...values) {
    return this.extend(values);
  }
  /**
   * Add multiple elements to the queue.
   * @param values The values to push into the queue.
   * @returns The new size of the queue.
   */
  extend(values) {
    for (const value of values) {
      if (this.size < this._max_size) {
        this._heap.push(value);
        this._sift_up();
      } else {
        const smallest = this._smallest();
        if (this._comparator(value, this._heap[smallest])) {
          this._heap[smallest] = value;
          this._sift_up_from(smallest);
        }
      }
    }
    return this.size;
  }
  /**
   * Remove and return the element with the highest priority in the queue.
   * @returns The element with the highest priority in the queue.
   */
  pop() {
    const popped_value = this.peek();
    const bottom = this.size - 1;
    if (bottom > 0) {
      this._swap(0, bottom);
    }
    this._heap.pop();
    this._sift_down();
    return popped_value;
  }
  /**
   * Replace the element with the highest priority in the queue with a new value.
   * @param value The new value.
   * @returns The replaced value.
   */
  replace(value) {
    const replaced_value = this.peek();
    this._heap[0] = value;
    this._sift_down();
    return replaced_value;
  }
  /**
   * Compute the index for the parent of the node at index `i`.
   * @param i The index of the node to get the parent of.
   * @returns The index of the parent node.
   * @private
   */
  _parent(i) {
    return (i + 1 >>> 1) - 1;
  }
  /**
   * Compute the index for the left child of the node at index `i`.
   * @param i The index of the node to get the left child of.
   * @returns The index of the left child.
   * @private
   */
  _left(i) {
    return (i << 1) + 1;
  }
  /**
   * Compute the index for the right child of the node at index `i`.
   * @param i The index of the node to get the right child of.
   * @returns The index of the right child.
   * @private
   */
  _right(i) {
    return i + 1 << 1;
  }
  /**
   * Check if the element at index `i` is greater than the element at index `j`.
   * @param i The index of the first element to compare.
   * @param j The index of the second element to compare.
   * @returns `true` if the element at index `i` is greater than the element at index `j`, `false` otherwise.
   * @private
   */
  _greater(i, j) {
    return this._comparator(this._heap[i], this._heap[j]);
  }
  /**
   * Swap the elements at indices `i` and `j`.
   * @param i The index of the first element to swap.
   * @param j The index of the second element to swap.
   * @private
   */
  _swap(i, j) {
    const temp = this._heap[i];
    this._heap[i] = this._heap[j];
    this._heap[j] = temp;
  }
  /**
   * Maintain the heap property by updating positions in the heap,
   * starting at the last element and moving up the heap.
   * @private
   */
  _sift_up() {
    this._sift_up_from(this.size - 1);
  }
  /**
   * Helper function to sift up from a given node.
   * @param node The index of the node to start sifting up from.
   */
  _sift_up_from(node) {
    while (node > 0 && this._greater(node, this._parent(node))) {
      this._swap(node, this._parent(node));
      node = this._parent(node);
    }
  }
  /**
   * Maintain the heap property by updating positions in the heap,
   * starting at the first element and moving down the heap.
   * @private
   */
  _sift_down() {
    let node = 0;
    while (this._left(node) < this.size && this._greater(this._left(node), node) || this._right(node) < this.size && this._greater(this._right(node), node)) {
      const max_child = this._right(node) < this.size && this._greater(this._right(node), this._left(node)) ? this._right(node) : this._left(node);
      this._swap(node, max_child);
      node = max_child;
    }
  }
  /**
   * Get the index of the smallest element in the heap. Since we use an array-based heap,
   * the index can be computed without needing to traverse the heap.
   * @private
   */
  _smallest() {
    return 2 ** Math.floor(Math.log2(this.size)) - 1;
  }
};
var PriorityQueue_default = PriorityQueue;
var LRUCache = class {
  /**
   * Creates an LRUCache instance.
   * @param capacity The maximum number of items the cache can hold.
   */
  constructor(capacity) {
    this.capacity = capacity;
    this.cache = /* @__PURE__ */ new Map();
  }
  /**
   * Retrieves the value associated with the given key and marks the key as recently used.
   * @param key The key to retrieve.
   * @returns The value associated with the key, or undefined if the key does not exist.
   */
  get(key) {
    if (!this.cache.has(key)) return void 0;
    const value = this.cache.get(key);
    this.cache.delete(key);
    this.cache.set(key, value);
    return value;
  }
  /**
   * Inserts or updates the key-value pair in the cache.
   * If the key already exists, it is updated and marked as recently used.
   * If the cache exceeds its capacity, the least recently used item is evicted.
   * @param key The key to add or update.
   * @param value The value to associate with the key.
   */
  put(key, value) {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }
    this.cache.set(key, value);
    if (this.cache.size > this.capacity) {
      this.cache.delete(this.cache.keys().next().value);
    }
  }
  /**
   * Clears the cache.
   */
  clear() {
    this.cache.clear();
  }
};
var LRUCache_default = LRUCache;
var BPE = class extends TokenizerModel_default {
  /**
   * Create a BPE instance.
   * @param config The configuration object for BPE.
   */
  constructor(config) {
    super(config);
    this.tokens_to_ids = object_to_map(config.vocab);
    this.unk_token_id = this.tokens_to_ids.get(config.unk_token);
    this.unk_token = config.unk_token;
    this.vocab = new Array(this.tokens_to_ids.size);
    for (const [key, value] of this.tokens_to_ids) {
      this.vocab[value] = key;
    }
    const use_new_merge_format = Array.isArray(config.merges[0]);
    this.merges = use_new_merge_format ? config.merges : config.merges.map(
      (x) => x.split(" ", 2)
    );
    this.bpe_ranks = new Map(this.merges.map((x, i) => [JSON.stringify(x), i]));
    this.end_of_word_suffix = config.end_of_word_suffix;
    this.continuing_subword_suffix = config.continuing_subword_suffix ?? null;
    this.byte_fallback = this.config.byte_fallback ?? false;
    if (this.byte_fallback) {
      this.text_encoder = new TextEncoder();
    }
    this.ignore_merges = this.config.ignore_merges ?? false;
    this.max_length_to_cache = 256;
    this.cache_capacity = 1e4;
    this.cache = new LRUCache_default(this.cache_capacity);
  }
  /**
   * Clears the cache.
   */
  clear_cache() {
    this.cache.clear();
  }
  /**
   * Apply Byte-Pair-Encoding (BPE) to a given token. Efficient heap-based priority
   * queue implementation adapted from https://github.com/belladoreai/llama-tokenizer-js.
   * @param token The token to encode.
   * @returns The BPE encoded tokens.
   */
  bpe(token) {
    if (token.length === 0) {
      return [];
    }
    const cached = this.cache.get(token);
    if (cached !== void 0) {
      return cached;
    }
    const word = Array.from(token);
    if (this.end_of_word_suffix) {
      word[word.length - 1] += this.end_of_word_suffix;
    }
    let result = [];
    if (word.length > 1) {
      const queue2 = new PriorityQueue_default((a, b) => a.score < b.score);
      let starting_node = {
        token: word[0],
        bias: 0,
        prev: null,
        next: null
      };
      let previous_node = starting_node;
      for (let i = 1; i < word.length; ++i) {
        const current_node = {
          bias: i / word.length,
          // Add fractional component to break ties
          token: word[i],
          prev: previous_node,
          next: null
        };
        previous_node.next = current_node;
        this.add_node(queue2, previous_node);
        previous_node = current_node;
      }
      while (!queue2.is_empty()) {
        const node = queue2.pop();
        if (node.deleted || !node.next || node.next.deleted) continue;
        node.deleted = true;
        node.next.deleted = true;
        if (node.prev) {
          const new_previous_node = { ...node.prev };
          node.prev.deleted = true;
          node.prev = new_previous_node;
          if (new_previous_node.prev) {
            new_previous_node.prev.next = new_previous_node;
          } else {
            starting_node = new_previous_node;
          }
        }
        const merged = {
          token: node.token + node.next.token,
          bias: node.bias,
          prev: node.prev,
          next: node.next.next
        };
        if (merged.prev) {
          merged.prev.next = merged;
          this.add_node(queue2, merged.prev);
        } else {
          starting_node = merged;
        }
        if (merged.next) {
          merged.next.prev = merged;
          this.add_node(queue2, merged);
        }
      }
      for (let current_node = starting_node; current_node !== null; current_node = current_node.next) {
        result.push(current_node.token);
      }
    } else {
      result = word;
    }
    if (this.continuing_subword_suffix) {
      for (let i = 0; i < result.length - 1; ++i) {
        result[i] += this.continuing_subword_suffix;
      }
    }
    if (token.length < this.max_length_to_cache) {
      this.cache.put(token, result);
    }
    return result;
  }
  /**
   * Helper function to add a node to the priority queue.
   * @param queue
   * @param node
   */
  add_node(queue2, node) {
    const rank = this.bpe_ranks.get(
      JSON.stringify([node.token, node.next.token])
    );
    if (rank !== void 0) {
      node.score = rank + node.bias;
      queue2.push(node);
    }
  }
  /**
   * Encodes the input sequence of tokens using the BPE algorithm and returns the resulting subword tokens.
   * @param tokens The input sequence of tokens to encode.
   * @returns The resulting subword tokens after applying the BPE algorithm to the input sequence of tokens.
   */
  encode(tokens) {
    const output_tokens = [];
    for (const token of tokens) {
      if (this.ignore_merges && this.tokens_to_ids.has(token)) {
        output_tokens.push(token);
        continue;
      }
      const bpe_token_list = this.bpe(token);
      for (const t of bpe_token_list) {
        if (this.tokens_to_ids.has(t)) {
          output_tokens.push(t);
        } else if (this.byte_fallback) {
          const byte_tokens = Array.from(this.text_encoder.encode(t)).map(
            (x) => `<0x${x.toString(16).toUpperCase().padStart(2, "0")}>`
          );
          if (byte_tokens.every((x) => this.tokens_to_ids.has(x))) {
            output_tokens.push(...byte_tokens);
          } else if (this.unk_token != null) {
            output_tokens.push(this.unk_token);
          }
        } else if (this.unk_token != null) {
          output_tokens.push(this.unk_token);
        }
      }
    }
    return output_tokens;
  }
};
var BPE_default = BPE;
var Legacy = class extends TokenizerModel_default {
  /**
   * Create a Legacy tokenizer model instance.
   * @param config The configuration object for Legacy tokenizer model.
   * @param more_config Additional configuration object for the Legacy tokenizer model.
   */
  constructor(config, more_config) {
    super(config);
    const vocab = config.vocab;
    this.tokens_to_ids = object_to_map(
      more_config.target_lang ? vocab[more_config.target_lang] : vocab
    );
    this.bos_token = more_config.bos_token;
    this.bos_token_id = this.tokens_to_ids.get(this.bos_token);
    this.eos_token = more_config.eos_token;
    this.eos_token_id = this.tokens_to_ids.get(this.eos_token);
    this.pad_token = more_config.pad_token;
    this.pad_token_id = this.tokens_to_ids.get(this.pad_token);
    this.unk_token = more_config.unk_token;
    this.unk_token_id = this.tokens_to_ids.get(this.unk_token);
    this.vocab = new Array(this.tokens_to_ids.size);
    for (const [key, value] of this.tokens_to_ids) {
      this.vocab[value] = key;
    }
  }
  encode(tokens) {
    return tokens;
  }
};
var Legacy_default = Legacy;
function create_tokenizer_model(model_config, config) {
  switch (model_config.type) {
    case "WordPiece":
      return new WordPiece_default(model_config);
    case "Unigram":
      return new Unigram_default(model_config, config.eos_token);
    case "BPE":
      return new BPE_default(model_config);
    default:
      if (model_config.vocab) {
        if (Array.isArray(model_config.vocab)) {
          return new Unigram_default(model_config, config.eos_token);
        } else if (Object.hasOwn(model_config, "continuing_subword_prefix") && Object.hasOwn(model_config, "unk_token")) {
          if (Object.hasOwn(model_config, "merges")) {
            return new BPE_default(model_config);
          } else {
            return new WordPiece_default(model_config);
          }
        } else {
          return new Legacy_default(model_config, {
            target_lang: config.target_lang,
            bos_token: config.bos_token,
            eos_token: config.eos_token,
            pad_token: config.pad_token,
            unk_token: config.unk_token
          });
        }
      }
      throw new Error(
        `Unknown TokenizerModel type: ${model_config?.type}`
      );
  }
}
var create_tokenizer_model_default = create_tokenizer_model;
var PostProcessor = class extends Callable_default {
  /**
   * @param config The configuration for the post-processor.
   */
  constructor(config) {
    super();
    this.config = config;
  }
  /**
   * Alias for {@link PostProcessor#post_process}.
   * @param tokens The text or array of texts to post-process.
   * @param args Additional arguments required by the post-processing logic.
   * @returns The post-processed tokens.
   */
  _call(tokens, ...args) {
    return this.post_process(tokens, ...args);
  }
};
var PostProcessor_default = PostProcessor;
var TemplateProcessing = class extends PostProcessor_default {
  /**
   * Replaces special tokens in the template with actual tokens.
   * @param tokens The list of tokens for the first sequence.
   * @param tokens_pair The list of tokens for the second sequence (optional).
   * @param add_special_tokens Whether to add the special tokens to the beginning and end of the input.
   * @returns An object containing the list of tokens with the special tokens replaced with actual tokens.
   */
  post_process(tokens, tokens_pair = null, add_special_tokens = true) {
    const type = tokens_pair === null ? this.config.single : this.config.pair;
    let processed_tokens = [];
    let types = [];
    for (const item of type) {
      if ("SpecialToken" in item) {
        if (add_special_tokens) {
          processed_tokens.push(item.SpecialToken.id);
          types.push(item.SpecialToken.type_id);
        }
      } else if ("Sequence" in item) {
        if (item.Sequence.id === "A") {
          processed_tokens = merge_arrays(processed_tokens, tokens);
          types = merge_arrays(
            types,
            new Array(tokens.length).fill(item.Sequence.type_id)
          );
        } else if (item.Sequence.id === "B") {
          processed_tokens = merge_arrays(processed_tokens, tokens_pair);
          types = merge_arrays(
            types,
            new Array(tokens_pair.length).fill(item.Sequence.type_id)
          );
        }
      }
    }
    return { tokens: processed_tokens, token_type_ids: types };
  }
};
var TemplateProcessing_default = TemplateProcessing;
var ByteLevel2 = class extends PostProcessor_default {
  /**
   * Post process the given tokens.
   * @param tokens The list of tokens for the first sequence.
   * @param tokens_pair The list of tokens for the second sequence (optional).
   * @returns An object containing the post-processed tokens.
   */
  post_process(tokens, tokens_pair = null) {
    return { tokens, tokens_pair };
  }
};
var ByteLevel_default2 = ByteLevel2;
var BertProcessing = class extends PostProcessor_default {
  /**
   * @param config The configuration for the post-processor.
   * @param config.cls The special tokens to add to the beginning of the input.
   * @param config.sep The special tokens to add to the end of the input.
   */
  constructor(config) {
    super(config);
    this.sep = config.sep;
    this.cls = config.cls;
  }
  /**
   * Adds the special tokens to the beginning and end of the input.
   * @param tokens The input tokens.
   * @param tokens_pair An optional second set of input tokens.
   * @param add_special_tokens Whether to add the special tokens to the beginning and end of the input.
   * @returns The post-processed tokens with the special tokens added to the beginning and end.
   */
  post_process(tokens, tokens_pair = null, add_special_tokens = true) {
    if (add_special_tokens) {
      tokens = merge_arrays([this.cls[0]], tokens, [this.sep[0]]);
    }
    let token_type_ids = new Array(tokens.length).fill(0);
    if (tokens_pair) {
      const middle = [];
      const after = add_special_tokens ? [this.sep[0]] : [];
      tokens = merge_arrays(tokens, middle, tokens_pair, after);
      token_type_ids = merge_arrays(
        token_type_ids,
        new Array(tokens_pair.length + middle.length + after.length).fill(1)
      );
    }
    return { tokens, token_type_ids };
  }
};
var BertProcessing_default = BertProcessing;
var RobertaProcessing = class extends PostProcessor_default {
  /**
   * @param config The configuration for the post-processor.
   * @param config.cls The special tokens to add to the beginning of the input.
   * @param config.sep The special tokens to add to the end of the input.
   */
  constructor(config) {
    super(config);
    this.sep = config.sep;
    this.cls = config.cls;
  }
  /**
   * Adds the special tokens to the beginning and end of the input.
   * @param tokens The input tokens.
   * @param tokens_pair An optional second set of input tokens.
   * @param add_special_tokens Whether to add the special tokens to the beginning and end of the input.
   * @returns The post-processed tokens with the special tokens added to the beginning and end.
   */
  post_process(tokens, tokens_pair, add_special_tokens = true) {
    if (add_special_tokens) {
      tokens = merge_arrays([this.cls[0]], tokens, [this.sep[0]]);
    }
    let token_type_ids = new Array(tokens.length).fill(0);
    if (tokens_pair) {
      const middle = add_special_tokens ? [this.sep[0]] : [];
      const after = add_special_tokens ? [this.sep[0]] : [];
      tokens = merge_arrays(tokens, middle, tokens_pair, after);
      token_type_ids = merge_arrays(
        token_type_ids,
        new Array(tokens_pair.length + middle.length + after.length).fill(1)
      );
    }
    return { tokens, token_type_ids };
  }
};
var RobertaProcessing_default = RobertaProcessing;
var Sequence3 = class extends PostProcessor_default {
  /**
   * Creates a new instance of Sequence post-processor.
   * @param config The configuration object.
   */
  constructor(config) {
    super(config);
    this.processors = (config.processors ?? []).map((x) => create_post_processor_default(x));
  }
  /**
   * Post process the given tokens.
   * @param tokens The list of tokens for the first sequence.
   * @param tokens_pair The list of tokens for the second sequence (optional).
   * @param add_special_tokens Whether to add the special tokens to the beginning and end of the input.
   * @returns An object containing the post-processed tokens.
   */
  post_process(tokens, tokens_pair = null, add_special_tokens = true) {
    let processed_tokens = { tokens, tokens_pair };
    for (const processor of this.processors) {
      processed_tokens = processor.post_process(
        processed_tokens.tokens,
        processed_tokens.tokens_pair,
        add_special_tokens
      );
    }
    return processed_tokens;
  }
};
var Sequence_default3 = Sequence3;
function create_post_processor(config) {
  if (config === null) return null;
  switch (config.type) {
    case "TemplateProcessing":
      return new TemplateProcessing_default(config);
    case "ByteLevel":
      return new ByteLevel_default2(config);
    case "BertProcessing":
      return new BertProcessing_default(config);
    case "RobertaProcessing":
      return new RobertaProcessing_default(config);
    case "Sequence":
      return new Sequence_default3(config);
    default:
      throw new Error(`Unknown PostProcessor type: ${config.type}`);
  }
}
var create_post_processor_default = create_post_processor;
var Decoder = class extends Callable_default {
  /**
   * Creates an instance of `Decoder`.
   * @param config The configuration object.
   **/
  constructor(config) {
    super();
    this.config = config;
    this.added_tokens = [];
    this.end_of_word_suffix = null;
    this.trim_offsets = "trim_offsets" in config ? config.trim_offsets : false;
  }
  /**
   * Calls the `decode` method.
   *
   * @param tokens The list of tokens.
   * @returns The decoded string.
   */
  _call(tokens) {
    return this.decode(tokens);
  }
  /**
   * Decodes a list of tokens.
   * @param tokens The list of tokens.
   * @returns The decoded string.
   */
  decode(tokens) {
    return this.decode_chain(tokens).join("");
  }
};
var Decoder_default = Decoder;
var ByteLevel3 = class extends Decoder_default {
  /**
   * Create a `ByteLevelDecoder` object.
   */
  constructor(config) {
    super(config);
    this.byte_decoder = UNICODE_TO_BYTES;
    this.text_decoder = new TextDecoder("utf-8", {
      fatal: false,
      // eslint-disable-next-line @typescript-eslint/naming-convention
      ignoreBOM: true
    });
    this.end_of_word_suffix = null;
  }
  /**
   * Convert an array of tokens to string by decoding each byte.
   * @param tokens Array of tokens to be decoded.
   * @returns The decoded string.
   */
  convert_tokens_to_string(tokens) {
    const text = tokens.join("");
    const byte_array = new Uint8Array(
      [...text].map((c) => this.byte_decoder[c])
    );
    return this.text_decoder.decode(byte_array);
  }
  decode_chain(tokens) {
    const sub_texts = [];
    let current_sub_text = [];
    for (const token of tokens) {
      if (this.added_tokens.find((x) => x.content === token) !== void 0) {
        if (current_sub_text.length > 0) {
          sub_texts.push(this.convert_tokens_to_string(current_sub_text));
          current_sub_text = [];
        }
        sub_texts.push(token);
      } else {
        current_sub_text.push(token);
      }
    }
    if (current_sub_text.length > 0) {
      sub_texts.push(this.convert_tokens_to_string(current_sub_text));
    }
    return sub_texts;
  }
};
var ByteLevel_default3 = ByteLevel3;
var WordPiece = class extends Decoder_default {
  /**
   * Creates a new instance of WordPieceDecoder.
   * @param config The configuration object.
   */
  constructor(config) {
    super(config);
    this.cleanup = config.cleanup;
  }
  decode_chain(tokens) {
    return tokens.map((token, i) => {
      if (i !== 0) {
        const prefix = this.config.prefix;
        if (prefix && token.startsWith(prefix)) {
          token = token.replace(prefix, "");
        } else {
          token = " " + token;
        }
      }
      if (this.cleanup) {
        token = clean_up_tokenization(token);
      }
      return token;
    });
  }
};
var WordPiece_default2 = WordPiece;
var Metaspace2 = class extends Decoder_default {
  /**
   * Constructs a new MetaspaceDecoder object.
   * @param config The configuration object for the MetaspaceDecoder.
   */
  constructor(config) {
    super(config);
    this.replacement = config.replacement ?? "\u2581";
  }
  decode_chain(tokens) {
    const result = [];
    for (let i = 0; i < tokens.length; ++i) {
      let normalized = tokens[i].replaceAll(this.replacement, " ");
      if (i == 0 && normalized.startsWith(" ")) {
        normalized = normalized.substring(1);
      }
      result.push(normalized);
    }
    return result;
  }
};
var Metaspace_default2 = Metaspace2;
var BPE2 = class extends Decoder_default {
  constructor(config) {
    super(config);
    this.suffix = config.suffix ?? "";
  }
  decode_chain(tokens) {
    return tokens.map((token, i) => {
      return token.replaceAll(this.suffix, i === tokens.length - 1 ? "" : " ");
    });
  }
};
var BPE_default2 = BPE2;
var CTC = class extends Decoder_default {
  constructor(config) {
    super(config);
    this.pad_token = config.pad_token ?? "";
    this.word_delimiter_token = config.word_delimiter_token ?? "";
    this.cleanup = config.cleanup;
  }
  /**
   * Converts a connectionist-temporal-classification (CTC) output tokens into a single string.
   * @param tokens Array of tokens to be decoded.
   * @returns The decoded string.
   */
  convert_tokens_to_string(tokens) {
    if (tokens.length === 0) return "";
    const grouped_tokens = [tokens[0]];
    for (let i = 1; i < tokens.length; ++i) {
      if (tokens[i] !== grouped_tokens.at(-1)) {
        grouped_tokens.push(tokens[i]);
      }
    }
    const filtered_tokens = grouped_tokens.filter(
      (token) => token !== this.pad_token
    );
    let text = filtered_tokens.join("");
    if (this.cleanup) {
      text = clean_up_tokenization(text).replaceAll(this.word_delimiter_token, " ").trim();
    }
    return text;
  }
  decode_chain(tokens) {
    return [this.convert_tokens_to_string(tokens)];
  }
};
var CTC_default = CTC;
var Sequence4 = class extends Decoder_default {
  /**
   * Creates a new instance of DecoderSequence.
   * @param config The configuration object.
   */
  constructor(config) {
    super(config);
    this.decoders = (config.decoders ?? []).map((x) => create_decoder_default(x));
  }
  decode_chain(tokens) {
    return this.decoders.reduce((toks, decoder) => {
      return decoder.decode_chain(toks);
    }, tokens);
  }
};
var Sequence_default4 = Sequence4;
var Replace3 = class extends Decoder_default {
  /**
   * @param config The configuration object for the decoder.
   */
  constructor(config) {
    super(config);
    this.pattern = create_pattern(this.config.pattern);
  }
  decode_chain(tokens) {
    const content = this.config.content ?? "";
    const pattern = this.pattern;
    return pattern === null ? tokens : tokens.map((token) => token.replaceAll(pattern, content));
  }
};
var Replace_default3 = Replace3;
var Fuse = class extends Decoder_default {
  decode_chain(tokens) {
    return [tokens.join("")];
  }
};
var Fuse_default = Fuse;
var Strip2 = class extends Decoder_default {
  constructor(config) {
    super(config);
    this.content = config.content ?? "";
    this.start = config.start ?? 0;
    this.stop = config.stop ?? 0;
  }
  decode_chain(tokens) {
    return tokens.map((token) => {
      let start_cut = 0;
      for (let i = 0; i < this.start; ++i) {
        if (token[i] === this.content) {
          start_cut = i + 1;
          continue;
        } else {
          break;
        }
      }
      let stop_cut = token.length;
      for (let i = 0; i < this.stop; ++i) {
        const index = token.length - i - 1;
        if (token[index] === this.content) {
          stop_cut = index;
          continue;
        } else {
          break;
        }
      }
      return token.slice(start_cut, stop_cut);
    });
  }
};
var Strip_default2 = Strip2;
var ByteFallback = class extends Decoder_default {
  constructor(config) {
    super(config);
    this.text_decoder = new TextDecoder();
  }
  decode_chain(tokens) {
    const new_tokens = [];
    let previous_byte_tokens = [];
    for (const token of tokens) {
      let bytes = null;
      if (token.length === 6 && token.startsWith("<0x") && token.endsWith(">")) {
        const byte = parseInt(token.slice(3, 5), 16);
        if (!isNaN(byte)) {
          bytes = byte;
        }
      }
      if (bytes !== null) {
        previous_byte_tokens.push(bytes);
      } else {
        if (previous_byte_tokens.length > 0) {
          const string = this.text_decoder.decode(
            Uint8Array.from(previous_byte_tokens)
          );
          new_tokens.push(string);
          previous_byte_tokens = [];
        }
        new_tokens.push(token);
      }
    }
    if (previous_byte_tokens.length > 0) {
      const string = this.text_decoder.decode(
        Uint8Array.from(previous_byte_tokens)
      );
      new_tokens.push(string);
      previous_byte_tokens = [];
    }
    return new_tokens;
  }
};
var ByteFallback_default = ByteFallback;
function create_decoder(config) {
  if (config === null) return null;
  switch (config.type) {
    case "ByteLevel":
      return new ByteLevel_default3(config);
    case "WordPiece":
      return new WordPiece_default2(config);
    case "Metaspace":
      return new Metaspace_default2(config);
    case "BPEDecoder":
      return new BPE_default2(config);
    case "CTC":
      return new CTC_default(config);
    case "Sequence":
      return new Sequence_default4(config);
    case "Replace":
      return new Replace_default3(config);
    case "Fuse":
      return new Fuse_default(config);
    case "Strip":
      return new Strip_default2(config);
    case "ByteFallback":
      return new ByteFallback_default(config);
    default:
      throw new Error(`Unknown Decoder type: ${config.type}`);
  }
}
var create_decoder_default = create_decoder;
var Tokenizer = class {
  constructor(tokenizer2, config) {
    const tokenizer_error = validate_object(tokenizer2, "Tokenizer", [
      "model",
      "decoder",
      "post_processor",
      "pre_tokenizer",
      "normalizer"
    ]);
    if (tokenizer_error) {
      throw new Error(tokenizer_error);
    }
    const config_error = validate_object(config, "Config");
    if (config_error) {
      throw new Error(config_error);
    }
    this.tokenizer = tokenizer2;
    this.config = config;
    this.normalizer = create_normalizer_default(this.tokenizer.normalizer);
    this.pre_tokenizer = create_pre_tokenizer_default(this.tokenizer.pre_tokenizer);
    this.model = create_tokenizer_model_default(this.tokenizer.model, this.config);
    this.post_processor = create_post_processor_default(this.tokenizer.post_processor);
    this.decoder = create_decoder_default(this.tokenizer.decoder);
    this.special_tokens = [];
    this.all_special_ids = [];
    this.added_tokens = [];
    const unnormalized_contents = [];
    const normalized_contents = [];
    this.added_tokens_map = /* @__PURE__ */ new Map();
    for (const added_token of this.tokenizer.added_tokens) {
      const token = new AddedToken_default(added_token);
      this.added_tokens.push(token);
      this.model.tokens_to_ids.set(token.content, token.id);
      this.model.vocab[token.id] = token.content;
      if (token.special) {
        this.special_tokens.push(token.content);
        this.all_special_ids.push(token.id);
      }
      this.added_tokens_map.set(token.content, token);
      if (token.normalized && this.normalizer !== null) {
        const normalized_content = this.normalizer(token.content);
        normalized_contents.push(normalized_content);
        this.added_tokens_map.set(normalized_content, token);
      } else {
        unnormalized_contents.push(token.content);
      }
    }
    (this.config.additional_special_tokens ?? []).forEach((token) => {
      if (!this.special_tokens.includes(token)) this.special_tokens.push(token);
    });
    if (this.decoder) {
      this.decoder.added_tokens = this.added_tokens;
      this.decoder.end_of_word_suffix = this.model.end_of_word_suffix;
    }
    this.splitter_unnormalized = new DictionarySplitter_default(unnormalized_contents);
    this.splitter_normalized = new DictionarySplitter_default(normalized_contents);
    this.remove_space = this.config.remove_space;
    this.clean_up_tokenization_spaces = this.config.clean_up_tokenization_spaces ?? true;
    this.do_lowercase_and_remove_accent = this.config.do_lowercase_and_remove_accent ?? false;
  }
  // Implementation
  encode(text, {
    text_pair = null,
    add_special_tokens = true,
    return_token_type_ids = null
  } = {}) {
    const { tokens, token_type_ids } = this.tokenize_helper(text, {
      text_pair,
      add_special_tokens
    });
    const input_ids = tokens.map(
      (t) => this.added_tokens_map.get(t)?.id ?? this.model.tokens_to_ids.get(t) ?? this.model.unk_token_id
    );
    const result = {
      ids: input_ids,
      tokens,
      attention_mask: new Array(input_ids.length).fill(1)
    };
    if (return_token_type_ids && token_type_ids) {
      result.token_type_ids = token_type_ids;
    }
    return result;
  }
  decode(token_ids, options = {}) {
    if (!Array.isArray(token_ids) || token_ids.length === 0 || !is_integral_number(token_ids[0])) {
      throw Error("token_ids must be a non-empty array of integers.");
    }
    let tokens = token_ids.map(
      (i) => this.model.vocab[Number(i)] ?? this.model.unk_token
    );
    if (options.skip_special_tokens) {
      tokens = tokens.filter((x) => !this.special_tokens.includes(x));
    }
    let decoded = this.decoder ? this.decoder(tokens) : tokens.join(" ");
    if (this.decoder && this.decoder.end_of_word_suffix) {
      decoded = decoded.replaceAll(this.decoder.end_of_word_suffix, " ");
      if (options.skip_special_tokens) {
        decoded = decoded.trim();
      }
    }
    if (options.clean_up_tokenization_spaces ?? this.clean_up_tokenization_spaces) {
      decoded = clean_up_tokenization(decoded);
    }
    return decoded;
  }
  /**
   * Converts a string into a sequence of tokens.
   * @param text The sequence to be encoded.
   * @param options An optional object containing the following properties:
   * @returns The list of tokens.
   */
  tokenize(text, { text_pair = null, add_special_tokens = false } = {}) {
    return this.tokenize_helper(text, { text_pair, add_special_tokens }).tokens;
  }
  encode_text(text) {
    if (text === null) {
      return null;
    }
    const sections = this.splitter_unnormalized.split(text);
    sections.forEach((section, i) => {
      const added_token = this.added_tokens_map.get(section);
      if (added_token) {
        if (added_token.lstrip && i > 0) {
          sections[i - 1] = sections[i - 1].trimEnd();
        }
        if (added_token.rstrip && i < sections.length - 1) {
          sections[i + 1] = sections[i + 1].trimStart();
        }
      }
    });
    return sections.flatMap((processed_text, section_index) => {
      if (processed_text.length === 0) {
        return [];
      }
      if (this.added_tokens_map.has(processed_text)) {
        return [processed_text];
      }
      if (this.remove_space === true) {
        processed_text = processed_text.trim().split(/\s+/).join(" ");
      }
      if (this.do_lowercase_and_remove_accent) {
        processed_text = lowercase_and_remove_accents(processed_text);
      }
      if (this.normalizer !== null) {
        processed_text = this.normalizer(processed_text);
      }
      if (processed_text.length === 0) {
        return [];
      }
      const subsections = this.splitter_normalized.split(processed_text);
      subsections.forEach((subsection, j) => {
        const added_token = this.added_tokens_map.get(subsection);
        if (added_token) {
          if (added_token.lstrip && j > 0) {
            subsections[j - 1] = subsections[j - 1].trimEnd();
          }
          if (added_token.rstrip && j < subsections.length - 1) {
            subsections[j + 1] = subsections[j + 1].trimStart();
          }
        }
      });
      return subsections.flatMap((subsection) => {
        if (subsection.length === 0) {
          return [];
        }
        if (this.added_tokens_map.has(subsection)) {
          return [subsection];
        }
        const section_tokens = this.pre_tokenizer !== null ? this.pre_tokenizer(subsection, {
          section_index
        }) : [subsection];
        return this.model(section_tokens);
      });
    });
  }
  tokenize_helper(text, { text_pair = null, add_special_tokens = true }) {
    const tokens1 = this.encode_text(text);
    const tokens2 = this.encode_text(text_pair || null);
    return this.post_processor ? this.post_processor(tokens1, tokens2, add_special_tokens) : { tokens: merge_arrays(tokens1 ?? [], tokens2 ?? []) };
  }
  /**
   * Converts a token string to its corresponding token ID.
   * @param token The token string to convert.
   * @returns The token ID, or undefined if the token is not in the vocabulary.
   */
  token_to_id(token) {
    return this.model.tokens_to_ids.get(token);
  }
  /**
   * Converts a token ID to its corresponding token string.
   * @param id The token ID to convert.
   * @returns The token string, or undefined if the ID is not in the vocabulary.
   */
  id_to_token(id) {
    return this.model.vocab[id];
  }
  /**
   * Returns a mapping of token IDs to AddedToken objects for all added tokens.
   * @returns A Map where keys are token IDs and values are AddedToken objects.
   */
  get_added_tokens_decoder() {
    const decoder = /* @__PURE__ */ new Map();
    for (const token of this.added_tokens) {
      decoder.set(token.id, token);
    }
    return decoder;
  }
  /**
   * Get the underlying vocabulary
   * @param with_added_tokens Whether to include the added tokens
   * @returns The vocabulary
   */
  get_vocab(with_added_tokens = true) {
    const vocab = /* @__PURE__ */ new Map();
    for (let i = 0; i < this.model.vocab.length; ++i) {
      const token = this.model.vocab[i];
      if (with_added_tokens || !this.added_tokens_map.has(token)) {
        vocab.set(token, i);
      }
    }
    return vocab;
  }
};
var Tokenizer_default = Tokenizer;

// src/sentences.js
var MIN_SENTENCE_CHARS = 10;
var END = new Set("\u3002\uFF01\uFF1F!?\uFF1B;\u2026");
var CLOSE = new Set("\u201D\u2019\u300D\u300F\uFF09)\u300B");
function units(para) {
  const out = [];
  let s = 0, i = 0;
  const isEnd = (k) => END.has(para[k]) || para[k] === "." && (k + 1 >= para.length || /\s/.test(para[k + 1]));
  while (i < para.length) {
    if (!isEnd(i)) {
      i++;
      continue;
    }
    while (i < para.length && isEnd(i)) i++;
    while (i < para.length && CLOSE.has(para[i])) i++;
    out.push([s, i]);
    s = i;
  }
  if (s < para.length) out.push([s, para.length]);
  return out;
}
function splitSentences(text) {
  const out = [];
  let base = 0;
  for (const para of text.split("\n")) {
    const spans = [];
    for (const [us, ue] of units(para)) {
      if (!para.slice(us, ue).trim()) continue;
      const s = base + us, e = base + ue;
      const prev = spans[spans.length - 1];
      if (prev && (e - s < MIN_SENTENCE_CHARS || prev.e - prev.s < MIN_SENTENCE_CHARS)) prev.e = e;
      else spans.push({ s, e });
    }
    out.push(...spans);
    base += para.length + 1;
  }
  return out;
}
var BYTE = /^<0x([0-9A-Fa-f]{2})>$/;
function tokenStarts(text, pieces) {
  const starts = new Int32Array(pieces.length);
  const last = Math.max(0, text.length - 1);
  let cur = 0;
  const place = (str) => {
    let at = text.startsWith(str, cur) ? cur : text.indexOf(str, cur);
    if (at < 0 || at - cur > 64) return -1;
    return at;
  };
  for (let i = 0; i < pieces.length; i++) {
    if (BYTE.test(pieces[i])) {
      let j = i;
      const bytes = [];
      while (j < pieces.length && BYTE.test(pieces[j])) bytes.push(parseInt(pieces[j++].slice(3, 5), 16));
      const str = new TextDecoder().decode(new Uint8Array(bytes)).replace(/\uFFFD/g, "");
      const at2 = str ? place(str) : -1;
      for (let k = i; k < j; k++) starts[k] = Math.min(at2 < 0 ? cur : at2, last);
      if (at2 >= 0) cur = at2 + str.length;
      i = j - 1;
      continue;
    }
    const p = pieces[i].replace(/^\u2581+/, "");
    const at = p ? place(p) : -1;
    if (at < 0) {
      starts[i] = Math.min(cur, last);
      continue;
    }
    starts[i] = at;
    cur = at + p.length;
  }
  return starts;
}
function scoreSentences(text, pieces, probs, tokenThreshold) {
  return scoreSentencesAt(text, tokenStarts(text, pieces), probs, tokenThreshold);
}
function scoreSentencesAt(text, starts, probs, tokenThreshold) {
  const spans = splitSentences(text);
  if (!spans.length) return [];
  const acc = spans.map(() => ({ sum: 0, n: 0, hit: 0 }));
  let k = 0;
  for (let i = 0; i < probs.length; i++) {
    const c = starts[i];
    while (k < spans.length - 1 && c >= spans[k].e) k++;
    if (c < spans[k].s || c >= spans[k].e) continue;
    acc[k].sum += probs[i];
    acc[k].n++;
    if (probs[i] >= tokenThreshold) acc[k].hit++;
  }
  return spans.map((sp, j) => acc[j].n ? { s: sp.s, e: sp.e, mean: acc[j].sum / acc[j].n, frac: acc[j].hit / acc[j].n, n: acc[j].n } : { s: sp.s, e: sp.e, mean: null, frac: null, n: 0 });
}

// src/wordpiece.js
var isCjk = (c) => c >= 19968 && c <= 40959 || c >= 13312 && c <= 19903 || c >= 131072 && c <= 173791 || c >= 173824 && c <= 177983 || c >= 177984 && c <= 178207 || c >= 178464 && c <= 183983 || c >= 63744 && c <= 64255 || c >= 194560 && c <= 195103;
var WS = new RegExp("^\\p{White_Space}$", "u");
var CONTROL = /^[\p{Cc}\p{Cf}\p{Co}\p{Cs}]$/u;
var MARK = new RegExp("\\p{Mn}", "gu");
var PUNCT = /^[!-/:-@[-`{-~\p{P}]$/u;
var WordPiece2 = class {
  constructor(json) {
    const m = json.model, n = json.normalizer;
    if (m?.type !== "WordPiece" || n?.type !== "BertNormalizer" || json.pre_tokenizer?.type !== "BertPreTokenizer") throw new Error("\u4E0D\u652F\u6301\u7684\u5206\u8BCD\u5668\u7C7B\u578B");
    if (!n.clean_text || !n.handle_chinese_chars) throw new Error("\u4E0D\u652F\u6301\u7684\u5206\u8BCD\u5668\u89C4\u8303\u5316\u914D\u7F6E");
    this.vocab = new Map(Object.entries(m.vocab));
    this.unk = this.vocab.get(m.unk_token);
    this.cont = m.continuing_subword_prefix;
    this.maxChars = m.max_input_chars_per_word;
    this.maxPiece = 1;
    for (const k of this.vocab.keys()) {
      const n2 = [...k].length;
      if (n2 > this.maxPiece) this.maxPiece = n2;
    }
    this.lower = n.lowercase === true;
    this.strip = n.strip_accents ?? this.lower;
    this.added = new Map(json.added_tokens.map((t) => [t.content, t.id]));
    const esc = [...this.added.keys()].map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    this.addedRe = esc.length ? new RegExp(esc.join("|"), "g") : null;
    this.cls = this.vocab.get("[CLS]");
    this.sep = this.vocab.get("[SEP]");
    if ([this.unk, this.cls, this.sep].some((x) => x === void 0)) throw new Error("\u8BCD\u8868\u7F3A\u5C11\u7279\u6B8A token");
  }
  // Tokens of the text without [CLS]/[SEP]: parallel arrays of ids and original-text spans.
  encode(text) {
    const ids = [], starts = [], ends = [];
    let last = 0;
    if (this.addedRe) {
      for (const m of text.matchAll(this.addedRe)) {
        this.#plain(text, last, m.index, ids, starts, ends);
        ids.push(this.added.get(m[0]));
        starts.push(m.index);
        ends.push(m.index + m[0].length);
        last = m.index + m[0].length;
      }
    }
    this.#plain(text, last, text.length, ids, starts, ends);
    return { ids, starts, ends };
  }
  #plain(text, from, to, ids, starts, ends) {
    let chars = [], cs = [], ce = [];
    const flush = () => {
      if (chars.length) {
        this.#word(chars, cs, ce, ids, starts, ends);
        chars = [];
        cs = [];
        ce = [];
      }
    };
    for (let i = from; i < to; ) {
      const cp = text.codePointAt(i), len2 = cp > 65535 ? 2 : 1, ch = text.slice(i, i + len2), s = i, e = i + len2;
      i = e;
      if (cp === 9 || cp === 10 || cp === 13) {
        flush();
        continue;
      }
      if (cp === 0 || cp === 65533 || CONTROL.test(ch)) continue;
      if (WS.test(ch)) {
        flush();
        continue;
      }
      const cjk = isCjk(cp);
      if (cjk) flush();
      let norm = ch;
      if (this.strip) norm = norm.normalize("NFD").replace(MARK, "");
      if (this.lower) norm = norm.toLowerCase();
      for (const c of norm) {
        if (PUNCT.test(c)) {
          flush();
          this.#word([c], [s], [e], ids, starts, ends);
        } else {
          chars.push(c);
          cs.push(s);
          ce.push(e);
        }
      }
      if (cjk) flush();
    }
    flush();
  }
  #word(chars, cs, ce, ids, starts, ends) {
    const n = chars.length;
    const unk = () => {
      ids.push(this.unk);
      starts.push(cs[0]);
      ends.push(ce[n - 1]);
    };
    if (n > this.maxChars) return unk();
    const out = [];
    const w = chars.join(""), off = [0];
    for (const c of chars) off.push(off[off.length - 1] + c.length);
    let a = 0;
    while (a < n) {
      let b = Math.min(n, a + this.maxPiece), id;
      for (; b > a; b--) {
        const piece = w.slice(off[a], off[b]);
        id = this.vocab.get(a ? this.cont + piece : piece);
        if (id !== void 0) break;
      }
      if (b === a) return unk();
      out.push([id, cs[a], ce[b - 1]]);
      a = b;
    }
    for (const [id, s, e] of out) {
      ids.push(id);
      starts.push(s);
      ends.push(e);
    }
  }
};

// src/sha256.js
var K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
var Sha256 = class {
  constructor() {
    this.h = new Uint32Array([1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225]);
    this.buf = new Uint8Array(64);
    this.n = 0;
    this.len = 0;
    this.w = new Uint32Array(64);
  }
  #block(p, o) {
    const w = this.w, h = this.h;
    for (let i = 0; i < 16; i++, o += 4) w[i] = p[o] << 24 | p[o + 1] << 16 | p[o + 2] << 8 | p[o + 3];
    for (let i = 16; i < 64; i++) {
      const a2 = w[i - 15], b2 = w[i - 2];
      w[i] = w[i - 16] + ((a2 >>> 7 | a2 << 25) ^ (a2 >>> 18 | a2 << 14) ^ a2 >>> 3) + w[i - 7] + ((b2 >>> 17 | b2 << 15) ^ (b2 >>> 19 | b2 << 13) ^ b2 >>> 10) | 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
    for (let i = 0; i < 64; i++) {
      const t1 = k + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + K[i] + w[i] | 0;
      const t2 = ((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c ^ b & c) | 0;
      k = g;
      g = f;
      f = e;
      e = d + t1 | 0;
      d = c;
      c = b;
      b = a;
      a = t1 + t2 | 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += k;
  }
  update(p) {
    this.len += p.length;
    let o = 0;
    if (this.n) {
      const take = Math.min(64 - this.n, p.length);
      this.buf.set(p.subarray(0, take), this.n);
      this.n += take;
      o = take;
      if (this.n < 64) return this;
      this.#block(this.buf, 0);
      this.n = 0;
    }
    for (; o + 64 <= p.length; o += 64) this.#block(p, o);
    if (o < p.length) {
      this.buf.set(p.subarray(o), 0);
      this.n = p.length - o;
    }
    return this;
  }
  hex() {
    const bits = this.len * 8, pad = new Uint8Array((this.n + 9 + 63 & ~63) - this.n);
    pad[0] = 128;
    const dv = new DataView(pad.buffer);
    dv.setUint32(pad.length - 8, Math.floor(bits / 2 ** 32));
    dv.setUint32(pad.length - 4, bits >>> 0);
    const len2 = this.len;
    this.update(pad);
    this.len = len2;
    return [...this.h].map((x) => x.toString(16).padStart(8, "0")).join("");
  }
};

// src/assemble.js
function stepInput(step) {
  const [op, a, b, c] = step;
  if (op === "copy") return [a, b];
  if (op === "t") return [a, b * c * 2];
  if (op === "f32") return [a, b * 2];
  if (op === "lit") return null;
  throw new Error(`unknown step ${op}`);
}
function widenBits(h) {
  const sign = (h & 32768) << 16, exp = h >> 10 & 31, frac = h & 1023;
  if (exp === 0) {
    if (frac === 0) return sign;
    let e = -1, f = frac;
    do {
      e++;
      f <<= 1;
    } while (!(f & 1024));
    return (sign | 112 - e << 23 | (f & 1023) << 13) >>> 0;
  }
  if (exp === 31) return (sign | 2139095040 | frac << 13) >>> 0;
  return (sign | exp + 112 << 23 | frac << 13) >>> 0;
}
function runStep(step, input) {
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

// src/modelstore.js
var DIR = "model-laya3-v1";
var STATE = "state.json";
var PROBE_BYTES = 256 * 1024;
var PROBE_MS = 8e3;
var CONNECT_MS = 2e4;
var STALL_MS = 2e4;
var MAX_FAILS = 8;
var RUNTIME = { emb: "token_embeddings_fp16.bin", weights: "weights_fp16.bin", tok: "tokenizer.json", tokCfg: "tokenizer_config.json" };
var dir = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create: true });
async function readJson(d, name) {
  try {
    return JSON.parse(await (await (await d.getFileHandle(name)).getFile()).text());
  } catch {
    return null;
  }
}
async function writeJson(d, name, obj) {
  const h = await (await d.getFileHandle(name, { create: true })).createSyncAccessHandle();
  try {
    const b = new TextEncoder().encode(JSON.stringify(obj));
    h.truncate(0);
    h.write(b, { at: 0 });
    h.flush();
  } finally {
    h.close();
  }
}
async function remove(d, name) {
  try {
    await d.removeEntry(name);
  } catch {
  }
}
var local = (file) => file.path.split("/").pop();
var partName = (file) => `${local(file)}.${file.sha256.slice(0, 12)}.part`;
function storedHashes(st, manifest) {
  if (st?.files) return st.files;
  if (st?.prepared && st.prepared === manifest.weights?.sha256) return Object.fromEntries(manifest.files.map((f) => [local(f), f.sha256]));
  return {};
}
async function sizeOf(d, name) {
  try {
    return (await (await d.getFileHandle(name)).getFile()).size;
  } catch {
    return -1;
  }
}
async function missing(d, manifest) {
  const have = storedHashes(await readJson(d, STATE), manifest), out = [];
  for (const f of manifest.files) if (have[local(f)] !== f.sha256 || await sizeOf(d, local(f)) !== f.size) out.push(f);
  return out;
}
async function toFetch(d, manifest, need, st) {
  const made = manifest.assemble ? need.filter((f) => manifest.assemble.outputs[f.path]) : [];
  if (!made.length) return { fetch: need, made, source: null };
  const source = manifest.assemble.source;
  const have = st?.source === source.sha256 && await sizeOf(d, local(source)) === source.size;
  return { fetch: [...have ? [] : [source], ...need.filter((f) => !made.includes(f))], made, source };
}
async function fetchRange(url, from, to, signal) {
  const headers = from || to != null ? { Range: `bytes=${from}-${to ?? ""}` } : {};
  return fetch(url, { headers, signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", redirect: "follow" });
}
async function rankSources(sources, path, log) {
  const timed = await Promise.all(sources.map(async (s) => {
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), PROBE_MS), t0 = performance.now();
    try {
      const res = await fetchRange(s.base + path, 0, PROBE_BYTES - 1, ac.signal);
      if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      let n = 0;
      while (n < PROBE_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.length;
      }
      ac.abort();
      if (n < PROBE_BYTES) throw new Error("\u54CD\u5E94\u4E0D\u5B8C\u6574");
      return { s, ms: performance.now() - t0 };
    } catch (e) {
      return { s, ms: Infinity, err: e?.name === "AbortError" ? "\u8D85\u65F6" : String(e?.message ?? e) };
    } finally {
      clearTimeout(timer);
    }
  }));
  log(timed.map((t) => `${t.s.name}:${Number.isFinite(t.ms) ? `${Math.round(t.ms)} \u6BEB\u79D2` : `\u8FDE\u4E0D\u4E0A(${t.err})`}`).join(";"));
  return timed.sort((a, b) => a.ms - b.ms).map((t) => t.s);
}
function hashOf(h, size) {
  const sha = new Sha256(), buf = new Uint8Array(4 << 20);
  for (let o = 0; o < size; o += buf.length) {
    const n = h.read(buf, { at: o });
    if (n <= 0) break;
    sha.update(n === buf.length ? buf : buf.subarray(0, n));
  }
  return sha.hex();
}
async function download(d, file, order, onProgress, isCancelled) {
  const name = local(file), part = partName(file);
  const fh = await d.getFileHandle(part, { create: true });
  const h = await fh.createSyncAccessHandle();
  try {
    let off = h.getSize();
    if (off > file.size) {
      h.truncate(0);
      off = 0;
    }
    let fails = 0, si = 0, lastErr = "";
    while (off < file.size) {
      if (isCancelled()) throw Object.assign(new Error("\u5DF2\u53D6\u6D88\u4E0B\u8F7D"), { cancelled: true });
      if (fails >= MAX_FAILS) throw new Error(`\u4E0B\u8F7D ${file.path} \u5931\u8D25:${lastErr}`);
      const src = order[si % order.length];
      const ac = new AbortController();
      let timer = setTimeout(() => ac.abort(), CONNECT_MS);
      if (src.range === false && off > 0) {
        h.truncate(0);
        off = 0;
      }
      const before = off, t0 = performance.now();
      try {
        const res = await fetchRange(src.base + file.path, off, null, ac.signal);
        if (res.status === 200 && off > 0) {
          h.truncate(0);
          off = 0;
        } else if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
        const reader = res.body.getReader();
        for (; ; ) {
          clearTimeout(timer);
          timer = setTimeout(() => ac.abort(), STALL_MS);
          const { done, value } = await reader.read();
          if (done) break;
          if (off + value.length > file.size) throw new Error("\u6587\u4EF6\u6BD4\u9884\u671F\u7684\u957F");
          h.write(value, { at: off });
          off += value.length;
          onProgress({ file, done: off, source: src, speed: (off - before) / Math.max(0.2, (performance.now() - t0) / 1e3) });
          if (isCancelled()) {
            ac.abort();
            break;
          }
        }
        h.flush();
        if (off < file.size && !isCancelled()) throw new Error("\u8FDE\u63A5\u4E2D\u65AD");
      } catch (e) {
        if (isCancelled()) continue;
        lastErr = `${src.name}:${e?.name === "AbortError" ? "\u8D85\u65F6\u6CA1\u6709\u6570\u636E" : String(e?.message ?? e)}`;
        h.flush();
        fails = off > before ? 0 : fails + 1;
        si++;
        onProgress({ file, done: off, source: order[si % order.length], speed: 0, note: `${lastErr},\u6362\u7528 ${order[si % order.length].name} \u7EED\u4F20` });
      } finally {
        clearTimeout(timer);
      }
    }
    onProgress({ file, done: off, verifying: true });
    if (hashOf(h, file.size) !== file.sha256) {
      h.truncate(0);
      throw new Error(`${file.path} \u4E0B\u8F7D\u540E\u6821\u9A8C\u4E0D\u901A\u8FC7,\u5DF2\u4E22\u5F03`);
    }
  } finally {
    h.close();
  }
  await remove(d, name);
  await fh.move(name);
}
async function assemble(d, source, file, steps, onProgress) {
  const tmp = `${local(file)}.build`;
  const src = await (await d.getFileHandle(local(source))).createSyncAccessHandle();
  let out = null;
  try {
    const fh = await d.getFileHandle(tmp, { create: true });
    out = await fh.createSyncAccessHandle();
    out.truncate(0);
    const sha = new Sha256();
    let at = 0;
    const read = (offset, bytes) => {
      const buf = new Uint8Array(bytes);
      if (src.read(buf, { at: offset }) !== bytes) throw new Error(`\u8BFB\u53D6 ${source.path} \u5931\u8D25`);
      return buf;
    };
    const full = () => new Error("\u4FDD\u5B58\u6A21\u578B\u7684\u7A7A\u95F4\u4E0D\u591F\u4E86:\u8F6C\u6362\u65F6\u9700\u8981\u7EA6 1.3 GB \u7684\u53EF\u7528\u78C1\u76D8\u7A7A\u95F4\u3002\u817E\u51FA\u7A7A\u95F4\u540E\u518D\u70B9\u4E00\u6B21,\u5DF2\u4E0B\u8F7D\u7684\u90E8\u5206\u4E0D\u7528\u91CD\u4E0B\u3002");
    const write = (bytes) => {
      sha.update(bytes);
      let n;
      try {
        n = out.write(bytes, { at });
      } catch (e) {
        throw e?.name === "QuotaExceededError" ? full() : e;
      }
      if (n !== bytes.length) throw full();
      at += bytes.length;
    };
    for (const step of steps) {
      const input = stepInput(step);
      if (step[0] === "copy") for (let o = 0; o < input[1]; o += 4 << 20) {
        write(read(input[0] + o, Math.min(4 << 20, input[1] - o)));
        onProgress(at);
      }
      else write(runStep(step, input ? read(input[0], input[1]) : null));
      onProgress(at);
    }
    out.flush();
    if (at !== file.size || sha.hex() !== file.sha256) throw new Error(`${file.path} \u8F6C\u6362\u540E\u6821\u9A8C\u4E0D\u901A\u8FC7`);
    out.close();
    out = null;
    await remove(d, local(file));
    await fh.move(local(file));
  } catch (e) {
    out?.close();
    out = null;
    await remove(d, tmp);
    throw e;
  } finally {
    src.close();
    out?.close();
  }
}
async function tidy(d, manifest) {
  const keep = /* @__PURE__ */ new Set([STATE, ...[...manifest.files, ...manifest.assemble ? [manifest.assemble.source] : []].flatMap((f) => [local(f), partName(f)])]);
  for await (const name of d.keys()) if (!keep.has(name)) await remove(d, name);
}
async function readAll(d, name) {
  const h = await (await d.getFileHandle(name)).createSyncAccessHandle();
  try {
    const size = h.getSize(), out = new Uint8Array(size);
    for (let o = 0; o < size; ) {
      const n = h.read(out.subarray(o, Math.min(size, o + (64 << 20))), { at: o });
      if (!n) throw new Error(`\u8BFB\u53D6 ${name} \u5931\u8D25`);
      o += n;
    }
    return out;
  } finally {
    h.close();
  }
}
async function loadModel(manifest, { allowDownload, prefer, sources, status, isCancelled = () => false }) {
  const d = await dir();
  const need = await missing(d, manifest), before = await readJson(d, STATE);
  if (!need.length && !before?.files) await writeJson(d, STATE, { files: storedHashes(before, manifest), done: true, at: Date.now() });
  if (!need.length && manifest.assemble) {
    const source = manifest.assemble.source;
    if (await sizeOf(d, local(source)) >= 0) await remove(d, local(source));
    await remove(d, partName(source));
    if (before?.files && !before.done) await writeJson(d, STATE, { files: before.files, done: true, at: Date.now() });
  }
  if (need.length) {
    const src = manifest.assemble?.source;
    let known = before;
    if (src && before?.source !== src.sha256 && await sizeOf(d, local(src)) === src.size) {
      status({ stage: "verify", text: `\u6821\u9A8C ${src.path}\u2026` });
      const h = await (await d.getFileHandle(local(src))).createSyncAccessHandle();
      let ok;
      try {
        ok = hashOf(h, src.size) === src.sha256;
      } finally {
        h.close();
      }
      if (ok) {
        known = { ...before, source: src.sha256 };
        await writeJson(d, STATE, { ...known, files: storedHashes(before, manifest), done: void 0, had: !!(before?.done || before?.had || before?.prepared), at: Date.now() });
      } else await remove(d, local(src));
    }
    const plan = await toFetch(d, manifest, need, known);
    if (plan.fetch.length && !allowDownload) throw Object.assign(new Error("\u68C0\u6D4B\u6A21\u578B\u8FD8\u6CA1\u6709\u4E0B\u8F7D"), { code: "need-model" });
    await tidy(d, manifest);
    try {
      await navigator.storage.persist?.();
    } catch {
    }
    const all = sources ?? manifest.sources;
    if (plan.fetch.length && !all?.length) throw new Error("\u8FD9\u4E2A\u5B89\u88C5\u5305\u6CA1\u6709\u5199\u660E\u68C0\u6D4B\u6A21\u578B\u7684\u4E0B\u8F7D\u5730\u5740");
    let order = all ?? [];
    const chosen = order.find((s) => s.id === prefer);
    if (chosen) order = [chosen, ...all.filter((s) => s !== chosen)];
    else if (plan.fetch.length) {
      status({ stage: "probe", text: "\u6D4B\u8BD5\u4E0B\u8F7D\u6E90\u2026" });
      let note = "";
      order = await rankSources(all, plan.fetch[0].path, (t) => {
        note = t;
      });
      status({ stage: "probe", text: "\u5F00\u59CB\u4E0B\u8F7D\u2026", note: `\u4E0B\u8F7D\u6E90\u6D4B\u901F:${note}` });
    }
    const kept = storedHashes(before, manifest);
    const had = !!(before?.done || before?.had || before?.prepared);
    const files = Object.fromEntries(manifest.files.filter((f) => !need.includes(f)).map((f) => [local(f), kept[local(f)]]));
    const totalBytes = plan.fetch.reduce((a, f) => a + f.size, 0);
    const source = plan.source && { source: plan.source.sha256 };
    let base = 0, haveSource = plan.source && !plan.fetch.includes(plan.source);
    for (const file of plan.fetch) {
      await download(d, file, order, (p) => {
        const mb = (x) => (x / 1e6).toFixed(0);
        status({
          stage: "download",
          progress: (base + p.done) / totalBytes,
          text: p.verifying ? `\u6821\u9A8C ${file.path}\u2026` : `\u4E0B\u8F7D\u6A21\u578B ${mb(base + p.done)} / ${mb(totalBytes)} MB \xB7 ${p.source.name}` + (p.speed ? ` \xB7 ${(p.speed / 1e6).toFixed(1)} MB/s` : ""),
          note: p.note
        });
      }, isCancelled);
      if (file === plan.source) haveSource = true;
      else files[local(file)] = file.sha256;
      await writeJson(d, STATE, { files, had, ...haveSource ? source : {}, at: Date.now() });
      base += file.size;
    }
    for (const file of plan.made) await remove(d, local(file));
    for (const file of plan.made) {
      status({ stage: "convert", progress: 0, text: `\u8F6C\u6362\u6A21\u578B ${file.path}\u2026` });
      await assemble(d, plan.source, file, manifest.assemble.outputs[file.path], (done) => status({ stage: "convert", progress: done / file.size, text: `\u8F6C\u6362\u6A21\u578B ${file.path}\u2026` }));
      files[local(file)] = file.sha256;
      await writeJson(d, STATE, { files, had, ...source, at: Date.now() });
    }
    if (plan.source) await remove(d, local(plan.source));
    await writeJson(d, STATE, { files, done: true, at: Date.now() });
  }
  status({ stage: "embeddings", text: "\u8BFB\u53D6\u8BCD\u8868\u5411\u91CF\u2026" });
  const emb = await readAll(d, RUNTIME.emb);
  status({ stage: "model", text: "\u8BFB\u53D6\u6A21\u578B\u6743\u91CD\u2026" });
  const weights = await readAll(d, RUNTIME.weights);
  const text = async (name) => new TextDecoder().decode(await readAll(d, name));
  return { emb, weights, tokenizerJson: JSON.parse(await text(RUNTIME.tok)), tokenizerConfig: JSON.parse(await text(RUNTIME.tokCfg)) };
}
async function loadModelFrom(base, manifest, { status }) {
  const get = async (name, what) => {
    const file = manifest.files.find((f) => local(f) === name);
    status(what);
    const res = await fetch(new URL(name, base));
    if (!res.ok) throw Object.assign(new Error(`\u68C0\u6D4B\u6A21\u578B\u8FD8\u6CA1\u6709\u51C6\u5907\u597D(${name}:HTTP ${res.status})`), { code: "need-model" });
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (file && bytes.byteLength !== file.size) throw Object.assign(new Error(`\u6A21\u578B\u6587\u4EF6 ${name} \u5927\u5C0F\u4E0D\u5BF9`), { code: "need-model" });
    return bytes;
  };
  const emb = await get(RUNTIME.emb, { stage: "embeddings", text: "\u8BFB\u53D6\u8BCD\u8868\u5411\u91CF\u2026" });
  const weights = await get(RUNTIME.weights, { stage: "model", text: "\u8BFB\u53D6\u6A21\u578B\u6743\u91CD\u2026" });
  const text = async (name) => JSON.parse(new TextDecoder().decode(await get(name, { stage: "tokenizer", text: "\u52A0\u8F7D\u5206\u8BCD\u5668\u2026" })));
  return { emb, weights, tokenizerJson: await text(RUNTIME.tok), tokenizerConfig: await text(RUNTIME.tokCfg) };
}

// src/encode.js
function bodyStart(pieces, full, prefixLength) {
  if (!prefixLength) return 1;
  const norm = full.replaceAll(" ", "\u2581");
  let pos = 0;
  for (let i = 1; i < pieces.length - 1; i++) {
    if (pos >= prefixLength) return i;
    let piece = pieces[i];
    if (piece.startsWith("\u2581") && norm[pos] !== "\u2581") piece = piece.slice(1);
    if (!norm.startsWith(piece, pos)) throw new Error("\u5206\u8BCD\u7ED3\u679C\u7684\u524D\u7F00\u5E03\u5C40\u4E0E\u9884\u671F\u4E0D\u7B26,\u65E0\u6CD5\u6784\u9020\u6C60\u5316\u63A9\u7801");
    pos += piece.length;
  }
  return pieces.length - 1;
}
function encodeText(tokenizer2, { bosId: bosId2, eosId: eosId2 }, prefix, text, maxLength) {
  const full = prefix + text.replaceAll("<mask>", "< mask>");
  let ids, pieces;
  if (!full.includes("\u2581")) ({ ids, tokens: pieces } = tokenizer2.encode(full));
  else {
    ids = [bosId2];
    pieces = [""];
    for (const piece of full.match(/▁{2,}|[ ▁]?[^ ▁]+|[ ▁]/g) ?? []) {
      const e = tokenizer2.encode(piece, { add_special_tokens: false });
      ids.push(...e.ids);
      pieces.push(...e.tokens);
    }
    ids.push(eosId2);
    pieces.push("");
  }
  if (ids[0] !== bosId2 || ids[ids.length - 1] !== eosId2) throw new Error("\u5206\u8BCD\u7ED3\u679C\u7684\u524D\u7F00\u5E03\u5C40\u4E0E\u9884\u671F\u4E0D\u7B26,\u65E0\u6CD5\u6784\u9020\u6C60\u5316\u63A9\u7801");
  if (pieces.length < ids.length) throw new Error("\u5206\u8BCD\u5668\u6CA1\u6709\u8FD4\u56DE token \u6587\u672C");
  const head = bodyStart(pieces, full, prefix.length);
  let truncated = false;
  if (ids.length > maxLength) {
    ids = [...ids.slice(0, maxLength - 1), eosId2];
    truncated = true;
  }
  const bodyTokens = ids.length - head - 1;
  if (bodyTokens < 1) throw Object.assign(new Error("\u6587\u672C\u4E3A\u7A7A"), { emptyBody: true });
  return { ids, head, bodyTokens, truncated, pieces: pieces.slice(head, head + bodyTokens) };
}

// src/inference_queue.js
function chooseTurn(queue2, turn2) {
  const rank = (item) => Math.max(0, item.priority - Math.floor((turn2 - item.since) / 4));
  return queue2.reduce((best, item) => rank(item) < rank(best) ? item : best);
}

// src/language.js
var ENGLISH = typeof __ENGLISH__ !== "undefined" && __ENGLISH__ === true;
function hanShare(text) {
  const han = (text.match(new RegExp("\\p{Script=Han}", "gu")) ?? []).length;
  const words = (text.replace(new RegExp("\\p{Script=Han}", "gu"), " ").match(/[\p{L}\p{N}]+/gu) ?? []).length;
  return han / (han + words || 1);
}
var textTypeOf = (text) => new RegExp("\\p{Script=Latin}", "u").test(text) && hanShare(text) < 0.5 ? "en" : "zh";

// src/worker.js
var BASE = new URL("./", import.meta.url).href;
var MODELS = BASE + "models/";
var HIDDEN = 768;
var N_GEN = 11;
var tokenizer;
var cfg;
var mapping;
var embHalf;
var halfToFloat;
var session;
var backendInfo;
var bosId;
var eosId;
var selfCheck;
var kind;
var wordpiece;
var externalData = null;
var stopLoading = false;
var post = (m) => self.postMessage(m);
async function fetchBytes(name, onProgress) {
  const res = await fetch(MODELS + name);
  if (!res.ok) throw new Error(`\u65E0\u6CD5\u8BFB\u53D6\u6A21\u578B\u6587\u4EF6 ${name}(HTTP ${res.status})\u3002\u8BF7\u786E\u8BA4\u6269\u5C55\u76EE\u5F55\u4E0B models/ \u4E2D\u7684\u6587\u4EF6\u5B8C\u6574\u3002`);
  const encoding = res.headers.get("content-encoding");
  const total = !encoding || encoding === "identity" ? Number(res.headers.get("content-length")) : 0;
  if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const out = new Uint8Array(total);
  const reader = res.body.getReader();
  let off = 0;
  for (; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    if (off + value.length > total) throw new Error(`\u6A21\u578B\u6587\u4EF6 ${name} \u957F\u5EA6\u4E0E\u58F0\u660E\u4E0D\u7B26`);
    out.set(value, off);
    off += value.length;
    onProgress?.(off / total);
  }
  if (off !== total) throw new Error(`\u6A21\u578B\u6587\u4EF6 ${name} \u4E0D\u5B8C\u6574(${off}/${total} \u5B57\u8282)`);
  return out;
}
var fetchJson = async (name) => JSON.parse(new TextDecoder().decode(await fetchBytes(name)));
function buildHalfTable() {
  const t = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const s = h & 32768 ? -1 : 1, e = h >> 10 & 31, f = h & 1023;
    t[h] = e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? f ? NaN : s * Infinity : s * 2 ** (e - 15) * (1 + f / 1024);
  }
  return t;
}
function textTypeFor(text, asked) {
  if (!cfg.prefixes) return null;
  const type = textTypeOf(text) === "en" ? "en" : asked ?? "zh";
  return cfg.prefixes[type] != null ? type : "zh";
}
function encode(text, type) {
  const enc = (t) => ({ ...encodeText(tokenizer, { bosId, eosId }, t ? cfg.prefixes[t] : cfg.prefix, text, cfg.max_length), textType: t });
  if (type !== "en") return enc(type);
  try {
    return enc("en");
  } catch (e) {
    if (!e.emptyBody) throw e;
    return enc("zh");
  }
}
function softmax(a) {
  let m = -Infinity;
  for (const x of a) if (x > m) m = x;
  let s = 0;
  const out = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) {
    out[i] = Math.exp(a[i] - m);
    s += out[i];
  }
  for (let i = 0; i < a.length; i++) out[i] /= s;
  return out;
}
async function forwardSeq(sess, ids, head) {
  const n = ids.length;
  const emb = new Float32Array(n * HIDDEN);
  for (let i = 0; i < n; i++) {
    const src = ids[i] * HIDDEN, dst = i * HIDDEN;
    for (let j = 0; j < HIDDEN; j++) emb[dst + j] = halfToFloat[embHalf[src + j]];
  }
  const attn = new BigInt64Array(n).fill(1n);
  const pool = new BigInt64Array(n).fill(1n, head, n - 1);
  const feeds = {
    inputs_embeds: new ort.Tensor("float32", emb, [1, n, HIDDEN]),
    attention_mask: new ort.Tensor("int64", attn, [1, n]),
    pooling_mask: new ort.Tensor("int64", pool, [1, n])
  };
  let out;
  try {
    out = await sess.run(feeds);
    const binary = out.binary_logits.data, segments = out.segmentation_logits.data, props = out.proportion_logits.data;
    if (binary.length !== 2 || segments.length !== n || props.length !== 1) throw new Error("\u6A21\u578B\u8F93\u51FA\u7EF4\u5EA6\u4E0D\u7B26");
    const bin = Array.from(binary);
    const gen = mapping ? Array.from(out.generator_logits.data) : [];
    const seg = Float32Array.from(segments.subarray(head, n - 1));
    const prop = Number(props[0]);
    if (mapping && gen.length !== N_GEN || ![...bin, ...gen, prop].every(Number.isFinite) || !seg.every(Number.isFinite)) throw new Error("\u6A21\u578B\u8F93\u51FA\u5305\u542B\u975E\u6709\u9650\u503C");
    return { bin, gen, seg, prop };
  } catch (e) {
    e.backendFailure = true;
    throw e;
  } finally {
    for (const t of [...Object.values(feeds), ...Object.values(out ?? {})]) t.dispose?.();
  }
}
var sigmoid = (x) => 1 / (1 + Math.exp(-x));
function finishSeq(text, wantTokens, enc, { bin, gen, seg, prop }) {
  const textType = enc.textType;
  const pAi = softmax(bin)[1];
  const g = mapping ? softmax(gen) : null;
  const top = mapping ? mapping.map((c, i) => ({ key: c.generator_key, p: g[i] })).sort((a, b) => b.p - a.p).slice(0, 3) : null;
  const probs = seg.map(sigmoid);
  let hit = 0;
  for (const p of probs) if (p >= cfg.token_threshold) hit++;
  return {
    pAi,
    margin: bin[1] - bin[0],
    top,
    textType,
    tokens: enc.ids.length,
    bodyTokens: enc.bodyTokens,
    truncated: enc.truncated,
    proportion: sigmoid(prop),
    tokenFrac: hit / probs.length,
    sentences: scoreSentences(text, enc.pieces, probs, cfg.token_threshold),
    tokenProbs: wantTokens ? Array.from(probs) : void 0
  };
}
function windowsOf(n) {
  const cap = cfg.max_length - 2, out = [];
  for (let a = 0; a < n; a += cap) out.push([a, Math.min(n, a + cap)]);
  return out;
}
async function forwardIds(sess, body) {
  const n = body.length + 2;
  const ids = new BigInt64Array(n), attn = new BigInt64Array(n).fill(1n), pool = new BigInt64Array(n).fill(1n);
  ids[0] = BigInt(wordpiece.cls);
  ids[n - 1] = BigInt(wordpiece.sep);
  for (let i = 0; i < body.length; i++) ids[i + 1] = BigInt(body[i]);
  pool[0] = 0n;
  pool[n - 1] = 0n;
  const feeds = {
    input_ids: new ort.Tensor("int64", ids, [1, n]),
    attention_mask: new ort.Tensor("int64", attn, [1, n]),
    pooling_mask: new ort.Tensor("int64", pool, [1, n])
  };
  let out;
  try {
    out = await sess.run(feeds);
  } catch (e) {
    e.backendFailure = true;
    throw e;
  }
  const bin = Array.from(out.binary_logits.data, Number);
  const seg = Float32Array.from(out.segmentation_logits.data).slice(1, n - 1);
  const prop = Number(out.proportion_logits.data[0]);
  for (const t of [...Object.values(feeds), ...Object.values(out)]) t.dispose?.();
  if (bin.length !== 2 || seg.length !== body.length || ![...bin, prop].every(Number.isFinite) || !seg.every(Number.isFinite)) {
    const e = new Error("\u6A21\u578B\u8F93\u51FA\u5305\u542B\u975E\u6709\u9650\u503C");
    e.backendFailure = true;
    throw e;
  }
  return { bin, seg, prop };
}
async function scoreRbt3(text, wantTokens) {
  const enc = wordpiece.encode(text);
  const n = enc.ids.length;
  if (n < 1) return { pAi: 0, margin: 0, top: null, tokens: 0, bodyTokens: 0, truncated: false, proportion: 0, tokenFrac: 0, sentences: [], tokenProbs: wantTokens ? [] : void 0 };
  const probs = new Float32Array(n);
  let pAi = 0, prop = 0, hit = 0;
  for (const [a, b] of windowsOf(n)) {
    const r = await forwardIds(session, enc.ids.slice(a, b));
    for (let i = a; i < b; i++) {
      probs[i] = sigmoid(r.seg[i - a]);
      if (probs[i] >= cfg.token_threshold) hit++;
    }
    pAi += softmax(r.bin)[1] * (b - a);
    prop += sigmoid(r.prop) * (b - a);
  }
  pAi /= n;
  prop /= n;
  const clamp = Math.min(1 - 1e-12, Math.max(1e-12, pAi));
  return {
    pAi,
    margin: Math.log(clamp / (1 - clamp)),
    top: null,
    tokens: n,
    bodyTokens: n,
    truncated: false,
    proportion: prop,
    tokenFrac: hit / n,
    sentences: scoreSentencesAt(text, enc.starts, probs, cfg.token_threshold),
    tokenProbs: wantTokens ? Array.from(probs) : void 0
  };
}
async function createSession(bytes, ep) {
  const opts = { executionProviders: [ep], graphOptimizationLevel: "all" };
  if (externalData) opts.externalData = externalData;
  return ort.InferenceSession.create(bytes, opts);
}
async function passesSelfCheck(sess) {
  if (kind === "rbt3") {
    const ids = wordpiece.encode(selfCheck.text).ids;
    if (ids.length !== selfCheck.token_count || ids.length !== selfCheck.segmentation_logits.length) throw new Error("\u81EA\u68C0\u6587\u672C\u7684\u5206\u8BCD\u957F\u5EA6\u4E0E\u53C2\u8003\u4E0D\u7B26");
    const { bin: bin2, seg: seg2, prop: prop2 } = await forwardIds(sess, ids);
    const dBin2 = Math.max(...bin2.map((x, i) => Math.abs(x - selfCheck.binary_logits[i])));
    let dSeg2 = Math.abs(prop2 - selfCheck.proportion_logit);
    for (let i = 0; i < seg2.length; i++) dSeg2 = Math.max(dSeg2, Math.abs(seg2[i] - selfCheck.segmentation_logits[i]));
    return { ok: dBin2 <= selfCheck.tolerance && dSeg2 <= selfCheck.tolerance, dBin: dBin2, dGen: 0, dSeg: dSeg2 };
  }
  const enc = encode(selfCheck.text, cfg.prefixes ? selfCheck.text_type ?? "zh" : null);
  const prefixIds = selfCheck.prefix_token_ids ?? [];
  if (enc.ids.length !== selfCheck.token_count || enc.head !== 1 + prefixIds.length || prefixIds.some((x, i) => enc.ids[1 + i] !== x)) throw new Error("\u81EA\u68C0\u6587\u672C\u7684\u5206\u8BCD\u7ED3\u679C\u4E0E\u53C2\u8003\u4E0D\u7B26");
  const { bin, gen, seg, prop } = await forwardSeq(sess, enc.ids, enc.head);
  const dBin = Math.max(...bin.map((x, i) => Math.abs(x - selfCheck.binary_logits[i])));
  const dGen = mapping ? Math.max(...gen.map((x, i) => Math.abs(x - selfCheck.generator_logits[i]))) : 0;
  if (seg.length !== selfCheck.segmentation_logits.length) throw new Error("\u81EA\u68C0\u6587\u672C\u7684\u9010 token \u8F93\u51FA\u957F\u5EA6\u4E0E\u53C2\u8003\u4E0D\u7B26");
  let dSeg = Math.abs(prop - selfCheck.proportion_logit);
  for (let i = 0; i < seg.length; i++) dSeg = Math.max(dSeg, Math.abs(seg[i] - selfCheck.segmentation_logits[i]));
  const tol = selfCheck.tolerance;
  return { ok: dBin <= tol && dGen <= tol && dSeg <= tol, dBin, dGen, dSeg };
}
async function init({ forceBackend, noHalf, allowDownload, prefer, testSources, modelBase }) {
  const t0 = performance.now();
  ort.env.wasm.wasmPaths = BASE + "ort/";
  const cores = navigator.hardwareConcurrency || 4;
  const isolated = self.crossOriginIsolated === true;
  ort.env.wasm.numThreads = isolated ? Math.max(1, Math.min(8, cores - 1)) : 1;
  post({ type: "status", stage: "tokenizer", text: "\u52A0\u8F7D\u5206\u8BCD\u5668\u2026" });
  [cfg, selfCheck] = await Promise.all([fetchJson("inference_config.json"), fetchJson("self_check.json")]);
  kind = cfg.kind ?? "seq";
  let model = null;
  if (kind === "rbt3") {
    wordpiece = new WordPiece2(await fetchJson("tokenizer.json"));
  } else if (kind === "laya3") {
    const manifest = await fetchJson("model_manifest.json");
    manifest.sources = manifest.sources.map((src) => ({ ...src, base: new URL(src.base, BASE).href }));
    stopLoading = false;
    const status = (s) => post({ type: "status", ...s });
    const load = () => loadModel(manifest, { allowDownload, prefer, sources: testSources, status, isCancelled: () => stopLoading });
    const files = modelBase ? await loadModelFrom(modelBase, manifest, { status }) : navigator.locks ? await navigator.locks.request("zhihuman-model", load) : await load();
    tokenizer = new Tokenizer_default(files.tokenizerJson, files.tokenizerConfig);
    mapping = null;
    const pre = tokenizer.encode("").ids;
    if (pre.length !== 2) throw new Error("\u5206\u8BCD\u5668\u5BF9\u7A7A\u6587\u672C\u7684\u7F16\u7801\u4E0E\u9884\u671F\u4E0D\u7B26");
    bosId = pre[0];
    eosId = pre[1];
    if (files.emb.byteLength !== manifest.embeddings.bytes) throw new Error("\u8BCD\u8868\u5411\u91CF\u6587\u4EF6\u5927\u5C0F\u4E0D\u6B63\u786E");
    embHalf = new Uint16Array(files.emb.buffer, files.emb.byteOffset, files.emb.byteLength / 2);
    halfToFloat = buildHalfTable();
    externalData = [{ path: "weights_fp16.bin", data: files.weights }];
    model = await fetchBytes("encoder_graph.onnx");
  } else {
    const [tj, tc] = await Promise.all([fetchJson("tokenizer.json"), fetchJson("tokenizer_config.json")]);
    mapping = (await fetchJson("generator_mapping.json")).classes;
    tokenizer = new Tokenizer_default(tj, tc);
    const pre = tokenizer.encode(cfg.prefix).ids;
    bosId = pre[0];
    eosId = pre[pre.length - 1];
    const emb = await fetchBytes("token_embeddings_fp16.bin", (f) => post({ type: "status", stage: "embeddings", progress: f, text: "\u8BFB\u53D6\u8BCD\u8868\u5411\u91CF\u2026" }));
    if (emb.byteLength % (HIDDEN * 2) !== 0) throw new Error("\u8BCD\u8868\u5411\u91CF\u6587\u4EF6\u5927\u5C0F\u4E0D\u6B63\u786E");
    embHalf = new Uint16Array(emb.buffer, emb.byteOffset, emb.byteLength / 2);
    halfToFloat = buildHalfTable();
  }
  model ??= await fetchBytes("encoder_w16.onnx", (f) => post({ type: "status", stage: "model", progress: f, text: "\u8BFB\u53D6\u6A21\u578B\u6743\u91CD\u2026" }));
  let gpuNote = "";
  const tryOrder = [];
  if (forceBackend !== "wasm") {
    let adapter = null;
    try {
      adapter = navigator.gpu ? await navigator.gpu.requestAdapter() : null;
    } catch {
      adapter = null;
    }
    const software = !!adapter && (adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter) === true;
    if (adapter && (!software || forceBackend === "webgpu")) {
      if (cfg.graph_fp16 && !noHalf && adapter.features.has("shader-f16")) tryOrder.push({ ep: "webgpu", half: true });
      tryOrder.push({ ep: "webgpu", half: false });
    } else gpuNote = adapter ? "\u53EA\u6709\u8F6F\u4EF6\u6E32\u67D3\u7684 WebGPU,\u6539\u7528 CPU" : "\u6B64\u6D4F\u89C8\u5668\u6CA1\u6709\u53EF\u7528\u7684 WebGPU";
  }
  if (forceBackend !== "webgpu") tryOrder.push({ ep: "wasm", half: false });
  const failures = [];
  let modelHalf = null;
  for (const { ep, half } of tryOrder) {
    post({ type: "status", stage: "session", text: ep === "webgpu" ? "\u5728\u663E\u5361\u4E0A\u521D\u59CB\u5316\u6A21\u578B(WebGPU)\u2026" : "\u5728 CPU \u4E0A\u521D\u59CB\u5316\u6A21\u578B(WASM)\u2026" });
    let sess;
    try {
      if (half) modelHalf ??= await fetchBytes(cfg.graph_fp16);
      sess = await createSession(half ? modelHalf : model, ep);
      const chk = await passesSelfCheck(sess);
      if (!chk.ok) throw new Error(`\u81EA\u68C0\u672A\u901A\u8FC7(logit \u504F\u5DEE ${chk.dBin.toFixed(3)} / ${chk.dGen.toFixed(3)} / ${chk.dSeg.toFixed(3)})`);
      session = sess;
      backendInfo = { backend: ep, half, threads: ep === "wasm" ? ort.env.wasm.numThreads : null, isolated, selfCheck: chk, loadMs: Math.round(performance.now() - t0), note: failures.join(";") || gpuNote };
      externalData = null;
      post({
        type: "ready",
        info: backendInfo,
        aiThreshold: cfg.ai_threshold,
        tokenThreshold: cfg.token_threshold,
        strongThreshold: cfg.strong_threshold ?? 0.9,
        modelKind: kind,
        modelName: cfg.name ?? "laya-seqxgpt-zh-ai-detector",
        maxLength: cfg.max_length
      });
      return;
    } catch (e) {
      failures.push(`${ep}${half ? "(float16)" : ""} \u4E0D\u53EF\u7528:${e?.message ?? e}`);
      try {
        await sess?.release();
      } catch {
      }
    }
  }
  throw new Error(failures.join(";") || "\u6CA1\u6709\u53EF\u7528\u7684\u63A8\u7406\u540E\u7AEF");
}
var queue = [];
var pending = /* @__PURE__ */ new Map();
var busy = false;
var turn = 0;
function finish(item, type, fields) {
  const { job } = item.msg;
  pending.delete(job);
  post({ type, job, ...fields });
}
function fail(item, e) {
  finish(item, "error", {
    phase: item.msg.type,
    message: String(e?.message ?? e),
    fatal: e?.backendFailure === true,
    code: e?.code ?? (e?.cancelled ? "cancelled" : void 0)
  });
}
async function drain() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].cancelled) finish(queue.splice(i, 1)[0], "cancelled");
      }
      if (!queue.length) continue;
      const first = queue[0].msg.type === "init" ? queue[0] : chooseTurn(queue, turn++);
      const { msg } = first;
      if (msg.type === "init") {
        queue.shift();
        try {
          await init(msg);
        } catch (e) {
          fail(first, e);
        }
        continue;
      }
      const start = performance.now();
      try {
        if (!session) throw new Error("\u6A21\u578B\u5C1A\u672A\u52A0\u8F7D");
        if (!msg.chunks.length) {
          queue.splice(queue.indexOf(first), 1);
          finish(first, "done");
          continue;
        }
        const text = msg.chunks[first.index];
        const enc = kind === "rbt3" ? null : encode(text, textTypeFor(text, msg.textType));
        queue.splice(queue.indexOf(first), 1);
        if (first.index === 0 && msg.notifyStart) post({ type: "started", job: msg.job });
        const result = enc ? finishSeq(text, msg.wantTokens === true, enc, await forwardSeq(session, enc.ids, enc.head)) : await scoreRbt3(text, msg.wantTokens === true);
        const ms = Math.round(performance.now() - start);
        if (!first.cancelled) post({ type: "chunk", job: msg.job, index: first.index, result, ms });
        first.index++;
        if (first.cancelled) finish(first, "cancelled");
        else if (first.index === msg.chunks.length) finish(first, "done");
        else {
          first.since = turn;
          queue.push(first);
        }
      } catch (e) {
        const i = queue.indexOf(first);
        if (i >= 0) queue.splice(i, 1);
        fail(first, e);
      }
    }
  } finally {
    busy = false;
  }
}
self.onmessage = ({ data: msg }) => {
  if (msg.type === "cancel") {
    const item2 = pending.get(msg.job);
    if (item2) item2.cancelled = true;
    return;
  }
  if (msg.type === "stop-loading") {
    stopLoading = true;
    return;
  }
  if (msg.type !== "score" && msg.type !== "init") return;
  const item = { msg, index: 0, since: turn, priority: msg.priority ?? 0 };
  if (msg.type === "score") pending.set(msg.job, item);
  queue.push(item);
  void drain();
};
