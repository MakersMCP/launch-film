"use strict";
// check measures films that ffmpeg makes here: skipped when ffmpeg is
// missing. The rules and readers are tested without it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { available, FFMPEG, mustRun, probe, readPixels } = require("../src/ffmpeg");
const { checkFilm, parseExpect, parseSeconds, parseAllow, judgeStretches } = require("../src/check");
const { readCues } = require("../src/cues");
const { detectCuts, givenCuts, readTimeline, saveFrames, grabFrames } = require("../src/frames");
const draw = require("../src/draw");
const { cut } = require("../src/params");

const skip = !available() ? "ffmpeg not found" : false;
const { tmp, longFolder, preload, sh } = require("./tmp");
const status = (r, name) => (r.checks.find((c) => c.name === name) || {}).status;
const root = path.join(__dirname, "..");

// ffmpeg 4.4 (Ubuntu 22.04's) takes only info and verbose for ebur128's
// framelog, and refuses the whole filter for any other value. The value it
// refuses is put together here, so this file does not hold it.
const REFUSED = ["framelog", "quiet"].join("=");
const REFUSED_PATTERN = new RegExp(["framelog", "\\s*=\\s*", "quiet"].join(""));

// A stand-in for ffmpeg: a line of sh that may answer for it first (it
// sees the arguments as "$@"), then the ffmpeg the tests run. launch-film
// reads LAUNCH_FILM_FFMPEG from its own environment as it starts ffmpeg, so
// the stand-in is given to a CLI run of its own.
function standIn(dir, line) {
  const file = path.join(dir, "ffmpeg");
  const real = process.env.LAUNCH_FILM_FFMPEG || "ffmpeg";
  fs.writeFileSync(file, `#!/bin/sh\n${line}\nexec '${real.replace(/'/g, "'\\''")}' "$@"\n`, { mode: 0o755 });
  return file;
}
const cli = (args, env = {}) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 180_000, env: { ...process.env, ...env } });
const noShell = process.platform === "win32" ? "the stand-in ffmpeg is a shell script" : skip;

// A small film with what check looks for: cuts at 2, 3, 6 and 9 s, black
// from 2 to 3 s, a still picture from 6 to 9 s, silence from 4 to 6 s.
async function film(dir, { name = "film.mp4", gain = 1, audio = true, codec = ["-c:a", "aac", "-b:a", "128k"] } = {}) {
  const file = path.join(dir, name);
  const v = ["testsrc2=s=320x180:r=30:d=2", "color=c=black:s=320x180:r=30:d=1", "testsrc=s=320x180:r=30:d=3", "smptebars=s=320x180:r=30:d=3", "testsrc2=s=320x180:r=30:d=3,hue=h=90"];
  const a = ["sine=f=440:r=48000:d=4", "anullsrc=r=48000:cl=mono:d=2", `sine=f=880:r=48000:d=6,volume=${gain}`];
  const inputs = [...v, ...(audio ? a : [])].flatMap((s) => ["-f", "lavfi", "-i", s]);
  const graph = `[0:v][1:v][2:v][3:v][4:v]concat=n=5:v=1:a=0[v]${audio ? ";[5:a][6:a][7:a]concat=n=3:v=0:a=1,aformat=channel_layouts=stereo[a]" : ""}`;
  await mustRun([...inputs, "-filter_complex", graph, "-map", "[v]", ...(audio ? ["-map", "[a]", ...codec] : []), "-c:v", "libx264", "-pix_fmt", "yuv420p", file], "making a test film");
  return file;
}

// Beats every half second at 30 fps, moved by `shift` frames.
function cues(dir, shift = 0) {
  const file = path.join(dir, `cues-${shift}.json`);
  const beats = Array.from({ length: 24 }, (_, i) => i * 15 + shift);
  fs.writeFileSync(file, JSON.stringify({ fps: 30, beats, bars: beats.filter((_, i) => i % 4 === 0), hits: [270 + shift], frames: 360, bpm: 120 }));
  return file;
}

test("the options read as they are written", () => {
  assert.deepEqual(parseExpect("1920x1080@30"), { width: 1920, height: 1080, fps: 30 });
  assert.deepEqual(parseExpect("1080x1920"), { width: 1080, height: 1920, fps: null });
  assert.deepEqual(parseExpect("@29.97"), { width: null, height: null, fps: 29.97 });
  assert.throws(() => parseExpect("big"), /should look like 1920x1080@30/);
  assert.deepEqual(parseSeconds("30"), { min: 29.5, max: 30.5, text: "30 s, give or take 0.5" });
  assert.deepEqual(parseSeconds("28-32"), { min: 28, max: 32, text: "28 to 32 s" });
  assert.throws(() => parseSeconds("thirty"), /a length like 30/);
  assert.deepEqual(parseAllow("27-30, 0-0.5"), [{ from: 27, to: 30 }, { from: 0, to: 0.5 }]);
  assert.throws(() => parseAllow("27"), /a stretch in seconds/);
});

test("cues.json is read in seconds, and a broken one says what is wrong", () => {
  const dir = tmp();
  const c = readCues(cues(dir));
  assert.equal(c.fps, 30);
  assert.equal(c.beats[1], 0.5);
  assert.deepEqual(c.hits, [9]);
  assert.equal(c.seconds, 12);
  const bad = path.join(dir, "bad.json");
  fs.writeFileSync(bad, JSON.stringify({ beats: [0, "x"] }));
  assert.throws(() => readCues(bad), /"fps" must be.*"beats" must be a list of frame numbers/);
});

test("stretches: the ends and short holds pass, long ones warn, a film mostly black fails", () => {
  const frame = 0.05;
  const s = (from, to) => ({ from, to, seconds: to - from });
  assert.equal(judgeStretches("black", [s(0, 0.8), s(28.5, 30)], 30, [], frame).status, "pass");
  assert.equal(judgeStretches("still", [s(12, 13.5), s(25, 30)], 30, [], frame).status, "pass");
  assert.equal(judgeStretches("still", [s(12, 15)], 30, [], frame).status, "warn");
  assert.equal(judgeStretches("still", [s(12, 15)], 30, [{ from: 11.5, to: 15.5 }], frame).stretches[0].verdict, "meant");
  assert.equal(judgeStretches("black", [s(5, 22)], 30, [], frame).status, "fail");
  // A film of slides is still on purpose: it warns, never fails.
  assert.equal(judgeStretches("still", [s(1, 9), s(10, 18), s(19, 27)], 30, [], frame).status, "warn");
  assert.equal(judgeStretches("silence", [s(0, 30)], 30, [], frame).status, "fail");
});

test("hard cuts and soft changes are told apart in the frames' differences", () => {
  const frames = [];
  const at = (i) => +(i / 25).toFixed(3);
  for (let i = 0; i < 100; i++) frames.push({ t: at(i), score: 0.2, mafd: 0.3 });
  // A hard cut at frame 30.
  frames[30].score = 42;
  // A still stretch, then a crossfade from frame 60.
  for (let i = 55; i < 60; i++) frames[i].mafd = 0;
  for (let i = 60; i < 70; i++) frames[i].mafd = 1.2;
  const found = detectCuts(frames);
  assert.deepEqual(found.map((c) => [c.at, c.hard]), [[1.2, true], [2.4, false]]);
});

test("cuts can be given as seconds, as frames or as a timeline", () => {
  const dir = tmp();
  assert.deepEqual(givenCuts("0, 3.2,7.5"), [0, 3.2, 7.5]);
  const frames = path.join(dir, "cuts.json");
  fs.writeFileSync(frames, JSON.stringify({ fps: 25, cuts: [0, 50, 125] }));
  assert.deepEqual(givenCuts(frames), [0, 2, 5]);
  const timeline = path.join(dir, "film.timeline.json");
  fs.writeFileSync(timeline, JSON.stringify({ clips: [{ start: 0 }, { start: 3.871 }] }));
  assert.deepEqual(givenCuts(timeline), [0, 3.871]);
  assert.throws(() => givenCuts("soon"), /not a list of seconds or a file/);
});

