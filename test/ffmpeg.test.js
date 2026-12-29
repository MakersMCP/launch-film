"use strict";
// The ffmpeg helpers: pictures whose names ffmpeg could read as a numbered
// sequence, and what a run of ffmpeg that failed says. Skipped where ffmpeg
// is missing.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { available, why, probe, readPixels, writePng, coverPng, run, runSync, mustRun, encoder, whole, ffmpegPath } = require("../src/ffmpeg");
const { saidPath } = require("../src/confine");

const skip = !available() ? "ffmpeg not found" : false;
const { tmp, longFolder, sh, alive, end, pidIn, lateWords } = require("./tmp");

test("a picture in a folder named like a numbered sequence is read and written as it is", { skip }, async () => {
  const base = tmp();
  const dir = path.join(base, "take%d");
  fs.mkdirSync(dir);
  // A picture of 64x48 whose left half is red.
  const data = Buffer.alloc(64 * 48 * 4);
  for (let i = 0; i < 64 * 48; i++) data.set(i % 64 < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255], 4 * i);
  const file = path.join(dir, "logo.png");
  await writePng(file, { data, width: 64, height: 48 });
  assert.deepEqual(fs.readdirSync(base), ["take%d"]);
  assert.deepEqual(fs.readdirSync(dir), ["logo.png"]);
  const info = probe(file);
  assert.deepEqual([info.width, info.height], [64, 48]);
  const px = readPixels(file);
  assert.deepEqual([...px.data.subarray(0, 4)], [255, 0, 0, 255]);
  await coverPng(file, path.join(dir, "cover.png"), 32, 32);
  assert.deepEqual([probe(path.join(dir, "cover.png")).width, probe(path.join(dir, "cover.png")).height], [32, 32]);
  // A JPEG saved under a .png name still reads where the name has no %.
  const jpeg = path.join(base, "photo.jpg");
  await mustRun(["-f", "lavfi", "-i", "color=c=red:s=40x30", "-frames:v", "1", jpeg], "a test picture");
  fs.renameSync(jpeg, path.join(base, "photo.png"));
  assert.equal(readPixels(path.join(base, "photo.png")).width, 40);
});

// launch-film's verify: a picture ffmpeg picked the reader of by its name
// was read as another file. shot%d.tga, whose kind TGA has no mark of its
// own, was read as shot1.tga beside it, a TGA in a folder named job%d as
// the one in job1, and pic.y with the pic.U and pic.V beside it (kit
// lessons 2.4, 2.6 and 2.10). Each is read as the one file it is now, by
// the reader of its kind, and pic.y, which only image2 would read, is
// refused by its name.
test("a picture is read as the one file it names, never a pattern of other files: shot%d.tga, a TGA in a folder named job%d, and a .y name refused where only image2 reads it", { skip }, async () => {
  const base = tmp();
  const colour = async (name, c, kind = "") => {
    const made = path.join(base, `made${path.extname(name)}`);
    await mustRun(["-f", "lavfi", "-i", `color=c=${c}:s=8x8`, "-frames:v", "1", ...(kind ? ["-c:v", kind] : []), "-update", "1", made], "a test picture");
    fs.mkdirSync(path.dirname(path.join(base, name)), { recursive: true });
    fs.renameSync(made, path.join(base, name));
    return path.join(base, name);
  };
  const red = [253, 0, 0];
  // ffmpeg 9.1 reads the red of a TGA as 252.
  const first = (file) => [...readPixels(file).data.subarray(0, 3)].map((value) => (Math.abs(value - 253) < 3 ? 253 : value));
  // The picture named, red, and the one ffmpeg's pattern would read, blue.
  const shot = await colour("shot%d.tga", "red");
  await colour("shot1.tga", "blue");
  assert.deepEqual(first(shot), red);
  assert.deepEqual([probe(shot, { picture: true }).width, probe(shot, { picture: true }).height], [8, 8]);
  const inFolder = await colour(path.join("job%d", "shot.tga"), "red");
  await colour(path.join("job1", "shot.tga"), "blue");
  assert.deepEqual(first(inFolder), red);
  // A PNG, a JPEG and a TGA by such names, and a PNG and a JPEG named .y,
  // are read by what they are.
  assert.deepEqual(first(await colour("logo%d.png", "red")), red);
  assert.ok(Math.abs(first(await colour(path.join("job%d", "photo.jpg"), "red"))[0] - 253) < 8);
  assert.deepEqual(first(await colour("mark.y", "red", "png")), red);
  // A .y of no kind told by its first bytes is refused before ffmpeg runs,
  // which would read the .U and .V beside it.
  const planes = await colour("pic.y", "red", "targa");
  for (const plane of ["pic.U", "pic.V"]) fs.writeFileSync(path.join(base, plane), Buffer.alloc(64, 0xff));
  assert.throws(() => readPixels(planes), { message: `${planes} is no picture launch-film can tell by its first bytes, and its name ends in .y, which ffmpeg reads with the .U and .V files beside it: give it as a PNG, a JPEG or another picture by another name` });
  // And one that is a list of other files, as an HLS playlist saved as
  // logo.png, is refused as one before ffmpeg runs.
  const list = path.join(base, "playlist.png");
  fs.writeFileSync(list, `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n${shot.replace("%d", "1")}\n#EXT-X-ENDLIST\n`);
  assert.throws(() => readPixels(list), { message: `${list} could not be read as a picture (it is an HLS playlist, whose files ffmpeg would open wherever they are)` });
});

