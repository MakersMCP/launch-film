"use strict";
// Films from right to left (src/direction.js): which films are, the order of
// the words in a line that holds words of both directions, and where the
// things of a scene, the close, a still and the store screenshots stand. The
// pages are drawn in one Chrome with the fonts of the machine, and asked where
// each word is.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { findChrome, launch, openPage, evaluate, snapshots } = require("../src/chrome");
const { available, readPixels } = require("../src/ffmpeg");
const { parseScene, iconSvg } = require("../src/scene");
const { PLAIN, standFor } = require("../src/stand");
const { isRtl, runsOf, isolated, mirrored, mirroredHtml, pointsAside } = require("../src/direction");
const motion = require("../src/motion");
const { tmp, noChromeHere } = require("./tmp");

const inChrome = { skip: !findChrome() ? "Chrome not found" : noChromeHere, timeout: 120_000 };
const LOOKS = Object.keys(motion.LOOKS);
const fontsFor = (rtl) => ({ css: "", head: "P", body: "P", label: "P", weight: {}, stand: { ...PLAIN, rtl } });

// ─── the pages ─────────────────────────────────────────────────────────────
function sceneOf(spec, { rtl = true, look = "gridline", port = false } = {}) {
  const { scene, problems } = parseScene(spec, { look, portrait: port });
  assert.deepEqual(problems, []);
  return motion.sceneHtml(scene, { fonts: fontsFor(rtl), seconds: 6, icon: iconSvg });
}
const mark = { file: "data:,", w: 700, h: 200, icon: false, light: false, ground: "#FFFFFF" };
const closeOf = (look, rtl = true) => motion.logoHtml({ style: look, portrait: false, brand: {}, mark, ground: "#FFFFFF", site: "acme.example", lang: "he" }, { fonts: fontsFor(rtl), seconds: 5, icon: iconSvg });
const picture = (w, h) => ({ file: "data:,", w, h });
const stillOf = (look, over = {}) => motion.stillHtml({ kind: "hero", look, W: 1920, H: 1080, brand: {}, fonts: fontsFor(true), mark: null, name: "פתקיה", lead: "", title: "פתקים שחושבים *איתך*", site: "acme.example", words: true, lang: "he", ...over });

// What `ask` answers in each page at `ms`: { page, ask, ms }. It can use
// at(selector, i), the box of an element, and drawn(selector), its words from
// left to right, line by line.
const TOOLS = `
  const all = (selector) => [...document.querySelectorAll(selector)];
  const at = (selector, i = 0) => { const { left, right, top, bottom, width } = all(selector)[i].getBoundingClientRect(); return { left, right, top, bottom, width, middle: (left + right) / 2 }; };
  const drawn = (selector) => {
    const lines = [];
    const walk = document.createTreeWalker(document.querySelector(selector), NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) for (const { 0: word, index } of walk.currentNode.data.matchAll(/[^\\s\\u00a0\\u200d]+/g)) {
      const range = document.createRange();
      range.setStart(walk.currentNode, index);
      range.setEnd(walk.currentNode, index + word.length);
      const { left, top, height } = range.getBoundingClientRect();
      const line = lines.find((one) => Math.abs(one.middle - top - height / 2) < height / 3) || lines[lines.push({ middle: top + height / 2, words: [] }) - 1];
      line.words.push({ left, word });
    }
    return lines.map(({ words }) => words.sort((a, b) => a.left - b.left).map(({ word }) => word).join(" "));
  };`;
async function asked(pages) {
  const dir = tmp();
  const browser = await launch({ W: 1920, H: 1920 });
  try {
    const answers = [];
    for (const { page: { html, W = 1920, H = 1080 }, ask, ms = 5900 } of pages) {
      fs.writeFileSync(path.join(dir, "index.html"), html);
      const { page } = await openPage(browser, dir, { W, H });
      answers.push(await evaluate(page, `(() => { ${TOOLS} if (window.__seek) __seek(${ms}); if (window.__fit) __fit(); return (${ask}); })()`));
      await page.close?.();
    }
    return answers;
  } finally {
    browser.close();
  }
}

