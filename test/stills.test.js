"use strict";
// The stills' pages are tested as HTML; making them needs Chrome and ffmpeg
// and is skipped when either is missing.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn, spawnSync } = require("child_process");
const { once } = require("events");
const { findChrome, launch, openPage, evaluate } = require("../src/chrome");
const { available, probe, readPixels } = require("../src/ffmpeg");
const { makeStills, siteOn, isAddress, heroWords, parseTargets, galleryClips, TARGETS } = require("../src/stills");
const motion = require("../src/motion");
const { readBrand } = require("../src/brand");
const { planFilm } = require("../src/plan");
const { tmp, bigPicture, preload, noChromeHere } = require("./tmp");
const { windowPart, stillPictures } = require("../src/stills");
const { PLAIN } = require("../src/stand");
const { stillHtml } = require("../src/motion");

const skip = !findChrome() ? "Chrome not found" : !available() ? "ffmpeg not found" : noChromeHere;
const noShell = process.platform === "win32" ? "the stand-in ffmpeg is a shell script" : skip;
const fixture = path.join(__dirname, "fixtures", "acme");
const fonts = { css: "", head: "Inter", body: "Inter", label: "JetBrains Mono", weight: { head: 700, body: 500 } };

test("targets: their names and sizes, and one that is not a target", () => {
  assert.deepEqual(parseTargets(), ["ph", "og", "x", "play", "chrome", "appstore"]);
  assert.deepEqual(parseTargets("og, x,og"), ["og", "x"]);
  assert.throws(() => parseTargets("tiktok"), /choose from ph, og, x, play, chrome, appstore/);
  const sizes = Object.values(TARGETS).flat().filter((t) => t.kind !== "frames").map((t) => `${t.name} ${t.W}x${t.H}`);
  assert.deepEqual(sizes, ["ph-1 1270x760", "ph-thumbnail 240x240", "og 1200x630", "x 1600x900", "play-feature 1024x500", "chrome-small 440x280", "chrome-marquee 1400x560",
    "appstore-header 3840x1646", "appstore-search 3840x2560"]);
});

test("the gallery takes the film's scenes but the opener and the screen the first picture shows", () => {
  const clip = (kind, type) => ({ kind, scene: type ? { type } : undefined });
  const clips = [clip("scene", "opener"), clip("screen"), clip("scene", "headline"), clip("scene", "features"), clip("shots"), clip("scene", "number"), clip("logo")];
  const kinds = (list) => list.map((c) => (c.scene ? c.scene.type : c.kind));
  assert.deepEqual(kinds(galleryClips(clips, { heroScreen: true })), ["headline", "features", "shots", "number", "logo"]);
  // Six would be one too many: a screen goes before a scene does.
  assert.deepEqual(kinds(galleryClips(clips, { heroScreen: false })), ["headline", "features", "shots", "number", "logo"]);
  const longer = [...clips.slice(0, 3), clip("phone"), ...clips.slice(3)];
  const g = galleryClips(longer, { heroScreen: true });
  assert.equal(g.length, 5);
  assert.equal(g[g.length - 1].kind, "logo");
  assert.ok(!g.some((c) => c.kind === "phone"), "a phone goes before a scene");
});

// The opener is in no other picture of the gallery. Up to 0.4.3 the first one
// said its text alone, as its title is most often the name, which the mark
// says.
test("the first picture says the opener whole where its title is not the brand's name, and the name once where it is", () => {
  const brand = { name: "Acme Notes: write it down", host: "acme-notes.example", description: "Notes for teams" };
  const words = (title, text, more = {}) => heroWords({ opener: { scene: { title, text } }, brand, site: "acme-notes.example", mark: true, ...more });
  assert.deepEqual(words("Free kits for makers.", "One place."), { name: "Acme Notes: write it down", lead: "Free kits for makers.", title: "*One place.*" });
  assert.deepEqual(words("Write *once*", ""), { name: "Acme Notes: write it down", lead: "", title: "Write *once*" });
  // The name, as the brand has it, as its address does, or the start of it.
  for (const name of ["Acme Notes", "ACME-NOTES", "Acme Notes: Write it down", "*Acme* Notes"]) {
    assert.deepEqual(words(name, "Notes that think with you"), { name: name.replace(/\*/g, ""), lead: "", title: "Notes that *think* with you" });
  }
  assert.equal(words("Acme Notes", "").title, "Notes for *teams*");
  assert.equal(words("Acme No", "Text here").lead, "Acme No");
  // With no mark the name is written, and a title said there is not said twice.
  assert.equal(words("Free kits for makers.", "One place.", { mark: false }).name, "Acme Notes: write it down");
  assert.deepEqual(heroWords({ opener: { scene: { title: "Free kits", text: "One place" } }, brand: null, site: "", mark: false }), { name: "Free kits", lead: "", title: "*One place*" });
  assert.equal(heroWords({ opener: { scene: { title: "Free kits", text: "One place" } }, brand: null, site: "", mark: true }).lead, "Free kits");
  assert.deepEqual(heroWords({ opener: undefined, headline: { scene: { title: "Find *it*" } }, brand, site: "", mark: true }), { name: "Acme Notes: write it down", lead: "", title: "Find *it*" });
  const hero = (lead) => motion.stillHtml({ kind: "hero", look: "launch", W: 1920, H: 1149, brand: {}, fonts, mark: { file: "mark.png", w: 560, h: 240 }, name: "Acme", lead, title: "*One place.*", site: "acme.example", screen: null, shots: [] }).html;
  assert.match(hero("Free kits for makers."), />Free kits for makers\.<br><span class="mk">One place\.<\/span><\/div>/);
  assert.doesNotMatch(hero(""), /<br>/);
});

test("the stills say the close's address as film.json has it, and the brand's own as a browser shows it", () => {
  const brand = { host: "xn--ekerleme-mwb.com" };
  assert.equal(siteOn({ site: "xn--ekerleme-mwb.com/tr" }, brand), "xn--ekerleme-mwb.com/tr");
  for (const close of [undefined, {}, { site: "" }]) assert.equal(siteOn(close, brand), "\u015fekerleme.com");
  assert.deepEqual([siteOn(undefined, null), siteOn(undefined, { host: "acme.example" })], ["", "acme.example"]);
});

