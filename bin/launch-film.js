#!/usr/bin/env node
"use strict";
// launch-film: a launch film from a website or an App Store page.

// launch-film looks names up with the system's lookup (src/address.js), on
// libuv's threads, at most half of them at once, and the proxy of the
// Chrome that reads a page looks up the name of every request it makes. A
// name whose DNS gives no answer holds a thread for as long as the system
// waits, 10 s with glibc's own settings: with the 4 threads Node starts
// with, two such names on a page held up every name asked after them, and
// the requests for those were refused as names that could not be looked
// up. 32 threads look up 16 names at once, as easybrandkit's do. Set before
// any of them starts; a number the caller set is kept, and so is the
// environment of code that requires this file for its readers of options,
// as makersmcp's and MakersMCP-Api's tests do.
if (require.main === module && !process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = "32";

const fs = require("fs");
const path = require("path");
const { listen, claim, within, heldBackIn, shown, said, newPath, say, aftermath, noticed, remove, stopping, exit, reason, save, copyPlain, pastDisk, PART_NAME_MOST, PID_MOST } = require("../src/out");
const { paramsForm, takeParams, removedWords, endInTime, cut, cutJson } = require("../src/params");
const { ArgumentError } = require("../src/errors");
const { oneLine, saidPath, fromStart, placeIn, realOf } = require("../src/confine");
const { readUrl, withoutUser, withUser, withoutGiven } = require("../src/address");
const { toJson, whereItBreaks } = require("../src/json");
const { EASYBRANDKIT } = require("../src/pins");
const { isBare } = require("../src/program");

const HELP = `launch-film: a 15-40 second launch film made from a product's own site.

Usage:
  launch-film <url> [options]          Read the brand, plan the film, render it.
  launch-film plan <url> [options]     Read the brand and write film.json only.
  launch-film render <film.json>       Render a film.json (after editing it).
  launch-film frames <film.mp4>        Save stills of each clip and a contact sheet.
  launch-film check <film.mp4>         Check a render by measuring it: size, frame
                                       rate, length, black, still and silent
                                       stretches, loudness, peaks, cuts on the beat.
  launch-film stills <url|film.json>   Launch pictures at the sizes Product Hunt,
                                       link previews, X, Google Play, the
                                       Chrome Web Store and the App Store ask
                                       for.
  launch-film looks                    List the looks.
  launch-film types                    List the scene types and their fields.
  launch-film icons <word>             Find icon names for a scene.
  launch-film doctor                   Check that Chrome starts and that ffmpeg
                                       and ffprobe 4.4 or newer are found.
  launch-film --params - | --params-once <file> | --params <file>
                                       The same as one JSON object, alone on
                                       the command line: from stdin, from a
                                       file removed once the parameters are
                                       taken and left as it was where they
                                       are refused, or from a file kept. Its
                                       members are command (make, the one-go
                                       film, when left out), what the command
                                       reads as url, film, source or word, and
                                       each option by its name without the two
                                       dashes, such as {"command": "plan",
                                       "url": "acme.com", "no-music": true}.

Options:
  --out <dir>          Folder for the brand, film.json and the film
                       (default: ./launch-film-<site>). With frames, the
                       folder for the stills (default: frames/ next to the
                       film).
  --brand <path>       Use a kit you already have: an easybrandkit folder
                       or its brand.json.
  --words <file>       Use a words.json you already have instead of reading
                       the page again.
  --easybrandkit <path>
                       The easybrandkit to run: the path of its
                       skills/easybrandkit/scripts/easybrandkit.js or of the
                       easybrandkit that npm installed, never another program
                       or a command with arguments (default:
                       LAUNCH_FILM_EASYBRANDKIT, which takes its full path, an
                       easybrandkit on PATH, else easybrandkit with npx).
                       Install it with npm install -g easybrandkit@${EASYBRANDKIT.release}.
  --look <name>        launch, aurora, gridline, pop or journal (default: picked
                       from the brand).
  --seconds <n>        Aim for this length, 15-40 (default 30).
  --aspect <ratio>     16:9 (default) or 9:16.
  --jobs <n>           Clips rendered at once, 1 to 4 (default 2).
  --no-music           Plan the film without the music bed (plan, the
                       one-go command and stills <url>; a render plays what
                       "music" in film.json says). In film.json, "music" is
                       true (the look's bed), false (none), { "volume": 0.55 }
                       (the bed at another level) or the path of your own
                       track, from film.json's folder or absolute, at least
                       as long as the film.
  --no-sfx             Plan the film without the sound effects (a render
                       plays what "sfx" in film.json says).
  --keep               Keep the work files (each clip's MP4).
  --verbose            Also print what easybrandkit says as it works (plan,
                       the one-go command and stills <url>).
  --output <file>      Where render writes the film (default: film.mp4 next
                       to film.json).

Check options (CHECK.md, check.json, sheet.png and wave.png go to --out,
default check/ next to the film; it exits with 1 when the film fails):
  --expect <WxH@fps>   The size and frame rate, like 1920x1080@30.
  --seconds <n>        The length: 30 (give or take half a second) or 28-32.
  --lufs <n>           The integrated loudness, like -14 (give or take 1 LU).
  --cues <file>        The music's cues.json, to check the cuts on the beat,
                       or on the hits and seams of a track with no steady
                       beat.
  --cuts <list|file>   The cuts in seconds (3.2,7.5) or a JSON file, when the
                       film has no timeline from launch-film.
  --allow <stretches>  Stretches meant to hold still, black or silent, in
                       seconds, like 27-30,0-0.5.

Stills options (the pictures and STILLS.md go to stills/ next to film.json):
  --for <targets>      Any of ph, og, x, play, chrome, appstore (default: all
                       of them).

-- ends the options: a film, a film.json or a word after it that starts with
a dash is read as one, not as an option.

A run that fails or is stopped leaves the folder it writes to as it was. It
writes to no folder that is a link, nor over a link on the way that leads out
of the folder it was started in or of the folder of a file it is given.
A track, a film given to check or frames and a picture are read as what the
file's own first bytes say it is, not by its name; only a picture of a kind
they do not tell, as a TGA, is read by its name's ending. A list of other
files for ffmpeg to open, such as an HLS playlist, is refused, and so is a
track or a film of a kind launch-film does not read.
A kit that a plan copies may hold no link that leads out of it, and a
brand/ in the folder it writes to may not be one that leads out of that.
Set LAUNCH_FILM_CONFINE=1 when others give launch-film their film.json or
brand.json: each may then name only files in its own folder.
The address given, whose host has to be an IPv4 address or a name with a
dot (localhost and [::1] are refused before any work: give 127.0.0.1, or
for a server that listens on ::1 alone a name under localhost such as
dev.localhost), is opened on any port, and so are the pages on its scheme,
host and port. Every other address launch-film or the Chrome that reads a
page opens, a redirect, a page's move, a kit's page, a listing's pictures
and the typefaces, is opened only on port 80 or 443 of the public
internet, never at an address of this machine or on one of its networks,
and through no proxy the environment names. A name whose answers mix is
opened nowhere, refused "on a host whose name answers with an address on
the public internet, <address>, and with one ...": have the machine answer
that name with the address meant alone, as a line in its hosts file does.
MAKERSMCP_REFUSE_ADDRESSES, a comma list of IP addresses and ranges such
as 10.0.0.0/8, names more addresses to refuse, the address given included.
An address may hold a user name and a password, as https://ann:word@acme.com
does, for a site behind a password prompt: no line and no film.json repeats
them, and no file of the kit in brand/ does either, but for a kit made by an
easybrandkit older than 0.6.0, which holds the address as it was given.
Everything renders on this machine with Chrome and ffmpeg. No account or key.
`;

// What a plan puts in the film's folder: words.json and film.json, and
// brand/, which takes the place of the folder's own whole.
const PLANNED = ["words.json", "film.json", "brand/"];

// The options each command takes, as they are written. Any other is refused
// by name: an option dropped without a word reads as one that worked.
const PLANS = ["out", "brand", "words", "easybrandkit", "look", "seconds", "aspect", "no-music", "no-sfx", "verbose"];
const OPTIONS = {
  "<url>": [...PLANS, "jobs", "keep"],
  plan: PLANS,
  render: ["jobs", "keep", "output"],
  frames: ["out"],
  check: ["out", "expect", "seconds", "lufs", "cues", "cuts", "allow"],
  stills: ["for", ...PLANS],
  // Of a film.json: the plan is made already. makersmcp gives every stills
  // call its easybrandkit.
  "stills <film.json>": ["for", "easybrandkit"],
  looks: [],
  types: [],
  icons: [],
  doctor: [],
};
// The switches, which take no value; any other option takes one.
const SWITCHES = new Set(["keep", "verbose", "no-music", "no-sfx"]);
// What each command reads besides its options. An argument past that is
// refused by name, as an option it does not take is. The address of the
// one-go command stands where a command's name would.
const ARGUMENTS = { "<url>": "one address", plan: "one address", render: "one film.json", frames: "one film", check: "one film", stills: "one address or film.json",
  "stills <film.json>": "one address or film.json", looks: "no arguments", types: "no arguments", icons: "one word", doctor: "no arguments" };

// The commands a first word names. Any other first word is the site's
// address, for the one-go film, which the parameters name make.
const COMMANDS = ["plan", "render", "frames", "check", "stills", "looks", "types", "icons", "doctor"];
// What each command reads, by the member of the parameters that gives it,
// and in words.
const POSITIONAL = { make: "url", plan: "url", render: "film", frames: "film", check: "film", stills: "source", icons: "word" };
const READS = { url: "the site's address", film: "a file's path", source: "the site's address or a film.json's path", word: "a word" };
const TAKES_WORDS = { make: "the site's address", plan: "the site's address", render: "the film.json to render", frames: "the film's MP4", check: "the film's MP4 to check",
  stills: "the site's address or a film.json", icons: "the word to look for" };
// Each option that takes a value, by its name, as the parameters name it
// too (see src/params.js): those that take a path, a number, a list, and
// --cuts, which takes seconds or a file's path, or seconds as a list.
const VALUED_NAMES = ["out", "brand", "words", "easybrandkit", "look", "seconds", "aspect", "jobs", "output", "expect", "lufs", "cues", "cuts", "allow", "for"];
const PATHS = ["out", "brand", "words", "easybrandkit", "output", "cues"];
const NUMBERS = new Set(["seconds", "jobs", "lufs"]);
const LISTS = new Set(["allow", "for"]);
// What each member of the parameters takes: the command, what it reads, a
// text, a text or a number, a text or a list, or a switch. A Map, so
// __proto__, constructor and toString are no members (kit lessons 3.5).
const MEMBERS = new Map([["command", "command"], ...Object.keys(READS).map((name) => [name, "reads"]),
  ...VALUED_NAMES.map((name) => [name, name === "cuts" ? "cuts" : LISTS.has(name) ? "list" : NUMBERS.has(name) ? "number" : "text"]), ...[...SWITCHES].map((name) => [name, "switch"])]);
// The bounds a value is held to before anything reads it, as the command
// line gave a word 128 KiB at most and the parameters can hold 64 MiB: no
// path is longer than PATH_MOST bytes, the address launch-film reads is
// ADDRESS_MOST at most, as a plan keeps a page's address (src/plan.js),
// both as given and as launch-film hands it to easybrandkit, which holds
// the address it is handed to the same bound (build), and a word to look
// for icons by WORD_MOST characters, longer than any icon's name; a list of
// targets or stretches is LIST_MOST bytes at most, and cuts given as
// seconds no more than a file of them holds (src/frames.js).
//
// PATH_MOST is the longest path the system takes, PATH_MAX counting the NUL
// that ends one: 4095 bytes on Linux, and 1023 on macOS, whose PATH_MAX is
// 1024. A path a command reads, as a film, a film.json, a kit, its words or
// cues, is held to it as given and as a whole path, as the run reads it
// from the folder it started in. 0.4.0's first bound, 4096, took a path of
// 4096 bytes, which --cues and --words then failed in Node's raw words, a
// film as "is not a file" and a kit as "no brand.json at", once a
// --params-once file was gone.
const PATH_MOST = process.platform === "darwin" ? 1023 : 4095;
// The most a name in a path may take: 255 characters of UTF-16, as many as
// NTFS takes, where ext4 takes 255 bytes. A name a call gives, or that
// launch-film makes from one, as the film's folder by default,
// launch-film-<site>, or a film's timeline (src/film.js timelineOf), is
// refused past that many characters before any work (build), whatever disk
// it is for: a site's name of 244 characters or more, as a name of the
// network may have up to 253, made a folder neither takes, and the run went
// on once the parameters were taken and ended in Node's own words,
// "ENAMETOOLONG: name too long, lstat '...'", its --params-once file gone.
// How many bytes its own disk takes is that disk's to say, and asked before
// any work too (asked). The names of the folder a run starts in are
// neither's: they are there, and one of 99 Japanese letters on NTFS takes
// 297 bytes.
const NAME_MOST = 255;
// Whether a path is whole as it is given, so that path.resolve asks for no
// folder to make it whole: on Windows it reads one from the root of a drive
// left unnamed from the drive of the folder the process runs in.
const isWhole = (value) => path.isAbsolute(value) && (process.platform !== "win32" || path.parse(value).root.length > 1);
// A whole folder to name the film's folder in where the one a run starts in
// is not known, as its name alone is judged then.
const ROOT = process.platform === "win32" ? "C:\\" : "/";
// The room a run takes in the folder it writes its files to: the most bytes
// a path it makes there is longer than that folder's own whole path,
// counted from the names the code gives them, a process's number at the
// most digits it holds (src/out.js PID_MOST) and a count at 6. Each folder a
// command writes to is held to PATH_MOST less its room (build), so that no
// path of a run's passes PATH_MOST: an out folder of 4050 bytes was taken,
// and check and frames then failed in it in Node's raw words, as ffmpeg,
// started in the part folder, had written a file there whose whole path no
// program can open or remove, so the part folder stayed behind.
//
// Every run: the "/" and its part folder, which it makes in the folder when
// that is there (src/out.js).
const PART_ROOM = 1 + PART_NAME_MOST;
// check and frames: the notes of ffmpeg's filters, .scan-video-<pid>.txt and
// .scan-audio-<pid>.txt, and check's frame of a cut, .cut-<pid>-<n>.jpg
// (src/check.js, src/frames.js), longer than an earlier file moved aside,
// as .old/check.json or .old/clip-12-a.jpg.
const SCAN_ROOM = PART_ROOM + 1 + Math.max(".scan-video-".length + PID_MOST + ".txt".length, ".cut-".length + PID_MOST + 1 + 6 + ".jpg".length);
// A render: its tries of the film's sound, .launch-film-sound-<n><kind>, and
// an earlier film of the name `name` moved aside with its timeline
// (src/film.js), whose name is the longer.
const renderRoom = (name) => PART_ROOM + 1 + Math.max(".launch-film-sound-".length + 6 + ".mpeg".length, ".old/".length + Buffer.byteLength(timelineOf(name)));
// The stills: a picture of the kit's that ffmpeg reads through a copy in
// their work folder, .work/.launch-film-read-<pid>-<n>.jpeg (src/ffmpeg.js
// forFfmpeg), longer than any still and what it is made from
// (.work/appstore-header.raw.png).
const STILLS_ROOM = PART_ROOM + "/.work/".length + ".launch-film-read-".length + PID_MOST + 1 + 6 + ".jpeg".length;
// What easybrandkit needs in the folder it is handed, as 0.5.1 counts it
// (its lib/run.js OUT_ROOM): its part folder there, a file of an earlier
// kit moved aside in it under a name as long as a disk takes. It refuses a
// folder that leaves it less, one past its OUT_MOST, 3790 bytes on Linux,
// but only once the plan is under way and a --params-once file gone; and
// before it held that, a brand/ of 4051 to 4095 bytes left it no room for
// its part folder or its files there.
const KIT_ROOM = 305;
// A plan, the film in one go and stills of a site: an earlier kit moved
// aside whole, .old/brand, with what easybrandkit left in it, longer than
// the brand/ it makes in the run's part folder and than what the render,
// the frames and the stills make in part folders of their own there.
const FILM_ROOM = PART_ROOM + "/.old/brand".length + KIT_ROOM;
const ADDRESS_MOST = 8192;
const WORD_MOST = 100;
const LIST_MOST = 65536;
const { CUTS_MOST } = require("../src/frames");
// What build checks values with, loaded with this file, so that build
// loads no file of its own: makersmcp and MakersMCP-Api load this file in
// their own process, not as a program, and judge a call with readObject
// and build before any job, so its load reads and changes nothing in that
// process (no setting, no file, no listener) and build does no I/O. Each
// of these files reads none as it loads (motion.js reads its timeline as
// it makes the first page, src/ffmpeg.js the settings that name ffmpeg as
// it starts one), where build had loaded them as a call needed them, and
// motion.js had read its timeline as it loaded.
const { LOOKS } = require("../src/motion");
const { outputNamed, timelineOf } = require("../src/film");
const { parseTargets, TARGETS } = require("../src/stills");
const { parseExpect, parseSeconds, parseLufs, parseAllow } = require("../src/check");

// The two readers of options, the command line's words (readArgv) and the
// parameters' JSON object (readObject), fill one record: the command, what
// it reads, the raw values by option name in a Map, the switches and the
// options given, in order. build() checks that record and makes the options
// from it, so each value meets the same checks and the same words, and none
// goes back through a reader of words; the run gives it the folder it
// started in, which relative paths are read from (startedIn), and a process
// that only judges a call gives none. given holds the options as they are
// written, bare the options that take a value and came without one, valued
// the switches given one with =.
const record = (from) => ({ from, command: null, positionals: [], reads: new Map(), raw: new Map(), switches: new Set(), given: [], bare: [], valued: [], help: false, version: false });

function readArgv(argv) {
  const r = record("argv");
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    // Everything after -- is what the command reads, also a name that
    // starts with a dash, as a film or a film.json can.
    if (a === "--") {
      r.positionals.push(...argv.slice(i + 1));
      break;
    }
    if (a === "--help" || a === "-h") r.help = true;
    else if (a === "--version" || a === "-v") r.version = true;
    else if (a.startsWith("--")) {
      // The value is all that follows the first =: a folder's name can
      // hold one. Without an =, the next word is the value unless it is
      // written as an option; one with a single dash is a value (--lufs -14).
      const eq = a.indexOf("=");
      const key = a.slice(2, eq < 0 ? undefined : eq);
      if (key === "help") r.help = true;
      else if (key === "version") r.version = true;
      else {
        r.given.push(`--${key}`);
        if (SWITCHES.has(key)) {
          r.switches.add(key);
          if (eq >= 0) r.valued.push(key);
        } else if (!key.startsWith("no-")) {
          // Any other --no- word is no option, and takes no value: it is
          // refused by its name, as an option a command does not take.
          const value = eq >= 0 ? a.slice(eq + 1) : String(argv[i + 1] || "").startsWith("--") ? "" : argv[++i];
          if (value) r.raw.set(key, value);
          else r.bare.push(key);
        }
      }
    } else if (a.startsWith("-")) r.given.push(a);
    else r.positionals.push(a);
  }
  return r;
}