// launch-film's verify: a file of cuts or a cues.json that is no JSON was
// refused with JSON.parse's own words, which quote the text where it broke,
// so a file of cuts that held a token printed "token=SECRE" (kit lessons
// 3.25). The refusal names the file and the place it breaks, and nothing of
// what it holds.
test("a file of cuts or a cues.json that is no JSON is refused by the place it breaks, quoting none of it", () => {
  const dir = tmp();
  const secret = "token=SECRET-0f3a9c";
  const cuts = path.join(dir, "cuts.txt");
  fs.writeFileSync(cuts, `${secret}\n`);
  assert.throws(() => givenCuts(cuts), { message: `${cuts} is not JSON: it breaks at line 1, column 2` });
  const cues = path.join(dir, "cues.json");
  fs.writeFileSync(cues, `{"fps": 25, "beats": [0, 25,\n  ${secret}]}`);
  assert.throws(() => readCues(cues), { message: `${cues} is not JSON: it breaks at line 2, column 4` });
  const cut = path.join(dir, "cut-short.json");
  fs.writeFileSync(cut, `{"fps": 25, "cuts": [0, 50`);
  assert.throws(() => givenCuts(cut), { message: `${cut} is not JSON: it ends before its JSON does` });
  for (const file of [cuts, cues, cut]) {
    for (const read of [givenCuts, readCues]) {
      try {
        read(file);
      } catch (err) {
        assert.doesNotMatch(err.message, /SECRE|token|\[0, 50/, err.message);
      }
    }
  }
});

// The parameters can give the cuts as a list of numbers, which are seconds
// and never a file's name: a list written out as text could name a file of
// cuts that is there, as "3.2,7.5" here.
test("cuts given as a list of numbers are those seconds, also where a file is named as their text", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "3.2,7.5"), JSON.stringify([1, 2, 3]));
  const read = (cuts) => inChild(`process.stdout.write(JSON.stringify(require(${JSON.stringify(path.join(root, "src", "frames.js"))}).givenCuts(${JSON.stringify(cuts)})))`, dir);
  assert.deepEqual(read("3.2,7.5"), [1, 2, 3]);
  assert.deepEqual(read([3.2, 7.5]), [3.2, 7.5]);
});

// What `code` writes to its output, read as JSON, run in a process of its
// own that has 20 s to end and is killed outright then: a read that waits
// on a pipe holds that process, not the one the tests run in.
function inChild(code, cwd = root) {
  const r = spawnSync(process.execPath, ["-e", code], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL", cwd });
  assert.equal(r.signal, null, `it did not end in 20 s: ${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
// What a call of `fn` of src/<lib>.js with `file` gives, in such a process
// started in `cwd` after `first`, code of its own: { gave } with what it
// returned, or { threw } with its message.
const inChildOf = (lib, fn, file, { cwd = root, first = "" } = {}) => inChild(`${first}
let said;
try { said = { gave: require(${JSON.stringify(path.join(root, "src", `${lib}.js`))}).${fn}(${JSON.stringify(file)}) }; }
catch (err) { said = { threw: err.message } }
process.stdout.write(JSON.stringify(said));`, cwd);
// A file at `file` that is a pipe, then one that is a link to a device: what
// `fn` of src/<lib>.js gives for each, given `arg`, in a process of its own.
function pipeAndDevice(lib, fn, file, arg = file) {
  assert.equal(spawnSync("mkfifo", [file]).status, 0);
  const pipe = inChildOf(lib, fn, arg);
  fs.rmSync(file);
  fs.symlinkSync("/dev/null", file);
  const device = inChildOf(lib, fn, arg);
  fs.rmSync(file);
  return [pipe, device];
}

// --cues and --cuts are read only as files of at most 16 MB and 1 MB, and a
// timeline beside the film as one of at most 1 MB, which is passed over
// otherwise, as one that is not there is (cues.js and frames.js). 0.3.4 read
// each whole; a pipe given as cues, or as the timeline, held the check for
// good. --cuts reads as a file only a regular file of its name, as 0.3.4
// did, so a pipe or a device given there is read as seconds, which it is
// not.
test("a cues file or a file of cuts larger than its bound is refused by the bound, a pipe or a link to a device as cues by what it is and as cuts as no seconds, and such a timeline is passed over", { skip: process.platform === "win32" && "pipes" }, () => {
  const dir = tmp();
  const MB = 1024 * 1024;
  const cuesFile = path.join(dir, "cues.json");
  fs.writeFileSync(cuesFile, "");
  fs.truncateSync(cuesFile, 16 * MB + 1);
  assert.throws(() => readCues(cuesFile), { message: `launch-film takes a file here only up to 16 MB, and ${cuesFile} is larger` });
  fs.rmSync(cuesFile);
  assert.deepEqual(pipeAndDevice("cues", "readCues", cuesFile), [{ threw: `${cuesFile} is a pipe, not a file` }, { threw: `${cuesFile} is a device, not a file` }]);
  // A list of seconds, as a file of cuts holds, one byte past the bound.
  const cutsFile = path.join(dir, "cuts.json");
  fs.writeFileSync(cutsFile, JSON.stringify([0, 3.2, 7.5]).padEnd(MB + 1));
  assert.throws(() => givenCuts(cutsFile), { message: `launch-film takes a file here only up to 1 MB, and ${cutsFile} is larger` });
  fs.rmSync(cutsFile);
  const noSeconds = { threw: `--cuts "${cutsFile}" is not a list of seconds or a file` };
  assert.deepEqual(pipeAndDevice("frames", "givenCuts", cutsFile), [noSeconds, noSeconds]);
  // A launch-film timeline beside the film, one byte past the bound.
  const timeline = path.join(dir, "film.timeline.json");
  fs.writeFileSync(timeline, JSON.stringify({ clips: [{ start: 0 }, { start: 3.871 }] }).padEnd(MB + 1));
  assert.equal(readTimeline(path.join(dir, "film.mp4")), null);
  fs.truncateSync(timeline, MB);
  assert.deepEqual(readTimeline(path.join(dir, "film.mp4")), [{ start: 0 }, { start: 3.871 }]);
  fs.rmSync(timeline);
  assert.deepEqual(pipeAndDevice("frames", "readTimeline", timeline, path.join(dir, "film.mp4")).map((said) => said.gave), [null, null]);
});

// A path the system opens no file by, as one with a name too long for the
// disk, was told as one that is not there is. A long list of seconds with a
// slip in it is such a path too, so the words fit both.
test("a cuts text that is no list of seconds is told as too long for a file's path where it is that, and as neither a list nor a file elsewhere", { skip: process.platform === "win32" && "Windows gives such a path another code" }, () => {
  const { cut } = require("../src/params");
  const dir = fs.realpathSync.native(tmp());
  const name = path.join(dir, `${"c".repeat(300)}.json`);
  const whole = path.join(dir, ...Array(30).fill("c".repeat(200)), "cuts.json");
  const slip = `${Array.from({ length: 80 }, (none, i) => (i * 1.5).toFixed(1)).join(",")},12O.5`;
  for (const long of [name, whole, slip]) {
    assert.throws(() => givenCuts(long), { message: `--cuts "${cut(long)}" is not a list of seconds, and as a file's path it is longer than the system takes: give seconds such as 3.2,7.5, or a file with a shorter path` });
  }
  for (const other of [path.join(dir, "no.json"), "3.2,7,5s"]) assert.throws(() => givenCuts(other), { message: `--cuts "${other}" is not a list of seconds or a file` });
  // Without the user name and the password of a share's address.
  assert.throws(() => givenCuts("//ann:PLANTED@files.example/x.json"), { message: '--cuts "//...@files.example/x.json" is not a list of seconds or a file' });
});

// --cuts is read as a file only where a regular file has its name, links
// followed, as 0.3.4 read it and makersmcp's kit file for check_video says
// (readsFirst "file"), and as seconds otherwise: 0.3.5 read anything of that
// name but a folder as a file, so cuts given as 7.5 where a pipe named 7.5
// was in the folder the check ran in were refused as a pipe. A file that is
// swapped for a pipe after it was looked at and before it is read is
// refused as a pipe at once, where 0.3.4 waited on it for good.
test("a cuts text is read as seconds while a pipe or a folder of its name is there, a link to a file of cuts as that file, and a file of cuts swapped for a pipe is refused as one", { skip: process.platform === "win32" && "pipes" }, () => {
  const dir = tmp();
  assert.equal(spawnSync("mkfifo", [path.join(dir, "7.5")]).status, 0);
  fs.mkdirSync(path.join(dir, "3.2"));
  assert.deepEqual(inChildOf("frames", "givenCuts", "7.5", { cwd: dir }), { gave: [7.5] });
  assert.deepEqual(inChildOf("frames", "givenCuts", "3.2", { cwd: dir }), { gave: [3.2] });
  const cutsFile = path.join(dir, "cuts.json");
  fs.writeFileSync(cutsFile, JSON.stringify({ fps: 25, cuts: [0, 50, 125] }));
  fs.symlinkSync(cutsFile, path.join(dir, "linked.json"));
  assert.deepEqual(inChildOf("frames", "givenCuts", "linked.json", { cwd: dir }), { gave: [0, 2, 5] });
  // Once the file has been looked at, a pipe takes its name.
  const swapped = `const fs = require("fs");
const stat = fs.statSync;
let looked = false;
fs.statSync = (at, ...rest) => {
  const said = stat(at, ...rest);
  if (at === ${JSON.stringify(cutsFile)} && !looked) {
    looked = true;
    fs.rmSync(at);
    require("child_process").execFileSync("mkfifo", [at]);
  }
  return said;
};`;
  assert.deepEqual(inChildOf("frames", "givenCuts", cutsFile, { first: swapped }), { threw: `${cutsFile} is a pipe, not a file` });
  assert.ok(fs.lstatSync(cutsFile).isFIFO(), "the file was swapped for a pipe");
});

