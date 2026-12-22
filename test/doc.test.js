"use strict";

// The documents a run reads (src/doc.js).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { loadFilm } = require("../src/film");
const { readBrand } = require("../src/brand");
const { readCues } = require("../src/cues");
const { givenCuts, readTimeline } = require("../src/frames");
const { tmp } = require("./tmp");

const root = path.join(__dirname, "..");
const fixture = path.join(__dirname, "fixtures", "acme");
const cli = (env, ...args) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 120_000, env: { ...process.env, ...env } });

// A plan of a kit and its words, both given: it opens no address and starts no
// Chrome.
function planOf({ words = null, brand = null } = {}) {
  const dir = tmp();
  const kit = path.join(dir, "kit");
  fs.cpSync(fixture, kit, { recursive: true });
  const said = path.join(dir, "words.json");
  fs.renameSync(path.join(kit, "words.json"), said);
  if (words) fs.writeFileSync(said, words(fs.readFileSync(said, "utf8")));
  if (brand) fs.writeFileSync(path.join(kit, "brand.json"), brand(fs.readFileSync(path.join(kit, "brand.json"), "utf8")));
  const out = path.join(dir, "out");
  return { dir, kit, said, out, run: (env = {}) => cli(env, "plan", "https://acme-notes.example", "--brand", kit, "--words", said, "--out", out) };
}

// Windows PowerShell 5's Out-File and Notepad write one. JSON.parse takes it
// for a fault, so a film.json saved so was refused as no JSON, where the same
// text given as --params was read.
test("a film.json, a brand.json, a words.json, a cues.json, a file of cuts and a timeline that start with a byte order mark are read", () => {
  const dir = tmp();
  const write = (name, value) => (fs.writeFileSync(path.join(dir, name), `\ufeff${typeof value === "string" ? value : JSON.stringify(value)}`), path.join(dir, name));
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  const brand = write(path.join("brand", "brand.json"), fs.readFileSync(path.join(fixture, "brand.json"), "utf8"));
  assert.equal(readBrand(brand).name, "Acme Notes");
  const film = loadFilm(write("film.json", { brand: "brand/brand.json", look: "launch", clips: [{ kind: "screen", seconds: 2.5, image: "brand/screenshot-1.png" }] }));
  assert.deepEqual([film.problems, film.brand.name], [[], "Acme Notes"]);
  assert.equal(readCues(write("cues.json", { fps: 30, beats: [0, 15], bars: [0], hits: [], frames: 30 })).fps, 30);
  assert.deepEqual(givenCuts(write("cuts.json", [3.2, 7.5])), [3.2, 7.5]);
  write("film.timeline.json", { film: "film.mp4", clips: [{ start: 0, seconds: 2 }, { start: 2, seconds: 2 }] });
  assert.equal(readTimeline(path.join(dir, "film.mp4")).length, 2);
  const plan = planOf({ words: (text) => `\ufeff${text}`, brand: (text) => `\ufeff${text}` });
  const r = plan.run();
  assert.equal(r.status, 0, r.stderr);
  // What the plan writes has none.
  for (const name of ["film.json", "words.json"]) JSON.parse(fs.readFileSync(path.join(plan.out, name), "utf8"));
});

// JSON.parse reads a list in a list thousands deep, and JSON.stringify of one,
// as a message shows a value and as a plan writes its words.json, ended the run
// with Node's "Maximum call stack size exceeded".
test("a film.json, a brand.json or a words.json nested thousands deep is refused in launch-film's words, and one 64 deep is read", () => {
  const nest = (n) => `${"[".repeat(n)}${"]".repeat(n)}`;
  const why = "nests lists and objects more than 64 deep, and launch-film reads no file that does: give another";
  const film = path.join(tmp(), "film.json");
  // The object, its list of clips and the clip are three.
  const filmOf = (n) => (fs.writeFileSync(film, `{ "look": "launch", "clips": [{ "kind": "screen", "seconds": 2.5, "image": ${nest(n)} }] }`), loadFilm(film).problems);
  for (const n of [62, 20000]) assert.deepEqual(filmOf(n), [`${film} ${why}`]);
  assert.deepEqual(filmOf(61), [`clips[0].image must be the path of a picture (it is ${"[".repeat(50)}...${"]".repeat(40)})`]);
  const deep = (n) => (text) => text.replace(/^\{/, `{ "deep": ${nest(n)},`);
  for (const [given, said] of [[{ words: deep(20000) }, (p) => `--words ${p.said}`], [{ brand: deep(20000) }, () => "brand.json"]]) {
    const plan = planOf(given);
    const r = plan.run();
    assert.equal(r.status, 1);
    assert.ok(r.stderr.startsWith(`launch-film: ${said(plan)} ${why}\n`), r.stderr);
    assert.ok(!fs.existsSync(path.join(plan.out, "film.json")));
  }
  const plan = planOf({ words: deep(63), brand: deep(63) });
  const r = plan.run();
  assert.equal(r.status, 0, r.stderr);
});
