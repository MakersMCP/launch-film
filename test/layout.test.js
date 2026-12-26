"use strict";
// Where things stand in the pages, measured in Chrome or read from the page's
// own places: pictures that hide one another, a shadow drawn in squares, a
// glow through a window, a window taller than its picture, a number cut at
// its side, a name on the wrong side, an address no one can read.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { findChrome, launch, openPage, evaluate, snapshots } = require("../src/chrome");
const { available, readPixels, writePng } = require("../src/ffmpeg");
const { parseScene, iconSvg } = require("../src/scene");
const motion = require("../src/motion");
const { buildClip } = require("../src/film");
const { tmp, noChromeHere } = require("./tmp");

const noChrome = !findChrome() ? "Chrome not found" : noChromeHere;
const LOOKS = Object.keys(motion.LOOKS);
const fonts = { css: "", head: "P", body: "P", label: "P", weight: {} };
const named = (list) => list.map(([w, h], i) => ({ file: `shot-${i}.png`, w, h }));
const phones = named([[1290, 2796], [1290, 2796], [1290, 2796]]);
// Pictures no fan holds: of other shapes, and wide ones.
const MIXED = { "a tall and a wide one": [[1170, 1383], [929, 568]], "a wide and a tall one": [[929, 568], [1170, 1383]], "a wide one between two": [[1170, 1383], [929, 568], [1170, 2532]],
  "three wide ones": [[1600, 900], [1600, 900], [1600, 900]], "one flat one": [[2000, 500]] };
// The places of a page's cards of the class `name`, in the order film.json
// has them.
const placesOf = (html, name) => [...html.matchAll(new RegExp(`class="${name}"[^>]*style="left:(-?\\d+)px;top:(-?\\d+)px;width:(\\d+)px;height:(\\d+)px[^>]*><img src="shot-(\\d)`, "g"))]
  .map((m) => m.slice(1).map(Number)).sort((a, b) => a[4] - b[4]).map(([x, y, w, h]) => ({ x, y, w, h }));
const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

// Opens each page and measures it at its end: `measure` is run in it.
async function measured(pages, measure) {
  const browser = await launch({ W: 1920, H: 1080 });
  const out = [];
  try {
    for (const { html, files = {}, W, H, at } of pages) {
      const dir = tmp();
      fs.writeFileSync(path.join(dir, "index.html"), html);
      for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), data);
      const { page } = await openPage(browser, dir, { W, H });
      out.push(await evaluate(page, `(() => { if (window.__seek) window.__seek(${at}); return (${measure})(); })()`));
    }
  } finally {
    browser.close();
  }
  return out;
}
const sceneOf = (spec, look, port = false) => {
  const { scene, problems } = parseScene(spec, { look, portrait: port });
  assert.deepEqual(problems, []);
  return { ...motion.sceneHtml(scene, { fonts, seconds: 4, icon: iconSvg }), at: 3900 };
};
async function plain(w, h, [r, g, b]) {
  const file = path.join(tmp(), "plain.png");
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, 255], i);
  await writePng(file, { data, width: w, height: h });
  return fs.readFileSync(file);
}

function pixelsOf(png) {
  const file = path.join(tmp(), "shot.png");
  fs.writeFileSync(file, png);
  return readPixels(file);
}

test("pictures of other shapes stand side by side or over one another in a shots clip, whole, in the frame and none over another", () => {
  for (const [name, sizes] of Object.entries(MIXED)) {
    for (const look of LOOKS) {
      for (const port of [false, true]) {
        const page = motion.galleryHtml({ look, port, seconds: 4, accent: "#3366FF", images: named(sizes) });
        const places = placesOf(page.html, "shot");
        const label = `${name}, ${look}, ${port ? "9:16" : "16:9"}: ${JSON.stringify(places)}`;
        assert.equal(places.length, sizes.length, label);
        places.forEach((p, i) => {
          assert.ok(Math.abs(p.w / p.h / (sizes[i][0] / sizes[i][1]) - 1) < 0.02, `its own shape, ${label}`);
          assert.ok(p.x >= 0 && p.x + p.w <= page.W && p.y >= 0 && p.y + p.h <= page.H, `in the frame, ${label}`);
          assert.ok(page.drawnH >= p.h, `drawn no larger than the copy is made, ${label}`);
          for (const q of places.slice(i + 1)) assert.ok(apart(p, q), `none over another, ${label}`);
        });
      }
    }
  }
});

