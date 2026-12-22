"use strict";
// What a film's track, a film given to check or frames, and a picture are,
// told by their own first bytes before ffprobe or ffmpeg opens them
// (src/media.js): each kind is opened by the one demuxer that reads it,
// whatever the file is called, a list of other files is refused before
// either program starts, and every start of either names the kind of each
// file it opens. What needs ffmpeg or Chrome is skipped where it is missing.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const net = require("net");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { tell, tellPicture, TABLE, SOUNDS, VIDEOS } = require("../src/media");
const { available, FFMPEG, FFPROBE, probe, readSound, readPixels, pictureSize } = require("../src/ffmpeg");
const { findChrome } = require("../src/chrome");
const { tmp, sh, noChromeHere } = require("./tmp");

const root = path.join(__dirname, "..");
const fixture = path.join(root, "test", "fixtures", "acme");
const skip = !available() ? "ffmpeg not found" : false;
const posix = process.platform === "win32" ? "the stand-ins are shell scripts" : skip;
const drawn = posix || (!findChrome() ? "Chrome not found" : noChromeHere);
const cli = (env, ...args) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 170_000, env: { ...process.env, ...env } });

// ffmpeg, given `args`, and whether this one has the encoder `name`.
function ffmpeg(...args) {
  const r = spawnSync(FFMPEG, ["-hide_banner", "-nostdin", "-v", "error", "-y", ...args], { encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
}
const encoders = skip ? new Set() : new Set([...spawnSync(FFMPEG, ["-hide_banner", "-encoders"], { encoding: "utf8" }).stdout.matchAll(/^ [A-Z.]{6} (\S+)/gm)].map((m) => m[1]));
const PICTURE = ["-f", "lavfi", "-i", "testsrc2=s=160x96:r=25:d=2"];
const TONE = ["-f", "lavfi", "-i", "sine=f=440:r=48000:d=2"];

const latin = (text) => Buffer.from(text, "latin1");
const seven = (n) => Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
// An ID3v2 tag that holds one title, with a footer if it is to have one.
function id3(title = "a title", footer = false) {
  const text = Buffer.concat([Buffer.from([3]), latin(title)]);
  const frame = Buffer.concat([latin("TIT2"), seven(text.length), Buffer.alloc(2), text]);
  const head = (mark) => Buffer.concat([latin(mark), Buffer.from([4, 0, footer ? 0x10 : 0]), seven(frame.length)]);
  return Buffer.concat([head("ID3"), frame, ...(footer ? [head("3DI")] : [])]);
}

const u32 = (n) => Buffer.from([n >>> 24, n >>> 16, n >>> 8, n]);
const box = (kind, ...body) => Buffer.concat([u32(8 + Buffer.concat(body).length), latin(kind), ...body]);
const chunk = (kind, length) => Buffer.concat([u32(length), latin(kind), Buffer.alloc(length + 4)]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// `n` frames of `length` bytes, each starting with `header`.
const frames = (header, length, n = 4) => Buffer.concat(Array(n).fill(Buffer.concat([Buffer.from(header), Buffer.alloc(length - header.length, 0x11)])));
const ebml = (type) => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x80 | (7 + type.length), 0x42, 0x86, 0x81, 1, 0x42, 0x82, 0x80 | type.length]), latin(type)]);
const packetsOf = (size, first = 0) => Buffer.concat([Buffer.alloc(first), ...Array(6).fill(Buffer.concat([Buffer.from([0x47, 1, 0, 0x10]), Buffer.alloc(size - 4, 0xff)]))]);
// Bytes of no kind, as a part of a packet or a recorder's own head can be.
const junk = (length) => Buffer.alloc(length, 0x55);
// A pack of an MPEG-PS, as MPEG-2 and as MPEG-1 have it, and a packet.
const pack2 = Buffer.from([0, 0, 1, 0xba, 0x44, 0, 4, 0, 4, 1, 0, 0, 3, 0xf8 | 2, 0xff, 0xff]);
const pack1 = Buffer.from([0, 0, 1, 0xba, 0x21, 0, 1, 0, 1, 0x80, 0, 1]);
const packet = (id, length = 200) => Buffer.concat([Buffer.from([0, 0, 1, id, length >> 8, length & 255]), Buffer.alloc(length, 0x33)]);
const vp8x = (flags) => Buffer.concat([latin("RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0"), Buffer.from([flags]), Buffer.alloc(9)]);

