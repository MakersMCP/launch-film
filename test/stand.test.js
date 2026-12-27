"use strict";
// The computer's own fonts behind a film's typefaces (src/stand.js and
// src/letters.js). A word comes in one font with each accent over its letter,
// also where the computer's first font is one made for Japanese; a script
// that font has no letters of comes in the bold face where the words are
// bold; and every page of a film, its stills' too, asks for the same families.
//
// The tests make such computers out of a fontconfig file, on Linux, with fonts
// of the machine they run on, and are skipped where those are not there.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { tmp, noChromeHere } = require("./tmp");
const chrome = require("../src/chrome");
const { launch, openPage, snapshots, findChrome } = chrome;

// The pages a render and the stills draw, taken as they are handed to Chrome,
// and the typeface a film gets in place of any of Google's: none, or `face`.
let face = "";
let drawn = [];
const STOP = "the pages are taken";
chrome.renderPage = async ({ html, W, H, seconds }) => {
  drawn.push({ html, W, H, at: "end", until: Math.round(seconds * 1000) - 60, scale: 0.5 });
  throw new Error(STOP);
};
chrome.snapshots = async (pages) => {
  drawn.push(...pages);
  throw new Error(STOP);
};
require("../src/fonts").loadFont = async (family) => (family === "Acme Latin" ? face : "");
const { renderFilm, loadFilm, fontsFor } = require("../src/film");
const { makeStills } = require("../src/stills");
const { available, readPixels } = require("../src/ffmpeg");
const { PLAIN, familiesFor, cjkFor, pageLang, wordsByKind, addressKind, shownHost } = require("../src/stand");
const { onlyStruck, mirrorOf } = require("../src/letters");
const { TYPES, parseScene, iconSvg } = require("../src/scene");
const { LOOKS, sceneHtml, logoHtml, stillHtml } = require("../src/motion");

// ─── computers ─────────────────────────────────────────────────────────────
const FILES = tmp();
const fontFile = (family, weight) => {
  const { stdout } = spawnSync("fc-list", [`${family}:${weight}:slant=0:width=100`, "file", "family"], { encoding: "utf8" });
  // Of a family with one name alone, and of one in a collection whichever name
  // it has there.
  const found = String(stdout || "").split("\n").map((line) => line.split(": ")).find(([, names]) => names && names.split(",").includes(family));
  return found ? found[0] : null;
};
// A computer that has only the fonts of these families, the first one before
// all others: the path of its fontconfig file, or null where one is not here.
// Of one with a regular face alone nothing more is asked.
const ONE_WEIGHT = ["Noto Sans Math"];
function computerWith(...families) {
  const at = path.join(FILES, families.join(" "));
  fs.mkdirSync(path.join(at, "fonts"), { recursive: true });
  for (const family of families) {
    for (const weight of ONE_WEIGHT.includes(family) ? ["regular"] : ["regular", "bold"]) {
      const file = fontFile(family, weight);
      if (!file) return null;
      const link = path.join(at, "fonts", path.basename(file));
      if (!fs.existsSync(link)) fs.symlinkSync(file, link);
    }
  }
  const conf = path.join(at, "fonts.conf");
  fs.writeFileSync(conf, `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig><dir>${at}/fonts</dir><cachedir>${at}/cache</cachedir>
<match target="pattern"><edit name="family" mode="append_last" binding="strong"><string>${families[0]}</string></edit></match>
</fontconfig>
`);
  return conf;
}
// The same computer with more rules of fontconfig's, under a name of its own.
function withRules(conf, name, rules) {
  const file = path.join(FILES, `${name}.conf`);
  fs.writeFileSync(file, fs.readFileSync(conf, "utf8").replace("</fontconfig>", `${rules}\n</fontconfig>`).replace(/<cachedir>.*<\/cachedir>/, `<cachedir>${FILES}/${name}</cachedir>`));
  return file;
}
const goesBefore = (name, family) => `<match target="pattern"><test name="family"><string>${name}</string></test><edit name="family" mode="prepend" binding="strong"><string>${family}</string></edit></match>`;
async function withEnv(name, value, work) {
  const was = process.env[name];
  process.env[name] = value;
  try {
    return await work();
  } finally {
    if (was === undefined) delete process.env[name];
    else process.env[name] = was;
  }
}
const onComputer = (conf, work) => withEnv("FONTCONFIG_FILE", conf, work);
// Work that must start no Chrome: there is none to be found.
const withoutChrome = (work) => withEnv("LAUNCH_FILM_CHROME", path.join(FILES, "no-chrome"), work);
const JAPANESE = "Noto Sans CJK JP";
const WITH_ALL = ["Noto Sans", "DejaVu Sans", "Liberation Sans"].find((family) => computerWith(family));
const noChrome = !findChrome() ? "Chrome not found" : !available() ? "ffmpeg not found" : noChromeHere;
const both = WITH_ALL && computerWith(JAPANESE, WITH_ALL);
const inChrome = { skip: noChrome || (!both && "the two fonts are not here"), timeout: 240_000 };
// The tests of a computer with these families alone.
const on = (...families) => ({ skip: noChrome || (!computerWith(...families) && "the fonts are not here"), timeout: 240_000 });

