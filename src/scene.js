"use strict";
// ─── scenes ────────────────────────────────────────────────────────────────
// A scene is a small JSON object: a type, its words and its items. This
// module checks one and gets its typefaces; motion.js draws it. Every letter
// on the screen comes from the JSON, exactly as written: no model draws text.
//
// Words between asterisks (*like this*) are the marked words: the look's
// accent colour.

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { LOOKS } = require("./motion");
const { loadFont } = require("./fonts");
const { asOne } = require("./letters");
// A name film.json gives, on one line and cut when long (confine.js).
const { said } = require("./confine");

// ─── icons ─────────────────────────────────────────────────────────────────
// Phosphor Icons (MIT): name → { fill, bold } SVG bodies on a 256 grid.
let ICONS = null;
function icons() {
  if (!ICONS) {
    try {
      ICONS = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, "..", "assets", "phosphor.json.gz"))).toString("utf8")).icons;
    } catch {
      ICONS = {};
    }
  }
  return ICONS;
}
function iconSearch(word) {
  const w = String(word || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  const names = Object.keys(icons());
  const hits = names.filter((n) => n.includes(w));
  return (hits.length ? hits : names.filter((n) => w && n.split("-").some((p) => w.includes(p) && p.length > 3))).slice(0, 40);
}
function iconSvg(name, weight = "fill", cls = "ic") {
  const set = icons()[name];
  if (!set) return "";
  return `<svg${cls ? ` class="${cls}"` : ""} viewBox="0 0 256 256" aria-hidden="true">${set[weight] || set.fill || set.bold}</svg>`;
}

// ─── types ─────────────────────────────────────────────────────────────────
// Each type: what it shows, the top-level fields it draws beside its items,
// those of them it needs, and its items. Item fields: [max length, required] for
// text; "pct" 0-100; "bool"; "icon"; "list:n:max" a list of up to n texts.
// `skips` names, by the look's family, the fields that family has no place for.
// test/scene.test.js holds what is drawn here to what types.js puts in a page.
const TYPES = {
  opener: { about: "the film's title card: title is the product or its promise, text a second line set in the accent colour, icon optional", draws: ["kicker", "title", "text", "icon"], skips: { launch: ["icon"], gridline: ["icon"], pop: ["kicker"] }, need: { title: 60 } },
  point: { about: "a numbered point: value is its number (1-99), title its label (1-3 words), icon its symbol", draws: ["value", "title", "icon"], need: { value: 2, title: 32, icon: true } },
  headline: { about: "a statement, *marked* words in the accent", draws: ["kicker", "title"], need: { title: 90 } },
  bigword: { about: "one huge word or short phrase filling the frame", draws: ["kicker", "title"], need: { title: 24 } },
  wordstack: { about: "2-5 short lines stacked in different weights, the last one marked", draws: ["kicker"], items: [2, 5], item: [28, true] },
  typewriter: { about: "a sentence typed out with a caret", draws: ["kicker", "text"], need: { text: 140 } },
  strike: { about: "phrases struck out, then the title as the answer", draws: ["title"], items: [1, 3], item: [32, true] },
  quote: { about: "a quote; source is who said it", draws: ["text", "source"], need: { text: 200 } },
  term: { about: "a glossary card; stamp is the card's label", draws: ["stamp"], items: [1, 1], item: { term: [24, true], full: [60], text: [160, true] } },
  spotlight: { about: "one big icon with a title and text", draws: ["icon", "title", "text"], need: { icon: true } },
  number: { about: "one big number that counts up, text under it", draws: ["kicker", "value", "text"], skips: { pop: ["kicker"] }, need: { value: 16 } },
  numbers: { about: "2-4 number tiles", draws: ["title"], items: [2, 4], item: { value: [16, true], label: [40, true], icon: "icon" } },
  change: { about: "a number before and after", draws: ["title"], items: [2, 2], item: { value: [16, true], label: [40, true] } },
  bars: { about: "horizontal bars", draws: ["title"], items: [2, 5], item: { label: [40, true], value: [12, true], bar: "pct", highlight: "bool" } },
  columns: { about: "vertical columns", draws: ["title"], items: [2, 5], item: { label: [24, true], value: [12, true], bar: "pct", highlight: "bool" } },
  ranking: { about: "a ranked list with bars", draws: ["title"], items: [3, 6], item: { label: [30, true], value: [12, true], bar: "pct" } },
  split: { about: "one bar split into shares that add up to 100", draws: ["title"], items: [2, 4], item: { label: [24, true], value: [10, true], share: "pct" } },
  donut: { about: "a ring; percent fills it, value is shown in it", draws: ["title", "value", "percent", "text"], need: { value: 16, percent: true } },
  gauge: { about: "a half-circle gauge; percent sets the needle", draws: ["title", "value", "percent", "text"], need: { value: 10, percent: true } },
  progress: { about: "n of m blocks lit; value \"n/m\" (m up to 100)", draws: ["title", "value"], need: { value: 9 } },
  rating: { about: "a score with stars; score 0-5, value as shown (\"4.8\")", draws: ["title", "value", "score", "text"], need: { value: 8, score: true } },
  line: { about: "a trend line; points 3-12 numbers, items label its two ends", draws: ["title", "points"], items: [0, 2], item: { label: [24, true] }, need: { points: true } },
  steps: { about: "numbered chips in a row; active fills one", draws: ["title", "active"], items: [2, 6], item: [32, true] },
  tiles: { about: "numbered tiles that light up one by one", draws: ["title"], items: [2, 6], item: [32, true] },
  checklist: { about: "a list that ticks one by one, with a counter", draws: ["title"], items: [2, 6], item: [60, true] },
  features: { about: "2-6 features, each with an icon", draws: ["kicker", "title"], items: [2, 6], item: { icon: "icon", title: [34, true], text: [80] } },
  timeline: { about: "dates on a line", draws: ["title"], items: [2, 5], item: { date: [20, true], label: [40, true] } },
  flow: { about: "boxes joined by arrows", draws: ["title"], items: [2, 5], item: [32, true] },
  cycle: { about: "3-6 steps around a circle", draws: ["title"], items: [3, 6], item: [22, true] },
  funnel: { about: "3-5 stages narrowing down", draws: ["title"], items: [3, 5], item: { label: [28, true], value: [12, true] } },
  compare: { about: "the old way, crossed out, then the new one, ticked", draws: ["title"], items: [2, 2], item: { label: [24, true], text: [40, true] } },
  proscons: { about: "pros and cons in two columns (pros, cons: 2-4 texts each)", draws: ["title", "pros", "cons"], need: { pros: true, cons: true } },
  pricing: { about: "2-3 plan cards", draws: ["title"], items: [2, 3], item: { name: [20, true], price: [12, true], period: [16], features: "list:5:40", highlight: "bool" } },
  chat: { about: "message bubbles; from \"me\" or a name", draws: ["title"], items: [2, 5], item: { from: [16, true], text: [120, true] } },
  notify: { about: "notification cards stacking up", draws: ["title"], items: [2, 4], item: { title: [36, true], text: [80], time: [12], icon: "icon" } },
  search: { about: "a query typed into a search box, then results", draws: ["value"], items: [2, 4], item: { title: [60, true], text: [90] }, need: { value: 60 } },
  code: { about: "a code card; code keeps its lines (up to 14)", draws: ["title", "code"], need: { code: true } },
};

// The top-level fields a type draws in a look.
function drawnFields(type, style) {
  const { draws, skips = {} } = TYPES[type];
  const skipped = skips[LOOKS[style].family || style] || [];
  return draws.filter((field) => !skipped.includes(field));
}

// What a scene says of itself, or its clip, and is no field to draw.
const NOT_DRAWN = new Set(["type", "look", "lang", "kind", "seconds", "bars", "scene"]);
const holds = (value) => !(value === undefined || value === null || value === false || (typeof value === "string" ? !value.trim() : Array.isArray(value) && !value.length));
const listed = (names) => names.slice(0, -1).join(", ") + (names.length > 1 ? " and " : "") + names.at(-1);
// How many fields are named, as film.json can hold any number.
const FIELDS_NAMED = 6;

// The words on the fields of a scene that its type has no place for, which are
// otherwise lost without a word, or "" where there is none: what the scene is, the
// fields, and those its type draws.
function undrawnWords(spec, type, style) {
  const { items, item, skips = {} } = TYPES[type];
  const drawn = drawnFields(type, style);
  const lost = Object.keys(spec).filter((field) => holds(spec[field]) && field !== "items" && !NOT_DRAWN.has(field) && !drawn.includes(field));
  const ofItems = items && !Array.isArray(item) && Array.isArray(spec.items) ? spec.items.flatMap((one) => Object.keys(one).filter((field) => holds(one[field]) && !Object.hasOwn(item, field))) : [];
  const named = [...lost.map((field) => `"${said(field)}"`), ...[...new Set(ofItems)].map((field) => `"${said(field)}" in its items`)];
  if (!named.length) return "";
  const more = named.length - FIELDS_NAMED;
  const places = [...drawn, ...(items ? [Array.isArray(item) ? "items" : `items (${Object.keys(item).join(", ")})`] : [])];
  const inLook = lost.some((field) => Object.values(skips).flat().includes(field)) ? ` in the ${style} look` : "";
  return `${/^[aeiou]/.test(type) ? "an" : "a"} ${type} scene${inLook}, has no place for ${listed(more > 0 ? [...named.slice(0, FIELDS_NAMED), `${more} more`] : named)}; it draws ${listed(places)}.`;
}

// Checks a scene's JSON: { scene, problems, undrawn }, the last the words on the
// fields it has that its type does not draw (undrawnWords).
function parseScene(spec, { look = "launch", portrait = false, brand = {}, lang = "" } = {}) {
  const problems = [];
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return { problems: ["a scene must be one JSON object"] };
  const type = String(spec.type || "");
  if (!Object.hasOwn(TYPES, type)) return { problems: [`"type" must be one of ${Object.keys(TYPES).join(", ")}`] };
  const def = TYPES[type];
  const words = (value, where, max, required) => {
    if (value === undefined || value === null || value === "") {
      if (required) problems.push(`${where} is missing`);
      return "";
    }
    if (typeof value !== "string" && typeof value !== "number") {
      problems.push(`${where} must be text`);
      return "";
    }
    const s = asOne(String(value).replace(/\s+/g, " ").trim());
    if ([...s.replace(/\*/g, "")].length > max) problems.push(`${where} is longer than ${max} characters`);
    return s;
  };
  const number = (value, where, min, max) => {
    const n = Number(value);
    if (!(n >= min && n <= max)) {
      problems.push(`${where} must be a number from ${min} to ${max}`);
      return min;
    }
    return n;
  };
  const icon = (value, where, required) => {
    if (!value) {
      if (required) problems.push(`${where} is missing`);
      return "";
    }
    const name = String(value).toLowerCase().trim();
    if (!Object.hasOwn(icons(), name)) {
      const near = iconSearch(name.split("-")[0]).slice(0, 8);
      problems.push(`${where} "${said(name)}" is not an icon${near.length ? ` (near: ${near.join(", ")})` : ""}; search with icons, its parameters {"command": "icons", "word": "<word>"}`);
      return "";
    }
    return name;
  };
  const style = String(spec.look || look);
  const knownLook = Object.hasOwn(LOOKS, style);
  if (!knownLook) problems.push(`"look" must be one of ${Object.keys(LOOKS).join(", ")}`);
  const need = def.need || {};
  const scene = {
    type,
    style: knownLook ? style : "launch",
    portrait: Boolean(portrait),
    lang: /^[a-z]{2}$/i.test(String(spec.lang || "")) ? String(spec.lang).toLowerCase() : "",
    brand: { background: brand.background || null, accent: brand.accent || null, accent2: brand.accent2 || null },
    font: brand.headingFont || "",
    bodyFont: brand.bodyFont || "",
    kicker: words(spec.kicker, '"kicker"', 40),
    title: words(spec.title, '"title"', need.title || 70, Boolean(need.title)),
    text: words(spec.text, '"text"', need.text || 160, Boolean(need.text)),
    value: words(spec.value, '"value"', need.value || 16, Boolean(need.value)),
    stamp: words(spec.stamp, '"stamp"', 24),
    source: words(spec.source, '"source"', 80),
    icon: icon(spec.icon, '"icon"', Boolean(need.icon)),
    active: Number.isInteger(spec.active) ? spec.active : 0,
    items: [],
  };
  if (type === "point" && scene.value && !/^\d{1,2}$/.test(scene.value)) problems.push('"value" is the point\'s number, 1-99');
  if (need.percent) scene.percent = number(spec.percent, '"percent"', 0, 100);
  if (need.score) scene.score = number(spec.score, '"score"', 0, 5);
  if (type === "progress") {
    const m = /^(\d{1,3})\s*\/\s*(\d{1,3})$/.exec(scene.value);
    if (!m || Number(m[1]) > Number(m[2]) || Number(m[2]) < 1 || Number(m[2]) > 100) problems.push('"value" must be "n/m" with n <= m <= 100, e.g. "8/12"');
    else [scene.done, scene.total] = [Number(m[1]), Number(m[2])];
  }
  if (need.points) {
    const points = Array.isArray(spec.points) ? spec.points.map(Number) : [];
    if (points.length < 3 || points.length > 12 || points.some((p) => !Number.isFinite(p))) problems.push('"points" must be 3-12 numbers');
    scene.points = points;
  }
  if (need.pros) {
    for (const side of ["pros", "cons"]) {
      const list = Array.isArray(spec[side]) ? spec[side] : [];
      if (list.length < 2 || list.length > 4) problems.push(`"${side}" must hold 2-4 texts`);
      scene[side] = list.slice(0, 4).map((t, i) => words(t, `${side}[${i}]`, 50, true));
    }
  }
  if (need.code) {
    const code = typeof spec.code === "string" ? asOne(spec.code.replace(/\t/g, "  ").replace(/\s+$/g, "")) : "";
    const lines = code.split("\n");
    if (!code) problems.push('"code" is missing');
    else if (lines.length > 14 || lines.some((l) => [...l].length > 70)) problems.push('"code" takes up to 14 lines of up to 70 characters');
    scene.code = lines.slice(0, 14);
  }
  const items = Array.isArray(spec.items) ? spec.items : [];
  if (def.items && (items.length < def.items[0] || items.length > def.items[1])) {
    problems.push(`a ${type} scene takes ${def.items[0] === def.items[1] ? def.items[0] : `${def.items[0]}-${def.items[1]}`} "items"`);
  }
  if (!def.items && items.length) problems.push(`a ${type} scene takes no "items"`);
  items.slice(0, def.items ? def.items[1] : 0).forEach((item, i) => {
    const at = `items[${i}]`;
    if (Array.isArray(def.item)) {
      scene.items.push(words(item, at, def.item[0], true));
      return;
    }
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      problems.push(`${at} must be an object with ${Object.keys(def.item).join(", ")}`);
      return;
    }
    const out = {};
    for (const [key, kind] of Object.entries(def.item)) {
      const where = `${at}.${key}`;
      if (Array.isArray(kind)) out[key] = words(item[key], where, kind[0], kind[1]);
      else if (kind === "pct") out[key] = item[key] === undefined ? null : number(item[key], where, 0, 100);
      else if (kind === "bool") out[key] = item[key] === true;
      else if (kind === "icon") out[key] = icon(item[key], where, false);
      else if (kind.startsWith("list:")) {
        const [, n, max] = kind.split(":").map(Number);
        const list = Array.isArray(item[key]) ? item[key] : [];
        if (list.length > n) problems.push(`${where} takes up to ${n} texts`);
        out[key] = list.slice(0, n).map((t, k) => words(t, `${where}[${k}]`, max, true));
      }
    }
    scene.items.push(out);
  });
  // Capitals follow the language: in Turkish "i" is "İ". A scene that names
  // none is in the film's, `lang`, whose tag can say more ("tr-TR"), and in a
  // film of none its letters tell.
  if (!scene.lang) scene.lang = (/^[a-z]{2}(?=$|[-_])/i.exec(lang) || [""])[0].toLowerCase();
  if (!scene.lang) scene.lang = /[\u011f\u015f\u0131\u0130]/.test(JSON.stringify(spec)) ? "tr" : "en";
  return { scene, problems, undrawn: problems.length ? "" : undrawnWords(spec, type, scene.style) };
}