// First bytes of each kind of the table, one or more of each.
const HEADS = {
  wav: [latin("RIFF\0\0\0\0WAVEfmt "), latin("RF64\0\0\0\0WAVEds64"), latin("BW64\0\0\0\0WAVEds64")],
  w64: [Buffer.concat([latin("riff\x2e\x91\xcf\x11\xa5\xd6\x28\xdb\x04\xc1\0\0"), Buffer.alloc(8), latin("wave\xf3\xac\xd3\x11\x8c\xd1\0\xc0\x4f\x8e\xdb\x8a")])],
  aiff: [latin("FORM\0\0\0\0AIFFCOMM"), latin("FORM\0\0\0\0AIFCFVER")],
  caf: [latin("caff\0\x01\0\0desc")],
  au: [latin(".snd\0\0\0\x18\0\0\0\0")],
  flac: [latin("fLaC\0\0\0\x22")],
  ogg: [latin("OggS\0\x02")],
  wv: [latin("wvpk\0\0\0\0")],
  ape: [latin("MAC \x96\x0f")],
  tta: [latin("TTA1\x01\0")],
  tak: [latin("tBaK\x01")],
  mpc: [latin("MP+\x07"), latin("MP+\x17")],
  mpc8: [latin("MPCKSH")],
  dsf: [latin("DSD \x1c\0\0\0\0\0\0\0")],
  iff: [latin("FRM8\0\0\0\0\0\0\0\x20DSD FVER")],
  // One with no zero byte in it, whose sound holds the letters a list is told by.
  amr: [latin("#!AMR\n<"), latin("#!AMR-WB\n\x04"), latin(`#!AMR\n${"<".repeat(300)}<MPD\nc=IN IP4 ${"<".repeat(3000)}`)],
  matroska: [ebml("matroska"), ebml("webm")],
  asf: [Buffer.from([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0, 0xaa, 0, 0x62, 0xce, 0x6c])],
  avi: [latin("RIFF\0\0\0\0AVI LIST"), latin("RIFF\0\0\0\0AMV LIST"), latin("ON2 \0\0\0\0ON2fLIST")],
  flv: [latin("FLV\x01\x05\0\0\0\x09\0\0\0\0")],
  mxf: [Buffer.from([6, 0x0e, 0x2b, 0x34, 2, 5, 1, 1, 0x0d, 1, 2, 1, 1, 2, 4, 0, 0x83, 0, 0, 0x78, 0, 1, 0, 3])],
  dv: [Buffer.from([0x1f, 7, 0, 0x3f, 0, 0]), Buffer.from([0x1f, 7, 0, 0xbf, 0, 0])],
  ivf: [latin("DKIF\0\0\x20\0VP80")],
  yuv4mpegpipe: [latin("YUV4MPEG2 W2 H2 F25:1 Ip\nFRAME\n"), latin(`YUV4MPEG2 W64 H64 F25:1 Ip C420jpeg\nFRAME\n${"F".repeat(900)}<MpD\nc=IN IP${"F".repeat(5000)}`)],
  nut: [latin("nut/multimedia container\0NM")],
  rm: [latin(".RMF\0\0\0\x12")],
  swf: [latin("FWS\x08\0\0\0\0"), latin("CWS\x08\0\0\0\0"), latin("ZWS\x0d\0\0\0\0")],
  wtv: [Buffer.from([0xb7, 0xd8, 0, 0x20, 0x37, 0x49, 0xda, 0x11, 0xa6, 0x4e, 0, 7, 0xe9, 0x5e, 0xad, 0x8d])],
  apng: [Buffer.concat([PNG, chunk("IHDR", 13), chunk("iCCP", 9000), chunk("acTL", 8), chunk("IDAT", 4)])],
  gif: [latin("GIF87a\x01\0"), latin("GIF89a\x01\0")],
  webp_anim: [vp8x(0x02), vp8x(0x12)],
  png_pipe: [Buffer.concat([PNG, chunk("IHDR", 13), chunk("IDAT", 4), chunk("acTL", 8)])],
  jpeg_pipe: [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16])],
  webp_pipe: [latin("RIFF\0\0\0\0WEBPVP8 "), vp8x(0x10)],
  bmp_pipe: [latin("BM\x36\x10\0\0\0\0\0\0\x36\0\0\0\x28\0\0\0\x10\0\0\0")],
  tiff_pipe: [latin("II*\0\x08\0\0\0"), latin("MM\0*\0\0\0\x08")],
  mov: [Buffer.concat([box("ftyp", latin("isom\0\0\0\0")), box("moov", Buffer.alloc(8))]), box("wide"), box("skip", Buffer.alloc(4)), Buffer.concat([box("abcd", Buffer.alloc(4)), box("moov")]), Buffer.concat([box("styp", latin("msdh\0\0\0\0")), box("moof")]),
    Buffer.concat([u32(1), latin("mdat"), Buffer.from([0, 0, 0, 0, 0, 0, 0, 24]), Buffer.alloc(8)])],
  mpegts: [packetsOf(188), packetsOf(192, 4), packetsOf(204)],
  mpeg: [Buffer.from([0, 0, 1, 0xba, 0x44]), latin("RIFF\0\0\0\0CDXAfmt ")],
  mpegvideo: [Buffer.from([0, 0, 1, 0xb3, 0x14, 0]), Buffer.concat([Buffer.alloc(40), Buffer.from([0, 0, 1, 0xb3, 0x14, 0])])],
  m4v: [Buffer.from([0, 0, 1, 0xb0, 1, 0]), Buffer.from([0, 0, 1, 0, 0, 0, 1, 0x20, 0, 0xc4, 0, 0, 1, 0xb6, 0x10]), Buffer.from([0, 0, 0, 1, 0x20, 0, 0xc4, 0, 0, 1, 0xb6, 0x10])],
  obu: [Buffer.from([0x12, 0, 0x0a, 0x0b])],
  truehd: [Buffer.from([0x40, 0, 0, 0, 0xf8, 0x72, 0x6f, 0xba])],
  mlp: [Buffer.from([0x40, 0, 0, 0, 0xf8, 0x72, 0x6f, 0xbb])],
  dts: [[0x7f, 0xfe, 0x80, 1], [0xfe, 0x7f, 1, 0x80], [0x1f, 0xff, 0xe8, 0], [0xff, 0x1f, 0, 0xe8]].map((sync) => Buffer.from([...sync, 0, 0])),
  // Each whole, after zero bytes, and after other bytes, from its first frame on.
  ac3: [frames([0x0b, 0x77, 0, 0, 0x14, 0x40], 768), Buffer.concat([Buffer.alloc(300), frames([0x0b, 0x77, 0, 0, 0x14, 0x40], 768)]), Buffer.concat([junk(100), frames([0x0b, 0x77, 0, 0, 0x14, 0x40], 768, 40)])],
  eac3: [frames([0x0b, 0x77, 0, 0xff, 0x34, 0x80], 512), Buffer.concat([Buffer.alloc(300), frames([0x0b, 0x77, 0, 0xff, 0x34, 0x80], 512)]), Buffer.concat([junk(100), frames([0x0b, 0x77, 0, 0xff, 0x34, 0x80], 512, 40)])],
  mp3: [frames([0xff, 0xfb, 0x90, 0], 417), Buffer.concat([Buffer.alloc(300), frames([0xff, 0xfb, 0x90, 0], 417)]), Buffer.concat([junk(100), frames([0xff, 0xfb, 0x90, 0], 417, 40)]), Buffer.concat([junk(100), frames([0xff, 0xfb, 0x90, 0], 417, 4), junk(50), frames([0xff, 0xfb, 0x90, 0], 417, 40)])],
  aac: [frames([0xff, 0xf1, 0x50, 0x80, 0x0c, 0x9f, 0xfc], 100)],
};
const UNKNOWN = "is not a kind of file launch-film reads, or it is cut short or damaged";

test("each kind of sound and of video is told by the file's own first bytes, also behind one ID3v2 tag or more, whatever the file is called, and a file of any other kind as none", () => {
  assert.deepEqual(Object.keys(HEADS).sort(), TABLE.map((row) => row.format).sort());
  const file = path.join(tmp(), "told.txt");
  const tags = [id3(), id3("with a footer", true), id3("x".repeat(3000))];
  for (const [format, heads] of Object.entries(HEADS)) {
    for (const [i, head] of heads.entries()) {
      // Frames after zero bytes or others are read from their first on.
      const lead = ["mp3", "ac3", "eac3"].includes(format) ? [0, 300, 100, 100][i] : 0;
      fs.writeFileSync(file, head);
      assert.deepEqual(tell(file), { format, skip: lead }, `${format} ${i}`);
      for (const behind of [tags.slice(0, 1), tags.slice(0, 2), tags]) {
        const length = Buffer.concat(behind).length;
        fs.writeFileSync(file, Buffer.concat([...behind, head]));
        // An MP4 counts where its samples lie from the file's first byte,
        // and a DSF is read from its 28th byte on wherever it starts.
        if (["mov", "dsf"].includes(format)) {
          assert.throws(() => tell(file), { refused: true, message: format === "mov" ? `${file} starts with an ID3v2 tag, and ffmpeg can read an MP4, a MOV or an M4A behind one from the wrong place, or not at all: give a copy of it without the tag`
            : `${file} starts with an ID3v2 tag, and ffmpeg reads no DSF behind one: give a copy of it without the tag` });
          continue;
        }
        const told = tell(file);
        assert.equal(told.format, format, `${format} ${i} behind ${behind.length}`);
        assert.ok([0, length].includes(told.skip) || (lead && told.skip === length + lead), `${format} ${i} behind ${behind.length} skips ${told.skip}`);
      }
    }
  }
  // Text, bytes with no mark, a document type no Matroska file has, a RIFF
  // of another kind, a JPEG XL and a JPEG 2000 in their boxes, a raw H.264
  // stream, one whose first codes read like an MPEG-4 stream's, a PSD, a
  // tag with nothing after it, three MP3 frames after other bytes, and
  // marks cut short.
  const others = [latin("some notes\n"), Buffer.alloc(5000), Buffer.alloc(5000, 0xff), ebml("other"), latin("RIFF\0\0\0\0ACONanih"), Buffer.concat([box("JXL ", Buffer.from([0x0d, 0x0a, 0x87, 0x0a])), box("ftyp", latin("jxl \0\0\0\0jxl "))]),
    Buffer.concat([box("jP  ", Buffer.from([0x0d, 0x0a, 0x87, 0x0a])), box("ftyp", latin("jp2 \0\0\0\0jp2 "))]), Buffer.from([0, 0, 0, 1, 0x67, 0x42]), Buffer.from([0, 0, 1, 9, 0x10, 0, 0, 1, 0x27, 0x42, 0, 0x1e, 0, 0, 1, 0x65, 0x88]), latin("8BPS\0\x01"), id3(),
    Buffer.concat([junk(100), frames([0xff, 0xfb, 0x90, 0], 417, 3), junk(100)]), ...Object.values(HEADS).flat().filter((head) => head.length > 4).map((head) => head.subarray(0, 2))];
  for (const [i, body] of others.entries()) {
    fs.writeFileSync(file, body);
    assert.throws(() => tell(file), { refused: true, unknown: true, message: `${file} ${UNKNOWN}` }, `other ${i}: ${body.subarray(0, 8).toString("hex")}`);
  }
});

