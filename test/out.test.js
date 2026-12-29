"use strict";
// The out folder (src/out.js), with plain files: a run that ends well puts
// its files in place, one that fails or is stopped leaves the folder as it
// was.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const out = require("../src/out");
const { available } = require("../src/ffmpeg");

const { tmp, longFolder, farLink, shortTmp, stillRunning, WAITS, alive, end, SAVES_PID, pidIn, sh, preload, noChromeHere } = require("./tmp");
const noSignals = process.platform === "win32" && "POSIX signals";
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Files and folders as { "a/b.txt": content, "a/": "folder" }, hidden ones too.
function write(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}
function snap(dir) {
  const seen = {};
  const walk = (at, rel) => {
    for (const name of fs.readdirSync(at).sort()) {
      const file = path.join(at, name);
      const key = rel ? `${rel}/${name}` : name;
      const s = fs.lstatSync(file);
      if (s.isSymbolicLink()) seen[key] = `link to ${fs.readlinkSync(file)}`;
      else if (s.isDirectory()) {
        seen[`${key}/`] = "folder";
        walk(file, key);
      } else seen[key] = fs.readFileSync(file, "utf8");
    }
  };
  if (fs.existsSync(dir)) walk(dir, "");
  return seen;
}
const EARLIER = { "film.mp4": "old film", "notes.txt": "mine", "frames/clip-1-a.jpg": "old 1", "frames/clip-7-a.jpg": "old 7", "brand/brand.json": "old kit", "brand/logo-01.png": "old logo" };

// A path a step takes by a descriptor of the run's, by its name.
const named = (at) => String(at).replace(/^\/proc\/self\/fd\/\d+/, (fd) => fs.readlinkSync(fd));

// Writes a new film, a frame and a brand kit, with a work file and a file
// it does not name as an output.
function make(run, save = fs.writeFileSync) {
  save(run.out("film.mp4"), "new film");
  fs.mkdirSync(run.out("frames"));
  save(path.join(run.part, "frames", "clip-1-a.jpg"), "new 1");
  fs.mkdirSync(run.folder("brand"));
  save(path.join(run.part, "brand", "brand.json"), "new kit");
  save(path.join(run.part, ".scan-video.txt"), "work");
  save(path.join(run.part, "stray.txt"), "not an output");
}

test("a run that ends well replaces its files and keeps the others", async () => {
  const dir = tmp();
  write(dir, EARLIER);
  assert.equal(await out.within(dir, async (run) => (make(run), 7)), 7);
  assert.deepEqual(snap(dir), {
    "brand/": "folder", "brand/brand.json": "new kit",
    "film.mp4": "new film",
    "frames/": "folder", "frames/clip-1-a.jpg": "new 1", "frames/clip-7-a.jpg": "old 7",
    "notes.txt": "mine",
  });
});

// A look at a whole path ends at its first folder that is not there, so a
// name past it that the disk takes in none was found only as the run made
// it. Each name is looked for in the nearest folder that is there, a
// link's the one it leads to, and nothing is made.
test("the name in a path that its disk takes in none is found past folders that are not there, through a link, and of a file that is there, and none is found where the disk takes each", { skip: process.platform !== "linux" && "the bound of a name is the disk's" }, (t) => {
  const dir = tmp();
  const long = "é".repeat(128);
  try {
    fs.lstatSync(path.join(dir, long));
    return t.skip("the disk of the temp folder takes a name of 256 bytes");
  } catch (err) {
    if (err.code !== "ENAMETOOLONG") return t.skip("the disk of the temp folder takes a name of 256 bytes");
  }
  write(dir, { "there/film.mp4": "film" });
  fs.symlinkSync(path.join(dir, "there"), path.join(dir, "link"));
  // What a run makes there, and a file it reads.
  const [made, read] = [(at) => out.pastDisk(path.join(dir, at), 0, true), (at) => out.pastDisk(path.join(dir, at))];
  for (const at of [long, `there/${long}`, `link/${long}`]) for (const asked of [made, read]) assert.deepEqual(asked(at), { name: long }, at);
  assert.deepEqual(made(`there/no/such/${long}/film.mp4`), { name: long });
  for (const at of ["there/film.mp4", "there", "no/such/folder/film.mp4", `no/${"é".repeat(127)}x/film.mp4`, "link/film.mp4"]) for (const asked of [made, read]) assert.equal(asked(at), null, at);
  // A whole path of 4096 bytes, with the room a run takes in it, is longer
  // than Linux takes, whatever its names: one of 4095 is not, and a name too
  // long for its disk is told as that where the path is not too long.
  const size = (at) => Buffer.byteLength(path.join(dir, at));
  const room = 4095 - size("there/new");
  assert.equal(out.pastDisk(path.join(dir, "there/new"), room), null);
  assert.deepEqual(out.pastDisk(path.join(dir, "there/new"), room + 1), { size: size("there/new") });
  assert.deepEqual(out.pastDisk(path.join(dir, `there/${long}`), 4095 - size(`there/${long}`)), { name: long });
  assert.deepEqual(out.pastDisk(path.join(dir, `there/${long}`), 4096 - size(`there/${long}`)), { size: size(`there/${long}`) });
  assert.deepEqual(snap(dir), { "link": `link to ${path.join(dir, "there")}`, "there/": "folder", "there/film.mp4": "film" });
});

// A run's last line said its folder was as it was, or was not made, before
// its part folder was removed and whatever came of that: a check into a
// folder of 4050 bytes left its part folder there and said so all the same.
// What cannot be removed is named now, with why, in the folder it is in.
test("a run that fails and cannot remove its part folder says where it is and why, not that its folder is as it was or was not made, and one that can says that", { skip: process.platform === "win32" ? "a folder's mode is POSIX's" : process.getuid() === 0 && "root removes any file" }, () => {
  const dir = tmp();
  const there = path.join(dir, "there");
  fs.mkdirSync(there);
  for (const [target, holder, said] of [[there, there, "is as it was"], [path.join(dir, "new"), dir, "was not made"]]) {
    const run = out.begin(target);
    const shut = path.join(run.part, "shut");
    write(shut, { "a.txt": "work" });
    fs.chmodSync(shut, 0o500);
    try {
      run.discard();
      assert.deepEqual(out.aftermath(), [`${holder} holds ${path.basename(run.part)}, the folder the run made its files in, which could not be removed (permission denied (EACCES)): remove it`]);
      assert.ok(fs.existsSync(path.join(shut, "a.txt")));
    } finally {
      fs.chmodSync(shut, 0o700);
      fs.rmSync(run.part, { recursive: true });
    }
    const next = out.begin(target);
    write(next.part, { "a.txt": "work" });
    next.discard();
    assert.deepEqual(out.aftermath(), [`${target} ${said}`]);
    assert.deepEqual(fs.readdirSync(dir), ["there"]);
    assert.deepEqual(fs.readdirSync(there), []);
  }
});

// Node 24's fs.rmSync words a failure in its own way: read as Node 22's, it
// was told as "permission denied: (EACCES)", or, where Node gives no code,
// in Node's own words, the path and all.
test("a system error's reason is the same in the words of Node 22 and of Node 24, with no call, path or colon left in it", () => {
  for (const [message, said] of [
    ["EACCES: permission denied, unlink '/a: b, c/it's'", "permission denied (EACCES)"],
    ["EACCES, Permission denied: '/a: b, c/it's'", "permission denied (EACCES)"],
    ["EACCES: permission denied, rename '/a' -> '/b'", "permission denied (EACCES)"],
    ["ENOTEMPTY: directory not empty, rmdir '/a'", "directory not empty (ENOTEMPTY)"],
    ["ENOTEMPTY, Directory not empty: '/a'", "directory not empty (ENOTEMPTY)"],
    [", Unknown error: Read-only file system '/a'", "read-only file system"],
    ["ENOSPC: no space left on device, write", "no space left on device (ENOSPC)"],
    ["the render failed", "the render failed"],
  ]) assert.equal(out.reason(new Error(message)), said, message);
});

// Node 24's fs.rmSync gives up without an error, and leaves the folder, once
// something in it is gone before it comes to it, as when a Chrome that is
// ending removes its own files: a failed run said its folder was as it was
// with its part folder still in it, and a temp folder stayed. The other
// process here has the names of the 400 files, and removes them from the
// moment the run removes their folder.
const EMPTIES = `const fs = require("fs"); const path = require("path");
const [folder, go] = process.argv.slice(1);
const names = fs.readdirSync(folder);
process.stdout.write("ready");
while (!fs.existsSync(go));
for (const name of names) try { fs.unlinkSync(path.join(folder, name)); } catch {}`;
test("a part folder and a temp folder are gone where another process empties them as they are removed, and a failed run says its folder is as it was", { timeout: 60_000 }, async () => {
  const dir = tmp();
  const target = path.join(dir, "film");
  fs.mkdirSync(target);
  let nth = 0;
  const emptied = async (folder, removal) => {
    for (let i = 0; i < 400; i++) fs.writeFileSync(path.join(folder, `f${i}`), "");
    const go = path.join(dir, `go-${nth++}`);
    const other = spawn(process.execPath, ["-e", EMPTIES, folder, go], { stdio: ["ignore", "pipe", "inherit"] });
    const over = new Promise((resolve) => other.once("exit", resolve));
    await new Promise((resolve) => other.stdout.once("data", resolve));
    fs.writeFileSync(go, "");
    removal();
    await over;
  };
  for (let i = 0; i < 3; i++) {
    const run = out.begin(target);
    await emptied(run.part, () => run.discard());
    assert.deepEqual([fs.readdirSync(target), out.aftermath()], [[], [`${target} is as it was`]]);
    const temp = out.tempDir("launch-film-test-");
    await emptied(temp, () => out.release(temp));
    assert.ok(!fs.existsSync(temp), "the temp folder is still there");
  }
});

test("a part folder that a removal leaves without an error is told as one that is there, with why, and an empty one goes", () => {
  const target = path.join(tmp(), "film");
  fs.mkdirSync(target);
  const real = fs.rmSync;
  fs.rmSync = () => {};
  try {
    const run = out.begin(target);
    fs.writeFileSync(path.join(run.part, "a.txt"), "work");
    run.discard();
    assert.deepEqual(out.aftermath(), [`${target} holds ${path.basename(run.part)}, the folder the run made its files in, which could not be removed (directory not empty (ENOTEMPTY)): remove it`]);
    assert.deepEqual(fs.readdirSync(target), [path.basename(run.part)]);
    for (const name of fs.readdirSync(run.part)) fs.unlinkSync(path.join(run.part, name));
    assert.equal(out.remove(run.part), true);
    assert.deepEqual(fs.readdirSync(target), []);
  } finally {
    fs.rmSync = real;
  }
});

// A removal elsewhere would take Node 24's word for a folder that is gone.
test("launch-film removes a folder in out.js alone, which looks whether it is gone", () => {
  const root = path.join(__dirname, "..");
  const files = ["bin/launch-film.js", ...fs.readdirSync(path.join(root, "src")).filter((name) => name.endsWith(".js")).map((name) => `src/${name}`)];
  const removals = files.flatMap((file) => fs.readFileSync(path.join(root, file), "utf8").split("\n").filter((line) => /\brm(?:Sync)?\(.*\brecursive\b/.test(line)).map(() => file));
  assert.deepEqual(removals, ["src/out.js"]);
});

test("a run that makes its folder puts it there whole, or makes nothing", async () => {
  const base = tmp();
  const dir = path.join(base, "films", "acme");
  await out.within(dir, async (run) => make(run));
  assert.deepEqual(Object.keys(snap(base)), ["films/", "films/acme/", "films/acme/brand/", "films/acme/brand/brand.json", "films/acme/film.mp4", "films/acme/frames/", "films/acme/frames/clip-1-a.jpg"]);
  const other = path.join(base, "new", "deep", "film");
  await assert.rejects(out.within(other, async (run) => {
    make(run);
    throw new Error("the render failed");
  }), /the render failed/);
  assert.ok(!fs.existsSync(path.join(base, "new")), "the folders made for it are gone");
});

test("a run that fails leaves the folder exactly as it was", async () => {
  const dir = tmp();
  write(dir, EARLIER);
  const before = snap(dir);
  await assert.rejects(out.within(dir, async (run) => {
    make(run);
    throw new Error("ffmpeg failed");
  }), /ffmpeg failed/);
  assert.deepEqual(snap(dir), before);
});

test("a folder of the run's that meets a file of that name is refused, and the file is left alone", async () => {
  // A folder replaced whole, as brand/, and one that takes its files one by
  // one, as frames/. A rename would put the user's file aside for good.
  for (const whole of [true, false]) {
    const dir = tmp();
    write(dir, { brand: "a file of the user's", "film.mp4": "old film" });
    const before = snap(dir);
    const err = await out.within(dir, async (run) => {
      fs.writeFileSync(run.out("film.mp4"), "new film");
      fs.mkdirSync(whole ? run.folder("brand") : run.out("brand"));
      fs.writeFileSync(path.join(run.part, "brand", "brand.json"), "new kit");
    }).catch((e) => e);
    assert.equal(err.message, `could not put the new files in ${dir}: ${path.join(dir, "brand")}: a file is where this run puts a folder. ${dir} is as it was.`);
    assert.deepEqual(snap(dir), before);
  }
});

test("a run whose folder another run makes during the rename puts its files in one by one", async () => {
  const base = tmp();
  const dir = path.join(base, "film");
  const real = fs.renameSync;
  // The other run's folder is there just as the part folder is to become it.
  fs.renameSync = (from, to) => {
    if (named(to) === dir && !fs.existsSync(dir)) write(dir, { "film.mp4": "the other run's film", "notes.txt": "the other run's notes" });
    return real(from, to);
  };
  try {
    await out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film"));
  } finally {
    fs.renameSync = real;
  }
  assert.deepEqual(snap(base), { "film/": "folder", "film/film.mp4": "new film", "film/notes.txt": "the other run's notes" });
});

test("an earlier folder replaced whole goes, with a folder in it the user made read-only", { skip: (process.platform === "win32" || process.getuid() === 0) && "a folder its user may not write in" }, async () => {
  const dir = tmp();
  write(dir, { "brand/brand.json": "old kit", "brand/notes/a.txt": "mine", "brand/notes/deep/b.txt": "mine too", "film.mp4": "old film" });
  fs.chmodSync(path.join(dir, "brand", "notes", "deep"), 0o000);
  fs.chmodSync(path.join(dir, "brand", "notes"), 0o555);
  try {
    await out.within(dir, async (run) => make(run));
    assert.deepEqual(snap(dir), { "brand/": "folder", "brand/brand.json": "new kit", "film.mp4": "new film", "frames/": "folder", "frames/clip-1-a.jpg": "new 1" });
    assert.deepEqual(out.noticed(), []);
  } finally {
    // So a test that fails does not stop its folder from going.
    spawnSync("chmod", ["-R", "u+rwx", dir]);
  }
});

// Runs fn with every removal in a folder named as a part folder refused.
async function withPartStuck(fn) {
  const real = fs.rmSync;
  fs.rmSync = (at, ...rest) => {
    if (named(at).split(path.sep).some((name) => name.startsWith(".launch-film-part-"))) throw Object.assign(new Error(`EPERM: operation not permitted, rmdir '${at}'`), { code: "EPERM" });
    return real(at, ...rest);
  };
  try {
    return await fn();
  } finally {
    fs.rmSync = real;
  }
}

// The note of earlier files kept is read with cat: a file's name and the
// folder it names, as the user's earlier files and folders have them, are
// written with every control and bidi character escaped, where U+202E and
// U+0085 stood in it as they were (the train's rule of 2026-12-16).
test("the note of earlier files kept names them and their folder with every control and bidi character escaped", { skip: process.platform === "win32" && "a file's name here holds characters Windows refuses" }, async () => {
  const hostile = "\u001b]0;title\u0007\u009b31m\u0085\u202e\u3164";
  const dir = path.join(tmp(), `out ${hostile}`);
  fs.mkdirSync(dir);
  write(dir, { [`brand/brand ${hostile}.json`]: "old kit" });
  await withPartStuck(() => out.within(dir, async (run) => {
    fs.mkdirSync(run.folder("brand"));
    fs.writeFileSync(path.join(run.part, "brand", `brand ${hostile}.json`), "new kit");
  }));
  out.noticed();
  const kept = fs.readdirSync(dir).filter((n) => n.startsWith("launch-film-kept-"));
  assert.equal(kept.length, 1, fs.readdirSync(dir).join(", "));
  const note = fs.readFileSync(path.join(dir, kept[0], "launch-film-kept.txt"), "utf8");
  assert.doesNotMatch(note, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/);
  assert.match(note, /brand\/brand \\u001b\]0;title\\u0007\\u009b31m\\u0085\\u202e\\u3164\.json/);
});

test("earlier files that still cannot be removed are kept and said, and no later run tells of a killed run", async () => {
  const dir = tmp();
  write(dir, { "brand/brand.json": "old kit" });
  await withPartStuck(() => out.within(dir, async (run) => {
    fs.mkdirSync(run.folder("brand"));
    fs.writeFileSync(path.join(run.part, "brand", "brand.json"), "new kit");
  }));
  const kept = fs.readdirSync(dir).filter((n) => n.startsWith("launch-film-kept-"));
  assert.equal(kept.length, 1, fs.readdirSync(dir).join(", "));
  const why = "operation not permitted (EPERM)";
  assert.deepEqual(out.noticed(), [`the earlier files this run replaced in ${dir} could not be removed (${why}), so they are in ${path.join(dir, kept[0])}; launch-film-kept.txt there lists them`]);
  const inKept = snap(path.join(dir, kept[0]));
  assert.equal(inKept[".old/brand/brand.json"], "old kit");
  assert.match(inKept["launch-film-kept.txt"], new RegExp(`^launch-film replaced these earlier files in ${escape(dir)} and could not remove them \\(${escape(why)}\\):\n {2}brand/brand\\.json\n`));
  assert.equal(fs.readFileSync(path.join(dir, "brand", "brand.json"), "utf8"), "new kit");
  // Twenty minutes on, a run that ends well there leaves it alone and says nothing of it.
  age(path.join(dir, kept[0]));
  await out.within(dir, async (run) => fs.writeFileSync(run.out("CHECK.md"), "a later check"));
  assert.deepEqual(out.noticed(), []);
  assert.ok(fs.existsSync(path.join(dir, kept[0])));
  // With no earlier files in it, the note names the folder and says why.
  const other = tmp();
  let part = null;
  await withPartStuck(() => out.within(other, async (run) => {
    part = run.part;
    fs.writeFileSync(run.out("CHECK.md"), "a check");
  }));
  assert.deepEqual(out.noticed(), [`${part}, a folder of this run's in ${other}, could not be removed: ${why}`]);
});

// fs.renameSync failing on the calls given, as a file held open would.
async function withRenameFailing(calls, fn) {
  const real = fs.renameSync;
  let n = 0;
  fs.renameSync = (from, to) => {
    n++;
    if (calls.includes(n)) throw Object.assign(new Error(`EIO: i/o error, rename '${from}' -> '${to}'`), { code: "EIO" });
    return real(from, to);
  };
  try {
    return await fn();
  } finally {
    fs.renameSync = real;
  }
}

test("a commit that cannot finish puts every earlier file back", async () => {
  const dir = tmp();
  write(dir, EARLIER);
  const before = snap(dir);
  // The outputs go in the order they were named: film.mp4 aside, the new
  // one in, then the third move, the earlier frame aside, fails.
  await withRenameFailing([3], () => assert.rejects(out.within(dir, async (run) => make(run)),
    /^Error: could not put the new files in .*: .*frames[\\/]clip-1-a\.jpg: i\/o error \(EIO\)\. .* is as it was\.$/));
  assert.deepEqual(snap(dir), before);
});

test("a commit whose undo fails too keeps the earlier files in a folder of its own", async () => {
  const dir = tmp();
  write(dir, EARLIER);
  // The third move fails, and so does putting the earlier film.mp4 back
  // (the fifth: the new film.mp4 out again, then the earlier one in).
  const err = await withRenameFailing([3, 5], () => out.within(dir, async (run) => make(run)).catch((e) => e));
  const kept = fs.readdirSync(dir).filter((n) => n.startsWith("launch-film-kept-"));
  assert.equal(kept.length, 1);
  assert.match(err.message, new RegExp(`Some of the earlier files could not be put back; they are in .*${kept[0]}\\.$`));
  const inKept = snap(path.join(dir, kept[0]));
  assert.equal(inKept[".old/film.mp4"], "old film");
  assert.match(inKept["launch-film-kept.txt"], new RegExp(`^launch-film could not put these earlier files back in ${escape(dir)}:\n {2}film\.mp4\nThey are in \.old here, each by its path from ${escape(dir)}\.`));
  // The rest is as it was.
  assert.ok(!fs.existsSync(path.join(dir, "film.mp4")));
  assert.equal(fs.readFileSync(path.join(dir, "frames", "clip-1-a.jpg"), "utf8"), "old 1");
  assert.equal(fs.readFileSync(path.join(dir, "brand", "brand.json"), "utf8"), "old kit");
});

// Up to 0.4.1 the message gave the new files by the paths they had gone to,
// which another project's files can have by then.
test("a commit whose folder is moved away in the middle says where its new files and the earlier ones are now", { skip: process.platform === "win32" && "a folder with open files keeps its name on Windows" }, async () => {
  const base = tmp();
  const dir = path.join(base, "film");
  write(dir, EARLIER);
  const real = fs.renameSync;
  let n = 0;
  // The first two moves put the earlier film.mp4 aside and the new one in.
  fs.renameSync = (from, to) => {
    if (++n !== 3) return real(from, to);
    real(dir, path.join(base, "moved"));
    write(dir, { "film.mp4": "another project's" });
    throw Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
  };
  let err;
  try {
    err = await out.within(dir, async (run) => make(run)).catch((e) => e);
  } finally {
    fs.renameSync = real;
  }
  const moved = path.join(base, "moved");
  const [part] = fs.readdirSync(moved).filter((name) => name.startsWith(".launch-film-part-"));
  assert.equal(err.message, `could not put the new files in ${dir}: another folder came in its place while the run worked. ` +
    `Some of the earlier files could not be put back; they are in ${path.join(moved, part, ".old")}. These new files could not be taken out again: ${path.join(moved, "film.mp4")}.`);
  assert.equal(fs.readFileSync(path.join(moved, "film.mp4"), "utf8"), "new film");
  assert.equal(fs.readFileSync(path.join(moved, part, ".old", "film.mp4"), "utf8"), "old film");
  whole(dir, { "film.mp4": "another project's" }, "the folder that came");
});

test("a commit whose undo fails and whose folder cannot be kept by name says where the earlier files really are", async () => {
  const dir = tmp();
  write(dir, EARLIER);
  // As above, and renaming the part folder to keep it fails too (the sixth).
  const err = await withRenameFailing([3, 5, 6], () => out.within(dir, async (run) => make(run)).catch((e) => e));
  const parts = fs.readdirSync(dir).filter((n) => n.startsWith(".launch-film-part-"));
  assert.equal(parts.length, 1);
  assert.ok(err.message.endsWith(`Some of the earlier files could not be put back; they are in ${path.join(dir, parts[0])}.`), err.message);
  // As the CLI says it: that folder stays where it is, under its own name.
  assert.equal(out.said(err.message), err.message);
  assert.equal(fs.readFileSync(path.join(dir, parts[0], ".old", "film.mp4"), "utf8"), "old film");
  // A later run that ends well there keeps that folder for them.
  age(path.join(dir, parts[0]));
  await out.within(dir, async (run) => fs.writeFileSync(run.out("CHECK.md"), "a later check"));
  const kept = fs.readdirSync(dir).filter((n) => n.startsWith("launch-film-kept-"));
  assert.equal(kept.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, kept[0], ".old", "film.mp4"), "utf8"), "old film");
  out.noticed();
});

// Every file and folder in `at` made `minutes` older, as a part folder left
// that long ago.
function age(at, minutes = 20) {
  const when = Date.now() / 1000 - minutes * 60;
  for (const e of fs.readdirSync(at, { withFileTypes: true })) {
    if (e.isDirectory()) age(path.join(at, e.name), minutes);
    else fs.utimesSync(path.join(at, e.name), when, when);
  }
  fs.utimesSync(at, when, when);
}

