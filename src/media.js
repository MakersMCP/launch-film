"use strict";
// ─── what a sound, a video or a picture is ─────────────────────────────────
// What kind of file a film's track, a film given to check or frames, or a
// picture is, told by its own first bytes before ffprobe or ffmpeg opens it
// (kinds.js, which the MakersMCP kits share), so that every call that opens
// one names its demuxer with -f (ffmpeg.js opening, pictureInput). Left to
// guess, both go by names and by contents that open other files: a build
// with AviSynth runs a file named .avs as a script, and an HLS playlist, a
// DASH manifest or an ffconcat list saved as track.mp3 or film.mp4 has them
// open the files it names, whose sound and picture then stood in the film
// launch-film made and in the frames it drew: 0.4.0 looked for such lists
// with LAUNCH_FILM_CONFINE set alone. Here are the kinds launch-film reads
// (KINDS, PICTURES), the opening of the file and what a refusal says of it.
// The rule is the kits' (kit lessons 2.10, 2.11 and 2.32): the kinds of video
// only reframekit reads are here too, as check and frames read any film, and
// a render given --output film.nut writes one of them.

const fs = require("fs");
const confine = require("./confine");
const { kindOf, asGiven } = require("./doc");
const { reason } = require("./out");
const kinds = require("./kinds");

// The kinds of sound and of video given to ffprobe and ffmpeg, by the ids of
// their rows in kinds.js, and the still pictures, told so that a film that is
// one is refused for the length it does not state. A file of any other row is
// told as none. A kind the shared table gains is read only once its id stands
// here.
const KINDS = new Set([
  ...["wav", "w64", "aiff", "caf", "au", "flac", "ogg", "wv", "ape", "tta", "tak", "mpc", "mpc8", "dsf", "iff", "amr", "truehd", "mlp", "dts", "ac3", "eac3", "mp3", "aac"],
  ...["mov", "matroska", "asf", "avi", "flv", "mpegts", "mpeg", "vcd", "mpeg_in_mov", "mxf", "dv", "ivf", "yuv4mpegpipe", "nut", "rm", "swf", "wtv", "mpegvideo", "m4v", "obu", "gif", "apng", "webp_anim"],
  ...["png_pipe", "jpeg_pipe", "webp_pipe", "bmp_pipe", "tiff_pipe", "heif"],
]);
// The -f of each kind, once.
const TABLE = [...new Set(kinds.ROWS.filter(({ id }) => KINDS.has(id)).map(({ format }) => format))].map((format) => ({ format }));

// The kinds in the table, in words, as a refusal and the README name them:
// a track can be any sound here or the sound of any video, and a film one of
// VIDEOS. The others are told as well, and check and frames refuse them for
// the length they do not state (ffmpeg.js noFilm).
const SOUNDS = "WAV, AIFF, CAF, AU, FLAC, MP3, AAC, M4A, Ogg, AC-3, DTS, TrueHD, WavPack, Monkey's Audio, True Audio, TAK, Musepack, DSF, DSDIFF, AMR and WMA";
const VIDEOS = "MP4, MOV, 3GP, Matroska, WebM, AVI, WMV, FLV, MPEG-TS, MPEG-PS, MXF, DV, Ogg, GIF, IVF, Y4M, NUT, RealMedia and WTV";

// The kinds ffmpeg 9 reads behind an ID3v2 tag as they are: ffmpeg 4.4 and 8
// hand every demuxer the file past its tags, and 9 only a few, so any other
// kind behind a tag is read with -skip_initial_bytes and the tags' length,
// on every ffmpeg alike. An MP4 or a MOV is refused behind one (tell()).
const BEHIND_TAG = new Set(["mp3", "aac", "flac", "ogg", "mpegts", "mpeg", "w64"]);

// The lists of other files or streams, by the ids kinds.js has for them: what
// a refusal calls each, and what ffmpeg would do with it. One with a byte
// order mark or white space first is refused as one too, though ffmpeg takes
// such a playlist for none.
const FILES = "whose files ffmpeg would open wherever they are";
const LISTS = {
  hls: { words: "an HLS playlist", does: FILES },
  dash: { words: "a DASH manifest", does: FILES },
  ffconcat: { words: "an ffconcat list", does: FILES },
  imf: { words: "an IMF composition playlist", does: FILES },
  vobsub: { words: "a VobSub index", does: FILES },
  sdp: { words: "an SDP description", does: "which has ffmpeg wait for a stream from the network" },
};

// Pictures, by the ids of their rows: the demuxer of that one kind, which
// opens that file alone, whatever its name holds (kit lessons 2.4, 2.6 and
// 2.10). An animated one is read as the picture it starts with. One of no
// kind told so, as a TGA, which has no mark of its own, is read by image2 with
// its pattern turned off (ffmpeg.js pictureInput).
const PICTURES = new Map([["png_pipe", "png_pipe"], ["apng", "png_pipe"], ["jpeg_pipe", "jpeg_pipe"], ["webp_pipe", "webp_pipe"], ["webp_anim", "webp_pipe"], ["gif", "gif"], ["bmp_pipe", "bmp_pipe"], ["tiff_pipe", "tiff_pipe"], ["ico", "ico"], ["heif", "mov"], ["svg", "svg_pipe"]]);

// Up to `length` bytes of a file from `at` on.
function readAt(fd, at, length) {
  const read = Buffer.alloc(length);
  let got = 0;
  for (let n; got < length && (n = fs.readSync(fd, read, got, length - got, at + got)); ) got += n;
  return read.subarray(0, got);
}

