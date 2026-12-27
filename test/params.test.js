"use strict";

// The options as one JSON object (--params -, --params-once <file>, --params
// <file>), the command line's --, and the proofs of the owner's rule of
// 2026-11-23: no value from outside on any command line. The hostile values
// are those of I8; the canary of I9 is in canary.test.js. A plan given a kit
// and the page's words runs offline and starts no program, so most runs
// here are such plans, or refusals before any work.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { tmp, preload, EASYBRANDKIT_START } = require("./tmp");

const root = path.join(__dirname, "..");
const CLI = path.join(root, "bin", "launch-film.js");
const PARAMS = path.join(root, "src", "params.js");
const fixture = path.join(__dirname, "fixtures", "acme");
const words = path.join(fixture, "words.json");
const dir = tmp("params-");
const { readArgv, readObject, build, PATH_MOST } = require("../bin/launch-film.js");

const first = (text) => String(text).split("\n")[0];
const write = (name, value) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value));
  return file;
};
const kit = (argv, options = {}) => spawnSync(process.execPath, [...(options.node || []), CLI, ...argv], { cwd: dir, encoding: "utf8", timeout: 300000, killSignal: "SIGKILL", ...options });
const runParams = (object, options = {}) => kit(["--params", "-"], { ...options, input: typeof object === "string" ? object : JSON.stringify(object) });
// A file of parameters as the kit's words name it: its path cut after 100
// characters, as src/params.js cuts it, which a long TMPDIR makes a test's
// paths reach.
const asNamed = (file) => require(PARAMS).cut(file);
const HOW = 'give the parameters as one JSON object, like {"command": "plan", "url": "acme.com", "out": "film/acme"}';
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
// What each command takes, as its refusal lists it.
const TAKES = {
  plan: "--out, --brand, --words, --easybrandkit, --look, --seconds, --aspect, --no-music, --no-sfx and --verbose",
  url: "--out, --brand, --words, --easybrandkit, --look, --seconds, --aspect, --no-music, --no-sfx, --verbose, --jobs and --keep",
};

// A command line's words as the parameters give them: the command (none for
// the one-go film), what it reads by its member, and each option by its
// flag's name without the two dashes. Words a command line alone can hold,
// a single dash or a second argument, have no member: null.
const COMMANDS = ["plan", "render", "frames", "check", "stills", "looks", "types", "icons", "doctor"];
const MEMBER = { make: "url", plan: "url", render: "film", frames: "film", check: "film", stills: "source", icons: "word" };
const SWITCHES = new Set(["--keep", "--verbose", "--no-music", "--no-sfx"]);
// An option named __proto__ is a member of its own, as JSON.parse makes it.
function paramsOf(args) {
  const p = [];
  const reads = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const eq = a.indexOf("=");
    if (a === "-h" || a === "--help") p.push(["help", true]);
    else if (a === "-v" || a === "--version") p.push(["version", true]);
    else if (SWITCHES.has(a)) p.push([a.slice(2), true]);
    else if (a.startsWith("--") && eq > 0) p.push([a.slice(2, eq), a.slice(eq + 1)]);
    else if (a.startsWith("--")) p.push([a.slice(2), args[i + 1] === undefined || args[i + 1].startsWith("--") ? "" : args[++i]]);
    else if (a.startsWith("-")) return null;
    else reads.push(a);
  }
  const command = COMMANDS.includes(reads[0]) ? reads.shift() : "make";
  if (reads.length > 1) return null;
  if (command !== "make") p.unshift(["command", command]);
  if (reads.length) p.push([MEMBER[command], reads[0]]);
  return Object.fromEntries(p);
}

// The kit run without waiting, so a test can read its output slowly or look
// at /proc while it works.
function runAsync(argv, { input, env = process.env, cwd = dir } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...argv], { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (status, signal) => resolve({ status, signal, stdout, stderr }));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

// The plan of the test's kit and words, offline and with no program, into
// `out`: as flags, and as the parameters give the same.
const planArgs = (out) => ["plan", "https://acme-notes.example", "--brand", fixture, "--words", words, "--out", out, "--look", "pop", "--seconds", "30", "--aspect", "9:16", "--no-music", "--no-sfx", "--verbose"];
const planParams = (out) => ({ command: "plan", url: "https://acme-notes.example", brand: fixture, words, out, look: "pop", seconds: 30, aspect: "9:16", "no-music": true, "no-sfx": true, verbose: true });
// Every file under a folder, with its text.
const files = (at) => Object.fromEntries(fs.readdirSync(at, { recursive: true }).filter((name) => fs.statSync(path.join(at, name)).isFile()).sort().map((name) => [name, fs.readFileSync(path.join(at, name), "utf8")]));

test("the parameters in each of the three spellings plan as the same flags do: --params - from stdin, --params-once from a file it removes, --params from a file it keeps, each also as --name=value", () => {
  const flags = kit(planArgs(path.join(dir, "spelled-flags")));
  assert.equal(flags.status, 0, flags.stderr);
  const want = files(path.join(dir, "spelled-flags"));
  assert.ok(want["film.json"] && want["words.json"] && want[path.join("brand", "brand.json")]);
  // One line and a line feed, as makersmcp writes it.
  for (const [name, argv] of [["stdin", ["--params", "-"]], ["stdin-eq", ["--params=-"]]]) {
    const out = path.join(dir, `spelled-${name}`);
    const r = kit(argv, { input: `${JSON.stringify(planParams(out))}\n` });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(files(out), want, name);
  }
  for (const spelling of ["--params-once", "--params"]) {
    for (const eq of [false, true]) {
      const out = path.join(dir, `spelled${spelling}-${eq}`);
      // A file an editor saved with a byte order mark is read as well.
      const file = write(`spelled${spelling}-${eq}.json`, `\ufeff${JSON.stringify(planParams(out), null, 2)}\n`);
      const r = kit(eq ? [`${spelling}=${file}`] : [spelling, file]);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(files(out), want, `${spelling} ${eq}`);
      assert.equal(fs.existsSync(file), spelling === "--params", `${spelling} ${eq}`);
    }
  }
  // A name without a folder is read from the folder the run is in.
  write("relative.json", planParams(path.join(dir, "spelled-relative")));
  const relative = kit(["--params-once", "relative.json"]);
  assert.equal(relative.status, 0, relative.stderr);
  assert.ok(!fs.existsSync(path.join(dir, "relative.json")));
  assert.deepEqual(files(path.join(dir, "spelled-relative")), want);
});

// The same options, built from a command line's words and from its
// parameters, for each command and the options it takes.
test("readArgv and readObject fill one record that build makes the same options of, for every command and every option, numbers as text or as JSON numbers and lists as a comma text or a list", () => {
  const out = path.join(dir, "out");
  const same = (args, object = paramsOf(args)) => {
    const flags = build(readArgv(args));
    const params = build(readObject(object));
    assert.deepEqual({ ...params, from: "argv" }, flags, args.join(" "));
    return params;
  };
  const plans = ["--out", out, "--brand", fixture, "--words", words, "--easybrandkit", "/x/easybrandkit.js", "--look", "aurora", "--seconds", "25.5", "--aspect", "9:16", "--no-music", "--no-sfx", "--verbose"];
  for (const args of [
    ["acme.com", ...plans, "--jobs", "3", "--keep"],
    ["plan", "acme.com", ...plans],
    ["render", "film/acme/film.json", "--jobs", "1", "--keep", "--output", "film/acme/movie.mp4"],
    ["frames", "film/acme/film.mp4", "--out", out],
    ["check", "film/acme/film.mp4", "--out", out, "--expect", "1920x1080@25", "--seconds", "20-40", "--lufs", "-14", "--cues", "music/cues.json", "--cuts", "1.5,3", "--allow", "27-30,0-0.5"],
    ["stills", "acme.com", ...plans, "--for", "ph,og"],
    ["stills", "film/acme/film.json", "--for", "x", "--easybrandkit", "/x/easybrandkit.js"],
    ["looks"], ["types"], ["doctor"], ["icons", "rocket"], ["icons"],
  ]) same(args);
  // makersmcp writes an integer or a number as a JSON number, a list as one
  // comma text, a switch as true and the used kit's script by its flag's
  // name; easycaptionkit's CAPTIONS.md gives check its film alone.
  for (const [object, args] of [
    [{ command: "plan", url: "acme.com", easybrandkit: "/m/easybrandkit.js", out, seconds: 30, look: "launch" }, ["plan", "acme.com", "--easybrandkit", "/m/easybrandkit.js", "--out", out, "--seconds", "30", "--look", "launch"]],
    [{ url: "acme.com", jobs: 2, keep: true, "no-music": true, out }, ["acme.com", "--jobs", "2", "--keep", "--no-music", "--out", out]],
    [{ command: "make", url: "acme.com" }, ["acme.com"]],
    [{ command: "render", film: "film.json", jobs: 1 }, ["render", "film.json", "--jobs", "1"]],
    [{ command: "stills", source: "film.json", for: "ph,og" }, ["stills", "film.json", "--for", "ph,og"]],
    [{ command: "stills", source: "acme.com", for: ["ph", "og"], out }, ["stills", "acme.com", "--for", "ph,og", "--out", out]],
    [{ command: "check", film: "f.mp4", lufs: -14, seconds: "28-32", expect: "1920x1080@25", allow: ["27-30", "0-0.5"], out }, ["check", "f.mp4", "--lufs", "-14", "--seconds", "28-32", "--expect", "1920x1080@25", "--allow", "27-30,0-0.5", "--out", out]],
    [{ command: "check", film: "./captions/captioned.mp4" }, ["check", "./captions/captioned.mp4"]],
    [{ command: "looks" }, ["looks"]],
    [{ command: "types" }, ["types"]],
    [{ command: "check", film: "f.mp4", seconds: 30.5 }, ["check", "f.mp4", "--seconds", "30.5"]],
  ]) same(args, object);
  // Cuts as a list of numbers are seconds, never a file's name.
  const cuts = build(readObject({ command: "check", film: "f.mp4", cuts: [0, 1.5, 3] }));
  assert.deepEqual(cuts.flags.cuts, [0, 1.5, 3]);
  // A switch given false is no switch.
  assert.deepEqual(build(readObject({ url: "acme.com", "no-music": false, keep: false })).flags, {});
  // The help and the version, on the command line alone.
  assert.equal(build(readArgv(["--help"])).help, true);
  assert.equal(build(readArgv(["--out", "x"])).help, true);
  assert.equal(build(readArgv(["plan", "acme.com", "-v"])).version, true);
});