test("the pixel face has every glyph it lists, seven rows of five", () => {
  for (const [ch, rows] of Object.entries(draw.FACE)) {
    assert.equal(rows.length, 7, ch);
    assert.ok(rows.every((r) => r >= 0 && r < 32), ch);
  }
  const c = draw.canvas(200, 40, "#000000");
  assert.equal(draw.text(c, 2, 2, "PASS -14", "#FFFFFF", 2), draw.textWidth("PASS -14", 2));
  assert.ok(c.data.some((v, i) => i % 4 === 0 && v === 255), "the text was drawn");
});

test("a film is checked by measuring it", { skip }, async () => {
  const dir = tmp();
  const file = await film(dir);
  const r = await checkFilm(file, { expect: "320x180@30", seconds: "12", lufs: "-14", cues: cues(dir) });
  assert.equal(status(r, "size"), "pass");
  assert.equal(status(r, "frame rate"), "pass");
  assert.equal(status(r, "length"), "pass");
  assert.equal(status(r, "black"), "warn");
  assert.equal(status(r, "still picture"), "warn");
  assert.equal(status(r, "silence"), "warn");
  assert.equal(status(r, "loudness"), "fail");
  assert.equal(status(r, "true peak"), "pass");
  assert.equal(status(r, "clipping"), "pass");
  assert.equal(status(r, "cuts on beats"), "pass");
  assert.equal(r.pass, false);
  assert.deepEqual(r.cuts.map((c) => c.at), [0, 2, 3, 6, 9]);
  const black = r.checks.find((c) => c.name === "black").stretches[0];
  assert.ok(Math.abs(black.from - 2) < 0.05 && Math.abs(black.to - 3) < 0.05, JSON.stringify(black));
  const report = fs.readFileSync(path.join(r.dir, "CHECK.md"), "utf8");
  assert.match(report, /^# film\.mp4: FAIL \(loudness\)/);
  assert.ok(report.includes("\n- wave.png: the sound's outline and loudness over time, with the cuts as lines (green on the beat, yellow near it, red off it, white not judged, a soft change grey and dashed), the beats and bars and the hits along the bottom, and the target loudness dashed.\n"), report);
  // The help says what --cues is for, a track with no steady beat's too.
  assert.match(require("../bin/launch-film.js").HELP, /--cues <file> +The music's cues\.json, to check the cuts on the beat,\n +or on the hits and seams of a track with no steady\n +beat\.\n/);
  assert.ok(!/[\u2013\u2014]/.test(report), "CHECK.md has no dashes");
  const saved = JSON.parse(fs.readFileSync(path.join(r.dir, "check.json"), "utf8"));
  assert.equal(saved.pass, false);
  assert.deepEqual(saved.failed, ["loudness"]);
  const sheet = probe(path.join(r.dir, "sheet.png"));
  assert.ok(sheet.width > 1000 && sheet.height > 300, `sheet ${sheet.width}x${sheet.height}`);
  const wave = probe(path.join(r.dir, "wave.png"));
  assert.deepEqual([wave.width, wave.height], [1600, 440]);
});

test("cuts off the beat fail, and stretches given as meant pass", { skip }, async () => {
  const dir = tmp();
  const file = await film(dir);
  const off = await checkFilm(file, { cues: cues(dir, 4), out: path.join(dir, "off") });
  assert.equal(status(off, "cuts on beats"), "fail");
  assert.ok(off.cuts.filter((c) => c.verdict === "off").length === 4);
  const meant = await checkFilm(file, { allow: "2-3,4-6,6-9", out: path.join(dir, "meant") });
  // No cues and no loudness asked for: the cuts in white, and nothing along
  // the bottom.
  assert.ok(fs.readFileSync(path.join(meant.dir, "CHECK.md"), "utf8").includes("\n- wave.png: the sound's outline and loudness over time, with the cuts as lines (white, a soft change grey and dashed).\n"));
  assert.equal(status(meant, "black"), "pass");
  assert.equal(status(meant, "still picture"), "pass");
  assert.equal(status(meant, "silence"), "pass");
  assert.equal(meant.pass, true);
});

// CHECK.md says how wave.png draws the cuts: a hard one a white line, and a
// soft change, found in the picture where two shots blend, a grey and dashed
// one. It said "a soft change grey" alone.
test("CHECK.md's words of a cut and of a soft change are how wave.png draws them: a white line, and a grey and dashed one", { skip }, async () => {
  const dir = tmp();
  const file = path.join(dir, "blend.mp4");
  // Red, which blends into blue over 0.4 s at 2 s, and is cut to green at 4.
  const made = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=red:s=320x180:r=30:d=2.4", "-f", "lavfi", "-i", "color=blue:s=320x180:r=30:d=2", "-f", "lavfi", "-i", "color=lime:s=320x180:r=30:d=2",
    "-filter_complex", "[0][1]xfade=transition=fade:duration=0.4:offset=2[a];[a][2]concat=n=2[v]", "-map", "[v]", "-pix_fmt", "yuv420p", file], { encoding: "utf8", timeout: 60_000 });
  assert.equal(made.status, 0, made.stderr);
  const r = await checkFilm(file, { out: path.join(dir, "check") });
  const drawn = r.cuts.slice(1).map((c) => c.hard);
  assert.deepEqual([...drawn].sort(), [false, true], JSON.stringify(r.cuts));
  assert.ok(fs.readFileSync(path.join(r.dir, "CHECK.md"), "utf8").includes("with the cuts as lines (white, a soft change grey and dashed)."));
  const { data, width, height } = readPixels(path.join(r.dir, "wave.png"));
  // The column with the most pixels of a colour, each run of them.
  const line = (hex) => {
    const rgb = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
    let best = [];
    for (let x = 0; x < width; x++) {
      const runs = [];
      for (let y = 0; y < height; y++) {
        const at = 4 * (y * width + x);
        if (!rgb.every((v, i) => Math.abs(data[at + i] - v) < 6)) continue;
        if (runs.length && runs.at(-1).to === y - 1) runs.at(-1).to = y;
        else runs.push({ from: y, to: y });
      }
      const count = (list) => list.reduce((sum, run) => sum + run.to - run.from + 1, 0);
      if (count(runs) > count(best)) best = runs;
    }
    return best;
  };
  const [soft, hard] = [line("#9CA3AF"), line("#E5E7EB")];
  assert.ok(soft.length > 10 && soft.every((run) => run.to - run.from < 12), `a soft change is dashed: ${JSON.stringify(soft).slice(0, 200)}`);
  assert.ok(hard.some((run) => run.to - run.from > 100), `a cut is one line: ${JSON.stringify(hard).slice(0, 200)}`);
});

// musicfit 0.3.0's cues.json for a track with no steady beat, as it wrote
// it: 40 s of pink noise fitted with {"track": "noise.wav", "length": 12,
// "hit": 6, "fps": 30, "out": "fit"}, its beats and bars empty lists, as
// its SKILL.md says of such a track, its hit at frame 180 and one seam,
// { "time": 5, "frame": 150, ... }. launch-film up to 0.3.5 refused it as
// '"beats" is empty', so check failed before it measured the film.
const NO_BEAT = path.join(__dirname, "fixtures", "no-beat-cues.json");

