"use strict";
// The paths launch-film takes and the ones it makes (bin/launch-film.js,
// PATH_MOST and the rooms after it). Linux takes no path of 4096 bytes, as
// its PATH_MAX counts the NUL that ends one: every file a command reads is
// held to 4095 bytes as a whole path, and every folder it writes to to that
// less the room the paths it makes there take, counted from the names the
// code gives them. Past its bound each is refused before any work, a
// --params-once file left as it was, in launch-film's words. Before, a
// check and frames into a folder of 4050 bytes ended in "ENAMETOOLONG: name
// too long, lstat the new '...'", said the folder was as it was, and left
// the run's part folder in it.
//
// The bounds are judged through build, from whole paths and none of the
// disk's, and through the command line, from folders deep enough; and a run
// of each command in a folder of exactly its bound, with earlier files in it
// to move aside, does its work and leaves nothing else, so the room is
// enough. The numbers are Linux's, where the tests run.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { tmp, sh, preload, EASYBRANDKIT_START, noChromeHere } = require("./tmp");
const { build, readArgv, readObject, PATH_MOST, NAME_MOST, SCAN_ROOM, STILLS_ROOM, FILM_ROOM } = require("../bin/launch-film");
const { available } = require("../src/ffmpeg");
const { findChrome } = require("../src/chrome");
const { cut } = require("../src/params");

const CLI = path.join(__dirname, "..", "bin", "launch-film.js");
const fixture = path.join(__dirname, "fixtures", "acme");
const words = path.join(fixture, "words.json");
const linux = process.platform !== "linux" && "the bounds are Linux's";
const noFfmpeg = !available() && "ffmpeg not found";
const noChrome = (!findChrome() && "Chrome not found") || noChromeHere;

const bytes = (text) => Buffer.byteLength(text);
// A whole path of `size` bytes in `base`, its names of `letter`, a letter of
// one byte, of two or of four, each at most 200 bytes, and not made.
function deep(base, size, letter = "d") {
  let at = base;
  while (bytes(at) < size) {
    const left = size - bytes(at) - 1;
    const most = left > 250 ? 200 : left;
    at = path.join(at, `${letter.repeat(Math.floor(most / bytes(letter)))}${"x".repeat(most % bytes(letter))}`);
  }
  assert.equal(bytes(at), size);
  return at;
}
const LETTERS = ["d", "é", "\u{1f3ac}"];
const run = (argv, options = {}) => spawnSync(process.execPath, [CLI, ...argv], { encoding: "utf8", timeout: 300_000, ...options });
// A Chrome to find and none to start: a render looks for Chrome before it
// reads its film.json, so one that ends at its film.json says something else
// where there is no Chrome, as in test.yml's ffmpeg-4-4. It leaves a file
// where it is started.
function chromeToFind() {
  const dir = tmp();
  const [chrome, started] = [path.join(dir, "chrome"), path.join(dir, "started")];
  fs.writeFileSync(chrome, `#!/bin/sh\n: > ${sh(started)}\nexit 1\n`, { mode: 0o755 });
  return { chrome, started: () => fs.existsSync(started) };
}
// The refusal of a folder of `size` bytes, called `what`, that `who` writes
// to, held to `most`.
const writes = (what, size, who, most, give) => `${what} is ${size} bytes as a whole path, and ${who} makes paths up to ${PATH_MOST - most} bytes longer in it, past the ${PATH_MOST} a path may have: ${give} whose whole path takes at most ${most} bytes`;

const [FILM, SCAN, STILLS] = [PATH_MOST - FILM_ROOM, PATH_MOST - SCAN_ROOM, PATH_MOST - STILLS_ROOM];
// A render's folder, by the name of its film: an earlier film of that name
// moved aside with its timeline, or its tries of the sound.
const RENDER = PATH_MOST - bytes("/.launch-film-part-9999999-12345678/.launch-film-sound-999999.mpeg");
const renderTo = (timeline) => PATH_MOST - bytes(`/.launch-film-part-9999999-12345678/.old/${timeline}`);

test("the room of each folder launch-film writes to holds the longest path the code makes in it, the process's number at 7 digits, and what easybrandkit 0.5.1 counts for the brand/ it is handed, and the README tells the bounds", { skip: linux }, () => {
  const part = "/.launch-film-part-9999999-12345678";
  const kit = `/.easybrandkit-part-9999999999-12345678/.replaced/${"n".repeat(NAME_MOST)}`;
  assert.deepEqual([PATH_MOST, NAME_MOST, SCAN, STILLS, FILM, RENDER], [4095, 255, 4036, 4016, 3744, 4029]);
  for (const inside of ["/.scan-video-9999999.txt", "/.scan-audio-9999999.txt", "/.cut-9999999-999999.jpg", "/.old/clip-999-a.jpg", "/.old/check.json"]) assert.ok(bytes(`${part}${inside}`) <= SCAN_ROOM, inside);
  for (const inside of ["/.work/.launch-film-read-9999999-999999.jpeg", "/.work/appstore-header.raw.png", "/.old/appstore-header.png"]) assert.ok(bytes(`${part}${inside}`) <= STILLS_ROOM, inside);
  for (const inside of [`/brand${kit}`, `/.old/brand${kit}`, `${part}/.work/.launch-film-read-9999999-999999.jpeg`, `${part}/.launch-film-sound-999999.mp4`, `${part}/.scan-video-9999999.txt`, "/.old/stills/appstore-header.png"]) assert.ok(bytes(`${part}${inside}`) <= FILM_ROOM, inside);
  // The brand/ in the part folder at its longest leaves easybrandkit the
  // room 0.5.1 holds it to, 305 bytes, so it is within its bound, 3790, or
  // the one the script the tests are given says (test/canary.test.js).
  assert.equal(bytes(kit), 305);
  const theirs = process.env.LAUNCH_FILM_TEST_EASYBRANDKIT;
  assert.ok(FILM + bytes(`${part}/brand`) <= (theirs ? require(path.resolve(theirs)).OUT_MOST : PATH_MOST - bytes(kit)));
  // The README gives the bounds as they are.
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
  for (const told of [`a path it reads to the ${PATH_MOST} bytes`, `${FILM} bytes for the film's folder of a plan`, `${SCAN} for the folder of \`check\` and of \`frames\``, `${STILLS} for the \`stills\` folder`, `${RENDER} for the folder a render writes film.mp4 to`,
    `more than ${NAME_MOST - ".timeline.json".length + ".mp4".length} characters for an .mp4 or ${NAME_MOST - ".timeline.json".length} for another kind`, `to ${NAME_MOST} characters, the most NTFS takes in one name`]) assert.ok(readme.includes(told), told);
});

