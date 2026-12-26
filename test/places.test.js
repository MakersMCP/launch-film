"use strict";
// Every scene type with the longest words its fields take (scene.js), in every
// look, wide and upright: each word stands inside the page's margins and
// inside its own card, on no other word, and nothing is drawn over or under
// it. German for words that hold no place to break, Turkish capitals for
// letters that reach above and below their line, Arabic and Hebrew for pages
// from right to left. Drawn in the fonts of the machine, in one Chrome whose
// pages hold the scenes in a frame.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { findChrome, launch, openPage, evaluate } = require("../src/chrome");
const { TYPES, parseScene, iconSvg } = require("../src/scene");
const motion = require("../src/motion");
const { PLAIN } = require("../src/stand");
const { isRtl } = require("../src/direction");
const { tmp, noChromeHere } = require("./tmp");

const noChrome = !findChrome() ? "Chrome not found" : noChromeHere;
const LOOKS = Object.keys(motion.LOOKS);
const fonts = { css: "", head: "P", body: "P", label: "P", weight: {} };
const PAGES = Math.max(2, Math.min(6, os.availableParallelism()));

// ─── words at the bounds ───────────────────────────────────────────────────
// Each text begins at another word than the one before it.
const WORDS = {
  de: ["Donaudampfschifffahrtskapitäne", "Rechtsschutzversicherungspaket", "Kraftfahrzeughaftpflichtgesetz", "Lebensmittelkennzeichnungsamts"],
  tr: ["GÖRÜŞÜ", "ĞÜÇLÜ", "ÇÖZÜMLER", "İÇİN", "BÜTÜNLEŞİK", "ŞİRKET", "YÖNETİMİ", "ÖĞRENİYORUZ", "ÜRÜNLERİMİZİ"],
  ar: ["وللمستخدمين", "Acme Notes", "اجتماعاتهم", "بإمكانياتها", "أسبوعيًّا", "واستراتيجياتكم", "الاحتياطي", "لتقاريرهم"],
  vi: ["DOANH", "THU", "ĐỊNH", "KỲ", "HẰNG", "NĂM", "SỐ", "TIỀN", "MẶT"],
  he: ["והאפליקציות", "Acme Notes", "שלכם", "לסטטיסטיקות", "ולפרויקטים", "האינטרנטיות", "בפגישותיכם", "מתוך"],
  ja: ["東京特許許可局長今日急遽休暇許可拒否", "インターナショナルコミュニケーション", "新しいメモ", "です。"],
};
const VALUES = { de: ["1.249.999.999 TL", "1.249.999 TL", "12.480.000 EUR", "Donaudampfschiff"], tr: ["1.249.999 TL", "%99,9", "MİLYONLARCA", "₺1.249.999"],
  ar: ["+12,480,000 طلب", "٩٩٫٩٪", "250 ألف مستخدم", "-1,249,999 $"], he: ["+12,480,000 ימים", "99.9%", "250 אלף לקוחות", "₪1,249,999.00"],
  ja: ["12,480,000円", "99.9%", "1億2,480万人", "無料"] };
VALUES.vi = VALUES.de;
const MOST = { kicker: 40, title: 70, text: 160, value: 16, stamp: 24, source: 80 };

