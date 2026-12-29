"use strict";
// ─── files a film.json or brand.json names ─────────────────────────────────
// Run by its own user, launch-film reads any file a film.json or brand.json
// names: a track kept elsewhere, a kit's logo by an absolute path. Where it
// runs for others, who give it these files (makersmcp's hosted service),
// LAUNCH_FILM_CONFINE is set, to anything but 0, and such a file may name
// only files in its own folder. A name that is absolute or climbs with ..
// and lands outside the folder is refused, however long it is and whether
// or not anything is there, and so is one in the folder that a link leads
// out of it. A file in the folder that is a list of other files, such as an
// HLS playlist, is refused whoever runs launch-film (media.js): a name says
// nothing of what such a list names.

const fs = require("fs");
const path = require("path");
const { oneFile } = require("./params");
const { UNSHOWN, unneeded } = require("./unseen");

function confined() {
  const value = process.env.LAUNCH_FILM_CONFINE;
  return value !== undefined && value !== "" && value !== "0";
}

const inside = (folder, at) => {
  const rel = path.relative(folder, at);
  return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};

// Whether `a` and `b` are one place, two whole paths with no link on them, as
// the system gives an open file's and realpath() a name's. On a disk that
// ignores letter case a name can be written in more ways than one, and Linux
// says where an open file is with each name as it was first looked up, whatever
// the run wrote and the disk lists. Where two names differ, both have to lead
// to the same file or folder, and neither may be a link.
const lookAt = (at) => {
  try {
    return fs.lstatSync(at, { bigint: true });
  } catch {
    return null;
  }
};
function onePlace(a, b) {
  const [one, other] = [a, b].map((at) => at.split(path.sep));
  return one.length === other.length && one.every((name, i) => {
    if (name === other[i]) return true;
    const [x, y] = [one, other].map((names) => lookAt(names.slice(0, i + 1).join(path.sep)));
    return Boolean(x && y && x.ino) && !x.isSymbolicLink() && x.dev === y.dev && x.ino === y.ino;
  });
}

// The files film.json and brand.json name in their folders, by their whole
// paths, each with every folder it is held to, by its real place, and the name
// of the file whose folder that is (outside, placeOf). A name is held before it
// is looked at: one where nothing was at the look, and that a link had come to
// by the time it was opened, was opened wherever that link led.
const held = new Map();

// What a name that leads out through a link is told as, and one where nothing
// is: one sentence for both, as two told whoever wrote the film.json whether a
// file of the machine is there, which a link they put in the folder leads to
// (kit lessons 3.4).
const NONE = (of) => `is not a file in ${of}'s folder, or leads out of it through a link`;

// Why `name`, which `of` names from its folder `folder`, may not be read, in
// words that follow the name, or null when it may be, as always without
// LAUNCH_FILM_CONFINE: by its text it is outside, or it is not found in the
// folder (NONE).
function outside(folder, name, of) {
  if (!confined()) return null;
  const at = path.resolve(folder, String(name));
  if (!inside(folder, at)) return `is outside ${of}'s folder`;
  const base = realOf(folder);
  if (!held.has(at)) held.set(at, new Map());
  held.get(at).set(base, of);
  return found(base, at) ? null : NONE(of);
}

// Its real place where that is in `base`, and "" where it is not and where
// nothing is there, or nothing the system finds.
function found(base, at) {
  try {
    return placeIn(base, at);
  } catch {
    return "";
  }
}

// Whether nothing is at `at`, by its text a path in `folder`, and no link
// stands on its way from there, or from `home`, a folder that one is in: that
// nothing is there can be said then with LAUNCH_FILM_CONFINE set too, as it
// tells of the film's own folder alone.
function missing(folder, at, home = folder) {
  if (!inside(folder, at)) return false;
  let way = home;
  for (const name of path.relative(home, at).split(path.sep)) {
    way = path.join(way, name);
    try {
      if (fs.lstatSync(way).isSymbolicLink()) return false;
    } catch (err) {
      return err.code === "ENOENT" || err.code === "ENOTDIR";
    }
  }
  return false;
}