// A run killed outright (SIGKILL) as it makes its `kill`th move while it
// puts a new film.mp4 in `dir`; with `made`, `dir` is made, with an earlier
// film in it, while the run works, as by another run.
function killedInCommit(dir, kill, made = false) {
  const script = `
const fs = require("fs");
const path = require("path");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const [dir, kill, made] = process.argv.slice(1);
const real = fs.renameSync;
let n = 0;
fs.renameSync = (from, to) => {
  if (++n === Number(kill)) process.kill(process.pid, "SIGKILL");
  return real(from, to);
};
out.within(dir, async (run) => {
  fs.writeFileSync(run.out("film.mp4"), "new film");
  if (made === "made") {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "film.mp4"), "old film");
  }
});
`;
  const r = spawnSync(process.execPath, ["-e", script, dir, String(kill), made ? "made" : ""], { encoding: "utf8", timeout: 20_000 });
  // Windows has no signals: the process ends there with exit code 1.
  assert.deepEqual([r.status, r.signal], process.platform === "win32" ? [1, null] : [null, "SIGKILL"], r.stderr);
}

test("a part folder left by a run killed while it put its files in place keeps the earlier files it had moved aside", async () => {
  // Killed between moving the earlier film.mp4 aside (the first move) and
  // moving the new one in (the second).
  const dir = tmp();
  write(dir, { "film.mp4": "old film" });
  killedInCommit(dir, 2);
  const left = fs.readdirSync(dir).filter((n) => n.startsWith(".launch-film-part-"));
  assert.equal(left.length, 1);
  assert.ok(!fs.existsSync(path.join(dir, "film.mp4")));
  age(path.join(dir, left[0]));
  // A later run that ends well there, 20 minutes on, keeps it for them.
  await out.within(dir, async (run) => fs.writeFileSync(run.out("CHECK.md"), "a later check"));
  const kept = fs.readdirSync(dir).filter((n) => n.startsWith("launch-film-kept-"));
  assert.equal(kept.length, 1, fs.readdirSync(dir).join(", "));
  assert.equal(fs.readFileSync(path.join(dir, kept[0], ".old", "film.mp4"), "utf8"), "old film");
  const note = fs.readFileSync(path.join(dir, kept[0], "launch-film-kept.txt"), "utf8");
  assert.match(note, new RegExp(`^A launch-film run \\(process \\d+\\) was killed while it put its files in place in ${escape(dir)}, and left these earlier files it had moved aside:\n {2}film\.mp4\n`));
  assert.deepEqual(out.noticed(), [`a launch-film run killed while it put its files in ${dir} left earlier files in ${path.join(dir, kept[0])}; launch-film-kept.txt there lists them`]);
  assert.equal(fs.readFileSync(path.join(dir, "CHECK.md"), "utf8"), "a later check");
  assert.ok(!fs.readdirSync(dir).some((n) => n.startsWith(".launch-film-")), "no part folder or lock is left");
});

test("a run whose folder was made while it worked puts the earlier files aside in that folder", async () => {
  // Its part folder is next to the folder; the earlier film, which another
  // run put there meanwhile, goes aside in a part folder in the folder, so a
  // kill between the two moves leaves it where a later run there finds it.
  const base = tmp();
  const dir = path.join(base, "film");
  killedInCommit(dir, 2, true);
  const inside = fs.readdirSync(dir).filter((n) => n.startsWith(".launch-film-part-"));
  assert.equal(inside.length, 1, fs.readdirSync(dir).join(", "));
  assert.equal(fs.readFileSync(path.join(dir, inside[0], ".old", "film.mp4"), "utf8"), "old film");
  for (const n of fs.readdirSync(base)) if (n.startsWith(".launch-film-part-")) age(path.join(base, n));
  age(path.join(dir, inside[0]));
  await out.within(dir, async (run) => fs.writeFileSync(run.out("CHECK.md"), "a later check"));
  const kept = fs.readdirSync(dir).filter((n) => n.startsWith("launch-film-kept-"));
  assert.equal(kept.length, 1);
  assert.match(fs.readFileSync(path.join(dir, kept[0], "launch-film-kept.txt"), "utf8"), new RegExp(`in place in ${escape(dir)}, and left`));
  assert.deepEqual(fs.readdirSync(base), ["film"], "the run's own part folder next to it is gone");
  out.noticed();
});

// Puts in the folder `at` the mark a run leaves in each part folder it makes:
// the folder's own number on its disk.
const MARK = ".launch-film-part";
function mark(at) {
  fs.writeFileSync(path.join(at, MARK), String(fs.lstatSync(at, { bigint: true }).ino));
}

// A part folder as a run killed while it put its files in place leaves it,
// 20 minutes ago, in `dir`, with earlier files `names` in its .old.
function leftWithEarlier(dir, names) {
  const at = path.join(dir, ".launch-film-part-4194000-0badc0de");
  for (const name of names) write(at, { [`.old/${name}`]: "earlier" });
  mark(at);
  age(at);
  return at;
}

test("a part folder's note is never written through a link, and each earlier file is listed on a line of its own", { skip: process.platform === "win32" && "links need rights on Windows" }, async () => {
  // As another user could leave it in a folder both write to, such as /tmp:
  // the note's name links to a file of the user's, and a name in .old holds
  // line breaks.
  const shared = tmp();
  const theirs = path.join(tmp(), "authorized_keys");
  fs.writeFileSync(theirs, "the user's own key\n");
  const left = leftWithEarlier(shared, ["film.mp4", "x\nssh-ed25519 AAAA added\nx"]);
  fs.symlinkSync(theirs, path.join(left, "launch-film-kept.txt"));
  const when = Date.now() / 1000 - 20 * 60;
  fs.lutimesSync(path.join(left, "launch-film-kept.txt"), when, when);
  fs.utimesSync(left, when, when);
  await out.within(path.join(shared, "check"), async (run) => fs.writeFileSync(run.out("CHECK.md"), "a check"));
  assert.equal(fs.readFileSync(theirs, "utf8"), "the user's own key\n");
  const kept = fs.readdirSync(shared).filter((n) => n.startsWith("launch-film-kept-"));
  assert.equal(kept.length, 1, "the earlier files are kept all the same");
  assert.ok(fs.lstatSync(path.join(shared, kept[0], "launch-film-kept.txt")).isSymbolicLink(), "the link is left as it was");
  out.noticed();
  // Without the link, the note lists each name escaped, on its own line.
  const other = tmp();
  leftWithEarlier(other, ["film.mp4", "x\nssh-ed25519 AAAA added\nx"]);
  await out.within(path.join(other, "check"), async (run) => fs.writeFileSync(run.out("CHECK.md"), "a check"));
  const note = fs.readFileSync(path.join(other, fs.readdirSync(other).find((n) => n.startsWith("launch-film-kept-")), "launch-film-kept.txt"), "utf8").split("\n");
  assert.deepEqual(note.slice(1, 3), ["  film.mp4", "  x\\nssh-ed25519 AAAA added\\nx"]);
  assert.match(note[3], /^They are in \.old here/);
  out.noticed();
});

test("a part folder or a temp folder that is not this user's own is left alone", { skip: process.platform === "win32" && "no users to tell apart" }, () => {
  // Run as if by another user, in a process of its own: every folder the
  // tests made belongs to someone else then. A part folder left with earlier
  // files is neither kept nor removed, and a temp folder named as a Chrome
  // profile a killed run left, whose link leads to a socket folder the user
  // has, is not followed.
  const shared = tmp();
  const left = leftWithEarlier(shared, ["film.mp4"]);
  const plain = path.join(shared, ".launch-film-part-4194001-0badc0de");
  write(plain, { "film.mp4": "half a film" });
  mark(plain);
  age(plain);
  const temp = tmp();
  const socket = path.join(temp, "com.google.Chrome.UsErSk");
  write(socket, { SingletonSocket: "" });
  const planted = path.join(temp, "launch-film-chrome-4194000-aB3dE6");
  fs.mkdirSync(planted);
  fs.symlinkSync(path.join(socket, "SingletonSocket"), path.join(planted, "SingletonSocket"));
  const before = [snap(shared), snap(temp)];
  const script = `
const fs = require("fs");
const uid = process.getuid() + 1;
process.getuid = () => uid;
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const { closeProfile } = out;
out.within(process.argv[1] + "/check", async (run) => fs.writeFileSync(run.out("CHECK.md"), "a check")).then(() => {
  const made = out.tempDir("launch-film-chrome-", (dir) => closeProfile(dir));
  out.release(made);
  process.stdout.write(JSON.stringify(out.noticed()));
});
`;
  const r = spawnSync(process.execPath, ["-e", script, shared], { encoding: "utf8", timeout: 20_000, env: { ...process.env, TMPDIR: temp } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "[]");
  const { "check/": made, "check/CHECK.md": report, ...rest } = snap(shared);
  assert.deepEqual([made, report], ["folder", "a check"]);
  assert.deepEqual([rest, snap(temp)], before);
  assert.ok(fs.existsSync(left));
});

test("a run inside another's part folder leaves what killed runs left to that run, so one that fails after it leaves the folder as it was", async () => {
  const dir = tmp();
  write(dir, { "film.json": "earlier plan" });
  leftWithEarlier(dir, ["film.mp4"]);
  const before = snap(dir);
  // The one-go command: the render, inside the plan's part folder, ends
  // well; then the frames fail.
  await assert.rejects(out.within(dir, async (run) => {
    fs.writeFileSync(run.out("film.json"), "new plan");
    await out.within(run.part, async (r) => fs.writeFileSync(r.out("film.mp4"), "new film"));
    throw new Error("saving a still: ffmpeg failed");
  }), /saving a still/);
  assert.deepEqual(snap(dir), before);
  assert.deepEqual(out.noticed(), []);
  // One that ends well sees to it, once.
  await out.within(dir, async (run) => {
    fs.writeFileSync(run.out("film.json"), "new plan");
    await out.within(run.part, async (r) => fs.writeFileSync(r.out("film.mp4"), "new film"));
  });
  assert.equal(out.noticed().length, 1);
  assert.equal(fs.readdirSync(dir).filter((n) => n.startsWith("launch-film-kept-")).length, 1);
});

test("a run inside another's part folder goes in with it, or not at all", async () => {
  for (const ends of ["well", "badly"]) {
    const dir = tmp();
    write(dir, EARLIER);
    const before = snap(dir);
    const run = out.begin(dir);
    fs.writeFileSync(run.out("film.json"), "plan");
    // The render and the frames, as the one-go command makes them.
    await out.within(run.part, async (r) => fs.writeFileSync(r.out("film.mp4"), "new film"));
    await out.within(path.join(run.part, "frames"), async (r) => fs.writeFileSync(r.out("clip-2-a.jpg"), "new 2"));
    assert.equal(out.shown(path.join(run.part, "frames", "clip-2-a.jpg")), path.join(dir, "frames", "clip-2-a.jpg"));
    if (ends === "badly") {
      run.discard();
      assert.deepEqual(snap(dir), before);
      continue;
    }
    await run.commit();
    assert.deepEqual(snap(dir), { ...before, "film.json": "plan", "film.mp4": "new film", "frames/clip-2-a.jpg": "new 2" });
  }
});

test("a part folder left by a run killed outright goes when a later run ends well", async () => {
  const dir = tmp();
  // A process that has ended, for a pid no process has.
  const gone = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  const old = Date.now() / 1000 - 20 * 60;
  const left = (name, { pid, age }) => {
    const at = path.join(dir, `.launch-film-part-${pid}-${name}`);
    write(at, { "film.mp4": "half a film" });
    mark(at);
    if (age) for (const p of [path.join(at, "film.mp4"), path.join(at, MARK), at]) fs.utimesSync(p, old, old);
    return at;
  };
  const stale = left("aaaaaaaa", { pid: gone, age: true });
  const fresh = left("bbbbbbbb", { pid: gone, age: false });
  const alive = left("cccccccc", { pid: process.ppid, age: true });
  await out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film"));
  assert.ok(!fs.existsSync(stale), "the stale one is gone");
  assert.ok(fs.existsSync(fresh), "one changed in the last 15 minutes stays");
  assert.ok(fs.existsSync(alive), "one whose process runs stays");
});

// A process that has ended and that nobody took up, so its number still
// answers, as in many a container: what the shell turns into never asks for
// the child it started. The shell itself does, before its next words, so the
// child is ended once the shell has turned. Beside it one that runs.
async function untaken(t) {
  const keeper = spawn("/bin/sh", ["-c", "sleep 60 & echo $!; exec sleep 60"], { stdio: ["ignore", "pipe", "ignore"] });
  t.after(() => keeper.kill("SIGKILL"));
  const pid = Number(await new Promise((resolve) => keeper.stdout.once("data", resolve)));
  const told = (of, file) => fs.readFileSync(`/proc/${of}/${file}`, "latin1");
  const until = async (what, holds) => {
    for (const began = Date.now(); !holds(); await new Promise((resolve) => setTimeout(resolve, 5))) assert.ok(Date.now() - began < 40_000, what);
  };
  await until("the shell turns into the other program", () => told(keeper.pid, "cmdline").startsWith("sleep"));
  process.kill(pid, "SIGKILL");
  await until("the child ends", () => /\) Z/.test(told(pid, "stat")));
  process.kill(pid, 0);
  return { ended: pid, runs: keeper.pid };
}

test("the lock and the part folder of a run that was killed go where no process takes it up, though its number still answers", { skip: process.platform !== "linux" && "reads /proc", timeout: 60_000 }, async (t) => {
  const { ended, runs } = await untaken(t);
  const dir = tmp();
  write(dir, { "film.mp4": "old film", [`${out.LOCK}/pid`]: String(ended) });
  const old = Date.now() / 1000 - 20 * 60;
  const parts = [ended, runs].map((pid) => path.join(dir, `.launch-film-part-${pid}-aaaaaaaa`));
  for (const at of parts) {
    write(at, { "film.mp4": "half a film" });
    mark(at);
    for (const p of [path.join(at, "film.mp4"), path.join(at, MARK), at]) fs.utimesSync(p, old, old);
  }
  const started = Date.now();
  await out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film"));
  assert.ok(Date.now() - started < 5_000, `moved in after ${Date.now() - started} ms`);
  assert.deepEqual(parts.map((at) => fs.existsSync(at)), [false, true]);
  assert.equal(fs.readFileSync(path.join(dir, "film.mp4"), "utf8"), "new film");
  assert.equal(fs.existsSync(path.join(dir, out.LOCK)), false);
});

// A CLI-like process: it listens for signals, begins a run in `dir` and
// writes into it, starts a child it tracks, says "ready" and waits.
const RUNNER = `
const fs = require("fs");
const { spawn } = require("child_process");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const [dir, how] = process.argv.slice(1);
out.listen();
// The child says "on" once it listens; a stubborn one lets SIGTERM go.
const child = out.track(spawn(process.execPath, ["-e", (how === "stubborn" ? 'process.on("SIGTERM", () => {}); ' : "") + 'process.stdout.write("on"); ${WAITS}'], { stdio: ["ignore", "pipe", "ignore"] }));
child.stdout.once("data", () => {
  if (how === "fails") {
    // The run waits on its child, and fails when the stop ends it, as a
    // render does when its ffmpeg is stopped; the CLI then says nothing more.
    out.within(dir, async (run) => {
      fs.writeFileSync(run.out("film.mp4"), "new film");
      process.stdout.write(\`ready \${child.pid}\\n\`);
      await new Promise((resolve, reject) => child.on("exit", () => reject(new Error("ffmpeg stopped"))));
    }).catch(() => out.stopping() || process.exit(1));
    return;
  }
  const run = out.begin(dir);
  fs.writeFileSync(run.out("film.mp4"), "new film");
  process.stdout.write(\`ready \${child.pid}\\n\`);
  if (how === "asked") child.once("exit", (code, signal) => out.say(\`launch-film: child ended by \${signal}\\n\`));
  if (how === "exit") process.exit(1);
});
${WAITS}
`;