// ─── the film ──────────────────────────────────────────────────────────────
test("a film runs from right to left by its language, and where that does not say so once two in five of its scenes' words do", async () => {
  for (const lang of ["ar", "fa", "he", "ur", "ps", "sd", "ug", "yi", "ckb", "dv", "AR", "he-IL", "ar_EG"]) assert.equal(isRtl(lang, "Hello"), true, lang);
  for (const lang of ["en", "tr", "", undefined, "ug-Cyrl", "arn"]) assert.equal(isRtl(lang, "Hello"), false, lang);
  assert.equal(isRtl("", "גרסה חדשה של Acme"), true);
  assert.equal(isRtl("", "الـ API الجديد من Noora Pay"), true);
  assert.equal(isRtl("", "@acme.app «שלום» 24/7"), true);
  assert.equal(isRtl("", "Say שלום to Acme Notes"), false);
  assert.equal(isRtl("", "Read مرحبا and שלום in one place"), false);
  assert.equal(isRtl("", "2026 +30%"), false);

  const standOf = async (lang, scene) => (await standFor({ film: { lang }, brand: null, clips: [{ parsed: parseScene(scene, { look: "launch" }).scene }] }, { ...fontsFor(false), stand: undefined })).rtl;
  assert.equal(await standOf("he", { type: "headline", title: "Acme" }), true);
  assert.equal(await standOf("en", { type: "headline", title: "Acme" }), false);
});

test("code has no say in the direction of a film", inChrome, async () => {
  const { rtl } = await standFor({ film: { lang: "" }, brand: null, clips: [{ parsed: parseScene({ type: "code", title: "פקודה אחת", code: "npx acme-notes --out notes --all --force" }, { look: "launch" }).scene }] }, { ...fontsFor(false), stand: undefined });
  assert.equal(rtl, true);
});

// ─── the words ─────────────────────────────────────────────────────────────
test("a run of the other direction holds its words, its numbers and the signs written on them, and none of the line around it", () => {
  const runs = (text, rtl) => runsOf(text, rtl).map(({ from, to }) => text.slice(from, to));
  assert.deepEqual(runs("نسخة Pro Max الجديدة", true), ["Pro Max"]);
  assert.deepEqual(runs("גרסה 2.0 של Acme Notes, היום", true), ["2.0", "Acme Notes"]);
  assert.deepEqual(runs("ה-API וגם iPhone 15 (Pro)", true), ["API", "iPhone 15 (Pro)"]);
  assert.deepEqual(runs("أسرع +30% مع C++ و @acme.app", true), ["+30%", "C++", "@acme.app"]);
  assert.deepEqual(runs("وفّر $9.50 حتى 9:41", true), ["$9.50", "9:41"]);
  assert.deepEqual(runs("خصم 20%-30% أو $10-$20 أو +5%/-3%", true), ["20%-30%", "$10-$20", "+5%/-3%"]);
  assert.deepEqual(runs("سعر $49/mo في 1042.pdf أو (20%-30%)", true), ["$49/mo", "1042.pdf", "20%-30%"]);
  assert.deepEqual(runs("ב-20%-30% הנחה, ₪49/חודש ול-$49", true), ["20%-30%", "₪49", "$49"]);
  assert.deepEqual(runs("اتصل +966 50 123 4567 قبل 9:00", true), ["+966 50 123 4567", "9:00"]);
  assert.deepEqual(runs("חייגו 050 123 4567 או +44 (0)20 7946 0958", true), ["050 123 4567", "+44 (0)20 7946 0958"]);
  assert.deepEqual(runs("+30 50 יום, 24/7", true), ["+30", "50", "24/7"]);
  assert.deepEqual(runs("Ship it!", true), ["Ship it!"]);
  assert.deepEqual(runs("Meet שלום עולם, today", false), ["שלום עולם"]);
  assert.deepEqual(runs("Plain words, 100%.", false), []);
  assert.equal(isolated("גרסת Pro Max", true), "גרסת \u2066Pro Max\u2069");
  assert.equal(isolated("Pro Max", false), "Pro Max");
});

test("the stroke that makes an Arabic word longer is one of its letters", () => {
  const runs = (text) => runsOf(text, true).map(({ from, to }) => text.slice(from, to));
  assert.deepEqual(runs("الـ API الجديد"), ["API"]);
  assert.deepEqual(runs("أسرع بـ 10x"), ["10x"]);
  for (const word of ["مـحـمـد", "تجـــربة"]) assert.deepEqual(runs(word), [], word);
});

