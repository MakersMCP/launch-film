"use strict";
// ─── the out folder ────────────────────────────────────────────────────────
// A run makes its files in a part folder (.launch-film-part-<pid>-<hex>)
// and puts them in place only once it has ended well. The part folder is
// inside the folder the files go to when that folder is there, and next to
// it when the run makes it, so it is on the same disk. It is made with mode
// 700, this user's alone from its first moment, so that all there is in it is
// the run's own, where others may write in a folder made there as well. The
// folder a run makes is a plain one made in the part folder, which takes the
// files and is moved out (commit), so it has the mode and the default ACL of
// a folder made there, and no mode is changed. To put the files in place in
// a folder that is there, each earlier file or folder the run replaces is
// moved aside into the part folder, the new one is moved in, and the part
// folder, with the earlier files in it, is removed last: at no moment are
// both gone. A run that fails, is refused or is stopped removes its part
// folder and the folders it made for it, so the folder is left as it was and
// nothing is added to it.
//
// A run names its outputs as it writes them; anything else in its part
// folder is a work file and goes with it. A run started inside another's
// part folder (the render inside the one-go command) puts its files there,
// and they go in with the other run's when that one ends well.
//
// Two runs that put their files in one folder at once take turns (lock): the
// one that ends later replaces the other's files whole. A run that adds its
// files to a folder already there (frames/, stills/, check/) takes that
// folder's lock as well, so it takes turns with a run that puts its files in
// that folder alone. Only the wait for a turn gives way to a stop; the moves
// come after all of it, synchronously. A folder the files go into that is on
// another disk (one mounted there) takes them through a part folder of its
// own, so every move is a rename on one disk. The earlier files a run moves
// aside go in the .old of a part folder that is in the folder they come
// from, by their paths from it.
//
// A run goes back to its part folder by its name, and to the folders in it
// and to a lock too. In a folder that others may write to as well, another
// folder or a link can come to stand under such a name while the run works,
// so each of them is held by the numbers its disk gave it (hold), and looked
// at right before each step that writes, lists, moves or removes by its name
// (still). Where it is not the one held any more, the run stops there, says
// so, and moves and removes nothing through that name. On Linux the steps
// taken here go by the descriptor that holds the folder (through), so they
// stay in that folder whatever comes to its name right after the look; ffmpeg,
// Chrome and easybrandkit are given it by its name.
//
// The folder the files go to is the user's. No run goes to it over a link that
// can lead elsewhere (links.js), and the way to it is kept from the moment it
// is first looked at (claim, wayTo): a film in one go works for minutes or
// hours before its files go in, and what has the folder's name by then can be
// another folder, or a link. So the way is asked for again right before each
// step in that folder, on the way to it and in the run's own there (still),
// and on Linux those steps go by the descriptor of the folder too (share).
//
// A stop (Ctrl-C, Ctrl-\, a hang-up, or a signal of a supervisor, a timer or
// a limit on processor time: SIGNALS) passes its signal on to the Chrome,
// ffmpeg and easybrandkit the runs started, SIGTERM in place of one that
// writes a core file (CORE), kills those still running after STOP_WAIT, with
// the Chrome easybrandkit started (watch), removes every part folder and temp
// folder, and ends the process by the same signal, or after one of CORE with
// the exit code a shell gives for it. A failed run ends the process the same
// way, with SIGTERM to them and exit code 1 (exit). Either way the CLI's last
// line says which folder was left as it was (told). A run killed outright
// (SIGKILL) cannot remove its part folder: a later run that ends well in the
// same place removes it, once its process is gone and nothing in it has
// changed for STALE. One killed while it put its files in place can hold
// earlier files in its .old: that part folder is never removed, but kept under
// a name no run removes, with a note of what is in it (sweep). Only this
// user's own part folders and temp folders are looked at: in a folder others
// write to as well (/tmp), what another user left, or put there to look like a
// run's, is left alone, and so is a folder of this user's that no run made,
// which the mark a run leaves in each part folder tells (MARK).

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const { oneLine, onePlace, saidPath, placeIn, realOf } = require("./confine");
const { readDoc, asGiven, allAsGiven } = require("./doc");
const { homeOf } = require("./given");
const { holdWay, linkOnWay } = require("./links");
const { writeAll } = require("./params");
const { endPastLookups } = require("./address");
const { findProgram, wholePath } = require("./program");

const PART = /^\.launch-film-part-(\d+)-[0-9a-f]{8}$/;
// The file a run makes first in each part folder, with that folder's own
// number on its disk in it.
const MARK = ".launch-film-part";
// The folder made in a part folder as any folder is made there: the one a run
// makes, before it goes to its place, or one looked at for its mode.
const PLAIN = ".new";
const STALE = 15 * 60 * 1000;
const STOP_WAIT = 400;
// The signals that end a process and can be caught. Ctrl-Break on Windows,
// which has none of the last four.
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP", ...(process.platform === "win32" ? ["SIGBREAK"] : ["SIGQUIT", "SIGUSR2", "SIGALRM", "SIGXCPU"])];
// Those that write the whole process to a core file: Ctrl-\ and the limit on
// processor time. Neither is raised again nor passed on.
const CORE = new Set(["SIGQUIT", "SIGXCPU"]);
// The commit lock, how long a run waits for another's commit to end (a
// commit takes a moment), and the age past which a lock was left by a run
// killed outright, whatever process now has its pid.
const LOCK = ".launch-film-commit";
const LOCK_WAIT = 10 * 1000;
const LOCK_STALE = 60 * 1000;
// The folder a run makes for the few moments it moves aside a lock left
// behind, how old it is once a run killed in those moments left it, and what
// such a run or one killed just after can leave next to the lock.
const TAKING = `${LOCK}-taking`;
const TAKING_STALE = 5 * 1000;
const LEFT = /^\.launch-film-commit-(?:taking|\d+-[0-9a-f]{8})$/;

// The runs begun and not ended, the temp folders (each with what to do
// before it is removed) and the processes to stop with them, and every part
// folder with the folder its files go to.
const open = new Set();
// The runs that write to a folder of the user's, from the first step there to
// the last, and by whole path the ways to such folders that were looked at
// before any work, each for the run that is begun there (claim, begin).
const working = new Set();
const ways = new Map();
const temps = new Map();
const children = new Set();
const places = [];
// What became of the folders of the runs a stop or a failure ended, and
// what the runs that ended well found left by runs killed outright.
const told = [];
const found = [];
let stopping = null;
// A failed run is ending the process (exit).
let ending = false;
let hooked = false;
let listening = false;

// Undefined when nothing is there, a path through a file included.
const lstat = (at, options) => {
  try {
    return fs.lstatSync(at, { throwIfNoEntry: false, ...options });
  } catch (err) {
    if (err.code === "ENOTDIR") return undefined;
    throw err;
  }
};
const isDir = (at) => {
  try {
    return fs.statSync(at).isDirectory();
  } catch {
    return false;
  }
};
// Why the system or the disk takes nothing at the path `file`, or null:
// { size }, its whole path's bytes, where that path, with `room` more for
// what a run makes in a folder, is longer than the system takes, as macOS
// takes none of 1024 bytes; or { name }, the first name in it that the disk
// it is on, or would be made on, takes in no name, as ext4 takes none of 256
// bytes. lstat answers ENAMETOOLONG for both and makes nothing, so a path as
// long, but in names of one letter, is asked for first: a long path was told
// as a name in it that its disk takes. A look ends at the first name that is
// not there, so a name past it is looked for right in the last folder that
// is: each one where a run `makes` the folders and the file there, all on that
// disk, and the first alone of a file to read. A folder on its way that is not
// there can be a disk's that is not mounted, which may take a name this one
// does not, so such a file is told as one that is not there: a name of 301
// bytes in a folder that was not there was told by its length. What is past a
// link that leads nowhere is asked for beside that link, by its length alone,
// as the system goes on from where the link leads (lostLink tells of it).
function pastDisk(file, room = 0, makes = room > 0) {
  const asked = (at) => {
    try {
      fs.lstatSync(at);
      return "there";
    } catch (err) {
      return err.code;
    }
  };
  const whole = path.resolve(file);
  let at = whole;
  while (asked(at) !== "there" && path.dirname(at) !== at) at = path.dirname(at);
  const nowhere = !fs.existsSync(at);
  const from = nowhere ? path.dirname(at) : at;
  const size = Buffer.byteLength(whole);
  const rest = size + room - Buffer.byteLength(from);
  if (asked(`${from}${`${path.sep}a`.repeat(rest >> 1)}${"a".repeat(rest % 2)}`) === "ENAMETOOLONG") return { size };
  if (nowhere) return null;
  const names = whole.slice(at.length).split(path.sep).filter(Boolean);
  const name = (makes ? names : names.slice(0, 1)).find((one) => asked(path.join(at, one)) === "ENAMETOOLONG");
  return name === undefined ? null : { name };
}
// Where a link that leads nowhere ends, after as many links as lead there: the
// first place that is not there, with what the link still names below it, each
// name looked at where the one before it led, as the system goes. The text of
// a link alone gives another place where a .. in it comes after a link: that
// climbs from where the link leads. null when `file` is no link.
function linkEnd(file) {
  let at = path.dirname(file);
  let left = [path.basename(file)];
  let hops = 0;
  while (left.length) {
    const name = left.shift();
    if (name === ".") continue;
    if (name === "..") {
      at = path.dirname(realOf(at));
      continue;
    }
    const next = path.join(at, name);
    try {
      if (!fs.lstatSync(next).isSymbolicLink()) {
        if (!hops) return null;
        at = next;
        continue;
      }
    } catch {
      return hops ? path.join(next, ...(left.includes("..") ? [] : left)) : null;
    }
    if (++hops > 40) return null;
    let text;
    try {
      text = fs.readlinkSync(next);
    } catch {
      return null;
    }
    const { root } = path.parse(text);
    if (path.isAbsolute(text)) at = path.resolve(at, root);
    left = [...text.slice(root.length).split(path.sep === "\\" ? /[\\/]/ : "/").filter(Boolean), ...left];
  }
  return null;
}

// What to say of a link that leads to no folder on the way to the folder
// `target`, the folder itself among them, or null where there is none. It is
// the nearest name there is, as a look past such a link ends at it. One was
// told as "a file, not a folder", and a folder below it in the system's
// words for where the link leads, as "name too long" of one that leads to a
// name longer than its disk takes, as if the folder given had it.
function lostLink(target) {
  const there = (at) => {
    try {
      return lstat(at);
    } catch {
      return undefined;
    }
  };
  let at = target;
  while (!there(at) && path.dirname(at) !== at) at = path.dirname(at);
  const s = there(at);
  if (!s || !s.isSymbolicLink()) return null;
  try {
    fs.statSync(at);
    return null;
  } catch (err) {
    if (err.code === "ELOOP") return `${shownPath(at)} is a link that never reaches a folder, through too many links one after another`;
    const end = linkEnd(at);
    if (end && ["ENOENT", "ENOTDIR", "ENAMETOOLONG"].includes(err.code)) return `${shownPath(at)} is a link to ${saidPath(end)}, a folder that is not there${err.code === "ENOENT" ? "" : `: ${reason(err)}`}`;
    return `${shownPath(at)} is a link to ${saidPath(end || path.resolve(path.dirname(at), fs.readlinkSync(at)))}, which cannot be looked at: ${reason(err)}`;
  }
}

