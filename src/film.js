"use strict";
// ─── the film ──────────────────────────────────────────────────────────────
// film.json in, an MP4 out: each clip is a page rendered on its own (two at a
// time), the clips are joined with short crossfades that start on the cut,
// and one sound track (the music bed, or the user's own track in its place,
// and every clip's effects at their times) is laid under the whole film, at
// the loudness social apps play at.

const fs = require("fs");
const os = require("os");
const path = require("path");
const motion = require("./motion");
const { parseScene, resolveFonts, iconSvg } = require("./scene");
const { standFor } = require("./stand");
const { asOne } = require("./letters");
const { renderPage, PAGE_FILE_MAX } = require("./chrome");
const { pictureInput, picture, whole, writePicture, run, mustRun, pictureSize, readPixels, readSound, loudnessOf, loudnormPass, levelOf } = require("./ffmpeg");
const { tell, tellPicture, pictureList, listed, SOUNDS } = require("./media");
const { prepareLogo, prepareIcon } = require("./logo");
const { readBrand } = require("./brand");
const audio = require("./audio");
const { within, heldBackIn, tempDir, release, save, reason, linkEnd, still, shown } = require("./out");
const confine = require("./confine");
const { toJson, whereItBreaks } = require("./json");
const { readGiven, readBytes, largerThan } = require("./doc");
const { CUES_MOST } = require("./cues");
const { MUSICFIT } = require("./pins");

const FPS = 25;
// The largest film.json read, 1 MB (doc.js). makersmcp reads a film.json
// before it starts launch-film, for the files its clips name, and holds it
// to 1 MB as well (its src/args.ts, MAX_NAMING_BYTES), which is also the
// most its kit file may let it read of a file that names others through a
// list, as film.json's clips (readsMost, its docs/kits.md). A plan of a
// site is far under it: about ten clips whose words are cut to a few dozen
// characters each, and the page's address up to 8192 characters (plan.js,
// ADDRESS_MOST), a few kilobytes, 569 bytes at the median and under 2 KB at
// the most of the 2685 plans on the machine this was written on. Only a kit
// or a page made to can make one larger, as with a name of a megabyte,
// which the close of an app shows as its site where the kit names none, and
// a plan does not write such a film.json (filmText).
const FILM_MOST = 1024 * 1024;
// A crossfade between clips, starting on the cut.
const FADE = 0.4;
// The film's sound: -14 LUFS (LUFS), the loudness YouTube, X and most
// social apps play at and the skill checks a film at, its true peak at -1.5
// dBTP or under (TRUE_PEAK), as LOUDNORM gives them to loudnorm. loudnorm
// measures the sound (ffmpeg.js loudnormPass), and one gain sets it to -14
// (addSound), so the sound keeps the rise and fall it was made with: a
// track's build and drop, the bed's opening a few dB under its groove
// (audio.js). loudnorm's own second pass did not: when the peaks a gain
// raises pass its limit, as they do with nearly every sound, it works in its
// dynamic mode, which turns quiet stretches up and loud ones down, and it
// flattened a track's drop from 9.5 dB over its build to 2.8. The gain
// raises the peaks too, and the AAC encoder lifts a sharp hit by as much as
// two and a half dB in the films measured, so a limiter on the sound at four
// times its rate holds the peaks at CEILING, and the film is measured once
// encoded, as check measures it, and encoded again with the gain moved
// toward -14, up or down, and the limiter set lower by what the encoded
// film's true peak passed -1.7 dBTP, a fifth of a dB under TRUE_PEAK. Of
// these encodes, TRIES at most, the one nearest -14 LUFS at TRUE_PEAK or
// under is kept. The coder of the AAC encoder is named (AAC): the one ffmpeg
// 9.1 takes by itself codes one frame for ever where a sound begins behind
// silence (its issue 25580), and ffmpeg 5 to 9.0 take this one by themselves.
const AAC = ["-c:a", "aac", "-aac_coder", "twoloop"];
const LOUDNORM = "loudnorm=I=-14:TP=-1.5:LRA=11";
const LUFS = -14;
const TRUE_PEAK = -1.5;
const CEILING = -3.5;
const TRIES = 6;
// The most the gain moves the sound, in dB, either way.
const GAIN_MAX = 30;
const KINDS = new Set(["scene", "screen", "phone", "scroll", "shots", "logo"]);
// What LAUNCH_FILM_CONFINE, where it is set, has to do with a file that is a
// list of others for ffmpeg to open (media.js listed).
const CONFINED = "and LAUNCH_FILM_CONFINE allows only files in film.json's folder";

