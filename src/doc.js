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
//
// The film.json, the brand.json, the files these name, a --words or --cuts
// file, a cues.json and the film of frames or check are what a run is given,
// the user's own or somebody else's, and a run opens most of them more than
// once, itself and by ffmpeg and ffprobe: a picture is told by its first
// bytes, measured, read for its colours and drawn, each a new open. One
// written over in between, as by a program that saves its next version under
// the same name, gave a film that was of neither, with exit code 0. So each is
// asked about before it is opened (asGiven), and all of them once more right
// before the run's files go in (allAsGiven, out.js within).

const fs = require("fs");
const { placeOf, judge, saidPath } = require("./confine");
const { ofFile, keepGiven, changedGiven } = require("./given");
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
  if (kind) return Object.assign(new Error(`${saidPath(name)} is ${kind}, not a file`), { code: "ENOTREG", kind, refused: true });
  if (stat.size > most) return largerThan(saidPath(name), most);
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
    if (outOfBounds(text, DEEPEST, Infinity, Infinity)) throw Object.assign(new Error(`${saidPath(name)} nests lists and objects more than ${DEEPEST} deep, and launch-film reads no file that does: give another`), { refused: true });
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
  const at = placeOf(file);
  asGiven(file);
  return ofFile(at, (fd, stat) => {
    judge(fd, file);
    return stat.size <= most ? readWhole(fd, stat.size) : null;
  });
}

// A copy at `to`, a name of the run's own, of a file readBytes() would read,
// whatever its size: false where it is no regular file by then.
function copyRead(file, to) {
  const at = placeOf(file);
  asGiven(file);
  return Boolean(ofFile(at, (fd) => {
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

// ─── the files the run was given ───────────────────────────────────────────
// Whether the process is one run of the command (bin/launch-film.js, main).
// Another program that calls launch-film's functions, as its tests do, can
// write a file again between two calls and means the new one.
let oneRun = false;
const keepsGiven = () => {
  oneRun = true;
};
// A file in a part folder (out.js) or in a render's work folder (film.js) is
// the run's own, and it can write one again, as a plan does the brand.json it
// makes from an App Store page: a film in one go is planned, rendered and
// looked at in there.
const OWN = /[\\/](?:\.launch-film-part-|launch-film-work-)[^\\/]+[\\/]/;
const notAsGiven = ({ file, why }) => Object.assign(new Error(`Cannot read ${saidPath(file)}: ${why}`), { given: true });

// Refuses `file`, which the run was given and is about to open, itself or by
// ffmpeg or ffprobe, where it is no longer the file the run opened first. One
// read whole in one go, `once`, is not asked about by allAsGiven().
function asGiven(file, once = false) {
  if (!oneRun || OWN.test(file)) return;
  const why = keepGiven(file, { once });
  if (why) throw notAsGiven({ file, why });
}

// The same of every file the run was given, asked right before its own go in.
function allAsGiven() {
  const changed = oneRun && changedGiven();
  if (changed) throw notAsGiven(changed);
}

// readDoc() of a document the run was given, whose refusals are all marked so:
// a film.json, a brand.json, words, cues or cuts, which the run holds from then
// on. What is saved there while a film renders is the next render's.
function readGiven(file, most, name = file) {
  try {
    placeOf(file);
    asGiven(file, true);
  } catch (err) {
    throw Object.assign(err, { refused: true });
  }
  return readDoc(file, most, name);
}

module.exports = { readDoc, readGiven, readBytes, copyRead, lookAt, largerThan, kindOf, keepsGiven, asGiven, allAsGiven };