// ─── typefaces ─────────────────────────────────────────────────────────────
// The brand's own families when Google Fonts has them, else the look's.
// Faces are embedded in the page as data URLs; a family that cannot be had
// falls back to the system's sans.
async function resolveFonts({ style, font = "", bodyFont = "", type = "" }, { offline = false } = {}) {
  const look = LOOKS[style] || LOOKS.launch;
  const choices = {
    head: [...(font ? [[font, look.head[1]]] : []), look.head],
    body: [...(bodyFont || font ? [[bodyFont || font, look.body[1]]] : []), look.body],
    label: [look.label],
  };
  if (type === "code") choices.label = [["JetBrains Mono", 400], ...choices.label];
  const loaded = new Map();
  let css = "";
  const missing = [];
  const get = async (family, weights) => {
    const key = family;
    if (loaded.has(key)) return loaded.get(key);
    const face = offline ? "" : await loadFont(family, weights).catch(() => "");
    loaded.set(key, Boolean(face));
    if (face) css += face;
    else missing.push(family);
    return Boolean(face);
  };
  // All weights a family is wanted at, asked for at once.
  const want = new Map();
  for (const list of Object.values(choices)) for (const [family, weight] of list) want.set(family, [...new Set([...(want.get(family) || []), weight, 400])].sort((a, b) => a - b));
  const fonts = { weight: {}, missing };
  for (const [role, list] of Object.entries(choices)) {
    let picked = null;
    for (const [family, weight] of list) {
      if (await get(family, want.get(family))) {
        picked = [family, weight];
        break;
      }
    }
    fonts[role] = picked ? picked[0] : "P";
    fonts.weight[role] = picked ? picked[1] : list[list.length - 1][1];
  }
  fonts.css = css;
  return fonts;
}

function catalog() {
  return Object.entries(TYPES).map(([type, def]) => ({
    type,
    about: def.about,
    fields: Object.keys(def.need || {}),
    items: def.items ? { count: def.items, fields: Array.isArray(def.item) ? "text" : Object.keys(def.item) } : null,
  }));
}

module.exports = { TYPES, drawnFields, parseScene, resolveFonts, catalog, icons, iconSearch, iconSvg };
