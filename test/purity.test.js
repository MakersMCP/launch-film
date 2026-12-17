"use strict";
// makersmcp and MakersMCP-Api judge a call with launch-film's own readObject
// and build, taken from the main script's exports, which they load, not as
// a program, in a worker thread of their own before any job. So loading the
// script reads and changes nothing in the process that loads it, and build
// does no I/O. The tests load it in a fresh process with everything watched
// (fixtures/purity.js), and run build there over a corpus of calls with fs,
// net, child_process, crypto and the environment made to throw: each call
// comes to what it comes to here, taken or refused in the same words.
// launch-film 0.4.0's first build read LAUNCH_FILM_FFMPEG and
// LAUNCH_FILM_FFPROBE as it loaded (src/ffmpeg.js), and its build loaded
// src/motion.js, which read src/runtime/timeline.js as it loaded, and
// stills.js, check.js and film.js as a call needed them, and counted the
// part folder of the brand by the judging process's own number with
// crypto.randomBytes (src/out.js partName).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { tmp } = require("./tmp");

const root = path.join(__dirname, "..");
const SCRIPT = path.join(root, "bin", "launch-film.js");
const HARNESS = path.join(__dirname, "fixtures", "purity.js");
const { readArgv, readObject, build } = require(SCRIPT);

