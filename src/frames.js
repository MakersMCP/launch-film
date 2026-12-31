"use strict";
// ─── frames ────────────────────────────────────────────────────────────────
// Stills of a finished film, for looking at before it is handed over, and
// the cuts they are taken around. The cuts come from the timeline the render
// writes next to the film (exact), from a list given, or from the picture
// itself: a frame far more unlike the one before than the frames around it
// is a hard cut, and a picture that starts to change after it stood still
// is a soft change (a crossfade, or something that starts to move). The
// frames command saves two stills a shot and a contact sheet; check uses the
// same cuts and sheet.

const fs = require("fs");
const path = require("path");
const { openFilm, asItLies, writePicture, writePictures, mustRun, probe, opening, lastPacket, noFilm, readPixels, writePng } = require("./ffmpeg");
const draw = require("./draw");
const { saidPath } = require("./confine");
const { within, reason } = require("./out");
const { filmRefused } = require("./media");
const { readDoc, readGiven } = require("./doc");
const { whereItBreaks } = require("./json");
const { cut } = require("./params");

// The largest timeline read beside a film, 1 MB (doc.js). launch-film's
// render writes it (film.js, renderInto): the path of film.json from the
// film's folder, and an entry for each clip, of which a film has 45 at the
// most, as it lasts 90 s at the most and each clip 2 s or more, a few
// kilobytes in all.
const TIMELINE_MOST = 1024 * 1024;

// The largest file of cuts read (--cuts), 1 MB: a launch-film timeline, as
// above, or the seconds or frames of the cuts written out, of which one cut
// a second for an hour comes to about 30 KB.
const CUTS_MOST = 1024 * 1024;

// A path as one value inside an ffmpeg filter graph. ffmpeg unquotes the
// graph twice: once to split it into filters, where '...' is taken as it is
// and \ outside quotes escapes the next character, and once more to split
// each filter's options at ':', with the same rules. So the path's \, ' and
// : are escaped for the second, and the whole is quoted for the first, each
// ' in it closing the quote, coming in escaped and opening it again. On
// Windows, where \ divides a path, / serves as well.
function filterPath(p) {
  const s = process.platform === "win32" ? String(p).replace(/\\/g, "/") : String(p);
  return `'${s.replace(/[\\':]/g, (c) => `\\${c}`).replace(/'/g, "'\\''")}'`;
}

// The clips launch-film's render listed next to the film, or null: for no
// timeline there, or one that is no JSON, and so for one that is no file,
// as a pipe or a device, or that is larger than TIMELINE_MOST, passed over
// unread (doc.js).
function readTimeline(film) {
  try {
    const t = JSON.parse(readDoc(film.replace(/\.mp4$/i, "") + ".timeline.json", TIMELINE_MOST));
    return Array.isArray(t.clips) && t.clips.length ? t.clips : null;
  } catch {
    return null;
  }
}

// Stretches that touch or nearly touch, made one.
function joinStretches(list, gap = 0.05) {
  const out = [];
  for (const s of [...list].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && s.from <= last.to + gap) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out.map((s) => ({ from: +s.from.toFixed(3), to: +s.to.toFixed(3), seconds: +(s.to - s.from).toFixed(3) }));
}

