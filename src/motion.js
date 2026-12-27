"use strict";
// ─── launch-film motion: scenes as motion design ───────────────────────────
// The JSON scenes of scene.js, drawn the way code-made launch films are drawn
// now: a stage with depth and light instead of a card on a page, a camera
// that never stops, type at film sizes rising out of its own masks, numbers
// that decode and count, surfaces that come in from depth, one thing at a
// time. The scene JSON, its checks and its exact words stay scene.js'; this
// module only draws. A look here is a whole art direction: ground, light,
// surfaces, type, camera and motion, not a skin over the same cards.
//
// The page is a paused timeline (runtime/timeline.js) that the renderer's
// virtual clock seeks (__seek), so every frame is a function of time; __end
// tells when the entrances are over. Sound effects are cues the caller
// mixes.

const fs = require("fs");
const path = require("path");
const { PLAIN, pageLang, sceneWords } = require("./stand");
const { UNSHOWN } = require("./unseen");
const { RAW, joins, written, isolated, mirrored, mirroredHtml, loosened, pointsAside } = require("./direction");

// What runs in the pages: the timeline, and the fitting of words to their
// room. Each is read once, as the first page is made: never as this file
// loads, which build, judging a call, has done without reading any file
// (bin/launch-film.js).
const READ = new Map();
function runtimeTag(name) {
  if (!READ.has(name)) READ.set(name, fs.readFileSync(path.join(__dirname, "runtime", name), "utf8"));
  return `<script>${READ.get(name)}</script>`;
}
const timelineTag = () => runtimeTag("timeline.js");
const fitTag = () => runtimeTag("fit.js");

