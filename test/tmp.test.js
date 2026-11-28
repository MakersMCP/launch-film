"use strict";
// What test/tmp.js does once a test file's tests have run, seen from outside:
// each test here runs a test file of its own, with a temp folder of its own.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { tmp, shortTmp } = require("./tmp");

const needsProc = process.platform !== "linux" && "/proc tells which processes the tests started";
const HELPER = 'const helper = spawn(process.execPath, ["-e", WAITS], { stdio: "ignore" }); helper.unref(); made.helper = helper.pid;';
const LOCKED = 'made.locked = path.join(tmp(), "locked"); fs.mkdirSync(made.locked); fs.writeFileSync(path.join(made.locked, "file"), ""); fs.chmodSync(made.locked, 0o500);';

// Runs a test file with one test, which makes a short folder and does what
// `leaves` says. Gives how the file ended, what it said, what it made and its
// temp folder.
function runFile(t, leaves) {
  const dir = tmp();
  const temp = path.join(dir, "temp");
  fs.mkdirSync(temp);
  fs.writeFileSync(path.join(dir, "file.test.js"), `"use strict";
const test = require("node:test");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { tmp, shortTmp, WAITS } = require(${JSON.stringify(path.join(__dirname, "tmp.js"))});
test("a test", () => {
  const made = { short: shortTmp() };
  ${leaves}
  fs.writeFileSync("made.json", JSON.stringify(made));
});
`);
  // Node runs no test file from inside another one while this is set.
  const env = { ...process.env, TMPDIR: temp };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ["--test", "file.test.js"], { cwd: dir, env, encoding: "utf8", timeout: 180000 });
  const made = JSON.parse(fs.readFileSync(path.join(dir, "made.json"), "utf8"));
  // The short folder is outside this file's own folders, and a read-only one
  // would keep them from going.
  t.after(() => {
    fs.rmSync(made.short, { recursive: true, force: true });
    if (made.locked && fs.existsSync(made.locked)) fs.chmodSync(made.locked, 0o700);
  });
  return { status: run.status, said: run.stdout, temp, made };
}

test("a test file that leaves nothing passes, and its folders go", { skip: process.platform === "win32" && "a short folder is made in /tmp" }, (t) => {
  const { status, said, temp, made } = runFile(t, "");
  assert.equal(status, 0, said);
  assert.deepEqual(fs.readdirSync(temp), []);
  assert.ok(!fs.existsSync(made.short), "the short folder is gone");
});