// ─── films ─────────────────────────────────────────────────────────────────
// An invented firm's film, its scenes with words of its own.
function film({ clips, brand = null, ...more }) {
  const dir = tmp();
  if (brand) {
    fs.mkdirSync(path.join(dir, "brand"));
    fs.writeFileSync(path.join(dir, "brand", "brand.json"), JSON.stringify({ version: 1, url: "https://pine-desk.example/", colors: [], logos: [], screenshots: [], icons: [], images: [], links: [], stores: [], notes: [], ...brand }));
  }
  const file = path.join(dir, "film.json");
  fs.writeFileSync(file, JSON.stringify({ version: 1, look: "launch", music: false, sfx: false, ...(brand ? { brand: "brand/brand.json" } : {}), ...more,
    clips: clips.map((scene) => (scene.site ? { kind: "logo", seconds: 2, logo: "logo.svg", site: scene.site } : { kind: "scene", seconds: 2, scene })) }));
  fs.writeFileSync(path.join(dir, "logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg' width='400' height='100'><circle cx='50' cy='50' r='50' fill='#c33'/><rect x='120' y='20' width='280' height='60'/></svg>");
  return file;
}
// What is decided for a film on a computer: its lists, and what is noted.
async function standOn(conf, given, { stills = false } = {}) {
  const notes = [];
  const { stand } = await onComputer(conf, () => fontsFor(loadFilm(film(given)), { stills, notes }));
  return { stand, notes: notes.filter((note) => note.startsWith("The fonts of this computer")) };
}
const saying = (title, more = {}) => ({ clips: [{ type: "headline", title, ...more }] });
// The pages of its film and those of its stills.
async function filmPages(file) {
  drawn = [];
  await assert.rejects(renderFilm(file, { jobs: 100 }), (err) => err.message.includes(STOP));
  return drawn;
}
async function stillPages(file) {
  drawn = [];
  await assert.rejects(makeStills(file, { targets: "ph,og" }), { message: STOP });
  return drawn;
}

const TURKISH = [{ type: "opener", title: "İğde Şerbeti", text: "Şişede ışıl ışıl", kicker: "yeni" }, { type: "bigword", title: "İzmir" },
  { type: "notify", items: [{ title: "Şimdi ağaç dik", text: "Bir kez yaz, İğde ağacını bul", time: "Işık" }, { title: "Güçlü", text: "ve sessiz" }] }];
const POLISH = [{ type: "typewriter", text: "Napisz raz i znajdź każdą myśl, także późną nocą", kicker: "Łucja Żółć" }, { type: "wordstack", items: ["Źródło Ćmy", "Święty spokój", "Dźwięk"] },
  { type: "pricing", items: [{ name: "Żółć", price: "9 zł", features: ["Znajdź później"] }, { name: "Światło", price: "19 zł", features: ["Źródło świeżości"] }] }];

// How many pixels of two pictures are clearly of another color.
function differing(one, other) {
  const [a, b] = [one, other].map((png, i) => {
    const file = path.join(FILES, `${i}.png`);
    fs.writeFileSync(file, png);
    return readPixels(file);
  });
  assert.deepEqual([a.width, a.height], [b.width, b.height]);
  let count = 0;
  for (let i = 0; i < a.data.length; i += 4) if ([0, 1, 2].some((c) => Math.abs(a.data[i + c] - b.data[i + c]) > 40)) count++;
  return count;
}

// A caret blinks for as long as its scene lasts, so it stands on a layer of its
// own, whose edges Chrome draws by where the page stood when it was drawn first:
// a pixel further out once in some hundred runs, on a busy machine. The letters
// come alike each time, and they are what is compared.
const withoutCaret = (page) => ({ ...page, html: page.html.replace("</head>", '<style>[class$="-caret"]{visibility:hidden}</style></head>') });

// A typeface with the letters of western Europe alone, as a brand's can be, or
// up to another letter.
const latinFace = (last = "00FF") => `@font-face{font-family:"Acme Latin";font-weight:100 900;src:url(data:font/ttf;base64,${fs.readFileSync(fontFile(WITH_ALL, "bold")).toString("base64")});unicode-range:U+0000-${last}}`;

for (const [name, clips, lang] of [["Turkish", TURKISH, "tr"], ["Polish", POLISH, "pl"]]) {
  for (const own of [false, true]) {
    test(`${name} words ${own ? "whose letters the brand's typeface lacks" : "without a typeface"} are drawn as on a computer with every accent where the first font is one made for Japanese`, inChrome, async () => {
      face = own ? latinFace() : "";
      const file = film({ clips: clips.map((scene) => ({ ...scene, lang })), lang, brand: { name: "Pine Desk", fonts: own ? { heading: "Acme Latin", body: "Acme Latin" } : {} } });
      const shots = [];
      for (const conf of [both, computerWith(WITH_ALL)]) shots.push(await onComputer(conf, async () => snapshots((await filmPages(file)).map(withoutCaret))));
      assert.equal(shots[0].length, clips.length);
      shots[0].forEach((shot, i) => assert.equal(differing(shot.png, shots[1][i].png), 0, clips[i].type));
    });
  }
}

// ─── bold words ────────────────────────────────────────────────────────────
async function glyphsOf(page, selector) {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), page.html);
  const browser = await launch({ W: page.W, H: page.H });
  try {
    const { page: open } = await openPage(browser, dir, { W: page.W, H: page.H });
    await open.call("DOM.enable");
    await open.call("CSS.enable");
    const { root } = await open.call("DOM.getDocument", { depth: 0 });
    const { nodeId } = await open.call("DOM.querySelector", { nodeId: root.nodeId, selector });
    return (await open.call("CSS.getPlatformFontsForNode", { nodeId })).fonts;
  } finally {
    browser.close();
  }
}
const titleFonts = async (page) => (await glyphsOf(page, ".head")).map((font) => font.postScriptName);
// How many glyphs of each font a title, or another place of the page, holds.
const countsIn = async (page, selector = ".head") => Object.fromEntries((await glyphsOf(page, selector)).map((font) => [font.postScriptName, font.glyphCount]));
for (const [script, family, title] of [["Arabic", "Noto Sans Arabic", "\u062f\u0641\u062a\u0631 \u0627\u0644\u0635\u0646\u0648\u0628\u0631"], ["Devanagari", "Noto Sans Devanagari", "\u0916\u094b\u091c"],
  ["Thai", "Noto Sans Thai", "\u0e04\u0e49\u0e19\u0e2b\u0e32"], ["Hebrew", "Noto Sans Hebrew", "\u05d7\u05d9\u05e4\u05d5\u05e9"],
  ["Armenian", "Noto Sans Armenian", "\u0546\u0578\u0580"], ["Georgian", "Noto Sans Georgian", "\u10d0\u10ee\u10d0\u10da\u10d8"], ["Ethiopic", "Noto Sans Ethiopic", "\u12a0\u12f2\u1235"]]) {
  const here = !noChrome && computerWith("Noto Sans", family);
  test(`a headline in ${script} comes in the bold face, which Chrome's own fallback does not look for`, { skip: noChrome || (!here && "the fonts are not here"), timeout: 120_000 }, async () => {
    face = "";
    const [page] = await onComputer(here, () => filmPages(film({ clips: [{ type: "headline", title: `${title} 24` }] })));
    const names = await onComputer(here, () => titleFonts(page));
    assert.ok(names.some((name) => name.startsWith(family.replace(/ /g, ""))), names.join());
    for (const name of names) assert.match(name, /Bold/, names.join());
  });
}

// ─── what is asked, and what is told ───────────────────────────────────────
test("the computer's first font stays first where it has every letter, and Chrome is not asked about a film with western letters alone", inChrome, async () => {
  face = "";
  const standOf = async (conf, clips) => (await standOn(conf, { clips })).stand;
  assert.deepEqual(await standOf(computerWith(WITH_ALL), [...TURKISH, ...POLISH]), PLAIN);
  const failing = await standOf(both, TURKISH);
  assert.equal(failing.sans, familiesFor("sans", { whole: WITH_ALL }));
  assert.equal(failing.mono, familiesFor("mono", { whole: WITH_ALL }));
  await withoutChrome(async () => {
    for (const title of ["Notes that stay easy to find, 24/7", "\u00c9t\u00e9 fran\u00e7ais, gr\u00f6\u00dfer, ma\u00f1ana"]) assert.deepEqual(await standOf(both, [{ type: "headline", title }]), PLAIN);
  });
});

test("letters that come out of another font in the middle of a word are enough for a whole font to go first", inChrome, async () => {
  face = "";
  const { stand, notes } = await standOn(both, saying("K\u0131sa \u015fark\u0131"));
  assert.equal(stand.sans, familiesFor("sans", { whole: WITH_ALL }));
  assert.deepEqual(notes, []);
});

test("a letter the brand's typeface has is not asked of the computer's fonts", inChrome, async () => {
  const given = { brand: { name: "Pine Desk", fonts: { heading: "Acme Latin", body: "Acme Latin" } }, ...saying("Nic \u015bwie\u017co") };
  face = latinFace("017F");
  assert.equal((await standOn(both, given)).stand.sans, PLAIN.sans);
  face = latinFace();
  assert.notEqual((await standOn(both, given)).stand.sans, PLAIN.sans);
});

