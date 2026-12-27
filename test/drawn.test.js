"use strict";
// What is drawn, measured in Chrome: the margins of a gallery picture, the
// lines of a Japanese title, the room under a small line and two colors that
// could hardly be seen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { findChrome, launch, openPage, evaluate } = require("../src/chrome");
const { available, readPixels } = require("../src/ffmpeg");
const { makeStills } = require("../src/stills");
const { parseScene, iconSvg } = require("../src/scene");
const motion = require("../src/motion");
const { tmp, noChromeHere } = require("./tmp");

const inChrome = { skip: !findChrome() ? "Chrome not found" : noChromeHere, timeout: 240_000 };
const { contrast } = motion.helpers;
const LOOKS = Object.keys(motion.LOOKS);
const fonts = { css: "", head: "P", body: "P", label: "P", weight: {} };
const sceneOf = (spec, { look, port = false, brand }) => {
  const { scene, problems } = parseScene(spec, { look, portrait: port, brand });
  assert.deepEqual(problems, []);
  return motion.sceneHtml(scene, { fonts, seconds: 6, icon: iconSvg });
};
const withCss = (page, css) => ({ ...page, html: page.html.replace("</head>", `<style>${css}</style></head>`) });

// What `ask` finds in each page, as it stands at its end.
async function asked(pages, ask) {
  const browser = await launch({ W: 1920, H: 1920 });
  const out = [];
  try {
    for (const { html, W, H } of pages) {
      const dir = tmp();
      fs.writeFileSync(path.join(dir, "index.html"), html);
      const { page } = await openPage(browser, dir, { W, H });
      out.push(await evaluate(page, `(() => { window.__seek(5900); return (${ask})(); })()`));
      await browser.send("Target.closeTarget", { targetId: page.targetId });
    }
  } finally {
    browser.close();
  }
  return out;
}

// The film's frame was cut to the picture's shape, 57 of its 1920 px gone from
// either side, so that its words stood close to the picture's edge.
test("a gallery picture has the film's margin at its side, and the ground to its edges", { ...inChrome, skip: inChrome.skip || (!available() && "ffmpeg not found") }, async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ look: "gridline", clips: [
    { kind: "scene", seconds: 4, scene: { type: "opener", title: "Notes that think" } },
    { kind: "scene", seconds: 4, scene: { type: "headline", kicker: "Why Acme", title: "Find it again" } }] }));
  const { files } = await makeStills(path.join(dir, "film.json"), { targets: "ph" });
  const { file, W, H } = files.find((f) => f.name === "ph-2.png");
  const { data, width } = readPixels(file, W);
  const dark = (x, y) => data[4 * (y * width + x)] < 90;
  const inked = Array.from({ length: W }, (_, x) => x).filter((x) => Array.from({ length: H }, (_, y) => y).some((y) => dark(x, y)));
  const margin = (96 / 1920) * W;
  assert.ok(Math.abs(inked[0] - margin) < 6, `words begin ${inked[0]} px in, the film's margin is ${margin}`);
  for (const [x, y] of [[2, 2], [W - 3, 2], [2, H - 3], [W - 3, H - 3]]) assert.ok(data[4 * (y * width + x)] > 200 && data[4 * (y * width + x)] < 250, `the ground at ${x}, ${y}`);
});

// Each letter's line, and how much higher the title is than its lines.
const LINES = `() => [...document.querySelectorAll("#world h1.fit")].map((el) => {
  const range = document.createRange(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const lines = []; let last;
  while (walk.nextNode()) for (const { 0: letter, index } of walk.currentNode.data.matchAll(/\\S/gu)) {
    range.setStart(walk.currentNode, index); range.setEnd(walk.currentNode, index + letter.length);
    const { top, height } = range.getBoundingClientRect();
    if (last === undefined || top - last > 0.6 * height) lines.push("");
    lines[lines.length - 1] += letter; last = top;
  }
  const { fontSize, lineHeight } = getComputedStyle(el);
  return { lines, size: parseFloat(fontSize), rows: Math.round(el.offsetHeight / parseFloat(lineHeight)) };
})[0]`;

// 見つける was cut into 見つけ and る. The words before a marked part took a box
// of two lines, and an empty line came of it.
test("a Japanese title ends its lines between phrases, in no empty line and no smaller for it", inChrome, async () => {
  const spec = { type: "headline", lang: "ja", title: "探していたメモが会議の前に*すぐに見つかる*ノート" };
  const cases = LOOKS.flatMap((look) => [false, true].map((port) => ({ look, port })));
  const pages = cases.map((way) => sceneOf(spec, way));
  const found = await asked(pages, LINES);
  const before = await asked(pages.map(({ html, ...page }) => ({ ...page, html: html.replace("word-break:auto-phrase", "word-break:normal") })), LINES);
  const phrases = ["探していた", "メモが", "会議の", "前に", "すぐに", "見つかる", "ノート"];
  found.forEach(({ lines, size, rows }, i) => {
    const said = `${JSON.stringify(cases[i])}: ${lines.join(" / ")}`;
    for (const phrase of phrases) assert.ok(lines.some((line) => line.includes(phrase)), `${phrase} is cut, ${said}`);
    assert.ok(size >= 0.99 * before[i].size, `${size} px, it was ${before[i].size}, ${said}`);
    assert.ok(cases[i].look === "pop" || rows === lines.length, `room for ${rows} lines, ${said}`);
  });
});

