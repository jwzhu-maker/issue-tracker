// Characters that render as nothing or change the direction of the text around them, so a name
// could pose as another or read differently from what it says: controls, line and paragraph
// separators, soft hyphen, combining grapheme joiner, Arabic letter mark, Hangul and Braille
// fillers, Mongolian vowel separator, zero-width space, directional marks, embeddings, overrides
// and isolates, word joiner and invisible operators, byte order mark and tag characters.
// Zero-width joiner and non-joiner are kept: Persian, Indic scripts and emoji need them.
const source = '[\\p{Cc}\\u{AD}\\u{34F}\\u{61C}\\u{115F}\\u{1160}\\u{17B4}\\u{17B5}\\u{180E}\\u{200B}\\u{200E}\\u{200F}'
  + '\\u{2028}-\\u{202E}\\u{2060}-\\u{2064}\\u{2066}-\\u{2069}\\u{2800}\\u{3164}\\u{FEFF}\\u{FFA0}\\u{E0000}-\\u{E007F}]';
export const hiddenCharacters = new RegExp(source, 'u');
export const hiddenCharactersGlobal = new RegExp(source, 'gu');
// Alphabets that never need a joiner. A joiner beside one of their letters only makes two names differ invisibly.
const joinerInAlphabet = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}][\u{200C}\u{200D}]|[\u{200C}\u{200D}][\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}]/u;
export const hasHiddenCharacters = text => hiddenCharacters.test(text) || joinerInAlphabet.test(text);