test("the cues of a track with no steady beat, musicfit's with empty beats and bars, have the cuts judged by the hits and the seams: a cut within 2 frames of one is on it or near it, one farther from all of them is not judged, and with none judged the check warns", { skip }, async () => {
  const c = readCues(NO_BEAT);
  assert.deepEqual([c.beats, c.bars, c.hits, c.seams, c.seconds], [[], [], [6], [5], 12]);
  const dir = tmp();
  const file = await film(dir);
  const cutsOf = (r) => r.cuts.map((x) => [x.at, x.verdict || null, x.cue || null]);
  const found = (r) => r.checks.find((x) => x.name === "cuts on beats");
  // The film's cuts, at 2, 3, 6 and 9 s: the one at 6 s is on the hit.
  const picture = await checkFilm(file, { cues: NO_BEAT, out: path.join(dir, "picture") });
  assert.deepEqual(found(picture), { name: "cuts on beats", status: "pass", expected: "within 1 frame of a hit or a seam, as the track has no steady beat", found: "1 of 1 on a hit or a seam, 3 between them, not judged" });
  assert.deepEqual(cutsOf(picture), [[0, null, null], [2, null, null], [3, null, null], [6, "on", "hit"], [9, null, null]]);
  const report = fs.readFileSync(path.join(picture.dir, "CHECK.md"), "utf8");
  assert.ok(report.includes("| 4 | 6.000 s | 180 | 6.000 s (hit) | 0 frames | on |\n| 5 | 9.000 s | 270 |  |  | not judged |\n"), report);
  assert.ok(report.includes("\nHits in the cues: 6.00 s. Seams: 5.00 s.\n"), report);
  // wave.png as it is drawn: the cuts' colours of a track with no steady
  // beat, and the hits and the seams along the bottom, no beat, no bar and
  // no target loudness, none being asked for.
  assert.ok(report.includes("\n- wave.png: the sound's outline and loudness over time, with the cuts as lines (green on a hit or a seam, yellow near one, white not judged, a soft change grey and dashed), the hits and the seams along the bottom.\n"), report);
  assert.ok(!/[–—]/.test(report), "CHECK.md has no dashes");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(picture.dir, "check.json"), "utf8")).cues, { fps: 30, beats: 0, bars: 0, hits: [6], seams: [5], bpm: null, seconds: 12 });
  // Cuts given on the seam and 2 frames past the hit: on one, near the other.
  const given = await checkFilm(file, { cues: NO_BEAT, cuts: "5,6.0667,8", out: path.join(dir, "given") });
  assert.equal(found(given).status, "warn");
  assert.equal(found(given).found, "1 of 2 on a hit or a seam, 1 near one, 1 between them, not judged");
  assert.deepEqual(cutsOf(given), [[0, null, null], [5, "on", "seam"], [6.067, "near", "hit"], [8, null, null]]);
  // Three frames from the seam and from the hit, past the 2 of the window:
  // neither is judged.
  const three = await checkFilm(file, { cues: NO_BEAT, cuts: "4.9,6.1", out: path.join(dir, "three") });
  assert.equal(found(three).found, "no cut on a hit or a seam");
  assert.deepEqual(cutsOf(three), [[0, null, null], [4.9, null, null], [6.1, null, null]]);
  // None within 2 frames of either: nothing judged, a warning.
  const none = await checkFilm(file, { cues: NO_BEAT, cuts: "3.5,8", out: path.join(dir, "none") });
  assert.equal(found(none).status, "warn");
  assert.equal(found(none).found, "no cut on a hit or a seam");
  // Hand-written cues with neither hits nor seams.
  const bare = path.join(dir, "bare-cues.json");
  fs.writeFileSync(bare, JSON.stringify({ fps: 30, beats: [] }));
  const nothing = await checkFilm(file, { cues: bare, cuts: "3.5,8", out: path.join(dir, "bare") });
  assert.equal(found(nothing).found, "no cut to judge: the cues have no beat, hit or seam");
  // A seam of no frame is refused in the words of the rest.
  fs.writeFileSync(bare, JSON.stringify({ fps: 30, beats: [], seams: [{ time: 5 }] }));
  assert.throws(() => readCues(bare), { message: `${bare}: "seams" must be a list of frame numbers, or of seams each with its frame` });
});

test("sound at full scale is clipping", { skip }, async () => {
  const dir = tmp();
  const file = await film(dir, { name: "loud.mkv", gain: 40, codec: ["-c:a", "pcm_s16le"] });
  const r = await checkFilm(file, {});
  assert.equal(status(r, "clipping"), "fail");
  assert.equal(r.pass, false);
});

test("a sound on one side alone, and one whose two sides take each other away, are a warning; one on both and a silent one are not", { skip }, async () => {
  const dir = tmp();
  const film = async (name, pan) => {
    const file = path.join(dir, `${name}.mp4`);
    await mustRun(["-f", "lavfi", "-i", "testsrc2=s=320x180:r=25:d=2", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2", "-f", "lavfi", "-i", "anoisesrc=r=48000:d=2:seed=7:a=0.0004", "-filter_complex", `[1][2]amerge=inputs=2,pan=${pan}[a]`, "-map", "0:v", "-map", "[a]", "-c:v", "mpeg4", "-c:a", "aac", "-aac_coder", "twoloop", file]);
    const checked = await checkFilm(file, { out: path.join(dir, name) });
    const found = checked.checks.find((c) => c.name === "both sides");
    return found ? [found.status, found.found.split(/[,:]/)[0]] : null;
  };
  // The empty side holds the noise of an open input.
  assert.deepEqual(await film("left", "stereo|c0=c0|c1=c1"), ["warn", "on the left side alone"]);
  assert.deepEqual(await film("right", "stereo|c0=c1|c1=c0"), ["warn", "on the right side alone"]);
  assert.deepEqual(await film("opposed", "stereo|c0=c0|c1=-1*c0"), ["warn", "the two sides take each other away"]);
  assert.equal(await film("both", "stereo|c0=c0|c1=0.4*c0"), null);
  assert.equal(await film("one", "mono|c0=c0"), null);
  assert.equal(await film("silent", "stereo|c0=0.1*c1|c1=0*c1"), null);
});

test("a film is measured as players show it: on its side where its file turns it, as a phone's upright one, and as it lies where only its frames name a turn", { skip }, async () => {
  const dir = tmp();
  const at = (name) => path.join(dir, name);
  await mustRun(["-f", "lavfi", "-i", "testsrc2=s=320x180:r=25:d=2", "-c:v", "libx264", "-g", "10", "-bf", "0", "-pix_fmt", "yuv420p", at("flat.mp4")]);
  await mustRun(["-f", "mov", "-i", at("flat.mp4"), "-c", "copy", "-bsf:v", "h264_metadata=display_orientation=insert:rotate=90", at("frames.mp4")]);
  const bytes = fs.readFileSync(at("flat.mp4"));
  const matrix = bytes.indexOf("tkhd") + 44;
  [0, 65536, 0, -65536, 0, 0, 180 * 65536].forEach((n, i) => bytes.writeInt32BE(n, matrix + 4 * i));
  fs.writeFileSync(at("file.mp4"), bytes);
  const seen = {};
  for (const name of ["flat", "frames", "file"]) {
    const checked = await checkFilm(at(`${name}.mp4`), { out: at(name), expect: name === "file" ? "180x320" : "320x180" });
    assert.equal(status(checked, "size"), "pass", name);
    const { stills } = await saveFrames(at(`${name}.mp4`), { out: at(`${name}-frames`) });
    seen[name] = stills.map(({ file }) => fs.readFileSync(file).toString("base64"));
  }
  assert.ok(seen.flat.length > 1);
  assert.deepEqual(seen.frames, seen.flat);
  assert.notDeepEqual(seen.file, seen.flat);
});

test("a film whose file holds a cover picture before its own is measured by its own", { skip }, async () => {
  const dir = tmp();
  const at = (name) => path.join(dir, name);
  await mustRun(["-f", "lavfi", "-i", "testsrc2=s=320x180:r=25:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", at("flat.mp4")]);
  await mustRun(["-f", "lavfi", "-i", "color=c=red:s=120x120:d=1", "-frames:v", "1", at("cover.jpg")]);
  await mustRun(["-f", "mov", "-i", at("flat.mp4"), "-f", "image2", "-i", at("cover.jpg"), "-map", "0:v", "-map", "1:v", "-c", "copy", "-disposition:v:1", "attached_pic", at("last.mp4")]);
  // An Android phone writes what a file says of itself, where a cover stands too, ahead of
  // its tracks, ffmpeg behind them: moved there in the index, which is the file's last box.
  const all = fs.readFileSync(at("last.mp4"));
  const boxes = (from) => {
    const found = [];
    for (let i = from; i + 8 <= all.length; i += all.readUInt32BE(i)) found.push({ type: all.toString("latin1", i + 4, i + 8), at: i, bytes: all.subarray(i, i + all.readUInt32BE(i)) });
    return found;
  };
  const index = boxes(0).at(-1);
  assert.equal(index.type, "moov");
  const inside = boxes(index.at + 8);
  const early = (box) => ["mvhd", "udta"].includes(box.type);
  fs.writeFileSync(at("film.mp4"), Buffer.concat([all.subarray(0, index.at + 8), ...[...inside.filter(early), ...inside.filter((box) => !early(box))].map((box) => box.bytes)]));
  const seen = {};
  for (const name of ["flat", "film"]) {
    const checked = await checkFilm(at(`${name}.mp4`), { out: at(name), expect: "320x180@25" });
    assert.deepEqual([status(checked, "size"), status(checked, "frame rate")], ["pass", "pass"], name);
    const { stills } = await saveFrames(at(`${name}.mp4`), { out: at(`${name}-frames`) });
    seen[name] = stills.map(({ file }) => fs.readFileSync(file).toString("base64"));
  }
  assert.ok(seen.flat.length > 1);
  assert.deepEqual(seen.film, seen.flat);
});

test("a film with no sound fails a loudness check and only notes it otherwise", { skip }, async () => {
  const dir = tmp();
  const file = await film(dir, { audio: false });
  assert.equal(status(await checkFilm(file, { lufs: "-14", out: path.join(dir, "a") }), "sound"), "fail");
  const r = await checkFilm(file, { out: path.join(dir, "b") });
  assert.equal(status(r, "sound"), "info");
  assert.equal(probe(path.join(r.dir, "wave.png")).width, 1600);
});

test("a timeline next to the film gives its cuts", { skip }, async () => {
  const dir = tmp();
  const file = await film(dir);
  fs.writeFileSync(path.join(dir, "film.timeline.json"), JSON.stringify({ clips: [{ index: 1, kind: "scene", type: "opener", start: 0, seconds: 2 }, { index: 2, kind: "screen", start: 2, seconds: 10 }] }));
  const r = await checkFilm(file, {});
  assert.deepEqual(r.cuts.map((c) => [c.at, c.source, c.label]), [[0, "timeline", "scene opener"], [2, "timeline", "screen"]]);
});

test("check and frames take a film in a folder whose name ffmpeg could misread", { skip }, async () => {
  // An apostrophe, a colon and a backslash once broke the filters' notes
  // file, and a %d the stills, which ffmpeg read as a numbered sequence.
  // Windows takes none of a colon or a backslash in a name.
  const names = ["it's here", "Ay\u015fe'nin filmi", "q'u'o,t,e[s];f", "take%d", "50% off", ...(process.platform === "win32" ? [] : ["x'y:z", "a:b c,d[e];f", "back\\slash"])];
  for (const name of names) {
    const base = tmp();
    const dir = path.join(base, name);
    fs.mkdirSync(dir);
    const file = await film(dir);
    const r = await checkFilm(file, { lufs: "-22" });
    assert.equal(r.pass, true, `${name}: ${r.failed.join(", ")}`);
    assert.ok(r.audio.integrated < -20, `${name}: ${r.audio.integrated}`);
    assert.deepEqual(fs.readdirSync(path.join(dir, "check")).sort(), ["CHECK.md", "check.json", "sheet.png", "wave.png"], name);
    assert.equal(probe(path.join(dir, "check", "sheet.png")).height > 100, true, name);
    // No timeline: frames reads the cuts from the picture.
    const f = await saveFrames(file);
    assert.equal(f.cuts.length, 5, name);
    assert.deepEqual(fs.readdirSync(path.join(dir, "frames")).sort(), [...f.stills.map((x) => path.basename(x.file)), "sheet.jpg"].sort(), name);
    // Nothing went anywhere else.
    assert.deepEqual(fs.readdirSync(base), [name]);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["check", "film.mp4", "frames"], name);
  }
});

// The notes check's and frames' scans write go into the run's work folder,
// in the folder the user gave: ffmpeg is started in that work folder and
// given them by their name alone, so the folder's path, which a person or
// a page chose, stands in no filter graph on ffmpeg's command line, where
// every user of the machine could read it and ffmpeg would read it as part
// of the graph (the owner's rule I3). The film is named by its whole path.
test("check and frames give ffmpeg no filter graph that holds the folder the film is in or the folder they write to", { skip: noShell }, async () => {
  const base = tmp();
  const marker = "zqFolder";
  const dir = path.join(base, `films-${marker}`);
  fs.mkdirSync(dir);
  const file = await film(dir);
  const log = path.join(base, "spawned.jsonl");
  const watch = path.join(base, "watch.js");
  fs.writeFileSync(watch, `const fs = require("fs"); const cp = require("child_process");
for (const name of ["spawn", "spawnSync"]) { const real = cp[name]; cp[name] = function (file, args, ...rest) { fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify([String(file), ...(Array.isArray(args) ? args.map(String) : [])]) + "\\n"); return real.call(this, file, args, ...rest); }; }
`);
  for (const args of [["check", file, "--out", path.join(dir, `check-${marker}`)], ["frames", file, "--out", path.join(dir, `frames-${marker}`)]]) {
    const r = cli(args, { NODE_OPTIONS: preload(watch) });
    assert.ok(r.status === 0 || (args[0] === "check" && r.status === 1), r.stderr);
  }
  const runs = fs.readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  const graphs = runs.flatMap((argv) => argv.filter((arg, i) => ["-vf", "-af", "-filter_complex"].includes(argv[i - 1])));
  assert.ok(graphs.some((graph) => /metadata=mode=print:file=/.test(graph)), graphs.join("\n"));
  assert.deepEqual(graphs.filter((graph) => graph.includes(marker)), []);
  // Each argument that holds the folder is a whole path, as ffmpeg and
  // ffprobe take the film and the pictures they write.
  for (const arg of runs.flat().filter((a) => a.includes(marker))) assert.ok(path.isAbsolute(arg), arg);
});

test("no file of the kit asks ebur128 for a framelog value ffmpeg 4.4 refuses", () => {
  // Every .js file, as a host that looks for that value reads the installed
  // kit: hidden folders and node_modules aside.
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.name.endsWith(".js") && REFUSED_PATTERN.test(fs.readFileSync(file, "utf8"))) found.push(path.relative(root, file));
    }
  };
  walk(root);
  assert.deepEqual(found, []);
});

