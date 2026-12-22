"use strict";
// ─── cues ──────────────────────────────────────────────────────────────────
// A track's beats as frame numbers, in cues.json: written by a tool that
// fits music to a cut (musicfit) or by hand, and read by check to see
// whether the film's cuts land on the beat. Every number is a whole frame
// at `fps`, and frame 0 is the first frame of the film and of the track:
//
//   { "fps": 30, "beats": [0, 15, 30, 45], "bars": [0, 60, 120],
//     "hits": [825], "frames": 960, "bpm": 120 }
//
// fps and beats are needed. bars (each bar's first beat), hits (accents an
// edit should land on, such as the drop), seams (where a fit joined the
// track's parts), frames (the track's length) and bpm are optional. Other
// keys are left alone, so a tool can add its own.
//
// A track with no steady beat has none to cut on: musicfit 0.3.0 then
// writes beats and bars as empty lists, joins the track's parts with
// one-second crossfades where they sound alike and has the edit timed by
// the hits and the seams (its SKILL.md). Each seam it writes is an object
// whose frame is where the join plays, { "time": 5, "frame": 150, ... }, so
// a seam is read as such an object or as a frame number written by hand.

const { readGiven } = require("./doc");
const { whereItBreaks } = require("./json");
const { saidPath } = require("./confine");
const { reason } = require("./out");

// The largest cues.json read, 16 MB (doc.js): here, and beside a track
// film.json names, where an earlier fit of musicfit's is told by it
// (film.js, earlierFit). musicfit 0.2.3 writes one with each fit and
// analysis (its report.js, cues) and reads one back itself only up to 16
// MB (its out.js, readSmall), so none it takes is larger; a fit's is a few
// kilobytes, 11 KB the largest of those on the machine this was written
// on, of a fit of a minute.
const CUES_MOST = 16 * 1024 * 1024;

// A cues.json that is no file, as a pipe or a device, or that is larger
// than CUES_MOST, is refused as that before it is read (doc.js), and one
// that is not there, or is no JSON, as before.
function readCues(file) {
  // One that is no JSON is told of by where it breaks, quoting none of it
  // (frames.js, givenCuts).
  let raw;
  let read = null;
  try {
    read = readGiven(file, CUES_MOST);
    raw = JSON.parse(read);
  } catch (err) {
    throw new Error(err.refused ? err.message : read === null ? `${saidPath(file)} could not be read as JSON: ${reason(err)}` : `${saidPath(file)} is not JSON: ${whereItBreaks(read)}`);
  }
  const problems = [];
  const fps = Number(raw && raw.fps);
  if (!(fps > 0 && fps <= 1000)) problems.push('"fps" must be the frames a second the numbers count in');
  // A list of frame numbers; a seam may be given as musicfit writes one, an
  // object with its frame, and is read as that frame.
  const list = (key, needed, each = (n) => n) => {
    const v = raw && raw[key];
    if (v === undefined || v === null) {
      if (needed) problems.push(`"${key}" is missing`);
      return [];
    }
    const frames = Array.isArray(v) ? v.map(each) : null;
    if (!frames || frames.some((n) => typeof n !== "number" || !Number.isFinite(n) || n < 0)) {
      problems.push(`"${key}" must be a list of frame numbers${key === "seams" ? ", or of seams each with its frame" : ""}`);
      return [];
    }
    return [...new Set(frames)].sort((a, b) => a - b);
  };
  // An empty beats list is a track with no steady beat, whose cuts check
  // judges by its hits and seams (check.js), where launch-film up to 0.3.5
  // refused it as '"beats" is empty', so a check given such a fit's cues
  // failed before it measured anything.
  const beats = list("beats", true);
  const bars = list("bars", false);
  const hits = list("hits", false);
  const seams = list("seams", false, (s) => (s !== null && typeof s === "object" && !Array.isArray(s) ? s.frame : s));
  if (problems.length) throw new Error(`${saidPath(file)}: ${problems.join("; ")}`);
  const seconds = (frames) => frames.map((f) => f / fps);
  return {
    fps,
    beats: seconds(beats),
    bars: seconds(bars),
    hits: seconds(hits),
    seams: seconds(seams),
    seconds: Number(raw.frames) > 0 ? Number(raw.frames) / fps : null,
    bpm: Number(raw.bpm) > 0 ? Number(raw.bpm) : null,
  };
}

module.exports = { readCues, CUES_MOST };