test("an MPEG-TS, an MPEG-PS or an MXF whose own start lies after other bytes, as far in as ffmpeg looks for it, is told as one, as a recording begun in its middle is, and a playlist whose lines stand as far apart as the packets of an MPEG-TS as a playlist", () => {
  const file = path.join(tmp(), "later.mp4");
  const told = (...parts) => {
    fs.writeFileSync(file, Buffer.concat(parts));
    return tell(file);
  };
  const packets = packetsOf(188);
  const mxf = HEADS.mxf[0];
  const later = {
    // One sync byte lost among the first, a recorder's head, and a cut.
    mpegts: [Buffer.concat([packets.subarray(0, 188), Buffer.from([0]), packets.subarray(189), packets]), Buffer.concat([junk(3760), packets]), Buffer.concat([junk(60000), packetsOf(192)])],
    // Zeros, the rest of a packet, and streams of packets with no pack.
    mpeg: [Buffer.concat([Buffer.alloc(40), pack2, packet(0xbb, 18), packet(0xe0)]), Buffer.concat([junk(700), pack2, packet(0xe0), packet(0xc0)]), Buffer.concat([junk(60000), pack1, packet(0xe0), packet(0xc0)]), Buffer.concat([packet(0xe0), packet(0xc0), packet(0xe0)])],
    mxf: [Buffer.concat([junk(1), mxf]), Buffer.concat([junk(65536), mxf])],
  };
  for (const [format, heads] of Object.entries(later)) {
    for (const [i, head] of heads.entries()) {
      assert.deepEqual(told(head), { format, skip: 0 }, `${format} ${i}`);
      const tag = id3();
      assert.deepEqual(told(tag, head), { format, skip: format === "mxf" ? tag.length : 0 }, `${format} ${i} behind a tag`);
    }
  }
  // Not one farther in, nor bytes that only read like a packet's first.
  for (const head of [Buffer.concat([junk(1 << 20), packets]), Buffer.concat([junk(1 << 20), pack2, packet(0xe0), packet(0xc0)]), Buffer.concat([junk(65537), mxf]), Buffer.alloc(5000, 0x47), Buffer.concat([packet(0xe0), junk(500)])]) {
    assert.throws(() => told(head), { unknown: true });
  }
  const line = (n) => `#EXTINF:6.0,\nhttps://example.com/G/${String(n).padStart(4, "0")}.ts?token=`;
  for (const size of [188, 192, 204]) {
    const list = `#EXTM3U\n${Array.from({ length: 20 }, (_, n) => `${line(n).padEnd(size - 1, "Gx")}\n`).join("")}`;
    assert.throws(() => told(Buffer.from(list)), { message: `${file} is an HLS playlist, whose files ffmpeg would open wherever they are` }, `lines of ${size}`);
  }
});

// An ID3v2 tag gives its size in four bytes of seven bits each, and some old
// taggers wrote it as a plain number: read as the format has it, such a tag
// ends too early, in its cover, or is no tag at all, to ffmpeg too. The tag
// here is `length` bytes after its first ten, and says that it is `size`.
const plainTag = (length, size = length, cover = junk(length - 4)) => Buffer.concat([latin("ID3\x03\0\0"), u32(size), latin("APIC"), cover]);

test("an MP3 or an AAC behind an ID3v2 tag whose size is written as a plain number is told where its frames start right at the end that number gives, which every read then passes, and nothing else behind such a tag is", () => {
  const file = path.join(tmp(), "old.mp3");
  const told = (...parts) => {
    fs.writeFileSync(file, Buffer.concat(parts));
    try {
      return tell(file);
    } catch (err) {
      assert.deepEqual([err.unknown, err.message], [true, `${file} ${UNKNOWN}`]);
      return null;
    }
  };
  // 0x000249f4 and 200 have a byte over 127, which no size of seven bits
  // has, and 0x00024970 and 300 have none and read as a shorter tag.
  for (const [format, sound] of [["mp3", HEADS.mp3[0]], ["aac", HEADS.aac[0]], ["mp3", HEADS.mp3[0].subarray(0, 2 * 417)]]) {
    for (const length of [0x000249f4, 0x00024970, 200, 300, 70_000]) assert.deepEqual(told(plainTag(length), sound), { format, skip: 10 + length }, `${format} ${length}`);
  }
  // Some taggers counted the tag's own ten bytes in that number, and an empty
  // tag of another's can follow: ffmpeg reads both, and either was refused.
  for (const [format, sound] of [["mp3", HEADS.mp3[0]], ["aac", HEADS.aac[0]]]) {
    assert.deepEqual(told(plainTag(120_000, 120_010), sound), { format, skip: 120_010 }, format);
    assert.deepEqual(told(plainTag(120_000), latin("ID3\x03\0\0\0\0\0\0"), sound), { format, skip: 120_020 }, format);
  }
  // A size as the format has it is told as before.
  assert.deepEqual(told(id3("x".repeat(3000)), HEADS.mp3[0]), { format: "mp3", skip: 0 });
  // 384 written as the format has it reads as 768 as a plain number, where a
  // later frame of the sound starts: the sound is read from its first one,
  // right behind the tag or after some other bytes.
  const sound = frames([0xff, 0xfb, 0x14, 0], 96, 60);
  for (const between of [0, 96]) assert.deepEqual(told(plainTag(384, 768), junk(between), sound), { format: "mp3", skip: between && 10 + 384 + between }, `${between} bytes between`);
  // Past the file's end, short of the tag's, with nothing behind it, with
  // other bytes before the sound, before another kind, and cut short.
  for (const [i, parts] of [[plainTag(200, 9000), HEADS.mp3[0]], [plainTag(150_000, 90_000), HEADS.mp3[0]], [plainTag(200)], [plainTag(150_000), junk(20), HEADS.mp3[0]], [plainTag(200), ebml("matroska"), junk(400)], [plainTag(200).subarray(0, 7)]].entries()) {
    assert.equal(told(...parts), null, String(i));
  }
});