test("a name that is only the site's address is known for one", () => {
  for (const name of ["acme-notes.example", "Acme-Notes.example", "www.acme-notes.example", "https://acme-notes.example/"]) assert.ok(isAddress(name, ["acme-notes.example"]), name);
  assert.ok(isAddress("\u015fekerleme.com", ["", "xn--ekerleme-mwb.com"]));
  for (const name of ["Acme Notes", "acme-notes", "", "Booking.com"]) assert.ok(!isAddress(name, ["acme-notes.example", "", null]), name);
});

test("every look lays out a hero, a hero with no words and a tile", () => {
  for (const look of Object.keys(motion.LOOKS)) {
    const hero = motion.stillHtml({ kind: "hero", look, W: 1920, H: 1008, brand: { accent: "#5B4FE9" }, fonts, mark: { file: "mark.png", w: 560, h: 240, ground: "#FFFFFF" },
      name: "Acme Notes", title: "Notes that *think* with you", site: "acme-notes.example", screen: { file: "screen.png", w: 2880, h: 1800 }, shots: [] });
    assert.match(hero.html, /class="st-win"/, look);
    assert.match(hero.html, /<span class="mk">think<\/span>/, look);
    assert.match(hero.html, /acme-notes\.example/, look);
    assert.ok(!/undefined|NaN/.test(hero.html), `${look}: undefined or NaN in the hero`);
    const bare = motion.stillHtml({ kind: "hero", look, W: 1920, H: 768, brand: {}, fonts, mark: null, name: "Acme Notes", title: "Notes", site: "acme-notes.example", words: false,
      screen: null, shots: [{ file: "shot-0.png", w: 1290, h: 2796 }] });
    assert.ok(!/class="[^"]*st-(title|site)|acme-notes\.example/.test(bare.html), `${look}: the words are left out`);
    assert.match(bare.html, /class="st-shot"/, look);
    const tile = motion.stillHtml({ kind: "tile", look, W: 1920, H: 1222, brand: {}, fonts, mark: { file: "icon.png", w: 360, h: 360, icon: true, ground: "#5B4FE9" }, name: "Acme Notes", title: "x", site: "y" });
    assert.match(tile.html, /st-mark icon/, look);
    assert.ok(!/class="[^"]*st-(title|site)/.test(tile.html), `${look}: a tile has no words`);
  }
});

// The App Store cuts its header and its search picture another way on each
// device, so the words stand in the part Apple says all of them show.
const SAFE = Object.fromEntries(TARGETS.appstore.map((t) => [t.name, t]));
const appstore = (name, look, more) => {
  const t = SAFE[name];
  const k = t.W / 1920;
  return motion.stillHtml({ kind: t.kind, look, W: 1920, H: Math.round(t.H / k), safe: Object.fromEntries(Object.entries(t.safe).map(([key, px]) => [key, px / k])), screens: t.screens,
    brand: { accent: "#5B4FE9" }, fonts, mark: { file: "mark.png", w: 560, h: 240, ground: "#FFFFFF" }, name: "Acme Notes", title: "Notes that *think* with you", site: "",
    screen: { file: "screen.png", w: 2880, h: 1800 }, shots: [], ...more });
};
// The boxes of a kind in a page: { x, y, w, h } in the page's own pixels.
const boxesIn = (html, kind) => [...html.matchAll(new RegExp(`class="${kind}" style="left:(-?[\\d.]+)px;top:(-?[\\d.]+)px;width:([\\d.]+)px;height:([\\d.]+)px`, "g"))].map((m) => m.slice(1).map(Number));

test("the App Store's pictures: the numbers Apple gives, and the part every device shows in their middle", () => {
  assert.deepEqual(SAFE["appstore-header"].safe, { x: 1097, y: 493, w: 1646, h: 661 });
  assert.deepEqual(SAFE["appstore-search"].safe, { x: 836, y: 765, w: 2168, h: 1030 });
  for (const { name, W, H, safe } of TARGETS.appstore) {
    assert.ok(Math.abs(safe.x * 2 + safe.w - W) <= 1 && Math.abs(safe.y * 2 + safe.h - H) <= 1, name);
  }
});