test("a label is judged in the capitals it is drawn in, in its own type, and in both weights", inChrome, async () => {
  face = "";
  const { stand } = await standOn(both, saying("Pine Desk", { kicker: "iyi geziler", lang: "tr" }));
  assert.equal(stand.sans, PLAIN.sans);
  assert.equal(stand.mono, familiesFor("mono", { whole: WITH_ALL }));
  // An address keeps its small letters there.
  assert.equal((await standOn(both, saying("Pine Desk", { kicker: "pine.app/iyi", lang: "tr" }))).stand.mono, PLAIN.mono);
});

test("the address on the closing card is judged in the type of the look", inChrome, async () => {
  face = "";
  for (const [look, kind] of [["launch", "mono"], ["aurora", "sans"], ["journal", "serif"]]) {
    const { stand } = await standOn(both, { look, clips: [{ type: "headline", title: "Pine Desk" }, { site: "\u015bwie\u017co.example" }] });
    for (const one of ["sans", "mono", "serif"]) assert.equal(stand[one] === PLAIN[one], one !== kind, `${look} ${one}`);
  }
});

test("a host is shown as a browser shows it, and a label that can be read as another site's in its coded form", () => {
  const shown = (name) => shownHost(new URL(`https://${name}/`).hostname);
  for (const name of ["\u015fekerleme.com", "b\u00fccher.example", "\u043f\u0440\u0438\u043c\u0435\u0440.example", "\u30ae\u30d5\u30c8shop.example", "acme-notes.example", "127.0.0.1", "[::1]"]) assert.equal(shown(name), name);
  // A Cyrillic a in acme, a Greek omicron in notes.
  assert.equal(shown("\u0430cme.example"), "xn--cme-5cd.example");
  assert.equal(shown("n\u03bftes.\u015fekerleme.com"), `${new URL("https://n\u03bftes.com").hostname.split(".")[0]}.\u015fekerleme.com`);
  // Wholly of Cyrillic letters that look like Latin ones, which stands in its
  // letters where the host ends as one in Cyrillic does; a sign like a slash.
  assert.equal(shown("\u0430\u0440\u0440\u04cf\u0435.com"), "xn--80ak6aa92e.com");
  assert.equal(shown("\u0441\u0443\u0445\u043e.ru"), "\u0441\u0443\u0445\u043e.ru");
  assert.equal(shown("acme.com\u2044login.example"), new URL("https://acme.com\u2044login.example").hostname);
  // One script of the ones in everyday use alone, or Chinese signs with those of
  // Japanese or of Korean, with the letters a to z or without; Chrome decodes
  // no other mix, nor a script that few write.
  for (const name of ["\u5f97\u97f3\u8336", "\u4eba\u3005\u306e\u30d1\u30f3", "acme\u30d1\u30f3\u5c71", "acme\ud55c\uae00", "\u5927\u5c71\ud55c\uae00", "\u0445\u043b\u0435\u0431", "\u0e17\u0e2d\u0e0712", "\u092a\u093e\u0928\u0940"]) assert.equal(shown(`${name}.example`), `${name}.example`);
  for (const name of ["\u03b1\u0431", "\u91d1\u0431", "acme\u0e17\u0e2d\u0e07", "\u30ab\u30d5\u30a7\ud55c\uae00", "caf\u00e9\u91d1\u8272", "\u015feker\u30d1\u30f3", "\u3105\u3106", "\u13e3\u13b3\u13a9"]) assert.match(shown(`${name}.example`), /^xn--/, name);
  // Coded forms that stand for no name stay.
  assert.deepEqual(["xn--a.example", "", null].map(shownHost), ["xn--a.example", "", ""]);
});

const noteOf = (what) => `The fonts of this computer ${what}, and the film's typefaces do not have these letters: install a font that has, such as Noto Sans, and render again.`;
const VIETNAMESE = ["DejaVu Sans Mono", "Liberation Mono", "Liberation Sans"];
// Liberation has the letters of Vietnamese from its version 2 on: Ubuntu 22.04
// has version 1, where nothing can be put first and the note says so.
const hasLetter = (family, letter) => String(spawnSync("fc-list", [`${family}:charset=${letter.codePointAt(0).toString(16)}`, "file"], { encoding: "utf8" }).stdout || "").trim() !== "";
test("the family that draws the letters best goes first: a Vietnamese label on a computer whose monospace has no place for a second accent", on(...VIETNAMESE), async () => {
  face = "";
  const { stand, notes } = await standOn(computerWith(...VIETNAMESE), saying("Pine Desk", { kicker: "\u0110\u01b0\u1eddng ph\u1ed1 Hu\u1ebf" }));
  assert.equal(stand.sans, PLAIN.sans);
  if (!hasLetter("Liberation Mono", "\u1ebf")) {
    assert.equal(stand.mono, PLAIN.mono);
    assert.deepEqual(notes, [noteOf("set the accent of \u1ed0 \u1ebe beside the letter")]);
    return;
  }
  assert.match(stand.mono, /^"Liberation Mono",/);
  assert.deepEqual(notes, []);
  // This one comes apart in the bold face alone.
  assert.notEqual((await standOn(computerWith(...VIETNAMESE), saying("k\u1ec9"))).stand.sans, PLAIN.sans);
});

test("no family goes before the computer's first font where it would mend nothing", inChrome, async () => {
  face = "";
  // The wide letters of Japanese are signs of their own, not letters of a word.
  const wide = await withoutChrome(() => standOn(both, saying("Pine Desk\u306e\u65b0\uff21\uff29")));
  assert.match(wide.stand.sans, /^system-ui,/);
  assert.equal((await standOn(computerWith(JAPANESE), saying("K\u0131sa \u015fark\u0131"))).stand.sans, PLAIN.sans);
});

test("where no font of the computer has a letter, or sets its accent over it, one note names the letters the film shows and what to install", inChrome, async () => {
  face = "";
  const alone = computerWith(JAPANESE);
  for (const [title, what] of [["Nic \u015bwie\u017co", "set the accent of \u015b \u017c beside the letter"], ["\u0218tiin\u021b\u0103 \u0219i art\u0103", "have no shape for \u0218 \u021b \u0219"],
    ["\u0141\u00f3d\u017a", "have no shape for \u0141 and set the accent of \u017a beside the letter"], ["K\u0131sa \u015fiir", "have no shape for \u0131 \u015f"]]) {
    const { notes } = await standOn(alone, saying(title));
    assert.deepEqual(notes, [noteOf(what)], title);
  }
  // The brand's own words are on the stills alone.
  const brand = { name: "Nic \u015bwie\u017co", fonts: {} };
  assert.deepEqual((await standOn(alone, { ...saying("Pine Desk"), brand })).notes, []);
  assert.equal((await standOn(alone, { ...saying("Pine Desk"), brand }, { stills: true })).notes.length, 1);
});

test("the accents that stand before a Greek capital by right are not taken for a fault", on("Noto Sans"), async () => {
  face = "";
  const { stand, notes } = await standOn(computerWith("Noto Sans"), saying("\u1f8d\u03b4\u03b7\u03c2 \u03ba\u03b1\u1f76 \u1f2d\u03bb\u03b9\u03bf\u03c2 \u1f4d\u03c2"));
  assert.deepEqual(stand, PLAIN);
  assert.deepEqual(notes, []);
});