// The lead's fix of 2026-12-16, found by reframekit's verify: a
// --params-once file was removed as soon as it was read, before its text
// was parsed and its members checked, so a video or a JSON file of the
// user's given there by mistake was lost, and no refusal said so.
test("a --params-once file is removed only once its parameters are taken: a film, a film.json, its timeline, a kit's brand.json and the other JSON files launch-film writes given there by mistake are refused and left byte for byte, and so is a file of parameters launch-film refuses, each refusal saying so", () => {
  // A film's first bytes and 4 KB of random ones, which are no UTF-8 text,
  // as a film's bytes are not: refused as such before JSON is looked for
  // (src/params.js, as every kit's).
  const film = write("mistake.mp4", Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.from([0xff, 0xfe]), require("node:crypto").randomBytes(4096)]));
  const plan = files(fixture);
  const made = path.join(dir, "mistake-plan");
  assert.equal(kit(planArgs(made)).status, 0);
  const timeline = write("mistake.timeline.json", { film: "film.json", seconds: 28, look: "pop", clips: [{ index: 1, kind: "scene", start: 0, seconds: 2 }] });
  const check = write("mistake-check.json", { file: "film.mp4", pass: true, failed: [], warnings: [], checks: [] });
  for (const [file, said] of [
    [film, new RegExp(`^--params-once ${escaped(asNamed(film))} is not UTF-8 text: `)],
    [path.join(made, "film.json"), /^--\w+ is not (?:an option of|read by) launch-film|^--version is not an option of the parameters/],
    [path.join(made, "words.json"), /^--\w+ is not an option of launch-film <url>/],
    [path.join(made, "brand", "brand.json"), /^--version is not an option of the parameters/],
    [timeline, /^film is not read by launch-film <url>, which takes the site's address as url$/],
    [check, /^--file is not an option of launch-film <url>/],
    [write("mistake-unknown.json", { command: "looks", wat: 1 }), /^--wat is not an option of launch-film looks, which takes no options$/],
    [write("mistake-bounds.json", { command: "render", film: "film.json", jobs: 9 }), /^--jobs "9": give a whole number from 1 to 4$/],
    [write("mistake-output.json", { command: "render", film: "film.json", output: "film/movie.m3u8" }), /^--output \S+movie\.m3u8: \.m3u8 is no kind of film file launch-film writes as one file/],
    [write("mistake-list.json", [{ command: "looks" }]), /holds a list, not one JSON object: /],
  ]) {
    const before = fs.readFileSync(file);
    const r = kit(["--params-once", file]);
    assert.equal(r.status, 1, r.stderr);
    // What became of the file said at the end, before a sentence's period.
    const line = r.stderr.replace(/^launch-film: /, "").replace(/\n$/, "");
    const tail = `, and ${asNamed(file)} was left as it was`;
    const at = line.lastIndexOf(tail);
    assert.ok(at > 0 && [line.length - tail.length, line.length - tail.length - 1].includes(at), r.stderr);
    assert.equal(r.stderr.split("\n").length, 2, r.stderr);
    assert.match(line.slice(0, at), said, file);
    assert.deepEqual(fs.readFileSync(file), before, file);
  }
  assert.deepEqual(files(fixture), plan);
  // A refusal once the parameters are taken, as of a film that is not
  // there, says the file was removed.
  const gone = write("mistake-gone.json", { command: "stills", source: path.join(dir, "no-film.json") });
  const r = kit(["--params-once", gone]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, `launch-film: ${asNamed(path.join(dir, "no-film.json"))} is not a file, and ${asNamed(gone)} was removed\n`);
  assert.ok(!fs.existsSync(gone));
});

// The lead's fix 1b of 2026-12-16, found by launch-film's verify: the form
// of the address the film in one go, a plan and stills read was judged once
// the --params-once file was gone, so an address that is none was refused
// saying the file was removed, where a plan given none left it: every
// command refuses one now with the rest of the parameters, in its own words.
test("an address that is none, or none given, leaves a --params-once file as it was for the film in one go, a plan and stills alike, each refused in its own words with exit 1 and saying so", () => {
  for (const object of [
    { url: "ftp://x.com" }, { url: "not an address" }, { url: "" }, { url: "localhost:3000" }, { command: "make" }, { command: "make", url: "javascript:alert(1)" },
    { command: "plan" }, { command: "plan", url: "ftp://x.com" }, { command: "plan", url: "localhost:3000" }, { command: "plan", url: "a b.com" },
    { command: "stills", source: "ftp://x.com" }, { command: "stills", source: "[::1]:8080" },
  ]) {
    const file = write("no-address.json", object);
    const before = fs.readFileSync(file);
    const r = kit(["--params-once", file]);
    assert.equal(r.status, 1, `${JSON.stringify(object)}: ${r.stderr}`);
    let words;
    assert.throws(() => build(readObject(object)), (err) => (words = err.message, true));
    // Before a sentence's period, as params.js says it.
    const left = `, and ${asNamed(file)} was left as it was`;
    assert.equal(r.stderr, `launch-film: ${words.endsWith(".") ? `${words.slice(0, -1)}${left}.` : `${words}${left}`}\n`, JSON.stringify(object));
    assert.deepEqual(fs.readFileSync(file), before, JSON.stringify(object));
  }
  // The same words on the command line, as the flags' tests give them.
  assert.equal(kit(["plan", "ftp://x.com"]).stderr, "launch-film: give the site's address, e.g. launch-film plan example.com\n");
  assert.equal(kit(["stills", "ftp://x.com"]).stderr, 'launch-film: "ftp://x.com" is not an address or a film.json\n');
  assert.equal(kit(["ftp://x.com"]).stderr, 'launch-film: "ftp://x.com" is not a command or an address. Run launch-film --help.\n');
});