// Why no folder can be written to at `target`, whatever the way to it, or null:
// a link that leads nowhere is on it, told of first and in launch-film's words,
// as links.js would have the folder it leads to given, which is not there; the
// system cannot look at it, as at one with a name longer than its disk takes
// (ENAMETOOLONG) or a path longer than it takes, which Node's own words told
// ("ENAMETOOLONG: name too long, lstat '...'" of a name of 400 bytes on ext4);
// or a file is there, or in the place of a folder on the way to it. `help` says
// what to do of a link or a file at the name of a folder that no --out names.
function noFolder(target, help = "") {
  const lost = lostLink(target);
  if (lost) return `${lost}${help && `: ${help}`}`;
  let at = target;
  try {
    if (!lstat(at)) at = nearest(at);
  } catch (err) {
    // What Windows answers of a share it does not reach, by no name of its own.
    return `cannot make ${shownPath(target)}: ${err.code === "UNKNOWN" ? "the drive or share is not there" : reason(err)}`;
  }
  return lstat(at) && !isDir(at) ? `${shownPath(at)} is a file, not a folder${help && `: ${help}`}` : null;
}
// The nearest there is on the way to `at`, up to the root at most: on Windows a
// drive that is not there has none.
function nearest(at) {
  let there = at;
  while (!fs.existsSync(there) && path.dirname(there) !== there) there = path.dirname(there);
  return there;
}

// The way to the folder `dir`, as the user gave it, for a run that reads the
// files `files`, kept from now on (links.js, holdWay): wrong() says why nothing
// is to be written there, in the words that follow "Cannot write to <dir>: ", or
// null. `instead` says what helps, by the names links.js has for it, where the
// folder is not one --out names, as a render's. That one is given `byFile`, by
// the film in it: a link at the folder's name is on the way to that file, and
// may stay as any on the way may that leads out of no folder the run knows. So
// it is judged by a name in it that nothing has.
function wayTo(dir, { files = [], instead = null, byFile = "" } = {}) {
  let start = null;
  try {
    start = process.cwd();
  } catch {
    // Gone, which links.js takes as null.
  }
  const target = byFile ? path.join(dir, MARK) : dir;
  const given = { kit: "launch-film", start, files: files.filter((file) => file && typeof file === "string"), shown: saidPath, homeOf };
  const way = holdWay(target, given);
  const wrong = (asked) => {
    const link = instead && linkOnWay(target, given);
    return link && instead[link.give] ? `${link.why}: ${instead[link.give]}` : way.wrong(asked);
  };
  return { to: path.join(dir, byFile), wrong };
}

// Why nothing is to be made, moved or removed by `way` now, as an error, its
// `why` the reason alone, or null. `made` is false until the run has made its
// part folder: a folder above the one it writes to that another run made, and
// took away again as it failed, is then made anew.
function offWay(way, made = true) {
  const why = way.wrong({ made });
  return why ? Object.assign(new Error(`Cannot write to ${saidPath(way.to)}: ${why}`), { changed: true, at: null, why }) : null;
}

// Looks at the folder `dir`, as the user gave it, that a run is to write to,
// before any work, and keeps the way to it for that run (begin). `given` is what
// wayTo() takes.
function claim(dir, given = {}) {
  const target = path.resolve(dir);
  const none = noFolder(target, given.instead && given.instead.itself);
  if (none) throw new Error(none);
  const way = wayTo(dir, given);
  const off = offWay(way);
  if (off) throw off;
  ways.set(target, way);
}

// Whether `at` is `folder` or in it. A name in it that begins with two dots,
// as ..notes.txt, is in it: only .. itself climbs out.
const inside = (at, folder) => {
  const rel = path.relative(folder, at);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};
