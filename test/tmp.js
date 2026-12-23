"use strict";
// The tests' own folders and processes. Each test file makes its folders
// inside one folder of its own in the system's temp folder, which goes once
// its tests have run, so a run of the tests leaves the temp folder as it
// found it. Each process a test starts is ended when the file's tests have
// run, whatever became of the test, so a run of the tests leaves no process
// running.
//
// Many tests give the program they run a folder of tmp() as its temp
// folder, and the Chrome it starts makes its socket in a folder there while
// a socket's 107 bytes hold its path (out.js, socketFits), as they do where
// TMPDIR's path takes at most 28 bytes, and else in its profile (chrome.js,
// tempOf). A test that needs it in the temp folder gives a short one,
// shortTmp().
const { after } = require("node:test");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "launch-film-tests-"));

// What keeps a helper process up until something ends it. A test can die
// before it ends its helpers, by a kill or a timeout, so a helper ends by
// itself in time; a bare setInterval ran on for good.
const WAITS = "setTimeout(() => process.exit(0), 60000);";

// Every process the tests start has this in its environment, however it was
// started, whatever has become of its parent. Read from /proc, so on Linux
// only.
process.env.LAUNCH_FILM_TESTS = root;

// No test reaches the desktop of the machine it runs on. A page a test reads
// can hand an address such as mailto: to the desktop's portal over the
// session bus, which opens the mail program (chrome.js), so every process
// the tests start has a bus that leads nowhere, no display, and a runtime
// folder of its own, where a program given no bus would look for one. The
// bus's path is written as an address holds it (chrome.js, busPath).
const runtime = path.join(root, "run");
fs.mkdirSync(runtime, { mode: 0o700 });
const busPath = (file) => [...Buffer.from(file)].map((b) => (/[-0-9A-Za-z_/.\\*]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : `%${b.toString(16).padStart(2, "0")}`)).join("");
process.env.XDG_RUNTIME_DIR = runtime;
process.env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${busPath(path.join(runtime, "no-bus"))}`;
delete process.env.DISPLAY;
delete process.env.WAYLAND_DISPLAY;

// Every process the tests start keeps the typefaces it fetches in a cache of
// the file's own, which goes with its folders, so a run of the tests writes
// nothing into the user's own cache and finds nothing an earlier run left.
process.env.LAUNCH_FILM_CACHE = path.join(root, "cache");

// The processes the tests started that still run: each with the mark in
// its environment, however it was started, and each whose parents lead to
// this file's own process, as a Chrome a test started, which writes its
// process title over its environment, and its helpers do. One that has
// ended and waits to be reaped is not one.
function stillRunning() {
  let names = [];
  try {
    names = fs.readdirSync("/proc");
  } catch {
    return [];
  }
  const parents = new Map();
  const marked = new Set();
  for (const name of names) {
    if (!/^\d+$/.test(name) || Number(name) === process.pid) continue;
    let stat;
    try {
      stat = fs.readFileSync(`/proc/${name}/stat`, "latin1");
    } catch {
      continue;
    }
    // pid (comm) state ppid ...: the name in brackets can hold anything.
    const [state, ppid] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    if (state === "Z" || state === "X") continue;
    parents.set(Number(name), Number(ppid));
    try {
      if (fs.readFileSync(`/proc/${name}/environ`, "latin1").split("\0").includes(`LAUNCH_FILM_TESTS=${root}`)) marked.add(Number(name));
    } catch {
      // Not this user's to read: not the tests'.
    }
  }
  const ours = (pid) => {
    for (let at = parents.get(pid), n = 0; at && n < 1000; at = parents.get(at), n++) if (at === process.pid) return true;
    return false;
  };
  return [...parents.keys()].filter((pid) => marked.has(pid) || ours(pid));
}

// A path or a word as sh reads it in a stand-in: in single quotes, so that a
// $, a backtick or a space in the temp folder's path is taken as it is.
const sh = (text) => `'${String(text).replace(/'/g, "'\\''")}'`;

// A file for NODE_OPTIONS to load first, as Node reads that variable: in
// double quotes, with a " or a \ in it escaped, so that a space in the temp
// folder's path does not part it.
const preload = (file) => `--require "${String(file).replace(/["\\]/g, "\\$&")}"`;

// A new folder for a test.
const tmp = (prefix = "t-") => fs.mkdtempSync(path.join(root, prefix));

// Why launch-film starts no Chrome from the temp folder the tests run in,
// nor from a folder of tmp(), in its own words, or false where it does: on
// Linux it starts none from a temp folder whose path holds a ":", which PATH
// would read as the end of its stand-ins' folder (chrome.js). A test that
// has launch-film start Chrome, in its own process or in a command it runs,
// is skipped for it.
const here = os.tmpdir();
const noChromeHere = process.platform === "linux" && here.includes(path.delimiter) &&
  `launch-film cannot put its stand-ins for xdg-open, which keep a page from starting a program of the machine's, first on Chrome's PATH from the temp folder ${here}, ` +
  `as PATH reads the "${path.delimiter}" in its path as the end of a folder: run the tests with a TMPDIR whose path has no "${path.delimiter}"`;