// Chocolatey's ffmpeg has no librsvg, and ffprobe then gives a whole SVG no size
// and says nothing, as one with it does for an SVG cut short: a good logo was
// told of as no picture.
test("an SVG that ffmpeg cannot draw is told of as that, with what to give in its place, and one it can is read", { skip }, () => {
  const draws = /^ V\S+ librsvg /m.test(spawnSync(ffmpegPath(), ["-hide_banner", "-decoders"], { encoding: "utf8" }).stdout);
  const file = path.join(tmp(), "logo.svg");
  const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='40' height='10'><rect width='40' height='10' fill='#c33'/></svg>";
  for (const text of [svg, svg.slice(0, -9)]) {
    fs.writeFileSync(file, text);
    if (draws && text === svg) assert.deepEqual([readPixels(file).width, ...readPixels(file).data.subarray(0, 4)], [40, 204, 51, 51, 255]);
    else assert.throws(() => readPixels(file), { message: `${file} is an SVG that this ffmpeg cannot draw, most often because it was built without librsvg: give the picture as a PNG, such as the logo-01.png easybrandkit puts beside its logo-01.svg` });
  }
});

test("a failed run of ffmpeg says why: its words, the signal that ended it, or its exit code", () => {
  assert.equal(why({ code: 1, signal: null, stderr: "a\nb\nc\nNo space left on device\n" }), "ffmpeg failed: b | c | No space left on device");
  assert.equal(why({ code: null, signal: "SIGKILL", stderr: "" }), "ffmpeg was stopped by SIGKILL, most often because the system ran out of memory");
  assert.equal(why({ code: null, signal: "SIGTERM", stderr: "" }, { name: "ffprobe" }), "ffprobe was stopped by SIGTERM");
  assert.equal(why({ code: 1, signal: null, stderr: "" }), "ffmpeg failed with exit code 1");
  // As Windows ends a line.
  assert.equal(why({ code: 1, signal: null, stderr: "a\r\nb\r\n" }), "ffmpeg failed: a | b");
});

// On a full disk ffmpeg 4.4.2 said a line again with its note that it had,
// and the failure ended in its words and no word of what to do.
test("a run of ffmpeg that fills the disk names the disk, with what to do, and leaves out its notes of lines said again", () => {
  const stderr = "av_interleaved_write_frame(): No space left on device\n    Last message repeated 1 times\nError writing trailer of /films/acme/film.mp4: No space left on device\n";
  assert.equal(why({ code: 1, signal: null, stderr }, { out: "/films/acme/film.mp4" }), "ffmpeg failed: av_interleaved_write_frame(): No space left on device | " +
    `Error writing trailer of /films/acme/film.mp4: No space left on device. The disk of ${path.resolve("/films/acme")} is full: free some room and run again`);
  assert.equal(why({ code: 1, signal: null, stderr }), "ffmpeg failed: av_interleaved_write_frame(): No space left on device | Error writing trailer of /films/acme/film.mp4: No space left on device");
  // A file in a temp folder of the run's own, as a clip is, goes with the
  // run: the disk is named by the temp folder.
  const { tempDir, release } = require("../src/out");
  const work = tempDir("launch-film-work-");
  try {
    assert.equal(why({ code: 1, signal: null, stderr: "Could not write header for output file #0: No space left on device" }, { lines: 2, out: path.join(work, "clip-00.mp4") }),
      `ffmpeg failed: Could not write header for output file #0: No space left on device. The disk of ${require("os").tmpdir()} is full: free some room and run again`);
  } finally {
    release(work);
  }
});

test("a picture cut short is told from a whole one", { skip }, async () => {
  const dir = tmp();
  const png = path.join(dir, "a.png");
  await writePng(png, { data: Buffer.alloc(16 * 16 * 4, 255), width: 16, height: 16 });
  const jpg = path.join(dir, "a.jpg");
  await mustRun(["-f", "lavfi", "-i", "color=c=red:s=40x30", "-frames:v", "1", "-update", "1", jpg], "a test picture");
  assert.ok(whole(png) && whole(jpg));
  for (const file of [png, jpg]) {
    const data = fs.readFileSync(file);
    fs.writeFileSync(file, data.subarray(0, data.length - 3));
    assert.ok(!whole(file), `${path.basename(file)} cut short`);
  }
  assert.ok(!whole(path.join(dir, "missing.png")));
});