// A part folder's name: the process's number, and 8 hex digits of chance.
const partName = () => `.launch-film-part-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
// The most digits a process's number holds: 7 on Linux, whose numbers stop
// below 4194304 (PID_MAX_LIMIT), and 10 on any other system, where it is a
// number of 32 bits. The longest a part folder's name can be, and a work
// file's that holds a process's number, is counted with it (PART_NAME_MOST,
// bin/launch-film.js), so a call is judged the same in every process: by
// the run itself, and by makersmcp and MakersMCP-Api, which judge it in
// their own, where 3384922's count by the judging process's own number
// could take a folder the run's longer number then pushed past the bound.
const PID_MOST = process.platform === "linux" ? 7 : 10;
const PART_NAME_MOST = ".launch-film-part-".length + PID_MOST + 1 + 8;
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const uid = () => (typeof process.getuid === "function" ? process.getuid() : null);

// Whether `at` is a folder of this user's own, and not a link to one. A
// system without users (Windows) has every folder its user's.
function mine(at) {
  const s = lstat(at);
  return Boolean(s) && s.isDirectory() && (uid() === null || s.uid === uid());
}

// The folders the runs go back to by their names, each with the numbers its
// disk gave it (dev and ino). Each is held open too where the system opens a
// folder, and is asked for its numbers as they are now: a disk with no such
// numbers of its own, as one with FAT, gives a folder that nothing has open
// another one after a while. They are read whole, as those of some disks on
// Windows are larger than a number of Node's holds.
const holding = new Map();
const numbers = (at, follow = false) => {
  const s = follow ? led(at) : lstat(at, { bigint: true });
  return s && s.isDirectory() ? s : null;
};
const led = (at) => {
  try {
    return fs.statSync(at, { bigint: true });
  } catch {
    return undefined;
  }
};

// Holds the folder `at`. False where no folder of its own is there, as where
// a link is, unless `follow` has it held where the link leads. On Linux `by`
// is its path by its descriptor.
function hold(at, follow = false) {
  const s = numbers(through(at), follow);
  if (!s) return false;
  const one = { dev: s.dev, ino: s.ino, fd: null, by: null, follow, runs: null };
  try {
    if (process.platform !== "win32") one.fd = fs.openSync(through(at), fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | (follow ? 0 : fs.constants.O_NOFOLLOW));
    const by = `/proc/self/fd/${one.fd}`;
    if (process.platform === "linux" && fs.statSync(by).isDirectory()) one.by = by;
  } catch {
    // No descriptor is left for it, or no /proc is there: the numbers it has
    // now tell it, and the steps in it go by its name.
  }
  holding.set(at, one);
  return true;
}

// The path a step takes to `at`: on Linux by the descriptor of the innermost
// held folder it is in, and elsewhere `at` itself. A held folder goes by its
// name in the folder it is in, and is listed by `itself`.
function through(at) {
  let over = null;
  for (const [folder, { by }] of holding) if (by && folder !== at && inside(at, folder) && (!over || inside(folder, over))) over = folder;
  return over ? path.join(holding.get(over).by, path.relative(over, at)) : at;
}
const itself = (at) => (holding.has(at) && holding.get(at).by) || through(at);

// Lets go of the folder `at` and of those in it, but for a folder of the
// user's a run works in (share).
function drop(at) {
  for (const [folder, { fd, runs }] of holding) {
    if (runs || !inside(folder, at)) continue;
    holding.delete(folder);
    if (fd !== null) fs.closeSync(fd);
  }
}

// Holds a folder of the user's that `run` works in, so that on Linux its steps
// there stay in it whatever comes to its name right after a look (through).
// With `follow`, one that may be reached through a link that links.js lets pass,
// as /tmp is on a Mac, is held where that leads. Two runs of one process can
// work in one folder at once, so each lets go of it for itself (leave). A run
// inside another's part folder has nothing to hold: that run has.
function share(at, run, follow = false) {
  if (!run.way) return;
  still(at);
  const held = holding.has(at) || hold(at, follow);
  if (held) {
    const one = holding.get(at);
    one.runs = (one.runs || new Set()).add(run);
    if (standsAt(at)) return;
  }
  const why = `${shownPath(at)} was moved or removed, or another came in its place, while the run worked`;
  throw Object.assign(new Error(`Cannot write to ${shownPath(run.dir)}: ${why}`), { changed: true, at: null, why });
}

// Lets go of the user's folders `run` worked in, once its last step there is
// taken.
function leave(run) {
  working.delete(run);
  for (const [folder, { fd, runs }] of holding) {
    if (!runs || !runs.delete(run) || runs.size) continue;
    holding.delete(folder);
    if (fd !== null) fs.closeSync(fd);
  }
}

// Whether what stands at `place` is the folder held as `folder`.
function standsAt(folder, place = folder) {
  const { fd, by, dev, ino, follow } = holding.get(folder);
  const s = numbers(place, follow);
  if (!s) return false;
  try {
    const its = fd === null ? { dev, ino } : fs.fstatSync(fd, { bigint: true });
    if (s.dev === its.dev && s.ino === its.ino) return true;
    // A disk can give a folder another number at every look, as some reached
    // over a network do. Linux tells where the one held is all the same.
    return Boolean(by) && fs.readlinkSync(by) === fs.realpathSync.native(place);
  } catch {
    // Removed on a network disk, by another machine.
    return false;
  }
}

// Where the folder held as `folder` is now: under its name, or another one,
// in the folder it was made in, wherever that is now, or where Linux says that
// the one held is. Null where it is not there.
function nowAt(folder) {
  const parent = path.dirname(folder);
  const home = holding.has(parent) ? nowAt(parent) : parent;
  const at = (name) => path.join(home, name);
  if (home !== null) {
    if (standsAt(folder, at(path.basename(folder)))) return at(path.basename(folder));
    try {
      const name = fs.readdirSync(home).find((one) => standsAt(folder, at(one)));
      if (name !== undefined) return at(name);
    } catch {
      // Not there itself, or not this user's to look in.
    }
  }
  const { by } = holding.get(folder);
  try {
    const moved = by && fs.readlinkSync(by);
    return moved && standsAt(folder, moved) ? moved : null;
  } catch {
    return null;
  }
}

// The error for the path `at` where the way to the folder a run writes to is
// not the one it was (offWay), `at` being that folder, one on the way to it, or
// what is in it or in the run's own folder; or where a held folder of a run's
// own that `at` is in, or is, does not stand under its name any more, or the
// system does not let it be looked at; else null. It names the outermost, and
// where that is now. A folder of the user's is the way's to judge.
function changed(at) {
  for (const { way, dir, part, stages } of working) {
    const off = (inside(dir, at) || [dir, part, ...stages].some((own) => inside(at, own))) && offWay(way);
    if (off) return off;
  }
  const over = [...holding.keys()].filter((folder) => !holding.get(folder).follow && inside(at, folder));
  let folder;
  let now;
  try {
    if (over.every((one) => standsAt(one))) return null;
    folder = over.find((one) => !standsAt(one)) || over[0];
    now = nowAt(folder);
  } catch (err) {
    return err;
  }
  return Object.assign(new Error(`${path.basename(folder)}, a folder a run made in ${shownPath(path.dirname(folder))}, is not there any more, or something else stands in its place, so nothing is moved or removed through that name${now && now !== folder ? `; it is ${shownPath(now)} now` : ""}`), { changed: true, at: null });
}

// Asked right before each step that goes by the path `at`: throws where it
// leads through a held folder's name to something else.
function still(at) {
  const err = changed(at);
  if (err) throw err;
}

// Makes the folder `at` of the run's own, with the mode `mode` or that of any
// folder made there, and holds it. One that has something in it already is not
// the one just made. What cannot be held goes again, where it is as empty as
// it was made.
const swapped = (at) => Object.assign(new Error(`something else came in the place of ${path.basename(at)}, the folder the run had just made in ${shownPath(path.dirname(at))}`), { changed: true, at: null });
function make(at, mode) {
  still(at);
  fs.mkdirSync(through(at), { mode });
  let why = null;
  try {
    if (hold(at) && !fs.readdirSync(itself(at)).length) return;
  } catch (err) {
    why = err;
  }
  drop(at);
  try {
    fs.rmdirSync(through(at));
  } catch {
    // Not the folder it made.
  }
  throw why || swapped(at);
}

// Makes the folder `at` in a held one, with those on the way to it.
function makeIn(at) {
  if (holding.has(at)) return;
  makeIn(path.dirname(at));
  make(at);
}

// Gives a mode by `set`, and without its setuid, setgid and sticky bits where
// the system refuses it with them: some sandboxes let no program give a setgid
// bit, and the whole mode was refused for it. Where none is taken, as on some
// disks with FAT, it stays as that disk has it.
function chmod(set, mode) {
  for (const each of [mode & 0o7777, mode & 0o777]) {
    try {
      set(each);
      return;
    } catch {
      // The next one, or none.
    }
  }
}

// Makes the part folder `at`, this user's alone by the mode mkdir gives it. A
// mode changed after it can be refused, or take the group of a shared folder
// off all that is made there (kit lessons 3.37). MARK goes in it, by which a
// later run knows it should this one be killed outright: that run has no
// numbers of it. The group may not write to the mark, whatever the umask, so
// what it holds is what the run wrote.
//
// Another user who may write in the folder it is made in can put one of theirs
// at its name before it is held, as empty, and open to all. So whose it is is
// looked at then. A disk that gives all it holds to one user, whoever makes it,
// as one with FAT may be mounted, gives the mark to that user too. One of this
// user's that is open to others all the same is shut by its descriptor, as
// where the access lists of a disk count for more than the mode asked for, and
// counts only where nobody has put anything in it by then.
function makePart(at) {
  make(at, 0o700);
  const { fd, ino } = holding.get(at);
  const mark = through(path.join(at, MARK));
  let marked = true;
  try {
    fs.writeFileSync(mark, String(ino), { flag: "wx", mode: 0o644 });
  } catch {
    // As on a full disk: a later run leaves the folder where it is then.
    marked = false;
  }
  if (fd === null || uid() === null) return;
  const s = fs.fstatSync(fd);
  const bare = () => !fs.readdirSync(itself(at)).some((name) => name !== MARK);
  if (s.uid === uid() || (marked && lstat(mark).uid === s.uid)) {
    if (!(s.mode & 0o077)) return;
    if (bare()) {
      chmod((mode) => fs.fchmodSync(fd, mode), (s.mode & 0o7000) | 0o700);
      if (bare()) return;
      chmod((mode) => fs.fchmodSync(fd, mode), s.mode);
    }
  }
  if (marked) fs.rmSync(mark, { force: true });
  drop(at);
  throw swapped(at);
}

// Opens the part folder `at`, which stays with the earlier files in its .old,
// and that .old to those whom a folder made there is open to, by the mode of
// one made in it for a moment: in a team's folder the files are the team's.
// They are the user's own and stay where they are, so a mode is changed here.
function reopen(at) {
  const any = path.join(at, PLAIN);
  make(any);
  const { mode } = lstat(through(any));
  drop(any);
  fs.rmdirSync(through(any));
  for (const folder of [path.join(at, ".old"), at]) {
    if (!holding.has(folder) && !hold(folder)) continue;
    const { fd } = holding.get(folder);
    if (fd !== null) chmod((each) => fs.fchmodSync(fd, each), mode);
  }
}

// Whether the held folder `at` is a part folder that a run of this user's
// made: its MARK is this user's own file and holds the folder's number.
function known(at) {
  try {
    const mark = through(path.join(at, MARK));
    const s = lstat(mark);
    return s.isFile() && (uid() === null || s.uid === uid()) && readDoc(mark, 32) === String(holding.get(at).ino);
  } catch {
    return false;
  }
}

// A system error's reason without the call and the path Node adds to it:
// "no space left on device (ENOSPC)". Node's own message for a write that
// fails names no file, so what was written is said with it (save). Node 24's
// fs.rmSync words its errors in its own way, "EACCES, Permission denied:
// '<path>'", and with no code where it has none for it, ", Unknown error:
// Read-only file system '<path>'". Windows gives UNKNOWN for a share it cannot reach.
function reason(err) {
  const text = String((err && err.message) || err);
  const m = /^(?:(E[A-Z0-9]+|UNKNOWN)[:,]|, Unknown error:) (.+?)(?:, [a-z_]+(?: '.*)?|:? '.*)?$/s.exec(text);
  return m ? `${m[2].charAt(0).toLowerCase()}${m[2].slice(1)}${m[1] ? ` (${m[1]})` : ""}` : text;
}

// What to do when the disk a file goes to is full, said after the reason:
// the disk of the folder it is in, or of the temp folder for one in a temp
// folder of the run's own (tempDir), as a render's clips are, which goes
// with the run. The folder is named as it is once the runs have ended well
// (shown), not as the new one: a run inside another's part folder, as the
// stills of an address are, has its folder in that part folder.
function full(file) {
  const dir = path.dirname(path.resolve(file));
  const temp = [...temps.keys()].some((folder) => inside(dir, folder));
  return `The disk of ${shownPath(temp ? os.tmpdir() : dir)} is full: free some room and run again`;
}

// Writes a file, and fails with the file and the reason.
function save(file, data) {
  still(file);
  try {
    fs.writeFileSync(through(file), data);
  } catch (err) {
    throw new Error(`writing ${newPath(file)}: ${reason(err)}${err.code === "ENOSPC" ? `. ${full(file)}` : ""}`);
  }
}

// The files and folders a plain copy of the folder at the real place `from`
// holds, every link followed, at any depth: visit(place, rel, folder) for each,
// in the order of their names, a folder before what is in it, `place` being the
// real place look(source, rel, folder) gives it, by which what is in a folder
// is found. Left out are a link that leads nowhere, through a file too, or back
// to a folder the copy is inside of, sockets and the like, and what
// launch-film's own runs keep there. `trail` holds the real places of the
// folders the copy is inside of.
const NOWHERE = new Set(["ENOENT", "ENOTDIR", "ELOOP", "ENAMETOOLONG"]);
function eachPlain(from, look, visit, trail, rel = "") {
  for (const name of fs.readdirSync(from).sort()) {
    if (name.startsWith(".launch-film-")) continue;
    const source = path.join(from, name);
    const at = rel ? path.join(rel, name) : name;
    let s;
    try {
      s = fs.statSync(source);
    } catch (err) {
      if (!NOWHERE.has(err.code)) throw err;
      if (nameless(source)) throw unnamed(at);
      continue;
    }
    const folder = s.isDirectory();
    if (!folder && !s.isFile()) continue;
    const place = look(source, at, folder);
    if (folder && trail.includes(place)) continue;
    visit(place, at, folder);
    if (folder) eachPlain(place, look, visit, [...trail, place], at);
  }
}

// Whether the name of `at` is not UTF-8 on its disk: it is read as another one
// then, a character that stands for what is no text in it, and nothing is there
// by that name. What has such a name is told of: left out, a file of the user's
// would go with the earlier folder.
const nameless = (at) => at.includes("\ufffd") && !lstat(at);
const unnamed = (rel) => Object.assign(new Error(`${saidPath(rel)} in it has a name that is not UTF-8, so it cannot be copied: rename it, or move it elsewhere`), { unnamed: true });

// Copies the file at the real place `from` to `to`. A look at a name and a read
// by it are two steps: a link that comes there in between is not followed, a
// pipe holds the run up for nothing (kit lessons 3.2), and Linux says of what
// was opened where it is, whatever folder on the way has another in its place.
function copyFile(from, to) {
  const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;
  const fd = fs.openSync(from, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  try {
    let by = from;
    if (process.platform === "linux" && fs.existsSync(`/proc/self/fd/${fd}`)) by = `/proc/self/fd/${fd}`;
    if (!fs.fstatSync(fd).isFile() || (by !== from && !onePlace(fs.readlinkSync(by), from))) throw new Error("something else came in its place as it was copied: run again");
    fs.copyFileSync(by, to);
  } finally {
    fs.closeSync(fd);
  }
}

// Copies a folder as plain files and folders, every link in it followed and
// what it leads to copied, at any depth (fs.cpSync's dereference follows only
// a link at the top), so what works on the copy never reaches through a link.
// What eachPlain leaves out is left out. The folders take the mode and the
// default ACL of where they are made, as the part folder does. A folder
// cannot be copied into itself. A link in it to a file or a folder outside
// it (confine.js, placeIn) is refused before anything is copied, as the copy
// would make what it leads to the folder's own: the error's `held` is the
// link's path from the folder, and its `folder` says whether a folder is
// there. Links that stay in the folder are followed, and so is `from` where
// it is one itself. `real` is its real place, which who judged the folder
// gives: the copy is held to it, whatever another program puts at the
// folder's name since.
function copyPlain(from, to, real = fs.realpathSync.native(from)) {
  if (inside(path.join(fs.realpathSync.native(path.dirname(to)), path.basename(to)), real)) throw new Error(`${newPath(to)} is inside ${shownPath(from)}`);
  const look = (source, rel, folder) => {
    const place = placeIn(real, source);
    if (!place) throw Object.assign(new Error(`${shownPath(path.join(from, rel))} leads out of ${shownPath(from)} through a link`), { held: rel, folder });
    if (nameless(place)) throw unnamed(rel);
    return place;
  };
  eachPlain(real, look, () => {}, [real]);
  still(to);
  fs.mkdirSync(through(to), { recursive: true });
  // Looked at again as it is copied, in case a link changed since, and copied
  // from the place it was found at.
  eachPlain(real, look, (place, rel, folder) => {
    // Every file of a kit is one the run was given (doc.js), but for hidden
    // ones, as the .DS_Store the Finder writes there when it likes.
    if (!folder && !path.basename(rel).startsWith(".")) asGiven(path.join(from, rel));
    still(to);
    const copy = through(path.join(to, rel));
    if (folder) fs.mkdirSync(copy, { recursive: true });
    else copyFile(place, copy);
  }, [real]);
}

// A name on one line, as a message has it (confine.js, oneLine), and a
// backslash in it doubled, as in launch-film-kept.txt, which a person reads
// with cat.
const plain = (name) => oneLine(String(name).replace(/\\/g, "\\\\"));

// Removes what is at `at`, under a name no other run gives, and returns
// whether it is gone: a folder another program is still writing to, or holds
// open (on Windows), may stay, and why(err) is told the reason. It is tried
// six times over 1.5 s, and looked for after each: Node 24's fs.rmSync gives
// up without an error, and leaves the folder, once something in it is gone
// before it comes to it, as when a Chrome that is ending removes its own
// files (of 20 folders of 400 files that another process emptied meanwhile
// it left 20, and Node 22 none), and its own retries do not wait. A folder
// still there is removed by the system's own call, which takes an empty one
// and says why another stays. What is in a folder that is held goes one entry
// after another (clearOut).
const AGAIN = new Set(["EBUSY", "EMFILE", "ENFILE", "ENOENT", "ENOTEMPTY", "EPERM"]);
function remove(at, why = () => {}) {
  for (let tries = 1; ; tries++) {
    try {
      if ([...holding.keys()].some((folder) => inside(at, folder))) {
        clearOut(at);
        return true;
      }
      fs.rmSync(at, { recursive: true, force: true });
      const left = lstat(at);
      if (left && left.isDirectory()) fs.rmdirSync(at);
      else if (left) fs.unlinkSync(at);
      return true;
    } catch (err) {
      // Node 24 gives an error it has no words for no code.
      const other = err.changed ? err : changed(at);
      if (other || tries > 5 || (err.code && !AGAIN.has(err.code))) {
        why(other || err);
        return false;
      }
    }
    pause(100 * tries);
  }
}
// Removes what is at `at`, a held folder or in one, with each folder on the
// way down held while it is gone through, and a look right before each entry:
// Node 22's fs.rmSync goes through a folder by its name to the end, whatever
// came to stand there meanwhile. The mark goes last, so a part folder whose
// removal is cut short is known for one all the same, and one with nothing
// but its mark in it goes with no descriptor left to read it.
function clearOut(at) {
  const s = lstat(through(at));
  still(at);
  if (!s) return;
  if (!s.isDirectory()) {
    fs.rmSync(through(at), { force: true });
    return;
  }
  const here = !holding.has(at);
  // A link that came there since is no folder to go through: the next try
  // takes it as what it is.
  if (here && !hold(at)) throw new Error(`something else came in the place of ${shownPath(at)}`);
  try {
    let names = [MARK];
    try {
      names = fs.readdirSync(itself(at)).sort((a, b) => (a === MARK) - (b === MARK));
    } catch (err) {
      if (!["EMFILE", "ENFILE"].includes(err.code)) throw err;
    }
    for (const name of names) clearOut(path.join(at, name));
    still(at);
    fs.rmdirSync(through(at));
    drop(at);
  } finally {
    if (here) drop(at);
  }
}

function stoppedError() {
  return Object.assign(new Error("stopped"), { stopped: true });
}

// A path or a message with the part folders in it, as the paths will be
// once the runs have ended well: the innermost run's first.
function shown(text) {
  let s = String(text);
  for (let i = places.length - 1; i >= 0; i--) s = s.split(places[i][0]).join(places[i][1]);
  return s;
}

// A failure's message, as shown(), with a file in a part folder named as
// the new one: the run made it, and the earlier file of that name, which
// it does not touch, is as it was. A path in quotes, as Node's own errors
// give it, is named so too, before its quote.
function said(text) {
  const mark = "\u0001";
  let s = String(text);
  for (let i = places.length - 1; i >= 0; i--) {
    const [part, target] = places[i];
    s = s.split(part + path.sep).join(`${mark}${target}${path.sep}`).split(part).join(target);
  }
  return s.replace(/\u0001+/g, mark).replace(/(^|[\s(])(['"]?)\u0001/g, "$1the new $2").split(mark).join("");
}

// A path as a message says it, as shown() and as said() have it: on one line
// and cut in the middle past 300 characters (confine.js). A refusal of an --out
// of 1,600 bytes held it whole, twice.
const shownPath = (at) => saidPath(shown(at));
const newPath = (at) => saidPath(said(at));

// However the process ends, no part folder of a run that has not ended is
// left behind, no temp folder, and no process the runs started.
function hook() {
  if (hooked) return;
  hooked = true;
  process.on("exit", endAll);
}

// Makes `dir`, with each folder above it that is not there. The first of
// them is made by itself: where the system answers ENOENT for a folder in one
// that is there, as it does in /proc, Node's recursive mkdir, in 22 and 24
// alike, asks for the one above, is told that it is there, and asks for the
// same one again, for good, with the process held.
function makeFolder(dir) {
  let first = null;
  // Up to the root at most: on Windows a drive that is not there has none.
  for (let at = path.resolve(dir); !fs.existsSync(at) && path.dirname(at) !== at; at = path.dirname(at)) first = at;
  try {
    if (first) fs.mkdirSync(first);
  } catch (err) {
    // One another process made meanwhile is left to the call below.
    if (err.code !== "EEXIST") throw err;
  }
  fs.mkdirSync(dir, { recursive: true });
}

// Begins a run that makes files for the folder `dir`. run.out(name) is
// where it writes the output `name` (a file, or a folder it adds its files
// to), run.folder(name) where it writes a folder that replaces the one of
// that name; run.part is its part folder, for work files. It goes by the way
// to `dir` that was looked at before any work (claim), or by one it looks at
// now with `given` (wayTo), as where launch-film is used as a library. A run
// inside another's part folder has none: the other run goes to the user's
// folder.
function begin(dir, given) {
  if (stopping) throw stoppedError();
  const target = path.resolve(dir);
  const none = noFolder(target);
  if (none) throw new Error(none);
  const way = [...open].some((r) => inside(target, r.part)) ? null : ways.get(target) || wayTo(dir, given);
  ways.delete(target);
  const off = way && offWay(way, false);
  if (off) throw off;
  const there = Boolean(lstat(target));
  const home = there ? target : path.dirname(target);
  // The first folder there, which the new ones go in.
  const base = nearest(home);
  const missing = [];
  for (let at = home; at !== base; at = path.dirname(at)) missing.unshift(at);
  const run = {
    dir: target,
    part: path.join(home, partName()),
    way,
    existed: there,
    // The folders it made for its part folder, the innermost first.
    made: [],
    outputs: new Map(),
    // What a folder of the run's that goes in whole takes the place of, by its
    // name, as it was when the run asked for it (cameThere).
    had: new Map(),
    // Part folders made in folders on another disk, as the run commits.
    stages: [],
    ended: false,
    // Its failure has said what became of its folder.
    said: false,
    out: (name) => output(run, name, false),
    folder: (name) => output(run, name, true),
    commit: () => commit(run),
    discard: () => discard(run),
  };
  if (way) working.add(run);
  try {
    if (lstat(base)) share(base, run, true);
    for (const at of missing) makeOnWay(at, run);
    makePart(run.part);
  } catch (err) {
    // The folders it made go, and the refusal names the folder it could
    // not write in, not the part folder, which is the run's own business.
    unmake(run);
    leave(run);
    if (err.why) throw err;
    // A folder that is there and takes none, as /proc, is not told of as one
    // that is not there.
    throw new Error(`cannot write in ${shownPath(base)}: ${err.code === "ENOENT" && fs.existsSync(base) ? "the system makes no folder there (ENOENT)" : reason(err)}`);
  }
  places.push([run.part, target]);
  open.add(run);
  hook();
  return run;
}

// Makes the folder `at` on the way to the folder `run` writes to, in the one
// above it, which is held, and holds it. Another run can have made it in the
// meantime: it is not this one's to remove then.
function makeOnWay(at, run) {
  still(at);
  let made = false;
  try {
    fs.mkdirSync(through(at));
    made = true;
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
  }
  if (made) run.made.unshift(at);
  if (made && !hold(at)) throw swapped(at);
  share(at, run, true);
}

// Removes the folders `run` made on the way to the one it writes to, the
// innermost first. Empty ones only: another run may be at work in one.
function unmake(run) {
  for (const at of run.made) {
    try {
      still(at);
      fs.rmdirSync(through(at));
    } catch {
      break;
    }
  }
}

function output(run, name, whole) {
  if (!name || name !== path.basename(name) || name.startsWith(".launch-film-")) throw new Error(`"${name}" cannot be an output's name`);
  still(run.part);
  run.outputs.set(name, whole || run.outputs.get(name) || false);
  if (whole && !run.had.has(name)) run.had.set(name, { was: numbers(path.join(run.dir, name)), names: new Set(namesIn(path.join(run.dir, name))) });
  return path.join(run.part, name);
}