test("every look: the App Store's header has the logo and the words in the middle and phones outside of it, its search picture the screens under the words, and neither an address", () => {
  const phone = (n) => ({ file: `shot-${n}.png`, w: 1206, h: 2622 });
  const tablet = (n) => ({ file: `shot-${n}.png`, w: 2064, h: 2752 });
  for (const look of Object.keys(motion.LOOKS)) {
    const wide = appstore("appstore-header", look, { shots: [phone(0), phone(1), phone(2)] });
    assert.deepEqual([wide.W, wide.H], [1920, 823], look);
    const beside = boxesIn(wide.html, "st-shot");
    assert.equal(beside.length, 2, look);
    const { w } = Object.fromEntries(Object.entries(SAFE["appstore-header"].safe).map(([key, px]) => [key, px / 2]));
    // A turned card reaches out over its box by less than a twentieth.
    assert.ok(beside[0][0] + beside[0][2] * 1.05 < 0 && beside[1][0] - beside[1][2] * 0.05 > w, `${look}: ${beside}`);
    assert.match(wide.html, /<div class="st-mark/, look);
    assert.match(wide.html, /<span class="mk">think<\/span>/, look);
    // A tablet's or a lone screen would reach into the words.
    for (const shots of [[phone(0)], [tablet(0), tablet(1)], []]) assert.deepEqual(boxesIn(appstore("appstore-header", look, { shots }).html, "st-(?:shot|win)"), [], look);

    const { y, h, w: middle } = Object.fromEntries(Object.entries(SAFE["appstore-search"].safe).map(([key, px]) => [key, px / 2]));
    for (const [what, shots, kind, count] of [["three phones", [phone(0), phone(1), phone(2)], "st-shot", 3], ["one phone", [phone(0)], "st-shot", 1], ["tablets", [tablet(0), tablet(1)], "st-shot", 2], ["the site's screen", [], "st-win", 1],
      ["a phone beside a wide one", [phone(0), { file: "shot-1.png", w: 2622, h: 1206 }], "st-shot", 1]]) {
      const page = appstore("appstore-search", look, { shots });
      assert.deepEqual([page.W, page.H], [1920, 1280], look);
      const cards = boxesIn(page.html, kind);
      assert.equal(cards.length, count, `${look}, ${what}`);
      const from = Math.min(...cards.map((c) => c[0]));
      const to = Math.max(...cards.map((c) => c[0] + c[2]));
      assert.ok(Math.abs(from + to - middle) <= 2, `${look}, ${what}: they stand in the middle`);
      assert.ok(from >= -418 && to <= 1920 - 418, `${look}, ${what}: none is cut at a side`);
      for (const card of cards) {
        assert.ok(card[1] >= h * 0.5 && card[1] < h * 0.7, `${look}, ${what}: it begins under the words, in the part every device shows`);
        assert.ok(y + card[1] + card[3] > 1280, `${look}, ${what}: it goes out at the bottom`);
      }
      assert.ok(!/<div class="(?:st-mark|lg-plate|head st-name)/.test(page.html), `${look}: the store shows the app's name and icon by it`);
      assert.ok(!/undefined|NaN/.test(page.html), look);
    }
    // The name that stands in for a logo is at least half as large as the promise.
    const [name, promise] = ["st-name", "st-title"].map((kind) => Number(appstore("appstore-header", look, { mark: null }).html.match(new RegExp(`class="head ${kind}[^>]*font-size:(\\d+)px`))[1]));
    assert.ok(name >= promise * 0.5, `${look}: ${name} and ${promise}`);
    // With no words there is the mark, as a picture says something.
    assert.match(appstore("appstore-search", look, { title: "" }).html, /<div class="st-mark/, look);
    assert.ok(!/lg-site/.test(wide.html.replace(/<style>[\s\S]*?<\/style>/g, "")), `${look}: no address`);
  }
});

// What stands where in the App Store's pictures, for each page of appstore():
// { ink, plate, cards, rules, uprights }, the box of what its words draw, found
// by the words alone in black on white, and those of the plate, the screens and
// the lines on the ground, level and upright. With `bright`, the number of the
// brightest dots in the title's box of the page as it is.
async function laidOut(pages, { bright = false } = {}) {
  const browser = await launch({ W: 1920, H: 1280 });
  const found = [];
  const pixels = async (page, H, scale) => {
    const file = path.join(tmp(), "shot.png");
    fs.writeFileSync(file, Buffer.from((await page.call("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1920, height: H, scale } })).data, "base64"));
    return readPixels(file);
  };
  try {
    for (const { html, H } of pages) {
      const dir = tmp();
      fs.writeFileSync(path.join(dir, "index.html"), html);
      const { page } = await openPage(browser, dir, { W: 1920, H });
      const { title, ...boxes } = await evaluate(page, `document.fonts.ready.then(() => {
        const of = (selector, take = () => true) => [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect()).filter(take).map(({ left, top, right, bottom }) => ({ left, top, right, bottom }));
        return { title: of(".st-title")[0], plate: of(".lg-plate")[0] || null, cards: of(".st-shot,.st-win"), rules: of(".ground *", (box) => box.width > 100 && box.height < 4), uprights: of(".ground *", (box) => box.height > 100 && box.width < 4) };
      })`);
      let dots = 0;
      if (bright) {
        const { width, data } = await pixels(page, H, 1);
        for (let y = Math.ceil(title.top); y < title.bottom; y++) for (let x = Math.ceil(title.left); x < title.right; x++) if (Math.min(...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)) >= 240) dots += 1;
        found.push({ bright: dots });
      } else {
        await evaluate(page, `document.head.insertAdjacentHTML("beforeend", "<style>*{background:none!important;box-shadow:none!important;text-shadow:none!important;color:#000!important;-webkit-text-fill-color:#000!important}body{background:#fff!important}.ground,.st-mark,.st-shot,.st-win,.lg-plate,body>:not(.stage):not(.world){visibility:hidden!important}</style>"); true`);
        const { width, height, data } = await pixels(page, H, 0.5);
        const ink = { left: Infinity, top: Infinity, right: -1, bottom: -1 };
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          if (data[(y * width + x) * 4] > 128) continue;
          ink.left = Math.min(ink.left, 2 * x);
          ink.right = Math.max(ink.right, 2 * x + 2);
          ink.top = Math.min(ink.top, 2 * y);
          ink.bottom = Math.max(ink.bottom, 2 * y + 2);
        }
        found.push({ ...boxes, ink });
      }
      await browser.send("Target.closeTarget", { targetId: page.targetId });
    }
  } finally {
    browser.close();
  }
  return found;
}

// The g of a name over the hook of an Ở, and an É under a g: with the line's
// height a title has, the two all but touch.
test("the lines of an App Store picture stand apart where a sign over a capital comes near the line above", { skip, timeout: 120_000 }, async () => {
  const browser = await launch({ W: 1920, H: 1280 });
  try {
    for (const look of ["launch", "pop", "journal"]) for (const title of ["ẨN SỐ Ở ĐÂY *ĐỂ LÀM*", "ÊTRE À L'HEURE, *TOUJOURS*"]) {
      const { html, H } = appstore("appstore-header", look, { lead: "Rainlog", title });
      const dir = tmp();
      fs.writeFileSync(path.join(dir, "index.html"), html);
      const { page } = await openPage(browser, dir, { W: 1920, H });
      await evaluate(page, `document.fonts.ready.then(() => document.head.insertAdjacentHTML("beforeend", "<style>*{background:none!important;box-shadow:none!important;text-shadow:none!important;color:#000!important;-webkit-text-fill-color:#000!important}body{background:#fff!important}.ground,.post,.lg-plate,.st-mark,.st-shot{visibility:hidden!important}</style>"))`);
      const lines = [];
      for (const hidden of [1, 0]) {
        await evaluate(page, `document.querySelectorAll(".st-line").forEach((line, i) => (line.style.visibility = i === ${hidden} ? "hidden" : "visible"))`);
        const file = path.join(dir, `line-${hidden}.png`);
        fs.writeFileSync(file, Buffer.from((await page.call("Page.captureScreenshot", { format: "png" })).data, "base64"));
        lines.push(readPixels(file));
      }
      const [{ width, height, data: over }, { data: under }] = lines;
      let least = Infinity;
      for (let x = 0; x < width; x++) {
        const dark = (data, y) => data[(y * width + x) * 4] < 128;
        let foot = -1;
        for (let y = 0; y < height; y++) if (dark(over, y)) foot = y;
        for (let y = 0; foot >= 0 && y < height; y++) if (dark(under, y)) { least = Math.min(least, y - foot - 1); break; }
      }
      const size = Number(await evaluate(page, `parseFloat(getComputedStyle(document.querySelector(".st-title")).fontSize)`));
      assert.ok(least < Infinity && least >= 0.05 * size * width / 1920, `${look}, ${title}: ${least} px between the lines at a size of ${size}`);
      await browser.send("Target.closeTarget", { targetId: page.targetId });
    }
  } finally {
    browser.close();
  }
});

test("in every look the words of the App Store's pictures keep to the part every device shows, with their accents, and stand clear of the plate and the screens", { skip, timeout: 240_000 }, async () => {
  const said = [["Vietnamese capitals", { title: "ẨN SỐ Ở ĐÂY *ĐỂ LÀM*" }], ["Thai", { title: "ที่นี่มีทุกอย่างที่ *คุณต้องการ*", lang: "th" }],
    ["a long text", { lead: "Everything your team wrote this year", title: "in one place that answers questions about *every meeting, plan and decision* before anybody has to ask the person next to them again" }],
    ["a long word", { title: "Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz *jetzt*", lang: "de" }],
    ["Arabic", { title: "ملاحظات تفكر *معك* في كل مكان", lang: "ar", fonts: { ...fonts, stand: { ...PLAIN, rtl: true } } }]];
  const shot = (n) => ({ file: `shot-${n}.png`, w: 1206, h: 2622 });
  const cases = [];
  for (const look of Object.keys(motion.LOOKS)) for (const [i, [what, words]] of said.entries()) {
    const shots = [shot(0), shot(1), shot(2)];
    cases.push({ name: "appstore-header", look, what, page: appstore("appstore-header", look, { shots, ...words, ...(i % 2 ? { mark: null } : {}) }) });
    cases.push({ name: "appstore-search", look, what, page: appstore("appstore-search", look, { shots, ...words }) });
    if (i > 1) cases.push({ name: "appstore-search", look, what: `${what}, no screen`, page: appstore("appstore-search", look, { screen: null, ...words }) });
  }
  // In DejaVu Sans, which many a computer has, the signs over these capitals stand higher than elsewhere.
  for (const look of Object.keys(motion.LOOKS)) cases.push({ name: "appstore-header", look, what: "Vietnamese capitals in DejaVu Sans", page: appstore("appstore-header", look, { shots: [shot(0), shot(1)], title: "ẨN SỐ Ở ĐÂY *ĐỂ LÀM*", fonts: { ...fonts, head: "DejaVu Sans" } }) });
  // The name that stands in for a logo, as long as an opener's title may be.
  for (const look of Object.keys(motion.LOOKS)) cases.push({ name: "appstore-header", look, what: "a long name", page: appstore("appstore-header", look, { mark: null, name: "EVERYTHING YOUR WHOLE TEAM WROTE THIS YEAR, IN ONE NOTEBOOK", title: "Notes for teams that write *everything* down and find it again" }) });
  const seen = await laidOut(cases.map(({ page }) => page));
  cases.forEach(({ name, look, what }, i) => {
    const { ink, plate, cards, rules, uprights } = seen[i];
    const { x, y, w, h } = Object.fromEntries(Object.entries(SAFE[name].safe).map(([key, px]) => [key, px / 2]));
    const label = `${name}, ${look}, ${what}: ${JSON.stringify(seen[i])}`;
    assert.ok(ink.left >= x - 2 && ink.right <= x + w + 2 && ink.top >= y - 2 && ink.bottom <= y + h + 2, `in the part, ${label}`);
    // Pop's plate and gridline's have a hard shadow, 14 pixels deep. By a box
    // round each the two can meet by a few pixels where nothing touches, as
    // pop's plate leans and the accents of some typefaces stand higher.
    if (plate) assert.ok(ink.top > plate.bottom + (["pop", "gridline"].includes(look) ? 14 - 8 : 0), `clear of the plate, ${label}`);
    // Pop's screens have an outline of 5 px around the box that stands here.
    if (name === "appstore-search" && cards.length) assert.ok(ink.bottom + 8 <= Math.min(...cards.map((card) => card.top)), `over the screens, ${label}`);
    if (name === "appstore-search" && !cards.length) assert.ok(Math.abs((ink.top + ink.bottom) / 2 - (y + h / 2)) < h * 0.1, `in the middle, ${label}`);
    if (name === "appstore-header") for (const rule of rules) assert.ok(cards.every((card) => card.top > rule.bottom || card.bottom < rule.top), `off the lines of the page, ${label}`);
    // Journal's upright line would show over and under the phone on it.
    if (name === "appstore-header" && look === "journal") assert.equal(uprights.length, cards.length ? 0 : 1, `no line behind a phone, ${label}`);
  });
});

test("the shadow of the app's icon lies under the words of the App Store's header", { skip, timeout: 120_000 }, async () => {
  const icon = { file: "icon.png", w: 512, h: 512, icon: true, ground: "#5B4FE9" };
  const looks = ["launch", "aurora"];
  const bare = (page) => ({ ...page, html: page.html.replace("</head>", "<style>.st-mark.icon{box-shadow:none!important}</style></head>") });
  const pages = looks.map((look) => appstore("appstore-header", look, { mark: icon, title: "HHHHHHHH *delivery*" }));
  const seen = await laidOut([...pages, ...pages.map(bare)], { bright: true });
  looks.forEach((look, i) => {
    const [shown, without] = [seen[i].bright, seen[i + looks.length].bright];
    assert.ok(without > 500 && shown > without * 0.98, `${look}: ${shown} bright dots of its words, ${without} with no shadow`);
  });
});

test("the App Store's pictures show no screenshot of Google Play and no address, and STILLS.md says what is left out", { skip, timeout: 240_000 }, async () => {
  const kit = (raw) => {
    const [apple] = raw.stores;
    const shots = apple.assets.filter((asset) => asset.kind === "screenshot");
    return { ...raw, stores: [apple, { ...apple, type: "googleplay", url: "https://play.google.com/store/apps/details?id=example.acme", assets: shots.map((asset) => ({ ...asset, file: "googleplay-shot-01.png" })) }] };
  };
  const { dir, filmFile } = plannedFolder(kit, (brandDir) => fs.copyFileSync(path.join(brandDir, "appstore-1.png"), path.join(brandDir, "googleplay-shot-01.png")));
  const film = JSON.parse(fs.readFileSync(filmFile, "utf8"));
  assert.deepEqual(film.clips.find((clip) => clip.kind === "shots").images, ["brand/appstore-1.png", "brand/googleplay-shot-01.png"]);
  const asked = [];
  const real = motion.stillHtml;
  motion.stillHtml = (spec) => {
    asked.push(spec);
    return real(spec);
  };
  let made;
  try {
    made = await makeStills(filmFile, { targets: "og,appstore" });
  } finally {
    motion.stillHtml = real;
  }
  assert.deepEqual(asked.map(({ safe, site, shots }) => [Boolean(safe), site, shots.map((shot) => path.basename(shot.src))]), [
    [false, "acme-notes.example", ["appstore-1.png", "googleplay-shot-01.png"]],
    [true, "", ["appstore-1.png"]],
    [true, "", ["appstore-1.png"]],
  ]);
  // A site with no name of its own gives its address for one, which stands in
  // for a logo in the other pictures alone.
  const named = (brand, name) => {
    asked.length = 0;
    const file = path.join(dir, `${name}.json`);
    fs.writeFileSync(file, JSON.stringify({ ...film, clips: [{ ...film.clips[0], scene: { type: "opener", title: name, text: "Notes that *think* with you" } }], brand: undefined }));
    motion.stillHtml = (spec) => {
      asked.push(spec);
      return real(spec);
    };
    return makeStills(file, { targets: "og,appstore", out: path.join(dir, `stills-${name}`) }).finally(() => {
      motion.stillHtml = real;
    });
  };
  await named(null, "acme-notes.example");
  assert.deepEqual(asked.map(({ safe, name }) => [Boolean(safe), name]), [[false, "acme-notes.example"], [true, ""], [true, ""]]);
  const left = "The App Store's pictures leave out the film's screenshots from Google Play, as Apple takes no picture that shows another platform.";
  assert.ok(made.notes.includes(left), made.notes.join("\n"));
  assert.ok(fs.readFileSync(path.join(dir, "stills", "STILLS.md"), "utf8").includes(left));
  // Drawn at that size, and not half as large and blown up: thousands of dots
  // at the edges of its letters differ from the next by more than 160 of 255,
  // and none did in one blown up.
  const { width, height, data } = readPixels(path.join(dir, "stills", "appstore-header.png"));
  assert.deepEqual([width, height], [3840, 1646]);
  let sharp = 0;
  for (let at = 0; at + 4 < data.length; at += 4) if (Math.max(Math.abs(data[at] - data[at + 4]), Math.abs(data[at + 1] - data[at + 5]), Math.abs(data[at + 2] - data[at + 6])) > 160) sharp += 1;
  assert.ok(sharp > 500, `${sharp} sharp dots`);
});

test("a film's words stay in the part of the App Store's pictures every device shows, long ones too", { skip, timeout: 240_000 }, async () => {
  const dir = tmp();
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  const opener = (scene) => ({ kind: "scene", bars: 2, scene: { type: "opener", ...scene } });
  const film = (scene) => ({ version: 1, url: "https://acme-notes.example/", brand: "brand/brand.json", look: "gridline", aspect: "16:9", lang: "en", clips: [opener(scene)] });
  const said = [{ title: "Acme Notes", text: "Notes that *think* with you" },
    { title: "Everything your team wrote this year", text: "in one place that answers questions about *every meeting, plan and decision* before anybody has to ask the person next to them again" }];
  for (const [i, scene] of said.entries()) {
    const file = path.join(dir, `film-${i}.json`);
    fs.writeFileSync(file, JSON.stringify(film(scene)));
    const r = await makeStills(file, { targets: "appstore", out: path.join(dir, `stills-${i}`) });
    assert.deepEqual(r.files.map((f) => `${f.name} ${f.W}x${f.H}`), ["appstore-header.png 3840x1646", "appstore-search.png 3840x2560"]);
    for (const f of r.files) {
      const { safe } = SAFE[path.basename(f.name, ".png")];
      const px = readPixels(f.file, 960);
      // The words are near black or in the accent, on paper with faint lines.
      const inked = (at) => Math.min(px.data[at], px.data[at + 1], px.data[at + 2]) < 120;
      let inside = 0;
      const out = [];
      for (let y = 0; y < px.height; y++) for (let x = 0; x < px.width; x++) {
        if (!inked((y * px.width + x) * 4)) continue;
        const [X, Y] = [(x + 0.5) * 4, (y + 0.5) * 4];
        if (X >= safe.x && X <= safe.x + safe.w && Y >= safe.y && Y <= safe.y + safe.h) inside += 1;
        else out.push(`${X},${Y}`);
      }
      assert.ok(inside > 1500, `${f.name}: ${inside} dots of its words`);
      assert.deepEqual(out.slice(0, 5), [], `${f.name}, ${scene.title}`);
    }
  }
});

test("stills come out at their exact sizes from a film's plan", { skip }, async () => {
  const dir = tmp();
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  const brand = readBrand(path.join(dir, "brand", "brand.json"));
  const words = JSON.parse(fs.readFileSync(path.join(fixture, "words.json"), "utf8"));
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify(planFilm(brand, words, { filmDir: dir })));
  const r = await makeStills(path.join(dir, "film.json"));
  const names = r.files.map((f) => f.name);
  assert.deepEqual(names.filter((n) => !/^ph-[2-9]/.test(n)), ["ph-1.png", "ph-thumbnail.png", "og.png", "x.png", "play-feature.png", "chrome-small.png", "chrome-marquee.png", "appstore-header.png", "appstore-search.png"]);
  const gallery = names.filter((n) => /^ph-\d/.test(n)).length;
  assert.ok(gallery >= 3 && gallery <= 6, `${gallery} gallery pictures`);
  for (const f of r.files) {
    const info = probe(f.file);
    assert.deepEqual([info.width, info.height], [f.W, f.H], f.name);
    assert.equal(info.pixFmt, "rgb24", `${f.name} is opaque`);
  }
  // The hero is a picture, not a blank.
  const px = readPixels(path.join(r.dir, "og.png"), 320);
  const lum = [];
  for (let i = 0; i < px.data.length; i += 4) lum.push(px.data[i] + px.data[i + 1] + px.data[i + 2]);
  const mean = lum.reduce((a, b) => a + b, 0) / lum.length;
  assert.ok(Math.sqrt(lum.reduce((a, b) => a + (b - mean) ** 2, 0) / lum.length) > 20, "og.png has something on it");
  const md = fs.readFileSync(path.join(r.dir, "STILLS.md"), "utf8");
  assert.match(md, /\| og\.png \| 1200x630 \| og:image/);
  assert.ok(!/[\u2013\u2014]/.test(md), "STILLS.md has no dashes");
  assert.ok(!fs.readdirSync(r.dir).some((n) => n.startsWith(".work")), "the work files are gone");
});

// Every file in a folder, hidden ones too, with its bytes.
function snap(dir) {
  const seen = {};
  const walk = (at, rel) => {
    for (const name of fs.readdirSync(at).sort()) {
      const file = path.join(at, name);
      if (fs.lstatSync(file).isDirectory()) walk(file, `${rel}${name}/`);
      else seen[`${rel}${name}`] = fs.readFileSync(file).toString("base64");
    }
  };
  walk(dir, "");
  return seen;
}

test("a stills run that fails keeps the earlier pictures", { skip: noShell, timeout: 240_000 }, async () => {
  const dir = tmp();
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  const words = JSON.parse(fs.readFileSync(path.join(fixture, "words.json"), "utf8"));
  const film = planFilm(readBrand(path.join(dir, "brand", "brand.json")), words, { filmDir: dir });
  const filmFile = path.join(dir, "film.json");
  fs.writeFileSync(filmFile, JSON.stringify(film));
  await makeStills(filmFile, { targets: "og,x" });
  // New words, so a picture made again is not the same file.
  film.clips[0].scene.text = "Notes that link themselves";
  fs.writeFileSync(filmFile, JSON.stringify(film));
  const before = snap(dir);
  // og.png is made again, then x.png fails, emptied first as ffmpeg -y does.
  const ffmpeg = path.join(tmp(), "ffmpeg");
  fs.writeFileSync(ffmpeg, `#!/bin/sh\ncase "$*" in *x.png*) for last; do :; done; : > "$last"; echo 'stand-in: no x today' >&2; exit 1;; esac\nexec '${(process.env.LAUNCH_FILM_FFMPEG || "ffmpeg").replace(/'/g, "'\\''")}' "$@"\n`, { mode: 0o755 });
  const r = spawnSync(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "stills", filmFile, "--for", "og,x"],
    { encoding: "utf8", timeout: 200_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: ffmpeg } });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /making .*stills\/x\.png: ffmpeg failed: stand-in: no x today/);
  assert.ok(!/launch-film-part/.test(r.stderr), "the message names the picture where it goes");
  assert.deepEqual(snap(dir), before);
});

// A film of the test brand in a folder of its own: `change` is made to its
// brand.json first, and `add` puts more files beside it.
function plannedFolder(change = (kit) => kit, add = () => {}) {
  const dir = tmp();
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  add(path.join(dir, "brand"));
  const kitFile = path.join(dir, "brand", "brand.json");
  fs.writeFileSync(kitFile, JSON.stringify(change(JSON.parse(fs.readFileSync(kitFile, "utf8")))));
  const words = JSON.parse(fs.readFileSync(path.join(fixture, "words.json"), "utf8"));
  const filmFile = path.join(dir, "film.json");
  fs.writeFileSync(filmFile, JSON.stringify(planFilm(readBrand(kitFile), words, { filmDir: dir })));
  return { dir, filmFile };
}

// A stand-in for ffmpeg that cuts short the picture of that name, as ffmpeg
// 4.4 does on a full disk while it exits with 0.
function cuts(name) {
  const file = path.join(tmp(), "ffmpeg");
  const real = (process.env.LAUNCH_FILM_FFMPEG || "ffmpeg").replace(/'/g, "'\\''");
  fs.writeFileSync(file, `#!/bin/sh\ncase "$*" in *"-update 1"*${name}) for last; do :; done; '${real}' "$@" || exit $?; size=$(wc -c < "$last"); head -c $((size / 2)) "$last" > "$last.cut" && mv "$last.cut" "$last"; exit 0;; esac\nexec '${real}' "$@"\n`, { mode: 0o755 });
  return file;
}
const stills = (args, env) => spawnSync(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "stills", ...args], { encoding: "utf8", timeout: 200_000, env: { ...process.env, ...env } });

test("what Chrome drew is written in the run's own part folder alone, and nowhere once something else has that folder's name", { skip: process.platform === "win32" ? "links need rights on Windows" : skip }, () => {
  // Once the pages would be drawn, and, on Linux, as the first picture is
  // written: elsewhere that step goes by the name.
  for (const late of process.platform === "linux" ? [false, true] : [false]) {
    const dir = tmp();
    fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
    const words = JSON.parse(fs.readFileSync(path.join(fixture, "words.json"), "utf8"));
    const filmFile = path.join(dir, "film.json");
    fs.writeFileSync(filmFile, JSON.stringify(planFilm(readBrand(path.join(dir, "brand", "brand.json")), words, { filmDir: dir })));
    const other = path.join(tmp(), ".work", "og.raw.png");
    fs.mkdirSync(path.dirname(other));
    fs.writeFileSync(other, "their picture");
    // In the CLI's own process no page is drawn and no typeface fetched, and
    // the part folder's name becomes another folder's.
    const stub = path.join(tmp(), "stub.js");
    fs.writeFileSync(stub, `const fs = require("fs");
const path = require("path");
const [src, dir, other, late] = ${JSON.stringify([path.join(__dirname, "..", "src"), dir, path.dirname(path.dirname(other)), late])};
const change = () => {
  const part = path.join(dir, fs.readdirSync(dir).find((name) => name.startsWith(".launch-film-part-")));
  fs.renameSync(part, path.join(dir, "moved"));
  fs.symlinkSync(other, part);
};
const write = fs.writeFileSync;
if (late) fs.writeFileSync = (at, ...rest) => {
  if (path.basename(String(at)) === "og.raw.png") change();
  return write(at, ...rest);
};
require(path.join(src, "fonts")).loadFont = async () => "";
require(path.join(src, "chrome")).snapshots = async (pages) => {
  if (!late) change();
  return pages.map(() => ({ png: Buffer.from("a picture"), errors: [] }));
};
`);
    const r = spawnSync(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "stills", filmFile, "--for", "og"],
      { encoding: "utf8", timeout: 60_000, env: { ...process.env, NODE_OPTIONS: preload(stub) } });
    assert.equal(r.status, 1, r.stderr);
    assert.ok(r.stderr.includes(`something else stands in its place, so nothing is moved or removed through that name; it is ${path.join(dir, "moved")} now`), r.stderr);
    assert.equal(fs.readFileSync(other, "utf8"), "their picture");
    assert.ok(!fs.existsSync(path.join(dir, "stills")));
  }
});