test("words that come in one by one stand in the order they are read in, in a line of either direction", inChrome, async () => {
  const cases = [
    [true, "نسخة Pro Max الجديدة", "الجديدة Pro Max نسخة"],
    [true, "גרסת *Pro Max* החדשה", "החדשה Pro Max גרסת"],
    [true, "מהיר ב +30% מתמיד", "מתמיד +30% ב מהיר"],
    [true, "جرب الـ API الجديد", "الجديد API الـ جرب"],
    [true, "خصم 20%-30% اليوم", "اليوم 20%-30% خصم"],
    [true, "اتصل +966 50 123 4567 الآن", "الآن +966 50 123 4567 اتصل"],
    [true, "Ship it today!", "Ship it today!"],
    [false, "Say שלום עולם today", "Say עולם שלום today"],
    [false, "Say *مرحبا بكم* today", "Say بكم مرحبا today"],
  ];
  const answers = await asked(cases.map(([rtl, title]) => ({ page: sceneOf({ type: "tiles", title, items: ["1", "2"] }, { rtl }), ask: `{ boxes: all(".lf-word").length, lines: drawn(".title") }` })));
  answers.forEach(({ boxes, lines }, i) => assert.deepEqual([boxes, lines], [cases[i][1].split(" ").length, [cases[i][2]]]));
});

test("a comma against a name of the other direction never begins a line", inChrome, async () => {
  const titles = ["אחת שתיים שלוש Acme Notes, היום", "אחת שתיים שלוש ארבע Acme Notes, היום", "שבע שמונה תשע עשר ועוד Acme Notes, היום", "אחת ושתיים ושלוש Acme Notes, היום ומחר"];
  const pages = titles.flatMap((title) => [false, true].map((port) => ({ page: sceneOf({ type: "headline", title }, { port }), ask: `drawn(".head")` })));
  for (const lines of await asked(pages)) {
    const line = lines.find((words) => words.split(" ").includes(","));
    assert.match(line, /(^| ), (Acme )?Notes( |$)/, lines.join(" / "));
  }
});

test("an address or a run in a row, a tile or a list keeps the spaces round it", inChrome, async () => {
  const gap = `(() => { const lefts = [], rights = []; const walk = document.createTreeWalker(all(".cl-t")[0], NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) for (const { 0: word, index } of walk.currentNode.data.matchAll(/\\S+/g)) { const range = document.createRange(); range.setStart(walk.currentNode, index); range.setEnd(walk.currentNode, index + word.length); const { left, right } = range.getBoundingClientRect(); lefts.push(left); rights.push(right); }
    lefts.sort((a, b) => a - b); rights.sort((a, b) => a - b); return lefts.slice(1).every((left, i) => left - rights[i] > 6); })()`;
  assert.deepEqual(await asked(["Visit acme.app now", "Say שלום עולם now"].map((text) => ({ page: sceneOf({ type: "checklist", title: "Ready", items: [text, "Done"] }, { rtl: false }), ask: gap }))), [true, true]);
});

test("letters come in one by one only where each stands alone", inChrome, async () => {
  const letters = `[all(".lf-char").length, all(".lf-word").length]`;
  const pages = [[true, "אהוב"], [true, "رفوف"], [true, "مـحـمـد"], [false, "Acme"], [false, "हिंदी"], [false, "ภาษา"]].map(([rtl, title]) => ({ page: sceneOf({ type: "bigword", title }, { rtl }), ask: letters }));
  assert.deepEqual(await asked(pages), [[4, 1], [0, 1], [0, 1], [4, 1], [0, 1], [0, 1]]);
});

test("letters that join have no space between them, in a film of either direction, and join over the edge of a mark", inChrome, async () => {
  const [film, run, half] = await asked([
    { page: sceneOf({ type: "headline", kicker: "الآن", title: "أسرع *بكثير*" }, { look: "launch" }), ask: `[...new Set(all(".content *").map((el) => getComputedStyle(el).letterSpacing))]` },
    { page: sceneOf({ type: "headline", title: "Say مرحبا now" }, { rtl: false }), ask: `getComputedStyle(all("[dir=rtl]")[0]).letterSpacing` },
    { page: sceneOf({ type: "headline", title: "قبل و*بعد* سل*يم*" }), ask: `all(".lf-word").map((word) => word.textContent)` },
  ]);
  assert.deepEqual(film.filter((space) => !["normal", "0px"].includes(space)), []);
  assert.match(run, /^(normal|0px)$/);
  assert.deepEqual(half, ["قبل", "و\u200d", "\u200dبعد", "سل\u200d", "\u200dيم"]);
});