test("check runs on an ffmpeg that refuses ebur128's newer framelog value, as 4.4 does", { skip: noShell }, async () => {
  const dir = tmp();
  const file = await film(dir);
  // 4.4.2's own words for it, and its exit.
  const ffmpeg = standIn(dir, `case "$*" in *${REFUSED}*) echo '[Parsed_ebur128_0] Unable to parse option value "quiet"' >&2; echo 'Error setting option framelog to value quiet.' >&2; exit 1;; esac`);
  const r = cli(["check", file, "--lufs", "-22"], { LAUNCH_FILM_FFMPEG: ffmpeg });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^PASS, 3 warnings: /m);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, "check", "check.json"), "utf8"));
  assert.ok(Math.abs(saved.audio.integrated - -21.6) <= 0.3, `integrated ${saved.audio.integrated}`);
});

test("a film's flat tops are found at any sample rate, also on an ffmpeg that measures loudness only at 48 kHz", { skip: noShell }, async () => {
  // A 44.1 kHz film limited hard and then turned down: its peak is below
  // full scale and flat. ffmpeg 4.4 puts a resampler in front of ebur128,
  // which this stand-in does on the ffmpeg the tests run.
  const dir = tmp();
  const file = path.join(dir, "turned.mov");
  await mustRun(["-f", "lavfi", "-i", "testsrc2=s=320x180:r=25:d=4", "-f", "lavfi", "-i", "sine=f=220:r=44100:d=4",
    "-af", "aformat=s16,volume=30dB:precision=fixed,aformat=s16,volume=-4dB:precision=fixed", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", file], "making a test film");
  const ffmpeg = standIn(tmp(), `for a do shift; case "$a" in *ebur128=*) a=$(printf %s "$a" | sed 's/ebur128=/aresample=48000,ebur128=/');; esac; set -- "$@" "$a"; done`);
  const r = cli(["check", file], { LAUNCH_FILM_FFMPEG: ffmpeg });
  assert.equal(r.status, 1, r.stderr);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, "check", "check.json"), "utf8"));
  const clipping = saved.checks.find((c) => c.name === "clipping");
  assert.equal(clipping.status, "fail", clipping.found);
  assert.match(clipping.found, /^sample peak -4\.0 dBFS, flat on its peak \d+ times$/);
  assert.equal(saved.audio.samplePeak, -4);
});

test("the sound is read for its peaks first, then measured at 48 kHz on every ffmpeg", { skip: noShell }, async () => {
  const dir = tmp();
  const file = await film(dir);
  const log = path.join(dir, "args.log");
  const r = cli(["check", file, "--out", path.join(dir, "c")], { LAUNCH_FILM_FFMPEG: standIn(tmp(), `case "$*" in *ebur128*) echo "$*" >> ${sh(log)};; esac`) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(log, "utf8"), /-af ametadata=mode=delete,(?:asplit\[film\]\[sides\];.*;\[film\])?astats=[^,]*Peak_level[^,]*,aresample=48000,ebur128=/);
});

// A program in ffmpeg's place that prints lines in color of its own and hands
// ffmpeg's on without theirs: none of ffmpeg's is known for its own then, and
// where a loudness was read as none at all, a track was set 22 dB too quiet.
test("where a program in ffmpeg's place takes the colors off its lines and prints others in color, check, the look at a track and the measure of its level end with that said", { skip: noShell }, async () => {
  const dir = tmp();
  const file = await film(dir);
  const program = standIn(tmp(), `printf '\\033[1;33mguard: a line of its own\\n\\033[0m' >&2; case "$*" in *ebur128*) exec env -u AV_LOG_FORCE_COLOR '${(process.env.LAUNCH_FILM_FFMPEG || "ffmpeg").replace(/'/g, "'\\''")}' "$@";; esac`);
  const why = "ffmpeg ended well, and its lines do not tell how loud the sound is, as where a program in its place colors lines of its own and takes the colors off ffmpeg's: name ffmpeg itself in LAUNCH_FILM_FFMPEG";
  const r = cli(["check", file, "--out", path.join(dir, "c")], { LAUNCH_FILM_FFMPEG: program });
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes(`launch-film: ${why}\n`), r.stderr);
  assert.ok(!fs.existsSync(path.join(dir, "c")));
  const asked = (what) => spawnSync(process.execPath, ["-e", `
const f = require(${JSON.stringify(path.join(root, "src", "ffmpeg.js"))});
Promise.resolve(${what}).then((said) => process.stdout.write(JSON.stringify(said)), (err) => process.stdout.write(err.message));`], { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: program } }).stdout;
  for (const what of [`f.loudnessOf(${JSON.stringify(file)}, { seconds: 2 })`, `f.levelOf(${JSON.stringify(file)}, { seconds: 2 })`]) assert.equal(asked(what), why, what);
});