test("a letter as wide and as high as the box of a missing one is not taken for it", on("Noto Sans Mono"), async () => {
  face = "";
  const { stand, notes } = await standOn(computerWith("Noto Sans Mono"), saying("\u0395\u0396\u03a3 \u0415"));
  assert.deepEqual(stand, PLAIN);
  assert.deepEqual(notes, []);
});

test("a font that is there already is not named as one to install", on("Noto Sans"), async () => {
  face = "";
  // A letter of 2024, which that font may come to have.
  const { notes } = await standOn(computerWith("Noto Sans"), saying("\u1c89"));
  for (const note of notes) assert.equal(note, "The fonts of this computer have no shape for \u1c89, and the film's typefaces do not have it.");
});

// ─── signs with a stroke, and emoji ────────────────────────────────────────
// Noto Sans has the stroke of a ≯ and no place for it, so the sign came as > and
// / where that is the computer's first font, and Liberation Sans from its
// version 2 on.
for (const [first, name] of [["Noto Sans", "NotoSans-Bold"], ["Liberation Sans", "LiberationSans-Bold"]]) {
  test(`a sign with a stroke through it comes in one piece out of a font that has it so, and the words keep theirs: ${first}`, on(first, "DejaVu Sans"), async () => {
    face = "";
    const conf = computerWith(first, "DejaVu Sans");
    const given = saying("3 \u226f 5 and 5 \u226f 7", { kicker: "a \u226f b" });
    const { stand, notes } = await standOn(conf, given);
    assert.deepEqual(notes, []);
    // Without the stroke the font leaves the sign to another by itself.
    if (!hasLetter(first, "\u0338")) return assert.deepEqual(stand, PLAIN);
    for (const kind of ["sans", "mono"]) assert.equal(stand[kind], `"launch-film 226f in ${kind}",${PLAIN[kind]}`);
    assert.equal(stand.serif, PLAIN.serif);
    await onComputer(conf, async () => {
      const [page] = await filmPages(film(given));
      assert.deepEqual(await countsIn(page), { "DejaVuSans-Bold": 2, [name]: "3 5 and 5 7".length + 2 });
    });
  });
}

test("a stroke by itself or over a letter is no sign of its own: no letter comes out of another font for it, and no note names it", on("Noto Sans", "DejaVu Sans"), async () => {
  face = "";
  const { stand, notes } = await standOn(computerWith("Noto Sans", "DejaVu Sans"), saying("a\u0338bc \u0338"));
  assert.equal(stand.faces, "");
  assert.deepEqual(notes, []);
});

test("a sign with a stroke stays as it is where the computer's first font has it in one piece, and Chrome is asked about no other sign", on("DejaVu Sans", "DejaVu Serif"), async () => {
  face = "";
  // The \u2224 of the second reaches further out than its bar, as one glyph.
  for (const [family, title] of [["DejaVu Sans", "Busy \u2260 done"], ["DejaVu Serif", "a \u2224 b"]]) {
    assert.deepEqual(await standOn(computerWith(family), saying(title)), { stand: PLAIN, notes: [] }, title);
  }
  await withoutChrome(async () => {
    assert.deepEqual((await standOn(computerWith("DejaVu Sans"), saying("3 \u2265 2, a \u00b1 b, 4 / 5 = 80%"))).stand, PLAIN);
  });
});

test("where no font of the computer has a sign with a stroke in one piece, or at all, one note names it and what to install", on("Noto Sans", "Liberation Sans"), async () => {
  face = "";
  for (const [families, title, what] of [
    [["Noto Sans"], "3 \u226f 5", "set the stroke of \u226f beside the sign, and the film's typefaces do not have it"],
    [["Liberation Sans"], "A \u22ac B", "have no shape for \u22ac, and the film's typefaces do not have it"],
    [["Noto Sans", "Liberation Sans"], "A \u22ac B, 3 \u226f 5", "have no shape for \u22ac and set the stroke of \u226f beside the sign, and the film's typefaces do not have these signs"],
  ]) {
    const { stand, notes } = await standOn(computerWith(...families), saying(title));
    assert.deepEqual([stand.sans, stand.faces], [PLAIN.sans, ""], title);
    assert.deepEqual(notes, [`The fonts of this computer ${what}: install a font that has, such as DejaVu Sans, and render again.`]);
  }
});

test("a sign that needs another font in one weight alone keeps its own in the other", on("Noto Sans", "DejaVu Sans"), async () => {
  face = "";
  // Noto Sans with the bold letters of DejaVu Sans.
  const odd = withRules(computerWith("Noto Sans", "DejaVu Sans"), "bold-of-another", `<match target="scan"><test name="family"><string>Noto Sans</string></test><test name="weight" compare="more"><const>medium</const></test><edit name="family" mode="assign"><string>Another</string></edit></match>
<match target="scan"><test name="family"><string>DejaVu Sans</string></test><test name="weight" compare="more"><const>medium</const></test><edit name="family" mode="assign"><string>Noto Sans</string></edit></match>`);
  const given = saying("3 \u226f 5");
  const { stand } = await standOn(odd, given);
  assert.match(stand.faces, /local\("DejaVuSans"\);font-weight:1 599;/);
  assert.match(stand.faces, /local\("DejaVuSans-Bold"\);font-weight:600 1000;/);
  await onComputer(odd, async () => {
    const [page] = await filmPages(film(given));
    assert.deepEqual(await titleFonts(page), ["DejaVuSans-Bold"]);
  });
});

// Noto Sans Math has every such sign, in a regular face alone, and comes with
// Noto's other fonts. Chrome makes a bold sign of a face that is said to be
// regular, and draws one said to be bold as it is, thin among bold words.
test("a sign with a stroke comes out of Noto Sans Math where no better family has it, as a face for the regular weight alone", on("Noto Sans", "Noto Sans Math"), async () => {
  face = "";
  const conf = computerWith("Noto Sans", "Noto Sans Math");
  const { stand, notes } = await standOn(conf, saying("3 \u226f 5"));
  assert.deepEqual(notes, []);
  assert.deepEqual(stand.faces.match(/local\([^)]*\);font-weight:[^;]*/g), ['local("NotoSansMath-Regular");font-weight:1 599']);
  await onComputer(conf, async () => {
    const [page] = await filmPages(film(saying("3 \u226f 5")));
    assert.deepEqual(await countsIn(page), { "NotoSans-Bold": 4, "NotoSansMath-Regular": 1 });
  });
});

// macOS and Windows have the signs in families of their own. Fonts of this
// computer stand under the names of those: DejaVu Sans Mono, which Menlo was
// made from and which has as few of the signs, and Noto Sans Math with all of
// them in a regular face, called Apple Symbols without its Latin letters, as a
// font for signs can come. What the systems' own fonts draw is seen there alone.