// A value of the parameters as a message shows it: as JSON writes it, a
// number as JavaScript writes it, cut.
const shownValue = (value) => (typeof value === "number" ? cut(String(value), 60) : cutJson(value, 60));

function readObject(object) {
  const r = record("params");
  for (const [name, value] of Object.entries(object)) {
    if (name === "help" || name === "version") throw new ArgumentError(`--${name} is not an option of the parameters; see launch-film --${name}`);
    const kind = MEMBERS.get(name);
    if (!kind && /^-/.test(name)) throw new ArgumentError(`Unknown option: ${cut(name)}; the parameters name each option by its flag without the two dashes`);
    // A member no option has is refused by build, as the flag of that name
    // is, in the words that list the options the command takes.
    if (!kind) {
      r.given.push(`--${name}`);
      continue;
    }
    const label = kind === "command" || kind === "reads" ? name : `--${name}`;
    // A NUL ends a name for the system and is in no address, no file's name
    // and no option's value.
    const texts = typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
    if (texts.some((text) => text.includes("\0"))) throw new ArgumentError(`${label} holds a NUL character, which no address, no file's name and no option's value holds`);
    if (kind === "command") {
      if (typeof value !== "string" || !(value === "make" || COMMANDS.includes(value))) throw new ArgumentError(`command takes make, ${COMMANDS.slice(0, -1).join(", ")} or ${COMMANDS[COMMANDS.length - 1]}, not ${shownValue(value)}`);
      r.command = value;
    } else if (kind === "reads") {
      if (typeof value !== "string") throw new ArgumentError(`${name} takes ${READS[name]} as a text, not ${shownValue(value)}`);
      r.reads.set(name, value);
    } else if (kind === "switch") {
      if (typeof value !== "boolean") throw new ArgumentError(`${label} takes true or false, not ${shownValue(value)}`);
      if (value) {
        r.switches.add(name);
        r.given.push(label);
      }
    } else {
      if (value === "" || (Array.isArray(value) && !value.length)) throw new ArgumentError(`${label} needs a value`);
      // A text; a number as a text or a finite number, read as JavaScript
      // writes it, as a flag's value is read; a list as a comma text or a
      // list of texts; and cuts as a text or a list of finite numbers of
      // seconds, which is never read as a file.
      const number = kind === "number" && typeof value === "number" && Number.isFinite(value);
      const list = kind === "list" && Array.isArray(value) && value.every((item) => typeof item === "string");
      const cuts = kind === "cuts" && Array.isArray(value) && value.every((item) => typeof item === "number" && Number.isFinite(item));
      if (typeof value !== "string" && !number && !list && !cuts) {
        const takes = { text: "a text", number: "a text or a finite number", list: "a text or a list of texts", cuts: "a text, or a list of finite numbers of seconds" }[kind];
        throw new ArgumentError(`${label} takes ${takes}, not ${shownValue(value)}`);
      }
      r.raw.set(name, number ? String(value) : Array.isArray(value) ? [...value] : value);
      r.given.push(label);
    }
  }
  return r;
}

