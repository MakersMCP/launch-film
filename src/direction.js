"use strict";
// ─── the direction of a film's words ───────────────────────────────────────
// Arabic, Hebrew, Persian and Urdu run from right to left. A film in such a
// language is drawn as its readers expect: what stands at the left of the
// design stands at the right (mirrored), and words of the other direction
// inside a line, such as a product's Latin name, keep their own order.
//
// Chrome orders the words of a line by itself while they are text. The pages
// move each word as a box of its own (runtime/timeline.js, SplitText), and
// boxes stand in the order of the line around them, so "Pro Max" came out as
// "Max Pro". The words of a run are therefore held in an element with their
// direction. runsOf() finds them as Unicode's rules (UAX 9) do, but for a sign
// that belongs to a number or a name: "+30%", "C++" and "@acme" stay as they
// are written, where those rules put the sign on the other side.

// ─── the film ──────────────────────────────────────────────────────────────
// The languages written from right to left, unless a tag names another script
// (Sindhi in Devanagari, Uyghur in Cyrillic).
const RTL_LANGUAGE = /^(?:ar|ckb|dv|fa|he|ps|sd|ug|ur|yi)(?:$|[-_](?!(?:latn|cyrl|deva)(?:$|[-_])))/i;
// Letters of the scripts that run so, with the Arabic marks that count as
// letters of them and the stroke that makes an Arabic word longer (tatweel),
// which Unicode gives to no one script.
const STROKE = "\\u0640";
const RTL_SCRIPTS = ["Arabic", "Hebrew", "Syriac", "Thaana", "Nko", "Adlam", "Samaritan", "Mandaic", "Hanifi_Rohingya"].map((script) => `\\p{Script=${script}}`).join("");
const RTL_ONE = `(?=[\\p{L}\\u061b-\\u061f\\u06d4])[${RTL_SCRIPTS}${STROKE}\\u061b-\\u061f\\u06d4]`;
const RTL_LETTER = new RegExp(RTL_ONE, "u");
const LETTER = /\p{L}/u;

// Whether a film is drawn from right to left: by its language, else by its own
// words, each on the side of its first letter. Two in five are enough: such a
// film is full of Latin names, and others hold few words of these languages.
function isRtl(lang, words) {
  if (RTL_LANGUAGE.test(String(lang || ""))) return true;
  const first = String(words || "").split(/\s+/).map((word) => LETTER.exec(word)?.[0]).filter(Boolean);
  return first.length > 0 && first.filter((letter) => RTL_LETTER.test(letter)).length >= 0.4 * first.length;
}

// Scripts whose letters join: space between them pulls a word apart.
const JOINED = new RegExp(`[\\p{Script=Arabic}\\p{Script=Syriac}\\p{Script=Mongolian}${STROKE}]`, "u");
// Whether the words of a page are in such letters, but for those in a run of
// the other direction, which have it written on them.
function joins(words, rtl) {
  const text = words.join("\n");
  return JOINED.test(text) && (rtl || !runsOf(text, false).length);
}

// Handles, addresses and e-mails, which are read from left to right and keep
// their case under a label's capitals.
const RAW = /^(@[\w.]+|https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w-]+(\.[\w-]+)+|[\w-]+(\.[\w-]+)*\.(com|net|org|ai|io|co|app|shop|store|tr|me)(\/\S*)?)[.,;:!?]?$/i;

// ─── runs ──────────────────────────────────────────────────────────────────
// The side each character of a text is on: "L" or "R" for letters, "1" for a
// number, whose digits run from left to right in every script, and "" for
// spaces and signs, which go with what stands round them.
const NUMBERS = [/[0-9\u06f0-\u06f9]+(?:[.,:/\u066b\u066c-][0-9\u06f0-\u06f9]+)*/g, /[\u0660-\u0669]+(?:[.,:/\u066b\u066c][\u0660-\u0669]+)*/g];
const EASTERN = /[\u0660-\u0669]/;

function sidesOf(text, rtl) {
  const sides = new Array(text.length).fill("");
  const put = (from, to, side) => sides.fill(side, from, to);
  for (const { 0: letter, index } of text.matchAll(/./gsu)) {
    // An accent is on the side of its letter.
    const side = RTL_LETTER.test(letter) ? "R" : LETTER.test(letter) ? "L" : /\p{M}/u.test(letter) ? sides[index - 1] || "" : "";
    put(index, index + letter.length, side);
  }
  for (const number of NUMBERS) for (const { 0: digits, index } of text.matchAll(number)) put(index, index + digits.length, "1");
  if (rtl) withSigns(text, sides, put);
  // A number after a word from left to right goes on with it: "iPhone 15".
  let last = rtl ? "R" : "L";
  for (let i = 0; i < sides.length; i++) {
    if (sides[i] === "1") sides[i] = last === "L" && !EASTERN.test(text[i]) ? "L" : "1";
    else if (sides[i]) last = sides[i];
  }
  return sides;
}