// ─── the layout ────────────────────────────────────────────────────────────
test("styles are mirrored, and words that look like them are not", () => {
  assert.equal(mirrored("left:10px;margin:1px 2px 3px 4px;text-align:left"), "right:10px;margin:1px 4px 3px 2px;text-align:right");
  assert.equal(mirrored("padding:0 20px;transform:translateX(-50%) rotateY(8deg)"), "padding:0 20px;transform:translateX(50%) rotateY(-8deg)");
  assert.equal(mirroredHtml('<b style="left:0">left</b>'), '<b style="right:0">left</b>');
  for (const icon of ["arrow-right", "caret-left", "arrow-up-right", "sign-out", "trend-up"]) assert.equal(pointsAside(icon), true, icon);
  for (const icon of ["arrow-up", "arrows-clockwise", "caret-down", "check", "lightning"]) assert.equal(pointsAside(icon), false, icon);
});

test("rows begin at the right, marks stand before their words, bars grow from the right and arrows point on", inChrome, async () => {
  const items = ["אחת", "שתיים", "שלוש"];
  const seen = await asked([
    { page: sceneOf({ type: "features", title: "למה", items: items.map((title) => ({ icon: "arrow-right", title, text: title })) }), ask: `[0, 1, 2].map((i) => at(".ft-h", i).right)` },
    { page: sceneOf({ type: "flow", title: "איך", items }), ask: `[at(".tk-lab").left, at(".way").right, at(".way").left, at(".tk-lab", 1).right, getComputedStyle(all(".way")[0]).transform]` },
    { page: sceneOf({ type: "checklist", title: "מוכן", items }), ask: `[at(".cl-row > :first-child").left, at(".cl-t > *, .cl-t").right]` },
    { page: sceneOf({ type: "bars", title: "זמן", items: items.map((label, i) => ({ label, value: `+${i}0%`, bar: 30 * (i + 1) })) }), ask: `[at(".br-l").left, at(".br-b").right, at(".br-b", 1).right, at(".br-b").left, at(".br-b", 2).left]` },
    { page: sceneOf({ type: "chat", title: "שאלות", items: [{ from: "me", text: "שלום" }, { from: "Acme", text: "שלום" }] }), ask: `all(".content *").filter((el) => el.children.length === 0 && el.textContent.trim() === "שלום").map((el) => el.getBoundingClientRect().left)` },
    { page: sceneOf({ type: "code", title: "פקודה", code: "npx acme # +1" }), ask: `[getComputedStyle(all("pre")[0]).direction, at("pre span").left - at("pre").left, drawn("pre")]` },
  ]);
  const [features, flow, checklist, bars, chat, code] = seen;
  assert.ok(features[0] > features[1] && features[1] > features[2], `cards at ${features}`);
  assert.ok(flow[0] >= flow[1] - 40 && flow[2] >= flow[3] - 40 && flow[4].startsWith("matrix(-1"), `flow ${flow}`);
  assert.ok(checklist[0] >= checklist[1], `ticks ${checklist}`);
  assert.ok(bars[0] >= bars[1] && Math.abs(bars[1] - bars[2]) < 2 && bars[3] > bars[4], `bars ${bars}`);
  assert.ok(chat[0] < chat[1], `one's own message at ${chat}`);
  assert.deepEqual([code[0], Math.abs(code[1]) < 80, code[2]], ["ltr", true, ["npx acme # +1"]]);
});