// The files in a folder and in those below it, by their paths from it: none of
// a link, of one that is not there or this user may not look into, nor one
// whose name starts with a dot, as a file manager's own notes do.
function namesIn(folder) {
  const names = [];
  const look = (at, rel) => {
    let there = [];
    try {
      if (lstat(at).isDirectory()) there = fs.readdirSync(at, { withFileTypes: true });
    } catch {
      return;
    }
    for (const one of there) {
      if (one.name.startsWith(".")) continue;
      if (one.isDirectory()) look(path.join(at, one.name), path.join(rel, one.name));
      else names.push(path.join(rel, one.name));
    }
  };
  look(folder, "");
  return names;
}

// A file that came to a folder that goes whole while `run` worked, as a logo
// someone put in brand/ while a plan read the site, as an error, or null: it
// would go with the earlier folder, though it is no earlier run's. A plan that
// ended meanwhile put its own brand/ there whole, another folder, with its kit's
// brand.json: that one is the earlier run's now.
function cameThere(run) {
  for (const [name, { was, names }] of run.had) {
    const folder = path.join(run.dir, name);
    const now = numbers(folder);
    if (now && !(was && was.dev === now.dev && was.ino === now.ino) && lstat(path.join(folder, "brand.json"))) continue;
    const one = namesIn(folder).find((each) => !names.has(each));
    if (one !== undefined) return Object.assign(new Error(`${shownPath(path.join(run.dir, name, one))} came there while the run worked, and would go with the earlier ${name}: move it out of there, and run again`), { at: null });
  }
  return null;
}

// Runs fn(run) and puts its outputs in place when it resolves; removes them
// when it throws, and where a file the run was given is no longer the one it
// read (doc.js). `given` tells of the files of the user's it reads (begin).
async function within(dir, fn, given) {
  const run = begin(dir, given);
  try {
    const result = await fn(run);
    allAsGiven();
    await run.commit();
    return result;
  } catch (err) {
    run.discard();
    throw err;
  }
}

function ended(run) {
  run.ended = true;
  open.delete(run);
}

// Renames; on Windows a file another program holds open (a virus scanner
// looking at a new file) may be let go of in a moment, so a refused rename
// is tried again a few times, unless `done()` says there is no point.
function rename(from, to, done = () => false) {
  for (let tries = 0; ; tries++) {
    still(from);
    still(to);
    try {
      fs.renameSync(through(from), through(to));
      return;
    } catch (err) {
      if (process.platform === "win32" && ["EPERM", "EBUSY", "EACCES"].includes(err.code) && tries < 5 && !done()) {
        pause(100);
        continue;
      }
      throw err;
    }
  }
}

// Renames the held folder `from` to `to` and lets go of it. Anything else
// that came to its name right then goes back there. Only where it is held
// open: a disk with FAT can give a folder another number with its new name.
function renameHeld(from, to, done) {
  rename(from, to, done);
  if (holding.get(from).fd !== null && !standsAt(from, through(to))) {
    fs.renameSync(through(to), through(from));
    rename(from, to);
  }
  drop(from);
}

// Moves one entry, and notes the move so it can be undone. The part folder
// the earlier files go aside in is in the folder the new ones go to, so a look
// at it tells of that folder as well.
function move(ctx, from, to, rel) {
  still(ctx.old);
  try {
    rename(from, to);
  } catch (err) {
    throw Object.assign(err, { at: rel });
  }
  ctx.moved.push([from, to]);
}

// Puts one output in place: a file, or a folder named whole, replaces the
// one there (moved aside into the `old` folder of ctx, by its path from
// ctx.home); another folder takes its files in one by one, so the files
// there that this run does not make stay. A folder on another disk than the
// new files gets them through a part folder of its own in it, the earlier
// files aside there too.
function place(ctx, from, to, rel, whole) {
  const isFolder = fs.lstatSync(through(from)).isDirectory();
  const there = lstat(to);
  if (there && isFolder && !isDir(to)) throw Object.assign(new Error("a file is where this run puts a folder"), { at: rel });
  if (there && !isFolder && there.isDirectory()) throw Object.assign(new Error("a folder is where this run puts a file"), { at: rel });
  if (there && isFolder && !whole) {
    if (there.isSymbolicLink()) throw linkThere(to);
    share(to, ctx.run);
    let into = ctx;
    let source = from;
    if (fs.statSync(to).dev !== fs.statSync(from).dev) {
      source = path.join(to, partName());
      makePart(source);
      ctx.run.stages.push(source);
      for (const name of fs.readdirSync(itself(from))) {
        if (name.startsWith(".")) continue;
        still(from);
        still(source);
        fs.cpSync(through(path.join(from, name)), through(path.join(source, name)), { recursive: true });
      }
      into = { ...ctx, old: path.join(source, ".old"), home: to };
    } else if (!hold(source)) throw Object.assign(new Error("something else came in the place of a folder the run made"), { at: rel });
    // Listed first and looked at after, so the names are the run's own.
    const names = fs.readdirSync(itself(source));
    still(source);
    for (const name of names) if (!name.startsWith(".")) place(into, path.join(source, name), path.join(to, name), path.join(rel, name), false);
    return;
  }
  if (there) {
    const aside = path.join(ctx.old, path.relative(ctx.home, to));
    if (!holding.has(ctx.old)) make(ctx.old, 0o700);
    makeIn(path.dirname(aside));
    move(ctx, to, aside, rel);
  }
  move(ctx, from, to, rel);
}

// The refusal of the link `to` where the run adds its files to a folder, as a
// frames/ that came there while a film was made: no file goes in through it.
const linkThere = (to) => Object.assign(new Error(`${shownPath(to)} is a link, and launch-film writes to no folder that is one: take it away, and run again`), { at: null });

// A process's fields in /proc/<pid>/stat after its name (Linux), else null:
// [1] is its parent's pid, [19] when it started in clock ticks since boot.
function statOf(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  } catch {
    return null;
  }
}

// When a process started, in ms, where /proc tells (Linux), else null.
function startOf(pid) {
  try {
    const ticks = Number((statOf(pid) || [])[19]);
    const boot = Number(/^btime (\d+)$/m.exec(fs.readFileSync("/proc/stat", "utf8"))[1]);
    // The clock ticks a hundred times a second on Linux.
    return Number.isFinite(ticks) && boot ? (boot + ticks / 100) * 1000 : null;
  } catch {
    return null;
  }
}