// A list as it is said: "a, b and c".
const listed = (items) => `${items.slice(0, -1).join(", ")}${items.length > 1 ? " and " : ""}${items[items.length - 1]}`;

// Why an option is not one of `command`'s, or null when all of them are.
function notTaken(given, command) {
  const key = given.find((k) => !OPTIONS[command].includes(k.replace(/^--/, "")));
  if (key === undefined) return null;
  if (key === "--music") return '--music is not an option: a film plays what "music" in film.json says. Give the path of the track there, from film.json\'s folder or absolute';
  if (key === "--no-music" || key === "--no-sfx") return `${key} is for a plan: a render plays what "${key.slice(5)}" in film.json says. Set it to false there and render again`;
  return `${cut(key)} is not an option of launch-film ${command}, which takes ${OPTIONS[command].length ? listed(OPTIONS[command].map((k) => `--${k}`)) : "no options"}.`;
}

// Why an argument past the ones a command reads is refused, or null. A first
// word that is neither a command nor an address is told of as that, in main.
function oneTooMany(takes, rest) {
  const extra = rest[ARGUMENTS[takes] === "no arguments" ? 0 : 1];
  if (extra === undefined || (takes === "<url>" && !normaliseUrl(rest[0]))) return null;
  const address = /address/.test(ARGUMENTS[takes]) || /^\s*[a-z][a-z0-9+.-]*:\/\//i.test(extra);
  return `launch-film ${takes} takes ${ARGUMENTS[takes]}, so "${cut(address ? unsigned(extra) : saidPath(extra))}" would not be read.`;
}

// An example run as the run itself came: a command line after flags, the
// parameters' object after the parameters, which a reader writes to a file.
const example = (from, line, object) => (from === "params" ? `for example ${object}` : `e.g. ${line}`);