test("an app icon or a square logo that cannot be written, as on a full disk, fails the stills", { skip: noShell, timeout: 240_000 }, async () => {
  // The app icon, then a brand with no app and a square logo of its own.
  let { dir, filmFile } = plannedFolder();
  let r = stills([filmFile, "--for", "og"], { LAUNCH_FILM_FFMPEG: cuts("icon.png") });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /^launch-film: writing a picture: the picture was cut short, most often because the disk is full\n/);
  assert.ok(!fs.existsSync(path.join(dir, "stills")));
  const square = tmp();
  const made = spawnSync(process.env.LAUNCH_FILM_FFMPEG || "ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=white:s=400x400", "-vf", "drawbox=x=100:y=100:w=200:h=200:color=0x5B4FE9:t=fill", "-frames:v", "1", "-update", "1", path.join(square, "logo-square.png")], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  ({ dir, filmFile } = plannedFolder((kit) => ({ ...kit, stores: [], links: [], logos: [...kit.logos, { file: path.join(square, "logo-square.png"), where: "footer", kind: "img", background: "#FFFFFF", width: 400, height: 400 }] })));
  r = stills([filmFile, "--for", "ph"], { LAUNCH_FILM_FFMPEG: cuts("square.png") });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /^launch-film: writing a picture: the picture was cut short, most often because the disk is full\n/);
  assert.ok(!fs.existsSync(path.join(dir, "stills")));
});