// The font `font` with the table `tag` written anew behind all else: `write` is
// given the old one.
function withTable(font, tag, write) {
  const entry = [...Array(font.readUInt16BE(4)).keys()].map((i) => 12 + 16 * i).find((at) => font.toString("latin1", at, at + 4) === tag);
  const table = write(font.subarray(font.readUInt32BE(entry + 8)));
  const fresh = Buffer.concat([font, table]);
  fresh.writeUInt32BE(font.length, entry + 8);
  fresh.writeUInt32BE(table.length, entry + 12);
  return fresh;
}
// The font as one of the family `name`: each of its names keeps its number but
// the family's own, 1.
const renamed = (font, name) => withTable(font, "name", (table) => {
  const names = [...Array(table.readUInt16BE(2)).keys()].map((i) => 6 + 12 * i)
    .filter((at) => table.readUInt16BE(at) === 3 && table.readUInt16BE(at + 4) === 0x409 && table.readUInt16BE(at + 6) <= 6)
    .map((at) => {
      const [id, size, from] = [6, 8, 10].map((more) => table.readUInt16BE(at + more));
      const text = table.subarray(table.readUInt16BE(4) + from).subarray(0, size);
      return { id, text: id === 1 ? Buffer.from(name, "utf16le").swap16() : text };
    });
  const head = Buffer.alloc(6 + 12 * names.length);
  [0, names.length, head.length].forEach((value, i) => head.writeUInt16BE(value, 2 * i));
  let from = 0;
  names.forEach(({ id, text }, i) => {
    [3, 1, 0x409, id, text.length, from].forEach((value, k) => head.writeUInt16BE(value, 6 + 12 * i + 2 * k));
    from += text.length;
  });
  return Buffer.concat([head, ...names.map(({ text }) => text)]);
});
// The font without the letters up to U+007F, by its list of characters for all of
// Unicode (platform 3, encoding 10, format 12).
const withoutLatin = (font) => withTable(font, "cmap", (table) => {
  const entry = [...Array(table.readUInt16BE(2)).keys()].map((i) => 4 + 8 * i).find((at) => table.readUInt32BE(at) === 0x3000a);
  const list = table.subarray(table.readUInt32BE(entry + 4));
  const groups = [...Array(list.readUInt32BE(12)).keys()].map((i) => [0, 4, 8].map((more) => list.readUInt32BE(16 + 12 * i + more)))
    .filter(([, last]) => last > 0x7f)
    .map(([start, last, glyph]) => (start > 0x7f ? [start, last, glyph] : [0x80, last, glyph + 0x80 - start]));
  const fresh = Buffer.alloc(28 + 12 * groups.length);
  [0, 1, 3, 10, 0, 12, 12].forEach((value, i) => fresh.writeUInt16BE(value, 2 * i));
  [16 + 12 * groups.length, 0, groups.length, ...groups.flat()].forEach((value, i) => fresh.writeUInt32BE(value, 16 + 4 * i));
  return fresh;
});
const calledAnew = (font, name) => renamed(name === "Apple Symbols" ? withoutLatin(font) : font, name);
// The computer with these families, some of them under another name.
function computerCalling(first, others) {
  const conf = computerWith(first, ...Object.keys(others));
  const folder = path.join(FILES, [first, ...Object.values(others)].join(" "));
  fs.mkdirSync(folder, { recursive: true });
  for (const family of [first, ...Object.keys(others)]) {
    for (const file of new Set(["regular", "bold"].map((weight) => fontFile(family, weight)).filter(Boolean))) {
      fs.writeFileSync(path.join(folder, path.basename(file)), others[family] ? calledAnew(fs.readFileSync(file), others[family]) : fs.readFileSync(file));
    }
  }
  const own = path.join(folder, "fonts.conf");
  fs.writeFileSync(own, fs.readFileSync(conf, "utf8").replace(/<dir>.*<\/dir><cachedir>.*<\/cachedir>/, `<dir>${folder}</dir><cachedir>${folder}/cache</cachedir>`));
  return own;
}
for (const [where, first, others, sign, faces] of [
  ["Menlo on macOS", "Noto Sans", { "DejaVu Sans Mono": "Menlo", "Noto Sans Math": "Apple Symbols" }, "\u226f", ["DejaVuSansMono", "DejaVuSansMono-Bold"]],
  ["Apple Symbols on macOS, where Menlo lacks it", "DejaVu Sans Mono", { "Noto Sans Math": "Apple Symbols" }, "\u22ac", ["NotoSansMath-Regular"]],
  ["Segoe UI Symbol on Windows", "Noto Sans", { "Noto Sans Math": "Segoe UI Symbol" }, "\u226f", ["NotoSansMath-Regular"]],
]) {
  test(`a sign with a stroke comes in one piece out of ${where}`, on(first, ...Object.keys(others)), async () => {
    face = "";
    const conf = computerCalling(first, others);
    const title = `3 ${sign} 5`;
    const { stand, notes } = await standOn(conf, saying(title));
    assert.deepEqual(notes, []);
    assert.deepEqual([...stand.faces.matchAll(/local\("([^"]*)"\)/g)].map(([, name]) => name), faces);
    await onComputer(conf, async () => {
      const [page] = await filmPages(film(saying(title)));
      const counts = await countsIn(page);
      assert.equal(counts[faces.at(-1)], 1, JSON.stringify(counts));
      assert.equal(Object.keys(counts).length, 2, JSON.stringify(counts));
    });
  });
}

// Chrome chooses the weight for a family as a whole. With both signs in one
// family, whose bold rule is that of the \u2260 alone, a bold \u226f came apart.
test("signs with a stroke that come out of different fonts are whole in both weights", on("Noto Sans", "Liberation Sans", "Noto Sans Math"), async () => {
  face = "";
  const conf = computerWith("Noto Sans", "Liberation Sans", "Noto Sans Math");
  const [title, kicker] = ["1 \u2260 2, 3 \u226f 5", "a \u2260 b \u226f c"];
  assert.deepEqual((await standOn(conf, saying(title, { kicker }))).notes, []);
  await onComputer(conf, async () => {
    const [page] = await filmPages(film(saying(title, { kicker })));
    assert.deepEqual(await countsIn(page), { "NotoSans-Bold": title.length - 2, "LiberationSans-Bold": 1, "NotoSansMath-Regular": 1 });
    const label = await countsIn(page, ".label");
    assert.equal(label["NotoSans-Regular"], kicker.length - 2, JSON.stringify(label));
  });
});

test("a sign written as two characters comes in one piece too, and no other letter with the stroke does", on("Noto Sans", "DejaVu Sans"), async () => {
  face = "";
  const conf = computerWith("Noto Sans", "DejaVu Sans");
  const given = saying("3 >\u0338 5, a > b, a\u0338");
  assert.deepEqual((await standOn(conf, given)).notes, []);
  await onComputer(conf, async () => {
    const [page] = await filmPages(film(given));
    assert.equal((await countsIn(page))["DejaVuSans-Bold"], 1);
  });
});

// Between words from right to left Chrome drew the two characters as a sign that
// pointed the other way, and a font that has the one need not have the stroke.
test("a sign written as two characters makes the pages the one character makes, in every place of a film and of its stills", { skip: noChrome, timeout: 240_000 }, async () => {
  face = "";
  const pagesWith = async (sign) => {
    const file = film({ lang: "he", brand: { name: `Pine ${sign} Desk`, description: `Notes ${sign} mail`, fonts: {} }, clips: [
      { type: "headline", title: `\u05d0\u05d1 ${sign} \u05d2\u05d3`, text: `3 ${sign} 5`, kicker: `a ${sign} b` },
      { type: "checklist", title: `*3 ${sign} 5*`, items: [`\u05d0\u05d1 ${sign} 5`, `a${sign}b.example`] },
      { type: "code", title: "Pine Desk", code: `if (a ${sign} b) {` }, { site: `a${sign}b.example` }] });
    return [...(await filmPages(file)), ...(await stillPages(file))].map((page) => page.html);
  };
  const [one, two] = [await pagesWith("\u226f"), await pagesWith(">\u0338")];
  assert.ok(one.length >= 6, `${one.length} pages`);
  one.forEach((html, i) => assert.equal(two[i], html, `page ${i}`));
});

// Whether two signs of a font look alike, for each of some pairs of [sign, dir],
// where `dir` is the way the words round it run.
async function lookAlike(conf, { css = "", family }, pairs) {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), `<!doctype html><meta charset="utf-8"><style>${css}</style><canvas width="300" height="260"></canvas>`);
  const browser = await onComputer(conf, () => launch({ W: 400, H: 300 }));
  try {
    const { page } = await openPage(browser, dir, { W: 400, H: 300 });
    return await chrome.evaluate(page, `(async () => {
      const [pen, font, pairs] = [document.querySelector("canvas").getContext("2d", { willReadFrequently: true }), ${JSON.stringify(`700 160px ${family}`)}, ${JSON.stringify(pairs)}];
      await document.fonts.load(font, pairs.flat(2).join(""));
      const drawn = ([sign, dir]) => {
        pen.clearRect(0, 0, 300, 260);
        Object.assign(pen, { font, textAlign: "center", direction: dir }).fillText(sign, 150, 190);
        return pen.getImageData(0, 0, 300, 260).data.join();
      };
      return pairs.map(([one, other]) => drawn(one) === drawn(other));
    })()`);
  } finally {
    browser.close();
  }
}
test("between words from right to left a sign with a stroke is drawn as its mirror image, as Chrome does with any font", on("Noto Sans", "DejaVu Sans"), async () => {
  face = "";
  const conf = computerWith("Noto Sans", "DejaVu Sans");
  const { stand } = await standOn(conf, saying("3 \u226f 5"));
  const drawn = { css: stand.faces, family: '"launch-film 226f in sans","Noto Sans"' };
  assert.deepEqual(await lookAlike(conf, drawn, [[["\u226f", "rtl"], ["\u226e", "ltr"]], [["\u226f", "ltr"], ["\u226e", "ltr"]]]), [true, false]);
});