function longestOf(type, lang) {
  const { need = {}, item, items } = TYPES[type];
  let used = 0;
  const words = (most) => {
    const from = used++ % WORDS[lang].length;
    const said = [...WORDS[lang].slice(from), ...WORDS[lang], ...WORDS[lang], ...WORDS[lang]].join(" ");
    return [...said].slice(0, most).join("").trim();
  };
  const value = (most, i) => [...VALUES[lang][i % 4]].slice(0, most).join("").trim();
  const list = (n, one) => Array.from({ length: n }, (_, i) => one(i));
  const field = (key, kind, i) => {
    if (Array.isArray(kind)) return key === "value" || key === "price" ? value(kind[0], i) : words(kind[0]);
    if (kind.startsWith("list:")) return list(Number(kind.split(":")[1]), () => words(Number(kind.split(":")[2])));
    return { pct: [100, 0, 50, 25][i % 4], bool: i === 1, icon: "lightning" }[kind];
  };
  const spec = { type, lang, icon: "lightning" };
  for (const [key, most] of Object.entries(MOST)) spec[key] = key === "value" && type !== "search" ? value(need.value || most, 0) : words(need[key] || most);
  if (type === "point") spec.value = "88";
  if (type === "progress") spec.value = "50/50";
  if (need.percent) spec.percent = 50;
  if (need.score) spec.score = 4.8;
  if (need.points) spec.points = [9, 5, 3, 1];
  if (need.pros) [spec.pros, spec.cons] = [list(4, () => words(50)), list(4, () => words(50))];
  if (need.code) spec.code = list(14, () => words(70).replace(/ /g, "_")).join("\n");
  if (items) spec.items = list(items[1], (i) => (Array.isArray(item) ? words(item[0]) : Object.fromEntries(Object.entries(item).map(([key, kind]) => [key, field(key, kind, i)]))));
  if (type === "chat") spec.items.forEach((one, i) => i % 2 && (one.from = "me"));
  return spec;
}

const fontsOf = (lang) => ({ ...fonts, stand: { ...PLAIN, rtl: isRtl(lang) } });
function sceneOf(spec, look, port) {
  const { scene, problems } = parseScene(spec, { look, portrait: port });
  assert.deepEqual(problems, [], spec.type);
  return motion.sceneHtml(scene, { fonts: fontsOf(spec.lang), seconds: 6, icon: iconSvg });
}

