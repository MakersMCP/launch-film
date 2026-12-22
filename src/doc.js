"use strict";
// ─── documents ─────────────────────────────────────────────────────────────
// The JSON files launch-film reads whole: film.json, a kit's brand.json, the
// page's words a plan is given (--words), a track's cues.json, a film's
// timeline and a file of cuts. A person, a film.json or a run of another kit
// names each, so a name can lead to anything: a film.json of gigabytes was
// held in memory before a word was said, a named pipe with nothing writing
// to it held the run for good, and a device was read on until the run was
// killed. Each is read here only as a regular file of at most a bound its
// reader gives, said beside that bound with what it rests on (kit lessons
// 3.2 and 5.12), and as the text it holds but for a byte order mark at its
// start, which Windows PowerShell 5 and Notepad write and JSON.parse takes for
// a fault: a film.json saved so was refused as one that "breaks at line 1,
// column 1", where the same text given as --params was read.

const fs = require("fs");
const { placeOf, judge } = require("./confine");
const { ofFile } = require("./given");
const { outOfBounds } = require("./params");

// What a file is that is no regular file, in the words a track's refusal
// has for it (film.js checkMusic, media.js). null for a regular file.
const kindOf = (stat) => (stat.isFile() ? null : stat.isDirectory() ? "a folder" : stat.isFIFO() ? "a pipe" : stat.isSocket() ? "a socket" : "a device");

// The refusal of a file named `name` in messages that is larger than `most`
// bytes, a whole number of MB, in the words makersmcp's refusal has for a
// kit's own bound, where it reads the file first and its kit file gives it
// that bound (readsMost): "launch-film takes a file here only up to 1 MB",
// so a person reads one bound in both. Marked refused, with code EFBIG. A
// plan refuses so a film.json or a words.json it would write past the bound
// it reads one up to (film.js filmText, words.js wordsText).
const largerThan = (name, most) => Object.assign(new Error(`launch-film takes a file here only up to ${most / (1024 * 1024)} MB, and ${name} is larger`), { code: "EFBIG", refused: true });

// Why a file the system says `stat` of, named `name` in messages, is not
// read, or null when it may be: it is no regular file, marked refused with
// code ENOTREG and the kind, or it is larger than `most` bytes (largerThan).
function refusal(stat, most, name) {
  const kind = kindOf(stat);
  if (kind) return Object.assign(new Error(`${name} is ${kind}, not a file`), { code: "ENOTREG", kind, refused: true });
  if (stat.size > most) return largerThan(name, most);
  return null;
}

// Throws the refusal of `file` when there is one, by what the system says
// of it without opening it. A file that is not there, or that the system
// will not say of, throws the system's error.
function lookAt(file, most, name = file) {
  const refused = refusal(fs.statSync(file), most, name);
  if (refused) throw refused;
}

// The deepest the lists and objects of a document may nest, as reframekit
// holds the files it reads: those launch-film reads nest theirs five or six
// deep. One nested thousands deep, as a file someone else made can be, is JSON
// all the same, and JSON.stringify of a value in it, for a message or for the
// words.json of a plan, ended in "Maximum call stack size exceeded".
const DEEPEST = 64;

// The text of the document `file`, named `name` in messages, read only as
// a regular file of at most `most` bytes. It is looked at before it is
// opened, so a pipe, a socket or a device is refused before any open: a
// socket cannot be opened, and a pipe with nothing writing to it holds the
// open. It is opened without waiting (O_NONBLOCK), looked at again through
// what was opened, as another file can have taken its name meanwhile, and
// read no further than the size the system gave then: a file that grows
// meanwhile is read as it was, and one of size 0, as a file of /proc that
// reads on past that, as empty. Throws the refusal (lookAt), or the
// system's error, as for a file that is not there. One that a film.json
// names is opened at the place it is found at, and what was opened is held to
// the folders that place is in (confine.js, placeOf and judge).
function readDoc(file, most, name = file) {
  const at = placeOf(file);
  lookAt(at, most, name);
  const fd = fs.openSync(at, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));
  try {
    const stat = fs.fstatSync(fd);
    const refused = refusal(stat, most, name);
    if (refused) throw refused;
    judge(fd, file);
    const text = readWhole(fd, stat.size).toString("utf8").replace(/^\ufeff/, "");
    if (outOfBounds(text, DEEPEST, Infinity, Infinity)) throw Object.assign(new Error(`${name} nests lists and objects more than ${DEEPEST} deep, and launch-film reads no file that does: give another`), { refused: true });
    return text;
  } finally {
    fs.closeSync(fd);
  }
}

// What the open file `fd` holds, up to `size` bytes.
function readWhole(fd, size) {
  const bytes = Buffer.alloc(size);
  let got = 0;
  for (let n; got < bytes.length && (n = fs.readSync(fd, bytes, got, bytes.length - got, got)); ) got += n;
  return bytes.subarray(0, got);
}

// The bytes of a picture that a film.json or a brand.json names, or null for
// one of more than `most`, and for what is no regular file by then.
function readBytes(file, most) {
  return ofFile(placeOf(file), (fd, stat) => {
    judge(fd, file);
    return stat.size <= most ? readWhole(fd, stat.size) : null;
  });
}

// A copy at `to`, a name of the run's own, of a file readBytes() would read,
// whatever its size: false where it is no regular file by then.
function copyRead(file, to) {
  return Boolean(ofFile(placeOf(file), (fd) => {
    judge(fd, file);
    const out = fs.openSync(to, "wx");
    try {
      const bytes = Buffer.alloc(1024 * 1024);
      for (let n; (n = fs.readSync(fd, bytes, 0, bytes.length, null)); ) fs.writeFileSync(out, bytes.subarray(0, n));
    } finally {
      fs.closeSync(out);
    }
    return true;
  }));
}

module.exports = { readDoc, readBytes, copyRead, lookAt, largerThan, kindOf };