// Whether a lock made at `made` and holding `pid` (0 when it never got one)
// was left by a process killed outright: its process is gone, or the pid is
// this process's own or that of a process started after the lock was made
// (a pid used again, as in a container where every run has the same one),
// or the lock is older than a commit takes.
function leftBehind(pid, made) {
  if (Date.now() - made > LOCK_STALE) return true;
  if (!pid) return Date.now() - made > 2000;
  if (pid === process.pid || !running(pid)) return true;
  const started = startOf(pid);
  return started !== null && started > made + 2000;
}

// What is in the lock at `at`: the pid it holds (0 when it has none yet), its
// stat, null once it is gone, and whether it is a run's lock at all, a folder
// with nothing but a pid in it, or what a network disk keeps of one that is
// read as it goes. The pid is read as a document is (doc.js), as a run that
// found a named pipe of that name there waited on it for good.
function readLock(at) {
  let pid = 0;
  let names = [];
  try {
    names = fs.readdirSync(itself(at));
    pid = Number(readDoc(through(path.join(at, "pid")), PID_MOST)) || 0;
  } catch {
    // Not written yet, let go meanwhile, or no pid of a run's.
  }
  const s = lstat(through(at));
  return { pid, s, ours: Boolean(s) && s.isDirectory() && names.every((name) => name === "pid" || name.startsWith(".nfs")) };
}

// Removes the lock at `at`: its pid, and then the folder, so one that holds
// anything else stays, whole. In one go, as its name is one every run gives:
// a run that waits for it makes its own there at once, which a second look
// would take for this one.
function unlock(at) {
  if (!holding.has(at) && !hold(at)) return;
  for (let tries = 0; tries < 6; tries++) {
    try {
      if (readLock(at).ours) {
        still(at);
        fs.rmSync(through(path.join(at, "pid")), { force: true });
        fs.rmdirSync(through(at));
      }
      break;
    } catch (err) {
      // Taken over by its age, or, on Windows, held open for a moment.
      if (err.code === "ENOENT" || !AGAIN.has(err.code)) break;
    }
    pause(100);
  }
  drop(at);
}

// Moves aside a lock a run killed outright left. One run at a time does:
// another may have done it first and yet another have taken the lock since,
// and a run that moved "the" lock on what it read before would move that
// live lock and commit alongside it. So it makes the folder TAKING, reads the
// lock again, the pid and the time from the one lock, and moves it only if it
// is still one left behind. A folder TAKING that a run killed in those few
// moments left is removed by its age. Returns true when the lock is gone,
// null when it is still there (for this run to wait for), or, for a lock left
// behind that cannot be moved aside, why not: another user's in a folder with
// the sticky bit, or one a program holds open on Windows.
function takeOver(at) {
  const taking = path.join(path.dirname(at), TAKING);
  still(taking);
  try {
    fs.mkdirSync(through(taking));
  } catch (err) {
    if (err.code !== "EEXIST") return err.code || err.message;
    const s = lstat(through(taking));
    if (s && Date.now() - s.mtimeMs > TAKING_STALE) {
      try {
        fs.rmdirSync(through(taking));
      } catch {
        // Another run's by now, or not this user's to remove.
      }
    }
    return null;
  }
  const aside = `${at}-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  let moved = false;
  try {
    const { pid, s, ours } = readLock(at);
    if (!s) return true;
    if (!ours || !leftBehind(pid, s.mtimeMs)) return null;
    still(at);
    fs.renameSync(through(at), through(aside));
    // What came to the lock's name right then and is none goes back there.
    if (!readLock(aside).ours) {
      fs.renameSync(through(aside), through(at));
      return null;
    }
    moved = true;
  } catch (err) {
    // Gone meanwhile: the run that held it let go. The way to the folder gone
    // wrong is told of at the next try (lock).
    return err.code === "ENOENT" || err.changed ? true : err.code || err.message;
  } finally {
    try {
      fs.rmdirSync(through(taking));
    } catch {
      // Taken for one left behind: the run that did goes on regardless.
    }
  }
  if (moved) unlock(aside);
  return true;
}

// Takes the commit lock of `dir`: a folder named LOCK in it, holding the pid
// of the process that has it. A lock left by a process killed outright is
// taken over (leftBehind, takeOver). Waits for its turn, and gives up when
// the run is stopped. Errors name the lock by its path from `base`, the
// run's folder. Returns what lets it go.
async function lock(dir, base = dir) {
  const at = path.join(dir, LOCK);
  const since = Date.now();
  for (;;) {
    if (stopping) throw stoppedError();
    still(at);
    let made = false;
    try {
      make(at);
      made = true;
      fs.writeFileSync(through(path.join(at, "pid")), String(process.pid), { flag: "wx" });
      return () => unlock(at);
    } catch (err) {
      // Taken over before it got its pid, its run held up for seconds: it
      // is lost, and the next try is as good as the first. So it is where
      // the other run's pid is there already, or its lock in this one's place.
      if (!err.changed && err.code !== "EEXIST" && !(made && err.code === "ENOENT")) {
        // One that could not get its pid, as on a full disk, is not left.
        if (made) unlock(at);
        throw Object.assign(err, { at: path.relative(base, at) });
      }
      drop(at);
    }
    const { pid, s, ours } = readLock(at);
    if (s && !ours) throw Object.assign(new Error(`${shownPath(at)} stands where a run makes its lock, and is none: move it elsewhere, and run again`), { at: null });
    // Why a lock left behind could not be moved aside. Such a lock is waited
    // for as one another run holds, and then refused.
    let stuck = null;
    if (s && leftBehind(pid, s.mtimeMs)) {
      const taken = takeOver(at);
      if (taken === true) continue;
      stuck = taken;
    }
    if (Date.now() - since > LOCK_WAIT) {
      const whose = s && uid() !== null && s.uid !== uid() ? `, which belongs to another user (uid ${s.uid}),` : "";
      throw Object.assign(new Error(stuck ? `${shownPath(at)}${whose} was left by a launch-film run that is gone and cannot be moved aside (${stuck}). Remove it and run again`
        : `another launch-film run has been putting its files in ${shownPath(dir)} for ${LOCK_WAIT / 1000} s. If no other launch-film run is at work there, remove ${shownPath(at)}${whose} and run again`), { at: null });
    }
    await sleep(20);
  }
}

// Whether this user may not move what other users own in the folder `dir`:
// it has the sticky bit, as /tmp has, and is not this user's, so only the
// owner of a file in it may move it, or root.
function sticky(dir) {
  const me = uid();
  if (me === null || me === 0) return false;
  try {
    const s = fs.statSync(dir);
    return Boolean(s.mode & 0o1000) && s.uid !== me;
  } catch {
    return false;
  }
}

// Why the earlier file `to`, whose lstat is `there`, is not replaced: it is
// this user's own and this user may not write it, as a file the user made
// read-only, which a rename would replace without a word where writing it
// would fail. `would` says what became of it. A file of another user's that
// this one may not write is replaced as the folder allows, when the folder
// lets this user write in it: makersmcp's worker copies an earlier job's
// files into a new job's folder as its own, which the job's user may read
// and not write, and a render there failed once its clips had rendered. In
// a folder with the sticky bit no rename of this user's moves it (sticky),
// and the commit failed at the move, once all the work was done. null when
// it is replaced.
function heldBack(to, there, would = "so it was not replaced") {
  if (!there.isFile()) return null;
  if (uid() !== null && there.uid !== uid()) {
    if (!sticky(path.dirname(to))) return null;
    return Object.assign(new Error(`${shownPath(to)} is another user's file in a folder with the sticky bit, ${would}: have that user remove it, or write the new files in another folder, and run again`), { at: null });
  }
  try {
    fs.accessSync(to, fs.constants.W_OK);
    return null;
  } catch (err) {
    return Object.assign(new Error(`${shownPath(to)} may not be written (${err.code}), ${would}: make it writable or remove it, and run again`), { at: null });
  }
}

// What the outputs find where they go, read before anything moves (found):
// the folders already there that take their files one by one, which a run
// takes turns for, and the first thing there that holds the run's files back:
// an earlier file it does not replace (heldBack), or a link where it adds its
// files to a folder, which no lock is made through either.
function survey(from, to, whole, found) {
  const there = lstat(to);
  if (!there) return found;
  const isFolder = fs.lstatSync(through(from)).isDirectory();
  if (isFolder && !whole && there.isSymbolicLink()) found.back = found.back || linkThere(to);
  else if (isFolder && !whole && isDir(to)) {
    found.folders.push(to);
    for (const name of fs.readdirSync(itself(from))) if (!name.startsWith(".")) survey(path.join(from, name), path.join(to, name), false, found);
  } else if (!isFolder && !found.back) found.back = heldBack(to, there);
  return found;
}

// The refusal the commit would give for an earlier file of `names` in the
// folder `dir` (heldBack), or for one of them that is a folder this user may
// not write in, as the run puts its files in it or moves it aside whole; or
// for a file where the run puts a folder, a name with a / at its end, or a
// folder where it puts a file; or null. Asked before a run's long work, as a
// render's clips or a plan's read of the site, so that it comes first: a file
// named frames was told of once a film in one go had rendered. What cannot be
// looked at, in a folder this user may not search or through a loop of links,
// is left to the run, which says why as it begins (begin).
function heldBackIn(dir, names) {
  for (const name of names) {
    const folder = name.endsWith("/");
    const to = path.join(path.resolve(dir), folder ? name.slice(0, -1) : name);
    let there;
    try {
      there = lstat(to);
    } catch {
      return null;
    }
    if (!there) continue;
    if (there.isDirectory()) {
      if (!folder) return `${shownPath(to)} is a folder, and the run puts a file there: move it elsewhere, and run again`;
      try {
        fs.accessSync(to, fs.constants.W_OK);
      } catch (err) {
        return `${shownPath(to)} may not be written in (${err.code}), so the run would not change it: make it writable, and run again`;
      }
      continue;
    }
    // A link to a folder is replaced itself, as a brand/ that is one, or has
    // been refused before (claim).
    if (folder && isDir(to)) continue;
    if (folder) {
      const lost = lostLink(to);
      return lost ? `${lost}: take it away, and run again` : `${shownPath(to)} is a file, and the run puts a folder there: move it elsewhere, and run again`;
    }
    const held = heldBack(to, there, "so the run would not replace it");
    if (held) return held.message;
  }
  return null;
}