test("each sign with a stroke is known with the mirror image Chrome draws for it", on("DejaVu Sans"), async () => {
  const signs = onlyStruck(String.fromCodePoint(...Array.from({ length: 0x970 }, (none, i) => 0x2190 + i)));
  assert.equal(signs.length, 44);
  // DejaVu Sans has no mirror image of \u2224. Noto Sans Math has it, and turns
  // the stroke of the signs that have none round too.
  for (const [family, some] of [["DejaVu Sans", signs.filter((sign) => sign !== "\u2224")], ["Noto Sans Math", signs.filter((sign) => sign === "\u2224" || mirrorOf(sign))]]) {
    const conf = computerWith(family);
    if (!conf) continue;
    const alike = await lookAlike(conf, { family: `"${family}"` }, some.map((sign) => [[sign, "rtl"], [mirrorOf(sign) || sign, "ltr"]]));
    assert.deepEqual(some.filter((sign, i) => !alike[i]), [], family);
  }
});

test("a sign with a stroke is taken from a family that has it itself, as one glyph", on("Liberation Sans", "Noto Sans", "Noto Serif", "DejaVu Sans"), async () => {
  face = "";
  // Noto Sans has no \u2270, nor has the font a page's words come in without one,
  // so Chrome takes one of its own for it, the regular DejaVu Sans for bold words.
  if (hasLetter("Liberation Sans", "\u0338")) {
    const conf = withRules(computerWith("Liberation Sans", "Noto Sans", "Noto Serif", "DejaVu Sans"), "with-a-serif", goesBefore("Times New Roman", "Noto Serif"));
    const { stand } = await standOn(conf, saying("3 \u2270 5"));
    assert.deepEqual(stand.faces.match(/local\([^)]*\);font-weight:[^;]*/g).slice(0, 2), ['local("DejaVuSans");font-weight:1 599', 'local("DejaVuSans-Bold");font-weight:600 1000']);
  }
});

// The plain sign of a \u2270 comes out of the wide font, which has no \u2270 itself,
// and the stroke reaches no further than that one's ink.
test("a sign with a stroke is seen to come apart where its plain sign is of another font, as wide as a sign of Japanese", on(JAPANESE, "Liberation Sans", "Noto Sans Math"), async () => {
  face = "";
  if (!hasLetter("Liberation Sans", "\u0338")) return;
  const given = { lang: "ja", ...saying("\u901f\u5ea6 \u2270 \u57fa\u6e96") };
  // Arial is in the lists, and Liberation Sans stands for it on most computers.
  const [without, conf] = [[], ["Noto Sans Math"]].map((more, i) => withRules(computerWith(JAPANESE, "Liberation Sans", ...more), `arial-${i}`, goesBefore("Arial", "Liberation Sans")));
  assert.deepEqual((await standOn(without, given)).notes, ["The fonts of this computer set the stroke of \u2270 beside the sign, and the film's typefaces do not have it: install a font that has, such as DejaVu Sans, and render again."]);
  assert.deepEqual((await standOn(conf, given)).notes, []);
  await onComputer(conf, async () => {
    const [page] = await filmPages(film(given));
    assert.equal((await countsIn(page))["NotoSansMath-Regular"], 1);
  });
});

test("a sign that a font puts together well out of two glyphs is not taken from it, as a face for the sign alone would have none", on("Noto Sans", "DejaVu Serif", "DejaVu Sans"), async () => {
  face = "";
  const { stand, notes } = await standOn(computerWith("Noto Sans", "DejaVu Serif", "DejaVu Sans"), { look: "journal", clips: [{ type: "headline", title: "Pine Desk" }, { site: "a\u226fb.example" }] });
  assert.deepEqual(notes, []);
  assert.match(stand.serif, /^"launch-film 226f in serif",/);
  assert.deepEqual(stand.faces.match(/local\([^)]*\)/g), ['local("DejaVuSans")', 'local("DejaVuSans-Bold")']);
});

test("a sign that no font has in one kind of type and that comes apart in another is named once", on("Liberation Sans", JAPANESE), async () => {
  face = "";
  if (!hasLetter("Liberation Sans", "\u0338")) return;
  const conf = withRules(computerWith("Liberation Sans", JAPANESE), "japanese-mono", goesBefore("monospace", JAPANESE));
  const { notes } = await standOn(conf, saying("3 \u2270 5", { kicker: "a \u2270 b" }));
  assert.deepEqual(notes, ["The fonts of this computer have no shape for \u2270, and the film's typefaces do not have it: install a font that has, such as DejaVu Sans, and render again."]);
});

