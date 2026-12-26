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
const { onlyLetters, isWestern, judge } = require("./letters");
const { RAW, isRtl } = require("./direction");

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

// ─── languages ─────────────────────────────────────────────────────────────
// Japanese, Chinese and Korean draw one sign in different ways, and a font
// for one of them has the signs of all: the language says which comes first.

const HAN = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HANGUL = /\p{Script=Hangul}/u;
// Characters only Traditional Chinese writes, and their Simplified forms.
const TRADITIONAL = /[這個們來時會為國說學對開關從東動發經過還進樣點實麼現間長書車門見話讓頭]/gu;
const SIMPLIFIED = /[这个们来时会为国说学对开关从东动发经过还进样点实么现间长书车门见话让头]/gu;
const chineseOf = (text) => ((text.match(TRADITIONAL) || []).length > (text.match(SIMPLIFIED) || []).length ? "zh-Hant" : "zh-Hans");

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

// `whole` is the family with every accent to put first, "" for none.
function familiesFor(kind, { text = "", cjk = [], whole = "" } = {}) {
  const { first, last, whole: complete } = KINDS[kind];
  const scripts = Object.keys(OF_SCRIPT).filter((script) => LETTER_OF[script].test(text)).flatMap((script) => OF_SCRIPT[script]);
  const others = [...new Set([...scripts, ...cjk.flatMap((language) => CJK[language])])];
  return [...quoted(whole ? [...new Set([whole, ...complete])] : []), first, ...quoted(others), last].filter(Boolean).join(",");
}
const kindsOf = (valueOf) => Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, valueOf(kind)]));

// The lists of a page whose words nobody asked about: the computer's first
// font alone, from left to right.
const PLAIN = { ...kindsOf((kind) => familiesFor(kind)), lang: "", rtl: false, missing: [], beside: [], help: "" };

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
// and the lines of code are in that type too and keep their case.
const LABEL_OF_ITEMS = { timeline: "date", compare: "label", line: "label", notify: "time", pricing: "name", chat: "from" };
function wordsByKind({ type, lang, kicker, stamp, source, title, text, value, pros, cons, code, items = [] }) {
  const field = LABEL_OF_ITEMS[type];
  const ofItems = items.map((item) => item[field]);
  const others = items.map((item) => (typeof item === "string" ? item : { ...item, [field]: "" }));
  const labels = strings([kicker, stamp, source, type === "chat" ? [] : ofItems]);
  return {
    sans: strings([title, text, value, pros, cons, others]),
    mono: [...labels.map((label) => capitals(label, lang || "en")), ...strings([code, type === "chat" ? ofItems : []])],
  };
}

// The kind of type the site's address comes in, on the closing card and on a
// still (motion.js, closeStyles).
const addressKind = (look) => ({ aurora: "sans", journal: "serif" })[look] || "mono";

// Whether a label of a host stays coded, as a browser leaves it, because its
// name can be read as another site's: it has a sign that is no letter, digit
// or hyphen, such as one like a slash (the dot of Japanese names and the one
// in the Catalan l·l belong to words), or a letter of phonetic writing that no
// alphabet has; it mixes Latin letters with those of another alphabet, where
// the signs of Chinese, Japanese and Korean may stand beside them; or it is
// wholly of Cyrillic letters that look like Latin ones, and the host does not
// end as one in Cyrillic can. As easybrandkit's readurl.js has it.
const WORD = /^(?:[\p{L}\p{M}\p{N}\u30fb-]|(?<=l)\u00b7(?=l))+$/u;
const PHONETIC = /(?![ɓɔɖɗəɛɣɩɲʋʒ])[\u0250-\u02ff\u1d00-\u1dbf]/;
const OTHER_ALPHABET = /(?![\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Script=Common}])\p{L}/u;
const LIKE_LATIN = /^[\u0430\u044b\u0441\u0501\u0435\u050d\u04bb\u0456\u044e\u0458\u04cf\u043e\u0440\u0517\u051b\u0455\u051d\u0445\u0443\u044a\u044c\u04bd\u043f\u0433\u0475\u0461\d-]+$/;
const CYRILLIC_ENDING = /\.(?:bg|by|kz|ru|su|ua|uz|[^.]*\p{Script=Cyrillic}[^.]*)$/u;
function staysCoded(name, host) {
  if (!WORD.test(name) || PHONETIC.test(name)) return true;
  if (/\p{Script=Latin}/u.test(name)) return OTHER_ALPHABET.test(name);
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
// stills, whose first picture can say the brand's own: { said, scenes, brand,
// langs, onFilm, onStills }, `scenes` those of its scenes but for code, which
// is in no language, and the last two by the kind of type the words come in.
function filmWords({ film, brand, clips }) {
  const scenes = clips.filter((clip) => clip.parsed).map((clip) => clip.parsed);
  const sites = clips.map((clip) => clip.site).filter((site) => typeof site === "string");
  const byKind = scenes.map(wordsByKind);
  const at = addressKind(film.look);
  const wordsOf = (own, addresses) => kindsOf((kind) => [...byKind.flatMap((words) => words[kind] || []), ...(kind === "sans" ? own : []), ...(kind === at ? addresses : [])].join("\n"));
  return {
    said: [...scenes.flatMap(sceneWords), ...sites].join("\n"),
    scenes: scenes.flatMap((scene) => sceneWords({ ...scene, code: [] })).join("\n"),
    brand: brand ? strings([brand.name, brand.description, shownHost(brand.host)]).join("\n") : "",
    langs: [film.lang, ...scenes.map((scene) => scene.lang)],
    onFilm: wordsOf([], sites),
    onStills: wordsOf(brand ? strings([brand.name, brand.description]) : [], brand ? strings([...sites, shownHost(brand.host)]) : sites),
  };
}

// The lists for a film's pages: { sans, mono, serif, lang, rtl, missing,
// beside, help }. `fonts` are its typefaces (scene.js resolveFonts). Chrome is
// asked only where the words hold letters of an alphabet that a font can lack.
// `lang` is the language of Japanese, Chinese or Korean words, `rtl` whether
// the film runs from right to left (direction.js), `missing` are the
// letters no font of this computer has, `beside` those whose accent none sets
// over them, and `help` is a font that would mend them, or "". The lists are
// the same for a film and its stills; the letters are those of what is drawn,
// the stills or the film.
async function standFor(loaded, fonts, { stills = false } = {}) {
  const words = filmWords(loaded);
  const text = `${words.said}\n${words.brand}`;
  const cjk = cjkFor(words);
  const listOf = (kind, whole = "") => familiesFor(kind, { text, cjk, whole });
  const plain = { ...PLAIN, ...kindsOf((kind) => listOf(kind)), lang: cjk[0] || "", rtl: isRtl(loaded.film.lang, words.scenes) };
  const letters = kindsOf((kind) => onlyLetters(words.onStills[kind]));
  if (Object.values(letters).flat().every(isWestern)) return plain;
  const told = await judge({ letters, fonts, families: kindsOf((kind) => KINDS[kind].whole), listOf });
  const shown = new Set(onlyLetters(Object.values(stills ? words.onStills : words.onFilm).join("\n")));
  const [missing, beside] = [told.missing, told.beside].map((some) => some.filter((letter) => shown.has(letter)));
  return { ...plain, ...kindsOf((kind) => listOf(kind, told.first[kind])), missing, beside, help: told.help };
}

module.exports = { PLAIN, standFor, familiesFor, cjkFor, pageLang, sceneWords, wordsByKind, addressKind, shownHost };