// ─── colour ────────────────────────────────────────────────────────────────
const rgb = (hex) => [1, 3, 5].map((k) => parseInt(String(hex).replace("#", "").padEnd(6, "0").slice(k - 1, k + 1), 16));
const hexOf = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const mix = (a, b, t) => hexOf(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => rgb(hex).reduce((s, v, i) => s + [0.2126, 0.7152, 0.0722][i] * lin(v), 0);
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
const rgba = (hex, a) => `rgba(${rgb(hex).join(",")},${a})`;
const saturation = (hex) => {
  const c = rgb(hex);
  const hi = Math.max(...c);
  return hi ? (hi - Math.min(...c)) / hi : 0;
};
// Moves a colour toward white or black until it reads on `bg`.
function readable(colour, bg, min = 3) {
  const toward = luminance(bg) < 0.2 ? "#FFFFFF" : "#000000";
  for (let t = 0; t <= 1; t += 0.05) {
    const c = mix(colour, toward, t);
    if (contrast(c, bg) >= min) return c;
  }
  return toward;
}
// The ink for small words on `ground`: white or near black, whichever reads
// better.
const inkOn = (ground) => (contrast("#FFFFFF", ground) >= contrast("#15131A", ground) ? "#FFFFFF" : "#15131A");
// A hue turned by `deg` degrees, same lightness and saturation.
function turn(hex, deg) {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  const l = (hi + lo) / 2;
  const d = hi - lo;
  if (!d) return hex;
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = hi === r ? ((g - b) / d) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + deg + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [a, bb, cc] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return hexOf([a + m, bb + m, cc + m].map((v) => v * 255));
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const svgUrl = (svg) => `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
const grainUrl = (alpha) => svgUrl(`<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 ${alpha} 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`);

// ─── looks ─────────────────────────────────────────────────────────────────
// Each look carries the fields the picker, the fonts and the catalogue read;
// `tokens` gives the page its colours from the brand's.
const LOOKS = {
  launch: {
    family: "launch",
    about: "launch film: a near-black stage with depth and soft light, a hairline grid, film-size type rising out of masks, numbers that decode, dark UI panels and glass coming in from depth, one luminous accent (the brand's)",
    suits: "SaaS, apps, developer tools, launches, one big number",
    groups: ["business", "developer", "launch", "science", "money", "howto"],
    head: ["Inter", 700], body: ["Inter", 500], label: ["JetBrains Mono", 500],
    background: (b) => mix(b.background || "#0B1020", "#04060C", 0.6),
    accent: (b, bg) => readable(b.accent || "#B7F34A", bg, 4.6),
    tokens(brand) {
      const ground = this.background(brand);
      const accent = this.accent(brand, ground);
      const accent2 = brand.accent2 ? readable(brand.accent2, ground, 3.5) : turn(accent, 38);
      return { dark: true, ground, lift: mix(ground, accent, 0.2), fg: "#F3F5FF", muted: "#8E96BC", faint: "rgba(255,255,255,.06)",
        line: "rgba(255,255,255,.10)", surface: mix(ground, "#FFFFFF", 0.06), surface2: mix(ground, "#FFFFFF", 0.1), accent, accent2,
        on: readable("#FFFFFF", accent, 3) === "#FFFFFF" && contrast("#FFFFFF", accent) >= 3 ? "#FFFFFF" : "#0A0D18" };
    },
  },
  aurora: {
    family: "aurora",
    about: "aurora glass: frosted glass cards floating in 3D over a slow aurora of the brand's colors, glowing icons, soft bold type",
    suits: "consumer apps, AI products, premium launches, wellness, music and lifestyle",
    groups: ["consumer", "launch", "music", "health", "luxury", "travel", "business"],
    head: ["Plus Jakarta Sans", 800], body: ["Plus Jakarta Sans", 500], label: ["JetBrains Mono", 500],
    background: (b) => mix(b.background || "#120F2E", "#07061A", 0.55),
    accent: (b, bg) => readable(b.accent || "#8B7CFF", bg, 4.6),
    tokens(brand) {
      const ground = this.background(brand);
      const accent = this.accent(brand, ground);
      const accent2 = brand.accent2 && saturation(brand.accent2) > 0.25 ? readable(brand.accent2, ground, 2.6) : turn(accent, 52);
      return { dark: true, ground, fg: "#FFFFFF", muted: "rgba(240,238,255,.74)", faint: "rgba(255,255,255,.08)", line: "rgba(255,255,255,.16)",
        accent, accent2, accent3: turn(accent, -48), surface: "rgba(255,255,255,.10)", surface2: "rgba(255,255,255,.16)",
        on: contrast("#FFFFFF", accent) >= 3 ? "#FFFFFF" : "#120F2E" };
    },
  },
  gridline: {
    family: "gridline",
    about: "Swiss grid: a light paper page with hairline columns, giant numerals and flush-left grotesk type set tight, one signal color (the brand's, else red), rules that draw on the beat",
    suits: "B2B, finance, reports, guides, rules and steps, editorial and culture",
    groups: ["business", "money", "howto", "science", "culture", "travel", "luxury"],
    ownFonts: true,
    head: ["Archivo", 800], body: ["Inter", 500], label: ["JetBrains Mono", 500],
    background: () => "#F2F1ED",
    accent: (b, bg) => (b.accent && saturation(b.accent) > 0.3 && contrast(b.accent, bg) >= 3 ? b.accent : b.accent && saturation(b.accent) > 0.3 ? readable(b.accent, bg, 3) : "#E2401C"),
    tokens(brand) {
      const ground = this.background(brand);
      const accent = this.accent(brand, ground);
      return { dark: false, ground, fg: "#111218", muted: "#575A6B", faint: "rgba(17,18,24,.07)", line: "rgba(17,18,24,.16)", accent,
        accent2: "#111218", surface: "#FFFFFF", surface2: "#E7E5DF", on: contrast("#FFFFFF", accent) >= 3 ? "#FFFFFF" : "#111218" };
    },
  },
  pop: {
    family: "pop",
    about: "pop color fields: full-bleed brand color that changes from scene to scene, huge rounded type, bold flat shapes that bounce on the beat, sticker cards with hard shadows",
    suits: "consumer apps, food and drink, kids and casual games, social and creator tools",
    groups: ["consumer", "food", "kids", "games-casual", "music", "travel", "howto"],
    ownFonts: true,
    head: ["Bricolage Grotesque", 800], body: ["Plus Jakarta Sans", 500], label: ["Space Mono", 700],
    background: (b) => (b.accent && saturation(b.accent) > 0.35 ? b.accent : "#3B5BFF"),
    accent: (b, bg) => (contrast("#FFE45E", bg) >= 1.6 ? "#FFE45E" : "#111111"),
    tokens(brand, seed) {
      const brandColour = this.background(brand);
      // Every other scene sits on cream, so the fields change with the cuts.
      const cream = seed % 2 === 1;
      const ground = cream ? "#FFF6E8" : brandColour;
      const ink = contrast("#FFFFFF", ground) >= 2.4 && !cream ? "#FFFFFF" : "#15131A";
      const accent = cream ? readable(brandColour, ground, 2.6) : contrast("#FFE45E", ground) >= 1.5 ? "#FFE45E" : "#15131A";
      return { dark: !cream && luminance(ground) < 0.35, ground, fg: ink, muted: ink === "#FFFFFF" ? "rgba(255,255,255,.82)" : "#4A4652",
        faint: ink === "#FFFFFF" ? "rgba(255,255,255,.12)" : "rgba(21,19,26,.08)", line: ink === "#FFFFFF" ? "rgba(255,255,255,.3)" : "rgba(21,19,26,.2)",
        accent, accent2: cream ? "#FF6B9A" : "#FFFFFF", accent3: "#3DDC97", brand: brandColour, surface: "#FFFFFF", surface2: "#FFF6E8",
        on: contrast("#FFFFFF", accent) >= 3 ? "#FFFFFF" : "#15131A", ink: "#15131A" };
    },
  },
};
// A look of a family draws with that family's layouts and components and
// brings its own colours, type, ground and finishing on top.
LOOKS.journal = {
  family: "gridline",
  about: "journal: a warm paper page with newspaper rules, large serif headlines with italic accents, ink-black type and one printing color (the brand's, else vermilion), figures set like a magazine's",
  suits: "articles and blog posts, reports, finance, culture, guides and considered B2B",
  groups: ["business", "money", "culture", "howto", "science", "health", "travel"],
  ownFonts: true,
  head: ["Fraunces", 700], body: ["Inter", 500], label: ["JetBrains Mono", 500],
  background: () => "#F3EEE4",
  accent: (b, bg) => (b.accent && saturation(b.accent) > 0.3 && contrast(b.accent, bg) >= 3 ? b.accent : "#C8402A"),
  tokens(brand) {
    const ground = this.background(brand);
    const accent = this.accent(brand, ground);
    return { dark: false, ground, fg: "#1A1916", muted: "#5E5A52", faint: "rgba(26,25,22,.08)", line: "rgba(26,25,22,.22)", accent,
      accent2: "#1A1916", surface: "#FBF8F2", surface2: "#E9E3D6", on: contrast("#FFFFFF", accent) >= 3 ? "#FFFFFF" : "#1A1916" };
  },
  css: (t) => `.lk-journal .head{letter-spacing:-.018em}
.lk-journal .mk{font-style:italic;color:var(--accent)}
.lk-journal .card{background:#FBF8F2;border-radius:2px;box-shadow:0 0 0 1px rgba(26,25,22,.2),0 16px 34px rgba(26,25,22,.08)}
.lk-journal .box{background:transparent;color:var(--accent);box-shadow:inset 0 0 0 3px var(--accent);border-radius:50%}
.lk-journal .disc{background:transparent;box-shadow:inset 0 0 0 4px var(--accent)}
.lk-journal .rule{height:1px;box-shadow:0 5px 0 var(--fg)}
.lk-journal .chip{border-radius:2px;background:transparent;color:var(--fg);box-shadow:inset 0 0 0 1.5px var(--fg)}`,
  // The upright line stands where the lines of the page end, on either side.
  // It is left out where a phone stands on it, whose round corners let its ends
  // stick out.
  ground: (t, seed, port, size = null, { covered = false } = {}) => {
    const W = size ? size[0] : port ? 1080 : 1920;
    const x0 = port ? 84 : 120;
    return `<div class="abs" style="inset:0;background:${t.ground}"></div>` +
      `<div class="abs" style="inset:0;background-image:${grainUrl(0.5)};opacity:.07"></div>` +
      `<i class="abs" data-a="grow-x" data-t="0.02" data-d="1" style="left:${x0}px;right:${x0}px;top:${port ? 180 : 64}px;height:1px;background:${t.fg};transform-origin:0 50%"></i>` +
      `<i class="abs" data-a="grow-x" data-t="0.08" data-d="1" style="left:${x0}px;right:${x0}px;top:${port ? 186 : 70}px;height:1px;background:${t.fg};transform-origin:0 50%"></i>` +
      (covered ? "" : `<i class="abs" data-a="grow-y" data-t="0.1" data-d="1.1" data-o="50% 0%" style="inset-inline-start:${W - x0}px;top:${port ? 186 : 70}px;bottom:${port ? 300 : 60}px;width:1px;background:${t.line}"></i>`);
  },
};


// ─── the page ──────────────────────────────────────────────────────────────
// Frame sizes: the page is laid out at 1920x1080 (1080x1920) and rendered at
// 4/3 of it, 2560x1440, the size of every other clip.
const FRAME = { land: [1920, 1080], port: [1080, 1920] };

// The margins a scene keeps its words inside. In 9:16 the bottom and the
// right edge stay clearer, where short-video apps put their own buttons.
const SAFE = { land: { x: 120, top: 96, bottom: 120 }, port: { x: 84, top: 220, bottom: 380 } };

// size: [W, H] for a page of another shape (a still), else the frame's.
// --sans, --mono and --serif are what stands behind a typeface of the film's,
// or in for it: the film's lists (stand.js, standFor), the same on every page,
// so no rule of a page names a family of the computer's by itself. The faces
// some lists name for a few signs stand before them.
const BASE_CSS = (t, port, fonts, size = null) => `${(fonts.stand || PLAIN).faces}
:root{--fg:${t.fg};--muted:${t.muted};--faint:${t.faint};--line:${t.line};--accent:${t.accent};--accent2:${t.accent2};--accent3:${t.accent3 || t.accent2};
--surface:${t.surface};--surface2:${t.surface2};--ground:${t.ground};--on:${t.on};--glow:${rgba(t.accent, 0.55)};--glow2:${rgba(t.accent2, 0.45)};
--head:"${fonts.head}";--body:"${fonts.body}";--label:"${fonts.label}";--hw:${fonts.weight.head || 700};--bw:${fonts.weight.body || 500};
${["sans", "mono", "serif"].map((kind) => `--${kind}:${(fonts.stand || PLAIN)[kind]}`).join(";")}}
*{box-sizing:border-box}
html,body{margin:0;width:${size ? size[0] : port ? 1080 : 1920}px;height:${size ? size[1] : port ? 1920 : 1080}px;overflow:hidden;background:${t.ground};color:var(--fg);
font-family:var(--body),var(--sans);font-weight:var(--bw);-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}
.stage{position:absolute;inset:0;overflow:hidden;perspective:${port ? 1700 : 2100}px;perspective-origin:50% 44%}
.ground{position:absolute;inset:0;overflow:hidden}
.world{position:absolute;inset:0;transform-style:preserve-3d;will-change:transform}
.content{position:absolute;left:0;top:0;width:100%;height:100%;transform-style:preserve-3d}
.post{position:absolute;inset:0;pointer-events:none}
.vignette{position:absolute;inset:0;background:radial-gradient(ellipse 78% 72% at 50% 46%,rgba(0,0,0,0) 55%,rgba(0,0,0,${t.dark ? 0.5 : 0}) 100%)}
.grain{position:absolute;inset:-60px;background-image:${grainUrl(t.dark ? 0.55 : 0.35)};opacity:${t.dark ? 0.09 : 0.06}}
.abs{position:absolute}
.head{font-family:var(--head),var(--sans);font-weight:var(--hw);letter-spacing:-.04em;line-height:.98}
.label{font-family:var(--label),var(--mono);font-weight:500;letter-spacing:.12em;text-transform:uppercase}
.raw{text-transform:none!important}
.mk{color:var(--accent)}
.fit{overflow-wrap:normal;word-break:normal;hyphens:none}
.ic{display:block;width:1em;height:1em;fill:currentColor}
.ic svg{display:block;width:100%;height:100%}
.num{font-variant-numeric:tabular-nums lining-nums}
`;

// What a page from right to left has besides (direction.js). An arrow between
// two things and a trend line are drawn the other way round, and an icon that
// is an arrow. A mark in italics leans the way of Latin letters, and those of
// these scripts have none.
const RTL_CSS = `.way{transform:scaleX(-1)}
.lk-journal .mk{font-style:normal}.lk-journal .mk [dir=ltr],.lk-journal [dir=ltr] .mk{font-style:italic}
`;
// Letters that join have no space between them and no type of one width, whose
// letters are pulled long. A line over a headline stands clear of the rule
// under it: their ink goes further down than capitals do.
const JOINED_CSS = `.joined .stage *{letter-spacing:0!important}
.joined .label{font-family:var(--label),var(--sans)}
.joined .kick{line-height:1.2;margin-top:-.08em}
`;
// Japanese has no blanks, and its lines end between phrases, not in a word:
// the words that find room so have the class (breakByPhrase, and stillHtml).
const PHRASE_CSS = `.stage .phrase{word-break:auto-phrase}
`;
const isJapanese = (lang) => /^ja\b/i.test(lang);
const extraCss = (rtl, joined, lang) => `${rtl ? RTL_CSS : ""}${joined ? JOINED_CSS : ""}${isJapanese(lang) ? PHRASE_CSS : ""}`;
const rtlOf = (fonts) => Boolean(fonts && fonts.stand && fonts.stand.rtl);

// The scripts whose letters stand alone, as a page's own pattern writes them.
const STAND_ALONE = ["Latin", "Greek", "Cyrillic", "Hebrew", "Armenian", "Georgian", "Han", "Hiragana", "Katakana", "Hangul", "Bopomofo", "Common"].map((script) => `\\p{scx=${script}}`).join("");

// The browser side: splitting, and one paused timeline built from
// the elements' data-a (what), data-t (when), data-d (how long), data-s
// (stagger) and data-to (where a card settles).
const RUNTIME = String.raw`(() => {
const C = window.__V2;
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
let seed = (C.seed >>> 0) || 7;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const errors = [];
const NUMBER = /^([^0-9]*?)(\d{1,3}(?:[.,]\d{3})+|\d+)(?:([.,])(\d+))?(\D*)$/;
// A number in its own form: grouping and decimal marks as the text has them.
function numberFormat(text) {
  const m = NUMBER.exec(text);
  if (!m) return null;
  const grouped = /[.,]/.test(m[2]);
  const group = grouped ? m[2].replace(/\d/g, "")[0] : (m[3] === "," ? "." : ",");
  const decimals = m[4] ? m[4].length : 0;
  const value = Number(m[2].replace(/[.,]/g, "")) + (m[4] ? Number(m[4]) / 10 ** decimals : 0);
  const show = (v) => {
    const fixed = v.toFixed(decimals);
    let [int, dec] = fixed.split(".");
    if (grouped || int.length > 4) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, group);
    return m[1] + int + (decimals ? (m[3] || ",") + dec : "") + m[5];
  };
  return { value, show };
}
const E = { out: "expo.out", soft: "power3.out", io: "power2.inOut", back: "back.out(1.5)", pop: "back.out(2.2)" };
// The content block, measured once its words fit: centred in the room above
// the margins, and grown into it (up to 1.3x) or shrunk to fit it.
function compose() {
  const c = document.querySelector(".content");
  if (!c || !C.compose) return;
  // Type is measured by its ink (its box may be taller than its lines).
  const inkOf = (el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect();
  };
  const rectOf = (el) => {
    const r = el.matches(".fit,.title,.body") ? inkOf(el) : el.getBoundingClientRect();
    return r.width > 2 ? r : el.getBoundingClientRect();
  };
  const boxes = [...c.children].filter((el) => !el.classList.contains("free")).map(rectOf).filter((r) => r.width > 0 && r.height > 0 && (r.width > 2 || r.height > 2));
  if (!boxes.length) return;
  const placed = (boxes, U) => {
    const B = { x: Math.min(...boxes.map((r) => r.left)), y: Math.min(...boxes.map((r) => r.top)), x2: Math.max(...boxes.map((r) => r.right)), y2: Math.max(...boxes.map((r) => r.bottom)) };
    B.w = B.x2 - B.x;
    B.h = B.y2 - B.y;
    const s = Math.max(0.6, Math.min(C.grow, U.w / B.w, U.h / B.h));
    const centred = Math.abs((B.x + B.x2) / 2 - C.W / 2) < 60;
    const start = C.rtl ? Math.min(U.x + U.w, Math.max(B.x2, U.x + s * B.w)) - s * B.w : Math.max(U.x, Math.min(B.x, U.x + U.w - s * B.w));
    const left = centred ? (C.W - s * B.w) / 2 : start;
    const top = U.y + (U.h - s * B.h) / 2;
    return { s, top, x: left - s * B.x, y: top - s * B.y };
  };
  const U = C.room;
  let at = placed(boxes, U);
  // Words that go on past their box, as a bar's value may, are measured with
  // the rest where they would pass the margin.
  const passes = (r) => (C.rtl ? at.x + at.s * r.left < U.x - 12 : at.x + at.s * r.right > U.x + U.w + 12);
  const past = [...c.children].filter((el) => el.dataset.room).map(inkOf).filter(passes);
  if (past.length) at = placed([...boxes, ...past], U);
  // A block whose letters would reach the lines at the head of its page keeps
  // under them.
  const rise = C.under ? Math.max(0, at.top - (at.y + at.s * inkTop(c))) : 0;
  if (at.top - rise < C.under) at = placed([...boxes, ...past], { ...U, y: C.under + rise, h: U.y + U.h - C.under - rise });
  c.style.transformOrigin = "0 0";
  c.style.transform = "translate(" + at.x + "px," + at.y + "px) scale(" + at.s + ")";
  c.dataset.scale = at.s.toFixed(3);
}
// Letters that stand alone come in one by one. Those of other scripts join, as
// in Arabic, or form groups, as in Hindi and Thai: their words come in whole.
const NOT_ALONE = /[^\P{L}${STAND_ALONE}]/u;
// What moves from one side to the other, or turns in depth, goes the other way
// in a page from right to left.
const WAY = C.rtl ? -1 : 1;
// What joins two signs into one is no letter of a line.
const JOINER = String.fromCodePoint(0x200d);
// The letters of an element as they stand, one line under the other. A joiner
// that keeps letters joined between two boxes is none of them.
function linesOf(el) {
  const range = document.createRange();
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let said = "";
  let top = null;
  while (walk.nextNode()) {
    for (const { 0: letter, index } of walk.currentNode.data.matchAll(/\S/gu)) {
      if (letter === JOINER) continue;
      range.setStart(walk.currentNode, index);
      range.setEnd(walk.currentNode, index + letter.length);
      const box = range.getBoundingClientRect();
      if (top !== null && Math.abs(box.top - top) > box.height / 2) said += "\n";
      said += letter;
      top = box.top;
    }
  }
  return said;
}
// Typed words with their lines ended where the whole text ends them: a phrase
// that is typed in part would stand at the end of a line it does not belong in.
function lineByLine(el) {
  const lengths = linesOf(el).split("\n").map((line) => [...line].length);
  el.style.whiteSpace = "pre-line";
  let left = lengths.shift();
  return [...el.dataset.v].map((letter) => {
    if (/\S/u.test(letter) && letter !== JOINER) left--;
    if (left || !lengths.length) return letter;
    left = lengths.shift();
    return letter + "\n";
  }).join("");
}
// Words that are crossed out have a stroke through each of their lines, one
// after another: one alone stood under the first line or between two. A word of
// a script that is written without blanks may go on over several lines.
function strikeLines(stroke, words) {
  const text = stroke.previousElementSibling;
  const block = text.getBoundingClientRect();
  const scale = block.width / text.offsetWidth;
  const lines = [];
  const range = document.createRange();
  for (const word of words) {
    range.selectNodeContents(word);
    for (const box of range.getClientRects()) {
      if (lines.length && box.top < lines.at(-1)[0].top + box.height / 2) lines.at(-1).push(box);
      else lines.push([box]);
    }
  }
  lines.forEach((boxes, i) => {
    const from = (Math.min(...boxes.map((box) => box.left)) - block.left) / scale - 8;
    const to = (Math.max(...boxes.map((box) => box.right)) - block.left) / scale + 8;
    const top = (boxes[0].top + 0.52 * boxes[0].height - block.top) / scale;
    const own = i ? stroke.cloneNode() : stroke;
    Object.assign(own.style, { left: text.offsetLeft + from + "px", right: "auto", width: to - from + "px", top: text.offsetTop + top + "px" });
    own.dataset.t = Number(stroke.dataset.t) + (i ? 0.1 : 0);
    if (i) stroke.after(own);
    stroke = own;
  });
}
// Japanese words that go on over several lines end them between phrases, all of
// them or, where that leaves the words of the page less room than they had, each
// that takes none: such words keep their lines, and all their size. The lines of
// code are its own.
function breakByPhrase(undo, place) {
  const fitted = $$("#world [data-fit]");
  const sizes = () => fitted.map((el) => parseFloat(getComputedStyle(el).fontSize) * (parseFloat(el.closest(".content")?.dataset.scale) || 1));
  const long = fitted.filter((el) => !el.matches("pre") && linesOf(el).includes("\n"));
  const least = sizes().map((size) => 0.995 * size);
  const holds = (some) => {
    undo(some);
    place();
    return sizes().every((size, i) => size >= least[i]);
  };
  if (!long.length || holds(long)) return;
  const kept = [];
  for (const el of long) if (holds([...kept, el])) kept.push(el);
  holds(kept);
}
const turnedTo = (el) => {
  const to = JSON.parse(el.dataset.to || "{}");
  if (to.rotationY) to.rotationY *= WAY;
  return to;
};
let master = null;
let built = false;
function build() {
  if (built) return;
  built = true;
  try {
    // A line that is typed out is one text, so letters that join in a part of
    // it take the space from between all of it.
    for (const el of $$('[data-a="type"]')) if (el.querySelector("[dir][style]")) el.style.letterSpacing = "0";
    gsap.registerPlugin(SplitText, DrawSVGPlugin);
    const styled = $$("#world *").map((el) => [el, el.getAttribute("style"), el.getAttribute("class")]);
    const put = (el, name, value) => (value === null ? el.removeAttribute(name) : el.setAttribute(name, value));
    // The page as it was before its words found room, but for the words that
    // end their lines between phrases.
    const undo = (phrased) => {
      for (const [el, style, cls] of styled) {
        put(el, "style", style);
        put(el, "class", cls);
      }
      for (const el of phrased) el.classList.add("phrase");
    };
    const place = () => {
      fitWords();
      compose();
      clearWords();
    };
    place();
    if (C.phrases) breakByPhrase(undo, place);
    // Words that come in piece by piece stand in a box each, or in one for each
    // letter, and lines of boxes do not all break where the lines of their text
    // did. Where one does not, room is found once more, for the boxes.
    const splits = new Map();
    let moved = false;
    for (const el of $$('[data-a^="rise"]')) {
      const { a } = el.dataset;
      const type = a === "rise-lines" ? "lines" : a === "rise-chars" && !NOT_ALONE.test(el.textContent) ? "chars" : "words";
      const lines = linesOf(el);
      splits.set(el, { type, split: new SplitText(el, { type: type === "chars" ? "words,chars" : type, mask: type, lines }) });
      moved ||= linesOf(el) !== lines;
    }
    if (moved) {
      undo($$("#world .phrase"));
      place();
    }
    for (const { split } of splits.values()) split.settle();
    for (const stroke of $$(".cp-strike")) strikeLines(stroke, splits.get(stroke.previousElementSibling).split.words);
    master = gsap.timeline({ paused: true });
    const T = C.tempo;
    for (const el of $$("[data-a]")) {
      const a = el.dataset.a;
      const t = parseFloat(el.dataset.t || 0) * T;
      const d = parseFloat(el.dataset.d || 0.9) * Math.max(0.7, T);
      if (splits.has(el)) {
        const { type, split } = splits.get(el);
        const s = parseFloat(el.dataset.s || 0.07) * T * (a === "rise-chars" && type === "words" ? 3 : 1);
        master.from(split[type], { yPercent: 118, rotate: type === "chars" ? 4 : 0, duration: d, ease: E.out, stagger: s }, t);
        // A word waits unseen: the light round a marked one reaches over the
        // foot it waits behind.
        master.from(split[type], { opacity: 0, duration: 0.01, stagger: s }, t);
        // The masks open once their words are as good as in place: a line's
        // words move as one, and their masks with them.
        const masks = split[type].map((part) => [part].flat().map((el) => el.parentElement));
        master.fromTo(masks, SplitText.shut, { ...SplitText.open, duration: d / 2, ease: E.soft, stagger: s }, t + d / 2);
      } else if (a === "fade") master.from(el, { opacity: 0, duration: d, ease: E.soft }, t);
      else if (a === "up") master.from(el, { y: parseFloat(el.dataset.y || 40), opacity: 0, duration: d, ease: E.out }, t);
      else if (a === "down") master.from(el, { y: -parseFloat(el.dataset.y || 30), opacity: 0, duration: d, ease: E.out }, t);
      else if (a === "left") master.from(el, { x: -parseFloat(el.dataset.y || 80) * WAY, opacity: 0, duration: d, ease: E.out }, t);
      else if (a === "right") master.from(el, { x: parseFloat(el.dataset.y || 80) * WAY, opacity: 0, duration: d, ease: E.out }, t);
      else if (a === "pop") master.from(el, { scale: parseFloat(el.dataset.from || 0.4), opacity: 0, duration: d, ease: E.pop }, t);
      else if (a === "zoom") master.from(el, { scale: parseFloat(el.dataset.from || 1.25), opacity: 0, duration: d, ease: E.out }, t);
      else if (a === "card") {
        const to = turnedTo(el);
        master.fromTo(el, { z: -900, rotationX: 22, rotationY: (to.rotationY || 0) * 2.4, y: 150, opacity: 0 },
          { z: 0, rotationX: 0, y: 0, opacity: 1, ...to, duration: d * 1.5, ease: E.out }, t);
      } else if (a === "flip") master.from(el, { rotationX: -96, transformOrigin: "50% 0%", opacity: 0, duration: d, ease: E.back }, t);
      // What stands round the box, a ring or a shadow, is wiped in with it: a
      // clip at the box's own edge left it out for good.
      else if (a === "wipe") master.fromTo(el, { clipPath: C.rtl ? "inset(-40% -40% -40% 140%)" : "inset(-40% 140% -40% -40%)" }, { clipPath: "inset(-40% -40% -40% -40%)", duration: d, ease: E.out }, t);
      else if (a === "wipe-up") master.fromTo(el, { clipPath: "inset(100% 0 0 0)" }, { clipPath: "inset(0% 0 0 0)", duration: d, ease: E.out }, t);
      else if (a === "grow-x") master.from(el, { scaleX: 0, transformOrigin: el.dataset.o || (C.rtl ? "100% 50%" : "0% 50%"), duration: d, ease: E.out }, t);
      else if (a === "grow-y") master.from(el, { scaleY: 0, transformOrigin: el.dataset.o || "50% 100%", duration: d, ease: E.out }, t);
      else if (a === "draw") master.from(el, { drawSVG: el.dataset.from || "0%", duration: d, ease: el.dataset.e || E.io }, t);
      else if (a === "to") master.to(el, { ...turnedTo(el), duration: d, ease: el.dataset.e ? (E[el.dataset.e] || el.dataset.e) : E.out }, t);
      else if (a === "count") {
        const text = el.dataset.v;
        const f = numberFormat(text);
        if (f) {
          const from = el.dataset.from ? numberFormat(el.dataset.from) : null;
          const o = { v: from ? from.value : 0 };
          el.textContent = f.show(o.v);
          // The last frame writes the text itself: GSAP reads "1.200" as the
          // number 1.2 when it sets a property.
          master.to(o, { v: f.value, duration: d * 1.6, ease: "expo.out", onUpdate() { el.textContent = this.progress() >= 1 ? text : f.show(o.v); } }, t);
        } else master.from(el, { opacity: 0, y: 30, duration: d, ease: E.out }, t);
      } else if (a === "scramble") {
        const text = el.dataset.v;
        const signs = el.dataset.signs || "0123456789#%&@$";
        const o = { p: 0 };
        const chars = [...text];
        // A space, and the marks that hold a number's direction.
        const stays = (c) => /[\s${UNSHOWN}]/u.test(c);
        el.textContent = chars.map((c) => (stays(c) ? c : signs[Math.floor(rnd() * signs.length)])).join("");
        master.to(o, { p: 1, duration: d * 1.2, ease: "none", onUpdate() {
          if (this.progress() >= 1) return void (el.textContent = text);
          const locked = Math.floor(o.p * (chars.length + 0.999));
          el.textContent = chars.map((c, i) => (i < locked || stays(c) ? c : signs[Math.floor(rnd() * signs.length)])).join("");
        } }, t);
      } else if (a === "type") {
        const text = el.closest(".phrase") ? lineByLine(el) : el.dataset.v;
        const cps = parseFloat(el.dataset.cps || 18) / T;
        const o = { n: 0 };
        el.textContent = "";
        master.to(o, { n: [...text].length, duration: [...text].length / cps, ease: "none", onUpdate() { el.textContent = this.progress() >= 1 ? text : [...text].slice(0, Math.round(o.n)).join(""); } }, t);
      }
    }
    // Things that keep moving once they have arrived.
    for (const el of $$("[data-float]")) {
      const [y, d, r] = el.dataset.float.split(",").map(Number);
      const start = parseFloat(el.dataset.ft || C.end / 1000) ;
      const reps = Math.max(1, Math.ceil((C.seconds - start) / (d || 4)));
      master.to(el, { y: "+=" + (y || -12), rotation: "+=" + (r || 0), duration: d || 4, ease: "sine.inOut", yoyo: true, repeat: reps }, start);
    }
    for (const el of $$("[data-spin]")) master.to(el, { rotation: "+=" + parseFloat(el.dataset.spin), duration: C.seconds, ease: "none" }, 0);
    // The camera, the whole length of the clip.
    const cam = C.camera;
    master.fromTo("#world", cam.from, { ...cam.to, duration: C.seconds, ease: cam.ease || "power1.inOut" }, 0);
    for (const b of $$("[data-drift]")) {
      const [x, y, s] = b.dataset.drift.split(",").map(Number);
      master.to(b, { x, y, scale: s || 1, duration: C.seconds, ease: "sine.inOut" }, 0);
    }
    master.to({}, { duration: C.seconds }, 0);
  } catch (e) {
    errors.push(String(e && e.message || e));
    console.error("v2 build: " + (e && e.stack || e));
  }
}
const grain = document.querySelector(".grain");
window.__seek = (ms) => {
  build();
  if (master) master.seek(ms / 1000, false);
  if (grain) {
    const f = Math.floor(ms / 40);
    grain.style.transform = "translate(" + ((f * 73) % 60 - 30) + "px," + ((f * 151) % 60 - 30) + "px)";
  }
};
window.__end = () => C.end;
window.__holds = () => true;
window.__fast = () => [];
window.__v2Errors = () => errors;
// Played without seeks (a check): the clock drives the same timeline.
const tick = () => { window.__seek(performance.now()); requestAnimationFrame(tick); };
document.fonts.ready.then(() => requestAnimationFrame(tick));
})();`;

// ─── text helpers given to the types ───────────────────────────────────────
// Separators stay at the end of a line, glued to the word before them, and
// handles, addresses and e-mails (direction.js, RAW) keep their case under a
// capitals label.
const glue = (text) => String(text).replace(/\s+([\u00B7\u2022|\u2013\u2014])(?=\s)/g, "\u00A0$1");
const kept = (text) => text.split(/(\s+)/).map((w) => (RAW.test(w) ? `<span class="raw">${esc(w)}</span>` : esc(w))).join("");
// *Marked* words: { said, marks }, the text without its asterisks and where
// they stood; punctuation against a mark goes into it.
function marksIn(text) {
  const parts = glue(text).split(/(\*[^*]+\*)/).filter(Boolean);
  for (let p = 0; p < parts.length; p++) {
    if (!/^\*[^*]+\*$/.test(parts[p])) continue;
    const after = p + 1 < parts.length && /^[,.;:!?\u2026)\]\u00bb\u201d\u2019"']+/.exec(parts[p + 1]);
    if (after) {
      parts[p] = `${parts[p].slice(0, -1)}${after[0]}*`;
      parts[p + 1] = parts[p + 1].slice(after[0].length);
    }
  }
  const marks = [];
  let said = "";
  for (const part of parts) {
    const own = /^\*[^*]+\*$/.test(part) ? part.slice(1, -1) : part;
    if (own !== part) marks.push({ from: said.length, to: said.length + own.length });
    said += own;
  }
  return { said, marks };
}
// The words of a page from left to right, or from right to left (direction.js):
// keep, with its handles and separators; marked, with its marks as .mk spans
// too; words, as they are; and typed, for an attribute whose words the page
// writes itself.
const wordsOf = (rtl) => ({
  keep: (text) => written(glue(text), rtl, kept),
  marked: (text) => {
    const { said, marks } = marksIn(text);
    return written(said, rtl, kept, marks);
  },
  words: (text) => written(String(text), rtl, esc),
  typed: (text) => esc(isolated(String(text), rtl)),
});
const iconIn = (icon, rtl) => (name, weight = "fill") => (name ? `<span class="ic${rtl && pointsAside(name) ? " way" : ""}">${icon(name, weight, "")}</span>` : "");
const plainText = (text) => String(text || "").replace(/\*/g, "");

function hash(text) {
  return [...String(text)].reduce((h, c) => (Math.imul(h ^ c.codePointAt(0), 2654435761) >>> 0), 2166136261);
}

// ─── cameras ───────────────────────────────────────────────────────────────
// A camera with a reason: launch dollies in through depth, aurora floats,
// gridline slides like a printed page under a lens, pop bounces in.
function camera(look, seed, port) {
  const side = seed % 2 ? 1 : -1;
  switch (look) {
    case "launch":
      return { from: { z: -150, rotationY: 3 * side, x: 30 * side }, to: { z: 40, rotationY: -1.5 * side, x: -10 * side } };
    case "aurora":
      return { from: { z: -80, rotationX: 7, rotationY: 2 * side }, to: { z: 30, rotationX: 1.5, rotationY: -2 * side } };
    case "gridline":
      return { from: { x: (port ? 20 : 44) * side, scale: 1 }, to: { x: -(port ? 10 : 22) * side, scale: 1.03 }, ease: "power2.out" };
    default:
      return { from: { scale: 1.06, rotation: -1.2 * side }, to: { scale: 1, rotation: 0 }, ease: "expo.out" };
  }
}

// The ground of each look, for the frame or a page `size` [W, H].
function groundHtml(look, t, seed, port, size = null) {
  const [W, H] = size || (port ? FRAME.port : FRAME.land);
  if (look === "launch") {
    return `<div class="abs" style="inset:0;background:radial-gradient(${Math.round(W * 0.75)}px ${Math.round(H * 0.72)}px at 50% 6%,${t.lift} 0%,${rgba(t.lift, 0)} 72%),radial-gradient(${Math.round(W * 0.5)}px ${Math.round(H * 0.5)}px at ${seed % 2 ? 88 : 12}% 96%,${rgba(t.accent, 0.12)} 0%,${rgba(t.accent, 0)} 70%),${t.ground}"></div>` +
      `<div class="abs" data-drift="${seed % 2 ? -36 : 36},14,1.04" style="inset:-240px;background-image:linear-gradient(${t.faint} 1px,transparent 1px),linear-gradient(90deg,${t.faint} 1px,transparent 1px);background-size:48px 48px;-webkit-mask-image:radial-gradient(ellipse 58% 52% at 50% 44%,#000 22%,transparent 78%)"></div>`;
  }
  if (look === "aurora") {
    const blob = (c, size, x, y, a, drift) => `<div class="abs" data-drift="${drift}" style="left:${x}px;top:${y}px;width:${size}px;height:${size}px;border-radius:50%;background:radial-gradient(circle,${rgba(c, a)} 0%,${rgba(c, 0)} 62%)"></div>`;
    const s = port ? 1.3 : 1;
    return `<div class="abs" style="inset:0;background:${t.ground}"></div>` +
      blob(t.accent, 1500 * s, -380 * s, -620 * s, 0.72, `${port ? 120 : 260},120,1.1`) +
      blob(t.accent2, 1300 * s, (port ? 300 : 900), -300 * s, 0.6, `${port ? -120 : -220},160,1.05`) +
      blob(t.accent3 || t.accent2, 1400 * s, (port ? -200 : 380), (port ? 900 : 420), 0.36, `180,${port ? -200 : -140},1.12`);
  }
  if (look === "gridline") {
    const cols = port ? 6 : 12;
    const step = port ? 152 : 140;
    const x0 = port ? 84 : 120;
    let lines = "";
    for (let i = 0; i <= cols; i++) lines += `<i class="abs gl-col" data-a="grow-y" data-t="${(0.02 * i).toFixed(2)}" data-d="0.9" data-o="50% 0%" style="left:${x0 + i * step}px;top:0;bottom:0;width:1px;background:${t.faint}"></i>`;
    return `<div class="abs" style="inset:0;background:${t.ground}"></div>${lines}`;
  }
  // pop: the field, and a few big soft shapes that drift.
  const shapes = [
    `<div class="abs" data-drift="30,-20,1.06" style="left:${port ? -160 : -200}px;top:${port ? 1380 : 640}px;width:${port ? 560 : 640}px;height:${port ? 560 : 640}px;border-radius:50%;background:${rgba(t.fg === "#FFFFFF" ? "#FFFFFF" : t.brand, 0.08)}"></div>`,
    `<div class="abs" data-drift="-26,18,1.04" style="left:${port ? 700 : 1500}px;top:${port ? -180 : -220}px;width:${port ? 520 : 600}px;height:${port ? 520 : 600}px;border-radius:50%;background:${rgba(t.fg === "#FFFFFF" ? "#FFFFFF" : t.brand, 0.08)}"></div>`,
  ];
  return `<div class="abs" style="inset:0;background:${t.ground}"></div>${shapes.join("")}`;
}