test("an ffprobe killed outright says so", { skip: noShell }, async () => {
  const dir = tmp();
  const file = await film(dir);
  // Killed as it reads the film, after it said its version.
  const ffprobe = path.join(tmp(), "ffprobe");
  fs.writeFileSync(ffprobe, `#!/bin/sh\ncase "$*" in *-version*) exec '${(process.env.LAUNCH_FILM_FFPROBE || "ffprobe").replace(/'/g, "'\\''")}' "$@";; esac\nkill -9 $$\n`, { mode: 0o755 });
  const r = cli(["frames", file], { LAUNCH_FILM_FFPROBE: ffprobe });
  assert.equal(r.status, 1);
  assert.equal(r.stderr, `launch-film: reading ${file}: ffprobe was stopped by SIGKILL, most often because the system ran out of memory\n`);
});

test("a film with no sound in its sound track reads as silent", { skip }, async () => {
  const dir = tmp();
  const file = path.join(dir, "quiet.mp4");
  await mustRun(["-f", "lavfi", "-i", "testsrc2=s=320x180:r=25:d=3", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-f", "mov", file], "making a test film");
  const r = await checkFilm(file, {});
  const clipping = r.checks.find((c) => c.name === "clipping");
  assert.deepEqual([clipping.status, clipping.found], ["pass", "silent"]);
  assert.equal(r.audio.samplePeak, -Infinity);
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
  if (fs.existsSync(dir)) walk(dir, "");
  return seen;
}

test("a check that cannot read the sound adds nothing and keeps an earlier report", { skip: noShell }, async () => {
  const dir = tmp();
  const file = await film(dir);
  const ffmpeg = standIn(tmp(), `case "$*" in *ebur128*) echo 'stand-in: the sound cannot be read' >&2; exit 1;; esac`);
  // Into a folder of its own: the folder is not made, and the last line
  // says so.
  const fresh = cli(["check", file, "--out", path.join(dir, "new", "check")], { LAUNCH_FILM_FFMPEG: ffmpeg });
  assert.equal(fresh.status, 1);
  assert.equal(fresh.stderr, `launch-film: reading the sound: ffmpeg failed: stand-in: the sound cannot be read\nlaunch-film: ${path.join(dir, "new", "check")} was not made.\n`);
  assert.ok(!fs.existsSync(path.join(dir, "new")), "no folder is made");
  // Over an earlier report: it stays as it was.
  assert.equal(cli(["check", file]).status, 0);
  const before = snap(dir);
  const again = cli(["check", file, "--lufs", "-14"], { LAUNCH_FILM_FFMPEG: ffmpeg });
  assert.equal(again.status, 1);
  assert.match(again.stderr, new RegExp(`\\nlaunch-film: ${path.join(dir, "check").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} is as it was\\.\\n$`));
  assert.deepEqual(snap(dir), before);
});

test("a check next to a film in a folder it cannot write in names that folder", { skip: process.platform === "win32" ? "a folder its user may not write in" : process.getuid() === 0 ? "root writes anywhere" : skip }, async () => {
  const dir = tmp();
  const file = await film(dir);
  fs.chmodSync(dir, 0o555);
  try {
    const r = cli(["check", file]);
    assert.equal(r.status, 1);
    assert.equal(r.stderr, `launch-film: cannot write in ${dir}: permission denied (EACCES)\n`);
    assert.deepEqual(fs.readdirSync(dir), ["film.mp4"]);
  } finally {
    fs.chmodSync(dir, 0o755);
  }
});

// Where no --out names a folder, check, frames and stills write to one beside
// what they read. One there that was a link took the new files in the folder
// it led to, over files of the same names, though nobody had named that
// folder: the film's own folder can come from someone else. One given with
// --out took them so up to 0.4.1, and a project can bring such a link too, so
// it is refused as in the other kits (src/links.js).
test("a check/, frames/ or stills/ beside the film that is a link is refused before any work, and so is a link given with --out, where the folder it leads to takes the files", { skip: process.platform === "win32" ? "links need rights on Windows" : skip }, async () => {
  const dir = fs.realpathSync.native(tmp());
  const file = await film(dir);
  fs.writeFileSync(path.join(dir, "film.json"), "{}");
  const elsewhere = tmp();
  const own = { "CHECK.md": "the user's own report", "sheet.jpg": "the user's own sheet" };
  for (const [name, text] of Object.entries(own)) fs.writeFileSync(path.join(elsewhere, name), text);
  const there = () => Object.fromEntries(fs.readdirSync(elsewhere).map((name) => [name, fs.readFileSync(path.join(elsewhere, name), "utf8")]));
  for (const name of ["check", "frames"]) fs.symlinkSync(elsewhere, path.join(dir, name));
  // One that leads nowhere is told of as that.
  fs.symlinkSync(path.join(dir, "none"), path.join(dir, "stills"));
  const said = (at, then = "give the folder it leads to as --out") => `launch-film: Cannot write to ${at}: it is a link, and launch-film writes to no folder that is one: ${then}\n`;
  const [check, frames, stills] = ["check", "frames", "stills"].map((name) => path.join(dir, name));
  const film_json = path.join(dir, "film.json");
  const take = "take it away, and the stills go in a new folder there";
  for (const [args, words] of [
    [["check", file], said(check)], [["check", file, "--out", check], said(check)],
    [["frames", file], said(frames)], [["frames", file, "--out", frames], said(frames)],
    [["stills", film_json], `launch-film: ${stills} is a link to ${path.join(dir, "none")}, a folder that is not there: ${take}\n`],
  ]) {
    const r = cli(args);
    assert.deepEqual([r.status, r.stderr], [1, words], args.join(" "));
  }
  fs.unlinkSync(stills);
  fs.symlinkSync(elsewhere, stills);
  const r = cli(["stills", film_json]);
  assert.deepEqual([r.status, r.stderr], [1, said(stills, take)]);
  assert.deepEqual(there(), own);
  // The folder it leads to, given by its own name, takes them.
  assert.equal(cli(["frames", file, "--out", elsewhere]).status, 0);
  assert.ok(there()["clip-1-a.jpg"] && there()["sheet.jpg"] !== own["sheet.jpg"]);
  assert.equal(cli(["check", file, "--out", elsewhere]).status, 0);
  assert.match(there()["CHECK.md"], /^# /);
  assert.ok(["check", "frames"].every((name) => fs.lstatSync(path.join(dir, name)).isSymbolicLink()));
});

test("a check that cannot take over a lock left in its folder says why once", { skip: noShell }, async () => {
  const dir = tmp();
  const file = await film(dir);
  const lock = path.join(dir, "check", ".launch-film-commit");
  fs.mkdirSync(lock, { recursive: true });
  fs.writeFileSync(path.join(lock, "pid"), "4194000");
  // In the CLI's own process, renaming the lock is refused, as for another
  // user's lock in a folder with the sticky bit, and the clock runs fast
  // once the commit waits.
  const stub = path.join(tmp(), "stub.js");
  fs.writeFileSync(stub, `const fs = require("fs");
const path = require("path");
const real = fs.renameSync;
fs.renameSync = (from, to) => {
  if (path.basename(from) === ".launch-film-commit") throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
  return real(from, to);
};
const now = Date.now;
let calls = 0;
Date.now = () => now() + (++calls > 200 ? 11000 : 0);
`);
  const r = cli(["check", file], { NODE_OPTIONS: preload(stub) });
  assert.equal(r.status, 1);
  const folder = path.join(dir, "check");
  assert.equal(r.stderr, `launch-film: could not put the new files in ${folder}: ${lock} was left by a launch-film run that is gone and cannot be moved aside (EPERM). Remove it and run again. ${folder} is as it was.\n`);
  assert.deepEqual(fs.readdirSync(folder), [".launch-film-commit"]);
});

test("an ffmpeg killed outright says so", { skip: noShell }, async () => {
  const dir = tmp();
  const file = await film(dir);
  // As the system kills it when it runs out of memory.
  const ffmpeg = standIn(tmp(), `case "$*" in *scdet*) kill -9 $$;; esac`);
  const r = cli(["check", file], { LAUNCH_FILM_FFMPEG: ffmpeg });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^launch-film: reading the picture: ffmpeg was stopped by SIGKILL, most often because the system ran out of memory\n/);
});

// ffmpeg 4.4 on a full disk writes as much of a picture as fits and exits
// with 0. This stand-in writes each picture, then cuts it to half.
const CUTS_PICTURES = `case "$*" in *"-update 1"*) for last; do :; done; '${(process.env.LAUNCH_FILM_FFMPEG || "ffmpeg").replace(/'/g, "'\\''")}' "$@" || exit $?; ` +
  `size=$(wc -c < "$last"); head -c $((size / 2)) "$last" > "$last.cut" && mv "$last.cut" "$last"; exit 0;; esac`;

test("frames and check on a full disk say so and keep the earlier pictures", { skip: noShell }, async () => {
  const dir = tmp();
  const file = await film(dir);
  await saveFrames(file);
  assert.equal(cli(["check", file]).status, 0);
  const before = snap(dir);
  const ffmpeg = standIn(tmp(), CUTS_PICTURES);
  const frames = cli(["frames", file], { LAUNCH_FILM_FFMPEG: ffmpeg });
  assert.equal(frames.status, 1);
  assert.equal(frames.stderr, `launch-film: saving a still: the picture was cut short, most often because the disk is full\nlaunch-film: ${path.join(dir, "frames")} is as it was.\n`);
  const check = cli(["check", file], { LAUNCH_FILM_FFMPEG: ffmpeg });
  assert.equal(check.status, 1);
  assert.equal(check.stderr, `launch-film: saving a still: the picture was cut short, most often because the disk is full\nlaunch-film: ${path.join(dir, "check")} is as it was.\n`);
  assert.deepEqual(snap(dir), before);
});

test("a failure that names a picture the run made calls it the new one", { skip: noShell }, async () => {
  // Each still comes out whole but is no picture, so the contact sheet
  // cannot read it back: the message names the new still, not the earlier
  // one of that name, which is as it was.
  const dir = tmp();
  const file = await film(dir);
  await saveFrames(file);
  const before = snap(dir);
  const ffmpeg = standIn(tmp(), `case "$*" in *"-update 1"*.jpg) for last; do :; done; printf 'no picture\\377\\331' > "$last"; exit 0;; esac`);
  const r = cli(["frames", file], { LAUNCH_FILM_FFMPEG: ffmpeg });
  assert.equal(r.status, 1);
  assert.equal(r.stderr, `launch-film: the new ${path.join(dir, "frames", "clip-1-a.jpg")} could not be read as a picture\nlaunch-film: ${path.join(dir, "frames")} is as it was.\n`);
  assert.deepEqual(snap(dir), before);
});

// A film whose sound runs on past its picture: stills were taken at times
// from the film's length, which the picture does not reach. ffmpeg 8 then
// failed in its own words, and 4.4, which writes nothing and ends well, was
// said to have cut the picture short on a full disk.
// A film of 4 s of picture and 6 s of sound. Matroska and WebM give the
// picture's length only as a DURATION tag, and FLV not at all: its last
// packet says where it ends. Each kind is made with the codecs it takes, or
// is null when this ffmpeg has none of them.
const KINDS = { mp4: ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"], mkv: ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"],
  webm: ["-c:v", "libvpx", "-deadline", "realtime", "-b:v", "300k", "-c:a", "libvorbis"], flv: ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"] };
async function longSound(dir, kind = "mp4") {
  const file = path.join(dir, `long-sound.${kind}`);
  const made = spawnSync(process.env.LAUNCH_FILM_FFMPEG || "ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=25:d=4", "-f", "lavfi", "-i", "sine=f=440:r=48000:d=6",
    ...KINDS[kind], file], { encoding: "utf8", timeout: 120_000 });
  if (made.status !== 0 && kind !== "mp4") return null;
  assert.equal(made.status, 0, made.stderr);
  const info = probe(file);
  assert.ok(Math.abs(info.picture - 4) < 0.05 && info.duration > 5.9, `${kind}: picture ${info.picture} s of ${info.duration} s`);
  return file;
}

test("frames and check of a film whose sound runs on past its picture take their stills from the picture", { skip }, async (t) => {
  for (const kind of Object.keys(KINDS)) {
    const dir = tmp();
    const file = await longSound(dir, kind);
    if (!file) {
      t.diagnostic(`this ffmpeg makes no ${kind}`);
      continue;
    }
    const frames = cli(["frames", file]);
    assert.equal(frames.status, 0, `${kind}: ${frames.stderr}`);
    assert.equal(fs.readdirSync(path.join(dir, "frames")).filter((n) => /^still-\d+\.jpg$/.test(n)).length, 12, kind);
    const check = cli(["check", file]);
    assert.equal(check.status, 0, `${kind}: ${check.stderr}`);
    // And with a cut given in the sound's tail, past the picture.
    const cut = cli(["check", file, "--cuts", "1,2,5", "--out", path.join(dir, "check-cuts")]);
    assert.equal(cut.status, 0, `${kind}: ${cut.stderr}`);
  }
  // So does a film whose timeline has its cuts past its picture.
  const dir = tmp();
  const file = await longSound(dir);
  fs.writeFileSync(path.join(dir, "long-sound.timeline.json"), JSON.stringify({ clips: [{ start: 0 }, { start: 2 }, { start: 3.98 }, { start: 5 }] }));
  for (const command of ["frames", "check"]) {
    const r = cli([command, file, "--out", path.join(dir, `${command}-cut`)]);
    assert.equal(r.status, 0, `${command}: ${r.stderr}`);
  }
});

// ffmpeg writes the length of a Matroska or a WebM as it ends, going back in the
// file. One it wrote into a pipe keeps that of the film it was cut from, and one
// that was stopped the one it was to have: a film of 5 s passed a check for the 60
// it stated. A web app writes one into a browser's recording, where the last
// screen can stand to it, but not past where the file breaks off.
test("a clip ffmpeg wrote into a pipe and a film that breaks off are checked for as long as what is in them, whatever length they state, and a browser's recording for the one it states", { skip }, async () => {
  const dir = tmp();
  const film = path.join(dir, "film.mkv");
  await mustRun(["-f", "lavfi", "-i", "testsrc2=s=160x90:r=10:d=2", "-f", "lavfi", "-i", "sine=f=440:r=48000:d=6", "-c:v", "libx264", "-g", "1", "-pix_fmt", "yuv420p", "-c:a", "aac", film], "a test film");
  const piped = (...args) => spawnSync(FFMPEG, ["-v", "error", ...args, "-c", "copy", "-f", "matroska", "-"]).stdout;
  const silent = piped("-i", film, "-an", "-t", "6");
  // The same by another program, by the name the file gives for what wrote it.
  const recorded = Buffer.from(silent.toString("latin1").replace("Lavf", "Chrm"), "latin1");
  for (const [name, bytes, length, states] of [["clip", piped("-t", "4", "-i", film), 4, 6], ["silent", silent, 2, 6], ["cut", piped("-i", film, "-t", "4"), 4],
    ["recorded", recorded, 6], ["broken", recorded.subarray(0, recorded.length * 0.6), 1.2, 6]]) {
    const file = path.join(dir, `${name}.mkv`);
    fs.writeFileSync(file, bytes);
    const r = await checkFilm(file, { out: path.join(dir, name), seconds: "6" });
    const { status: found, found: words } = r.checks.find((c) => c.name === "length");
    assert.ok(Math.abs(r.video.seconds - length) < 0.3, `${name}: ${r.video.seconds} s`);
    assert.equal(found, length === 6 ? "pass" : "fail", name);
    assert.match(words, new RegExp(`^${r.video.seconds} s${states ? `, though the file states ${states}(?:\\.0\\d*)? s` : ""}$`), name);
  }
});

// ffmpeg's seek in an MPEG-TS, an MPEG-PS or a WTV goes by its clock alone: up to
// 0.4.1 a still of one showed a later moment or a broken picture, and a film with
// one key frame had none. The brightness of these films tells their moment, and
// the folder's path is one ffmpeg is given pictures in by their names alone, where
// the system takes such a path and starts ffmpeg in it.
test("the stills of a film with no list of its key frames show the moments they name, more of them than one read takes, and a film with a single key frame has them all", { skip }, async (t) => {
  const dir = tmp();
  const deep = longFolder(tmp(), process.platform === "linux" ? 1100 : 200);
  const moments = Array.from({ length: 20 }, (_, i) => ({ at: 0.2 + i * 0.6, name: `s${i + 1}` }));
  for (const [name, kind, gop] of [["one.ts", "mpeg2video", 600], ["many.ts", "mpeg2video", 25], ["many.mpg", "mpeg2video", 25], ["many.wtv", "mpeg2video", 25], ["one.rm", "rv20", 600], ["one.mp4", "mpeg4", 600]]) {
    const film = path.join(dir, name);
    const made = spawnSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "color=black:s=176x144:r=25:d=12", "-vf", "geq=lum='16+18*T':cb=128:cr=128", "-c:v", kind, "-g", String(gop), "-q:v", "2", film], { encoding: "utf8" });
    if (made.status !== 0) {
      t.diagnostic(`this ffmpeg makes no ${name}: ${made.stderr.trim().split("\n").pop()}`);
      continue;
    }
    const some = /^one\.ts|\.mpg$/.test(name) ? moments : moments.filter((_, i) => i % 5 === 2);
    const stills = await grabFrames(film, some, deep, { last: 11.96 });
    assert.deepEqual(stills.map(({ file, at }) => [path.dirname(file), path.basename(file), at]), some.map((m) => [deep, `${m.name}.jpg`, +m.at.toFixed(2)]), name);
    for (const { file, at } of stills) {
      // Full range: 18 of the 219 steps of a video's brightness are a second.
      const seen = readPixels(file).data[0] / ((18 * 255) / 219);
      assert.ok(Math.abs(seen - at) < 0.2, `${name}: the still of ${at} s is of ${seen.toFixed(2)} s`);
    }
  }
});