function build(r, start = null) {
  const options = { from: r.from, help: r.help, version: r.version };
  // A command line with no word but options asks for the help, as before.
  if (r.from === "argv" && !r.positionals.length && !r.given.some((k) => !k.startsWith("--"))) options.help = true;
  if (options.help || options.version) return options;
  let command;
  let rest;
  if (r.from === "argv") {
    command = COMMANDS.includes(r.positionals[0]) ? r.positionals[0] : "make";
    rest = command === "make" ? r.positionals : r.positionals.slice(1);
  } else {
    command = r.command || "make";
    const member = POSITIONAL[command];
    for (const name of r.reads.keys()) {
      if (name !== member) throw new ArgumentError(`${name} is not read by launch-film ${command === "make" ? "<url>" : command}, which takes ${member ? `${TAKES_WORDS[command]} as ${member}` : "no url, film, source or word"}`);
    }
    rest = member && r.reads.has(member) ? [r.reads.get(member)] : [];
  }
  const takes = command === "stills" && /\.json$/i.test(rest[0] || "") ? "stills <film.json>" : command === "make" ? "<url>" : command;
  // What a command would not read is refused before anything runs: dropped
  // without a word, it reads as if it had been done.
  const refused = notTaken(r.given, takes) || (r.bare.length ? `--${cut(r.bare[0])} needs a value` : null) ||
    (r.valued.length ? `--${r.valued[0]} takes no value: give it alone, or leave it out` : null) || oneTooMany(takes, rest);
  if (refused) throw new ArgumentError(refused);
  // The one-go film from the parameters reads the site's address, which a
  // command line with no word gives as the help.
  if (command === "make" && !rest.length) throw new ArgumentError(`give the site's address, ${example(r.from, "", '{"url": "example.com"}')}`);
  // What the command reads, where it has to be given: an empty name, which
  // leads to the folder the run started in, is no film.
  const missing = { render: ["give the film.json to render", "launch-film render film/acme/film.json", '{"command": "render", "film": "film/acme/film.json"}'],
    frames: ["give the film's MP4", "launch-film frames film/acme/film.mp4", '{"command": "frames", "film": "film/acme/film.mp4"}'],
    check: ["give the film's MP4 to check", "launch-film check film/acme/film.mp4", '{"command": "check", "film": "film/acme/film.mp4"}'],
    stills: ["give the site's address or a film.json", "launch-film stills example.com --for ph,og", '{"command": "stills", "source": "example.com", "for": "ph,og"}'] }[command];
  if (missing && (command === "stills" ? !rest.length : !rest[0])) throw new ArgumentError(command === "stills" || r.from === "params" ? `${missing[0]}, ${example(r.from, missing[1], missing[2])}` : missing[0]);
  // Every value held to its bound before anything reads it.
  const raw = r.raw;
  const bytes = (value) => Buffer.byteLength(String(value));
  for (const key of PATHS) if (raw.has(key) && bytes(raw.get(key)) > PATH_MOST) throw new ArgumentError(`--${key} takes a path, and was given ${bytes(raw.get(key))} bytes, longer than any file's path: ${cut(raw.get(key))}`);
  // A path as the run reads it, whole, from the folder it started in
  // (`start`, asked for a relative path alone). Judged with no such folder,
  // as makersmcp and MakersMCP-Api judge a call, a relative path is judged
  // by the names it holds alone, as it is given (knows), so that build
  // reads no folder.
  const knows = (value) => Boolean(start) || isWhole(value);
  const at = (value) => (isWhole(value) ? path.resolve(value) : start ? path.resolve(start(), value) : path.normalize(value));
  // No name a call gives is longer than NAME_MOST characters, nor is the
  // one of the film's timeline beside an --output.
  const named = (value, what) => {
    const name = path.normalize(value).split(path.sep).find((one) => one.length > NAME_MOST);
    if (name) throw new ArgumentError(`${what} holds a name of ${name.length} characters, longer than the ${NAME_MOST} a disk takes in one name: ${cut(value)}`);
  };
  for (const key of ["out", "output"]) if (raw.has(key)) named(raw.get(key), `--${key}`);
  if (raw.has("output")) {
    const name = path.basename(path.normalize(raw.get("output")));
    const beside = timelineOf(name);
    if (beside.length > NAME_MOST) throw new ArgumentError(`--output's name takes ${name.length} characters, and the film's timeline beside it, ${cut(beside)}, would take ${beside.length}, more than the ${NAME_MOST} a disk takes in one name: give the film a name of at most ${NAME_MOST - beside.length + name.length} characters`);
  }
  // A file a command reads, called `what`, is held to PATH_MOST as a whole
  // path, and the folder one writes to to that less the room the paths it
  // makes there take (PART_ROOM and what follows it). A web address given
  // for a file is refused as that, whatever its parts take, as a signed one
  // has a part longer than any name.
  const readable = (value, what, give) => {
    if (WEB.test(value)) throw new ArgumentError(`${what} ${cut(unsigned(value))} is a web address, and launch-film reads a file there: save it to a file and give the file's path`);
    named(value, what);
    if (knows(value) && bytes(at(value)) > PATH_MOST) throw new ArgumentError(`${what} ${cut(value)} is ${bytes(at(value))} bytes as a whole path, longer than the ${PATH_MOST} a path may have: give ${give} whose whole path takes at most ${PATH_MOST} bytes`);
  };
  // Each is noted as well, for the run to ask the disk for and to look at the
  // way to (asked), as it was given (`dir`). `way` is what src/out.js is told of
  // one that no --out names (wayTo).
  const writes = [];
  const writable = (folder, room, what, who, give, way = {}) => {
    if (knows(folder)) writes.push({ dir: folder, folder: at(folder), room, what, who, give, way });
    if (knows(folder) && bytes(at(folder)) + room > PATH_MOST) throw new ArgumentError(`${what} is ${bytes(at(folder))} bytes as a whole path, and ${who} makes paths up to ${room} bytes longer in it, past the ${PATH_MOST} a path may have: ${give} whose whole path takes at most ${PATH_MOST - room} bytes`);
  };
  const reads = rest[0];
  if (reads !== undefined) {
    const address = command === "make" || command === "plan" || (command === "stills" && takes === "stills");
    if (address && bytes(reads) > ADDRESS_MOST) throw new ArgumentError(`The address given is ${bytes(reads)} bytes, longer than the ${ADDRESS_MOST} launch-film reads: ${cut(unsigned(reads))}`);
    const what = takes === "stills <film.json>" || command === "render" ? "film.json" : "film";
    if (!address && command !== "icons" && bytes(reads) > PATH_MOST) throw new ArgumentError(`The ${what} given is ${bytes(reads)} bytes, longer than any file's path: ${cut(reads)}`);
    if (!address && command !== "icons") readable(reads, `The ${what}`, "one");
    if (command === "icons" && reads.length > WORD_MOST) throw new ArgumentError(`launch-film icons takes a word of at most ${WORD_MOST} characters, longer than any icon's name, and was given ${reads.length}: ${cut(reads)}`);
  }
  for (const [key, give] of [["brand", "a kit"], ["words", "a file"], ["cues", "a file"], ["easybrandkit", "one"]]) {
    // A name alone given with --easybrandkit is looked for on PATH.
    if (raw.has(key) && !(key === "easybrandkit" && isBare(raw.get(key)))) readable(raw.get(key), `--${key}`, give);
  }
  // The folder a command that reads a film or a film.json writes to: the one
  // given, or the one it makes beside what it reads, named from the path that
  // was given for that.
  const beside = (name) => path.join(path.dirname(reads), name);
  if ((command === "check" || command === "frames") && raw.has("out")) writable(raw.get("out"), SCAN_ROOM, `--out ${cut(raw.get("out"))}`, command, "give a folder");
  else if ((command === "check" || command === "frames") && knows(reads)) writable(beside(command), SCAN_ROOM, `The folder by default, ${cut(at(beside(command)))},`, command, "give a folder with --out,");
  if (command === "render" && raw.has("output") && knows(raw.get("output"))) {
    const film = at(raw.get("output"));
    writable(path.dirname(raw.get("output")), renderRoom(path.basename(film)), `The folder of --output ${cut(raw.get("output"))}`, "a render", "give a file in a folder",
      { byFile: path.basename(film), instead: { real: "give --output a file in the folder by its real path", other: "give --output a file in a folder that is not below it", whole: "give --output a whole path" } });
  } else if (command === "render" && !raw.has("output") && knows(reads)) {
    writable(beside("."), renderRoom("film.mp4"), `The film's folder, ${cut(at(beside(".")))},`, "a render", "give --output a file in a folder",
      { byFile: "film.mp4", instead: { real: "give the film.json by its real path, or --output a file in another folder", other: "give --output a file in a folder that is not below it", whole: "give --output a whole path" } });
  }
  if (takes === "stills <film.json>" && knows(reads)) {
    writable(beside("stills"), STILLS_ROOM, `The stills' folder, ${cut(at(beside("stills")))},`, "a run of stills", "move the film's folder, for a stills/ in it",
      { instead: { itself: "take it away, and the stills go in a new folder there", real: "give the film.json by its real path", other: "give a film.json in a folder that is not below it", whole: "give the film.json by a whole path" } });
  }
  const length = (value) => (Array.isArray(value) ? value.reduce((sum, item) => sum + bytes(item) + 1, 0) : bytes(value));
  for (const key of LISTS) if (raw.has(key) && length(raw.get(key)) > LIST_MOST) throw new ArgumentError(`--${key} is ${Math.ceil(length(raw.get(key)) / 1024)} KB, more than the ${LIST_MOST / 1024} KB it may hold`);
  if (raw.has("cuts") && length(raw.get("cuts")) > CUTS_MOST) throw new ArgumentError(`--cuts is ${Math.ceil(length(raw.get("cuts")) / 1024)} KB, more than the ${CUTS_MOST / 1024} KB a file of cuts may hold`);
  // The options, as each command reads them: a value as text, a list as
  // one comma text, and cuts given as a list as that list.
  const flags = {};
  for (const [key, value] of raw) flags[key] = LISTS.has(key) && Array.isArray(value) ? value.join(",") : value;
  if (r.switches.has("keep")) flags.keep = true;
  if (r.switches.has("verbose")) flags.verbose = true;
  if (r.switches.has("no-music")) flags.music = false;
  if (r.switches.has("no-sfx")) flags.sfx = false;
  // Values put right without a word (an --aspect of 4:3 planned 16:9) read
  // as if they had been used, so each is refused as one that cannot be.
  if (flags.look !== undefined) {
    if (!Object.hasOwn(LOOKS, flags.look)) throw new ArgumentError(`--look "${cut(flags.look)}": choose from ${Object.keys(LOOKS).join(", ")}`);
  }
  if (flags.aspect !== undefined && !["16:9", "9:16"].includes(flags.aspect)) throw new ArgumentError(`--aspect "${cut(flags.aspect)}": choose 16:9 or 9:16`);
  // The --seconds of check is a length to check against, read below.
  if (flags.seconds !== undefined && command !== "check" && !(/^\d+(?:\.\d+)?$/.test(flags.seconds) && flags.seconds >= 15 && flags.seconds <= 40)) {
    throw new ArgumentError(`--seconds "${cut(flags.seconds)}": give a length from 15 to 40 seconds, such as 30`);
  }
  if (flags.jobs !== undefined && !/^[1-4]$/.test(flags.jobs)) throw new ArgumentError(`--jobs "${cut(flags.jobs)}": give a whole number from 1 to 4`);
  // The film's file by its name alone (film.js, outputNamed): one of
  // launch-film's own, one with no extension, or one of a kind that is no
  // one file of a film, as a playlist (.m3u8) is not.
  if (flags.output !== undefined) {
    const unnamed = outputNamed(at(flags.output));
    if (unnamed) throw new ArgumentError(unnamed);
  }
  // A list's items each one target or stretch, as a comma text gives them.
  const items = (key) => (Array.isArray(raw.get(key)) ? raw.get(key) : []);
  if (flags.for !== undefined) {
    const one = items("for").find((item) => item.includes(","));
    if (one !== undefined) throw new ArgumentError(`--for "${cut(one)}": choose from ${Object.keys(TARGETS).join(", ")}`);
    parseTargets(flags.for);
  }
  if (command === "check") {
    parseExpect(flags.expect);
    parseSeconds(flags.seconds);
    parseLufs(flags.lufs);
    const one = items("allow").find((item) => item.includes(","));
    if (one !== undefined) throw new ArgumentError(`--allow "${cut(one)}" should be a stretch in seconds, like 27-30`);
    parseAllow(flags.allow);
    if (Array.isArray(flags.cuts) && flags.cuts.some((at) => at < 0)) throw new ArgumentError(`--cuts ${cutJson(flags.cuts)} is not a list of seconds`);
  }
  // The address a plan, the film in one go and stills of a site read, by
  // its form alone (normaliseUrl, which opens nothing): one that is none is
  // refused here with the rest, in the words it was refused in as the run
  // began, so a --params-once file is left as it was for it too (the lead's
  // fix 1b of 2026-12-16), where it had been removed first.
  if (command === "make" || command === "plan" || takes === "stills") {
    const address = normaliseUrl(rest[0]);
    if (!address) throw new ArgumentError(noAddress(command, rest[0], r.from));
    // That address is the one launch-film reads and hands easybrandkit, and
    // easybrandkit's named-by for the site an App Store listing names
    // (src/store.js): the address given written in full, with https://
    // where it has no scheme, and each character a web address does not
    // hold as it is, as a letter outside ASCII or a space, percent-encoded,
    // three bytes for each of its bytes. easybrandkit 0.5.1 holds the
    // address and the named-by it is handed to ADDRESS_MOST bytes and
    // refuses a longer one with exit 2, so one given within the bound and
    // past it in full was taken here and refused there, once the run was
    // under way and a --params-once file gone. It is held to the bound as
    // it is handed on too, here, before any work.
    if (bytes(address) > ADDRESS_MOST) {
      throw new ArgumentError(`The address given is ${bytes(rest[0])} bytes, and ${bytes(address)} written in full as a web address, with its scheme and percent-encoding, longer than the ${ADDRESS_MOST} launch-film reads: ${cut(withoutUser(rest[0]))}`);
    }
    // The film's folder by default, launch-film-<site>, is named after the
    // site's host, whose name can be longer than a disk takes (NAME_MOST).
    const folder = flags.out === undefined ? folderFor(address, { start: start ? start() : ROOT }) : flags.out;
    if (flags.out === undefined && path.basename(folder).length > NAME_MOST) {
      throw new ArgumentError(`The film's folder by default, ${cut(path.basename(folder))}, would have a name of ${path.basename(folder).length} characters, longer than the ${NAME_MOST} a disk takes in one name: give a folder with --out`);
    }
    // The film's folder holds the paths a run makes in it within PATH_MOST,
    // the kit's that easybrandkit makes in it among them (FILM_ROOM). The
    // names in them are counted at the longest they can be, whatever the
    // process's number (src/out.js PID_MOST), so the bound is known before
    // any folder is looked at, the same in every process that judges the
    // call.
    if (flags.out !== undefined || start) {
      const who = { make: "the film in one go", plan: "a plan", stills: "a run of stills" }[command];
      writable(folder, FILM_ROOM, flags.out !== undefined ? `--out ${cut(flags.out)}` : `The film's folder by default, ${cut(folder)},`, who, flags.out !== undefined ? "give a folder" : "give a folder with --out,");
      // The folder in it that takes the run's pictures, whose paths are
      // within that room, is noted only as it may be no link (asked).
      const name = { make: "frames", stills: "stills" }[command];
      if (name && knows(folder)) writes.push({ dir: path.join(folder, name), folder: path.join(at(folder), name), way: { instead: { itself: `take it away, and the ${name} go in a new folder there` } } });
    }
  }
  return { ...options, command, takes, rest, flags, writes };
}

