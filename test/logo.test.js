"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { prepareLogo, prepareIcon } = require("../src/logo");
const { available, readPixels, writePng, mustRun } = require("../src/ffmpeg");

const fixture = path.join(__dirname, "fixtures", "acme");
const noFfmpeg = !available();
const { tmp } = require("./tmp");

test("a header logo is cut out and keyed off its ground", { skip: noFfmpeg && "ffmpeg not found" }, async () => {
  const out = path.join(tmp(), "mark.png");
  const mark = await prepareLogo(path.join(fixture, "logo-header.png"), out);
  assert.equal(mark.ground, "#FFFFFF");
  // The mark itself is at most 42% of the frame's width; its keyed margin
  // comes on top.
  assert.ok(mark.w > 300 && mark.w <= 0.6 * 1920, `width ${mark.w}`);
  const px = readPixels(out);
  // The corners are clear; the purple square of the mark is solid.
  assert.equal(px.data[3], 0);
  let solid = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] === 255) solid++;
  assert.ok(solid > 0.1 * px.width * px.height, "the mark is solid");
});

test("a logo cut off at an edge is refused", { skip: noFfmpeg && "ffmpeg not found" }, async () => {
  const dir = tmp();
  const cut = path.join(dir, "cut.png");
  // Cuts through the middle of the square mark, a margin of ground on the left.
  await mustRun(["-i", path.join(fixture, "logo-header.png"), "-vf", "crop=100:240:0:0", cut], "cropping");
  await assert.rejects(prepareLogo(cut, path.join(dir, "m.png")), /runs off the right edge/);
});

test("a page screenshot is not taken for a logo", { skip: noFfmpeg && "ffmpeg not found" }, async () => {
  const dir = tmp();
  await assert.rejects(prepareLogo(path.join(fixture, "screenshot-1.png"), path.join(dir, "m.png")), /not a logo|too small/);
});

test("an app icon is kept whole", { skip: noFfmpeg && "ffmpeg not found" }, async () => {
  const icon = await prepareIcon(path.join(fixture, "app-icon.png"), path.join(tmp(), "icon.png"));
  assert.equal(icon.icon, true);
  assert.equal(icon.ground, "#5B4FE9");
});

// Pictures drawn pixel by pixel, so no typeface is needed: a letter is a bar.
// `paint(x, y)` gives a pixel's colour, or nothing for the ground, which is
// clear where it is null.
async function picture(width, height, ground, paint) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const colour = paint(x, y) || ground;
    if (colour) data.set([...colour, 255], 4 * (y * width + x));
  }
  const file = path.join(tmp(), "picture.png");
  await writePng(file, { data, width, height });
  return file;
}
const WHITE = [255, 255, 255];
const NAVY = [18, 53, 91];
const INK = [27, 29, 36];
// A row of `n` letters from x0 to x1, each a bar two thirds of its place wide.
const letters = (n, x0, y0, x1, y1, colour) => (x, y) => (x >= x0 && x < x1 && y >= y0 && y < y1 && (((x - x0) / (x1 - x0)) * n) % 1 < 0.66 ? colour : null);
const shade = (colour, x, y) => (typeof colour === "function" ? colour(x, y) : colour);
const disc = (cx, cy, r, colour) => (x, y) => ((x - cx) ** 2 + (y - cy) ** 2 < r * r ? shade(colour, x, y) : null);
const plate = (x0, y0, x1, y1, colour) => (x, y) => (x >= x0 && x < x1 && y >= y0 && y < y1 ? shade(colour, x, y) : null);
const over = (...parts) => (x, y) => { for (const part of parts) { const colour = part(x, y); if (colour) return colour; } return null; };
// The same with the soft edges a browser draws: the mean of sixteen places in a pixel.
const soft = (paint, ground) => (x, y) => {
  const places = Array.from({ length: 16 }, (_, i) => paint(x + (i % 4) / 4, y + Math.floor(i / 4) / 4) || ground);
  return [0, 1, 2].map((c) => places.reduce((sum, colour) => sum + colour[c], 0) / 16);
};
const mark = (file) => prepareLogo(file, path.join(tmp(), "mark.png"));
// Shades of clay with a grain, as a camera gives them.
const clay = (x, y) => { const v = 90 + 110 * Math.sin((x + y) / 170) ** 2 + ((x * 7919 + y * 104729) % 23); return [v, v * 0.7, v * 0.5]; };