// ─── assembly ──────────────────────────────────────────────────────────────
// scene: parsed by scene.js' parseScene. fonts: its resolveFonts
// (css with the faces, head/body/label families and weights, and stand, the
// computer's own families behind them: film.js fontsFor). icon(name,
// weight): a Phosphor SVG. Returns { html, end, cues, W, H }, or null when
// this module does not draw the type (the caller draws it in the look's
// fallback).
function sceneHtml(scene, { fonts, seconds = 6, icon }) {
  const TYPES = require("./types");
  const look = LOOKS[scene.style];
  const build = scene.type !== "KIT_CSS" && TYPES[scene.type];
  if (!look || !build) return null;
  const port = Boolean(scene.portrait);
  const [W, H] = port ? FRAME.port : FRAME.land;
  const seed = hash(`${scene.type}|${scene.title}|${scene.text}|${scene.value}|${JSON.stringify(scene.items)}`);
  const brand = { ...scene.brand };
  if (scene.look && scene.look.accent) brand.accent = scene.look.accent;
  if (scene.look && scene.look.ground) brand.background = scene.look.ground;
  const t = look.tokens(brand, seed);
  // Entrances run at full pace from 5 s up and faster in a short clip.
  const tempo = Math.max(0.62, Math.min(1, (seconds - 0.6) / 5));
  const cues = [];
  let rand = seed;
  const fam = look.family || scene.style;
  const rtl = rtlOf(fonts);
  const k = {
    W, H, port, look: scene.style, fam, t, seed, seconds, tempo, safe: port ? SAFE.port : SAFE.land,
    lang: scene.lang, titleLang: scene.titleLang,
    sz: (land, portrait) => (port ? portrait : land),
    esc, ...wordsOf(rtl), plain: plainText, rtl,
    icon: iconIn(icon, rtl),
    rnd: () => ((rand = (Math.imul(rand, 1664525) + 1013904223) >>> 0) / 4294967296),
    cue: (sfx, at, volume = 0.45) => cues.push({ sfx, at: at * tempo, volume }),
    rgba, mix, turn, readable, contrast,
  };
  k.decos = [];
  k.deco = (html) => {
    k.decos.push(html);
    return "";
  };
  const out = build(scene, k);
  if (out.deco === undefined) out.deco = k.decos.join("");
  const end = Math.min(seconds, (out.end || 2.4) * tempo + 0.35);
  const safe = port ? SAFE.port : SAFE.land;
  const room = { x: safe.x, y: safe.top, w: W - 2 * safe.x, h: H - safe.top - safe.bottom };
  const words = sceneWords(scene);
  const lang = pageLang(scene.lang, words.join(" "), fonts.stand);
  const config = { seconds, end: Math.round(end * 1000), tempo, seed, camera: camera(fam, seed, port), port, W, H, room, grow: out.grow || 1.3, under: out.under || 0, compose: out.compose !== false, ...(rtl ? { rtl } : {}), ...(isJapanese(lang) ? { phrases: true } : {}) };
  // A type is laid out from left to right, and mirrored as a whole.
  const joined = joins(words, rtl);
  const laid = (turn) => (text) => (joined ? loosened : String)(rtl ? turn(text) : text);
  const [cssOf, htmlOf] = [laid(mirrored), laid(mirroredHtml)];
  const html = `<!doctype html><html lang="${esc(lang)}"${rtl ? ' dir="rtl"' : ""}><head><meta charset="utf-8">
${timelineTag()}
<style>${fonts.css}${joined ? loosened(BASE_CSS(t, port, fonts)) : BASE_CSS(t, port, fonts)}${cssOf(TYPES.KIT_CSS(k))}${cssOf(out.css || "")}${look.css ? look.css(t) : ""}${extraCss(rtl, joined, lang)}</style></head>
<body class="lk-${scene.style} fam-${fam} t-${scene.type} ${port ? "port" : "land"}${joined ? " joined" : ""}">
<div class="stage"><div class="ground">${look.ground ? look.ground(t, seed, port) : groundHtml(fam, t, seed, port)}</div><div class="world" id="world">${htmlOf(out.deco || "")}<div class="content">${htmlOf(out.html)}</div></div>
<div class="post"><div class="vignette"></div><div class="grain"></div></div></div>
<script>window.__V2=${JSON.stringify(config)};</script>${fitTag()}<script>${RUNTIME}</script>
</body></html>`;
  return { html, end, cues, W, H };
}

