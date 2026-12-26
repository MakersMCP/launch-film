"use strict";
// ─── the letters of the computer's own fonts ───────────────────────────────
// Whether this computer's first font has the letters of a film that its
// typefaces have not. Where that font is one made for Japanese, as on Ubuntu
// 22.04 with Noto's fonts for it and without DejaVu, it has no ż or İ of its
// own and sets the accent beside the letter, and a ğ comes out of another font
// in the middle of a word. Chrome draws the letters once and is asked. After
// easypresskit's lib/stand.js.

const path = require("path");
const { launch, openPage, evaluate } = require("./chrome");
const { tempDir, release, save } = require("./out");

// A letter of an alphabet whose words must come out of one font. Unicode counts
// signs as Latin too that no word needs, such as Ⅳ and the wide Ａ of
// Japanese, which a font may well leave to another.
const ALPHABET = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u;
const isSpelledWith = (letter) => ALPHABET.test(letter) && /^\p{L}/u.test(letter) && letter.normalize("NFKC") === letter.normalize("NFC");
// The letters of western Europe, which every font with Latin ones has with
// their accents in place, the ones made for Japanese too. Words with these
// alone are not asked about, as asking takes a Chrome.
const isWestern = (letter) => /^[\0-\xff]*$/.test(letter.normalize("NFC"));

// The letters of `text` that a font can lack, each once, with its accent as
// one, also where that is written as a mark of its own. All alphabets of
// Europe together have fewer than LETTERS_MOST; a name in film.json can be made
// to hold any number.
const LETTERS_MOST = 1000;
function onlyLetters(text) {
  const all = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text)].map(({ segment }) => segment);
  return [...new Set(all)].filter((letter) => isSpelledWith(letter) && !/^[a-z]$/i.test(letter)).slice(0, LETTERS_MOST);
}

// Families with every letter of these alphabets, the first the best.
const HAVE_ALL = ["Noto Sans", "DejaVu Sans"];

// The kinds of type the lists are for, each with the typefaces of a page that
// such a list stands behind.
const BEHIND = Object.entries({ sans: ["head", "body"], mono: ["label"], serif: ["head"] })
  .flatMap(([kind, roles]) => roles.map((role) => ({ kind, role, id: `${kind}-${role}` })));

