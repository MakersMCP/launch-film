"use strict";

// src/params.js, the file every kit of MakersMCP takes as it is but for KIT
// and HOW (reframekit's lib/params.js at 2367f18): what it reads as the
// parameters and what it refuses, where it removes a --params-once file and
// where it leaves one, on every disk however it removes an open file, its
// bounds before JSON.parse meets a text, its words, and what launch-film
// gives it and does around it, (a) to (h) of its header. Ported from
// reframekit's test/params.test.js, with launch-film's runs, its exit code
// 1 and its own files as the mistakes. A run of the parameters that takes
// them and does no work is {"command": "looks"}, which prints the looks.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { spawn, spawnSync } = require("node:child_process");
const { tmp } = require("./tmp");
const { ownMs, plainPass } = require("./fixtures/plain-pass");

const root = path.join(__dirname, "..");
const CLI = path.join(root, "bin", "launch-film.js");
const PARAMS = path.join(root, "src", "params.js");
const fixture = path.join(__dirname, "fixtures", "acme");
const dir = tmp("params-file-");

const first = (text) => String(text).split("\n")[0];
const write = (name, value) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value));
  return file;
};
const kit = (argv, options = {}) => spawnSync(process.execPath, [...(options.node || []), CLI, ...argv], { cwd: dir, encoding: "utf8", timeout: 300000, killSignal: "SIGKILL", ...options });
const params = (object, options = {}) => kit(["--params", "-"], { ...options, input: typeof object === "string" ? object : JSON.stringify(object) });
const escapedRe = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
// A file of parameters as the kit's words name it: its path cut after 100
// characters, as src/params.js cuts it, which a long TMPDIR makes a test's
// paths reach.
const asNamed = (file) => require(PARAMS).cut(file);
const HOW = 'give the parameters as one JSON object, like {"command": "plan", "url": "acme.com", "out": "film/acme"}';
// The most of its main thread's own time a kit may take to refuse 60 MB of
// parameters before JSON.parse meets them, counted in plain passes over a
// text of the same length, which the kit's own process makes right after
// (test/fixtures/used.js and plain-pass.js). No number of seconds holds on
// every machine (kit lessons 8.17): in a container on a loaded host, whose
// virtual processors' waits for the host count as the thread's own time, a
// refusal that takes half a second here took 11.8 s, while JSON.parse of
// such a text takes 5 s to 23 s here. The pass is lengthened as the refusal
// is, so the count of passes stays.
//
// Measured by easybrandkit's test of the same params.js (its acf93d4) on
// 2026-12-22, on an AMD EPYC 7453 of 24 virtual processors with
// Node 22.22, beside other suites at a load of 60 and with 40 spinning
// processes more at one of 110, which came to the same, and with Node 24.22
// at one of 110. A plain pass over 60 million characters takes 0.17 s, 0.13
// s with Node 24. In such passes:
//
//                                    the refusal   JSON.parse   with Node 24
//   60 million nested brackets       2.5 to 2.9    62 to 63     2.3 and 45
//   5.2 million members              2.6 to 2.7    26 to 40     1.8 and 40
//   as many in an object inside      2.8 to 3.3    39 to 47     2.3 and 49
//   20 million empty objects         2.3 to 3.1    125 to 135   2.5 and 49
//   30 million numbers               2.4 to 3.0    7
//   60 million brackets in a string  3.0 to 3.6    0.5
//   30 million escaped quotes        3.7 to 4.3    0.9
//
// So 12: nearly three times the longest refusal, and less than half of the
// fastest JSON.parse of the shapes the pass before it is there for. For the
// last three the time tells nothing, as JSON.parse reads them quickly too:
// the lists of numbers are held by the memory, the heap of 256 MB and the
// 512 MB in all, which the values JSON.parse makes of them, 0.9 GB, do not
// fit in, as those of the shapes above them do not either; and the pass
// over the quotes by its count of calls of indexOf (the test of anything
// but an object at the top). A parse of a string alone, of 60 MB, costs
// little and is held by nothing here. The 60 s are only a guard against a
// refusal that never ends.
const REFUSAL_PASSES = 12;
const HANG_MS = 60000;

// What `measure` gives, { ms, pass }, held to that bound. What else the host
// does only ever adds to a time, and can fall on the work and not on the
// pass after it: in a container on a host at a load of 40, one such refusal
// took 15.2 passes, and two of nine of easybrandkit's 15.7 and 21.7. So one
// past the bound is measured again, five times at most, and the least time
// of the work is held to the least of the passes. With each measure both
// come nearer to what they are on a quiet machine, where a refusal takes
// about 3 passes and a parse 26 or more. As easybrandkit's test has it.
const MEASURES = 5;
function heldToPasses(name, measure) {
  const taken = [];
  for (let [ms, pass] = [Infinity, Infinity]; ; ) {
    const now = measure();
    ms = Math.min(ms, now.ms);
    pass = Math.min(pass, now.pass);
    taken.push(`${Math.round(now.ms)} ms, ${(now.ms / now.pass).toFixed(1)} plain passes of ${Math.round(now.pass)} ms`);
    if (ms < Math.min(HANG_MS, REFUSAL_PASSES * pass)) return;
    assert.ok(taken.length < MEASURES, `${name}: ${taken.join("; ")}`);
  }
}

// launch-film given `length` characters of parameters it refuses with exit
// code 1, in a process of its own with a heap of 256 MB, held to
// REFUSAL_PASSES and to 512 MB of memory in all. Gives the run back.
function refusedInTime(name, length, argv, options = {}) {
  const log = path.join(dir, "used.json");
  let r;
  heldToPasses(name, () => {
    fs.rmSync(log, { force: true });
    r = kit(argv, { ...options, node: ["--max-old-space-size=256", "--require", path.join(__dirname, "fixtures", "used.js")], env: { ...process.env, USED_LOG: log, USED_LENGTH: String(length) } });
    assert.equal(r.signal, null, `${name}\n${r.stderr.slice(0, 600)}`);
    assert.equal(r.status, 1, `${name}\n${r.stderr.slice(0, 600)}`);
    const { ms, rss, pass } = JSON.parse(fs.readFileSync(log, "utf8"));
    assert.ok(rss < 512 * 1048576, `${name}: ${rss} bytes`);
    return { ms, pass };
  });
  return r;
}

test("a time past the bound of plain passes is measured again, and the least time of the work held to the least of the passes, so one that another's work on the host lengthened passes and one that takes as long each time fails", () => {
  const run = (...taken) => {
    let at = 0;
    heldToPasses("the work", () => taken[at++]);
    return at;
  };
  const quiet = { ms: 500, pass: 170 };
  assert.equal(run(quiet), 1);
  // The one the container gave, then one with the work let alone.
  assert.equal(run({ ms: 2516, pass: 166 }, quiet), 2);
  assert.equal(run({ ms: 4524, pass: 209 }, { ms: 5000, pass: 170 }, { ms: 900, pass: 400 }), 3);
  // JSON.parse's 26 passes, its host busy or not: the pass that was
  // lengthened helps it at the first measure alone.
  const parse = { ms: 4420, pass: 170 };
  assert.throws(() => run(parse, parse, { ms: 4420, pass: 400 }, { ms: 9000, pass: 420 }, parse), /^AssertionError.*: the work: 4420 ms, 26\.0 plain passes of 170 ms; 4420 ms, 26\.0 plain passes of 170 ms; 4420 ms, 11\.1 plain passes of 400 ms; 9000 ms, 21\.4 plain passes of 420 ms; 4420 ms, 26\.0 plain passes of 170 ms$/);
});

// Parameters launch-film takes and acts on at once, with no work: the looks.
const LOOKS = { command: "looks" };
const looked = (r) => r.status === 0 && r.stdout.startsWith("launch ");