// Why `given` is no address of the site, for `command`'s refusal: a plan
// asks for one, stills for one or a film.json, and the film in one go, whose
// command line holds the address where a command's name stands, says it is
// neither. An address at localhost or [::1] is told what to give instead.
// What a refusal says back of one leaves out the part before an @ (unsigned).
function noAddress(command, text, from) {
  const hint = loopbackHint(text);
  const given = unsigned(text);
  if (command === "plan") return `give the site's address, ${example(from, "launch-film plan example.com", '{"command": "plan", "url": "example.com"}')}${hint}`;
  if (command === "stills") return `"${cut(given)}" is not an address or a film.json${hint}`;
  if (hint) return `"${cut(given)}" is not a command or an address${hint}`;
  return `"${cut(given)}" is not a command or an address. ${from === "params" ? 'Give the site\'s address, for example {"url": "example.com"}.' : "Run launch-film --help."}`;
}

// The programs a command runs, looked at before any work (programs.js): one
// that cannot be started stops it there, named with what is wrong with it. A
// plan alone starts launch-film's Chrome only to read the page's words when
// its HTML lacks them, and goes on with the HTML's words when that Chrome
// cannot start (words.js), so it looks at that Chrome only then; easybrandkit
// looks at its own. It runs ffmpeg and ffprobe only for a store's address,
// when easybrandkit could not read the listing's pictures.
function programsOf(takes, address) {
  if (["<url>", "render", "stills", "stills <film.json>"].includes(takes)) return ["ffmpeg", "ffprobe", "chrome"];
  if (takes === "check" || takes === "frames") return ["ffmpeg", "ffprobe"];
  if (takes !== "plan") return [];
  const { isStoreUrl } = require("../src/store");
  return address && isStoreUrl(address) ? ["ffmpeg", "ffprobe"] : [];
}

// The settings a command reads, by their form, and whether a plan could
// run easybrandkit at all, looked at as the parameters are taken, before a
// --params-once file goes (params.js takeParams), so a run refused for
// them leaves the file as it was: a setting that names a program the
// command may start, the Chrome easybrandkit starts for a plan among them,
// by a path from no folder in particular (programs.js relativeSetting); a
// LAUNCH_FILM_EASYBRANDKIT or --easybrandkit whose form is refused
// (brand.js namedEasybrandkit); and a plan that would fetch easybrandkit
// with npx where PATH holds none (brand.js unfetchable). Nothing is started
// and no setting is followed: what one leads to is looked at once they are
// taken (ready).
function settled(options) {
  if (!options || options.help || options.version) return options;
  const { takes, rest, flags } = options;
  const address = ["<url>", "plan", "stills"].includes(takes) ? normaliseUrl(rest[0]) : null;
  const names = programsOf(takes, address);
  const chrome = address && !(flags.brand && flags.words) && !names.includes("chrome");
  const relative = require("../src/programs").relativeSetting(chrome ? [...names, "chrome"] : names);
  if (relative) throw new Error(relative);
  if (OPTIONS[takes].includes("easybrandkit")) {
    const named = require("../src/brand").namedEasybrandkit(flags.easybrandkit, { look: false });
    if (named && named.refused) throw new Error(named.refused);
  }
  if (address && !flags.brand) {
    const none = require("../src/brand").unfetchable(flags.easybrandkit);
    if (none) throw new Error(none);
  }
  return options;
}

// The paths a run is given, and the folders it writes to with the room it
// takes there, as build judged them, asked of the system and of the disk each
// is on or would be made on, once the parameters are taken and before any
// work (src/out.js, pastDisk): ext4 takes 255 bytes in one name and NTFS 255
// characters, on Linux too, so NTFS takes a name of 200 letters of two bytes
// each and ext4 does not. A render to an --output of such a name on ext4 ran
// to its end, and then failed in Node's words. A whole path within the bound
// build holds it to can still be too long for macOS, which counts it with the
// links on it followed, as /tmp is a link to /private/tmp there.
//
// Each folder a run writes to is looked at here too, by the rule all kits
// share (src/links.js), and the way to it kept for the run (src/out.js, claim):
// one that is a link is refused, given with --out or made by default, and so is
// one whose way goes over a link that leads out of the folder the run was
// started in or of the folder of a file it was given, as a project that comes
// from someone else can bring such a link, and the run would put its files
// wherever it leads, over any of the same names. The frames/ of a film in one
// go and the stills/ of a site's are looked at for a link alone, as they are in
// a folder of the run's that has been.
function asked({ takes, rest, flags, writes }) {
  const bytes = (text) => Buffer.byteLength(text);
  const refuse = (past, what, long) => {
    if (past && past.size) throw new Error(`${what} is ${past.size} bytes as a whole path, ${long} whose whole path is shorter`);
    if (past) throw new Error(`${what} holds a name of ${bytes(past.name)} bytes, longer than the disk it is for takes in one name: give a shorter one`);
  };
  const reads = { render: "film.json", "stills <film.json>": "film.json", frames: "film", check: "film" }[takes];
  const files = reads ? [[rest[0], `The ${reads} ${cut(rest[0])}`]] : [];
  for (const key of ["brand", "words", "cues", "easybrandkit"]) {
    if (flags[key] !== undefined && !(key === "easybrandkit" && isBare(flags[key]))) files.push([flags[key], `--${key} ${cut(flags[key])}`]);
  }
  for (const [file, what] of files) refuse(pastDisk(file), what, "longer than the system takes: give one");
  // The files of the user's the run reads, whose folders the way to its own is
  // held against. The cuts of a check can be a file or a list.
  const given = [...(reads ? [rest[0]] : []), ...["brand", "words", "cues", "cuts"].map((key) => flags[key])];
  for (const { dir, folder, room, what, who, give, way } of writes) {
    if (room !== undefined) refuse(pastDisk(folder, room), what, `and ${who} makes paths up to ${room} bytes longer in it, longer than the system takes: ${give}`);
    if (room !== undefined || isLink(folder)) claim(dir, { ...way, files: given });
  }
  if (flags.output === undefined) return;
  // The film's own name and its timeline's, in the folder asked for above.
  const film = path.resolve(flags.output);
  const beside = timelineOf(film);
  refuse(pastDisk(film, 0, true), `--output ${cut(flags.output)}`, "longer than the system takes: give one");
  if (pastDisk(path.join(path.dirname(film), beside), 0, true)) {
    throw new Error(`--output's name takes ${bytes(path.basename(film))} bytes, and the film's timeline beside it, ${cut(beside)}, would take ${bytes(beside)}, more than the disk there takes in one name: give the film a shorter name`);
  }
}

// The folder the run started in, which a relative path is read from, asked
// where there is one to read (build). One the system cannot name, as a
// folder removed under the run, refuses the run there, before any work.
function startedIn() {
  try {
    return process.cwd();
  } catch (err) {
    const why = err.code === "ENOENT" ? "The folder launch-film was started in is not there any more: run it from one that is there"
      : ["ENOBUFS", "ERANGE", "ENAMETOOLONG"].includes(err.code) ? "The folder launch-film was started in has a path longer than the system takes: run it from a folder nearer the root"
        : `The system does not give the path of the folder launch-film was started in (${err.code || err.message}): run it from another folder`;
    throw new Error(`${why}, or give whole paths`);
  }
}

// A run made with the parameters, as main read them: the spelling, and
// whether a --params-once file was removed, so its last line says what
// became of that file.
const ran = { form: null, taken: false };
// A message once the parameters were taken, with what it says of a
// --params-once file, which is gone then: "..., and <file> was removed"
// (params.js removedWords). Any other run's message is as it was.
const fated = (text) => (ran.taken ? removedWords(String(text), ran.form) : String(text));

// easybrandkit's own words, which --verbose passes on as they come: each
// line on its own, every other character that acts on a terminal written as
// its escape (confine.js, oneLine), as a page's words and names reach them;
// easybrandkit 0.5.0's line naming its folder carried a U+202E as it was.
const passedOn = (text) => shown(text).replace(/\r\n/g, "\n").split("\n").map(oneLine).join("\n");
// A line of launch-film's own that names what came from outside, as a store
// listing's site, easybrandkit's last words (store.js) or why Chrome could
// not read a page, which the page has a say in (words.js): on one line, its
// controls written as their escapes. Every part of a run logs through it.
const sayLine = (text) => say(`${oneLine(shown(String(text).replace(/\n$/, "")))}\n`);
// A message as the line that says it: after "launch-film: ", unless it names
// launch-film itself first, as "launch-film needs ffmpeg, and ..." does.
const lineOf = (text) => `${/^launch-film /.test(text) ? "" : "launch-film: "}${text}\n`;
// A command given wrong, or the world not as a command needs it before any
// work: said on one line, with what became of a --params-once file once the
// parameters were taken, and main ends with exit code 1, where an exit cut
// what a pipe had not taken yet (params.js, the header's item h).
function fail(message) {
  // A stop ends the process by its own signal once it has cleaned up.
  if (stopping()) return;
  say(lineOf(oneLine(fated(said(message)))));
  process.exitCode = 1;
}
// A run that failed: said with what became of its folder. A Ctrl-C reaches
// ffmpeg or ffprobe as well, and one that ends them while launch-film waits
// on them fails the run before launch-film's own handler for the signal has
// run: that comes once the event loop polls again, so the failure waits that
// long and, when it was a stop, the stop is told of instead.
function failed(err) {
  const message = err && err.message ? err.message : String(err);
  setImmediate(() => setImmediate(() => {
    if (stopping()) return;
    // A failure that says itself what became of its folder is not told of
    // twice.
    const folders = aftermath().filter((f) => !message.includes(f));
    // Each line on one line, as a name in it can hold a line break or
    // another control character: the lines of a list of film.json's
    // problems as its lines (lines), what became of a --params-once file
    // said in its first, before its colon, and any other message as one.
    const own = (text) => (err && err.ownWords ? shown(text) : said(text));
    const lines = err && Array.isArray(err.lines) ? err.lines.map(own) : null;
    const text = lines ? [lines[0].endsWith(":") ? `${fated(lines[0].slice(0, -1))}:` : fated(lines[0]), ...lines.slice(1)].map((line) => oneLine(line)).join("\n") : oneLine(fated(own(message)));
    say(`${lineOf(text)}${folders.length ? `launch-film: ${oneLine(folders.join(" and "))}.\n` : ""}`);
    // At once, or once the Chrome and ffmpeg still running have stopped,
    // its words written whole first (params.js writeAll).
    exit(1);
  }));
}
// A path as it is once the run that makes it has ended, from here, on one
// line (confine.js).
const where = (file) => oneLine(fromStart(shown(file)) || shown(file));
const isDir = (file) => {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return false;
  }
};
const isLink = (file) => {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
};

