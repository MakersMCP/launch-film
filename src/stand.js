"use strict";
// ─── the computer's own fonts ──────────────────────────────────────────────
// The families that stand in where a film's typefaces have no letters, or
// cannot be had: one list for each kind of type a page sets, as CSS writes
// it, made once for a film out of its words and of what this computer has,
// so every frame, every still and a later render draw a word in one font.
// motion.js puts the lists into each page (--sans, --mono, --serif).
//
// The computer's own first font leads them. A script it has no letters of is
// named by its families on Linux, macOS and Windows: left to Chrome's own
// fallback those words come in a regular face beside bold Latin ones, though
// the bold face is there. The lists are easycarouselkit's.

const { domainToUnicode } = require("node:url");
const { onlyLetters, onlyStruck, isWestern, judge } = require("./letters");
const { RAW, joins, isRtl } = require("./direction");

const CJK = {
  ja: ["Noto Sans CJK JP", "Noto Sans JP", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo"],
  ko: ["Noto Sans CJK KR", "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic"],
  "zh-Hans": ["Noto Sans CJK SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei"],
  "zh-Hant": ["Noto Sans CJK TC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei"],
};
const OF_SCRIPT = {
  Arabic: ["Noto Sans Arabic", "Noto Naskh Arabic", "Geeza Pro", "Segoe UI"],
  Hebrew: ["Noto Sans Hebrew", "Arial Hebrew", "Segoe UI"],
  Devanagari: ["Noto Sans Devanagari", "Kohinoor Devanagari", "Devanagari Sangam MN", "Nirmala UI"],
  Bengali: ["Noto Sans Bengali", "Kohinoor Bangla", "Bangla Sangam MN", "Nirmala UI"],
  Gurmukhi: ["Noto Sans Gurmukhi", "Gurmukhi Sangam MN", "Nirmala UI"],
  Gujarati: ["Noto Sans Gujarati", "Kohinoor Gujarati", "Gujarati Sangam MN", "Nirmala UI"],
  Oriya: ["Noto Sans Oriya", "Oriya Sangam MN", "Nirmala UI"],
  Tamil: ["Noto Sans Tamil", "Tamil Sangam MN", "Nirmala UI"],
  Telugu: ["Noto Sans Telugu", "Kohinoor Telugu", "Telugu Sangam MN", "Nirmala UI"],
  Kannada: ["Noto Sans Kannada", "Kannada Sangam MN", "Nirmala UI"],
  Malayalam: ["Noto Sans Malayalam", "Malayalam Sangam MN", "Nirmala UI"],
  Sinhala: ["Noto Sans Sinhala", "Sinhala Sangam MN", "Nirmala UI"],
  Armenian: ["Noto Sans Armenian", "Mshtakan", "Segoe UI"],
  Georgian: ["Noto Sans Georgian", "Helvetica Neue", "Segoe UI"],
  Ethiopic: ["Noto Sans Ethiopic", "Kefa", "Ebrima"],
  Thai: ["Noto Sans Thai", "Thonburi", "Leelawadee UI"],
  Lao: ["Noto Sans Lao", "Lao Sangam MN", "Leelawadee UI"],
  Khmer: ["Noto Sans Khmer", "Khmer Sangam MN", "Leelawadee UI"],
  Myanmar: ["Noto Sans Myanmar", "Myanmar Sangam MN", "Myanmar Text"],
};
const LETTER_OF = Object.fromEntries(Object.keys(OF_SCRIPT).map((script) => [script, new RegExp(`\\p{Script=${script}}`, "u")]));

// Each kind of type: what leads its list, what ends it, and the families with
// the accents of every Latin alphabet, Greek and Cyrillic, which come before
// all others where this computer's first font fails, the one that draws the
// film's letters best before the rest (letters.js).
const WHOLE = ["Noto Sans", "DejaVu Sans", "Liberation Sans", "Arial"];
const KINDS = {
  sans: { first: "system-ui,-apple-system", last: "'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif", whole: WHOLE },
  mono: { first: "monospace", last: "", whole: ["Noto Sans Mono", "DejaVu Sans Mono", "Liberation Mono", "Courier New", ...WHOLE] },
  serif: { first: "serif", last: "", whole: ["Noto Serif", "DejaVu Serif", "Liberation Serif", "Times New Roman", ...WHOLE] },
};

// Emoji that these two families have too, without their colors.
const PLAIN_EMOJI = /[\u25fd\u25fe\u2614\u2615\u2648-\u2653\u267f\u2693\u26a1\u26aa\u26ab\u{1f0cf}\u{1f311}-\u{1f318}\u{1f42d}\u{1f42e}\u{1f431}\u{1f435}\u{1f600}-\u{1f640}\u{1f643}]/u;
const WITH_PLAIN_EMOJI = ["DejaVu Sans", "DejaVu Sans Mono"];
// The families with the accents that come before all others, in two parts: those
// that can stand behind the one put first, and those with such emoji where the
// words hold one. These can only be the first itself, so that the emoji comes
// out of the computer's font for emoji wherever another draws the letters as
// well, but for a computer whose own first font is one of the two.
function wholeFor(kind, text) {
  const { whole } = KINDS[kind];
  const isPlain = (family) => WITH_PLAIN_EMOJI.includes(family) && PLAIN_EMOJI.test(text);
  return [whole.filter((family) => !isPlain(family)), whole.filter(isPlain)];
}

// ─── languages ─────────────────────────────────────────────────────────────
// Japanese, Chinese and Korean draw one sign in different ways, and a font
// for one of them has the signs of all: the language says which comes first.

const HAN = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HANGUL = /\p{Script=Hangul}/u;

// The signs of an old encoding of two bytes: the first byte runs from `row` to
// 0xf9, the second one from `column` to 0xfe. A Node.js without the tables of
// such encodings gives none.
function signsOf(encoding, row, column) {
  const bytes = [];
  for (let first = row; first <= 0xf9; first++) for (let second = column; second <= 0xfe; second++) bytes.push(first, second);
  try {
    return new Set(new TextDecoder(encoding).decode(Uint8Array.from(bytes)));
  } catch {
    return new Set();
  }
}

// Whether Chinese words are in Traditional signs or in Simplified ones: more of
// them are only in Big5, the encoding of Taiwan, than only in GB 2312, the first
// one of the mainland. They are counted, as a sign of the one stands in names of
// the other too, 昇 in 昇腾. After easybrandkit's lib/stand.js.
let encodings = null;
function chineseOf(text) {
  encodings ||= { big5: signsOf("big5", 0xa4, 0x40), gb2312: signsOf("gb18030", 0xb0, 0xa1) };
  const only = (one, other) => [...text].filter((sign) => HAN.test(sign) && one.has(sign) && !other.has(sign)).length;
  return only(encodings.big5, encodings.gb2312) > only(encodings.gb2312, encodings.big5) ? "zh-Hant" : "zh-Hans";
}

// The languages of the three that words are in, by their letters.
function cjkIn(text) {
  const found = [...(KANA.test(text) ? ["ja"] : []), ...(HANGUL.test(text) ? ["ko"] : [])];
  return found.length || !HAN.test(text) ? found : [chineseOf(text)];
}

// The one of the three a language tag names, or "". One of Chinese that names
// no script is told by the words.
function cjkOfTag(tag, text) {
  const [, language, more = ""] = /^(ja|ko|zh)(?:$|[-_])(.*)$/i.exec(String(tag || "")) || [];
  if (!language) return "";
  if (language.toLowerCase() !== "zh") return language.toLowerCase();
  return /hant|tw|hk|mo/i.test(more) ? "zh-Hant" : /hans|cn|sg/i.test(more) ? "zh-Hans" : chineseOf(text);
}

// All of them the words hold, the one to draw their shared signs in first: the
// language a film gives, else what the words of its clips are in, else what
// the brand's own are, which a still can show.
function cjkFor({ said, brand, langs }) {
  const held = [...new Set([...cjkIn(said), ...cjkIn(brand)])];
  const given = langs.map((lang) => cjkOfTag(lang, said)).find(Boolean);
  return held.length && given ? [...new Set([given, ...held])] : held;
}

// The languages whose capitals follow rules of their own in Chrome: a Turkish
// i becomes İ, and a Greek ά becomes Α.
const OWN_CAPITALS = /^(?:az|el|lt|tr)(?:$|[-_])/i;

// The language a page of `words` is written in for Chrome: its own, `lang`,
// but for words with signs of the three that have none, or Chinese that does
// not say which. A font with the signs of all three draws those of the page's
// language. A page whose labels would lose their capitals keeps its own.
function pageLang(lang, words, stand) {
  const own = lang || "en";
  const cjk = stand && stand.lang;
  if (!cjk || !cjkIn(words).length || OWN_CAPITALS.test(own)) return own;
  const named = cjkOfTag(own, words);
  return named && named.slice(0, 2) !== cjk.slice(0, 2) ? own : cjk;
}

// ─── the lists ─────────────────────────────────────────────────────────────
const quoted = (families) => families.map((family) => `"${family}"`);

// The face for a sign with a stroke that a font of this computer would draw in
// two pieces (letters.js), where a kind of type needs one.
const faceOf = (kind, sign) => `"launch-film ${sign.codePointAt(0).toString(16)} in ${kind}"`;

// `whole` is the family with every accent to put first, "" for none, and `signs`
// are those whose faces stand before it.
function familiesFor(kind, { text = "", cjk = [], whole = "", signs = [] } = {}) {
  const { first, last } = KINDS[kind];
  const scripts = Object.keys(OF_SCRIPT).filter((script) => LETTER_OF[script].test(text)).flatMap((script) => OF_SCRIPT[script]);
  const others = [...new Set([...scripts, ...cjk.flatMap((language) => CJK[language])])];
  const complete = whole ? [...new Set([whole, ...wholeFor(kind, text)[0]])] : [];
  return [...signs.map((sign) => faceOf(kind, sign)), ...quoted(complete), first, ...quoted(others), last].filter(Boolean).join(",");
}
const kindsOf = (valueOf) => Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, valueOf(kind)]));