// ffmpeg 4.4.2 on a full disk as it writes a picture, in its own words. The
// stills of an address are a run inside the plan's, and the folder whose
// disk is full was named as the new one, as the picture is.
test("stills of an address that fill the disk name the stills folder whose disk is full as it will be, with what to do", { skip: noShell, timeout: 240_000 }, async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "notes.txt"), "the user's");
  const ffmpeg = path.join(tmp(), "ffmpeg");
  const real = (process.env.LAUNCH_FILM_FFMPEG || "ffmpeg").replace(/'/g, "'\\''");
  fs.writeFileSync(ffmpeg, `#!/bin/sh\nfor last; do :; done\ncase "$*" in *force_original_aspect_ratio=increase*) case "$last" in */og.png) ` +
    `printf 'av_interleaved_write_frame(): No space left on device\\n    Last message repeated 1 times\\nError writing trailer of %s: No space left on device\\n' "$last" >&2; exit 1;; esac;; esac\nexec '${real}' "$@"\n`, { mode: 0o755 });
  const r = stills(["https://acme-notes.example", "--out", dir, "--brand", fixture, "--words", path.join(fixture, "words.json"), "--for", "og"], { LAUNCH_FILM_FFMPEG: ffmpeg });
  assert.equal(r.status, 1, r.stderr);
  const og = path.join(dir, "stills", "og.png");
  assert.ok(r.stderr.endsWith(`\nlaunch-film: making the new ${og}: ffmpeg failed: av_interleaved_write_frame(): No space left on device | Error writing trailer of the new ${og}: No space left on device. ` +
    `The disk of ${path.join(dir, "stills")} is full: free some room and run again\nlaunch-film: ${dir} is as it was.\n`), r.stderr);
  assert.deepEqual(fs.readdirSync(dir), ["notes.txt"]);
});