// Puts the run's outputs in place. Only the wait for its turn gives way: the
// moves are synchronous, so no stop comes in the middle of them. A move that
// fails puts back what was moved.
async function commit(run) {
  if (run.ended) return;
  if (stopping) throw stoppedError();
  const { part, dir } = run;
  // Looked for first, and the folder looked at after, so none of the run's
  // files is taken for one it did not write.
  const names = [...run.outputs.keys()].filter((name) => lstat(through(path.join(part, name))));
  const other = changed(part);
  if (other) throw failed(run, other, [], []);
  let from = part;
  if (!lstat(dir)) {
    // The run makes the folder: a plain one made in its part folder takes the
    // outputs and is moved out. The part folder, shut as it is, goes with the
    // work files.
    from = path.join(part, PLAIN);
    try {
      make(from);
      for (const name of names) rename(path.join(part, name), path.join(from, name));
    } catch (err) {
      throw failed(run, err, [], []);
    }
    try {
      renameHeld(from, dir, () => Boolean(lstat(dir)));
      return finish(run, names);
    } catch (err) {
      // Made meanwhile by another run: the files go in one by one, below.
      if (!lstat(dir)) throw failed(run, err, [], []);
    }
  }
  // Another run putting its files here waits for this one, and this one for
  // it, and a run that puts its files in a folder here alone (frames, stills
  // or check on their own) takes turns with this one: what each finds there
  // is read once it has its turn, and read again until no new folder has
  // come up meanwhile. All the locks are held before the first move.
  const letGo = [];
  const free = () => {
    for (const go of letGo.reverse()) go();
    letGo.length = 0;
  };
  let found;
  try {
    share(dir, run);
    letGo.push(await lock(dir));
    const taken = new Set();
    for (;;) {
      found = { folders: [], back: null };
      for (const name of names) survey(path.join(from, name), path.join(dir, name), run.outputs.get(name), found);
      const more = found.folders.filter((folder) => !taken.has(folder));
      if (!more.length) break;
      for (const folder of more) {
        share(folder, run);
        letGo.push(await lock(folder, dir));
        taken.add(folder);
      }
    }
  } catch (err) {
    free();
    if (err.stopped) throw err;
    throw failed(run, err, [], []);
  }
  try {
    const came = found.back || cameThere(run);
    if (came) throw failed(run, came, [], []);
    const ctx = { run, old: null, home: dir, moved: [] };
    try {
      // The earlier files go aside in a part folder in this folder: the
      // run's own, or, when the run's is next to it (the folder was made
      // meanwhile), one made here for them.
      let aside = part;
      if (path.dirname(part) !== dir) {
        aside = path.join(dir, partName());
        makePart(aside);
        run.stages.push(aside);
      }
      ctx.old = path.join(aside, ".old");
      for (const name of names) place(ctx, path.join(from, name), path.join(dir, name), name, run.outputs.get(name));
    } catch (err) {
      // Undone in reverse: each new file back to where it came from, each
      // earlier one back from where it was put aside.
      const asides = [part, ...run.stages];
      const stuck = [];
      const left = [];
      for (const [from, to] of ctx.moved.reverse()) {
        try {
          rename(to, from);
        } catch {
          if (asides.some((a) => inside(to, a))) stuck.push(to);
          else left.push(whereNow(to));
        }
      }
      throw failed(run, err, stuck, left);
    }
  } finally {
    free();
  }
  finish(run, names);
}

// Where the run's file `at` is now, for a message: in the folder it was put in,
// which can have another name by then, and another folder the one it had.
function whereNow(at) {
  const [folder] = [...holding.keys()].filter((one) => one !== at && inside(at, one)).sort((a, b) => b.length - a.length);
  const now = folder && nowAt(folder);
  if (now === null) return `${shown(path.relative(folder, at))} in the folder that was ${shownPath(folder)}, wherever that is now`;
  return shownPath(now ? path.join(now, path.relative(folder, at)) : at);
}

// The folder a lock or a move refused with EACCES needed to write in: the
// folder the lock is in, a folder moved aside whole, or the folder a file is
// in, by `rel`, its path from the run's folder `dir`.
function writtenIn(dir, rel) {
  const at = path.join(dir, rel);
  if (path.basename(rel) === LOCK) return path.dirname(at);
  const s = lstat(at);
  return s && s.isDirectory() ? at : path.dirname(at);
}

// Why a commit failed, said for the person who runs it again. On Windows a
// file another program holds open, as a virus scanner may, is not moved
// until that program lets go of it. Elsewhere EACCES is a folder this user
// may not write in, named as the user's own (writtenIn), and any other
// reason is the system's.
function failed(run, err, stuck, left) {
  run.said = true;
  // Whatever a step said of it, a folder of the run's that is not under its
  // name any more is why.
  err = [run.part, ...run.stages].map(changed).find(Boolean) || err;
  const at = shownPath(path.join(run.dir, err.at || ""));
  const held = process.platform === "win32" && ["EBUSY", "EPERM", "EACCES"].includes(err.code);
  // A message that names its own paths (a lock another run holds) is said
  // as it is, and of the way to the folder its reason alone.
  const why = err.why || (err.at === null ? err.message : held ? `${at} is held open by another program, or may not be changed (${err.code})`
    : err.code === "EACCES" ? `${shownPath(writtenIn(run.dir, err.at || ""))} may not be written in (EACCES): make it writable, and run again` : `${at}: ${reason(err)}`);
  const start = `could not put the new files in ${shownPath(run.dir)}: ${why}.`;
  if (!stuck.length && !left.length) {
    // What has the folder's name now is not the run's to speak of.
    if (err.why) return new Error(`${start} None of them went in.`);
    // Told of again by a stop that comes before this failure is: a commit
    // waits for a lock for a while.
    if (![...open].some((r) => r !== run && inside(run.dir, r.part))) told.push(`${shownPath(run.dir)} is as it was`);
    return new Error(`${start} ${shownPath(run.dir)} is as it was${held ? "; close the file and run again" : ""}.`);
  }
  return new Error(`${start}${stuck.length ? ` Some of the earlier files could not be put back; they are in ${keep(run, stuck)}.` : ""}` +
    `${left.length ? ` These new files could not be taken out again: ${left.join(", ")}.` : ""}`);
}

// A part folder holding earlier files that could not be put back is kept,
// under a name no run removes, with a note of what is in it: the run's own,
// or one it made in the folder or in a folder on another disk.
function keep(run, stuck) {
  ended(run);
  const kept = [];
  const rest = [];
  for (const folder of [run.part, ...run.stages]) {
    const old = path.join(folder, ".old");
    const mine = stuck.filter((f) => inside(f, old)).map((f) => path.relative(old, f));
    // Where something else has their folder's name, they are where it is now.
    const at = mine.length ? nowAt(old) : null;
    if (!mine.length) rest.push(folder);
    else if (at === old) kept.push(keepFolder(folder, mine, `launch-film could not put these earlier files back in ${shown(path.dirname(folder))}`));
    else kept.push(at || `the .old of ${path.basename(folder)}, wherever that is now`);
  }
  // The rest of what the run made goes.
  for (const folder of rest) if (holding.has(folder)) remove(folder);
  for (const folder of [run.part, ...run.stages]) drop(folder);
  leave(run);
  // A folder kept under its own name stays where it is: said by that path.
  const at = places.findIndex(([part]) => part === run.part);
  if (at >= 0) places.splice(at, 1);
  return kept.map(saidPath).join(" and ");
}

// Keeps a part folder whose .old holds earlier files `files` (their paths
// from the folder it is in), under a name no run removes, with a note that
// starts with `what`. Returns where the files are: a folder that cannot be
// renamed keeps its own name, and sweep never removes it either. The note
// is made as a new file, so a link or a file of its name already there is
// never written through; the folder is kept without it then. Each file is
// listed on a line of its own, whatever its name holds, and the folders the
// note names are written on its lines with their controls escaped
// (confine.js, oneLine), as a person reads the note with cat.
function keepFolder(folder, files, what) {
  const home = shown(path.dirname(folder));
  try {
    still(folder);
    fs.writeFileSync(through(path.join(folder, "launch-film-kept.txt")), `${oneLine(what)}:\n${files.map((f) => `  ${plain(f)}`).join("\n")}\n` +
      `They are in .old here, each by its path from ${oneLine(home)}. Put back the ones you want, then remove this folder: launch-film leaves it alone.\n`, { flag: "wx" });
  } catch {
    // Kept all the same.
  }
  const name = path.join(path.dirname(folder), path.basename(folder).replace(/^\.launch-film-part-/, "launch-film-kept-"));
  try {
    reopen(folder);
  } catch {
    // As on a full disk, where no folder can be made to tell the mode by: it
    // stays this user's alone.
  }
  try {
    renameHeld(folder, name);
    return name;
  } catch {
    // It has the name it had, or one it was given since.
    return nowAt(folder) || folder;
  }
}

// Makes a folder and the folders in it writable by their owner, none through
// a link. What is not this user's to change stays as it is.
function makeWritable(folder) {
  try {
    still(folder);
    const s = lstat(folder);
    if (!s || !s.isDirectory()) return;
    chmod((mode) => fs.chmodSync(through(folder), mode), s.mode | 0o700);
    for (const name of fs.readdirSync(through(folder))) makeWritable(path.join(folder, name));
  } catch {
    // The removal says why.
  }
}

// Removes a part folder or a folder of earlier files once its run has ended
// well. A folder the user made read-only inside one replaced whole (brand/)
// stops the removal, so the folders among the earlier files are made writable
// and it is tried again. One that still stays is kept like earlier files that
// could not be put back, and said, so no later run takes it for what a killed
// run left.
function tidy(folder) {
  if (remove(folder)) return;
  makeWritable(path.join(folder, ".old"));
  let err = null;
  if (remove(folder, (e) => (err = e))) return;
  const why = reason(err);
  if (err.changed) {
    found.push(why);
    return;
  }
  const home = shown(path.dirname(folder));
  const files = earlier(folder);
  if (!files.length) {
    found.push(`${saidPath(folder)}, a folder of this run's in ${saidPath(home)}, could not be removed: ${why}`);
    return;
  }
  const kept = keepFolder(folder, files, `launch-film replaced these earlier files in ${home} and could not remove them (${why})`);
  found.push(`the earlier files this run replaced in ${saidPath(home)} could not be removed (${why}), so they are in ${saidPath(kept)}; launch-film-kept.txt there lists them`);
}

function finish(run, names) {
  ended(run);
  for (const folder of [run.part, ...run.stages]) {
    if (holding.has(folder)) tidy(folder);
    drop(folder);
  }
  // A run inside another's part folder: its outputs go in with that run's,
  // and what runs killed outright left is seen to once that run has ended
  // well, so a run that fails after it leaves the folder as it was.
  const outer = [...open].filter((r) => inside(run.dir, r.part)).sort((a, b) => b.part.length - a.part.length)[0];
  if (outer) {
    const top = path.relative(outer.part, run.dir).split(path.sep)[0];
    if (top) output(outer, top, false);
    else for (const name of names) output(outer, name, run.outputs.get(name));
    return;
  }
  if (run.way && !run.way.wrong()) {
    sweep(run.dir);
    sweep(path.dirname(run.dir));
  }
  leave(run);
}

// Removes a run's part folder and the folders it made for it, and tells
// what became of its folder once it has: a part folder that could not be
// removed is named, with why and what to do, where the run had said its
// folder was as it was all the same (launch-film's sweep left one at an out
// folder of 4050 bytes so).
function discard(run) {
  if (run.ended) return;
  // A run inside another's goes with it, and the outer one is told of; a
  // run whose commit failed has told of its folder itself.
  const tell = !run.said && ![...open].some((r) => r !== run && inside(run.dir, r.part));
  ended(run);
  const left = [];
  for (const folder of [run.part, ...run.stages]) {
    if (holding.has(folder)) remove(folder, (err) => left.push([folder, err, nowAt(folder)]));
    drop(folder);
  }
  unmake(run);
  leave(run);
  // One that is not under its name any more stays, and is told of whoever
  // has told of the folder.
  const dir = shownPath(run.dir);
  if (tell && left.every(([, err]) => err.changed && !err.why)) told.push(run.existed ? `${dir} is as it was` : `${dir} was not made`);
  for (const [folder, err, now] of left) {
    if (!err.why) {
      if (tell || err.changed) told.push(err.changed ? err.message : `${shownPath(path.dirname(folder))} holds ${path.basename(folder)}, the folder the run made its files in, which could not be removed (${reason(err)}): remove it`);
    } else if (run.way) {
      told.push(`nothing was moved or removed in ${dir}, as the way there changed while the run worked; the folder the run made its files in${now ? ` is ${saidPath(now)} now: remove it` : `, ${path.basename(folder)}, is not in it any more`}`);
    }
  }
}

// What became of the folders of the runs that failed, said once: the CLI
// ends its failure with it.
function aftermath() {
  const said = [...new Set(told)];
  told.length = 0;
  return said;
}

// ─── temp folders and processes ────────────────────────────────────────────
// Whether others may give what this user has in the folder `place` another
// name: it is theirs, or they may write in it and it has no sticky bit, with
// which /tmp leaves each their own. TMPDIR can name one, as a team's folder.
// There a temp folder is made, held and known by its mark as a part folder
// is, and one with no such mark stays.
function othersRename(place) {
  if (uid() === null) return false;
  try {
    const s = fs.statSync(place);
    return ![0, uid()].includes(s.uid) || (Boolean(s.mode & 0o022) && !(s.mode & 0o1000));
  } catch {
    // Not there: what is asked for in it says so.
    return false;
  }
}