test("with any of the three spellings nothing else stands on the command line: what else was given is named, the run exits with 1 before it reads them, and a --params-once file is left as it was", () => {
  const file = write("beside.json", LOOKS);
  for (const [argv, flag, named] of [
    [["--params", "-", "film.mp4"], "--params", '"film.mp4" was given'],
    [["plan", "--params-once", file], "--params-once", '"plan" was given'],
    [["--params", file, "--verbose"], "--params", '"--verbose" was given'],
    [["--params=-", "--keep"], "--params", '"--keep" was given'],
    [["--look", "pop", `--params-once=${file}`], "--params-once", '"--look" and "pop" were given'],
    // No option of launch-film's takes a next word that starts with --, so
    // the spelling is found there (paramsForm's valued options, none).
    [["--out", "--params-once", file], "--params-once", '"--out" was given'],
    [["a", "b", "c", "d", "e", "f", "g", "h", "--params", "-"], "--params", '"a", "b", "c", "d", "e", "f" and 2 more were given'],
  ]) {
    const r = kit(argv, { input: "{}" });
    assert.equal(r.status, 1, r.stderr);
    const left = flag === "--params-once" ? `, and ${asNamed(file)} was left as it was` : "";
    assert.equal(r.stderr, `launch-film: ${flag} takes nothing else on the command line, and ${named} with it: put every option in the parameters${left}\n`);
  }
  assert.ok(fs.existsSync(file));
  for (const [argv, said] of [
    [["--params"], '--params needs a value: the file that holds the parameters, or "-" to read them from stdin'],
    [["--params", "--verbose"], '--params needs a value: the file that holds the parameters, or "-" to read them from stdin'],
    [["--params-once"], "--params-once needs a value: a file that holds the parameters"],
    [["--params-once="], "--params-once needs a value: a file that holds the parameters"],
    [["--params-once", "-"], "--params-once takes a file, which it removes once it takes the parameters; --params - reads the parameters from stdin"],
  ]) {
    const r = kit(argv, { input: "{}" });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film: ${said}\n`);
  }
});

// Runs a program in a terminal of its own and gives what it printed there.
const PTY = `
import os, pty, sys
pid, fd = pty.fork()
if pid == 0:
    os.execv(sys.argv[1], sys.argv[1:])
out = b""
while True:
    try:
        chunk = os.read(fd, 65536)
    except OSError:
        break
    if not chunk:
        break
    out += chunk
_, status = os.waitpid(pid, 0)
sys.stdout.write(out.decode("utf8", "replace"))
sys.exit(status >> 8)
`;

test("--params - is refused with exit 1 past 64 MiB on stdin, when stdin held nothing or nothing but white space, when it has not ended in its time, 120 s, as launch-film waits for no input without end, and when stdin is a terminal", async (t) => {
  // 64 MiB is taken, a byte more is not.
  const object = Buffer.from(JSON.stringify(LOOKS));
  const full = Buffer.alloc(64 * 1048576, 0x20);
  object.copy(full, 0);
  const at = kit(["--params", "-"], { input: full });
  assert.ok(looked(at), at.stderr);
  const over = kit(["--params", "-"], { input: Buffer.concat([full, Buffer.from(" ")]) });
  assert.equal(over.status, 1, over.stderr);
  assert.equal(over.stderr, "launch-film: --params - read more than 64 MiB on stdin, more than any parameters may hold\n");
  // stdin that held nothing, as from a program that wrote no parameters:
  // said as such. A closed stdin reads as an empty one, as Node gives it
  // /dev/null.
  for (const [input, said] of [["", "nothing"], [" \n\t\r\n", "nothing but white space"], ["\ufeff\n", "nothing but white space"]]) {
    const r = kit(["--params", "-"], { input });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film: --params - read ${said} on stdin: ${HOW}\n`);
  }
  for (const redirect of ["</dev/null", "0<&-"]) {
    if (process.platform === "win32") break;
    const r = spawnSync("sh", ["-c", `exec "$0" "$1" --params - ${redirect}`, process.execPath, CLI], { cwd: dir, encoding: "utf8", timeout: 120000, killSignal: "SIGKILL" });
    assert.equal(r.status, 1, `${redirect}: ${r.stderr}`);
    assert.equal(r.stderr, `launch-film: --params - read nothing on stdin: ${HOW}\n`, redirect);
  }
  // A pipe that stays open, with part of an object in it: refused once the
  // wait ends, set here to 0.4 s, where the kit gives it 120 s. The words
  // name the wait the kit held, so no clock of the test's tells it.
  const child = spawn(process.execPath, ["--require", path.join(__dirname, "fixtures", "params-wait.js"), CLI, "--params", "-"], { cwd: dir, env: { ...process.env, PARAMS_WAIT: "400" }, stdio: ["pipe", "pipe", "pipe"] });
  child.stdin.on("error", () => {});
  child.stdin.write('{"command": "looks"');
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  // Killed after 120 s, a bound no machine nears, so a kit that waits
  // without end fails the test.
  const bound = setTimeout(() => child.kill("SIGKILL"), 120000);
  const code = await new Promise((resolve) => child.on("close", (c) => resolve(c)));
  clearTimeout(bound);
  child.stdin.destroy();
  assert.equal(code, 1, stderr);
  assert.equal(first(stderr), "launch-film: --params - read no end of stdin in 0.4 s, and launch-film waits for no input without end: write the parameters and close stdin");
  // The bound the kit itself holds, read from its module.
  assert.deepEqual(require(PARAMS).LIMITS, { bytes: 64 * 1048576, wait: 120000 });
  // A terminal: refused at once, as no program writes parameters to one.
  if (spawnSync("python3", ["-c", "import pty"]).status !== 0) {
    t.diagnostic("no python3 with its pty module here: the terminal is not tried");
    return;
  }
  const tty = spawnSync("python3", ["-c", PTY, process.execPath, CLI, "--params", "-"], { cwd: dir, encoding: "utf8", timeout: 120000, killSignal: "SIGKILL" });
  assert.equal(tty.status, 1, tty.stdout);
  assert.match(tty.stdout, /launch-film: --params - reads the parameters from stdin, and stdin is a terminal here: pipe them in, or give them in a file with --params-once or --params\r?\n/);
});

test("--params-once and --params read only a regular file of the user who runs launch-film, opened without following a link and without waiting: a link, a folder, a named pipe, a file past 64 MiB, a missing one and another user's are refused with exit 1 before any read, and left as they were, as a refusal of --params-once says where a file was there", (t) => {
  const good = write("good.json", LOOKS);
  const link = path.join(dir, "params-link.json");
  fs.symlinkSync(good, link);
  const folder = path.join(dir, "params-folder");
  fs.mkdirSync(folder);
  const fifo = path.join(dir, "params-fifo");
  assert.equal(spawnSync("mkfifo", [fifo]).status, 0);
  const big = path.join(dir, "params-big.json");
  fs.closeSync(fs.openSync(big, "w"));
  fs.truncateSync(big, 64 * 1048576 + 1);
  // A loop of links on the way to a name, and a folder on the way that
  // this user may not enter, which keeps nothing from root.
  const loop = path.join(dir, "params-loop");
  fs.symlinkSync(loop, loop);
  const rootUser = typeof process.getuid === "function" && process.getuid() === 0;
  const locked = rootUser ? null : path.join(dir, "params-locked");
  if (locked) {
    fs.mkdirSync(locked);
    fs.writeFileSync(path.join(locked, "params.json"), "{}");
    fs.chmodSync(locked, 0o000);
  }
  try {
    for (const flag of ["--params-once", "--params"]) {
      for (const [file, said] of [
        [link, "is a link: give the file itself, which a link could lead away from"],
        [folder, "is a folder, not a file"],
        [fifo, "is a named pipe, not a file"],
        [big, `holds ${64 * 1048576 + 1} bytes, more than the 64 MiB any parameters may hold`],
      ]) {
        const r = kit([flag, file], { timeout: 120000 });
        assert.equal(r.signal, null, `${flag} ${file}: held`);
        assert.equal(r.status, 1, `${flag} ${file}: ${r.stderr}`);
        assert.equal(r.stderr, `launch-film: ${flag} ${asNamed(file)} ${said}${flag === "--params-once" ? `, and ${asNamed(file)} was left as it was` : ""}\n`);
      }
      // A file that is not there, or that no name of a path can give, as
      // one under a file or one of a name too long: nothing to leave or
      // remove, and nothing said of one.
      for (const [file, said] of [[path.join(dir, "no-params.json"), "no such file"], [path.join(good, "params.json"), "no such file"], ["p".repeat(5000), "its path or a name in it is too long"], [path.join(loop, "params.json"), "its path goes round through links"], ...(locked ? [[path.join(locked, "params.json"), "permission denied"]] : [])]) {
        const r = kit([flag, file]);
        assert.equal(r.status, 1, r.stderr);
        assert.equal(r.stderr, `launch-film: Cannot read ${asNamed(file)}: ${said}\n`);
      }
    }
  } finally {
    // Opened again, so the test's folder can be removed whatever failed.
    if (locked) fs.chmodSync(locked, 0o755);
  }
  for (const f of [link, good, folder, fifo, big]) assert.ok(fs.lstatSync(f), f);
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  if (typeof process.getuid !== "function") {
    t.diagnostic("no owner of a file to tell on this system: not tried, as the README says");
    return;
  }
  // A file of the user's own, read by a kit that runs as another user, as a
  // preload makes it: refused on every machine, as root too.
  const other = write("other-user.js", "process.getuid = () => Number(process.env.OTHER_UID);\n");
  for (const flag of ["--params-once", "--params"]) {
    const mine = write("mine.json", LOOKS);
    const r = spawnSync(process.execPath, ["--require", other, CLI, flag, mine], { cwd: dir, encoding: "utf8", timeout: 120000, killSignal: "SIGKILL", env: { ...process.env, OTHER_UID: String(process.getuid() + 1) } });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film: ${flag} ${asNamed(mine)} belongs to another user: launch-film reads parameters only from a file of the user it runs as${flag === "--params-once" ? `, and ${asNamed(mine)} was left as it was` : ""}\n`);
    assert.ok(fs.existsSync(mine));
  }
  // And a file of another user of this machine, where it has one this user
  // may read.
  const theirs = ["/etc/hostname", "/etc/hosts", "/etc/passwd"].find((f) => {
    try {
      const s = fs.lstatSync(f);
      return s.isFile() && s.uid !== process.getuid();
    } catch {
      return false;
    }
  });
  if (!theirs) {
    t.diagnostic("no file of another user here: that case is not tried");
    return;
  }
  for (const flag of ["--params-once", "--params"]) {
    const r = kit([flag, theirs]);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film: ${flag} ${asNamed(theirs)} belongs to another user: launch-film reads parameters only from a file of the user it runs as${flag === "--params-once" ? `, and ${asNamed(theirs)} was left as it was` : ""}\n`);
  }
  assert.ok(fs.existsSync(theirs));
});