// The refusal of a file for what it is: `why` follows its name ("is empty"),
// and `list` is the one of LISTS it is.
const refused = (file, why, more = {}) => Object.assign(new Error(`${confine.saidPath(file)} ${why}`), { refused: true, why, ...more });

// Opens `file` as a regular file and gives what `look` makes of it, { fd,
// size }. It is looked at before it is opened, and again through what was
// opened, as another file can have taken its name meanwhile, and opened
// without waiting, as a named pipe with nothing writing to it holds an open
// for good (doc.js reads its documents so). One that is no regular file, or
// is empty, is refused; the system's error is thrown as it is. It is asked
// about before it is opened, as every file the run was given is (doc.js,
// asGiven), and what was opened is held to the folders its name is held to
// (confine.js, judge).
function looked(file, look) {
  const no = (stat) => {
    const kind = kindOf(stat);
    if (kind) throw refused(file, `is ${kind}, not a file`, { kind });
    if (!stat.size) throw refused(file, "is empty", { empty: true });
  };
  const at = confine.placeOf(file);
  asGiven(file);
  no(fs.statSync(at));
  const fd = fs.openSync(at, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));
  try {
    const stat = fs.fstatSync(fd);
    no(stat);
    confine.judge(fd, file);
    return look(fd, stat.size);
  } finally {
    fs.closeSync(fd);
  }
}

// What the file open as `fd`, `size` bytes long, is (kinds.js), a list of other
// files refused as such.
function toldOf(file, fd, size) {
  const told = kinds.tell(size, (at, length) => readAt(fd, at, length));
  const list = LISTS[told.list];
  if (list) throw refused(file, `is ${list.words}, ${list.does}`, { list });
  return told;
}

// What the sound or the video `file` is: { format, skip }, its -f and the
// bytes every read passes before it, its tags and what comes before its
// first frame. One that is no file, is empty, is a list of other files or is
// of no kind in the table is refused, before ffprobe or ffmpeg is given it.
// An MP4, a MOV or an M4A behind an ID3v2 tag counts where its samples lie
// from the file's first byte: ffmpeg 4.4 and 8 read every one of them as
// many bytes early as the tag is long, and 9 finds no index behind it.
function tell(file) {
  return looked(file, (fd, size) => {
    const told = toldOf(file, fd, size);
    if (!KINDS.has(told.row)) throw refused(file, "is not a kind of file launch-film reads, or it is cut short or damaged", { unknown: true });
    if (told.tagged && told.format === "mov") throw refused(file, "starts with an ID3v2 tag, and ffmpeg can read an MP4, a MOV or an M4A behind one from the wrong place, or not at all: give a copy of it without the tag", { tagged: true });
    // Its demuxer goes back to the file's 28th byte, whatever it is told to pass.
    if (told.tagged) throw refused(file, "starts with an ID3v2 tag, and ffmpeg reads no DSF behind one: give a copy of it without the tag", { tagged: true });
    return { format: told.format, skip: told.skip === told.tag && BEHIND_TAG.has(told.format) ? 0 : told.skip };
  });
}

// Whether ffmpeg wrote the Matroska or the WebM `file`, by the name of the
// library that wrote it (MuxingApp), which stands near its start. The encoder
// ffprobe gives can be a tag of the film it was made from.
const byFfmpeg = (file) => looked(file, (fd) => /M\x80[\x80-\xff]Lavf/.test(readAt(fd, 0, 65536).toString("latin1")));

// The -f that reads the picture `file` as the one kind it is, or null for
// one of no kind told by its first bytes, which image2 reads by its name's
// extension, as is one behind an ID3v2 tag. One that is no file, is empty or
// is a list of other files is refused.
function tellPicture(file) {
  return looked(file, (fd, size) => {
    const told = toldOf(file, fd, size);
    return (!told.tag && PICTURES.get(told.row)) || null;
  });
}

// With LAUNCH_FILM_CONFINE set, which list of other files the picture
// `file` is, one of LISTS, or null: a film.json or a brand.json that names
// one is then refused before any work. Always null without the setting,
// where a picture that is a list is refused as it is read, and one no clip
// reads is no reason to refuse the film. null too for one that cannot be
// looked at, which is told of when it is read.
function pictureList(file) {
  if (!confine.confined()) return null;
  try {
    tellPicture(file);
  } catch (err) {
    if (err.list && err.list.does === FILES) return err.list;
  }
  return null;
}

// Why a list of other files is refused, after its name: `is a DASH manifest,
// whose files ffmpeg would open wherever they are`, and, with
// LAUNCH_FILM_CONFINE set, what the setting has to do with it (`setting`).
// ffmpeg opens none of the files either way.
const listed = (list, setting) => `is ${list.words}, ${list.does}${confine.confined() && list.does === FILES ? `, ${setting}` : ""}`;

// Why the film given to check or frames, `file`, said as `named`, is not
// read, or null when it is a kind launch-film reads.
function filmRefused(file, named) {
  try {
    tell(file);
    return null;
  } catch (err) {
    if (err.list) return `${confine.saidPath(named)} ${listed(err.list, "which LAUNCH_FILM_CONFINE does not allow")}: give the film itself`;
    return `${confine.saidPath(named)} could not be read as a video: ${err.refused ? `it ${err.why}${err.unknown ? `. It reads ${VIDEOS}: turn any other into an MP4 first` : ""}` : reason(err)}`;
  }
}

module.exports = { tell, byFfmpeg, tellPicture, pictureList, listed, filmRefused, TABLE, SOUNDS, VIDEOS };