// One pass over the picture, made small: each frame's difference from the
// one before (scdet's score and mean difference), and the stretches
// blackdetect and freezedetect find. `work` is a folder for the pass's
// notes, which ffmpeg, started in it, writes by their name alone: the
// folder is in the folder the user gave, whose path stands in no filter
// graph (ffmpeg.js run). The film is named by its whole path. A frame can hold
// words of its own, as the EXIF of a Motion JPEG's does, which the notes list
// among the filters' own, a line break in one and all: they are taken off
// first.
async function scanVideo(film, { work, duration, turned = true }) {
  const name = `.scan-video-${process.pid}.txt`;
  const notes = path.join(work, name);
  try {
    await mustRun([...openFilm(path.resolve(film), turned), "-an", "-vf",
      `metadata=mode=delete,scale=320:-2,scdet=threshold=100,blackdetect=d=0.04:pix_th=0.10:pic_th=0.98,freezedetect=n=-60dB:d=0.5,metadata=mode=print:file=${filterPath(name)}`,
      "-f", "null", "-"], "reading the picture", { cwd: work });
    const frames = [];
    const black = [];
    const frozen = [];
    let cur = null;
    let blackFrom = null;
    let freezeFrom = null;
    for (const line of fs.readFileSync(notes, "utf8").split("\n")) {
      const f = /^frame:\d+\s+pts:\S+\s+pts_time:(\S+)/.exec(line);
      if (f) {
        cur = { t: Number(f[1]), score: 0, mafd: 0 };
        frames.push(cur);
        continue;
      }
      const m = /^lavfi\.([\w.]+)=(\S+)/.exec(line);
      if (!m || !cur) continue;
      const v = Number(m[2]);
      if (m[1] === "scd.score") cur.score = v;
      else if (m[1] === "scd.mafd") cur.mafd = v;
      else if (m[1] === "black_start") blackFrom = v;
      else if (m[1] === "black_end") {
        black.push({ from: blackFrom === null ? 0 : blackFrom, to: v });
        blackFrom = null;
      } else if (m[1] === "freezedetect.freeze_start") freezeFrom = v;
      else if (m[1] === "freezedetect.freeze_end") {
        frozen.push({ from: freezeFrom === null ? 0 : freezeFrom, to: v });
        freezeFrom = null;
      }
    }
    // A stretch still open at the end runs to the end.
    if (blackFrom !== null) black.push({ from: blackFrom, to: duration });
    if (freezeFrom !== null) frozen.push({ from: freezeFrom, to: duration });
    return { frames, black: joinStretches(black), frozen: joinStretches(frozen) };
  } finally {
    fs.rmSync(notes, { force: true });
  }
}

// Hard cuts and soft changes in the frames' differences. A hard cut scores
// 10 or more on scdet's scale and three times its neighbours; a soft change
// starts after three frames that stood still, and keeps changing for the
// next ten.
function detectCuts(frames) {
  const found = [];
  const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : 0);
  for (let i = 1; i < frames.length; i++) {
    const s = frames[i].score;
    if (s < 10) continue;
    const around = [...frames.slice(Math.max(1, i - 4), i), ...frames.slice(i + 1, i + 5)].map((f) => f.score);
    if (s >= 3 * Math.max(0.3, median(around))) found.push({ at: frames[i].t, hard: true, score: +s.toFixed(1) });
  }
  const still = (f) => f.mafd < 0.15;
  for (let i = 3; i < frames.length; i++) {
    if (still(frames[i]) || !still(frames[i - 1]) || !still(frames[i - 2]) || !still(frames[i - 3])) continue;
    const next = frames.slice(i, i + 10).map((f) => f.mafd);
    const early = next.slice(0, 6);
    if (early.reduce((a, b) => a + b, 0) / early.length >= 0.4 && next.reduce((a, b) => a + b, 0) >= 4) found.push({ at: frames[i].t, hard: false, score: +next[0].toFixed(2) });
  }
  found.sort((a, b) => a.at - b.at);
  const out = [];
  for (const c of found) {
    const near = out.find((o) => Math.abs(o.at - c.at) < (o.hard && c.hard ? 0.25 : 0.5));
    if (!near) out.push(c);
    else if (c.hard && (!near.hard || c.score > near.score)) Object.assign(near, c);
  }
  return out;
}