// Reads and checks a film.json; returns { film, dir, brand, clips, problems }.
// One that is no file, as a pipe or a device, or that is larger than
// FILM_MOST, is refused as that before it is read (doc.js), one that is not
// there as before, and one that is no JSON by where it breaks, quoting none
// of it (frames.js, givenCuts).
function loadFilm(file) {
  const dir = path.dirname(path.resolve(file));
  let film;
  let read = null;
  try {
    read = readGiven(file, FILM_MOST);
    film = JSON.parse(read);
  } catch (err) {
    return { problems: [err.refused ? err.message : `${confine.saidPath(file)} is not valid JSON: ${read === null ? reason(err) : whereItBreaks(read)}`] };
  }
  if (!film || typeof film !== "object" || Array.isArray(film)) return { problems: [`${confine.saidPath(file)} must hold an object, such as { "look": "launch", "clips": [] }`] };
  const problems = [];
  // A value of another kind than a field takes is named with the field: a
  // number where a path goes ended the run in Node's own words, which name
  // neither, and "false" for sfx played the effects without a word.
  const shown = (value) => confine.said(JSON.stringify(value));
  const knownLook = Object.hasOwn(motion.LOOKS, String(film.look));
  if (!knownLook) problems.push(`"look" must be one of ${Object.keys(motion.LOOKS).join(", ")}`);
  if (film.aspect && !["16:9", "9:16"].includes(film.aspect)) problems.push('"aspect" must be "16:9" or "9:16"');
  // With LAUNCH_FILM_CONFINE set, a file named outside the film's folder is
  // a problem like any other (confine.js), said here, or null.
  const unconfined = (name, what) => {
    const why = confine.outside(dir, name, "film.json");
    return why && `${what} "${confine.said(name)}" ${why}, and LAUNCH_FILM_CONFINE allows only files in it`;
  };
  let brand = null;
  const barred = film.brand && typeof film.brand === "string" ? unconfined(film.brand, '"brand"') : null;
  if (film.brand && typeof film.brand !== "string") problems.push(`"brand" must be the path of a brand.json (it is ${shown(film.brand)})`);
  else if (barred) problems.push(barred);
  else if (film.brand) {
    try {
      brand = readBrand(path.resolve(dir, film.brand), dir);
    } catch (err) {
      // A file error names the file, which film.json named: it is said once.
      problems.push(`the brand could not be read from ${confine.said(film.brand)}: ${confine.oneLine(reason(err))}`);
    }
  }
  const mood = (knownLook && audio.MOODS[film.look]) || audio.MOODS.launch;
  const bar = 240 / mood.bpm;
  const clips = Array.isArray(film.clips) ? film.clips : [];
  if (!clips.length) problems.push('"clips" is empty');
  const out = [];
  clips.forEach((c, i) => {
    const at = `clips[${i}]`;
    if (!c || !KINDS.has(c.kind)) {
      problems.push(`${at}.kind must be one of ${[...KINDS].join(", ")}`);
      return;
    }
    const seconds = c.seconds !== undefined ? Number(c.seconds) : Number(c.bars || 2) * bar;
    if (!(seconds >= 2 && seconds <= 12)) problems.push(`${at} must last 2-12 seconds (it is ${seconds.toFixed(2)})`);
    const fileOf = (rel, what) => {
      if (rel && typeof rel !== "string") {
        problems.push(`${at}.${what} must be the path of a picture (it is ${shown(rel)})`);
        return null;
      }
      const out = rel ? unconfined(rel, `${at}.${what}`) : null;
      if (out) {
        problems.push(out);
        return null;
      }
      const abs = rel ? path.resolve(dir, rel) : null;
      const list = abs && fs.existsSync(abs) ? pictureList(abs) : null;
      if (!abs || !fs.existsSync(abs)) problems.push(`${at}.${what} "${confine.said(rel || "")}" is not a file`);
      else if (list) problems.push(`${at}.${what} "${confine.said(rel)}" ${listed(list, CONFINED)}: give the picture itself`);
      return abs;
    };
    // launch-film's own clip, made of the members it reads and no other, each
    // taken by its name and judged: a clip of film.json's never goes into it
    // whole. It did up to 0.4.1, so a member there with the name of one of
    // launch-film's own (iconFile, logoFile, imageFile, imageFiles) stood for
    // it, and the file it named was opened as it stood, by no rule of
    // LAUNCH_FILM_CONFINE's (kit lessons 3.41).
    const clip = { index: i, kind: c.kind, seconds };
    if (c.kind === "scene") {
      const { scene, problems: p, undrawn } = parseScene(c.scene, { look: film.look, portrait: film.aspect === "9:16", brand: brandColours(brand), lang: film.lang });
      p.forEach((msg) => problems.push(`${at}.scene: ${msg}`));
      clip.parsed = scene;
      clip.undrawn = undrawn;
      // Its words as film.json has them, which the stills say (stills.js).
      const { type, title, text } = c.scene || {};
      clip.scene = { type, title, text };
    } else if (c.kind === "shots") {
      const list = Array.isArray(c.images) ? c.images : [];
      if (list.length < 1 || list.length > 3) problems.push(`${at}.images must list 1-3 pictures`);
      clip.images = list.slice(0, 3);
      clip.imageFiles = clip.images.map((rel, k) => fileOf(rel, `images[${k}]`));
    } else if (c.kind === "logo") {
      if (c.icon) clip.iconFile = fileOf(c.icon, "icon");
      else clip.logoFile = fileOf(c.logo, "logo");
      clip.site = typeof c.site === "string" ? asOne(c.site) : c.site;
    } else {
      clip.image = c.image;
      clip.imageFile = fileOf(c.image, "image");
      if (c.kind === "screen") {
        const box = Array.isArray(c.box) ? c.box : null;
        if (c.mode === "zoom" && !(box && box.length === 4 && box.every((v) => v >= 0))) problems.push(`${at}.box must be [x, y, w, h] in the picture's pixels for a zoom`);
        Object.assign(clip, { mode: c.mode, box, side: c.side });
      }
    }
    out.push(clip);
  });
  const total = out.reduce((s, c) => s + c.seconds, 0);
  if (total > 90) problems.push(`the film would last ${total.toFixed(1)} s; keep it under 90`);
  if (![undefined, null, true, false].includes(film.sfx)) problems.push(`"sfx" must be true or false (it is ${shown(film.sfx)})`);
  const music = musicOf(film.music, dir, problems);
  return { film, dir, brand, clips: out, bar, music, seconds: total, problems };
}

// The text of the film.json a plan writes (bin/launch-film.js, makePlan),
// JSON with two spaces: one larger than FILM_MOST, which render and stills
// would refuse, is refused before it is written, in the words they refuse
// one in (doc.js, largerThan), so a plan never writes one they do not read.
function filmText(film) {
  const text = toJson(film, 2) + "\n";
  if (Buffer.byteLength(text) > FILM_MOST) throw largerThan("the film.json this plan makes", FILM_MOST);
  return text;
}

// What film.json's "music" asks for: the look's bed (true, or left out), no
// music (false), the bed at another level ({ "volume": 0.55 }, from 0 to
// 2), or the user's own track (the path of a sound file, from film.json's
// folder or absolute), which checkMusic reads when the film renders.
function musicOf(value, dir, problems) {
  if (value === undefined || value === null || value === true) return { bed: true };
  if (value === false) return { bed: false };
  if (typeof value === "string" && value.trim()) return { bed: false, track: path.resolve(dir, value), name: value };
  if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every((k) => k === "volume")) {
    const v = value.volume;
    const n = typeof v === "number" || (typeof v === "string" && v.trim()) ? Number(v) : NaN;
    if (v !== undefined && !(n >= 0 && n <= 2)) problems.push(`"music" "volume" must be a number from 0 to 2 (it is ${confine.said(JSON.stringify(v))})`);
    return { bed: true };
  }
  problems.push(`"music" must be true, false, { "volume": 0.55 } or the path of an audio file (it is ${confine.said(JSON.stringify(value))})`);
  return { bed: true };
}

// A path as a run started in the folder this one was started in reads it:
// after ./, or ../ where it leads out of that folder, or whole where it is
// on another drive or that folder is gone.
function fromHere(file) {
  const rel = confine.fromStart(file);
  if (!rel) return ".";
  return path.isAbsolute(rel) || rel === ".." || rel.startsWith(`..${path.sep}`) ? rel : `.${path.sep}${rel}`;
}

// The folder a fit goes into, `folder`, as the run of musicfit names it: as
// it is, or by its real place where a link stands at its name or on its way.
// musicfit writes to no folder that is a link, nor to one below a link that
// leads out of the folder it is run from or that another user made (0.3.2),
// so the run works as it is written for a film kept elsewhere and reached
// through a link in the folder the run was started in too. With
// LAUNCH_FILM_CONFINE set, a link at its own name, which is in film.json's
// folder, is not followed, as whoever gave the film can have put it there
// to learn where on the machine it leads.
function realPlace(folder) {
  for (let at = path.resolve(confine.confined() ? path.dirname(folder) : folder); path.dirname(at) !== at; at = path.dirname(at)) {
    try {
      if (fs.lstatSync(at).isSymbolicLink()) return path.join(fs.realpathSync.native(at), path.relative(at, folder));
    } catch {
      // Not there yet, or a link that leads nowhere, which musicfit names.
    }
  }
  return folder;
}