test("a logo in a file of a screen's size and shape is taken: a sign over its name, as large as easybrandkit saves them and larger", { skip: noFfmpeg && "ffmpeg not found" }, async () => {
  for (const k of [1, 2]) {
    const at = (part) => (x, y) => part(x / k, y / k);
    const petals = [0, 1, 2, 3, 4, 5].map((i) => disc(500 + 130 * Math.cos((i * Math.PI) / 3), 260 + 130 * Math.sin((i * Math.PI) / 3), 58, [140, 47, 32]));
    const file = await picture(1000 * k, 790 * k, [255, 244, 220], at(over(...petals, disc(500, 260, 40, [214, 128, 60]), letters(15, 90, 520, 910, 590, INK), letters(18, 260, 640, 740, 670, [168, 67, 28]))));
    assert.equal((await mark(file)).ground, "#FFF4DC", `at ${1000 * k} px`);
  }
});

test("a logo whose sign has a photo's many tones is taken with its name beside it", { skip: noFfmpeg && "ffmpeg not found" }, async () => {
  const stone = (x, y) => [40 + (x % 200), 60 + ((y * 3) % 150), 30 + ((x + y) % 120)];
  const file = await picture(1000, 410, [253, 253, 253], over(disc(200, 205, 100, stone), letters(12, 380, 178, 940, 232, INK)));
  assert.equal((await mark(file)).ground, "#FDFDFD");
});

test("a gradient sign and a short, bold name, which cover more of their box than a third, are taken as a logo", { skip: noFfmpeg && "ffmpeg not found" }, async () => {
  const gradient = (x, y) => [60 + (x % 190), 40 + ((y * 2) % 190), 90 + ((x + y) % 150)];
  const file = await picture(840, 260, WHITE, over(plate(30, 30, 230, 230, gradient), letters(7, 280, 80, 810, 180, INK)));
  assert.equal((await mark(file)).ground, "#FFFFFF");
});

test("a photo and a page are not taken for a logo, in whichever way they are near one", { skip: noFfmpeg && "ffmpeg not found" }, async () => {
  const lines = (n, x0, x1, y0, step, tall) => Array.from({ length: n }, (_, i) => letters(Math.round((x1 - x0) / 22), x0, y0 + i * step, x1, y0 + i * step + tall, INK));
  const menu = letters(16, 60, 24, 1140, 44, INK);
  // A page of the middle: a menu, a headline of two lines, a button and a foot.
  const hero = over(letters(3, 40, 30, 130, 50, INK), letters(4, 980, 30, 1240, 46, INK), letters(8, 340, 280, 940, 330, INK), letters(6, 420, 350, 860, 400, INK), plate(560, 460, 720, 510, NAVY), letters(4, 540, 760, 740, 770, INK));
  // The board easybrandkit draws of a brand: a panel of its ground, colors and lines of small type.
  const board = over(...lines(2, 960, 1520, 120, 60, 20), ...[0, 1, 2, 3].map((i) => plate(960 + 145 * i, 660, 1080 + 145 * i, 780, [NAVY, INK, [214, 58, 38], [233, 181, 88]][i])), plate(60, 60, 780, 640, NAVY));
  const near = {
    "a page of text": await picture(1440, 900, WHITE, over(...lines(18, 120, 1320, 60, 45, 16))),
    "the start of a page, a headline and little else": await picture(1200, 750, WHITE, over(menu, letters(8, 60, 140, 900, 280, INK), letters(8, 60, 320, 840, 460, INK), letters(20, 60, 520, 300, 536, INK))),
    "a page of the middle, sparse and level": await picture(1280, 800, WHITE, hero),
    "a brand's board, a dark panel and small type": await picture(1600, 840, WHITE, board),
    "a page's banner of one color": await picture(1200, 750, WHITE, over(menu, letters(8, 300, 330, 900, 420, WHITE), plate(0, 80, 1200, 640, NAVY))),
    "a cup on a plain ground, one piece of few tones": await picture(1200, 1500, [236, 232, 226], disc(600, 740, 520, (x, y) => (Math.hypot(x - 600, y - 740) > 300 ? clay(x, y) : null))),
    "a bowl that fills its box, of many tones": await picture(1400, 1400, WHITE, disc(700, 700, 420, (x, y) => [40 + (x % 200), 60 + ((y * 3) % 150), 30 + ((x + y) % 120)])),
  };
  for (const [name, file] of Object.entries(near)) await assert.rejects(mark(file), { message: "it looks like a photo or a page, not a logo", refused: true }, name);
});

