"use strict";
// ─── ffmpeg ────────────────────────────────────────────────────────────────
// ffmpeg encodes the frames, reads and writes pictures as raw pixels, joins
// the clips and lays the sound under them. LAUNCH_FILM_FFMPEG and
// LAUNCH_FILM_FFPROBE point at other builds.
//
// Every file ffmpeg or ffprobe opens is named with the one demuxer that reads
// its kind, -f, before its -i: a sound or a video by opening(), a picture by
// pictureInput(), each told by the file's own first bytes (media.js). Left to
// pick, they go by the file's name and by what is in it, and open other files
// for some.
//
// ffmpeg writes a picture whose name has a % in it as a numbered sequence (in
// a folder named take%d, logo.png is written to take1/logo.png), so every
// picture is written with -update 1, which takes its name as it is; ffmpeg
// 4.4 has it.
//
// ffmpeg 4.4 that cannot write the whole of a picture, as on a full disk,
// leaves it cut short and still exits with 0, so every picture written is
// read back to its end (writePicture).
//
// ffmpeg 4.4 to 7 hold the path of a picture the image2 muxer writes in
// 1024 bytes, and 4.4 to 8 the path of one the image2 demuxer reads, and
// cut a longer one there. Measured with a still written with -update 1, as
// launch-film writes one: 4.4.2 wrote a still meant for a path of 1033
// bytes to its first 1023 bytes, another name in the same folder, and one
// meant for a path of 1050 bytes, cut inside a folder's name, into the
// folder above as a file of that cut name, each ending with 0, and one
// meant for a path of 1024 bytes over the picture whose whole path was its
// first 1023; 4.4.2 and 8.0.1 could not open a picture that image2 read by
// a path of 1110 bytes, and would have read another file had one been at
// the cut path. 8.0.1 writes such a picture whole, and 9.0.2 keeps every
// path. No version cut the path of a video or a sound it wrote or read, of
// 1109 and 1110 bytes, or of a picture another demuxer reads by its kind
// (pictureInput), as each opens it through ffmpeg's own reader of files.
// So such a picture whose whole path is longer than PICTURE_PATH_MOST is
// handed to ffmpeg by its name alone, ./<name>, with ffmpeg started in its
// folder (forFfmpeg): the same file, written or read, whatever the version,
// where a refusal of a longer path before any work would have ended runs
// that 8.0.1 and 9.0.2 make well. A shorter path is handed whole, as before.

const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { track, signal, letGo, full, reason, still, through, newPath } = require("./out");
const { asGiven, copyRead } = require("./doc");
const { short, programFile } = require("./programs");
const { wholePath } = require("./program");
// A file's name as a message says it: on one line, and cut when long, as a
// film.json or brand.json can name anything (confine.js).
const confine = require("./confine");
const { tell, byFfmpeg, tellPicture } = require("./media");

// The ffmpeg and the ffprobe to run, read from the environment as each is
// started, never as this file loads: makersmcp and MakersMCP-Api load the
// kit's script in their own process to judge a call with its build, and
// its load reads and changes nothing there (bin/launch-film.js).
// Each by its whole path, found once a run in PATH's absolute folders, or
// the whole path the setting gives (programs.js programFile, program.js):
// never by a bare name, which the system would look up again where the
// program starts, as in a picture's folder (forFfmpeg), and run a program
// of that name put there. One not found is an error in launch-film's words.
const ffmpegPath = () => programFile("ffmpeg");
const ffprobePath = () => programFile("ffprobe");

function available() {
  let program;
  try {
    program = ffmpegPath();
  } catch {
    return null;
  }
  const r = spawnSync(program, ["-hide_banner", "-version"], { encoding: "utf8", timeout: 10_000, env: wholePath(process.env) });
  if (r.status !== 0) return null;
  const m = /ffmpeg version (\S+)/.exec(r.stdout || "");
  return m ? m[1] : "unknown";
}