// The run of musicfit that fits a track to the film, `seconds` long with
// its hit at `hit`, into `folder`, as the refusal of a short track gives
// it: musicfit's parameters as one JSON object, for the reader to write
// into a new file of their own and run with npx -y musicfit@<release>
// --params-once and that file alone (pins.js), so no name of a file stands
// on a command line a shell reads, where a name with a quote, a $ or a %
// in it acted in one shell or another (kit lessons 3.19 and 7.65). Each
// path is given from the folder the run was started in (fromHere), the
// folder's through no link (realPlace), and JSON writes every name as it is.
// `from` is the track to fit, by its path, or null when it was not found,
// and `name` the name of that track, when known, else `of` says which track
// the word in its place stands for: a word in angle brackets, whose name
// goes after the object.
function musicfitRun({ from, name = "", of = "the track it was made from", folder, seconds, hit }) {
  const shown = name ? confine.said(name) : "";
  const stand = `<${shown || "track"}>`;
  const object = { track: from ? fromHere(from) : stand, length: +seconds.toFixed(3), hit: +hit.toFixed(3), fps: FPS, out: fromHere(realPlace(folder)) };
  const text = `{${Object.entries(object).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(", ")}}`;
  return `write ${text} into a new file and run npx -y musicfit@${MUSICFIT.release} --params-once with that file from the folder this run was started in${from ? "" : `, ${stand} being the path of ${shown || of}`}`;
}

// The track an earlier fit of musicfit's was made from, when `track` is such
// a fit: a file musicfit writes (fitted.wav or mix.wav) in `folder`, where the
// fit the refusal asks for goes, or one that a cues.json of musicfit's beside
// it lists. null when it is not one, else { name, track }: the name of the
// track it was fitted from, as that cues.json gives it ("" when none does),
// and its path when it is found beside the fit or beside film.json (`dir`).
// With LAUNCH_FILM_CONFINE set, a path outside film.json's folder is not
// looked at: the command would tell whether any file of the machine is
// there. A cues.json that a link leads out of it is passed over unread then,
// and so is one that is no file, as a pipe or a device, or that is larger
// than musicfit writes one (cues.js, CUES_MOST), as one that is not there is
// (doc.js).
function earlierFit(track, folder, dir) {
  const beside = path.dirname(track);
  const list = path.join(beside, "cues.json");
  let cues = null;
  try {
    const read = confine.outside(dir, list, "film.json") ? null : JSON.parse(readGiven(list, CUES_MOST));
    if (read && typeof read === "object" && read.musicfit !== undefined) cues = read;
  } catch {
    // No cues.json of musicfit's there.
  }
  const name = path.basename(track);
  const listed = Boolean(cues) && [cues.file, cues.mix].includes(name);
  if (!listed && !(beside === folder && ["fitted.wav", "mix.wav"].includes(name))) return null;
  const was = cues && typeof cues.track === "string" ? cues.track.trim() : "";
  const isTrack = (file) => {
    try {
      return fs.statSync(file).isFile() && file !== track;
    } catch {
      return false;
    }
  };
  const found = was ? [beside, dir].map((d) => path.resolve(d, was)).find((file) => !confine.outside(dir, file, "film.json") && isTrack(file)) : null;
  return { name: path.basename(was), track: found || null };
}

// The user's own track, when film.json names one, read before anything
// renders: its sound for the film's length, decoded, and its loudness over
// it. Returns { track, problems }: a file that is missing, has no sound
// ffmpeg can read, is shorter than the film or is silent is a problem, and
// each problem says what to give instead.
async function checkMusic(loaded) {
  const { music, seconds: total, clips, dir } = loaded;
  if (!music || !music.track) return { track: null, problems: [] };
  // The path on one line, and cut when long, in every refusal (confine.js):
  // as a path, so that a track's folder is said whole.
  const at = `"music" "${confine.saidPath(music.name)}"`;
  const refuse = (problem) => ({ track: null, problems: [problem] });
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(music.name)) return refuse(`${at} is an address: download the track and give the path of the file, from film.json's folder or absolute`);
  // In the folder, the track named from there, or fitted there: a fit made
  // next to the film's folder, as makersmcp's fit_music makes one by
  // default, is outside it. The track is not looked at, nor named in the
  // command, as it may be any file of the machine (earlierFit).
  const close = clips.length ? total - clips[clips.length - 1].seconds : 0;
  const outside = confine.outside(dir, music.name, "film.json");
  if (outside) {
    return refuse(`${at} ${outside}, and LAUNCH_FILM_CONFINE allows only files in it: copy the track into that folder and give its path from there, or fit it into that folder: ` +
      `${musicfitRun({ from: null, of: "the track to fit", folder: path.join(dir, "music"), seconds: total, hit: close })}, then set "music" in film.json to "music/fitted.wav"`);
  }
  const instead = "give the path of a track (true plays the look's own music, false none)";
  let kind = null;
  let missed = null;
  try {
    const s = fs.statSync(music.track);
    kind = s.isFile() ? "file" : s.isDirectory() ? "folder" : s.isFIFO() ? "a pipe" : s.isSocket() ? "a socket" : "a device";
  } catch (err) {
    missed = err;
  }
  // A good file the user may not reach would read as one that is not there.
  if (missed && !["ENOENT", "ENOTDIR", "ELOOP"].includes(missed.code)) return refuse(`${at} cannot be read: ${reason(missed)}. Make it readable, or give a copy of it you can read`);
  if (kind === "folder") return refuse(`${at} is a folder, not a file: give the path of the track in it`);
  // The path was right: what is there is no file.
  if (kind && kind !== "file") return refuse(`${at} is ${kind}, not a file: ${instead}`);
  if (!kind) {
    // A link is there, though what it leads to is not: it is told of as one.
    if (missed.code === "ELOOP") return refuse(`${at} is a link that never reaches a file, through too many links one after another: ${instead}`);
    const end = linkEnd(music.track);
    if (end) return refuse(`${at} is a link to ${confine.saidPath(end)}, which is not there: ${instead}`);
    // A relative path is read from film.json's folder, which may not be
    // where the user stood when they wrote it: the message says where it
    // looked.
    return refuse(path.isAbsolute(music.name) ? `${at} is not a file: ${instead}`
      : `${at} is not a file. It was looked for at ${confine.saidPath(music.track)}, as a path there is read from film.json's folder: give the track's path from that folder or an absolute one (true plays the look's own music, false none)`);
  }
  // A good file the user may not read would read as a file with no sound.
  try {
    fs.accessSync(music.track, fs.constants.R_OK);
  } catch (err) {
    return refuse(`${at} cannot be read: ${reason(err)}. Make it readable, or give a copy of it you can read`);
  }
  // What it is, by its own first bytes, before ffmpeg opens it (media.js).
  try {
    tell(music.track);
  } catch (err) {
    if (err.list) return refuse(`${at} ${listed(err.list, CONFINED)}: give the track itself`);
    if (err.unknown) return refuse(`${at} ${err.why}. It reads ${SOUNDS}, and the sound of a video: turn any other into one of them first`);
    if (err.tagged) return refuse(`${at} ${err.why}`);
    if (err.refused) return refuse(`${at} ${err.why}: ${instead}`);
    return refuse(`${at} cannot be read: ${reason(err)}. Make it readable, or give a copy of it you can read`);
  }
  // A second past the film's end, so a track as long as the film shows it.
  const sound = readSound(music.track, { seconds: total + 1 });
  if (!sound) return refuse(`${at} has no sound ffmpeg can read: give an audio file, such as a WAV, MP3, M4A or FLAC file, or a video with sound`);
  // An ffmpeg that would not read it says why, as a guard does that opens
  // no file whose name has a % in it.
  if (sound.failed) return refuse(`${at} could not be read: ${sound.failed}`);
  // musicfit gives a length to the millisecond: half a frame short is whole.
  if (sound.seconds < total - 0.5 / FPS) {
    // In a folder of its own in the film's: the path set in film.json stays
    // good, whatever else musicfit is asked to do next to the film. The run
    // is musicfit's parameters, from the folder this run was started in
    // (musicfitRun).
    const folder = path.join(dir, "music");
    const fit = earlierFit(music.track, folder, dir);
    // An earlier fit is not fitted again: musicfit refuses a track it would
    // replace, and a fit's faded end would play twice.
    const was = fit && fit.name ? confine.said(fit.name) : "";
    const again = !fit ? "" : was ? `That track is musicfit's earlier fit of ${was}, so fit ${was} again: ` : "That track is an earlier fit, so fit the track it was made from again: ";
    const run = musicfitRun({ from: fit ? fit.track : music.track, name: fit ? fit.name : "", folder, seconds: total, hit: close });
    return { track: null, problems: [`${at} lasts ${sound.seconds.toFixed(2)} s and the film ${total.toFixed(2)} s: give a track at least as long as the film. ${again}` +
      `musicfit makes one exactly that long with its hit on the beat you choose, such as the last clip at ${close.toFixed(2)} s: ${run}, then set "music" in film.json to "music/fitted.wav"`] };
  }
  const level = await loudnessOf(music.track, { seconds: total });
  if (!(level.integrated > -70)) return refuse(`${at} is silent over the film's ${total.toFixed(2)} s: give a track with sound in it, or false for no music`);
  return { track: { ...sound, ...level, name: music.name }, problems: [] };
}