const WEB = /^https?:\/\//i;
// A text given for an address as a refusal says it back: up to its last @ it can
// hold a user name and a password, which a log of the run would keep, so of that
// part its scheme alone is said. It is not read as an address for that, as it
// can be one of megabytes (ADDRESS_MOST).
function unsigned(text) {
  const at = String(text).lastIndexOf("@");
  if (at < 0) return text;
  const [scheme] = /^\s*[a-z][a-z0-9+.-]*:\/\//i.exec(text) || [""];
  return `${scheme}...${text.slice(at)}`;
}

// The web address a text gives, or null. One whose host has a label of broken
// punycode is none, on every Node.js alike (src/address.js readUrl), and so is
// a text with no scheme and a user's name in it: mailto:a@acme.com and
// a@acme.com were read as a user at acme.com. One with a scheme may hold a user
// name and a password, for a site behind a password prompt: the page is read
// with them by Chrome alone (src/web.js, get), and what launch-film says and
// writes leaves them out (src/address.js withoutUser).
function normaliseUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  const whole = WEB.test(s);
  const u = readUrl(whole ? s : `https://${s}`);
  if (!u || (!whole && (u.username || u.password))) return null;
  return /^[a-z0-9.-]+$/i.test(u.hostname) && u.hostname.includes(".") ? u.href : null;
}

// What to give for an address at localhost or [::1], which a run refuses
// before any work, as it does every host without a dot: 127.0.0.1, or for a
// server that listens on ::1 alone, as one started on localhost can, a name
// under localhost. "" for any other address.
function loopbackHint(raw) {
  const s = String(raw || "").trim();
  let u;
  try {
    u = new URL(WEB.test(s) ? s : `http://${s}`);
  } catch {
    return "";
  }
  if (u.hostname !== "localhost" && u.hostname !== "[::1]") return "";
  const at = (host) => `${u.protocol}//${host}${u.port ? `:${u.port}` : ""}/`;
  return `: localhost and [::1] are refused before any work, so give ${at("127.0.0.1")}, or for a server that listens on ::1 alone a name under localhost, such as ${at("dev.localhost")}`;
}

// The film's folder: --out, else launch-film-<site> here, or in `start`
// where build names it for the run or for a process that judges the call.
function folderFor(url, flags) {
  const host = new URL(url).hostname.replace(/^www\./, "");
  return path.resolve(flags.start || "", flags.out || `launch-film-${host.replace(/[^a-z0-9.-]/gi, "-")}`);
}

// The brand/ of the folder a plan writes to, `dir`, which a plan without
// --brand copies for easybrandkit to make its kit again in. Where it is a
// link, the folder it leads to is copied whole, a kit or not, so it may lead
// to one in `dir` alone, whoever runs the plan: a project can come from
// someone else, and a plan would make any folder of the machine a part of it.
// Returns its real place as it was judged, which the copy is held to
// (src/out.js, copyPlain), or null where no folder is there.
function ownBrand(dir) {
  const own = path.join(dir, "brand");
  if (!isDir(own)) return null;
  const place = placeIn(realOf(dir), own);
  if (!place) throw new Error(`${saidPath(own)} leads out of the film's folder through a link: put the kit's folder itself there, or give the kit with --brand`);
  return place;
}

// What a plan is given, read before anything else, the programs it runs
// too: the words.json of --words, and the brand.json of the kit --brand
// names. A wrong one refuses the plan before anything is fetched or started.
// So does a plan without --brand into a folder whose brand/ is a link that
// leads out of it (ownBrand), or holds files and no brand.json at all:
// easybrandkit, which makes its kit again in the run's copy of brand/
// (makePlan), makes none in a folder of files that are not a kit's, and
// every release of it refuses one. What another brand/ that is a link holds
// is left to makePlan, and so is a plan of an App Store page, which is read
// from the store when easybrandkit cannot read it. An earlier file of the
// folder's that the run would not replace, among `outputs`, refuses it too,
// before the site is read (out.js heldBack), and so does a folder among them
// this user may not write in. A words.json or a kit's brand.json that is no
// file, as a pipe or a device, or that is larger than launch-film reads
// one, refuses it too, before it is read (src/doc.js), the kit's before it
// is copied.
function planArgs(flags, url, outputs) {
  const own = path.join(folderFor(url, flags), "brand");
  if (!flags.brand && ownBrand(folderFor(url, flags)) && !require("../src/store").appStoreId(url)) {
    let names = [];
    try {
      if (!fs.lstatSync(own).isSymbolicLink()) names = fs.readdirSync(own);
    } catch {
      // No brand/ there, or one that makePlan tells of.
    }
    if (names.some((name) => !name.startsWith(".")) && !names.includes("brand.json")) {
      throw new Error(`${saidPath(own)} is not empty and holds no earlier brand kit, which a plan has easybrandkit make there: give a kit with --brand, move the files in it elsewhere, or pick another folder with --out`);
    }
  }
  const held = heldBackIn(folderFor(url, flags), outputs);
  if (held) throw new Error(held);
  let words = null;
  if (flags.words) {
    const { readGiven } = require("../src/doc");
    const { WORDS_MOST } = require("../src/words");
    let read = null;
    try {
      read = readGiven(path.resolve(flags.words), WORDS_MOST, `--words ${saidPath(flags.words)}`);
      words = JSON.parse(read);
    } catch (err) {
      if (read !== null) throw new Error(`--words ${saidPath(flags.words)} is not JSON: ${whereItBreaks(read)}`);
      throw new Error(err.refused ? err.message : `--words ${saidPath(flags.words)}: ${err.code === "ENOENT" ? "no such file" : reason(err)}`);
    }
  }
  let brandFile = null;
  if (flags.brand) {
    brandFile = path.resolve(flags.brand);
    if (isDir(brandFile)) brandFile = path.join(brandFile, "brand.json");
    // Whether it is a folder is the disk's to say, so what its brand.json's
    // path takes is judged here, not by build.
    const long = Buffer.byteLength(brandFile);
    if (long > PATH_MOST) throw new Error(`--brand ${cut(flags.brand)} is a folder whose brand.json takes ${long} bytes as a whole path, longer than the ${PATH_MOST} a path may have: give a kit's folder whose whole path takes at most ${PATH_MOST - "/brand.json".length} bytes`);
    if (!fs.existsSync(brandFile)) throw new Error(`no brand.json at ${saidPath(brandFile)}`);
    require("../src/brand").lookAtBrand(brandFile);
  }
  return { words, brandFile };
}