test("a --params-once file that cannot be removed refuses the run with exit 1 before any work, and one swapped for another while it is opened, or between the read and the removal, is not read or not removed: the file there is left as it was, and the refusal says so", (t) => {
  const swap = path.join(__dirname, "fixtures", "swap.js");
  for (const at of ["open", "close"]) {
    const file = write(`swap-${at}.json`, LOOKS);
    const other = write(`swap-${at}-other.json`, { command: "types" });
    const r = spawnSync(process.execPath, ["--require", swap, CLI, "--params-once", file], { cwd: dir, encoding: "utf8", env: { ...process.env, SWAP_AT: at, SWAP_FROM: other, SWAP_TO: file } });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, at === "open" ? `launch-film: --params-once ${asNamed(file)} changed while it was opened, so it is not read, and ${asNamed(file)} was left as it was\n` : `launch-film: --params-once ${asNamed(file)} changed while it was read, so the run is refused, and ${asNamed(file)} was left as it was\n`);
    // What was put in its place is left as it is, and no work was done.
    assert.match(fs.readFileSync(file, "utf8"), /types/);
    assert.equal(r.stdout, "");
  }
  // One taken away between the read and the removal: the run is refused,
  // with nothing left to say was left.
  const gone = write("swap-gone.json", LOOKS);
  const taken = spawnSync(process.execPath, ["--require", swap, CLI, "--params-once", gone], { cwd: dir, encoding: "utf8", env: { ...process.env, SWAP_AT: "close", SWAP_FROM: "", SWAP_TO: gone } });
  assert.equal(taken.status, 1, taken.stderr);
  assert.equal(taken.stderr, `launch-film: --params-once ${asNamed(gone)} was taken away while it was read, so the run is refused\n`);
  assert.equal(taken.stdout, "");
  // A named pipe swapped in as it is opened is not waited on, and a link
  // swapped in then is not followed.
  for (const kind of ["pipe", "link"]) {
    const file = write(`swap-${kind}.json`, LOOKS);
    const other = path.join(dir, `swap-${kind}-other`);
    if (kind === "pipe") assert.equal(spawnSync("mkfifo", [other]).status, 0);
    else fs.symlinkSync(write(`swap-${kind}-target.json`, { command: "types" }), other);
    const r = spawnSync(process.execPath, ["--require", swap, CLI, "--params-once", file], { cwd: dir, encoding: "utf8", timeout: 120000, killSignal: "SIGKILL", env: { ...process.env, SWAP_AT: "open", SWAP_FROM: other, SWAP_TO: file } });
    assert.equal(r.signal, null, `${kind}: held`);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(first(r.stderr), `${kind === "pipe" ? `launch-film: --params-once ${asNamed(file)} changed while it was opened, so it is not read` : `launch-film: Cannot read ${asNamed(file)}: it is a link`}, and ${asNamed(file)} was left as it was`);
  }
  // Where a folder's mode keeps no file from being removed (root, Windows,
  // a disk that keeps no modes, as Docker Desktop's bind mounts), no file
  // can be made that cannot be removed: tried first in a folder of its own.
  const probe = path.join(dir, "params-probe");
  fs.mkdirSync(probe);
  fs.writeFileSync(path.join(probe, "x"), "");
  fs.chmodSync(probe, 0o555);
  let stays = true;
  try {
    fs.unlinkSync(path.join(probe, "x"));
    stays = false;
  } catch {
    // Kept, as the part below needs.
  } finally {
    fs.chmodSync(probe, 0o755);
    fs.rmSync(probe, { recursive: true, force: true });
  }
  if (!stays) {
    t.diagnostic("a folder's mode keeps no file from being removed here: the file that cannot be removed is not tried");
    return;
  }
  const kept = path.join(dir, "params-readonly");
  fs.mkdirSync(kept);
  const file = path.join(kept, "job.json");
  const out = path.join(dir, "params-readonly-out");
  fs.writeFileSync(file, JSON.stringify({ command: "plan", url: "https://acme-notes.example", brand: fixture, words: path.join(fixture, "words.json"), out }));
  fs.chmodSync(kept, 0o555);
  try {
    const r = kit(["--params-once", file]);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film: --params-once ${asNamed(file)} could not be removed (permission denied), so the run is refused, and ${asNamed(file)} was left as it was: --params-once removes its file once it takes the parameters, so give one in a folder you may write to, or keep the file with --params\n`);
    assert.ok(fs.existsSync(file));
    assert.ok(!fs.existsSync(out));
  } finally {
    fs.chmodSync(kept, 0o755);
  }
});

test("a text nested more than 8 levels deep is refused before JSON.parse meets it, by one pass that skips each string with its escapes: 60 MB of brackets is refused in the time of a few plain passes over the text and a heap of 256 MB, where JSON.parse took 62 of them and 3.2 GB, and as much inside a string passes that pass", () => {
  const { outOfBounds, DEEPEST } = require(PARAMS);
  assert.equal(DEEPEST, 8);
  for (const [text, deep] of [
    // Eight levels are taken, nine are not.
    [`{"a": ${"[".repeat(7)}1${"]".repeat(7)}}`, false],
    [`{"a": ${"[".repeat(8)}1${"]".repeat(8)}}`, true],
    // A bracket inside a string, as after an escaped quote or an escaped
    // backslash, or in a member's name, is no level.
    [`{"a": "${"[".repeat(20)}"}`, false],
    [`{"a": "\\\\\\"${"[".repeat(20)}"}`, false],
    [`{"a\\"${"[".repeat(20)}": 1}`, false],
    // A string that ends after an escaped backslash, or two, ends there.
    [`{"a": "\\\\", "b": ${"[".repeat(8)}1${"]".repeat(8)}}`, true],
    [`{"a": "x\\\\\\\\", "b": ${"[".repeat(8)}1${"]".repeat(8)}}`, true],
    // Many on one level are one level.
    [`[${"{}, ".repeat(100)}{}]`, false],
    // A string with no end, which JSON.parse refuses.
    [`{"a": "${"[".repeat(20)}`, false],
  ]) assert.equal(outOfBounds(text), deep ? "nested" : null, text);
  // Through the kit.
  for (const [text, said] of [
    [`{"command": "check", "film": ${"[".repeat(30e6)}${"]".repeat(30e6)}}`, "What --params - read on stdin is nested more than 8 levels deep, deeper than any parameters go"],
    [JSON.stringify({ command: "check", film: `${"[".repeat(30e6)}${"]".repeat(30e6)}` }), `The film given is 60000000 bytes, longer than any file's path: ${"[".repeat(100)}...`],
  ]) {
    const r = refusedInTime(said, text.length, ["--params", "-"], { input: text });
    assert.equal(first(r.stderr), `launch-film: ${said}`);
  }
});

test("an object of more than 64 members is refused before JSON.parse meets it, by the same pass, which counts the colons on its first level: 5.2 million members in 60 MB are refused in the time of a few plain passes over the text and a heap of 256 MB, where JSON.parse alone took 26 of them or more, and with the check of each member 27 s and 1.56 GB, and an object of 64 members is still read", () => {
  const { outOfBounds, MEMBERS } = require(PARAMS);
  assert.equal(MEMBERS, 64);
  const object = (n) => `{${Array.from({ length: n }, (_, i) => `"m${i}": {"a": 1, "b": [1, 2], "c": "x:y"}`).join(", ")}}`;
  assert.equal(outOfBounds(object(64)), null);
  assert.equal(outOfBounds(object(65)), "members");
  // A list's members, the members of an object inside, and a colon in a
  // string or a name are not counted.
  assert.equal(outOfBounds(`[${Array.from({ length: 100 }, () => '{"a": 1}').join(", ")}]`), null);
  assert.equal(outOfBounds(`{"a": "${":".repeat(100)}", "b": {${Array.from({ length: 100 }, (_, i) => `"n${i}": 1`).join(", ")}}, "c\\":${":".repeat(100)}": 1}`), null);
  // Through the kit.
  const file = path.join(dir, "members.json");
  const parts = [];
  for (let i = 0; i < 5.2e6; i++) parts.push(`"${i.toString(36).padStart(5, "0")}":123`);
  fs.writeFileSync(file, `{${parts.join(",")}}`);
  parts.length = 0;
  try {
    const r = refusedInTime("5.2 million members", fs.statSync(file).size, ["--params", file]);
    assert.equal(first(r.stderr), `launch-film: --params ${asNamed(file)} holds more than 64 members, more than any parameters have`);
  } finally {
    fs.rmSync(file, { force: true });
  }
  // 64 members are read, here one member given again and again, as
  // JSON.parse keeps the last; 65 are not.
  const many = (n) => `{${Array.from({ length: n }, () => '"command": "looks"').join(", ")}}`;
  assert.ok(looked(params(many(64))));
  const over = params(many(65));
  assert.equal(over.status, 1, over.stderr);
  assert.equal(over.stderr, "launch-film: What --params - read on stdin holds more than 64 members, more than any parameters have\n");
});

test("anything but an object at the top of the parameters is refused at once, and the whole text holds at most 65,536 values, before JSON.parse: the verify's five shapes of 60 MB, a list of 20 million empty objects, an object holding 5.2 million members, one holding such a list, a list of 30 million numbers and an object holding one, and a string of 30 million escaped quotes, are each refused in words in the time of a few plain passes over the text and a heap of 256 MB, where JSON.parse took up to 135 of them, 23 s, and 1.9 GB, and the pass over the quotes walks them with a handful of calls of indexOf", () => {
  const { outOfBounds, VALUES } = require(PARAMS);
  assert.equal(VALUES, 65536);
  // The values JSON.parse makes: 65,536 are taken, one more is not.
  assert.equal(outOfBounds(`{"a": [${Array(65534).fill(1).join(",")}]}`), null);
  assert.equal(outOfBounds(`{"a": [${Array(65535).fill(1).join(",")}]}`), "values");
  assert.equal(outOfBounds(`{"a": [${Array(32766).fill("{}").join(",")}]}`), null);
  assert.equal(outOfBounds(`{"a": [${Array(32767).fill("[1]").join(",")}]}`), null);
  assert.equal(outOfBounds(`{"a": [${Array(32768).fill("[1]").join(",")}]}`), "values");
  // A comma or a bracket in a string is none.
  assert.equal(outOfBounds(`{"a": "${",".repeat(70000)}", "b": "${"[{".repeat(40000)}"}`), null);
  const stdin = "What --params - read on stdin";
  const list = `holds a list, not one JSON object: ${HOW}`;
  const values = "holds more than 65,536 values, more than any parameters have";
  for (const [name, make, words] of [
    ["a list of 20 million empty objects", () => `[${"{},".repeat(20e6 - 1)}{}]`, list],
    ["an object holding 5.2 million members", () => `{"url": {${Array.from({ length: 5.2e6 }, (_, i) => `"${i.toString(36)}":1`).join(",")}}}`, values],
    ["an object holding a list of 20 million empty objects", () => `{"url": [${"{},".repeat(20e6 - 1)}{}]}`, values],
    ["a list of 30 million numbers", () => `[${"1,".repeat(30e6 - 1)}1]`, list],
    ["an object holding a list of 30 million numbers", () => `{"for": [${"1,".repeat(30e6 - 1)}1]}`, values],
  ]) {
    const text = make();
    const r = refusedInTime(name, text.length, ["--params", "-"], { input: text });
    assert.equal(r.stderr, `launch-film: ${stdin} ${words}\n`, name);
  }
  // The pass itself over 30 million escaped quotes, in this process. It
  // walks the string from its first backslash, where going from quote to
  // quote by indexOf took a call for each quote and two to three times as
  // long: the calls are counted, as that work does not change with the
  // machine, and the pass is held to the same number of plain passes as a
  // refusal, of which it takes about one.
  const quotes = `{"command": "check", "film": "${'\\"'.repeat(30e6)}"}`;
  heldToPasses("the pass over the quotes", () => {
    const before = ownMs();
    assert.equal(outOfBounds(quotes), null);
    return { ms: ownMs() - before, pass: plainPass(quotes.length) };
  });
  const { indexOf } = String.prototype;
  let calls = 0;
  String.prototype.indexOf = function (...args) {
    calls++;
    return indexOf.apply(this, args);
  };
  try {
    assert.equal(outOfBounds(quotes), null);
  } finally {
    String.prototype.indexOf = indexOf;
  }
  assert.ok(calls < 10, `the pass called indexOf ${calls} times`);
  // 30 million escaped quotes in a string: passed over within the bound,
  // and the value then refused as the path it cannot be.
  const r = refusedInTime("escaped quotes", quotes.length, ["--params", "-"], { input: quotes });
  assert.equal(first(r.stderr), `launch-film: The film given is 30000000 bytes, longer than any file's path: ${'"'.repeat(100)}...`);
});

