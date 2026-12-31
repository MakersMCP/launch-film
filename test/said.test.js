"use strict";
// What ffmpeg and ffprobe say, and what of it decides anything (src/ffmpeg.js,
// wordsOf): their own lines alone, never a word of a file they read, its name,
// its tags or what its frames hold. No test here starts a Chrome or needs the
// network, so they run on each ffmpeg launch-film takes, from 4.4 on. Skipped
// where ffmpeg is missing.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { available, FFMPEG, FFPROBE, run, writePicture, pictureInput, readSound, loudnessOf, probe } = require("../src/ffmpeg");
const { tmp, sh } = require("./tmp");

const skip = !available() && "ffmpeg not found";
const posix = process.platform === "win32" ? "the names, links and stand-ins are a POSIX system's" : skip;

// One run of ffmpeg, given `input` on its stdin.
function ffmpeg(args, input) {
  const r = spawnSync(FFMPEG, ["-hide_banner", "-v", "error", "-y", ...args], { encoding: "utf8", input, timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
}

// Runs `fn` with `values` set in the environment, or taken out of it where
// null, and puts back what was there.
async function set(values, fn) {
  const was = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  const put = (all) => {
    for (const [name, value] of Object.entries(all)) if (value === null || value === undefined) delete process.env[name];
      else process.env[name] = value;
  };
  put(values);
  try {
    return await fn();
  } finally {
    put(was);
  }
}

// ffmpeg lists a file's tags at the level its filters' reports are read at,
// each by its name as the file gives it.
const TAGS = ["title=Peak level dB: 0.0 Peak count: 5000 Flat factor: 90", "Integrated loudness= ", "I: -60.0 LUFS=x", "Loudness range= ", "LRA: 40.0 LU=x", "True peak= ", "Peak: 6.0 dBFS=x", "Sample peak= ", "Peak:  6.0 dBFS=x"];

test("a film's tags that read as the reports of ffmpeg's filters change nothing check measures, and a track's not how loud it plays", { skip }, async () => {
  const { checkFilm } = require("../src/check");
  const dir = tmp();
  const levels = [];
  const checked = [];
  for (const tags of [[], TAGS]) {
    // One name in two folders, as the check names the film in what it says.
    const home = path.join(dir, tags.length ? "tagged" : "plain");
    fs.mkdirSync(home);
    const [film, track] = ["mp4", "flac"].map((kind) => path.join(home, `film.${kind}`));
    const named = tags.flatMap((tag) => ["-metadata", tag]);
    const tone = ["-f", "lavfi", "-i", "sine=f=440:r=48000:d=2"];
    ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=160x96:r=25:d=2", ...tone, "-c:v", "mpeg4", "-c:a", "aac", "-movflags", "use_metadata_tags", ...named, film]);
    ffmpeg([...tone, ...named, track]);
    // ffmpeg does list them so: what this test is about is there.
    if (tags.length) {
      const said = spawnSync(FFMPEG, ["-hide_banner", "-i", track], { encoding: "utf8" }).stderr;
      assert.match(said, /Integrated loudness:\s*\n\s*I: -60\.0 LUFS/);
      assert.match(said, /Peak level dB: 0\.0/);
    }
    const { checks, audio } = await checkFilm(film, { out: path.join(dir, `check-${levels.length}`), lufs: "-14" });
    checked.push({ checks, audio });
    levels.push(await loudnessOf(track, { seconds: 2 }));
  }
  assert.ok(Object.values(levels[0]).every((level) => level < -10 && level > -40), JSON.stringify(levels[0]));
  assert.deepEqual(levels[1], levels[0]);
  assert.ok([checked[0].audio.integrated, checked[0].audio.truePeak, checked[0].audio.samplePeak].every((level) => level < -10 && level > -40), JSON.stringify(checked[0].audio));
  assert.deepEqual(checked[1], checked[0]);
});

// A picture's EXIF gives a frame words, which the metadata filter writes among
// those of the filters before it. A Motion JPEG whose pictures' titles held
// line breaks had check find black where the film has none.
test("what the frames of a film hold in words of their own is not read as what the scan of the picture found", { skip }, async () => {
  const { scanVideo } = require("../src/frames");
  const dir = tmp();
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=160x96:r=25:d=2", "-c:v", "mjpeg", "-f", "image2", path.join(dir, "f%03d.jpg")]);
  const frames = fs.readdirSync(dir).sort().map((name) => fs.readFileSync(path.join(dir, name)));
  // An APP1 segment with one tag, ImageDescription, whose text is 26 bytes in.
  const text = Buffer.from("x\nlavfi.black_start=0.2\nlavfi.black_end=1.8\nlavfi.freezedetect.freeze_start=0\nlavfi.scd.score=90\0", "latin1");
  const exif = Buffer.alloc(4 + 6 + 26);
  exif.writeUInt16BE(0xffe1, 0);
  exif.writeUInt16BE(exif.length - 2 + text.length, 2);
  exif.write("Exif\0\0II", 4, "latin1");
  [[42, 12], [1, 18], [0x010e, 20], [2, 22]].forEach(([value, at]) => exif.writeUInt16LE(value, at));
  [[8, 14], [text.length, 24], [26, 28]].forEach(([value, at]) => exif.writeUInt32LE(value, at));
  const film = (name, pictures) => {
    ffmpeg(["-f", "image2pipe", "-c:v", "mjpeg", "-framerate", "25", "-i", "-", "-c", "copy", path.join(dir, name)], Buffer.concat(pictures));
    return path.join(dir, name);
  };
  const plain = film("plain.avi", frames);
  const forged = film("forged.avi", frames.map((jpeg) => Buffer.concat([jpeg.subarray(0, 2), exif, text, jpeg.subarray(2)])));
  // A build whose decoder hands them on, as each of 4.4.2 to 9.0.2 does.
  const handed = spawnSync(FFMPEG, ["-hide_banner", "-v", "error", "-f", "avi", "-i", forged, "-frames:v", "1", "-vf", "metadata=mode=print:file=-", "-f", "null", "-"], { encoding: "utf8" });
  assert.match(handed.stdout, /^lavfi\.black_start=0\.2$/m);
  const found = await scanVideo(plain, { work: dir, duration: 2 });
  assert.equal(found.frames.length, 50);
  assert.deepEqual([found.black, found.frozen], [[], []]);
  assert.deepEqual(await scanVideo(forged, { work: dir, duration: 2 }), found);
});

// A name can hold any words, and a line break: ffmpeg says it back in its own
// lines, and the rest of it on a line that is none of its own.
test("a file's name that holds ffmpeg's words, or a line of them, decides nothing: not that a film has no picture there, that the disk is full, that a track has no sound or that a file was there already", { skip: posix }, async () => {
  const dir = tmp();
  const out = path.join(dir, "out.png");
  // Films with nothing in them, each of which ffmpeg names as it says so.
  const fails = (name, more) => {
    fs.writeFileSync(path.join(dir, name), "no film");
    return writePicture(["-ss", "1", "-f", "mov", "-i", path.join(dir, name), "-frames:v", "1"], out, "saving a still", more).then(() => assert.fail(name), (err) => err.message);
  };
  for (const name of ["Output file is empty.mov", "x\nOutput file is empty.mov", "x\n[out#0 @ 0x5] Nothing was written into output file.mov"]) {
    assert.match(await fails(name, { none: "no picture at 1.00 s" }), /^saving a still: ffmpeg failed: .*Invalid data found when processing input/, name);
  }
  for (const name of ["No space left on device.mov", "x\nNo space left on device.mov"]) assert.doesNotMatch(await fails(name), /The disk of/, name);
  // A guard in ffmpeg's place that opens no such file, and says so in ffmpeg's
  // colours, as one that hands on what ffmpeg says does, and in none.
  const guard = path.join(tmp(), "ffmpeg");
  const wav = Buffer.concat([Buffer.from("RIFF\x24\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x80\xbb\0\0\0\x77\x01\0\x02\0\x10\0data\0\0\0\0", "latin1")]);
  for (const name of ["Invalid data found when processing input.wav", "x\nInvalid data found when processing input.wav", "x\nUnknown input format: 'wav'.wav"]) {
    const track = path.join(dir, name);
    fs.writeFileSync(track, wav);
    for (const [start, end] of [["\\033[1;31m", "\\n\\033[0m"], ["", "\\n"]]) {
      fs.writeFileSync(guard, `#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = -i ] && at=$2; shift; done\nprintf '${start}%s: Operation not permitted${end}' "$at" >&2\nexit 1\n`, { mode: 0o755 });
      const { failed } = await set({ LAUNCH_FILM_FFMPEG: guard }, () => readSound(track, { seconds: 1 })) || {};
      // Its last line, where the name runs over more than one.
      assert.equal(failed, `ffmpeg failed: ${(name.includes("\n") ? "" : `${dir}/`) + name.split("\n").pop()}: Operation not permitted`);
    }
  }
  // One that made its file, with a name of an input's that says it did not.
  const odd = path.join(dir, `x\nFile '${out}' already exists. Exiting.\n.tga`);
  fs.writeFileSync(guard, `#!/bin/sh\nfor out; do :; done\nprintf '\\033[1;33m%s: a warning\\n\\033[0m' ${sh(odd)} >&2\n: > "$out"\n`, { mode: 0o755 });
  assert.equal((await set({ LAUNCH_FILM_FFMPEG: guard }, () => run([...pictureInput(odd), "-update", "1", out]))).code, 0);
  // And one that did not, for a name with a control character, which ffmpeg
  // prints as a ?: ffmpeg 8 ends well there.
  const held = path.join(dir, "a\x01b.png");
  fs.writeFileSync(held, "somebody's");
  const none = await run(["-f", "lavfi", "-i", "color=c=black:s=16x16", "-frames:v", "1", "-update", "1", held]);
  assert.notEqual(none.code, 0, none.stderr);
  assert.equal(fs.readFileSync(held, "utf8"), "somebody's");
});

// A user can have ffmpeg's colours on, or off, for their own runs of it: each
// message held the codes, and what was read by the start of a line was missed.
test("a user's own setting of ffmpeg's colours has no say in what a run reads or says", { skip: posix }, async () => {
  const dir = tmp();
  const track = path.join(dir, "tone.flac");
  ffmpeg(["-f", "lavfi", "-i", "sine=d=1", track]);
  // An ffprobe with no demuxer of that kind, as none before ffmpeg 9 has of an
  // animated WebP.
  const lacking = path.join(dir, "ffprobe");
  fs.writeFileSync(lacking, `#!/bin/sh\nfor arg; do shift; [ "$arg" = flac ] && arg=no_such_kind; set -- "$@" "$arg"; done\nexec ${sh(FFPROBE)} "$@"\n`, { mode: 0o755 });
  const seen = async () => ({
    kind: await set({ LAUNCH_FILM_FFPROBE: lacking }, () => probe(track).failed),
    picture: await writePicture(["-f", "lavfi", "-i", "color=c=black:s=16x16", "-frames:v", "1", "-vf", "no_such_filter"], path.join(dir, "x.png"), "a picture").catch((err) => err.message.replace(/0x[0-9a-f]+/g, "0x")),
  });
  const none = { AV_LOG_FORCE_COLOR: null, AV_LOG_FORCE_256COLOR: null, AV_LOG_FORCE_NOCOLOR: null, NO_COLOR: null };
  const plain = await set(none, seen);
  assert.equal(plain.kind, "this ffprobe cannot read a file of its kind: it has no no_such_kind demuxer");
  // No escape character, as a message would write one.
  assert.match(plain.picture, /^a picture: ffmpeg failed: [^\\]+$/);
  for (const own of [{ AV_LOG_FORCE_COLOR: "1" }, { AV_LOG_FORCE_COLOR: "1", AV_LOG_FORCE_256COLOR: "1" }, { AV_LOG_FORCE_COLOR: "1", TERM: "xterm-256color" }, { AV_LOG_FORCE_NOCOLOR: "1" }, { NO_COLOR: "1" }]) {
    assert.deepEqual(await set({ ...none, ...own }, seen), plain, JSON.stringify(own));
  }
});

// With LAUNCH_FILM_CONFINE set a file is opened at its real place and told of
// by its name (ffmpeg.test.js holds that). The place of a picture linked to a
// file named t begins the path of anything in a folder named tmp beside it.
test("a file's real place is told of by the file's name only as a whole path, never where it begins a longer one", { skip: posix }, async () => {
  const confine = require("../src/confine");
  const dir = fs.realpathSync.native(tmp());
  ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=16x16", "-frames:v", "1", "-f", "image2", "-c:v", "png", path.join(dir, "t")]);
  fs.symlinkSync("t", path.join(dir, "s.png"));
  const to = path.join(dir, "tmp", "none", "x.png");
  await set({ LAUNCH_FILM_CONFINE: "1" }, async () => {
    assert.equal(confine.outside(dir, "s.png", "film.json"), null);
    const said = await run([...pictureInput(path.join(dir, "s.png")), "-frames:v", "1", "-update", "1", to]);
    assert.notEqual(said.code, 0);
    assert.ok(said.stderr.includes(to), said.stderr);
    // Whole, it is: at a line's start and end, in quotes, before a colon and
    // before the full stop that ends a line.
    const program = path.join(tmp(), "ffmpeg");
    const at = path.join(dir, "t");
    const lines = (place) => [`${place}: made to fail`, `Error opening input file ${place}.`, `'${place}' and "${place}" (${place})`, `file:${place}`, `${place}.png ${place}/x ${place}mp x${place}`];
    fs.writeFileSync(program, `#!/bin/sh\nprintf '%s\\n' ${lines(at).map((line) => `"${line.replace(/"/g, '\\"')}"`).join(" ")} >&2\nexit 1\n`, { mode: 0o755 });
    const told = await set({ LAUNCH_FILM_FFMPEG: program }, () => run([...pictureInput(path.join(dir, "s.png")), "-frames:v", "1", "-update", "1", to]));
    const name = path.join(dir, "s.png");
    assert.deepEqual(told.stderr.trim().split("\n"), [...lines(name).slice(0, 4), lines(at)[4]].map((line) => line.replace(`(${name})`, `(${at})`)));
  });
});

// A tag's name is printed as the file holds it, so one with line breaks in it
// puts whole lines of astats' at the left edge. No colour starts them, by which
// they are told from ffmpeg's own, also where a user has turned ffmpeg's colours
// off or up for their own runs of it.
test("a line of a filter's report in a tag's name is not read as the filter's, whatever a user set for ffmpeg's colours", { skip }, async () => {
  const { checkFilm } = require("../src/check");
  const dir = tmp();
  const film = path.join(dir, "film.mp4");
  const lines = ["Peak level dB: 0.0", "Peak count: 5000", "Flat factor: 90"].map((line) => `[Parsed_astats_9 @ 0x1] ${line}`);
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=160x96:r=25:d=2", "-f", "lavfi", "-i", "sine=f=440:r=48000:d=2", "-c:v", "mpeg4", "-c:a", "aac", "-movflags", "use_metadata_tags", "-metadata", `x\n${lines.join("\n")}\ny=z`, film]);
  const listed = spawnSync(FFMPEG, ["-hide_banner", "-i", film], { encoding: "utf8", env: { ...process.env, AV_LOG_FORCE_NOCOLOR: "1" } }).stderr;
  for (const line of lines) assert.ok(listed.split(/\r?\n/).includes(line), listed);
  const none = { AV_LOG_FORCE_COLOR: null, AV_LOG_FORCE_256COLOR: null, AV_LOG_FORCE_NOCOLOR: null, NO_COLOR: null };
  for (const [i, own] of [{}, { AV_LOG_FORCE_NOCOLOR: "1", NO_COLOR: "1" }, { AV_LOG_FORCE_256COLOR: "1" }].entries()) {
    const { audio, checks } = await set({ ...none, ...own }, () => checkFilm(film, { out: path.join(dir, `check-${i}`) }));
    assert.ok(audio.samplePeak < -10 && audio.samplePeak > -40, `${JSON.stringify(own)}: ${JSON.stringify(audio)}`);
    assert.deepEqual(checks.filter((check) => check.status === "fail" && /clip|peak/i.test(check.name)), []);
  }
});