function runner(dir, how) {
  const child = spawn(process.execPath, ["-e", RUNNER, dir, how], { stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const ready = new Promise((resolve) => child.stdout.on("data", (d) => /ready (\d+)/.test(String(d)) && resolve(Number(/ready (\d+)/.exec(String(d))[1]))));
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal, stderr })));
  return { child, ready, ended };
}
// Whether it is gone within 5 s, each try judged by one look: one killed
// outright as the run ends takes a moment to be gone on a loaded machine,
// and every one of these lives a minute where nothing kills it (WAITS).
async function gone(pid) {
  for (let i = 0; i < 250; i++) {
    if (!alive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return !alive(pid);
}

test("a run stopped by SIGTERM removes what it built, stops its child and ends by the signal", { skip: noSignals }, async () => {
  const dir = tmp();
  write(dir, EARLIER);
  const before = snap(dir);
  const r = runner(dir, "plain");
  const pid = await r.ready;
  r.child.kill("SIGTERM");
  const { signal, stderr } = await r.ended;
  assert.equal(signal, "SIGTERM");
  assert.match(stderr, new RegExp(`^launch-film: stopped, so ${dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} is as it was\\n$`));
  assert.deepEqual(snap(dir), before);
  assert.ok(await gone(pid), "the child is gone");
});

// Ctrl-\ and the limit on processor time would write a core file if the signal
// were raised again, so the run ends with their exit code, and its child gets
// SIGTERM; a supervisor and a timer send the two others.
test("a run stopped by Ctrl-\\, SIGXCPU, SIGUSR2 or SIGALRM ends as one stopped by Ctrl-C, and the first two write no core file", { skip: noSignals }, async () => {
  for (const [name, own, asked] of [["SIGQUIT", 131, "SIGTERM"], ["SIGXCPU", 152, "SIGTERM"], ["SIGUSR2", null, "SIGUSR2"], ["SIGALRM", null, "SIGALRM"]]) {
    const dir = tmp();
    write(dir, EARLIER);
    const before = snap(dir);
    const r = runner(dir, "asked");
    const pid = await r.ready;
    r.child.kill(name);
    const { code, signal, stderr } = await r.ended;
    assert.deepEqual([code, signal], own ? [own, null] : [null, name], name);
    assert.equal(stderr, `launch-film: child ended by ${asked}\nlaunch-film: stopped, so ${dir} is as it was\n`, name);
    assert.deepEqual(snap(dir), before, name);
    assert.ok(await gone(pid), `the child is gone after ${name}`);
  }
});

// The DNS of the site gives no answer: here the lookup holds one of Node.js's
// threads as the system's does, at a pipe nobody opens, so that only a run that
// waits for no thread ends. After easybrandkit's test/kit-machine.test.js.
// AS_FIRST stands for the first process of a container, which a signal raised
// again does not end.
const HELD = `const fs = require("node:fs");
require("node:dns").promises.lookup = () => new Promise(() => {
  fs.open(process.env.HELD_PIPE, "r", () => {});
  fs.writeSync(2, "looking\\n");
});
if (process.env.AS_FIRST) process.kill = () => true;
`;
test("a run stopped by a signal that ends it by its exit code ends while the system still looks up a name", { skip: noSignals || (typeof process.execve !== "function" && "Node.js before 22.15 waits for the system") }, async () => {
  const room = tmp();
  write(room, { "held.js": HELD, chrome: "#!/bin/sh\n" });
  fs.chmodSync(path.join(room, "chrome"), 0o755);
  const pipe = path.join(room, "pipe");
  assert.equal(spawnSync("mkfifo", [pipe]).status, 0);
  for (const [name, own, AS_FIRST = ""] of [["SIGQUIT", 131], ["SIGXCPU", 128 + os.constants.signals.SIGXCPU], ["SIGTERM", 143, "1"]]) {
    const cli = [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", "https://dead.example/", "--out", path.join(room, "film")];
    const child = spawn(process.execPath, ["--require", path.join(room, "held.js"), ...cli], { env: { ...process.env, HELD_PIPE: pipe, AS_FIRST, LAUNCH_FILM_CHROME: path.join(room, "chrome") }, cwd: room, stdio: ["ignore", "ignore", "pipe"] });
    const late = setTimeout(() => child.kill("SIGKILL"), 15_000);
    let said = "";
    child.stderr.on("data", (chunk) => {
      if (!said.includes("looking") && `${said}${chunk}`.includes("looking")) child.kill(name);
      said += chunk;
    });
    const ended = await new Promise((resolve) => child.once("close", (...was) => resolve(was)));
    clearTimeout(late);
    assert.deepEqual(ended, [own, null], said);
    assert.match(said, /^launch-film: stopped/m);
    assert.deepEqual(fs.readdirSync(room).sort(), ["chrome", "held.js", "pipe"], name);
  }
});

test("a run that fails as the stop ends its child is told of as stopped", { skip: noSignals }, async () => {
  const base = tmp();
  const dir = path.join(base, "film");
  const r = runner(dir, "fails");
  await r.ready;
  r.child.kill("SIGINT");
  const { signal, stderr } = await r.ended;
  assert.equal(signal, "SIGINT");
  assert.equal(stderr, `launch-film: stopped, so ${dir} was not made\n`);
  assert.deepEqual(fs.readdirSync(base), []);
});

test("a second SIGTERM, or a Ctrl-\\, during the clean-up does not cut it short", { skip: noSignals }, async () => {
  for (const second of ["SIGTERM", "SIGQUIT"]) {
    const dir = tmp();
    write(dir, EARLIER);
    const before = snap(dir);
    // The child lets SIGTERM go, so the clean-up waits for it, then kills it.
    const r = runner(dir, "stubborn");
    const pid = await r.ready;
    r.child.kill("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 100));
    r.child.kill(second);
    const { signal } = await r.ended;
    assert.equal(signal, "SIGTERM", second);
    assert.deepEqual(snap(dir), before, second);
    assert.ok(await gone(pid), `the child is gone after ${second}`);
  }
});

test("a run cut short by process.exit leaves the folder as it was", { skip: noSignals }, async () => {
  const dir = tmp();
  write(dir, EARLIER);
  const before = snap(dir);
  const r = runner(dir, "exit");
  const pid = await r.ready;
  const { code } = await r.ended;
  assert.equal(code, 1);
  assert.deepEqual(snap(dir), before);
  assert.ok(await gone(pid), "the child is gone");
});

test("a failed run ends once its processes have stopped, and their temp folder goes with them", { skip: noSignals }, async () => {
  // A child that has a helper writing into its temp folder, as Chrome's
  // write into its profile: asked to stop, it stops its helper first;
  // killed outright, its helper writes on for a while.
  const script = `
const { spawn } = require("child_process");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const dir = out.tempDir("launch-film-out-test-");
const helper = 'const fs = require("fs"); setInterval(() => { fs.mkdirSync(process.argv[1], { recursive: true }); fs.writeFileSync(process.argv[1] + "/state", "on"); }, 20); setTimeout(() => process.exit(0), 3000);';
const browser = 'const h = require("child_process").spawn(process.execPath, ["-e", process.argv[1], process.argv[2]], { stdio: "ignore" }); process.on("SIGTERM", () => { h.kill("SIGKILL"); process.exit(0); }); process.stdout.write("on"); ${WAITS}';
const child = out.track(spawn(process.execPath, ["-e", browser, helper, dir], { stdio: ["ignore", "pipe", "ignore"] }));
child.stdout.once("data", () => {
  process.stdout.write(dir);
  setTimeout(() => out.exit(1), 100);
});
${WAITS}
`;
  const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 20_000 });
  assert.equal(r.status, 1, r.stderr);
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.ok(r.stdout && !fs.existsSync(r.stdout), `${r.stdout} is gone and nothing writes to it again`);
});

test("a folder whose drive is not there is refused at once", () => {
  // As on Windows, where a drive that is not there has no root either: no
  // folder exists and none can be made. Run on its own, with little memory,
  // so a run that looks for a folder above the root forever ends soon.
  const script = `
const fs = require("fs");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
fs.existsSync = () => false;
fs.mkdirSync = (at) => { throw Object.assign(new Error("ENOENT: no such file or directory, mkdir '" + at + "'"), { code: "ENOENT" }); };
try {
  out.begin("/no-such-drive/films/acme");
} catch (err) {
  process.stdout.write(err.message);
}`;
  const r = spawnSync(process.execPath, ["--max-old-space-size=64", "-e", script], { encoding: "utf8", timeout: 20_000 });
  assert.equal(r.status, 0, `ended by ${r.signal || r.status}: ${String(r.stderr).slice(-300)}`);
  assert.match(r.stdout, /^cannot write in .+: no such file or directory \(ENOENT\)$/);
});

test("a folder the run cannot write in is named in the refusal, not the part folder, and nothing is made", { skip: (process.platform === "win32" || process.getuid() === 0) && "a folder its user may not write in" }, async () => {
  const base = tmp();
  const locked = path.join(base, "locked");
  fs.mkdirSync(locked);
  fs.writeFileSync(path.join(locked, "film.mp4"), "old film");
  fs.chmodSync(locked, 0o555);
  try {
    // The folder itself, and a folder to be made in it.
    for (const dir of [locked, path.join(locked, "films", "check")]) {
      const err = await out.within(dir, async (run) => fs.writeFileSync(run.out("CHECK.md"), "a check")).catch((e) => e);
      assert.equal(err.message, `cannot write in ${locked}: permission denied (EACCES)`);
    }
    assert.deepEqual(fs.readdirSync(locked), ["film.mp4"]);
  } finally {
    fs.chmodSync(locked, 0o755);
  }
});

test("the folders a run made for its part folder go when the part folder itself cannot be made", async () => {
  // As on a full disk: the new folders a/b/c are made, the part folder in
  // them is not.
  const base = tmp();
  const real = fs.mkdirSync;
  fs.mkdirSync = (at, ...rest) => {
    if (path.basename(String(at)).startsWith(".launch-film-part-")) throw Object.assign(new Error(`ENOSPC: no space left on device, mkdir '${at}'`), { code: "ENOSPC" });
    return real(at, ...rest);
  };
  let err;
  try {
    err = await out.within(path.join(base, "a", "b", "c", "film"), async () => "made").catch((e) => e);
  } finally {
    fs.mkdirSync = real;
  }
  assert.equal(err.message, `cannot write in ${base}: no space left on device (ENOSPC)`);
  assert.deepEqual(fs.readdirSync(base), [], "a/ and the folders in it are gone");
});

test("a folder asked for inside a file is refused as the file it is", () => {
  const dir = tmp();
  write(dir, { afile: "the user's" });
  for (const at of ["afile", "afile/sub", "afile/sub/deeper"]) assert.throws(() => out.begin(path.join(dir, at)), { message: `${path.join(dir, "afile")} is a file, not a folder` }, at);
  assert.deepEqual(snap(dir), { afile: "the user's" });
});

// A link that leads to no folder was told as "a file, not a folder", and a
// folder below it in the system's words for where the link leads: "cannot
// make .../link/check: name too long (ENAMETOOLONG)", as if the folder given
// had the long name.
test("a link that leads to a folder that is not there is told as that, as the folder asked for and on the way to it, with where it leads, and nothing is made", () => {
  const dir = fs.realpathSync.native(tmp());
  write(dir, { afile: "the user's", "folder/film.mp4": "film" });
  const long = "日".repeat(99);
  // What the disk says of a name of 297 bytes: ext4 takes none, and NTFS
  // answers that it is not there.
  let why = "";
  try {
    fs.lstatSync(path.join(dir, long));
  } catch (err) {
    if (err.code === "ENAMETOOLONG") why = ": name too long (ENAMETOOLONG)";
  }
  const gone = path.join(dir, "gone");
  for (const [name, to, said] of [
    ["to-gone", gone, `a link to ${gone}, a folder that is not there`],
    ["beside", "gone", `a link to ${gone}, a folder that is not there`],
    ["chain", "to-gone", `a link to ${gone}, a folder that is not there`],
    ["to-long", long, `a link to ${path.join(dir, long)}, a folder that is not there${why}`],
    // Windows says of a path that goes on below a file only that it is not there.
    ["in-file", "afile/sub", `a link to ${path.join(dir, "afile", "sub")}, a folder that is not there${process.platform === "win32" ? "" : ": not a directory (ENOTDIR)"}`],
    ["round", "round", "a link that never reaches a folder, through too many links one after another"],
  ]) {
    const link = path.join(dir, name);
    fs.symlinkSync(to, link);
    const before = snap(dir);
    for (const at of [link, path.join(link, "check"), path.join(link, "films", "check")]) assert.throws(() => out.begin(at), { message: `${link} is ${said}` }, at);
    assert.deepEqual(snap(dir), before);
  }
  // One to a file is the file, and one to a folder, on the way to the folder
  // asked for, is the folder. The folder asked for may be none (src/links.js).
  fs.symlinkSync("afile", path.join(dir, "to-file"));
  fs.symlinkSync("folder", path.join(dir, "to-folder"));
  for (const at of ["to-file", "to-file/check"]) assert.throws(() => out.begin(path.join(dir, at)), { message: `${path.join(dir, "to-file")} is a file, not a folder` }, at);
  out.begin(path.join(dir, "to-folder", "check")).discard();
  assert.throws(() => out.begin(path.join(dir, "to-folder")), { message: `Cannot write to ${path.join(dir, "to-folder")}: it is a link, and launch-film writes to no folder that is one: give the folder it leads to as --out` });
  assert.deepEqual(fs.readdirSync(path.join(dir, "folder")), ["film.mp4"]);
});

test("a link to a folder the user may not look at is told by the system's reason, and never as a file", { skip: (process.platform === "win32" || process.getuid() === 0) && "a folder its user may not read" }, () => {
  const dir = fs.realpathSync.native(tmp());
  const locked = path.join(dir, "locked");
  fs.mkdirSync(path.join(locked, "films"), { recursive: true });
  const link = path.join(dir, "link");
  fs.symlinkSync(path.join(locked, "films"), link);
  fs.chmodSync(locked, 0o000);
  try {
    for (const at of [link, path.join(link, "check")]) assert.throws(() => out.begin(at), { message: `${link} is a link to ${path.join(locked, "films")}, which cannot be looked at: permission denied (EACCES)` }, at);
  } finally {
    fs.chmodSync(locked, 0o755);
  }
  assert.deepEqual(fs.readdirSync(path.join(locked, "films")), []);
});

test("a write that fails names the file it was writing, as the new one, and a quoted path in a part folder is the new one too", async () => {
  assert.equal(out.reason(new Error("ENOSPC: no space left on device, write")), "no space left on device (ENOSPC)");
  assert.equal(out.reason(new Error("EACCES: permission denied, mkdir '/a/b'")), "permission denied (EACCES)");
  assert.equal(out.reason(new Error("ENOSPC, No space left on device '/a/brand'")), "no space left on device (ENOSPC)");
  assert.equal(out.reason(new Error("the render failed")), "the render failed");
  const dir = tmp();
  write(dir, EARLIER);
  const before = snap(dir);
  const real = fs.writeFileSync;
  fs.writeFileSync = (file, ...rest) => {
    if (["film.json", "STILLS.md"].includes(path.basename(String(file)))) throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    return real(file, ...rest);
  };
  let part = null;
  try {
    const err = await out.within(dir, async (run) => {
      part = run.part;
      out.save(run.out("film.json"), "plan");
    }).catch((e) => e);
    // A full disk is named, with what to do.
    assert.equal(out.said(err.message), `writing the new ${path.join(dir, "film.json")}: no space left on device (ENOSPC). The disk of ${dir} is full: free some room and run again`);
    // A run inside another's part folder, as the stills of an address are,
    // names its folder as it will be: it was "the new" one.
    const inner = await out.within(dir, (run) => out.within(path.join(run.part, "stills"), async (stills) => out.save(stills.out("STILLS.md"), "stills"))).catch((e) => e);
    assert.equal(out.said(inner.message), `writing the new ${path.join(dir, "stills", "STILLS.md")}: no space left on device (ENOSPC). The disk of ${path.join(dir, "stills")} is full: free some room and run again`);
  } finally {
    fs.writeFileSync = real;
  }
  assert.deepEqual(snap(dir), before);
  assert.equal(out.said(`ENOSPC, No space left on device '${path.join(part, "brand")}'`), `ENOSPC, No space left on device the new '${path.join(dir, "brand")}'`);
});

test("a copy is made of plain files, whatever links to its own files the folder holds", { skip: process.platform === "win32" && "links need rights on Windows" }, () => {
  const base = tmp();
  const from = path.join(base, "kit");
  write(from, { "brand.json": "{}", "deep/inner/page.md": "page", ".launch-film-commit/pid": "1", "parts/logo.png": "logo", "parts/folder/a.txt": "a" });
  fs.symlinkSync(path.join(from, "parts", "logo.png"), path.join(from, "logo-link.png"));
  fs.symlinkSync(path.join("..", "parts", "folder"), path.join(from, "deep", "folder-link"));
  // A link that leads nowhere, one to a folder the copy is inside of, and a
  // file whose kind cannot be copied.
  fs.symlinkSync(path.join(base, "no-such"), path.join(from, "dangling"));
  fs.symlinkSync(from, path.join(from, "deep", "back"));
  if (spawnSync("mkfifo", [path.join(from, "pipe")]).status !== 0) fs.writeFileSync(path.join(from, "pipe.skip"), "");
  const to = path.join(base, "copy");
  // Through a link, as a brand/ that links to a kit.
  fs.symlinkSync(from, path.join(base, "link-to-kit"));
  out.copyPlain(path.join(base, "link-to-kit"), to);
  const copied = snap(to);
  delete copied["pipe.skip"];
  assert.deepEqual(copied, { "brand.json": "{}", "deep/": "folder", "deep/inner/": "folder", "deep/inner/page.md": "page", "deep/folder-link/": "folder", "deep/folder-link/a.txt": "a", "logo-link.png": "logo",
    "parts/": "folder", "parts/logo.png": "logo", "parts/folder/": "folder", "parts/folder/a.txt": "a" });
  // Into itself it cannot go.
  assert.throws(() => out.copyPlain(from, path.join(from, "brand")), /is inside/);
  assert.ok(!fs.existsSync(path.join(from, "brand")));
});

// A kit can come from someone else, and a link in it to a file outside made
// that file the kit's own, in the brand/ of the project it was copied into:
// only LAUNCH_FILM_CONFINE had a plan refuse it.
test("a copy refuses a link that leads out of the folder before anything is copied, and follows the links that stay in it", { skip: process.platform === "win32" && "links need rights on Windows" }, () => {
  const base = tmp();
  const from = path.join(base, "kit");
  const elsewhere = path.join(base, "elsewhere");
  // A plain file and a folder whose names begin with two dots are in it,
  // not out of it.
  write(from, { "brand.json": "{}", "logo.png": "logo", "deep/inner/page.md": "page", "..notes.txt": "notes", "..drafts/a.md": "draft" });
  write(elsewhere, { "secret.png": "secret", "folder/a.txt": "a" });
  // Links that stay in the folder, the folder itself reached through one.
  fs.symlinkSync(path.join(from, "logo.png"), path.join(from, "logo-link.png"));
  fs.symlinkSync("inner", path.join(from, "deep", "inner-link"));
  fs.symlinkSync(from, path.join(base, "link-to-kit"));
  const to = path.join(base, "copy");
  out.copyPlain(path.join(base, "link-to-kit"), to);
  assert.deepEqual(snap(to), { "..drafts/": "folder", "..drafts/a.md": "draft", "..notes.txt": "notes", "brand.json": "{}", "deep/": "folder", "deep/inner/": "folder", "deep/inner/page.md": "page",
    "deep/inner-link/": "folder", "deep/inner-link/page.md": "page", "logo-link.png": "logo", "logo.png": "logo" });
  // A link to a file out of it, by its whole path and by one from where the
  // link is, and one to a folder out of it, deep in it.
  const deep = path.join("deep", "inner", "more");
  for (const [rel, target, folder] of [["logo-01.png", path.join(elsewhere, "secret.png"), false], ["logo-02.png", path.join("..", "elsewhere", "secret.png"), false], [deep, path.join(elsewhere, "folder"), true]]) {
    fs.symlinkSync(target, path.join(from, rel));
    const into = path.join(base, `copy-${path.basename(rel)}`);
    assert.throws(() => out.copyPlain(from, into), (err) => err.held === rel && err.folder === folder && err.message === `${path.join(from, rel)} leads out of ${from} through a link`);
    assert.ok(!fs.existsSync(into), "nothing is copied");
    fs.rmSync(path.join(from, rel));
  }
  // One through a link back to the folder itself, which the copy passes over,
  // and up again: the system goes to the file beside the folder, where the
  // link's text alone names one in it.
  write(base, { "z.txt": "beside it", "kit/a/b/c/z.txt": "its own" });
  fs.symlinkSync(path.join("..", "..", ".."), path.join(from, "a", "b", "c", "y"));
  fs.symlinkSync("y/../z.txt", path.join(from, "a", "b", "c", "x.txt"));
  const x = path.join("a", "b", "c", "x.txt");
  assert.equal(fs.readFileSync(path.join(from, x), "utf8"), "beside it");
  assert.throws(() => out.copyPlain(from, path.join(base, "copy-x")), (err) => err.held === x && !err.folder && err.message === `${path.join(from, x)} leads out of ${from} through a link`);
  assert.ok(!fs.existsSync(path.join(base, "copy-x")), "nothing is copied");
  fs.rmSync(path.join(from, "a"), { recursive: true });
  // One the system follows and cannot say the place of, as it is past
  // folders whose whole path is longer than it takes.
  if (process.platform !== "linux") return;
  const apart = farLink(base, "way", elsewhere);
  try {
    for (const [name, target, folder] of [["logo-03.png", "way/secret.png", false], ["pages", "way/folder", true]]) {
      fs.symlinkSync(path.join(base, target), path.join(from, name));
      assert.equal(fs.statSync(path.join(from, name)).isDirectory(), folder);
      const into = path.join(base, `copy-${name}`);
      assert.throws(() => out.copyPlain(from, into), (err) => err.held === name && err.folder === folder && err.message === `${path.join(from, name)} leads out of ${from} through a link`);
      assert.ok(!fs.existsSync(into), "nothing is copied");
      fs.rmSync(path.join(from, name));
    }
  } finally {
    apart();
  }
});

// Where a link leads is the system's to say (src/confine.js, placeIn), and
// Node's own realpathSync answers otherwise: it reads a .. in a link's text
// as text. No source asks that one.
test("no source asks Node's own realpathSync where a link leads", () => {
  const found = [];
  const root = path.join(__dirname, "..");
  for (const dir of ["src", "bin"]) {
    for (const name of fs.readdirSync(path.join(root, dir), { recursive: true }).filter((one) => /\.[cm]?js$/.test(one))) {
      fs.readFileSync(path.join(root, dir, name), "utf8").split("\n").forEach((line, i) => {
        if (!/^\s*\/\//.test(line) && /\brealpath(?:Sync)?\b(?!\.native\b)/.test(line)) found.push(`${dir}/${name}:${i + 1}: ${line.trim()}`);
      });
    }
  }
  assert.deepEqual(found, []);
});

// Every link is looked at before anything is copied, and again as its file
// is, as another program can put one in a file's place between the two.
test("a copy looks at a file again as it copies it, so a link put in its place meanwhile is refused and nothing of what it leads to is copied", { skip: process.platform === "win32" && "links need rights on Windows" }, (t) => {
  const base = tmp();
  const from = path.join(base, "kit");
  const to = path.join(base, "copy");
  write(from, { "a.txt": "a", "b.txt": "b", "c/page.md": "page" });
  write(base, { "elsewhere/secret.txt": "secret", "elsewhere/folder/page.md": "theirs" });
  const real = fs.copyFileSync;
  let swap = null;
  t.mock.method(fs, "copyFileSync", (source, ...rest) => {
    const file = named(source);
    real(source, ...rest);
    if (path.basename(file) !== "a.txt") return;
    fs.renameSync(path.join(from, swap[0]), path.join(base, "was"));
    fs.symlinkSync(path.join(base, "elsewhere", swap[1]), path.join(from, swap[0]));
  });
  for (const [name, target, folder, copied] of [["b.txt", "secret.txt", false, { "a.txt": "a" }], ["c", "folder", true, { "a.txt": "a", "b.txt": "b" }]]) {
    swap = [name, target];
    assert.throws(() => out.copyPlain(from, to), (err) => err.held === name && err.folder === folder && err.message === `${path.join(from, name)} leads out of ${from} through a link`);
    assert.deepEqual(snap(to), copied);
    fs.rmSync(to, { recursive: true });
    fs.rmSync(path.join(from, name));
    fs.renameSync(path.join(base, "was"), path.join(from, name));
  }
});

// Who judged the folder gives the place it was judged at, which the copy is
// held to: what another program puts at the folder's name since is not in it.
test("a copy is held to the place its folder was judged at, so a link put at the folder's name since is refused and nothing is copied", { skip: process.platform === "win32" && "links need rights on Windows" }, (t) => {
  const base = tmp();
  const from = path.join(base, "brand");
  const to = path.join(base, "copy");
  write(base, { "brand/brand.json": "{}", "elsewhere/plan.md": "theirs" });
  fs.symlinkSync("brand.json", path.join(from, "same.json"));
  const place = fs.realpathSync.native(from);
  fs.renameSync(from, `${from}.was`);
  fs.symlinkSync("elsewhere", from);
  assert.throws(() => out.copyPlain(from, to, place), (err) => err.held === "plan.md" && err.message === `${path.join(from, "plan.md")} leads out of ${from} through a link`);
  assert.ok(!fs.existsSync(to), "nothing is copied");
  // Where the name is still the folder's, it is copied as before, each file
  // from the place it was judged at.
  fs.rmSync(from);
  fs.renameSync(`${from}.was`, from);
  const real = fs.copyFileSync;
  const sources = [];
  t.mock.method(fs, "copyFileSync", (source, ...rest) => {
    sources.push(named(source));
    real(source, ...rest);
  });
  out.copyPlain(from, to, place);
  assert.deepEqual(snap(to), { "brand.json": "{}", "same.json": "{}" });
  assert.deepEqual(sources, [path.join(place, "brand.json"), path.join(place, "brand.json")]);
});

test("a part folder is this user's alone while its run works, and the folder it becomes, or is kept as, has the mode of a folder made there, which a default ACL needs", { skip: process.platform === "win32" && "no modes to tell apart" }, async () => {
  const base = tmp();
  const mode = (at) => fs.statSync(at).mode & 0o7777;
  const was = process.umask(0o002);
  try {
    // As a team's folder is, whose files are the team's.
    fs.chmodSync(base, 0o2775);
    fs.mkdirSync(path.join(base, "made"));
    const made = mode(path.join(base, "made"));
    assert.equal(made & 0o777, 0o775);
    for (const there of [false, true]) {
      const dir = path.join(base, String(there), "film");
      if (there) write(dir, EARLIER);
      const run = out.begin(dir);
      make(run);
      assert.equal(mode(run.part), (made & 0o7000) | 0o700);
      if (!there) {
        await run.commit();
        assert.equal(mode(dir), made);
        continue;
      }
      // An earlier file that cannot be put back stays in the folder kept for it.
      await withRenameFailing([3, 5], () => assert.rejects(run.commit()));
      run.discard();
      const kept = fs.readdirSync(dir).find((name) => name.startsWith("launch-film-kept-"));
      assert.equal(mode(path.join(dir, kept)), made);
    }
  } finally {
    process.umask(was);
  }
});

test("a socket folder is read only from a profile of this user's own, and given only when it is Chrome's, this user's own and right in the temp folder", { skip: process.platform === "win32" && "links need rights on Windows" }, () => {
  const temp = tmp();
  const profile = (name, target) => {
    const at = path.join(temp, name);
    fs.mkdirSync(at);
    fs.symlinkSync(path.join(target, "SingletonSocket"), path.join(at, "SingletonSocket"));
    return at;
  };
  const socket = path.join(temp, "com.google.Chrome.AbCdEf");
  const other = path.join(temp, "some-folder");
  const away = path.join(tmp(), "com.google.Chrome.ZzZzZz");
  for (const folder of [socket, other, away]) fs.mkdirSync(folder);
  const good = profile("good", socket);
  const misnamed = profile("misnamed", other);
  const elsewhere = profile("elsewhere", away);
  // In a process of its own, where lstat calls one path another user's.
  const script = `
const fs = require("fs");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const [theirs, ...asked] = process.argv.slice(1);
const real = fs.lstatSync;
fs.lstatSync = (at, ...rest) => {
  const s = real(at, ...rest);
  if (s && at === theirs) s.uid += 1;
  return s;
};
process.stdout.write(JSON.stringify(asked.map((at) => out.socketFolder(at))));
`;
  const ask = (theirs, ...asked) => {
    const r = spawnSync(process.execPath, ["-e", script, theirs, ...asked], { encoding: "utf8", env: { ...process.env, TMPDIR: temp } });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  assert.deepEqual(ask("", good, misnamed, elsewhere), [socket, null, null]);
  assert.deepEqual(ask(good, good), [null], "the profile is another user's");
  assert.deepEqual(ask(socket, good), [null], "the socket folder is another user's");
});

// A process that listens for signals and has a child that lets SIGTERM go,
// so a stop or a failure waits for it. What it does then is `how`.
const AFTER_STOP = `
const fs = require("fs");
const { spawn } = require("child_process");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const [dir, how] = process.argv.slice(1);
const say = (text) => fs.writeSync(1, text + "\\n");
out.listen();
const late = () => {
  const child = out.track(spawn(process.execPath, ["-e", ${JSON.stringify(WAITS)}], { stdio: "ignore" }));
  child.once("exit", (code, signal) => say("late child ended by " + signal));
};
const stubborn = out.track(spawn(process.execPath, ["-e", 'process.on("SIGTERM", () => {}); process.stdout.write("on"); ${WAITS}'], { stdio: ["ignore", "pipe", "ignore"] }));
stubborn.stdout.once("data", () => {
  if (how === "late") process.once("SIGTERM", late);
  if (how === "ending") {
    out.exit(1);
    late();
  }
  if (how === "begin") {
    process.once("SIGTERM", () => {
      try {
        out.begin(dir);
        say("begun");
      } catch (err) {
        say(err.stopped ? "not begun" : err.message);
      }
    });
  }
  if (how === "commit" || how === "commit-waits") {
    out.within(dir, async (run) => {
      fs.writeFileSync(run.out("film.mp4"), "new film");
      say("ready");
      if (how === "commit") await new Promise((resolve) => process.once("SIGTERM", resolve));
    }).then(() => say("committed"), (err) => say(err.stopped ? "not committed" : err.message));
    return;
  }
  say("ready");
});
${WAITS}
`;

// Runs AFTER_STOP as `how`, sends SIGTERM once it says ready, and answers
// with what it said.
async function afterStop(dir, how) {
  const child = spawn(process.execPath, ["-e", AFTER_STOP, dir, how], { stdio: ["ignore", "pipe", "ignore"] });
  let said = "";
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
  await new Promise((resolve) => child.stdout.on("data", (d) => {
    said += d;
    if (/ready/.test(said)) resolve();
  }));
  if (how !== "ending") child.kill("SIGTERM");
  const end = await ended;
  return { ...end, said: said.replace("ready\n", "") };
}

test("a process started once a stop has begun is ended at once", { skip: noSignals }, async () => {
  assert.deepEqual(await afterStop(tmp(), "late"), { code: null, signal: "SIGTERM", said: "late child ended by SIGKILL\n" });
});

test("a process started once a failed run is ending is asked to stop", { skip: noSignals }, async () => {
  assert.deepEqual(await afterStop(tmp(), "ending"), { code: 1, signal: null, said: "late child ended by SIGTERM\n" });
});

test("a process the runs started is killed when the process ends, with no run or temp folder begun", { skip: noSignals }, async () => {
  // It lets SIGTERM go, so only the kill at exit ends it.
  const script = `
const { spawn } = require("child_process");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const child = out.track(spawn(process.execPath, ["-e", 'process.on("SIGTERM", () => {}); process.stdout.write("on"); ${WAITS}'], { stdio: ["ignore", "pipe", "ignore"] }));
child.stdout.once("data", () => {
  process.stdout.write(String(child.pid));
  process.exit(1);
});
${WAITS}
`;
  const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 20_000 });
  assert.equal(r.status, 1, r.stderr);
  assert.ok(await gone(Number(r.stdout)), "the child is gone");
});

// Windows ends one process alone, and what it started runs on: the ffmpeg.exe
// that Chocolatey puts on PATH only starts the real one. Off Windows a script
// plays the taskkill that ends both. easybrandkit, the one started with
// { watch: true }, hears a Ctrl-C there itself, and removes its Chrome's profile
// as it ends: npx, which starts it, is ended without it. The process here starts
// its own detached, as Windows would end that with a Node that is no more.
for (const [what, options] of [["ended with what it started itself", ""], ["ended alone where that ends by itself, as easybrandkit does", ", { watch: true }"]]) test(`on Windows a process the runs started is ${what}, as a run fails`, { timeout: 60_000 }, async () => {
  const dir = tmp();
  const [second, asked, bin] = ["second.pid", "asked.log", "bin"].map((name) => path.join(dir, name));
  const first = `${SAVES_PID} savePid(${JSON.stringify(second)}, require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(WAITS)}], { stdio: "ignore", detached: true, windowsHide: true }).pid); ${WAITS}`;
  const windows = process.platform === "win32";
  if (!windows) {
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, "taskkill.exe"), `#!/bin/sh\necho "$*" >> ${sh(asked)}\nkill -9 "$2" "$(cat ${sh(second)})"\n`, { mode: 0o755 });
  }
  const script = `
const { spawn } = require("child_process");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
${windows ? "" : 'Object.defineProperty(process, "platform", { ...Object.getOwnPropertyDescriptor(process, "platform"), value: "win32" });'}
const child = out.track(spawn(process.execPath, ["-e", ${JSON.stringify(first)}], { stdio: "ignore" })${options});
const look = setInterval(() => {
  if (!require("fs").existsSync(${JSON.stringify(second)})) return;
  clearInterval(look);
  process.stdout.write(String(child.pid));
  out.exit(3);
}, 20);
${WAITS}
`;
  const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 30_000, env: { ...process.env, ...(windows ? {} : { PATH: `${bin}${path.delimiter}${process.env.PATH}` }) } });
  const pid = await pidIn(second);
  try {
    assert.equal(r.status, 3, r.stderr);
    assert.ok(await gone(Number(r.stdout)), "the process is gone");
    if (!options) assert.ok(await gone(pid), "what it started is gone");
    else if (windows) assert.ok(alive(pid), "what it started runs on");
    if (!windows) assert.equal(fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "", options ? "" : `/pid ${r.stdout} /T /F\n`);
  } finally {
    end(pid);
  }
});