test("each folder a command writes to, given or by default, and each file it reads is held to its bound as a whole path before any work, in letters of one byte, of two and of four, from the parameters and from flags alike, one at its bound taken and one of a byte more refused in launch-film's words", { skip: linux }, () => {
  // Each as what it is, its bound, the call for a path of it, and its words.
  const cases = [
    ["check's --out", SCAN, (at) => ({ command: "check", film: "/f.mp4", out: at }), (at) => writes(`--out ${cut(at)}`, SCAN + 1, "check", SCAN, "give a folder")],
    ["frames' --out", SCAN, (at) => ({ command: "frames", film: "/f.mp4", out: at }), (at) => writes(`--out ${cut(at)}`, SCAN + 1, "frames", SCAN, "give a folder")],
    ["check's folder by default", SCAN - "/check".length, (at) => ({ command: "check", film: `${at}/f.mp4` }), (at) => writes(`The folder by default, ${cut(`${at}/check`)},`, SCAN + 1, "check", SCAN, "give a folder with --out,")],
    ["frames' folder by default", SCAN - "/frames".length, (at) => ({ command: "frames", film: `${at}/f.mp4` }), (at) => writes(`The folder by default, ${cut(`${at}/frames`)},`, SCAN + 1, "frames", SCAN, "give a folder with --out,")],
    ["the film's folder of a render", RENDER, (at) => ({ command: "render", film: `${at}/film.json` }), (at) => writes(`The film's folder, ${cut(at)},`, RENDER + 1, "a render", RENDER, "give --output a file in a folder")],
    ["a render's --output", renderTo(`${"n".repeat(241)}.timeline.json`), (at) => ({ command: "render", film: "/f/film.json", output: `${at}/${"n".repeat(241)}.mp4` }), (at) => writes(`The folder of --output ${cut(`${at}/n`)}`, renderTo(`${"n".repeat(241)}.timeline.json`) + 1, "a render", renderTo(`${"n".repeat(241)}.timeline.json`), "give a file in a folder")],
    ["the stills' folder of a film.json", STILLS - "/stills".length, (at) => ({ command: "stills", source: `${at}/film.json` }), (at) => writes(`The stills' folder, ${cut(`${at}/stills`)},`, STILLS + 1, "a run of stills", STILLS, "move the film's folder, for a stills/ in it")],
    ["a plan's --out", FILM, (at) => ({ command: "plan", url: "acme.com", out: at }), (at) => writes(`--out ${cut(at)}`, FILM + 1, "a plan", FILM, "give a folder")],
    ["a plan's --out, given a kit", FILM, (at) => ({ command: "plan", url: "acme.com", out: at, brand: "/kit" }), (at) => writes(`--out ${cut(at)}`, FILM + 1, "a plan", FILM, "give a folder")],
    ["the one-go film's --out", FILM, (at) => ({ url: "acme.com", out: at }), (at) => writes(`--out ${cut(at)}`, FILM + 1, "the film in one go", FILM, "give a folder")],
    ["the --out of a site's stills", FILM, (at) => ({ command: "stills", source: "acme.com", out: at }), (at) => writes(`--out ${cut(at)}`, FILM + 1, "a run of stills", FILM, "give a folder")],
    ["check's film", PATH_MOST, (at) => ({ command: "check", film: at, out: "/o" })],
    ["frames' film", PATH_MOST, (at) => ({ command: "frames", film: at, out: "/o" })],
    ["a render's film.json", PATH_MOST, (at) => ({ command: "render", film: at, output: "/o/film.mp4" })],
    ["--cues", PATH_MOST, (at) => ({ command: "check", film: "/f.mp4", cues: at })],
    ["--words", PATH_MOST, (at) => ({ url: "acme.com", words: at })],
    ["--brand", PATH_MOST, (at) => ({ url: "acme.com", brand: at })],
    ["--easybrandkit", PATH_MOST, (at) => ({ url: "acme.com", easybrandkit: at })],
  ];
  const flags = ({ command, url, film, source, ...options }) => [...(command ? [command] : []), url || film || source, ...Object.entries(options).flatMap(([name, value]) => [`--${name}`, value])];
  for (const [label, most, call, words] of cases) {
    for (const letter of LETTERS) {
      const at = deep("/w", most, letter);
      const past = deep("/w", most + 1, letter);
      for (const read of [readObject, (object) => readArgv(flags(object))]) {
        assert.doesNotThrow(() => build(read(call(at))), `${label} at ${most}`);
        // A file of 4096 bytes is longer than any path as it is given.
        assert.throws(() => build(read(call(past))), words ? { message: words(past) } : { message: /(takes a path, and was|given is|given) (given )?4096 bytes, longer than any file's path: \/w\// }, `${label} at ${most + 1}`);
      }
    }
  }
  // The same as a path with . and .. in it, read as the system reads it.
  const at = deep("/w", SCAN);
  assert.doesNotThrow(() => build(readObject({ command: "check", film: "/f.mp4", out: `${at}/./x/..` })));
  assert.throws(() => build(readObject({ command: "check", film: "/f.mp4", out: `${path.dirname(at)}/./x/../${path.basename(at)}y` })), { message: /is 4037 bytes as a whole path/ });
});

// A relative path is whole only from the folder the run started in, which
// build does not read (test/pure.test.js), so the run gives it, as it takes
// its parameters. Here each is refused through flags and through
// --params-once, its file left as it was and nothing made, or taken, the
// file gone, and refused for the film, the film.json or the words that are
// not there, before any program is looked at.
test("a relative path and a folder by default are held to the same bounds from the folder the run starts in, by flags and by --params-once, whose file is left as it was by a refusal, with nothing made", { skip: linux || noFfmpeg }, () => {
  const base = fs.realpathSync.native(tmp());
  const jobs = tmp();
  const { chrome, started } = chromeToFind();
  const flags = ({ command, url, film, source, ...options }) => [...(command ? [command] : []), url || film || source, ...Object.entries(options).flatMap(([name, value]) => [`--${name}`, value])];
  const site = "/launch-film-acme.com";
  for (const [label, size, params, words, taken] of [
    ["check's --out", SCAN - 2, { command: "check", film: "/no.mp4", out: "o" }, () => writes("--out o", SCAN + 1, "check", SCAN, "give a folder"), /is not a file/],
    ["frames' folder by default", SCAN - "/frames".length, { command: "frames", film: "no.mp4" }, (from) => writes(`The folder by default, ${cut(`${from}/frames`)},`, SCAN + 1, "frames", SCAN, "give a folder with --out,"), /no\.mp4 could not be read as a video: no such file or directory \(ENOENT\)/],
    ["a render's film's folder", RENDER, { command: "render", film: "no.json" }, (from) => writes(`The film's folder, ${cut(from)},`, RENDER + 1, "a render", RENDER, "give --output a file in a folder"), /no\.json/],
    ["the stills' folder", STILLS - "/stills".length, { command: "stills", source: "no.json" }, (from) => writes(`The stills' folder, ${cut(`${from}/stills`)},`, STILLS + 1, "a run of stills", STILLS, "move the film's folder, for a stills/ in it"), /no\.json is not a file/],
    ["a plan's --out", FILM - 2, { command: "plan", url: "acme.com", out: "o", words: "/no-words.json" }, () => writes("--out o", FILM + 1, "a plan", FILM, "give a folder"), /no such file/],
    ["the one-go film's folder by default", FILM - site.length, { url: "acme.com", words: "/no-words.json" }, (from) => writes(`The film's folder by default, ${cut(`${from}${site}`)},`, FILM + 1, "the film in one go", FILM, "give a folder with --out,"), /no such file/],
    ["--words", PATH_MOST - "/w.json".length, { command: "plan", url: "acme.com", out: "/no-folder/o", words: "w.json" }, () => `--words w.json is ${PATH_MOST + 1} bytes as a whole path, longer than the ${PATH_MOST} a path may have: give a file whose whole path takes at most ${PATH_MOST} bytes`, /no such file/],
    ["a film", PATH_MOST - "/no.mp4".length, { command: "check", film: "no.mp4", out: "/no-folder/o" }, () => `The film no.mp4 is ${PATH_MOST + 1} bytes as a whole path, longer than the ${PATH_MOST} a path may have: give one whose whole path takes at most ${PATH_MOST} bytes`, /is not a file/],
  ]) {
    for (const past of [0, 1]) {
      const from = deep(path.join(base, "deep"), size + past, past ? "é" : "d");
      fs.mkdirSync(from, { recursive: true });
      const job = path.join(jobs, "job.json");
      fs.writeFileSync(job, JSON.stringify(params));
      const env = { ...process.env, LAUNCH_FILM_EASYBRANDKIT: "", LAUNCH_FILM_CHROME: chrome, CHROME_PATH: "" };
      const byFlags = run(flags(params), { cwd: from, env });
      const once = run(["--params-once", job], { cwd: from, env });
      assert.deepEqual([byFlags.status, once.status], [1, 1], `${label}: ${byFlags.stderr}${once.stderr}`);
      if (past) {
        assert.equal(byFlags.stderr, `launch-film: ${words(from)}\n`, label);
        assert.equal(once.stderr, `launch-film: ${words(from)}, and ${cut(job)} was left as it was\n`, label);
        assert.equal(fs.readFileSync(job, "utf8"), JSON.stringify(params), label);
      } else {
        for (const r of [byFlags, once]) {
          assert.match(r.stderr, taken, `${label}: ${r.stderr.slice(0, 300)}`);
          assert.doesNotMatch(r.stderr, /as a whole path|ENAMETOOLONG/, label);
        }
        assert.ok(!fs.existsSync(job), `${label}: taken, so its file goes`);
      }
      assert.deepEqual(fs.readdirSync(from), [], `${label}: made something`);
      fs.rmSync(path.join(base, "deep"), { recursive: true });
    }
  }
  assert.ok(!started(), "a Chrome was started");
});

// How many bytes a name may take is its disk's to say: ext4 takes
// 255, where NTFS takes 255 characters however many bytes they are, on Linux
// too. So the disk is asked, once the parameters are taken and before any
// work, for each name a call gives and the timeline's beside an --output,
// past folders that are not there yet, as a look at the whole path ends at
// the first of those. A render to an --output of 200 letters of two bytes
// ran to its end on ext4 and then failed in Node's words. The disk's own
// answer is the one here; NTFS's is made by a file loaded first, as ntfs-3g
// gives it: a name of 255 characters or fewer is one it can hold.
const holds256 = () => {
  try {
    fs.lstatSync(path.join(tmp(), "é".repeat(128)));
  } catch (err) {
    return err.code === "ENOENT";
  }
};
test("a name of 256 bytes or more and fewer than 255 characters is refused where the disk it is for takes none, before any work and in launch-film's words, by flags and by --params-once, whose file is gone then, and is taken where the disk answers as NTFS does", { skip: linux || noFfmpeg || (holds256() && "the disk of the temp folder takes a name of 256 bytes") }, () => {
  const base = fs.realpathSync.native(tmp());
  const jobs = tmp();
  const ntfs = path.join(jobs, "ntfs.js");
  fs.writeFileSync(ntfs, `const fs = require("fs");
const path = require("path");
for (const name of ["lstatSync", "statSync"]) {
  const real = fs[name];
  fs[name] = (file, options) => {
    try {
      return real(file, options);
    } catch (err) {
      if (err.code !== "ENAMETOOLONG" || String(file).split(path.sep).some((one) => one.length > 255)) throw err;
      if (options && options.throwIfNoEntry === false) return undefined;
      throw Object.assign(new Error(\`ENOENT: no such file or directory, \${name.replace("Sync", "")} '\${file}'\`), { code: "ENOENT", errno: -2 });
    }
  };
}
`);
  const { chrome, started } = chromeToFind();
  const env = { ...process.env, LAUNCH_FILM_EASYBRANDKIT: "", LAUNCH_FILM_CHROME: chrome, CHROME_PATH: "" };
  const flags = ({ command, url, film, source, ...options }) => [...(command ? [command] : []), url || film || source, ...Object.entries(options).flatMap(([name, value]) => [`--${name}`, value])];
  for (const long of ["é".repeat(128), "\u{1f3ac}".repeat(64)]) {
    assert.deepEqual([bytes(long), long.length], [256, 128]);
    for (const [params, what, size, ntfsSays] of [
      [{ command: "check", film: `${base}/${long}.mp4` }, "The film", 260, /\.mp4 is not a file/],
      [{ command: "render", film: `${base}/${long}/film.json` }, "The film.json", 256, /film\.json has problems/],
      [{ command: "stills", source: `${long}.json` }, "The film.json", 261, /^launch-film: \S+ is not a file\n$/],
      [{ command: "plan", url: "acme.com", words: `${base}/${long}` }, "--words", 256, /: no such file/],
      [{ command: "plan", url: "acme.com", brand: `${base}/${long}` }, "--brand", 256, /no brand\.json at/],
      [{ command: "check", film: "/no.mp4", cues: long }, "--cues", 256, /\/no\.mp4 is not a file/],
      [{ command: "plan", url: "acme.com", easybrandkit: `${base}/${long}/easybrandkit.js` }, "--easybrandkit", 256, null],
      [{ command: "check", film: "/no.mp4", out: `${base}/no-folder/${long}/again` }, "--out", 256, /\/no\.mp4 is not a file/],
      [{ command: "plan", url: "acme.com", words: "/no-words.json", out: `films/${long}` }, "--out", 256, /\/no-words\.json: no such file/],
      [{ command: "check", film: "/no.mp4", out: `https://x/${long}` }, "--out", 256, /\/no\.mp4 is not a file/],
      [{ command: "render", film: "/no.json", output: `no-folder/${long}.mp4` }, "--output", 260, /film\.json has problems/],
    ]) {
      const given = Object.values(params).find((value) => value.includes(long));
      const said = `${what} ${cut(given)} holds a name of ${size} bytes, longer than the disk it is for takes in one name: give a shorter one`;
      const job = path.join(jobs, "job.json");
      fs.writeFileSync(job, JSON.stringify(params));
      const byFlags = run(flags(params), { cwd: base, env });
      const once = run(["--params-once", job], { cwd: base, env });
      assert.deepEqual([byFlags.status, byFlags.stderr], [1, `launch-film: ${said}\n`]);
      assert.deepEqual([once.status, once.stderr], [1, `launch-film: ${said}, and ${cut(job)} was removed\n`]);
      assert.ok(!fs.existsSync(job));
      if (!ntfsSays) continue;
      const taken = run(flags(params), { cwd: base, env: { ...env, NODE_OPTIONS: preload(ntfs) } });
      assert.equal(taken.status, 1);
      assert.match(taken.stderr, ntfsSays, `${what}: ${taken.stderr}`);
      assert.doesNotMatch(taken.stderr, /holds a name|ENAMETOOLONG/);
    }
  }
  // The film's name fits, and its timeline's does not: 246 bytes of 125
  // characters, whose timeline takes 256. At 245 bytes both do.
  const name = `${"é".repeat(121)}.mp4`;
  assert.deepEqual([bytes(name), bytes(`${"é".repeat(121)}.timeline.json`)], [246, 256]);
  const beside = run(["render", "/no.json", "--output", name], { cwd: base, env });
  assert.equal(beside.stderr, `launch-film: --output's name takes 246 bytes, and the film's timeline beside it, ${cut(`${"é".repeat(121)}.timeline.json`)}, would take 256, more than the disk there takes in one name: give the film a shorter name\n`);
  for (const [output, options] of [[`${"é".repeat(120)}x.mp4`, env], [name, { ...env, NODE_OPTIONS: preload(ntfs) }]]) assert.match(run(["render", "/no.json", "--output", output], { cwd: base, env: options }).stderr, /film\.json has problems/);
  // The easybrandkit the setting names is looked at as itself.
  const setting = `/opt/${"é".repeat(128)}/easybrandkit.js`;
  const named = run(["plan", "acme.com"], { cwd: base, env: { ...env, LAUNCH_FILM_EASYBRANDKIT: setting } });
  assert.equal(named.stderr, `launch-film: LAUNCH_FILM_EASYBRANDKIT "${setting}" is a path, or holds a name, longer than the system takes: give the full path of easybrandkit's skills/easybrandkit/scripts/easybrandkit.js or of the easybrandkit that npm installed\n`);
  assert.deepEqual(fs.readdirSync(base), [], "nothing was made to ask");
  assert.ok(!started(), "a Chrome was started");
});

// macOS takes no path of 1024 bytes, however short its names, and counts it
// with the links on it followed, as /tmp is a link to /private/tmp there, so
// a path within the bound build holds it to can be too long for it. Its
// answer is the one it gives for a name too long for a disk, so such a path
// was told as a name in it that its disk takes. The whole path is asked for
// first, with the room of a folder a run writes to and in names of one
// letter. The system's answer is made here by a file loaded first, for each
// path of 1024 bytes or more.
test("a path longer than the system takes as a whole one, with what a run makes in a folder, as macOS takes none of 1024 bytes, is told as that and never as a name in it, before any work", { skip: linux }, () => {
  const base = fs.realpathSync.native(tmp());
  const mac = path.join(tmp(), "mac.js");
  fs.writeFileSync(mac, `const fs = require("fs");
for (const name of ["lstatSync", "statSync", "mkdirSync"]) {
  const real = fs[name];
  fs[name] = (file, ...rest) => {
    if (Buffer.byteLength(String(file)) > 1023) throw Object.assign(new Error(\`ENAMETOOLONG: name too long, \${name.replace("Sync", "")} '\${file}'\`), { code: "ENAMETOOLONG", syscall: name.replace("Sync", "") });
    return real(file, ...rest);
  };
}
`);
  // Each run that goes on ends at the ffmpeg, the words a plan is given or
  // the film.json of its stills that is not there, before any work.
  const env = { ...process.env, LAUNCH_FILM_FFMPEG: "/no-folder/ffmpeg", LAUNCH_FILM_EASYBRANDKIT: "", LAUNCH_FILM_CHROME: "", CHROME_PATH: "", NODE_OPTIONS: preload(mac) };
  const goesOn = /LAUNCH_FILM_FFMPEG points to \/no-folder\/ffmpeg, which is not there|\/no-words\.json: no such file| is not a file\n$/;
  // A path of `size` bytes, its last name of 199, in a folder that is there.
  const at = (size, ending = "") => {
    const folder = deep(base, size - 200);
    fs.mkdirSync(folder, { recursive: true });
    return path.join(folder, `${"n".repeat(199 - ending.length)}${ending}`);
  };
  const inside = (size, name) => {
    const folder = deep(base, size - 1 - name.length);
    fs.mkdirSync(folder, { recursive: true });
    return folder;
  };
  // A folder by default is asked for at its bound alone, as the film beside
  // it is told of first where it is past the system's own.
  const RENDER_ROOM = PATH_MOST - RENDER;
  for (const [argv, what, room, who, give, atBound] of [
    [(size) => ["check", "/no.mp4", "--out", at(size)], (args) => `--out ${cut(args[3])}`, SCAN_ROOM, "check", "give a folder"],
    [(size) => ["frames", "/no.mp4", "--out", at(size)], (args) => `--out ${cut(args[3])}`, SCAN_ROOM, "frames", "give a folder"],
    [(size) => ["check", path.join(inside(size, "check"), "no.mp4")], (args) => `The folder by default, ${cut(path.join(path.dirname(args[1]), "check"))},`, SCAN_ROOM, "check", "give a folder with --out,", true],
    [(size) => ["plan", "acme.com", "--words", "/no-words.json", "--out", at(size)], (args) => `--out ${cut(args[5])}`, FILM_ROOM, "a plan", "give a folder"],
    [(size) => ["render", "/no.json", "--output", path.join(at(size), "film.mp4")], (args) => `The folder of --output ${cut(args[3])}`, RENDER_ROOM, "a render", "give a file in a folder"],
    [(size) => ["stills", path.join(inside(size, "stills"), "no.json")], (args) => `The stills' folder, ${cut(path.join(path.dirname(args[1]), "stills"))},`, STILLS_ROOM, "a run of stills", "move the film's folder, for a stills/ in it", true],
  ]) {
    for (const size of atBound ? [1024 - room] : [1031, 1024 - room]) {
      const args = argv(size);
      const r = run(args, { env });
      assert.deepEqual([r.status, r.stderr], [1, `launch-film: ${what(args)} is ${size} bytes as a whole path, and ${who} makes paths up to ${room} bytes longer in it, longer than the system takes: ${give} whose whole path is shorter\n`], `${args[0]} at ${size}`);
    }
    const taken = run(argv(1023 - room), { env });
    assert.equal(taken.status, 1);
    assert.match(taken.stderr, goesOn, `${argv(1023 - room)[0]} at ${1023 - room}`);
  }
  const out = path.join(base, "o");
  for (const [argv, what] of [
    [(size) => ["check", at(size, ".mp4"), "--out", out], (args) => `The film ${cut(args[1])}`],
    [(size) => ["render", at(size, ".json"), "--output", path.join(out, "film.mp4")], (args) => `The film.json ${cut(args[1])}`],
    [(size) => ["check", "/no.mp4", "--out", out, "--cues", at(size)], (args) => `--cues ${cut(args[5])}`],
    [(size) => ["plan", "acme.com", "--out", out, "--brand", at(size), "--words", "/no-words.json"], (args) => `--brand ${cut(args[5])}`],
    [(size) => ["plan", "acme.com", "--out", out, "--words", at(size)], (args) => `--words ${cut(args[5])}`],
  ]) {
    for (const size of [1031, 1024]) {
      const args = argv(size);
      const r = run(args, { env });
      assert.deepEqual([r.status, r.stderr], [1, `launch-film: ${what(args)} is ${size} bytes as a whole path, longer than the system takes: give one whose whole path is shorter\n`], `${args[0]} at ${size}`);
    }
    const taken = run(argv(1000), { env });
    assert.equal(taken.status, 1);
    assert.doesNotMatch(taken.stderr, /longer than|ENAMETOOLONG/, argv(1000)[0]);
  }
  assert.ok(!fs.existsSync(out), "nothing was made to ask");
});

// launch-film run with `argv` from a folder that is removed as it starts,
// and with `env` beside the tests' own.
function goneWith(env, ...argv) {
  const from = path.join(fs.realpathSync.native(tmp()), "gone");
  fs.mkdirSync(from);
  return spawnSync("/bin/sh", ["-c", 'cd "$1" && rmdir "$1" && shift && exec "$@"', "sh", from, process.execPath, CLI, ...argv], { encoding: "utf8", timeout: 120_000, env: { ...process.env, ...env } });
}
const gone = (...argv) => goneWith({}, ...argv);

test("a relative path given from a folder that is gone is refused in launch-film's words, a --params-once file left as it was, and whole paths need no folder", { skip: linux || noFfmpeg }, () => {
  const jobs = fs.realpathSync.native(tmp());
  const job = path.join(jobs, "job.json");
  const said = "launch-film: The folder launch-film was started in is not there any more: run it from one that is there, or give whole paths";
  const flags = gone("check", "film.mp4", "--out", "/no-folder/o");
  assert.deepEqual([flags.status, flags.stderr], [1, `${said}\n`]);
  fs.writeFileSync(job, JSON.stringify({ command: "check", film: "/no.mp4", out: "o" }));
  const once = gone("--params-once", job);
  assert.deepEqual([once.status, once.stderr], [1, `${said}, and ${cut(job)} was left as it was\n`]);
  assert.ok(fs.existsSync(job));
  // A plan with no --out makes its folder where it runs.
  const plan = gone("plan", "acme.com", "--words", "/no-words.json");
  assert.deepEqual([plan.status, plan.stderr], [1, `${said}\n`]);
  for (const argv of [["check", "/no.mp4"], ["check", "/no.mp4", "--out", "/no-folder/o"]]) assert.equal(gone(...argv).stderr, "launch-film: /no.mp4 is not a file\n");
  assert.equal(gone("--version").status, 0);
  // Any other reason the system gives, as macOS does where a terminal may
  // not read the folder, by its code.
  const stub = path.join(jobs, "no-start.js");
  fs.writeFileSync(stub, 'process.cwd = () => { throw Object.assign(new Error("EPERM: operation not permitted, uv_cwd"), { code: "EPERM" }); };');
  const r = spawnSync(process.execPath, ["--require", stub, CLI, "check", "film.mp4"], { encoding: "utf8", timeout: 60_000 });
  assert.deepEqual([r.status, r.stderr], [1, "launch-film: The system does not give the path of the folder launch-film was started in (EPERM): run it from another folder, or give whole paths\n"]);
});

// A folder deeper than any path can name is there all the same, and what
// launch-film is given whole it reads and writes from there.
const DEEP = `
  const fs = require("fs");
  const name = "d".repeat(200);
  const [base, ...command] = process.argv.slice(1);
  process.chdir(base);
  for (let i = 0; i < 21; i++) {
    fs.mkdirSync(name);
    process.chdir(name);
  }
  const { status, stdout, stderr } = require("child_process").spawnSync(command[0], command.slice(1), { encoding: "utf8", timeout: 120_000 });
  for (let i = 0; i < 21; i++) {
    process.chdir("..");
    fs.rmdirSync(name);
  }
  console.log(JSON.stringify({ status, stdout, stderr }));`;

test("a relative path given from a folder whose own path is longer than the system takes is refused with what to do, and whole paths need none of it", { skip: linux || noFfmpeg }, () => {
  const base = fs.realpathSync.native(tmp());
  const deep = (...argv) => {
    const r = spawnSync(process.execPath, ["-e", DEEP, base, process.execPath, CLI, ...argv], { encoding: "utf8", timeout: 150_000 });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const check = deep("check", "film.mp4");
  assert.deepEqual([check.status, check.stderr], [1, "launch-film: The folder launch-film was started in has a path longer than the system takes: run it from a folder nearer the root, or give whole paths\n"]);
  assert.equal(deep("check", "/no.mp4").stderr, "launch-film: /no.mp4 is not a file\n");
  assert.deepEqual(fs.readdirSync(base), []);
});

// A path a run prints, and one in the parameters it gives for musicfit, is
// told from the folder the run was started in: where that one is gone, Node
// threw "ENOENT: no such file or directory, uv_cwd" as it was asked for it,
// and a check, stills and a plan ended so with their work done.
test("a run given every path whole does its work from a folder that is gone, and tells what it made by its whole path", { skip: linux || noFfmpeg }, () => {
  const base = fs.realpathSync.native(tmp());
  const film = path.join(base, "film.mp4");
  const made = spawnSync(process.env.LAUNCH_FILM_FFMPEG || "ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=25:d=1", "-f", "lavfi", "-i", "sine=f=440:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", film], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const job = path.join(base, "job.json");
  const once = path.join(base, "once");
  fs.writeFileSync(job, JSON.stringify({ command: "check", film, out: once }));
  const plan = path.join(base, "plan");
  const kit = ["--brand", fixture, "--words", words];
  for (const [argv, told] of [[["check", film], path.join(base, "check", "CHECK.md")], [["--params-once", job], path.join(once, "CHECK.md")], [["plan", "https://acme-notes.example", ...kit, "--out", plan], path.join(plan, "film.json")]]) {
    const r = gone(...argv);
    assert.equal(r.status, 0, `${argv[0]}: ${r.stderr}`);
    assert.ok(`${r.stdout}${r.stderr}`.includes(told), `${argv[0]}: ${r.stdout}${r.stderr}`);
    assert.ok(fs.existsSync(told), told);
  }
  assert.ok(!fs.existsSync(job));
  const track = path.join(base, "short.wav");
  assert.equal(spawnSync(process.env.LAUNCH_FILM_FFMPEG || "ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=f=440:d=1", track]).status, 0);
  fs.writeFileSync(path.join(plan, "film.json"), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(plan, "film.json"), "utf8")), music: track }));
  const { chrome, started } = chromeToFind();
  const short = goneWith({ LAUNCH_FILM_CHROME: chrome }, "render", path.join(plan, "film.json"));
  assert.equal(short.status, 1, short.stderr);
  assert.ok(short.stderr.includes(`"track": ${JSON.stringify(track)}`) && short.stderr.includes(`"out": ${JSON.stringify(path.join(plan, "music"))}`), short.stderr);
  assert.ok(!started(), "a Chrome was started");
});