// The place to open `file` at. With LAUNCH_FILM_CONFINE set, one that a
// film.json or a brand.json names is looked at again as it is opened, which
// can be minutes after its film was read, and opened at the place it is found
// at, so that a link another program put in its way since is not followed out
// of a folder it is held to: it is refused. Any other file, which the command
// itself names, is opened by its name. What launch-film reads itself is judged
// once more when it is open (judge). ffmpeg and ffprobe open the place by its
// name, and for them this look is the last one: a link that comes to that place
// or on its way in the instant between it and their open is followed. Whoever
// puts one there writes in the film's folder while the run works, and the
// hosted service's job folders have no such other writer.
function placeOf(file) {
  const to = heldTo(file);
  if (!to.length) return file;
  const place = found(to[0][0], file);
  for (const [base, of] of to) if (!place || !inside(base, place)) throw new Error(`${saidPath(file)} ${NONE(of)}`);
  return place;
}
const heldTo = (file) => [...((confined() && held.get(file)) || [])];

// Refuses what was opened as `fd` for `file`, a name placeOf() let through,
// where it is not in every folder the name is held to: a link can come to the
// name between that look and the open. Linux says by its descriptor where an
// open file is. Elsewhere, and where /proc is not there, the file opened has to
// be the one found in the folder now, by its disk and its number.
function judge(fd, file) {
  for (const [base, of] of heldTo(file)) if (!openedIn(base, fd, file)) throw new Error(`${saidPath(file)} ${NONE(of)}`);
}
function openedIn(base, fd, file) {
  if (process.platform === "linux") {
    try {
      const at = fs.readlinkSync(`/proc/self/fd/${fd}`);
      return inside(base, at) || onePlace(at.split(path.sep).slice(0, base.split(path.sep).length).join(path.sep), base);
    } catch {
      // No /proc, or a path longer than it gives.
    }
  }
  try {
    // Windows can give a disk's number in 32 bits for a descriptor and in 64
    // for a name.
    const [opened, now] = [fs.fstatSync(fd, { bigint: true }), fs.statSync(found(base, file), { bigint: true })]
      .map(({ dev, ino }) => ({ dev: BigInt.asUintN(32, dev), ino }));
    return Boolean(opened.ino) && oneFile(opened, now);
  } catch {
    return false;
  }
}

// The real place of what is at `at`, every link on the way followed, where
// that is in `base`, a folder's real place, and "" where it is not. Where a
// path leads is the system's to say (fs.realpathSync.native), here and all
// over launch-film: a file is opened by its own name, and the system follows
// the links in it name by name, a .. after a link climbing from where that
// one leads. Node's own realpathSync, in JavaScript, joins a link's text to
// the folder the link is in and takes each .. out of it there, so notes.md, a
// link to L/../plan.md where L leads to a folder elsewhere, was read as the
// plan.md beside it, and what was opened was the one beside that folder.
// What is there though the system does not say where, as a file past folders
// whose whole path is longer than it takes, which it opens all the same, is
// taken for one outside. Where nothing is there, the system's error is
// thrown.
function placeIn(base, at) {
  let real = "";
  try {
    real = fs.realpathSync.native(at);
  } catch (err) {
    if (!fs.existsSync(at)) throw err;
  }
  return real && inside(base, real) ? real : "";
}

// A folder's real place, or the folder as it is named where the system says
// none.
function realOf(folder) {
  try {
    return fs.realpathSync.native(folder);
  } catch {
    return folder;
  }
}

// The characters that act on a terminal, start a line of their own, turn
// what follows around or show nothing, one set for a message (oneLine), a
// report (md), JSON (json.js, toJson) and the note a run leaves on files it
// set aside (out.js): the controls, the line and paragraph separators, half
// a character, and those no screen shows (unseen.js; kit lessons 3.18).
const HIDES = String.raw`\p{Cc}\p{Cs}\u2028\u2029${UNSHOWN}`;
const HIDDEN = new RegExp(`[${HIDES}]`, "gu");