test("what the system said of a file is told in words, never as a bare code, and a loop of links on a name's way is told from a link at the name", () => {
  const { why } = require(PARAMS);
  for (const [code, words] of [
    ["ENOENT", "no such file"],
    ["ENOTDIR", "no such file"],
    ["ENAMETOOLONG", "its path or a name in it is too long"],
    ["EACCES", "permission denied"],
    ["EPERM", "permission denied"],
    ["EISDIR", "it is a folder"],
    ["EROFS", "the disk is read-only"],
    ["EBUSY", "it is in use"],
    ["EIO", "it gave an input or output error"],
    ["EMFILE", "too many files are open"],
    ["ENOSPC", "no space is left on the disk"],
    ["EXDEV", "the system refused it (EXDEV)"],
  ]) assert.equal(why(Object.assign(new Error("x"), { code })), words, code);
  assert.equal(why(Object.assign(new Error("x"), { code: "ELOOP" })), "it is a link");
  assert.equal(why(Object.assign(new Error("x"), { code: "ELOOP" }), true), "its path goes round through links");
});

// A reader of stdin, a pipe that does not wait, in a process of its own: it
// prints a line once it runs, starts after the ms of its first argument,
// then takes 4 KiB each time the ms of its second have passed, and prints how
// much it took and the longest, in ms, that it took nothing.
const SLOW_READER = `
const fs = require("node:fs");
const [start, every] = process.argv.slice(1).map(Number);
const buf = Buffer.alloc(4096);
const pause = new Int32Array(new SharedArrayBuffer(4));
let got = 0;
let longest = 0;
let last = Date.now();
fs.writeSync(1, "reading\\n");
Atomics.wait(pause, 0, 0, start);
for (;;) {
  const asked = Date.now();
  let n;
  try {
    n = fs.readSync(0, buf, 0, buf.length, null);
  } catch (err) {
    if (err.code !== "EAGAIN") throw err;
    Atomics.wait(pause, 0, 0, every);
    continue;
  }
  if (!n) break;
  got += n;
  longest = Math.max(longest, Date.now() - last);
  last = asked;
  Atomics.wait(pause, 0, 0, every);
}
process.stdout.write(got + " " + longest);
`;

// A named pipe of its own, full, as a reader busy elsewhere leaves it.
let pipes = 0;
function fullPipe() {
  pipes += 1;
  const fifo = path.join(dir, `write-all-fifo-${pipes}`);
  assert.equal(spawnSync("mkfifo", [fifo]).status, 0);
  const { O_RDONLY, O_WRONLY, O_NONBLOCK } = fs.constants;
  const reader = fs.openSync(fifo, O_RDONLY | O_NONBLOCK);
  const writer = fs.openSync(fifo, O_WRONLY | O_NONBLOCK);
  let filled = 0;
  for (;;) {
    try {
      filled += fs.writeSync(writer, Buffer.alloc(4096, 0x2e));
    } catch (err) {
      if (err.code !== "EAGAIN") throw err;
      return { reader, writer, filled };
    }
  }
}

// What writeAll made of `text` and a full pipe whose reader takes 4 KiB every
// `every` ms.
async function slowly(writeAll, text, wait, every) {
  const { reader, writer, filled } = fullPipe();
  const child = spawn(process.execPath, ["-e", SLOW_READER, "100", String(every)], { stdio: [reader, "pipe", "inherit"] });
  fs.closeSync(reader);
  let said = "";
  const ended = new Promise((resolve) => child.on("close", resolve));
  // Its start is no part of the wait: on a busy machine it took longer than that.
  await new Promise((resolve, reject) => {
    child.stdout.on("data", (d) => {
      said += d;
      if (said.startsWith("reading\n")) resolve();
    });
    child.on("close", () => reject(new Error("the reader ended before it read")));
  });
  const began = Date.now();
  let wrote;
  let spent;
  try {
    wrote = writeAll(writer, text, wait);
    spent = Date.now() - began;
  } finally {
    // The reader ends once the pipe is closed, whatever writeAll did.
    fs.closeSync(writer);
  }
  const code = await ended;
  const [got, longest] = said.slice("reading\n".length).split(" ").map(Number);
  return { wrote, spent, code, got, longest, filled };
}