test("stills of a film.json given whole are made from a folder that is gone, and told by their whole path", { skip: linux || noFfmpeg || noChrome }, () => {
  const plan = path.join(fs.realpathSync.native(tmp()), "plan");
  const told = path.join(plan, "stills", "STILLS.md");
  for (const argv of [["plan", "https://acme-notes.example", "--brand", fixture, "--words", words, "--out", plan], ["stills", path.join(plan, "film.json"), "--for", "og"]]) {
    const r = gone(...argv);
    assert.equal(r.status, 0, `${argv[0]}: ${r.stderr}`);
    if (argv[0] === "stills") assert.ok(`${r.stdout}${r.stderr}`.includes(told), `${r.stdout}${r.stderr}`);
  }
  assert.ok(fs.existsSync(told), told);
});

test("a kit's folder whose brand.json would pass the longest path is told of so, not as one with no brand.json, and one whose brand.json takes 4095 bytes is planned with", { skip: linux }, () => {
  const base = fs.realpathSync.native(tmp());
  const out = path.join(base, "film");
  const most = PATH_MOST - "/brand.json".length;
  for (const size of [most, most + 1]) {
    const kit = deep(path.join(base, "kit"), size, "é");
    fs.mkdirSync(kit, { recursive: true });
    const { logos, ...rest } = JSON.parse(fs.readFileSync(path.join(fixture, "brand.json"), "utf8"));
    if (size === most) fs.writeFileSync(path.join(kit, "brand.json"), JSON.stringify({ name: rest.name, url: rest.url }));
    const r = run(["plan", "https://acme-notes.example", "--brand", kit, "--words", words, "--out", out]);
    if (size === most) {
      assert.equal(r.status, 0, r.stderr);
      assert.ok(fs.existsSync(path.join(out, "brand", "brand.json")));
    } else {
      assert.equal(r.status, 1);
      assert.equal(r.stderr, `launch-film: --brand ${cut(kit)} is a folder whose brand.json takes 4096 bytes as a whole path, longer than the 4095 a path may have: give a kit's folder whose whole path takes at most 4084 bytes\n`);
    }
    fs.rmSync(path.join(base, "kit"), { recursive: true });
    fs.rmSync(out, { recursive: true, force: true });
  }
});