// A pid a test may signal: a whole number above 0. Given 0 or a negative
// number, process.kill signals a whole process group, the one the tests run
// in, with what started them; a pid file read before its pid was written in
// it gave 0, and a test killed its own group.
function pidOf(pid) {
  if (!(Number.isInteger(pid) && pid > 0)) throw new Error(`${JSON.stringify(pid)} is not the pid of a process a test started`);
  return pid;
}

// Whether a process is there and has not ended. One that has ended stays a
// zombie where nothing reaps it, as in a container whose first process is
// not an init. One reaped while it is looked at shows as a zombie, then as
// dead (X), then not at all, so after the signal finds it, its /proc file
// can be gone: each of these is a process that has ended. Where there is no
// /proc, the signal alone tells.
function alive(pid) {
  pidOf(pid);
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    return !/^\d+ \(.*\) [ZX]/.test(fs.readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch (err) {
    return !(["ENOENT", "ESRCH"].includes(err.code) && fs.existsSync("/proc/self/stat"));
  }
}

// Kills a process a test started, if it is still there.
function end(pid, signal = "SIGKILL") {
  pidOf(pid);
  try {
    process.kill(pid, signal);
  } catch {
    // Gone, as it should be.
  }
}

// What a stand-in runs to give a test a pid in a file: savePid(file, pid)
// writes it under another name and renames that into place, so a test that
// finds the file finds the pid whole.
const SAVES_PID = 'const savePid = (file, pid) => { const fs = require("fs"); fs.writeFileSync(file + ".part", String(pid)); fs.renameSync(file + ".part", file); };';

// The pid a stand-in saved in `file`, once one is there; none within 20 s
// fails the test.
async function pidIn(file) {
  for (const started = Date.now(); Date.now() - started < 20_000;) {
    let text = "";
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      // Not there yet.
    }
    if (/^[1-9]\d*$/.test(text)) return pidOf(Number(text));
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`no pid came in ${file} within 20 s`);
}

// A program left running by a stand-in that ended, which says `text` on
// stderr only while the run that started the stand-in is busy: `leaves`, the
// lines of a shell script for it, and `busy`, what that run does beside,
// which keeps it busy from just after the stand-in's end until the second it
// waits for such words is over. Busy in an immediate, as the timers that fell
// due come before the pipes then. The program's pid goes in the file `left`.
function lateWords(dir, text) {
  const at = (name) => path.join(dir, name);
  const [left, gone, begun, told] = ["left.pid", "gone", "begun", "told"].map(at);
  return {
    left,
    leaves: `{ while [ ! -e ${sh(begun)} ]; do sleep 0.05; done; echo ${sh(text)} >&2; : > ${sh(told)}; exec sleep 600; } &\nprintf %s $! > ${sh(`${left}.part`)}\nmv ${sh(`${left}.part`)} ${sh(left)}\n: > ${sh(gone)}`,
    busy: `(() => {
  const { existsSync, writeFileSync } = require("fs");
  const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  const look = setInterval(() => {
    if (!existsSync(${JSON.stringify(gone)})) return;
    clearInterval(look);
    setTimeout(() => setImmediate(() => {
      writeFileSync(${JSON.stringify(begun)}, "");
      for (const since = Date.now(); !existsSync(${JSON.stringify(told)}) && Date.now() - since < 30000; ) nap(20);
      nap(1200);
    }), 300);
  }, 20);
})();`,
  };
}

// A new folder below `dir` whose whole path takes `bytes` bytes, each name
// in it 250 bytes at most.
function longFolder(dir, bytes) {
  let at = dir;
  while (Buffer.byteLength(at) < bytes) {
    const left = bytes - Buffer.byteLength(at) - 1;
    at = path.join(at, "x".repeat(left > 250 ? 200 : left));
  }
  if (Buffer.byteLength(at) !== bytes) throw new Error(`${dir} leaves no room for a path of ${bytes} bytes`);
  fs.mkdirSync(at, { recursive: true });
  return at;
}