test("the check at the end of a test file sees a helper a test left running", { skip: process.platform !== "linux" && "/proc tells which processes the tests started" }, async () => {
  const helper = spawn(process.execPath, ["-e", WAITS], { stdio: "ignore" });
  try {
    assert.ok(stillRunning().includes(helper.pid));
  } finally {
    helper.kill("SIGKILL");
  }
  assert.ok(await gone(helper.pid), "it is gone");
  assert.ok(!stillRunning().includes(helper.pid));
});

test("a run begun once a stop has begun is refused and makes nothing", { skip: noSignals }, async () => {
  const dir = tmp();
  assert.equal((await afterStop(dir, "begin")).said, "not begun\n");
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("a run that ends well once a stop has begun puts nothing in place", { skip: noSignals }, async () => {
  // In a folder already there, and in one it makes.
  const dir = tmp();
  write(dir, EARLIER);
  const before = snap(dir);
  assert.equal((await afterStop(dir, "commit")).said, "not committed\n");
  assert.deepEqual(snap(dir), before);
  const base = tmp();
  assert.equal((await afterStop(path.join(base, "film"), "commit")).said, "not committed\n");
  assert.deepEqual(fs.readdirSync(base), []);
});

test("a temp folder is named for its process and goes with release", () => {
  const dir = out.tempDir("launch-film-out-test-");
  assert.match(path.basename(dir), new RegExp(`^launch-film-out-test-${process.pid}-`));
  out.release(dir);
  assert.ok(!fs.existsSync(dir));
});

test("a temp folder's own clean-up runs before it goes, on a stop too", { skip: noSignals }, async () => {
  // As Chrome's profile takes the socket folder Chrome links from it: the
  // clean-up reads what is in the folder, so it runs before the folder goes.
  const base = tmp();
  const script = `
const fs = require("fs");
const path = require("path");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
out.listen();
const outside = path.join(process.argv[1], "outside");
fs.mkdirSync(outside);
const dir = out.tempDir("launch-film-out-test-", (d) => fs.rmSync(fs.readFileSync(path.join(d, "points-to"), "utf8"), { recursive: true }));
fs.writeFileSync(path.join(dir, "points-to"), outside);
process.stdout.write(dir);
${WAITS}
`;
  const child = spawn(process.execPath, ["-e", script, base], { stdio: ["ignore", "pipe", "pipe"] });
  const dir = await new Promise((resolve) => child.stdout.once("data", (d) => resolve(String(d))));
  assert.ok(fs.existsSync(path.join(base, "outside")));
  child.kill("SIGTERM");
  await new Promise((resolve) => child.on("exit", resolve));
  assert.ok(!fs.existsSync(dir), "the temp folder is gone");
  assert.deepEqual(fs.readdirSync(base), [], "and what its clean-up removes");
});

// Two processes that put a film, a brand kit (replaced whole) and frames
// (merged) in one folder at the same moment, `trials` times over: what each
// says, and what the folder holds after both.
const RACER = `
const fs = require("fs");
const path = require("path");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const [dir, me, at] = process.argv.slice(1);
// Each move of a file is noted in RACER_LOG. With RACER_MOVE each takes that
// long, with RACER_TAKE the run waits that long on its way to taking over a
// lock left behind, and with RACER_LOCK as it moves that lock aside.
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const once = (name) => {
  const ms = Number(process.env[name] || 0);
  process.env[name] = "0";
  if (ms) nap(ms);
};
const real = fs.renameSync;
fs.renameSync = (from, to) => {
  if (path.basename(from) === out.LOCK) once("RACER_LOCK");
  else {
    nap(Number(process.env.RACER_MOVE || 0));
    if (process.env.RACER_LOG) fs.appendFileSync(process.env.RACER_LOG, me);
  }
  return real(from, to);
};
const mkdir = fs.mkdirSync;
fs.mkdirSync = (at, ...rest) => {
  if (String(at).endsWith("-taking")) once("RACER_TAKE");
  return mkdir(at, ...rest);
};
out.within(dir, async (run) => {
  fs.writeFileSync(run.out("film.mp4"), me);
  fs.mkdirSync(run.folder("brand"));
  for (const n of ["brand.json", "logo.png"]) fs.writeFileSync(run.part + "/brand/" + n, me);
  fs.mkdirSync(run.out("frames"));
  for (const n of ["1", "2"]) fs.writeFileSync(run.part + "/frames/" + n + ".jpg", me);
  while (Date.now() < Number(at)) {}
}).then(() => process.exit(0), (err) => { process.stderr.write(err.message); process.exit(1); });
`;
function racer(dir, me, at, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["-e", RACER, dir, me, String(at)], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, ...env } });
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    child.on("exit", (code) => resolve({ code, stderr }));
  });
}

test("two runs that put their files in one folder at once take turns", async () => {
  for (let t = 0; t < 16; t++) {
    const dir = tmp();
    write(dir, { "film.mp4": "O", "brand/brand.json": "O", "brand/logo.png": "O", "frames/1.jpg": "O" });
    const at = Date.now() + 400;
    const [x, y] = await Promise.all([racer(dir, "X", at), racer(dir, "Y", at)]);
    assert.deepEqual([x, y].map((r) => r.code), [0, 0], `trial ${t}: ${x.stderr} ${y.stderr}`);
    // The one that went second replaced the other's files, every one.
    const s = snap(dir);
    const last = s["film.mp4"];
    assert.deepEqual(s, { "brand/": "folder", "brand/brand.json": last, "brand/logo.png": last, "film.mp4": last, "frames/": "folder", "frames/1.jpg": last, "frames/2.jpg": last }, `trial ${t}`);
  }
});

test("several runs that find a lock a killed run left take it over one at a time", async () => {
  const racers = ["A", "B", "C", "D", "E", "F"];
  // No frames/ yet: a run that finds it takes its lock too, which would
  // keep the runs apart whatever became of this lock.
  const earlier = { "film.mp4": "O", "brand/brand.json": "O", "brand/logo.png": "O", [`${out.LOCK}/pid`]: "4194000" };
  // Every run ended well, the folder holds one run's files and no other's,
  // and the moves of one run are never mixed with another's.
  const race = async (what, env) => {
    const dir = tmp();
    write(dir, earlier);
    const log = path.join(tmp(), "moves.log");
    const at = Date.now() + 700;
    const all = await Promise.all(env.map((extra, i) => racer(dir, racers[i], at, { RACER_LOG: log, ...extra })));
    assert.deepEqual(all.map((r) => r.code), all.map(() => 0), `${what}: ${all.map((r) => r.stderr).join(" ")}`);
    const s = snap(dir);
    const last = s["film.mp4"];
    assert.deepEqual(s, { "brand/": "folder", "brand/brand.json": last, "brand/logo.png": last, "film.mp4": last, "frames/": "folder", "frames/1.jpg": last, "frames/2.jpg": last }, what);
    const turns = fs.readFileSync(log, "utf8").replace(/(.)\1*/g, "$1");
    assert.equal(new Set(turns).size, turns.length, `${what}: the moves went ${turns}`);
  };
  for (let t = 0; t < 8; t++) await race(`six at once, trial ${t}`, racers.map(() => ({})));
  // One is held up on its way to taking the lock over, or as it moves the
  // lock aside, as on a loaded machine, until the other has taken over and
  // holds the lock; and the moves take long enough that it still does then.
  for (let t = 0; t < 3; t++) {
    await race(`held up on its way, trial ${t}`, [{ RACER_MOVE: "45" }, { RACER_MOVE: "45", RACER_TAKE: "70" }]);
    await race(`held up as it moves the lock, trial ${t}`, [{ RACER_MOVE: "45" }, { RACER_MOVE: "45", RACER_LOCK: "70" }]);
  }
});

// A lock has one name for every run, so a run lets go of its own by one
// removal: one that looks again whether anything is left there, as the
// removal of a part folder does, finds the lock the next run has just made
// and takes that, and two runs then put their files in place at once.
test("a run that lets go of its lock leaves the one another run makes there as soon as it is gone", async () => {
  const dir = tmp();
  const lock = path.join(dir, ".launch-film-commit");
  const real = fs.rmdirSync;
  let removed = 0;
  fs.rmdirSync = (at, ...rest) => {
    const folder = named(at);
    real(at, ...rest);
    if (folder !== lock || removed++) return;
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, "pid"), String(process.ppid));
  };
  try {
    await out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "a film"));
  } finally {
    fs.rmdirSync = real;
  }
  assert.deepEqual([removed, snap(dir)], [1, { ".launch-film-commit/": "folder", ".launch-film-commit/pid": String(process.ppid), "film.mp4": "a film" }]);
});