test("a film whose download was cut short does not pass, and one read to its end says nothing of it", { skip }, async () => {
  const dir = tmp();
  const run = (...args) => assert.equal(spawnSync(FFMPEG, ["-v", "error", ...args], { cwd: dir, encoding: "utf8" }).status, 0);
  run("-f", "lavfi", "-i", "testsrc2=s=176x144:r=25:d=6", "-f", "lavfi", "-i", "sine=d=6", "-c:v", "mpeg4", "-q:v", "3", "-g", "25", "-c:a", "aac", "-movflags", "+faststart", "whole.mp4");
  const bytes = fs.readFileSync(path.join(dir, "whole.mp4"));
  fs.writeFileSync(path.join(dir, "short.mp4"), bytes.subarray(0, Math.round(0.6 * bytes.length)));
  const row = async (name) => {
    const { pass, checks } = await checkFilm(path.join(dir, name), { out: path.join(dir, name.slice(0, -4)) });
    return { pass, row: checks.find((c) => c.name === "whole file") };
  };
  assert.deepEqual(await row("whole.mp4"), { pass: true, row: undefined });
  const { pass, row: said } = await row("short.mp4");
  assert.deepEqual([pass, said.status], [false, "fail"]);
  const [, at] = /^its picture breaks off at (\d\.\d\d) s of the 6\.00 s its file states$/.exec(said.found) || [];
  assert.ok(at > 2 && at < 4.6, said.found);
  // With cuts in the part that is missing too, wherever it breaks off: by the film's own
  // pictures, by a list of them, and beside a length it was to have.
  run("-f", "lavfi", "-i", "testsrc2=s=176x144:r=25:d=6,hue=h='120*floor(t)',negate=enable='mod(floor(t),2)'", "-f", "lavfi", "-i", "sine=d=6", "-c:v", "mpeg4", "-q:v", "3", "-g", "25", "-c:a", "aac", "-movflags", "+faststart", "cuts.mp4");
  const cuts = fs.readFileSync(path.join(dir, "cuts.mp4"));
  for (const share of [0.2, 0.35, 0.5, 0.7, 0.8]) for (const more of [{}, { cuts: "1,2,3,4,5" }, { seconds: "6" }]) {
    fs.writeFileSync(path.join(dir, "cut.mp4"), cuts.subarray(0, Math.round(share * cuts.length)));
    const { dir: out, checks } = await checkFilm(path.join(dir, "cut.mp4"), { ...more, out: path.join(dir, "cut") });
    assert.match(checks.find((c) => c.name === "whole file").found, /^its picture breaks off at \d\.\d\d s of the 6\.00 s its file states$/, `${share} ${JSON.stringify(more)}`);
    assert.ok(fs.existsSync(path.join(out, "sheet.png")));
  }
});

