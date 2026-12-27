"use strict";
// ─── stills ────────────────────────────────────────────────────────────────
// Launch pictures at the exact sizes stores and sites ask for, made from a
// film's plan: its look and words, the brand's mark and its real screens.
// Product Hunt's gallery is a hero picture and then frames of the film's own
// scenes; the link, post and store pictures are the hero laid out in their
// own shapes; the small tiles hold the mark alone, as the Chrome Web Store
// asks for promo tiles with no text.

const fs = require("fs");
const path = require("path");
const motion = require("./motion");
const { loadFilm, fontsFor, buildClip, markFor, homesOf, noteFrom, brandColours, pagePicture } = require("./film");
const { snapshots } = require("./chrome");
const { probe, pictureSize, coverPng } = require("./ffmpeg");
const { prepareIcon, prepareLogo } = require("./logo");
const { markEnd } = require("./plan");
const { within, reason, save, still, through, newPath } = require("./out");
// A name film.json gives, and a path made from one, on one line and cut when
// long (confine.js).
const { said, saidPath, md } = require("./confine");
const { cut } = require("./params");
const { shownHost } = require("./stand");
const { asOne } = require("./letters");

// What each target makes. kind: hero (mark, promise and screen), tile (the
// mark alone) or frames (the film's scenes, for the rest of a gallery).
const TARGETS = {
  ph: [
    { name: "ph-1", W: 1270, H: 760, kind: "hero", use: "Product Hunt gallery, the first picture" },
    { name: "ph", W: 1270, H: 760, kind: "frames", use: "Product Hunt gallery" },
    { name: "ph-thumbnail", W: 240, H: 240, kind: "tile", use: "Product Hunt thumbnail" },
  ],
  og: [{ name: "og", W: 1200, H: 630, kind: "hero", use: "og:image, the picture a shared link shows" }],
  x: [{ name: "x", W: 1600, H: 900, kind: "hero", use: "a picture for a post on X" }],
  play: [{ name: "play-feature", W: 1024, H: 500, kind: "hero", use: "Google Play feature graphic" }],
  chrome: [
    { name: "chrome-small", W: 440, H: 280, kind: "tile", use: "Chrome Web Store small promo tile" },
    { name: "chrome-marquee", W: 1400, H: 560, kind: "hero", words: false, use: "Chrome Web Store marquee promo tile" },
  ],
  // The App Store cuts both another way on each device and shows what lies in
  // `safe` on all of them. Apple wants no website's address on them. The header
  // is the brand and its promise, the search picture the app itself.
  appstore: [
    { name: "appstore-header", W: 3840, H: 1646, safe: { x: 1097, y: 493, w: 1646, h: 661 }, kind: "hero", screens: "beside", use: "App Store product page header" },
    { name: "appstore-search", W: 3840, H: 2560, safe: { x: 836, y: 765, w: 2168, h: 1030 }, kind: "hero", screens: "below", use: "App Store search results" },
  ],
};

// "ph,og" as a list of targets; all of them when none is given.
function parseTargets(text) {
  const list = String(text || Object.keys(TARGETS).join(",")).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const unknown = list.filter((t) => !Object.hasOwn(TARGETS, t));
  if (unknown.length || !list.length) throw new Error(`--for "${cut(text)}": choose from ${Object.keys(TARGETS).join(", ")}`);
  return [...new Set(list)];
}

// The files the stills of `targets` make, what a run of them replaces in a
// stills folder there: STILLS.md and the pictures, Product Hunt's gallery
// after its first picture numbered from 2, one for each clip galleryClips
// keeps of the film's `clips`, as drawStills draws them. Without `clips`,
// the files every film gets: stills of an address know how many the gallery
// has only once their plan is made.
function stillsMade(targets, clips = null) {
  const names = ["STILLS.md"];
  for (const key of parseTargets(targets)) {
    for (const t of TARGETS[key]) {
      if (t.kind !== "frames") names.push(`${t.name}.png`);
      else if (clips) {
        // The first picture shows the site's screen when the film has one.
        const count = galleryClips(clips, { heroScreen: clips.some((c) => c.kind === "screen") }).length;
        for (let n = 2; n < 2 + count; n++) names.push(`${t.name}-${n}.png`);
      }
    }
  }
  return names;
}