// A name as a message shows it, on one line: a line break or another
// character of HIDDEN in it is written escaped, as a line of its own could
// pass for one of launch-film's, and text a reader does not see for none.
// Each is written by its code point, past U+FFFF as \u{...}. A film.json, a
// brand.json or a cues.json can name anything.
const oneLine = (name) => String(name).replace(HIDDEN, (c) => {
  const plain = { "\n": "\\n", "\r": "\\r", "\t": "\\t" }[c];
  if (plain) return plain;
  const code = c.codePointAt(0);
  return code > 0xffff ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, "0")}`;
});

// A name as it is said in a message: on one line (oneLine), and cut in the
// middle when it is longer than `room`, as one made to slip past a check,
// which runs to thousands of characters, is. A web address in it, as in a note
// easybrandkit wrote in a kit, or as a path made from one, is said without the
// user name and the password it may have (address.js withoutUser), and so is a
// path that is a share's address, //ann:pw@files.acme.com/films, of whose two
// slashes the whole path has one off Windows. A password may hold a slash, and
// "//C:/" is a disk.
const SIGNED = /\b(https?:\/\/?)[^\s/?#]*@/gi;
const SHARE = /^([\\/]{2})[^\\/:]*:(?!\d{0,5}[\\/])[^@]*@|^([\\/])[^\\/:]*:[^\\/@]*@/;
const unsigned = (text, instead = "") => text.replace(SIGNED, `$1${instead}`);
const said = (name, room = 100) => {
  const text = unsigned(oneLine(name), "...@").replace(SHARE, "$1$2...@");
  const head = Math.round(room / 2);
  return text.length > room ? `${text.slice(0, head)}...${text.slice(-(room - head - 10))}` : text;
};

// A path made from such a name, as a message says it: cut only past 300
// characters, so that a folder's own long path is said whole.
const saidPath = (file) => said(file, 300);

// A file's path from the folder the run was started in, as a person there
// reads it, or whole where that folder is gone and no path leads from it.
// Asked for its name then, Node threw "uv_cwd", which ended a run that had
// done its work, with every path it was given whole.
function fromStart(file) {
  let start;
  try {
    start = process.cwd();
  } catch {
    return path.resolve(file);
  }
  return path.relative(start, file);
}

// A name from outside, as a film's file name, a timeline's labels or a
// font's name, for a Markdown report (CHECK.md, STILLS.md): as it is when it
// is plain, letters, digits, _, . and - but not first; else on one line,
// each character of HIDDEN as ? but one a word or an emoji needs, by the
// rule every kit has (unseen.js, unneeded), and each that Markdown reads as
// code, emphasis, a link, HTML, a heading or a table cell after a backslash,
// but a < as &lt; and the & of a reference as &amp;: right after a web address
// GitHub takes a backslash for a part of the address, and the < then starts
// HTML, a picture from another site among it. So it adds no line, heading or
// link of its own to a report agents read (kit lessons 3.18; reframekit's
// lib/text.js md). A film named with an escape and U+202E put both into
// CHECK.md's heading as they were.
const PLAIN = /^\w[\w.-]*$/;
const REFERENCES = { "<": "&lt;", "&": "&amp;" };
const NEEDLESS = unneeded(HIDES);
const md = (name) => {
  const text = String(name);
  return PLAIN.test(text) ? text : text.replace(NEEDLESS, "?").replace(/[\\`*_[\]<>#|!~]|&(?=[a-z][a-z0-9]*;)/gi, (c) => REFERENCES[c] || `\\${c}`).replace(/^[-+]/, "\\$&");
};

module.exports = { confined, inside, onePlace, outside, missing, placeOf, judge, placeIn, realOf, unsigned, said, saidPath, fromStart, oneLine, md, HIDDEN };