// The pid in a lock is read as a document is (src/doc.js). A run that found a
// named pipe of that name, which nothing writes to, waited on it for good,
// where it takes the lock over as one that never got its pid. The run is a
// process of its own here, killed after a time, as Node waits on a pipe with
// all it does held.
test("a lock whose pid is a named pipe, or a link to one, holds no run for good", { skip: process.platform === "win32" && "Windows has no such pipe" }, () => {
  for (const link of [false, true]) {
    const dir = tmp();
    const pid = path.join(dir, out.LOCK, "pid");
    const pipe = link ? path.join(tmp(), "pipe") : pid;
    fs.mkdirSync(path.dirname(pid));
    assert.equal(spawnSync("mkfifo", [pipe]).status, 0);
    if (link) fs.symlinkSync(pipe, pid);
    // Left longer ago than a run takes to write its pid.
    const ago = new Date(Date.now() - 10_000);
    fs.utimesSync(path.dirname(pid), ago, ago);
    const steps = `require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))}).within(${JSON.stringify(dir)}, async (run) => require("fs").writeFileSync(run.out("film.mp4"), "a film")).then(() => console.log("in place"));`;
    const r = spawnSync(process.execPath, ["-e", steps], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" });
    assert.deepEqual([r.status, r.signal, r.stdout, r.stderr], [0, null, "in place\n", ""], link ? "a link to a pipe" : "a pipe");
    assert.deepEqual(snap(dir), { "film.mp4": "a film" });
  }
});

test("a lock that lost its way to another run before it got its pid is tried again", async () => {
  const dir = tmp();
  write(dir, { "film.mp4": "old film" });
  const real = fs.writeFileSync;
  let once = true;
  fs.writeFileSync = (file, ...rest) => {
    if (once && named(file).endsWith(path.join(out.LOCK, "pid"))) {
      // The run was held up for seconds: another took the lock for one left.
      once = false;
      fs.rmSync(path.dirname(named(file)), { recursive: true });
      throw Object.assign(new Error("ENOENT: no such file or directory, open"), { code: "ENOENT" });
    }
    return real(file, ...rest);
  };
  try {
    await out.within(dir, async (run) => real(run.out("film.mp4"), "new film"));
  } finally {
    fs.writeFileSync = real;
  }
  assert.equal(once, false);
  assert.deepEqual(snap(dir), { "film.mp4": "new film" });
});

test("a lock that never got its pid is taken over once it is two seconds old, and not before", async () => {
  const lockOf = (dir, age) => {
    fs.mkdirSync(path.join(dir, out.LOCK));
    const when = (Date.now() - age) / 1000;
    fs.utimesSync(path.join(dir, out.LOCK), when, when);
  };
  let dir = tmp();
  write(dir, { "film.mp4": "old film" });
  lockOf(dir, 3000);
  let started = Date.now();
  await out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film"));
  assert.ok(Date.now() - started < 2000, `waited ${Date.now() - started} ms`);
  assert.deepEqual(snap(dir), { "film.mp4": "new film" });
  dir = tmp();
  write(dir, { "film.mp4": "old film" });
  lockOf(dir, 0);
  started = Date.now();
  await out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film"));
  assert.ok(Date.now() - started >= 1500, `took it after ${Date.now() - started} ms`);
  assert.deepEqual(snap(dir), { "film.mp4": "new film" });
});

test("what a run killed as it took over a lock left does not stop the next one, and goes in time", async () => {
  // Killed in the few moments it holds the take-over folder: the lock is
  // still there, and that folder, a few seconds old by the next run.
  const dir = tmp();
  write(dir, { "film.mp4": "old film", [`${out.LOCK}/pid`]: "4194000" });
  fs.mkdirSync(path.join(dir, `${out.LOCK}-taking`));
  const when = (Date.now() - 6000) / 1000;
  fs.utimesSync(path.join(dir, `${out.LOCK}-taking`), when, when);
  const started = Date.now();
  await out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film"));
  assert.ok(Date.now() - started < 3000, `waited ${Date.now() - started} ms`);
  assert.deepEqual(snap(dir), { "film.mp4": "new film" });
  // Killed just after: the lock it moved aside and the take-over folder are
  // left, and go once they have not changed for 15 minutes.
  const later = tmp();
  write(later, { "film.mp4": "old film" });
  for (const name of [`${out.LOCK}-taking`, `${out.LOCK}-4194000-0badc0de`]) {
    fs.mkdirSync(path.join(later, name));
    age(path.join(later, name));
  }
  fs.mkdirSync(path.join(later, `${out.LOCK}-4194001-0badc0de`));
  await out.within(later, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film"));
  assert.deepEqual(snap(later), { "film.mp4": "new film", [`${out.LOCK}-4194001-0badc0de/`]: "folder" });
});

test("a run stopped while it waits for another's lock ends at once, with its folder as it was", { skip: noSignals }, async () => {
  const dir = tmp();
  write(dir, { "film.mp4": "old film", "frames/clip-1-a.jpg": "old 1" });
  // Held by the process that runs this test, for as long as the wait lasts.
  write(dir, { [`${out.LOCK}/pid`]: String(process.ppid) });
  const script = `
const fs = require("fs");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
out.listen();
out.within(process.argv[1], async (run) => {
  fs.writeFileSync(run.out("film.mp4"), "new film");
  process.stdout.write("ready");
}).catch(() => {});
`;
  const before = snap(dir);
  const child = spawn(process.execPath, ["-e", script, dir], { stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
  await new Promise((resolve) => child.stdout.once("data", resolve));
  await new Promise((resolve) => setTimeout(resolve, 200));
  const sent = Date.now();
  child.kill("SIGTERM");
  const { signal } = await ended;
  assert.equal(signal, "SIGTERM");
  assert.ok(Date.now() - sent < 2000, `ended ${Date.now() - sent} ms after the stop`);
  assert.equal(stderr, `launch-film: stopped, so ${dir} is as it was\n`);
  assert.deepEqual(snap(dir), before);
});

test("a run stopped while it waits for a folder's lock lets go of the lock it holds", { skip: noSignals }, async () => {
  // It holds the lock of the film's folder and waits for frames/'s.
  const dir = tmp();
  write(dir, { "film.mp4": "old film", "frames/clip-1-a.jpg": "old 1", [`frames/${out.LOCK}/pid`]: String(process.ppid) });
  const script = `
const fs = require("fs");
const path = require("path");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
out.listen();
out.within(process.argv[1], async (run) => {
  fs.mkdirSync(run.out("frames"));
  fs.writeFileSync(path.join(run.part, "frames", "clip-1-a.jpg"), "new 1");
  process.stdout.write("ready");
}).catch(() => {});
`;
  const before = snap(dir);
  const child = spawn(process.execPath, ["-e", script, dir], { stdio: ["ignore", "pipe", "ignore"] });
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve(signal)));
  await new Promise((resolve) => child.stdout.once("data", resolve));
  for (let i = 0; i < 200 && !fs.existsSync(path.join(dir, out.LOCK)); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(fs.existsSync(path.join(dir, out.LOCK)), "it holds the folder's lock");
  child.kill("SIGTERM");
  assert.equal(await ended, "SIGTERM");
  assert.deepEqual(snap(dir), before);
});

test("a lock let go while a stop is under way is not taken: the run puts nothing in place", { skip: noSignals }, async () => {
  // The lock is held by this test's runner until the stop has begun; the
  // stop waits a moment for a child that lets SIGTERM go.
  const dir = tmp();
  write(dir, EARLIER);
  write(dir, { [`${out.LOCK}/pid`]: String(process.ppid) });
  const before = snap(dir);
  const child = spawn(process.execPath, ["-e", AFTER_STOP, dir, "commit-waits"], { stdio: ["ignore", "pipe", "ignore"] });
  let said = "";
  const ended = new Promise((resolve) => child.on("exit", resolve));
  await new Promise((resolve) => child.stdout.on("data", (d) => {
    said += d;
    if (/ready/.test(said)) resolve();
  }));
  await new Promise((resolve) => setTimeout(resolve, 100));
  child.kill("SIGTERM");
  await new Promise((resolve) => setTimeout(resolve, 60));
  fs.rmSync(path.join(dir, out.LOCK), { recursive: true });
  await ended;
  assert.equal(said, "ready\nnot committed\n");
  delete before[`${out.LOCK}/`];
  delete before[`${out.LOCK}/pid`];
  assert.deepEqual(snap(dir), before);
});

// A run goes back to its part folder, to the one its earlier files stand
// aside in and to its lock by their names. In a folder others write to as
// well, something else can have such a name by then: another folder, or a
// link to one. Here that is so from each step of a run on: right before the
// nth call of node:fs that goes by the folder's path, or, with `looks`, the
// nth look at it, the one between two steps, `other` or a link to it is put
// at its name. Resolves what fn failed with, where `other` stands then, and
// how many such calls there were.
const STEPS = ["chmodSync", "mkdirSync", "openSync", "readdirSync", "renameSync", "rmdirSync", "rmSync", "unlinkSync", "writeFileSync"];
async function takesPlace({ of, at = null, other, link, looks, nth, names = [...STEPS, "lstatSync"] }, fn) {
  const real = Object.fromEntries([...STEPS, "lstatSync"].map((name) => [name, fs[name]]));
  const under = (one) => at && typeof one === "string" && ((one = named(one)) === at || one.startsWith(at + path.sep));
  let calls = 0;
  let where = other;
  for (const name of names) {
    fs[name] = (...args) => {
      if ((looks ? name === "lstatSync" && args[0] === at : under(args[0]) || under(args[1])) && ++calls === nth) {
        if (real.lstatSync(at, { throwIfNoEntry: false })) real.renameSync(at, `${at}-moved`);
        if (link) fs.symlinkSync(other, at);
        else real.renameSync(other, (where = at));
      }
      const made = real[name](...args);
      if (!at && name === "mkdirSync" && of.test(path.basename(args[0]))) at = args[0];
      return made;
    };
  }
  try {
    return { err: await fn().then(() => null, (e) => e), where, calls };
  } finally {
    Object.assign(fs, real);
  }
}
// What the other folder holds: files of its own, and in ALIKE some under the
// names a run gives its files as well. On Linux a step goes by the folder the
// run holds, so those stay whole too where the other folder comes between the
// look and the step, and elsewhere where it comes before a look.
const OTHER = { "diary.txt": "theirs", "letters/one.txt": "theirs too" };
const ALIKE = { ...OTHER, "film.mp4": "their film", "frames/clip-1-a.jpg": "their 1", "brand/brand.json": "their kit", ".old/film.mp4": "their old film", pid: "1" };
const LINUX = process.platform === "linux";
const WAYS = [[true, false], [false, false], ...(LINUX ? [] : [[true, true], [false, true]])];
const whole = (at, files, why) => {
  for (const [name, text] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(at, name), "utf8"), text, `${name}, ${why}`);
};

test("a run whose part folder or lock has something else under its name, from any step on, leaves that whole and says so, and what it says of its own folder is so", { skip: process.platform === "win32" && "links need rights on Windows" }, async () => {
  const part = /^\.launch-film-part-/;
  const well = (dir) => out.within(dir, async (run) => make(run, out.save));
  const work = {
    "ends well": well,
    "makes its folder": well,
    "fails": (dir) => out.within(dir, async (run) => {
      make(run, out.save);
      throw new Error("the render failed");
    }),
    // As a render is in a film in one go.
    "has another run in it": (dir) => out.within(dir, async (run) => {
      out.save(run.out("film.mp4"), "new film");
      await out.within(path.join(run.part, "frames"), async (inner) => out.save(inner.out("clip-1-a.jpg"), "new 1"));
      fs.mkdirSync(run.folder("brand"));
      out.save(path.join(run.part, "brand", "brand.json"), "new kit");
    }),
    // Some of its files are in place, and the next one cannot be moved.
    "cannot finish": (dir) => withRenameFailing([4], () => well(dir)),
    "has the lock": well,
    "moves a killed run's lock aside": well,
  };
  const base = tmp();
  let n = 0;
  for (const [what, fn] of Object.entries(work)) {
    for (const [link, looks] of WAYS) {
      // The first of them undisturbed, to know how many calls there are.
      for (let nth = 0, calls = 0; nth <= calls; nth++) {
        const at = path.join(base, String(n++));
        const dir = path.join(at, "film");
        const files = looks || LINUX ? ALIKE : OTHER;
        write(path.join(at, "other"), files);
        const { mode } = fs.statSync(path.join(at, "other"));
        if (what !== "makes its folder") write(dir, EARLIER);
        const before = snap(dir);
        const lock = path.join(dir, out.LOCK);
        const killed = what.startsWith("moves a killed");
        if (killed) {
          write(lock, { pid: "4194000" });
          age(lock);
        }
        const r = await takesPlace({ of: what === "has the lock" ? /^\.launch-film-commit$/ : part, at: killed ? lock : null, other: path.join(at, "other"), link, looks, nth }, () => fn(dir));
        if (!nth) calls = r.calls;
        const said = [r.err ? r.err.message : "", ...out.aftermath(), ...out.noticed()].join("\n");
        const why = `a run that ${what}, ${link ? "a link" : "a folder"} at ${looks ? "look" : "call"} ${nth} of ${calls}: ${said}`;
        whole(r.where, files, why);
        assert.equal(fs.statSync(r.where).mode, mode, why);
        const now = snap(dir);
        for (const name of Object.keys(now)) if (name.startsWith(".launch-film-")) delete now[name];
        if (!r.err) whole(dir, { "film.mp4": "new film", "frames/clip-1-a.jpg": "new 1", "brand/brand.json": "new kit" }, why);
        else if (/ is as it was| was not made/.test(said)) assert.deepEqual(now, before, why);
        // Where the part folder is under another name now, that is said.
        const moved = [...fs.readdirSync(at), ...(fs.existsSync(dir) ? fs.readdirSync(dir) : [])].find((name) => part.test(name) && name.endsWith("-moved"));
        if (moved) assert.ok(said.includes("something else"), why);
        fs.rmSync(at, { recursive: true });
      }
    }
  }
});

// As some disks reached over a network do.
test("a run does its work on a disk that gives a folder another number at every look", { skip: !LINUX && "only Linux tells where a folder held open is" }, async () => {
  const dir = tmp();
  write(dir, EARLIER);
  const real = fs.lstatSync;
  let n = 0n;
  fs.lstatSync = (at, ...rest) => {
    const s = real(at, ...rest);
    if (s && typeof s.ino === "bigint") s.ino += ++n;
    return s;
  };
  try {
    await out.within(dir, async (run) => make(run));
    await out.within(path.join(dir, "new"), async (run) => make(run));
  } finally {
    fs.lstatSync = real;
  }
  assert.ok(n > 0n);
  const made = { "brand/": "folder", "brand/brand.json": "new kit", "film.mp4": "new film", "frames/": "folder", "frames/clip-1-a.jpg": "new 1" };
  assert.deepEqual(snap(path.join(dir, "new")), made);
  fs.rmSync(path.join(dir, "new"), { recursive: true });
  assert.deepEqual(snap(dir), { ...made, "frames/clip-7-a.jpg": "old 7", "notes.txt": "mine" });
});

// What writes a run's files looks as well: what it would write over is told
// by its name alone, and ffmpeg is given that name for a while.
test("nothing is written, by ffmpeg either, through a part folder's name that something else has taken", { skip: process.platform === "win32" && "links need rights on Windows" }, async () => {
  const { run: ffmpeg, writePicture } = require("../src/ffmpeg");
  for (const link of [true, false]) {
    const base = tmp();
    const other = path.join(base, "other");
    write(other, { ...ALIKE, "sheet.png": "their sheet" });
    const run = out.begin(path.join(base, "film"));
    fs.writeFileSync(run.out("film.mp4"), "new film");
    fs.renameSync(run.part, path.join(base, "moved"));
    if (link) fs.symlinkSync(other, run.part);
    else fs.renameSync(other, run.part);
    const said = `${path.basename(run.part)}, a folder a run made in ${base}, is not there any more, or something else stands in its place, so nothing is moved or removed through that name; it is ${path.join(base, "moved")} now`;
    const film = path.join(run.part, "film.mp4");
    assert.throws(() => run.out("film.mp4"), { message: said });
    assert.throws(() => out.save(film, "new"), { message: said });
    assert.throws(() => out.copyPlain(path.join(base, "moved"), path.join(run.part, "brand")), { message: said });
    const picture = ["-f", "lavfi", "-i", "color=c=black:s=16x16", "-frames:v", "1"];
    assert.equal((await ffmpeg([...picture, film])).stderr, said);
    await assert.rejects(writePicture(picture, path.join(run.part, "sheet.png"), "drawing the sheet"), { message: said });
    run.discard();
    assert.deepEqual(out.aftermath(), [`${path.join(base, "film")} was not made`, said]);
    whole(run.part, { ...ALIKE, "sheet.png": "their sheet" }, "after the run");
  }
});

test("a picture is cleared to be made anew in the run's own part folder, whatever has that folder's name at that step", { skip: !LINUX && "elsewhere a step goes by the name" }, async (t) => {
  const { available, writePicture } = require("../src/ffmpeg");
  if (!available()) return t.skip("ffmpeg not found");
  for (const link of [true, false]) {
    for (let nth = 0, calls = 0; nth <= calls; nth++) {
      const base = tmp();
      const other = path.join(base, "other");
      write(other, { "sheet.png": "their sheet" });
      const run = out.begin(path.join(base, "film"));
      const r = await takesPlace({ at: run.part, other, link, nth }, () => writePicture(["-f", "lavfi", "-i", "color=c=black:s=16x16", "-frames:v", "1"], path.join(run.part, "sheet.png"), "drawing the sheet"));
      if (!nth) calls = r.calls;
      run.discard();
      whole(r.where, { "sheet.png": "their sheet" }, `${link ? "a link" : "a folder"} at call ${nth} of ${calls}: ${r.err}`);
    }
  }
  out.aftermath();
});

// The look at the folder is right before ffmpeg starts, and ffmpeg opens its
// file a moment later: a stand-in gives the name to the other folder right
// then, and starts the real one, which ends with 0 there since ffmpeg 8.
test("ffmpeg writes over no file where something else takes the part folder's name as it starts", { skip: process.platform === "win32" && "a shell script" }, async (t) => {
  const { available, writePicture } = require("../src/ffmpeg");
  if (!available()) return t.skip("ffmpeg not found");
  const set = process.env.LAUNCH_FILM_FFMPEG;
  for (const link of [true, false]) {
    const base = tmp();
    const other = path.join(base, "other");
    write(other, { "sheet.png": "their sheet" });
    const run = out.begin(path.join(base, "film"));
    const file = path.join(run.part, "sheet.png");
    const stand = path.join(base, "ffmpeg");
    fs.writeFileSync(stand, `#!/bin/sh\ncase "$*" in *"-update 1"*) mv "${run.part}" "${base}/moved"; ${link ? "ln -s" : "mv"} "${other}" "${run.part}";; esac\nexec "${set || "ffmpeg"}" "$@"\n`, { mode: 0o755 });
    process.env.LAUNCH_FILM_FFMPEG = stand;
    try {
      await assert.rejects(writePicture(["-f", "lavfi", "-i", "color=c=black:s=16x16", "-frames:v", "1"], file, "drawing the sheet"), (err) => err.message.startsWith(`drawing the sheet: ffmpeg failed: File '${file}' already exists. Exiting.`));
    } finally {
      if (set === undefined) delete process.env.LAUNCH_FILM_FFMPEG;
      else process.env.LAUNCH_FILM_FFMPEG = set;
    }
    run.discard();
    out.aftermath();
    whole(run.part, { "sheet.png": "their sheet" }, link ? "a link" : "a folder");
  }
});

// TMPDIR can name a folder in which others may change names too. /tmp is
// none, as with its sticky bit each changes only their own.
test("a temp folder where others may change names is held and marked as a part folder is, so something else under its name stays whole", { skip: process.platform === "win32" && "links need rights on Windows" }, () => {
  const was = process.env.TMPDIR;
  const temp = path.join(tmp(), "team");
  fs.mkdirSync(temp);
  fs.chmodSync(temp, 0o777);
  process.env.TMPDIR = temp;
  try {
    for (const link of [true, false]) {
      const prefix = `launch-film-${link ? "one" : "two"}-`;
      // Of two that killed runs left, the one with their mark goes.
      const [marked, bare] = ["aB3dE6", "Zz9Yy8"].map((end) => path.join(temp, `${prefix}4194000-${end}`));
      write(marked, OTHER);
      mark(marked);
      write(bare, ALIKE);
      const dir = out.tempDir(prefix);
      assert.deepEqual([path.dirname(dir), fs.readdirSync(dir), fs.statSync(dir).mode & 0o777, fs.existsSync(marked)], [temp, [MARK], 0o700, false]);
      whole(bare, ALIKE, "with no mark");
      out.save(path.join(dir, "index.html"), "a page");
      fs.renameSync(dir, path.join(temp, "moved"));
      if (link) fs.symlinkSync(bare, dir);
      else fs.renameSync(bare, dir);
      const said = `${path.basename(dir)}, a folder a run made in ${temp}, is not there any more, or something else stands in its place, so nothing is moved or removed through that name; it is ${path.join(temp, "moved")} now`;
      assert.throws(() => out.save(path.join(dir, "film.mp4"), "a film"), { message: said });
      out.release(dir);
      assert.deepEqual(out.noticed(), [said]);
      whole(dir, ALIKE, "after the run");
      // One that keeps its name goes, with all there is in it.
      const next = out.tempDir(prefix);
      write(next, OTHER);
      out.release(next);
      assert.equal(fs.existsSync(next), false);
      fs.rmSync(path.join(temp, "moved"), { recursive: true });
    }
  } finally {
    if (was === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = was;
  }
});

test("a run stopped once something else has its part folder's name leaves that whole, and says where its own folder is", { skip: noSignals }, async () => {
  for (const link of [true, false]) {
    const base = tmp();
    const dir = path.join(base, "film");
    const other = path.join(base, "other");
    write(dir, EARLIER);
    write(other, ALIKE);
    const r = runner(dir, "plain");
    await r.ready;
    const part = path.join(dir, fs.readdirSync(dir).find((name) => name.startsWith(".launch-film-part-")));
    fs.renameSync(part, path.join(dir, "moved"));
    if (link) fs.symlinkSync(other, part);
    else fs.renameSync(other, part);
    r.child.kill("SIGTERM");
    const { signal, stderr } = await r.ended;
    assert.deepEqual([signal, stderr], ["SIGTERM", `launch-film: stopped, so ${dir} is as it was and ${path.basename(part)}, a folder a run made in ${dir}, is not there any more, or something else stands in its place, so nothing is moved or removed through that name; it is ${path.join(dir, "moved")} now\n`]);
    whole(part, ALIKE, "after the stop");
    whole(dir, EARLIER, "after the stop");
  }
});

// A later run has no numbers of the folder a killed run left, and knows it by
// the mark in it: the folder's own number, written as it was made.
test("a later run clears a killed run's part folder by the mark in it, so a folder of another kind with such a name stays whole, and so does one that has the name since", { skip: process.platform === "win32" && "links need rights on Windows" }, async () => {
  const well = (dir) => out.within(dir, async (run) => make(run));
  const base = tmp();
  const left = (dir, number) => path.join(dir, `.launch-film-part-4194000-${number}`);
  // Old and this user's alone, with no mark, as 0.4.0 left one too, or with
  // the mark of another folder.
  const dir = path.join(base, "film");
  for (const [number, more] of [["aaaaaaaa", {}], ["bbbbbbbb", { [MARK]: String(fs.lstatSync(base, { bigint: true }).ino) }]]) {
    const at = left(dir, number);
    fs.mkdirSync(at, { recursive: true, mode: 0o700 });
    write(at, { ...ALIKE, ...more });
    age(at);
  }
  await well(dir);
  for (const number of ["aaaaaaaa", "bbbbbbbb"]) whole(left(dir, number), ALIKE, number);
  assert.deepEqual(out.noticed(), []);
  let n = 0;
  for (const kept of [false, true]) {
    for (const [link, looks] of WAYS) {
      for (let nth = 0, calls = 0; nth <= calls; nth++) {
        const film = path.join(base, String(n++), "film");
        const at = left(film, "0badc0de");
        const files = looks || LINUX ? ALIKE : OTHER;
        write(at, { "film.mp4": "half a film", ...(kept ? { ".old/notes.txt": "earlier" } : {}) });
        mark(at);
        age(at);
        const other = path.join(path.dirname(film), "other");
        write(other, files);
        age(other);
        const r = await takesPlace({ at, other, link, looks, nth }, () => well(film));
        if (!nth) calls = r.calls;
        const why = `${link ? "a link" : "a folder"} at ${looks ? "look" : "call"} ${nth} of ${calls}`;
        assert.equal(r.err, null, why);
        whole(r.where, files, why);
        whole(film, { "film.mp4": "new film", "brand/brand.json": "new kit" }, why);
        out.noticed();
        fs.rmSync(path.dirname(film), { recursive: true });
      }
    }
  }
});

test("an earlier file the user made read-only is refused by name before anything moves", { skip: (process.platform === "win32" || process.getuid() === 0) && "a file its user may not write" }, async () => {
  const dir = tmp();
  write(dir, EARLIER);
  fs.chmodSync(path.join(dir, "frames", "clip-1-a.jpg"), 0o444);
  const before = snap(dir);
  const err = await out.within(dir, async (run) => make(run)).catch((e) => e);
  const file = path.join(dir, "frames", "clip-1-a.jpg");
  assert.equal(err.message, `could not put the new files in ${dir}: ${file} may not be written (EACCES), so it was not replaced: make it writable or remove it, and run again. ${dir} is as it was.`);
  assert.deepEqual(snap(dir), before);
  assert.equal(fs.statSync(file).mode & 0o777, 0o444);
  // A link there is replaced, whatever it leads to, and what it leads to is left.
  const other = tmp();
  const theirs = path.join(tmp(), "theirs.txt");
  fs.writeFileSync(theirs, "the user's own");
  fs.chmodSync(theirs, 0o444);
  fs.symlinkSync(theirs, path.join(other, "CHECK.md"));
  await out.within(other, async (run) => fs.writeFileSync(run.out("CHECK.md"), "a check"));
  assert.deepEqual(snap(other), { "CHECK.md": "a check" });
  assert.equal(fs.readFileSync(theirs, "utf8"), "the user's own");
});

// A folder the run adds its files to, or moves aside whole, that the user
// may not write in was said to be held open by another program, named by
// the run's own lock in it, and the user was told to close a file.
test("a folder the user may not write in is named as that, before a run's work and at its commit", { skip: (process.platform === "win32" || process.getuid() === 0) && "a folder its user may not write in" }, async () => {
  for (const name of ["frames", "brand"]) {
    const dir = tmp();
    write(dir, EARLIER);
    const folder = path.join(dir, name);
    fs.chmodSync(folder, 0o555);
    try {
      const before = snap(dir);
      assert.equal(out.heldBackIn(dir, ["film.mp4", `${name}/`]), `${folder} may not be written in (EACCES), so the run would not change it: make it writable, and run again`);
      const err = await out.within(dir, async (run) => make(run)).catch((e) => e);
      assert.equal(err.message, `could not put the new files in ${dir}: ${folder} may not be written in (EACCES): make it writable, and run again. ${dir} is as it was.`, name);
      assert.deepEqual(snap(dir), before, name);
    } finally {
      fs.chmodSync(folder, 0o755);
    }
  }
  // Another reason the system gives for a move is said in its words.
  const dir = tmp();
  write(dir, EARLIER);
  const before = snap(dir);
  const real = fs.renameSync;
  let refused = false;
  fs.renameSync = (from, to) => {
    if (!refused && named(to) === path.join(dir, "film.mp4")) {
      refused = true;
      throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`), { code: "EPERM" });
    }
    return real(from, to);
  };
  try {
    const err = await out.within(dir, async (run) => make(run)).catch((e) => e);
    assert.equal(err.message, `could not put the new files in ${dir}: ${path.join(dir, "film.mp4")}: operation not permitted (EPERM). ${dir} is as it was.`);
  } finally {
    fs.renameSync = real;
  }
  assert.deepEqual(snap(dir), before);
});

// On Windows a file another program holds open, as a virus scanner may, is
// not moved: there the refusal says to close it.
test("on Windows a file another program holds open is said to be, with what to do", () => {
  const dir = tmp();
  write(dir, { "film.mp4": "old film" });
  const script = `
const fs = require("fs");
const path = require("path");
Object.defineProperty(process, "platform", { value: "win32" });
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const dir = process.argv[1];
const real = fs.renameSync;
fs.renameSync = (from, to) => {
  if (from === path.join(dir, "film.mp4")) throw Object.assign(new Error("EBUSY: resource busy or locked, rename"), { code: "EBUSY" });
  return real(from, to);
};
out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film")).then(() => process.stdout.write("put in"), (err) => process.stdout.write(err.message));
`;
  const r = spawnSync(process.execPath, ["-e", script, dir], { encoding: "utf8", timeout: 20_000 });
  assert.equal(r.stdout, `could not put the new files in ${dir}: ${path.join(dir, "film.mp4")} is held open by another program, or may not be changed (EBUSY). ${dir} is as it was; close the file and run again.`, r.stderr);
  assert.deepEqual(snap(dir), { "film.mp4": "old film" });
});

// makersmcp's worker copies an earlier job's files into a new job's folder
// as its own, and the job's user may read them and not write them, while
// it may write in the folder. A render there was refused as if the user had
// made its earlier film read-only, once every clip had rendered.
test("an earlier file of another user's that this user may not write is replaced, as the folder allows", { skip: (process.platform === "win32" || process.getuid() === 0) && "a file its user may not write" }, () => {
  const dir = tmp();
  write(dir, { "film.mp4": "the earlier job's film", "film.timeline.json": "{}", "notes.txt": "mine" });
  for (const name of ["film.mp4", "film.timeline.json"]) fs.chmodSync(path.join(dir, name), 0o444);
  // In a process of its own, where lstat calls the earlier film and timeline
  // another user's: before the run, and as its files are put in.
  const script = `
const fs = require("fs");
const path = require("path");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const dir = process.argv[1];
const theirs = new Set(["film.mp4", "film.timeline.json"].map((name) => path.join(dir, name)));
const real = fs.lstatSync;
fs.lstatSync = (at, ...rest) => {
  const s = real(at, ...rest);
  if (s && theirs.has(at)) s.uid += 1;
  return s;
};
process.stdout.write(String(out.heldBackIn(dir, ["film.mp4", "film.timeline.json"])));
out.within(dir, async (run) => {
  fs.writeFileSync(run.out("film.mp4"), "the new film");
  fs.writeFileSync(run.out("film.timeline.json"), "[]");
}).then(() => process.stdout.write(" put in"), (err) => {
  process.stdout.write(" " + err.message);
  process.exitCode = 1;
});
`;
  const r = spawnSync(process.execPath, ["-e", script, dir], { encoding: "utf8", timeout: 20_000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, "null put in");
  assert.deepEqual(snap(dir), { "film.mp4": "the new film", "film.timeline.json": "[]", "notes.txt": "mine" });
  // One of this user's own is still refused, before the run and as its
  // files are put in.
  fs.chmodSync(path.join(dir, "film.mp4"), 0o444);
  assert.equal(out.heldBackIn(dir, ["film.timeline.json", "film.mp4"]),
    `${path.join(dir, "film.mp4")} may not be written (EACCES), so the run would not replace it: make it writable or remove it, and run again`);
});

// In a folder with the sticky bit, as /tmp has, a file of another user's is
// moved by its owner alone: the commit failed at the move, once all the work
// was done, and told the user to close the file. Here lstat calls the film
// another user's, and stat the folder another user's with the sticky bit.
test("an earlier file of another user's in a folder with the sticky bit is refused before the run's work and at its commit", { skip: process.platform === "win32" && "no users to tell apart" }, (t) => {
  if (process.getuid() === 0) return t.skip("root may move any file");
  const dir = tmp();
  write(dir, { "film.mp4": "their film", "notes.txt": "mine" });
  const script = `
const fs = require("fs");
const path = require("path");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const dir = process.argv[1];
const lstat = fs.lstatSync;
fs.lstatSync = (at, ...rest) => {
  const s = lstat(at, ...rest);
  if (s && at === path.join(dir, "film.mp4")) s.uid += 1;
  return s;
};
const stat = fs.statSync;
fs.statSync = (at, ...rest) => {
  const s = stat(at, ...rest);
  if (s && at === dir && typeof s.mode === "number") {
    s.mode |= 0o1000;
    s.uid += 1;
  }
  return s;
};
process.stdout.write(out.heldBackIn(dir, ["film.mp4"]) + "\\n");
out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "the new film")).then(() => process.stdout.write("put in"), (err) => process.stdout.write(err.message));
`;
  const r = spawnSync(process.execPath, ["-e", script, dir], { encoding: "utf8", timeout: 20_000 });
  const theirs = `${path.join(dir, "film.mp4")} is another user's file in a folder with the sticky bit`;
  const instead = "have that user remove it, or write the new files in another folder, and run again";
  assert.equal(r.stdout, `${theirs}, so the run would not replace it: ${instead}\ncould not put the new files in ${dir}: ${theirs}, so it was not replaced: ${instead}. ${dir} is as it was.`, r.stderr);
  assert.deepEqual(snap(dir), { "film.mp4": "their film", "notes.txt": "mine" });
});

// The look before a run's work threw Node's own error for a folder this
// user may not search, or a loop of links: what it cannot reach is left to
// the run, which says why in its own words as it begins.
test("what the look before a run's work cannot reach is left to the run", { skip: process.platform === "win32" && "links and modes" }, async () => {
  const loop = path.join(tmp(), "loop");
  fs.symlinkSync(loop, loop);
  assert.equal(out.heldBackIn(loop, ["film.mp4"]), null);
  if (process.getuid() === 0) return;
  const locked = tmp();
  fs.chmodSync(locked, 0o600);
  try {
    assert.equal(out.heldBackIn(locked, ["film.mp4", "film.timeline.json"]), null);
    await assert.rejects(out.within(locked, async () => {}), { message: `cannot write in ${locked}: permission denied (EACCES)` });
  } finally {
    fs.chmodSync(locked, 0o755);
  }
});

test("a commit waits for a run that holds the folder, and takes over from one that is gone", async () => {
  const dir = tmp();
  write(dir, { "film.mp4": "old film" });
  // Held by a process that has ended: taken over at once.
  const gone = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  write(dir, { [`${out.LOCK}/pid`]: gone });
  await out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film"));
  assert.deepEqual(snap(dir), { "film.mp4": "new film" });
  // Held by a process that runs: the commit waits for it to let go, which it
  // writes down first.
  const letGo = path.join(tmp(), "let-go");
  const holder = spawn(process.execPath, ["-e", `
const fs = require("fs");
fs.mkdirSync(process.argv[1]);
fs.writeFileSync(process.argv[1] + "/pid", String(process.pid));
process.stdout.write("held");
setTimeout(() => { fs.writeFileSync(process.argv[2], "let go"); fs.rmSync(process.argv[1], { recursive: true }); process.exit(0); }, 1200);`, path.join(dir, out.LOCK), letGo], { stdio: ["ignore", "pipe", "ignore"] });
  await new Promise((resolve) => holder.stdout.once("data", resolve));
  await out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "newer film"));
  assert.ok(fs.existsSync(letGo), "the commit waited");
  assert.deepEqual(snap(dir), { "film.mp4": "newer film" });
});

// A lock as a process killed outright leaves it: holding `pid`, made `age`
// ms ago.
function leftLock(dir, pid, age = 0) {
  write(dir, { [`${out.LOCK}/pid`]: String(pid) });
  const when = (Date.now() - age) / 1000;
  fs.utimesSync(path.join(dir, out.LOCK), when, when);
}

test("a lock whose pid is in use again is taken over: this process's own, a process started after it, or a lock a minute old", async (t) => {
  const quick = async (dir, what) => {
    const started = Date.now();
    await out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film"));
    assert.ok(Date.now() - started < 2000, `${what}: waited ${Date.now() - started} ms`);
    assert.deepEqual(snap(dir), { "film.mp4": "new film" }, what);
  };
  // In a container every run can have the same pid.
  let dir = tmp();
  write(dir, { "film.mp4": "old film" });
  leftLock(dir, process.pid);
  await quick(dir, "this process's pid");
  // Its pid is that of a process that runs and started before it, but no
  // commit takes a minute: the clock is moved on past that.
  dir = tmp();
  write(dir, { "film.mp4": "old film" });
  leftLock(dir, process.ppid);
  const now = Date.now;
  Date.now = () => now() + 61 * 1000;
  try {
    await quick(dir, "a lock a minute old");
  } finally {
    Date.now = now;
  }
  if (!fs.existsSync("/proc/self/stat")) return t.skip("no /proc to tell when a process started");
  // A process started after the lock was made has the pid now.
  const later = spawn(process.execPath, ["-e", WAITS], { stdio: "ignore" });
  try {
    dir = tmp();
    write(dir, { "film.mp4": "old film" });
    leftLock(dir, later.pid, 30 * 1000);
    await quick(dir, "a process started after the lock");
  } finally {
    later.kill("SIGKILL");
  }
});

test("a lock another run may still hold is waited for, and the refusal names it", async () => {
  // The test runner started before the lock was made, and runs.
  const dir = tmp();
  write(dir, { "film.mp4": "old film" });
  leftLock(dir, process.ppid);
  const lock = path.join(dir, out.LOCK);
  const err = await out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film")).catch((e) => e);
  assert.equal(err.message, `could not put the new files in ${dir}: another launch-film run has been putting its files in ${dir} for 10 s. ` +
    `If no other launch-film run is at work there, remove ${lock} and run again. ${dir} is as it was.`);
  assert.deepEqual(snap(dir), { "film.mp4": "old film", [`${out.LOCK}/`]: "folder", [`${out.LOCK}/pid`]: String(process.ppid) });
});

test("a lock left by a run that is gone but cannot be moved aside is waited for and refused, not tried again and again", () => {
  // As another user's lock in a folder with the sticky bit: renaming it is
  // refused. The clock runs fast after a while, so the wait ends soon; a
  // run that tried again at once forever never reached the wait.
  const dir = tmp();
  write(dir, { "film.mp4": "old film", [`${out.LOCK}/pid`]: "4194000" });
  const script = `
const fs = require("fs");
const path = require("path");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const real = fs.renameSync;
fs.renameSync = (from, to) => {
  if (path.basename(from) === out.LOCK) throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
  return real(from, to);
};
const now = Date.now;
let calls = 0;
Date.now = () => now() + (++calls > 200 ? 11000 : 0);
out.within(process.argv[1], async (run) => fs.writeFileSync(run.out("film.mp4"), "new film"))
  .then(() => process.stdout.write("committed"), (err) => process.stdout.write(err.message + "\\n" + JSON.stringify(out.aftermath())));
`;
  const r = spawnSync(process.execPath, ["-e", script, dir], { encoding: "utf8", timeout: 20_000 });
  assert.equal(r.signal, null, "it ended on its own");
  const lock = path.join(dir, out.LOCK);
  // A stop that comes while it waits says which folder is as it was too.
  assert.equal(r.stdout, `could not put the new files in ${dir}: ${lock} was left by a launch-film run that is gone and cannot be moved aside (EPERM). Remove it and run again. ${dir} is as it was.\n` +
    JSON.stringify([`${dir} is as it was`]));
  assert.deepEqual(snap(dir), { "film.mp4": "old film", [`${out.LOCK}/`]: "folder", [`${out.LOCK}/pid`]: "4194000" });
});

test("a lock that cannot get its pid, as on a full disk, is not left", async () => {
  const dir = tmp();
  write(dir, EARLIER);
  const before = snap(dir);
  const real = fs.writeFileSync;
  fs.writeFileSync = (file, ...rest) => {
    if (named(file).endsWith(path.join(out.LOCK, "pid"))) throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    return real(file, ...rest);
  };
  try {
    await assert.rejects(out.within(dir, async (run) => make(run)), new RegExp(`no space left on device \\(ENOSPC\\)\\. ${escape(dir)} is as it was\\.$`));
  } finally {
    fs.writeFileSync = real;
  }
  assert.deepEqual(snap(dir), before);
});

test("a run that adds its files to a folder already there takes turns with a run that holds that folder", async () => {
  // frames/ is there: a frames run on its own holds frames/'s lock, and the
  // one-go command adds its frames to it.
  const dir = tmp();
  write(dir, { "film.mp4": "old film", "frames/clip-1-a.jpg": "old 1" });
  const holder = spawn(process.execPath, ["-e", `
const fs = require("fs");
fs.mkdirSync(process.argv[1]);
fs.writeFileSync(process.argv[1] + "/pid", String(process.pid));
process.stdout.write("held");
setTimeout(() => { fs.rmSync(process.argv[1], { recursive: true }); process.exit(0); }, 700);`, path.join(dir, "frames", out.LOCK)], { stdio: ["ignore", "pipe", "ignore"] });
  await new Promise((resolve) => holder.stdout.once("data", resolve));
  const started = Date.now();
  await out.within(dir, async (run) => {
    fs.writeFileSync(run.out("film.mp4"), "new film");
    fs.mkdirSync(run.out("frames"));
    fs.writeFileSync(path.join(run.part, "frames", "clip-1-a.jpg"), "new 1");
  });
  assert.ok(Date.now() - started >= 400, `waited ${Date.now() - started} ms`);
  assert.deepEqual(snap(dir), { "film.mp4": "new film", "frames/": "folder", "frames/clip-1-a.jpg": "new 1" });
});

// As a disk mounted at frames/ is. Only root mounts one, so the looks at the
// folder say here that it is on another disk, and a move between the two is
// refused as the system refuses one between disks.
test("a folder on another disk in the folder a run writes to takes the new files", { skip: process.platform === "win32" && "no numbers of disks to tell apart" }, async (t) => {
  const dir = tmp();
  const frames = path.join(dir, "frames");
  write(dir, { "film.mp4": "old film", "frames/clip-1-a.jpg": "old 1", "frames/clip-7-a.jpg": "old 7" });
  const there = (at) => named(at).startsWith(frames);
  const { statSync, renameSync } = fs;
  t.mock.method(fs, "statSync", (at, ...rest) => {
    const s = statSync(at, ...rest);
    if (s && there(at)) s.dev += typeof s.dev === "bigint" ? 1n : 1;
    return s;
  });
  let across = 0;
  t.mock.method(fs, "renameSync", (from, to) => {
    if (there(from) === there(to)) return renameSync(from, to);
    across++;
    throw Object.assign(new Error(`EXDEV: cross-device link not permitted, rename '${from}' -> '${to}'`), { code: "EXDEV" });
  });
  // The one-go command: the frames run inside the film's run.
  await out.within(dir, async (run) => {
    fs.writeFileSync(run.out("film.mp4"), "new film");
    await out.within(path.join(run.part, "frames"), async (r) => fs.writeFileSync(r.out("clip-1-a.jpg"), "new 1"));
  });
  assert.deepEqual(snap(dir), { "film.mp4": "new film", "frames/": "folder", "frames/clip-1-a.jpg": "new 1", "frames/clip-7-a.jpg": "old 7" });
  // One that fails there leaves both folders as they were.
  const before = snap(dir);
  await assert.rejects(out.within(dir, async (run) => {
    await out.within(path.join(run.part, "frames"), async (r) => fs.writeFileSync(r.out("clip-1-a.jpg"), "newer 1"));
    fs.writeFileSync(run.out("film.mp4"), "newer film");
    // The film cannot go in: a folder is where it goes.
    fs.renameSync(path.join(dir, "film.mp4"), path.join(dir, "film.old"));
    fs.mkdirSync(path.join(dir, "film.mp4"));
  }), /a folder is where this run puts a file/);
  fs.rmdirSync(path.join(dir, "film.mp4"));
  fs.renameSync(path.join(dir, "film.old"), path.join(dir, "film.mp4"));
  assert.deepEqual(snap(dir), before);
  assert.equal(across, 0, "no move goes from one disk to the other");
});

test("on Windows a new folder is put in place when another program lets go of it in a moment", () => {
  // Windows refuses to move a folder while a virus scanner looks at a new
  // file in it; the scanner lets go in a moment.
  const base = tmp();
  const script = `
const fs = require("fs");
const path = require("path");
Object.defineProperty(process, "platform", { value: "win32" });
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const dir = path.join(process.argv[1], "film");
const real = fs.renameSync;
let refused = 0;
fs.renameSync = (from, to) => {
  if (to === dir && refused < 2) {
    refused++;
    throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
  }
  return real(from, to);
};
out.within(dir, async (run) => fs.writeFileSync(run.out("film.mp4"), "new film"))
  .then(() => process.stdout.write("put in place after " + refused + " refusals"), (err) => process.stdout.write("failed: " + err.message));
`;
  const r = spawnSync(process.execPath, ["-e", script, base], { encoding: "utf8", timeout: 20_000 });
  assert.equal(r.stdout, "put in place after 2 refusals", r.stderr);
  assert.deepEqual(snap(base), { "film/": "folder", "film/film.mp4": "new film" });
});

// The socket folders a stand-in Chrome made with the temp folder `temp`: on
// Linux in its profile there, which is the TMPDIR it is given (chrome.js,
// tempOf), and elsewhere in `temp` itself.
function socketFolders(temp) {
  const dirs = process.platform === "linux" ? fs.readdirSync(temp).filter((n) => n.startsWith("launch-film-chrome-")).map((n) => path.join(temp, n)) : [temp];
  return dirs.flatMap((dir) => fs.readdirSync(dir)).filter((n) => n.startsWith("com.google.Chrome."));
}

test("a stop removes the socket folder Chrome links from its profile", { skip: noSignals || noChromeHere }, async () => {
  // A stand-in Chrome that makes its socket folder in its TMPDIR, as Chrome
  // does, and lets SIGTERM go, so the stop has to kill it.
  const temp = shortTmp();
  const bin = tmp();
  const fake = path.join(bin, "chrome");
  fs.writeFileSync(fake, `#!/bin/sh
trap '' TERM INT HUP
for a in "$@"; do case "$a" in --user-data-dir=*) profile="\${a#--user-data-dir=}";; esac; done
sock=$(mktemp -d "$TMPDIR/com.google.Chrome.XXXXXX")
: > "$sock/SingletonSocket"
ln -s "$sock/SingletonSocket" "$profile/SingletonSocket"
i=0
while [ "$i" -lt 60 ]; do sleep 1; i=$((i + 1)); done
`, { mode: 0o755 });
  const script = `
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const { launch } = require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))});
out.listen();
launch({ W: 100, H: 100 }).catch(() => {});
`;
  const child = spawn(process.execPath, ["-e", script], { stdio: "ignore", env: { ...process.env, TMPDIR: temp, LAUNCH_FILM_CHROME: fake } });
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve(signal)));
  for (let i = 0; i < 500 && !(socketFolders(temp).length && fs.readdirSync(temp).some((n) => n.startsWith("launch-film-chrome-") && fs.existsSync(path.join(temp, n, "SingletonSocket")))); i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(socketFolders(temp).length, 1, "the stand-in made its socket folder");
  child.kill("SIGTERM");
  assert.equal(await ended, "SIGTERM");
  assert.deepEqual(fs.readdirSync(temp), [], "neither the profile nor the socket folder is left");
});