// With its -f alone, ffmpeg 8 and 9 read other sound than the MP3's own there.
test("an MP3 behind such a tag has the length and the sound it has without it, and every start that opens it as a film's track passes the whole tag", { skip: posix || (!encoders.has("libmp3lame") && "no MP3 encoder") }, () => {
  const dir = tmp();
  const at = (name) => path.join(dir, name);
  ffmpeg("-f", "lavfi", "-i", "sine=f=440:r=44100:d=6,tremolo=f=3", "-c:a", "libmp3lame", "-b:a", "128k", "-id3v2_version", "0", "-write_xing", "0", at("bare.mp3"));
  // Noise as a cover's bytes are, the same each time.
  let seed = 1;
  const cover = Buffer.from(Array.from({ length: 0x000249f4 - 4 }, () => (seed = (seed * 48271) % 2147483647) >> 8 & 255));
  const tag = plainTag(0x000249f4, undefined, cover);
  fs.writeFileSync(at("old.mp3"), Buffer.concat([tag, fs.readFileSync(at("bare.mp3"))]));
  const [bare, old] = ["bare.mp3", "old.mp3"].map((name) => ({ info: probe(at(name)), sound: readSound(at(name), { seconds: 7 }) }));
  assert.deepEqual(old.info, bare.info);
  assert.ok(old.sound && Buffer.from(old.sound.left.buffer).equals(Buffer.from(bare.sound.left.buffer)), `${old.sound && old.sound.seconds} s, ${bare.sound.seconds} without`);
  const log = tmp();
  assert.deepEqual(trackRefused(logged(log), at("old.mp3")), []);
  const opened = starts(log).filter((words) => words.includes(at("old.mp3")));
  assert.ok(opened.length);
  for (const words of opened) assert.deepEqual(words.slice(words.indexOf(at("old.mp3")) - 5, words.indexOf(at("old.mp3"))), ["-skip_initial_bytes", String(tag.length), "-f", "mp3", "-i"], words.join(" "));
});

// The first frame says how much of the sound is the encoder's own delay, and is
// of another kind than the next ones, which behind a small tag lie near enough
// for the look further in to find them. 200 and 1000 have a byte over 127, and
// 300 and 3900 have none: read as the format has it, such a tag ends in the
// cover, or in the zero bytes taggers fill it up with. The first frame can
// also come after zero bytes a tag of the right size does not count, or after
// zero bytes alone. ffmpeg looks for what it says only right where it starts.
test("an MP3 made by LAME behind such a tag, or after zero bytes, is read from its first frame, and has the length and the sound it has without them, however small the tag is", { skip: skip || (!encoders.has("libmp3lame") && "no MP3 encoder") }, () => {
  const dir = tmp();
  const at = (name) => path.join(dir, name);
  ffmpeg(...TONE, "-c:a", "libmp3lame", "-ac", "2", "-id3v2_version", "0", at("bare.mp3"));
  const read = (name) => ({ info: probe(at(name)), sound: readSound(at(name), { seconds: 3 }) });
  const bare = read("bare.mp3");
  assert.ok(bare.sound.left.some((x) => Math.abs(x) > 0.05));
  const lengths = [200, 300, 1000, 3900, 0x000249f4];
  const before = [...lengths.map((length) => plainTag(length)), ...lengths.map((length) => plainTag(length, length, Buffer.concat([junk(60), Buffer.alloc(length - 64)]))),
    Buffer.concat([plainTag(300), Buffer.alloc(500)]), Buffer.concat([id3("x".repeat(300)), Buffer.alloc(500)]), Buffer.alloc(500),
    plainTag(120_000, 120_010), Buffer.concat([plainTag(120_000), latin("ID3\x03\0\0\0\0\0\0")]), Buffer.concat([Buffer.alloc(500), id3("x")])];
  for (const [i, first] of before.entries()) {
    fs.writeFileSync(at("old.mp3"), Buffer.concat([first, fs.readFileSync(at("bare.mp3"))]));
    assert.deepEqual(tell(at("old.mp3")), { format: "mp3", skip: first.length }, String(i));
    const old = read("old.mp3");
    assert.deepEqual(old.info, bare.info, String(i));
    assert.ok(old.sound && Buffer.from(old.sound.left.buffer).equals(Buffer.from(bare.sound.left.buffer)), `${i}, after ${first.length} bytes: ${old.sound && old.sound.seconds} s, ${bare.sound.seconds} without`);
  }
});