test("bars, rules and wipes grow from the right, and what slides in comes from there", inChrome, async () => {
  const items = ["אחת", "שתיים", "שלוש"];
  // The page's camera is held still: it moves everything a little.
  const edges = (selector) => `(() => { all(".world")[0].style.transform = "none"; return [at("${selector}").left, at("${selector}").right]; })()`;
  // Each on its way and once it is in place.
  const pages = [
    { spec: { type: "bars", title: "זמן", items: items.map((label, i) => ({ label, value: `${i}`, bar: 90 })) }, ask: edges(".br-b"), on: 700 },
    { spec: { type: "headline", title: "פתקים", kicker: "חדש" }, ask: edges(".world > .rule"), on: 300 },
    { spec: { type: "checklist", title: "מוכן", items }, ask: edges(".cl-row"), on: 400 },
    { spec: { type: "compare", items: [{ label: "א", text: "קבצים" }, { label: "ב", text: "פתק" }] }, ask: `getComputedStyle(all(".cp-old")[0]).clipPath.match(/-?[\\d.]+/g).map(Number)`, on: 500 },
  ];
  const [bar, barThen, rule, ruleThen, row, rowThen, wipe] = await asked(pages.flatMap(({ spec, ask, on }) => [on, 5900].map((ms) => ({ page: sceneOf(spec), ask, ms }))));
  for (const [on, then] of [[bar, barThen], [rule, ruleThen]]) assert.ok(on[0] > then[0] + 50 && Math.abs(on[1] - then[1]) < 1, `from ${on} to ${then}`);
  assert.ok(row[0] > rowThen[0], `a row from ${row} to ${rowThen}`);
  const [, right, , left] = wipe;
  assert.ok(left > right, `a wipe that is open at the right first: ${wipe}`);
});

test("the upright line of journal's page stands where its lines end", inChrome, async () => {
  const ask = `Math.round(at(".ground i", 2).middle)`;
  const [ltr, rtl] = await asked([false, true].map((rtl) => ({ page: sceneOf({ type: "headline", title: "פתקים" }, { rtl, look: "journal" }), ask })));
  assert.ok(ltr > 1700 && rtl < 220, `${ltr} and ${rtl}`);
});

// Digits are set close by a space taken from the right of each, so that the
// last one of a Hebrew page reached over its box, and over the page's end. It
// keeps clear of the strip a gallery picture used to lose at each side.
test("a giant number ends inside its box, and well inside the page, in a page of either direction", inChrome, async () => {
  const cut = (1920 - (1080 * 1270) / 760) / 2;
  const cases = [["en", "Notes that think"], ["he", "פתקים"], ["ar", "ملاحظات"]].flatMap(([lang, title]) => LOOKS.flatMap((look) => ["3", "88"].map((value) => [look, { type: "point", value, title, icon: "package", lang }])));
  const answers = await asked(cases.map(([look, spec]) => ({ page: sceneOf(spec, { look, rtl: spec.lang !== "en" }), ask: `(() => {
    const el = document.querySelector(".numeral"), range = document.createRange(), wrap = document.querySelector(".numwrap");
    range.selectNodeContents(el);
    const { left, right } = range.getBoundingClientRect(), close = parseFloat(getComputedStyle(el).letterSpacing) || 0;
    return { left, right: right - close, past: !wrap || getComputedStyle(el).direction === "ltr" ? 0 : right - close - at(".numwrap").right };
  })()` })));
  answers.forEach(({ left, right, past }, i) => {
    assert.ok(Math.abs(past) < 6, `${JSON.stringify(cases[i])}: ${past} px past its box`);
    assert.ok(left > cut && right < 1920 - cut, `${JSON.stringify(cases[i])}: ${left} to ${right}`);
  });
});

// Dots that all but touch a letter of the next line are read as that letter's.
test("the dots under an Arabic line stand clear of the next one", { ...inChrome, skip: inChrome.skip || (!available() && "ffmpeg not found") }, async () => {
  const colors = "<style>body{background:#fff!important}.stage *{visibility:hidden}.st-title,.st-title *{visibility:visible!important;color:#000!important}.st-title .mk,.st-title .mk *{color:#f00!important}</style>";
  const pages = LOOKS.map((look) => stillOf(look, { lang: "ar", name: "", lead: "بيبي بيبي بيبي", title: "*طلال طلال طلال*" })).map(({ html, W, H }) => ({ html: html.replace("</head>", `${colors}</head>`), W, H }));
  const file = path.join(tmp(), "still.png");
  (await snapshots(pages)).forEach(({ png }, i) => {
    fs.writeFileSync(file, png);
    const { data, width, height } = readPixels(file);
    let least = Infinity;
    for (let x = 0; x < width; x++) {
      let foot = null;
      for (let y = 0; y < height; y++) {
        const [r, g] = data.subarray(4 * (y * width + x));
        if (r < 100 && g < 100) foot = y;
        else if (foot !== null && r > 180 && g < 100) {
          least = Math.min(least, y - foot);
          break;
        }
      }
    }
    // 5 px before, with letters of 108.
    assert.ok(least >= 6 && least < 200, `${LOOKS[i]}: ${least} px`);
  });
});