// What the render's note says of the user's track (checkMusic's), in a film
// `seconds` long. Its path is shown on one line, and cut in the middle when
// it is longer than a path gets, as one made to run to thousands of
// characters is.
function trackNote(track, seconds) {
  const under = (audio.TRACK_LUFS - track.integrated) - 20 * Math.log10(audio.trackGain(track));
  return `The music is ${confine.saidPath(track.name)}${under > 0.05 ? `, ${under.toFixed(1)} dB under the bed's level so its peaks stay under full scale` : ", at the bed's level"}, ` +
    `from the film's first frame to its end at ${seconds.toFixed(2)} s, faded out over the last second.`;
}

// The folders whose files a run reads without a word: the film's, the one it
// goes to where a film made in one go is still in its part folder (out.js,
// shown), and the one of the kit that --brand named, `kit`.
const homesOf = (dir, kit = null) => [dir, shown(dir), ...(kit ? [kit] : [])].map(confine.realOf);

// Notes a picture, a logo, an icon or a track the run reads from none of the
// folders `homes`, once a file: a film.json or a brand.json can name one by a
// whole path, by .. or through a link, and it may come from somebody else, whose
// film then shows what lies elsewhere on the machine. With LAUNCH_FILM_CONFINE
// set there is none, as none is read.
function noteFrom(notes, homes, file) {
  if (!homes) return;
  const at = confine.realOf(file);
  const from = ` from ${confine.saidPath(at)}, outside the film's folder.`;
  if (homes.some((home) => confine.inside(home, at)) || notes.some((note) => note.endsWith(from))) return;
  notes.push(`This run reads ${confine.said(path.basename(file))}${from}`);
}

// The colours a brand gives the looks: its accent, a second colour, and a
// dark ground (its own dark colour, else its accent taken nearly to black).
function brandColours(brand) {
  if (!brand) return {};
  const { mix } = motion.helpers;
  const dark = brand.darkSite && brand.surface ? brand.surface : brand.darkColour;
  // A brand drawn in black and white keeps to it: its heading colour stands
  // in for an accent it does not have.
  const heading = (brand.colors.find((c) => c.role === "heading") || {}).hex || null;
  return {
    accent: brand.accent || (brand.darkSite && heading ? heading : null),
    accent2: brand.accent2,
    background: dark || (brand.accent ? mix(brand.accent, "#05070D", 0.9) : null),
    headingFont: brand.headingFont,
    bodyFont: brand.bodyFont,
  };
}

// What is told of the letters neither the film's typefaces nor a font of this
// computer draws well (stand.js, standFor).
function lettersNote({ missing, beside, apart, help }) {
  const some = (letters) => letters.slice(0, 12).join(" ") + (letters.length > 12 ? ` and ${letters.length - 12} more` : "");
  const faults = [[missing, (all) => `have no shape for ${all}`], [beside, (all) => `set the accent of ${all} beside the letter`], [apart, (all) => `set the stroke of ${all} beside the sign`]]
    .filter(([letters]) => letters.length).map(([letters, said]) => said(some(letters)));
  const all = [...missing, ...beside, ...apart];
  const what = all.length === 1 ? "it" : all.every((letter) => /\p{L}/u.test(letter)) ? "these letters" : "these signs";
  return `The fonts of this computer ${faults.join(" and ")}, and the film's typefaces do not have ${what}` +
    `${help ? `: install a font that has, such as ${help}, and render again` : ""}.`;
}