// The film's clips for the gallery after its first picture: all but the
// opener (the first picture says what it says) and the screen the first
// picture shows; at most five, the close kept last.
function galleryClips(clips, { heroScreen }) {
  const list = clips.filter((c) => !(c.kind === "scene" && c.scene && c.scene.type === "opener"));
  if (heroScreen) {
    const k = list.findIndex((c) => c.kind === "screen");
    if (k >= 0) list.splice(k, 1);
  }
  while (list.length > 5) {
    const k = list.findIndex((c, i) => i < list.length - 1 && ["screen", "phone", "scroll"].includes(c.kind));
    list.splice(k >= 0 ? k : Math.floor(list.length / 2), 1);
  }
  return list;
}

// The part of the site's screen the hero's window shows (motion.js
// stillHtml): the window takes the picture's shape, from 1.25 to 1.9 times
// as wide as it is tall, and the picture covers it from the top, so a
// taller picture shows its top and a wider one its middle.
function windowPart(w, h) {
  const ratio = Math.max(1.25, Math.min(1.9, w / h));
  const pw = Math.min(w, Math.round(h * ratio));
  return { x: Math.floor((w - pw) / 2), y: 0, w: pw, h: Math.min(h, Math.round(w / ratio)) };
}

// What the stills' pages are given for the site's screen and the store
// screenshots, by their names: the files as they are, or copies of those
// larger than Chrome takes in one file (pagePicture). A still draws none
// larger than 2350 px, the window of the App Store's search picture, so a copy
// is at most 2400 px: the screen as its window shows it, cut to that and no
// wider, and a screenshot whole, as its card shows it. A tall screen fitted
// whole into 2400 px was a narrow strip the window drew several times wider
// than it was.
async function stillPictures({ screen = null, shots = [], work }) {
  const files = {};
  const copy = (s, opts) => pagePicture(s.src, { ...opts, out: path.join(work, s.file), what: `making a copy of ${saidPath(s.src)}`, named: s.named });
  if (screen) files[screen.file] = await copy(screen, { maxW: 2400, part: windowPart });
  for (const s of shots) files[s.file] = await copy(s, { maxW: 2400, maxH: 2400 });
  return files;
}

// The film's real screens, as a still's page is given them: the site's, and
// the store screenshots or else a phone's one picture. A file that is no
// picture is refused, as the render refuses it.
function realScreens(clips) {
  const serve = (file, as, named) => {
    const info = pictureSize(file);
    return { file: `${as}${path.extname(file).toLowerCase() === ".png" ? ".png" : ".jpg"}`, w: info.width, h: info.height, src: file, named };
  };
  const screenClip = clips.find((c) => c.kind === "screen");
  const shotsClip = clips.find((c) => c.kind === "shots") || clips.find((c) => c.kind === "phone");
  const screen = screenClip ? serve(screenClip.imageFile, "screen", `clips[${screenClip.index}].image "${said(screenClip.image)}"`) : null;
  const shots = !shotsClip ? [] : shotsClip.imageFiles ? shotsClip.imageFiles.map((f, k) => serve(f, `shot-${k}`, `clips[${shotsClip.index}].images[${k}] "${said(shotsClip.images[k])}"`))
    : [serve(shotsClip.imageFile, "shot-0", `clips[${shotsClip.index}].image "${said(shotsClip.image)}"`)];
  return { screen, shots };
}