// By the mean brightness of the two, a bright sign took a dark name with it
// onto near-black, where only the sign was seen.
test("a see-through logo is set on the ground on which all of it is seen", { skip: noFfmpeg && "ffmpeg not found" }, async () => {
  const YELLOW = [255, 201, 51];
  const groundOf = async (sign, name) => (await mark(await picture(900, 260, null, over(disc(130, 130, 95, sign), letters(9, 330, 115, 830, 155, name))))).ground;
  assert.equal(await groundOf(YELLOW, [34, 40, 49]), "#FFFFFF", "a yellow sign and a dark name");
  assert.equal(await groundOf(NAVY, WHITE), "#111318", "a dark sign and a white name");
  assert.equal(await groundOf([214, 58, 38], WHITE), "#111318", "a red sign and a white name");
  assert.equal(await groundOf(YELLOW, YELLOW), "#111318", "one bright color, seen on both");
  assert.equal(await groundOf([31, 79, 216], [31, 79, 216]), "#FFFFFF", "one deep color, seen on both");
});

// The light of the close is a band of white: it takes dark letters nearer to
// a light ground, "like the letters being rubbed out", and lifts light ones
// off a dark one.
test("the close's light crosses a mark only where it does not rub its letters out", { skip: noFfmpeg && "ffmpeg not found" }, async () => {
  const name = (colour) => letters(9, 200, 150, 800, 250, colour);
  const lights = async (ground, paint) => (await mark(await picture(1000, 400, ground, paint))).light;
  assert.equal(await lights(WHITE, name(INK)), false, "dark letters on white");
  assert.equal(await lights([255, 196, 61], name([60, 20, 30])), false, "dark letters on yellow");
  assert.equal(await lights([20, 22, 31], name([233, 181, 88])), true, "yellow letters on near black");
  assert.equal(await lights([20, 22, 31], name(WHITE)), false, "white letters, on which a white light is not seen");
  const small = async (paint) => (await mark(await picture(300, 80, [11, 13, 18], soft(paint, [11, 13, 18])))).light;
  assert.equal(await small(letters(20, 60.4, 30.4, 240.4, 50.4, WHITE)), false, "small white letters, whose soft edges alone would show it");
  assert.equal(await small(over(disc(40, 40, 18, [214, 58, 38]), letters(12, 80.4, 30.4, 240.4, 50.4, WHITE))), true, "small white letters beside a red sign, which shows it");
  assert.equal(await lights(WHITE, over(name(WHITE), plate(100, 60, 900, 340, NAVY))), true, "white letters on a dark plate of the logo's own");
  for (const ground of [WHITE, [16, 16, 16]]) {
    for (const [colour, light] of [[[214, 58, 38], false], [[200, 16, 46], false], [NAVY, true]]) {
      assert.equal(await lights(ground, over(name(WHITE), plate(100, 60, 900, 340, colour))), light, `white letters on a plate of ${colour}, on ${ground}: on a red one they go pale with it`);
    }
  }
  // A light line along a badge's inside, and one along its round edge.
  const framed = over(name(WHITE), plate(126, 86, 874, 314, NAVY), plate(118, 78, 882, 322, WHITE), plate(100, 60, 900, 340, NAVY));
  assert.equal(await lights(WHITE, framed), true, "a dark plate with a light line inside its edge");
  const seal = over(letters(5, 400, 170, 600, 230, WHITE), disc(500, 200, 140, INK), disc(500, 200, 146, WHITE), disc(500, 200, 165, INK));
  assert.equal(await lights(WHITE, seal), true, "a round dark badge with a light ring inside its edge");
  const ring = (inner) => over(inner, disc(500, 200, 155, WHITE), disc(500, 200, 165, INK));
  assert.equal(await lights(WHITE, ring(letters(4, 400, 150, 600, 250, INK))), false, "dark letters in a dark ring");
  assert.equal(await lights(WHITE, over(plate(100, 100, 300, 300, NAVY), letters(9, 360, 160, 900, 240, NAVY))), false, "dark letters beside a dark sign");
  assert.equal(await lights(WHITE, over(plate(300, 60, 380, 340, INK), plate(620, 60, 700, 340, INK), plate(300, 160, 700, 240, INK))), false, "one bold black letter");
  const icon = async (ground, colour) => (await prepareIcon(await picture(512, 512, ground, disc(256, 256, 120, colour)), path.join(tmp(), "icon.png"))).light;
  assert.deepEqual([await icon([91, 79, 233], WHITE), await icon(WHITE, INK), await icon([255, 230, 0], WHITE)], [true, false, false], "an app's icon, by its own ground");
});
