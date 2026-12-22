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

// Why `name`, which `of` names from its folder `folder`, may not be read:
// "is outside <of>'s folder", "leads out of <of>'s folder through a link",
// or null when it may be read, as always without LAUNCH_FILM_CONFINE. A
// name that is not there passes, to be told of as missing.
function outside(folder, name, of) {
  if (!confined()) return null;
  const at = path.resolve(folder, String(name));
  if (!inside(folder, at)) return `is outside ${of}'s folder`;
  let real;
  try {
    real = fs.realpathSync(at);
  } catch {
    return null;
  }
  let base = folder;
  try {
    base = fs.realpathSync(folder);
  } catch {
    // The folder as it is named.
  }
  return inside(base, real) ? null : `leads out of ${of}'s folder through a link`;
}

// A name as a message shows it, on one line: a line break or another
// control character in it is written escaped, as a line of its own could
// pass for one of launch-film's, and so is a format character, a bidi
// control, a zero-width one or a tag character (U+E0000 to U+E007F), which
// shows nothing or turns what follows around, as text a reader does not see
// could pass for none. Each is written by its code point, past U+FFFF as
// \u{...}. A film.json, a brand.json or a cues.json can name anything.
const CONTROL = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
const oneLine = (name) => String(name).replace(new RegExp(CONTROL.source, "gu"), (c) => {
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
// each character that acts on a terminal or hides in text as ?, and each
// that Markdown reads as code, emphasis, a link, HTML, a heading or a table
// cell after a backslash, so it adds no line, heading or link of its own to
// a report agents read (kit lessons 3.18; reframekit's lib/text.js md). A
// film named with an escape and U+202E put both into CHECK.md's heading as
// they were.
const PLAIN = /^\w[\w.-]*$/;
const HIDDEN = /[\p{Cc}\u2028\u2029\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}\p{Cs}]/gu;
const md = (name) => {
  const text = String(name);
  return PLAIN.test(text) ? text : text.replace(HIDDEN, "?").replace(/[\\`*_[\]<>#|!~]/g, "\\$&").replace(/^[-+]/, "\\$&");
};

module.exports = { confined, outside, said, saidPath, fromStart, oneLine, md, CONTROL };