// The typefaces of a film's pages (scene.js resolveFonts), and as `stand` the
// families of this computer behind them (stand.js), decided here once for a
// run, before its first page. A film and its stills ask with the same words,
// so they come out alike. `loaded` is loadFilm's, and `stills` says which of the
// two is drawn; what was not to be had is told in `notes`.
async function fontsFor(loaded, { offline = false, stills = false, notes }) {
  const colours = brandColours(loaded.brand);
  const fonts = await resolveFonts({ style: loaded.film.look, font: colours.headingFont || "", bodyFont: colours.bodyFont || "" }, { offline });
  if (fonts.missing.length) notes.push(`Could not be had from Google Fonts, so the look's own typeface stood in: ${[...new Set(fonts.missing)].join(", ")}.`);
  const stand = await standFor(loaded, fonts, { stills });
  if ([stand.missing, stand.beside, stand.apart].some((letters) => letters.length)) notes.push(lettersNote(stand));
  return { ...fonts, stand };
}

// The colour of a picture's first rows (a phone's status bar takes it).
function topColour(file) {
  const p = readPixels(file, 64);
  const rows = Math.max(1, Math.round(p.height * 0.02));
  const sum = [0, 0, 0];
  for (let y = 0; y < rows; y++) for (let x = 0; x < p.width; x++) for (let c = 0; c < 3; c++) sum[c] += p.data[4 * (y * p.width + x) + c];
  return `#${sum.map((v) => Math.round(v / (rows * p.width)).toString(16).padStart(2, "0")).join("")}`;
}

// The kinds of picture, as media.js tells them, that Chrome does not draw,
// and null, one its first bytes do not tell, as a TGA. An SVG it would, but
// not as the JPEG or PNG a page names each picture by. Nor does it draw a JPEG
// with bytes before its own start, as a line end a server's program sent before
// the picture, which ffmpeg reads past.
const UNDRAWN = new Set([null, "tiff_pipe", "svg_pipe"]);
const drawn = (bytes, format) => format !== "jpeg_pipe" || (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff);

// The bytes a page is given for a picture the film names: the file as it is,
// or, when it is of a kind Chrome does not draw (UNDRAWN), which left the
// clip's window empty, or larger than Chrome takes in one file (chrome.js), a
// copy of what the page shows of it, `part(width, height)` ({ x, y, w, h },
// the whole picture when not given), that fits `maxW` x `maxH`, the most the
// page draws it at, and is never larger than the picture, written to `out` (a
// PNG, or a JPEG by its name). A screenshot of 80 MB rendered when pages were opened
// from the disk, and then failed. A copy that is still too large, as one of a
// detailed picture a zoom draws nearly at its own size, is made smaller until
// it fits, its size going with its pixels; `named` says which picture of the
// film's it is, should none fit.
async function pagePicture(file, { maxW, maxH = Infinity, part = null, out, what, named = confine.saidPath(file) }) {
  const format = tellPicture(file);
  const own = UNDRAWN.has(format) ? null : readBytes(file, PAGE_FILE_MAX);
  if (own && drawn(own, format)) return own;
  const info = pictureSize(file);
  const shown = part ? part(info.width, info.height) : { x: 0, y: 0, w: info.width, h: info.height };
  const crop = part ? `crop=${shown.w}:${shown.h}:${shown.x}:${shown.y},` : "";
  let k = Math.min(1, maxW / shown.w, maxH / shown.h);
  for (let tries = 0; tries < 4; tries++) {
    const size = (n) => Math.max(2, 2 * Math.round((n * k) / 2));
    await writePicture([...pictureInput(file), "-vf", `${crop}scale=${size(shown.w)}:${size(shown.h)}:flags=lanczos`, "-frames:v", "1", ...(/\.jpe?g$/i.test(out) ? ["-q:v", "2"] : [])], out, what);
    const bytes = fs.statSync(out).size;
    if (bytes <= PAGE_FILE_MAX) return fs.readFileSync(out);
    // A tenth to spare.
    k *= Math.sqrt((0.9 * PAGE_FILE_MAX) / bytes);
  }
  throw new Error(`${named} is more than the ${PAGE_FILE_MAX / 1048576} MB Chrome takes in one file, even as a smaller copy: give a smaller picture, or a JPEG`);
}