// A stand-in Chrome in Node that answers every call on the DevTools pipe and
// makes its socket folder in its TMPDIR, linked from its profile, as
// Chrome does. "helper": it starts a helper that names the profile in its
// command line, as Chrome's helpers do, lets SIGTERM go and writes into the
// profile; its pid is saved in the file STAND_IN_PID. "closing": on Ctrl-C it
// starts to close, its link going first, and then lingers until it is
// killed. "fetching": it makes in its TMPDIR the folders a Chrome with
// network access fetches a component into in its first seconds, one of them
// with what it fetched, writes that TMPDIR in the file STAND_IN_SAW, and
// quits when it is asked to close, leaving them, as Chrome does when it is
// asked before the fetch is done. As Chrome does, it ends as it starts where
// the folder it makes for its socket does not have mode 700.
function standInChrome(dir) {
  const file = path.join(dir, "chrome");
  fs.writeFileSync(file, `#!${process.execPath}
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const profile = process.argv.find((a) => a.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);
const sock = fs.mkdtempSync(path.join(process.env.TMPDIR, "com.google.Chrome."));
const mode = fs.statSync(sock).mode & 0o777;
if (process.platform !== "win32" && mode !== 0o700) {
  process.stderr.write("FATAL:process_singleton_posix.cc: Temp directory mode is not 700: " + mode.toString(8) + "\\n");
  process.exit(133);
}
fs.writeFileSync(path.join(sock, "SingletonSocket"), "");
fs.symlinkSync(path.join(sock, "SingletonSocket"), path.join(profile, "SingletonSocket"));
if (process.env.STAND_IN === "helper") {
  const write = 'process.on("SIGTERM", () => {}); const fs = require("fs"); setInterval(() => { try { fs.mkdirSync(process.argv[1] + "/Default", { recursive: true }); fs.writeFileSync(process.argv[1] + "/Default/state", "on"); } catch {} }, 5); ${WAITS}';
  const helper = spawn(process.execPath, ["-e", write, profile, "--user-data-dir=" + profile], { stdio: "ignore" });
  ${SAVES_PID}
  savePid(process.env.STAND_IN_PID, helper.pid);
}
if (process.env.STAND_IN === "closing") {
  process.on("SIGINT", () => fs.rmSync(path.join(profile, "SingletonSocket"), { force: true }));
  process.on("SIGTERM", () => {});
}
if (process.env.STAND_IN === "fetching") {
  fs.writeFileSync(process.env.STAND_IN_SAW, process.env.TMPDIR);
  const fetched = fs.mkdtempSync(path.join(process.env.TMPDIR, "com.google.Chrome.chrome_chrome_url_fetcher_."));
  fs.writeFileSync(path.join(fetched, "decoded_xz"), "half a component");
  fs.writeFileSync(path.join(fetched, "x".repeat(255)), "half of another");
  fs.mkdtempSync(path.join(process.env.TMPDIR, "com.google.Chrome.chrome_chrome_Unpacker_BeginUnzipping."));
}
// A page it is sent to goes through the proxy it is given, as Chrome's
// pages do: the Chrome that reads a site is not used unless its requests
// come there (chrome.js, launch).
const proxy = (process.argv.find((a) => a.startsWith("--proxy-server=")) || "").slice("--proxy-server=".length);
let buf = "";
fs.createReadStream("", { fd: 3 }).on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\0")) >= 0; buf = buf.slice(i + 1)) {
    const { id, method, params } = JSON.parse(buf.slice(0, i));
    const answer = () => fs.writeSync(4, JSON.stringify({ id, result: {} }) + "\\0");
    if (method === "Page.navigate" && /^http:/.test(params.url) && proxy) {
      const at = new URL(proxy);
      require("http").get({ host: at.hostname, port: at.port, path: params.url, headers: { host: new URL(params.url).host } }, (res) => res.resume().on("end", answer)).on("error", answer);
      continue;
    }
    answer();
    if (method === "Browser.close" && process.env.STAND_IN === "fetching") process.exit(0);
  }
});
${WAITS}
`, { mode: 0o755 });
  return file;
}

// A process that starts Chrome as a render does, says "up" once Chrome
// answers, and then fails ("fails") or waits for a signal.
const STARTS_CHROME = `
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const { launch } = require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))});
out.listen();
launch({ W: 100, H: 100 }).then(() => {
  process.stdout.write("up");
  if (process.argv[1] === "fails") setTimeout(() => out.exit(1), 100);
});
${WAITS}
`;

test("a failed run ends the Chrome helpers that still write in its profile before the profile goes", { skip: (process.platform !== "linux" && "/proc tells which processes use a profile") || noChromeHere }, async () => {
  const temp = shortTmp();
  const pidFile = path.join(tmp(), "helper.pid");
  const env = { ...process.env, TMPDIR: temp, LAUNCH_FILM_CHROME: standInChrome(tmp()), STAND_IN: "helper", STAND_IN_PID: pidFile };
  const r = spawnSync(process.execPath, ["-e", STARTS_CHROME, "fails"], { encoding: "utf8", timeout: 20_000, env });
  const helper = await pidIn(pidFile);
  try {
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stdout, "up");
    // Had the helper lived on, it would have made the profile again.
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual(fs.readdirSync(temp), [], "neither the profile nor the socket folder is left");
    assert.ok(await gone(helper), "the helper is gone");
  } finally {
    end(helper);
  }
});

// Chrome's helpers have a process open files for them, the broker, whose
// command line names its type alone. After Ctrl-\, which reaches it too, it
// went on for 5 s once the browser and its helpers were gone. After
// easybrandkit's test/kit-pages.test.js.
test("a broker, which names no profile, goes with its Chrome once its helper has ended, and one whose helper runs, or in another process group, stays", { skip: (process.platform !== "linux" && "/proc tells whose a broker is") || noChromeHere }, async (t) => {
  const dir = tmp();
  const pids = {};
  t.after(() => Object.values(pids).forEach((pid) => end(pid)));
  const broker = ["-e", WAITS, "--", "--type=broker"];
  const kept = path.join(dir, "kept.pid");
  const helper = spawn(process.execPath, ["-e", `${SAVES_PID}\nsavePid(${JSON.stringify(kept)}, require("child_process").spawn(process.execPath, ${JSON.stringify(broker)}, { stdio: "ignore" }).pid); ${WAITS}`, "--", "--type=gpu-process"], { stdio: "ignore" });
  pids["another Chrome's helper"] = helper.pid;
  pids["a broker of another process group"] = spawn(process.execPath, broker, { stdio: "ignore", detached: true }).pid;
  pids["the broker of a helper that runs"] = await pidIn(kept);
  // A Chrome that is gone and left its broker, as one that Ctrl-\ ended does.
  const left = path.join(dir, "left.pid");
  spawnSync(process.execPath, ["-e", `${SAVES_PID}\nconst left = require("child_process").spawn(process.execPath, ${JSON.stringify(broker)}, { stdio: "ignore" }); savePid(${JSON.stringify(left)}, left.pid); left.unref();`], { stdio: "ignore" });
  const its = await pidIn(left);
  try {
    out.closeProfile(tmp());
    assert.equal(alive(its), false, "the broker of a Chrome that has ended");
  } finally {
    end(its);
  }
  for (const [name, pid] of Object.entries(pids)) assert.equal(alive(pid), true, name);
});

// After Ctrl-\\ to a terminal's whole group the crash handler of a Chrome held a
// helper of it to write a report, and with it, now and then for good, the rest of
// that Chrome. It names the profile as the place of its reports alone.
test("a crash handler, which names the profile as the place of its reports, goes with its Chrome, and one of another profile stays", { skip: (process.platform !== "linux" && "/proc tells whose a crash handler is") || noChromeHere }, (t) => {
  const dir = tmp();
  const handlerOf = (profile) => spawn(process.execPath, ["-e", WAITS, "--", "--monitor-self", `--database=${path.join(profile, "google-chrome", "Crash Reports")}`], { stdio: "ignore" }).pid;
  const [its, another] = [handlerOf(path.join(dir, "profile")), handlerOf(path.join(dir, "profile-2"))];
  t.after(() => [its, another].forEach((pid) => end(pid)));
  out.closeProfile(path.join(dir, "profile"));
  assert.equal(alive(its), false, "the crash handler of this profile");
  assert.equal(alive(another), true, "the crash handler of another profile");
});

test("a stop as Chrome starts to close removes the socket folder Chrome made", { skip: noSignals || noChromeHere }, async () => {
  // Ctrl-C reaches Chrome too, as it closes after a clip: it unlinks its
  // socket from the profile, and is killed before it removes the folder.
  const temp = shortTmp();
  const env = { ...process.env, TMPDIR: temp, LAUNCH_FILM_CHROME: standInChrome(tmp()), STAND_IN: "closing" };
  const child = spawn(process.execPath, ["-e", STARTS_CHROME, "waits"], { stdio: ["ignore", "pipe", "ignore"], env });
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve(signal)));
  await new Promise((resolve) => child.stdout.once("data", resolve));
  assert.equal(socketFolders(temp).length, 1);
  child.kill("SIGINT");
  assert.equal(await ended, "SIGINT");
  assert.deepEqual(fs.readdirSync(temp), [], "neither the profile nor the socket folder is left");
});

test("a Chrome with network access keeps its temp files in its profile, and they go with it", { skip: process.platform !== "linux" && "the temp folder is left as it is elsewhere" }, async () => {
  // A stand-in that leaves in its TMPDIR what a real one stopped as it
  // starts leaves there, with nothing to tie it to that Chrome.
  const temp = shortTmp();
  const dir = tmp();
  const file = standInChrome(dir);
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace('let buf = "";', 'fs.mkdirSync(path.join(process.env.TMPDIR, "com.google.Chrome.chrome_chrome_url_fetcher_.AbCdEf"));\nlet buf = "";'));
  const script = `
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const { launch } = require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))});
out.listen();
launch({ W: 100, H: 100, network: true }).then(() => process.stdout.write("up"));
${WAITS}
`;
  const child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, TMPDIR: temp, LAUNCH_FILM_CHROME: file } });
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve(signal)));
  await new Promise((resolve) => child.stdout.once("data", resolve));
  child.kill("SIGTERM");
  assert.equal(await ended, "SIGTERM");
  assert.deepEqual(fs.readdirSync(temp), [], "neither the profile nor anything its Chrome made is left");
});

// The socket Chrome makes in a folder of its TMPDIR has to fit under the
// profile it is given as its TMPDIR. Where TMPDIR leaves no room for that
// under the profile's usual name, launch-film-chrome-<pid>-XXXXXX, the
// profile takes a shorter one, lf-<pid>-XXXXXX, while that leaves some, and
// past that Chrome is given ".", the profile it starts in. The room is
// Chromium's, whose socket's folder has a name four bytes longer than Google
// Chrome's. Each way TMPDIR is left as it was found, whether Chrome quits
// once a page is read or a stop ends it: a folder of that kind that was there
// before Chrome started stays. Up to 0.4.3 Chrome was given TMPDIR itself
// where that had room and the profile had none, from 45 to 62 bytes. The
// edges of the shorter name move with the digits of the pid of the process
// that starts Chrome, which works them out.
test("a Chrome with network access leaves any TMPDIR it can start from as it found it, however long its path", { skip: process.platform !== "linux" && "the temp folder is left as it is elsewhere" }, async () => {
  const file = standInChrome(tmp());
  const script = `
const fs = require("fs");
const path = require("path");
const [base, length, how] = process.argv.slice(1);
const digits = String(process.pid).length;
const bytes = { last: 51 - digits, past: 52 - digits }[length] || Number(length);
let temp = base;
while (temp.length < bytes) temp = path.join(temp, "x".repeat(bytes - temp.length > 250 ? 200 : bytes - temp.length - 1));
fs.mkdirSync(temp, { recursive: true });
fs.mkdirSync(path.join(temp, "com.google.Chrome.chrome_chrome_url_fetcher_.Before"));
process.env.TMPDIR = temp;
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const { launch } = require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))});
out.listen();
launch({ W: 100, H: 100, network: true }).then((browser) => {
  process.stdout.write(JSON.stringify({ temp, pid: process.pid }));
  if (how !== "close") return;
  browser.close();
  setInterval(() => fs.readdirSync(temp).some((name) => /^(launch-film-chrome|lf)-/.test(name)) || process.exit(0), 20);
});
${WAITS}
`;
  for (const how of ["close", "stop"]) {
    for (const length of ["28", "33", "last", "past", "62", "63", "3748"]) {
      const saw = path.join(tmp(), "saw");
      const child = spawn(process.execPath, ["-e", script, shortTmp(), length, how], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, LAUNCH_FILM_CHROME: file, STAND_IN: "fetching", STAND_IN_SAW: saw } });
      let said = "";
      child.stderr.on("data", (d) => (said += d));
      const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
      const { temp, pid } = JSON.parse(await new Promise((resolve) => child.stdout.once("data", resolve)));
      const bytes = Buffer.byteLength(temp);
      if (how === "stop") child.kill("SIGTERM");
      assert.deepEqual(await ended, how === "stop" ? { code: null, signal: "SIGTERM" } : { code: 0, signal: null }, `${how}, ${bytes} bytes: ${said}`);
      assert.deepEqual(fs.readdirSync(temp), ["com.google.Chrome.chrome_chrome_url_fetcher_.Before"], `${how}, ${bytes} bytes: left in TMPDIR`);
      const given = fs.readFileSync(saw, "utf8");
      const digits = String(pid).length;
      const profile = bytes <= 35 - digits ? `launch-film-chrome-${pid}-` : bytes <= 51 - digits ? `lf-${pid}-` : null;
      if (profile) {
        assert.equal(path.dirname(given), temp, `${how}, ${bytes} bytes: Chrome's TMPDIR`);
        assert.ok(path.basename(given).startsWith(profile), `${how}, ${bytes} bytes: Chrome's TMPDIR was ${given}`);
      } else assert.equal(given, ".", `${how}, ${bytes} bytes: Chrome's TMPDIR`);
    }
  }
});

// Some disks give every folder the same mode, whatever it was made with, as
// Linux mounts an NTFS one. Chrome ends as it starts where the folder of its
// socket has another mode than 700, so with the temp folder on such a disk no
// Chrome of a run's started: the profile, TMPDIR and "." are all on it. The
// folders made there have mode 777 here, in every process of the run.
test("where the temp folder's disk gives every folder the same mode, Chrome is given a folder of the run's own in /tmp or /var/tmp for its socket, which goes with its profile, also after a run killed outright", { skip: process.platform === "win32" && "modes" }, async () => {
  const file = standInChrome(tmp());
  const oneMode = path.join(tmp(), "one-mode.js");
  fs.writeFileSync(oneMode, `
const fs = require("fs");
for (const name of ["mkdtempSync", "mkdirSync"]) {
  const real = fs[name];
  fs[name] = (at, ...rest) => {
    const made = real(at, ...rest);
    const folder = name === "mkdtempSync" ? made : String(at);
    if (folder.startsWith(process.env.ONE_MODE + "/")) fs.chmodSync(folder, 0o777);
    return made;
  };
}
`);
  const script = `
const fs = require("fs");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const { launch } = require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))});
const [how, network] = process.argv.slice(1);
out.listen();
launch({ W: 100, H: 100, network: network === "network" }).then((browser) => {
  process.stdout.write("up");
  if (how !== "close") return;
  browser.close();
  // Its folder goes with the profile, while the run goes on: exit code 3
  // where it is still there, which the end of the process would hide.
  const ours = "launch-film-socket-" + process.pid + "-";
  setInterval(() => {
    if (fs.readdirSync(process.env.TMPDIR).some((name) => /^(launch-film-chrome|lf)-/.test(name))) return;
    process.exit(["/tmp", "/var/tmp"].some((dir) => fs.existsSync(dir) && fs.readdirSync(dir).some((name) => name.startsWith(ours))) ? 3 : 0);
  }, 20);
}, (err) => {
  process.stderr.write(err.message);
  process.exit(1);
});
${WAITS}
`;
  const temp = shortTmp();
  let left = null;
  for (const [how, network] of [["close", "network"], ["close", "none"], ["stop", "network"], ["killed", "none"], ["close", "none"]]) {
    const saw = path.join(tmp(), "saw");
    const child = spawn(process.execPath, ["-e", script, how, network], { stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, TMPDIR: temp, ONE_MODE: temp, NODE_OPTIONS: preload(oneMode), LAUNCH_FILM_CHROME: file, STAND_IN: "fetching", STAND_IN_SAW: saw } });
    let said = "";
    child.stderr.on("data", (d) => (said += d));
    const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
    const up = new Promise((resolve) => child.stdout.once("data", resolve));
    await Promise.race([up, ended]);
    if (how === "stop") child.kill("SIGTERM");
    if (how === "killed") child.kill("SIGKILL");
    assert.deepEqual(await ended, { close: { code: 0, signal: null }, stop: { code: null, signal: "SIGTERM" }, killed: { code: null, signal: "SIGKILL" } }[how], `${how}, ${network}: ${said}`);
    const given = fs.readFileSync(saw, "utf8");
    assert.match(given, new RegExp(`^(?:/tmp|/var/tmp)/launch-film-socket-${child.pid}-\\w{6}$`), `${how}, ${network}`);
    // A run killed outright leaves its own, which the next one removes.
    if (how === "killed") {
      left = given;
      assert.ok(fs.existsSync(left));
      continue;
    }
    assert.deepEqual([fs.existsSync(given), fs.readdirSync(temp)], [false, []], `${how}, ${network}: left behind`);
  }
  assert.ok(left && !fs.existsSync(left), "what the killed run left is gone");
});