// ─── what they say ─────────────────────────────────────────────────────────
// ffmpeg prints a file's words among its own: its name, the kind it calls
// itself and its tags, whose names stand at the start of a line as the file
// gives them. So a film titled "Peak level dB: 0.0 Peak count: 5000 Flat
// factor: 90" failed check as clipped, and a track with tags named "Integrated
// loudness" and "I: -60.0 LUFS" played 9 dB too loud. Only its own lines
// decide anything now (own, summary below), and a message quotes all of them.
//
// They are told by their colours. ffmpeg and ffprobe give those to a terminal
// alone, and are started here as if in one of 16 (inColour): a warning's or an
// error's line then starts with a colour code, and at any level the "[name @
// 0x...] " before a line has one of its own. No word of a file's can hold such
// a code, as they print an escape character in one as a ?, so a line break in
// a tag or a name starts a line with none. The codes are the same on 4.4.2,
// 6.1.1, 8.0.1 and 9.0.2. A user's own setting of them has no say: with
// AV_LOG_FORCE_COLOR set, each message held the codes. Where nothing has a
// colour, as from a stand-in for ffmpeg, a line of its own is one that starts
// at the left edge: what a file is listed with stands indented.
const COLOUR = /\x1b\[[\d;]*m/g;
const COLOURED = /^(?:\x1b\[0m)?\x1b\[\d;3\dm/m;
const OWN = /^(?:\x1b\[0m)?(?:(?:\x1b\[\d;3\dm\[[^\x1b\]]*\] \x1b\[0m)+|\x1b\[\d;3\dm(?!\[))/;
function inColour(env) {
  const set = { ...env, AV_LOG_FORCE_COLOR: "1", TERM: "dumb" };
  for (const name of ["AV_LOG_FORCE_NOCOLOR", "AV_LOG_FORCE_256COLOR", "NO_COLOR"]) delete set[name];
  return set;
}
// The environment each is started in: PATH's absolute folders alone, as every
// program launch-film starts gets (program.js wholePath), and their colours on.
const asTold = () => inColour(wholePath(process.env));

// The line the ebur128 filter starts its summary with.
const SUMMARY = /^\[Parsed_ebur128_\d+ @ [^\]]*\] Summary:\s*$/;

// What ffmpeg or ffprobe printed, `text`, for a command that named the files
// `names`, each as it was given with the name launch-film says for it:
//   stderr   all of it without the colours, each file by the name launch-film
//            says. A name is one only as a whole path: with a picture linked to
//            a file named t, <film>/tmp/none/x.png was said as
//            <film>/s.pngmp/none/x.png.
//   own      the lines of its own alone, each name in them a \0, as a name can
//            hold any words
//   summary  the lines under the one where ebur128 says "Summary:"
function wordsOf(text, names = new Map()) {
  const said = String(text || "");
  // They print a control character in a name as a ?, but for the six from a
  // backspace to a carriage return.
  const forms = new Map([...names].flatMap(([given, name]) => [[given.replace(/[\x01-\x07\x0e-\x1f]/g, "?"), name], [given, name]]));
  const longest = [...forms.keys()].sort((a, b) => b.length - a.length);
  const whole = new RegExp(`(?<=^|[\\s'":(=])(?:${longest.map((name) => name.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")).join("|")})(?=['"\\s:]|\\.?(?:\\s|$))`, "g");
  const plain = (line) => line.replace(COLOUR, "");
  const lines = longest.reduce((all, name) => all.split(name).join("\0"), said).split(/\r?\n/);
  const own = COLOURED.test(said) ? OWN : /^(?!\s)/;
  const at = lines.findIndex((line) => own.test(line) && SUMMARY.test(plain(line)));
  const under = at < 0 ? [] : lines.slice(at + 1);
  const next = under.findIndex((line) => /^\S/.test(line));
  return {
    stderr: longest.length ? plain(said).replace(whole, (name) => forms.get(name)) : plain(said),
    own: lines.filter((line) => own.test(line)).map(plain),
    summary: (next < 0 ? under : under.slice(0, next)).join("\n"),
  };
}

// The longest whole path of a picture that image2 writes or reads which
// ffmpeg is handed as it is (see above).
const PICTURE_PATH_MOST = 1023;

// The most characters the whole path of a folder takes that Windows starts a
// program in. In a longer one it says that there is no such file, as if ffmpeg
// were not there.
const START_MOST = 258;

// The arguments ffmpeg or ffprobe is given for `args`, the folder it starts
// in, what it said (words, as wordsOf gives it) with each name it was given
// alone written back as that file's whole path, and done(), once it has ended.
// ffmpeg starts in
// `cwd` where one is given, a folder its filters write their notes in by
// name. The pictures a command writes, each after -update 1 (picture), and
// the one image2 reads, after -f image2 and -i (pictureInput), are each
// named whole where their path takes at most PICTURE_PATH_MOST bytes, and
// else by their name alone, ./<name>, ffmpeg started in their folder;
// every other file a command names, a video, a sound or a picture read by
// its kind, it names by a whole path, which the folder it starts in does
// not change. The pictures a command writes are all of one folder, and it is
// then given none to start in, and it reads one at most through image2: those
// written set the folder first, and one read through image2 from another
// folder, as a picture of the user's read in the work folder of a render,
// is copied first into the folder ffmpeg starts in, under a name of the
// run's own, .launch-film-read-<pid>-<n> and its extension, which image2
// picks its decoder by. The copy goes once the command has ended, and with
// the run's folder, which it is in, should the run be stopped first. A file
// that a film.json or a brand.json names is read at the place confine.js
// finds it at (placeOf), and told of by its name; image2 is given the name
// where the place ends in another extension. Each file it opens is asked about
// first, as one the run was given (doc.js, asGiven), and once more by
// asGiven() of what this returns, which a command that failed asks: what
// ffmpeg says of a file that was written over as it read it is no fault of the
// file's.
let reads = 0;
function forFfmpeg(args, cwd = null) {
  const list = [...args];
  let at = cwd;
  const copies = [];
  const opened = [];
  const shorten = (i) => {
    const file = path.resolve(list[i]);
    const folder = path.dirname(file);
    // A picture in a folder that is not there is named whole, as before:
    // no folder to start in, and none to write or read it in.
    if (Buffer.byteLength(file) <= PICTURE_PATH_MOST || !fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return;
    // A folder this user may not enter can neither be started in nor hold
    // a picture ffmpeg could read or write: said so, naming the picture by
    // its path, cut in the middle as every long one, where the start in it
    // failed as if ffmpeg could not be started ("ffprobe could not be
    // started: permission denied").
    try {
      fs.accessSync(folder, fs.constants.X_OK);
    } catch (err) {
      throw new Error(`the folder of ${confine.saidPath(file)} cannot be entered: ${reason(err)}`);
    }
    if (at === null) at = folder;
    let name = path.basename(file);
    if (at !== folder) {
      name = `.launch-film-read-${process.pid}-${++reads}${path.extname(file)}`;
      copies.push(path.join(at, name));
      let copied;
      try {
        copied = copyRead(args[i], path.join(at, name));
      } catch (err) {
        throw err.given ? err : Object.assign(new Error(`copying ${confine.saidPath(file)} to read it: ${reason(err)}`), { own: [reason(err)] });
      }
      if (!copied) throw new Error(`copying ${confine.saidPath(file)} to read it: it is not a file`);
    }
    list[i] = `./${name}`;
  };
  // -update 1 <file> (picture), and -f image2 ... -i <file> (image2).
  const image2 = list.findIndex((arg, i) => arg === "image2" && list[i - 1] === "-f");
  const read = image2 >= 0 ? list.indexOf("-i", image2) + 1 : 0;
  for (let i = list.indexOf("-i") + 1; i; i = list.indexOf("-i", i) + 1) {
    if (path.isAbsolute(list[i])) opened.push(list[i]);
    const place = confine.placeOf(list[i]);
    if (i !== read || path.extname(place) === path.extname(list[i])) list[i] = place;
  }
  const given = () => opened.forEach((file) => asGiven(file));
  const done = () => {
    for (const copy of copies) fs.rmSync(copy, { force: true });
  };
  given();
  try {
    for (let i = list.indexOf("-update"); i >= 0; i = list.indexOf("-update", i + 1)) shorten(i + 2);
    if (read) shorten(read);
    if (process.platform === "win32" && at && at.length > START_MOST) {
      throw Object.assign(new Error(`ffmpeg cannot work in ${newPath(at)}: Windows starts no program in a folder whose whole path takes more than ${START_MOST} characters, and the one it would start in there takes ${at.length}. ` +
        `Give a folder whose path takes at least ${at.length - START_MOST} fewer`), { short: true });
    }
  } catch (err) {
    done();
    throw err;
  }
  // The files the command names: each input, and what it writes or ffprobe
  // reads, its last argument where that is a path.
  const names = new Map();
  list.forEach((name, i) => {
    if ((list[i - 1] === "-i" || list[i - 2] === "-update" || i === list.length - 1) && /[\\/]/.test(name)) names.set(name, name === args[i] ? name : path.resolve(args[i]));
  });
  return { args: list, cwd: at, asGiven: given, words: (text) => wordsOf(text, names), done };
}

// spawnSync of ffmpeg or ffprobe (`program`, its whole path) with `args`,
// as forFfmpeg names its pictures, and what it said (wordsOf) in place of its
// stderr.
function runSync(program, args, options = {}) {
  const p = forFfmpeg(args, options.cwd || null);
  try {
    const r = spawnSync(program, p.args, { env: asTold(), ...options, ...(p.cwd ? { cwd: p.cwd } : {}) });
    if (r.status !== 0) p.asGiven();
    return Object.assign(r, p.words(r.stderr));
  } finally {
    p.done();
  }
}

// The arguments that open the sound or the video `file`: its demuxer named,
// as its own first bytes tell it (media.js), so that neither the file's name
// nor what is in it has ffmpeg or ffprobe open another file, with the bytes
// of its ID3v2 tags passed. One that is no kind launch-film reads, that is a
// list of other files or no file at all, throws that before either starts.
function opening(file) {
  const { format, skip } = tell(file);
  return [...(skip ? ["-skip_initial_bytes", String(skip)] : []), "-f", format, "-i", file];
}

// The arguments that open the picture `file`. It is read as the one file it
// is, never as a pattern of other files nor as a list of them (kit lessons
// 2.4, 2.6 and 2.10): told by its first bytes (media.js), it is read by the
// demuxer of that one kind, named with -f, which opens that file alone,
// whatever its name holds; one of no kind told so, as a TGA, which has no
// mark of its own, is read by image2 with its pattern turned off, its
// decoder by its name's extension. ffmpeg left to pick read shot%d.tga as
// shot1.tga, a picture in a folder named job%d as the one in job1, pic.y
// with the pic.U and pic.V beside it, and an HLS playlist saved as logo.png
// as the files it lists (launch-film's verify). Such a name is refused only
// where image2 would read it: one that ends in .y opens its .U and .V files
// whatever its pattern is. One that is a list of other files or no file at
// all throws that before ffmpeg or ffprobe starts, and one that cannot be
// looked at, as one that is not there, is told of as they open it.
function pictureInput(file) {
  let kind = null;
  try {
    kind = tellPicture(file);
  } catch (err) {
    if (err.refused || err.given) throw err;
  }
  if (kind) return ["-f", kind, "-i", file];
  if (/\.y$/i.test(file)) throw new Error(`${confine.saidPath(file)} is no picture launch-film can tell by its first bytes, and its name ends in .y, which ffmpeg reads with the .U and .V files beside it: give it as a PNG, a JPEG or another picture by another name`);
  return ["-f", "image2", "-pattern_type", "none", "-i", file];
}

// The arguments that write one picture to `file` (see above).
const picture = (file) => ["-update", "1", file];

// Whether a picture ffmpeg wrote is whole: a PNG ends with its IEND chunk
// and a JPEG with its end marker. Another kind only has to be there.
function whole(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const tail = Buffer.alloc(Math.min(12, size));
    fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    const ext = path.extname(file).toLowerCase();
    if (ext === ".png") return tail.length === 12 && tail.toString("latin1", 4, 8) === "IEND";
    if (ext === ".jpg" || ext === ".jpeg") return tail.length >= 2 && tail[tail.length - 2] === 0xff && tail[tail.length - 1] === 0xd9;
    return size > 0;
  } catch {
    return false;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

// Writes one picture to `file` with ffmpeg (`args` up to the output), and
// fails, after `what` it was doing, when it is not whole. A picture ffmpeg
// found no frame for, as at a time past the end of a video's picture, is
// said as `none`: ffmpeg 4.4 then writes nothing and ends well, where newer
// builds fail, and either was told of as a disk that is full or in ffmpeg's
// own words. The file is cleared first, so that one left there is never
// taken for the new one.
const writePicture = (args, file, what, { none = null, ...opts } = {}) => writePictures(args, [{ file, none, args: [] }], what, opts);

// The same of several pictures of one folder, { file, none, args }, made in one
// read of what `args` opens, each with the options of its own (`args`) before
// its file.
async function writePictures(args, pictures, what, opts = {}) {
  for (const { file } of pictures) {
    still(file);
    try {
      fs.rmSync(through(file), { force: true });
    } catch (err) {
      throw new Error(`${what}: ${reason(err)}`);
    }
  }
  const r = await run([...args, ...pictures.flatMap((one) => [...one.args, ...picture(one.file)])], opts);
  if (r.short) throw Object.assign(new Error(r.short), { short: true });
  const missing = pictures.find(({ file }) => !fs.existsSync(file));
  const nothing = missing && (r.code === 0 || r.own.some((line) => /Nothing was written into output file|Output file is empty/.test(line)));
  if (nothing && missing.none) throw Object.assign(new Error(`${what}: ${missing.none}`), { none: true });
  if (r.code !== 0) throw new Error(`${what}: ${why(r, { out: pictures[0].file })}`);
  if (nothing) throw new Error(`${what}: ffmpeg wrote no picture`);
  if (!pictures.every(({ file }) => whole(file))) throw new Error(`${what}: the picture was cut short, most often because the disk is full`);
  return r;
}

// Why a run of ffmpeg or ffprobe ({ code, signal, stderr }) failed: the end
// of its own words, else the signal that ended it, else its exit code. One
// killed outright with no word was most often ended by the system running
// out of memory. ffmpeg's note that it left out a line said again ("Last
// message repeated 1 times") is no reason. When it says the disk is full as
// it writes the file `out`, it is said which disk, and what to do.
function why(r, { lines = 3, name = "ffmpeg", out = null } = {}) {
  // A name in them can hold a control character of its own, as a carriage
  // return that would write over the line: it is written escaped, and a line
  // with a long path in it is cut in the middle as a path is.
  const own = String(r.stderr || "").trim().split(/\r?\n/).filter((line) => line.trim() && !/^\s*Last message repeated \d+ times?\s*$/.test(line));
  const said = own.slice(-lines).map(confine.saidPath).join(" | ");
  if (said) return `${name} failed: ${said}${out && (r.own || wordsOf(r.stderr).own).some((line) => /No space left on device/i.test(line)) ? `. ${full(out)}` : ""}`;
  if (r.signal) return `${name} was stopped by ${r.signal}${r.signal === "SIGKILL" ? ", most often because the system ran out of memory" : ""}`;
  return `${name} failed with exit code ${r.code}`;
}

// What ffmpeg and ffprobe say, on 4.4 as on newer builds, when what they
// were given holds nothing of the kind asked for, as a picture given as a
// sound, or is no file they read at all, as a text file. Anything else they
// fail with is said in their own words: a build that refuses the file, as
// a guard of a hosted service does by its name, is no file without sound.
const NOTHING = /does not contain any stream|Invalid data found when processing input/;

// Why a synchronous run of ffmpeg or ffprobe (spawnSync's result) that
// failed could not read its input, in its own words, or null when the input
// holds nothing it reads. One that could not be started, as when there is
// no ffprobe, says so, and so does one that has no demuxer of the kind the
// file is of (opening), as none before ffmpeg 9 has that of an animated
// WebP. Both are read in its own lines (wordsOf).
function unread(r, name) {
  if (r.error) {
    const said = { ENOENT: "no such file", EACCES: "permission denied" }[r.error.code];
    return r.error.code === "ETIMEDOUT" ? `${name} did not end in time` : `${name} could not be started: ${said ? `${said} (${r.error.code})` : confine.saidPath(r.error.message)}`;
  }
  const lacks = r.own.map((line) => /^(?:\[[^\]]*\] )?Unknown input format: '?(\w+)/.exec(line)).find(Boolean);
  if (lacks) return `this ${name} cannot read a file of its kind: it has no ${lacks[1]} demuxer${lacks[1] === "webp_anim" ? ", as ffmpeg 9 has" : ""}`;
  return r.own.some((line) => NOTHING.test(line)) ? null : why({ ...r, code: r.status }, { lines: 1, name });
}

// A synchronous run (spawnSync's result) that a signal ended: an error that
// says so, after `what` it was doing. Its own timeout's is not one; the
// caller tells of that.
function stoppedSync(r, name, what) {
  if (!r.signal || (r.error && r.error.code === "ETIMEDOUT")) return null;
  return Object.assign(new Error(`${what}: ${why({ signal: r.signal }, { name })}`), { signal: r.signal });
}

// Whether ffmpeg says, on a line of its own, that the file it was to write is
// there already.
const taken = (own) => own.includes("File '\0' already exists. Exiting.");

// Runs ffmpeg and resolves { code, signal } and what it said at its end
// (wordsOf). A filter's own report (ebur128's summary) needs loglevel "info".
// Given
// `cwd`, ffmpeg starts in that folder, so a filter writes a file there by
// its name alone, and the folder's path, which can hold the user's own,
// stands in no filter graph (the owner's rule I3): an ffmpeg named by a
// path from the folder launch-film runs in is named by its whole path
// then.
//
// A process the system had no file descriptor for (EMFILE, ENFILE) comes
// back from spawn with no pipes, and its error comes next: its error listener
// is the first thing set, and its pipes are touched only when it has them.
// Touched as they were, they threw, and the error had no listener, which
// ended launch-film with Node's stack trace.
//
// It writes over no file (-n): one at the name it is given is not the run's
// own, as where another folder came to the part folder's name since the look
// at it. ffmpeg 8 says so and ends well (taken), and that is a failure too.
function run(args, { input = null, timeout = 0, loglevel = "error", cwd = null } = {}) {
  return new Promise((resolve, reject) => {
    // Its pictures named as forFfmpeg names them; a copy it could not make
    // fails the command as ffmpeg's own failure would, and so does a part
    // folder it would write in that is not the run's any more (out.js still).
    // A given file that is another by now ends the run (doc.js, asGiven).
    let p = null;
    let program;
    try {
      for (const at of [cwd, args[args.length - 1]]) if (at && path.isAbsolute(at)) still(at);
      p = forFfmpeg(args, cwd);
      program = ffmpegPath();
    } catch (err) {
      if (p) p.done();
      return err.given ? reject(err) : resolve({ code: -1, signal: null, stderr: err.message, own: err.own || [], short: err.short ? err.message : null });
    }
    const child = track(spawn(program, ["-hide_banner", "-nostats", "-loglevel", loglevel, "-n", ...p.args], { stdio: [input ? "pipe" : "ignore", "ignore", "pipe"], env: asTold(), ...(p.cwd ? { cwd: p.cwd } : {}) }));
    child.on("error", (err) => {
      p.done();
      resolve({ code: -1, signal: null, stderr: err.message, own: [], short: short(err, "ffmpeg") });
    });
    if (!child.stderr) return;
    letGo(child);
    let stderr = "";
    child.stderr.on("data", (d) => (stderr = (stderr + d).slice(-8000)));
    let timer = null;
    let late = false;
    if (timeout) {
      timer = setTimeout(() => {
        late = true;
        signal(child, "SIGKILL");
      }, timeout);
      timer.unref();
    }
    child.on("close", (code, signal) => {
      if (timer) clearTimeout(timer);
      p.done();
      try {
        if (code !== 0) p.asGiven();
      } catch (err) {
        return reject(err);
      }
      const said = p.words(stderr);
      if (late) said.stderr += `\nit took longer than ${Math.round(timeout / 1000)} s`;
      resolve({ code: code === 0 && taken(said.own) ? 1 : code, signal, ...said });
    });
    if (input) {
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    }
  });
}

// Runs ffmpeg as run() does, and fails after `what` it was doing. Its last
// argument is the file it writes, when it writes one.
async function mustRun(args, what, opts) {
  const r = await run(args, opts);
  if (r.short) throw Object.assign(new Error(r.short), { short: true });
  const out = String(args[args.length - 1]);
  if (r.code !== 0) throw new Error(`${what}: ${why(r, { out: path.isAbsolute(out) ? out : null })}`);
  return r;
}

// "30000/1001" as a number.
const rate = (r) => {
  const [a, b] = String(r || "").split("/").map(Number);
  return a && b ? a / b : Number(a) || 0;
};

// "00:00:06.000000000", as Matroska and WebM give a stream's length, in
// seconds, or 0.
function clock(text) {
  const m = /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(String(text || "").trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

// Where the stream `stream` of a file ends by its packets, its picture by
// default: { end }, the end of the latest, in the stream's own time, or 0 when
// its packets have no times, { start }, when the file begins in that time, { times },
// when each of them is shown, { lasts }, whether it says how long the last one shown
// stands, as a browser's recording can say nothing or a thousandth of a second,
// { all }, whether an MP4 or a MOV holds every frame it lists and a Matroska did not end
// too early, and { broken }, whether ffprobe's reader of Matroska says a word as it
// reads the file through, as it does of one that breaks off or whose bytes go wrong part
// way, and of no whole one. `opened` are the arguments that open it.
function lastPacket(file, opened, stream = "V:0") {
  const r = runSync(ffprobePath(), ["-v", "error", "-select_streams", stream, "-show_entries", "packet=pts_time,duration_time:stream=nb_frames:format=start_time", "-of", "csv", ...opened],
    { encoding: "utf8", timeout: 60_000, maxBuffer: 64 << 20 });
  const stopped = stoppedSync(r, "ffprobe", `reading ${confine.saidPath(file)}`);
  if (stopped) throw stopped;
  if (short(r.error, "ffprobe")) throw new Error(short(r.error, "ffprobe"));
  let [start, end, listed] = [0, 0, 0];
  let last = { at: -Infinity, length: 0 };
  const times = [];
  for (const line of String(r.stdout || "").split("\n")) {
    const [kind, ...words] = line.split(",");
    const [at, length] = words.map((one) => (one ? Number(one) : NaN));
    if (kind === "format") start = at || 0;
    if (kind === "stream") listed = at || 0;
    if (kind !== "packet" || !Number.isFinite(at)) continue;
    times.push(at);
    if (at > last.at) last = { at, length: length || 0 };
    end = Math.max(end, at + (length || 0));
  }
  const all = listed ? listed === times.length : /^matroska/.test(opened[opened.indexOf("-f") + 1]) && !r.own.some((line) => /File ended prematurely/.test(line));
  return { start, end, times, all, lasts: times.length < 2 || last.length > 0.0015, broken: r.own.some((line) => /^\[(?:in#\d+\/)?matroska,webm @ /.test(line)) };
}

// Whether the first packet of a film's picture brings more than a picture, as each does in a
// WebM with transparent parts. The tag that tells of them is in every recording a browser
// makes, whether or not it has any. `opened` are the arguments that open the film.
function besides(file, opened) {
  const r = runSync(ffprobePath(), ["-v", "error", "-select_streams", "V:0", "-read_intervals", "%+#1", "-show_entries", "packet=side_data_list", "-of", "json", ...opened], { encoding: "utf8", timeout: 20_000 });
  const stopped = stoppedSync(r, "ffprobe", `reading ${confine.saidPath(file)}`);
  if (stopped) throw stopped;
  if (short(r.error, "ffprobe")) throw new Error(short(r.error, "ffprobe"));
  return /"side_data_list"/.test(r.stdout || "");
}

// How a video's picture is shown, by what ffprobe says of its stream: its size without
// the edges the file hides, on its side where the file turns it, as a phone's upright film
// is stored lying, and `turned`, whether the file says at all how it is turned. ffmpeg knows
// of hidden edges from its version 7.1 on, and shows them before.
function shownAs(video) {
  const sides = video.side_data_list || [];
  const hidden = sides.find((side) => side.side_data_type === "Frame Cropping") || {};
  const less = (size, ...edges) => Math.max(0, edges.reduce((left, edge) => left - (Number(hidden[`crop_${edge}`]) || 0), Number(video[size]) || 0));
  const [width, height] = [less("width", "left", "right"), less("height", "top", "bottom")];
  const named = sides.find((side) => side.side_data_type === "Display Matrix" || side.rotation !== undefined);
  const turn = Number(named ? named.rotation : (video.tags || {}).rotate) || 0;
  return { ...(Math.abs(Math.round(turn / 90)) % 2 ? { width: height, height: width } : { width, height }), turned: Boolean(named || turn) };
}

// The arguments that open `film` for its picture, of which its probe() says whether the
// file has it `turned`. A picture's own frames can name a turn that the file does not, as
// some television recordings' do: players show it as it lies, and ffmpeg from its version
// 6.1 on turns each frame that names one. 6.1 itself also builds its filters again at each
// that begins or ceases to: with a turn of 0 given for the whole picture, all name that.
const openFilm = (film, turned) => [...(turned ? [] : ["-noautorotate", ...(/^n?6\.1\b/.test(available() || "") ? ["-display_rotation", "0"] : [])]), ...opening(film)];
// And the filter that takes such a turn off what is written.
const asItLies = (turned) => (turned ? [] : ["sidedata=mode=delete:type=DISPLAYMATRIX"]);

// What ffprobe says of a file: its size as it is shown (shownAs()), length, frame rate and sound, and
// `picture`, where its picture ends, from the film's start. A video whose
// sound runs on past its picture ends its picture before the film ends. The
// picture's own length is its stream's, which Matroska and WebM give only as
// a DURATION tag, else where its last packet ends; the film's length when
// none of them says. `stated` is the length the file states, where that is more
// than a tenth of a second from its own (see below). A picture, `picture` true,
// is opened as a picture (pictureInput), anything else as a sound or a video
// (opening). Why it could not be read, when that is not that it holds nothing,
// is `failed`.
function probe(file, { picture = false } = {}) {
  const none = { width: 0, height: 0, turned: false, duration: 0, stated: 0, picture: 0, audio: false, fps: 0, baseFps: 0, format: "", codec: "", tag: "", pixFmt: "", alpha: false, pictures: 0, transfer: "", fields: "", sar: "", sounds: [], audioCodec: "", audioTag: "", sampleRate: 0, channels: 0 };
  let opened;
  try {
    opened = picture ? pictureInput(file) : opening(file);
  } catch (err) {
    if (!err.refused) throw err;
    return { ...none, failed: `it ${err.why}` };
  }
  const r = runSync(ffprobePath(), ["-v", "error", "-show_entries",
    "format=format_name,duration,start_time:stream=codec_type,codec_name,codec_tag_string,width,height,pix_fmt,view_ids_available,color_transfer,field_order,sample_aspect_ratio,r_frame_rate,avg_frame_rate,sample_rate,channels,duration,start_time:stream_tags=DURATION,rotate,alpha_mode:stream_disposition=attached_pic:stream_side_data_list",
    "-of", "json", ...opened], { encoding: "utf8", timeout: 20_000 });
  const stopped = stoppedSync(r, "ffprobe", `reading ${confine.saidPath(file)}`);
  if (stopped) throw stopped;
  if (short(r.error, "ffprobe")) throw new Error(short(r.error, "ffprobe"));
  // Why ffprobe could not read it, when that is not that it holds nothing.
  const failed = r.status !== 0 ? unread(r, "ffprobe") : null;
  let info;
  try {
    info = JSON.parse(r.stdout);
  } catch {
    return { ...none, failed };
  }
  // A cover is no picture of the film's, and a file can hold it first.
  const video = (info.streams || []).find((s) => s.codec_type === "video" && !(s.disposition || {}).attached_pic) || {};
  const sound = (info.streams || []).find((s) => s.codec_type === "audio") || null;
  const format = info.format || {};
  const stated = Number(format.duration) || 0;
  let duration = stated;
  const start = Number(format.start_time) || 0;
  const tag = Object.entries(video.tags || {}).find(([key]) => key.toUpperCase() === "DURATION");
  const own = Number(video.duration) > 0 ? Number(video.duration) : tag ? clock(tag[1]) : 0;
  let shown = own > 0 ? own + (Number(video.start_time) || 0) - start : 0;
  // A picture alone has no length to look for.
  if (!(shown > 0) && video.codec_type && duration) {
    const { end, broken } = lastPacket(file, opened);
    if (end > 0) shown = end - start;
    // ffmpeg writes a Matroska's own length, and that tag, as it ends, going
    // back in the file. Without them it states the length of the film it was cut
    // from, as one written into a pipe, or the one it was to have, as one that
    // was stopped, and a broken one counts what is lost: it lasts as long as what
    // is in it.
    if (shown > 0 && (broken || byFfmpeg(file))) duration = Math.max(shown, sound ? lastPacket(file, opened, "a:0").end - start : 0);
  }
  return {
    ...(picture ? { width: Number(video.width) || 0, height: Number(video.height) || 0, turned: false } : shownAs(video)),
    duration,
    stated: Math.abs(stated - duration) > 0.1 ? stated : 0,
    picture: shown > 0 ? shown : duration,
    audio: Boolean(sound),
    fps: rate(video.avg_frame_rate) || rate(video.r_frame_rate),
    baseFps: rate(video.r_frame_rate),
    format: format.format_name || "",
    codec: video.codec_name || "",
    tag: video.codec_tag_string || "",
    pixFmt: video.pix_fmt || "",
    // The transparent parts of a WebM stand beside its picture, and ffprobe tells of them in a
    // tag. Those of an HEVC are a second layer of the one view it has, of which ffprobe tells
    // from its version 7.1 on.
    alpha: (Object.entries(video.tags || {}).some(([key, value]) => key.toLowerCase() === "alpha_mode" && value === "1") && besides(file, opened)) || /^(\d+),\1$/.test(video.view_ids_available || ""),
    pictures: (info.streams || []).filter((s) => s.codec_type === "video" && !(s.disposition || {}).attached_pic).length,
    transfer: video.color_transfer || "",
    fields: video.field_order || "",
    sar: video.sample_aspect_ratio || "",
    sounds: (info.streams || []).filter((s) => s.codec_type === "audio").map((s) => s.codec_name || ""),
    audioCodec: sound ? sound.codec_name || "" : "",
    audioTag: sound ? sound.codec_tag_string || "" : "",
    sampleRate: sound ? Number(sound.sample_rate) || 0 : 0,
    channels: sound ? Number(sound.channels) || 0 : 0,
    failed,
  };
}

// Why the film given to check or frames, said as `named`, is not worked on,
// from its probe(), `info`: in ffprobe's own words where it would not read
// it, and, where it finds a picture and no length, that: a film's cuts and
// its stills are looked for along it. A recording made in a browser, an
// APNG, an animated WebP, a SWF and a bare stream of MPEG-1, MPEG-2,
// MPEG-4, AV1 or Motion JPEG video state none.
function noFilm(named, info) {
  const why = info.failed || (info.width && !info.duration ? "it states no length: turn it into an MP4 first" : "");
  return `${confine.saidPath(named)} could not be read as a video${why ? ` (${why})` : ""}`;
}

// A sound file's first `seconds`, decoded as 48 kHz stereo floats ({ left,
// right, seconds }), or null when ffmpeg finds no sound in it, or { failed }
// with ffmpeg's own words when it could not read it for another reason. A
// mono file plays on both sides. The length is the decoded one: a file's
// header can be wrong about it (a VBR MP3 without a Xing header).
function readSound(file, { seconds }) {
  const r = runSync(ffmpegPath(), ["-v", "error", ...opening(file), "-vn", "-t", seconds.toFixed(3), "-ac", "2", "-ar", "48000", "-f", "f32le", "-"],
    { maxBuffer: Math.ceil(seconds * 48000) * 8 + (1 << 20), timeout: 120_000 });
  const stopped = stoppedSync(r, "ffmpeg", `reading ${confine.saidPath(file)}`);
  if (stopped) throw stopped;
  if (r.error) throw new Error(short(r.error, "ffmpeg") || `reading ${confine.saidPath(file)}: ${confine.saidPath(r.error.message)}`);
  if (r.status !== 0) {
    const failed = unread(r, "ffmpeg");
    return failed ? { failed } : null;
  }
  if (!r.stdout || r.stdout.length < 8) return null;
  const n = Math.floor(r.stdout.length / 8);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    left[i] = r.stdout.readFloatLE(8 * i);
    right[i] = r.stdout.readFloatLE(8 * i + 4);
  }
  return { left, right, seconds: n / 48000 };
}

// A level ebur128 gives in its `summary` (wordsOf): "Integrated loudness",
// "Sample peak" or "True peak". It is infinite where ffmpeg says inf, as the
// peak of silence is. ffmpeg prints one for every sound it could read, so where
// there is none, a program in its place changes what it prints: such a loudness
// of null counted as more than -70 LUFS, and the track played 22 dB too quiet.
function level(summary, name) {
  const m = new RegExp(`${name}:\\s*\\n\\s*(?:I|Peak):\\s*(-?)(?:([\\d.]+)|inf|(nan)) (?:LUFS|dBFS)`).exec(summary);
  if (!m) throw new Error("ffmpeg ended well, and its lines do not tell how loud the sound is, as where a program in its place colors lines of its own and takes the colors off ffmpeg's: name ffmpeg itself in LAUNCH_FILM_FFMPEG");
  return m[3] ? NaN : Number(`${m[1]}${m[2] || "Infinity"}`);
}

// The loudness of a sound file's first `seconds`, by ebur128: { integrated
// (LUFS), peak (the sample peak, dBFS) }. Digital silence measures -70 LUFS
// and a peak of -inf. framelog=verbose keeps the line for every 100 ms out
// of the info level the summary is read at.
async function loudnessOf(file, { seconds }) {
  const r = await run([...opening(file), "-vn", "-t", seconds.toFixed(3), "-af", "ebur128=peak=sample:framelog=verbose", "-f", "null", "-"], { loglevel: "info" });
  if (r.short) throw Object.assign(new Error(r.short), { short: true });
  if (r.code !== 0) throw new Error(`measuring ${confine.saidPath(file)}: ${why(r, { lines: 2 })}`);
  return { integrated: level(r.summary, "Integrated loudness"), peak: level(r.summary, "Sample peak") };
}

// A film's sound as check measures it, at 48 kHz by ebur128: { integrated
// (LUFS), truePeak (dBTP) }. Silence measures -70 LUFS and a peak of -inf.
async function levelOf(file) {
  const r = await run([...opening(file), "-vn", "-af", "aresample=48000,ebur128=peak=true:framelog=verbose", "-f", "null", "-"], { loglevel: "info" });
  if (r.short) throw Object.assign(new Error(r.short), { short: true });
  if (r.code !== 0) throw new Error(`measuring the film's sound: ${why(r, { lines: 2 })}`);
  return { integrated: level(r.summary, "Integrated loudness"), truePeak: level(r.summary, "True peak") };
}

// What loudnorm measures over a sound file in its first pass, given its
// `filter` (loudnorm=I= and the rest): { integrated (LUFS), truePeak
// (dBTP), range (LU) }, or null for a sound it measured no level in, as
// silence.
async function loudnormPass(file, filter) {
  const r = await run([...opening(file), "-af", `${filter}:print_format=json`, "-f", "null", "-"], { loglevel: "info" });
  if (r.short) throw Object.assign(new Error(r.short), { short: true });
  if (r.code !== 0) throw new Error(`measuring the sound: ${why(r, { lines: 2 })}`);
  let said = null;
  try {
    said = JSON.parse(r.stderr.slice(r.stderr.lastIndexOf("{"), r.stderr.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
  const integrated = Number(said.input_i);
  const truePeak = Number(said.input_tp);
  const range = Number(said.input_lra);
  // Silence measures -70 LUFS, or -inf, which JSON gives as a word.
  if (!(integrated > -70 && integrated <= 0) || !Number.isFinite(truePeak)) return null;
  return { integrated, truePeak, range };
}

// A picture made exactly W x H: scaled to cover the size and cut to it from
// the middle, as an opaque PNG (stores refuse transparency).
function coverPng(from, output, W, H) {
  return writePicture([...pictureInput(from), "-vf", `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},setsar=1`,
    "-frames:v", "1", "-pix_fmt", "rgb24"], output, `making ${newPath(output)}`);
}

// A picture's size, from probe(): a file in which ffprobe finds no picture
// (a text file, a page saved as .png) fails, where its size of 0 x 0 made a
// clip that showed nothing, and so does one ffprobe could not read, with
// its words. An SVG has no size where ffmpeg cannot draw it, as Chocolatey's
// and Homebrew's cannot, and ffprobe says no word of why.
function pictureSize(file) {
  const info = probe(file, { picture: true });
  if (info.codec === "svg" && !info.width) throw new Error(`${confine.saidPath(file)} is an SVG that this ffmpeg cannot draw, most often because it was built without librsvg: give the picture as a PNG, such as the logo-01.png easybrandkit puts beside its logo-01.svg`);
  if (!info.width || !info.height) throw new Error(`${confine.saidPath(file)} could not be read as a picture${info.failed ? ` (${info.failed})` : ""}`);
  return info;
}

// A picture's pixels as RGBA, at most `max` px on its long side when given:
// { data, width, height }.
function readPixels(file, max = 0) {
  const info = pictureSize(file);
  const k = max ? Math.min(1, max / Math.max(info.width, info.height)) : 1;
  const width = Math.max(1, Math.round(info.width * k));
  const height = Math.max(1, Math.round(info.height * k));
  const r = runSync(ffmpegPath(), ["-v", "error", ...pictureInput(file), "-frames:v", "1", "-vf", `scale=${width}:${height}:flags=area,format=rgba`, "-f", "rawvideo", "-"],
    { timeout: 30_000, maxBuffer: width * height * 4 + 1024 });
  const stopped = stoppedSync(r, "ffmpeg", `reading ${confine.saidPath(file)}`);
  if (stopped) throw stopped;
  if (short(r.error, "ffmpeg")) throw new Error(short(r.error, "ffmpeg"));
  const failed = r.status !== 0 ? unread(r, "ffmpeg") : null;
  if (r.status !== 0 || !r.stdout || r.stdout.length !== width * height * 4) throw new Error(`${confine.saidPath(file)} could not be read as a picture${failed ? ` (${failed})` : ""}`);
  return { data: r.stdout, width, height, scale: k, sourceWidth: info.width, sourceHeight: info.height };
}

// RGBA pixels written as a PNG.
function writePng(file, { data, width, height }) {
  return writePicture(["-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`, "-i", "-", "-frames:v", "1"], file, "writing a picture", { input: data });
}

// A frame encoder: JPEG frames in, an H.264 MP4 out, libx264 given `threads`
// when it is given (film.js threadsFor).
function encoder({ output, fps = 25, crf = 15, threads = 0 }) {
  const child = track(spawn(ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-",
    "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf), ...(threads ? ["-threads", String(threads)] : []),
    "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-an", "-r", String(fps), "-movflags", "+faststart", output],
  { stdio: ["pipe", "ignore", "pipe"], env: asTold() }));
  let err = "";
  let ended = null;
  // One that cannot be started says why here, and closes as one that stopped.
  // One the system had no file descriptor for has no pipes (run, above).
  let unstarted = null;
  child.on("error", (e) => {
    err = e.message;
    unstarted = short(e, "ffmpeg");
  });
  if (child.stderr) child.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
  if (child.stdin) child.stdin.on("error", () => {});
  letGo(child);
  const closed = new Promise((resolve) => child.on("close", (code, signal) => resolve((ended = { code, signal }))));
  // One the system killed without a word, as it kills one when memory runs
  // out with two clips at once, is said with what to do, as Chrome is then
  // (chrome.js starved): film.js adds that one clip at a time needs less.
  const failed = () => {
    if (unstarted) return Object.assign(new Error(unstarted), { short: true });
    const killed = ended.signal === "SIGKILL" && !err.trim();
    return Object.assign(new Error(`${why({ ...ended, ...wordsOf(err, new Map([[output, output]])) }, { lines: 2, out: output })}${killed ? ": run again once more of it is free" : ""}`), { memory: killed });
  };
  return {
    // An ffmpeg that has stopped (a full disk, an output it cannot write)
    // takes no more frames: its error, not a wait for room in the pipe.
    async write(jpeg) {
      if (!child.stdin) await closed;
      else if (!ended && !child.stdin.write(jpeg)) await Promise.race([new Promise((resolve) => child.stdin.once("drain", resolve)), closed]);
      if (ended) throw failed();
    },
    async end() {
      if (child.stdin) child.stdin.end();
      await closed;
      if (ended.code !== 0) throw failed();
    },
    kill: () => signal(child, "SIGKILL"),
  };
}

module.exports = {
  // Read as each is asked for, as ffmpegPath and ffprobePath find them; a
  // reader that asks where none is found, as a test file does as it loads
  // on a machine without ffmpeg before it skips, is given the setting or
  // the bare name, which launch-film itself never starts.
  get FFMPEG() {
    try {
      return ffmpegPath();
    } catch {
      return process.env.LAUNCH_FILM_FFMPEG || "ffmpeg";
    }
  },
  get FFPROBE() {
    try {
      return ffprobePath();
    } catch {
      return process.env.LAUNCH_FILM_FFPROBE || "ffprobe";
    }
  },
  ffmpegPath,
  ffprobePath,
  available, opening, openFilm, asItLies, pictureInput, picture, whole, writePicture, writePictures, why, stoppedSync, run, runSync, mustRun, probe, lastPacket, noFilm, pictureSize, readSound, level, loudnessOf, loudnormPass, levelOf, coverPng, readPixels, writePng, encoder };
