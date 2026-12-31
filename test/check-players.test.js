"use strict";
// The copy that players take of a film some of them do not (players.js), made by the command as
// check prints it, for a film of each kind ffmpeg makes here.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { available, FFMPEG, FFPROBE, probe } = require("../src/ffmpeg");
const { checkFilm } = require("../src/check");
const { tmp } = require("./tmp");

const skip = !available() ? "ffmpeg not found" : false;
const known = skip ? "" : spawnSync(FFMPEG, ["-hide_banner", "-encoders"], { encoding: "utf8" }).stdout;
const without = (...encoders) => skip || encoders.filter((one) => !new RegExp(`^ [VA]\\S+ ${one} `, "m").test(known)).map((one) => `this ffmpeg has no ${one}`)[0] || false;

// Each film, what makes it, and what the check says of it.
const PICTURE = ["-f", "lavfi", "-i", "testsrc2=s=160x90:r=25:d=1"];
const SOUND = ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1"];
const X264 = ["-c:v", "libx264", "-pix_fmt", "yuv420p"];
const AAC = ["-c:a", "aac", "-b:a", "96k"];
const films = [
  { name: "mpeg4.mp4", made: ["-c:v", "mpeg4", ...AAC], said: /^MPEG-4 and AAC in an MP4: Chrome shows no picture$/ },
  { name: "lines.mp4", made: ["-c:v", "libx264", "-pix_fmt", "yuv444p", "-vf", "crop=159:89:0:0:exact=1,setsar=1", ...AAC], said: /^H\.264 in 4:4:4 and AAC/, size: "158x88" },
  { name: "tag.mp4", needs: ["libx265"], made: ["-c:v", "libx265", "-x265-params", "log-level=none", "-tag:v", "hev1", ...AAC], said: /do not open it, for its tag, hev1; /, left: /^HEVC and AAC in an MP4: Chrome and Windows' own player show no picture where/ },
  { name: "sound.mp4", needs: ["libmp3lame"], made: [...X264, "-c:a", "libmp3lame"], said: /^H\.264 and MP3 in an MP4: .* play it without its sound$/ },
  { name: "web.webm", needs: ["libvpx-vp9", "libopus"], made: ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-pix_fmt", "yuv420p", "-c:a", "libopus"], said: /^VP9 and Opus in a WebM: / },
  { name: "box.mkv", made: [...X264, ...AAC], said: /^H\.264 and AAC in an MKV: / },
  { name: "edit.mov", made: ["-c:v", "prores_ks", "-c:a", "pcm_s16le"], said: /^ProRes and PCM in a MOV: / },
  // A film in an AVI, whose frames are stored in another order than they are shown in.
  { name: "order.avi", needs: ["libmp3lame"], made: [...X264, "-bf", "3", "-c:a", "libmp3lame"], said: /^H\.264 and MP3 in an AVI: / },
  // A small picture ahead of a large one, of which the film is the first.
  { name: "two.ts", made: ["-filter_complex", "[0:v]split[a][b];[b]scale=320:180[c]", "-map", "[a]", "-map", "[c]", "-map", "1:a", ...X264, ...AAC], said: /^H\.264 and AAC in an MPEG-TS: / },
  // The tag of transparent parts, as Chrome writes it into every recording it makes.
  { name: "tab.webm", needs: ["libvpx-vp9", "libopus"], made: ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-pix_fmt", "yuv420p", "-metadata:s:v:0", "alpha_mode=1", "-c:a", "libopus"], said: /^VP9 and Opus in a WebM: / },
  { name: "around.mp4", made: [...X264, "-af", "pan=5.1|c0=c0|c1=c0|c2=c0|c3=0*c0|c4=c0|c5=c0", "-c:a", "ac3"], said: /^H\.264 and AC-3 in an MP4: /, channels: 2 },
];
const sizeOf = ({ width, height }) => `${width}x${height}`;
const commandIn = (dir) => (/^This makes a copy [a-zA-Z ,]+: `ffmpeg (.+)`$/m.exec(fs.readFileSync(path.join(dir, "CHECK.md"), "utf8")) || [])[1];
const words = (line) => line.match(/"[^"]*"|\S+/g).map((one) => one.replace(/^"|"$/g, ""));

for (const { name, needs = [], made, said, left, size = "160x90", channels } of films) {
  test(`the command the check gives for ${name} makes a copy every player takes`, { skip: without("libx264", ...needs) }, async () => {
    const dir = tmp();
    const run = (args) => {
      const r = spawnSync(FFMPEG, ["-nostdin", "-v", "error", "-y", ...args], { cwd: dir, encoding: "utf8", timeout: 60_000 });
      assert.equal(r.status, 0, r.stderr);
    };
    run([...PICTURE, ...SOUND, ...made, name]);
    const first = await checkFilm(path.join(dir, name), { out: path.join(dir, "first") });
    const row = first.checks.find((c) => c.name === "players");
    assert.equal(row.status, "warn");
    assert.match(row.found, said);
    assert.equal(first.pass, true);
    const command = commandIn(first.dir);
    assert.equal(`ffmpeg ${command}`, row.copy);
    run(words(command));
    const copy = path.join(dir, `${path.parse(name).name}-copy.mp4`);
    const second = await checkFilm(copy, { out: path.join(dir, "second") });
    const now = second.checks.find((c) => c.name === "players");
    if (left) assert.match(now.found, left);
    else assert.deepEqual([now.status, now.found, now.not, now.copy], ["pass", "H.264 and AAC in an MP4", [], null]);
    assert.deepEqual(second.checks.filter((c) => c.name === "square pixels"), []);
    // Its frames are stored in another order than they are shown in, and it says when each is.
    const packets = spawnSync(FFPROBE, ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time,dts_time", "-of", "csv=p=0", copy], { encoding: "utf8", timeout: 60_000 }).stdout.split("\n").map((line) => line.split(",")).filter((times) => times.length > 1);
    assert.ok(packets.length >= 24 && packets.some(([at, decoded]) => at !== decoded), packets.join(" "));
    const [before, after] = [probe(path.join(dir, name)), probe(copy)];
    assert.equal(sizeOf(after), size);
    assert.ok(Math.abs(after.duration - before.duration) < 0.06, `${before.duration} s, the copy ${after.duration} s`);
    assert.equal(after.channels, channels || before.channels);
  });
}

// What the check reads of a film beside its codecs: HDR and transparent parts, of which no copy
// in H.264 is named, the fields of an interlaced one, and the tag of an MP3 in a MOV.
const told = [
  { name: "hdr.mp4", needs: ["libx265"], made: ["-vf", "setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc", "-c:v", "libx265", "-x265-params", "log-level=none:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc", "-tag:v", "hvc1"], command: null },
  { name: "clear.webm", needs: ["libvpx-vp9"], made: ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-pix_fmt", "yuva420p"], command: null },
  // An HEVC holds them as a layer of its own, which few an ffmpeg writes.
  { name: "layer.mov", needs: ["libx265"], layer: true, made: ["-vf", "format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lt(X,40),0,255)'", "-c:v", "libx265", "-x265-params", "log-level=none", "-tag:v", "hvc1"], command: null },
  { name: "fields.mpg", made: ["-vf", "setfield=tff", "-c:v", "mpeg2video", "-flags", "+ildct+ilme"], command: /"bwdif=mode=send_frame:deint=all,/ },
  { name: "sound.mov", needs: ["libmp3lame"], made: [...SOUND, ...X264, "-c:a", "libmp3lame"], command: null, status: "pass" },
];
for (const { name, needs = [], layer = false, made, command, status = "warn" } of told) {
  test(`the check reads of ${name} what decides on its copy`, { skip: without("libx264", ...needs) }, async (t) => {
    const dir = tmp();
    const none = "this ffmpeg writes no HEVC with transparent parts";
    if (layer && !/yuva420p/.test(spawnSync(FFMPEG, ["-hide_banner", "-h", "encoder=libx265"], { encoding: "utf8" }).stdout)) return t.skip(none);
    const r = spawnSync(FFMPEG, ["-nostdin", "-v", "error", "-y", ...PICTURE, ...made, path.join(dir, name)], { encoding: "utf8", timeout: 60_000 });
    if (layer && /alpha layer/.test(r.stderr)) return t.skip(none);
    assert.equal(r.status, 0, r.stderr);
    const row = (await checkFilm(path.join(dir, name), { out: path.join(dir, "out") })).checks.find((c) => c.name === "players");
    assert.equal(row.status, status, row.found);
    if (command) assert.match(row.copy, command);
    else assert.equal(row.copy, null);
  });
}

test("a film with a name a shell could act on is called film in the command, and one nobody refuses has no list of players", { skip: without("libx264") }, async () => {
  const dir = tmp();
  const make = (name, made) => {
    const r = spawnSync(FFMPEG, ["-nostdin", "-v", "error", "-y", ...PICTURE, ...made, path.join(dir, name)], { encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    return path.join(dir, name);
  };
  const odd = await checkFilm(make("my film $(1).mkv", X264), { out: path.join(dir, "odd") });
  assert.equal(`ffmpeg ${commandIn(odd.dir)}`, "ffmpeg -i film.mkv -c:v copy -movflags +faststart film-copy.mp4");
  assert.match(fs.readFileSync(path.join(odd.dir, "CHECK.md"), "utf8"), /^Run it in the film's folder, with the film's own name in place of film\.mkv\.$/m);
  // A recorder names its films by the day and the hour.
  const timed = await checkFilm(make("2026-12-31 14-03-22.mkv", X264), { out: path.join(dir, "timed") });
  assert.equal(`ffmpeg ${commandIn(timed.dir)}`, 'ffmpeg -i "2026-12-31 14-03-22.mkv" -c:v copy -movflags +faststart "2026-12-31 14-03-22-copy.mp4"');
  assert.match(fs.readFileSync(path.join(timed.dir, "CHECK.md"), "utf8"), /^Run it in the film's folder\.$/m);
  const copy = spawnSync(FFMPEG, ["-nostdin", "-v", "error", ...words(commandIn(timed.dir))], { cwd: dir, encoding: "utf8", timeout: 60_000 });
  assert.equal(copy.status, 0, copy.stderr);
  assert.ok(fs.existsSync(path.join(dir, "2026-12-31 14-03-22-copy.mp4")));
  const plain = await checkFilm(make("plain.mp4", X264), { out: path.join(dir, "plain") });
  assert.equal(plain.checks.find((c) => c.name === "players").status, "pass");
  assert.doesNotMatch(fs.readFileSync(path.join(plain.dir, "CHECK.md"), "utf8"), /^## Players|This makes a copy/m);
});

test("the copy keeps the pictures of a film whose frames come at uneven times, as a browser records a page, and a last one that stands stands in it too", { skip: without("libx264") }, async () => {
  const dir = tmp();
  const each = /^-fps_mode\b/m.test(spawnSync(FFMPEG, ["-hide_banner", "-h", "long"], { encoding: "utf8" }).stdout) ? ["-fps_mode", "passthrough"] : ["-vsync", "0"];
  const ran = (args) => {
    const r = spawnSync(FFMPEG, ["-nostdin", "-v", "error", "-y", ...args], { cwd: dir, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  // 47 pictures 64 to 86 ms apart, the last at 3.2 s. One film has a sound of 5 s beside them,
  // and the other says of itself alone that it is 5 s long, as a web app writes it into one.
  const page = ["-vf", "trim=end_frame=47,settb=1/1000,setpts='N*70+10*mod(N,3)+7*mod(N,5)'", ...each, "-enc_time_base:v", "1:1000", "-c:v", "mpeg4", "-q:v", "4"];
  ran(["-f", "lavfi", "-i", "testsrc2=s=160x90:r=30:d=9", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=5", ...page, ...AAC, "heard.mkv"]);
  ran(["-f", "lavfi", "-i", "testsrc2=s=160x90:r=30:d=9", ...page, "silent.mkv"]);
  // In H.264 the copy would be of the frames as they are stored, and the file says nothing of
  // how long the last one stands, so that a copy has it for no time.
  ran(["-f", "lavfi", "-i", "testsrc2=s=160x90:r=30:d=9", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=5", ...page.slice(0, page.indexOf("-c:v")), ...X264, "-crf", "10", "-bf", "0", ...AAC, "open.mkv"]);
  // And one whose length is the very time its last frame comes at, as ffmpeg's copy of a
  // recording states it: that frame has no time in it.
  fs.copyFileSync(path.join(dir, "silent.mkv"), path.join(dir, "ends.mkv"));
  const LAST = 46 * 70 + 10 * (46 % 3) + 7 * (46 % 5);
  for (const [name, states] of [["silent.mkv", 5000], ["open.mkv", 5000], ["ends.mkv", LAST]]) {
    const bytes = fs.readFileSync(path.join(dir, name));
    const length = bytes.indexOf(Buffer.from([0x44, 0x89, 0x88]));
    assert.ok(length > 0 && length < 4000, "it says how long it is near its start");
    bytes.writeDoubleBE(states, length + 3);
    for (const word of ["DURATION", "Lavf"]) for (let i = bytes.indexOf(word); i >= 0; i = bytes.indexOf(word)) bytes.write("X", i);
    // Nor does it name a rate, by which a frame would have a length.
    const rate = bytes.indexOf(Buffer.from([0x23, 0xe3, 0x83, 0x84]));
    if (rate > 0) bytes.set([0xec, 0x86], rate);
    fs.writeFileSync(path.join(dir, name), bytes);
  }
  for (const [name, ends] of [["heard", 5], ["silent", 5], ["open", 5], ["ends", LAST / 1000 + 0.07]]) {
    const { dir: out } = await checkFilm(path.join(dir, `${name}.mkv`), { out: path.join(dir, name) });
    ran(words(commandIn(out)));
    // Each picture stands in the copy from its own time on, to half a place of 60 a second:
    // 9 ms after it comes the copy shows the same.
    const alike = ran(["-i", `${name}.mkv`, "-i", `${name}-copy.mp4`, "-lavfi", "[0:v]setpts=PTS+0.009/TB[was];[was][1:v]psnr=f=-", ...each, "-f", "null", "-"]).split("\n").map((line) => /\bpsnr_avg:([\d.]+|inf)/.exec(line)).filter(Boolean).map((m) => (m[1] === "inf" ? 99 : Number(m[1])));
    assert.ok(alike.length >= 47 && alike.every((level) => level > 30), `${name}: ${alike.slice(0, 60).join(" ")}`);
    const { duration, picture } = probe(path.join(dir, `${name}-copy.mp4`));
    assert.ok(Math.abs(duration - ends) < 0.05 && Math.abs(picture - ends) < 0.05, `${name}: ${duration} s, its picture ${picture}`);
  }
});