test("a file of each kind whose encoder this ffmpeg has is read as its own kind under a name of another, with the size, the length and the sound it has", { skip }, () => {
  const dir = tmp();
  const both = [...PICTURE, ...TONE];
  const kinds = [
    ["mov", "a.mp4", ["mpeg4", "aac"], both], ["mov", "a.mov", ["mpeg4", "pcm_s16le"], both], ["mov", "a.3gp", ["mpeg4", "aac"], both], ["mov", "fragments.mp4", ["mpeg4", "aac"], [...both, "-movflags", "frag_keyframe+empty_moov"]],
    ["matroska", "a.mkv", ["mpeg4", "aac"], both], ["matroska", "a.webm", ["libvpx", "libvorbis"], both], ["avi", "a.avi", ["mpeg4", "mp2"], both], ["mpegts", "a.ts", ["mpeg2video", "mp2"], both], ["mpegts", "a.m2ts", ["mpeg2video", "mp2"], both],
    ["mpeg", "a.mpg", ["mpeg1video", "mp2"], both], ["flv", "a.flv", ["flv", "aac"], both], ["asf", "a.wmv", ["wmv2", "wmav2"], both], ["nut", "a.nut", ["mpeg4", "aac"], both], ["mxf", "a.mxf", ["mpeg2video", "pcm_s16le"], both], ["ogg", "a.ogv", ["libtheora", "libvorbis"], both],
    ["wtv", "a.wtv", ["mpeg2video", "mp2"], both], ["gif", "a.gif", ["gif"], PICTURE], ["apng", "a.png", ["apng"], [...PICTURE, "-f", "apng"]], ["yuv4mpegpipe", "a.y4m", ["wrapped_avframe"], PICTURE], ["ivf", "a.ivf", ["libvpx"], PICTURE],
    ["wav", "a.wav", ["pcm_s16le"], TONE], ["w64", "a.w64", ["pcm_s16le"], TONE], ["aiff", "a.aiff", ["pcm_s16be"], TONE], ["caf", "a.caf", ["pcm_s16be"], TONE], ["au", "a.au", ["pcm_s16be"], TONE], ["flac", "a.flac", ["flac"], TONE], ["ogg", "a.ogg", ["flac"], TONE],
    ["ogg", "a.opus", ["libopus"], TONE], ["mp3", "a.mp3", ["libmp3lame"], TONE], ["mp3", "bare.mp3", ["libmp3lame"], [...TONE, "-id3v2_version", "0", "-write_xing", "0"]], ["aac", "a.aac", ["aac"], TONE], ["mov", "a.m4a", ["aac"], TONE], ["ac3", "a.ac3", ["ac3"], TONE],
    ["eac3", "a.eac3", ["eac3"], TONE], ["wv", "a.wv", ["wavpack"], TONE], ["tta", "a.tta", ["tta"], TONE], ["asf", "a.wma", ["wmav2"], TONE],
  ];
  const sound = (file) => {
    const s = readSound(file, { seconds: 3 });
    assert.ok(s && !s.failed, `${file}: ${s && s.failed}`);
    return s;
  };
  const read = new Set();
  for (const [format, name, codecs, args] of kinds) {
    if (!codecs.every((codec) => encoders.has(codec))) continue;
    const [first, second] = codecs;
    const picture = args.includes(PICTURE[3]);
    const made = path.join(dir, name);
    ffmpeg(...args, ...(picture ? ["-c:v", first] : ["-c:a", first]), ...(second ? ["-c:a", second] : []), "-ac", "2", made);
    // What ffprobe makes of it by its own name, left to pick.
    const own = JSON.parse(spawnSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "json", made], { encoding: "utf8" }).stdout);
    // Under a name that says another kind.
    const named = path.join(dir, `${read.size}${format === "wav" ? ".mp4" : ".wav"}`);
    fs.renameSync(made, named);
    assert.equal(tell(named).format, format, name);
    const info = probe(named);
    assert.equal(info.failed, null, name);
    if (picture) assert.deepEqual([info.width, info.height], [160, 96], name);
    // Some kinds state no length, as an APNG.
    assert.equal(info.duration, Number(own.format.duration) || 0, name);
    if (info.duration) assert.ok(Math.abs(info.duration - 2) < 0.35, `${name}: ${info.duration} s`);
    assert.equal(info.audio, args.includes(TONE[3]), name);
    if (info.audio) {
      const heard = sound(named);
      assert.ok(Math.abs(heard.seconds - 2) < 0.2 && heard.left.some((x) => Math.abs(x) > 0.05), `${name}: ${heard.seconds} s`);
      // Behind a tag of a tagger's and behind two, sample for sample as
      // without, on every ffmpeg. A WTV counts its sectors from the file's
      // first byte, as an MP4 does its samples, and no tagger writes one.
      for (const tags of ["mov", "wtv"].includes(format) ? [] : [[id3()], [id3("one", true), id3("x".repeat(5000))]]) {
        const tagged = path.join(dir, `tagged-${read.size}.wav`);
        fs.writeFileSync(tagged, Buffer.concat([...tags, fs.readFileSync(named)]));
        const behind = sound(tagged);
        assert.ok(Buffer.from(behind.left.buffer).equals(Buffer.from(heard.left.buffer)), `${name} behind ${tags.length}: ${behind.seconds} s, ${heard.seconds} without`);
        fs.rmSync(tagged);
      }
    }
    fs.rmSync(named);
    read.add(format);
  }
  for (const format of ["mov", "matroska", "avi", "mpegts", "mpeg", "wav", "flac", "aac", "gif"]) assert.ok(read.has(format), [...read].join(" "));
});

// A Video CD's file holds its MPEG-PS in the sectors of the disc, 2352 bytes
// each, 2324 of them the film's, which ffmpeg's demuxer finds between them.
test("a Video CD's file is read as the film on it, by check and by frames", { skip: !available() && "ffmpeg not found" }, () => {
  const dir = tmp();
  const [bare, disc] = ["disc.mpg", "AVSEQ01.DAT"].map((name) => path.join(dir, name));
  ffmpeg("-f", "lavfi", "-i", "testsrc2=s=352x288:r=25:d=4", "-f", "lavfi", "-i", "sine=d=4:r=44100", "-target", "pal-vcd", bare);
  const film = fs.readFileSync(bare);
  const sector = (n) => {
    const all = Buffer.alloc(2352);
    Buffer.from([0, ...Array(10).fill(0xff), 0, 0, 2, n % 75, 2, 1, 1, 0x62, 0x0f, 1, 1, 0x62, 0x0f]).copy(all);
    film.copy(all, 24, n * 2324, (n + 1) * 2324);
    return all;
  };
  const head = latin("RIFF\0\0\0\0CDXAfmt \x10\0\0\0\0\0\0\0\x11\x11XA\0\0\0\0\0\0data\0\0\0\0");
  fs.writeFileSync(disc, Buffer.concat([head, ...Array.from({ length: Math.ceil(film.length / 2324) }, (_, n) => sector(n))]));
  const looked = [bare, disc].map((file) => {
    const { duration, width, height, audio, failed } = probe(file);
    assert.equal(failed, null, file);
    const out = path.join(dir, `out of ${path.basename(file)}`);
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "frames", file, "--out", out], { encoding: "utf8", timeout: 120_000 });
    assert.equal(r.status, 0, r.stderr);
    return { duration: Math.round(duration * 10), width, height, audio, stills: fs.readdirSync(out).length };
  });
  assert.deepEqual(looked[1], looked[0]);
  assert.deepEqual([looked[1].width, looked[1].height, looked[1].audio], [352, 288, true]);
});

test("the README names every kind of file a track and a film can be, as the refusals name them, and SKILL.md says what the refusals of the others mean", () => {
  const read = (...file) => fs.readFileSync(path.join(root, ...file), "utf8");
  assert.ok(read("README.md").includes(`The track is ${SOUNDS}, or the sound of a video, and the film ${VIDEOS}.`), `${SOUNDS} / ${VIDEOS}`);
  const skill = read("skills", "launch-film", "SKILL.md");
  for (const words of [UNKNOWN, "whose files ffmpeg would open wherever they are"]) assert.ok(skill.includes(words), words);
});

// Lists of other files, each naming `other` beside it, by the words a
// refusal has for it. The first four are read by one ffmpeg or another as
// the sound or the picture of the file they name.
const LISTS = [
  ["an HLS playlist", (other) => `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:8\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:5,\n${other}\n#EXT-X-ENDLIST\n`],
  ["an ffconcat list", (other) => `ffconcat version 1.0\nfile ${other}\n`],
  ["a DASH manifest", (other) => `<?xml version="1.0"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" type="static" mediaPresentationDuration="PT5S" minBufferTime="PT1S">\n` +
    `<Period><AdaptationSet mimeType="video/mp4"><Representation id="a" bandwidth="128000" codecs="avc1.42c01e" width="160" height="96"><BaseURL>${other}</BaseURL></Representation></AdaptationSet></Period>\n</MPD>\n`],
  ["an IMF composition playlist", () => '<?xml version="1.0"?>\n<CompositionPlaylist xmlns="http://www.smpte-ra.org/schemas/2067-3/2016"></CompositionPlaylist>\n'],
  ["a VobSub index", () => "# VobSub index file, v7 (do not modify this line!)\nsize: 720x576\n"],
  ["an SDP description", () => "v=0\no=- 0 0 IN IP4 127.0.0.1\ns=x\nc=IN IP4 127.0.0.1\nt=0 0\nm=audio 5004 RTP/AVP 96\n"],
];
const does = (what) => (what === "an SDP description" ? "which has ffmpeg wait for a stream from the network" : "whose files ffmpeg would open wherever they are");