// /tmp can be on such a disk itself, as one mounted there: the folder made
// in it is given up for one in /var/tmp, and where neither keeps the mode
// Chrome starts as before, with nothing of the run's left in either. The
// modes are said here as such a disk gives them.
test("the folder for Chrome's socket is one that keeps the mode it is made with, in /tmp, else in /var/tmp, else none", { skip: (process.platform === "win32" && "no modes to tell apart") ||
  (["/tmp", "/var/tmp"].some((dir) => !fs.existsSync(dir)) && "no /tmp or no /var/tmp here") }, (t) => {
  const profile = tmp();
  const real = fs.statSync;
  let oneMode = [];
  t.mock.method(fs, "statSync", (at, ...rest) => {
    const s = real(at, ...rest);
    if (oneMode.some((dir) => String(at) === dir || path.dirname(String(at)) === dir)) s.mode = (s.mode & ~0o777) | 0o755;
    return s;
  });
  const ours = () => ["/tmp", "/var/tmp"].flatMap((dir) => fs.readdirSync(dir).filter((name) => name.startsWith(`launch-film-socket-${process.pid}-`)).map((name) => path.join(dir, name)));
  assert.equal(out.socketTemp(profile), null, "the profile's own folder is closed to others");
  for (const [more, place] of [[[], "/tmp"], [["/tmp"], "/var/tmp"], [["/tmp", "/var/tmp"], null]]) {
    oneMode = [profile, ...more];
    const given = out.socketTemp(profile);
    assert.deepEqual([given && path.dirname(given), ours()], [place, given ? [given] : []], more.join(" "));
    if (given) out.release(given);
    assert.deepEqual(ours(), []);
  }
});

// A Chrome whose temp folder is ".", its profile, links its socket by a
// path from there (chrome.js, tempOf). Read from the folder the run started
// in, the link named a folder of another program's there.
test("the socket folder a Chrome links from its profile by a path from it is read there, and a folder of that name where the run started stays", { skip: process.platform === "win32" && "links" }, () => {
  const temp = shortTmp();
  const name = "com.google.Chrome.AbCdEf";
  const profile = path.join(temp, "launch-film-chrome-1-AbCdEf");
  write(temp, { [`${name}/keep.txt`]: "another program's", [`launch-film-chrome-1-AbCdEf/${name}/SingletonSocket`]: "" });
  fs.symlinkSync(`./${name}/SingletonSocket`, path.join(profile, "SingletonSocket"));
  const script = `
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
out.closeProfile(process.argv[1]);
require("fs").rmSync(process.argv[1], { recursive: true, force: true });
`;
  const r = spawnSync(process.execPath, ["-e", script, profile], { cwd: temp, encoding: "utf8", timeout: 20_000, env: { ...process.env, TMPDIR: temp } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(snap(temp), { [`${name}/`]: "folder", [`${name}/keep.txt`]: "another program's" });
});

// lf- is a name other programs may give their folders too. Of the folders
// of that name whose process is gone, a run whose Chrome with network access
// has a profile so named removes only the profiles launch-film left, which
// hold the Preferences it writes before Chrome starts, naming the folder's
// own Downloads. Another program's folder stays as it is, and so does
// another Chrome's profile, whose Chrome still runs. A TMPDIR of 40 bytes
// gives the profile that name, whatever the digits of the pid.
test("a run whose Chrome has a profile named lf- removes, of the folders so named, only the profiles launch-film left", { skip: process.platform !== "linux" && "the shorter name is Linux's" }, async () => {
  const file = standInChrome(tmp());
  const base = shortTmp();
  const temp = path.join(base, "x".repeat(40 - base.length - 1));
  const gone = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  const prefs = (downloads) => JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } });
  const chrome = path.join(temp, `lf-${gone}-ChRoMe`);
  write(temp, { [`lf-${gone}-NoTeS1/notes/keep.txt`]: "another program's", [`lf-${gone}-ChRoMe/Default/Preferences`]: prefs("/home/someone/Downloads") });
  const kept = snap(temp);
  write(temp, { [`lf-${gone}-LeFtBy/Default/Preferences`]: prefs(path.join(temp, `lf-${gone}-LeFtBy`, "Downloads")) });
  mark(path.join(temp, `lf-${gone}-LeFtBy`));
  const user = spawn(process.execPath, ["-e", WAITS, "--", `--user-data-dir=${chrome}`], { stdio: "ignore" });
  const uses = () => {
    try {
      return fs.readFileSync(`/proc/${user.pid}/cmdline`, "utf8").includes(`--user-data-dir=${chrome}`);
    } catch {
      return false;
    }
  };
  for (let i = 0; i < 500 && !uses(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  const saw = path.join(tmp(), "saw");
  const script = `
const fs = require("fs");
const out = require(${JSON.stringify(path.join(__dirname, "..", "src", "out.js"))});
const { launch } = require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))});
out.listen();
launch({ W: 100, H: 100, network: true }).then((browser) => {
  browser.close();
  setInterval(() => fs.readdirSync(process.env.TMPDIR).some((name) => name.startsWith("lf-" + process.pid + "-")) || process.exit(0), 20);
});
${WAITS}
`;
  try {
    assert.ok(uses(), "the other Chrome did not start");
    const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 30_000, env: { ...process.env, TMPDIR: temp, LAUNCH_FILM_CHROME: file, STAND_IN: "fetching", STAND_IN_SAW: saw } });
    assert.equal(r.status, 0, r.stderr);
    assert.match(path.basename(fs.readFileSync(saw, "utf8")), /^lf-\d+-/, "the profile has the shorter name");
    assert.deepEqual(snap(temp), kept);
    assert.ok(alive(user.pid), "the Chrome of another program's profile was ended");
  } finally {
    end(user.pid);
  }
});

test("a run removes the temp folders of runs that are gone", () => {
  // Of their kind: one of a process that has ended, one whose pid is now
  // this process's, one of a process that runs, and one without a pid, as
  // --keep makes.
  const gone = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  const prefix = "launch-film-sweep-test-";
  const names = [`${prefix}${gone}-aB3dE6`, `${prefix}${process.pid}-Zz9Yy8`, `${prefix}${process.ppid}-Qq1Ww2`, `${prefix}Kk4Ll5`];
  for (const name of names) {
    fs.mkdirSync(path.join(os.tmpdir(), name));
    // As a run leaves it in a temp folder where others may change names.
    mark(path.join(os.tmpdir(), name));
  }
  const cleaned = [];
  const made = out.tempDir(prefix, (dir) => cleaned.push(path.basename(dir)));
  try {
    assert.deepEqual(cleaned.sort(), names.slice(0, 2).sort(), "each goes as a temp folder of this process does");
    assert.deepEqual(names.map((n) => fs.existsSync(path.join(os.tmpdir(), n))), [false, false, true, true]);
  } finally {
    out.release(made);
    for (const name of names) fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
  }
});

// ─── the way to the folder a run writes to ─────────────────────────────────
// Which links may stand there is src/links.js's to say, whose rule
// test/links.test.js holds. Held here is that a run goes by it, from the look
// before any work (claim) to its last step, and that its steps go by the folder
// itself.
const LINKED = "it is a link, and launch-film writes to no folder that is one";
const noLinks = process.platform === "win32" && "links need rights on Windows";

test("a run writes to no folder over a link that can lead elsewhere, and says what helps where --out names none, and goes over one that stays", { skip: noLinks }, () => {
  const base = tmp();
  write(base, { "elsewhere/notes.txt": "theirs", "film/film.json": "{}", "film/in/notes.txt": "mine" });
  const at = (...names) => path.join(base, "film", ...names);
  fs.symlinkSync(path.join("..", "elsewhere"), at("away"));
  fs.symlinkSync("in", at("same"));
  const before = snap(base);
  const files = [at("film.json")];
  const refused = (dir, given, message) => {
    for (const fn of [out.claim, out.begin]) assert.throws(() => fn(dir, given), { message: `Cannot write to ${message}` });
  };
  for (const name of ["away", "same"]) refused(at(name), { files }, `${at(name)}: ${LINKED}: give the folder it leads to as --out`);
  const leaves = `${at("away")}, on its way, is a link that leads out of the folder ${files[0]} is in`;
  refused(at("away", "check"), { files }, `${at("away", "check")}: ${leaves}: give the folder by its real path as --out`);
  // As the stills' of a film.json, and a render's, which the film names.
  refused(at("away"), { files, instead: { itself: "take it away" } }, `${at("away")}: ${LINKED}: take it away`);
  refused(at("away"), { files, byFile: "film.mp4", instead: { real: "give another" } }, `${at("away", "film.mp4")}: ${leaves}: give another`);
  assert.deepEqual(snap(base), before);
  out.begin(at("same", "check"), { files }).discard();
  out.begin(at("same"), { files, byFile: "film.mp4" }).discard();
  assert.deepEqual(snap(base), before);
  out.aftermath();
});

// A film in one go works for minutes or hours before its files go in. Up to
// 0.4.1 a run that was to make its folder took a link that had come to the name
// by then for a folder another run had made, and put its files where it leads,
// over files of the same names.
test("a run whose folder has come to be a link by the time its files go in puts them nowhere, and says where they are", { skip: noLinks }, async () => {
  for (const claimed of [false, true]) {
    const base = tmp();
    const dir = path.join(base, "film");
    write(base, Object.fromEntries(Object.entries(EARLIER).map(([name, text]) => [`elsewhere/${name}`, text])));
    if (claimed) out.claim(dir);
    await assert.rejects(out.within(dir, async (run) => {
      make(run);
      fs.symlinkSync("elsewhere", dir);
    }), { message: `could not put the new files in ${dir}: ${LINKED}: give the folder it leads to as --out. None of them went in.` });
    whole(path.join(base, "elsewhere"), EARLIER, "after the run");
    assert.deepEqual(Object.keys(snap(path.join(base, "elsewhere"))).filter((name) => !name.endsWith("/")).sort(), Object.keys(EARLIER).sort());
    const part = path.join(base, fs.readdirSync(base).find((name) => name.startsWith(".launch-film-part-")));
    whole(part, { "film.mp4": "new film" }, "in the run's own folder");
    assert.deepEqual(out.aftermath(), [`nothing was moved or removed in ${dir}, as the way there changed while the run worked; the folder the run made its files in is ${part} now: remove it`]);
  }
});

// The way is kept from the look before any work on (claim), and what stands at
// the name as the run begins is held against that.
test("a run does not begin in a folder that came in the place of the one looked at before its work", () => {
  const dir = path.join(tmp(), "film");
  write(dir, EARLIER);
  out.claim(dir);
  fs.renameSync(dir, `${dir}-was`);
  fs.mkdirSync(dir);
  assert.throws(() => out.begin(dir), { message: `Cannot write to ${dir}: another folder came in its place while the run worked` });
  assert.deepEqual(fs.readdirSync(dir), []);
  // A run of its own looks at it anew.
  out.begin(dir).discard();
  out.aftermath();
});

// Another run that wrote below the same new folder, and failed, takes that
// folder away again. A run that has made nothing yet makes it anew; one that
// has made its part folder there has lost it.
test("a run whose new folder was to go in one that another run made and took away again makes that one anew, until it has a part folder there", async () => {
  const base = tmp();
  const [other, dir] = ["other", "film"].map((name) => path.join(base, "new", name));
  const made = out.begin(other);
  out.claim(dir);
  made.discard();
  assert.deepEqual(fs.readdirSync(base), []);
  await out.within(dir, async (run) => make(run));
  assert.equal(fs.readFileSync(path.join(dir, "film.mp4"), "utf8"), "new film");
  const late = path.join(base, "late", "film");
  await assert.rejects(out.within(late, async (run) => {
    make(run);
    fs.rmSync(path.join(base, "late"), { recursive: true });
  }));
  assert.deepEqual(fs.readdirSync(base), ["new"]);
  out.aftermath();
});

// A plan's brand/ goes in whole, in the place of the one that is there. A logo
// put in brand/ while the plan read the site went with the earlier brand/, and
// nothing said so.
test("a file that came to a folder that goes in whole while the run worked is not taken away with the earlier one: the run says which it is and puts nothing in", async () => {
  const cases = [
    // The folder as it was, what comes while the run works, and what the run
    // says of it, or null where its files go in all the same.
    [EARLIER, { "brand/mine.png": "mine" }, (dir) => `${path.join(dir, "brand", "mine.png")} came there while the run worked, and would go with the earlier brand: move it out of there, and run again`],
    [EARLIER, { "brand/more/mine.png": "mine" }, (dir) => `${path.join(dir, "brand", "more", "mine.png")} came there while the run worked, and would go with the earlier brand: move it out of there, and run again`],
    [{ "notes.txt": "mine" }, { "brand/mine.png": "mine" }, (dir) => `${path.join(dir, "brand", "mine.png")} came there while the run worked, and would go with the earlier brand: move it out of there, and run again`],
    [null, { "brand/mine.png": "mine", "notes.txt": "mine" }, (dir) => `${path.join(dir, "brand", "mine.png")} came there while the run worked, and would go with the earlier brand: move it out of there, and run again`],
    [EARLIER, { "brand/.DS_Store": "the Finder's", "more.txt": "mine" }, null],
    [null, { "notes.txt": "theirs" }, null],
  ];
  for (const [there, comes, why] of cases) {
    const base = tmp();
    const dir = path.join(base, "film");
    if (there) write(dir, there);
    const said = `${there ? "a folder that was there" : "a new folder"}, ${Object.keys(comes)}`;
    const run = out.within(dir, async (r) => {
      make(r);
      write(dir, comes);
    });
    if (why) {
      await assert.rejects(run, { message: `could not put the new files in ${dir}: ${why(dir)}. ${dir} is as it was.` }, said);
      const now = snap(dir);
      for (const [name, text] of Object.entries({ ...there, ...comes })) assert.equal(now[name], text, `${said}: ${name}`);
      assert.deepEqual(Object.keys(now).filter((name) => !name.endsWith("/")).sort(), Object.keys({ ...there, ...comes }).sort(), said);
    } else {
      await run;
      assert.equal(snap(dir)["film.mp4"], "new film", said);
      for (const [name, text] of Object.entries(comes)) if (!name.startsWith("brand/")) assert.equal(snap(dir)[name], text, said);
    }
    assert.deepEqual(fs.readdirSync(base), ["film"], said);
    out.aftermath();
  }
});

// Of two plans into one folder at once the later one's files stand, as those of
// a plan that starts once the other has ended: its brand/ is no person's.
test("a plan that ends while another works leaves its brand/ to that one, which puts its own in the place of it", async () => {
  for (const there of [null, EARLIER]) {
    const dir = path.join(tmp(), "film");
    if (there) write(dir, there);
    await out.within(dir, async (run) => {
      make(run);
      await out.within(dir, async (other) => {
        make(other);
        fs.writeFileSync(path.join(other.part, "brand", "theirs.png"), "the other plan's");
      });
      assert.equal(snap(dir)["brand/theirs.png"], "the other plan's");
    });
    const now = snap(dir);
    assert.deepEqual([now["film.mp4"], now["brand/brand.json"], now["brand/theirs.png"]], ["new film", "new kit", undefined]);
    out.aftermath();
  }
});

// The same at every step, the last look and the step itself apart: the folder
// the run writes to, or the one its new folder goes in, is moved away, and
// another folder, or a link to one, has the name.
test("a run whose folder has another in its place, from any step on, adds nothing to that one and takes nothing from it, and tells where the files are", { skip: noLinks }, async () => {
  const well = (dir) => out.within(dir, async (run) => make(run, out.save));
  const work = {
    "adds its files": well,
    "makes its folder": well,
    "fails": (dir) => out.within(dir, async (run) => {
      make(run, out.save);
      throw new Error("the render failed");
    }),
    // Some of its files are in place, and the next one cannot be moved.
    "cannot finish": (dir) => withRenameFailing([4], () => well(dir)),
  };
  // A look by a name is no step: what comes before one is seen by it.
  const names = LINUX ? STEPS : undefined;
  const open = () => (LINUX ? fs.readdirSync("/proc/self/fd").length : 0);
  const base = tmp();
  let n = 0;
  for (const [what, fn] of Object.entries(work)) {
    for (const [link, looks] of WAYS) {
      for (let nth = 0, calls = 0; nth <= calls; nth++) {
        const at = path.join(base, String(n++));
        // The folder that is swapped: the film's, or the one it goes in.
        const films = path.join(at, "films");
        const makes = what === "makes its folder";
        const dir = makes ? path.join(films, "film") : films;
        write(films, EARLIER);
        const other = path.join(at, "other");
        write(other, { ...ALIKE, "film/film.mp4": "their film" });
        const [before, theirs] = [snap(films), snap(other)];
        out.claim(dir);
        const fds = open();
        const r = await takesPlace({ at: films, other, link, looks, nth, names }, () => fn(dir));
        if (!nth) calls = r.calls;
        assert.equal(open(), fds, "no folder is held any more");
        const told = out.aftermath();
        const said = [r.err ? r.err.message : "", ...told, ...out.noticed()].join("\n");
        const why = `a run that ${what}, ${link ? "a link" : "a folder"} at ${looks ? "look" : "call"} ${nth} of ${calls}: ${said}`;
        assert.deepEqual(snap(r.where), theirs, why);
        const moved = nth && r.calls >= nth;
        const mine = moved ? `${films}-moved` : films;
        const now = snap(mine);
        // The run's own folder and its lock, where it could not take them away
        // any more: the folder is told of, and the lock goes by its age.
        const parts = Object.keys(now).filter((name) => /^\.launch-film-part-[^/]+\/$/.test(name)).map((name) => path.join(mine, name.slice(0, -1)));
        for (const name of Object.keys(now)) if (/(?:^|\/)\.launch-film-/.test(name)) delete now[name];
        if (r.err) for (const part of parts) assert.ok(said.includes(part), `${part}, ${why}`);
        if (!r.err) whole(makes ? path.join(mine, "film") : mine, { "film.mp4": "new film", "frames/clip-1-a.jpg": "new 1", "brand/brand.json": "new kit" }, why);
        else if (!moved || / is as it was| was not made/.test(said)) assert.deepEqual(now, before, why);
        else {
          // Each earlier file is where it was, or where the run says it is.
          const aside = (/they are in (.+?)\.(?: These|\n|$)/.exec(said) || [])[1];
          for (const [name, text] of Object.entries(EARLIER)) {
            const places = [mine, ...(aside ? aside.split(" and ") : [])].map((folder) => path.join(folder, name)).filter((file) => fs.existsSync(file));
            assert.ok(places.some((file) => fs.readFileSync(file, "utf8") === text), `${name}, ${why}`);
          }
        }
        fs.rmSync(at, { recursive: true });
      }
    }
  }
});

test("a stop once the folder a run writes to has another in its place moves and removes nothing there, and says where the run's own folder is", { skip: noSignals }, async () => {
  for (const link of [true, false]) {
    const base = tmp();
    const [dir, other, moved] = ["film", "other", "moved"].map((name) => path.join(base, name));
    write(dir, EARLIER);
    write(other, ALIKE);
    const r = runner(dir, "plain");
    await r.ready;
    const part = fs.readdirSync(dir).find((name) => name.startsWith(".launch-film-part-"));
    fs.renameSync(dir, moved);
    if (link) fs.symlinkSync(other, dir);
    else fs.renameSync(other, dir);
    const theirs = snap(dir);
    r.child.kill("SIGTERM");
    const { signal, stderr } = await r.ended;
    assert.deepEqual([signal, stderr], ["SIGTERM", `launch-film: stopped, so nothing was moved or removed in ${dir}, as the way there changed while the run worked; the folder the run made its files in is ${path.join(moved, part)} now: remove it\n`]);
    assert.deepEqual(snap(dir), theirs);
    whole(moved, EARLIER, "after the stop");
  }
});

// Two runs of one process can work in one folder, as in a program that uses
// launch-film as a library: the first that ends lets go of the folder for
// itself alone, so the steps of the other still go by the one it holds.
test("a run that ends lets go of its folder for itself alone, and none is held once the last has ended", { skip: !LINUX && "only Linux gives a path by a descriptor" }, async () => {
  const dir = tmp();
  write(dir, EARLIER);
  const by = () => out.through(path.join(dir, "film.mp4")).startsWith("/proc/self/fd/");
  const [one, two, three] = [out.begin(dir), out.begin(dir), out.begin(dir)];
  assert.equal(by(), true);
  one.discard();
  assert.equal(by(), true);
  make(two);
  await two.commit();
  assert.equal(by(), true);
  three.discard();
  assert.equal(by(), false);
  out.aftermath();
});

// ─── modes ─────────────────────────────────────────────────────────────────
// The part folder is shut by the mode mkdir gives it, and no mode is changed
// after it (kit lessons 3.37): a share can refuse the change, and one with a
// special bit in it takes the group of a team's folder off what is made there,
// or is refused whole. What a run leaves has the mode of a new file and folder.
const noModes = process.platform === "win32" && "no modes to tell apart";
const modeOf = (at) => fs.statSync(at).mode & 0o7777;
// Runs fn() with each change of a mode noted, and answered by `change`.
async function withModes(change, fn) {
  const names = ["chmodSync", "fchmodSync", "lchmodSync"];
  const real = Object.fromEntries(names.map((name) => [name, fs[name]]));
  const seen = [];
  for (const name of names) fs[name] = (at, mode) => {
    seen.push(mode);
    return change(real[name], at, mode);
  };
  try {
    await fn();
  } finally {
    Object.assign(fs, real);
  }
  return seen;
}
const refusedMode = () => {
  throw Object.assign(new Error("EPERM: operation not permitted, fchmod"), { code: "EPERM" });
};

test("a run changes no mode: its own folder and the one earlier files go aside in are made shut, and what it leaves has the modes of a new file and a new folder", { skip: noModes }, async () => {
  const was = process.umask(0o002);
  try {
    const base = tmp();
    // As a team's folder is, whose files are the team's.
    fs.chmodSync(base, 0o2775);
    write(base, { "made/file": "" });
    const [folder, file] = [modeOf(path.join(base, "made")), modeOf(path.join(base, "made", "file"))];
    assert.deepEqual([folder & 0o777, file], [0o775, 0o664]);
    const shut = (folder & 0o7000) | 0o700;
    for (const there of [false, true]) {
      const dir = path.join(base, String(there), "film");
      if (there) write(dir, EARLIER);
      const asides = [];
      const { renameSync } = fs;
      fs.renameSync = (from, to) => {
        const old = named(to).split(`${path.sep}.old${path.sep}`);
        if (old.length > 1) asides.push(modeOf(`${old[0]}${path.sep}.old`), modeOf(old[0]));
        return renameSync(from, to);
      };
      try {
        const seen = await withModes((real, ...given) => real(...given), () => out.within(dir, async (run) => {
          assert.equal(modeOf(run.part), shut);
          make(run);
        }));
        assert.deepEqual(seen, []);
      } finally {
        fs.renameSync = renameSync;
      }
      assert.deepEqual([...new Set(asides)], there ? [shut] : []);
      for (const at of [dir, "frames", "brand"].map((name) => path.resolve(dir, name))) assert.equal(modeOf(at), folder, at);
      for (const name of ["film.mp4", "frames/clip-1-a.jpg", "brand/brand.json"]) assert.equal(modeOf(path.join(dir, name)), file, name);
    }
  } finally {
    process.umask(was);
  }
});

// A folder open to others though it was asked for shut, as where a disk's own
// access lists count for more: mkdir's mode is passed over here.
async function withOpenFolders(fn, then = () => {}) {
  const real = fs.mkdirSync;
  fs.mkdirSync = (at, options) => {
    const made = real(at, options);
    if (/\.launch-film-part-[^/]+$/.test(String(at))) {
      const s = fs.statSync(at);
      spawnSync("chmod", [((s.mode & 0o7000) | 0o775).toString(8), named(at)]);
      then(named(at));
    }
    return made;
  };
  try {
    return await fn();
  } finally {
    fs.mkdirSync = real;
  }
}