// The lists of a page whose words nobody asked about: the computer's first
// font alone, from left to right.
const PLAIN = { ...kindsOf((kind) => familiesFor(kind)), faces: "", lang: "", rtl: false, missing: [], beside: [], apart: [], help: "" };

// ─── a film's words ────────────────────────────────────────────────────────
const strings = (value) => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : []);

// The words a scene shows, as scene.js parsed it.
const sceneWords = ({ kicker, title, text, value, stamp, source, pros, cons, code, items }) =>
  strings([kicker, title, text, value, stamp, source, pros, cons, code, items]);

// Handles, addresses and e-mails (RAW, direction.js) keep their case under a
// label's capitals.
const capitals = (text, lang) => text.split(/(\s+)/).map((word) => (RAW.test(word) ? word : word.toLocaleUpperCase(lang))).join("");

// The words of a scene by the kind of type types.js sets them in, as they are
// drawn. Labels are in capitals and in a type of their own: the kicker, the
// stamp, the source, and one field of the items in some scenes. A chat's names
// and the lines of code are in that type too and keep their case. On a page
// whose letters join (`joined`, direction.js) only code keeps that type.
const LABEL_OF_ITEMS = { timeline: "date", compare: "label", line: "label", notify: "time", pricing: "name", chat: "from" };
function wordsByKind({ type, lang, kicker, stamp, source, title, text, value, pros, cons, code, items = [] }, { joined = false } = {}) {
  const field = LABEL_OF_ITEMS[type];
  const ofItems = items.map((item) => item[field]);
  const others = items.map((item) => (typeof item === "string" ? item : { ...item, [field]: "" }));
  const inCapitals = strings([kicker, stamp, source, type === "chat" ? [] : ofItems]).map((label) => capitals(label, lang || "en"));
  const labels = [...inCapitals, ...strings(type === "chat" ? ofItems : [])];
  return {
    sans: [...strings([title, text, value, pros, cons, others]), ...(joined ? labels : [])],
    mono: [...(joined ? [] : labels), ...strings(code)],
  };
}