// A new folder in the system's temp folder, or in the folder `place`, its
// name `start` and six more characters. A temp folder that is not there or
// that takes none of this user's, as TMPDIR can name one, is told as that,
// where Node's words named the folder that was never made. Any other error is
// given as it came, with its code, as programs.js reads it (short).
const NO_FOLDER = new Set(["ENOENT", "ENOTDIR", "EACCES", "EPERM", "EROFS"]);
function newTemp(start, place = os.tmpdir()) {
  try {
    if (!othersRename(place)) return fs.mkdtempSync(path.join(place, start));
    const dir = path.join(place, `${start}${crypto.randomBytes(3).toString("hex")}`);
    makePart(dir);
    return dir;
  } catch (err) {
    if (!NO_FOLDER.has(err.code)) throw err;
    throw new Error(`launch-film cannot make a folder in the temp folder ${saidPath(place)}: ${reason(err)}. Set ${process.platform === "win32" ? "TEMP" : "TMPDIR"} to a folder that is there and that you may write in`);
  }
}

// A folder in the system's temp folder, or in the folder `place`, named for
// the process that made it (<prefix><pid>-<random>), removed with release(),
// and on a stop or at exit when it has not been (or could not be).
// before(dir), when given, runs each time just before it is removed:
// Chrome's profile ends what still uses it and takes the socket folder
// Chrome links from it along (chrome.js). The first time a process makes one
// of a kind in a place, it removes the ones of that kind there whose process
// is gone, or whose pid is its own now, the same way: a run killed outright
// leaves them. For a kind whose name other programs may give their folders
// too, ours(dir) tells launch-film's from theirs, and only those go.
const swept = new Set();
function tempDir(prefix, before = null, ours = null, place = os.tmpdir()) {
  const kind = path.join(place, prefix);
  if (!swept.has(kind)) {
    swept.add(kind);
    sweepTemps(prefix, before, ours, place);
  }
  const dir = newTemp(`${prefix}${process.pid}-`, place);
  temps.set(dir, before);
  hook();
  return dir;
}

// Whether the socket Chrome makes in a temp folder, at
// <folder>/com.google.Chrome.XXXXXX/SingletonSocket, or Chromium's, in a
// folder whose name is four bytes longer, fits under `folder` on Linux: a
// socket's path holds 107 bytes at most, and a Chrome given a longer one
// stops as it starts, so launch-film's then has another temp folder
// (chrome.js, tempOf). SOCKET_ROOM is the longest such folder.
const SOCKET_PATH = "/org.chromium.Chromium.XXXXXX/SingletonSocket";
const SOCKET_ROOM = 107 - SOCKET_PATH.length;
const socketFits = (folder) => Buffer.byteLength(folder) <= SOCKET_ROOM;

// A temp folder of the run's own for a Chrome whose `profile` is on a disk
// that gives every folder the same mode, as Linux mounts an NTFS one, or null
// where the profile has the mode it was made with, 700. Chrome makes the
// folder of its socket with that mode and ends as it starts where it does
// not have it, and the profile, TMPDIR and "." (chrome.js, tempOf) are all on
// that disk, so the folder is made in /tmp or /var/tmp, whichever keeps the
// mode. Where neither does, Chrome is started as before, and its own words
// say why it ended.
function socketTemp(profile) {
  if (process.platform === "win32") return null;
  const open = (dir) => (fs.statSync(dir).mode & 0o777) !== 0o700;
  if (!open(profile)) return null;
  for (const place of ["/tmp", "/var/tmp"]) {
    try {
      const dir = tempDir("launch-film-socket-", null, null, place);
      if (!open(dir)) return dir;
      release(dir);
    } catch {
      // Not there, or not this user's to write in.
    }
  }
  return null;
}

// The environment for a program whose own temp files should go with the
// temp folder `folder` of this run's. Chrome makes folders of its own in
// TMPDIR, and one stopped as it starts leaves some there that nothing ties
// to it, as does a program that is stopped before it has tidied up. On Linux
// only, and when Chrome's socket there still fits (socketFits): on a Mac
// that path is tighter, and elsewhere there is no TMPDIR to set.
function tempEnv(folder) {
  return folder && process.platform === "linux" && socketFits(folder) ? { ...process.env, TMPDIR: folder } : process.env;
}