// The harness's report on the script, and on build over `calls` when given.
function judged(calls = null) {
  const args = [HARNESS, SCRIPT];
  if (calls) {
    const file = path.join(tmp(), "calls.json");
    fs.writeFileSync(file, JSON.stringify(calls));
    args.push(file);
  }
  const r = spawnSync(process.execPath, args, { encoding: "utf8", cwd: process.cwd(), timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test("loading launch-film's script, not as a program, in a fresh process reads no setting and no file, uses no network, starts no program and sets no listener or timer, and leaves the process's listeners, handles and exit code as they were", () => {
  const { load } = judged();
  assert.equal(load.loadError, null);
  assert.deepEqual(load.exports, ["readArgv", "readObject", "build", "normaliseUrl", "HELP"]);
  assert.deepEqual(load.env, []);
  assert.deepEqual(load.used, []);
  assert.deepEqual(load.after, load.before);
});

// A path of `bytes` bytes, never made, of names a disk takes.
const deep = (bytes) => {
  let at = "/w";
  while (Buffer.byteLength(at) < bytes) {
    const left = bytes - Buffer.byteLength(at) - 1;
    at = path.join(at, "d".repeat(left > 250 ? 200 : left));
  }
  return at;
};

// Every command with each option build reads, as the parameters give it and
// as flags, taken or refused: each check build makes, each bound it holds.
const CALLS = [
  { object: { url: "acme.com" } },
  { object: { url: "https://acme.com/pricing", out: "film/acme", look: "pop", seconds: 25, aspect: "9:16", jobs: 2, keep: true, verbose: true, "no-music": true, "no-sfx": true } },
  { object: { url: "acme.com", brand: "kit", words: "words.json", easybrandkit: "/x/easybrandkit.js", seconds: "30.5" } },
  { object: { command: "plan", url: "acme.com", look: "journal", aspect: "16:9" } },
  { object: { command: "plan", url: "apps.apple.com/us/app/acme/id1234567890" } },
  { object: { command: "stills", source: "acme.com", for: "ph,og" } },
  { object: { command: "stills", source: "acme.com", for: ["x", "play", "chrome"], out: "stills-film" } },
  { object: { command: "stills", source: "film/film.json", for: ["og"], easybrandkit: "/x/easybrandkit.js" } },
  { object: { command: "render", film: "film/film.json", jobs: "3", keep: true, output: "out/film.mp4" } },
  { object: { command: "frames", film: "film/film.mp4", out: "frames" } },
  { object: { command: "check", film: "film.mp4", expect: "1920x1080@30", seconds: "28-32", lufs: -14, cues: "cues.json", cuts: "3.2,7.5", allow: ["27-30", "0-0.5"], out: "check" } },
  { object: { command: "check", film: "film.mp4", cuts: [3.2, 7.5], seconds: 30, lufs: "-16" } },
  { object: { command: "icons", word: "rocket" } },
  { object: { command: "looks" } },
  { object: { command: "types" } },
  { object: { command: "doctor" } },
  { object: { url: "acme.com", look: "nope" } },
  { object: { url: "acme.com", aspect: "4:3" } },
  { object: { url: "acme.com", seconds: 50 } },
  { object: { url: "acme.com", jobs: 9 } },
  { object: { command: "render", film: "f.json", output: "film.m3u8" } },
  { object: { command: "render", film: "f.json", output: "film" } },
  { object: { command: "render", film: "f.json", output: "out/.launch-film-x.mp4" } },
  { object: { command: "check", film: "f.mp4", expect: "big" } },
  { object: { command: "check", film: "f.mp4", seconds: "thirty" } },
  { object: { command: "check", film: "f.mp4", lufs: "loud" } },
  { object: { command: "check", film: "f.mp4", allow: "27" } },
  { object: { command: "check", film: "f.mp4", allow: ["27-30,1-2"] } },
  { object: { command: "check", film: "f.mp4", cuts: [-1, 2] } },
  { object: { command: "stills", source: "acme.com", for: "tiktok" } },
  { object: { command: "stills", source: "f.json", for: ["ph,og"] } },
  { object: { url: "localhost:3000" } },
  { object: { command: "plan", url: "not an address" } },
  { object: { url: `acme.com/${"a".repeat(8184)}` } },
  { object: { url: `acme.com/${"a".repeat(8176)}` } },
  { object: { url: `127.0.0.1:9/${"ü".repeat(3000)}` } },
  { object: { url: "acme.com", out: "o".repeat(4097) } },
  { object: { url: "acme.com", out: "x".repeat(256) } },
  { object: { command: "render", film: "f.json", output: `${"z".repeat(252)}.mp4` } },
  { object: { url: `${["a", "b", "c", "d"].map((c) => c.repeat(60)).join(".")}.com` } },
  { object: { url: "acme.com", out: deep(4060) } },
  { object: { url: "acme.com", out: deep(4060), brand: "kit" } },
  { object: { command: "icons", word: "w".repeat(101) } },
  { object: { command: "check", film: "f.mp4", cuts: "1,".repeat(600000) } },
  { object: { command: "nope" } },
  { object: { help: true } },
  { object: { url: "acme.com", wat: 1 } },
  { object: { url: "acme.com", seconds: true } },
  { object: { url: "acme.com\u0000" } },
  { object: { command: "render", film: "f.json", look: "pop" } },
  { object: { command: "render" } },
  { argv: ["acme.com", "--look", "aurora", "--seconds", "20", "--no-music"] },
  { argv: ["plan", "acme.com", "--out", "film/acme", "--aspect", "9:16"] },
  { argv: ["stills", "acme.com", "--for", "ph,og,x"] },
  { argv: ["check", "--", "-take.mp4", "--expect", "1080x1920@25"] },
  { argv: ["check", "f.mp4", "--lufs", "-14", "--allow", "27-30,0-0.5", "--cuts", "3.2,7.5"] },
  { argv: ["render", "f.json", "--output", "film.webm", "--jobs", "4"] },
  { argv: ["frames", "f.mp4", "--out", "frames"] },
  { argv: ["acme.com", "--look", "nope"] },
  { argv: ["check", "f.mp4", "--expect", "big"] },
  { argv: ["render", "f.json", "--output", "film.m3u8"] },
  { argv: ["--version"] },
  { argv: [] },
];

test("build does no I/O: over a corpus of calls, every command with each option it reads, taken and refused, with fs, net, child_process, crypto and the environment made to throw, each call comes to what it comes to here, in the same words", () => {
  const here = CALLS.map((call) => {
    try {
      build(call.argv ? readArgv(call.argv) : readObject(call.object));
      return { taken: true };
    } catch (err) {
      return { refused: err.message };
    }
  });
  const r = judged(CALLS);
  assert.deepEqual(r.build.used, []);
  assert.deepEqual(r.build.env, []);
  for (const [i, outcome] of r.outcomes.entries()) assert.deepEqual(outcome, here[i], JSON.stringify(CALLS[i]).slice(0, 200));
  // Both kinds are there, each refusal of build's own.
  assert.ok(here.filter((o) => o.taken).length >= 20 && here.filter((o) => o.refused).length >= 30, JSON.stringify(here.map((o) => (o.taken ? "taken" : "refused"))));
});

// build bounds brand/ in the run's part folder, which a plan given no kit
// hands easybrandkit, at the longest name a part folder can have whatever
// the process's number: a process's number has at most 7 digits on Linux
// and 10 elsewhere, and the part folder's name holds it and 8 hex digits.
// 3384922 counted the part folder by the number of the process judging the
// call, so makersmcp or MakersMCP-Api, judging it in a process whose number
// had fewer digits than the run's, could take a folder the run then pushed
// past the bound.
test("brand/ in the run's part folder is bounded at the longest name a part folder can have, whatever the process's number, so a process of any number judges a call at the bound as the run does", () => {
  const most = ".launch-film-part-".length + (process.platform === "linux" ? 7 : 10) + 1 + 8;
  const room = 1 + most + "/brand".length;
  const at = deep(4095 - room);
  const past = deep(4096 - room);
  const real = Object.getOwnPropertyDescriptor(process, "pid");
  try {
    for (const pid of [1, 4321, 4194303]) {
      Object.defineProperty(process, "pid", { ...real, value: pid });
      assert.doesNotThrow(() => build(readObject({ url: "acme.com", out: at })), `pid ${pid}`);
      assert.throws(() => build(readObject({ command: "plan", url: "acme.com", out: past })), { message: /, so the brand\/ in the run's part folder there, which launch-film hands easybrandkit, can be 4096, longer than the 4095 a path may have on Linux, as easybrandkit takes it: give a shorter --out$/ }, `pid ${pid}`);
    }
  } finally {
    Object.defineProperty(process, "pid", real);
  }
});