// A link in `dir`, `name`, to `to` by way of folders whose whole path is
// longer than Linux takes, 4096 bytes, though each link's own text is not:
// the system opens what it leads to and cannot say where that is, as it makes
// the whole path for it. Returns what takes the folders apart again, which no
// removal by a whole path can.
function farLink(dir, name, to) {
  const way = path.join(...Array(10).fill("d".repeat(210)));
  const first = path.join(dir, "far", way);
  const on = path.join(dir, "far-on");
  fs.mkdirSync(first, { recursive: true });
  fs.mkdirSync(path.join(on, way), { recursive: true });
  fs.symlinkSync(to, path.join(on, way, "out"));
  fs.renameSync(on, path.join(first, "on"));
  fs.symlinkSync(path.join("on", way, "out"), path.join(first, "out"));
  fs.symlinkSync(path.join("far", way, "out"), path.join(dir, name));
  return () => fs.renameSync(path.join(first, "on"), on);
}

// A new folder whose path is short enough to hold a temp folder of a run's
// with Chrome's socket under it (out.js, tempEnv), for a test to give as
// TMPDIR. It goes when the tests have run too.
const shorts = [];
function shortTmp() {
  const dir = fs.mkdtempSync("/tmp/lf-");
  shorts.push(dir);
  return dir;
}

// One hook, as Node runs no further after hook once one has failed. The
// processes come first, as a helper left running could write in the folders.
// A helper killed as its test ended takes a moment to be gone: it has 5 s by
// the clock. A wait of 250 looks at /proc took more than a minute on a machine
// with many busy processes, the time a helper ends by itself in (WAITS), and
// the file that left it passed. What is still running then is killed, and
// fails the file: a test left it behind. That is said last, so that the
// folders go all the same, each whatever becomes of the others.
after(async () => {
  for (const began = Date.now(); stillRunning().length && Date.now() - began < 5000; ) await new Promise((resolve) => setTimeout(resolve, 20));
  const left = stillRunning().map((pid) => {
    let cmd = "";
    try {
      cmd = fs.readFileSync(`/proc/${pid}/cmdline`, "latin1").replace(/\0/g, " ").slice(0, 200);
      process.kill(pid, "SIGKILL");
    } catch {
      // Gone by now.
    }
    return `${pid} ${cmd}`;
  });
  const failed = left.length ? [`these tests left processes running:\n${left.join("\n")}`] : [];
  for (const dir of [root, ...shorts]) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch (error) {
      failed.push(error.message);
    }
  }
  if (failed.length) throw new Error(failed.join("\n"));
});

// A picture in `dir` larger than Chrome takes in one file (chrome.js): a
// black 24 bit BMP, 6400 x 4200 and 80 MB long unless given another size,
// of which only the header is written, so it takes next to no room on the
// disk.
function bigPicture(dir, name = "big.bmp", [W, H] = [6400, 4200]) {
  const size = 54 + W * 3 * H;
  const head = Buffer.alloc(54);
  head.write("BM", 0);
  head.writeUInt32LE(size, 2);
  head.writeUInt32LE(54, 10);
  head.writeUInt32LE(40, 14);
  head.writeInt32LE(W, 18);
  head.writeInt32LE(H, 22);
  head.writeUInt16LE(1, 26);
  head.writeUInt16LE(24, 28);
  head.writeUInt32LE(W * 3 * H, 34);
  const file = path.join(dir, name);
  fs.writeFileSync(file, head);
  fs.truncateSync(file, size);
  return file;
}

// A PNG in `dir` of W x H pixels of noise, with an alpha channel when
// `alpha`, stored without compression: as large as its pixels, and a copy of
// it that ffmpeg writes is hardly smaller.
function noisePicture(dir, name, W, H, { alpha = false } = {}) {
  const zlib = require("zlib");
  const crypto = require("crypto");
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes) => {
    let c = 0xffffffff;
    for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(body));
    return Buffer.concat([head, body, tail]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(W, 0);
  header.writeUInt32BE(H, 4);
  header[8] = 8;
  header[9] = alpha ? 6 : 2;
  const row = 1 + W * (alpha ? 4 : 3);
  const raw = crypto.randomBytes(row * H);
  for (let y = 0; y < H; y++) raw[y * row] = 0;
  const file = path.join(dir, name);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(raw, { level: 0 })), chunk("IEND", Buffer.alloc(0))]));
  return file;
}

// The start of a test's own easybrandkit, as launch-film runs one: asked
// its version it answers as the oldest launch-film runs does, and it reads
// the object launch-film hands it as one line on stdin, so `params` and
// `out` hold them in the rest of its script, as process.argv held the
// address and the folder before.
const EASYBRANDKIT_START = `if (process.argv.includes("--version")) { process.stdout.write("${require("../src/pins").EASYBRANDKIT.least}\\n"); process.exit(0); } const params = JSON.parse(require("fs").readFileSync(0, "utf8")); const out = params.out;\n`;

module.exports = { tmp, root, longFolder, farLink, shortTmp, stillRunning, WAITS, pidOf, alive, end, SAVES_PID, pidIn, lateWords, bigPicture, noisePicture, busPath, sh, preload, noChromeHere, EASYBRANDKIT_START };