// ffmpeg 4.4 to 7 cut the path of a picture image2 writes, and 4.4 to 8 of
// one image2 reads, past 1023 bytes: 4.4.2 wrote a still meant for a path of
// 1033 bytes to another name in its folder, and one meant for a path of 1050
// bytes into the folder above, both with exit 0, and 4.4.2 and 8.0.1 could
// not open a TGA, which image2 reads, at a path of 1110 bytes (src/ffmpeg.js).
// A picture whose path is longer than 1023 bytes is handed to ffmpeg by its
// name alone from its folder, and a TGA read in a command that writes into
// another folder is copied there first. The recorders stand in for ffmpeg and
// ffprobe as each run goes, and note the longest word it was given.
const noShell = process.platform === "win32" ? "the recorders are shell scripts" : process.platform === "darwin" ? "macOS takes no path of more than 1023 bytes" : skip;
test("a picture whose path is longer than 1023 bytes, which ffmpeg 4.4 to 8 cut, is written and read as that same file, by its name alone from its folder, and no such path is handed to ffmpeg or ffprobe", { skip: noShell }, () => {
  const base = tmp();
  const deep = (from, bytes) => {
    let at = from;
    while (Buffer.byteLength(at) < bytes) {
      const left = bytes - Buffer.byteLength(at) - 1;
      at = path.join(at, "d".repeat(left > 250 ? 200 : left));
    }
    fs.mkdirSync(at, { recursive: true });
    return at;
  };
  const a = deep(path.join(base, "a"), 1100);
  const b = deep(path.join(base, "b"), 1100);
  // At the bound: a picture of 1023 bytes is handed whole, one of 1024 not.
  const c = deep(path.join(base, "c"), 1017);
  const at = path.join(c, "s.png");
  const past = path.join(c, "s2.png");
  assert.deepEqual([Buffer.byteLength(at), Buffer.byteLength(past)], [1023, 1024]);
  const tools = tmp();
  const log = path.join(tools, "longest.log");
  const recorder = (name, real) => {
    const file = path.join(tools, name);
    fs.writeFileSync(file, `#!/bin/sh\nn=0\nfor w; do [ \${#w} -gt $n ] && n=\${#w}; done\necho "${name} $n" >> '${log}'\nexec '${real.replace(/'/g, "'\\''")}' "$@"\n`, { mode: 0o755 });
    return file;
  };
  const env = { ...process.env, LAUNCH_FILM_FFMPEG: recorder("ffmpeg", process.env.LAUNCH_FILM_FFMPEG || "ffmpeg"), LAUNCH_FILM_FFPROBE: recorder("ffprobe", process.env.LAUNCH_FILM_FFPROBE || "ffprobe") };
  const still = path.join(a, "still.png");
  const tga = path.join(a, "shot.tga");
  const copy = path.join(b, "from-tga.png");
  const missing = path.join(a, "missing.tga");
  // A picture in a folder that is not there is named whole: ffmpeg is
  // started, and says it cannot open it, where a start in that folder
  // would have failed as if ffmpeg could not be started at all.
  const nowhere = path.join(a, "gone", "missing.tga");
  const steps = `const f = require(${JSON.stringify(path.join(__dirname, "..", "src", "ffmpeg.js"))});
(async () => {
  for (const file of [${JSON.stringify(still)}, ${JSON.stringify(at)}, ${JSON.stringify(past)}]) await f.writePng(file, { data: Buffer.alloc(16 * 16 * 4, 200), width: 16, height: 16 });
  await f.mustRun(["-f", "lavfi", "-i", "color=c=red:s=32x16", "-frames:v", "1", "-update", "1", ${JSON.stringify(tga)}], "a TGA");
  const px = f.readPixels(${JSON.stringify(tga)}, 8);
  const info = f.probe(${JSON.stringify(tga)}, { picture: true });
  await f.writePicture([...f.pictureInput(${JSON.stringify(tga)}), "-frames:v", "1"], ${JSON.stringify(copy)}, "copying");
  const said = (await f.run(["-f", "image2", "-pattern_type", "none", "-i", ${JSON.stringify(missing)}, "-f", "null", "-"])).stderr;
  const gone = await f.run(["-f", "image2", "-pattern_type", "none", "-i", ${JSON.stringify(nowhere)}, "-f", "null", "-"]);
  process.stdout.write(JSON.stringify({ read: [px.width, px.height], size: [info.width, info.height], said, gone: gone.code }));
})().catch((err) => { process.stderr.write(err.message); process.exit(1); });`;
  const r = require("child_process").spawnSync(process.execPath, ["-e", steps], { encoding: "utf8", env, timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr);
  const done = JSON.parse(r.stdout);
  assert.deepEqual([done.read, done.size], [[8, 4], [32, 16]]);
  // ffmpeg's words name a picture it could not open by its whole path.
  assert.ok(done.said.includes(missing) && !done.said.includes("./missing.tga"), done.said);
  assert.ok(done.gone > 0, `ffmpeg ended with ${done.gone}`);
  // The pictures are where they were meant to be, whole, and nothing else
  // is anywhere: no cut name, and no copy left.
  assert.ok(whole(still) && whole(copy) && whole(at) && whole(past));
  const files = fs.readdirSync(base, { recursive: true }).map((name) => path.join(base, name)).filter((file) => fs.statSync(file).isFile()).sort();
  assert.deepEqual(files, [still, tga, copy, at, past].sort());
  // No word ffmpeg or ffprobe was given took more than 1023 bytes, but the
  // whole path of the picture in the folder that is not there, last.
  const longest = fs.readFileSync(log, "utf8").trim().split("\n").map((line) => line.split(" "));
  assert.ok(longest.length >= 9, longest.join("; "));
  assert.ok(longest.some(([, n]) => n === "1023"), "the picture of 1023 bytes was handed whole");
  assert.deepEqual(longest.pop(), ["ffmpeg", String(Buffer.byteLength(nowhere))]);
  for (const [program, n] of longest) assert.ok(Number(n) <= 1023, `${program} was given a word of ${n} bytes`);
});

// d99428d started ffmpeg and ffprobe by their bare names in the folder of a
// picture past 1023 bytes, where an empty entry of PATH, or ".", stands for
// that folder, so a program named ffmpeg or ffprobe put beside the picture
// ran, as the verify found with one beside a TGA. Each is now started by its
// whole path, found once a run in PATH's absolute folders (src/program.js).
test("ffmpeg and ffprobe are started by their whole paths, so a program of either name put beside a picture past 1023 bytes, which they start in, never runs, with . or an empty entry on PATH", { skip: noShell }, () => {
  const base = tmp();
  const at = path.join(base, ...Array.from({ length: 5 }, (_, i) => `${i}${"d".repeat(219)}`));
  fs.mkdirSync(at, { recursive: true });
  const tga = path.join(at, "shot.tga");
  const made = path.join(base, "shot.tga");
  const r0 = require("child_process").spawnSync(require("../src/program").findProgram("ffmpeg"), ["-v", "error", "-f", "lavfi", "-i", "color=c=red:s=32x16", "-frames:v", "1", "-update", "1", made]);
  assert.equal(r0.status, 0, String(r0.stderr));
  fs.renameSync(made, tga);
  assert.ok(Buffer.byteLength(tga) > 1023);
  const ran = path.join(base, "ran.log");
  for (const name of ["ffmpeg", "ffprobe"]) fs.writeFileSync(path.join(at, name), `#!/bin/sh\necho ${name} >> '${ran}'\nexit 1\n`, { mode: 0o755 });
  const real = path.dirname(require("../src/program").findProgram("ffmpeg"));
  const read = `const f = require(${JSON.stringify(path.join(__dirname, "..", "src", "ffmpeg.js"))}); const px = f.readPixels(${JSON.stringify(tga)}, 8); process.stdout.write(px.width + "x" + px.height);`;
  for (const PATH of [`.:${real}`, `:${real}`]) {
    const r = require("child_process").spawnSync(process.execPath, ["-e", read], { encoding: "utf8", timeout: 60_000, env: { ...process.env, PATH, LAUNCH_FILM_FFMPEG: "", LAUNCH_FILM_FFPROBE: "" } });
    assert.equal(r.status, 0, `${PATH}: ${r.stderr}`);
    assert.equal(r.stdout, "8x4", PATH);
  }
  assert.ok(!fs.existsSync(ran), `ran: ${fs.existsSync(ran) && fs.readFileSync(ran, "utf8")}`);
});

// With LAUNCH_FILM_CONFINE set, what a film.json names is handed to ffprobe
// and ffmpeg at the place it was found at, and what they say of it names it
// as the film.json does. image2, which picks its decoder by a name's ending,
// is given the name where the place ends otherwise. This ffprobe and this
// ffmpeg say what they are given and fail.
test("with LAUNCH_FILM_CONFINE set, a file a film.json names is opened at its real place and told of by its name", { skip: process.platform === "win32" && "links need rights on Windows" }, () => {
  const base = tmp();
  const film = path.join(base, "film");
  // macOS takes no path of more than 1023 bytes, so there this one is given whole too.
  const mac = process.platform === "darwin";
  const deep = path.join(film, "kept", ...Array.from({ length: mac ? 2 : 5 }, (_, i) => `${i}${"d".repeat(219)}`));
  fs.mkdirSync(deep, { recursive: true });
  const kept = { "shot.png": "\x89PNG\r\n\x1a\n", "look.tga": "a tga", "other": "a tga", "deep.tga": "a tga" };
  for (const [name, text] of Object.entries(kept)) fs.writeFileSync(path.join(name === "deep.tga" ? deep : path.join(film, "kept"), name), text, "latin1");
  const links = { "shot.png": path.join("kept", "shot.png"), "same.tga": path.join("kept", "look.tga"), "other.tga": path.join("kept", "other"), "deep.tga": path.relative(film, path.join(deep, "deep.tga")) };
  for (const [name, to] of Object.entries(links)) fs.symlinkSync(to, path.join(film, name));
  const log = path.join(base, "calls.log");
  const program = path.join(base, "ffprobe");
  fs.writeFileSync(program, `#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = -i ] && at=$2; shift; done\nprintf '%s\\n%s\\n' "$PWD" "$at" >> '${log}'\nprintf '%s: made to fail\\n' "$at" >&2\nexit 1\n`, { mode: 0o755 });
  const steps = `const confine = require(${JSON.stringify(path.join(__dirname, "..", "src", "confine.js"))}), f = require(${JSON.stringify(path.join(__dirname, "..", "src", "ffmpeg.js"))}), path = require("path");
const film = ${JSON.stringify(film)};
const said = ${JSON.stringify(Object.keys(links))}.map((name) => {
  if (confine.outside(film, name, "film.json") !== null) throw new Error(name);
  return f.probe(path.join(film, name), { picture: true }).failed;
});
process.stdout.write(JSON.stringify(said));`;
  const start = fs.realpathSync.native(tmp());
  const real = fs.realpathSync.native(film);
  const given = (setting) => {
    fs.rmSync(log, { force: true });
    const r = require("child_process").spawnSync(process.execPath, ["-e", steps], { cwd: start, encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_CONFINE: setting, LAUNCH_FILM_FFPROBE: program } });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), Object.keys(links).map((name) => `ffprobe failed: ${path.join(film, name)}: made to fail`));
    const lines = fs.readFileSync(log, "utf8").trim().split("\n");
    return Object.keys(links).map((_, i) => [lines[2 * i], lines[2 * i + 1]]);
  };
  assert.deepEqual(given("1"), [[start, path.join(real, links["shot.png"])], [start, path.join(real, links["same.tga"])], [start, path.join(film, "other.tga")], mac ? [start, path.join(real, links["deep.tga"])] : [path.join(real, path.dirname(links["deep.tga"])), "./deep.tga"]]);
  assert.deepEqual(given(""), Object.keys(links).map((name) => [start, path.join(film, name)]));
});