// A fan covers up to half of a phone's screenshot, as store screenshots do;
// three square pictures in one lost 42 percent of each outer one.
test("pictures that are no phone's and no tablet's stand whole, or no more than a sliver of one behind another", () => {
  const hiddenIn = (places) => Math.max(0, ...places.flatMap((p, i) => places.slice(i + 1).map((q) => (apart(p, q) ? 0 : (Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x)) / Math.min(p.w, q.w)))));
  for (const [w, h] of [[1200, 1200], [1080, 1350], [1080, 1440], [1600, 1200]]) {
    for (const look of LOOKS) {
      for (const n of [2, 3]) {
        const shots = named(Array(n).fill([w, h]));
        const pages = [
          ...[false, true].map((port) => ["shot", motion.galleryHtml({ look, port, seconds: 4, images: shots }).html]),
          ...[1149, 1008, 768].map((H) => ["st-shot", motion.stillHtml({ kind: "hero", look, W: 1920, H, brand: {}, fonts, mark: null, name: "Acme Notes", title: "Notes", site: "acme-notes.example", screen: null, shots }).html]),
        ];
        for (const [name, html] of pages) {
          const places = placesOf(html, name);
          assert.equal(places.length, n);
          assert.ok(hiddenIn(places) <= 0.1, `${n} of ${w}x${h}, ${look}, ${name}: ${JSON.stringify(places)}`);
        }
      }
    }
  }
});

test("a column of wide pictures in 9:16 takes the frame's height between its margins", () => {
  for (const look of LOOKS) {
    const places = placesOf(motion.galleryHtml({ look, port: true, seconds: 4, images: named(MIXED["three wide ones"]) }).html, "shot");
    const label = `${look}: ${JSON.stringify(places)}`;
    assert.ok(places.every((p) => p.w > 700 && p.x === places[0].x), label);
    assert.ok(places[0].y >= 220 && places[2].y + places[2].h <= 1920 - 380, label);
  }
});

test("three tablet screenshots stand in a fan where each shows more than half of itself, and apart in 9:16, where it would show less", () => {
  const at = (port) => placesOf(motion.galleryHtml({ look: "launch", port, seconds: 4, images: named([[2048, 2732], [2048, 2732], [2048, 2732]]) }).html, "shot");
  const [a, b] = at(false);
  assert.deepEqual([a.w, a.h, b.x - a.x], [599, 799, 565]);
  const tall = at(true);
  assert.ok(apart(tall[0], tall[1]) && apart(tall[1], tall[2]), JSON.stringify(tall));
});

test("phone screenshots keep their places in a shots clip: a row in 16:9 and a fan in 9:16", () => {
  const at = (port, images) => placesOf(motion.galleryHtml({ look: "launch", port, seconds: 4, images }).html, "shot").map((p) => [p.x, p.y, p.w, p.h]);
  assert.deepEqual(at(false, phones), [[343, 141, 369, 799], [776, 141, 369, 799], [1209, 141, 369, 799]]);
  assert.deepEqual(at(true, phones), [[54, 420, 443, 960], [319, 420, 443, 960], [583, 420, 443, 960]]);
});

test("the pictures of a still's hero stand beside the words, whole and none over another where a fan would hide them", () => {
  const hero = (look, H, shots) => motion.stillHtml({ kind: "hero", look, W: 1920, H, brand: {}, fonts, mark: null, name: "Acme Notes", title: "Notes", site: "acme-notes.example", screen: null, shots }).html;
  for (const [name, sizes] of Object.entries(MIXED)) {
    for (const look of LOOKS) {
      for (const H of [1149, 1008, 768]) {
        const places = placesOf(hero(look, H, named(sizes)), "st-shot");
        const label = `${name}, ${look}, ${H}: ${JSON.stringify(places)}`;
        assert.equal(places.length, sizes.length, label);
        // The words end 34 or 38 percent of the width after their margin.
        const words = 120 + 1920 * (1920 / H > 2.2 ? 0.34 : 0.38);
        places.forEach((p, i) => {
          assert.ok(p.x >= words && p.x + p.w <= 1920 && p.y >= 0 && p.y + p.h <= H, `beside the words, ${label}`);
          for (const q of places.slice(i + 1)) assert.ok(apart(p, q), `none over another, ${label}`);
        });
      }
    }
  }
  assert.deepEqual(placesOf(hero("launch", 1149, phones), "st-shot").map((p) => [p.x, p.w]), [[927, 414], [1187, 414], [1446, 414]]);
});