// Stand-ins for ffmpeg and ffprobe that note the arguments of each start in
// a file of its own in `log`, run `first` where it is given, a line of sh
// that sees them as "$@" and the program's name as $program, and then run
// the real one: the environment that names them.
function logged(log, first = "") {
  const env = {};
  for (const [program, real] of [["ffmpeg", FFMPEG], ["ffprobe", FFPROBE]]) {
    const file = path.join(tmp(), program);
    fs.writeFileSync(file, `#!/bin/sh\nprogram=${program}\nnote=$(mktemp ${sh(path.join(log, "XXXXXXXX"))}) && printf '%s\\0' ${program} "$@" > "$note"\n${first}\nexec ${sh(real)} "$@"\n`, { mode: 0o755 });
    env[`LAUNCH_FILM_${program.toUpperCase()}`] = file;
  }
  return env;
}
// Every start noted in `log`, as its words.
const starts = (log) => fs.readdirSync(log).map((name) => fs.readFileSync(path.join(log, name), "utf8").split("\0").slice(0, -1));

// What launch-film's own code answers to `code`, as JSON, in a process of its
// own with `env` added to its environment.
function ask(env, code, ...args) {
  const r = spawnSync(process.execPath, ["-e", `const src = (name) => require(${JSON.stringify(path.join(root, "src"))} + "/" + name); const said = (x) => process.stdout.write(JSON.stringify(x)); const args = process.argv.slice(1); ${code}`, ...args],
    { encoding: "utf8", timeout: 60_000, env: { ...process.env, ...env } });
  assert.equal(r.status, 0, `${r.signal} ${r.stderr}`);
  return JSON.parse(r.stdout);
}
// Why film.json's music, the file `track`, is refused, for a film of 5 s.
const trackRefused = (env, track) => ask(env, 'src("film").checkMusic({ music: { track: args[0], name: "track" }, seconds: 5, clips: [{ seconds: 2.5 }, { seconds: 2.5 }], dir: require("path").dirname(args[0]) }).then((r) => said(r.problems))', track);
// Why a clip's picture, the file `picture`, is refused.
const pictureRefused = (env, picture) => ask(env, 'try { src("ffmpeg").pictureSize(args[0]); said(null); } catch (err) { said(err.message); }', picture);

test("a list of other files, whatever it is called and also behind ID3v2 tags, is refused before ffmpeg or ffprobe starts, as the track, as the film given to check and frames and as a picture, with LAUNCH_FILM_CONFINE set or not", { skip: posix }, () => {
  const dir = tmp();
  const log = tmp();
  const env = { ...logged(log), LAUNCH_FILM_CONFINE: "" };
  const out = path.join(dir, "out");
  for (const [what, text] of LISTS) {
    for (const [i, tags] of [[], [id3()], [id3(), id3("two")]].entries()) {
      const track = path.join(dir, `track-${i}.mp3`);
      const film = path.join(dir, `film-${i}.mp4`);
      const picture = path.join(dir, `picture-${i}.png`);
      for (const file of [track, film, picture]) fs.writeFileSync(file, Buffer.concat([...tags, Buffer.from(text("other.mp4"))]));
      const why = `is ${what}, ${does(what)}`;
      assert.deepEqual(trackRefused(env, track), [`"music" "track" ${why}: give the track itself`]);
      assert.equal(pictureRefused(env, picture), `${picture} could not be read as a picture (it ${why})`);
      if (i && what !== "a DASH manifest") continue;
      for (const command of ["check", "frames"]) {
        const r = cli(env, command, film, "--out", out);
        assert.equal(r.status, 1, r.stderr);
        assert.equal(r.stderr, `launch-film: ${film} ${why}: give the film itself\n`, command);
        assert.ok(!fs.existsSync(out), `${command}: its folder was made`);
      }
    }
  }
  const given = starts(log).flat().filter((word) => word.startsWith(dir));
  assert.deepEqual(given, [], "ffmpeg or ffprobe was given a list");
});

// ffmpeg looks for a list's mark in the text of a file's first MiB. A manifest
// behind a long comment that was refused as a file of no known kind, to be
// turned into another first, would have ffmpeg open what it names then.
test("a list whose mark stands far in, behind 1000 KiB of a comment, is refused as the list it is, behind a tag too", () => {
  const file = path.join(tmp(), "film.mp4");
  const comment = `<!-- ${"far in ".repeat(1000 * 1024 / 7)} -->`;
  for (const tags of [[], [id3()]]) {
    fs.writeFileSync(file, Buffer.concat([...tags, latin(`<?xml version="1.0"?>\n${comment}\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"></MPD>\n`)]));
    assert.throws(() => tell(file), { message: `${file} is a DASH manifest, whose files ffmpeg would open wherever they are` });
  }
});

test("a folder, an empty file, a pipe, a socket and a device are refused as what they are, without waiting, as the track, as the film given to check and frames and as a picture", { skip: posix }, async () => {
  const dir = tmp();
  const at = (name) => path.join(dir, name);
  fs.mkdirSync(at("folder"));
  fs.writeFileSync(at("empty"), "");
  assert.equal(spawnSync("mkfifo", [at("pipe")]).status, 0);
  const server = net.createServer().listen(at("socket"));
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const instead = "give the path of a track (true plays the look's own music, false none)";
    for (const [file, why] of [[at("folder"), "is a folder, not a file"], [at("empty"), "is empty"], [at("pipe"), "is a pipe, not a file"], [at("socket"), "is a socket, not a file"], ["/dev/null", "is a device, not a file"]]) {
      assert.deepEqual(trackRefused({}, file), [`"music" "track" ${why}: ${why.startsWith("is a folder") ? "give the path of the track in it" : instead}`]);
      assert.equal(pictureRefused({}, file), `${file} could not be read as a picture (it ${why})`);
      for (const command of ["check", "frames"]) {
        const r = cli({}, command, file, "--out", at("out"));
        assert.equal(r.status, 1, `${r.signal} ${r.stderr}`);
        assert.equal(r.stderr, `launch-film: ${file} could not be read as a video: it ${why}\n`, command);
        assert.ok(!fs.existsSync(at("out")), `${command}: its folder was made`);
      }
    }
  } finally {
    server.close();
  }
});

