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

function confined() {
  const value = process.env.LAUNCH_FILM_CONFINE;
  return value !== undefined && value !== "" && value !== "0";
}

const inside = (folder, at) => {
  const rel = path.relative(folder, at);
  return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};

// The files film.json and brand.json were found to name in their folders, by
// their whole paths, each with the real place of the folder it is held to and
// the name of the file that names it (outside, placeOf).
const held = new Map();

// Why `name`, which `of` names from its folder `folder`, may not be read:
// "is outside <of>'s folder", "leads out of <of>'s folder through a link",
// or null when it may be read, as always without LAUNCH_FILM_CONFINE. A
// name that is not there passes, to be told of as missing.
function outside(folder, name, of) {
  if (!confined()) return null;
  const at = path.resolve(folder, String(name));
  if (!inside(folder, at)) return `is outside ${of}'s folder`;
  const base = realOf(folder);
  try {
    if (!placeIn(base, at)) return `leads out of ${of}'s folder through a link`;
  } catch {
    return null;
  }
  held.set(at, { base, of });
  return null;
}

// The place to open `file` at. With LAUNCH_FILM_CONFINE set, one that a
// film.json or a brand.json names is looked at again as it is opened, which
// can be minutes after its film was read, and opened at the place it is
// found at, so that a link another program put in its way since is not
// followed out of the folder: it is refused. Any other file is opened by its
// name, and so is one that is gone, which its opening tells of.
function placeOf(file) {
  const to = confined() && held.get(file);
  if (!to) return file;
  let place;
  try {
    place = placeIn(to.base, file);
  } catch {
    return file;
  }
  if (!place) throw new Error(`${saidPath(file)} leads out of ${to.of}'s folder through a link`);
  return place;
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
// report (md) and JSON (json.js, toJson): the controls, the line and
// paragraph separators, the format characters, as the bidi controls, the
// zero-width ones and the tags are, the others Unicode has a reader pass
// over, as the Hangul fillers and the selectors of a character's variants
// are, and half a character (kit lessons 3.18).
const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029\p{Default_Ignorable_Code_Point}]/gu;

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
// which runs to thousands of characters, is.
const said = (name, room = 100) => {
  const text = oneLine(name);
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
// each character of HIDDEN as ? but one a word or an emoji needs (needed),
// and each that Markdown reads as code, emphasis, a link, HTML, a heading or
// a table cell after a backslash, so it adds no line, heading or link of its
// own to a report agents read (kit lessons 3.18; reframekit's lib/text.js
// md). A film named with an escape and U+202E put both into CHECK.md's
// heading as they were.
const PLAIN = /^\w[\w.-]*$/;
const md = (name) => {
  const text = String(name);
  return PLAIN.test(text) ? text : text.replace(HIDDEN, (c, at) => (needed(c, text.slice(Math.max(0, at - 2), at)) ? c : "?")).replace(/[\\`*_[\]<>#|!~]/g, "\\$&").replace(/^[-+]/, "\\$&");
};

// Whether the text before `c` needs it: a joiner after a letter outside
// ASCII, a mark, an emoji or its skin tone, as Persian, the scripts of India
// and emoji have them, and a selector after a character that has variants.
// As easycaptionkit's lib/text.js keptHidden reads it.
function needed(c, before) {
  const last = Array.from(before).pop() || "";
  if (/[\u200c\u200d]/.test(c)) return last > "\u007f" && /[\p{L}\p{M}\p{Extended_Pictographic}\p{Emoji_Modifier}]/u.test(last);
  if (/[\ufe0e\ufe0f]/.test(c)) return /[\p{Extended_Pictographic}\p{Ideographic}#*0-9]/u.test(last);
  if (/[\ufe00-\ufe0d\u{e0100}-\u{e01ef}]/u.test(c)) return /\p{Ideographic}/u.test(last);
  return /[\u180b-\u180f]/.test(c) && /(?=\p{L})\p{Script=Mongolian}/u.test(last);
}

module.exports = { confined, outside, placeOf, placeIn, realOf, said, saidPath, fromStart, oneLine, md, HIDDEN };