// One clip's page: { html, files, cues, W, H }.
async function buildClip(clip, ctx) {
  const { look, port, fonts, colours, work } = ctx;
  const seconds = clip.render;
  const brandAccent = colours.accent || null;
  for (const file of clip.imageFiles || (clip.imageFile ? [clip.imageFile] : [])) noteFrom(ctx.notes, ctx.homes, file);
  if (clip.undrawn) ctx.notes.push(`clip ${clip.index + 1}, ${clip.undrawn}`);
  if (clip.kind === "scene") {
    const scene = { ...clip.parsed, font: colours.headingFont || "", bodyFont: colours.bodyFont || "" };
    const sceneFonts = scene.type === "code" ? { ...(await resolveFonts({ style: look, font: scene.font, bodyFont: scene.bodyFont, type: "code" })), stand: fonts.stand } : fonts;
    const page = motion.sceneHtml(scene, { fonts: sceneFonts, seconds, icon: iconSvg });
    if (!page) throw new Error(`clip ${clip.index + 1}: the ${scene.type} type has no drawing`);
    return { html: page.html, files: {}, cues: page.cues, W: page.W, H: page.H };
  }
  if (clip.kind === "screen") {
    const info = pictureSize(clip.imageFile);
    const ext = path.extname(clip.imageFile).toLowerCase() === ".png" ? ".png" : ".jpg";
    const soft = path.join(work, `soft-${clip.index}.jpg`);
    const blurred = await run([...pictureInput(clip.imageFile), "-vf", "scale='min(1400,iw)':-2,gblur=sigma=12", "-q:v", "5", ...picture(soft)]);
    if (blurred.short) throw Object.assign(new Error(blurred.short), { short: true });
    // The blurred ground is left out when it could not be made whole.
    const hasSoft = blurred.code === 0 && whole(soft);
    const page = motion.screenHtml({ mode: clip.mode === "zoom" ? "zoom" : "pan", look, port, seconds, accent: brandAccent, brand: colours,
      image: { file: `capture${ext}`, w: info.width, h: info.height }, soft: hasSoft ? "soft.jpg" : null, box: clip.box || null,
      side: clip.side || "center", phone: info.height > info.width, fonts });
    // With a quarter to spare, as the phone's screen below.
    const capture = await pagePicture(clip.imageFile, { maxW: page.drawnW * 1.25, out: path.join(work, `capture-${clip.index}${ext}`), what: `clip ${clip.index + 1}`,
      named: `clips[${clip.index}].image "${confine.said(clip.image)}"` });
    const files = { [`capture${ext}`]: capture, ...(hasSoft ? { "soft.jpg": fs.readFileSync(soft) } : {}) };
    return { html: page.html, files, cues: page.cues, W: page.W, H: page.H };
  }
  if (clip.kind === "shots") {
    const images = clip.imageFiles.map((file, k) => {
      const info = pictureSize(file);
      return { file: `shot-${k}${path.extname(file).toLowerCase() === ".png" ? ".png" : ".jpg"}`, w: info.width, h: info.height, src: file };
    });
    const page = motion.galleryHtml({ look, port, seconds, accent: brandAccent, brand: colours, images, fonts });
    const files = {};
    for (const [k, im] of images.entries()) {
      files[im.file] = await pagePicture(im.src, { maxW: Infinity, maxH: page.drawnH * 1.25, out: path.join(work, `shot-${clip.index}-${k}${path.extname(im.file)}`), what: `clip ${clip.index + 1}`,
        named: `clips[${clip.index}].images[${k}] "${confine.said(clip.images[k])}"` });
    }
    return { html: page.html, files, cues: page.cues, W: page.W, H: page.H };
  }
  if (clip.kind === "phone" || clip.kind === "scroll") {
    const info = pictureSize(clip.imageFile);
    const page = motion.deviceHtml({ mode: clip.kind, look, port, seconds, accent: brandAccent, brand: colours, image: { file: "screen.png", w: info.width, h: info.height },
      top: topColour(clip.imageFile), fonts });
    // The capture cut to what shows and made no larger than the page draws
    // it, with a quarter to spare: a whole page at 2x is tens of megapixels.
    const keepH = Math.min(info.height, Math.ceil(info.height * page.use) + 2);
    const width = 2 * Math.round(Math.min(info.width, Math.ceil(page.drawnW * 1.25)) / 2);
    const prepared = path.join(work, `device-${clip.index}.png`);
    await writePicture([...pictureInput(clip.imageFile), "-vf", `crop=${info.width}:${keepH}:0:0,scale=${width}:-2:flags=lanczos`, "-frames:v", "1"], prepared, `clip ${clip.index + 1}`);
    return { html: page.html, files: { "screen.png": fs.readFileSync(prepared) }, cues: page.cues, W: page.W, H: page.H };
  }
  // The logo close.
  const markFile = path.join(work, `mark-${clip.index}.png`);
  const mark = await markFor({ logoFile: clip.logoFile, iconFile: clip.iconFile, brand: ctx.brand, out: markFile, portrait: port, notes: ctx.notes, homes: ctx.homes, what: "The logo close" });
  if (!mark.file) throw new Error(`clip ${clip.index + 1}: no logo could close the film: ${mark.refused.join("; ")}`);
  const page = motion.logoHtml({ style: look, portrait: port, brand: colours, mark: { file: "mark.png", w: mark.w, h: mark.h, icon: Boolean(mark.icon), light: mark.light },
    ground: mark.ground, site: clip.site || "", lang: ctx.lang }, { fonts, seconds, icon: iconSvg });
  return { html: page.html, files: { "mark.png": fs.readFileSync(markFile) }, cues: page.cues, W: page.W, H: page.H };
}

// The mark a close or a still shows: the capture asked for, else the brand's
// other logo captures, else its app icon. A capture that cannot close (cut
// off, too small, not a logo) is passed over with a note. Returns the
// prepared mark ({ file, w, h, ground, icon, light }), or { refused } when none
// would do. A failure that is not the capture's (a full disk where the mark
// is written, an ffmpeg the system stopped) fails the run instead: it says
// nothing about the capture, and passed over for it, the film closed on
// another logo.
async function markFor({ logoFile = null, iconFile = null, brand = null, out, portrait = false, notes = [], homes = null, what }) {
  const tries = iconFile ? [{ icon: iconFile }] : [...(logoFile ? [{ logo: logoFile }] : []),
    ...(brand ? brand.logos.map((l) => ({ logo: l.file })).filter((t) => t.logo !== logoFile) : []),
    ...(brand && brand.appIcon ? [{ icon: brand.appIcon.file }] : [])];
  const refused = [];
  for (const t of tries) {
    try {
      const mark = t.icon ? await prepareIcon(t.icon, out) : await prepareLogo(t.logo, out, { portrait });
      if (refused.length) notes.push(`${what} uses ${confine.said(path.basename(t.icon || t.logo))}: ${refused.join("; ")}.`);
      noteFrom(notes, homes, t.icon || t.logo);
      return mark;
    } catch (err) {
      if (!err.refused) throw err;
      refused.push(`${confine.said(path.basename(t.icon || t.logo))} was passed over (${err.message})`);
    }
  }
  return { file: null, refused };
}

// The threads libx264 is given, in a clip's encoder and in the join, and
// the join's decoders: one and a half for each processor, as libx264 takes
// by itself, shared by the clips that render at once, and from 2 to 6, the
// 6 it takes on a machine of four. Left to choose, it takes them for every
// processor it sees, and its memory grows with them: a clip's encoder held
// about 1 GB on a machine of 24 and 410 MB with 6 threads, and two clips at
// once ran a container of 2 GB out of memory there.
function threadsFor(jobs) {
  return Math.max(2, Math.min(6, Math.floor((1.5 * os.availableParallelism()) / jobs)));
}

// Runs tasks with at most `jobs` at once.
async function pool(items, jobs, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, items.length)) }, worker));
  return results;
}

// The kinds of file the film is written as without a try first: H.264 and
// AAC with faststart, as the last ffmpeg call writes them.
const FILM_KINDS = new Set([".mp4", ".m4v", ".mov", ".mkv"]);
// The kinds of one file that holds a film, the others tried first (below).
// A name of another kind is refused by its name before any work: ffmpeg
// writes .m3u8 as an HLS playlist with its segments beside it, .mpd as a
// DASH manifest with its chunks, and a picture's kind as one picture, and
// launch-film's verify found a film.m3u8 said to be "Rendered 6.0 s" while
// the segments it names were gone with the run's own files.
const ONE_FILE = new Set([...FILM_KINDS, ".webm", ".avi", ".ts", ".m2ts", ".mts", ".flv", ".f4v", ".3gp", ".3g2", ".nut", ".mxf", ".mpg", ".mpeg", ".ogv", ".wmv", ".asf"]);

// Why the film `out`, --output's whole path, cannot be written by its name
// alone, or null: one of launch-film's own, a name with no extension, or
// one of a kind that is no one file of a film. The command line and the
// parameters are refused so before any work (bin/launch-film.js, build),
// a --params-once file left as it was with them. A folder's name has no
// extension as a rule, and nothing is looked at here, so the words fit one.
function outputNamed(out) {
  const named = `--output ${confine.saidPath(out)}`;
  if (path.basename(out).startsWith(".launch-film-")) return `${named}: a name that starts with .launch-film- is one of launch-film's own: give another`;
  const kind = path.extname(out).toLowerCase();
  if (!kind) {
    const name = confine.said(path.basename(out) || out);
    return `${named} has no extension, so ffmpeg cannot tell what kind of file to write: give a name that ends in .mp4, as ${path.join(name, "film.mp4")} where ${name} is a folder`;
  }
  if (!ONE_FILE.has(kind)) return `${named}: ${confine.said(kind)} is no kind of film file launch-film writes as one file, as a playlist with its segments or a picture is not: give a name that ends in .mp4, .mov or .mkv`;
  return null;
}

