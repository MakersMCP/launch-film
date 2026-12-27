"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { tmp } = require("./tmp");
const { TYPES: KNOWN, drawnFields, parseScene, iconSvg, iconSearch, catalog } = require("../src/scene");
const { loadFilm, buildClip } = require("../src/film");
const motion = require("../src/motion");
const TYPES = require("../src/types");

test("a scene with its fields passes and keeps its words", () => {
  const { scene, problems } = parseScene({ type: "headline", title: "Ship *faster* with Acme" }, { look: "launch" });
  assert.deepEqual(problems, []);
  assert.equal(scene.type, "headline");
  assert.equal(scene.title, "Ship *faster* with Acme");
  assert.equal(scene.style, "launch");
});

// Without it a kicker of "iyi" in a Turkish film was drawn as "IYI": the word
// has none of the letters the language was guessed by.
test("a scene that names no language is in the film's, and in a film of none its letters tell", () => {
  const langOf = (scene, lang) => parseScene({ type: "headline", title: "Kitap", kicker: "iyi", ...scene }, { lang }).scene.lang;
  assert.equal(langOf({}, "tr"), "tr");
  assert.equal(langOf({}, "tr-TR"), "tr");
  assert.equal(langOf({ lang: "en" }, "tr"), "en");
  assert.equal(langOf({ title: "Eşya" }, "de"), "de");
  for (const none of [undefined, "", null, 7, "turkish"]) assert.deepEqual([langOf({}, none), langOf({ title: "Eşya" }, none)], ["en", "tr"], String(none));
});

test("missing and too long fields are named", () => {
  assert.match(parseScene({ type: "headline" }).problems.join(), /"title" is missing/);
  assert.match(parseScene({ type: "opener", title: "x".repeat(61) }).problems.join(), /longer than 60/);
  assert.match(parseScene({ type: "nope" }).problems.join(), /"type" must be one of/);
  assert.match(parseScene({ type: "features", items: [{ title: "One" }] }).problems.join(), /takes 2-6 "items"/);
});