// ─── screens ───────────────────────────────────────────────────────────────
// The room a blurred box needs round it: three times the largest blur.
const CAST = 135;

// A captured screen in a look (the screen clip, zoom or pan): the page comes in
// as a window from depth and settles flat on the look's stage; a zoom then
// moves the camera to its block, the rest of the page goes soft and dark, the
// block (its own pixels, exact) lifts toward the viewer with an outline of
// light, and a cursor (a tap on a phone's screen) points at it; a full screen
// keeps easing in while the cursor crosses it. Files: image (the capture, as
// served next to the page) and soft (a blurred copy, the window's width).
// box: the block in the capture's pixels (zoom). Returns { html, cues, W, H,
// window, drawnW }: drawnW is the widest the capture is drawn.
function screenHtml({ mode, look: lookName, port, seconds, accent, image, soft, box: blk = null, side = "center", phone = false, captions = false, fonts = null, brand = null }) {
  const look = LOOKS[lookName];
  const [W, H] = port ? FRAME.port : FRAME.land;
  const seed = hash(`${mode}|${image.w}x${image.h}|${(blk || []).join(",")}|${side}`);
  const t = look.tokens({ accent: accent ? `#${String(accent).replace("#", "").toUpperCase()}` : null, background: (brand && brand.background) || null, accent2: (brand && brand.accent2) || null }, seed);
  const tempo = Math.max(0.62, Math.min(1, (seconds - 0.6) / 4.6));
  const T = (s) => +(s * tempo).toFixed(3);
  const bar = phone ? 0 : 44;
  const roomH = H - (port ? 420 : 200);
  const maxW = W * (phone ? 0.5 : port ? 0.92 : 0.8);
  const maxH = (phone ? roomH : port ? H * 0.5 : roomH) - bar;
  const k = Math.min(maxW / image.w, maxH / image.h);
  const ww = image.w * k;
  const wh = image.h * k + bar;
  const wx = (W - ww) / 2;
  const wy = Math.max(40, (H - (port ? 260 : 0) - wh) / 2);
  const r = phone ? 54 : 20;
  const cues = [];
  const cue = (sfx, at, volume) => cues.push({ sfx, at, volume });
  const dir = seed % 2 ? 1 : -1;
  // The camera's last place: the block centred (a little higher when
  // captions will be burned under it).
  let cam = null;
  let block = null;
  if (mode === "zoom" && blk) {
    const [bx, by, bw, bh] = blk;
    block = { x: wx + bx * k, y: wy + bar + by * k, w: bw * k, h: bh * k, bx: bx * k, by: by * k };
    const S = Math.max(1.05, Math.min(2.8, (W * (port ? 0.84 : 0.6)) / block.w, (H * (port ? 0.34 : 0.5)) / block.h));
    const cx = W / 2;
    const cy = H * (captions ? (port ? 0.4 : 0.44) : 0.5);
    cam = { scale: S, x: cx - S * (block.x + block.w / 2), y: cy - S * (block.y + block.h / 2), cx, cy };
  }
  const glow = t.dark ? rgba(t.accent, 0.55) : rgba(t.accent, 0.35);
  const css = `${fonts ? fonts.css : ""}${BASE_CSS(t, port, fonts || { head: "P", body: "P", label: "P", weight: {} })}
.win{position:absolute;left:${wx.toFixed(1)}px;top:${wy.toFixed(1)}px;width:${ww.toFixed(1)}px;height:${wh.toFixed(1)}px;border-radius:${r}px;overflow:hidden;background:#fff;
box-shadow:0 0 0 1px ${t.dark ? "rgba(255,255,255,.14)" : "rgba(17,18,24,.12)"},0 60px 120px rgba(0,0,0,${t.dark ? 0.6 : 0.22}),0 18px 40px rgba(0,0,0,${t.dark ? 0.35 : 0.12});transform-origin:50% 60%}
${phone ? `.win{box-shadow:0 0 0 14px #0E0F14,0 0 0 16px rgba(255,255,255,.18),0 60px 120px rgba(0,0,0,.55)}` : ""}
.bar{position:absolute;left:0;right:0;top:0;height:${bar}px;background:${t.dark ? "#171A26" : "#F3F3F6"};border-bottom:1px solid ${t.dark ? "rgba(255,255,255,.08)" : "#E2E3EA"};display:flex;align-items:center;gap:10px;padding-left:20px}
.bar i{width:13px;height:13px;border-radius:50%;display:block}
.page{position:absolute;left:0;top:${bar}px;width:100%;height:${(image.h * k).toFixed(1)}px}
.page img{position:absolute;inset:0;width:100%;height:100%;display:block}
.dim{position:absolute;inset:0;background:${t.dark ? "rgba(6,8,16,.62)" : "rgba(242,241,237,.55)"};opacity:0}
.lift{position:absolute;border-radius:${phone ? 18 : 12}px;opacity:0;background-color:#fff;background-image:url(${image.file});background-repeat:no-repeat;
background-size:${ww.toFixed(1)}px ${(image.h * k).toFixed(1)}px}
.cast{position:absolute;opacity:0}
.halo2{position:absolute;border-radius:50%;opacity:0;background:radial-gradient(closest-side,${rgba(t.accent, t.dark ? 0.45 : 0.25)} 0%,${rgba(t.accent, 0)} 87.7%)}
.cursor{position:absolute;width:44px;height:44px;opacity:0}
.ripple{position:absolute;width:110px;height:110px;margin:-55px 0 0 -55px;border-radius:50%;border:4px solid ${t.accent};opacity:0}
.tap{position:absolute;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;background:${rgba("#FFFFFF", 0.45)};box-shadow:0 0 0 3px ${rgba("#FFFFFF", 0.8)};opacity:0}`;
  let world = `<div class="win" id="win">${bar ? `<div class="bar"><i style="background:#FF5F57"></i><i style="background:#FEBC2E"></i><i style="background:#28C840"></i></div>` : ""}` +
    `<div class="page"><img src="${image.file}" id="sharp">${soft ? `<img src="${soft}" id="soft" style="opacity:0">` : ""}<div class="dim" id="dim"></div></div></div>`;
  let stage = "";
  if (block) {
    const pad = Math.max(10, block.w * 0.12);
    world += `<div class="halo2" id="halo2" style="left:${(block.x - pad * 4).toFixed(1)}px;top:${(block.y - pad * 4).toFixed(1)}px;width:${(block.w + pad * 8).toFixed(1)}px;height:${(block.h + pad * 8).toFixed(1)}px"></div>`;
    // The lifted block's shadow and glow are pictures of blurred boxes behind
    // it, drawn once as the page opens (a blur made anew for each frame took a
    // zoom clip about half as long again), not shadows of its own: Chrome draws
    // a shadow in squares of 256 px, and one blurred over more than about
    // 128 px of the frame, as the camera's scale makes these, does not meet
    // from square to square. The block has a white ground, as the window has,
    // so they do not show through a picture with clear parts.
    const place = `left:${block.x.toFixed(1)}px;top:${block.y.toFixed(1)}px;width:${block.w.toFixed(1)}px;height:${block.h.toFixed(1)}px`;
    const cast = (id) => `<canvas class="cast" id="${id}" width="${Math.ceil(block.w + 2 * CAST)}" height="${Math.ceil(block.h + 2 * CAST)}" style="left:${(block.x - CAST).toFixed(1)}px;top:${(block.y - CAST).toFixed(1)}px"></canvas>`;
    world += cast("glow") + cast("shade");
    world += `<div class="lift" id="lift" style="${place};background-position:${(-block.bx).toFixed(1)}px ${(-block.by).toFixed(1)}px"></div>`;
    if (phone) stage += `<div class="tap" id="tap" style="left:${cam.cx}px;top:${cam.cy}px"></div>`;
    else stage += `<div class="ripple" id="ripple" style="left:${cam.cx}px;top:${cam.cy}px"></div>` +
      `<svg class="cursor" id="cursor" viewBox="0 0 44 44" style="left:${(W * (port ? 0.7 : 0.74)).toFixed(0)}px;top:${(H * (port ? 0.62 : 0.8)).toFixed(0)}px"><path d="M8 4 L8 34 L16 26 L22 40 L28 37 L22 23 L33 23 Z" fill="#fff" stroke="#111" stroke-width="2" stroke-linejoin="round"/></svg>`;
  } else if (!phone) {
    stage += `<svg class="cursor" id="cursor" viewBox="0 0 44 44" style="left:${(wx + ww * 0.72).toFixed(0)}px;top:${(wy + wh * 0.78).toFixed(0)}px"><path d="M8 4 L8 34 L16 26 L22 40 L28 37 L22 23 L33 23 Z" fill="#fff" stroke="#111" stroke-width="2" stroke-linejoin="round"/></svg>`;
  }
  const origin = { left: "0% 50%", right: "100% 50%", top: "50% 0%", bottom: "50% 100%", center: "50% 50%" }[side] || "50% 50%";
  const cfg = { seconds, tempo, mode, cam, W, H, dir, origin, end: 0, phone, cast: block && { room: CAST, w: block.w, h: block.h, r: phone ? 18 : 12 }, cursor: block && !phone ? { x: cam.cx, y: cam.cy } : { x: wx + ww * 0.5, y: wy + wh * 0.45 } };
  cfg.end = Math.round(1000 * Math.min(seconds, mode === "zoom" ? T(4.2) : T(1.8)));
  cue("whoosh-cinematic", T(0.05), 0.32);
  if (mode === "zoom") {
    cue("whoosh-short", T(1.15), 0.32);
    cue("pop", T(1.95), 0.3);
    cue(phone ? "pop" : "click", T(3.5), 0.42);
  }
  const runtime = String.raw`(() => {
const C = window.__S;
const T = (s) => s * C.tempo;
let tl = null;
const build = () => {
  if (tl) return;
  tl = gsap.timeline({ paused: true });
  tl.fromTo("#win", { z: -760, rotationX: 20, rotationY: -15 * C.dir, y: 120, opacity: 0 }, { z: 0, rotationX: 0, rotationY: 0, y: 0, opacity: 1, duration: T(1.5), ease: "expo.out" }, 0);
  if (C.mode === "zoom" && C.cam) {
    tl.fromTo("#world", { x: 0, y: 0, scale: 1, transformOrigin: "0 0" }, { x: C.cam.x, y: C.cam.y, scale: C.cam.scale, duration: T(1.5), ease: "power3.inOut" }, T(1.05));
    tl.to("#dim", { opacity: 1, duration: T(0.7), ease: "power2.out" }, T(1.75));
    tl.to("#soft", { opacity: 1, duration: T(0.7), ease: "power2.out" }, T(1.75));
    tl.set("#lift", { opacity: 1 }, T(1.8));
    tl.to("#halo2", { opacity: 1, duration: T(0.9), ease: "power2.out" }, T(1.85));
    tl.to("#lift", { scale: 1.06, z: 40, boxShadow: "0 0 0 3px " + getComputedStyle(document.documentElement).getPropertyValue("--accent"), duration: T(0.9), ease: "expo.out" }, T(1.9));
    tl.to("#glow", { scale: 1.06, z: 40, opacity: 1, duration: T(0.9), ease: "expo.out" }, T(1.9));
    tl.to("#shade", { y: 42, scale: 1.06, z: 40, opacity: 1, duration: T(0.9), ease: "expo.out" }, T(1.9));
    if (C.phone) {
      tl.fromTo("#tap", { scale: 0.4, opacity: 0 }, { scale: 1, opacity: 1, duration: T(0.25), ease: "power2.out" }, T(3.4));
      tl.to("#tap", { scale: 1.5, opacity: 0, duration: T(0.6), ease: "power2.out" }, T(3.7));
    } else {
      tl.to("#cursor", { opacity: 1, duration: T(0.2) }, T(2.55));
      tl.to("#cursor", { left: C.cursor.x - 6, top: C.cursor.y - 4, duration: T(0.95), ease: "power3.inOut" }, T(2.55));
      tl.to("#cursor", { scale: 0.85, duration: 0.08, yoyo: true, repeat: 1, transformOrigin: "15% 10%" }, T(3.5));
      tl.fromTo("#ripple", { scale: 0.3, opacity: 0.9 }, { scale: 1.6, opacity: 0, duration: T(0.7), ease: "power2.out" }, T(3.52));
    }
    tl.to("#world", { scale: "*=1.025", duration: Math.max(0.5, C.seconds - T(2.6)), ease: "sine.inOut" }, T(2.6));
  } else {
    tl.fromTo("#world", { scale: 1, transformOrigin: C.origin }, { scale: 1.07, duration: C.seconds, ease: "sine.inOut" }, 0);
    if (!C.phone) {
      tl.to("#cursor", { opacity: 1, duration: T(0.2) }, T(1.4));
      tl.to("#cursor", { left: C.cursor.x, top: C.cursor.y, duration: T(2), ease: "power2.inOut" }, T(1.4));
    }
  }
  tl.to({}, { duration: C.seconds }, 0);
};
for (const [id, blur, color] of C.cast ? [["glow", 40, getComputedStyle(document.documentElement).getPropertyValue("--glow")], ["shade", 45, "rgba(0,0,0,.45)"]] : []) {
  const g = document.getElementById(id).getContext("2d");
  g.filter = "blur(" + blur + "px)";
  g.fillStyle = color;
  g.roundRect(C.cast.room, C.cast.room, C.cast.w, C.cast.h, C.cast.r);
  g.fill();
}
window.__seek = (ms) => { build(); tl.seek(ms / 1000, false); };
window.__end = () => C.end;
window.__holds = () => true;
window.__fast = () => [];
const tick = () => { window.__seek(performance.now()); requestAnimationFrame(tick); };
document.fonts.ready.then(() => requestAnimationFrame(tick));
})();`;
  const html = `<!doctype html><html><head><meta charset="utf-8">
${timelineTag()}
<style>${css}${look.css ? look.css(t) : ""}</style></head><body class="lk-${lookName} fam-${look.family || lookName}">
<div class="stage"><div class="ground">${look.ground ? look.ground(t, seed, port) : groundHtml(look.family || lookName, t, seed, port)}</div><div class="world" id="world">${world}</div>${stage}
<div class="post"><div class="vignette"></div><div class="grain"></div></div></div>
<script>window.__S=${JSON.stringify(cfg)};</script><script>${runtime}</script></body></html>`;
  // The widest the capture is drawn, in the page's pixels: the camera's
  // zoom onto the block, its drift and the lifted block at their largest,
  // or the slow push of a pan.
  const drawnW = ww * (cam ? cam.scale * 1.025 * 1.06 * 1.02 : 1.07);
  return { html, cues, W, H, window: { w: ww, h: wh }, drawnW };
}

// ─── the close ─────────────────────────────────────────────────────────────
// The logo close in a look: the brand's mark, its own
// pixels cut and keyed, arrives on the look's stage in the look's manner, a
// band of light crosses it once (not every mark takes it: mark.light), and the
// site's address follows under it.
// The keyed mark keeps its holes (a letter's counter, a white sign inside a
// blue square), so it stands on the stage itself only when its own ground
// (the header it was captured from) is close to the stage's; otherwise, and
// always in pop (a sticker), it sits on a plate of that ground: a logo is
// never recoloured. close: { style, portrait, brand: { accent }, mark: { file,
// w, h, icon, light } (served next to the page, page pixels), ground (its own
// ground's hex), site (the address, or "") }. Built on the scenes' runtime: its
// entrances, camera, drift and grain. Returns { html, end, cues, W, H }.
// The plate a logo stands on and the site's address under it, in each
// family's manner: the close's, and the stills'. The address reads on what it
// stands on whatever the brand's colours are, at 4.5 to 1 or more: aurora's
// glass is darkened by the stage's own ground, as a white or a yellow accent
// shines through it, journal's accent is taken as dark as that needs, and
// pop's ink is the one that reads on its pill, which is yellow, or near black
// on a field yellow does not stand out from.
function closeStyles(fam, style, t, { barW, siteSize }) {
  return {
    launch: `.lg-plate{border-radius:28px;box-shadow:0 0 0 1px rgba(255,255,255,.16),0 40px 100px rgba(0,0,0,.55),0 0 120px ${rgba(t.accent, 0.3)}}
.lg-site{padding:14px 28px 14px 22px;border-radius:999px;background:rgba(255,255,255,.06);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);font-family:var(--label),var(--mono);color:var(--fg)}
.lg-site .ic{color:var(--accent)}`,
    aurora: `.lg-plate{border-radius:40px;box-shadow:0 0 0 1.5px rgba(255,255,255,.4),0 50px 120px rgba(6,4,30,.5)}
.lg-site{padding:14px 30px 14px 24px;border-radius:999px;background:linear-gradient(rgba(255,255,255,.12),rgba(255,255,255,.12)),${rgba(t.ground, 0.4)};box-shadow:inset 0 1px 0 rgba(255,255,255,.35),inset 0 0 0 1px rgba(255,255,255,.18);font-weight:600;color:#fff}`,
    gridline: style === "journal"
      ? `.lg-plate{border-radius:2px;box-shadow:0 0 0 1px rgba(26,25,22,.22),0 16px 34px rgba(26,25,22,.08)}
.lg-bar{height:1px;width:${barW}px;background:var(--fg);box-shadow:0 5px 0 var(--fg)}
.lg-site{font-family:var(--head),var(--serif);font-style:italic;font-weight:600;font-size:${Math.round(siteSize * 1.25)}px;color:${readable(t.accent, t.ground, 4.8)}}`
      : `.lg-plate{border-radius:0;box-shadow:0 0 0 1px rgba(17,18,24,.14),14px 14px 0 var(--accent)}
.lg-bar{height:8px;width:120px;background:var(--accent)}
.lg-site{font-family:var(--label),var(--mono);font-weight:500;color:var(--fg);letter-spacing:.02em}
.lg-site .ic{color:var(--accent)}`,
    pop: `.lg-plate{border-radius:32px;box-shadow:0 0 0 5px #15131A,12px 14px 0 #15131A;transform:rotate(-2deg)}
.lg-site{padding:14px 30px 14px 24px;border-radius:999px;background:${t.accent};color:${inkOn(t.accent)};box-shadow:0 0 0 4px #15131A,6px 7px 0 #15131A;font-family:var(--label),var(--mono);font-weight:700;transform:rotate(2deg)}`,
  }[fam];
}