// Reads the brand and the page and plans the film, in the run's part
// folder: brand/, words.json and film.json take the place of the folder's
// own when the run ends well. `inputs` is what planArgs read. Returns the
// film.json and the film it holds.
async function makePlan(url, flags, run, inputs) {
  const { runEasybrandkit, readBrand, brandText } = require("../src/brand");
  const { readWords, webPage, wordsText } = require("../src/words");
  const { planFilm, otherSites, ADDRESS_MOST } = require("../src/plan");
  const { filmText } = require("../src/film");
  const { isStoreUrl, appStoreId, storeBrand } = require("../src/store");
  // The film refers to the brand by a path from its own folder. A kit is
  // copied as plain files, every link in it followed, so nothing this run
  // does to the copy reaches where a link leads (a brand/ that links to
  // another folder of the film's, or a kit with a link in it). A link in the
  // kit may lead only to what is in the kit too, whoever runs the plan: a
  // kit can come from someone else, and so can a project with its brand/,
  // and the copy would make any file or folder of the machine that a link
  // leads to a part of the project's brand/.
  const confine = require("../src/confine");
  const local = run.folder("brand");
  const copy = (from, whose, place) => {
    try {
      copyPlain(from, local, place);
    } catch (err) {
      if (err.held) throw new Error(`${saidPath(path.join(from, err.held))} leads out of ${whose} through a link: put the ${err.folder ? "folder" : "file"} itself there`);
      throw new Error(`copying the brand kit ${saidPath(from)} to ${newPath(local)}: ${reason(err)}`);
    }
  };
  let brandFile;
  let storeWords = null;
  if (inputs.brandFile) {
    copy(path.dirname(inputs.brandFile), "the kit's folder");
    brandFile = path.join(local, path.basename(inputs.brandFile));
  } else {
    // The address given is judged by the run's rule before easybrandkit
    // opens it, as the maker's site a listing names is (store.js), so an
    // address MAKERSMCP_REFUSE_ADDRESSES names or a name whose answers mix
    // is refused in launch-film's words before easybrandkit starts. A name
    // that could not be looked up is left to easybrandkit, which says so in
    // its own words.
    const barred = await require("../src/web").run().judge(url);
    if (barred && barred !== require("../src/address").UNRESOLVED) throw new Error(`the page ${withoutUser(url)} could not be read (it ${barred}): check the address and the network, or give a kit you already have with --brand and the page's words with --words`);
    // easybrandkit makes its kit again where an earlier one is, keeping the
    // files that are not a kit's: it works on a copy of the folder's own,
    // looked at again as it is copied, in case it changed since (planArgs).
    const place = ownBrand(run.dir);
    if (place) copy(path.join(run.dir, "brand"), "the folder's own brand/", place);
    if (isStoreUrl(url)) {
      // easybrandkit reads a store listing and the maker's site it names.
      // When it cannot, an App Store listing is read here from Apple's
      // lookup API.
      say(`Reading the store listing with easybrandkit...\n`);
      try {
        brandFile = await runEasybrandkit(url, local, { command: flags.easybrandkit, log: (t) => flags.verbose && say(passedOn(t)) });
        const kit = JSON.parse(brandText(brandFile));
        const listing = (kit.stores || []).find((s) => s && /appstore|googleplay/i.test(String(s.type)) && s.ok !== false);
        if (!listing) throw new Error("easybrandkit read no store listing from it");
        kit.app = { name: listing.name || kit.name || "", by: listing.by || "", site: listing.site || "" };
        save(brandFile, toJson(kit, 2) + "\n");
      } catch (err) {
        if (!appStoreId(url)) throw err;
        say(`easybrandkit could not read the listing (${oneLine(shown(err.message.split(". ")[0]))}); reading it from the App Store instead.\n`);
        // What easybrandkit left of its kit goes, as another is made there.
        let why = null;
        if (!remove(local, (e) => (why = e))) throw new Error(`what easybrandkit left in ${newPath(local)} could not be removed (${reason(why)}), so no kit is made there from the App Store: run again`);
        const made = await storeBrand(url, local, { runEasybrandkit: (u, d, o) => runEasybrandkit(u, d, { ...o, command: flags.easybrandkit }), log: sayLine, guard: require("../src/web").run() });
        brandFile = made.brandFile;
      }
    } else {
      say(`Reading the brand of ${withoutUser(url)} with easybrandkit...\n`);
      brandFile = await runEasybrandkit(url, local, { command: flags.easybrandkit, log: (t) => flags.verbose && say(passedOn(t)) });
    }
  }
  const brand = readBrand(brandFile);
  // The page's own words in the kit, as an easybrandkit older than 0.6.0 read
  // them, without the user name and the password of the address given, as
  // the words read here are below: the site's page can hold them.
  Object.assign(brand, withoutGiven({ name: brand.name, text: brand.text, description: brand.description, profiles: brand.profiles }, url));
  // A kit made from an App Store page carries the listing's description.
  if (!storeWords && brand.app && brand.stores[0]) storeWords = require("../src/store").wordsFromListing({ name: brand.name, description: brand.stores[0].description });
  let words;
  // What the Chrome that reads the page's words was refused, and what it
  // read the page without (words.js).
  const unreached = [];
  if (flags.words) words = inputs.words;
  else if (storeWords) words = storeWords;
  else {
    // The page is the kit's own address, with the user name and the password
    // of the one given where both are on one site (withUser), else the one
    // given. A kit whose address is not a web page's (a file: one, which Chrome
    // would open with this machine's files in reach) is refused as the kit's.
    if (brand.url && !webPage(brand.url)) {
      throw new Error(`${path.basename(brandFile)} gives the site's address as "${confine.said(withoutUser(brand.url), 120)}", which is not an http or https address: give a kit made from the site, or the page's words with --words`);
    }
    say(`Reading the words on the page...\n`);
    words = await readWords(withUser(brand.url || url, url), { log: (line) => sayLine(withoutGiven(line, url)), guard: require("../src/web").run(), notes: unreached });
  }
  words = withoutGiven(words, url);
  // words.json holds no more than a plan given it with --words reads, and
  // the film is planned from what it holds (words.js, wordsText).
  const written = wordsText(words);
  words = written.words;
  const left = written.kept < written.of ? [`words.json keeps the first ${written.kept} of the ${written.of} paragraphs, as launch-film reads a words.json only up to 16 MB: the rest are left out.`] : [];
  save(run.out("words.json"), written.text);
  const seconds = Math.min(40, Math.max(15, Number(flags.seconds) || 30));
  const film = planFilm(brand, words, { look: flags.look, seconds, aspect: flags.aspect === "9:16" ? "9:16" : "16:9", filmDir: run.part });
  const others = film.clips.some((c) => c.kind === "screen") ? otherSites(brand, words) : [];
  if (others.length) left.push(`The page's words name ${others.slice(0, 3).join(", ")}${others.length > 3 ? ` and ${others.length - 3} more` : ""}, not its own site, near its top: look at the pictures of the film's screens before the render, as they are shown with all that is on them.`);
  if (flags.music === false) film.music = false;
  if (flags.sfx === false) film.sfx = false;
  if (brand.url.length > ADDRESS_MOST) left.push(`film.json leaves out the page's address, which is ${brand.url.length} characters long, more than the ${ADDRESS_MOST} it keeps; render and stills do not read it.`);
  // film.json is never written larger than a render reads (film.js,
  // filmText): such a plan is refused before it is written.
  const filmFile = run.out("film.json");
  save(filmFile, filmText(film));
  // An address no page shows that a page of the site asked for, which
  // Chrome would hand to a program of the machine: on Linux the stand-ins
  // kept it from that (chrome.js), here and in easybrandkit's Chrome.
  // The first few, and how many more times one was asked for.
  const { opened } = require("../src/chrome");
  const { list, more } = opened();
  const linux = process.platform === "linux";
  const tried = list.map((a) => `The page tried to open ${a.length > 120 ? `${a.slice(0, 120)}...` : a}, which is not a web address: ` +
    `${linux ? "it was not opened." : "Chrome hands such an address to the system, which may have opened a program for it."}`);
  if (more) tried.push(`The page tried to open such an address ${more} more time${more > 1 ? "s" : ""}: ${linux ? "none was opened." : "Chrome hands each to the system, which may have opened a program for it."}`);
  for (const note of [...brand.notes, ...brand.unreached, ...unreached, ...tried, ...left]) say(`note: ${oneLine(withoutGiven(note, url))}\n`);
  say(`Planned ${film.clips.length} clips in the ${film.look} look: ${where(filmFile)}\n`);
  return { filmFile, film };
}

// The folder of the kit --brand named, whose files a run that planned the film
// reads without a word on where they are (src/film.js, homesOf), or null.
const kitOf = ({ brandFile }) => (brandFile ? path.dirname(brandFile) : null);

async function render(filmFile, flags, kit = null) {
  const { renderFilm } = require("../src/film");
  const started = Date.now();
  const result = await renderFilm(filmFile, {
    output: flags.output || null,
    jobs: Math.max(1, Math.min(4, Number(flags.jobs) || 2)),
    keep: Boolean(flags.keep),
    log: sayLine,
    kit,
  });
  for (const note of result.notes) say(`note: ${oneLine(shown(note))}\n`);
  say(`Rendered ${result.seconds.toFixed(1)} s in ${((Date.now() - started) / 1000).toFixed(0)} s: ${oneLine(shown(result.output))}\n`);
  return result;
}

async function frames(file, flags) {
  const { saveFrames } = require("../src/frames");
  const r = await saveFrames(file, { out: flags.out });
  say(`Saved ${r.stills.length} stills and a contact sheet: ${oneLine(shown(r.sheet))}\n`);
  return r;
}

// No word a command line holds after an option is that option's value if
// it starts with --: so any --params or --params-once before -- is the
// spelling, as readArgv would read it as an option of its own.
const NO_VALUES = new Set();