// The kind of type the site's address comes in, on the closing card and on a
// still (motion.js, closeStyles).
const addressKind = (look) => ({ aurora: "sans", journal: "serif" })[look] || "mono";

// Whether a label of a host stays coded, as a browser leaves it, because its
// name can be read as another site's: it has a sign that is no letter, digit
// or hyphen, such as one like a slash (the dot of Japanese names and the one
// in the Catalan l·l belong to words), or a letter of phonetic writing that no
// alphabet has; its letters are of scripts that do not stand together
// (TOGETHER); or it is wholly of Cyrillic letters that look like Latin ones,
// and the host does not end as one in Cyrillic can. As easybrandkit's
// readurl.js has it.
const WORD = /^(?:[\p{L}\p{M}\p{N}\u30fb-]|(?<=l)\u00b7(?=l))+$/u;
const PHONETIC = /(?![ɓɔɖɗəɛɣɩɲʋʒ])[\u0250-\u02ff\u1d00-\u1dbf]/;
// The letters one name may hold, as Chrome has it: those of one script of the
// ones in everyday use, or Chinese signs with kana or with Hangul, with the
// letters a to z or without. The digits, marks and signs that several scripts
// share stand with each of them.
const lettersOf = (scripts) => scripts.split(" ").map((script) => `\\p{Script_Extensions=${script}}`).join("");
const TOGETHER = [
  ..."Arabic Armenian Bengali Cyrillic Devanagari Ethiopic Georgian Greek Gujarati Gurmukhi Hebrew Kannada Khmer Lao Latin Malayalam Myanmar Oriya Sinhala Tamil Telugu Thaana Thai Tibetan".split(" ").map(lettersOf),
  `a-z${lettersOf("Han Hiragana Katakana")}`,
  `a-z${lettersOf("Han Hangul")}`,
].map((letters) => new RegExp(`^[${letters}${lettersOf("Common Inherited")}]+$`, "u"));
const LIKE_LATIN = /^[\u0430\u044b\u0441\u0501\u0435\u050d\u04bb\u0456\u044e\u0458\u04cf\u043e\u0440\u0517\u051b\u0455\u051d\u0445\u0443\u044a\u044c\u04bd\u043f\u0433\u0475\u0461\d-]+$/;
const CYRILLIC_ENDING = /\.(?:bg|by|kz|ru|su|ua|uz|[^.]*\p{Script=Cyrillic}[^.]*)$/u;
function staysCoded(name, host) {
  if (!WORD.test(name) || PHONETIC.test(name)) return true;
  if (!TOGETHER.some((scripts) => scripts.test(name))) return true;
  return LIKE_LATIN.test(name) && !CYRILLIC_ENDING.test(host);
}

