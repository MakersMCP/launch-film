"use strict";

// The documents a run reads and the files it is given (src/doc.js, given.js).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { loadFilm } = require("../src/film");
const { readBrand } = require("../src/brand");
const { readCues } = require("../src/cues");
const { givenCuts, readTimeline } = require("../src/frames");
const { available, FFMPEG, FFPROBE } = require("../src/ffmpeg");
const { tmp, sh, preload } = require("./tmp");

const root = path.join(__dirname, "..");
const fixture = path.join(__dirname, "fixtures", "acme");
const cli = (env, ...args) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 120_000, env: { ...process.env, ...env } });
const noShell = process.platform === "win32" ? "the stand-in ffmpeg is a shell script" : !available() && "ffmpeg not found";
const CHANGED = "it changed while the run worked. Run it again once nothing writes to it";
const OTHER = "another file came in its place while the run worked";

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

// What each reader of launch-film's makes of a file written over since it was
// read first, in a process that is one run, as the command's is.
test("a file the run was given is known again each time it is opened, whichever reader opens it, and a file of the run's own is not asked about", { skip: !available() && "ffmpeg not found" }, () => {
  const dir = tmp();
  const film = path.join(dir, "film.json");
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  fs.writeFileSync(film, JSON.stringify({ brand: "brand/brand.json", look: "launch", clips: [{ kind: "screen", seconds: 2.5, image: "brand/screenshot-1.png" }] }));
  fs.writeFileSync(path.join(dir, "cues.json"), JSON.stringify({ fps: 30, beats: [0, 15], bars: [0], hits: [], frames: 30 }));
  fs.writeFileSync(path.join(dir, "cuts.json"), "[3.2, 7.5]");
  const wav = Buffer.alloc(44 + 48000);
  wav.write("RIFF", 0, "latin1");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8, "latin1");
  [[16, 16, 4], [1, 20, 2], [1, 22, 2], [48000, 24, 4], [96000, 28, 4], [2, 32, 2], [16, 34, 2]].forEach(([n, at, size]) => wav.writeUIntLE(n, at, size));
  wav.write("data", 36, "latin1");
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < 24000; i++) wav.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), 44 + 2 * i);
  fs.writeFileSync(path.join(dir, "track.wav"), wav);
  const script = `
const fs = require("fs"), path = require("path");
const src = (name) => require(path.join(${JSON.stringify(path.join(root, "src"))}, name));
const [film, doc, media, f, { prepareLogo }, { within }] = ["film", "doc", "media", "ffmpeg", "logo", "out"].map(src);
const { readCues } = src("cues"), { givenCuts } = src("frames");
const dir = process.argv[1], out = path.join(dir, "made");
fs.mkdirSync(out);
const readers = {
  "film.json": (at) => { const { problems } = film.loadFilm(at); if (problems.length) throw new Error(problems[0]); },
  "brand/brand.json": (at) => src("brand").readBrand(at),
  "cues.json": (at) => readCues(at),
  "cuts.json": (at) => givenCuts(at),
  "track.wav told": (at) => media.tell(at),
  "track.wav probed": (at) => f.probe(at),
  "track.wav decoded": (at) => f.readSound(at, { seconds: 1 }),
  "track.wav measured": (at) => f.loudnessOf(at, { seconds: 1 }),
  "brand/screenshot-1.png told": (at) => media.tellPicture(at),
  "brand/screenshot-1.png probed": (at) => f.probe(at, { picture: true }),
  "brand/screenshot-1.png read": (at) => f.readPixels(at, 64),
  "brand/screenshot-1.png given to a page": (at) => film.pagePicture(at, { maxW: 100, out: path.join(out, "page.png"), what: "a copy" }),
  "brand/logo-header.png as a mark": (at) => film.markFor({ logoFile: at, brand: { logos: [{ file: path.join(dir, "brand", "app-icon.png") }] }, out: path.join(out, "mark.png"), what: "The logo close" }),
  "brand/appstore-1.png copied": (at) => doc.copyRead(at, path.join(out, "copy.png")),
};
const later = (at) => fs.appendFileSync(at, " ");
const replaced = (at) => { fs.copyFileSync(at, at + ".new"); fs.appendFileSync(at + ".new", " "); fs.renameSync(at + ".new", at); };
// Saved again as it was, as an editor does that is told to save: it was cut
// short and half there meanwhile.
const touched = (at) => { const was = fs.statSync(at); fs.writeFileSync(at, fs.readFileSync(at)); fs.utimesSync(at, was.atime, new Date(was.mtimeMs + 2000)); };
const { forgetGiven } = src("given");
const tried = (fn) => Promise.resolve().then(fn).then(() => "read", (err) => err.message);
const again = async (read, at, change) => { forgetGiven(); for (const twice of [false, true]) { fs.rmSync(path.join(out, "copy.png"), { force: true }); if (twice) change(at); else await read(at); } return tried(() => read(at)); };
(async () => {
  const said = {};
  doc.keepsGiven();
  for (const [what, read] of Object.entries(readers)) said[what] = await again(read, path.join(dir, what.split(" ")[0]), later);
  const picture = path.join(dir, "brand", "screenshot-1.png"), probed = readers["brand/screenshot-1.png probed"];
  said.unchanged = await again(probed, picture, () => {});
  said.replaced = await again(probed, picture, replaced);
  said.touched = await again(probed, picture, touched);
  // Nothing reads it again: it is asked about right before the run's own go in,
  // but for a document, which the run holds from its one read on.
  for (const [name, change, read, at] of [["last", later, probed, picture], ["never", () => {}, probed, picture], ["next", later, readers["film.json"], path.join(dir, "film.json")]]) {
    forgetGiven();
    said[name] = await tried(() => within(path.join(dir, name), async (run) => { await read(at); fs.writeFileSync(run.out("made.txt"), "made"); change(at); }));
    said[name + " made"] = fs.existsSync(path.join(dir, name, "made.txt"));
  }
  // One of the run's own, in its part folder and in a render's work folder.
  for (const own of [".launch-film-part-1-0123abcd", "launch-film-work-aB3dE6"]) {
    fs.mkdirSync(path.join(dir, own));
    fs.copyFileSync(picture, path.join(dir, own, "own.png"));
    said[own] = await again(probed, path.join(dir, own, "own.png"), later);
  }
  process.stdout.write(JSON.stringify(said));
})();`;
  const r = spawnSync(process.execPath, ["-e", script, dir], { encoding: "utf8", timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr);
  const said = JSON.parse(r.stdout);
  const { unchanged, replaced, touched, last, "last made": lastMade, never, "never made": neverMade, next, "next made": nextMade, ".launch-film-part-1-0123abcd": part, "launch-film-work-aB3dE6": work, ...read } = said;
  assert.equal(Object.keys(read).length, 14);
  for (const [what, got] of Object.entries(read)) assert.equal(got, `Cannot read ${path.join(dir, what.split(" ")[0])}: ${CHANGED}`, what);
  const picture = path.join(dir, "brand", "screenshot-1.png");
  assert.deepEqual([unchanged, replaced, touched], ["read", `Cannot read ${picture}: ${OTHER}`, `Cannot read ${picture}: ${CHANGED}`]);
  assert.deepEqual([last, lastMade, never, neverMade, next, nextMade], [`Cannot read ${picture}: ${CHANGED}`, false, "read", true, "read", true]);
  assert.deepEqual([part, work], ["read", "read"]);
});