// In a line from right to left: what is written without a blank is one piece
// with the signs at its ends, as "+30%", "20%-30%", "C++", "$49/mo" and
// "1042.pdf". A letter from right to left ends it, and so does a dash. Such a
// letter in front keeps the signs behind it, but for a currency's: the hyphen
// after a prefix is none of the number's.
const PIECE = (() => {
  const inside = `(?!${RTL_ONE})[^\\u0660-\\u0669\\u060c\\u2013\\u2014]`;
  const sign = "#@+\\u2212\\u00b1~\\u2248<>\\p{Sc}";
  const before = `(?<![^("'\\u00ab\\u201c[])[${sign}-]+|(?<!${RTL_ONE})[${sign}]+|\\p{Sc}+|`;
  const one = `(?=[\\p{L}\\p{N}])${inside}`;
  return new RegExp(`(?:${before})${one}(?:(?:${inside})*${one}\\p{M}*)?[+%#\\u00b0\\u066a\\p{Sc}]*`, "gu");
})();
// A telephone number in groups, "+966 50 123 4567": seven digits at least, the
// first of them after a plus sign or a nought.
const DIGIT = "[0-9\\u0660-\\u0669\\u06f0-\\u06f9]";
const TELEPHONE = new RegExp(`(?:(?<!${DIGIT})\\+|(?<!${DIGIT}[.,:/ -]?)(?=[0\\u0660\\u06f0]))${DIGIT}+(?:[ \\u00a0-]?\\(?${DIGIT}+(?!${DIGIT}|[.,:/]${DIGIT}|%)\\)?)+`, "gu");

function withSigns(text, sides, put) {
  for (const { 0: word, index } of text.matchAll(/[^\s\u00a0]+/g)) {
    if (RAW.test(word)) {
      put(index, index + word.replace(/[.,;:!?]$/, "").length, "L");
      continue;
    }
    for (const { 0: piece, index: at } of word.matchAll(PIECE)) put(index + at, index + at + piece.length, LETTER.test(piece) ? "L" : "1");
  }
  for (const { 0: number, index } of text.matchAll(TELEPHONE)) {
    if (number.match(new RegExp(DIGIT, "g")).length >= 7) put(index, index + number.length, "1");
  }
}

// A pair of brackets is on the side of the line, where a letter in it is, else
// on the side of what is in it when the words before it are so too. A pair
// that opens in the middle of a piece stays with it.
const OPENS = { ")": "(", "]": "[", "}": "{" };
function brackets(text, sides, base) {
  const open = [];
  const strong = (side) => (side === "1" ? "R" : side);
  for (let i = 0; i < text.length; i++) {
    if ("([{".includes(text[i])) open.push(i);
    if (!OPENS[text[i]]) continue;
    const at = open.map((k) => text[k]).lastIndexOf(OPENS[text[i]]);
    if (at < 0) continue;
    const from = open[at];
    open.length = at;
    if (sides[from]) {
      sides[i] ||= sides[from];
      continue;
    }
    const inside = new Set(sides.slice(from + 1, i).filter(Boolean).map(strong));
    if (!inside.size) continue;
    const before = strong(sides.slice(0, from).filter(Boolean).at(-1) || base);
    sides[from] = sides[i] = inside.has(base) || before === base ? base : before;
  }
}

// The runs of a text whose direction is not that of its line, `rtl`: [{ from,
// to, dir }]. Words all of the other direction are one run with the signs at
// their ends, as "Ship it!" is a line of its own in a Hebrew film too.
function runsOf(text, rtl) {
  if (!rtl && !RTL_LETTER.test(text)) return [];
  const [base, other] = rtl ? ["R", "L"] : ["L", "R"];
  const dir = rtl ? "ltr" : "rtl";
  const sides = sidesOf(text, rtl);
  if (sides.includes(other) && !sides.includes(base)) return [{ from: 0, to: text.length, dir }];
  brackets(text, sides, base);
  const strong = (side) => (side === "1" ? "R" : side);
  for (let i = 0; i < sides.length; i++) {
    if (sides[i]) continue;
    let end = i;
    while (end < sides.length && !sides[end]) end++;
    const [before, after] = [strong(sides[i - 1] || base), strong(sides[end] || base)];
    sides.fill(before === after ? before : base, i, end);
  }
  const runs = [];
  sides.forEach((side, i) => {
    if (side === base) return;
    const run = runs.at(-1);
    if (run && run.to === i) run.to++;
    else runs.push({ from: i, to: i + 1, dir });
  });
  return runs;
}