// Cuts given by hand: seconds as "3.2,7.5", or a JSON file holding seconds
// ([3.2, 7.5]), frames ({ "fps": 30, "cuts": [96, 225] }) or a launch-film
// timeline ({ "clips": [{ "start": 3.2 }] }). A regular file by that name,
// links followed, is read as such a file, and the text is read as seconds
// otherwise, also where a pipe or a folder has that name, as 0.3.4 read it
// and makersmcp's kit file says (check_video's cuts, readsFirst "file").
// The file is read only up to CUTS_MOST, and one that is no file by the
// time it is opened, as a pipe put in its place, is refused as what it is
// (doc.js). A list of numbers, as the parameters can give it, is seconds,
// never a file, each a finite number of 0 or more (bin/launch-film.js,
// build).
function givenCuts(given) {
  if (Array.isArray(given)) return given;
  const text = String(given);
  if (fs.existsSync(text) && fs.statSync(text).isFile()) {
    // A file that is no JSON is told of by where it breaks, quoting none of
    // it: JSON.parse's own words quote the text there, so a file of cuts
    // that held a token printed "token=SECRE" (kit lessons 3.25).
    let raw;
    let read = null;
    try {
      read = readGiven(text, CUTS_MOST);
      raw = JSON.parse(read);
    } catch (err) {
      throw new Error(err.refused ? err.message : read === null ? `${saidPath(text)} could not be read as JSON: ${reason(err)}` : `${saidPath(text)} is not JSON: ${whereItBreaks(read)}`);
    }
    let seconds = null;
    if (Array.isArray(raw)) seconds = raw.map(Number);
    else if (raw && Array.isArray(raw.clips)) seconds = raw.clips.map((c) => Number(c && c.start));
    else if (raw && Array.isArray(raw.cuts) && Number(raw.fps) > 0) seconds = raw.cuts.map((f) => Number(f) / Number(raw.fps));
    if (!seconds || seconds.some((s) => !Number.isFinite(s) || s < 0)) throw new Error(`${saidPath(text)} holds no cuts: give seconds, { "fps", "cuts" } in frames, or a launch-film timeline`);
    return seconds;
  }
  const seconds = text.split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  if (!seconds.length || seconds.some((s) => !Number.isFinite(s) || s < 0)) {
    let code = null;
    try {
      fs.statSync(text);
    } catch (err) {
      code = err.code;
    }
    throw new Error(`--cuts "${cut(saidPath(text))}" is not a list of seconds${code === "ENAMETOOLONG" ? ", and as a file's path it is longer than the system takes: give seconds such as 3.2,7.5, or a file with a shorter path" : " or a file"}`);
  }
  return seconds;
}

// The film's cuts, the first at 0: [{ at, hard, source, label }]. source is
// "timeline", "given" or "picture"; only the picture's soft changes are
// unsure (hard: false).
async function findCuts(film, { info, work, scan = null, given = null }) {
  const clips = given ? null : readTimeline(film);
  let cuts;
  let source;
  if (given) {
    source = "given";
    cuts = givenCuts(given).map((at) => ({ at, hard: true, source, label: "" }));
  } else if (clips) {
    source = "timeline";
    cuts = clips.map((c) => ({ at: Number(c.start) || 0, hard: true, source, label: [c.kind, c.type].filter(Boolean).join(" ") }));
  } else {
    source = "picture";
    const frames = (scan || (await scanVideo(film, { work, duration: info.duration, turned: info.turned }))).frames;
    cuts = detectCuts(frames).map((c) => ({ ...c, source, label: c.hard ? "" : "soft" }));
  }
  cuts = cuts.filter((c) => c.at < stillSpan(info).end - 0.05).sort((a, b) => a.at - b.at);
  if (!cuts.length || cuts[0].at > 0.05) cuts.unshift({ at: 0, hard: true, source, label: "" });
  cuts.forEach((c, i) => {
    c.index = i + 1;
    c.at = +c.at.toFixed(3);
  });
  return { cuts, source };
}

// How much of a film its stills are taken from: `end`, where its picture
// ends when that is more than a frame before the film's end (its sound runs
// on), else the film's length, and `last`, the start of its picture's last
// frame, the latest moment a still can be taken at. A still asked for past
// the picture found no frame: ffmpeg 4.4 wrote nothing and ended well, and
// newer builds failed.
function stillSpan(info) {
  const frame = 1 / (info.fps || 25);
  const picture = info.picture || info.duration;
  const end = picture < info.duration - frame ? picture : info.duration;
  return { end, last: Math.max(0, Math.min(end, picture) - frame) };
}