// Two of the reads of a film are ffmpeg's: its cuts are looked for along it,
// and then each still is taken. A film written over by a render that ran beside
// it gave stills of both, with exit code 0. This ffmpeg has it written over at
// the call told, once it has read it, or as it reads it, and then fails, and so
// does this ffprobe.
test("frames of a film that is written over while it works end with that said and no picture, at a later read, after the last and as ffmpeg or ffprobe reads it", { skip: noShell }, () => {
  const dir = tmp();
  const film = path.join(dir, "film.mp4");
  assert.equal(spawnSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=10:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", film]).status, 0);
  const own = fs.readFileSync(film);
  const over = `printf x >> ${sh(film)}`;
  const at = {
    "a later read": `case "$*" in *scdet*) ${sh(FFMPEG)} "$@"; r=$?; ${over}; exit $r;; esac`,
    "after the last read": `case "$*" in *rawvideo*rgba*-update*) ${over};; esac`,
    "as ffmpeg reads it": `case "$*" in *scdet*) ${over}; echo "moov atom not found" >&2; exit 1;; esac`,
    "as ffprobe reads it": `case "$*" in *${path.basename(film)}*) ${over}; echo "moov atom not found" >&2; exit 1;; esac`,
  };
  for (const [when, line] of Object.entries(at)) {
    fs.writeFileSync(film, own);
    const [variable, real] = when.startsWith("as ffprobe") ? ["LAUNCH_FILM_FFPROBE", FFPROBE] : ["LAUNCH_FILM_FFMPEG", FFMPEG];
    const program = path.join(tmp(), path.basename(real));
    fs.writeFileSync(program, `#!/bin/sh\n${line}\nexec ${sh(real)} "$@"\n`, { mode: 0o755 });
    const r = cli({ [variable]: program }, "frames", film);
    assert.equal(r.status, 1, when);
    assert.ok(r.stderr.startsWith(`launch-film: Cannot read ${film}: ${CHANGED}\n`), `${when}: ${r.stderr}`);
    assert.deepEqual(fs.readdirSync(dir), ["film.mp4"], when);
  }
});

// A plan copies the kit it is given, and the copy is the project's brand/. One
// saved again in between was in it as it had been, and nothing said so. Each is
// written over here as the plan writes its film.json, its last file. A hidden
// file, as the .DS_Store the Finder writes where it likes, is no reason to end
// the run, nor are the words, which the plan has held since it read them.
test("a plan whose kit is written over while it works ends with that said, and the folder is as it was", () => {
  for (const [name, ends] of [["words", false], ["kit/brand.json", true], ["kit/logo-header.png", true], ["kit/.DS_Store", false]]) {
    const plan = planOf();
    fs.writeFileSync(path.join(plan.kit, ".DS_Store"), "the Finder's");
    const file = name === "words" ? plan.said : path.join(plan.dir, name);
    const first = path.join(tmp(), "first.js");
    fs.writeFileSync(first, `const fs = require("fs"); const open = fs.openSync; let done = false;
fs.openSync = (at, ...rest) => {
  if (!done && /[\\\\/]film\\.json$/.test(String(at))) { done = true; fs.appendFileSync(${JSON.stringify(file)}, " "); }
  return open(at, ...rest);
};
const write = fs.writeFileSync;
fs.writeFileSync = (at, ...rest) => {
  if (!done && /[\\\\/]film\\.json$/.test(String(at))) { done = true; fs.appendFileSync(${JSON.stringify(file)}, " "); }
  return write(at, ...rest);
};`);
    const r = plan.run({ NODE_OPTIONS: preload(first) });
    if (ends) {
      assert.equal(r.status, 1, name);
      assert.ok(r.stderr.includes(`launch-film: Cannot read ${file}: ${CHANGED}\n`), r.stderr);
      assert.ok(!fs.existsSync(plan.out), name);
    } else {
      assert.equal(r.status, 0, r.stderr);
      assert.ok(fs.existsSync(path.join(plan.out, "film.json")), name);
    }
    assert.ok(fs.readFileSync(file, "utf8").endsWith(" "), "it was not written over");
  }
});

// Two files launch-film reads for itself, which nobody gave it: a program, to
// tell what kind it is, and on Windows the package.json beside an
// easybrandkit.cmd. Each was opened by its name as a file is, and a named pipe
// that had the name, or had it by then, held the run for good, where no signal
// reached it. Each is read here in a process of its own, given 20 s.
test("a named pipe at the name of a program or of an installed easybrandkit's package.json holds no run", { skip: process.platform === "win32" && "no named pipes" }, () => {
  const read = (script, env = {}) => {
    const r = spawnSync(process.execPath, ["-e", `
const fs = require("fs");
const pipe = (at) => { fs.rmSync(at); require("child_process").execFileSync("mkfifo", [at]); };
const src = (name) => require(require("path").join(${JSON.stringify(path.join(root, "src"))}, name));
Promise.resolve((() => {${script}})()).then((said) => process.stdout.write(JSON.stringify(said)));`], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL", env: { ...process.env, ...env } });
    assert.deepEqual([r.signal, r.status, r.stderr], [null, 0, ""], script);
    return JSON.parse(r.stdout);
  };
  const dir = fs.realpathSync.native(tmp());
  const put = (name, text = "") => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text, { mode: 0o755 });
    return path.join(dir, name);
  };
  // One that comes to the name once the program there has been looked at.
  const program = put("ffmpeg", "#!/bin/sh\n");
  assert.deepEqual(read(`const at = ${JSON.stringify(program)}, may = fs.accessSync;
fs.accessSync = (file, ...rest) => { may(file, ...rest); if (file === at) pipe(at); };
return src("programs").look(at);`), { trouble: "" });
  assert.ok(fs.lstatSync(program).isFIFO());
  // As on Windows: where the script behind easybrandkit.cmd cannot be told, npx
  // fetches easybrandkit.
  const npx = put("npx.cmd");
  put("easybrandkit.cmd");
  const kit = put("node_modules/easybrandkit/package.json");
  const commands = read(`Object.defineProperty(process, "platform", { value: "win32" });
pipe(${JSON.stringify(kit)});
return src("brand").easybrandkitCommands();`, { PATH: `${dir}:${process.env.PATH}`, TEMP: dir, LAUNCH_FILM_EASYBRANDKIT: "" });
  assert.deepEqual(commands.map(([first]) => first), [npx, npx]);
});