// ─── the measure ───────────────────────────────────────────────────────────
// Runs in the page. What is wrong with the words of the scene in the frame at
// `ms`: { word, of, what }. On the way, words still coming in are left out,
// and only what stands on them counts.
function wrongAt(ms, { side, top, bottom }, moving) {
  const { contentWindow: win, contentDocument: doc } = document.querySelector("iframe");
  if (win.__seek) win.__seek(ms);
  const world = doc.querySelector(".world");
  const styleOf = (el) => win.getComputedStyle(el);
  // The camera's slow push moves the whole page a little past its margins, and
  // over the lines of its ground, which stand still: `drawnAt` is where it
  // draws a height of the page. A slogan's pill is set straight, as the box of
  // a turned word is no measure of its letters.
  doc.querySelector("#measured")?.remove();
  const camera = new DOMMatrix(world ? styleOf(world).transform : "none");
  const drawnAt = (y) => win.innerHeight / 2 + camera.f + camera.d * (y - win.innerHeight / 2);
  doc.head.insertAdjacentHTML("beforeend", "<style id=measured>.world,.op-pill{transform:none!important}*{pointer-events:auto!important}</style>");
  const rules = [...doc.querySelectorAll(".ground i")].map((line) => line.getBoundingClientRect()).filter((line) => line.width > 100 && line.height < 4);
  const heads = [...doc.querySelectorAll(".world > .rule")].map((line) => line.getBoundingClientRect());
  const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const upTo = (el) => (el === world || !el ? [] : [el, ...upTo(el.parentElement)]);
  const seen = (el) => upTo(el).reduce((all, e) => (styleOf(e).visibility === "hidden" ? 0 : all * styleOf(e).opacity), 1);
  const className = (el) => String(el.getAttribute("class") || el.tagName);
  // The block an inline piece or a word of its own mask belongs to.
  const blockOf = (el) => upTo(el).find((e) => styleOf(e).display !== "inline" && !/lf-|raw|op-pill/.test(className(e))) || el;
  // An element with a ground or a line of its own that can be seen.
  const painted = (el) => {
    if (el.matches(".halo") || seen(el) < 0.1) return false;
    if (el instanceof win.SVGElement) return el.tagName !== "svg";
    const { backgroundColor, backgroundImage } = styleOf(el);
    return el.tagName === "IMG" || backgroundImage !== "none" || Number(backgroundColor.match(/[\d.]+/g)[3] ?? 1) > 0.03;
  };
  // Shapes that are part of a word's design: a caret, the line through a
  // refuted claim, a numeral behind the icon or on its disc, a glow.
  const meant = (el, other) => Boolean(other.closest(".lf-mask,.op-caret,.tw-caret,.sr-caret,.cp-strike,.st-row .ln,.ghost,.ic") ||
    (el.closest(".numeral") && other.closest(".box,.pdisc")) || (el.closest(".fam-pop .big") && other.matches(".abs")));

  // The letters of each word: the box of their ink, and how to draw them. Those
  // that join are one piece, as each has another shape by itself.
  function lettersOf(node, el, from, to) {
    const range = doc.createRange();
    range.setStart(node, from);
    range.setEnd(node, to);
    const style = styleOf(el);
    const said = node.data.slice(from, to);
    const text = style.textTransform === "uppercase" ? said.toLocaleUpperCase(doc.documentElement.lang) : said;
    pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const m = pen.measureText(text);
    return [...range.getClientRects()].filter((r) => r.width > 0.2).map((r) => {
      const k = r.height / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent);
      const y = r.top + k * m.fontBoundingBoxAscent;
      return { text, font: pen.font, k, at: r.left, y, size: k * parseFloat(style.fontSize), left: r.left - k * m.actualBoundingBoxLeft, right: Math.min(r.right, r.left + k * m.actualBoundingBoxRight),
        top: y - k * m.actualBoundingBoxAscent, bottom: y + k * m.actualBoundingBoxDescent };
    });
  }
  function wordsIn() {
    const found = [];
    const walk = doc.createTreeWalker(world, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const node = walk.currentNode;
      const el = node.parentElement;
      if (el.closest("style,script") || seen(el) < (moving ? 0.95 : 0.25)) continue;
      const mask = el.closest(".lf-mask");
      if (moving && mask && !/^inset\(-[\d.]+px\)$/.test(styleOf(mask).clipPath)) continue;
      for (const { 0: word, index } of node.data.matchAll(/[^\s\u00a0]+/g)) {
        const letters = word.match(/[\p{Script=Arabic}\p{M}\u0640\u200d]+|./gu).reduce(([list, at], letter) => [[...list, ...lettersOf(node, el, index + at, index + at + letter.length)], at + letter.length], [[], 0])[0];
        const lines = Map.groupBy(letters, (letter) => Math.round(letter.y));
        for (const line of lines.values()) found.push({ word, el, block: blockOf(el), letters: line, size: line[0].size, y: line[0].y, left: Math.min(...line.map((l) => l.left)), right: Math.max(...line.map((l) => l.right)), top: Math.min(...line.map((l) => l.top)), bottom: Math.max(...line.map((l) => l.bottom)) });
      }
    }
    return found;
  }

  const meet = (a, b, by = 0) => a.left < b.right - by && b.left < a.right - by && a.top < b.bottom - by && b.top < a.bottom - by;
  // Whether two letters are drawn on one another: their boxes can meet where
  // they do not.
  function drawnTogether(a, b) {
    const [x, y] = [Math.floor(Math.max(a.left, b.left)), Math.floor(Math.max(a.top, b.top))];
    const [w, h] = [Math.ceil(Math.min(a.right, b.right)) - x, Math.ceil(Math.min(a.bottom, b.bottom)) - y];
    if (w < 1 || h < 1) return false;
    Object.assign(pen.canvas, { width: w, height: h });
    const [one, other] = [a, b].map((letter) => {
      pen.resetTransform();
      pen.clearRect(0, 0, w, h);
      pen.font = letter.font;
      pen.setTransform(letter.k, 0, 0, letter.k, letter.at - x, letter.y - y);
      pen.fillText(letter.text, 0, 0);
      return pen.getImageData(0, 0, w, h).data;
    });
    return one.filter((alpha, i) => i % 4 === 3 && alpha > 128 && other[i] > 128).length > 3;
  }
  const onOneAnother = (a, b) => meet(a, b, 2) && a.letters.some((one) => b.letters.some((other) => meet(one, other) && drawnTogether(one, other)));

  // The painted things over a word, and under it down to its own ground.
  function touching({ el, left, right, top, bottom }) {
    const found = new Set();
    const steps = Math.max(2, Math.ceil((right - left) / 12));
    for (let i = 0; i <= steps; i++) {
      const stack = doc.elementsFromPoint(left + 1 + ((right - left - 2) * i) / steps, (top + bottom) / 2);
      const ground = stack.findIndex((e) => e.contains(el) && e !== world && painted(e));
      for (const other of ground < 0 ? stack : stack.slice(0, ground)) {
        if (world.contains(other) && !other.contains(el) && !el.contains(other) && !meant(el, other) && painted(other)) found.add(className(other));
      }
    }
    return [...found];
  }

  const words = wordsIn();
  const wrong = [];
  const say = ({ word, block }, what) => wrong.push(`${word} (${className(block).trim()}) ${what}`);
  for (const word of words) {
    touching(word).forEach((name) => say(word, `touches ${name}`));
    if (rules.some((line) => drawnAt(word.top) < line.bottom && drawnAt(word.bottom) > line.top && word.left < line.right)) say(word, "stands on a line of the page's ground");
    if (heads.some((line) => word.top < line.bottom && word.bottom > line.top && word.left < line.right && word.right > line.left)) say(word, "stands on the rule at the head of the page");
    if (moving) continue;
    // A page's rule and its kicker stand above the margin, out of .content.
    const slack = 10 + word.size * 0.2;
    if (!word.el.closest(".numeral") && (word.left < side - slack || word.right > win.innerWidth - side + slack || word.top < (word.el.closest(".content") ? top - slack : 20) || word.bottom > win.innerHeight - bottom + slack)) say(word, "passes the margin");
    const card = upTo(word.el).find((e) => styleOf(e).display !== "inline" && (painted(e) || styleOf(e).boxShadow !== "none"));
    const box = card && card.getBoundingClientRect();
    if (box && (word.left < box.left + 4 || word.right > box.right - 4 || word.top < box.top || word.bottom > box.bottom)) say(word, `passes its ${className(card)}`);
  }
  words.forEach((a, i) => words.slice(i + 1).forEach((b) => {
    if (!(moving && a.block === b.block) && onOneAnother(a, b)) say(a, `stands on ${b.word} (${className(b.block).trim()})`);
  }));
  for (const caret of moving ? [] : doc.querySelectorAll(".op-caret,.tw-caret,.sr-caret")) {
    const last = words.filter(({ el }) => caret.previousElementSibling.contains(el)).at(-1);
    if (caret.getBoundingClientRect().top > last.y) say(last, "is not beside its caret");
  }
  return [...new Set(wrong)];
}