// The first card's edge, turned toward the viewer, came out before the
// middle card in one 3D world with it.
test("the middle one of three store screenshots stands in front of both others in a still's hero", { skip: noChrome || (!available() && "ffmpeg not found"), timeout: 120_000 }, async () => {
  const files = { "shot-0.png": await plain(129, 280, [255, 0, 0]), "shot-1.png": await plain(129, 280, [0, 0, 255]), "shot-2.png": await plain(129, 280, [255, 0, 0]) };
  const pages = LOOKS.map((look) => ({ ...motion.stillHtml({ kind: "hero", look, W: 1920, H: 1149, brand: {}, fonts, mark: null, name: "Acme", title: "Notes", site: "acme.example", screen: null, shots: phones }), files }));
  const mid = placesOf(pages[0].html, "st-shot")[1];
  (await snapshots(pages)).forEach((shot, i) => {
    const { data, width } = pixelsOf(shot.png);
    for (const part of [0.04, 0.1, 0.5, 0.9, 0.96]) {
      const k = 4 * (Math.round(mid.y + mid.h / 2) * width + Math.round(mid.x + mid.w * part));
      assert.ok(data[k + 2] > 150 && data[k] < 100, `${LOOKS[i]}, ${part} of the way over the middle one: ${[...data.subarray(k, k + 3)]}`);
    }
  });
});

// The glow, flat in one 3D world with the turned window, stood before the
// left half of it and ended in a line across it.
test("the glow behind a still's window stands behind all of it", { skip: noChrome || (!available() && "ffmpeg not found"), timeout: 120_000 }, async () => {
  const files = { "screen.png": await plain(288, 180, [255, 255, 255]) };
  const pages = LOOKS.map((look) => ({ ...motion.stillHtml({ kind: "hero", look, W: 1920, H: 1149, brand: { accent: "#5B4FE9" }, fonts, mark: null, name: "Acme", title: "Notes", site: "acme.example", screen: { file: "screen.png", w: 2880, h: 1800 }, shots: [] }), files }));
  (await snapshots(pages)).forEach((shot, i) => {
    const { data, width } = pixelsOf(shot.png);
    for (let x = 1050; x < 1500; x += 25) {
      const k = 4 * (560 * width + x);
      assert.ok(data[k] > 235 && data[k + 1] > 235, `${LOOKS[i]}: ${[...data.subarray(k, k + 3)]} at ${x}`);
    }
  });
});

// Chrome draws a shadow in squares of 256 px, and one blurred far, as the
// camera's scale makes it, did not meet from square to square: along a line
// over the block the light jumped by up to 10 levels of 255.
test("the shadow and the glow round a zoom's block run on without a step", { skip: noChrome || (!available() && "ffmpeg not found"), timeout: 120_000 }, async () => {
  const capture = await plain(1600, 930, [255, 255, 255]);
  const pages = LOOKS.map((look) => {
    const page = motion.screenHtml({ mode: "zoom", look, port: false, seconds: 4, accent: "#5B4FE9", image: { file: "capture.png", w: 1600, h: 930 }, box: [200, 447, 388, 240] });
    return { html: page.html, files: { "capture.png": capture }, W: page.W, H: page.H, at: 3900 };
  });
  const shots = await snapshots(pages);
  shots.forEach((shot, i) => {
    const { data, width } = pixelsOf(shot.png);
    // Twelve rows at a time, as the grain over the picture is a level or two.
    const level = (x, y) => {
      let sum = 0;
      for (let k = 0; k < 12; k++) for (let c = 0; c < 3; c++) sum += data[4 * ((y + k) * width + x) + c];
      return sum / 36;
    };
    for (const y of [236, 920, 960]) {
      for (let x = 260; x < 1700; x++) {
        const step = level(x, y) - level(x - 1, y);
        assert.ok(Math.abs(step) < 1.8, `${LOOKS[i]}: a step of ${step.toFixed(1)} levels at ${x}, ${y}`);
      }
    }
  });
});

