"use strict";
// The copy that players take of a film some of them do not (players.js), made by the command as
// check prints it, for a film of each kind ffmpeg makes here.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { available, FFMPEG, probe } = require("../src/ffmpeg");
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
    const [before, after] = [probe(path.join(dir, name)), probe(copy)];
    assert.equal(sizeOf(after), size);
    assert.ok(Math.abs(after.duration - before.duration) < 0.06, `${before.duration} s, the copy ${after.duration} s`);
    assert.equal(after.channels, channels || before.channels);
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
  const plain = await checkFilm(make("plain.mp4", X264), { out: path.join(dir, "plain") });
  assert.equal(plain.checks.find((c) => c.name === "players").status, "pass");
  assert.doesNotMatch(fs.readFileSync(path.join(plain.dir, "CHECK.md"), "utf8"), /^## Players|This makes a copy/m);
});