test("a test that leaves a helper fails its file, the helper is ended, and the file's folders go all the same", { skip: needsProc }, async (t) => {
  const { status, said, temp, made } = runFile(t, HELPER);
  assert.equal(status, 1, said);
  assert.match(said, new RegExp(`these tests left processes running:\\s+${made.helper} `));
  const running = () => {
    try {
      return fs.readFileSync(`/proc/${made.helper}/cmdline`, "latin1") !== "";
    } catch {
      return false;
    }
  };
  for (let i = 0; i < 50 && running(); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(!running(), "the helper is gone");
  assert.deepEqual(fs.readdirSync(temp), []);
  assert.ok(!fs.existsSync(made.short), "the short folder is gone");
});

test("a folder that cannot be removed fails its file, and neither the other folders nor the helper's name are lost", { skip: needsProc || (process.getuid() === 0 && "root removes anything") }, (t) => {
  const { status, said, made } = runFile(t, `${HELPER} ${LOCKED}`);
  assert.equal(status, 1, said);
  assert.match(said, new RegExp(`these tests left processes running:\\s+${made.helper} `));
  assert.match(said, /EACCES/);
  assert.ok(!fs.existsSync(made.short), "the short folder is gone");
});

// A stand-in that wrote its pid with fs.writeFileSync made the file empty
// first: a test that read it then got "", which is 0 as a number, and
// process.kill(0) signals the whole process group, the test runner's and
// what started it. The readers wait for a pid; the kills refuse anything
// but a whole number above 0; the stand-ins save the pid under another name
// first.
test("a pid file read while its pid is still being written gives that pid, never 0", async () => {
  const { pidIn } = require("./tmp");
  const file = path.join(tmp(), "child.pid");
  const writer = require("child_process").spawn(process.execPath, ["-e",
    'const fs = require("fs"); const fd = fs.openSync(process.argv[1], "w"); setTimeout(() => { fs.writeSync(fd, String(process.pid)); fs.closeSync(fd); }, 300);', file], { stdio: "ignore" });
  const ended = new Promise((resolve) => writer.on("exit", resolve));
  try {
    assert.equal(await pidIn(file), writer.pid);
  } finally {
    await ended;
  }
});

test("a test may signal only a pid that is a whole number above 0", async () => {
  const { alive, end, SAVES_PID, pidIn } = require("./tmp");
  for (const pid of [0, -1, -process.pid, NaN, 1.5, "123", undefined]) {
    assert.throws(() => alive(pid), /is not the pid of a process a test started/, String(pid));
    // Signal 0 tests only that the process is there: had the guard let 0
    // through, nothing would have been killed.
    assert.throws(() => end(pid, 0), /is not the pid of a process a test started/, String(pid));
  }
  assert.ok(alive(process.pid));
  // A stand-in saves its pid whole, and nothing else is left beside it.
  const dir = tmp();
  const file = path.join(dir, "child.pid");
  const r = spawnSync(process.execPath, ["-e", `${SAVES_PID} savePid(process.argv[1], process.pid); process.stdout.write(String(process.pid));`, file], { encoding: "utf8", timeout: 20_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(await pidIn(file), Number(r.stdout));
  assert.deepEqual(fs.readdirSync(dir), ["child.pid"]);
  assert.ok(!alive(Number(r.stdout)), "it has ended");
});

// A folder of tmp() is 34 bytes longer than TMPDIR, and launch-film starts
// no Chrome from a temp folder whose path takes more than 66 bytes: where
// TMPDIR took more than 32, a test that has it start Chrome from a folder of
// tmp() failed. It is skipped there, with launch-film's own reason, and runs
// where TMPDIR takes 32.
test("a test that has launch-film start Chrome from a folder of tmp() runs where TMPDIR leaves room for Chrome's socket, and is skipped with launch-film's reason where it does not", { skip: process.platform !== "linux" && "launch-film starts Chrome from any temp folder elsewhere" }, () => {
  const dir = tmp();
  const chrome = JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"));
  fs.writeFileSync(path.join(dir, "file.test.js"), `"use strict";
const test = require("node:test");
const { spawnSync } = require("child_process");
const { tmp, tooLongForChrome } = require(${JSON.stringify(path.join(__dirname, "tmp.js"))});
test("a test", { skip: tooLongForChrome }, () => {
  const r = spawnSync(process.execPath, ["-e", ${JSON.stringify(`require(${chrome}).standIns()`)}], { encoding: "utf8", env: { ...process.env, TMPDIR: tmp() } });
  if (r.status !== 0) throw new Error(r.stderr);
});
`);
  const base = shortTmp();
  const folder = (bytes) => {
    const made = path.join(base, "x".repeat(bytes - base.length - 1));
    fs.mkdirSync(made);
    return made;
  };
  const run = (temp) => {
    const env = { ...process.env, TMPDIR: temp };
    delete env.NODE_TEST_CONTEXT;
    return spawnSync(process.execPath, ["--test", "--test-reporter=tap", "file.test.js"], { cwd: dir, env, encoding: "utf8", timeout: 120_000 });
  };
  const fits = run(folder(32));
  assert.equal(fits.status, 0, fits.stdout);
  assert.match(fits.stdout, /^ok 1 - a test$/m);
  const over = folder(33);
  const skipped = run(over);
  assert.equal(skipped.status, 0, skipped.stdout);
  const line = skipped.stdout.split("\n").find((l) => l.startsWith("ok 1 - a test # SKIP ")) || skipped.stdout;
  assert.equal(line.replace(/\/launch-film-tests-\w{6},/, "/launch-film-tests-XXXXXX,"), `ok 1 - a test # SKIP launch-film cannot start Chrome from the tests' temp folders in ${over}/launch-film-tests-XXXXXX, ` +
    "as the socket Chrome makes in a folder there would have a path longer than the 107 bytes a socket's path may have: run the tests with a TMPDIR whose path takes at most 32 bytes " +
    "(this one takes 33, and a letter outside ASCII takes two or more)");
  // Why, in the words launch-film refuses a temp folder of 67 bytes with.
  const kit = spawnSync(process.execPath, ["-e", `try { require(${chrome}).standIns(); } catch (err) { console.log(err.message); }`], { encoding: "utf8", env: { ...process.env, TMPDIR: folder(67) } });
  const why = /^launch-film cannot start Chrome from the temp folder .+?, (as the socket .+?): set TMPDIR /.exec(kit.stdout);
  assert.ok(why && line.includes(`, ${why[1]}: run the tests with`), kit.stdout + kit.stderr);
});

test("a test file's typefaces are cached in a folder of its own, which goes with its folders", (t) => {
  const { status, said, temp, made } = runFile(t, `made.cache = require(${JSON.stringify(path.join(__dirname, "..", "src", "fonts.js"))}).cacheDir();`);
  assert.equal(status, 0, said);
  assert.ok(made.cache.startsWith(`${temp}${path.sep}`), made.cache);
  assert.ok(!fs.existsSync(made.cache), "the cache is still there");
});

// A process whose environment does not show the mark, as Chrome's, which
// writes its process title over it, is found by its parent, the test file.
test("a test that leaves a helper whose environment holds no mark fails its file all the same, and the helper is ended", { skip: needsProc }, async (t) => {
  const { status, said, made } = runFile(t, 'const helper = spawn(process.execPath, ["-e", WAITS], { stdio: "ignore", env: {} }); helper.unref(); made.helper = helper.pid;');
  assert.equal(status, 1, said);
  assert.match(said, new RegExp(`these tests left processes running:\\s+${made.helper} `));
  const running = () => {
    try {
      return fs.readFileSync(`/proc/${made.helper}/cmdline`, "latin1") !== "";
    } catch {
      return false;
    }
  };
  for (let i = 0; i < 50 && running(); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(!running(), "the helper is gone");
});

// With a TMPDIR that leaves no room for the socket Chrome makes in a folder
// of it, or one that holds a ":", launch-film starts no Chrome from it: a
// test that has it start Chrome from that folder is skipped with
// launch-film's reason, and runs where TMPDIR takes 66 bytes.
test("a test that has launch-film start Chrome from the tests' own TMPDIR runs where that TMPDIR takes 66 bytes, and is skipped with launch-film's reason where it takes 67 or holds a colon", { skip: process.platform !== "linux" && "launch-film starts Chrome from any temp folder elsewhere" }, () => {
  const dir = tmp();
  const chrome = JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"));
  fs.writeFileSync(path.join(dir, "file.test.js"), `"use strict";
const test = require("node:test");
const { noChromeHere } = require(${JSON.stringify(path.join(__dirname, "tmp.js"))});
test("a test", { skip: noChromeHere }, () => {
  require(${chrome}).standIns();
});
`);
  const base = shortTmp();
  const folder = (bytes, mark = "x") => {
    const made = path.join(base, mark.padEnd(bytes - base.length - 1, "x"));
    fs.mkdirSync(made);
    return made;
  };
  const run = (temp) => {
    const env = { ...process.env, TMPDIR: temp };
    delete env.NODE_TEST_CONTEXT;
    return spawnSync(process.execPath, ["--test", "--test-reporter=tap", "file.test.js"], { cwd: dir, env, encoding: "utf8", timeout: 120_000 });
  };
  const fits = run(folder(66));
  assert.equal(fits.status, 0, fits.stdout);
  assert.match(fits.stdout, /^ok 1 - a test$/m);
  const over = folder(67);
  const skipped = run(over);
  assert.equal(skipped.status, 0, skipped.stdout);
  assert.match(skipped.stdout, new RegExp(`^ok 1 - a test # SKIP launch-film cannot start Chrome from the temp folder ${over.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, as the socket Chrome makes in a folder there would have a path longer than the 107 bytes a socket's path may have: run the tests with a TMPDIR whose path takes at most 66 bytes \\(this one takes 67, and a letter outside ASCII takes two or more\\)$`, "m"));
  const colon = folder(20, "c:");
  const parted = run(colon);
  assert.equal(parted.status, 0, parted.stdout);
  assert.match(parted.stdout, /^ok 1 - a test # SKIP launch-film cannot put its stand-ins for xdg-open, .*: run the tests with a TMPDIR whose path has no ":"$/m);
});