async function main() {
  // First, before any write: when a write to stdout or stderr fails, as
  // when whatever reads it went away (EPIPE: a pipe into head or true), a
  // terminal was closed (EIO) or the disk is full (ENOSPC, /dev/full), the
  // run goes on quietly to its end, and ends with its own exit code,
  // instead of failing half way in Node's trace of an unhandled error.
  // Touching both streams also makes a pipe's descriptor not wait, as
  // writeAll() needs to give up on a reader that never reads (params.js,
  // the header's item f).
  for (const stream of [process.stdout, process.stderr]) stream.on("error", () => {});
  // A temp folder named from the folder the run starts in, as TMPDIR=./tmp,
  // is named whole for the run and every program it starts: Chrome and
  // easybrandkit start in folders of the run's own, and a stand-in is a
  // link to its own whole path (src/chrome.js), which a relative one led
  // from the folder the link is in. Where the folder the run starts in is
  // gone, what it is given names is told of as it is read (startedIn).
  for (const name of ["TMPDIR", "TMP", "TEMP"]) {
    const folder = process.env[name];
    try {
      if (folder && !isWhole(folder)) process.env[name] = path.resolve(folder);
    } catch {
      break;
    }
  }
  const argv = process.argv.slice(2);
  let options;
  try {
    // The parameters as one JSON object, read and taken before any other
    // work: a --params-once file goes once they are taken, by build's
    // checks of every value's form, an address's among them, and the
    // settings' (settled), before a folder is looked at or a program
    // starts, and is left as it was where they are refused (params.js
    // takeParams).
    ran.form = paramsForm(argv, NO_VALUES);
    if (ran.form) {
      options = await takeParams(ran.form, (object) => settled(build(readObject(object), startedIn)));
      ran.taken = true;
    } else options = settled(build(readArgv(argv), startedIn));
  } catch (err) {
    // Its words say what became of a --params-once file where one was
    // there (params.js): nothing is added to them.
    if (!stopping()) say(lineOf(oneLine(said(err.message))));
    process.exitCode = 1;
    return;
  }
  // Ctrl-C or a signal stops the run and leaves its folder as it was. Its
  // listeners come once the parameters are taken, as takeParams holds those
  // signals across the removal and sends the first that came again once it
  // is over, which a listener there before would hear twice (params.js, the
  // header's item d).
  listen();
  // From here on each file the run is given is known again (src/doc.js).
  require("../src/doc").keepsGiven();
  if (options.version) {
    process.stdout.write(`${require("../package.json").version}\n`);
    return;
  }
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  const { command, takes, rest, flags } = options;
  asked(options);
  // The easybrandkit given, or else the one LAUNCH_FILM_EASYBRANDKIT names,
  // is a path alone, of easybrandkit's script or program, and is looked at
  // by every command that takes --easybrandkit, whether or not it comes to
  // run it (brand.js namedEasybrandkit).
  if (OPTIONS[takes].includes("easybrandkit")) {
    const named = require("../src/brand").namedEasybrandkit(flags.easybrandkit);
    if (named && named.refused) return fail(named.refused);
  }
  if (command === "looks") {
    const { LOOKS } = require("../src/motion");
    for (const [name, look] of Object.entries(LOOKS)) process.stdout.write(`${name.padEnd(9)} ${look.about}. Suits ${look.suits}.\n`);
    return;
  }
  if (command === "types") {
    const { catalog } = require("../src/scene");
    for (const t of catalog()) {
      const fields = [...t.fields, ...(t.items ? [`items (${t.items.count.join("-")}): ${Array.isArray(t.items.fields) ? t.items.fields.join(", ") : t.items.fields}`] : [])];
      process.stdout.write(`${t.type.padEnd(11)} ${t.about}${fields.length ? `\n${" ".repeat(12)}fields: ${fields.join("; ")}` : ""}\n`);
    }
    return;
  }
  if (command === "icons") {
    const { iconSearch } = require("../src/scene");
    process.stdout.write(`${iconSearch(rest[0] || "").join("\n")}\n`);
    return;
  }
  if (command === "doctor") {
    const { launch, evaluate } = require("../src/chrome");
    const { check } = require("../src/programs");
    const [chrome, ffmpeg, ffprobe] = ["chrome", "ffmpeg", "ffprobe"].map(check);
    const node = Number(process.versions.node.split(".")[0]);
    // ffmpeg 4.3 has no scdet for check and frames, 4.2 no xfade for the
    // render. A version it does not say plainly (a build from git) passes.
    const version = (c) => (/^\S+ version (\S+)/.exec(c.version || "") || [])[1] || "unknown";
    const old = (c) => {
      const v = /^n?(\d+)\.(\d+)/.exec(version(c));
      return Boolean(v) && Number(v[1]) * 100 + Number(v[2]) < 404;
    };
    // Chrome is started as a render starts it, and a page in it runs a
    // script: one that is there but cannot start its sandbox, as in a
    // container whose seccomp keeps it from making namespaces, passed here
    // and failed every render.
    let unstarted = null;
    if (!chrome.problem) {
      try {
        const browser = await launch({ W: 320, H: 240 });
        try {
          await evaluate(await browser.page(), "1 + 1");
        } finally {
          browser.close();
        }
      } catch (err) {
        unstarted = err.message;
      }
    }
    // Each program on its line: its version, or what is wrong with it, on
    // one line with its controls escaped, as a program's words and the path
    // a setting names are the program's and the user's (confine.js).
    const line = (c) => oneLine(c.problem ? c.detail : `${version(c)}${old(c) ? " (4.4 or newer is needed)" : ""}`);
    process.stdout.write(`node    ${process.versions.node}${node >= 22 ? "" : " (22 or newer is needed)"}\n` +
      `chrome  ${oneLine(chrome.problem ? chrome.detail : `${chrome.file}${unstarted ? `: ${unstarted}` : ""}`)}\n` +
      `ffmpeg  ${line(ffmpeg)}\n` +
      `ffprobe ${line(ffprobe)}\n`);
    if (chrome.problem || unstarted || ffmpeg.problem || old(ffmpeg) || ffprobe.problem || old(ffprobe) || node < 22) process.exitCode = 1;
    return;
  }
  // The programs the command runs can be started (programs.js), looked at
  // once what the command was given has been: a command given wrong is told
  // so first. A Ctrl-C that ended one as it was asked its version is told of
  // as the stop (failed). A plan that may start a Chrome, easybrandkit's or
  // its own for the page's words, as it may unless it is given both --brand
  // and --words, tries the stand-ins that Chrome gets first (chrome.js): on
  // a temp folder where they cannot be, it stops here, not as it starts one.
  //
  // A command that opens addresses, those that read a site and those that
  // fetch the film's typefaces, reads MAKERSMCP_REFUSE_ADDRESSES and this
  // machine's network interfaces first (web.js): a value that does not
  // parse, or interfaces the system does not let it read, stop it here, as
  // no address could be judged.
  const ready = (address = null) => {
    if (["<url>", "plan", "render", "stills", "stills <film.json>"].includes(takes)) {
      const unfit = require("../src/web").unready();
      if (unfit) throw new Error(unfit);
    }
    const program = require("../src/programs").unstartable(programsOf(takes, address));
    if (program) throw new Error(program);
    if (address && !(flags.brand && flags.words)) require("../src/chrome").standIns();
    // A plan given no kit runs easybrandkit: one named that is too old to
    // take its options as one JSON object is refused here, before any work
    // (brand.js easybrandkitCommands), each asked its version once in the
    // run, its answer kept for when it starts.
    if (address && !flags.brand) require("../src/brand").easybrandkitCommands(flags.easybrandkit);
  };
  if (command === "render") {
    ready();
    await render(path.resolve(rest[0]), flags);
    return;
  }
  if (command === "frames") {
    ready();
    await frames(path.resolve(rest[0]), flags);
    return;
  }
  if (command === "check") {
    ready();
    const { checkFilm } = require("../src/check");
    const r = await checkFilm(path.resolve(rest[0]), { out: flags.out, expect: flags.expect, seconds: flags.seconds, lufs: flags.lufs, cues: flags.cues, cuts: flags.cuts, allow: flags.allow });
    for (const c of r.checks.filter((x) => x.status === "fail" || x.status === "warn")) say(`  ${c.status.padEnd(5)} ${c.name}: ${c.found}${c.expected ? ` (asked for ${c.expected})` : ""}\n`);
    say(`${r.pass ? "PASS" : "FAIL"}${r.warnings.length ? `, ${r.warnings.length} warning${r.warnings.length > 1 ? "s" : ""}` : ""}: ${where(path.join(r.dir, "CHECK.md"))}\n`);
    if (!r.pass) process.exitCode = 1;
    return;
  }
  if (command === "stills") {
    const { makeStills, stillsMade } = require("../src/stills");
    let r;
    if (/\.json$/i.test(rest[0])) {
      const filmFile = path.resolve(rest[0]);
      if (!fs.existsSync(filmFile)) return fail(`${cut(saidPath(rest[0]))} is not a file`);
      ready();
      r = await makeStills(filmFile, { targets: flags.for, log: sayLine });
    } else {
      // An address, as build found it: one that is none was refused there.
      const url = normaliseUrl(rest[0]);
      const inputs = planArgs(flags, url, [...PLANNED, "stills/", ...stillsMade(flags.for).map((name) => path.join("stills", name))]);
      ready(url);
      // The address given is the run's own: its scheme, host and port are
      // opened as given, and every other address held to the rule (web.js).
      require("../src/web").setRun(url);
      // The plan and the stills are one run: both go in, or neither.
      r = await within(folderFor(url, flags), async (run) => {
        const { filmFile, film } = await makePlan(url, flags, run, inputs);
        // How many pictures Product Hunt's gallery has is the plan's, so
        // its earlier ones are looked at once the plan is made.
        const held = heldBackIn(path.join(run.dir, "stills"), stillsMade(flags.for, film.clips));
        if (held) throw new Error(held);
        return makeStills(filmFile, { targets: flags.for, log: sayLine, kit: kitOf(inputs) });
      });
    }
    for (const note of r.notes) say(`note: ${oneLine(shown(note))}\n`);
    say(`Made ${r.files.length} ${r.files.length === 1 ? "still" : "stills"}: ${where(path.join(r.dir, "STILLS.md"))}\n`);
    return;
  }
  const isPlan = command === "plan";
  // An address, as build found it: one that is none was refused there.
  const url = normaliseUrl(rest[0]);
  const { framesMade } = require("../src/frames");
  const made = isPlan ? [] : ["film.mp4", "film.timeline.json", "frames/", ...framesMade().map((name) => path.join("frames", name))];
  const inputs = planArgs(flags, url, [...PLANNED, ...made]);
  ready(url);
  require("../src/web").setRun(url);
  // The plan, the film and its frames are one run: all go in, or none.
  await within(folderFor(url, flags), async (run) => {
    const { filmFile, film } = await makePlan(url, flags, run, inputs);
    if (isPlan) return;
    // Two frames for each of the plan's clips, looked at once the plan is
    // made, before the render.
    const held = heldBackIn(path.join(run.dir, "frames"), framesMade(film.clips.length));
    if (held) throw new Error(held);
    const result = await render(filmFile, flags, kitOf(inputs));
    await frames(result.output, { out: path.join(run.part, "frames") });
  });
}

// Run as a program; required, it gives its readers of options, the check
// that builds them and the bounds it holds their paths to, as makersmcp's
// and MakersMCP-Api's tests read them. A run that ended well says last what
// it found left by runs killed outright. The process ends once main's last
// words are written, or 10 s after a reader that takes none of them last
// took any (params.js endInTime).
if (require.main === module) {
  main().then(() => {
    for (const note of noticed()) say(`note: ${oneLine(note)}\n`);
  }, failed).finally(() => endInTime());
}

module.exports = { readArgv, readObject, build, normaliseUrl, HELP, PATH_MOST, NAME_MOST, FILM_ROOM, SCAN_ROOM, STILLS_ROOM };