// The search it suggests is icons' parameters, which the reader writes to a
// file, as every run of launch-film goes from an assistant, where it was a
// command line a shell would read the word in.
test("an unknown icon is refused with names near it, and the search it suggests is icons' parameters, no command line", () => {
  const { problems } = parseScene({ type: "spotlight", icon: "lightningg", title: "Fast" });
  assert.match(problems.join(), /is not an icon \(near: .*lightning/);
  assert.ok(problems.join().endsWith('; search with icons, its parameters {"command": "icons", "word": "<word>"}'), problems.join());
  assert.doesNotMatch(problems.join(), /launch-film icons/);
});

test("the icons are Phosphor's fill and bold drawings", () => {
  assert.match(iconSvg("rocket-launch"), /^<svg class="ic" viewBox="0 0 256 256"/);
  assert.notEqual(iconSvg("globe-simple", "bold"), iconSvg("globe-simple", "fill"));
  assert.equal(iconSvg("no-such-icon"), "");
  assert.ok(iconSearch("chart").includes("chart-line-up"));
});

test("every type in the catalogue has a drawing", () => {
  for (const t of catalog()) assert.equal(typeof TYPES[t.type], "function", t.type);
});

test("every look draws every type without throwing", () => {
  const samples = {
    opener: { title: "Acme Notes", text: "Notes that think with you" },
    headline: { title: "Write once, find it *anywhere*" },
    features: { items: [{ icon: "lightning", title: "Fast", text: "Quick" }, { icon: "lock-key", title: "Private", text: "Yours" }] },
    number: { value: "12,000+", text: "teams" },
    numbers: { items: [{ value: "99.9%", label: "uptime" }, { value: "4.8", label: "rating" }] },
    steps: { items: ["Sign up", "Write", "Share"] },
    quote: { text: "It changed how we plan.", source: "A customer" },
    bigword: { title: "Acme" },
  };
  for (const look of Object.keys(motion.LOOKS)) {
    for (const [type, fields] of Object.entries(samples)) {
      const { scene, problems } = parseScene({ type, ...fields }, { look });
      assert.deepEqual(problems, [], `${look} ${type}`);
      const page = motion.sceneHtml(scene, { fonts: { css: "", head: "P", body: "P", label: "P", weight: {} }, seconds: 4, icon: iconSvg });
      assert.ok(page && page.html.includes("window.__V2="), `${look} ${type}`);
      assert.ok(page.html.includes("window.gsap = gsapLike"), "the timeline is inlined");
      assert.ok(!/<script src=/.test(page.html), "the page loads no script from the network");
      for (const cue of page.cues) assert.ok(cue.at >= 0 && cue.volume > 0, `${look} ${type} cue`);
    }
  }
});

// ─── the fields a type draws ───────────────────────────────────────────────
// Two values for each field a scene can have. The words of the first are looked
// for in the page, and of a field with no words, a page of the second has to
// come out another one. The page's shapes are thrown by a scene's title, text,
// value and items, so these are told by their words alone.
const TWO_VALUES = {
  kicker: ["Kickword", "Other"], title: ["Titleword"], text: ["Textword"], value: ["Valword"], stamp: ["Stampword", "Other"], source: ["Sourceword", "Other"],
  icon: ["lightning", "lock-key"], active: [1, 2], percent: [20, 70], score: [2, 4.5], points: [[1, 2, 3], [3, 1, 2]],
  pros: [["Prosword", "Second"], ["Other", "Second"]], cons: [["Consword", "Second"], ["Other", "Second"]], code: ["Codeword", "Other"],
};
const VALUES = { point: "47", progress: "47/83" };
const ITEM_VALUES = { pct: [20, 70], bool: [true, false], icon: ["lightning", "lock-key"] };
const NO_FACES = { css: "", head: "P", body: "P", label: "P", weight: {} };
// The page of a scene, its shapes thrown alike whatever its items hold.
function pageOf(spec, look, portrait) {
  const { scene, problems } = parseScene(spec, { look, portrait });
  assert.deepEqual(problems, [], `${look} ${spec.type}`);
  for (const item of scene.items) if (typeof item === "object") Object.defineProperty(item, "toJSON", { value: () => 0 });
  return motion.sceneHtml(scene, { fonts: NO_FACES, seconds: 4, icon: iconSvg }).html;
}
const onEveryStage = (work) => {
  for (const type of Object.keys(KNOWN)) for (const look of Object.keys(motion.LOOKS)) for (const portrait of [false, true]) work(type, look, portrait, `${type}, ${look}${portrait ? ", 9:16" : ""}`);
};
// A scene with every field filled, and what each field of its items holds.
function fullScene(type) {
  const { items = [0], item } = KNOWN[type];
  const text = (key, i, most) => `${key.slice(0, 5)}${"abcdef"[i]}x`.slice(0, most);
  const valueOf = (key, kind, i) => (Array.isArray(kind) ? text(key, i, kind[0]) : ITEM_VALUES[kind] ? ITEM_VALUES[kind][0] : [text(key, i)]);
  const list = Array.from({ length: Math.min(items.at(-1), Math.max(items[0], 2)) }, (_, i) =>
    (Array.isArray(item) ? text("item", i, item[0]) : Object.fromEntries(Object.entries(item).map(([key, kind]) => [key, valueOf(key, kind, i)]))));
  return { type, ...Object.fromEntries(Object.entries(TWO_VALUES).map(([field, [first]]) => [field, first])), ...(VALUES[type] ? { value: VALUES[type] } : {}), ...(list.length ? { items: list } : {}) };
}

test("the fields each type says it draws are those that stand in its page, in every look and shape", () => {
  onEveryStage((type, look, portrait, where) => {
    const full = fullScene(type);
    const page = pageOf(full, look, portrait);
    const isDrawn = (field) => (TWO_VALUES[field].length === 1 ? page.includes(full[field]) : pageOf({ ...full, [field]: TWO_VALUES[field][1] }, look, portrait) !== page);
    assert.deepEqual(Object.keys(TWO_VALUES).filter(isDrawn).sort(), [...drawnFields(type, look)].sort(), where);
    for (const field of Object.keys(KNOWN[type].need || {})) assert.ok(drawnFields(type, look).includes(field), `${where}: ${field}`);
  });
});

test("every field a type takes in its items stands in its page", () => {
  onEveryStage((type, look, portrait, where) => {
    const { item } = KNOWN[type];
    if (!item) return;
    const full = fullScene(type);
    const page = pageOf(full, look, portrait);
    if (Array.isArray(item)) return full.items.forEach((text) => assert.ok(page.includes(text), `${where}: ${text}`));
    for (const [key, kind] of Object.entries(item)) {
      if (ITEM_VALUES[kind]) assert.notEqual(pageOf({ ...full, items: full.items.map((one, i) => (i ? one : { ...one, [key]: ITEM_VALUES[kind][1] })) }, look, portrait), page, `${where}: ${key}`);
      else for (const one of full.items) assert.ok(page.includes(String(one[key])), `${where}: ${key}`);
    }
  });
});

// Such a field was lost without a word: a headline with a "text" was drawn with
// its title alone.
test("a field a type has no place for is told once for its clip, with the fields the type draws, and the film is drawn as before", async () => {
  const undrawn = (spec, look = "launch") => parseScene(spec, { look }).undrawn;
  assert.equal(undrawn({ type: "headline", title: "Pine Desk" }), "");
  assert.equal(undrawn({ type: "headline", title: "Pine Desk", text: "Every note" }), 'a headline scene, has no place for "text"; it draws kicker and title.');
  assert.equal(undrawn({ type: "numbers", text: "All", items: [{ value: "1", label: "one", note: "x" }, { value: "2", label: "two", note: "y" }] }), 'a numbers scene, has no place for "text" and "note" in its items; it draws title and items (value, label, icon).');
  // A look can have no place for a field that another draws.
  const opener = { type: "opener", title: "Pine Desk", icon: "lightning" };
  assert.deepEqual(["launch", "journal", "aurora", "pop"].map((look) => undrawn(opener, look)),
    ['an opener scene in the launch look, has no place for "icon"; it draws kicker, title and text.', 'an opener scene in the journal look, has no place for "icon"; it draws kicker, title and text.', "", ""]);
  // What a plan leaves empty, and what a clip says of itself, is no such field.
  assert.equal(undrawn({ type: "headline", title: "Pine Desk", text: " ", source: null, active: false, pros: [], lang: "en", look: "launch", seconds: 4, bars: 2 }), "");
  // Nor does a value of any other form end the run.
  assert.equal(undrawn({ type: "line", title: "Notes", points: [1, 2, 3] }), "");
  assert.equal(undrawn({ type: "line", points: [1, 2, 3], note: { toString: 1 } }), 'a line scene, has no place for "note"; it draws title, points and items (label).');
  const many = Object.fromEntries("abcdefgh".split("").map((name) => [name, 1]));
  assert.equal(undrawn({ type: "search", value: "notes", items: [{ title: "a" }, { title: "b" }], ...many }), 'a search scene, has no place for "a", "b", "c", "d", "e", "f" and 2 more; it draws value and items (title, text).');

  const file = path.join(tmp(), "film.json");
  const scene = { type: "headline", title: "Pine Desk" };
  fs.writeFileSync(file, JSON.stringify({ look: "launch", clips: [{ kind: "scene", scene }, { kind: "scene", scene: { ...scene, text: "Every note", source: "Us" } }] }));
  const { clips, problems } = loadFilm(file);
  assert.deepEqual(problems, []);
  const notes = [];
  const pages = [];
  for (const clip of clips) pages.push((await buildClip({ ...clip, render: 4 }, { look: "launch", fonts: NO_FACES, colours: {}, notes })).html);
  assert.deepEqual(notes, ['clip 2, a headline scene, has no place for "text" and "source"; it draws kicker and title.']);
  assert.ok(pages[1].includes("Pine Desk") && !pages[1].includes("Every note"));
});

test("the words on screen are the scene's, escaped", () => {
  const { scene } = parseScene({ type: "headline", title: "Fast <b>& safe</b>" }, { look: "gridline" });
  const page = motion.sceneHtml(scene, { fonts: { css: "", head: "P", body: "P", label: "P", weight: {} }, seconds: 4, icon: iconSvg });
  assert.ok(page.html.includes("Fast &lt;b&gt;&amp; safe&lt;/b&gt;"));
});