// The store screenshots Apple's own pictures may show: it takes none with
// another platform on them, so those of the kit's Google Play listing stay out.
function withoutAndroid(shots, brand) {
  const android = new Set((brand ? brand.stores : []).filter((store) => !/appstore/i.test(store.type)).flatMap((store) => store.assets.map((asset) => asset.file)));
  return shots.filter((shot) => !android.has(shot.src));
}

const describe = (clip) => (clip.kind === "scene" ? `the ${clip.scene.type} scene` : { screen: "the site's screen", shots: "the store screenshots", phone: "the phone", scroll: "the page scrolling", logo: "the logo close" }[clip.kind]);

// The address on the stills: the close's, else the brand's own.
const siteOn = (close, brand) => (close && close.site) || shownHost(brand && brand.host);

// Whether a name is one of those addresses, as a site without a name of its
// own gives its address for one.
function isAddress(name, addresses) {
  const bare = (text) => String(text || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
  return bare(name) !== "" && addresses.some((address) => address && [address, shownHost(address)].some((one) => bare(one) === bare(name)));
}

// The first picture's words: { name, lead, title }. The opener's title is
// most often the name, which the mark says (or the name itself, with no
// mark), and the promise is its text, else the headline, else the brand's
// own description. An opener that says something else is shown whole, its
// title (lead) over its text, as the picture stands for the opener.
function heroWords({ opener, headline, brand, site, mark }) {
  const one = (text) => asOne(String(text || "").replace(/\s+/g, " ").trim());
  const bare = (text) => one(text).replace(/\*/g, "");
  const said = opener ? one(opener.scene.title) : "";
  const own = bare(brand && brand.name);
  const label = (host) => String(host || "").replace(/^www\./i, "").split(".")[0];
  const names = [own, label(brand && brand.host), label(site)].map((n) => n.toLowerCase()).filter(Boolean);
  const letters = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const isName = names.some((n) => letters(n) === letters(said) || (n.startsWith(bare(said).toLowerCase()) && !/[\p{L}\p{N}]/u.test(n.charAt(bare(said).length))));
  const name = isName || !own ? bare(said) || own : own;
  let lead = said && !isName && (mark || name !== bare(said)) ? said : "";
  let title = one(opener && opener.scene.text);
  if (!title && lead) [title, lead] = [lead, ""];
  if (!title) title = one(headline && headline.scene.title) || one(brand && brand.description);
  if (lead && !title.includes("*")) title = `*${title}*`;
  else if (title && !title.includes("*")) title = markEnd(title);
  return { name, lead, title };
}

// A frame of the film as a picture of the gallery, which is a little higher for
// its width: the ground fills the picture and the scene stands in the middle of
// it as the film has it. The frame was cut to the picture's shape before, which
// took half of the film's margin from either side. The scene is moved once it
// is drawn, as the page finds room for its words by where they stand in the
// film; what a device or a store screenshot casts on the ground goes with it.
function galleryPage({ html, files, W, H }, { W: wide, H: high }) {
  const tall = Math.round((W * high) / wide);
  const css = `.cursor,.ripple,.tap,.touch{display:none!important}
html,body{height:${tall}px}
.world{height:${H}px;bottom:auto}
.stage{perspective-origin:50% calc(${0.44 * H}px + var(--down,0px))}
.world,#slab,#floor{translate:0 var(--down,0px)}`;
  const fit = `window.__fit = () => document.documentElement.style.setProperty("--down", "${Math.round((tall - H) / 2)}px");`;
  // A still has no cursor crossing it.
  return { html: html.replace("</head>", `<style>${css}</style><script>${fit}</script></head>`), files, W, H: tall };
}

// Makes the stills of a film.json. Returns { dir, files, notes }. They take
// the place of the earlier pictures of the same names once all are made
// (out.js).
async function makeStills(filmFile, { targets = null, out = null, log = () => {}, kit = null } = {}) {
  const chosen = parseTargets(targets);
  const loaded = loadFilm(filmFile);
  if (loaded.problems.length) throw Object.assign(new Error(`film.json has problems:\n  - ${loaded.problems.join("\n  - ")}`), { lines: ["film.json has problems:", ...loaded.problems.map((problem) => `  - ${problem}`)] });
  const outDir = path.resolve(out || path.join(loaded.dir, "stills"));
  return within(outDir, (run) => drawStills(filmFile, loaded, { chosen, outDir, run, log, kit }), { files: [filmFile] });
}

async function drawStills(filmFile, loaded, { chosen, outDir, run, log, kit }) {
  const { film, dir, brand, clips } = loaded;
  // The pages' marks and pictures, in the part folder.
  const work = path.join(run.part, ".work");
  try {
    fs.mkdirSync(work);
  } catch (err) {
    throw new Error(`writing in ${newPath(run.part)}: ${reason(err)}`);
  }
  const notes = [];
  const homes = homesOf(dir, kit);
  const look = film.look;
  const colours = brandColours(brand);
  const fonts = await fontsFor(loaded, { stills: true, notes });

  const scene = (type) => clips.find((c) => c.kind === "scene" && c.scene && c.scene.type === type);
  const close = [...clips].reverse().find((c) => c.kind === "logo");
  const site = siteOn(close, brand);

  // The mark, and an app's icon for the square thumbnail.
  const mark = await markFor({ logoFile: close ? close.logoFile : null, iconFile: close ? close.iconFile : null, brand, out: path.join(work, "mark.png"), notes, homes, what: "The stills" });
  if (!mark.file) notes.push(`No logo could be used${mark.refused.length ? ` (${mark.refused.join("; ")})` : ""}, so the name stands in for it.`);
  const { name, lead, title } = heroWords({ opener: scene("opener"), headline: scene("headline"), brand, site, mark: Boolean(mark.file) });
  let icon = null;
  if (brand && brand.appIcon) {
    try {
      icon = await prepareIcon(brand.appIcon.file, path.join(work, "icon.png"));
      noteFrom(notes, homes, brand.appIcon.file);
    } catch (err) {
      // The mark serves, when the icon is what could not be used.
      if (!err.refused) throw err;
    }
  }
  // The square thumbnail's mark: the app's icon, else a square logo
  // capture (the brand's symbol on its own, often in its footer), else the
  // mark itself.
  let square = icon;
  for (const l of !square && brand ? brand.logos : []) {
    const info = probe(l.file, { picture: true });
    if (!info.width || !info.height || Math.abs(Math.log(info.width / info.height)) > Math.log(1.25)) continue;
    try {
      square = await prepareLogo(l.file, path.join(work, "square.png"));
      noteFrom(notes, homes, l.file);
      break;
    } catch (err) {
      // The next one, when this capture is what could not be used.
      if (!err.refused) throw err;
    }
  }

  const { screen, shots } = realScreens(clips);
  const appleShots = withoutAndroid(shots, brand);
  // The store shows the app's name beside its header, and takes no address there.
  const appleName = isAddress(name, [site, brand && brand.host, URL.canParse(film.url) ? new URL(film.url).host : ""]) ? "" : name;
  if (chosen.includes("appstore") && appleShots.length < shots.length) notes.push("The App Store's pictures leave out the film's screenshots from Google Play, as Apple takes no picture that shows another platform.");
  for (const s of [...(screen ? [screen] : []), ...shots]) noteFrom(notes, homes, s.src);
  const files = {
    ...(mark.file ? { "mark.png": fs.readFileSync(mark.file) } : {}),
    ...(square ? { "square.png": fs.readFileSync(square.file) } : {}),
    ...(await stillPictures({ screen, shots, work })),
  };

  // A page for each picture, 1920 px wide in the picture's shape: the hero
  // and the tiles laid out in it, the film's frames as 16:9 even when the film
  // is 9:16, since a gallery picture is wide.
  const jobs = [];
  const ctx = { look, port: false, fonts, colours, work, lang: film.lang || "", brand, notes, homes };
  for (const key of chosen) {
    for (const target of TARGETS[key]) {
      if (target.kind === "frames") {
        let n = 2;
        for (const clip of galleryClips(clips, { heroScreen: Boolean(screen) })) {
          clip.render = clip.seconds;
          if (clip.parsed) clip.parsed = { ...clip.parsed, portrait: false };
          const page = galleryPage(await buildClip(clip, ctx), target);
          jobs.push({ name: `${target.name}-${n++}`, W: target.W, H: target.H, use: `${target.use}: ${describe(clip)}`,
            page: { ...page, at: "end", until: Math.round(clip.seconds * 1000) - 60 } });
        }
        continue;
      }
      const H = Math.round((1920 * target.H) / target.W);
      // A larger picture is drawn with more pixels for each of the page's.
      const scale = Math.max(1, target.W / 1920);
      const safe = target.safe && { x: target.safe.x / scale, y: target.safe.y / scale, w: target.safe.w / scale, h: target.safe.h / scale };
      const own = target.name === "ph-thumbnail" && square ? { ...square, file: "square.png" } : mark.file ? { ...mark, file: "mark.png" } : null;
      const page = motion.stillHtml({ kind: target.kind, look, W: 1920, H, safe, screens: target.screens, brand: colours, fonts, mark: own, name: target.safe ? appleName : name, lead, title, site: target.safe ? "" : site,
        words: target.words !== false, screen, shots: target.safe ? appleShots : shots, lang: film.lang });
      jobs.push({ name: target.name, W: target.W, H: target.H, use: target.use, page: { html: page.html, files, W: 1920, H, scale, at: 0 } });
    }
  }
  log(`Drawing ${jobs.length} ${jobs.length === 1 ? "still" : "stills"} in the ${look} look...\n`);
  const shot = await snapshots(jobs.map((j) => j.page));
  const made = [];
  for (const [i, j] of jobs.entries()) {
    const raw = path.join(work, `${j.name}.raw.png`);
    still(raw);
    try {
      fs.writeFileSync(through(raw), shot[i].png);
    } catch (err) {
      throw new Error(`making ${newPath(path.join(run.part, `${j.name}.png`))}: ${reason(err)}`);
    }
    await coverPng(raw, run.out(`${j.name}.png`), j.W, j.H);
    if (shot[i].errors.length) notes.push(`${j.name}: the page reported ${shot[i].errors.slice(0, 2).join("; ")}`);
    // Where it is once the run has ended.
    made.push({ name: `${j.name}.png`, file: path.join(outDir, `${j.name}.png`), W: j.W, H: j.H, use: j.use });
  }
  save(run.out("STILLS.md"), stillsReport({ outDir, filmFile, look, made, notes }));
  return { dir: outDir, files: made, notes };
}

// STILLS.md: the pictures made, what each is for, and the notes. The
// film.json's path and the notes, which name typefaces, pictures and what a
// page said, come from outside: each is written as a Markdown report takes
// a name (confine.js, md), where a font's name with an escape and U+202E
// reached the report as it was.
function stillsReport({ outDir, filmFile, look, made, notes }) {
  const lines = ["# Launch stills", "", `Made by launch-film from ${md(path.relative(outDir, path.resolve(filmFile)) || "film.json")} in the ${look} look. Every picture is an opaque PNG at the exact size its place asks for.`, "",
    "| File | Size | For |", "| --- | --- | --- |", ...made.map((f) => `| ${f.name} | ${f.W}x${f.H} | ${f.use} |`), ""];
  if (notes.length) lines.push("Notes:", "", ...notes.map((n) => `- ${md(n)}`), "");
  return lines.join("\n");
}

module.exports = { makeStills, siteOn, isAddress, heroWords, stillsReport, parseTargets, stillsMade, galleryClips, windowPart, stillPictures, realScreens, galleryPage, TARGETS };