test("a --params-once file is gone before the run looks at any folder it writes in and before it starts its first program, in a plan and in a render", () => {
  const watched = path.join(__dirname, "fixtures", "watched.js");
  // A plan of the test's kit, which looks at its folder and starts nothing.
  const out = path.join(dir, "once-watched");
  const file = write("once-watched.json", planParams(out));
  const log = path.join(dir, "once-watched.log");
  const r = kit(["--params-once", file], { node: ["--require", watched], env: { ...process.env, WATCHED_FILE: file, WATCHED_FOLDER: out, WATCHED_LOG: log } });
  assert.equal(r.status, 0, r.stderr);
  const lines = fs.readFileSync(log, "utf8").trim().split("\n");
  assert.ok(lines.length >= 3, lines.join("\n"));
  assert.deepEqual(lines.filter((line) => !line.startsWith("gone ")), []);
  // A render, which asks ffmpeg, ffprobe and Chrome their versions first:
  // a Chrome of the test's own, so none is needed.
  const chrome = path.join(dir, "watched-chrome");
  fs.writeFileSync(chrome, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const renderLog = path.join(dir, "once-render.log");
  const job = write("once-render.json", { command: "render", film: path.join(out, "film.json"), output: path.join(out, "movie.mp4") });
  const render = kit(["--params-once", job], { node: ["--require", watched], env: { ...process.env, LAUNCH_FILM_CHROME: chrome, WATCHED_FILE: job, WATCHED_FOLDER: out, WATCHED_LOG: renderLog } });
  assert.equal(render.status, 1, render.stderr);
  const started = fs.readFileSync(renderLog, "utf8").trim().split("\n");
  assert.ok(started.some((line) => / spawn(?:Sync)? /.test(line)), started.join("\n"));
  assert.deepEqual(started.filter((line) => !line.startsWith("gone ")), []);
  assert.ok(!fs.existsSync(job));
});

// A failure's words are written whole before the process ends, as a reader
// that reads slowly takes them in parts: process.exit dropped what a pipe
// had not taken yet, 154 KB of a failure of 450 KB.
test("a long refusal or failure reaches a reader that reads slowly whole, and the process ends once it is written", async () => {
  const kitDir = path.join(dir, "drain-kit");
  fs.cpSync(fixture, kitDir, { recursive: true });
  const brandFile = path.join(kitDir, "brand.json");
  const brand = JSON.parse(fs.readFileSync(brandFile, "utf8"));
  brand.logos = Array.from({ length: 3000 }, (_, i) => ({ file: `/outside/of/the/kit/logo-${i}-${"x".repeat(40)}.png`, where: "header" }));
  fs.writeFileSync(brandFile, JSON.stringify(brand));
  const out = path.join(dir, "drain-out");
  const child = spawn(process.execPath, [CLI, "plan", "https://acme-notes.example", "--brand", kitDir, "--words", words, "--out", out], { cwd: dir, env: { ...process.env, LAUNCH_FILM_CONFINE: "1" }, stdio: ["ignore", "pipe", "pipe"] });
  child.stderr.pause();
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  setTimeout(() => child.stderr.resume(), 1500);
  const code = await new Promise((resolve) => child.on("close", resolve));
  assert.equal(code, 1);
  assert.ok(stderr.length > 100000, `${stderr.length} bytes`);
  assert.match(stderr, /names files outside its folder, which LAUNCH_FILM_CONFINE does not allow: logos\[0\]\.file/);
  assert.match(stderr, /logos\[2999\]\.file "[^"]*" is outside brand\.json's folder\n(?:launch-film: [^\n]*\n)?$/);
});

// launch-film's verify: with a reader of stderr that never reads, the same
// failure held the process for good, past a SIGTERM too, as the write that
// waits for the pipe to take its words had no end. It gives up once the
// pipe has taken nothing for 10 s, and the process ends. A run with more to
// say waits so once: a plan with --verbose, whose easybrandkit said more
// than a pipe holds, waited 10 s for each part of it.
test("a failure written to a stderr nobody reads ends the process once the pipe has taken nothing for 10 s, a SIGTERM sent meanwhile too, as does a plan with --verbose whose easybrandkit says more than a pipe holds, and none leaves a process", async () => {
  const kitDir = path.join(dir, "stuck-kit");
  fs.cpSync(fixture, kitDir, { recursive: true });
  const brandFile = path.join(kitDir, "brand.json");
  const brand = JSON.parse(fs.readFileSync(brandFile, "utf8"));
  brand.logos = Array.from({ length: 3000 }, (_, i) => ({ file: `/outside/of/the/kit/logo-${i}-${"x".repeat(40)}.png`, where: "header" }));
  fs.writeFileSync(brandFile, JSON.stringify(brand));
  const loud = path.join(dir, "stuck-loud");
  fs.mkdirSync(loud);
  fs.writeFileSync(path.join(loud, "easybrandkit.js"), `${EASYBRANDKIT_START}process.stderr.write(("x".repeat(99) + "\\n").repeat(4500), () => process.exit(1));\n`);
  await Promise.all([["failure", null, "--brand", kitDir], ["stopped", "SIGTERM", "--brand", kitDir], ["verbose", null, "--easybrandkit", path.join(loud, "easybrandkit.js"), "--verbose"]].map(async ([name, signal, ...more]) => {
    const started = Date.now();
    const child = spawn(process.execPath, [CLI, "plan", "https://acme-notes.example", "--words", words, "--out", path.join(dir, `stuck-out-${name}`), ...more],
      { cwd: dir, env: { ...process.env, LAUNCH_FILM_CONFINE: "1" }, stdio: ["ignore", "ignore", "pipe"] });
    // Never read: the pipe fills and stays full. The signal comes once the
    // failure is being written, which a "readable" listener tells, as it has
    // Node take what it keeps for one and no more: sent 2 s after the start,
    // it came before the failure on a machine at work, and the run stopped.
    child.stderr.pause();
    let sent = null;
    if (signal) child.stderr.once("readable", () => setTimeout(() => (sent = child.kill(signal)), 500).unref());
    const ended = await Promise.race([new Promise((resolve) => child.on("exit", (code, sig) => resolve({ code, sig }))), new Promise((resolve) => setTimeout(() => resolve(null), 30000))]);
    const took = Date.now() - started;
    if (!ended) child.kill("SIGKILL");
    child.stderr.destroy();
    assert.ok(ended, `${name}: the process still ran after ${took} ms`);
    assert.equal(sent, signal && true, `${name}: the signal was sent`);
    assert.ok(took < 20000, `${name}: it took ${took} ms`);
    assert.ok(took >= 9000, `${name}: it gave up after ${took} ms, before the reader had taken nothing for 10 s`);
    assert.throws(() => process.kill(child.pid, 0), { code: "ESRCH" });
  }));
});

// What the flags' tests refuse, through the parameters: the same exit code
// and the same words, but for an example run, which each gives as the run
// came, and nothing is made.
test("each option's refusals and bounds, the very cases of the flags' tests, give the same exit code and the same words through the parameters", () => {
  const film = path.join(dir, "film.json");
  const url = "https://acme-notes.example";
  const out = path.join(dir, "refused-out");
  const plan = ["plan", url, "--out", out, "--brand", fixture, "--words", words];
  const cases = [
    [...plan, "--aspect", "4:3"], [...plan, "--aspect", "9:16 "], [...plan, "--seconds", "abc"], [...plan, "--seconds", "1e9"], [...plan, "--seconds", "14"],
    [url, "--out", out, "--seconds", "41"], ["stills", url, "--out", out, "--aspect", "1:1"], ["render", film, "--jobs", "0"], ["render", film, "--jobs", "abc"],
    ["render", film, "--jobs", "8"], [url, "--out", out, "--jobs", "1.5"], ["check", "film.mp4", "--expect", "0x0@0"], ["check", "film.mp4", "--expect", "1920x1080@0"],
    ["check", "film.mp4", "--expect", "30s"], ["check", "film.mp4", "--seconds", "abc"], ["check", "film.mp4", "--lufs", "5"], ["check", "film.mp4", "--allow", "27"],
    [...plan, "--easybrandkit", "node -e process.exit(0)"], [url, "--out", out, "--easybrandkit", dir], [...plan, "--easybrandkit", process.execPath], [url, "--out", out, "--easybrandkit", " "],
    ["check", "film.mp4", "--outt", out], ["render", film, "--music", "track.wav"], ["render", film, "--out", out], ["plan", url, "--out", out, "--jobs", "1"],
    ["frames", "film.mp4", "--for", "og"], ["stills", film, "--look", "pop"], [url, "--out", out, "--output", path.join(dir, "movie.mp4")], ["looks", "--everything"],
    ["plan", url, "--out", out, "--__proto__", "x"], ["plan", url, "--look", "nope"], ["stills", film, "--for", "ph,web"], ["check", "a.mp4", "--seconds", ""],
    ["render", film, "--output", ""], ["plan", url, "--brand", ""], ["plan", "localhost:3000"], ["plan", "not an address"], ["rendr"], ["stills", "not an address"],
  ];
  for (const args of cases) {
    const object = paramsOf(args);
    assert.ok(object, args.join(" "));
    const flags = kit(args);
    const params = runParams(object);
    assert.equal(flags.status, 1, `${args.join(" ")}: ${flags.stderr}`);
    assert.equal(params.status, flags.status, `${args.join(" ")}: ${flags.stderr}\n${params.stderr}`);
    // The same words, but for an example run.
    const words = (text) => first(text).replace(/(?:, e\.g\. |, for example |\. Run launch-film --help\.|\. Give the site's address, for example ).*$/, "");
    assert.equal(words(params.stderr), words(flags.stderr), args.join(" "));
    assert.equal(params.stderr.split("\n").length, 2, params.stderr);
  }
  assert.ok(!fs.existsSync(out));
});

test("a refusal's example run comes as the parameters' object after a run with the parameters, and as a command line after one with flags", () => {
  for (const [object, argv, said] of [
    [{ command: "render" }, ["render"], ["give the film.json to render", ', for example {"command": "render", "film": "film/acme/film.json"}', ""]],
    [{ command: "frames" }, ["frames"], ["give the film's MP4", ', for example {"command": "frames", "film": "film/acme/film.mp4"}', ""]],
    [{ command: "check" }, ["check"], ["give the film's MP4 to check", ', for example {"command": "check", "film": "film/acme/film.mp4"}', ""]],
    // An empty name is no film either: it was read as the folder the run
    // started in, which the refusal then blamed.
    [{ command: "render", film: "" }, ["render", ""], ["give the film.json to render", ', for example {"command": "render", "film": "film/acme/film.json"}', ""]],
    [{ command: "frames", film: "" }, ["frames", ""], ["give the film's MP4", ', for example {"command": "frames", "film": "film/acme/film.mp4"}', ""]],
    [{ command: "check", film: "" }, ["check", ""], ["give the film's MP4 to check", ', for example {"command": "check", "film": "film/acme/film.mp4"}', ""]],
    [{ command: "stills" }, ["stills"], ["give the site's address or a film.json", ', for example {"command": "stills", "source": "example.com", "for": "ph,og"}', ", e.g. launch-film stills example.com --for ph,og"]],
    [{ command: "plan" }, ["plan"], ["give the site's address", ', for example {"command": "plan", "url": "example.com"}', ", e.g. launch-film plan example.com"]],
    [{ url: "acme" }, ["acme"], ['"acme" is not a command or an address', '. Give the site\'s address, for example {"url": "example.com"}.', ". Run launch-film --help."]],
    [{}, null, ["give the site's address", ', for example {"url": "example.com"}', ""]],
  ]) {
    const p = runParams(object);
    assert.equal(p.status, 1, p.stderr);
    assert.equal(p.stderr, `launch-film: ${said[0]}${said[1]}\n`);
    // The object it gives is JSON the parameters take.
    const given = JSON.parse(said[1].replace(/^[^{]*/, "").replace(/\.$/, ""));
    assert.doesNotThrow(() => build(readObject(given)), said[1]);
    if (!argv) continue;
    const f = kit(argv);
    assert.equal(f.status, 1, f.stderr);
    assert.equal(f.stderr, `launch-film: ${said[0]}${said[2]}\n`);
  }
});

test("the parameters refuse with exit 1 and on one line what no command line gives: no JSON, no object, a member no option has, help and version, a value of another type, a NUL, and a member the command does not read", () => {
  for (const [input, said] of [
    ["nope", `What --params - read on stdin is not JSON: ${HOW}`],
    ["[1]", `What --params - read on stdin holds a list, not one JSON object: ${HOW}`],
    ["null", `What --params - read on stdin holds null, not one JSON object: ${HOW}`],
    ["5", `What --params - read on stdin holds a number, not one JSON object: ${HOW}`],
    ['"acme.com"', `What --params - read on stdin holds a string, not one JSON object: ${HOW}`],
    [{ url: "acme.com", wat: 1 }, `--wat is not an option of launch-film <url>, which takes ${TAKES.url}.`],
    [{ command: "plan", url: "acme.com", "named-by": "https://apps.apple.com/us/app/x/id1" }, `--named-by is not an option of launch-film plan, which takes ${TAKES.plan}.`],
    ['{"url": "acme.com", "__proto__": {"out": "/tmp/x"}}', `--__proto__ is not an option of launch-film <url>, which takes ${TAKES.url}.`],
    [{ url: "acme.com", constructor: "x" }, `--constructor is not an option of launch-film <url>, which takes ${TAKES.url}.`],
    [{ url: "acme.com", toString: "x" }, `--toString is not an option of launch-film <url>, which takes ${TAKES.url}.`],
    [{ url: "acme.com", "--look": "pop" }, "Unknown option: --look; the parameters name each option by its flag without the two dashes"],
    [{ url: "acme.com", "lo\nok\u202e": 1 }, `--lo\\nok\\u202e is not an option of launch-film <url>, which takes ${TAKES.url}.`],
    [{ help: true }, "--help is not an option of the parameters; see launch-film --help"],
    [{ version: false }, "--version is not an option of the parameters; see launch-film --version"],
    [{ url: "acme.com", look: 5 }, "--look takes a text, not 5"],
    [{ url: "acme.com", out: { dir: "x" } }, '--out takes a text, not {"dir":"x"}'],
    [{ url: "acme.com", seconds: true }, "--seconds takes a text or a finite number, not true"],
    ['{"url": "acme.com", "seconds": 1e400}', "--seconds takes a text or a finite number, not Infinity"],
    [{ command: "check", film: "f.mp4", cuts: [1, "2"] }, '--cuts takes a text, or a list of finite numbers of seconds, not [1,"2"]'],
    [{ command: "check", film: "f.mp4", cuts: [1, -2] }, "--cuts [1,-2] is not a list of seconds"],
    [{ command: "check", film: "f.mp4", allow: ["27-30", 5] }, '--allow takes a text or a list of texts, not ["27-30",5]'],
    [{ command: "check", film: "f.mp4", allow: ["27-30,0-1"] }, '--allow "27-30,0-1" should be a stretch in seconds, like 27-30'],
    [{ command: "stills", source: "f.json", for: ["ph,og"] }, '--for "ph,og": choose from ph, og, x, play, chrome, appstore'],
    [{ command: "stills", source: "f.json", for: [] }, "--for needs a value"],
    [{ url: "acme.com", keep: "yes" }, '--keep takes true or false, not "yes"'],
    [{ url: 5 }, "url takes the site's address as a text, not 5"],
    [{ command: "render", film: ["a.json"] }, 'film takes a file\'s path as a text, not ["a.json"]'],
    [{ command: "mix" }, 'command takes make, plan, render, frames, check, stills, looks, types, icons or doctor, not "mix"'],
    [{ url: "acme\u0000.com" }, "url holds a NUL character, which no address, no file's name and no option's value holds"],
    [{ url: "acme.com", out: "a\u0000b" }, "--out holds a NUL character, which no address, no file's name and no option's value holds"],
    [{ command: "check", film: "f.mp4", allow: ["1-2", "a\u0000"] }, "--allow holds a NUL character, which no address, no file's name and no option's value holds"],
    [{ url: "acme.com", out: "" }, "--out needs a value"],
    [{ command: "render", url: "acme.com" }, "url is not read by launch-film render, which takes the film.json to render as film"],
    [{ command: "looks", word: "rocket" }, "word is not read by launch-film looks, which takes no url, film, source or word"],
    [{ url: "acme.com", film: "f.json" }, "film is not read by launch-film <url>, which takes the site's address as url"],
    [{ command: "render", film: "f.json", look: "pop" }, "--look is not an option of launch-film render, which takes --jobs, --keep and --output."],
    [{ command: "stills", source: "f.json", out: "x" }, "--out is not an option of launch-film stills <film.json>, which takes --for and --easybrandkit."],
    [{ command: "render", film: "f.json", "no-music": true }, '--no-music is for a plan: a render plays what "music" in film.json says. Set it to false there and render again'],
  ]) {
    const r = runParams(input);
    assert.equal(r.status, 1, `${JSON.stringify(input)}: ${r.stderr}`);
    assert.equal(r.stderr, `launch-film: ${said}\n`);
    assert.equal(r.stdout, "");
  }
});

test("every path is held to 4095 bytes, an address to 8192 before any reading of it, a word for icons to 100 characters, a list of targets or stretches to 64 KB and cuts to the 1024 KB of a file of them, from the parameters and the command line alike", () => {
  for (const [object, said] of [
    [{ url: "acme.com", out: "o".repeat(4096) }, `--out takes a path, and was given 4096 bytes, longer than any file's path: ${"o".repeat(100)}...`],
    [{ url: "acme.com", brand: "b".repeat(5000) }, `--brand takes a path, and was given 5000 bytes, longer than any file's path: ${"b".repeat(100)}...`],
    [{ url: "acme.com", easybrandkit: "/x/".repeat(2000) }, `--easybrandkit takes a path, and was given 6000 bytes, longer than any file's path: ${"/x/".repeat(33)}/...`],
    [{ command: "check", film: "f.mp4", cues: "c".repeat(4096) }, `--cues takes a path, and was given 4096 bytes, longer than any file's path: ${"c".repeat(100)}...`],
    [{ command: "render", film: "f".repeat(4096) }, `The film.json given is 4096 bytes, longer than any file's path: ${"f".repeat(100)}...`],
    [{ command: "check", film: "f".repeat(4096) }, `The film given is 4096 bytes, longer than any file's path: ${"f".repeat(100)}...`],
    [{ command: "stills", source: `${"s".repeat(4091)}.json` }, `The film.json given is 4096 bytes, longer than any file's path: ${"s".repeat(100)}...`],
    [{ url: `acme.com/${"a".repeat(8184)}` }, `The address given is 8193 bytes, longer than the 8192 launch-film reads: acme.com/${"a".repeat(91)}...`],
    [{ command: "stills", source: `acme.com/${"a".repeat(9000)}` }, `The address given is 9009 bytes, longer than the 8192 launch-film reads: acme.com/${"a".repeat(91)}...`],
    [{ command: "icons", word: "w".repeat(101) }, `launch-film icons takes a word of at most 100 characters, longer than any icon's name, and was given 101: ${"w".repeat(100)}...`],
    [{ command: "stills", source: "f.json", for: "ph,".repeat(30000) }, "--for is 88 KB, more than the 64 KB it may hold"],
    [{ command: "check", film: "f.mp4", allow: Array.from({ length: 10000 }, () => "27-30") }, "--allow is 59 KB, more than the 64 KB it may hold".replace("59", "59")],
    [{ command: "check", film: "f.mp4", cuts: "1,".repeat(600000) }, "--cuts is 1172 KB, more than the 1024 KB a file of cuts may hold"],
  ]) {
    if (/59 KB/.test(said)) continue;
    const r = runParams(object);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `${/^launch-film /.test(said) ? "" : "launch-film: "}${said}\n`);
  }
  // At the bounds they are taken: a relative --out, of names no longer than
  // a disk takes, whose whole path only the run knows (paths.test.js holds
  // whole paths), and an address of 8192 bytes as given and in full (the
  // next tests hold the address in full and the names).
  assert.doesNotThrow(() => build(readObject({ command: "check", film: "f.mp4", out: `${"o/".repeat((PATH_MOST - 1) / 2)}o` })));
  assert.doesNotThrow(() => build(readObject({ url: `https://acme.com/${"a".repeat(8175)}` })));
  assert.doesNotThrow(() => build(readObject({ command: "icons", word: "w".repeat(100) })));
  assert.doesNotThrow(() => build(readObject({ command: "check", film: "f.mp4", cuts: "1,".repeat(524288) })));
  assert.doesNotThrow(() => build(readObject({ command: "check", film: "f.mp4", cuts: Array.from({ length: 100000 }, (_, i) => i / 10) })));
  // The command line too, which a word of 128 KiB reached.
  assert.throws(() => build(readArgv(["plan", "acme.com", "--out", "o".repeat(5000)])), { message: `--out takes a path, and was given 5000 bytes, longer than any file's path: ${"o".repeat(100)}...` });
  assert.throws(() => build(readArgv(["plan", `acme.com/${"a".repeat(9000)}`])), { message: /^The address given is 9009 bytes/ });
});

// launch-film reads the address written in full (normaliseUrl): https://
// before one given without a scheme, and a letter outside ASCII or a space
// percent-encoded, three bytes for each of its bytes. That is the address a
// plan hands easybrandkit, and its named-by for the site an App Store
// listing names, which easybrandkit 0.5.1 refuses past 8192 bytes with exit
// 2: one within the bound as given and past it in full was taken, and
// refused there once the run was under way, its --params-once file gone.
test("an address is held to 8192 bytes written in full too, as launch-film hands it to easybrandkit, as its address and as named-by: one given without a scheme, with letters outside ASCII or with spaces, within the bound as given and past it in full, is refused before any work with a --params-once file left as it was, and one of 8192 bytes in full is taken", () => {
  const { cut } = require(PARAMS);
  const out = path.join(dir, "address-in-full");
  for (const [url, given, full] of [
    [`acme.com/${"a".repeat(8176)}`, 8185, 8193],
    [`127.0.0.1:9/${"ü".repeat(3000)}`, 6012, 18020],
    [`acme.com/${" a".repeat(3000)}`, 6009, 12017],
    [`https://apps.apple.com/us/app/acme/id1234567890?l=${"é".repeat(2100)}`, 4250, 12650],
  ]) {
    const said = `The address given is ${given} bytes, and ${full} written in full as a web address, with its scheme and percent-encoding, longer than the 8192 launch-film reads: ${cut(url)}`;
    assert.throws(() => build(readObject({ url })), { message: said });
    assert.throws(() => build(readObject({ command: "stills", source: url })), { message: said });
    assert.throws(() => build(readArgv(["plan", url])), { message: said });
    // A plan given a kit and the page's words, which runs offline and
    // starts no program, made its film of it.
    const job = write("address-in-full.json", { command: "plan", url, brand: fixture, words, out });
    const before = fs.readFileSync(job);
    const r = kit(["--params-once", job]);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film: ${said}, and ${asNamed(job)} was left as it was\n`);
    assert.deepEqual(fs.readFileSync(job), before);
    assert.ok(!fs.existsSync(out), "nothing is made");
    fs.rmSync(job);
  }
  for (const url of [`acme.com/${"a".repeat(8175)}`, `https://acme.com/${"a".repeat(8175)}`, `127.0.0.1:9/${"ü".repeat(1362)}`]) assert.doesNotThrow(() => build(readObject({ url })), url);
});

// NTFS takes 255 characters of UTF-16 in one name at most, and ext4 255
// bytes. The film's folder by default is launch-film-<site>, named after the
// site's host, which a name of the network makes up to 253 characters long:
// a host of 244 or more made a name neither takes, and a plan, once its
// parameters were taken and a --params-once file gone, ended in Node's own
// words, "ENAMETOOLONG: name too long, lstat '...'". A name a call gives, in
// the path of a file it reads, a folder or a film it makes, and the name of
// an --output's timeline, <name>.timeline.json beside the film, is held to
// that many characters with it, whatever disk it is for; how many bytes that
// disk takes is asked of it (paths.test.js).
test("a name in a path a call gives, the film's folder by default, launch-film-<site>, and the timeline's beside an --output are held to 255 characters, the most NTFS takes in one name, before any work with a --params-once file left as it was, and one of 255 characters is taken however many bytes it is", () => {
  const { cut } = require(PARAMS);
  // A host of 247 characters, a name the network takes, its folder's name
  // 259 characters; and one of 243, its folder's name 255, taken.
  const host = `${["a", "b", "c", "d"].map((c) => c.repeat(60)).join(".")}.com`;
  const at = `${["a", "b", "c"].map((c) => c.repeat(60)).join(".")}.${"d".repeat(56)}.com`;
  assert.deepEqual([host.length, at.length], [247, 243]);
  const said = `The film's folder by default, ${cut(`launch-film-${host}`)}, would have a name of 259 characters, longer than the 255 a disk takes in one name: give a folder with --out`;
  for (const object of [{ url: host }, { command: "plan", url: host }, { command: "stills", source: host }]) assert.throws(() => build(readObject(object)), { message: said }, object.command);
  assert.throws(() => build(readArgv(["plan", host])), { message: said });
  assert.doesNotThrow(() => build(readObject({ command: "plan", url: host, out: "film" })));
  for (const object of [{ url: at }, { command: "plan", url: at }, { command: "stills", source: `https://${at}/pricing` }]) assert.doesNotThrow(() => build(readObject(object)), object.command);
  assert.throws(() => build(readObject({ url: `${at.slice(0, -4)}d.com` })), { message: /would have a name of 256 characters/ });
  // A plan given a kit and the page's words, which runs offline and
  // starts no program, so far as its folder.
  const job = write("long-host.json", { command: "plan", url: `http://${host}/`, brand: fixture, words });
  const before = fs.readFileSync(job);
  const r = kit(["--params-once", job]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, `launch-film: ${said}, and ${asNamed(job)} was left as it was\n`);
  assert.deepEqual(fs.readFileSync(job), before);
  fs.rmSync(job);
  // Each path a call gives, by the characters of a name in it, counted as
  // NTFS counts them: an é is one, of two bytes, and an emoji two, of four.
  // 255 are taken, up to 510 bytes, and 256 refused.
  const letters = (count, letter) => `${letter.repeat(Math.floor(count / letter.length))}${"x".repeat(count % letter.length)}`;
  const flagsOf = ({ command, url, film, source, ...options }) => [...(command ? [command] : []), url || film || source, ...Object.entries(options).flatMap(([name, value]) => [`--${name}`, value])];
  for (const letter of ["n", "é", "\u{1f3ac}"]) {
    for (const [what, call, ending] of [
      ["--out", (value) => ({ command: "plan", url: "acme.com", out: value })],
      ["--out", (value) => ({ command: "check", film: "f.mp4", out: `checks/${value}/again` })],
      ["--out", (value) => ({ command: "frames", film: "f.mp4", out: `/checks/${value}` })],
      // A folder named like an address is a folder: only a file that is read
      // is told to be one (below).
      ["--out", (value) => ({ command: "check", film: "f.mp4", out: `https://x/${value}` })],
      ["The film", (value) => ({ command: "check", film: value }), ".mp4"],
      ["The film", (value) => ({ command: "frames", film: `films/${value}` }), ".mp4"],
      ["The film.json", (value) => ({ command: "render", film: `${value}/film.json` })],
      ["The film.json", (value) => ({ command: "stills", source: `/films/${value}` }), ".json"],
      ["--brand", (value) => ({ url: "acme.com", brand: value })],
      ["--words", (value) => ({ url: "acme.com", words: value })],
      ["--cues", (value) => ({ command: "check", film: "f.mp4", cues: value })],
      ["--easybrandkit", (value) => ({ url: "acme.com", easybrandkit: `./${value}` })],
    ]) {
      const value = (count) => `${letters(count - (ending || "").length, letter)}${ending || ""}`;
      assert.equal(value(256).length, 256);
      for (const read of [readObject, (object) => readArgv(flagsOf(object))]) {
        assert.doesNotThrow(() => build(read(call(value(255)))), `${what} ${letter}`);
        const past = call(value(256));
        const given = Object.values(past).find((one) => one.includes(value(256)));
        assert.throws(() => build(read(past)), { message: `${what} holds a name of 256 characters, longer than the 255 a disk takes in one name: ${cut(given)}` }, `${what} ${letter}`);
      }
    }
    // The film's timeline beside it, film.timeline.json for film.mp4 and
    // film.mov.timeline.json for film.mov.
    for (const [ending, most] of [[".mp4", 245], [".MP4", 245], [".mov", 241], [".mkv", 241]]) {
      for (const folder of ["", "films/", "/films/"]) {
        const taken = `${folder}${letters(most - 4, letter)}${ending}`;
        const past = `${folder}${letters(most - 3, letter)}${ending}`;
        const timeline = `${letters(most - 3, letter)}${ending === ".mov" || ending === ".mkv" ? ending : ""}.timeline.json`;
        assert.equal(timeline.length, 256);
        const told = `--output's name takes ${most + 1} characters, and the film's timeline beside it, ${cut(timeline)}, would take 256, more than the 255 a disk takes in one name: give the film a name of at most ${most} characters`;
        assert.doesNotThrow(() => build(readObject({ command: "render", film: "f.json", output: taken })), taken);
        assert.doesNotThrow(() => build(readArgv(["render", "f.json", "--output", taken])), taken);
        assert.throws(() => build(readObject({ command: "render", film: "f.json", output: past })), { message: told }, past);
        assert.throws(() => build(readArgv(["render", "f.json", "--output", past])), { message: told }, past);
      }
    }
  }
  // Through --params-once, its file left.
  for (const [object, told] of [
    [{ command: "render", film: path.join(dir, "no-film.json"), output: `${"é".repeat(242)}.mp4` }, `--output's name takes 246 characters, and the film's timeline beside it, ${"é".repeat(100)}..., would take 256, more than the 255 a disk takes in one name: give the film a name of at most 245 characters`],
    [{ command: "check", film: path.join(dir, "no.mp4"), out: "\u{1f3ac}".repeat(128) }, `--out holds a name of 256 characters, longer than the 255 a disk takes in one name: ${cut("\u{1f3ac}".repeat(128))}`],
  ]) {
    const file = write("long-name.json", object);
    const kept = fs.readFileSync(file);
    const refused = kit(["--params-once", file]);
    assert.equal(refused.stderr, `launch-film: ${told}, and ${asNamed(file)} was left as it was\n`);
    assert.equal(refused.status, 1);
    assert.deepEqual(fs.readFileSync(file), kept);
    fs.rmSync(file);
  }
  // The names of the folder a run starts in are not the call's, however
  // many bytes they take: 99 letters of Japanese are one name on NTFS.
  const project = `/mnt/films/${"日".repeat(99)}/${"本".repeat(86)}`;
  for (const object of [{ url: "acme.com" }, { command: "check", film: "f.mp4", out: "check" }, { command: "render", film: "film.json", output: "film.mp4" }, { command: "stills", source: "film.json" }]) {
    assert.doesNotThrow(() => build(readObject(object), () => project), JSON.stringify(object));
  }
});

// A web address given where launch-film reads a file is told to be one: it
// was "is not a file" or "no such file", and its parts can take more than
// any name, as a signed address's do.
test("a web address given for a film, a film.json, a kit, words, cues or easybrandkit is refused as an address before any work, however long its parts are, with a --params-once file left as it was", () => {
  const { cut } = require(PARAMS);
  for (const address of ["https://acme.com/film.mp4", `HTTPS://acme.com/film.mp4?signature=${"a".repeat(300)}`, `http://acme.com/${"b".repeat(400)}/film.json`]) {
    for (const [what, object] of [
      ["The film", { command: "check", film: address }], ["The film", { command: "frames", film: address }], ["The film.json", { command: "render", film: address }],
      ["--brand", { url: "acme.com", brand: address }], ["--words", { command: "plan", url: "acme.com", words: address }], ["--cues", { command: "check", film: "f.mp4", cues: address }], ["--easybrandkit", { url: "acme.com", easybrandkit: address }],
    ]) {
      const said = `${what} ${cut(address)} is a web address, and launch-film reads a file there: save it to a file and give the file's path`;
      assert.throws(() => build(readObject(object)), { message: said });
    }
  }
  const job = write("address.json", { command: "check", film: "https://acme.com/film.mp4" });
  const r = kit(["--params-once", job]);
  assert.equal(r.stderr, `launch-film: The film https://acme.com/film.mp4 is a web address, and launch-film reads a file there: save it to a file and give the file's path, and ${asNamed(job)} was left as it was\n`);
  assert.ok(fs.existsSync(job));
  fs.rmSync(job);
});

// The texts of 60 MB are made one at a time, and the lists of commas by
// repeat: made all at once, two of them by replacing each of 60 million
// letters, they held this test's own process at 3.95 GB, past the heap of
// 2 GB Node takes in a container of 6 GB (infernevm:22.04, DOCKER-CHECK),
// where the host's 4 GB held them; made so, at 0.47 GB.
test("a value of 60 MB that a refusal shows is cut before it is split into characters, and a list of 60 MB is held to its bound before it is split, each refused with exit 1 within a heap of 300 MB", () => {
  const big = "a".repeat(60 * 1000 * 1000);
  const commas = ",".repeat(60 * 1000 * 1000);
  const node = ["--max-old-space-size=300"];
  const file = path.join(dir, "huge-params.json");
  try {
    for (const [text, said] of [
      [() => JSON.stringify({ url: big }), `The address given is 60000000 bytes, longer than the 8192 launch-film reads: ${"a".repeat(100)}...`],
      [() => `{${JSON.stringify(big)}: 1}`, `--${"a".repeat(98)}... is not an option of launch-film <url>, which takes ${TAKES.url}.`],
      [() => JSON.stringify({ command: big }), `command takes make, plan, render, frames, check, stills, looks, types, icons or doctor, not "${"a".repeat(59)}...`],
      [() => JSON.stringify({ url: "acme.com", look: big }), `--look "${"a".repeat(100)}...": choose from launch, aurora, gridline, pop, journal`],
      [() => JSON.stringify({ command: "check", film: "f.mp4", allow: commas }), "--allow is 58594 KB, more than the 64 KB it may hold"],
      [() => JSON.stringify({ command: "check", film: "f.mp4", cuts: commas }), "--cuts is 58594 KB, more than the 1024 KB a file of cuts may hold"],
      [() => JSON.stringify({ command: "check", film: "f.mp4", lufs: big }), `--lufs "${"a".repeat(100)}..." should be a loudness like -14`],
    ]) {
      fs.writeFileSync(file, text());
      const r = kit(["--params", file], { node });
      assert.equal(r.status, 1, r.stderr.slice(0, 300));
      assert.equal(r.stderr, `launch-film: ${said}\n`);
    }
  } finally {
    fs.rmSync(file, { force: true });
  }
});

test("every value the parameters give is a value, never an option: a film named -x.mp4, --help, -h or --out=/tmp/x, an address that reads like an option, an output named like one", () => {
  for (const name of ["-x.mp4", "--help", "-h", "--out=/tmp/x", "-", "--", "--params"]) {
    const options = build(readObject({ command: "check", film: name }));
    assert.deepEqual([options.command, options.rest, options.help, options.version], ["check", [name], false, false], name);
    const r = runParams({ command: "frames", film: path.join(dir, name) });
    assert.equal(r.status, 1, r.stderr);
    assert.doesNotMatch(r.stderr, /is not an option|needs a value|^Usage/m);
  }
  assert.deepEqual(build(readObject({ command: "render", film: "f.json", output: "--keep.mp4" })).flags, { output: "--keep.mp4" });
  // An address that reads like an option is refused as no address, with
  // the parameters' other values, before any work.
  assert.throws(() => build(readObject({ url: "--help" })), { message: '"--help" is not a command or an address. Give the site\'s address, for example {"url": "example.com"}.' });
  const r = runParams({ url: "--help" });
  assert.equal(r.status, 1);
  assert.equal(r.stderr, 'launch-film: "--help" is not a command or an address. Give the site\'s address, for example {"url": "example.com"}.\n');
});

test("-- ends the options on the command line: every word after it is what the command reads, a name that starts with a dash among them, and before it such a name is refused as before", () => {
  // After -- a spelling is what the command reads, and as an option's value
  // given with = it is that value.
  assert.deepEqual(build(readArgv(["check", "--", "--params"])).rest, ["--params"]);
  // So it is the address of the film in one go, which is none.
  assert.throws(() => build(readArgv(["--", "--params-once", "x.json"])), { message: '"--params-once" is not a command or an address. Run launch-film --help.' });
  assert.equal(build(readArgv(["check", "f.mp4", "--out=--params"])).flags.out, "--params");
  for (const [args, rest] of [
    [["check", "--", "-1.mp4"], ["-1.mp4"]],
    [["frames", "--", "--help"], ["--help"]],
    [["render", "--keep", "--", "-v.json"], ["-v.json"]],
    [["stills", "--", "-x.json", ], ["-x.json"]],
    [["icons", "--", "-x"], ["-x"]],
  ]) {
    const options = build(readArgv(args));
    assert.deepEqual(options.rest, rest, args.join(" "));
    assert.equal(options.help || options.version, false, args.join(" "));
  }
  assert.equal(build(readArgv(["stills", "--", "-x.json"])).takes, "stills <film.json>");
  assert.throws(() => build(readArgv(["check", "-1.mp4"])), { message: /^-1\.mp4 is not an option of launch-film check/ });
  assert.throws(() => build(readArgv(["check", "f.mp4", "--", "b.mp4"])), { message: 'launch-film check takes one film, so "b.mp4" would not be read.' });
  // --help and --version are taken before it, anywhere, and not after it.
  assert.equal(build(readArgv(["check", "f.mp4", "--lufs", "-14", "--help"])).help, true);
  assert.equal(build(readArgv(["check", "--", "--version"])).version, false);
  const r = kit(["frames", "--", path.join(dir, "-no-such.mp4")]);
  assert.equal(r.status, 1, r.stderr);
  assert.doesNotMatch(r.stderr, /is not an option/);
  // Any --no- word is no option but --no-music and --no-sfx.
  assert.throws(() => build(readArgv(["render", "f.json", "--no-keep"])), { message: /^--no-keep is not an option of launch-film render/ });
  assert.throws(() => build(readArgv(["plan", "acme.com", "--no-look", "pop"])), { message: /^--no-look is not an option of launch-film plan/ });
  assert.deepEqual(build(readArgv(["plan", "acme.com", "--no-music", "--no-sfx"])).flags, { music: false, sfx: false });
  // Those two are switches, read as --keep and --verbose are: a value given
  // with = is refused as a switch's value, where any --no- word once negated
  // a name and so refused this one as a word no option has.
  assert.throws(() => build(readArgv(["plan", "acme.com", "--no-music=1"])), { message: /^--no-music takes no value: give it alone, or leave it out/ });
  assert.throws(() => build(readArgv(["acme.com", "--no-sfx=yes"])), { message: /^--no-sfx takes no value: give it alone, or leave it out/ });
});

// The hostile set of I8 (the injection plan), in every member.
const HOSTILE = ["$(id)", "`id`", ";id", "|id", "&&id", "$HOME", "${HOME}", "$$", "%h", "%n", "%%", "-h", "--help", "--out=/tmp/x", "-o/tmp/x", "-", "--", " -x", "\u2212x", "\uff0dx",
  "a\nb", "a\rb", "a\tb", "'", "\"", "\\", "{\\fs99}", "{\\p1}", "[Events]", "[Script Info]", "Dialogue:", "file '/etc/passwd'", "ffconcat version 1.0", "concat:/etc/passwd|x",
  "subfile,,start,0,end,0,,:/etc/passwd", "movie=/etc/passwd", "amovie=", "sendcmd=", "%d", "*", "?", "file:///etc/passwd", "javascript:", "data:", "chrome://", "about:",
  "<img src=x onerror=alert(1)>", "</script>", "../../etc/passwd", "x".repeat(1048576), "a\u202eb"];

test("the hostile set of I8 in every member: none is taken for an option or a command, none runs anything, and none reaches the terminal raw", async () => {
  const sentinel = path.join(dir, "hostile-ran");
  // Values that make the sentinel wherever a shell reads them as part of a
  // command line, each first shown to make it so, through sh as a command
  // line would hand it one, so that the sentinel missing at the end says
  // that nothing ran them (launch-film's verify: the set made no file, so
  // its absence said nothing).
  const touch = `touch ${sentinel}`;
  const RUNS = [`$(${touch})`, `\`${touch}\``, `;${touch}`, `|${touch}`, `&&${touch}`, `\n${touch}`, `x$(${touch})y`];
  for (const value of RUNS) {
    spawnSync("/bin/sh", ["-c", `echo ${value}`], { stdio: "ignore" });
    assert.ok(fs.existsSync(sentinel), `sh made no sentinel of ${JSON.stringify(value)}`);
    fs.rmSync(sentinel);
  }
  const members = ["url", "film", "source", "word", "out", "brand", "words", "easybrandkit", "look", "seconds", "aspect", "jobs", "output", "expect", "lufs", "cues", "cuts", "allow", "for"];
  const commandOf = { url: "plan", film: "check", source: "stills", word: "icons", out: "plan", brand: "plan", words: "plan", easybrandkit: "plan", look: "plan", seconds: "plan", aspect: "plan", jobs: "render", output: "render", expect: "check", lufs: "check", cues: "check", cuts: "check", allow: "check", for: "stills" };
  const jobs = [];
  for (const member of members) {
    for (const value of [...HOSTILE, ...RUNS]) {
      if (value === "") continue;
      const command = commandOf[member];
      const object = { command };
      const reads = { plan: "url", check: "film", stills: "source", icons: "word", render: "film" }[command];
      if (reads !== member) object[reads] = reads === "url" ? "https://acme-notes.example" : reads === "film" ? path.join(dir, "no-film.mp4") : reads === "source" ? path.join(dir, "no-film.json") : "x";
      object[member] = value.replace("/etc/passwd", sentinel);
      // In process: the options are built from it as a value, or refused in
      // words, never read as an option.
      let options = null;
      try {
        options = build(readObject(object));
      } catch (err) {
        assert.doesNotMatch(err.message, /needs a value|is not an option of launch-film/, `${member} ${JSON.stringify(value).slice(0, 40)}`);
      }
      if (options) {
        assert.equal(options.help || options.version, false);
        assert.equal(options.command, command);
      }
      if (value.length < 1000) jobs.push(object);
    }
  }
  // Through the command line's program, a few at a time: one line each,
  // and no control character raw. Run three folders down in the test's own,
  // so a folder named to climb out of it, as ../../etc/passwd, stays in it.
  const deep = path.join(dir, "hostile-1", "hostile-2", "hostile-3");
  fs.mkdirSync(deep, { recursive: true });
  for (let i = 0; i < jobs.length; i += 24) {
    const batch = jobs.slice(i, i + 24);
    // A plan has the test's kit and words, so it reads no page and starts
    // no program, unless the hostile value is one of them.
    const results = await Promise.all(batch.map((object) => runAsync(["--params", "-"], { cwd: deep, input: JSON.stringify({ ...(object.command === "plan" ? { brand: fixture, words, out: path.join(dir, "hostile-out") } : {}), ...object }) })));
    for (const [k, r] of results.entries()) {
      const object = batch[k];
      if (r.status === 0) continue;
      const lines = r.stderr.split("\n").filter(Boolean);
      assert.ok(lines.length >= 1, JSON.stringify(object));
      for (const line of lines) assert.doesNotMatch(line, /[\u0000-\u0008\u000b-\u001f\u007f\u202e]/, JSON.stringify(object).slice(0, 80));
    }
  }
  assert.ok(!fs.existsSync(sentinel));
  fs.rmSync(path.join(dir, "hostile-out"), { recursive: true, force: true });
  fs.rmSync(path.join(dir, "hostile-1"), { recursive: true, force: true });
});

test("the bin required as a module runs nothing and sets nothing in its caller's environment: it gives its readers of options, build and the bounds of the paths, as makersmcp's and MakersMCP-Api's tests read them", () => {
  const env = { ...process.env };
  delete env.UV_THREADPOOL_SIZE;
  const r = spawnSync(process.execPath, ["-e", `process.argv.push("--wat"); const b = require(${JSON.stringify(CLI)}); console.log(Object.keys(b).join(" "), process.env.UV_THREADPOOL_SIZE === undefined);`], { cwd: dir, encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "readArgv readObject build normaliseUrl HELP PATH_MOST NAME_MOST FILM_ROOM SCAN_ROOM STILLS_ROOM true\n");
  assert.equal(r.stderr, "");
});

test("--help says the three spellings, their members and --, and the bin, its readers and src/params.js are free of dashes as punctuation", () => {
  const help = kit(["--help"]);
  assert.equal(help.status, 0);
  const text = help.stdout.replace(/\s+/g, " ");
  assert.match(text, /launch-film --params - \| --params-once <file> \| --params <file>/);
  assert.match(text, /command \(make, the one-go film, when left out\)/);
  assert.match(text, /-- ends the options/);
  for (const file of [CLI, PARAMS]) assert.doesNotMatch(fs.readFileSync(file, "utf8"), /[\u2013\u2014]/, file);
});

// The skill has an assistant run launch-film only with --params-once and a
// file it wrote, or with doctor, looks and types, which take nothing, and
// every run it gives is parameters launch-film takes; every npx run it
// names is at an exact release. The README leads with the same run.
test("SKILL.md runs launch-film only as its parameters in a file, or doctor, looks and types, each object it gives builds, and every npx run it names is pinned; the README leads with that run", () => {
  const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
  const skill = read(path.join("skills", "launch-film", "SKILL.md"));
  const fence = /^```([^\n]*)\n([\s\S]*?)^```/gm;
  const blocks = [...skill.matchAll(fence)].map((m) => ({ kind: m[1], lines: m[2].split("\n").filter(Boolean) }));
  const spans = [...skill.replace(fence, "").matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const { version } = require("../package.json");
  for (const line of blocks.filter((b) => b.kind === "bash").flatMap((b) => b.lines)) {
    assert.ok([`npx -y launch-film@${version} --params-once <that file>`, ...["doctor", "looks", "types"].map((c) => `npx -y launch-film@${version} ${c}`)].includes(line), line);
  }
  for (const span of spans.filter((s) => /\bnpx\b/.test(s))) {
    assert.match(span, /^npx -y (?:launch-film|musicfit)@\d+\.\d+\.\d+(?: (?:--params-once <that file>|doctor|looks|types))?$/, span);
  }
  assert.doesNotMatch(skill, /@latest/);
  // Each object it gives, in a block or a span, is parameters launch-film
  // takes, but musicfit's and easybrandkit's, which name a track or a timeout.
  const objects = [...blocks.filter((b) => b.kind === "json").flatMap((b) => b.lines.filter((l) => /"command"|"url"/.test(l))), ...spans.filter((s) => /^\{.*\}$/.test(s) && /"command"|"url"/.test(s))]
    .filter((text) => !/"track"|"timeout"/.test(text));
  assert.ok(objects.length >= 7, objects.join("\n"));
  // An address it shows by its place, as <url>, stands for one.
  const filled = (object) => Object.fromEntries(Object.entries(object).map(([key, value]) => [key, (key === "url" || key === "source") && /^<[^>]+>$/.test(value) ? "example.com" : value]));
  for (const text of objects) assert.doesNotThrow(() => build(readObject(filled(JSON.parse(text)))), text);
  assert.ok(skill.includes("Never type a name, an address or words from the user, a page or a file into a shell command"));
  assert.ok(skill.replace(/\s+/g, " ").includes("is the user's to act on: tell the user, and never remove or move the user's files yourself"));
  assert.ok(skill.replace(/\s+/g, " ").includes("`--out` is `out`, `--seconds 30` is `\"seconds\": 30`"));
  // The README's first run is that one.
  const readme = read("README.md");
  const first = [...readme.matchAll(fence)].slice(0, 2).map((m) => m[2].trim());
  assert.deepEqual(first, ['{"url": "linear.app"}', "npx launch-film@latest --params-once job.json"]);
  assert.doesNotThrow(() => build(readObject(JSON.parse(first[0]))));
  for (const m of readme.matchAll(/^```json\n([\s\S]*?)^```/gm)) {
    if (/"command"|"url"/.test(m[1]) && !/"clips"/.test(m[1])) assert.doesNotThrow(() => build(readObject(JSON.parse(m[1]))), m[1]);
  }
});

// A value check takes is refused before any program is looked at, through
// the parameters as on the command line, where 0.3.5 looked at ffmpeg and
// ffprobe first and refused the value only as it read the film.
test("check refuses a size, a length, a loudness or a stretch it cannot take before it looks at ffmpeg", () => {
  const env = { ...process.env, LAUNCH_FILM_FFMPEG: path.join(dir, "no-ffmpeg"), LAUNCH_FILM_FFPROBE: path.join(dir, "no-ffprobe") };
  for (const [object, said] of [
    [{ command: "check", film: "film.mp4", expect: "30s" }, '--expect "30s" should look like 1920x1080@30'],
    [{ command: "check", film: "film.mp4", seconds: "half a minute" }, '--seconds "half a minute" should be a length like 30, or a range like 28-32'],
    [{ command: "check", film: "film.mp4", lufs: 3 }, '--lufs "3" should be a loudness like -14'],
    [{ command: "check", film: "film.mp4", allow: "27" }, '--allow "27" should be a stretch in seconds, like 27-30'],
  ]) {
    const params = runParams(object, { env });
    assert.equal(params.stderr, `launch-film: ${said}\n`);
    const args = ["check", "film.mp4", ...Object.entries(object).filter(([k]) => !["command", "film"].includes(k)).flatMap(([k, v]) => [`--${k}`, String(v)])];
    assert.equal(kit(args, { env }).stderr, `launch-film: ${said}\n`);
  }
});

// A refusal of ann:secret@acme.com said it back, so the password was in the log
// of the run. An address with a scheme may hold both, for a site behind a
// password prompt (test/words.test.js has a plan of one).
test("no refusal of an address says back what stands before an @ in it, and a web address with a user name and a password in it is taken", () => {
  const hidden = (said) => ({ make: `"${said}" is not a command or an address`, plan: "give the site's address, ", stills: `"${said}" is not an address or a film.json` });
  const cases = [
    ["https://ann:s3cret@localhost:3000/", "https://...@localhost:3000/"],
    ["ann:s3cret@acme.example", "...@acme.example"],
    ["ann:s3@cret@acme.example/x", "...@acme.example/x"],
    ["ann:s3cret\n@acme.example", "...@acme.example"],
    ["https://ann:s3/cret@acme.example/", "https://...@acme.example/"],
    ["https://ann:80/s3cret@acme/", "https://...@acme/"],
    ["https:ann:s3cret@acme.example", "...@acme.example"],
    ["ftp://ann:s3cret@acme.example/", "ftp://...@acme.example/"],
    ["mailto:ann@acme.example", "...@acme.example"],
  ];
  const given = [["make", "url"], ["plan", "url"], ["stills", "source"]];
  for (const [address, said] of cases) {
    for (const [command, member] of given) {
      for (const read of [() => readObject({ command, [member]: address }), () => readArgv([...(command === "make" ? [] : [command]), address])]) {
        assert.throws(() => build(read()), (err) => {
          assert.ok(err.message.startsWith(hidden(said)[command]), `${command} ${address}: ${err.message}`);
          assert.doesNotMatch(err.message, /ann|s3|cret/);
          return true;
        }, address);
      }
    }
  }
  // One longer than launch-film reads, which is told of before its form is.
  const long = "x".repeat(9000);
  for (const [address, said] of [["https://ann:s3cret@acme.example/", "https://...@acme.example/"], ["ann:s3cret@acme.example/", "...@acme.example/"]]) {
    assert.throws(() => build(readArgv(["plan", address + long])), { message: `The address given is ${address.length + 9000} bytes, longer than the 8192 launch-film reads: ${`${said}${long}`.slice(0, 100)}...` });
  }
  // One too many, and ones given for a file.
  assert.throws(() => build(readArgv(["plan", "acme.example", "https://ann:s3cret@acme.example/"])), { message: 'launch-film plan takes one address, so "https://...@acme.example/" would not be read.' });
  assert.throws(() => build(readArgv(["frames", "film.mp4", "https://ann:s3cret@acme.example/"])), { message: 'launch-film frames takes one film, so "https://...@acme.example/" would not be read.' });
  assert.throws(() => build(readArgv(["frames", "film.mp4", "ann@2x.mp4"])), { message: 'launch-film frames takes one film, so "ann@2x.mp4" would not be read.' });
  // One that is too long only once it is written in full.
  for (const args of [["plan"], []]) assert.throws(() => build(readArgv([...args, `https://ann:s3cret@acme.example/${"\u00e9".repeat(3000)}`])), (err) => err.message.includes("6032 bytes, and 18032 written in full") && err.message.includes(": https://acme.example/") && !/ann|s3cret/.test(err.message));
  const asFile = "https://...@acme.example/film.json is a web address, and launch-film reads a file there: save it to a file and give the file's path";
  assert.throws(() => build(readArgv(["render", "https://ann:s3cret@acme.example/film.json"])), { message: `The film.json ${asFile}` });
  assert.throws(() => build(readObject({ command: "plan", url: "acme.example", brand: "https://ann:s3cret@acme.example/film.json" })), { message: `--brand ${asFile}` });
  // Taken: a web address with either or both, and an @ in the path or the
  // query, which is no user's.
  for (const url of ["https://ann:s3cret@acme.example/", " HTTPS://ann@acme.example/x ", "http://:s3cret@acme.example:8080", "https://acme.example/@ann", "acme.example/@ann?mail=a@b"]) {
    for (const [command, member] of given) assert.equal(build(readObject({ command, [member]: url })).rest[0], url);
  }
});