// An APNG states no length, as a recording made in a browser can lack one.
test("a film that states no length is refused by check and frames in words that say so, and one whose demuxer this ffmpeg lacks in words that name it", { skip: posix }, () => {
  const dir = tmp();
  const film = path.join(dir, "film.png");
  ffmpeg(...PICTURE, "-f", "apng", film);
  const refused = (file, env = {}) => ["check", "frames"].map((command) => {
    const r = cli(env, command, file, "--out", path.join(dir, "out"));
    assert.equal(r.status, 1, r.stderr);
    return r.stderr;
  });
  const said = `launch-film: ${film} could not be read as a video (it states no length: turn it into an MP4 first)\n`;
  assert.deepEqual(refused(film), [said, said]);
  // An animated WebP, by an ffprobe that has no demuxer of its kind, as
  // ffmpeg 4.4 and 8 have none: their words, which a stand-in says here.
  const webp = path.join(dir, "film.webp");
  fs.writeFileSync(webp, HEADS.webp_anim[0]);
  const env = logged(tmp(), `case " $* " in *" -f webp_anim "*) echo "Unknown input format: 'webp_anim'" >&2; echo "Failed to set value 'webp_anim' for option 'f': Invalid argument" >&2; exit 1;; esac`);
  const lacks = `launch-film: ${webp} could not be read as a video (this ffprobe cannot read a file of its kind: it has no webp_anim demuxer, as ffmpeg 9 has)\n`;
  assert.deepEqual(refused(webp, env), [lacks, lacks]);
  // ffmpeg says it behind the name of its input.
  const heard = logged(tmp(), `case " $* " in *" -f webp_anim "*) echo "[in#0 @ 0x57d867f4ac40] Unknown input format: 'webp_anim'" >&2; echo "Error opening input files: Invalid argument" >&2; exit 234;; esac`);
  assert.deepEqual(trackRefused(heard, webp), ['"music" "track" could not be read: this ffmpeg cannot read a file of its kind: it has no webp_anim demuxer, as ffmpeg 9 has']);
  // ffprobe names a file it cannot read, so a name with a line break in it
  // can start a line of its words with those. ffmpeg 4.4 calls a FLAC cut off
  // this early an input error, which is passed on in its words.
  const damaged = path.join(dir, "cut\nUnknown input format: 'mov'");
  fs.writeFileSync(damaged, HEADS.flac[0]);
  const cut = `launch-film: ${dir}/cut\\nUnknown input format: 'mov' could not be read as a video`;
  for (const one of refused(damaged)) assert.ok([`${cut}\n`, `${cut} (ffprobe failed: Unknown input format: 'mov': Input/output error)\n`].includes(one), one);
});

test("a file of a kind launch-film does not read is refused with the kinds it does, before ffmpeg or ffprobe starts", { skip: posix }, () => {
  const dir = tmp();
  const log = tmp();
  const env = logged(log);
  const file = path.join(dir, "script.avs");
  fs.writeFileSync(file, 'DirectShowSource("other.mp4")\n');
  assert.deepEqual(trackRefused(env, file), [`"music" "track" ${UNKNOWN}. It reads ${SOUNDS}, and the sound of a video: turn any other into one of them first`]);
  for (const command of ["check", "frames"]) {
    const r = cli(env, command, file, "--out", path.join(dir, "out"));
    assert.equal(r.stderr, `launch-film: ${file} could not be read as a video: it ${UNKNOWN}. It reads ${VIDEOS}: turn any other into an MP4 first\n`, command);
  }
  assert.ok(!starts(log).flat().includes(file), "ffmpeg or ffprobe was given it");
});

test("a film and a track whose names read as a numbered series of pictures, or as one plane of three, are read as the files they are, and nothing beside them is", { skip }, () => {
  const dir = tmp();
  const film = path.join(dir, "film.mp4");
  const track = path.join(dir, "track.wav");
  ffmpeg(...PICTURE, ...TONE, "-c:v", "mpeg4", "-c:a", "aac", film);
  ffmpeg(...TONE, "-ac", "2", track);
  // What each name leads ffmpeg to on its own: the numbers of a series, and
  // the planes beside a .y.
  for (const name of ["v0.png", "v1.png", "t0.png", "t1.png"]) ffmpeg("-f", "lavfi", "-i", "color=red:s=320x240", "-frames:v", "1", "-f", "image2", "-update", "1", path.join(dir, name));
  for (const name of ["v.U", "v.V", "t.U", "t.V"]) fs.writeFileSync(path.join(dir, name), Buffer.alloc(720 * 576));
  const plain = probe(film);
  const heard = readSound(track, { seconds: 3 });
  for (const [v, t] of [["v%d.png", "t%d.png"], ["v.Y", "t.y"], ["v%03d.tga", "t%01d.jpg"]]) {
    fs.copyFileSync(film, path.join(dir, v));
    fs.copyFileSync(track, path.join(dir, t));
    assert.deepEqual(probe(path.join(dir, v)), plain, v);
    assert.ok(plain.width === 160 && plain.duration > 1.9);
    const sound = readSound(path.join(dir, t), { seconds: 3 });
    assert.ok(sound && !sound.failed && Buffer.from(sound.left.buffer).equals(Buffer.from(heard.left.buffer)), t);
  }
});

// What every start noted in `log` opened: each file by the kind named for
// it, -f, between it and the file before it, or the words of a start that
// named none.
function openedIn(log) {
  const kinds = new Map();
  for (const words of starts(log)) {
    for (let i = 0, from = 0; (i = words.indexOf("-i", from)) >= 0; from = i + 2) {
      const f = words.lastIndexOf("-f", i);
      assert.ok(f >= from && f + 1 < i, `no kind is named before -i ${words[i + 1]} in: ${words.join(" ")}`);
      const file = words[i + 1];
      if (!kinds.has(file)) kinds.set(file, new Set());
      kinds.get(file).add(words[f + 1]);
    }
    // ffprobe takes the file it reads without an -i too.
    if (words[0] === "ffprobe") assert.ok(words.includes("-i") || words.some((word) => /^-(?:version|h)/.test(word)), words.join(" "));
  }
  return (file) => [...(kinds.get(file) || [])];
}

test("every start of ffprobe and ffmpeg that check and frames make names the kind of the film, and so does each that reads a track", { skip: posix }, () => {
  const dir = tmp();
  const log = tmp();
  const env = logged(log);
  const film = path.join(dir, "50% promo.dat");
  ffmpeg("-f", "lavfi", "-i", "testsrc2=s=160x96:r=25:d=3", "-f", "lavfi", "-i", "sine=f=440:r=48000:d=3", "-c:v", "mpeg4", "-c:a", "aac", "-f", "matroska", film);
  for (const command of ["check", "frames"]) {
    const r = cli(env, command, film, "--out", path.join(dir, command));
    assert.ok(r.status === 0 || command === "check", r.stderr);
    assert.ok(fs.existsSync(path.join(dir, command)), r.stderr);
  }
  const track = path.join(dir, "tagged.mp4");
  ffmpeg("-f", "lavfi", "-i", "sine=f=440:r=48000:d=6", path.join(dir, "plain.wav"));
  fs.writeFileSync(track, Buffer.concat([id3(), fs.readFileSync(path.join(dir, "plain.wav"))]));
  assert.deepEqual(trackRefused(env, track), []);
  const kind = openedIn(log);
  assert.deepEqual([kind(film), kind(track)], [["matroska"], ["wav"]]);
  const reads = starts(log).filter((words) => words.includes(film));
  assert.ok(reads.filter((words) => words[0] === "ffprobe").length >= 2 && reads.filter((words) => words[0] === "ffmpeg").length >= 6, `${reads.length} reads`);
  for (const words of starts(log).filter((w) => w.includes(track))) assert.equal(words[words.indexOf("-skip_initial_bytes") + 1], String(id3().length), words.join(" "));
});