test("writeAll, which a failure's words and the last words before a signal ends the run go through, writes all of a text into a pipe that is full while its reader takes what is there, and gives up once the reader has taken nothing for its wait", { skip: process.platform === "win32" && "named pipes" }, async () => {
  const { writeAll } = require(PARAMS);
  // Nobody reads: it gives up once its wait is over, and holds no longer.
  const alone = fullPipe();
  const started = Date.now();
  assert.equal(writeAll(alone.writer, "words", 300), false);
  assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`);
  fs.closeSync(alone.reader);
  fs.closeSync(alone.writer);
  // A reader that reads slowly gets every byte, though it takes it longer
  // than the wait, as the wait starts again with each write that went: 4 KiB
  // every 20 ms take it about 2.5 s, where the wait is 1 s. On a machine with
  // far more to do than it has cores the reader itself takes nothing for that
  // long now and then, and is given up rightly: such a try says nothing, and
  // the next one has twice the time.
  const text = "w".repeat(400000);
  for (let times = 1; ; times *= 2) {
    const wait = 1000 * times;
    const r = await slowly(writeAll, text, wait, 20 * times);
    if (!r.wrote && r.longest >= wait && times < 8) continue;
    assert.equal(r.wrote, true, `given up after ${r.spent} ms, where the reader took nothing for ${r.longest} ms at most and the wait is ${wait} ms`);
    assert.ok(r.spent > wait, `${r.spent} ms`);
    assert.equal(r.code, 0);
    assert.equal(r.got, r.filled + text.length);
    break;
  }
});

// What becomes of a --params-once file, and of what takes its name, when it
// changes at each moment of a run: after the read, after take(), before
// the run renames it aside, once it is aside, and right before the private
// name is removed. Each case is a change (test/fixtures/swap.js SWAP_HOW)
// at a moment (SWAP_AT), and what the run then does: its exit code, the
// words of its refusal after the file's name, where it refuses, and what
// the name holds after.
const REMOVAL = (() => {
  const left = (file) => `, and ${asNamed(file)} was left as it was`;
  const changed = "changed while it was read, so the run is refused";
  const linked = "has another name too, a hard link or the short DOS name Windows gives a long name on NTFS, which would keep the parameters once this name went, so the run is refused";
  const anew = ": write the parameters to a new file, or keep this one with --params";
  const rewritten = "was changed while it was read, so the run is refused";
  const gone = "was taken away while it was read, so the run is refused";
  const cases = [];
  for (const at of ["close", "take", "aside", "look", "unlink"]) {
    const before = ["close", "take", "aside"].includes(at);
    for (const how of ["rename", "recreate", "fifo", "link", "folder"]) {
      // What a change at the name makes of it after: once the file is
      // aside, the name is free, and the run removes the file it read.
      if (!before) cases.push([at, how, 0, null, how]);
      else if (how === "folder" && at === "aside") cases.push([at, how, 1, (file) => new RegExp(`^${escapedRe(changed)}, and what was at its name was left under the name \\.${escapedRe(path.basename(file))}\\.params-[0-9a-f]{32} beside it, as it could not be linked back \\(permission denied\\)$`), "aside"]);
      else cases.push([at, how, 1, (file) => `${changed}${left(file)}`, how]);
    }
    if (at !== "unlink") {
      cases.push([at, "hardlink", 1, (file) => `${linked}${left(file)}${anew}`, "kept"]);
      cases.push([at, "rewrite", 1, (file) => `${rewritten}${left(file)}`, "rewritten"]);
      cases.push([at, "remove", 1, () => gone, "nothing"]);
    }
  }
  // A change of mode, which changes the file's change time and no byte of
  // it, before the removal looks at it.
  for (const at of ["close", "take"]) cases.push([at, "chmod", 1, (file) => `${rewritten}${left(file)}`, "original"]);
  // A disk that will not let the run look at the file aside, or remove it:
  // the refusal says so, and what is aside is left there, or put back.
  cases.push(["look", "fail:EACCES", 1, (file) => new RegExp(`^could not be looked at once moved aside \\(permission denied\\), so the run is refused, and what was at its name was left under the name \\.${escapedRe(path.basename(file))}\\.params-[0-9a-f]{32} beside it$`), "aside-file"]);
  cases.push(["unlink", "fail:EBUSY", 1, (file) => `could not be removed (it is in use), so the run is refused${left(file)}: --params-once removes its file once it takes the parameters, so give one in a folder you may write to, or keep the file with --params`, "original"]);
  // A name taken again while the file was aside, which the file read cannot
  // be put back over: left at its private name, which the refusal gives.
  cases.push(["look", "rewrite,take", 1, (file) => new RegExp(`^${escapedRe(rewritten)}, and what was at its name was left under the name \\.${escapedRe(path.basename(file))}\\.params-[0-9a-f]{32} beside it, as the name was taken again meanwhile$`), "taken"]);
  // Out of reach of any look: a change to the private name in the instant
  // between the look and the removal, as a rewrite, goes with the file.
  cases.push(["unlink", "rewrite", 0, null, "nothing"]);
  // The file aside taken away in the instant before its removal, or
  // before its link back: no word of a file left there.
  cases.push(["unlink", "remove", 1, () => gone, "nothing"]);
  cases.push(["look,link", "rewrite;remove", 1, () => gone, "nothing"]);
  // A disk without hard links, FAT or exFAT, which refuses the link back
  // (EPERM on Linux; Windows's ERROR_INVALID_FUNCTION comes as EISDIR):
  // the file left at its private name, in words true there.
  for (const code of ["EPERM", "EISDIR"]) cases.push(["look,link", `rewrite;fail:${code}`, 1, (file) => new RegExp(`^${escapedRe(rewritten)}, and what was at its name was left under the name \\.${escapedRe(path.basename(file))}\\.params-[0-9a-f]{32} beside it, as it could not be linked back \\(the disk takes no hard links, as FAT and exFAT disks do not\\)$`), "aside-text"]);
  // A signal in the instant of the removal, as Ctrl-C or a supervisor
  // sends one: the removal ends first, then the run ends by the signal,
  // with nothing left under a private name.
  for (const at of ["aside", "look", "unlink"]) cases.push([at, "signal", "SIGTERM", null, "nothing"]);
  return cases;
})();

// Each case of REMOVAL in `folder`, given what that disk can make (`can`, a
// Set of the changes it takes), each checked as it says.
function removals(folder, can) {
  const swap = path.join(__dirname, "fixtures", "swap.js");
  const text = '{"command": "types"}';
  let n = 0;
  for (const [at, kind, status, words, after] of REMOVAL) {
    const [how, code = ""] = kind.split(":");
    if (!how.split(/[;,]/).every((h) => can.has(h))) continue;
    const file = path.join(folder, `job-${++n}.json`);
    fs.writeFileSync(file, JSON.stringify(LOOKS));
    const other = path.join(folder, `other-${n}.json`);
    if (how === "rename") fs.writeFileSync(other, JSON.stringify({ command: "icons", word: "rocket" }));
    if (how === "link") fs.writeFileSync(other, "{}");
    const label = `${at} ${kind}`;
    const r = spawnSync(process.execPath, ["--require", swap, CLI, "--params-once", file], { cwd: folder, encoding: "utf8", timeout: 60000, killSignal: "SIGKILL", env: { ...process.env, SWAP_AT: at, SWAP_HOW: how, SWAP_CODE: code, SWAP_FROM: other, SWAP_TO: file, SWAP_TEXT: text } });
    // Ended by the signal once the removal is over, before launch-film's own
    // listeners, which come once the parameters are taken (params.js, the
    // header's item d): a listener there before heard the signal in the
    // instant of the removal and began a stop of its own.
    if (status === "SIGTERM") {
      assert.deepEqual([r.status, r.signal], [null, "SIGTERM"], `${label}: ${r.stderr}`);
      assert.equal(r.stderr, "", label);
    } else {
      assert.equal(r.signal, null, `${label}: held`);
      assert.equal(r.status, status, `${label}: ${r.stderr}`);
    }
    if (words) {
      const said = words(file);
      const line = r.stderr.replace(/\n$/, "");
      const prefix = `launch-film: --params-once ${asNamed(file)} `;
      assert.ok(line.startsWith(prefix), `${label}: ${line}`);
      if (said instanceof RegExp) assert.match(line.slice(prefix.length), said, label);
      else assert.equal(line.slice(prefix.length), said, label);
    }
    // What the name holds after, and what is left aside.
    const st = fs.lstatSync(file, { throwIfNoEntry: false });
    const asides = fs.readdirSync(folder).filter((name) => name.startsWith(`.${path.basename(file)}.params-`));
    if (["nothing", "aside", "aside-file", "aside-text"].includes(after)) assert.equal(st, undefined, `${label}: the name holds something`);
    else if (after === "original") assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), LOOKS, label);
    else if (after === "rename") assert.match(fs.readFileSync(file, "utf8"), /rocket/, label);
    else if (after === "recreate" || after === "rewritten" || after === "taken") assert.equal(fs.readFileSync(file, "utf8"), text, label);
    else if (after === "fifo") assert.ok(st.isFIFO(), label);
    else if (after === "link") assert.ok(st.isSymbolicLink(), label);
    else if (after === "folder") assert.ok(st.isDirectory(), label);
    else if (after === "kept") {
      assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), LOOKS, label);
      assert.deepEqual(JSON.parse(fs.readFileSync(other, "utf8")), LOOKS, label);
    }
    // Aside: a folder that takes no link, or a file whose name was taken
    // again; else nothing is left at a private name.
    assert.equal(asides.length, ["aside", "aside-file", "aside-text", "taken"].includes(after) ? 1 : 0, `${label}: ${asides.join(", ")}`);
    if (after === "taken" || after === "aside-text") assert.equal(fs.readFileSync(path.join(folder, asides[0]), "utf8"), text, label);
    if (after === "aside-file") assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder, asides[0]), "utf8")), LOOKS, label);
  }
  return n;
}

test("a --params-once file is removed only as it was read, whatever changes at its name or in it, at each moment of the run, on this disk: before the run moves it aside, what took the name is left and the run refused in true words, and a second name or a rewrite in place refuses it too; once it is aside, what is put at the free name is left alone and the file read removed; what cannot be put back is left aside under the private name the refusal gives; and two runs given one file remove it once", () => {
  const folder = path.join(dir, "removals");
  fs.mkdirSync(folder);
  const n = removals(folder, new Set(["rename", "recreate", "fifo", "link", "folder", "hardlink", "rewrite", "remove", "take", "chmod", "fail", "signal"]));
  assert.equal(n, REMOVAL.length);
  // Two runs given one file, at once: one removes it, the other finds it
  // gone, and nothing is left aside.
  const both = path.join(folder, "both.json");
  fs.writeFileSync(both, JSON.stringify(LOOKS));
  const runs = [0, 1].map(() => spawn(process.execPath, [CLI, "--params-once", both], { cwd: folder, stdio: ["ignore", "ignore", "pipe"] }));
  return Promise.all(runs.map((child) => new Promise((resolve) => {
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (status) => resolve({ status, stderr }));
  }))).then((results) => {
    assert.deepEqual(results.map((x) => x.status).sort(), [0, 1], JSON.stringify(results));
    const refused = results.find((x) => x.status === 1).stderr;
    assert.ok([`launch-film: --params-once ${asNamed(both)} was taken away while it was read, so the run is refused\n`, `launch-film: Cannot read ${asNamed(both)}: no such file\n`].includes(refused), refused);
    assert.ok(!fs.existsSync(both));
    assert.deepEqual(fs.readdirSync(folder).filter((name) => name.startsWith(".both.json.params-")), []);
  });
});

test("the private name a --params-once file is moved aside to is drawn again while a file has it, as rename() would replace that file, and where every draw meets one the run is refused and the file left", () => {
  const random = path.join(__dirname, "fixtures", "random.js");
  const hex = "ab".repeat(16);
  for (const [times, status] of [[1, 0], [99, 1]]) {
    const folder = path.join(dir, `drawn-${times}`);
    fs.mkdirSync(folder);
    const job = path.join(folder, "job.json");
    fs.writeFileSync(job, JSON.stringify(LOOKS));
    // A file of someone's at the first name drawn.
    const theirs = path.join(folder, `.job.json.params-${hex}`);
    fs.writeFileSync(theirs, "theirs");
    const r = spawnSync(process.execPath, ["--require", random, CLI, "--params-once", job], { cwd: folder, encoding: "utf8", env: { ...process.env, RANDOM_HEX: hex, RANDOM_TIMES: String(times) } });
    assert.equal(r.status, status, r.stderr);
    assert.equal(fs.readFileSync(theirs, "utf8"), "theirs");
    if (status === 0) assert.ok(!fs.existsSync(job));
    else {
      assert.equal(r.stderr, `launch-film: --params-once ${asNamed(job)} could not be moved aside to be removed, so the run is refused, and ${asNamed(job)} was left as it was\n`);
      assert.ok(fs.existsSync(job));
    }
  }
});

test("the private name a --params-once file is moved aside to stays within every disk's bound of a name, the file's own name in it cut to 32 bytes of UTF-8 at a character: a name of 217 bytes and one of 253 are removed, and the private name of each, left aside where the name was taken again, holds the start of the name, 73 bytes at most", () => {
  const folder = path.join(dir, "long-names");
  fs.mkdirSync(folder);
  const swap = path.join(__dirname, "fixtures", "swap.js");
  // 53 and 62 clapper boards of 4 bytes each, and 20 characters of 3.
  for (const [name, start] of [[`${"\u{1F3AC}".repeat(53)}.json`, "\u{1F3AC}".repeat(8)], [`${"\u{1F3AC}".repeat(62)}.json`, "\u{1F3AC}".repeat(8)], [`${"\u5b57".repeat(20)}.json`, "\u5b57".repeat(10)]]) {
    const job = path.join(folder, name);
    fs.writeFileSync(job, JSON.stringify(LOOKS));
    const r = kit(["--params-once", job], { cwd: folder });
    assert.equal(r.status, 0, `${Buffer.byteLength(name)} bytes: ${r.stderr}`);
    assert.deepEqual(fs.readdirSync(folder), []);
    // Left aside, as where the name was taken again meanwhile.
    fs.writeFileSync(job, JSON.stringify(LOOKS));
    const kept = spawnSync(process.execPath, ["--require", swap, CLI, "--params-once", job], { cwd: folder, encoding: "utf8", env: { ...process.env, SWAP_AT: "look", SWAP_HOW: "rewrite,take", SWAP_TO: job } });
    assert.equal(kept.status, 1, kept.stderr);
    const asides = fs.readdirSync(folder).filter((x) => x !== name);
    assert.equal(asides.length, 1, asides.join(", "));
    assert.match(asides[0], new RegExp(`^\\.${start}\\.params-[0-9a-f]{32}$`, "u"));
    assert.ok(Buffer.byteLength(asides[0]) <= 73, asides[0]);
    assert.ok(kept.stderr.includes(`under the name ${asides[0]} beside it, as the name was taken again meanwhile`), kept.stderr);
    for (const x of fs.readdirSync(folder)) fs.rmSync(path.join(folder, x));
  }
});

test("on an NTFS disk by ntfs-3g, which keeps a removed open file under a hidden name until it is closed, a --params-once file is removed as on any other, with nothing left behind once the run is over, and each change at each moment of the run is met as there", { skip: ["mkntfs", "ntfs-3g", "fusermount"].some((tool) => spawnSync("sh", ["-c", `command -v ${tool}`]).status !== 0) && "mkntfs, ntfs-3g or fusermount is not on this system" }, (t) => {
  const image = path.join(dir, "ntfs.img");
  const mount = path.join(dir, "ntfs");
  fs.mkdirSync(mount);
  fs.closeSync(fs.openSync(image, "w"));
  fs.truncateSync(image, 24 * 1048576);
  const made = spawnSync("mkntfs", ["-F", "-f", "-Q", image], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const mounted = spawnSync("ntfs-3g", ["-o", `uid=${process.getuid()},gid=${process.getgid()}`, image, mount], { encoding: "utf8" });
  if (mounted.status !== 0) {
    t.skip(`ntfs-3g could not mount the image here: ${mounted.stderr.trim()}`);
    return;
  }
  // Whether the image is mounted at `mount`, as the system's table says.
  const isMounted = () => fs.readFileSync("/proc/self/mountinfo", "utf8").split("\n").some((line) => (line.split(" ")[4] || "").replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8))) === mount);
  try {
    // A plain run: the file removed, and no hidden name left after.
    const job = path.join(mount, "job.json");
    fs.writeFileSync(job, JSON.stringify(LOOKS));
    const r = kit(["--params-once", job], { cwd: mount });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readdirSync(mount), []);
    // Each change at each moment, of those this disk can make: ntfs-3g
    // mounted without its permissions keeps no mode, so a chmod changes
    // nothing there, and it may make no named pipe.
    const can = new Set(["rename", "recreate", "link", "folder", "hardlink", "rewrite", "remove", "take", "fail", "signal"]);
    const fifo = path.join(mount, "fifo-probe");
    if (spawnSync("mkfifo", [fifo]).status === 0) {
      can.add("fifo");
      fs.rmSync(fifo);
    }
    const n = removals(mount, can);
    assert.ok(n >= REMOVAL.length - 7, `${n} cases`);
    assert.deepEqual(fs.readdirSync(mount).filter((name) => name.startsWith(".fuse_hidden")), []);
    // A long name with the short DOS name Windows gives one, which ntfs-3g
    // counts as a second name: refused in words true there, and left.
    const python = spawnSync("python3", ["-c", "import os; os.setxattr"]).status === 0;
    if (python) {
      const long = path.join(mount, "jobparameters.json");
      fs.writeFileSync(long, JSON.stringify(LOOKS));
      const named = spawnSync("python3", ["-c", "import os, sys; os.setxattr(sys.argv[1], 'system.ntfs_dos_name', b'JOBPAR~1.JSO', follow_symlinks=False)", long], { encoding: "utf8" });
      assert.equal(named.status, 0, named.stderr);
      const dos = kit(["--params-once", long], { cwd: mount });
      assert.equal(dos.status, 1, dos.stderr);
      assert.equal(dos.stderr, `launch-film: --params-once ${asNamed(long)} has another name too, a hard link or the short DOS name Windows gives a long name on NTFS, which would keep the parameters once this name went, so the run is refused, and ${asNamed(long)} was left as it was: write the parameters to a new file, or keep this one with --params\n`);
      assert.ok(fs.existsSync(long));
    } else t.diagnostic("no python3 with os.setxattr here: the short DOS name is not tried");
  } finally {
    const off = spawnSync("fusermount", ["-u", mount], { encoding: "utf8" });
    // Unmounted, or the test fails saying so, as a mount left would hold
    // the test's folder.
    assert.ok(!isMounted(), `the NTFS image is still mounted at ${mount}: ${off.stderr.trim()}`);
  }
});

// A regular file of another user that this user may read: one of the
// system's, or, for root, one root gives to user 1; null where none is.
function otherUsersFile() {
  if (typeof process.getuid !== "function") return null;
  if (process.getuid() === 0) {
    const file = path.join(dir, "root-gave.json");
    fs.writeFileSync(file, "{}");
    fs.chownSync(file, 1, 1);
    return file;
  }
  return ["/etc/passwd", "/etc/hosts", "/etc/hostname"].find((file) => {
    try {
      fs.accessSync(file, fs.constants.R_OK);
      const st = fs.lstatSync(file);
      return st.isFile() && st.uid !== process.getuid();
    } catch {
      return false;
    }
  }) || null;
}

test("the rules a file of parameters keeps hold for the descriptor opened on every run, as where a disk hands a new file a removed one's inode number: a named pipe and another user's file opened at the name in place of the file looked at, given its dev and ino by a preload, are refused for their kind and their owner, and the name is left as it was", { skip: process.platform === "win32" && "named pipes and owners as POSIX has them" }, (t) => {
  const same = path.join(__dirname, "fixtures", "same-ino.js");
  const run = (job, as) => spawnSync(process.execPath, ["--require", same, CLI, "--params-once", job], { cwd: dir, encoding: "utf8", timeout: 60000, killSignal: "SIGKILL", env: { ...process.env, SAME_INO_NAME: job, SAME_INO_AS: as } });
  // A named pipe made at the name.
  const piped = write("same-ino-fifo.json", LOOKS);
  const r = run(piped, "fifo");
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, `launch-film: --params-once ${asNamed(piped)} is a named pipe, not a file, and ${asNamed(piped)} was left as it was\n`);
  assert.ok(fs.lstatSync(piped).isFIFO());
  // Another user's file, opened in the place of the one looked at.
  const theirs = otherUsersFile();
  if (!theirs) {
    t.diagnostic("no file of another user that this user may read here: the owner is not tried");
    return;
  }
  const job = write("same-ino-owner.json", LOOKS);
  const before = fs.readFileSync(job);
  const o = run(job, theirs);
  assert.equal(o.status, 1, o.stderr);
  assert.equal(o.stderr, `launch-film: --params-once ${asNamed(job)} belongs to another user: launch-film reads parameters only from a file of the user it runs as, and ${asNamed(job)} was left as it was\n`);
  assert.ok(fs.readFileSync(job).equals(before));
});

// Why no user namespace can be made here in which root gives a file to
// another user, or null where one can: unshare --map-auto maps this user's
// subordinate ids, and root there needs CAP_CHOWN, which Ubuntu 24.04's
// AppArmor rule for unprivileged user namespaces takes away, as on
// GitHub's ubuntu-24.04 runners, where the chown failed with EPERM.
function noOtherUser() {
  if (process.platform !== "linux") return "user namespaces are Linux's";
  const probe = path.join(dir, "userns-probe");
  const r = spawnSync("unshare", ["--user", "--map-auto", "--map-root-user", process.execPath, "-e", "const fs = require('node:fs'); const f = process.argv[1]; fs.writeFileSync(f, ''); try { fs.chownSync(f, 1, 1); } finally { fs.rmSync(f); }", probe], { encoding: "utf8", timeout: 60000, killSignal: "SIGKILL" });
  fs.rmSync(probe, { force: true });
  if (r.error) return `unshare could not be run here (${r.error.code})`;
  if (r.status === 0) return null;
  const said = r.stderr.split("\n").map((line) => line.trim()).find((line) => /^(unshare|Error):/.test(line)) || `exit ${r.status}`;
  return `no user namespace here in which root may give a file to another user: ${said.replace(` '${probe}'`, "").slice(0, 160)}`;
}

test("the rules a file of parameters keeps, a regular file of this user's of 64 MiB at most, hold for the file opened, not only the name looked at: a file of another user, readable to all, put at the name between the look and the open, which ext4 gives the inode number of the one removed, is refused for its owner and left, in a user namespace where root inside may give a file to another user", { skip: noOtherUser() || false }, (t) => {
  const folder = path.join(dir, "other-user");
  fs.mkdirSync(folder);
  const job = path.join(folder, "job.json");
  fs.writeFileSync(job, JSON.stringify(LOOKS));
  // Before the run opens the name: the file removed and made again, until
  // the new one has the number of the one removed, given to user 1.
  const hook = path.join(folder, "hook.js");
  const marks = path.join(folder, "reused");
  fs.writeFileSync(hook, `"use strict";
const fs = require("node:fs");
const open = fs.openSync;
let done = false;
fs.openSync = function (name, ...rest) {
  if (!done && String(name) === ${JSON.stringify(job)}) {
    done = true;
    const ino = fs.lstatSync(name).ino;
    fs.unlinkSync(name);
    for (let i = 0; i < 200; i++) {
      fs.writeFileSync(name, '{"command": "types"}');
      if (fs.lstatSync(name).ino === ino) {
        fs.writeFileSync(${JSON.stringify(marks)}, "yes");
        break;
      }
      fs.renameSync(name, name + "." + i);
    }
    // Readable to all, whatever the umask there, so the kit opens it and
    // the rule of the owner on the descriptor opened is what refuses it.
    fs.chmodSync(name, 0o644);
    fs.chownSync(name, 1, 1);
  }
  return open.call(this, name, ...rest);
};
`);
  const r = spawnSync("unshare", ["--user", "--map-auto", "--map-root-user", process.execPath, "--require", hook, CLI, "--params-once", job], { cwd: folder, encoding: "utf8", timeout: 60000, killSignal: "SIGKILL" });
  if (!fs.existsSync(marks)) {
    t.skip("this disk gave the new file another inode number, as tmpfs can: the case is not reached");
    return;
  }
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, `launch-film: --params-once ${asNamed(job)} belongs to another user: launch-film reads parameters only from a file of the user it runs as, and ${asNamed(job)} was left as it was\n`);
  assert.ok(fs.existsSync(job));
});

test("a read that fails is said in words, never in Node's own, a text that is not UTF-8 is refused before any removal, and the stats a file is tied by are bigints, so two file ids that differ past 2 ** 53 are told apart", { skip: process.platform !== "linux" && "reads /proc" }, () => {
  // /proc's files, which the system will not read as files.
  for (const [file, said] of [["/proc/self/mem", "it gave an input or output error"], ["/proc/self/pagemap", "it cannot be read as a file"]]) {
    const r = kit(["--params", file]);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film: Cannot read ${file}: ${said}\n`);
  }
  // Latin-1, as a name typed on another system: no name read in its place.
  const latin = path.join(dir, "latin.json");
  fs.writeFileSync(latin, Buffer.from('{"command": "check", "film": "caf\xe9.mp4"}', "latin1"));
  const r = kit(["--params-once", latin]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, `launch-film: --params-once ${asNamed(latin)} is not UTF-8 text: ${HOW}, and ${asNamed(latin)} was left as it was\n`);
  assert.ok(fs.existsSync(latin));
  const stdin = kit(["--params", "-"], { input: Buffer.from('{"command": "check", "film": "caf\xe9.mp4"}', "latin1") });
  assert.equal(stdin.stderr, `launch-film: What --params - read on stdin is not UTF-8 text: ${HOW}\n`);
  // File ids past 2 ** 53, as NTFS gives, that differ only in their low
  // bits: one for the name looked at, the next for the file opened.
  const lie = path.join(dir, "ino-lie.js");
  const job = write("ino.json", LOOKS);
  fs.writeFileSync(lie, `"use strict";
const fs = require("node:fs");
const { lstatSync, fstatSync, openSync } = fs;
let fd = null;
const big = (st, ino) => { st.ino = typeof st.ino === "bigint" ? ino : Number(ino); return st; };
fs.openSync = function (name, ...rest) { const got = openSync.call(this, name, ...rest); if (String(name) === ${JSON.stringify(job)}) fd = got; return got; };
fs.lstatSync = function (name, ...rest) { const st = lstatSync.call(this, name, ...rest); return String(name) === ${JSON.stringify(job)} && st ? big(st, 2n ** 60n + 1n) : st; };
fs.fstatSync = function (of, ...rest) { const st = fstatSync.call(this, of, ...rest); return of === fd ? big(st, 2n ** 60n + 2n) : st; };
`);
  const told = spawnSync(process.execPath, ["--require", lie, CLI, "--params-once", job], { cwd: dir, encoding: "utf8" });
  assert.equal(told.status, 1, told.stderr);
  assert.equal(told.stderr, `launch-film: --params-once ${asNamed(job)} changed while it was opened, so it is not read, and ${asNamed(job)} was left as it was\n`);
});