// A host as a browser shows it, şekerleme.com for xn--ekerleme-mwb.com. For
// what is drawn alone: a host is compared with another in its coded form.
function shownHost(host) {
  const coded = String(host || "");
  const whole = domainToUnicode(coded);
  return coded.replace(/(?<![^.])xn--[^.]+/gi, (label) => {
    const name = domainToUnicode(label);
    return !name || staysCoded(name, whole) ? label : name;
  });
}

// All words of a film ({ film, brand, clips }, film.js loadFilm), and of its
// stills, whose first picture can say the brand's own: { said, rtl, brand,
// langs, onFilm, onStills }, `rtl` whether the film runs from right to left
// (direction.js), by its scenes but for code, which is in no language, and the
// last two by the kind of type the words come in.
function filmWords({ film, brand, clips }) {
  const scenes = clips.filter((clip) => clip.parsed).map((clip) => clip.parsed);
  const sites = clips.map((clip) => clip.site).filter((site) => typeof site === "string");
  const rtl = isRtl(film.lang, scenes.flatMap((scene) => sceneWords({ ...scene, code: [] })).join("\n"));
  const byKind = scenes.map((scene) => wordsByKind(scene, { joined: joins(sceneWords(scene), rtl) }));
  const at = addressKind(film.look);
  const wordsOf = (own, addresses) => kindsOf((kind) => [...byKind.flatMap((words) => words[kind] || []), ...(kind === "sans" ? own : []), ...(kind === at ? addresses : [])].join("\n"));
  return {
    said: [...scenes.flatMap(sceneWords), ...sites].join("\n"),
    rtl,
    brand: brand ? strings([brand.name, brand.description, shownHost(brand.host)]).join("\n") : "",
    langs: [film.lang, ...scenes.map((scene) => scene.lang)],
    onFilm: wordsOf([], sites),
    onStills: wordsOf(brand ? strings([brand.name, brand.description]) : [], brand ? strings([...sites, shownHost(brand.host)]) : sites),
  };
}

// The lists for a film's pages: { sans, mono, serif, faces, lang, rtl, missing,
// beside, apart, help }. `fonts` are its typefaces (scene.js resolveFonts).
// Chrome is asked only where the words hold letters of an alphabet that a font
// can lack, or a sign with a stroke. `faces` are the rules of the faces for such
// signs that the lists name, `lang` is the language of Japanese, Chinese or
// Korean words, `rtl` whether the film runs from right to left, `missing` are
// the letters and such signs no font of this computer has, `beside` the letters
// whose accent none sets over them, `apart` the signs whose stroke none sets
// through them, and `help` is a font that would mend them, or "". The lists are
// the same for a film and its stills; the letters are those of what is drawn,
// the stills or the film.
async function standFor(loaded, fonts, { stills = false } = {}) {
  const words = filmWords(loaded);
  const text = `${words.said}\n${words.brand}`;
  const cjk = cjkFor(words);
  const listOf = (kind, whole = "", signs = []) => familiesFor(kind, { text, cjk, whole, signs });
  const plain = { ...PLAIN, ...kindsOf((kind) => listOf(kind)), lang: cjk[0] || "", rtl: words.rtl };
  const lettersIn = (some) => [...onlyLetters(some), ...onlyStruck(some)];
  const letters = kindsOf((kind) => lettersIn(words.onStills[kind]));
  if (Object.values(letters).flat().every(isWestern)) return plain;
  const told = await judge({ letters, fonts, families: kindsOf((kind) => wholeFor(kind, text).flat()), listOf, nameOf: faceOf });
  const shown = new Set(lettersIn(Object.values(stills ? words.onStills : words.onFilm).join("\n")));
  const [missing, beside, apart] = [told.missing, told.beside, told.apart].map((some) => some.filter((letter) => shown.has(letter)));
  const lists = kindsOf((kind) => listOf(kind, told.first[kind], Object.keys(told.faces[kind] || {})));
  const faces = Object.values(told.faces).flatMap((some) => Object.values(some)).join("\n");
  return { ...plain, ...lists, faces, missing, beside, apart, help: told.help };
}

module.exports = { PLAIN, standFor, familiesFor, cjkFor, pageLang, sceneWords, wordsByKind, addressKind, shownHost };