// A text as HTML with each run in an element of its direction, its pieces
// written by `write`, and the words of `marks` ([{ from, to }]) in the look's
// accent. A run that goes on past a mark holds the part that is marked.
function written(text, rtl, write, marks = []) {
  const runs = runsOf(text, rtl);
  const holds = (run, some) => some.from <= run.from && some.to >= run.to;
  const turned = ({ from, to, dir }) => {
    const words = text.slice(from, to);
    const within = marks.filter((mark) => mark.from < to && mark.to > from && !holds({ from, to }, mark))
      .map((mark) => ({ from: Math.max(0, mark.from - from), to: Math.min(to, mark.to) - from }));
    return `<span dir="${dir}"${dir === "rtl" && JOINED.test(words) ? ' style="letter-spacing:0"' : ""}>${written(words, dir === "rtl", write, within)}</span>`;
  };
  const past = runs.filter((run) => marks.some((mark) => mark.from < run.to && mark.to > run.from && !holds(run, mark)));
  const piece = (from, to) => {
    let html = "";
    let at = from;
    for (const run of runs.filter((one) => one.from >= from && one.to <= to)) {
      if (run.from > at) html += write(text.slice(at, run.from));
      html += turned(run);
      at = run.to;
    }
    return at < to ? html + write(text.slice(at, to)) : html;
  };
  const ends = [0, text.length, ...past.flatMap(({ from, to }) => [from, to]), ...marks.flatMap(({ from, to }) => [from, to]).filter((at) => !past.some((run) => run.from < at && run.to > at))];
  const edges = [...new Set(ends)].sort((a, b) => a - b);
  return edges.slice(1).map((to, i) => {
    const from = edges[i];
    const run = past.find((one) => one.from === from);
    if (run) return turned(run);
    return marks.some((mark) => holds({ from, to }, mark)) ? `<span class="mk">${piece(from, to)}</span>` : piece(from, to);
  }).join("");
}

// The same for words that the page writes itself, letter by letter: between
// Unicode's own marks for a run, which nothing draws.
const [ISOLATE, ISOLATE_ENDS] = [{ ltr: String.fromCodePoint(0x2066), rtl: String.fromCodePoint(0x2067) }, String.fromCodePoint(0x2069)];
function isolated(text, rtl) {
  let at = 0;
  let said = "";
  for (const { from, to, dir } of runsOf(text, rtl)) {
    said += `${text.slice(at, from)}${ISOLATE[dir]}${text.slice(from, to)}${ISOLATE_ENDS}`;
    at = to;
  }
  return said + text.slice(at);
}

// ─── the layout ────────────────────────────────────────────────────────────
// Styles written for a page from left to right, for one from right to left:
// left is right, in names and values and in the four sides of a margin, a
// padding or an inset, a line grows from its other end and fades out toward
// it, and what is turned in depth or moved by its own width goes the other
// way. What stands in a row, and words, follow the page's own direction.
const mirrored = (css) => css
  .replace(/\b(left|right)\b/g, (side) => (side === "left" ? "right" : "left"))
  .replace(/\b((?:margin|padding|inset)[:(])([^\s;{}()]+) ([^\s;{}()]+) ([^\s;{}()]+) ([^\s;{}()]+)/g, "$1$2 $5 $4 $3")
  .replace(/transform-origin:0 /g, "transform-origin:100% ")
  .replace(/linear-gradient\(90deg/g, "linear-gradient(270deg")
  .replace(/\b(rotateY|translateX)\((-?)/g, (all, name, minus) => `${name}(${minus ? "" : "-"}`);
// The styles of a page's elements. No word of a scene can be taken for one:
// its quotes are written as &quot;.
const mirroredHtml = (html) => html.replace(/ style="([^"]*)"/g, (all, css) => ` style="${mirrored(css)}"`);

// Styles for letters that join, which reach further over and under their line
// than Latin ones: lines set as tight as a headline's are opened.
const loosened = (css) => css.replace(/line-height:(?:0?\.9\d*|1\.0\d*)(?![\d.])/g, "line-height:1.2");

// Icons that are arrows from one side to the other point the other way there.
const POINTS_ASIDE = /^(?:arrow|caret)-.*(?:left|right)|^(?:arrow-square|sign)-(?:in|out)$|^trend-(?:up|down)$|^flow-arrow$/;
const pointsAside = (icon) => POINTS_ASIDE.test(icon);

module.exports = { RAW, joins, isRtl, runsOf, written, isolated, mirrored, mirroredHtml, loosened, pointsAside };