// A joiner is no letter of a line: counted as one, it moved the end of each
// typed line after it by one letter, into a word.
test("typed Japanese words end their lines where the same words standing do, a joined emoji among them", inChrome, async () => {
  const joined = String.fromCodePoint(0x1f469, 0x200d, 0x1f4bb);
  const title = `${joined}開発者のための新しい帳簿で${joined}月末の締め作業を終わらせよう`;
  const typed = [false, true].map((port) => sceneOf({ type: "opener", lang: "ja", title }, { look: "launch", port }));
  const standing = typed.map((page) => ({ ...page, html: page.html.replace(`<span data-a="type"`, "<span") }));
  assert.notEqual(standing[0].html, typed[0].html);
  const [found, wanted] = [await asked(typed, LINES), await asked(standing, LINES)];
  found.forEach(({ lines }, i) => {
    assert.ok(lines.length > 1, lines.join(" / "));
    assert.deepEqual(lines, wanted[i].lines);
  });
});

test("a page in another language than Japanese has no rule for phrases", () => {
  for (const lang of ["en", "zh", "ko"]) assert.doesNotMatch(sceneOf({ type: "headline", lang, title: "Find it" }, { look: "launch" }).html, /auto-phrase/);
});

// Between the letters of the small line and those of the title under it, in
// sizes of the small line.
const ROOM = `() => {
  const pen = document.createElement("canvas").getContext("2d");
  const ink = (el) => {
    const range = document.createRange(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const tops = [], feet = [];
    while (walk.nextNode()) for (const { 0: word, index } of walk.currentNode.data.matchAll(/\\S+/g)) {
      const style = getComputedStyle(walk.currentNode.parentElement);
      range.setStart(walk.currentNode, index); range.setEnd(walk.currentNode, index + word.length);
      pen.font = [style.fontWeight, style.fontSize, style.fontFamily].join(" ");
      const m = pen.measureText(style.textTransform === "uppercase" ? word.toUpperCase() : word), box = range.getBoundingClientRect();
      const scale = box.height / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent), y = box.top + scale * m.fontBoundingBoxAscent;
      tops.push(y - scale * m.actualBoundingBoxAscent); feet.push(y + scale * m.actualBoundingBoxDescent);
    }
    return { top: Math.min(...tops), foot: Math.max(...feet) };
  };
  const [small, title] = [document.querySelector("#world .label"), document.querySelector("#world h1, #world .ws")];
  const scale = small.getBoundingClientRect().height / small.offsetHeight;
  return { room: (ink(title).top - ink(small).foot) / (scale * parseFloat(getComputedStyle(small).fontSize)), moved: title.style.marginTop };
}`;

// The marks of a Hindi title rise so far that it stood right under the small
// line. A computer may have no such typeface: here the title is set closer. It is
// one word, as the kit asks for room over the words under the small line alone,
// and the h of a word beside them may rise over their capitals.
test("a small line keeps a third of its size over the title under it, and a title that leaves it more stays where it is", inChrome, async () => {
  const headline = { type: "headline", kicker: "Why Acme", title: "Notes" };
  const stack = { type: "wordstack", kicker: "Why Acme", items: ["Notes", "Think"] };
  const pages = [
    withCss(sceneOf(headline, { look: "launch" }), ".stk{gap:0!important}.stk h1{line-height:.5!important}"),
    withCss(sceneOf(headline, { look: "pop", port: true }), ".stk{gap:0!important}.stk h1{line-height:.5!important}"),
    withCss(sceneOf(stack, { look: "launch" }), ".ws{margin-top:-90px}"),
    sceneOf(headline, { look: "launch" }),
  ];
  const found = await asked(pages, ROOM);
  found.slice(0, 3).forEach(({ room }, i) => assert.ok(room > 0.35 && room < 0.6, `page ${i}: ${room} of its size`));
  assert.ok(found[3].room > 0.6 && found[3].moved === "", JSON.stringify(found[3]));
});

test("pop's small line on the old card and the icon of its search are seen on white", inChrome, async () => {
  const hex = `(el) => "#" + getComputedStyle(el).color.match(/\\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, "0")).join("")`;
  for (const accent of ["#5B4FE9", "#FFE600", "#FF8A00"]) {
    const way = { look: "pop", brand: { accent } };
    const [label] = await asked([sceneOf({ type: "compare", items: [{ label: "Before", text: "Files" }, { label: "Now", text: "A page" }] }, way)], `() => (${hex})(document.querySelector(".cp-old .label"))`);
    const [icon] = await asked([sceneOf({ type: "search", value: "paint", items: [{ title: "Hall" }, { title: "Door" }] }, way)], `() => (${hex})(document.querySelector(".sr-box svg"))`);
    assert.ok(contrast(label, "#FFFFFF") >= 4.5, `the small line of ${accent}: ${label}`);
    assert.ok(contrast(icon, "#FFFFFF") >= 3, `the icon of ${accent}: ${icon}`);
  }
});