// The temp folders of a kind that runs killed outright left: this user's
// own, whose process is gone or has this process's pid now, and that
// ours(), where given, takes for launch-film's. A folder another user put
// in a shared temp folder under such a name is left alone, and before()
// never runs on it: a profile's link there can lead anywhere.
function sweepTemps(prefix, before, ours, place = os.tmpdir()) {
  const named = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\d+)-[A-Za-z0-9]{6}$`);
  let entries = [];
  try {
    entries = fs.readdirSync(place, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const m = named.exec(entry.name);
    const at = path.join(place, entry.name);
    if (!m || !entry.isDirectory() || temps.has(at) || !mine(at)) continue;
    const pid = Number(m[1]);
    if (pid !== process.pid && running(pid)) continue;
    if (ours && !ours(at)) continue;
    if (othersRename(place) && !(hold(at) && known(at))) {
      drop(at);
      continue;
    }
    if (before) {
      try {
        before(at);
      } catch {
        // The folder goes all the same.
      }
    }
    remove(at);
    drop(at);
  }
}

function clear(dir) {
  const other = changed(dir);
  if (other) {
    found.push(other.message);
    return true;
  }
  const before = temps.get(dir);
  if (before) {
    try {
      before(dir);
    } catch {
      // The folder goes all the same.
    }
  }
  return remove(dir, (err) => err.changed && found.push(err.message));
}

function release(dir) {
  if (!clear(dir)) return;
  temps.delete(dir);
  drop(dir);
}

// Sends a process the signal `name`. On Windows any signal ends it outright and
// alone, and the ffmpeg.exe that Chocolatey puts on PATH only starts the real
// one, which went on writing: it is ended with all it started there. Not so
// easybrandkit (track, watch), which hears a Ctrl-C itself where npx started it
// and takes its Chrome and its folders with it. One that has ended is left, as
// its number can be another's by then.
const endsOwn = new WeakSet();
function signal(child, name) {
  try {
    const taskkill = process.platform === "win32" && !endsOwn.has(child) && child.pid && child.exitCode === null && child.signalCode === null && findProgram("taskkill");
    if (!taskkill || spawnSync(taskkill, ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: 5000, env: wholePath(process.env) }).status !== 0) child.kill(name);
  } catch {
    // Gone already.
  }
}

function kill(pid) {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // Gone already.
  }
}

// Whether a process runs, an ended one that waits to be reaped aside.
function alive(pid) {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  const stat = statOf(pid);
  return !stat || stat[0] !== "Z";
}

// ─── Chrome's profiles ─────────────────────────────────────────────────────
// The command line of a process, or null once it is gone.
function commandOf(pid) {
  try {
    return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8");
  } catch {
    return null;
  }
}

// The processes, this one aside, whose command line `uses` takes. Read from
// /proc, so on Linux only.
function processesOf(uses) {
  const pids = [];
  let names = [];
  try {
    names = fs.readdirSync("/proc");
  } catch {
    return pids;
  }
  for (const name of names) {
    if (!/^\d+$/.test(name) || Number(name) === process.pid) continue;
    const cmd = commandOf(name);
    if (cmd !== null && uses(cmd)) pids.push(Number(name));
  }
  return pids;
}

// Ends the processes `pids`, and waits up to a second until they are gone.
function endAndWait(pids) {
  for (const pid of pids) kill(pid);
  for (let i = 0; i < 100 && pids.some(alive); i++) pause(10);
}

// The processes that use a Chrome profile: Chrome names it in the command
// line of each of them, its helpers' too.
function usersOf(profile) {
  const flag = `--user-data-dir=${profile}`;
  return processesOf((cmd) => {
    const at = cmd.indexOf(flag);
    return at >= 0 && /^[\0 ]?$/.test(cmd.charAt(at + flag.length));
  });
}

// The process a helper of Chrome's in its sandbox has open files for it, by its
// command line, which names its type alone and no profile. Those in this
// process's own group, which Chrome joins, whose helper has ended serve nobody.
// They end by themselves then, but not after Ctrl-\, which reaches them too:
// each stayed 5 s for the answer of the crash handler, which had been killed.
// One whose helper runs, as another Chrome's, is left alone. After
// easybrandkit's lib/chrome.js.
const BROKER = /[\0 ]--type=broker[\0 ]*$/;
function brokersLeft() {
  const own = statOf("self");
  return processesOf((cmd) => BROKER.test(cmd)).filter((pid) => {
    const stat = statOf(pid);
    return stat && stat[2] === own[2] && !(commandOf(stat[1]) || "").includes("--type=");
  });
}

// Chrome's crash handlers that keep their reports in `folder`, which is all their
// command line says of it.
const crashHandlersIn = (folder) => processesOf((cmd) => cmd.includes(`--database=${folder}${path.sep}`));

// Run just before the temp folder a program of the run's was given for its
// own files is removed, as easybrandkit's is (brand.js): what is left of a
// Chrome that program started is ended first. Its helpers, still closing,
// and its crash handler, which ends a tenth of a second after the Chrome
// it watches was killed, made their folders there again once they were
// removed, and so left the temp folder behind, empty. The first name their
// profile in it on their command line, and the crash handler its reports'.
function closeFolder(folder) {
  const browsers = processesOf((cmd) => cmd.includes(`--user-data-dir=${folder}${path.sep}`));
  endAndWait([...browsers, ...crashHandlersIn(folder)]);
}

// Whether a folder is right in the system's temp folder, or in a temp folder
// of this run's that a program was given as its own (tempEnv).
function inTemp(folder) {
  if (temps.has(path.dirname(folder))) return true;
  try {
    return fs.realpathSync.native(path.dirname(folder)) === fs.realpathSync.native(os.tmpdir());
  } catch {
    return false;
  }
}

// Chrome links SingletonSocket in its profile to a socket in a temp folder
// of its own (com.google.Chrome.XXXXXX), and removes both as it closes. One
// stopped while it closes, or killed outright, leaves that folder behind,
// so the folder is read from the link while Chrome is up, and goes with the
// profile. The link of a Chrome whose temp folder is ".", its profile
// (chrome.js, tempOf), is read from there, as the system reads it. Returns
// the folder, or null. Only a profile of this user's own is read, and only a
// folder of this user's own is given: a profile another user left in a
// shared temp folder can link anywhere.
function socketFolder(profile) {
  try {
    if (!mine(profile)) return null;
    const folder = path.dirname(path.resolve(profile, fs.readlinkSync(path.join(profile, "SingletonSocket"))));
    if (/^\.?(com\.google\.Chrome|org\.chromium\.Chromium)\.\w+$/.test(path.basename(folder)) && inTemp(folder) && mine(folder)) return folder;
  } catch {
    // No such link.
  }
  return null;
}

// Run just before a profile is removed: what still uses it is ended first,
// since Chrome's helpers, still closing or left by a Chrome killed outright,
// wrote into it after it was removed and so kept it. Its crash handler goes with
// them: Ctrl-\ has it hold a helper to write a report, and one killed meanwhile
// stays for as long as the handler does, at times for good. Then the brokers those
// helpers left are ended, and the socket folder Chrome made for it (`socket`, else
// read from its link) goes with it.
function closeProfile(profile, socket = null) {
  endAndWait([...usersOf(profile), ...crashHandlersIn(profile)]);
  endAndWait(brokersLeft());
  const folder = socket || socketFolder(profile);
  if (folder) remove(folder);
}

// The processes below `pids`, all the way down: [{ pid, start }]. Read from
// /proc (Linux); elsewhere none.
function below(pids) {
  if (!pids.length) return [];
  let names = [];
  try {
    names = fs.readdirSync("/proc");
  } catch {
    return [];
  }
  const kids = new Map();
  for (const name of names) {
    const stat = /^\d+$/.test(name) ? statOf(name) : null;
    if (!stat) continue;
    if (!kids.has(stat[1])) kids.set(stat[1], []);
    kids.get(stat[1]).push({ pid: Number(name), start: stat[19] });
  }
  const found = [];
  for (const queue = pids.map(String); queue.length; ) {
    for (const kid of kids.get(queue.shift()) || []) {
      found.push(kid);
      queue.push(String(kid.pid));
    }
  }
  return found;
}

// easybrandkit runs a Chrome of its own, and 0.4.0 on a stop neither ends
// it nor removes its profile: a stop sent to launch-film alone left that
// Chrome running for good, and Ctrl-C left its profile in the temp folder.
// 0.4.5 and later end their own on a stop, and launch-film runs none older
// than 0.5.1 (brand.js), but a stop ends easybrandkit once STOP_WAIT has
// passed, whatever it is doing.
// So the processes below one started with { watch: true } are looked at
// while it runs, four times a second, and again as a stop or a failure
// begins, and the profiles in the temp folder that the Chromes among them
// use are noted with their socket folders: Ctrl-C ends easybrandkit at once,
// and its Chrome is out of its tree before launch-film can look. The stop
// or the failure ends those processes, and every process that uses one of
// those profiles wherever it has been moved since, and removes the profiles
// (Linux, where /proc tells).
const watched = new Set();
const theirs = new Map();
const below0 = [];
let watcher = null;

// The Chrome profile a process names on its command line, or null. Chrome
// writes its command line over once it runs, as one line with spaces, so
// the value ends at a NUL, or in that form at a space.
function profileOf(pid) {
  const cmd = commandOf(pid);
  if (cmd === null) return null;
  const m = /(?:^|[\0 ])--user-data-dir=([^\0]+)/.exec(cmd);
  if (!m) return null;
  return path.resolve(cmd.replace(/\0+$/, "").includes("\0") ? m[1] : m[1].split(" ")[0]);
}

function note(list) {
  for (const p of list) {
    const profile = profileOf(p.pid);
    if (!profile || temps.has(profile) || theirs.get(profile) || !inTemp(profile)) continue;
    theirs.set(profile, socketFolder(profile));
  }
  return list;
}

function watch(child) {
  if (!fs.existsSync("/proc/self/stat")) return;
  watched.add(child);
  child.once("exit", () => {
    watched.delete(child);
    // One that ended well took its Chrome and profile with it.
    for (const profile of theirs.keys()) if (!lstat(profile)) theirs.delete(profile);
  });
  if (watcher) return;
  watcher = setInterval(() => {
    if (watched.size) note(below([...watched].map((c) => c.pid)));
    else {
      clearInterval(watcher);
      watcher = null;
    }
  }, 250);
  watcher.unref();
}

// Whether a process noted as { pid, start } is still that process.
function same(p) {
  const stat = statOf(p.pid);
  return Boolean(stat) && stat[19] === p.start;
}

// Ends the processes `list` that are still the ones noted, and what uses
// the profiles noted, and removes those profiles.
function endTheirs(list) {
  for (const p of list) if (same(p)) kill(p.pid);
  below0.length = 0;
  for (const [profile, socket] of theirs) {
    closeProfile(profile, socket);
    if (mine(profile)) remove(profile);
  }
  theirs.clear();
}

// A process the runs stop with them: Chrome, ffmpeg, easybrandkit. With
// watch, the processes it starts are stopped with it too (above). What went
// wrong with one of its pipes is let go, as the process's own error or its end
// says it: where Windows cannot start a program each pipe can fail as well, and
// one that nothing listened to ended launch-film in Node's stack trace.
function track(child, { watch: tree = false } = {}) {
  for (const pipe of child?.stdio || []) pipe?.on("error", () => {});
  if (!child || !child.pid) return child;
  children.add(child);
  hook();
  child.once("exit", () => children.delete(child));
  if (tree) {
    endsOwn.add(child);
    watch(child);
  }
  if (stopping) signal(child, "SIGKILL");
  else if (ending) signal(child, "SIGTERM");
  return child;
}

// A program that easybrandkit, npx or a script in ffmpeg's place starts and
// leaves running can hold what the one that started it wrote to, and Node
// tells of a process as closed only once nothing does. So launch-film lets go
// of its ends of the pipes a second after such a process has ended. Where this
// process was busy as that second ran out, what came in meanwhile is read
// before an immediate, but not before a timer.
function letGo(child) {
  const close = () => {
    for (const stream of child.stdio) if (stream) stream.destroy();
  };
  child.once("exit", () => setTimeout(() => setImmediate(close), 1000).unref());
}

// Asks the processes the runs started to stop with the signal `name`, so
// Chrome takes its helpers with it and npx passes it on to easybrandkit,
// and calls then() once they have gone or STOP_WAIT has passed. What runs
// below the watched ones is noted first: once easybrandkit has ended, the
// system moves its Chrome out of its tree.
function settle(name, then) {
  below0.push(...note(below([...watched].map((c) => c.pid))));
  for (const child of children) signal(child, name);
  const since = Date.now();
  const wait = setInterval(() => {
    if (children.size && Date.now() - since < STOP_WAIT) return;
    clearInterval(wait);
    then();
  }, 20);
}

// Stops what is left: the processes, the runs not ended (the innermost
// first) and the temp folders.
function endAll() {
  // What runs below the watched processes is looked at before they are
  // killed, while their tree is whole, and what ran there as the stop began
  // again: a process that was only starting then can be a Chrome now.
  const now = note([...below0, ...below([...watched].map((c) => c.pid))].filter(same));
  for (const child of children) signal(child, "SIGKILL");
  endTheirs(now);
  for (const run of [...open].reverse()) discard(run);
  for (const dir of temps.keys()) clear(dir);
  temps.clear();
}

// A text said on stderr: a progress line, a note or the last line, written
// whole before anything goes on, as the process can end right after it
// (params.js writeAll). A reader that has taken nothing for the 10 s
// writeAll waits is not waited for again until it has taken something, and
// what the pipe has room for goes in at once, so a run with more to say, as
// a plan with --verbose has all of easybrandkit's words, waits on it once.
let unread = false;
function say(text) {
  unread = !writeAll(2, text, unread ? 0 : undefined);
}

// One of SIGNALS: it goes on to the processes the runs started, as SIGTERM
// where it is one of CORE, so easybrandkit under npx and Chrome can end on
// their own; those still running after STOP_WAIT are killed. Then the runs and
// temp folders are removed and the process ends by the same signal, or with its
// exit code. A second signal in the meantime (a cancel sends one to the whole
// process group, and a supervisor may pass it on again) is let go, so the
// clean-up finishes.
function onSignal(name) {
  if (stopping) return;
  stopping = name;
  settle(CORE.has(name) ? "SIGTERM" : name, () => {
    endAll();
    // Written whole at once, as the process ends by the signal right after.
    say(`launch-film: stopped${told.length ? `, so ${[...new Set(told)].join(" and ")}` : ""}\n`);
    for (const s of SIGNALS) process.removeListener(s, onSignal);
    // The exit code a shell gives for the signal: for one of CORE, and where
    // the signal does not end the process, as on Windows or as the first
    // process of a container.
    const code = 128 + (os.constants.signals[name] || 0);
    const leave = () => {
      endPastLookups(code);
      process.exit(code);
    };
    if (CORE.has(name)) leave();
    setTimeout(leave, 500);
    try {
      process.kill(process.pid, name);
    } catch {
      // Not a signal this system sends.
    }
  });
}

// Ends the process with `code` after a run failed, once the processes the
// runs started have stopped as at Ctrl-C: Chrome killed outright left its
// helpers writing to its profile after the profile was removed. The exit
// removes the temp folders and what the runs left (endAll).
function exit(code) {
  if (stopping || ending) return;
  ending = true;
  process.exitCode = code;
  if (!children.size) process.exit(code);
  settle("SIGTERM", () => process.exit(code));
}

// Called once by the CLI: library use keeps its own signal handling.
function listen() {
  if (listening) return;
  listening = true;
  for (const s of SIGNALS) process.on(s, onSignal);
}

// ─── part folders left by runs killed outright ─────────────────────────────
// Whether the process of a part folder or a lock runs. One that has ended and
// that nobody took up is over: the first process of many a container takes up
// none, so its number answered for good.
function running(pid) {
  try {
    process.kill(pid, 0);
  } catch (err) {
    return err.code === "EPERM";
  }
  const stat = statOf(pid);
  return !stat || !"ZX".includes(stat[0]);
}

// The newest time anything in a folder changed, two levels down.
function touched(folder) {
  let newest = 0;
  const look = (at, depth) => {
    const s = lstat(at);
    if (!s) return;
    newest = Math.max(newest, s.mtimeMs);
    if (depth > 0 && s.isDirectory()) {
      let names = [];
      try {
        names = fs.readdirSync(at);
      } catch {
        return;
      }
      for (const name of names) look(path.join(at, name), depth - 1);
    }
  };
  look(folder, 2);
  return newest;
}

// What a part folder's .old holds: the paths of its entries, a folder's
// with a / at its end.
function earlier(part) {
  const old = path.join(part, ".old");
  const list = [];
  const walk = (at, rel) => {
    let names = [];
    try {
      names = fs.readdirSync(through(at), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of names) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      let inner = 0;
      try {
        inner = e.isDirectory() ? fs.readdirSync(through(path.join(at, e.name))).length : 0;
      } catch {
        // Listed as a folder.
      }
      if (inner) walk(path.join(at, e.name), r);
      else list.push(e.isDirectory() ? `${r}/` : r);
    }
  };
  walk(old, "");
  return list;
}

// Removes the part folders in `folder` that runs killed outright left: this
// user's own, with the mark a run left in them (known), not a run's of this
// process that has not ended, nothing in them changed for STALE, and their
// process gone, or its pid now this process's (in a container every run can
// have the same pid). One without the mark, as 0.4.0 and older left theirs,
// stays where it is. One whose .old holds earlier files (the run was killed
// while it put its files in place) is kept for them instead, and said once
// the run ends (noticed).
function sweep(folder) {
  let entries = [];
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return;
  }
  const ours = new Set([...open].flatMap((r) => [r.part, ...r.stages]));
  for (const entry of entries) {
    const m = PART.exec(entry.name);
    const at = path.join(folder, entry.name);
    // What a run killed as it took over a lock left next to it.
    if (LEFT.test(entry.name) && mine(at) && Date.now() - touched(at) >= STALE) unlock(at);
    if (!m || !entry.isDirectory() || ours.has(at) || !mine(at)) continue;
    const pid = Number(m[1]);
    if (Date.now() - touched(at) < STALE || (pid !== process.pid && running(pid)) || !hold(at)) continue;
    const files = known(at) ? earlier(at) : null;
    const other = changed(at);
    if (files && other) found.push(other.message);
    else if (files && files.length) {
      const kept = keepFolder(at, files, `A launch-film run (process ${m[1]}) was killed while it put its files in place in ${shown(folder)}, and left these earlier files it had moved aside`);
      found.push(`a launch-film run killed while it put its files in ${shownPath(folder)} left earlier files in ${shownPath(kept)}; launch-film-kept.txt there lists them`);
    } else if (files) remove(at, (err) => err.changed && found.push(err.message));
    drop(at);
  }
}

// What the runs that ended well found left by runs killed outright, said
// once: the CLI ends with it.
function noticed() {
  const said = [...new Set(found)];
  found.length = 0;
  return said;
}

module.exports = { claim, begin, within, makeFolder, heldBackIn, shown, said, shownPath, newPath, say, aftermath, noticed, still, through, remove, tempDir, tempEnv, release, track, signal, letGo, listen, exit, stopping: () => stopping, sweep, reason, full, save, copyPlain, pastDisk, linkEnd,
  socketFolder, closeProfile, closeFolder, socketFits, socketTemp, PART_NAME_MOST, PID_MOST, STALE, LOCK };