// The shots between the cuts: [{ index, start, seconds, label }].
const shotsOf = (cuts, duration) => cuts.map((c, i) => ({ index: c.index, start: c.at, seconds: (i + 1 < cuts.length ? cuts[i + 1].at : duration) - c.at, label: c.label, hard: c.hard }));

// A shot's settled moment: once its entrance has played.
const settled = (shot) => shot.start + Math.min(shot.seconds * 0.55, 2.4);

// The kinds of film with no list of where their key frames lie. ffmpeg's seek
// in one goes by its clock alone, to a place between two key frames, and draws
// from there on: up to 0.4.1 a still of an MPEG-TS, an MPEG-PS or a WTV could be
// the picture of a later moment or a broken one, with nothing said, or there was
// none, as in a film of ten seconds from x264, which has one key frame. So its
// stills are taken in one read from its start, AT_ONCE of them at a time.
const UNLISTED = new Set(["mpegts", "mpeg", "wtv"]);
const AT_ONCE = 16;

// Saves a frame at each moment, none past `last` (stillSpan): [{ at, name }]
// in, [{ file, at, label }] out.
async function grabFrames(film, moments, dir, { last, ext = "jpg", turned = true }) {
  const stills = moments.map((m) => {
    const at = Math.max(0, Math.min(last, m.at));
    return { file: path.join(dir, `${m.name}.${ext}`), at: +at.toFixed(2), label: m.label || "", seek: ["-ss", at.toFixed(3)], none: `${saidPath(film)} has no picture at ${at.toFixed(2)} s` };
  });
  const open = openFilm(film, turned);
  const one = (...more) => {
    const filters = [...asItLies(turned), ...more].join(",");
    return [...(filters ? ["-vf", filters] : []), "-frames:v", "1", "-q:v", "3"];
  };
  const read = (some, ...more) => writePictures(open, some.map(({ file, seek, none }) => ({ file, none, args: [...seek, ...one(...more)] })), "saving a still");
  if (UNLISTED.has(open[open.indexOf("-f") + 1])) {
    for (let i = 0; i < stills.length; i += AT_ONCE) await read(stills.slice(i, i + AT_ONCE));
  } else {
    for (const s of stills) {
      try {
        await writePicture([...s.seek, ...open, ...one()], s.file, "saving a still", { none: s.none });
      } catch (err) {
        // A film of another kind can have a list with one key frame in it, or
        // none, as a RealMedia: read from its start it has the picture. So has
        // one whose last picture came before that moment and stands past it, by
        // the length the file gives it, as the last screen of a recording does:
        // that one then goes on without end.
        if (!err.none) throw err;
        // ffprobe before version 7 can give that one a step alone, so a film that holds all
        // of its frames is taken at the length it states.
        const { start, end, all } = lastPacket(film, opening(film));
        const { picture, duration } = probe(film);
        await read([s], ...(s.at < (all ? Math.min(picture, duration) : end - start) ? ["tpad=stop=-1:stop_mode=clone"] : []));
      }
    }
  }
  return stills.map(({ file, at, label }) => ({ file, at, label }));
}