// ─── the pages ─────────────────────────────────────────────────────────────
const MARGINS = { false: { side: 120, top: 96, bottom: 120 }, true: { side: 84, top: 220, bottom: 380 } };

// What `ask` answers in the page for each of `list`: { html, W, H, ask }.
async function inFrames(list) {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><style>body{margin:0}iframe{border:0}</style><body></body>");
  const browser = await launch({ W: 1920, H: 1920 });
  const answers = [];
  try {
    const waiting = list.map((one, i) => [i, one]);
    await Promise.all(Array.from({ length: PAGES }, async () => {
      const { page } = await openPage(browser, dir, { W: 1920, H: 1920 });
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const [i, { html, W, H, ask }] = next;
        answers[i] = await evaluate(page, `(async () => {
          document.body.innerHTML = '<iframe width="${W}" height="${H}"></iframe>';
          const frame = document.querySelector("iframe");
          await new Promise((loaded) => { frame.onload = loaded; frame.srcdoc = ${JSON.stringify(html).replaceAll("</script", "<\\/script")}; });
          await frame.contentDocument.fonts.ready;
          return (${ask});
        })()`);
      }
    }));
  } finally {
    browser.close();
  }
  return answers;
}
const measured = (port, moments = "[900, true], [1700, true], [5900, false]") =>
  `[${moments}].flatMap(([ms, moving]) => (${wrongAt})(ms, ${JSON.stringify(MARGINS[port])}, moving).map((wrong) => ms + " ms: " + wrong))`;