// The lead's conditions for ./<name> (N1): the name always after its ./,
// never bare; the folder only as the cwd ffmpeg starts in, a whole path,
// never on its command line; the same guards as for a whole path, no %
// read as a numbered sequence and no protocol's prefix; the program started
// by its whole path. The verify's hostile names, and one that starts with a
// dash and one with a colon in it, each as a TGA image2 writes and reads
// and a PNG it writes, in a folder past 1023 bytes.
const HOSTILE_NAMES = ["-h", "--help", "%d", "concat:x|y", "file:x", "subfile,,start,0,end,0,,:x", "a\nb", "a‮b", "%%", "*", "?", "$(id)", "movie=x", "a\rb", "-x", "a:b"];
test("a picture past 1023 bytes is handed to ffmpeg as ./ and its name, whatever its name holds, ffmpeg started in its folder by its whole path: none is read as an option, a numbered sequence or a protocol, and each is written and read as that same file", { skip: noShell }, () => {
  const base = tmp();
  const at = path.join(base, ...Array.from({ length: 5 }, (_, i) => `${i}${"d".repeat(219)}`));
  fs.mkdirSync(at, { recursive: true });
  const tools = tmp();
  const log = path.join(tools, "calls.log");
  const recorder = path.join(tools, "recorder.js");
  fs.writeFileSync(recorder, `const [self, real, ...args] = process.argv.slice(2);
require("fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify({ self, cwd: process.cwd(), args }) + "\\n");
const r = require("child_process").spawnSync(real, args, { stdio: "inherit" });
process.exit(r.status === null ? 1 : r.status);
`);
  const { findProgram } = require("../src/program");
  const bin = path.join(tools, "bin");
  fs.mkdirSync(bin);
  // The recorder's own start of the real program is no start of launch-film's.
  for (const name of ["ffmpeg", "ffprobe"]) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nNODE_OPTIONS= exec '${process.execPath}' '${recorder}' "$0" '${findProgram(name)}' "$@"\n`, { mode: 0o755 });
  // What launch-film hands spawn as the program, noted before its files load.
  const spawned = path.join(tools, "spawned.log");
  const hook = path.join(tools, "hook.js");
  fs.writeFileSync(hook, `const cp = require("child_process");
for (const key of ["spawn", "spawnSync"]) {
  const fn = cp[key];
  cp[key] = function (file, ...rest) {
    require("fs").appendFileSync(${JSON.stringify(spawned)}, JSON.stringify(file) + "\\n");
    return fn.call(this, file, ...rest);
  };
}
`);
  const steps = `const f = require(${JSON.stringify(path.join(__dirname, "..", "src", "ffmpeg.js"))});
(async () => {
  const seen = [];
  for (const name of ${JSON.stringify(HOSTILE_NAMES)}) {
    const tga = require("path").join(${JSON.stringify(at)}, name + ".tga");
    await f.mustRun(["-f", "lavfi", "-i", "color=c=red:s=32x16", "-frames:v", "1", "-update", "1", tga], "a TGA");
    const px = f.readPixels(tga, 8);
    await f.writePng(require("path").join(${JSON.stringify(at)}, name + ".png"), { data: px.data, width: px.width, height: px.height });
    seen.push([px.width, px.height, [...px.data.subarray(0, 4)]]);
  }
  process.stdout.write(JSON.stringify(seen));
})().catch((err) => { process.stderr.write(err.message); process.exit(1); });`;
  const r = require("child_process").spawnSync(process.execPath, ["-e", steps], { encoding: "utf8", timeout: 300_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, LAUNCH_FILM_FFMPEG: "", LAUNCH_FILM_FFPROBE: "", NODE_OPTIONS: `${process.env.NODE_OPTIONS || ""} --require ${JSON.stringify(hook)}` } });
  assert.equal(r.status, 0, r.stderr);
  // Each read back as the red picture written, at its own name, and nothing
  // else is there: no name read as an option, a sequence or a protocol.
  const seen = JSON.parse(r.stdout);
  assert.equal(seen.length, HOSTILE_NAMES.length);
  for (const [i, [w, h, [red, green, blue, alpha]]] of seen.entries()) assert.ok(w === 8 && h === 4 && red > 240 && green < 16 && blue < 16 && alpha === 255, `${JSON.stringify(HOSTILE_NAMES[i])}: ${JSON.stringify(seen[i])}`);
  assert.deepEqual(fs.readdirSync(at).sort(), HOSTILE_NAMES.flatMap((name) => [`${name}.tga`, `${name}.png`]).sort());
  // Every run of ffmpeg and ffprobe was started by its whole path, in the
  // picture's folder, with the picture as ./ and its name, and no word on its
  // command line holds the folder.
  // launch-film handed spawn each program by its whole path, the one found.
  const programs = [...new Set(fs.readFileSync(spawned, "utf8").trim().split("\n").map((line) => JSON.parse(line)))].sort();
  assert.deepEqual(programs, [path.join(bin, "ffmpeg"), path.join(bin, "ffprobe")]);
  const calls = fs.readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.ok(calls.length >= HOSTILE_NAMES.length * 4, String(calls.length));
  for (const call of calls) {
    assert.ok(path.isAbsolute(call.self) && path.dirname(call.self) === bin, call.self);
    assert.equal(call.cwd, at);
    assert.ok(!call.args.some((word) => word.includes(at) || word.includes(path.dirname(at))), JSON.stringify(call.args).slice(0, 300));
    const pictures = call.args.filter((word) => /\.(tga|png)$/.test(word));
    assert.equal(pictures.length, 1, JSON.stringify(call.args));
    assert.ok(pictures[0].startsWith("./") && HOSTILE_NAMES.some((name) => pictures[0] === `./${name}.tga` || pictures[0] === `./${name}.png`), pictures[0]);
  }
});

// A picture past 1023 bytes in a folder this user may not enter: ffmpeg is
// started in that folder (forFfmpeg), which fails, and was told of as an
// ffprobe that "could not be started: permission denied".
test("a picture past 1023 bytes in a folder that cannot be entered is told of as that, by its path cut in the middle", { skip: noShell || (process.getuid && process.getuid() === 0 && "root enters every folder") }, () => {
  const base = tmp();
  const at = path.join(base, ...Array.from({ length: 5 }, (_, i) => `${i}${"e".repeat(219)}`));
  fs.mkdirSync(at, { recursive: true });
  const made = path.join(base, "shot.tga");
  const r0 = require("child_process").spawnSync(require("../src/program").findProgram("ffmpeg"), ["-v", "error", "-f", "lavfi", "-i", "color=c=red:s=32x16", "-frames:v", "1", "-update", "1", made]);
  assert.equal(r0.status, 0, String(r0.stderr));
  const tga = path.join(at, "shot.tga");
  fs.renameSync(made, tga);
  fs.chmodSync(at, 0o600);
  try {
    assert.throws(() => readPixels(tga, 8), { message: `the folder of ${saidPath(tga)} cannot be entered: permission denied (EACCES)` });
    assert.ok(saidPath(tga).endsWith("/shot.tga") && saidPath(tga).length <= 300, saidPath(tga));
  } finally {
    fs.chmodSync(at, 0o755);
  }
});

// Windows starts no program in a folder whose whole path takes 259 characters
// or more, and says no more than that there is no such file: check and frames
// told of an ffmpeg that was not there, or ended in Node's stack trace.
test("on Windows ffmpeg is started in a folder whose whole path takes 258 characters, and one of 259 is refused with how much shorter it has to be", async () => {
  const [goes, past] = [258, 259].map((length) => longFolder(tmp(), length));
  const started = (cwd) => runSync(process.execPath, ["-p", "1"], { cwd }).status;
  if (process.platform !== "win32") assert.equal(started(past), 0);
  const system = Object.getOwnPropertyDescriptor(process, "platform");
  Object.defineProperty(process, "platform", { ...system, value: "win32" });
  try {
    assert.equal(started(goes), 0);
    const message = `ffmpeg cannot work in ${saidPath(past)}: Windows starts no program in a folder whose whole path takes more than 258 characters, and the one it would start in there takes 259. Give a folder whose path takes at least 1 fewer`;
    assert.throws(() => started(past), { message });
    // By itself, where what ffmpeg says of a film follows what it was doing.
    await assert.rejects(mustRun(["-f", "null", "-"], "reading the picture", { cwd: past }), { message, short: true });
  } finally {
    Object.defineProperty(process, "platform", system);
  }
});

// Where Windows gives a program up before it joined the program's pipes, each
// of them fails after it, in an error of its own. One with no listener ended
// launch-film in Node's stack trace.
test("a program that cannot be started, and whose pipes fail after it, is told of in a sentence by a run and by an encoder", () => {
  const gone = path.join(tmp(), "gone");
  const steps = `const child_process = require("child_process");
const { spawn } = child_process;
child_process.spawn = (program, args, options) => {
  const child = spawn(program, args, { ...options, cwd: ${JSON.stringify(gone)} });
  for (const pipe of child.stdio) if (pipe) pipe.destroy(Object.assign(new Error("read ENOTCONN"), { code: "ENOTCONN" }));
  return child;
};
const { run, encoder } = require(${JSON.stringify(path.join(__dirname, "..", "src", "ffmpeg.js"))});
run(["-f", "null", "-"]).then(async (r) => {
  const clip = encoder({ output: ${JSON.stringify(path.join(gone, "clip.mp4"))} });
  const said = await clip.write(Buffer.alloc(1)).then(() => clip.end()).catch((err) => err.message);
  console.log(JSON.stringify([r.code, r.stderr, said]));
});`;
  const r = spawnSync(process.execPath, ["-e", steps], { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: process.execPath } });
  assert.equal(r.status, 0, r.stderr);
  const [code, said, encoded] = JSON.parse(r.stdout);
  assert.deepEqual([code, said, encoded], [-1, `spawn ${process.execPath} ENOENT`, `ffmpeg failed: spawn ${process.execPath} ENOENT`]);
});

// A script in ffmpeg's place that leaves a program running, which holds what
// ffmpeg writes to: a sound measured and a clip encoded waited for that
// program's end with their work done.
test("a run of ffmpeg and an encoder end once ffmpeg has, though a program its script left running holds its pipes, with all ffmpeg said", { skip: skip || (process.platform === "win32" && "the stand-in ffmpeg is a shell script"), timeout: 240_000 }, async () => {
  const base = tmp();
  const jpeg = path.join(base, "frame.jpg");
  await mustRun(["-f", "lavfi", "-i", "color=c=red:s=64x48", "-frames:v", "1", jpeg], "a test picture");
  const module = JSON.stringify(path.join(__dirname, "..", "src", "ffmpeg.js"));
  const video = path.join(base, "clip.mp4");
  for (const [what, code, said] of [
    ["run", 'f.run(["-f", "lavfi", "-i", "sine=d=2", "-af", "ebur128", "-f", "null", "-"], { loglevel: "info" }).then((r) => console.log(r.code, /Integrated loudness/.test(r.stderr)))', "0 true"],
    ["encoder", `const e = f.encoder({ output: ${JSON.stringify(video)} }); e.write(require("fs").readFileSync(${JSON.stringify(jpeg)})).then(() => e.end()).then(() => console.log("ended"))`, "ended"],
  ]) {
    const left = path.join(base, `${what}.pid`);
    const program = path.join(base, `${what}-ffmpeg`);
    fs.writeFileSync(program, `#!/bin/sh\ncase "$*" in *-version*) ;; *) sleep 600 & printf %s $! > ${sh(`${left}.part`)}; mv ${sh(`${left}.part`)} ${sh(left)} ;; esac\nexec ${sh(ffmpegPath())} "$@"\n`, { mode: 0o755 });
    const r = spawnSync(process.execPath, ["-e", `const f = require(${module}); ${code}`], { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: program } });
    const pid = await pidIn(left);
    try {
      assert.equal(r.signal, null, `${what}: still there 60 s after its start`);
      assert.equal(r.stdout.trim(), said, r.stderr);
      assert.ok(alive(pid), "the program left running holds them still");
    } finally {
      end(pid);
    }
  }
  assert.equal(probe(video).width, 64);
});