test("a number keeps its signs where they are written, while it counts and when it stands", inChrome, async () => {
  const page = sceneOf({ type: "number", value: "+12,000", text: "צוותים" });
  const ink = `(() => { const el = all(".big")[0]; const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let sign = null, digit = null;
    while (walk.nextNode()) for (const { 0: letter, index } of walk.currentNode.data.matchAll(/[+0-9]/g)) { const range = document.createRange(); range.setStart(walk.currentNode, index); range.setEnd(walk.currentNode, index + 1); const { left } = range.getBoundingClientRect(); if (letter === "+") sign = left; else digit ??= left; }
    return sign < digit; })()`;
  assert.deepEqual(await asked([{ page, ask: ink, ms: 700 }, { page, ask: ink }]), [true, true]);
});

test("the close, the stills and the store screenshots follow the film", inChrome, async () => {
  const seen = await asked([
    { page: closeOf("gridline"), ask: `[document.dir, at(".lg-site .ic").left > at(".lg-site span:last-child").left, getComputedStyle(all(".lg-site span:last-child")[0]).direction]` },
    { page: stillOf("launch", { screen: picture(1600, 1000) }), ask: `[document.dir, at(".st-words").left > at(".st-win").right - 80, at(".st-win .bar i").left < at(".st-win").middle, drawn(".st-title").join(" ")]`, ms: 0 },
    { page: stillOf("pop", { shots: [1, 2, 3].map(() => picture(500, 1000)) }), ask: `[at(".st-shot").left > at(".st-shot", 2).left, at(".st-words").left > at(".st-shot", 2).left]`, ms: 0 },
    { page: motion.galleryHtml({ look: "gridline", port: false, seconds: 6, images: [1, 2, 3].map(() => picture(500, 1000)), fonts: fontsFor(true) }), ask: `[at("#s0").left > at("#s1").left, at("#s1").left > at("#s2").left]` },
  ]);
  assert.deepEqual(seen[0], ["rtl", true, "ltr"]);
  assert.deepEqual(seen[1].slice(0, 3), ["rtl", true, true]);
  assert.deepEqual(seen[1][3].split(" ").sort(), ["איתך", "פתקים", "שחושבים"].sort());
  assert.deepEqual(seen[2], [true, true]);
  assert.deepEqual(seen[3], [true, true]);
});

test("a picture's store screenshots lean outward in pop's fan, in a film from right to left too", () => {
  const shots = [1, 2, 3].map(() => picture(500, 1000));
  const below = { W: 1920, H: 1280, safe: { x: 418, y: 382.5, w: 1084, h: 515 }, screens: "below" };
  for (const rtl of [false, true]) for (const [what, more] of [["a picture for a link", {}], ["the App Store's search picture", below]]) {
    const { html } = stillOf("pop", { shots, fonts: fontsFor(rtl), ...more });
    const cards = [...html.matchAll(/class="st-shot" style="(left|right):(-?[\d.]+)px;[^"]*?transform:(?:rotate\((-?\d+)deg\)|none)/g)].map(([, side, from, turn = "0"]) => ({ side, from: Number(from), turn: Number(turn) }));
    assert.deepEqual(cards.map((card) => card.side), Array(3).fill(rtl ? "right" : "left"), what);
    const [first, middle, last] = cards;
    assert.ok(first.from < middle.from && middle.from < last.from, what);
    // What stands at the left leans to the left, and at the right to the right.
    assert.deepEqual([first.turn, middle.turn, last.turn], rtl ? [4, 0, -4] : [-4, 0, 4], `${what}, ${rtl ? "from right to left" : "from left to right"}`);
  }
});

test("a film from left to right is drawn as it was: no direction, nothing mirrored", () => {
  for (const look of LOOKS) {
    const { html } = sceneOf({ type: "flow", title: "How it works", items: ["Write", "Find", "Share"] }, { rtl: false, look });
    assert.match(html, /<html lang="[a-z]*">/);
    assert.doesNotMatch(html.replace(/<script[\s\S]*?<\/script>/g, ""), /dir=|class="[^"]*\bway\b|scaleX\(-1\)/);
    assert.doesNotMatch(closeOf(look, false).html.replace(/<script[\s\S]*?<\/script>/g, ""), /dir=/);
  }
});