async function wrongWords(langs) {
  const jobs = Object.keys(TYPES).flatMap((type) => LOOKS.flatMap((look, i) => [false, true].map((port) => ({ type, look, port, lang: langs[(i + port) % 2] }))));
  const answers = await inFrames(jobs.map(({ type, look, port, lang }) => ({ ...sceneOf(longestOf(type, lang), look, port), ask: measured(port) })));
  return jobs.flatMap(({ type, look, port, lang }, i) => answers[i].map((what) => `${type}, ${look}, ${port ? "9:16" : "16:9"}, ${lang}, ${what}`));
}

test("the longest words of every scene type stand in the margins, in their cards, on nothing and under nothing, in every look, wide and upright", { skip: noChrome, timeout: 240_000 }, async () => {
  assert.deepEqual(await wrongWords(["de", "tr"]), []);
});

// Where no font has their letters, boxes as wide as a Japanese font's stand in
// their place, and a film says so.
const noFontFor = (letter) => {
  const { status, stdout } = spawnSync("fc-list", [`:charset=${letter.codePointAt(0).toString(16)}`, "family"], { encoding: "utf8" });
  return status === 0 && !stdout.trim() && `no font here has ${letter}`;
};
test("so do the longest Arabic and Hebrew words, on pages from right to left", { skip: noChrome || noFontFor("ب") || noFontFor("א"), timeout: 240_000 }, async () => {
  assert.deepEqual(await wrongWords(["ar", "he"]), []);
});

// Each letter is as wide as it is high. Without a font for them, as on a small
// server, the boxes in their place are narrower.
test("so do the longest Japanese words", { skip: noChrome, timeout: 240_000 }, async () => {
  assert.deepEqual(await wrongWords(["ja", "ja"]), []);
});

// What `ask` answers in the page of each scene, drawn at 5900 ms: { spec, look,
// port, ask }. It can use $$(selector, root) and letters(el), the box of each
// letter as { letter, left, right, top, bottom }.
function askedOf(pages) {
  const tools = `const doc = document.querySelector("iframe").contentDocument;
    const $$ = (selector, root = doc) => [...root.querySelectorAll(selector)];
    const letters = (el) => {
      const found = [];
      const walk = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) for (const { 0: letter, index } of walk.currentNode.data.matchAll(/\\S/gu)) {
        const range = doc.createRange();
        range.setStart(walk.currentNode, index);
        range.setEnd(walk.currentNode, index + letter.length);
        const { left, right, top, bottom } = range.getBoundingClientRect();
        found.push({ letter, left, right, top, bottom });
      }
      return found;
    };
    frame.contentWindow.__seek(5900);`;
  return inFrames(pages.map(({ spec, look, port, ask }) => ({ ...sceneOf(spec, look, port), ask: `(() => { ${tools} return (${ask}); })()` })));
}
const shapes = (specs, looks = LOOKS) => specs.flatMap((spec) => looks.flatMap((look) => [false, true].map((port) => ({ spec, look, port }))));
const nameOf = ({ spec, look, port }) => `${spec.type}, ${look}, ${port ? "9:16" : "16:9"}, ${JSON.stringify(spec.items || spec.title || "").slice(0, 60)}`;