// A contact sheet: the stills four a row, each with its number, time and
// label under it, a title over them all. Written as PNG or JPEG by the file's
// extension.
async function contactSheet(stills, file, { title = "", cols = 4 } = {}) {
  const pics = stills.map((s) => readPixels(s.file, 480));
  const tileW = Math.max(...pics.map((p) => p.width));
  const tileH = Math.max(...pics.map((p) => p.height));
  const pad = 12;
  const label = 30;
  const head = title ? 44 : pad;
  const rows = Math.ceil(stills.length / cols);
  const width = pad + Math.min(cols, stills.length) * (tileW + pad);
  const height = head + rows * (tileH + label + pad);
  const c = draw.canvas(width, height, "#15171C");
  if (title) draw.text(c, pad, 15, title, "#E8EAF0", 2);
  stills.forEach((s, i) => {
    const x = pad + (i % cols) * (tileW + pad);
    const y = head + Math.floor(i / cols) * (tileH + label + pad);
    const p = pics[i];
    draw.rect(c, x, y, tileW, tileH, "#000000");
    draw.blit(c, p, x + Math.round((tileW - p.width) / 2), y + Math.round((tileH - p.height) / 2));
    const n = draw.text(c, x, y + tileH + 9, `${s.number || i + 1}`, "#FFFFFF", 2);
    const t = draw.text(c, x + n + 14, y + tileH + 9, `${s.at.toFixed(2)} S`, "#AEB4C4", 2);
    // The label is cut to the tile's width.
    const room = Math.floor((tileW - n - t - 28 + 2) / 12);
    const words = String(s.label || "");
    if (words && room > 2) draw.text(c, x + n + t + 28, y + tileH + 9, words.length > room ? `${words.slice(0, room - 1)}.` : words, s.labelColour || "#7D8494", 2);
  });
  await writePng(file, c);
  return file;
}

// The files frames saves of a film of `shots` shots, more than one, as every
// film launch-film plans is: its contact sheet and two stills a shot, what it
// replaces in a frames folder there. Without `shots`, the sheet alone: the
// one-go film knows how many clips its film has only once its plan is made.
function framesMade(shots = 0) {
  const names = ["sheet.jpg"];
  for (let i = 1; i <= shots; i++) names.push(`clip-${i}-a.jpg`, `clip-${i}-b.jpg`);
  return names;
}

// The frames command: two stills a shot (once its entrance has played, and
// near its end) and a contact sheet of them all. A film with one shot gets
// twelve stills spread evenly. They take the place of the earlier ones of
// the same names once all are made (out.js).
async function saveFrames(file, { out = null } = {}) {
  const film = path.resolve(file);
  // What it is, by its own first bytes, as check tells it (media.js).
  const refused = filmRefused(film, file);
  if (refused) throw new Error(refused);
  const info = probe(film);
  if (!info.duration) throw new Error(noFilm(file, info));
  const dir = path.resolve(out || path.join(path.dirname(film), "frames"));
  return within(dir, async (run) => {
    const { cuts } = await findCuts(film, { info, work: run.part });
    const span = stillSpan(info);
    const moments = [];
    if (cuts.length > 1) {
      for (const s of shotsOf(cuts, span.end)) {
        moments.push({ at: settled(s), name: `clip-${s.index}-a`, label: s.label });
        moments.push({ at: s.start + s.seconds - 0.3, name: `clip-${s.index}-b`, label: s.label });
      }
    } else {
      for (let i = 0; i < 12; i++) moments.push({ at: ((i + 0.5) * span.end) / 12, name: `still-${i + 1}` });
    }
    const stills = await grabFrames(film, moments, run.part, { last: span.last, turned: info.turned });
    for (const s of stills) run.out(path.basename(s.file));
    stills.forEach((s, i) => (s.number = cuts.length > 1 ? `${Math.floor(i / 2) + 1}${i % 2 ? "B" : "A"}` : `${i + 1}`));
    await contactSheet(stills, run.out("sheet.jpg"), { title: `${path.basename(film)}  ${info.duration.toFixed(2)} S  ${info.width}X${info.height}` });
    // Where they are once the run has ended.
    for (const s of stills) s.file = path.join(dir, path.basename(s.file));
    return { dir, stills, sheet: path.join(dir, "sheet.jpg"), cuts };
  }, { files: [film] });
}

module.exports = { saveFrames, framesMade, scanVideo, detectCuts, findCuts, givenCuts, stillSpan, shotsOf, settled, grabFrames, contactSheet, readTimeline, joinStretches, filterPath, CUTS_MOST };