test("a refusal or a run whose reader went away ends with launch-film's own exit code and no trace of Node's, stdout's reader or stderr's, as into | true: a refusal of the parameters, one after flags, the help, the version and the looks", async () => {
  const job = write("pipe-gone.json", { command: "looks", wat: 1 });
  const gone = (argv, closing) => new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...argv], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    if (closing === "stdout") {
      child.stdout.destroy();
      child.stderr.on("data", (d) => (stderr += d));
    } else {
      child.stderr.destroy();
      child.stdout.on("data", () => {});
    }
    child.on("close", (status) => resolve({ status, stderr }));
  });
  for (const [argv, status] of [[["--params", job], 1], [["looks", "--wat"], 1], [["--help"], 0], [["--version"], 0], [["looks"], 0], [["types"], 0]]) {
    for (const closing of ["stdout", "stderr"]) {
      const r = await gone(argv, closing);
      assert.equal(r.status, status, `${argv.join(" ")} with ${closing} gone: ${r.stderr}`);
      assert.doesNotMatch(r.stderr, /Unhandled 'error' event|EPIPE|node:internal/, `${argv.join(" ")} with ${closing} gone`);
    }
  }
});

test("a run that ends by its exit code with words still held for a reader that takes none of them ends anyway once the reader has taken nothing for 10 s, as writeAll gives up, with its own exit code", { skip: (process.platform !== "linux" && "a pipe's size is set by fcntl") || (spawnSync("python3", ["-c", "import fcntl"]).status !== 0 && "no python3 with fcntl here") }, () => {
  // The help, 6.6 KiB, into a pipe of one page, which the reader never
  // reads: the help fills it, and the rest is held. Once main is over, the run ends
  // 10 s after the reader last took anything (params.js endInTime), where
  // it waited for the reader without end.
  const HELD = "import fcntl, os, subprocess, sys, time\nr, w = os.pipe()\nfcntl.fcntl(w, 1031, 4096)\nstart = time.time()\np = subprocess.Popen(sys.argv[1:], stdin=subprocess.DEVNULL, stdout=w, stderr=subprocess.DEVNULL)\nos.close(w)\ntry:\n    code = p.wait(timeout=40)\nexcept subprocess.TimeoutExpired:\n    p.kill()\n    code = 'held'\nprint(code, round((time.time() - start) * 1000))\n";
  assert.ok(Buffer.byteLength(kit(["--help"]).stdout) > 4096);
  const r = spawnSync("python3", ["-c", HELD, process.execPath, CLI, "--help"], { cwd: dir, encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  const [code, spent] = r.stdout.trim().split(" ");
  assert.equal(code, "0", r.stdout);
  assert.ok(Number(spent) >= 9000 && Number(spent) < 30000, `${spent} ms`);
});

test("a write to stdout that fails ends the run with its own exit code and no trace of Node's: a terminal gone (EIO), as a pty closed on its other side gives, for a refusal, the help and the version, and a full disk (ENOSPC), as /dev/full gives, for the same", { skip: (process.platform !== "linux" && "/dev/full and a pty") || (spawnSync("python3", ["-c", "import os; os.openpty"]).status !== 0 && "no python3 to open a pty") }, () => {
  const job = write("write-fails.json", { command: "looks", wat: 1 });
  // A pty whose other side is closed before the kit starts: every write
  // to it fails with EIO.
  const GONE = "import os, subprocess, sys\nm, s = os.openpty()\nos.close(m)\np = subprocess.Popen(sys.argv[1:], stdin=subprocess.DEVNULL, stdout=s, stderr=subprocess.PIPE)\nos.close(s)\nerr = p.stderr.read()\nsys.stderr.buffer.write(err)\nsys.exit(p.wait() & 255)\n";
  const cases = [[["--params", job], 1, "launch-film: --wat is not an option of launch-film looks, which takes no options.\n"], [["--help"], 0, ""], [["--version"], 0, ""], [["looks"], 0, ""]];
  for (const [argv, status, said] of cases) {
    const r = spawnSync("python3", ["-c", GONE, process.execPath, CLI, ...argv], { cwd: dir, encoding: "utf8", timeout: 60000 });
    assert.equal(r.status, status, `${argv.join(" ")} on a terminal gone: ${r.stderr}`);
    assert.equal(r.stderr, said, `${argv.join(" ")} on a terminal gone`);
  }
  // /dev/full, where every write fails with ENOSPC.
  for (const [argv, status, said] of cases) {
    const full = fs.openSync("/dev/full", "w");
    try {
      const r = spawnSync(process.execPath, [CLI, ...argv], { cwd: dir, encoding: "utf8", stdio: ["ignore", full, "pipe"], timeout: 60000 });
      assert.equal(r.status, status, `${argv.join(" ")} into /dev/full: ${r.stderr}`);
      assert.equal(r.stderr, said, `${argv.join(" ")} into /dev/full`);
    } finally {
      fs.closeSync(full);
    }
  }
});

test("a close of the file of parameters that fails, as on a disk gone, never takes the place of the run's own words: a run with --params and with --params-once goes on, and a refusal keeps its words and what became of the file", () => {
  const hook = path.join(dir, "close-fails.js");
  fs.writeFileSync(hook, `"use strict";
const fs = require("node:fs");
const { openSync, closeSync } = fs;
const held = new Set();
fs.openSync = function (name, ...rest) {
  const fd = openSync.call(this, name, ...rest);
  if (/close-fails-[a-z-]+\\.json$/.test(String(name))) held.add(fd);
  return fd;
};
fs.closeSync = function (fd) {
  closeSync.call(this, fd);
  if (held.delete(fd)) throw Object.assign(new Error("EIO: i/o error, close"), { code: "EIO", errno: -5, syscall: "close" });
};
`);
  const run = (argv) => spawnSync(process.execPath, ["--require", hook, CLI, ...argv], { cwd: dir, encoding: "utf8" });
  for (const flag of ["--params", "--params-once"]) {
    const job = write(`close-fails-${flag.slice(2)}.json`, LOOKS);
    const r = run([flag, job]);
    assert.ok(looked(r), `${flag}: ${r.stderr}`);
    assert.equal(r.stderr, "", flag);
    assert.equal(fs.existsSync(job), flag === "--params", flag);
    const wat = write(`close-fails-wat-${flag.slice(2)}.json`, { command: "looks", wat: 1 });
    const refused = run([flag, wat]);
    assert.equal(refused.status, 1, refused.stderr);
    assert.equal(refused.stderr, `launch-film: --wat is not an option of launch-film looks, which takes no options${flag === "--params-once" ? `, and ${asNamed(wat)} was left as it was` : ""}.\n`);
    assert.ok(fs.existsSync(wat));
  }
});

test("a value cut() cut that ends a sentence keeps its dots, and the sentence its one period after the words of what became of a --params-once file: removed, and left as it was", async () => {
  const { removedWords, takeParams, paramsForm } = require(PARAMS);
  const form = { flag: "--params-once", value: "job.json" };
  assert.equal(removedWords("Not taken: 999....", form), "Not taken: 999..., and job.json was removed.");
  assert.equal(removedWords("Not taken: 999...", form), "Not taken: 999..., and job.json was removed");
  assert.equal(removedWords("Not taken.", form), "Not taken, and job.json was removed.");
  assert.equal(removedWords("Not taken", form), "Not taken, and job.json was removed");
  const job = write("cut-period.json", LOOKS);
  await assert.rejects(takeParams(paramsForm(["--params-once", job], new Set()), () => {
    throw new Error(`Not taken: ${"9".repeat(100)}....`);
  }), { message: `Not taken: ${"9".repeat(100)}..., and ${asNamed(job)} was left as it was.` });
  assert.ok(fs.existsSync(job));
});

test("params.js says at its top what a kit gives it, (a) to (h), and is reframekit's as it is but for KIT and HOW: launch-film gives src/errors.js with its own exit code, an empty set of options that take the next word, a take that is its readObject and build, its signal listeners once the parameters are taken, quiet listeners for both streams first thing in main, and ends main by its exit code", () => {
  const source = fs.readFileSync(PARAMS, "utf8");
  const head = source.slice(0, source.indexOf('const fs = require("node:fs");'));
  // The comment's lines as one text.
  const flat = head.replace(/\s*\n\/\/\s*/g, " ");
  for (const item of [
    "(a) ./errors, exporting ArgumentError(message)",
    "notFile(stat), what a file is that is no regular file or folder in words, for a stat of bigints (its methods, as isFIFO(), work on one; arithmetic on stat.mode throws)",
    "And ./links, the same file in every kit.",
    "(b) paramsForm(argv, valued)",
    "spellingAt(argv, valued), which tells a run of the parameters even where paramsForm() threw, so its refusal comes without the usage of the flags.",
    "(c) to takeParams(), a take() that is synchronous",
    "(d) once takeParams() resolves",
    "and the kit's own listeners for SIGINT, SIGTERM and SIGHUP, as takeParams() holds those signals across the removal and sends the first that came again once it is over",
    "(e) every message printed with its control characters escaped",
    "(f) first thing in main, before any write: listeners for 'error' on process.stdout and process.stderr that throw nothing, so a reader gone (EPIPE), a terminal gone (EIO) or a full disk (ENOSPC) ends the run with its own exit code and no trace of Node's;",
    "writeAll() cannot give up on a descriptor that stays blocking: a terminal (one stopped by Ctrl-S holds it), a file and a pipe on Windows.",
    "(g) none of the old API",
    "(h) main ends by process.exitCode and return, never by process.exit() after writing, which cuts what a pipe has not taken yet (64 KiB);",
  ]) assert.ok(flat.includes(item), item);
  assert.ok(flat.indexOf("(g) ") < flat.indexOf("(h) "), "(g) before (h)");
  // Nothing of launch-film's but its name and its example.
  const rest = source.replace(/^const KIT = .*$/m, "").replace(/^const HOW = .*$/m, "");
  assert.doesNotMatch(rest, /launch-film|launch film|film\.json|easybrandkit|brand\.json/i);
  // (a): src/errors.js, whose ArgumentError keeps launch-film's exit code 1,
  // and notFile reading a stat of bigints by its methods.
  const { ArgumentError, notFile } = require("../src/errors");
  assert.equal(new ArgumentError("x").exitCode, 1);
  assert.equal(notFile(fs.lstatSync(path.join(dir), { bigint: true })), null);
  assert.equal(notFile(fs.lstatSync("/dev/null", { bigint: true })), "a device");
  // The bin: (b), (c), (d), (f) and (h) as it holds them.
  const bin = fs.readFileSync(CLI, "utf8");
  const main = bin.slice(bin.indexOf("async function main() {"));
  assert.ok(main.indexOf('for (const stream of [process.stdout, process.stderr]) stream.on("error", () => {});') < main.indexOf("paramsForm(argv, NO_VALUES)"), "(f) the listeners come first");
  assert.ok(bin.includes("const NO_VALUES = new Set();"), "(b) no option of launch-film's takes a next word that starts with --");
  assert.ok(main.includes("options = await takeParams(ran.form, (object) => settled(build(readObject(object), startedIn)));"), "(c) the take is readObject, build and the settings' form");
  assert.ok(main.indexOf("listen();") > main.indexOf("await takeParams("), "(d) the signal listeners come once the parameters are taken");
  assert.ok(bin.includes("}, failed).finally(() => endInTime());"), "(h) endInTime once main is over");
  // (g): none of the old API in the bin or src, but params.js's own words
  // that it is gone.
  for (const file of [CLI, ...fs.readdirSync(path.join(root, "src")).filter((f) => f.endsWith(".js") && f !== "params.js").map((f) => path.join(root, "src", f))]) {
    assert.doesNotMatch(fs.readFileSync(file, "utf8"), /\b(?:readParams|fileFate|refusalWords)\b|\berr\.(?:form|once)\b/, file);
  }
  // One writeAll, params.js's.
  assert.doesNotMatch(fs.readFileSync(path.join(root, "src", "out.js"), "utf8"), /function writeAll/);
});

test("README and SKILL.md tell each refusal of the parameters as it is: what became of a --params-once file where one was there, and nothing where none was, and every refusal SKILL.md quotes is in params.js's own words", () => {
  const flat = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\s+/g, " ");
  const readme = flat("README.md");
  for (const words of [
    "which `--params-once` reads and, once launch-film takes the parameters, removes before any other work,",
    "A file it refuses, as a film or a film.json given there by mistake, or parameters with an address that is none, stays as it was, and the refusal says so; a refusal of what they name, as a film that is not there, comes once the file is removed, and says that.",
    "`--params-once <file>` from a file it removes once it takes the parameters, before any folder is looked at or any program starts, and leaves as it was when it refuses them, as the refusal then says wherever a file was there to leave,",
    "and so are, before the text is parsed, a text that is not UTF-8, a list at its top, an object nested more than 8 levels deep, one of more than 64 members and one of more than 65,536 values in all, which no parameters reach, and, once it is parsed, a text, a number, `true`, `false` or `null` at its top.",
    "and a `--params-once` file that has a second name (a hard link), that is replaced or written anew while it is read, or that cannot be removed refuses the run, and is left as it was, or, where its name was taken again meanwhile, or on a disk without hard links (FAT, exFAT), where it cannot be linked back, beside it under the private name the refusal gives.",
    "`--params-once` takes no file whose way goes through a link that leads out of the folder launch-film runs in, through one another user put there, or through one it cannot follow to its end, as it would remove a file wherever that link leads: the file stays as it was, and what helps is its real path, or `--params`, which keeps the file.",
    "A file named `.<name>.params-` and 32 hex digits beside a file of parameters, `<name>` its name or the start of a long one, holds the parameters of a run killed in the instant of their removal, and is safe to remove unless a refusal named it, as it then holds what was at that name, which can be another file of yours;",
    "\"has another name too\" means the file has a second name, a hard link elsewhere or, on NTFS, the short DOS name Windows gives a long name: write the parameters to a new file, or keep this one with `--params`.",
  ]) assert.ok(readme.includes(words), words);
  const skill = flat(path.join("skills", "launch-film", "SKILL.md"));
  for (const words of [
    "launch-film reads the file and removes it once it takes the parameters, before any other work, so write a new one for each run; a file it refuses stays as it was, and the refusal says so,",
    '"is not JSON", "is not UTF-8 text", "holds a list", "is nested more than 8 levels deep", "holds more than 64 members" or "holds more than 65,536 values" means its text, to write again;',
    '"is a link", "belongs to another user", "has another name too", "changed while it was read" or "could not be removed" means the file itself',
    '"is not read, as the flag removes the file it takes" means that the way to the file goes through a link that leads out of the folder you run launch-film in, that another user put there or that has no end:',
    'Where a refusal of a `--params-once` run says the file "was left as it was" or "was removed", at its end or within it, that is what became of it; one that says neither, as "no such file" or "was taken away while it was read", found no file there to leave, and one that says what was at its name "was left under the name" of a hidden file beside it gives where that is: tell the user.',
    "A file named `.<name>.params-` and 32 hex digits beside a parameters file (`<name>` its name, or the start of a long one) holds the parameters of a run killed in the instant of their removal: it is safe to remove, unless a refusal named it, as it then holds what was at that name, which can be a file of the user's: tell the user.",
    '"has another name too" means the parameters file has a second name, a hard link elsewhere or, on NTFS, its short DOS name: write the parameters to a new file.',
  ]) assert.ok(skill.includes(words), words);
  assert.doesNotMatch(skill, /ends saying whether the file|Each such line says whether/);
  // Each refusal it quotes of the file of parameters, in params.js's words,
  // its bounds as the messages write them.
  const { DEEPEST, MEMBERS, VALUES } = require(PARAMS);
  const source = fs.readFileSync(PARAMS, "utf8").replace(/\$\{DEEPEST\}/g, String(DEEPEST)).replace(/\$\{MEMBERS\}/g, String(MEMBERS)).replace(/\$\{VALUES\.toLocaleString\("en-US"\)\}/g, VALUES.toLocaleString("en-US")).replace(/\$\{away\}/g, "the name");
  const part = skill.slice(skill.indexOf("A line that names `--params-once` or `--params` is about the file of parameters"), skill.indexOf("tell the user.", skill.indexOf("A line that names `--params-once`")));
  const quotes = [...part.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(quotes.length >= 15, quotes.join(", "));
  for (const quote of quotes) assert.ok(source.includes(quote), quote);
});