test("a font whose name holds signs that mean something in CSS gives no face", on("Noto Sans", "DejaVu Sans"), async () => {
  face = "";
  const conf = computerWith("Noto Sans");
  const [was, odd] = ["DejaVuSans", 'Deja");}*{'];
  const font = fs.readFileSync(fontFile("DejaVu Sans", "regular"));
  for (const as of [(name) => Buffer.from(name, "latin1"), (name) => Buffer.from(name, "utf16le").swap16()]) {
    for (let at = font.indexOf(as(was)); at >= 0; at = font.indexOf(as(was), at)) as(odd).copy(font, at);
  }
  const fonts = path.join(FILES, "odd");
  fs.mkdirSync(fonts, { recursive: true });
  fs.writeFileSync(path.join(fonts, "odd.ttf"), font);
  const { stand, notes } = await standOn(withRules(conf, "odd-name", `<dir>${fonts}</dir>`), saying("3 \u226f 5"));
  assert.equal(stand.faces, "");
  assert.deepEqual(notes, ["The fonts of this computer set the stroke of \u226f beside the sign, and the film's typefaces do not have it."]);
});

// Letters that join have no type of one width, so labels beside them come in
// that of the other words.
test("the labels of a page whose letters join are judged in the type of its words", on("Noto Sans", "Noto Sans Arabic", "DejaVu Sans"), async () => {
  face = "";
  const conf = computerWith("Noto Sans", "Noto Sans Arabic", "DejaVu Sans");
  const given = { lang: "ar", ...saying("\u062f\u0641\u062a\u0631", { kicker: "a \u226f b" }) };
  const { stand, notes } = await standOn(conf, given);
  assert.deepEqual(notes, []);
  assert.match(stand.sans, /^"launch-film 226f in sans",/);
  assert.match(stand.mono, /^monospace,/);
  await onComputer(conf, async () => {
    const [page] = await filmPages(film(given));
    assert.deepEqual(await countsIn(page, ".label"), { DejaVuSans: 1, "NotoSans-Regular": 4 });
  });
});

test("an emoji that DejaVu Sans has without color leaves the letters to another whole font where the computer's first one fails", on(JAPANESE, "DejaVu Sans", "Liberation Sans"), async () => {
  face = "";
  const { stand } = await standOn(computerWith(JAPANESE, "DejaVu Sans", "Liberation Sans"), saying("\u0130\u011fde \u015eerbeti \u26a1"));
  assert.match(stand.sans, /^"Liberation Sans","Noto Sans","Arial",system-ui,/);
});

test("a family whose emoji have no color stands in no list of a film that shows one of them, and goes first only where it draws the letters best", on(...VIETNAMESE), async () => {
  face = "";
  // One of each range those families have.
  for (const emoji of ["\u25fd", "\u2614", "\u264c", "\u267f", "\u2693", "\u26a1", "\u26aa", "\u{1f0cf}", "\u{1f313}", "\u{1f42d}", "\u{1f431}", "\u{1f435}", "\u{1f63b}", "\u{1f643}"]) {
    for (const kind of ["sans", "mono"]) {
      assert.doesNotMatch(familiesFor(kind, { whole: "Liberation Mono", text: `Ph\u1ed1 ${emoji}` }), /DejaVu/, `${kind} ${emoji}`);
    }
    assert.match(familiesFor("mono", { whole: "DejaVu Sans Mono", text: emoji }), /^"DejaVu Sans Mono","Noto Sans Mono","Liberation Mono","Courier New","Noto Sans","Liberation Sans","Arial",monospace$/, emoji);
  }
  // A star or a tick has no color of its own.
  assert.match(familiesFor("sans", { whole: "Noto Sans", text: "\u2605 \u2713" }), /DejaVu/);
  const { stand } = await standOn(computerWith(...VIETNAMESE), saying("Pine Desk", { kicker: "Ph\u1ed1 Hu\u1ebf \u{1f63b}" }));
  assert.doesNotMatch(stand.mono, /DejaVu/);
  if (hasLetter("Liberation Mono", "\u1ebf")) assert.match(stand.mono, /^"Liberation Mono",/);
});

// Each field of each scene says a word of its own, in small letters, and the
// page is asked in which type it draws it, and in what case.
test("the words of every scene are judged in the type and the case the scene draws them in", { skip: noChrome, timeout: 240_000 }, async () => {
  const lists = { sans: "Drawn A", mono: "Drawn B", serif: "Drawn C" };
  const stand = { ...PLAIN, ...lists };
  const fonts = { css: "", head: "P", body: "P", label: "P", weight: {}, stand };
  let count = 0;
  const word = () => `iyi${String.fromCharCode(...[...String(++count).padStart(3, "0")].map((digit) => 97 + Number(digit)))}`;
  const itemOf = (item) => (Array.isArray(item) ? word() : Object.fromEntries(Object.entries(item).map(([key, kind]) =>
    [key, Array.isArray(kind) ? word() : kind === "pct" ? 50 : kind === "bool" ? true : kind === "icon" ? "leaf" : [word(), word()]])));
  const sceneOf = (type, { need = {}, items, item }) => ({ type, lang: "tr", kicker: word(), title: word(), text: word(), stamp: word(), source: word(),
    value: type === "progress" ? "3/5" : type === "point" ? "3" : word(), code: word(), icon: "leaf", percent: 50, score: 4, points: [1, 2, 3],
    ...(need.pros ? { pros: [word(), word()], cons: [word(), word()] } : {}), ...(items ? { items: Array.from({ length: Math.max(2, items[0]) }, () => itemOf(item)).slice(0, items[1]) } : {}) });
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html>");
  const browser = await launch({ W: 1920, H: 1080 });
  try {
    const { page } = await openPage(browser, dir, { W: 1920, H: 1080 });
    // Every piece of text of a page, with the type and the case it comes in.
    const texts = async (html) => {
      const drawn = html.replace(/<script[\s\S]*?<\/script>/g, "");
      return chrome.evaluate(page, `(() => {
        document.documentElement.innerHTML = ${JSON.stringify(drawn)};
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const found = [];
        while (walk.nextNode()) {
          const style = getComputedStyle(walk.currentNode.parentElement);
          for (const [word] of walk.currentNode.data.matchAll(/iyi[a-z]+/g)) {
            found.push([style.fontFamily, style.textTransform === "uppercase" ? word.toLocaleUpperCase("tr") : word]);
          }
        }
        return found;
      })()`);
    };
    for (const [type, def] of Object.entries(TYPES)) {
      for (const [look, portrait, joined] of [["launch", false], ["gridline", true], ["journal", false], ["launch", false, true]]) {
        const { scene, problems } = parseScene(sceneOf(type, def), { look, portrait });
        assert.deepEqual(problems, [], type);
        // A word in Arabic letters beside its own.
        if (joined) scene[scene.kicker ? "kicker" : "title"] += " \u062f\u0641\u062a\u0631";
        const words = wordsByKind(scene, { joined });
        const html = sceneHtml(scene, { fonts: joined ? { ...fonts, stand: { ...stand, rtl: true } } : fonts, seconds: 4, icon: iconSvg }).html;
        assert.equal(/<body class="[^"]* joined"/.test(html), Boolean(joined), type);
        for (const [family, drawn] of await texts(html)) {
          const kind = Object.keys(lists).find((one) => family.includes(lists[one]));
          assert.ok((words[kind] || []).some((text) => text.includes(drawn)), `${type} in ${look}: ${drawn} in ${family}`);
        }
      }
    }
    for (const look of Object.keys(LOOKS)) {
      const html = logoHtml({ style: look, brand: {}, mark: { file: "mark.png", w: 400, h: 100 }, ground: "#FFFFFF", site: "iyia.example", lang: "tr" }, { fonts, seconds: 3, icon: iconSvg }).html;
      const [[family, drawn]] = await texts(html);
      assert.ok(family.includes(lists[addressKind(look)]) && drawn === "iyia", `${look}: ${drawn} in ${family}`);
    }
  } finally {
    browser.close();
  }
});