// Two seconds of picture and sound.
let sample = "";
function film() {
  if (sample) return sample;
  const file = path.join(tmp(), "film.mp4");
  const made = spawnSync(process.env.LAUNCH_FILM_FFMPEG || "ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=25:d=2", "-f", "lavfi", "-i", "sine=f=440:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", file], { encoding: "utf8", timeout: 60_000 });
  assert.equal(made.status, 0, made.stderr);
  return (sample = file);
}
// What a run leaves in a folder: its files, hidden ones too, by name.
const holds = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory()).map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name))).sort();
// Earlier files in a folder, which a run replaces.
const earlier = (dir, names) => {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of names) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), "earlier");
  }
};
const replaced = (dir, names) => {
  for (const name of names) assert.notEqual(fs.readFileSync(path.join(dir, name), "latin1"), "earlier", `${name} was not replaced`);
};

test("check and frames of a film whose path takes 4095 bytes, into a folder of exactly 4036 that holds earlier files of theirs, do their work and leave nothing else there", { skip: linux || noFfmpeg }, () => {
  const base = fs.realpathSync.native(tmp());
  const at = `${deep(path.join(base, "film"), PATH_MOST - "/film.mp4".length, "é")}/film.mp4`;
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.copyFileSync(film(), at);
  assert.equal(bytes(at), PATH_MOST);
  for (const [command, before] of [["check", ["CHECK.md", "check.json", "sheet.png", "wave.png"]], ["frames", ["sheet.jpg", "still-1.jpg", "still-12.jpg"]]]) {
    const out = deep(path.join(base, command), SCAN, "\u{1f3ac}");
    earlier(out, before);
    const r = run([command, at, "--out", out]);
    assert.equal(r.status, 0, r.stderr);
    replaced(out, before);
    assert.deepEqual(holds(out).filter((name) => name.startsWith(".")), [], command);
    assert.ok(command === "frames" || holds(out).join() === before.join(), holds(out).join());
  }
});