// The sounds of the close. The sparkle is the light's: it plays only where a
// light crosses the mark.
const CLOSE_SFX = {
  launch: [["whoosh-cinematic", 0, 0.3], ["impact-bass-1", 0.62, 0.5], ["sparkle", 1.05, 0.22], ["click-soft", 1.3, 0.28]],
  aurora: [["whoosh-cinematic", 0, 0.3], ["chime", 0.62, 0.3], ["sparkle", 1.05, 0.26], ["pop", 1.3, 0.22]],
  gridline: [["whoosh-short", 0.22, 0.26], ["impact-bass-2", 0.5, 0.42], ["click", 0.95, 0.3], ["key-press", 1.25, 0.3]],
  pop: [["whoosh-short", 0.05, 0.26], ["pop", 0.24, 0.45], ["sparkle", 0.62, 0.24], ["pop", 1.02, 0.36]],
};
function logoHtml(close, { fonts, seconds = 5, icon }) {
  const look = LOOKS[close.style];
  if (!look) return null;
  const port = Boolean(close.portrait);
  const [W, H] = port ? FRAME.port : FRAME.land;
  const fam = look.family || close.style;
  const rtl = rtlOf(fonts);
  // An even seed: pop closes on the brand's own field, never on cream.
  const h = hash(`logo|${Math.round(close.mark.w)}x${Math.round(close.mark.h)}|${close.site || ""}`);
  const seed = h - (h % 2);
  const b = close.brand || {};
  const t = look.tokens({ accent: b.accent || null, background: b.background || null, accent2: b.accent2 || null }, seed);
  const tempo = Math.max(0.7, Math.min(1, (seconds - 0.6) / 4));
  // An app's icon is its own square art: shown whole with rounded corners,
  // never on a plate.
  const plated = !close.mark.icon && (fam === "pop" || contrast(close.ground, t.ground) >= 1.4);
  const mw = Math.round(close.mark.w * (plated ? 0.8 : 1));
  const mh = Math.round(close.mark.h * (plated ? 0.8 : 1));
  const safe = port ? SAFE.port : SAFE.land;
  const room = { x: safe.x, y: safe.top, w: W - 2 * safe.x, h: H - safe.top - safe.bottom };
  const site = String(close.site || "").trim();
  const siteSize = port ? 48 : 40;
  const gap = port ? 56 : 44;
  const siteH = Math.round(siteSize * 1.2 + 30);
  // The widest an address may be, with what stands round it, for a page that
  // compose makes no smaller than 0.6 of its size.
  const siteMost = Math.round(room.w / 0.6 - 60);
  // Where the mark settles once compose has centred the group in the room.
  const cy = room.y + room.h / 2 - (site ? (gap + siteH + (fam === "gridline" ? 30 : 0)) / 2 : 0);
  const A = (a, at, d, more = "") => ` data-a="${a}" data-t="${at}" data-d="${d}"${more}`;
  const padY = Math.max(30, Math.round(0.3 * mh));
  const padX = Math.max(44, Math.round(0.12 * mw + 20));
  const holdW = mw + (plated ? 2 * padX : 0);
  const enter = {
    launch: A("card", 0.1, 0.75),
    aurora: A("card", 0.1, 0.8) + ` data-float="-10,3.2,0" data-ft="${(1.6 * tempo).toFixed(2)}"`,
    gridline: close.style === "journal" ? A("up", 0.28, 1) + ` data-y="26"` : A("to", 0.3, 0.9) + ` data-e="power3.inOut" data-to='{"clipPath":"inset(-60px -60px -60px -60px)"}' style="clip-path:inset(-60px ${holdW + 60}px -60px -60px)"`,
    pop: A("pop", 0.2, 0.8) + ` data-from="0.3"`,
  }[fam];
  // The mark sharpens out of a blur, and a band of light crosses it inside
  // its own outline, where that lifts it off its ground (logo.js, takesLight):
  // dark letters on a light ground were rubbed out by it, and on white ones it
  // is not seen.
  const blur = fam === "launch" || fam === "aurora" ? 16 : close.style === "journal" ? 8 : 0;
  const light = close.mark.light ? `<div class="lg-sheen"${A("to", fam === "pop" ? 0.55 : 0.98, 0.9)} data-e="power2.inOut" data-to='{"backgroundPosition":"0% 0%"}'></div>` : "";
  const markHtml = `<div class="lg-mark${close.mark.icon ? " icon" : ""}" style="width:${mw}px;height:${mh}px;${blur ? `filter:blur(${blur}px)` : ""}"${blur ? A("to", 0.16, 0.95) + ` data-to='{"filter":"blur(0px)"}'` : ""}>` +
    `<img src="${esc(close.mark.file)}" alt="">${light}</div>`;
  const pad = `${padY}px ${padX}px`;
  const hold = `<div class="lg-hold"${enter}>${plated ? `<div class="lg-plate" style="background:${close.ground};padding:${pad}">${markHtml}</div>` : markHtml}</div>`;
  const bar = fam === "gridline" ? `<i class="lg-bar"${A("grow-x", 0.92, 0.7)} data-o="50% 50%"></i>` : "";
  const glyph = { launch: "globe-simple", aurora: "globe-simple", gridline: "arrow-right", pop: "hand-pointing" }[fam];
  const siteHtml = site
    ? `<div class="lg-site-hold"${fam === "pop" ? A("pop", 1, 0.7) + ` data-from="0.5"` : A("up", 1.22, 0.8) + ` data-y="22"`}><div class="lg-site" data-fit="26" data-room="${siteMost}" data-or>` +
      `${close.style === "journal" ? "" : iconIn(icon, rtl)(glyph, "bold")}<span${rtl ? ' dir="ltr"' : ""}>${esc(site)}</span></div></div>`
    : "";
  // A glow behind the mark (launch, aurora), and the page's rules (gridline).
  const glowR = Math.round(Math.max(mw, mh + (plated ? 2 * padY : 0)) * (port ? 0.95 : 0.8));
  const deco = fam === "launch" || fam === "aurora"
    ? `<div class="abs" style="left:${Math.round(W / 2 - glowR)}px;top:${Math.round(cy - glowR)}px;width:${2 * glowR}px;height:${2 * glowR}px;border-radius:50%;` +
      `background:radial-gradient(circle,${rgba(t.accent, fam === "launch" ? 0.34 : 0.3)} 0%,${rgba(t.accent, 0.1)} 34%,${rgba(t.accent, 0)} 66%)"${A("fade", 0.2, 1.4)} data-drift="0,0,1.12"></div>`
    : "";
  const markCss = closeStyles(fam, close.style, t, { barW: Math.round(Math.min(room.w, Math.max(mw, 360) * 1.1)), siteSize });
  const css = `.lg{position:absolute;left:50%;top:0;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:${gap}px}
.lg>*{position:relative;flex:none}
.lg-plate{position:relative;display:block}
.lg-mark{position:relative}
.lg-mark.icon{border-radius:22.4%;overflow:hidden;box-shadow:0 0 0 1px rgba(255,255,255,.12),0 40px 90px rgba(0,0,0,.4)}
.lg-mark img,.lg-sheen{position:absolute;left:0;top:0;width:100%;height:100%;display:block}
.lg-sheen{-webkit-mask:url(${esc(close.mark.file)}) 0 0/100% 100% no-repeat;mask:url(${esc(close.mark.file)}) 0 0/100% 100% no-repeat;
background:linear-gradient(105deg,transparent 42%,rgba(255,255,255,${fam === "launch" || fam === "aurora" ? 0.75 : 0.6}) 50%,transparent 58%) 100% 0/300% 100% no-repeat}
.lg-site{display:inline-flex;align-items:center;gap:14px;font-size:${siteSize}px;line-height:1.2;white-space:nowrap}
.lg-site.or{max-width:${siteMost + 60}px;white-space:normal}.lg-site.or span:last-child{min-width:0}
.lg-site .ic{width:1.05em;height:1.05em}
.lg-bar{display:block;margin:${close.style === "journal" ? "0" : `-${Math.round(gap * 0.4)}px 0`}}
${rtl ? `${mirrored(markCss)}${RTL_CSS}` : markCss}`;
  const end = Math.min(seconds, 1.95 * tempo + 0.35);
  const cues = CLOSE_SFX[fam].filter(([sfx, at]) => (sfx !== "sparkle" || light) && (site || at < 1.2)).map(([sfx, at, volume]) => ({ sfx, at: +(at * tempo).toFixed(3), volume }));
  const config = { seconds, end: Math.round(end * 1000), tempo, seed, camera: camera(fam, seed, port), port, W, H, room, grow: 1, compose: true, ...(rtl ? { rtl } : {}) };
  const html = `<!doctype html><html lang="${esc(pageLang(close.lang, site, fonts.stand))}"${rtl ? ' dir="rtl"' : ""}><head><meta charset="utf-8">
${timelineTag()}
<style>${fonts.css}${BASE_CSS(t, port, fonts)}${css}${look.css ? look.css(t) : ""}</style></head>
<body class="lk-${close.style} fam-${fam} t-logo ${port ? "port" : "land"}">
<div class="stage"><div class="ground">${look.ground ? look.ground(t, seed, port) : groundHtml(fam, t, seed, port)}</div><div class="world" id="world">${deco}<div class="content"><div class="lg">${hold}${bar}${siteHtml}</div></div></div>
<div class="post"><div class="vignette"></div><div class="grain"></div></div></div>
<script>window.__V2=${JSON.stringify(config)};</script>${fitTag()}<script>${RUNTIME}</script>
</body></html>`;
  return { html, end, cues, W, H, plated };
}