test("every start of ffprobe and ffmpeg that a render and its stills make names the kind of each file it opens: the track, the pictures and the run's own files", { skip: drawn }, () => {
  const dir = tmp();
  const log = tmp();
  const env = logged(log);
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  const at = (name) => path.join(dir, name);
  ffmpeg("-i", path.join(fixture, "screenshot-1.png"), "-vf", "scale=640:-2", at("shot.jpg"));
  ffmpeg("-i", path.join(fixture, "appstore-1.png"), "-vf", "scale=320:-2", at("phone.png"));
  ffmpeg("-f", "lavfi", "-i", "sine=f=220:r=48000:d=9", "-ac", "2", at("song.flac"));
  fs.renameSync(at("song.flac"), at("song.mp3"));
  fs.writeFileSync(at("film.json"), JSON.stringify({ version: 1, brand: "brand/brand.json", look: "launch", music: "song.mp3", clips: [
    { kind: "screen", seconds: 2, image: "brand/screenshot-1.png" }, { kind: "shots", seconds: 2, images: ["shot.jpg", "brand/screenshot-1.png"] },
    { kind: "phone", seconds: 2, image: "phone.png" }, { kind: "logo", seconds: 2, logo: "brand/logo-header.png", site: "acme-notes.example" }] }));
  const film = at("film.nut");
  for (const args of [["render", at("film.json"), "--output", film], ["check", film, "--out", at("check")], ["stills", at("film.json"), "--for", "og,ph"]]) {
    const r = cli(env, ...args);
    assert.ok(r.status === 0 || args[0] === "check", `${args[0]}: ${r.stderr}`);
  }
  assert.ok(fs.existsSync(path.join(at("check"), "CHECK.md")));
  const kind = openedIn(log);
  assert.deepEqual([at("song.mp3"), path.join(dir, "brand", "screenshot-1.png"), at("shot.jpg"), at("phone.png"), path.join(dir, "brand", "logo-header.png"), film].map(kind), [["flac"], ["png_pipe"], ["jpeg_pipe"], ["png_pipe"], ["png_pipe"], ["nut"]]);
});

// The look that tells a file's kind and the open that reads it are two: a
// list put in the file's place between them was read as what it is. It is
// read as the kind the look told now, which it is not, and a command says that
// the file changed while it worked. The file the list names is a pipe, whose
// first reader the test would be told of.
test("a film or a track replaced by a list of other files between the look at it and the start that opens it is read as the kind it was, so the file the list names is not opened", { skip: posix }, async () => {
  const dir = tmp();
  const at = (name) => path.join(dir, name);
  ffmpeg("-f", "lavfi", "-i", "testsrc2=s=160x96:r=25:d=6", "-f", "lavfi", "-i", "sine=f=440:r=48000:d=6", "-c:v", "mpeg4", "-c:a", "aac", at("good.mp4"));
  ffmpeg("-f", "lavfi", "-i", "sine=f=440:r=48000:d=6", at("good.wav"));
  assert.equal(spawnSync("mkfifo", [at("other.mp4")]).status, 0);
  const watch = spawn("sh", ["-c", `: > ${sh(at("other.mp4"))} && : > ${sh(at("opened"))}`], { stdio: "ignore" });
  try {
    const text = Object.fromEntries(LISTS);
    for (const [what, name] of [["a DASH manifest", "film.mp4"], ["an ffconcat list", "film.mp4"], ["a DASH manifest", "track.wav"], ["an ffconcat list", "track.wav"]]) {
      const track = name === "track.wav";
      fs.writeFileSync(at("list"), text[what]("other.mp4"));
      // As ffprobe opens it, and as ffmpeg opens one ffprobe read well.
      for (const program of track ? ["ffmpeg"] : ["ffprobe", "ffmpeg"]) {
        const said = `${what} as ${name}, put there as ${program} starts`;
        fs.rmSync(at(name), { force: true });
        fs.copyFileSync(at(track ? "good.wav" : "good.mp4"), at(name));
        const env = logged(tmp(), `case " $* " in *${sh(` ${at(name)} `)}*) [ $program != ${program} ] || cp ${sh(at("list"))} ${sh(at(name))};; esac`);
        if (track) {
          assert.deepEqual(trackRefused(env, at(name)), ['"music" "track" has no sound ffmpeg can read: give an audio file, such as a WAV, MP3, M4A or FLAC file, or a video with sound'], said);
        } else {
          for (const command of ["check", "frames"]) {
            fs.copyFileSync(at("good.mp4"), at(name));
            const r = cli(env, command, at(name), "--out", at("out"));
            assert.equal(r.status, 1, `${said}: ${r.stderr}`);
            assert.equal(r.stderr.split("\n")[0], `launch-film: Cannot read ${at(name)}: it changed while the run worked. Run it again once nothing writes to it`, said);
            assert.ok(!fs.existsSync(at("out")), said);
          }
        }
        assert.equal(fs.readFileSync(at(name), "utf8"), text[what]("other.mp4"), said);
        assert.ok(!fs.existsSync(at("opened")), `${said}: the file the list names was opened`);
      }
    }
  } finally {
    watch.kill("SIGKILL");
  }
});

test("a picture is told by its first bytes, and one of no kind told so is read by its name's extension alone", { skip }, () => {
  const file = path.join(tmp(), "picture.txt");
  for (const [format, heads] of Object.entries({ png_pipe: [HEADS.png_pipe[0], HEADS.apng[0]], jpeg_pipe: HEADS.jpeg_pipe, webp_pipe: [...HEADS.webp_pipe, ...HEADS.webp_anim], gif: HEADS.gif, bmp_pipe: HEADS.bmp_pipe, tiff_pipe: HEADS.tiff_pipe,
    ico: [Buffer.from([0, 0, 1, 0, 1, 0, 16, 16])], mov: [box("ftyp", latin("avif\0\0\0\0")), box("ftyp", latin("heic\0\0\0\0"))], svg_pipe: [latin("<svg xmlns='http://www.w3.org/2000/svg'/>"), latin(`<?xml version="1.0"?>\n<!-- ${"a logo ".repeat(9000)}-->\n<svg width="1">`)] })) {
    for (const [i, head] of heads.entries()) {
      fs.writeFileSync(file, head);
      assert.equal(tellPicture(file), format, `${format} ${i}`);
    }
  }
  // A TGA has no mark, and an MP4 is no picture.
  for (const body of [Buffer.from([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 8, 0, 24, 0x20]), HEADS.mov[0], latin("some notes\n")]) {
    fs.writeFileSync(file, body);
    assert.equal(tellPicture(file), null);
  }
  const dir = tmp();
  const tga = path.join(dir, "shot.tga");
  ffmpeg("-f", "lavfi", "-i", "color=c=red:s=8x6", "-frames:v", "1", "-update", "1", tga);
  assert.equal(tellPicture(tga), null);
  assert.deepEqual([pictureSize(tga).width, readPixels(tga).height], [8, 6]);
});