test("a part folder that others can open all the same is shut once it is held, without its setgid bit where that is refused, and as it is where no mode is taken", { skip: noModes }, async () => {
  const base = tmp();
  fs.chmodSync(base, 0o2775);
  const setgid = (mode) => Boolean(mode & 0o2000);
  for (const [what, change, wanted] of [
    ["taken", (real, ...given) => real(...given), 0o2700],
    // As in a unit of systemd's with RestrictSUIDSGID.
    ["refused with the setgid bit", (real, at, mode) => (setgid(mode) ? refusedMode() : real(at, mode)), 0o700],
    ["refused", refusedMode, 0o2775],
  ]) {
    const dir = path.join(base, what.replace(/ /g, "-"));
    write(dir, EARLIER);
    fs.chmodSync(dir, 0o2775);
    const seen = await withModes(change, () => withOpenFolders(() => out.within(dir, async (run) => {
      // A Mac gives the folder a group its user may not be of, and takes the
      // bit off itself.
      const bits = LINUX ? 0o7777 : 0o777;
      assert.equal(modeOf(run.part) & bits, wanted & bits, what);
      make(run);
    })));
    assert.ok(seen.length, what);
    whole(dir, { "film.mp4": "new film", "frames/clip-1-a.jpg": "new 1", "brand/brand.json": "new kit" }, what);
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.startsWith(".")), [], what);
  }
});

test("a folder that somebody else put at the part folder's name as it was made, or put something in before it was shut, is not worked in and stays", { skip: noModes }, async () => {
  const dir = tmp();
  write(dir, EARLIER);
  const before = snap(dir);
  const refused = (err) => /^cannot write in .+: something else came in the place of \.launch-film-part-\d+-[0-9a-f]{8}, the folder the run had just made in .+$/.test(err.message);
  // Another user's, by the numbers the system gives.
  const { fstatSync } = fs;
  fs.fstatSync = (fd, options) => {
    const s = fstatSync(fd, options);
    if (s.isDirectory() && typeof s.uid === "number") s.uid += 1;
    return s;
  };
  try {
    assert.throws(() => out.begin(dir), refused);
  } finally {
    fs.fstatSync = fstatSync;
  }
  const [left] = fs.readdirSync(dir).filter((name) => name.startsWith(".launch-film-part-"));
  assert.deepEqual(fs.readdirSync(path.join(dir, left)), [], "with nothing of the run's in it");
  fs.rmdirSync(path.join(dir, left));
  // One open to others, with a file in it by the time it is looked at, and by
  // the time its mode is changed. Its mode is given back.
  for (const late of [false, true]) {
    let at;
    const put = () => fs.writeFileSync(path.join(at, "theirs.txt"), "theirs");
    const { readdirSync } = fs;
    // The look right after mkdir finds it empty.
    let looks = 0;
    fs.readdirSync = (folder, ...rest) => {
      const names = readdirSync(folder, ...rest);
      if (at && named(folder) === at && ++looks === 1 && !late) put();
      return names;
    };
    try {
      await withModes((real, fd, mode) => {
        real(fd, mode);
        if (late && looks && !(mode & 0o077)) put();
      }, () => withOpenFolders(async () => assert.throws(() => out.begin(dir), refused), (made) => (at = made)));
    } finally {
      fs.readdirSync = readdirSync;
    }
    assert.deepEqual([fs.readdirSync(at), modeOf(at) & 0o777], [["theirs.txt"], 0o775]);
    fs.rmSync(at, { recursive: true });
  }
  assert.deepEqual(snap(dir), before);
  // A disk that gives all it holds to one user gives it the mark as well.
  const { lstatSync } = fs;
  const other = (real) => (at, options) => {
    const s = real(at, options);
    if (s && typeof s.uid === "number" && !(options && options.bigint)) s.uid += 1;
    return s;
  };
  fs.fstatSync = other(fstatSync);
  fs.lstatSync = other(lstatSync);
  try {
    out.begin(dir).discard();
  } finally {
    Object.assign(fs, { fstatSync, lstatSync });
  }
  out.aftermath();
  assert.deepEqual(snap(dir), before);
});

test("the folder earlier files are kept in is open to those a folder made there is open to, and so is the one they stand in there, where a setgid bit is refused too", { skip: noModes }, async () => {
  const was = process.umask(0o002);
  try {
    for (const change of [(real, ...given) => real(...given), (real, at, mode) => (mode & 0o2000 ? refusedMode() : real(at, mode))]) {
      const dir = tmp();
      write(dir, EARLIER);
      fs.chmodSync(dir, 0o2775);
      fs.mkdirSync(path.join(dir, "made"));
      const made = modeOf(path.join(dir, "made")) & 0o777;
      const run = out.begin(dir);
      make(run);
      await withModes(change, () => withRenameFailing([3, 5], () => assert.rejects(run.commit())));
      run.discard();
      const kept = path.join(dir, fs.readdirSync(dir).find((name) => name.startsWith("launch-film-kept-")));
      assert.deepEqual([kept, path.join(kept, ".old")].map((at) => modeOf(at) & 0o777), [made, made]);
      assert.ok(!fs.existsSync(path.join(kept, ".new")), "the folder made to tell the mode by is gone");
    }
  } finally {
    process.umask(was);
  }
});

// ─── the lock ──────────────────────────────────────────────────────────────
// A run lets go of its lock by taking its pid out and the empty folder after
// it. The removal of a part folder in its place, which takes all there is in
// it, passed every test of the lock.
test("a lock that something else comes into while the run holds it, or as it lets go of it, stays with that in it, and the next run says so", async () => {
  for (const [step, left] of [["renameSync", { "notes.txt": "the user's", pid: String(process.pid) }], ["rmSync", { "notes.txt": "the user's" }]]) {
    const dir = tmp();
    write(dir, EARLIER);
    const lock = path.join(dir, out.LOCK);
    const real = fs[step];
    fs[step] = (at, ...rest) => {
      // Any move while the lock is there, and the removal of its pid.
      if (step === "renameSync" ? fs.existsSync(lock) : named(at) === path.join(lock, "pid")) fs.writeFileSync(path.join(lock, "notes.txt"), "the user's");
      return real(at, ...rest);
    };
    try {
      await out.within(dir, async (run) => make(run));
    } finally {
      fs[step] = real;
    }
    whole(dir, { "film.mp4": "new film" }, "after the run");
    assert.deepEqual(snap(lock), left, step);
    await assert.rejects(out.within(dir, async (run) => make(run)), { message: `could not put the new files in ${dir}: ${lock} stands where a run makes its lock, and is none: move it elsewhere, and run again. ${dir} is as it was.` });
    assert.deepEqual(snap(lock), left, step);
  }
  out.aftermath();
});

// ─── copies ────────────────────────────────────────────────────────────────
test("a copy leaves out a link that leads through a file, as one that leads nowhere, and refuses what has a name that is not UTF-8 in words before anything is copied", { skip: noLinks }, () => {
  const base = tmp();
  const [from, to] = ["kit", "copy"].map((name) => path.join(base, name));
  write(from, { "brand.json": "{}", "f.txt": "f", "deep/page.md": "page" });
  fs.symlinkSync("f.txt/y", path.join(from, "x"));
  fs.symlinkSync("none", path.join(from, "deep", "gone"));
  fs.symlinkSync("n".repeat(300), path.join(from, "long"));
  const copied = { "brand.json": "{}", "deep/": "folder", "deep/page.md": "page", "f.txt": "f" };
  out.copyPlain(from, to);
  assert.deepEqual(snap(to), copied);
  if (!LINUX) return;
  // The byte 0xe9 is a letter in Latin-1, and no text in UTF-8. Left out, it
  // would be lost with the earlier brand/ that a plan replaces.
  const name = (text) => Buffer.concat([Buffer.from(`${from}${path.sep}deep${path.sep}caf`), Buffer.from([0xe9]), Buffer.from(text)]);
  const said = (rel) => ({ message: `${rel} in it has a name that is not UTF-8, so it cannot be copied: rename it, or move it elsewhere` });
  fs.writeFileSync(name(".txt"), "a file");
  assert.throws(() => out.copyPlain(from, path.join(base, "copy-2")), said("deep/caf\ufffd.txt"));
  fs.unlinkSync(name(".txt"));
  // A folder, by its own name and through a link: what is in it was not found.
  fs.mkdirSync(name(""));
  fs.writeFileSync(name("/a.txt"), "in it");
  assert.throws(() => out.copyPlain(from, path.join(base, "copy-2")), said("deep/caf\ufffd"));
  fs.symlinkSync(name(""), path.join(from, "deep", "a-link"));
  assert.throws(() => out.copyPlain(from, path.join(base, "copy-2")), said("deep/a-link"));
  assert.ok(!fs.existsSync(path.join(base, "copy-2")), "nothing is copied");
});

// A look at a name and a read by it are two steps, and what is copied is told
// by what was opened: a folder on the way swapped in between, or the file for a
// pipe, which held the run for good, is not the kit's.
test("a file whose folder has another in its place as it is copied, or that is a pipe by then, is refused and nothing of it is copied", { skip: !LINUX && "only Linux tells where an open file is" }, (t) => {
  for (const [what, swap] of [
    ["a folder", (from) => {
      fs.renameSync(path.join(from, "c"), path.join(from, "..", "was"));
      fs.symlinkSync(path.join("..", "elsewhere"), path.join(from, "c"));
    }],
    ["a pipe", (from) => {
      fs.unlinkSync(path.join(from, "c", "page.md"));
      assert.equal(spawnSync("mkfifo", [path.join(from, "c", "page.md")]).status, 0);
    }],
  ]) {
    const base = tmp();
    const [from, to] = ["kit", "copy"].map((name) => path.join(base, name));
    write(from, { "c/page.md": "page" });
    write(base, { "elsewhere/page.md": "theirs" });
    const { openSync } = fs;
    t.mock.method(fs, "openSync", (at, ...rest) => {
      if (String(at) === path.join(from, "c", "page.md")) swap(from);
      return openSync(at, ...rest);
    });
    assert.throws(() => out.copyPlain(from, to), { message: "something else came in its place as it was copied: run again" }, what);
    t.mock.restoreAll();
    assert.deepEqual(snap(to), { "c/": "folder" }, what);
  }
});

// A disk that ignores letter case finds a name in any letters, and Linux says
// where an open file is with each name as it was first looked up. A plan given
// Marketing/brand that a program had opened as marketing/brand before was
// refused as another's, at every try.
test("a kit on a disk that ignores letter case is copied whatever letters its names were first looked up with, and a folder or a link by such a name is not taken for it", { skip: !LINUX && "only Linux tells where an open file is" }, (t) => {
  const base = tmp();
  const [from, to] = ["Kit", "copy"].map((name) => path.join(base, name));
  write(from, { "Deep/Page.md": "page" });
  const { readlinkSync, lstatSync } = fs;
  const first = () => t.mock.method(fs, "readlinkSync", (at, ...rest) => {
    const text = readlinkSync(at, ...rest);
    return String(at).startsWith("/proc/self/fd/") && text.startsWith(from) ? base + text.slice(base.length).toUpperCase() : text;
  });
  first();
  t.mock.method(fs, "lstatSync", (at, ...rest) => lstatSync(String(at).replace(/\/KIT\b/, "/Kit").replace(/\/DEEP\b/, "/Deep").replace(/\/PAGE\.MD$/, "/Page.md"), ...rest));
  out.copyPlain(from, to);
  t.mock.restoreAll();
  assert.deepEqual(snap(to), { "Deep/": "folder", "Deep/Page.md": "page" });
  // On any other disk what has such a name is another file.
  for (const [what, make] of [
    ["nothing", () => {}],
    ["a link to it", () => fs.symlinkSync("Kit", path.join(base, "KIT"))],
    ["a folder", () => {
      fs.unlinkSync(path.join(base, "KIT"));
      write(base, { "KIT/DEEP/PAGE.MD": "theirs" });
    }],
  ]) {
    make();
    first();
    assert.throws(() => out.copyPlain(from, `${to}-2`), { message: "something else came in its place as it was copied: run again" }, what);
    t.mock.restoreAll();
  }
});

// Such a disk itself, where one can be made: a tmpfs that folds letter case.
const FOLDS = 'mount -t tmpfs -o casefold,size=2m none "$1" && mkdir "$1/d" && chattr +F "$1/d" || exit 77; shift; exec "$@"';
const folding = (...command) => spawnSync("unshare", ["-rm", "sh", "-c", FOLDS, "sh", ...command], { encoding: "utf8", timeout: 60_000 });
test("on a disk that ignores letter case a kit is copied, and with LAUNCH_FILM_CONFINE set a film's file is read, in other letters than their folders were first looked up with", { skip: (!LINUX && "only Linux tells where an open file is") || (folding(tmp(), "true").status !== 0 && "no disk that ignores letter case can be made here") }, () => {
  const mount = tmp();
  const r = folding(mount, process.execPath, "-e", `const fs = require("fs");
const [dir, src] = process.argv.slice(1);
fs.mkdirSync(dir + "/marketing/brand", { recursive: true });
fs.writeFileSync(dir + "/marketing/brand/brand.json", "the kit");
require(src + "/out").copyPlain(dir + "/Marketing/Brand", dir + "/copy");
process.env.LAUNCH_FILM_CONFINE = "1";
const { outside, placeOf, judge } = require(src + "/confine");
const why = outside(dir + "/Marketing/Brand", "brand.json", "film.json");
const file = dir + "/Marketing/Brand/brand.json";
const fd = fs.openSync(placeOf(file), "r");
judge(fd, file);
console.log(JSON.stringify([fs.readFileSync(dir + "/copy/brand.json", "utf8"), why, fs.readlinkSync("/proc/self/fd/" + fd).slice(dir.length)]));`, path.join(mount, "d"), path.join(__dirname, "..", "src"));
  assert.equal(r.stderr, "");
  assert.deepEqual(JSON.parse(r.stdout), ["the kit", null, "/marketing/brand/brand.json"]);
});

// ─── what a refusal says ───────────────────────────────────────────────────
// The text of a link names the place as whoever made it wrote it. A .. in it
// climbs from where the link before it leads.
test("a link that leads nowhere is told with the place the system looks for, also where a .. in it comes after another link", { skip: noLinks }, () => {
  const base = fs.realpathSync.native(tmp());
  write(base, { "deep/in/notes.txt": "n" });
  fs.symlinkSync(path.join("deep", "in"), path.join(base, "in"));
  fs.symlinkSync("in/../gone", path.join(base, "film"));
  fs.symlinkSync("film/.", path.join(base, "chain"));
  // What is still to come of a link once the walk has stopped is told too, but
  // for one with a .. in it, whose place cannot be known.
  fs.symlinkSync("in/none/more", path.join(base, "further"));
  fs.symlinkSync("in/none/../more", path.join(base, "back"));
  for (const [name, place] of [["film", "deep/gone"], ["chain", "deep/gone"], ["further", "deep/in/none/more"], ["back", "deep/in/none"]]) {
    const at = path.join(base, name);
    for (const dir of [at, path.join(at, "check")]) assert.throws(() => out.begin(dir), { message: `${at} is a link to ${path.join(base, place)}, a folder that is not there` }, name);
    assert.equal(out.linkEnd(at), path.join(base, place), name);
  }
  assert.equal(out.linkEnd(path.join(base, "deep")), null);
  assert.deepEqual(fs.readdirSync(base).sort(), ["back", "chain", "deep", "film", "further", "in"]);
});

test("what stands where a run puts a folder or a file is told before its work, by what it is", { skip: noLinks }, () => {
  const dir = tmp();
  write(dir, { frames: "a file", "film.mp4/notes.txt": "a folder" });
  fs.symlinkSync("none", path.join(dir, "stills"));
  fs.symlinkSync("film.mp4", path.join(dir, "brand"));
  const at = (name) => path.join(dir, name);
  assert.equal(out.heldBackIn(dir, ["words.json", "frames/"]), `${at("frames")} is a file, and the run puts a folder there: move it elsewhere, and run again`);
  assert.equal(out.heldBackIn(dir, ["film.mp4"]), `${at("film.mp4")} is a folder, and the run puts a file there: move it elsewhere, and run again`);
  assert.equal(out.heldBackIn(dir, ["stills/"]), `${at("stills")} is a link to ${at("none")}, a folder that is not there: take it away, and run again`);
  // A brand/ that is a link to a folder is replaced as the link it is.
  assert.equal(out.heldBackIn(dir, ["words.json", "brand/", "film.mp4/", "film.json"]), null);
});

// A path can take thousands of bytes, and a refusal held one of 1,600 whole,
// twice. Each is cut in the middle past 300 characters (src/confine.js). macOS
// takes no path of more than 1023.
test("no refusal of the out folder's holds a long path whole", { skip: noLinks }, async () => {
  const base = tmp();
  const deep = longFolder(base, process.platform === "darwin" ? 800 : 1600);
  const at = (...names) => path.join(deep, ...names);
  write(deep, { file: "a file", "film.mp4/notes.txt": "a folder", "full/film.mp4": "old film", "kit/brand.json": "{}", "lock/notes.txt": "n", [`lock/${out.LOCK}/notes.txt`]: "none" });
  fs.symlinkSync("none", at("gone"));
  fs.symlinkSync(at("never"), at("never-there"));
  fs.symlinkSync("round", at("round"));
  fs.symlinkSync("full", at("link"));
  fs.symlinkSync(base, at("out"));
  fs.symlinkSync(at("full", "film.mp4"), at("kit", "out.mp4"));
  const said = [];
  const refusal = async (what, fn) => {
    const text = await (async () => fn())().catch((err) => err.message);
    assert.equal(typeof text, "string", `${what} is not refused`);
    said.push([what, text], ...[...out.aftermath(), ...out.noticed()].map((more) => [`${what}, after it`, more]));
  };
  const run = (dir, fn = () => {}) => () => out.within(dir, async (r) => {
    make(r);
    await fn(r);
  });
  for (const name of ["file", "file/check", "gone", "never-there", "round", "link", "out/check"]) await refusal(name, () => out.begin(at(name), { files: [at("film.json")] }));
  await refusal("a name too long", () => out.begin(at("n".repeat(300))));
  for (const name of ["file/", "film.mp4", "gone/"]) await refusal(`before the work, ${name}`, () => out.heldBackIn(deep, [name]));
  await refusal("a copy into itself", () => out.copyPlain(at("kit"), at("kit", "brand")));
  await refusal("a copy with a link out of it", () => out.copyPlain(at("kit"), at("copy")));
  await refusal("a file that cannot be written", () => out.save(at("none", "film.mp4"), ""));
  await refusal("no lock", run(at("lock")));
  await refusal("a failed render", run(at("full"), () => {
    throw new Error("the render failed");
  }));
  await refusal("a link where a folder goes", run(at("full"), () => fs.symlinkSync("..", at("full", "frames"))));
  fs.unlinkSync(at("full", "frames"));
  await refusal("a folder where a file goes", run(at("full"), () => {
    fs.renameSync(at("full", "film.mp4"), at("full", "was"));
    fs.mkdirSync(at("full", "film.mp4"));
  }));
  await refusal("a move that fails", () => withRenameFailing([3, 5], run(at("full"))));
  await refusal("a folder moved away", run(at("full"), () => fs.renameSync(at("full"), at("moved"))));
  if (process.platform !== "win32" && process.getuid() !== 0) {
    fs.renameSync(at("moved"), at("full"));
    fs.chmodSync(at("full"), 0o555);
    await refusal("a folder that may not be written in", () => out.begin(at("full")));
    await refusal("the same before the work", () => out.heldBackIn(deep, ["full/"]));
    fs.chmodSync(at("full"), 0o755);
  }
  assert.ok(said.length > 24, `${said.length} refusals`);
  for (const [what, text] of said) {
    assert.ok(!text.includes(deep), `${what}: ${text}`);
    // Every path in it is one that was cut, or a short one.
    for (const word of text.split(/[\s:;,()]+/)) assert.ok(word.length <= 320, `${what}: ${word.length} characters in one word: ${text}`);
  }
});

// ─── what an earlier run left ──────────────────────────────────────────────
// Whether a folder named lf- is a profile launch-film left is told by the
// Preferences in it (src/chrome.js ownProfile). They were looked at, and then
// read by their name: a pipe there by then held the run for good.
test("a run that clears what killed runs left does not wait at a pipe that takes the place of a profile's Preferences", { skip: process.platform !== "linux" && "the shorter name is Linux's" }, () => {
  const base = shortTmp();
  const temp = path.join(base, "x".repeat(40 - base.length - 1));
  const gone = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  const left = path.join(temp, `lf-${gone}-LeFtBy`);
  write(left, { "Default/Preferences": "{}" });
  mark(left);
  const script = `
const fs = require("fs");
const { lstatSync } = fs;
fs.lstatSync = (at, ...rest) => {
  const seen = lstatSync(at, ...rest);
  if (String(at).endsWith("/Default/Preferences") && seen.isFile()) {
    fs.unlinkSync(at);
    require("child_process").execFileSync("mkfifo", [at]);
  }
  return seen;
};
const { launch } = require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))});
launch({ W: 100, H: 100, network: true }).then((browser) => {
  browser.close();
  setInterval(() => fs.readdirSync(process.env.TMPDIR).some((name) => name.startsWith("lf-" + process.pid + "-")) || process.exit(0), 20);
});
`;
  const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 20_000, env: { ...process.env, TMPDIR: temp, LAUNCH_FILM_CHROME: standInChrome(tmp()), STAND_IN: "fetching", STAND_IN_SAW: path.join(tmp(), "saw") } });
  assert.deepEqual([r.status, r.stderr], [0, ""]);
  assert.ok(fs.lstatSync(path.join(left, "Default", "Preferences")).isFIFO(), "the pipe came to the name, and stays");
});

test("an --out on a share that Windows cannot reach is told as one that is not there, and one that refuses this user as that, without the password typed into it", { skip: !available() && "ffmpeg not found" }, () => {
  const dir = tmp();
  write(dir, { "a.mp4": "read only once --out is taken" });
  const cli = path.join(__dirname, "..", "bin", "launch-film.js");
  for (const [SHARE_ANSWERS, why] of [["UNKNOWN", "the drive or share is not there"], ["EPERM", "operation not permitted (EPERM)"]]) {
    for (const given of ["//files.example/work/films", "//ann:PLANTED@files.example/work/films"]) {
      const args = ["--require", path.join(__dirname, "fixtures", "no-share.js"), cli, "check", "a.mp4", "--out", given];
      const r = spawnSync(process.execPath, args, { cwd: dir, encoding: "utf8", timeout: 60_000, env: { ...process.env, SHARE_ANSWERS } });
      assert.equal(r.status, 1, r.stderr);
      assert.ok(r.stderr.includes("launch-film: cannot make ") && r.stderr.trimEnd().endsWith(`files.example${path.sep}work${path.sep}films: ${why}`), r.stderr);
      assert.doesNotMatch(r.stdout + r.stderr, /PLANTED/);
    }
  }
});

test("a file or a second film on a share is quoted without the user name and the password typed into its path, wherever a command names it", () => {
  const dir = tmp();
  write(dir, { "a.mp4": "read by none of these", "film.json": "{}" });
  const cli = path.join(__dirname, "..", "bin", "launch-film.js");
  const at = "//ann:PLANTED@files.example/films/x.json";
  const told = "//...@files.example/films/x.json";
  for (const [args, said] of [
    // Windows is asked for the folder of the pictures first.
    [["stills", at], process.platform === "win32" ? `cannot make ${told.replace("x.json", "stills").replaceAll("/", "\\")}: the drive or share is not there` : `${told} is not a file`],
    [["check", "a.mp4", at], `launch-film check takes one film, so "${told}" would not be read.`],
    [["plan", "https://acme-notes.example", "--words", at], `--words ${told}: ${process.platform === "win32" ? "" : "no such file"}`],
    // As Windows answers for a share it cannot reach.
    [["plan", "https://acme-notes.example", "--words", at], `--words ${told}: unknown error (UNKNOWN)`],
  ]) {
    const stand = said.includes("UNKNOWN") ? ["--require", path.join(__dirname, "fixtures", "no-share.js")] : [];
    const r = spawnSync(process.execPath, [...stand, cli, ...args], { cwd: dir, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 1, r.stderr);
    assert.ok(r.stderr.includes(said), r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /PLANTED/);
  }
});