// A term comes in letter by letter, each in a box: a line broke between any two
// of them, and could be one more than the page had been measured with.
const termOf = (term, full = "A short name", text = "What it means, said in one line.") => ({ type: "term", stamp: "Glossary", items: [{ term, full, text }] });
test("a word that comes in letter by letter breaks after its hyphen, and between two letters only where no size is left", { skip: noChrome, timeout: 120_000 }, async () => {
  const pages = shapes(["Cross-functional teams", "Customer-centricity", "Time-to-value"].map((term) => termOf(term)));
  const ask = `$$(".lf-word").flatMap((word) => letters(word).flatMap((one, i, all) => (i && /\\p{L}{2}/u.test(all[i - 1].letter + one.letter) && one.top > all[i - 1].bottom - (one.bottom - one.top) / 2 ? [all[i - 1].letter + "/" + one.letter] : [])))`;
  const answers = await askedOf(pages.map((page) => ({ ...page, ask })));
  answers.forEach((broken, i) => assert.deepEqual(broken, [], nameOf(pages[i])));
});

test("a term whose letters take a line more than its text leaves the words under it in the margins", { skip: noChrome, timeout: 120_000 }, async () => {
  const text = "The money your customers have agreed to pay you over the next twelve months, counted at the end of every month and shared with the whole team on Monday morning.";
  const pages = shapes(["Monthly forecasting plan", "Service recurring model", "Employee recurring model"].map((term) => termOf(term, "The money your customers have agreed to pay you in a year", text)));
  const answers = await inFrames(pages.map(({ spec, look, port }) => ({ ...sceneOf(spec, look, port), ask: measured(port, "[5900, false]") })));
  answers.forEach((wrong, i) => assert.deepEqual(wrong, [], nameOf(pages[i])));
});

test("capitals with two marks over them, and Japanese letters, stand between the lines at the head of journal's page", { skip: noChrome, timeout: 120_000 }, async () => {
  const pages = shapes([...["opener", "headline", "number", "quote"].map((type) => longestOf(type, "vi")), { type: "headline", lang: "ja", title: "新しいメモ", kicker: "東京特許許可局長今日急遽休暇" }], ["journal"]);
  const answers = await inFrames(pages.map(({ spec, look, port }) => ({ ...sceneOf(spec, look, port), ask: measured(port, "[5900, false]") })));
  answers.forEach((wrong, i) => assert.deepEqual(wrong, [], nameOf(pages[i])));
});

test("a bar's value that is longer than its box stays in the margins of a page that is made larger", { skip: noChrome, timeout: 120_000 }, async () => {
  const items = [{ label: "Umsatz", value: "12.480.000 €", bar: 60 }, { label: "Kosten", value: "1.249.999 TL", bar: 40 }];
  const pages = shapes([{ type: "bars", items }]);
  const answers = await inFrames(pages.map(({ spec, look, port }) => ({ ...sceneOf(spec, look, port), ask: measured(port, "[5900, false]") })));
  answers.forEach((wrong, i) => assert.deepEqual(wrong, [], nameOf(pages[i])));
});

test("a card's title keeps clear of the card's small number", { skip: noChrome, timeout: 120_000 }, async () => {
  const said = "money that your customers have agreed to pay you over the next twelve months, counted once a month and shared with everyone in the team".split(" ");
  const items = (n) => Array.from({ length: n }, (_, i) => ({ icon: "lightning", title: said.slice(i, i + 9).join(" ").slice(0, 32), text: said.slice(i + 1).join(" ").slice(0, 70) }));
  const pages = shapes([5, 6].map((n) => ({ type: "features", title: "Annual recurring revenue", items: items(n) })));
  const ask = `$$(".card").flatMap((card) => { const [first, last] = [letters($$(".ft-n", card)[0])[0], letters($$(".ft-n", card)[0]).at(-1)];
    return letters($$(".ft-h", card)[0]).filter((one) => one.top < first.bottom - 4 && one.bottom > first.top + 4 && one.left < last.right + 6 && one.right > first.left - 6).map((one) => one.letter); })`;
  const answers = await askedOf(pages.map((page) => ({ ...page, ask })));
  answers.forEach((close, i) => assert.deepEqual(close, [], nameOf(pages[i])));
});