// ─── one list for a film ───────────────────────────────────────────────────
// The three lists of a page.
const listsOf = (html) => /--sans:[^}]*(?=\})/.exec(html)[0];
test("every page of a film and of its stills asks for the same families, by the scripts their words hold", { skip: !available() && "ffmpeg not found" }, async () => {
  face = "";
  const file = film({ look: "journal", brand: { name: "\u0e42\u0e15\u0e4a\u0e30\u0e44\u0e21\u0e49\u0e2a\u0e19" }, clips: [{ type: "opener", title: "Pine Desk", text: "\u62ab\u7d22" }, { type: "headline", title: "\u062f\u0641\u062a\u0631" }, { type: "bigword", title: "Plain" }, { type: "code", code: "npm i" }] });
  const pages = [...await filmPages(file), ...await stillPages(file), ...await filmPages(file)];
  assert.ok(pages.length >= 8, `${pages.length} pages`);
  assert.equal(new Set(pages.map(({ html }) => listsOf(html))).size, 1);
  const lists = listsOf(pages[0].html);
  assert.match(lists, /--sans:system-ui,-apple-system,"Noto Sans Arabic",.*"Noto Sans Thai",.*"Noto Sans CJK SC",.*sans-serif;--mono:monospace,"Noto Sans Arabic",.*;--serif:serif,"Noto Sans Arabic"/);
});

test("no page names a family of the computer's but through the lists", () => {
  for (const name of ["motion.js", "types.js"]) {
    const text = fs.readFileSync(path.join(__dirname, "..", "src", name), "utf8");
    assert.doesNotMatch(text, /system-ui|sans-serif|monospace|Segoe|Arial/, name);
    // The quotation mark of a quote is one sign, drawn as a figure.
    assert.equal((text.replace(/.*\.qm\{.*/g, "").match(/font-family:[^;}]*(?<!var\(--(?:sans|mono|serif)\))(?=[;}])/g) || []).length, 0, name);
  }
});

test("a film with plain letters asks for the families it always asked for", () => {
  assert.equal(PLAIN.sans, "system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif");
  assert.equal(PLAIN.mono, "monospace");
  assert.equal(PLAIN.serif, "serif");
});

// ─── Japanese, Chinese and Korean ──────────────────────────────────────────
test("the language a film gives says whose signs come first, and its words where it gives none", () => {
  const first = (said, langs = [], brand = "") => cjkFor({ said, brand, langs });
  assert.deepEqual(first("\u677e\u306e\u673a"), ["ja"]);
  assert.deepEqual(first("\u8fd9\u4e2a\u9875\u9762"), ["zh-Hans"]);
  assert.deepEqual(first("\u9019\u500b\u9801\u9762"), ["zh-Hant"]);
  assert.deepEqual(first("\uc18c\ub098\ubb34"), ["ko"]);
  assert.deepEqual(first("\u677e\u6728", ["en", "ja"]), ["ja", "zh-Hans"]);
  assert.deepEqual(first("\u677e\u6728", ["zh-TW"]), ["zh-Hant", "zh-Hans"]);
  assert.deepEqual(first("\u677e\u6728", ["zh"]), ["zh-Hans"]);
  // A Chinese film of a firm whose own words are Japanese.
  assert.deepEqual(first("\u8fd9\u4e2a", [], "\u677e\u306e\u673a"), ["zh-Hans", "ja"]);
  assert.deepEqual(first("Pine Desk", ["ja"]), []);
  // Names of shops: signs only one of the two writings has tell it, the greater
  // number of them, as 昇 stands in names of both.
  // \u7740 is in Simplified ones and in those of Hong Kong.
  for (const name of ["\u8c93\u982d\u9df9\u66f8\u5c4b", "\u6771\u9580\u66f8\u5e97", "\u9eb5\u5305\u574a", "\u862d\u5dde\u62c9\u9eb5", "\u8ddf\u7740\u8c93\u982d\u9df9"]) assert.deepEqual(first(name), ["zh-Hant"], name);
  for (const name of ["\u732b\u5934\u9e70\u4e66\u5c4b", "\u4e1c\u95e8\u4e66\u5e97", "\u9762\u5305\u574a", "\u6607\u817e\u79d1\u6280"]) assert.deepEqual(first(name), ["zh-Hans"], name);
  assert.deepEqual(first("\u6771\u9580", ["zh"]), ["zh-Hant"]);
  // A tag is any text of film.json's.
  assert.deepEqual(first("\u677e\u6728", [{ a: 1 }, 7, null]), ["zh-Hans"]);
});

test("a page with such signs says which language they are in, and any other page its own", () => {
  const stand = { lang: "zh-Hans" };
  assert.equal(pageLang("", "\u677e\u6728", stand), "zh-Hans");
  assert.equal(pageLang("en", "\u677e\u6728", stand), "zh-Hans");
  assert.equal(pageLang("zh", "\u677e\u6728", stand), "zh-Hans");
  assert.equal(pageLang("ja", "\u677e\u6728", stand), "ja");
  assert.equal(pageLang("tr", "\u00c7am", stand), "tr");
  assert.equal(pageLang("", "Pine", stand), "en");
  assert.equal(pageLang("tr", "\u677e", undefined), "tr");
  // Labels are set in capitals by the page's language, which in these is not
  // that of other languages.
  for (const lang of ["tr", "tr-TR", "az", "el", "lt"]) assert.equal(pageLang(lang, "\u677e\u6728", stand), lang);
});

test("the language of every kind of page is that of its signs, but for Turkish, whose capitals would go", () => {
  const fonts = { css: "", head: "P", body: "P", label: "P", weight: {}, stand: { ...PLAIN, lang: "zh-Hans" } };
  const signs = "\u677e\u6728";
  const scene = (lang) => sceneHtml(parseScene({ type: "headline", title: "Kitap", kicker: signs, lang }).scene, { fonts, seconds: 3, icon: iconSvg }).html;
  const close = (lang) => logoHtml({ style: "launch", brand: {}, mark: { file: "mark.png", w: 400, h: 100 }, ground: "#FFFFFF", site: `${signs}.example`, lang }, { fonts, seconds: 3, icon: iconSvg }).html;
  const still = (lang) => stillHtml({ kind: "hero", look: "launch", W: 1920, H: 1080, brand: {}, fonts, mark: null, name: "Pine", title: signs, site: "", lang }).html;
  for (const page of [scene, close, still]) {
    assert.match(page("en"), /<html lang="zh-Hans">/, page.name);
    assert.match(page("tr"), /<html lang="tr">/, page.name);
  }
});