const spans = (letters) => letters.map((letter) => `<span>${letter}</span>`).join("");
const pageOf = (fonts, letters) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${fonts.css}
${BEHIND.map(({ role, id }) => `#${id}{font:${fonts.weight[role] || 500} 60px "${fonts[role]}"}`).join("\n")}</style></head>
<body>${BEHIND.map(({ kind, id }) => `<p id="${id}">${spans(letters[kind])}</p>`).join("")}<div id="drawn"></div></body></html>`;

// In the page: writes the letters in a list of families, once in each weight,
// each time after a line of an "a", which every font has, and gives { missing,
// beside }: those no font has a shape for, and those whose accent comes beside
// them.
//
// A letter no font has comes as the first font's sign for that, a box as a
// rule, so it looks like a character that is none; Chrome names that font for
// it as for any other. Its measures are compared first, as they are quick to
// have, and then the picture, as an E can be as wide and as high as the box.
//
// An accent over its letter reaches out as far on both sides. A font that has
// the letter and the accent and no place for it draws the accent 0.37 to 0.74
// of the letters' height to the right; no accent in its place comes over 0.23.
// Marks under a letter come in their place in every font. Two kinds of accent
// stand beside their letters by right: the caron of ď, ľ and ť, and what goes
// before a Greek capital with a breathing or has an iota after it, as in Ἥ.
function writeLetters(families, letters) {
  const size = 60;
  const pen = new OffscreenCanvas(size, size).getContext("2d", { willReadFrequently: true });
  const measured = (text) => {
    const { width, actualBoundingBoxLeft, actualBoundingBoxRight, actualBoundingBoxAscent } = pen.measureText(text);
    return [width, actualBoundingBoxLeft, actualBoundingBoxRight, actualBoundingBoxAscent];
  };
  const drawn = (text) => {
    pen.clearRect(0, 0, size, size);
    pen.fillText(text, 0, 0.9 * size);
    return new Uint32Array(pen.getImageData(0, 0, size, size).data.buffer);
  };
  const areSame = (one, other) => one.every((value, i) => value === other[i]);
  const isMissing = (letter, box) => [...letter.normalize("NFC")].some((part) => areSame(measured(part), box.measures) && areSame(drawn(part), box.picture));
  const isBesideByRight = (bare, marks) => (marks.includes("\u030c") && "dltL".includes(bare)) ||
    (/\p{Script=Greek}/u.test(bare) && /\p{Lu}/u.test(bare) && marks.some((one) => "\u0313\u0314\u0345".includes(one)));
  const isBeside = (letter) => {
    const [bare, ...marks] = letter.normalize("NFD");
    if (!marks.some((one) => one >= "\u0300" && one <= "\u030c") || isBesideByRight(bare, marks)) return false;
    const [[, left, right], [, from, to]] = [measured(letter), measured(bare)];
    return right - to - (left - from) > 0.3 * size;
  };
  const place = document.getElementById("drawn");
  place.replaceChildren();
  const [missing, beside] = [new Set(), new Set()];
  for (const weight of [400, 700]) {
    for (const text of ["a", letters.join("")]) {
      place.appendChild(Object.assign(document.createElement("p"), { textContent: text })).style.cssText = `font:${weight} ${size}px ${families}`;
    }
    pen.font = `${weight} ${size}px ${families}`;
    const box = { measures: measured("\u{10ffff}"), picture: drawn("\u{10ffff}") };
    for (const letter of letters) {
      if (isMissing(letter, box)) missing.add(letter);
      else if (isBeside(letter)) beside.add(letter);
    }
  }
  // Laid out before Chrome is asked for the fonts, else it tells of none.
  place.getBoundingClientRect();
  return { missing: [...missing], beside: [...beside] };
}

// The fonts Chrome took for the letters of each place `selector` names.
async function fontsDrawn(page, selector) {
  const { root } = await page.call("DOM.getDocument", { depth: 0 });
  const { nodeIds } = await page.call("DOM.querySelectorAll", { nodeId: root.nodeId, selector });
  return Promise.all(nodeIds.map((nodeId) => page.call("CSS.getPlatformFontsForNode", { nodeId }).then(({ fonts }) => fonts)));
}

// How a list of families draws the letters: { missing, beside, wrong }, where
// `wrong` counts those two and the letters that come out of another font than
// the plain ones do, in both weights.
async function drawnIn(page, families, letters) {
  const { missing, beside } = await evaluate(page, `(${writeLetters})(${JSON.stringify(families)}, ${JSON.stringify(letters)})`);
  const lines = await fontsDrawn(page, "#drawn > p");
  let strays = 0;
  for (let i = 0; i < lines.length; i += 2) {
    const [own] = lines[i];
    for (const font of lines[i + 1]) if (font.familyName !== own.familyName || font.postScriptName !== own.postScriptName) strays += font.glyphCount;
  }
  return { missing, beside, wrong: missing.length + beside.length + strays };
}

// The first of the families that can go before the computer's first font which
// draws the letters better than that font does, and best of all, as { first,
// missing, beside }: `first` is "" where that font does well or none does
// better, and the other two are what is left. `listOf(family)` is the list with
// that family first.
async function firstFor(page, letters, families, listOf) {
  let best = { first: "", ...(await drawnIn(page, listOf(""), letters)) };
  for (const family of families) {
    if (!best.wrong) break;
    const other = await drawnIn(page, listOf(family), letters);
    if (other.wrong < best.wrong) best = { first: family, ...other };
  }
  return best;
}

// Where Chrome finds each of some families: "here" on this computer, "film"
// among the typefaces of the film, or "" nowhere.
async function placesOf(page, families) {
  const styles = families.map((family) => `font:60px "${family}"`);
  await evaluate(page, `document.getElementById("drawn").replaceChildren(...${JSON.stringify(styles)}.map((style) => Object.assign(document.createElement("p"), { textContent: "a", style })));
    document.getElementById("drawn").getBoundingClientRect(); true`);
  const drawn = await fontsDrawn(page, "#drawn > p");
  return new Map(families.map((family, i) => [family, drawn[i][0].isCustomFont ? "film" : drawn[i][0].familyName === family ? "here" : ""]));
}

// What Chrome says of the letters of a film, { sans, mono, serif }, that its
// typefaces leave to this computer: { first, missing, beside, help }. `first`
// holds the family to put before the computer's own first font for each kind of
// type, "" for none. `missing` and `beside` are the letters that come wrong
// with it as well, and `help` is a family to install for them, or "".
// `families` are those to try for each kind, and listOf(kind, family) the list
// with one of them first.
async function judge({ letters, fonts, families, listOf }) {
  const dir = tempDir("launch-film-page-");
  let browser = null;
  try {
    save(path.join(dir, "index.html"), pageOf(fonts, letters));
    browser = await launch({ W: 800, H: 600 });
    const { page } = await openPage(browser, dir, { W: 800, H: 600 });
    await page.call("DOM.enable");
    await page.call("CSS.enable");
    const left = {};
    for (const { kind, id } of BEHIND) {
      const drawn = await fontsDrawn(page, `#${id} > span`);
      const some = letters[kind].filter((letter, i) => drawn[i].some((font) => !font.isCustomFont));
      left[kind] = [...new Set([...(left[kind] || []), ...some])];
    }
    const [first, missing, beside] = [{}, new Set(), new Set()];
    const places = await placesOf(page, [...new Set([...HAVE_ALL, ...Object.values(families).flat()])]);
    for (const [kind, some] of Object.entries(left)) {
      if (!some.length) continue;
      const best = await firstFor(page, some, families[kind].filter((family) => places.get(family) === "here"), (family) => listOf(kind, family));
      first[kind] = best.first;
      for (const letter of best.missing) missing.add(letter);
      for (const letter of best.beside) beside.add(letter);
    }
    // A family to install: the first that has every letter, but for one whose
    // name a typeface of the film's has, which stands before the computer's.
    // One that is here already would not help, nor would another then.
    const wanted = HAVE_ALL.find((family) => places.get(family) !== "film");
    const help = wanted && !places.get(wanted) && (missing.size || beside.size) ? wanted : "";
    return { first, missing: [...missing], beside: [...beside].filter((letter) => !missing.has(letter)), help };
  } finally {
    if (browser) browser.close();
    release(dir);
  }
}

module.exports = { onlyLetters, isWestern, judge };