// easybrandkit's stand-in makes the longest path 0.5.1 counts in the folder
// it is handed, as it moves a file of an earlier kit aside, and leaves a
// file there whose path takes as much; the second plan then moves that kit
// aside whole.
test("a plan whose easybrandkit takes all the room it is left, into a film's folder of exactly 3744 bytes, twice, makes its film and leaves nothing else there", { skip: linux || noChromeHere }, () => {
  const base = fs.realpathSync.native(tmp());
  const saw = path.join(base, "saw.json");
  const kit = path.join(base, "easybrandkit.js");
  const all = path.join("k".repeat(49), `${"k".repeat(250)}.txt`);
  assert.equal(1 + bytes(all), FILM_ROOM - bytes("/.launch-film-part-9999999-12345678/.old/brand"));
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs");
const path = require("path");
const part = path.join(out, ".easybrandkit-part-9999999999-0a1b2c3d");
fs.mkdirSync(path.join(part, ".replaced"), { recursive: true });
fs.writeFileSync(path.join(part, ".replaced", "n".repeat(255)), "");
fs.rmSync(part, { recursive: true });
fs.cpSync(${JSON.stringify(fixture)}, out, { recursive: true });
fs.mkdirSync(path.join(out, ${JSON.stringify(path.dirname(all))}), { recursive: true });
fs.writeFileSync(path.join(out, ${JSON.stringify(all)}), "");
fs.writeFileSync(${JSON.stringify(saw)}, String(Buffer.byteLength(out)));
`);
  const out = deep(path.join(base, "films"), FILM, "é");
  fs.mkdirSync(out, { recursive: true });
  const job = path.join(base, "job.json");
  for (const time of [1, 2]) {
    fs.writeFileSync(job, JSON.stringify({ command: "plan", url: "http://127.0.0.1:9/", out, words, easybrandkit: kit }));
    const r = run(["--params-once", job], { env: { ...process.env, LAUNCH_FILM_EASYBRANDKIT: "", CHROME_PATH: "", LAUNCH_FILM_CHROME: "" } });
    assert.equal(r.status, 0, `${time}: ${r.stderr}`);
    assert.ok(!fs.existsSync(job));
    const size = Number(fs.readFileSync(saw, "utf8"));
    assert.ok(size + 1 + bytes(all) <= PATH_MOST && size > FILM, `${size}`);
    assert.deepEqual(holds(out), [...fs.readdirSync(fixture), all].map((name) => path.join("brand", name)).concat("film.json", "words.json").sort(), `${time}`);
  }
});

// The film of one clip: the kit's logo, 2.5 s.
function filmFolder(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ brand: "brand/brand.json", look: "launch", music: false, sfx: false, clips: [{ kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] }));
  return path.join(dir, "film.json");
}

test("a render in a film's folder of exactly 4029 bytes, one to an --output of 245 bytes in a folder of 3799, and the stills of a film whose stills/ takes 4016, each with earlier files of its own there, do their work and leave nothing else", { skip: linux || noFfmpeg || noChrome, timeout: 600_000 }, () => {
  const base = fs.realpathSync.native(tmp());
  const kit = fs.readdirSync(fixture).map((name) => path.join("brand", name));
  const own = deep(path.join(base, "render"), RENDER, "é");
  const file = filmFolder(own);
  earlier(own, ["film.mp4", "film.timeline.json"]);
  const r = run(["render", file]);
  assert.equal(r.status, 0, r.stderr);
  replaced(own, ["film.mp4", "film.timeline.json"]);
  assert.deepEqual(holds(own), [...kit, "film.json", "film.mp4", "film.timeline.json"].sort());

  const name = `${"é".repeat(120)}x`;
  const names = [`${name}.mp4`, `${name}.timeline.json`];
  assert.deepEqual(names.map(bytes), [245, NAME_MOST]);
  assert.equal(renderTo(names[1]), 3799);
  const folder = deep(path.join(base, "output"), 3799, "\u{1f3ac}");
  earlier(folder, names);
  const film = filmFolder(path.join(base, "film"));
  const to = run(["render", film, "--output", path.join(folder, names[0])]);
  assert.equal(to.status, 0, to.stderr);
  replaced(folder, names);
  assert.deepEqual(holds(folder), [...names].sort());

  const still = deep(path.join(base, "still"), STILLS - "/stills".length);
  const source = filmFolder(still);
  earlier(path.join(still, "stills"), ["STILLS.md", "chrome-marquee.png"]);
  const s = run(["stills", source, "--for", "og,chrome"]);
  assert.equal(s.status, 0, s.stderr);
  replaced(path.join(still, "stills"), ["STILLS.md", "chrome-marquee.png"]);
  assert.deepEqual(holds(still).filter((one) => /(^|\/)\./.test(one)), []);
});