// Why the film cannot be written to `out` (--output when `given`), or null.
// Read before anything renders: the name was first used once every clip had
// rendered, and the run failed then. Another kind of file than FILM_KINDS is
// tried on a frame of nothing, in the film's own codecs, so a kind ffmpeg
// writes them in is taken and one it does not (.webm) refused. The kind is
// blamed only when ffmpeg refused the try itself and then writes the same
// frame as an .mp4: an ffmpeg that cannot be started, that a signal ended,
// or that cannot write the .mp4 either (a build without libx264) says
// nothing about the kind, so the render goes on and fails in its own words,
// as it does with a film.mp4.
async function outputProblem(out, given) {
  const named = given ? `--output ${confine.saidPath(out)}` : confine.saidPath(out);
  const unnamed = given && outputNamed(out);
  if (unnamed) return unnamed;
  let folder = false;
  try {
    folder = fs.statSync(out).isDirectory();
  } catch {
    // Not there yet, as a new film is not.
  }
  if (folder) return given ? `${named} is a folder: give the film's file in it, such as ${confine.saidPath(path.join(out, "film.mp4"))}` : `${named} is a folder, where the film goes: move it, or give --output another file`;
  const kind = path.extname(out).toLowerCase();
  if (FILM_KINDS.has(kind)) return null;
  const work = tempDir("launch-film-work-");
  const write = (name) => run(["-f", "lavfi", "-i", "color=c=black:s=16x16:r=25", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-frames:v", "1", "-t", "0.04",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", ...AAC, "-movflags", "+faststart", path.join(work, name)]);
  try {
    // ffmpeg's own refusal is an exit code above 0: run() gives -1 for one
    // that could not be started, and a signal leaves the code null.
    const tried = await write(`film${kind}`);
    if (!(tried.code > 0)) return null;
    const mp4 = await write("film.mp4");
    return mp4.code === 0 ? `${named}: ffmpeg cannot write the film as a ${kind} file (H.264 video and AAC sound): give a name that ends in .mp4, .mov or .mkv` : null;
  } finally {
    release(work);
  }
}

// The joined clips (`video`) and the film's sound (`wav`) written as the
// film `out`, `seconds` long, at LUFS with its true peak at TRUE_PEAK or
// under (above). `tries(n)` names the file the nth encode is written to:
// the one kept is renamed to `out`, and the others are removed as soon as a
// better one is made. Returns the level the film measures, { integrated,
// truePeak }.
async function addSound({ video, wav, out, seconds, tries }) {
  // Silence measures no level, and its gain stays at 0.
  const measured = await loudnormPass(wav, LOUDNORM);
  const fits = (level) => level.truePeak <= TRUE_PEAK;
  const off = (level) => Math.abs(level.integrated - LUFS);
  // Of two encodes, one at TRUE_PEAK or under is the better, then the one
  // nearer LUFS; of two that pass TRUE_PEAK, the one that passes it less.
  const better = (a, b) => !b || (fits(a) !== fits(b) ? fits(a) : fits(a) ? off(a) < off(b) : a.truePeak < b.truePeak);
  let gain = measured ? Math.max(-GAIN_MAX, Math.min(GAIN_MAX, LUFS - measured.integrated)) : 0;
  let ceiling = CEILING;
  let best = null;
  let last = null;
  for (let n = 0; n < TRIES; n++) {
    const file = tries(n);
    const limiter = `aformat=channel_layouts=stereo,aresample=192000,alimiter=limit=${(10 ** (ceiling / 20)).toFixed(4)}:attack=1:release=50:level=false,aresample=48000`;
    try {
      await mustRun(["-f", "mov", "-i", video, "-f", "wav", "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-af", `volume=${gain.toFixed(2)}dB,${limiter}`,
        ...AAC, "-b:a", "192k", "-ar", "48000", "-t", seconds.toFixed(3), "-movflags", "+faststart", file], "adding the sound");
    } catch (err) {
      // An encode is named as the film it would become: its own name is a
      // work file's, which goes with the part folder.
      err.message = err.message.split(file).join(out);
      throw err;
    }
    const level = await levelOf(file);
    // Silence is kept as it is: no gain makes it louder.
    if (!(level.integrated > -70) || !(level.truePeak > -Infinity)) {
      if (best) fs.rmSync(best.file, { force: true });
      best = { file, level };
      break;
    }
    if (better(level, best && best.level)) {
      if (best) fs.rmSync(best.file, { force: true });
      best = { file, level };
    } else fs.rmSync(file, { force: true });
    if (fits(level) && off(level) <= 0.2) break;
    // The limiter takes a part of what a gain adds, so the next gain goes by
    // how far the last one moved the loudness, while the ceiling stayed.
    let slope = 1;
    if (last && last.ceiling === ceiling && Math.abs(gain - last.gain) >= 0.1) slope = Math.min(1, Math.max(0.25, (level.integrated - last.integrated) / (gain - last.gain)));
    last = { gain, ceiling, integrated: level.integrated };
    // A fifth of a dB to spare, as the encoder's lift varies a little from
    // one encode to the next.
    if (level.truePeak > TRUE_PEAK - 0.2) ceiling = Math.max(-12, ceiling - (level.truePeak - (TRUE_PEAK - 0.2)));
    gain = Math.max(-GAIN_MAX, Math.min(GAIN_MAX, gain + Math.max(-12, Math.min(12, (LUFS - level.integrated) / slope))));
    // A sound whose loudness no gain moves, as clicks the limiter holds at
    // its ceiling, is as loud as it gets once the gain is at its end.
    if (gain === last.gain && ceiling === last.ceiling) break;
  }
  still(out);
  fs.renameSync(best.file, out);
  return best.level;
}

// The name of the timeline written next to the film `out`.
const timelineOf = (out) => path.basename(out).replace(/\.mp4$/i, "") + ".timeline.json";