test("a picture that cannot be saved is named as the new one, with the reason", { skip, timeout: 240_000 }, async () => {
  const { dir, filmFile } = plannedFolder();
  const stub = path.join(tmp(), "stub.js");
  fs.writeFileSync(stub, `const fs = require("fs");
const real = fs.writeFileSync;
fs.writeFileSync = (file, ...rest) => {
  if (String(file).endsWith(".raw.png")) throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
  return real(file, ...rest);
};
`);
  const r = stills([filmFile, "--for", "og"], { NODE_OPTIONS: preload(stub) });
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr.split("\n").slice(-3, -1).join("\n"), `launch-film: making the new ${path.join(dir, "stills", "og.png")}: no space left on device (ENOSPC)\nlaunch-film: ${path.join(dir, "stills")} was not made.`);
});

// A name film.json gives can hold a line break, after which the rest of a
// message read as a line of launch-film's own, and can run to thousands of
// characters: the stills say a picture's name on one line and cut, and the
// path made from it on one line. Here the copy of every picture fails, as
// one too large for Chrome does, in the words it is given.
test("a picture of the stills is named on one line and cut, as film.json gives it", { skip: !available() && "ffmpeg not found", timeout: 120_000 }, () => {
  const { dir, filmFile } = plannedFolder();
  const film = JSON.parse(fs.readFileSync(filmFile, "utf8"));
  const index = film.clips.findIndex((c) => c.kind === "screen");
  assert.ok(index >= 0, "the plan has a screen clip");
  const name = `shots/a\nlaunch-film: Made 7 stills: ${"x".repeat(120)}.png`;
  fs.mkdirSync(path.join(dir, "shots"));
  fs.copyFileSync(path.join(fixture, "screenshot-1.png"), path.join(dir, name));
  film.clips[index].image = name;
  fs.writeFileSync(filmFile, JSON.stringify(film));
  const stub = path.join(tmp(), "copy-fails.js");
  fs.writeFileSync(stub, `const film = require(${JSON.stringify(path.join(__dirname, "..", "src", "film.js"))});
film.pagePicture = async (file, { named, what }) => {
  throw new Error(named + " | " + what);
};
`);
  const script = `require(${JSON.stringify(path.join(__dirname, "..", "src", "stills.js"))}).makeStills(process.argv[1], { targets: "og" }).then(() => process.stdout.write("made"), (err) => process.stdout.write(err.message));`;
  const r = spawnSync(process.execPath, ["--require", stub, "-e", script, filmFile], { encoding: "utf8", timeout: 100_000 });
  // On one line, and cut in the middle past 100 characters, or a path past 300.
  const said = (text, room) => {
    const line = text.replace(/\n/g, "\\n");
    return line.length > room ? `${line.slice(0, room / 2)}...${line.slice(-(room / 2 - 10))}` : line;
  };
  assert.equal(r.stdout, `clips[${index}].image "${said(name, 100)}" | making a copy of ${said(path.join(dir, name), 300)}`, r.stderr);
});