// What a file states can be past its picture's end though nothing is missing: a Matroska counts
// from its own start, where the picture can come after the sound, a WMV and an AVI state one
// length for all that is in them, and ffprobe gives the last packet of a VP9 film a step where
// its picture stands for longer.
test("a whole film is not said to break off where its picture begins later than its sound, ends before it, or stands to its end", { skip }, async (t) => {
  const dir = tmp();
  const picture = ["-f", "lavfi", "-i", "testsrc2=s=176x144:r=25:d=4"];
  const sound = (seconds) => ["-f", "lavfi", "-i", `sine=d=${seconds}`];
  const stands = ["-bsf:v", "setts=pts=PTS:dts=DTS:duration='if(eq(N,99),2/TB,DURATION)'"];
  const films = {
    "late.mkv": [...sound(6), "-itsoffset", "1.2", ...picture, "-map", "1:v", "-map", "0:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"],
    "long.wmv": [...picture, ...sound(7), "-c:v", "wmv2", "-c:a", "wmav2"],
    "long.avi": [...picture, ...sound(7), "-c:v", "mpeg4", "-c:a", "mp2"],
    "long.mkv": [...picture, ...sound(7), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"],
    "stands.mp4": [...picture, "-c:v", "libx264", "-pix_fmt", "yuv420p", ...stands],
    "vp9.mp4": [...picture, "-vf", "setpts='PTS+(0.011/TB)*mod(N,3)'", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", ...stands],
  };
  for (const [name, made] of Object.entries(films)) {
    const r = spawnSync(FFMPEG, ["-v", "error", "-y", ...made, path.join(dir, name)], { encoding: "utf8", timeout: 60_000 });
    if (r.status !== 0) {
      t.diagnostic(`this ffmpeg makes no ${name}: ${r.stderr.trim().split("\n")[0]}`);
      continue;
    }
    const { checks, dir: out } = await checkFilm(path.join(dir, name), { out: path.join(dir, `${name}-check`) });
    assert.equal(checks.find((c) => c.name === "whole file"), undefined, `${name}: ${(checks.find((c) => c.name === "whole file") || {}).found}`);
    assert.ok(fs.existsSync(path.join(out, "sheet.png")), name);
  }
});

test("a film whose last picture stands for seconds, as the last screen of a recording, is checked, and its stills there show that picture", { skip }, async (t) => {
  const dir = tmp();
  const file = path.join(dir, "hold.mov");
  // 25 pictures in a second, each brighter than the one before, the last of them for two seconds more.
  const made = spawnSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "color=black:s=176x144:r=25:d=1", "-vf", "geq=lum='16+8*N':cb=128:cr=128", "-c:v", "mpeg4", "-q:v", "2", "-bsf:v", "setts=pts=PTS:dts=DTS:duration='if(eq(N,24),2/TB,DURATION)'", file], { encoding: "utf8" });
  if (made.status !== 0) return t.skip("this ffmpeg writes no such film");
  assert.ok(Math.abs(probe(file).duration - 2.96) < 0.01);
  const { checks, dir: out } = await checkFilm(file, { out: path.join(dir, "check") });
  assert.equal(checks.find((c) => c.name === "length").found, "2.96 s");
  assert.ok(fs.existsSync(path.join(out, "sheet.png")));
  const [early, late] = await grabFrames(file, [{ at: 0.5, name: "early" }, { at: 2.5, name: "late" }], dir, { last: 2.9 });
  const seen = ({ file: still }) => readPixels(still).data[0] / (255 / 219);
  assert.ok(Math.abs(seen(early) - 8 * 12.5) < 12 && Math.abs(seen(late) - 8 * 24) < 6, `${seen(early)} and ${seen(late)}`);
});

test("a still asked for past a film's picture is said to be that, on ffmpeg 4.4 as on newer builds", { skip: noShell }, async () => {
  const dir = tmp();
  const file = await longSound(dir);
  // 4.4 ends well and writes nothing where newer builds fail.
  const old = standIn(tmp(), `out=$('${(process.env.LAUNCH_FILM_FFMPEG || "ffmpeg").replace(/'/g, "'\\''")}' "$@" 2>&1); code=$?; case "$out" in *"Nothing was written"*) exit 0;; esac; printf '%s' "$out" >&2; exit $code`);
  const script = `require(${JSON.stringify(path.join(root, "src", "frames.js"))}).grabFrames(${JSON.stringify(file)}, [{ at: 5.5, name: "x" }], ${JSON.stringify(dir)}, { last: 5.9 })
    .then(() => console.log("made"), (err) => console.log(err.message));`;
  for (const ffmpeg of [process.env.LAUNCH_FILM_FFMPEG || "ffmpeg", old]) {
    const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: ffmpeg } });
    assert.equal(r.stdout, `saving a still: ${file} has no picture at 5.50 s\n`, ffmpeg);
  }
  assert.ok(!fs.existsSync(path.join(dir, "x.jpg")));
});