// Renders film.json to an MP4. Returns { output, seconds, clips, notes }.
// `kit` is the folder of the kit --brand named, in a run that planned the film
// too (homesOf).
async function renderFilm(file, { output = null, jobs = 2, log = () => {}, keep = false, offline = false, kit = null } = {}) {
  const out = path.resolve(output || path.join(path.dirname(path.resolve(file)), "film.mp4"));
  const unfit = await outputProblem(out, Boolean(output));
  if (unfit) throw new Error(unfit);
  const loaded = loadFilm(file);
  if (loaded.problems.length) throw Object.assign(new Error(`film.json has problems:\n  - ${loaded.problems.join("\n  - ")}`), { lines: ["film.json has problems:", ...loaded.problems.map((problem) => `  - ${problem}`)] });
  const { track, problems } = await checkMusic(loaded);
  if (problems.length) throw Object.assign(new Error(`film.json has problems:\n  - ${problems.join("\n  - ")}`), { lines: ["film.json has problems:", ...problems.map((problem) => `  - ${problem}`)] });
  // An earlier film or timeline the commit would not replace is refused
  // now, not once every clip has rendered (out.js heldBack).
  const held = heldBackIn(path.dirname(out), [path.basename(out), timelineOf(out)]);
  if (held) throw new Error(held);
  // The clips are made in a work folder outside the film's folder; the film
  // and its timeline go in next to film.json only once both are whole. The
  // run is begun here, so a stop while the clips render says which folder
  // it left as it was.
  return within(path.dirname(out), (job) => renderInto(job, file, loaded, { out, track, jobs, log, keep, offline, kit }), { files: [file], byFile: path.basename(out) });
}

async function renderInto(job, file, loaded, { out, track, jobs, log, keep, offline, kit }) {
  const { film, dir, brand, clips, music } = loaded;
  const look = film.look;
  const port = film.aspect === "9:16";
  const colours = brandColours(brand);
  const work = keep ? fs.mkdtempSync(path.join(os.tmpdir(), "launch-film-work-")) : tempDir("launch-film-work-");
  const notes = [...(brand ? brand.notes : [])];
  const homes = homesOf(dir, kit);
  try {
    const fonts = await fontsFor(loaded, { offline, notes });
    // Every clip but the last runs on under the next one's crossfade.
    let at = 0;
    clips.forEach((c, i) => {
      c.start = at;
      c.render = c.seconds + (i < clips.length - 1 ? FADE : 0);
      at += c.seconds;
    });
    const total = at;
    const ctx = { look, port, fonts, colours, work, lang: film.lang || "", brand, notes, homes };
    const threads = threadsFor(Math.min(jobs, clips.length));
    let done = 0;
    const rendered = await pool(clips, jobs, async (clip) => {
      const page = await buildClip(clip, ctx);
      const mp4 = path.join(work, `clip-${String(clip.index).padStart(2, "0")}.mp4`);
      const started = Date.now();
      // A failure says which clip it stopped, as ffmpeg's and Chrome's own
      // words do not, and a Chrome too slow to answer or short of memory,
      // when more than one clip renders at once (pool), that one at a time
      // eases the machine. A system short of file descriptors or processes
      // is no clip's.
      const r = await renderPage({ html: page.html, files: page.files, output: mp4, seconds: clip.render, W: page.W, H: page.H, fps: FPS, threads })
        .catch((err) => Promise.reject(err.short ? err : new Error(`rendering clip ${clip.index + 1}: ${err.message}${(err.slow || err.memory) && Math.min(jobs, clips.length) > 1 ? ", or with --jobs 1 to render one clip at a time" : ""}`)));
      done++;
      log(`clip ${clip.index + 1}/${clips.length} (${clip.kind}${clip.parsed ? ` ${clip.parsed.type}` : ""}, ${clip.seconds.toFixed(1)} s) rendered in ${((Date.now() - started) / 1000).toFixed(1)} s [${done}/${clips.length}]\n`);
      if (r.errors.length) notes.push(`clip ${clip.index + 1}: the page reported ${r.errors.slice(0, 2).join("; ")}`);
      if (r.failedFonts.length) notes.push(`clip ${clip.index + 1}: fonts failed to load: ${r.failedFonts.join(", ")}`);
      return { mp4, cues: page.cues.map((cue) => ({ ...cue, at: clip.start + cue.at })) };
    });
    // The clips joined: each crossfade starts on its clip's first frame. The
    // join runs alone, and each clip it reads is decoded with as many
    // threads as it is encoded with.
    const video = path.join(work, "video.mp4");
    const alone = String(threadsFor(1));
    const inputs = rendered.flatMap((r) => ["-threads", alone, "-f", "mov", "-i", r.mp4]);
    let graph = "";
    let last = "[0:v]";
    for (let i = 1; i < clips.length; i++) {
      const label = i === clips.length - 1 ? "[v]" : `[x${i}]`;
      graph += `${last}[${i}:v]xfade=transition=fade:duration=${FADE}:offset=${clips[i].start.toFixed(3)}${label};`;
      last = label;
    }
    const map = clips.length > 1 ? ["-filter_complex", graph.replace(/;$/, ""), "-map", "[v]"] : ["-map", "0:v"];
    await mustRun([...inputs, ...map, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-threads", alone, "-pix_fmt", "yuv420p", "-r", String(FPS),
      "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-t", total.toFixed(3), "-movflags", "+faststart", video], "joining the clips");
    // The sound: the bed for these cuts, or the user's own track in its
    // place, and every clip's effects.
    const cues = film.sfx === false ? [] : rendered.flatMap((r) => r.cues);
    if (track) notes.push(trackNote(track, total));
    if (track) noteFrom(notes, homes, music.track);
    const bed = film.music === false ? null : track ? audio.trackBus({ left: track.left, right: track.right, seconds: total, gain: audio.trackGain(track) })
      : audio.music({ look, seconds: total, cuts: clips.map((c) => c.start), seed: clips.length }).bus;
    const wav = path.join(work, "sound.wav");
    audio.writeWav(wav, audio.mixFilm({ seconds: total, music: bed, cues, musicGain: film.music && film.music.volume !== undefined ? Number(film.music.volume) : 0.55 }));
    const timeline = { film: path.relative(path.dirname(out), path.resolve(file)), seconds: +total.toFixed(3), look,
      clips: clips.map((c) => ({ index: c.index + 1, kind: c.kind, type: c.parsed ? c.parsed.type : undefined, start: +c.start.toFixed(3), seconds: +c.seconds.toFixed(3) })) };
    // Each encode is made in the part folder, under a name no output can
    // have (out.js), so what is not kept goes with it.
    await addSound({ video, wav, out: job.out(path.basename(out)), seconds: total, tries: (n) => path.join(job.part, `.launch-film-sound-${n}${path.extname(out)}`) });
    save(job.out(timelineOf(out)), toJson(timeline, 2) + "\n");
    return { output: out, seconds: total, clips: timeline.clips, notes };
  } finally {
    if (!keep) release(work);
    else log(`work files kept in ${work}\n`);
  }
}

module.exports = { loadFilm, filmText, checkMusic, musicfitRun, trackNote, renderFilm, outputNamed, timelineOf, addSound, fontsFor, buildClip, markFor, homesOf, noteFrom, brandColours, pagePicture, threadsFor, FPS, FADE };