// The stills' pages are given their files as a clip's page is: a screenshot
// of more than Chrome takes in one file goes as a copy, as large as a still
// draws it. Given as it was, it failed the stills.
test("the stills of a film whose screenshot is larger than Chrome takes in one file are made", { skip, timeout: 240_000 }, async () => {
  const { dir, filmFile } = plannedFolder();
  const film = JSON.parse(fs.readFileSync(filmFile, "utf8"));
  const screen = film.clips.find((c) => c.kind === "screen");
  assert.ok(screen, "the plan has a screen clip");
  screen.image = path.basename(bigPicture(dir));
  fs.writeFileSync(filmFile, JSON.stringify(film));
  const r = stills([filmFile, "--for", "og"], {});
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([probe(path.join(dir, "stills", "og.png")).width, probe(path.join(dir, "stills", "og.png")).height], [1200, 630]);
});

// The hero's window draws the site's screen at the window's width, cut from
// the top. A tall screen larger than Chrome takes in one file went as a copy
// that fit 2400 x 2400 whole: 400 px wide for a 2000 x 12000 picture, which
// the window then drew more than twice as wide, blurred.
test("a tall screen larger than Chrome takes in one file goes to the stills as the top their window shows, as wide as the window draws it", { skip: !available() && "ffmpeg not found", timeout: 120_000 }, async () => {
  const dir = tmp();
  const src = bigPicture(dir, "tall.bmp", [2000, 12000]);
  assert.deepEqual(windowPart(2000, 12000), { x: 0, y: 0, w: 2000, h: 1600 });
  // A picture of the window's own shape is shown whole, and a wide one by its middle.
  assert.deepEqual(windowPart(1440, 900), { x: 0, y: 0, w: 1440, h: 900 });
  assert.deepEqual(windowPart(10000, 1000), { x: 4050, y: 0, w: 1900, h: 1000 });
  const files = await stillPictures({ screen: { file: "screen.jpg", src, w: 2000, h: 12000, named: 'clips[1].image "tall.bmp"' }, work: tmp() });
  const copy = path.join(tmp(), "screen.jpg");
  fs.writeFileSync(copy, files["screen.jpg"]);
  const { width, height } = probe(copy);
  assert.deepEqual([width, height], [2000, 1600]);
  // og's window, laid out 1920 px wide, with a quarter to spare.
  const fonts = { css: "", head: "Inter", body: "Inter", label: "JetBrains Mono", weight: { head: 700, body: 500 } };
  const { html } = stillHtml({ kind: "hero", look: "launch", W: 1920, H: 1008, brand: {}, fonts, mark: null, name: "Acme", title: "Notes that think", site: "acme.example", screen: { file: "screen.jpg", w: 2000, h: 12000 }, shots: [] });
  const drawn = Number(/class="st-win" style="[^"]*width:(\d+)px/.exec(html)[1]);
  assert.ok(width >= drawn * 1.25, `the copy is ${width} px wide and the window ${drawn}`);
});