// The shadow's and the glow's boxes stand behind the whole block, and a
// picture with clear parts showed them through these, dark under its words.
test("a zoom's block stands on white where the picture is clear", { skip: noChrome || (!available() && "ffmpeg not found"), timeout: 120_000 }, async () => {
  const file = path.join(tmp(), "clear.png");
  await writePng(file, { data: Buffer.alloc(1600 * 1000 * 4), width: 1600, height: 1000 });
  const pages = LOOKS.map((look) => {
    const page = motion.screenHtml({ mode: "zoom", look, port: false, seconds: 4, accent: "#D9480F", image: { file: "capture.png", w: 1600, h: 1000 }, box: [60, 220, 700, 360] });
    return { html: page.html, files: { "capture.png": fs.readFileSync(file) }, W: page.W, H: page.H, at: 3900 };
  });
  (await snapshots(pages)).forEach((shot, i) => {
    const { data, width } = pixelsOf(shot.png);
    for (const [x, y] of [[600, 400], [800, 700], [1200, 380], [1300, 640]]) {
      const k = 4 * (y * width + x);
      assert.ok(Math.min(data[k], data[k + 1], data[k + 2]) > 225, `${LOOKS[i]}: ${[...data.subarray(k, k + 3)]} at ${x}, ${y}`);
    }
  });
});

// On a desktop whose own setting smooths letters for its screen, black ones
// came out with red and blue edges.
test("black letters are drawn in greys alone", { skip: noChrome || (!available() && "ffmpeg not found"), timeout: 120_000 }, async () => {
  const [shot] = await snapshots([{ html: '<!doctype html><body style="margin:0;background:#fff;color:#000;font:40px sans-serif">Notes that think with you', W: 800, H: 100, at: 0 }]);
  const { data } = pixelsOf(shot.png);
  let dark = 0;
  for (let k = 0; k < data.length; k += 4) {
    if (data[k] < 100) dark++;
    assert.ok(Math.max(data[k], data[k + 1], data[k + 2]) - Math.min(data[k], data[k + 1], data[k + 2]) <= 8, `${[...data.subarray(k, k + 3)]}`);
  }
  assert.ok(dark > 100, "the letters are there");
});