// ─── devices ───────────────────────────────────────────────────────────────
// A phone's own screen in a drawn phone (the phone clip) and a whole page
// scrolled in a browser window (the scroll clip, 16:9), in a look: the
// device comes in from depth and rests at a slight turn on the look's stage
// while its screen scrolls from the top, a touch (a phone) or the scroll bar
// (a window) showing the scroll. image: the screen or the page ({ file, w,
// h }: the capture's own size; the file served may be cut to `use` of its
// height and made smaller, in the same shape). top: the colour of its first
// rows, for the phone's status bar. Returns { html, cues, W, H, use,
// scrolled } (use: the share of the capture's height that shows; scrolled:
// how far it moves, in the capture's pixels).
function deviceHtml({ mode, look: lookName, port, seconds, accent, image, top = "#FFFFFF", fonts = null, brand = null }) {
  const look = LOOKS[lookName];
  const fam = look.family || lookName;
  const [W, H] = port ? FRAME.port : FRAME.land;
  const seed = hash(`${mode}|${image.w}x${image.h}|${seconds}`);
  const t = look.tokens({ accent: accent ? `#${String(accent).replace("#", "").toUpperCase()}` : null, background: (brand && brand.background) || null, accent2: (brand && brand.accent2) || null }, seed);
  const tempo = Math.max(0.62, Math.min(1, (seconds - 0.6) / 4.6));
  const T = (s) => +(s * tempo).toFixed(3);
  const dir = seed % 2 ? 1 : -1;
  const ia = image.w / image.h;
  const phone = mode === "phone";
  let dev;
  if (phone) {
    // The screen (a status bar over the view) inside a bezel, the phone 82%
    // of the frame's height (68% in 9:16). A capture as wide as a phone's
    // screen or wider (a store screenshot) shows whole under the bar, cut at
    // its sides past 0.6; a taller one (a whole phone page) fills a 19.5:9
    // screen and scrolls, at most 0.45 screens a second.
    const b = port ? 18 : 15;
    const S = Math.round((port ? 0.68 : 0.82) * H) - 2 * b;
    const tall = ia < 0.4615;
    const sw = Math.round(tall ? 0.4615 * S : S / (1 / Math.min(0.6, ia) + 0.12));
    const bar = Math.round(0.12 * sw);
    const view = S - bar;
    const imgW = ia > 0.6 ? Math.round(view * ia) : sw;
    const imgH = Math.round(imgW / ia);
    dev = { b, sw, sh: S, bar, view, imgW, imgH, w: sw + 2 * b, h: S + 2 * b };
    dev.travel = tall && imgH - view > 0.08 * view ? Math.min(imgH - view, 0.45 * view * Math.max(0, seconds - 1.4)) : 0;
  } else {
    const bar = 44;
    const w = Math.round(0.66 * W);
    const full = w / ia;
    // A picture less tall than the window makes the window as tall as it is.
    const view = Math.min(H - 150 - bar, Math.round(full));
    const h = view + bar;
    dev = { bar, w, h, view, imgW: w, imgH: Math.round(full) };
    dev.travel = Math.max(0, Math.min(full - view, 0.4 * view * Math.max(0, seconds - 1.3)));
  }
  const x = Math.round((W - dev.w) / 2);
  const y = Math.round((H - dev.h) / 2 - (phone ? (port ? 70 : 10) : 10));
  const use = Math.min(1, (dev.view + dev.travel + 4) / dev.imgH);
  const tilt = fam === "launch" || fam === "aurora" || phone;
  const rest = phone ? { rotationY: 9 * dir, rotationX: 3 } : tilt ? { rotationY: -7 * dir, rotationX: 8 } : { rotationY: 0, rotationX: 0 };
  const cues = [];
  const cue = (sfx, at, volume) => cues.push({ sfx, at, volume });
  cue("whoosh-cinematic", T(0.05), 0.3);
  cue(fam === "aurora" || fam === "pop" ? "pop" : "click-soft", T(0.8), 0.22);
  if (dev.travel) cue(phone ? "click-soft" : "whoosh-short", T(1.15), phone ? 0.3 : 0.16);
  const scrollStart = T(1.3);
  const scrollFor = Math.max(0.6, seconds - 0.5 - scrollStart);
  const ink = luminance(top) > 0.45 ? "#111111" : "#FFFFFF";
  const r = phone ? Math.round(0.14 * dev.w) : 18;
  const behind = {
    launch: `<div class="abs halo-d" style="left:${Math.round(W / 2 - dev.h * 0.75)}px;top:${Math.round(y + dev.h / 2 - dev.h * 0.75)}px;width:${Math.round(dev.h * 1.5)}px;height:${Math.round(dev.h * 1.5)}px;border-radius:50%;background:radial-gradient(circle,${rgba(t.accent, 0.3)} 0%,${rgba(t.accent, 0.08)} 36%,${rgba(t.accent, 0)} 66%)"></div>`,
    aurora: "",
    gridline: `<div class="abs" id="slab" style="left:${x + (phone ? 70 : 46) * dir}px;top:${y + (phone ? 60 : 40)}px;width:${dev.w}px;height:${dev.h}px;background:${t.accent};border-radius:${phone ? r : 4}px;opacity:0"></div>`,
    pop: `<div class="abs" id="slab" style="left:${Math.round(W / 2 - dev.h * 0.48)}px;top:${Math.round(y + dev.h / 2 - dev.h * 0.48)}px;width:${Math.round(dev.h * 0.96)}px;height:${Math.round(dev.h * 0.96)}px;border-radius:50%;background:${t.dark ? "rgba(255,255,255,.14)" : rgba(t.brand || t.accent, 0.16)};opacity:0"></div>`,
  }[fam];
  // What stands behind the device (a glow, a slab, its shadow) lies in the
  // ground, outside the 3D world: in it a flat slab cut through the turned
  // phone and covered half of it.
  const css = `${fonts ? fonts.css : ""}${BASE_CSS(t, port, fonts || { head: "P", body: "P", label: "P", weight: {} })}
.dev{position:absolute;left:${x}px;top:${y}px;width:${dev.w}px;height:${dev.h}px;transform-style:flat;backface-visibility:hidden}
.floor{position:absolute;left:${x + dev.w * 0.1}px;top:${y + dev.h - 20}px;width:${dev.w * 0.8}px;height:60px;border-radius:50%;background:rgba(0,0,0,${t.dark ? 0.55 : 0.22});filter:blur(26px)}
.scr{position:absolute;overflow:hidden;background:#fff}
.scr img{position:absolute;left:0;top:0;display:block}
${phone ? `.dev{border-radius:${r}px;background:#0E0F14;box-shadow:inset 0 0 0 2px #4B4D55,0 0 0 1px rgba(255,255,255,${t.dark ? 0.12 : 0}),0 50px 110px rgba(0,0,0,${t.dark ? 0.6 : 0.28}),0 16px 36px rgba(0,0,0,${t.dark ? 0.4 : 0.14})}
.dev:before,.dev:after{content:"";position:absolute;width:5px;border-radius:3px;background:#2B2C31}
.dev:before{left:-4px;top:${Math.round(dev.h * 0.2)}px;height:${Math.round(dev.h * 0.07)}px;box-shadow:0 ${Math.round(dev.h * 0.1)}px 0 #2B2C31}
.dev:after{right:-4px;top:${Math.round(dev.h * 0.26)}px;height:${Math.round(dev.h * 0.1)}px}
.scr{left:${dev.b}px;top:${dev.b}px;width:${dev.sw}px;height:${dev.sh}px;border-radius:${r - dev.b}px}
.sb{position:absolute;left:0;top:0;width:100%;height:${dev.bar}px;background:${top};color:${ink};z-index:2;font:600 ${Math.round(0.4 * dev.bar)}px/1 var(--body),var(--sans)}
.sb .tm{position:absolute;left:${Math.round(0.11 * dev.sw)}px;top:50%;transform:translateY(-50%)}
.sb .isl{position:absolute;left:50%;top:${Math.round(0.2 * dev.bar)}px;width:${Math.round(0.3 * dev.sw)}px;height:${Math.round(0.58 * dev.bar)}px;margin-left:-${Math.round(0.15 * dev.sw)}px;border-radius:999px;background:#000}
.sb .bat{position:absolute;right:${Math.round(0.09 * dev.sw)}px;top:50%;width:${Math.round(0.075 * dev.sw)}px;height:${Math.round(0.28 * dev.bar)}px;transform:translateY(-50%);border-radius:4px;box-shadow:inset 0 0 0 2px ${rgba(ink, 0.55)}}
.sb .bat:after{content:"";position:absolute;left:3px;top:3px;bottom:3px;width:72%;border-radius:2px;background:${ink}}
.sb .sig{position:absolute;right:${Math.round(0.2 * dev.sw)}px;top:50%;transform:translateY(-50%);display:flex;align-items:flex-end;gap:3px;height:${Math.round(0.28 * dev.bar)}px}
.sb .sig i{display:block;width:4px;border-radius:1px;background:${ink}}
.view{position:absolute;left:0;top:${dev.bar}px;width:100%;height:${dev.view}px;overflow:hidden}
.touch{position:absolute;left:50%;top:${Math.round(dev.bar + dev.view * 0.72)}px;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:rgba(255,255,255,.5);box-shadow:0 0 0 3px rgba(255,255,255,.85),0 6px 18px rgba(0,0,0,.25);opacity:0;z-index:3}`
    : `.dev{border-radius:${r}px;overflow:hidden;background:#fff;box-shadow:0 0 0 1px ${t.dark ? "rgba(255,255,255,.14)" : "rgba(17,18,24,.12)"},0 60px 120px rgba(0,0,0,${t.dark ? 0.6 : 0.22}),0 18px 40px rgba(0,0,0,${t.dark ? 0.35 : 0.12})${fam === "pop" ? ",14px 16px 0 #15131A" : ""}}
.bar{position:absolute;left:0;right:0;top:0;height:${dev.bar}px;background:${t.dark ? "#171A26" : "#F3F3F6"};border-bottom:1px solid ${t.dark ? "rgba(255,255,255,.08)" : "#E2E3EA"};display:flex;align-items:center;gap:10px;padding-left:20px}
.bar i{width:13px;height:13px;border-radius:50%;display:block}
.view{position:absolute;left:0;top:${dev.bar}px;width:100%;height:${dev.view}px;overflow:hidden}
.track{position:absolute;right:6px;top:${dev.bar + 6}px;width:8px;height:${dev.view - 12}px;border-radius:4px;background:rgba(17,18,24,.06)}
.thumb{position:absolute;left:0;top:0;width:8px;height:${Math.max(40, Math.round((dev.view - 12) * Math.min(1, dev.view / dev.imgH)))}px;border-radius:4px;background:rgba(17,18,24,.35)}`}
.view img{width:${dev.imgW}px;height:auto;left:${phone && dev.imgW > dev.sw ? -Math.round((dev.imgW - dev.sw) / 2) : 0}px}`;
  const screen = phone
    ? `<div class="scr"><div class="sb"><span class="tm">9:41</span><span class="isl"></span><span class="sig"><i style="height:40%"></i><i style="height:60%"></i><i style="height:80%"></i><i style="height:100%"></i></span><span class="bat"></span></div>` +
      `<div class="view"><img id="page" src="${esc(image.file)}" alt=""></div>${dev.travel ? `<div class="touch" id="touch"></div>` : ""}</div>`
    : `<div class="bar"><i style="background:#FF5F57"></i><i style="background:#FEBC2E"></i><i style="background:#28C840"></i></div>` +
      `<div class="view"><img id="page" src="${esc(image.file)}" alt=""></div><div class="track"><div class="thumb" id="thumb"></div></div>`;
  const cfg = { seconds, T: tempo, dir, rest, travel: Math.round(dev.travel), scrollStart, scrollFor, phone, thumb: phone ? 0 : Math.max(0, (dev.view - 12) - Math.max(40, Math.round((dev.view - 12) * Math.min(1, dev.view / dev.imgH)))) * Math.min(1, dev.travel / Math.max(1, dev.imgH - dev.view)), end: Math.round(1000 * Math.min(seconds, T(1.6))) };
  const runtime = String.raw`(() => {
const C = window.__S;
const T = (s) => s * C.T;
let tl = null;
const build = () => {
  if (tl) return;
  tl = gsap.timeline({ paused: true });
  tl.fromTo("#dev", { z: -820, rotationY: C.rest.rotationY + 20 * C.dir, rotationX: C.rest.rotationX + 12, y: 160, opacity: 0 },
    { z: 0, rotationY: C.rest.rotationY, rotationX: C.rest.rotationX, y: 0, opacity: 1, duration: T(1.4), ease: "expo.out" }, 0);
  tl.fromTo("#floor", { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: T(1.2), ease: "power2.out" }, T(0.2));
  if (document.getElementById("slab")) tl.fromTo("#slab", { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: T(0.9), ease: "expo.out" }, T(0.35));
  // The rest of the clip the device keeps turning a little toward the viewer.
  tl.to("#dev", { rotationY: C.rest.rotationY * 0.45, rotationX: C.rest.rotationX * 0.5, duration: Math.max(0.5, C.seconds - T(1.4)), ease: "sine.inOut" }, T(1.4));
  if (C.travel) {
    tl.to("#page", { y: -C.travel, duration: C.scrollFor, ease: "power1.inOut" }, C.scrollStart);
    if (C.phone) {
      tl.fromTo("#touch", { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: T(0.2), ease: "power2.out" }, C.scrollStart - T(0.15));
      tl.to("#touch", { y: -160, duration: Math.min(1.2, C.scrollFor), ease: "power2.inOut" }, C.scrollStart);
      tl.to("#touch", { opacity: 0, duration: T(0.3) }, C.scrollStart + Math.min(1.2, C.scrollFor) - T(0.2));
    } else tl.to("#thumb", { y: C.thumb, duration: C.scrollFor, ease: "power1.inOut" }, C.scrollStart);
  }
  tl.to("#world", { scale: 1.04, duration: C.seconds, ease: "sine.inOut" }, 0);
  tl.to({}, { duration: C.seconds }, 0);
};
window.__seek = (ms) => { build(); tl.seek(ms / 1000, false); };
window.__end = () => C.end;
window.__holds = () => true;
window.__fast = () => [];
const tick = () => { window.__seek(performance.now()); requestAnimationFrame(tick); };
document.fonts.ready.then(() => requestAnimationFrame(tick));
})();`;
  const html = `<!doctype html><html><head><meta charset="utf-8">
${timelineTag()}
<style>${css}${look.css ? look.css(t) : ""}</style></head><body class="lk-${lookName} fam-${fam}">
<div class="stage"><div class="ground">${look.ground ? look.ground(t, seed, port) : groundHtml(fam, t, seed, port)}${behind}<div class="floor" id="floor"></div></div><div class="world" id="world"><div class="dev" id="dev">${screen}</div></div>
<div class="post"><div class="vignette"></div><div class="grain"></div></div></div>
<script>window.__S=${JSON.stringify(cfg)};</script><script>${runtime}</script></body></html>`;
  return { html, cues, W, H, use, drawnW: dev.imgW, scrolled: Math.round((dev.travel * image.w) / dev.imgW) };
}

// ─── store screenshots ─────────────────────────────────────────────────────
// The widest a phone's screenshot is, by its height, and the most of any
// other picture that may stand behind the next.
const PHONE_WIDEST = 0.65;
const SLIVER = 0.1;

// Where pictures shown together stand in a room of `w` by `h`, `ratios` their
// widths by their heights: side by side at the room's height where they fit
// its width. Phone screenshots wider than the room together stand in a fan,
// each covered by half its width at most, as store screenshots do. Pictures
// of other shapes stand in one only where no more than a sliver of any is
// covered (up to 0.4.3 a wide one covered half of its neighbour, and up to
// 0.4.5 the middle one of three square ones 42 percent of both others):
// else these are made smaller, whole, in a row or in a column, whichever
// shows them larger. A column may be `tall`, more than the room's height,
// about the room's middle. Returns { cards: [{ x, y, w, h }], total, column },
// total the width they take.
function layShots(ratios, { w, h, gap, tall = h }) {
  const n = ratios.length;
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  let widths = ratios.map((ratio) => Math.round(h * ratio));
  let total = sum(widths) + gap * (n - 1);
  const widest = Math.max(...widths);
  if (total <= w) return { cards: row(widths, h, (w - total) / 2, 1), total, column: false };
  const squeeze = (w - widest) / Math.max(1, total - widest);
  const fan = row(widths, h, 0, squeeze);
  // The middle card stands in front, and of two the second.
  const hidden = fan.slice(1).map((card, i) => (fan[i].x + fan[i].w - card.x) / (i + 1 > (n - 1) / 2 && n > 2 ? card.w : fan[i].w));
  const most = Math.max(...ratios) <= PHONE_WIDEST ? 0.5 : SLIVER;
  if (n > 1 && Math.max(...ratios) <= 1.25 * Math.min(...ratios) && Math.max(...hidden) <= most) return { cards: fan, total, column: false };
  const rowH = Math.min(h, (w - gap * (n - 1)) / sum(ratios));
  const columnW = Math.min(w, (tall - gap * (n - 1)) / sum(ratios.map((ratio) => 1 / ratio)));
  if (columnW * columnW * sum(ratios.map((ratio) => 1 / ratio)) > rowH * rowH * sum(ratios)) {
    let y = (h - columnW * sum(ratios.map((ratio) => 1 / ratio)) - gap * (n - 1)) / 2;
    const cards = ratios.map((ratio) => {
      const card = { x: (w - columnW) / 2, y, w: columnW, h: columnW / ratio };
      y += card.h + gap;
      return card;
    });
    return { cards, total: columnW, column: true };
  }
  widths = ratios.map((ratio) => Math.floor(rowH * ratio));
  total = sum(widths) + gap * (n - 1);
  return { cards: row(widths, rowH, (w - total) / 2, 1, (h - rowH) / 2), total, column: false };

  function row(list, height, x, step, y = 0) {
    return list.map((width) => {
      const card = { x, y, w: width, h: height };
      x += (width + gap) * step;
      return card;
    });
  }
}

// An app's store screenshots side by side, as cards that come in from depth
// one after another and settle in a shallow fan, the middle one in front.
// A store screenshot is often a picture of its own (a phone drawn on a
// colour with a line of text over it), so it is shown whole, never put in a
// second phone. images: [{ file, w, h }] served next to the page (two or
// three). Returns { html, cues, W, H, drawnH }: drawnH is the tallest a card
// is drawn.
function galleryHtml({ look: lookName, port, seconds, accent, images, fonts = null, brand = null }) {
  const look = LOOKS[lookName];
  const fam = look.family || lookName;
  const [W, H] = port ? FRAME.port : FRAME.land;
  const seed = hash(`gallery|${images.map((i) => `${i.w}x${i.h}`).join(",")}|${seconds}`);
  const t = look.tokens({ accent: accent ? `#${String(accent).replace("#", "").toUpperCase()}` : null, background: (brand && brand.background) || null, accent2: (brand && brand.accent2) || null }, seed);
  const tempo = Math.max(0.62, Math.min(1, (seconds - 0.6) / 4.6));
  const T = (x) => +(x * tempo).toFixed(3);
  const n = Math.min(3, images.length);
  const shots = images.slice(0, n);
  // Every card of a row the same height; the middle one a little larger.
  const ch = Math.round(H * (port ? 0.5 : 0.74));
  // In 9:16 the pictures stand 60 px over the middle, and a column goes on to
  // the foot margin.
  const { cards: laid, total, column } = layShots(shots.map((im) => im.w / im.h), { w: W * 0.9, h: ch, gap: port ? 40 : 64, tall: port ? H + 120 - 2 * SAFE.port.bottom : ch });
  const r = Math.round(Math.min(...laid.map((c) => Math.min(c.w, c.h))) * 0.07);
  const mid = (n - 1) / 2;
  // The first picture stands first for who reads from right to left too.
  if (rtlOf(fonts)) for (const c of laid) c.x = W * 0.9 - c.x - c.w;
  const way = rtlOf(fonts) ? -1 : 1;
  const cards = laid.map((c, i) => {
    const off = (i - mid) * way;
    return { i, w: Math.round(c.w), h: Math.round(c.h), x: Math.round(W * 0.05 + c.x), y: Math.round((H - ch) / 2 - (port ? 60 : 0) + c.y), off,
      rest: column ? { rotation: 0, rotationY: 0, z: 0 } : fam === "pop" ? { rotation: off * 4, rotationY: 0, z: off ? -40 : 40 } : fam === "gridline" ? { rotation: 0, rotationY: 0, z: off ? -30 : 30 } : { rotation: 0, rotationY: -off * 16, z: off ? -90 : 50 } };
  });
  const foot = Math.max(...cards.map((c) => c.y + c.h));
  const cues = [{ sfx: "whoosh-cinematic", at: T(0.05), volume: 0.3 }];
  cards.forEach((c, k) => cues.push({ sfx: fam === "pop" || fam === "aurora" ? "pop" : "click-soft", at: T(0.55 + k * 0.22), volume: 0.3 }));
  const css = `${fonts ? fonts.css : ""}${BASE_CSS(t, port, fonts || { head: "P", body: "P", label: "P", weight: {} })}
.shot{position:absolute;overflow:hidden;border-radius:${r}px;background:#fff;transform-style:flat;backface-visibility:hidden}
.shot img{position:absolute;inset:0;width:100%;height:100%;display:block}
${{
    launch: `.shot{box-shadow:0 0 0 1px rgba(255,255,255,.14),0 50px 110px rgba(0,0,0,.6)}`,
    aurora: `.shot{box-shadow:0 0 0 1.5px rgba(255,255,255,.35),0 40px 100px rgba(6,4,30,.5)}`,
    gridline: `.shot{border-radius:${Math.round(r * 0.4)}px;box-shadow:0 0 0 1px rgba(17,18,24,.14),0 24px 50px rgba(17,18,24,.12)}`,
    pop: `.shot{box-shadow:0 0 0 5px #15131A,12px 14px 0 #15131A}`,
  }[fam]}
.floor{position:absolute;border-radius:50%;background:rgba(0,0,0,${t.dark ? 0.5 : 0.18});filter:blur(30px)}`;
  const glow = fam === "launch" || fam === "aurora"
    ? `<div class="abs" data-drift="0,0,1.1" style="left:${Math.round(W / 2 - ch * 0.8)}px;top:${Math.round(H / 2 - ch * 0.8)}px;width:${Math.round(ch * 1.6)}px;height:${Math.round(ch * 1.6)}px;border-radius:50%;background:radial-gradient(circle,${rgba(t.accent, 0.28)} 0%,${rgba(t.accent, 0.08)} 38%,${rgba(t.accent, 0)} 66%)"></div>`
    : fam === "gridline"
      ? `<div class="abs" id="slab" style="left:${cards[Math.floor(mid)].x + 40}px;top:${cards[Math.floor(mid)].y + 40}px;width:${cards[Math.floor(mid)].w}px;height:${cards[Math.floor(mid)].h}px;background:${t.accent};opacity:0"></div>`
      : "";
  const floor = `<div class="floor" id="floor" style="left:${Math.round(W / 2 - total * 0.4)}px;top:${foot - 30}px;width:${Math.round(total * 0.8)}px;height:70px"></div>`;
  // The middle card is drawn last, so it stands in front.
  const order = [...cards].sort((a, b) => Math.abs(b.off) - Math.abs(a.off));
  const world = order.map((c) => `<div class="shot" id="s${c.i}" style="left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h}px"><img src="${esc(shots[c.i].file)}" alt=""></div>`).join("");
  const cfg = { seconds, T: tempo, cards: cards.map((c) => ({ id: `#s${c.i}`, rest: c.rest, off: c.off })), end: Math.round(1000 * Math.min(seconds, T(1.2 + 0.22 * n))) };
  const runtime = String.raw`(() => {
const C = window.__S;
const T = (s) => s * C.T;
let tl = null;
const build = () => {
  if (tl) return;
  tl = gsap.timeline({ paused: true });
  C.cards.forEach((c, k) => {
    tl.fromTo(c.id, { z: -900, rotationX: 24, rotationY: c.rest.rotationY * 2.2, rotation: c.rest.rotation * 2, y: 180, opacity: 0 },
      { z: c.rest.z, rotationX: 0, rotationY: c.rest.rotationY, rotation: c.rest.rotation, y: 0, opacity: 1, duration: T(1.3), ease: "expo.out" }, T(0.2 + k * 0.22));
    tl.to(c.id, { y: -10 - 4 * k, duration: 3.2 + 0.4 * k, ease: "sine.inOut", yoyo: true, repeat: 3 }, T(1.5 + k * 0.22));
  });
  tl.fromTo("#floor", { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: T(1.2), ease: "power2.out" }, T(0.3));
  if (document.getElementById("slab")) tl.fromTo("#slab", { opacity: 0, x: -30 }, { opacity: 1, x: 0, duration: T(0.8), ease: "expo.out" }, T(0.9));
  tl.fromTo("#world", { scale: 1 }, { scale: 1.05, duration: C.seconds, ease: "sine.inOut" }, 0);
  tl.to({}, { duration: C.seconds }, 0);
};
window.__seek = (ms) => { build(); tl.seek(ms / 1000, false); };
window.__end = () => C.end;
window.__holds = () => true;
window.__fast = () => [];
})();`;
  const html = `<!doctype html><html><head><meta charset="utf-8">
${timelineTag()}
<style>${css}${look.css ? look.css(t) : ""}</style></head><body class="lk-${lookName} fam-${fam}">
<div class="stage"><div class="ground">${look.ground ? look.ground(t, seed, port) : groundHtml(fam, t, seed, port)}${glow}${floor}</div><div class="world" id="world">${world}</div>
<div class="post"><div class="vignette"></div><div class="grain"></div></div></div>
<script>window.__S=${JSON.stringify(cfg)};</script><script>${runtime}</script></body></html>`;
  // The tallest a card is drawn, in the page's pixels: the front one at its
  // rest, with the stage's slow push.
  return { html, cues, W, H, drawnH: Math.max(...cards.map((c) => c.h)) * 1.024 * 1.05 };
}

// A still's browser window with the site's screen in it.
const WINDOW_BAR = 44;
function windowHtml({ fam, t, screen, x, y, w, h, tilt }) {
  const frame = {
    launch: `box-shadow:0 0 0 1px rgba(255,255,255,.14),0 60px 120px rgba(0,0,0,.6),0 0 140px ${rgba(t.accent, 0.25)}`,
    aurora: `box-shadow:0 0 0 1.5px rgba(255,255,255,.35),0 50px 110px rgba(6,4,30,.5)`,
    gridline: `box-shadow:0 0 0 1px rgba(17,18,24,.14),0 24px 50px rgba(17,18,24,.12)`,
    pop: `box-shadow:0 0 0 5px #15131A,14px 16px 0 #15131A`,
  }[fam];
  return `<div class="st-win" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;transform:${tilt};${frame};border-radius:${fam === "gridline" ? 6 : 18}px">` +
    `<div class="bar" style="height:${WINDOW_BAR}px"><i style="background:#FF5F57"></i><i style="background:#FEBC2E"></i><i style="background:#28C840"></i></div>` +
    `<img src="${esc(screen.file)}" alt="" style="top:${WINDOW_BAR}px;height:${h - WINDOW_BAR}px"></div>`;
}

// The screens of a picture with a safe part, whose corner is the page's 0, 0
// here. Below the words they are as large as reaches out at the picture's
// bottom: the store screenshots of one shape, as many as find room, or the
// site's screen in a window. At both sides of the words, outside of the safe
// part, stand two phone screens, which a narrow device cuts away.
function storeScreens({ spec, safe, page, fam, t, below, top, way }) {
  const shots = (spec.shots || []).filter((s, i, all) => Math.abs(Math.log((s.w * all[0].h) / (s.h * all[0].w))) < Math.log(1.1)).slice(0, 3);
  const phones = shots.length > 0 && shots[0].w / shots[0].h <= PHONE_WIDEST;
  const card = (s, { x, y, w, h, turn, z }) => `<div class="st-shot" style="left:${Math.round(x)}px;top:${Math.round(y)}px;width:${Math.round(w)}px;height:${Math.round(h)}px;transform:${turn};z-index:${z};border-radius:${Math.round(w * (phones ? 0.09 : 0.03))}px"><img src="${esc(s.file)}" alt=""></div>`;
  const turned = (off, angle, far) => (!off || fam === "gridline" ? "none" : fam === "pop" ? `rotate(${off * way * 4}deg)` : `perspective(${far}px) rotateY(${-off * angle}deg)`);
  if (!below) {
    if (shots.length < 2 || !phones) return "";
    // Clear of the double rule at the head of journal's page.
    const h = page[1] * 0.8;
    return shots.slice(0, 2).map((s, i) => {
      const w = (h * s.w) / s.h;
      return card(s, { x: safe.x * (i ? -0.47 : 0.47) - w / 2 + (i ? page[0] : 0) - safe.x, y: (page[1] - h) / 2 - safe.y, w, h, turn: turned(i ? 1 : -1, 14, 2600), z: 1 });
    }).join("");
  }
  const seen = page[1] - safe.y - top;
  if (!shots.length) {
    if (!spec.screen) return "";
    const ratio = Math.max(1.25, Math.min(1.9, spec.screen.w / spec.screen.h));
    const w = Math.round(Math.max(safe.w, (seen * 1.06 - WINDOW_BAR) * ratio));
    return windowHtml({ fam, t, screen: spec.screen, x: Math.round((safe.w - w) / 2), y: top, w, h: Math.round(w / ratio) + WINDOW_BAR, tilt: "none" });
  }
  // Fewer phones are larger.
  const h = seen * (phones ? [1.6, 1.4, 1.25][shots.length - 1] : 1.06);
  const w = (h * shots[0].w) / shots[0].h;
  const gap = 36;
  const n = Math.max(1, Math.min(shots.length, Math.floor((page[0] - 120 + gap) / (w + gap))));
  return shots.slice(0, n).map((s, i) => {
    const off = i - (n - 1) / 2;
    return card(s, { x: safe.w / 2 + off * (w + gap) - w / 2, y: top + Math.abs(off) * 28, w, h, turn: turned(off, 10, 2600), z: 10 - Math.round(Math.abs(off) * 2) });
  }).join("");
}

// ─── stills ────────────────────────────────────────────────────────────────
// A launch still at a store's or a site's own size, standing still: the
// look's ground and type with the brand's mark, its promise and its real
// screen (the hero), or the mark alone (the tile). Laid out 1920 px wide in
// the still's own shape. spec: { kind ("hero" or "tile"), look, W, H, brand
// (the film's colours), fonts, mark ({ file, w, h, icon, ground }, served
// next to the page, or null), name, title (the promise, with *marked*
// words), lead (words of a line of their own over it, or none), site, words
// (false leaves them and the site out), screen
// ({ file, w, h }, a capture of the site, or null), shots ([{ file, w, h }],
// store screenshots), safe ({ x, y, w, h }, the part of the still every
// device shows, or none) and screens ("beside" or "below" the words there) }.
// Returns { html, W, H }.
function stillHtml(spec) {
  const look = LOOKS[spec.look];
  const fam = look.family || spec.look;
  // A store that cuts a picture another way on each device names the part all
  // of them show (safe). The words are laid out for that part's shape and set
  // into it, the ground goes on over the whole picture, and the screens stand
  // beside the words, outside of it, or below them and out at the bottom.
  const { safe } = spec;
  const below = Boolean(safe) && spec.screens === "below";
  const page = [spec.W, spec.H];
  const [W, H] = safe ? [safe.w, safe.h] : page;
  // An even seed: pop stands on the brand's own field, never on cream.
  const seed = 2;
  const b = spec.brand || {};
  const t = look.tokens({ accent: b.accent || null, background: b.background || null, accent2: b.accent2 || null }, seed);
  const fonts = spec.fonts;
  const rtl = rtlOf(fonts);
  const said = wordsOf(rtl);
  // Pop's fan of store screenshots, whose outer ones lean outward: mirrored()
  // puts the first at the right in a film from right to left, and turns only
  // what is turned in depth.
  const way = rtl ? -1 : 1;
  const words = spec.words !== false;
  const m = Math.round(W * 0.0625);
  const mv = Math.max(44, Math.round(H * 0.11));
  const pic = spec.kind === "hero" && !safe ? (spec.screen ? "screen" : spec.shots && spec.shots.length ? "shots" : null) : null;
  const textW = Math.round(W * (safe ? 0.96 : pic ? (W / H > 2.2 ? 0.34 : 0.38) : 0.7));
  const screens = safe ? storeScreens({ spec, safe, page, fam, t, below, top: Math.round(H * 0.54), way }) : "";
  // The store shows the app's icon and name by a picture with its screens.
  const mark = below && words && spec.title ? null : spec.mark;
  const plated = Boolean(mark) && !mark.icon && (fam === "pop" || contrast(mark.ground || t.ground, t.ground) >= 1.4);
  // What a look casts right under its plate, a leaning one's lower corner with
  // it: in the small room of a safe part the words begin below that.
  const cast = safe && plated && !below && ["pop", "gridline"].includes(fam) ? 18 : 0;
  const tile = spec.kind === "tile";
  const shadow = t.dark ? "rgba(0,0,0,.55)" : "rgba(17,18,24,.18)";

  // The mark's size: the whole tile's middle, or the head of the words.
  let markHtml = "";
  if (mark) {
    const side = Math.round(tile ? Math.min(W, H) * 0.56 : Math.min(H * (safe ? 0.26 : 0.17), 190));
    // With no words beside it, the mark takes their room.
    const boxW = tile ? W * (plated ? 0.5 : 0.62) : (pic ? textW : W * 0.5) * (words ? 0.72 : 0.92);
    const boxH = tile ? H * (plated ? 0.36 : 0.46) : H * (safe ? 0.16 : pic ? (words ? 0.1 : 0.2) : 0.13) * (plated ? 0.8 : 1);
    const k = mark.icon ? side / Math.max(mark.w, mark.h) : Math.min(boxW / mark.w, boxH / mark.h);
    const mw = Math.round(mark.w * k);
    const mh = Math.round(mark.h * k);
    const img = `<div class="st-mark${mark.icon ? " icon" : ""}" style="width:${mw}px;height:${mh}px"><img src="${esc(mark.file)}" alt=""></div>`;
    markHtml = plated ? `<div class="lg-plate" style="background:${mark.ground};padding:${Math.max(16, Math.round(0.3 * mh))}px ${Math.max(28, Math.round(0.12 * mw + 20))}px">${img}</div>` : img;
  }
  const name = !mark && spec.name && !(below && words && spec.title) ? `<div class="head st-name" data-fit data-min="28" style="width:${tile ? Math.round(W * 0.8) : textW}px;${safe ? `height:${Math.round(H * 0.15)}px;` : ""}font-size:${Math.round(H * (tile ? 0.2 : safe ? 0.14 : 0.07))}px">${said.words(spec.name)}</div>` : "";
  const titleSize = Math.max(40, Math.round(H * (safe ? 0.2 : pic ? 0.08 : 0.1)));
  // Over the screens the words have less than half of the safe part. They
  // begin a little under its edge, as the accents of capitals and the marks of
  // Thai or Vietnamese stand above a line's own box. With no screen under them
  // they stand in the part's middle.
  const over = below && screens !== "";
  const wordsH = Math.round(H * 0.43);
  const titleH = safe ? Math.round(below ? wordsH : H * 0.66 - cast) : Math.round(titleSize * (spec.lead ? 4.2 : 3.15));
  const title = words && spec.title && !tile
    ? `<div class="head st-title fit" data-fit data-min="28" style="width:${textW}px;height:${titleH}px;font-size:${titleSize}px">${safe ? [spec.lead, spec.title].filter(Boolean).map((text) => `<span class="st-line">${said.marked(text)}</span>`).join("") : `${spec.lead ? `${said.marked(spec.lead)}<br>` : ""}${said.marked(spec.title)}`}</div>` : "";
  const siteSize = Math.max(22, Math.min(36, Math.round(H * 0.032)));
  const site = words && spec.site && !tile ? `<div class="lg-site st-site"><span data-fit data-min="20"${rtl ? ' dir="ltr"' : ""}>${esc(spec.site)}</span></div>` : "";
  const block = `<div class="st-words${pic ? "" : " middle"}" style="${pic ? `left:${m}px;width:${textW}px` : `left:${Math.round((W - textW) / 2)}px;width:${textW}px`}">${markHtml}${name}${title}${site}</div>`;

  // The product: the site's screen in a window, or the store screenshots.
  let product = "";
  let behind = "";
  if (pic === "screen") {
    const x0 = m + textW + Math.round(W * 0.05);
    const x1 = W - Math.round(m * 0.6);
    const aw = x1 - x0;
    const ah = H - 2 * mv;
    const bar = WINDOW_BAR;
    const ratio = Math.max(1.25, Math.min(1.9, spec.screen.w / spec.screen.h));
    const ww = Math.round(Math.min(aw, (ah - bar) * ratio));
    const wh = Math.round(ww / ratio) + bar;
    const wx = Math.round(x0 + (aw - ww) / 2);
    const wy = Math.round((H - wh) / 2);
    const tilt = fam === "launch" ? "perspective(2400px) rotateY(-12deg) rotateX(5deg)" : fam === "aurora" ? "perspective(2400px) rotateY(-9deg) rotateX(4deg)" : fam === "pop" ? "rotate(2deg)" : "none";
    if (fam === "launch" || fam === "aurora") behind = `<div class="abs" style="left:${Math.round(wx + ww / 2 - ww * 0.75)}px;top:${Math.round(wy + wh / 2 - ww * 0.75)}px;width:${Math.round(ww * 1.5)}px;height:${Math.round(ww * 1.5)}px;border-radius:50%;background:radial-gradient(circle,${rgba(t.accent, 0.3)} 0%,${rgba(t.accent, 0.08)} 36%,${rgba(t.accent, 0)} 66%)"></div>`;
    else if (spec.look === "gridline") behind = `<div class="abs" style="left:${wx + 36}px;top:${wy + 36}px;width:${ww}px;height:${wh}px;background:${t.accent}"></div>`;
    product = windowHtml({ fam, t, screen: spec.screen, x: wx, y: wy, w: ww, h: wh, tilt });
  } else if (pic === "shots") {
    const x0 = m + textW + Math.round(W * 0.04);
    const x1 = W - Math.round(m * 0.5);
    const shots = spec.shots.slice(0, 3);
    const ch = H - 2 * mv;
    const { cards: laid, column } = layShots(shots.map((s) => s.w / s.h), { w: x1 - x0, h: ch, gap: 40 });
    const mid = (shots.length - 1) / 2;
    const cards = shots.map((s, i) => {
      const c = laid[i];
      const off = i - mid;
      const turn = column ? "none" : fam === "pop" ? `rotate(${off * way * 4}deg)` : fam === "gridline" ? "none" : `perspective(2200px) rotateY(${-off * 14}deg)`;
      return `<div class="st-shot" style="left:${Math.round(x0 + c.x)}px;top:${Math.round(mv + c.y)}px;width:${Math.round(c.w)}px;height:${Math.round(c.h)}px;transform:${turn};z-index:${10 - Math.abs(Math.round(off * 2))};border-radius:${Math.round(Math.min(c.w, c.h) * 0.07)}px"><img src="${esc(s.file)}" alt=""></div>`;
    });
    product = cards.join("");
  }
  if (safe) product = screens;
  const shotStyle = {
    launch: ".st-shot{box-shadow:0 0 0 1px rgba(255,255,255,.14),0 50px 110px rgba(0,0,0,.6)}",
    aurora: ".st-shot{box-shadow:0 0 0 1.5px rgba(255,255,255,.35),0 40px 100px rgba(6,4,30,.5)}",
    gridline: ".st-shot{box-shadow:0 0 0 1px rgba(17,18,24,.14),0 24px 50px rgba(17,18,24,.12)}",
    pop: ".st-shot{box-shadow:0 0 0 5px #15131A,12px 14px 0 #15131A}",
  }[fam];
  // The looks that turn a window or a card keep the stage's depth, but what
  // stands here is laid one over the other in its order: in one 3D world with
  // it the glow behind a window cut into it, and the first store screenshot's
  // edge stood out before the middle one.
  const flat = fam === "launch" || fam === "aurora" ? ".world{transform-style:flat;perspective:2100px;perspective-origin:50% 44%}\n" : "";
  const set = safe ? `.world{inset:auto;left:${safe.x}px;top:${safe.y}px;width:${W}px;height:${H}px}\n` : "";
  // The words are drawn over the shadow of the mark, which is deeper than the
  // small room between the two.
  const front = safe ? `.st-title,.st-name{position:relative}${cast ? `.lg-plate{margin-bottom:${cast}px}` : ""}\n` : "";
  const css = `${closeStyles(fam, spec.look, t, { barW: 0, siteSize })}
${flat}${set}.st-words{position:absolute;top:0;height:100%;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:${Math.round(H * 0.045)}px}
.st-words.middle{align-items:center;text-align:center${over ? `;top:${Math.round(H * 0.05)}px;height:${wordsH}px` : ""}}
.st-words>*{flex:none}
.st-mark{position:relative}
.st-mark img{position:absolute;inset:0;width:100%;height:100%;display:block}
.st-mark.icon{border-radius:22.4%;overflow:hidden;box-shadow:0 0 0 1px rgba(255,255,255,.12),0 30px 70px ${shadow}}
.lg-plate{display:inline-block}
.st-title{line-height:1.02}
.st-line{display:block;text-wrap:balance}
.st-name{line-height:1}
.lg-site{display:inline-flex;align-items:center;font-size:${siteSize}px;line-height:1.2;white-space:nowrap;padding-top:${Math.round(siteSize * 0.35)}px;padding-bottom:${Math.round(siteSize * 0.35)}px}
.st-site{max-width:100%}.st-site span{min-width:0;overflow-wrap:anywhere}
${front}.st-win{position:absolute;overflow:hidden;background:#fff;transform-origin:50% 50%}
.st-win .bar{position:absolute;left:0;right:0;top:0;background:${t.dark ? "#171A26" : "#F3F3F6"};border-bottom:1px solid ${t.dark ? "rgba(255,255,255,.08)" : "#E2E3EA"};display:flex;align-items:center;gap:10px;padding-left:20px}
.st-win .bar i{width:13px;height:13px;border-radius:50%;display:block}
.st-win img{position:absolute;left:0;width:100%;object-fit:cover;object-position:50% 0;display:block}
.st-shot{position:absolute;overflow:hidden;background:#fff}
.st-shot img{position:absolute;inset:0;width:100%;height:100%;display:block}
${shotStyle}
.tile{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}`;
  const body = tile ? `<div class="tile">${markHtml || name}</div>` : `${behind}${product}${block}`;
  // The words stand at the right and the pictures at the left in a film from
  // right to left. A window keeps its dots where they are, as its picture.
  const joined = joins([spec.name, spec.lead, spec.title].map((text) => text || ""), rtl);
  const [ownCss, ownBody] = rtl ? [`${mirrored(joined ? loosened(css) : css)}.st-win .bar{direction:ltr;padding:0 20px}`, mirroredHtml(body)] : [css, body];
  const lang = pageLang(spec.lang, [spec.name, spec.lead, spec.title, spec.site].join(" "), fonts.stand);
  // Japanese lines end between phrases where their box holds them so.
  const phrases = isJapanese(lang) ? `
    el.classList.add("phrase");
    if (over()) el.classList.remove("phrase");` : "";
  // A device cuts away what goes out of the safe part, a long word's end too.
  const breaks = safe ? `
    if (over()) el.style.overflowWrap = "anywhere";` : "";
  // In the small room of a safe part the signs over a title's capitals would
  // meet the mark or the name above it, or what the look casts under a plate.
  const clear = safe && title && (markHtml || name) ? `
  const title = document.querySelector(".st-title");
  if (title.previousElementSibling) standUnder(title, title.previousElementSibling, ${(cast ? 14 : 0) + 6});` : "";
  // Type that does not fit its box is made smaller, once, then the box hugs
  // it. Descenders reach past a tight line box; that is not overflow, but for
  // letters that join, whose dots reach under it, where what stands below or the
  // end of the part every device shows is that near.
  const fit = String.raw`window.__fit = () => {
  for (const el of document.querySelectorAll("[data-fit]")) {
    if (el.dataset.done) continue;
    const min = parseFloat(el.dataset.min) || 20;
    let size = parseFloat(getComputedStyle(el).fontSize);
    const over = () => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + size * ${safe && joined ? 0 : 0.2};
    openLines([el]);
    for (let i = 0; i < 80 && size > min && over(); i++) {
      size *= 0.96;
      el.style.fontSize = size + "px";
    }${phrases}
    openLines([el]);
    // An address longer than its room even so goes on in a second line.
    if (over()) el.style.whiteSpace = "normal";${breaks}
    el.style.height = "auto";
    el.dataset.done = "1";
  }${clear}
};
document.fonts.ready.then(() => window.__fit());`;
  const html = `<!doctype html><html lang="${esc(lang)}"${rtl ? ' dir="rtl"' : ""}><head><meta charset="utf-8">
<style>${fonts.css}${BASE_CSS(t, false, fonts, page)}
${ownCss}${look.css ? look.css(t) : ""}${extraCss(rtl, joined, lang)}</style></head>
<body class="lk-${spec.look} fam-${fam} t-still${joined ? " joined" : ""}${safe ? " apart" : ""}">
<div class="stage"><div class="ground">${look.ground ? look.ground(t, seed, false, page, { covered: Boolean(safe && !below && screens) }) : groundHtml(fam, t, seed, false, page)}</div><div class="world">${ownBody}</div>
<div class="post"><div class="vignette"></div><div class="grain"></div></div></div>
${fitTag()}<script>${fit}</script></body></html>`;
  return { html, W: page[0], H: page[1] };
}

const supports = (style, type) => Boolean(LOOKS[style]) && Boolean(require("./types")[type]);

module.exports = { LOOKS, FRAME, sceneHtml, screenHtml, logoHtml, deviceHtml, galleryHtml, stillHtml, supports, helpers: { rgb, mix, rgba, readable, contrast, turn, luminance, saturation, esc, hash } };