// A typeface Google Fonts did not give, as where it cannot be reached, may
// well be there: the note says it could not be had.
test("stills whose typefaces could not be had from Google Fonts say so, and that the look's own stood in", { skip, timeout: 240_000 }, async (t) => {
  const web = require("../src/web");
  const get = web.get;
  t.mock.method(web, "get", async (url, options) => {
    if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url)) throw new Error("getaddrinfo ENOTFOUND fonts.googleapis.com");
    return get(url, options);
  });
  const saved = process.env.LAUNCH_FILM_CACHE;
  process.env.LAUNCH_FILM_CACHE = tmp();
  t.after(() => {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CACHE;
    else process.env.LAUNCH_FILM_CACHE = saved;
  });
  const { filmFile } = plannedFolder();
  const r = await makeStills(filmFile, { targets: "og" });
  assert.ok(r.notes.some((note) => /^Could not be had from Google Fonts, so the look's own typeface stood in: Inter(, [^,]+)*\.$/.test(note)), r.notes.join(" | "));
});

// The address given to `stills` is the run's own, as it is a plan's, so a
// site under development on a port of this machine is read.
test("stills of a site under development, at an address of this machine and a port of its own, read its page and are made", { skip, timeout: 240_000 }, async (t) => {
  const asked = [];
  const site = http.createServer((req, res) => {
    asked.push(req.url);
    if (req.url !== "/") return res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("<!doctype html><title>Acme Notes</title><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p>");
  });
  site.listen(0, "127.0.0.1");
  await once(site, "listening");
  t.after(() => site.close());
  const base = `http://127.0.0.1:${site.address().port}/`;
  const kit = path.join(tmp(), "kit");
  fs.cpSync(fixture, kit, { recursive: true });
  const kitFile = path.join(kit, "brand.json");
  fs.writeFileSync(kitFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(kitFile, "utf8")), url: base }));
  const out = path.join(tmp(), "film");
  const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "stills", base, "--brand", kit, "--out", out, "--for", "og"], { stdio: ["ignore", "pipe", "pipe"] });
  let said = "";
  child.stdout.on("data", (d) => (said += d));
  child.stderr.on("data", (d) => (said += d));
  const [code] = await once(child, "close");
  assert.equal(code, 0, said);
  // One picture is a still.
  assert.match(said, /\nDrawing 1 still in the \w+ look\.\.\.\n/);
  assert.match(said, /\nMade 1 still: /);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, "words.json"), "utf8")).headings[0].text, "Notes that think with you");
  assert.deepEqual(asked, ["/"]);
  assert.ok(fs.existsSync(path.join(out, "stills", "og.png")), fs.readdirSync(out).join(" "));
});