test("a zoom's shadow and glow are drawn once, not blurred anew for each frame", () => {
  const { html } = motion.screenHtml({ mode: "zoom", look: "launch", port: false, seconds: 4, image: { file: "capture.png", w: 1600, h: 930 }, box: [200, 447, 388, 240] });
  for (const id of ["glow", "shade"]) assert.match(html, new RegExp(`<canvas class="cast" id="${id}"`));
  assert.doesNotMatch(html, /filter: "blur/);
});

test("a glow behind a zoom's flat or narrow block ends within its own box", () => {
  for (const box of [[40, 40, 1400, 120], [1200, 60, 300, 700]]) {
    const { html } = motion.screenHtml({ mode: "zoom", look: "gridline", port: false, seconds: 4, image: { file: "capture.png", w: 1600, h: 930 }, box });
    assert.match(html, /\.halo2\{[^}]*radial-gradient\(closest-side,/);
  }
});

test("a scroll clip's window is as tall as a picture that does not fill it, and as tall as before for a longer one", () => {
  const windowOf = (w, h, look = "gridline") => {
    const { html } = motion.deviceHtml({ mode: "scroll", look, port: false, seconds: 5, accent: "#5B4FE9", image: { file: "screen.png", w, h }, fonts });
    const [, top, width, height] = /\.dev\{position:absolute;left:\d+px;top:(\d+)px;width:(\d+)px;height:(\d+)px/.exec(html).map(Number);
    return { top, width, height, view: Number(/\.view\{[^}]*height:(\d+)px/.exec(html)[1]) };
  };
  for (const look of LOOKS) {
    for (const [w, h] of [[3200, 2132], [1600, 930], [2000, 500]]) {
      const win = windowOf(w, h, look);
      assert.equal(win.view, Math.round((win.width * h) / w), `${look}, ${w}x${h}`);
      assert.equal(win.height, win.view + 44, `${look}, ${w}x${h}`);
      assert.ok(Math.abs(win.top - ((1080 - win.height) / 2 - 10)) <= 1, `${look}, ${w}x${h}: in the frame's middle`);
    }
    assert.deepEqual(windowOf(1600, 4000, look), { top: 65, width: 1267, height: 930, view: 886 });
  }
});

test("a point's number is whole, beside its words and in its disc, with one digit or two", { skip: noChrome, timeout: 120_000 }, async () => {
  const cases = [];
  for (const look of LOOKS) for (const port of [false, true]) for (const value of ["9", "88"]) cases.push({ look, port, value });
  // Letters as wide as any brand's: the system's own here, stretched.
  const pages = cases.map(({ look, port, value }) => {
    const page = sceneOf({ type: "point", value, title: "open source *kits*", icon: "package" }, look, port);
    return { ...page, html: page.html.replace("</head>", "<style>.numeral{font-family:Verdana,'DejaVu Sans',sans-serif!important}</style></head>") };
  });
  const seen = await measured(pages, `() => {
    const of = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, x2: r.right, y2: r.bottom }; };
    const n = document.querySelector(".numeral");
    const range = document.createRange();
    range.selectNodeContents(n);
    const wrap = document.querySelector(".numwrap"), disc = document.querySelector(".pdisc"), title = document.querySelector(".mk").parentElement.closest("h1,h2,.title,.fit") || document.querySelector(".mk");
    return { ink: of(range), cut: wrap ? getComputedStyle(wrap).overflow : "visible", disc: disc && of(disc), title: of(title) };
  }`);
  cases.forEach(({ look, port, value }, i) => {
    const { ink, cut, disc, title } = seen[i];
    const label = `${value}, ${look}, ${port ? "9:16" : "16:9"}: ${JSON.stringify(seen[i])}`;
    assert.equal(cut, "visible", label);
    assert.ok(ink.x >= -10 && ink.x2 <= (port ? 1080 : 1920), `in the frame, ${label}`);
    if (disc) assert.ok(ink.x >= disc.x && ink.x2 <= disc.x2, `in its disc, ${label}`);
    else if (!port && look !== "aurora") assert.ok(ink.x2 <= title.x - 10, `beside its words, ${label}`);
  });
});

// The mask a word rises out of stayed round it: it cut a slanted letter at its
// side, and ended the light round a marked word in a box. A card wiped in lost
// its ring and its shadow the same way.
const BARE = ".lf-mask,[data-a=wipe]{clip-path:none!important;overflow:visible!important}";
const GONE = ".lf-mask,[data-a=wipe]{visibility:hidden!important}";
const REVEALED = [
  { type: "bigword", title: "Jiffy" },
  { type: "compare", title: "Before and *after*", items: [{ label: "Yesterday", text: "Files by mail" }, { label: "Today", text: "One shared page" }] },
];
// Each page's picture as it is and with `style` added, both of the one page:
// Chrome sets the letters of two pages a part of a pixel apart.
async function inBoth(pages) {
  const browser = await launch({ W: 1920, H: 1080 });
  const out = [];
  try {
    for (const { html, W, H, at, style } of pages) {
      const dir = tmp();
      fs.writeFileSync(path.join(dir, "index.html"), html);
      const { page } = await openPage(browser, dir, { W, H });
      const shot = async () => pixelsOf(Buffer.from((await page.call("Page.captureScreenshot", { format: "png" })).data, "base64")).data;
      await evaluate(page, `__lfAdvance(${at})`);
      const seen = await shot();
      await evaluate(page, `document.head.insertAdjacentHTML("beforeend", "<style>${style}</style>")`);
      out.push([seen, await shot()]);
      await browser.send("Target.closeTarget", { targetId: page.targetId }).catch(() => {});
    }
  } finally {
    browser.close();
  }
  return out;
}
// The pixels of two pictures that differ by more than `by` in a color.
function differing([seen, wanted], by) {
  const at = [];
  for (let k = 0; k < seen.length; k += 4) if ([0, 1, 2].some((c) => Math.abs(seen[k + c] - wanted[k + c]) > by)) at.push(k / 4);
  return at;
}
test("nothing is cut from a scene's words and cards once they are in place, and nothing shows before they come", { skip: noChrome || (!available() && "ffmpeg not found"), timeout: 300_000 }, async () => {
  // At 0 ms every word waits, and the light round a marked one with it.
  const cases = LOOKS.flatMap((look) => [...[false, true].flatMap((port) => REVEALED.map((spec) => ({ look, port, spec, at: 3900, style: BARE }))), { look, port: false, spec: REVEALED[1], at: 0, style: GONE }]);
  const pairs = await inBoth(cases.map(({ look, port, spec, at, style }) => ({ ...sceneOf(spec, look, port), at, style })));
  pairs.forEach((pair, i) => {
    const { look, port, spec, at } = cases[i];
    // The edges of letters are smoothed another way once the mask is gone, by
    // 553 pixels of a bigword on Ubuntu 22.04, in lines one or two wide: of its
    // pixels those count that differ with all round them. That gave 0, and 448
    // where it was cut at 0.15 em. Cards have no such edge: 0 pixels, and at
    // least 2,203 of one wiped in without room for its ring and its shadow.
    const all = new Set(differing(pair, 8));
    const wide = port ? 1080 : 1920;
    const inside = (k) => [-1, 0, 1].every((y) => [-1, 0, 1].every((x) => all.has(k + y * wide + x)));
    const other = spec.type === "bigword" ? [...all].filter(inside).length : all.size;
    assert.ok(other < (spec.type === "bigword" ? 40 : 400), `${spec.type}, ${look}, ${port ? "9:16" : "16:9"}, at ${at} ms: ${other} pixels are not as they should be`);
  });
});

// Figures hang lower in some typefaces than in the looks' own: their feet were
// cut off flat, and those far below the line went past the foot of a wide page
// or stood on the title of an upright one. Here any typeface hangs so low.
const LOW = `<style>@font-face{font-family:"Low";src:${["Noto Sans Bold", "DejaVu Sans Bold", "Liberation Sans Bold", "Arial Bold"].map((name) => `local("${name}")`)};ascent-override:125%;descent-override:5%}.numeral{font-family:"Low"!important}</style>`;
test("a point's number stands whole on its foot, in a typeface with low figures too", { skip: noChrome || (!available() && "ffmpeg not found"), timeout: 300_000 }, async () => {
  const cases = ["gridline", "journal", "launch"].flatMap((look) => [false, true].flatMap((port) => ["8", "88"].map((value) => ({ look, port, value }))));
  const pages = cases.map(({ look, port, value }) => {
    const page = sceneOf({ type: "point", value, title: "open source *kits*", icon: "package" }, look, port);
    return { ...page, html: page.html.replace("</head>", `${LOW}</head>`), style: ".numwrap{clip-path:none!important}" };
  });
  const pairs = await inBoth(pages);
  const feet = await measured(pages, `() => {
    const el = document.querySelector(".numeral"), pen = document.createElement("canvas").getContext("2d"), range = document.createRange();
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(el);
    pen.font = [fontWeight, fontSize, fontFamily].join(" ");
    range.selectNodeContents(el);
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down, actualBoundingBoxDescent: ink } = pen.measureText(el.textContent);
    const { top, height } = range.getBoundingClientRect();
    return { foot: top + (height * (up + ink)) / (up + down), rule: [...document.querySelectorAll(".rule")].at(-1).getBoundingClientRect().top };
  }`);
  cases.forEach(({ look, port, value }, i) => {
    // Its edge is smoothed another way without the wrap, up to 5,417 pixels of
    // it, none by half of what lies between its color and the ground's.
    const cut = differing(pairs[i], 150).length;
    const label = `${value}, ${look}, ${port ? "9:16" : "16:9"}: ${cut} pixels cut, ${JSON.stringify(feet[i])}`;
    assert.ok(cut < 40, label);
    assert.ok(feet[i].foot <= (port ? feet[i].rule - 8 : 1060), label);
  });
});

// Strings that do not line up change at half way (timeline.js): the masks went
// from shut to open in one frame, and the light under each word came on at once.
test("the mask of a rising word opens over a time, not in one frame", { skip: noChrome, timeout: 120_000 }, async () => {
  // How far below its word's foot the first word's mask shows, in em, a step
  // of a thirtieth of a second at a time.
  const feet = `() => Array.from({ length: 60 }, (_, i) => {
    window.__seek(i * (100 / 3));
    const mask = document.querySelector(".lf-mask");
    const sides = mask.style.clipPath.match(/-?[\\d.]+(?:px|em)/g).map((side) => parseFloat(side) / (side.endsWith("px") ? parseFloat(getComputedStyle(mask).fontSize) : 1));
    return -(sides[2] ?? sides[0]);
  })`;
  const all = await measured(LOOKS.map((look) => ({ ...sceneOf({ type: "headline", title: "Notes that *think* with you" }, look), at: 0 })), feet);
  all.forEach((steps, i) => {
    const said = `${LOOKS[i]}: ${steps.map((foot) => foot.toFixed(2))}`;
    assert.ok(Math.abs(steps[0] - 0.15) < 0.01 && Math.abs(steps.at(-1) - 3) < 0.01, said);
    assert.ok(steps.every((foot, k) => !k || foot >= steps[k - 1]), said);
    assert.ok(steps.filter((foot) => foot > 0.2 && foot < 2.95).length >= 3, said);
  });
});

test("a chat's name stands over its own bubble, on its side, as it is written", { skip: noChrome, timeout: 120_000 }, async () => {
  const items = [{ from: "me", text: "make a launch film for acme.example" }, { from: "Acme", text: "Done" }, { from: "Ann", text: "Thanks" }];
  const cases = LOOKS.flatMap((look) => [[look, false], [look, true]]);
  const seen = await measured(cases.map(([look, port]) => sceneOf({ type: "chat", title: "Ask your agent", items }, look, port)), `() => [...document.querySelectorAll(".ch-from")].map((el) => {
    const a = el.getBoundingClientRect(), b = el.nextElementSibling.getBoundingClientRect();
    return { off: Math.round(a.left - b.left), over: a.bottom <= b.top + 2, letters: getComputedStyle(el).textTransform };
  })`);
  seen.forEach((names, i) => {
    assert.equal(names.length, 2);
    for (const name of names) assert.ok(name.off >= 0 && name.off < 60 && name.over && name.letters === "none", `${cases[i]}: ${JSON.stringify(name)}`);
  });
});

// ─── the logo close ──────────────────────────────────────────────────────
// A close of a plain mark, on its own ground, with an address under it.
const closeOf = (look, { port = false, accent = "#3366FF", background = null, ground = "#FFFFFF", light = false, site = "acme-notes.example" } = {}) =>
  motion.logoHtml({ style: look, portrait: port, brand: { accent, background }, mark: { file: "mark.png", w: 700, h: 200, icon: false, light }, ground, site, lang: "en" }, { fonts, seconds: 4, icon: iconSvg });

// The light bleached dark letters on a pale ground, "like the letters being
// rubbed out", and its sound went with it.
test("a light crosses the closing logo only where the mark takes it, and its sparkle is heard only then", () => {
  for (const look of LOOKS) {
    for (const port of [false, true]) {
      const [lit, plainClose] = [closeOf(look, { port, light: true }), closeOf(look, { port, light: false })];
      const sounds = ({ cues }) => cues.map((cue) => cue.sfx);
      const label = `${look}, ${port ? "9:16" : "16:9"}`;
      assert.match(lit.html, /<div class="lg-sheen"/, label);
      assert.doesNotMatch(plainClose.html, /<div class="lg-sheen"/, label);
      assert.equal(sounds(plainClose).includes("sparkle"), false, label);
      assert.deepEqual(sounds(plainClose), sounds(lit).filter((sfx) => sfx !== "sparkle"), label);
    }
  }
  assert.ok(closeOf("launch", { light: true }).cues.some((cue) => cue.sfx === "sparkle"));
});

test("a film's close has the light for a logo on a dark ground and none for dark letters on a light one", { skip: !available() && "ffmpeg not found" }, async () => {
  for (const [ground, letter, light] of [[[255, 255, 255], [27, 29, 36], false], [[20, 22, 31], [233, 181, 88], true]]) {
    const data = Buffer.alloc(800 * 300 * 4);
    for (let y = 0; y < 300; y++) for (let x = 0; x < 800; x++) data.set([...(y >= 100 && y < 200 && x >= 100 && x < 700 && (x - 100) % 75 < 50 ? letter : ground), 255], 4 * (y * 800 + x));
    const work = tmp();
    await writePng(path.join(work, "logo.png"), { data, width: 800, height: 300 });
    const clip = { kind: "logo", index: 0, render: 4, logoFile: path.join(work, "logo.png"), site: "acme-notes.example" };
    const page = await buildClip(clip, { look: "launch", port: false, fonts, colours: {}, work, lang: "en", brand: null, notes: [], homes: null });
    assert.equal(/<div class="lg-sheen"/.test(page.html), light);
    assert.equal(page.cues.some((cue) => cue.sfx === "sparkle"), light);
  }
});

// Near black letters stood on a near black pill in pop, for a brand whose
// accent is light. The close as it is drawn at its end, with its address and
// without it: every pixel the address inks, against what lies behind it.
const linear = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const brightness = (data, i) => 0.2126 * linear(data[i]) + 0.7152 * linear(data[i + 1]) + 0.0722 * linear(data[i + 2]);
function contrastOfInk(shown, hidden) {
  const inked = [];
  for (let i = 0; i < shown.data.length; i += 4) {
    const change = [0, 1, 2].reduce((sum, c) => sum + Math.abs(shown.data[i + c] - hidden.data[i + c]), 0);
    if (change > 6) inked.push([change, Math.max(brightness(shown.data, i), brightness(hidden.data, i)) + 0.05, Math.min(brightness(shown.data, i), brightness(hidden.data, i)) + 0.05]);
  }
  // The soft edges of the letters are part ink, part ground: the middle of
  // the fifth that changes most is ink.
  inked.sort((a, b) => b[0] - a[0]);
  const ink = inked[Math.floor(inked.length / 10)];
  return ink ? ink[1] / ink[2] : 1;
}
test("the address under the closing logo stands out from what it stands on, in every look and with any accent", { skip: noChrome || (!available() && "ffmpeg not found"), timeout: 240_000 }, async () => {
  const ACCENTS = ["#E9B558", "#FFE600", "#0A0A0A", "#FFFFFF", "#7A7A7A", "#1F4FD8"];
  const mark = await plain(70, 20, [233, 181, 88]);
  const browser = await launch({ W: 1920, H: 1080 });
  try {
    for (const look of LOOKS) {
      for (const [i, accent] of ACCENTS.entries()) {
        for (const port of [i % 2 === 0, i % 2 === 1].slice(0, accent === "#FFFFFF" ? 2 : 1)) {
          const close = closeOf(look, { port, accent, background: "#14161F", ground: "#14161F" });
          const dir = tmp();
          fs.writeFileSync(path.join(dir, "index.html"), close.html);
          fs.writeFileSync(path.join(dir, "mark.png"), mark);
          const { page } = await openPage(browser, dir, { W: close.W, H: close.H });
          const box = await evaluate(page, `(() => { __lfAdvance(3600); const b = document.querySelector(".lg-site>span:last-child").getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height, scale: 1 }; })()`);
          const shot = async () => pixelsOf(Buffer.from((await page.call("Page.captureScreenshot", { format: "png", clip: box })).data, "base64"));
          const shown = await shot();
          await evaluate(page, `document.querySelector(".lg-site>span:last-child").style.visibility = "hidden"; true`);
          const found = contrastOfInk(shown, await shot());
          assert.ok(found >= 4.5, `${look}, ${accent}, ${port ? "9:16" : "16:9"}: ${found.toFixed(2)} to 1`);
          await browser.send("Target.closeTarget", { targetId: page.targetId });
        }
      }
    }
  } finally {
    browser.close();
  }
});

// In pop the marked word of a headline stands on a sticker of the accent, which
// is near black on a field yellow does not stand out from: the word was near
// black too, and a headline ended in an empty box.
test("a headline's marked word stands out from what it stands on, in every look and with any accent", { skip: noChrome, timeout: 120_000 }, async () => {
  const cases = [];
  for (const look of LOOKS) {
    // Two titles whose scenes stand on the two grounds pop changes between.
    for (const accent of ["#FFE600", "#E9B558", "#FFFFFF", "#0A0A0A", "#7A7A7A", "#1F4FD8"]) for (const title of ["Book a quiet room by the *hour*", "Notes that find *you*"]) cases.push({ look, accent, title });
  }
  const pages = cases.map(({ look, accent, title }) => {
    const { scene, problems } = parseScene({ type: "headline", title }, { look, brand: { accent } });
    assert.deepEqual(problems, []);
    return { ...motion.sceneHtml(scene, { fonts, seconds: 4, icon: iconSvg }), at: 3900 };
  });
  const seen = await measured(pages, `() => {
    const word = document.querySelector(".mk");
    let ground = word;
    while (ground && /rgba\\(0, 0, 0, 0\\)|transparent/.test(getComputedStyle(ground).backgroundColor)) ground = ground.parentElement;
    return [getComputedStyle(word).color, ground ? getComputedStyle(ground).backgroundColor : ""];
  }`);
  const hex = (colour) => `#${colour.match(/[\d.]+/g).slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  const grounds = new Set();
  cases.forEach(({ look, accent, title }, i) => {
    const [ink, ground] = seen[i];
    const label = `${look}, ${accent}, ${title}: ${ink} on ${ground}`;
    assert.ok(ground, label);
    if (look === "pop") grounds.add(ground);
    const found = motion.helpers.contrast(hex(ink), hex(ground));
    assert.ok(found >= 3, `${label}, ${found.toFixed(2)} to 1`);
  });
  assert.ok(grounds.size > 2, "pop's sticker took more than one colour");
});