// Letters as wide as they are high. Without a font for them their boxes may be
// narrower, and the line has room at any rate.
test("the small line of a compare card ends before the mark in its corner", { skip: noChrome, timeout: 120_000 }, async () => {
  const label = "インターナショナルコミュニケーションの新しいやり方です".slice(0, 24);
  const pages = shapes([{ type: "compare", lang: "ja", title: "Acme Notes", items: [{ label, text: "Acme" }, { label, text: "Notes" }] }]);
  const ask = `$$(".cp").flatMap((card) => { const mark = $$(".cp-mark", card)[0].getBoundingClientRect(); return letters($$(".cp-l", card)[0]).filter((one) => one.right > mark.left - 6).map((one) => one.letter); })`;
  const answers = await askedOf(pages.map((page) => ({ ...page, ask })));
  answers.forEach((close, i) => assert.deepEqual(close, [], nameOf(pages[i])));
});

test("each line of what is compared away is crossed out by a stroke of its own, through its letters", { skip: noChrome, timeout: 120_000 }, async () => {
  const pages = shapes([["Files by mail", "en"], ["Seven files, three versions and a list", "en"], ["7 קבצים, 3 גרסאות", "he"], ["ファイルをメールで何度も送り合うやり方", "ja"]].map(([text, lang]) => ({ type: "compare", lang, items: [{ label: "A", text }, { label: "B", text }] })));
  // The old side leans back a little, so its lines and its strokes do too.
  const ask = `(() => { const strokes = $$(".cp-strike").map((el) => el.getBoundingClientRect()); const lines = [];
    for (const one of letters($$(".cp-old .cp-t")[0])) { const line = lines.at(-1); if (line && one.top < line[0].bottom - (one.bottom - one.top) / 2) line.push(one); else lines.push([one]); }
    return { lines: lines.length, strokes: strokes.length, crossed: lines.filter((line, i) => strokes[i] && line.every(({ left, right, top, bottom }) => left > strokes[i].left - 6 && right < strokes[i].right + 6 && (strokes[i].top + strokes[i].bottom) / 2 > top + 0.35 * (bottom - top) && (strokes[i].top + strokes[i].bottom) / 2 < top + 0.75 * (bottom - top))).length }; })()`;
  const answers = await askedOf(pages.map((page) => ({ ...page, ask })));
  answers.forEach(({ lines, strokes, crossed }, i) => assert.deepEqual([strokes, crossed], [lines, lines], nameOf(pages[i])));
  assert.ok(answers.some(({ lines }) => lines > 1));
});