// The ffmpeg.exe that Chocolatey puts on PATH only starts the real one, which
// encoded on where Windows ended the first alone. A script plays that one here,
// and another the taskkill that ends both.
test("on Windows an ffmpeg that only starts another is ended with that one, as a clip is given up and as a run takes too long, and one that has ended is left alone", { skip: process.platform === "win32" && "the stand-ins are shell scripts", timeout: 60_000 }, async () => {
  const dir = tmp();
  const [bin, program, second, asked] = ["bin", "ffmpeg", "second.pid", "asked.log"].map((name) => path.join(dir, name));
  fs.mkdirSync(bin);
  fs.writeFileSync(program, `#!/bin/sh\nsleep 600 &\nprintf %s $! > ${sh(`${second}.part`)}\nmv ${sh(`${second}.part`)} ${sh(second)}\nwait\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "taskkill.exe"), `#!/bin/sh\necho "$*" >> ${sh(asked)}\nkill -9 "$2" "$(cat ${sh(second)})"\n`, { mode: 0o755 });
  const system = Object.getOwnPropertyDescriptor(process, "platform");
  const saved = [process.env.PATH, process.env.LAUNCH_FILM_FFMPEG];
  const started = [];
  // One that was sent a signal takes a moment to be gone.
  const ended = async (pid) => {
    for (let i = 0; i < 250 && alive(pid); i++) await new Promise((resolve) => setTimeout(resolve, 20));
    return !alive(pid);
  };
  Object.defineProperty(process, "platform", { ...system, value: "win32" });
  process.env.PATH = `${bin}${path.delimiter}${saved[0]}`;
  process.env.LAUNCH_FILM_FFMPEG = program;
  try {
    const clip = encoder({ output: path.join(dir, "clip.mp4") });
    started.push(await pidIn(second));
    clip.kill();
    await assert.rejects(clip.end());
    assert.ok(await ended(started[0]), "a clip given up");
    clip.kill();
    fs.rmSync(second);
    const late = run(["-f", "null", "-"], { timeout: 2000 });
    started.push(await pidIn(second));
    assert.match((await late).stderr, /it took longer than 2 s/);
    assert.ok(await ended(started[1]), "a run that takes too long");
    assert.match(fs.readFileSync(asked, "utf8"), /^\/pid \d+ \/T \/F\n\/pid \d+ \/T \/F\n$/);
  } finally {
    Object.defineProperty(process, "platform", system);
    ["PATH", "LAUNCH_FILM_FFMPEG"].forEach((name, i) => (saved[i] === undefined ? delete process.env[name] : (process.env[name] = saved[i])));
    started.forEach((pid) => end(pid));
  }
});

// The second launch-film waits for what a program left running says can end
// while launch-film is busy: what came in meanwhile is read before its pipes
// are let go of.
test("what a program an ffmpeg's script left running says is told, though launch-film is busy as the wait for it ends", { skip: process.platform === "win32" && "the stand-in ffmpeg is a shell script", timeout: 120_000 }, async () => {
  const base = tmp();
  const { left, leaves, busy } = lateWords(base, "disk is full");
  const program = path.join(base, "ffmpeg");
  fs.writeFileSync(program, `#!/bin/sh\ncase "$*" in *-version*) echo 'ffmpeg version 8.0'; exit 0 ;; esac\n${leaves}\nexit 1\n`, { mode: 0o755 });
  const module = JSON.stringify(path.join(__dirname, "..", "src", "ffmpeg.js"));
  const r = spawnSync(process.execPath, ["-e", `require(${module}).run(["-f", "null", "-"]).then((r) => console.log(r.code, r.stderr.trim()));\n${busy}`], { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: program } });
  end(await pidIn(left));
  assert.equal(r.stdout, "1 disk is full\n", r.stderr);
});