test("words on pop's white cards are dark, whatever the page's ground is", { skip: noChrome, timeout: 120_000 }, async () => {
  const cards = {
    pricing: { items: [{ name: "Free", price: "$0", period: "a month", features: ["One team"] }, { name: "Pro", price: "$12", period: "a month", features: ["Every team"], highlight: true }] },
    notify: { items: [{ icon: "bell", title: "New note", text: "From Ann", time: "now" }, { title: "Shared", text: "Two people", time: "5 min" }] },
    tiles: { items: ["Notes", "Tasks", "Search", "Share"] },
    features: { items: [{ icon: "lightning", title: "Fast", text: "Quick to open" }, { title: "Private", text: "Only yours" }] },
    numbers: { items: [{ value: "99.9%", label: "uptime" }, { value: "4.8", label: "rating" }] },
    search: { value: "plan", items: [{ title: "Launch plan", text: "Edited today" }, { title: "Notes", text: "From Monday" }] },
    steps: { items: ["Write", "Find", "Share"] },
    flow: { items: ["Write", "Find", "Share"] },
    cycle: { items: ["Write", "Find", "Share"] },
  };
  // The ground of a page comes from its words: titles are tried until both are
  // there, the brand's colour and cream.
  const pages = Object.entries(cards).flatMap(([type, fields]) => {
    const drawn = Array.from({ length: 12 }, (_, i) => ({ type, title: `Acme ${i}`, ...fields })).map((spec) => ({ spec, look: "pop", port: true, ground: /--ground:(#\w+)/.exec(sceneOf(spec, "pop", true).html)[1] }));
    return ["#3B5BFF", "#FFF6E8"].map((ground) => drawn.find((page) => page.ground === ground));
  });
  const ask = `(() => { const light = (colour) => colour.match(/[\\d.]+/g).slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const styleOf = (el) => doc.defaultView.getComputedStyle(el);
    return $$(".card *").filter((el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim())).filter((el) => 1.05 / (light(styleOf(el).color) + 0.05) < 2 && styleOf(el.closest(".card")).backgroundColor === "rgb(255, 255, 255)").map((el) => el.textContent); })()`;
  const answers = await askedOf(pages.map((page) => ({ ...page, ask })));
  answers.forEach((faint, i) => assert.deepEqual(faint, [], `${nameOf(pages[i])} on ${pages[i].ground}`));
});

test("words that have room keep the size, the lines and the place their type gives them", { skip: noChrome, timeout: 120_000 }, async () => {
  const scenes = {
    opener: { title: "Acme Notes", text: "Notes that think with you" },
    features: { title: "Why Acme", items: [{ icon: "lightning", title: "Fast", text: "Quick to open" }, { icon: "lock-key", title: "Private", text: "Only yours" }] },
    numbers: { title: "In numbers", items: [{ value: "99.9%", label: "uptime" }, { value: "4.8", label: "rating" }] },
    pricing: { title: "Simple prices", items: [{ name: "Free", price: "$0", features: ["One team"] }, { name: "Pro", price: "$12", period: "a month", features: ["Every team"], highlight: true }] },
    chat: { title: "Ask it", items: [{ from: "me", text: "Plan the launch" }, { from: "Acme", text: "Done" }] },
    funnel: { title: "From visit to team", items: [{ label: "Visits", value: "9,000" }, { label: "Trials", value: "800" }, { label: "Teams", value: "90" }] },
  };
  const jobs = Object.entries(scenes).flatMap(([type, fields]) => LOOKS.flatMap((look) => [false, true].map((port) => ({ type, fields, look, port }))));
  const answers = await inFrames(jobs.map(({ type, fields, look, port }) => {
    const page = sceneOf({ type, ...fields }, look, port);
    const ask = `(() => { const doc = document.querySelector("iframe").contentDocument; frame.contentWindow.__seek(5900);
      return [...doc.querySelectorAll("[data-fit],[data-tall]")].filter((el) => el.style.lineHeight > 1.3 || el.style.overflowWrap || el.matches(".or")).map((el) => el.className); })()`;
    return { ...page, ask };
  }));
  answers.forEach((given, i) => assert.deepEqual(given, [], `${jobs[i].type}, ${jobs[i].look}, ${jobs[i].port ? "9:16" : "16:9"}`));
});

test("a long address stands whole in the margins of the close and beside a still's screen, and a still's lines of capitals keep apart", { skip: noChrome, timeout: 120_000 }, async () => {
  const mark = { file: "data:,", w: 700, h: 200, icon: false, light: false, ground: "#FFFFFF" };
  const site = "donaudampfschifffahrtsgesellschaft-hamburg-altona.example.com";
  const closes = LOOKS.map((look) => ({ name: `close, ${look}`, ...motion.logoHtml({ style: look, portrait: true, brand: {}, mark, ground: "#FFFFFF", site, lang: "tr" }, { fonts, seconds: 5, icon: iconSvg }), ask: measured(true, "[4900, false]") }));
  const stills = LOOKS.map((look) => ({ name: `still, ${look}`, ...motion.stillHtml({ kind: "hero", look, W: 1920, H: 1149, brand: {}, fonts, mark, name: "Acme", title: WORDS.tr.join(" "), lead: "", site, words: true, lang: "tr", screen: { file: "data:,", w: 1600, h: 1000 }, shots: [] }),
    ask: `(${wrongAt})(0, { side: 60, top: 40, bottom: 40 }, false)` }));
  const pages = [...closes, ...stills];
  const answers = await inFrames(pages);
  answers.forEach((wrong, i) => assert.deepEqual(wrong.filter((what) => !what.endsWith("touches abs")), [], pages[i].name));
});
