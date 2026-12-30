"use strict";
// Renders in Chrome and encodes with ffmpeg: skipped when either is missing.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { findChrome, launch, openPage, evaluate } = require("../src/chrome");
const { FFMPEG, available, probe, readPixels, mustRun } = require("../src/ffmpeg");
const { renderFilm } = require("../src/film");
const audio = require("../src/audio");
const { tmp, longFolder, WAITS, bigPicture, noisePicture, preload, sh, noChromeHere } = require("./tmp");

const skip = !findChrome() ? "Chrome not found" : !available() ? "ffmpeg not found" : noChromeHere;
const noShell = process.platform === "win32" ? "the stand-in ffmpeg is a shell script" : skip;
const cli = path.join(__dirname, "..", "bin", "launch-film.js");
const fixture = path.join(__dirname, "fixtures", "acme");
const TIMELINE = fs.readFileSync(path.join(__dirname, "..", "src", "runtime", "timeline.js"), "utf8");

async function withPage(body, fn) {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><script>${TIMELINE}</script></head><body>${body}</body></html>`);
  const browser = await launch({ W: 800, H: 600 });
  try {
    const { page } = await openPage(browser, dir, { W: 800, H: 600 });
    return await fn((expr) => evaluate(page, expr));
  } finally {
    browser.close();
  }
}

test("the timeline seeks tweens to a time", { skip }, async () => {
  await withPage(`<div id="a" style="width:100px;height:20px"></div><div id="b"></div><span id="c">0</span>
    <p id="t" style="font-size:40px;width:600px">Notes that think</p>`, async (js) => {
    await js(`window.tl = gsap.timeline({ paused: true });
      tl.from("#a", { y: 100, opacity: 0, duration: 1, ease: "none" }, 0.5);
      tl.fromTo("#b", { x: 0 }, { x: 200, duration: 1, ease: "none" }, 1);
      tl.to("#b", { x: "+=50", duration: 1, ease: "none" }, 2);
      const o = { v: 0 };
      tl.to(o, { v: 100, duration: 1, ease: "none", onUpdate() { document.getElementById("c").textContent = Math.round(o.v); } }, 0);
      window.split = new SplitText("#t", { type: "words", mask: "words" });
      tl.from(split.words, { yPercent: 100, duration: 0.5, stagger: 0.25, ease: "none" }, 0);
      true`);
    const at = (s) => js(`tl.seek(${s}); [getComputedStyle(a).opacity, a.style.transform, b.style.transform, c.textContent, split.words.map((w) => w.style.transform)]`);
    let [op, ta, tb, count, words] = await at(0);
    assert.equal(op, "0");
    assert.equal(ta, "translate(0px, 100px)");
    assert.equal(tb, "none");
    assert.equal(count, "0");
    assert.equal(words.length, 3);
    assert.equal(words[2], "translate(0%, 100%)");
    [op, ta, tb, count, words] = await at(1);
    assert.equal(op, "0.5");
    assert.equal(ta, "translate(0px, 50px)");
    assert.equal(count, "100");
    assert.equal(words[0], "none");
    [op, ta, tb] = await at(1.5);
    assert.equal(tb, "translate(100px, 0px)");
    // The relative tween starts where the fromTo ended.
    [op, ta, tb] = await at(2.5);
    assert.equal(tb, "translate(225px, 0px)");
    [op, ta, tb] = await at(4);
    assert.equal(op, "1");
    assert.equal(ta, "none");
    assert.equal(tb, "translate(250px, 0px)");
    // Words sit in masks that hide what is below their foot, and nothing else.
    assert.equal(await js(`split.words[0].parentElement.style.clipPath`), "inset(-3em -3em -0.15em)");
  });
});

test("eases, yoyo and an inline transform the element already has", { skip }, async () => {
  await withPage(`<div id="n" style="transform:rotate(-90deg)"></div><div id="y"></div><div id="k" style="transform:translateX(-50%)"></div>`, async (js) => {
    await js(`window.tl = gsap.timeline({ paused: true });
      tl.to("#n", { rotation: 0, duration: 1, ease: "power2.out" }, 0);
      tl.to("#y", { y: -10, duration: 1, ease: "sine.inOut", yoyo: true, repeat: 3 }, 0);
      tl.from("#k", { y: 40, duration: 1 }, 0); true`);
    const at = (s) => js(`tl.seek(${s}); [n.style.transform, y.style.transform, k.style.transform]`);
    let [n, y, k] = await at(0.5);
    assert.equal(n, "rotate(-11.25deg)");
    assert.equal(y, "translate(0px, -5px)");
    assert.match(k, /^translate\(-50%, 0%\) translate\(0px, /);
    [n, y, k] = await at(1.5);
    assert.equal(n, "none");
    assert.equal(y, "translate(0px, -5px)");
    [n, y, k] = await at(10);
    assert.equal(y, "none");
    assert.equal(k, "translate(-50%, 0%)");
    const eases = await js(`["expo.out", "back.out(1.7)", "power3.inOut", "none", "steps(4)"].map((e) => +gsap.parseEase(e)(0.5).toFixed(4))`);
    assert.deepEqual(eases, [0.9688, 1.0875, 0.5, 0.5, 0.5]);
  });
});

// A film of two clips, 5 s long, with the test brand.
const FILM = {
  version: 1, brand: "brand/brand.json", look: "launch", aspect: "16:9", music: true, sfx: true,
  clips: [
    { kind: "scene", seconds: 2.5, scene: { type: "opener", title: "Acme Notes", text: "Notes that think with you" } },
    { kind: "logo", seconds: 2.5, logo: "brand/logo-header.png", site: "acme-notes.example" },
  ],
};
// A folder holding the test brand and film.json, with `change` made to it.
function filmFolder(change = {}) {
  const dir = tmp();
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ ...FILM, ...change }));
  return dir;
}

// A film's sound, decoded to mono floats at 48 kHz.
function soundOf(file) {
  const r = spawnSync(FFMPEG, ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], { maxBuffer: 64 << 20 });
  assert.equal(r.status, 0, String(r.stderr));
  const out = new Float32Array(r.stdout.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = r.stdout.readFloatLE(4 * i);
  return out;
}

// A film rendered once, for the tests that need an earlier render: each
// gets a copy of its folder.
let rendered = null;
async function renderedFolder() {
  if (!rendered) {
    const dir = filmFolder();
    await renderFilm(path.join(dir, "film.json"), { jobs: 2 });
    rendered = dir;
  }
  const copy = tmp();
  fs.cpSync(rendered, copy, { recursive: true });
  return copy;
}

test("a short film renders with picture and sound", { skip, timeout: 240_000 }, async () => {
  const dir = filmFolder();
  const result = await renderFilm(path.join(dir, "film.json"), { jobs: 2 });
  rendered = dir;
  const info = probe(result.output);
  assert.equal(info.width, 1920);
  assert.equal(info.height, 1080);
  assert.ok(info.audio, "the film has sound");
  assert.ok(Math.abs(info.duration - 5) < 0.15, `duration ${info.duration}`);
  const timeline = JSON.parse(fs.readFileSync(path.join(dir, "film.timeline.json"), "utf8"));
  assert.deepEqual(timeline.clips.map((c) => c.start), [0, 2.5]);
  // A still from each clip is a picture, not a blank frame.
  for (const at of [1.6, 4.2]) {
    const still = path.join(dir, `still-${at}.png`);
    await mustRun(["-ss", String(at), "-i", result.output, "-frames:v", "1", still], "a still");
    const px = readPixels(still, 320);
    const lum = [];
    for (let i = 0; i < px.data.length; i += 4) lum.push(px.data[i] + px.data[i + 1] + px.data[i + 2]);
    const mean = lum.reduce((a, b) => a + b, 0) / lum.length;
    const spread = Math.sqrt(lum.reduce((a, b) => a + (b - mean) ** 2, 0) / lum.length);
    assert.ok(spread > 20, `the still at ${at} s has something on it (spread ${spread.toFixed(1)})`);
  }
});

test("a film plays the track film.json names, in place of the bed", { skip, timeout: 240_000 }, async () => {
  const dir = filmFolder({ music: "music/tone.wav", sfx: false });
  // 6 s of a 440 Hz tone: the beds hold nothing like it.
  const tone = new audio.Bus(6);
  for (let i = 0; i < tone.length; i++) tone.L[i] = tone.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / audio.SR);
  fs.mkdirSync(path.join(dir, "music"));
  audio.writeWav(path.join(dir, "music", "tone.wav"), tone);
  const result = await renderFilm(path.join(dir, "film.json"), { jobs: 2 });
  assert.ok(result.notes.some((n) => /^The music is music\/tone\.wav, at the bed's level, from the film's first frame to its end at 5\.00 s/.test(n)), result.notes.join(" | "));
  const sound = soundOf(result.output);
  // A 440 Hz tone crosses zero 880 times a second; a bed many times more.
  let crossings = 0;
  for (let i = audio.SR + 1; i < 4 * audio.SR; i++) if ((sound[i - 1] < 0) !== (sound[i] < 0)) crossings++;
  assert.ok(Math.abs(crossings / 3 - 880) < 20, `${(crossings / 3).toFixed(0)} zero crossings a second`);
  // Faded out at the end.
  const peak = (from, to) => sound.subarray(Math.round(from * audio.SR), Math.round(to * audio.SR)).reduce((p, v) => Math.max(p, Math.abs(v)), 0);
  const end = sound.length / audio.SR;
  assert.ok(peak(end - 0.05, end) < 0.1 * peak(1, 4), `the last 50 ms peak at ${peak(end - 0.05, end).toFixed(3)} against ${peak(1, 4).toFixed(3)}`);
});

// The skill checks a film at -14 LUFS, give or take 1 LU, and the render
// brings its sound there, with its true peak at -1.5 dBTP or under. In one
// pass, aimed at -16, the bed came out at -15.0 and a mastered track at
// -15.8, so the check failed.
test("a film's sound is brought to -14 LUFS, its true peak at -1.5 dBTP or under, with the bed and with a mastered track of the user's", { skip, timeout: 240_000 }, async () => {
  const { checkFilm } = require("../src/check");
  const measure = async (film) => (await checkFilm(film, { lufs: -14, out: path.join(tmp(), "check") })).audio;
  const bed = await renderedFolder();
  const withBed = await measure(path.join(bed, "film.mp4"));
  assert.ok(Math.abs(withBed.integrated + 14) <= 0.5, `the film with the bed measures ${withBed.integrated} LUFS`);
  assert.ok(withBed.truePeak <= -1.5, `the film with the bed peaks at ${withBed.truePeak} dBTP`);
  // A track mastered as musicfit writes one: -14 LUFS, its true peak at -1.
  const dir = filmFolder({ music: "music/track.wav" });
  fs.mkdirSync(path.join(dir, "music"));
  await mustRun(["-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.3:duration=7:sample_rate=48000", "-af", "lowpass=f=6000,loudnorm=I=-14:TP=-1:LRA=11", "-ar", "48000", "-ac", "2", path.join(dir, "music", "track.wav")], "a track");
  const result = await renderFilm(path.join(dir, "film.json"), { jobs: 2 });
  const withTrack = await measure(result.output);
  assert.ok(Math.abs(withTrack.integrated + 14) <= 0.5, `the film with the track measures ${withTrack.integrated} LUFS`);
  assert.ok(withTrack.truePeak <= -1.5, `the film with the track peaks at ${withTrack.truePeak} dBTP`);
});

// The AAC encoder lifts a sharp hit that the limiter held, by as much as two
// and a half dB in the films measured, so a film is measured once encoded
// and encoded again nearer -14 LUFS and under -1.5 dBTP. This stand-in lifts
// the sound of the film by 2 dB as it is encoded, past the limiter, as such
// an encoder would.
test("a film whose sound peaks above -1.5 dBTP once encoded is encoded again lower, at -14 LUFS", { skip: noShell, timeout: 240_000 }, async () => {
  const dir = await renderedFolder();
  const ffmpeg = standIn(`case " $* " in *" -map 1:a "*) for a do shift; case $a in volume=*) a="$a,volume=2dB";; esac; set -- "$@" "$a"; done;; esac`);
  const r = spawnSync(process.execPath, [cli, "render", path.join(dir, "film.json")], { encoding: "utf8", timeout: 200_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: ffmpeg } });
  assert.equal(r.status, 0, r.stderr);
  const { checkFilm } = require("../src/check");
  const { integrated, truePeak } = (await checkFilm(path.join(dir, "film.mp4"), { out: path.join(tmp(), "check") })).audio;
  assert.ok(truePeak <= -1.5, `the film peaks at ${truePeak} dBTP`);
  assert.ok(Math.abs(integrated + 14) <= 0.5, `the film measures ${integrated} LUFS`);
});

// The sound `bus` and a black picture as long, in `dir`, as a render has
// them when it lays the sound under the joined clips (film.js addSound):
// { video, wav, seconds }.
async function soundAndPicture(dir, bus) {
  const seconds = bus.length / audio.SR;
  const wav = path.join(dir, "sound.wav");
  audio.writeWav(wav, bus);
  const video = path.join(dir, "video.mp4");
  await mustRun(["-f", "lavfi", "-i", `color=c=black:s=320x240:r=25:d=${seconds.toFixed(3)}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", video], "a picture");
  return { video, wav, seconds };
}
// The effects of a short journal film: its opener and its logo close.
const JOURNAL_CUES = [{ sfx: "whoosh-short", at: 0.2, volume: 0.4 }, { sfx: "whoosh-short", at: 5.553, volume: 0.26 }, { sfx: "impact-bass-2", at: 5.833, volume: 0.42 },
  { sfx: "click", at: 6.283, volume: 0.3 }, { sfx: "key-press", at: 6.583, volume: 0.3 }];
// addSound run in a process of its own, with `ffmpeg` as its ffmpeg in its
// environment, which ffmpeg.js reads LAUNCH_FILM_FFMPEG from.
function addSoundWith(ffmpeg, { video, wav, seconds }, out) {
  const script = `require(${JSON.stringify(path.join(__dirname, "..", "src", "film.js"))}).addSound({ video: process.argv[1], wav: process.argv[2], out: process.argv[3], seconds: ${seconds}, ` +
    "tries: (n) => `${process.argv[3]}.${n}.mp4` }).then(() => {}, (e) => { console.error(e.message); process.exit(1); })";
  return spawnSync(process.execPath, ["-e", script, video, wav, out], { encoding: "utf8", timeout: 150_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: ffmpeg } });
}

// A film whose sound is mostly short peaks came out of loudnorm, which set
// the film's level then, a LU or two under -14, and the gain that would
// have brought it there passed -1.5 dBTP
// once encoded: the bed turned down to 0.2 under the effects, and a track of
// sparse hits, both at -16.1 LUFS. A limiter on the oversampled sound holds
// the peaks as the gain raises them.
test("a film whose sound is mostly short peaks is brought to -14 LUFS, its true peak at -1.5 dBTP or under: the bed at 0.2 under the effects, and a track of sparse hits", { skip: !available() && "ffmpeg not found", timeout: 240_000 }, async () => {
  const { addSound } = require("../src/film");
  const { checkFilm } = require("../src/check");
  const seconds = 32 / 3;
  const hits = new audio.Bus(seconds);
  for (let i = 0; i < hits.length; i++) hits.L[i] = hits.R[i] = 0.9 * Math.sin((2 * Math.PI * 880 * i) / audio.SR) * Math.exp(-40 * ((i / audio.SR) % 0.5));
  const sounds = {
    "the bed at 0.2": audio.mixFilm({ seconds, music: audio.music({ look: "journal", seconds, cuts: [0, seconds / 2], seed: 2 }).bus, cues: JOURNAL_CUES, musicGain: 0.2 }),
    "a track of sparse hits": audio.mixFilm({ seconds, music: audio.trackBus({ left: hits.L, right: hits.R, seconds }), cues: JOURNAL_CUES }),
  };
  for (const [what, bus] of Object.entries(sounds)) {
    const dir = tmp();
    const { video, wav } = await soundAndPicture(dir, bus);
    const out = path.join(dir, "film.mp4");
    await addSound({ video, wav, out, seconds, tries: (n) => path.join(dir, `sound-${n}.mp4`) });
    const { integrated, truePeak } = (await checkFilm(out, { lufs: -14, out: path.join(dir, "check") })).audio;
    assert.ok(Math.abs(integrated + 14) <= 0.5, `${what}: the film measures ${integrated} LUFS`);
    assert.ok(truePeak <= -1.5, `${what}: the film peaks at ${truePeak} dBTP`);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["check", "film.mp4", "sound.wav", "video.mp4"], `${what}: an encode was left`);
  }
});

// A film's level is set with one gain from what loudnorm measured over its
// sound, and a limiter holds the peaks the gain raises. loudnorm's own
// second pass worked in its dynamic mode, as the peaks a gain raised passed
// its limit, and flattened a track's drop from 9.5 dB over its build to 2.8.
test("a film's level is set with one gain from what loudnorm measured, so a track keeps its build and drop", { skip: process.platform === "win32" ? "the stand-in ffmpeg is a shell script" : !available() && "ffmpeg not found", timeout: 180_000 }, async () => {
  const { loudnormPass } = require("../src/ffmpeg");
  const { checkFilm } = require("../src/check");
  const dir = tmp();
  // A track of chords that rise 10 dB at 5 s, with a sharp click every
  // second, whose peaks stand far over its loudness, as a real track's hits
  // do. Brought to -14 LUFS they pass loudnorm's limit, so its second pass
  // worked in its dynamic mode and left a drop of 4.6 dB; chords alone it
  // raised in its linear mode, the drop kept, as one gain keeps it.
  const seconds = 10;
  const track = new audio.Bus(seconds + 1);
  for (let i = 0; i < track.length; i++) {
    const t = i / audio.SR;
    const chords = [110, 165, 220, 330, 495].reduce((sum, f, k) => sum + Math.sin(2 * Math.PI * f * t + k), 0) / 2;
    const click = 0.7 * Math.sin(2 * Math.PI * 1760 * t + 1) * Math.exp(-4000 * (t % 1));
    const v = (t < 5 ? 0.012 : 0.04) * chords + click;
    track.L[i] = v;
    track.R[i] = v * 0.9;
  }
  const film = await soundAndPicture(dir, audio.mixFilm({ seconds, music: audio.trackBus({ left: track.L, right: track.R, seconds }), cues: [] }));
  const measured = await loudnormPass(film.wav, "loudnorm=I=-14:TP=-1.5:LRA=11");
  // Each encode's filters, as a stand-in writes them down, and its whole call.
  const said = path.join(dir, "said");
  const called = path.join(dir, "called");
  const out = path.join(dir, "film.mp4");
  const r = addSoundWith(standIn(`case " $* " in *" -map 1:a "*) printf '%s\\n' "$*" >> ${sh(called)}; for a do [ "$prev" = "-af" ] && printf '%s\\n' "$a" >> ${sh(said)}; prev=$a; done;; esac`), film, out);
  assert.equal(r.status, 0, r.stderr);
  // With the coder ffmpeg took before 9.1, whose own can code one frame for ever where a sound begins after silence.
  for (const call of fs.readFileSync(called, "utf8").trim().split("\n")) assert.ok(call.includes(" -c:a aac -aac_coder twoloop -b:a 192k "), call);
  const filters = fs.readFileSync(said, "utf8").trim().split("\n");
  for (const af of filters) assert.match(af, /^volume=-?[\d.]+dB,aformat=channel_layouts=stereo,aresample=192000,alimiter=/);
  assert.ok(Math.abs(Number(/^volume=(-?[\d.]+)dB/.exec(filters[0])[1]) - (-14 - measured.integrated)) < 0.01, `${filters[0]} after ${measured.integrated} LUFS`);
  const { integrated, truePeak } = (await checkFilm(out, { lufs: -14, out: path.join(dir, "check") })).audio;
  assert.ok(Math.abs(integrated + 14) <= 0.5, `the film measures ${integrated} LUFS`);
  assert.ok(truePeak <= -1.5, `the film peaks at ${truePeak} dBTP`);
  // The drop stays about 10 dB over the build, the clicks held by the
  // limiter.
  const sound = soundOf(out);
  const rms = (from, to) => Math.sqrt(sound.subarray(Math.round(from * audio.SR), Math.round(to * audio.SR)).reduce((sum, v) => sum + v * v, 0) / ((to - from) * audio.SR));
  const drop = 20 * Math.log10(rms(5.5, 8.5) / rms(1, 4.5));
  assert.ok(drop > 8, `the drop is ${drop.toFixed(1)} dB over the build`);
});

// A journal film's bed has only its keys before the groove, and a film's
// level set with one gain keeps the bed as it is drawn: the bed sets them a
// few dB under the groove, where they sat 15 dB under it.
test("a journal film opens a few dB under its body", { skip: !available() && "ffmpeg not found", timeout: 180_000 }, async () => {
  const { addSound } = require("../src/film");
  const dir = tmp();
  const bar = 240 / audio.MOODS.journal.bpm;
  const cuts = [0, 2 * bar, 4 * bar, 6 * bar];
  const seconds = 8 * bar;
  const { video, wav } = await soundAndPicture(dir, audio.mixFilm({ seconds, music: audio.music({ look: "journal", seconds, cuts, seed: 4 }).bus, cues: JOURNAL_CUES }));
  const out = path.join(dir, "film.mp4");
  await addSound({ video, wav, out, seconds, tries: (n) => path.join(dir, `sound-${n}.mp4`) });
  const sound = soundOf(out);
  const power = (from, to) => sound.subarray(Math.round(from * audio.SR), Math.round(to * audio.SR)).reduce((sum, v) => sum + v * v, 0) / ((to - from) * audio.SR);
  const under = 10 * Math.log10(power(cuts[1], cuts[3]) / power(bar / 4, cuts[1]));
  assert.ok(under < audio.OPENING_UNDER + 2, `the film opens ${under.toFixed(1)} dB under its body`);
});

// The encoder's lift varies from one encode to the next, so the film kept is
// the encode nearest -14 LUFS at -1.5 dBTP or under, not the last. This
// stand-in sets the first encode 1 dB low, and every later one 24 dB louder
// than the sound with no limiter, whatever gain and limiter it was asked
// for, as no encoder does, so that none of those can be kept.
test("of the encodes, the one nearest -14 LUFS at -1.5 dBTP or under is kept, not the last", { skip: process.platform === "win32" ? "the stand-in ffmpeg is a shell script" : !available() && "ffmpeg not found", timeout: 180_000 }, async () => {
  const { checkFilm } = require("../src/check");
  const dir = tmp();
  const film = await soundAndPicture(dir, audio.mixFilm({ seconds: 5, music: audio.music({ look: "launch", seconds: 5, cuts: [0, 2.5], seed: 2 }).bus, cues: [] }));
  const count = path.join(dir, "count");
  const ffmpeg = standIn(`case " $* " in *" -map 1:a "*) n=$(cat ${sh(count)} 2>/dev/null || echo 0); echo $((n + 1)) > ${sh(count)}; ` +
    `for a do shift; case $a in volume=*) if [ "$n" = 0 ]; then a="$a,volume=-1dB"; else a="volume=24dB"; fi;; esac; set -- "$@" "$a"; done;; esac`);
  const out = path.join(dir, "film.mp4");
  const r = addSoundWith(ffmpeg, film, out);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Number(fs.readFileSync(count, "utf8")) > 2, "it did not encode again");
  const { integrated, truePeak } = (await checkFilm(out, { out: path.join(dir, "check") })).audio;
  assert.ok(truePeak <= -1.5, `the film kept peaks at ${truePeak} dBTP`);
  assert.ok(integrated > -16 && integrated < -14.5, `the film kept measures ${integrated} LUFS`);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.startsWith("film.mp4.")), [], "an encode was left");
});

// Every file in a folder, hidden ones too, with its bytes.
function snap(dir) {
  const seen = {};
  const walk = (at, rel) => {
    for (const name of fs.readdirSync(at).sort()) {
      const file = path.join(at, name);
      if (fs.lstatSync(file).isDirectory()) walk(file, `${rel}${name}/`);
      else seen[`${rel}${name}`] = fs.readFileSync(file).toString("base64");
    }
  };
  walk(dir, "");
  return seen;
}
// What a CLI run of that process id left in the temp folder.
const leftBy = (pid) => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("launch-film-") && n.includes(`-${pid}-`));
// Text to be found as it is by a RegExp.
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A stand-in for ffmpeg: a line of sh that may answer for it first ("$@"
// are the arguments), then the ffmpeg the tests run.
function standIn(line) {
  const file = path.join(tmp(), "ffmpeg");
  const real = process.env.LAUNCH_FILM_FFMPEG || "ffmpeg";
  fs.writeFileSync(file, `#!/bin/sh\n${line}\nexec '${real.replace(/'/g, "'\\''")}' "$@"\n`, { mode: 0o755 });
  return file;
}

// ffmpeg 4.4 on a full disk writes as much of a picture as fits and exits
// with 0. This stand-in writes each picture, then cuts it to half.
const CUTS_PICTURES = `case "$*" in *"-update 1"*) for last; do :; done; '${(process.env.LAUNCH_FILM_FFMPEG || "ffmpeg").replace(/'/g, "'\\''")}' "$@" || exit $?; ` +
  `size=$(wc -c < "$last"); head -c $((size / 2)) "$last" > "$last.cut" && mv "$last.cut" "$last"; exit 0;; esac`;

test("a clip whose picture ffmpeg cuts short leaves out the blurred ground, and fails for the phone's screen and the logo", { skip: process.platform === "win32" ? "the stand-in ffmpeg is a shell script" : !available() && "ffmpeg not found" }, () => {
  // Each clip's page is made as a render makes it, with the stand-in in
  // the environment of a process of its own, which launch-film reads
  // LAUNCH_FILM_FFMPEG from. The logo's mark cut short is the disk's fault, not the logo's: no
  // other logo is tried for it.
  const dir = filmFolder({ clips: [
    { kind: "screen", seconds: 2.5, image: "brand/screenshot-1.png", mode: "pan" },
    { kind: "phone", seconds: 2.5, image: "brand/appstore-1.png" },
    { kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" },
  ] });
  const script = `
const fs = require("fs");
const path = require("path");
const { loadFilm, buildClip, brandColours } = require(${JSON.stringify(path.join(__dirname, "..", "src", "film.js"))});
const loaded = loadFilm(process.argv[1]);
const fonts = { css: "", head: "Inter", body: "Inter", label: "JetBrains Mono", weight: { head: 700, body: 500 } };
(async () => {
  const said = [];
  for (const clip of loaded.clips) {
    clip.render = clip.seconds;
    const work = fs.mkdtempSync(path.join(process.argv[2], "work-"));
    const ctx = { look: "launch", port: false, fonts, colours: brandColours(loaded.brand), work, lang: "", brand: loaded.brand, notes: [] };
    said.push(await buildClip(clip, ctx).then((page) => ({ files: Object.keys(page.files), soft: page.html.includes("soft.jpg") }), (err) => ({ error: err.message })));
  }
  process.stdout.write(JSON.stringify(said));
})();
`;
  const r = spawnSync(process.execPath, ["-e", script, path.join(dir, "film.json"), tmp()], { encoding: "utf8", timeout: 120_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: standIn(CUTS_PICTURES) } });
  assert.equal(r.status, 0, r.stderr);
  const [screen, phone, logo] = JSON.parse(r.stdout);
  assert.deepEqual(screen, { files: ["capture.png"], soft: false });
  assert.deepEqual(phone, { error: "clip 2: the picture was cut short, most often because the disk is full" });
  assert.deepEqual(logo, { error: "writing a picture: the picture was cut short, most often because the disk is full" });
});

// Each of a page's files goes to Chrome in one DevTools message: a picture of
// more than Chrome takes in one got no answer, and the page waited out its
// load. A film that named a screenshot of 80 MB rendered when pages were
// opened from the disk.
test("a picture larger than Chrome takes in one file goes to the page as a copy no larger than the page draws it, and a smaller one as it is", { skip: !available() && "ffmpeg not found", timeout: 120_000 }, async () => {
  const { loadFilm, buildClip, brandColours } = require("../src/film");
  const { PAGE_FILE_MAX } = require("../src/chrome");
  const dir = filmFolder({ clips: [
    { kind: "screen", seconds: 2.5, image: "big.bmp", mode: "pan" },
    { kind: "screen", seconds: 2.5, image: "big.bmp", mode: "zoom", box: [3000, 2000, 600, 300] },
    { kind: "shots", seconds: 2.5, images: ["big.bmp", "brand/appstore-1.png"] },
    { kind: "screen", seconds: 2.5, image: "brand/screenshot-1.png", mode: "pan" },
    { kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" },
  ] });
  assert.ok(fs.statSync(bigPicture(dir)).size > PAGE_FILE_MAX);
  const loaded = loadFilm(path.join(dir, "film.json"));
  assert.deepEqual(loaded.problems, []);
  const fonts = { css: "", head: "Inter", body: "Inter", label: "JetBrains Mono", weight: { head: 700, body: 500 } };
  const ctx = { look: "launch", port: false, fonts, colours: brandColours(loaded.brand), work: tmp(), lang: "", brand: loaded.brand, notes: [] };
  const pages = [];
  for (const clip of loaded.clips.slice(0, 4)) {
    clip.render = clip.seconds;
    pages.push(await buildClip(clip, ctx));
  }
  // The size of a picture a page is given.
  const sizeOf = (data) => {
    const file = path.join(tmp(), "picture");
    fs.writeFileSync(file, data);
    const info = probe(file);
    return [info.width, info.height];
  };
  const [pan, zoom, shots, small] = pages;
  // A pan draws the window at most 1536 px wide and pushes in by 7 %; a zoom
  // moves the camera in up to 2.8 times; a card is about 800 px tall. Each
  // copy keeps the picture's shape.
  const [panW, panH] = sizeOf(pan.files["capture.jpg"]);
  assert.ok(panW >= 1536 * 0.199 * 1.07 && panW <= 1536 * 1.07 * 1.25 && Math.abs(panW / panH - 6400 / 4200) < 0.01, `the pan's copy is ${panW}x${panH}`);
  const [zoomW] = sizeOf(zoom.files["capture.jpg"]);
  assert.ok(zoomW > 2 * panW && zoomW < 6400, `the zoom's copy is ${zoomW} wide`);
  const [, shotH] = sizeOf(shots.files["shot-0.jpg"]);
  assert.ok(shotH >= 800 && shotH <= 1200, `the card's copy is ${shotH} tall`);
  for (const data of [pan.files["capture.jpg"], zoom.files["capture.jpg"], shots.files["shot-0.jpg"]]) assert.ok(data.length < PAGE_FILE_MAX, `${data.length} bytes`);
  // A picture Chrome takes as it is goes as it is.
  assert.ok(shots.files["shot-1.png"].equals(fs.readFileSync(path.join(dir, "brand", "appstore-1.png"))));
  assert.ok(small.files["capture.png"].equals(fs.readFileSync(path.join(dir, "brand", "screenshot-1.png"))));
});

// Chrome draws neither a TGA nor a TIFF: a screen or shots clip that named
// one was an empty window, and the render ended well. Nor does it draw a JPEG
// behind a line end, as a server's program can send one.
test("a picture of a kind Chrome does not draw goes to the page as a copy of a kind it does, in its own size and colours, and one of a kind it draws as it is", { skip: !available() && "ffmpeg not found", timeout: 120_000 }, async () => {
  const { loadFilm, buildClip, brandColours } = require("../src/film");
  const kinds = ["tga", "tif", "ppm", "bmp", "gif", "jpg", "jpeg"];
  const dir = filmFolder({ clips: [
    ...kinds.map((kind) => ({ kind: "screen", seconds: 2.5, image: `shot.${kind}`, mode: "pan" })),
    { kind: "shots", seconds: 2.5, images: ["shot.tga", "shot.tif", "shot.bmp"] },
    { kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" },
  ] });
  for (const kind of kinds) {
    const made = spawnSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "color=c=0x2060C0:s=640x400,drawbox=x=0:y=0:w=320:h=400:c=0xE0A020:t=fill", "-frames:v", "1", "-update", "1", path.join(dir, `shot.${kind}`)], { encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
  }
  const late = path.join(dir, "shot.jpeg");
  fs.writeFileSync(late, Buffer.concat([Buffer.from("\r\n"), fs.readFileSync(late)]));
  const loaded = loadFilm(path.join(dir, "film.json"));
  assert.deepEqual(loaded.problems, []);
  const fonts = { css: "", head: "Inter", body: "Inter", label: "JetBrains Mono", weight: { head: 700, body: 500 } };
  const ctx = { look: "launch", port: false, fonts, colours: brandColours(loaded.brand), work: tmp(), lang: "", brand: loaded.brand, notes: [] };
  const given = {};
  for (const [i, clip] of loaded.clips.slice(0, -1).entries()) {
    clip.render = clip.seconds;
    const { files } = await buildClip(clip, ctx);
    if (clip.kind === "screen") given[kinds[i]] = files["capture.jpg"];
    else ["tga in shots", "tif in shots", "bmp in shots"].forEach((name, k) => (given[name] = files[`shot-${k}.jpg`]));
  }
  for (const [name, data] of Object.entries(given)) {
    const file = path.join(dir, `shot.${name.split(" ")[0]}`);
    if (/^(bmp|gif|jpg)/.test(name)) {
      assert.ok(data.equals(fs.readFileSync(file)), `${name}: given as it is`);
      continue;
    }
    assert.equal(data.toString("hex", 0, 3), "ffd8ff", name);
    const copy = path.join(tmp(), "copy.jpg");
    fs.writeFileSync(copy, data);
    const [was, now] = [file, copy].map((at) => readPixels(at, 64));
    assert.deepEqual([now.sourceWidth, now.sourceHeight], [640, 400], name);
    for (const at of [4 * (20 * 64 + 10), 4 * (20 * 64 + 50)]) for (let c = 0; c < 3; c++) assert.ok(Math.abs(was.data[at + c] - now.data[at + c]) < 12, `${name}: ${[...now.data.subarray(at, at + 3)]} for ${[...was.data.subarray(at, at + 3)]}`);
  }
});

// A zoom onto a small box draws the capture up to about 4 times the
// window's width, so a detailed picture of 5900 px was copied as it was, and
// the copy, still 68 MB, failed the clip in the page's own name for it.
test("a copy still larger than Chrome takes in one file is made smaller until it fits", { skip: !available() && "ffmpeg not found", timeout: 180_000 }, async () => {
  const { loadFilm, buildClip, brandColours } = require("../src/film");
  const { PAGE_FILE_MAX } = require("../src/chrome");
  const dir = filmFolder({ clips: [{ kind: "screen", seconds: 2.5, image: "noise.png", mode: "zoom", box: [100, 100, 300, 200] }, { kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] });
  const file = noisePicture(dir, "noise.png", 5900, 3000, { alpha: true });
  assert.ok(fs.statSync(file).size > PAGE_FILE_MAX);
  const loaded = loadFilm(path.join(dir, "film.json"));
  assert.deepEqual(loaded.problems, []);
  const fonts = { css: "", head: "Inter", body: "Inter", label: "JetBrains Mono", weight: { head: 700, body: 500 } };
  const ctx = { look: "launch", port: false, fonts, colours: brandColours(loaded.brand), work: tmp(), lang: "", brand: loaded.brand, notes: [] };
  const clip = loaded.clips[0];
  clip.render = clip.seconds;
  const page = await buildClip(clip, ctx);
  const data = page.files["capture.png"];
  assert.ok(data.length <= PAGE_FILE_MAX, `${data.length} bytes`);
  const copy = path.join(tmp(), "copy.png");
  fs.writeFileSync(copy, data);
  const info = probe(copy);
  // As large as fits, in the picture's shape.
  assert.ok(info.width > 4000 && info.width < 5900 && Math.abs(info.width / info.height - 5900 / 3000) < 0.01, `the copy is ${info.width}x${info.height}`);
});

// On Linux from a temp folder whose path is longer than the 1023 bytes some
// ffmpegs take for a picture's (src/ffmpeg.js) as well: the copy of the
// screenshot, its blurred ground and the logo's picture are made there, and
// Chrome, whose socket has no room there, makes it in its profile.
test("a film whose screenshot is larger than Chrome takes in one file renders, on Linux from a temp folder of 1100 bytes, and leaves nothing there", { skip, timeout: 240_000 }, () => {
  const dir = filmFolder({ clips: [{ kind: "screen", seconds: 2.5, image: "big.bmp", mode: "pan" }, { kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] });
  bigPicture(dir);
  const temp = process.platform === "linux" ? longFolder(tmp(), 1100) : tmp();
  const r = spawnSync(process.execPath, [cli, "render", path.join(dir, "film.json"), "--jobs", "1"], { encoding: "utf8", timeout: 220_000, env: { ...process.env, TMPDIR: temp } });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Math.abs(probe(path.join(dir, "film.mp4")).duration - 5) < 0.15);
  assert.deepEqual(fs.readdirSync(temp), []);
});

test("a render that fails keeps the earlier film", { skip: noShell, timeout: 240_000 }, async () => {
  const dir = await renderedFolder();
  const before = snap(dir);
  // ffmpeg -y empties the file it writes before it fails: the film, as the
  // sound goes in.
  const ffmpeg = standIn(`case "$*" in *"-map 1:a"*) for last; do :; done; : > "$last"; echo 'stand-in: no sound today' >&2; exit 1;; esac`);
  const r = spawnSync(process.execPath, [cli, "render", path.join(dir, "film.json")], { encoding: "utf8", timeout: 200_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: ffmpeg } });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /adding the sound: ffmpeg failed: stand-in: no sound today\n/);
  // The last line says the film's folder is as it was.
  assert.ok(r.stderr.endsWith(`\nlaunch-film: ${dir} is as it was.\n`), r.stderr);
  assert.deepEqual(snap(dir), before);
  assert.deepEqual(leftBy(r.pid), []);
  // So does a render whose sound cannot be measured.
  const measuring = standIn(`case "$*" in *print_format=json*) echo 'stand-in: no measure today' >&2; exit 1;; esac`);
  const m = spawnSync(process.execPath, [cli, "render", path.join(dir, "film.json")], { encoding: "utf8", timeout: 200_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: measuring } });
  assert.equal(m.status, 1, m.stderr);
  assert.match(m.stderr, /measuring the sound: ffmpeg failed: stand-in: no measure today\n/);
  assert.ok(m.stderr.endsWith(`\nlaunch-film: ${dir} is as it was.\n`), m.stderr);
  assert.deepEqual(snap(dir), before);
  assert.deepEqual(leftBy(m.pid), []);
});

// libx264 takes one and a half threads for every processor it sees, and its
// memory grows with them: a clip's encoder held about 1 GB on a machine of
// 24, and two clips at once ran a container of 2 GB out of memory there.
// Here the machine says it has 24 processors, then 3.
test("libx264 and the join's decoders are given threads of their own, shared by the clips that render at once", { skip: noShell, timeout: 240_000 }, async () => {
  const dir = await renderedFolder();
  const cpus = path.join(tmp(), "cpus.js");
  fs.writeFileSync(cpus, 'require("os").availableParallelism = () => Number(process.env.LAUNCH_FILM_TEST_CPUS);\n');
  for (const [n, clip, join] of [[24, 6, 6], [3, 2, 4]]) {
    const calls = path.join(tmp(), "calls");
    const r = spawnSync(process.execPath, ["--require", cpus, cli, "render", path.join(dir, "film.json"), "--jobs", "2"], { encoding: "utf8", timeout: 200_000,
      env: { ...process.env, LAUNCH_FILM_FFMPEG: standIn(`printf '%s\\n' "$*" >> ${sh(calls)}`), LAUNCH_FILM_TEST_CPUS: String(n) } });
    assert.equal(r.status, 0, r.stderr);
    const said = fs.readFileSync(calls, "utf8").trim().split("\n");
    const encoders = said.filter((c) => c.includes(" image2pipe "));
    assert.equal(encoders.length, 2, `${n} processors: ${encoders.length} clip encoders`);
    for (const c of encoders) assert.match(c, new RegExp(` -c:v libx264 -preset veryfast -crf 15 -threads ${clip} `), `${n} processors: ${c}`);
    const joins = said.filter((c) => c.includes("xfade="));
    assert.equal(joins.length, 1, `${n} processors: ${joins.length} joins`);
    assert.equal(joins[0].split(` -threads ${join} -f mov -i `).length - 1, 2, `${n} processors, the clips decoded: ${joins[0]}`);
    assert.match(joins[0], new RegExp(` -c:v libx264 -preset medium -crf 18 -threads ${join} `), `${n} processors, the join: ${joins[0]}`);
  }
});

// ffmpeg 4.4.2 on a full disk, as it writes the film with its sound: what it
// says, naming the file it writes.
const FILLS_THE_DISK = `case "$*" in *"-map 1:a"*) for last; do :; done; : > "$last"; ` +
  `printf 'av_interleaved_write_frame(): No space left on device\\n    Last message repeated 1 times\\nError writing trailer of %s: No space left on device\\n' "$last" >&2; exit 1;; esac`;

// A disk filled as the sound went in was said in ffmpeg's words, which named
// the hidden name of an encode as a file in the film's folder, and said a
// line again, with no word of what to do.
test("a render that fills the disk as it lays the sound names the film it would make and the disk, with what to do", { skip: noShell, timeout: 240_000 }, async () => {
  const dir = await renderedFolder();
  const before = snap(dir);
  const r = spawnSync(process.execPath, [cli, "render", path.join(dir, "film.json")], { encoding: "utf8", timeout: 200_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: standIn(FILLS_THE_DISK) } });
  assert.equal(r.status, 1, r.stderr);
  const film = path.join(dir, "film.mp4");
  assert.ok(r.stderr.endsWith(`\nlaunch-film: adding the sound: ffmpeg failed: av_interleaved_write_frame(): No space left on device | Error writing trailer of the new ${film}: No space left on device. ` +
    `The disk of ${dir} is full: free some room and run again\nlaunch-film: ${dir} is as it was.\n`), r.stderr);
  assert.deepEqual(snap(dir), before);
  assert.deepEqual(leftBy(r.pid), []);
});

test("an encode that fills the disk is named as the film it would become", { skip: process.platform === "win32" ? "the stand-in ffmpeg is a shell script" : !available() && "ffmpeg not found", timeout: 120_000 }, async () => {
  const dir = tmp();
  const film = await soundAndPicture(dir, audio.mixFilm({ seconds: 2, music: null, cues: [{ sfx: "click", at: 0.5, volume: 0.5 }] }));
  const out = path.join(dir, "film.mp4");
  const r = addSoundWith(standIn(FILLS_THE_DISK), film, out);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, `adding the sound: ffmpeg failed: av_interleaved_write_frame(): No space left on device | Error writing trailer of ${out}: No space left on device. ` +
    `The disk of ${dir} is full: free some room and run again\n`);
});

// makersmcp's worker copies an earlier job's folder into a new job's as its
// own files, which the job's user may read and not write, in a folder it may
// write in. A render there failed once every clip had rendered, refused as
// if the user had made the earlier film read-only. Here lstat calls the
// earlier film and timeline another user's, and this user may not write them.
test("a render replaces an earlier film of another user's that it may not write, in a folder it may write in", { skip: ((process.platform === "win32" || process.getuid() === 0) ? "a file its user may not write" : skip) || noChromeHere, timeout: 240_000 }, async () => {
  const dir = await renderedFolder();
  for (const name of ["film.mp4", "film.timeline.json"]) fs.chmodSync(path.join(dir, name), 0o444);
  const earlier = ["film.mp4", "film.timeline.json"].map((name) => fs.statSync(path.join(dir, name)).ino);
  const theirs = path.join(tmp(), "theirs.js");
  fs.writeFileSync(theirs, `const fs = require("fs");
const theirs = new Set(${JSON.stringify(["film.mp4", "film.timeline.json"].map((name) => path.join(dir, name)))});
const real = fs.lstatSync;
fs.lstatSync = (at, ...rest) => {
  const s = real(at, ...rest);
  if (s && theirs.has(at)) s.uid += 1;
  return s;
};
`);
  const r = spawnSync(process.execPath, ["--require", theirs, cli, "render", path.join(dir, "film.json")], { encoding: "utf8", timeout: 200_000 });
  assert.equal(r.status, 0, r.stderr);
  // New files, made by this user as a new file is made.
  for (const [k, name] of ["film.mp4", "film.timeline.json"].entries()) {
    const now = fs.statSync(path.join(dir, name));
    assert.notEqual(now.ino, earlier[k], `${name} is the earlier one`);
    assert.ok(now.mode & 0o200, `${name} is the earlier one`);
  }
  assert.equal(probe(path.join(dir, "film.mp4")).width, 1920);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.startsWith(".launch-film-")), []);
  assert.deepEqual(leftBy(r.pid), []);
});

test("a render whose clip encoder stops ends with its words and keeps the earlier film", { skip: noShell, timeout: 240_000 }, async () => {
  const dir = await renderedFolder();
  const before = snap(dir);
  // An ffmpeg that cannot write the clip stops before it reads a frame, as
  // on a full disk.
  const ffmpeg = standIn(`case "$*" in *image2pipe*) echo 'stand-in: No space left on device' >&2; exit 1;; esac`);
  const r = spawnSync(process.execPath, [cli, "render", path.join(dir, "film.json"), "--jobs", "1"], { encoding: "utf8", timeout: 120_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: ffmpeg } });
  assert.equal(r.status, 1, `${r.signal || r.status}: ${r.stderr}`);
  // It says which clip it stopped, as ffmpeg's own words do not, and that
  // the disk of the temp folder, where the clips are made, is full.
  assert.match(r.stderr, new RegExp(`^launch-film: rendering clip 1: ffmpeg failed: stand-in: No space left on device\\. The disk of ${escape(os.tmpdir())} is full: free some room and run again\n`, "m"));
  assert.deepEqual(snap(dir), before);
  assert.deepEqual(leftBy(r.pid), []);
});

// The system kills a clip's encoder when memory runs out, as it did with two
// clips at once in a container of 2 GB, and the render said only that.
test("a render whose clip encoder the system kills says to render one clip at a time", { skip: noShell, timeout: 240_000 }, async () => {
  const dir = await renderedFolder();
  const before = snap(dir);
  const ffmpeg = standIn(`case "$*" in *image2pipe*) kill -9 $$;; esac`);
  const r = spawnSync(process.execPath, [cli, "render", path.join(dir, "film.json")], { encoding: "utf8", timeout: 120_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: ffmpeg } });
  assert.equal(r.status, 1, `${r.signal || r.status}: ${r.stderr}`);
  assert.match(r.stderr, new RegExp(`^launch-film: rendering clip [12]: ${escape("ffmpeg was stopped by SIGKILL, most often because the system ran out of memory: run again once more of it is free, or with --jobs 1 to render one clip at a time")}\n`, "m"));
  assert.ok(r.stderr.endsWith(`\nlaunch-film: ${dir} is as it was.\n`), r.stderr);
  assert.deepEqual(snap(dir), before);
  assert.deepEqual(leftBy(r.pid), []);
});

test("a render whose ffmpeg stops reading its frames and then fails says so, and does not wait forever", { skip: noShell, timeout: 240_000 }, async () => {
  const dir = await renderedFolder();
  const before = snap(dir);
  // It reads nothing while the pipe fills up, then stops, as an ffmpeg does
  // that has lost its disk while it works.
  const ffmpeg = standIn(`case "$*" in *image2pipe*) sleep 4; echo 'stand-in: No space left on device' >&2; exit 1;; esac`);
  const r = spawnSync(process.execPath, [cli, "render", path.join(dir, "film.json"), "--jobs", "1"], { encoding: "utf8", timeout: 120_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: ffmpeg } });
  assert.equal(r.status, 1, `${r.signal || r.status}: ${r.stderr}`);
  assert.match(r.stderr, new RegExp(`^launch-film: rendering clip 1: ffmpeg failed: stand-in: No space left on device\\. The disk of ${escape(os.tmpdir())} is full: free some room and run again\n`, "m"));
  assert.deepEqual(snap(dir), before);
});

test("a render whose ffmpeg cannot be started says so in a line of its own before any work", { skip, timeout: 240_000 }, async () => {
  const dir = await renderedFolder();
  const before = snap(dir);
  // The same with an --output of a kind that ffmpeg is tried on first, where
  // the render was refused as one ffmpeg cannot write a .avi file in.
  for (const output of [[], ["--output", path.join(dir, "film.avi")]]) {
    const r = spawnSync(process.execPath, [cli, "render", path.join(dir, "film.json"), "--jobs", "1", ...output], { encoding: "utf8", timeout: 120_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: path.join(dir, "no-such-ffmpeg") } });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film needs ffmpeg, and LAUNCH_FILM_FFMPEG points to ${path.join(dir, "no-such-ffmpeg")}, which is not there. ` +
      "Set LAUNCH_FILM_FFMPEG to an ffmpeg 4.4 or newer, or unset it and install one (brew install ffmpeg, sudo apt install ffmpeg or winget install ffmpeg).\n", output.join(" "));
  }
  assert.deepEqual(snap(dir), before);
});

// A stand-in Chrome on the DevTools pipe. It answers every call, but leaves
// Target.createTarget unanswered with STAND_IN=no-tab, as a Chrome too busy
// to answer, or is killed there with STAND_IN=killed, as by the system when
// it runs out of memory; and it never says that a page has loaded. With
// STAND_IN=crash it says the page's process crashed as the page is opened,
// as when the system ends that process; with STAND_IN=capture the page loads
// and Chrome refuses its second frame, as Chrome short of memory did.
function pipeChrome() {
  const dir = tmp();
  const script = path.join(dir, "chrome.js");
  const frame = spawnSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "color=c=black:s=64x36", "-frames:v", "1", "-f", "mjpeg", "-"]).stdout.toString("base64");
  fs.writeFileSync(script, `const fs = require("fs");
const say = (msg) => fs.writeSync(4, JSON.stringify(msg) + "\\0");
let buf = Buffer.alloc(0);
let shots = 0;
fs.createReadStream(null, { fd: 3 }).on("data", (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  for (let i; (i = buf.indexOf(0)) >= 0; ) {
    const msg = JSON.parse(buf.subarray(0, i).toString());
    buf = buf.subarray(i + 1);
    if (msg.method === "Browser.close") process.exit(0);
    if (msg.method === "Target.createTarget" && process.env.STAND_IN === "no-tab") continue;
    if (msg.method === "Target.createTarget" && process.env.STAND_IN === "killed") process.kill(process.pid, "SIGKILL");
    if (msg.method === "Page.captureScreenshot" && ++shots === 2) {
      say({ id: msg.id, error: { code: -32000, message: "Unable to capture screenshot" } });
      continue;
    }
    const result = msg.method === "Target.createTarget" ? { targetId: "t" } : msg.method === "Target.attachToTarget" ? { sessionId: "s" }
      : msg.method === "Runtime.evaluate" ? { result: { value: [] } } : msg.method === "Page.captureScreenshot" ? { data: "${frame}" } : {};
    say({ id: msg.id, result });
    if (msg.method === "Page.navigate" && process.env.STAND_IN === "crash") say({ method: "Inspector.targetCrashed", params: {}, sessionId: "s" });
    if (msg.method === "Page.navigate" && process.env.STAND_IN === "capture") say({ method: "Page.loadEventFired", params: { timestamp: 1 }, sessionId: "s" });
  }
});
${WAITS}`);
  const chrome = path.join(dir, "chrome");
  fs.writeFileSync(chrome, `#!/bin/sh\nexec '${process.execPath.replace(/'/g, "'\\''")}' '${script.replace(/'/g, "'\\''")}' "$@"\n`, { mode: 0o755 });
  // The CLI's waits on Chrome, 60 s for an answer and 30 s for a page to
  // load, cut to a moment and a half; but for each Chrome's start, which a
  // loaded machine can take a while over: its first call, which launch()
  // sends as it starts it, two Chromes at once when two clips render.
  const stub = path.join(dir, "stub.js");
  fs.writeFileSync(stub, `if (/launch-film\\.js$/.test(process.argv[1] || "")) {
  const real = global.setTimeout;
  global.setTimeout = (fn, ms, ...rest) => {
    if (ms === 60000 && /\\n\\s+at launch \\(/.test(new Error().stack)) return real(fn, ms, ...rest);
    return real(fn, ms === 60000 || ms === 30000 ? 1500 : ms, ...rest);
  };
}`);
  return { chrome, env: { LAUNCH_FILM_CHROME: chrome, NODE_OPTIONS: preload(stub) } };
}

test("a Chrome too slow to answer, short of memory or that cannot be started ends the render with what happened and what to do", { skip: (process.platform === "win32" ? "the stand-in Chrome is a shell script" : !available() && "ffmpeg not found") || noChromeHere, timeout: 180_000 }, () => {
  const dir = filmFolder({ clips: [FILM.clips[0]] });
  const two = filmFolder();
  const before = snap(dir);
  const beforeTwo = snap(two);
  const { chrome, env } = pipeChrome();
  const renderOf = (folder) => (more, ...args) => spawnSync(process.execPath, [cli, "render", path.join(folder, "film.json"), ...args], { encoding: "utf8", timeout: 60_000, env: { ...process.env, ...env, ...more } });
  const render = renderOf(dir);
  const busy = "most often because the machine is too busy: run again once it is less busy";
  const ended = `launch-film: ${dir} is as it was.\n`;
  // A film of one clip renders one clip at a time with any --jobs, so the
  // default of two adds nothing.
  const tab = render({ STAND_IN: "no-tab" });
  assert.equal(tab.status, 1, tab.stderr);
  assert.equal(tab.stderr, `launch-film: rendering clip 1: Chrome did not answer Target.createTarget within 60 s, ${busy}\n${ended}`);
  // With two clips at once it adds that one at a time eases the machine.
  // Either clip can be the first whose wait runs out.
  const both = renderOf(two)({ STAND_IN: "no-tab" });
  assert.equal(both.status, 1, both.stderr);
  assert.match(both.stderr, new RegExp(`^launch-film: rendering clip [12]: ${escape(`Chrome did not answer Target.createTarget within 60 s, ${busy}, or with --jobs 1 to render one clip at a time\nlaunch-film: ${two} is as it was.\n`)}$`));
  // And not with one at a time.
  const load = renderOf(two)({}, "--jobs", "1");
  assert.equal(load.status, 1, load.stderr);
  assert.equal(load.stderr, `launch-film: rendering clip 1: the page did not load within 30 s, ${busy}\nlaunch-film: ${two} is as it was.\n`);
  // One killed by a signal says which, where it said "exit null", and so
  // does one whose page's process crashed, or that refused a frame part way
  // through a clip, where it waited 60 s and said the machine was too busy:
  // most often memory ran out, which one clip at a time needs less of.
  const memory = "most often because the system ran out of memory: run again once more of it is free";
  const killed = renderOf(two)({ STAND_IN: "killed" });
  assert.equal(killed.status, 1, killed.stderr);
  assert.match(killed.stderr, new RegExp(`^launch-film: rendering clip [12]: ${escape(`Chrome was stopped by SIGKILL, ${memory}, or with --jobs 1 to render one clip at a time\nlaunch-film: ${two} is as it was.\n`)}$`));
  const crash = renderOf(two)({ STAND_IN: "crash" });
  assert.equal(crash.status, 1, crash.stderr);
  assert.match(crash.stderr, new RegExp(`^launch-film: rendering clip [12]: ${escape(`Chrome's page crashed, ${memory}, or with --jobs 1 to render one clip at a time\nlaunch-film: ${two} is as it was.\n`)}$`));
  const capture = renderOf(two)({ STAND_IN: "capture" }, "--jobs", "1");
  assert.equal(capture.status, 1, capture.stderr);
  assert.equal(capture.stderr, `launch-film: rendering clip 1: Chrome could not capture frame 2 (Unable to capture screenshot), ${memory}\nlaunch-film: ${two} is as it was.\n`);
  // One that cannot be run failed nothing, and the run ended with 0 and no
  // word, as if the film had been made. It is refused before any work.
  fs.chmodSync(chrome, 0o644);
  const none = render({});
  assert.equal(none.status, 1, none.stderr);
  assert.equal(none.stderr, `launch-film needs Chrome, and LAUNCH_FILM_CHROME points to ${chrome}, which is a file without the permission to run it, which chmod +x gives. ` +
    "Set LAUNCH_FILM_CHROME to the Chrome program itself, or unset it and install Google Chrome or Chromium.\n");
  assert.deepEqual(snap(dir), before);
  assert.deepEqual(snap(two), beforeTwo);
  for (const r of [tab, both, load, killed, crash, capture, none]) assert.deepEqual(leftBy(r.pid), []);
});

test("a page script that Chrome ends at its time limit is told of as that, not as Chrome's \"Internal error\"", async () => {
  const page = (after, err) => ({ call: () => new Promise((resolve, reject) => setTimeout(() => reject(err), after)) });
  const answered = () => Object.assign(new Error("Internal error"), { answered: true });
  await assert.rejects(evaluate(page(80, answered()), "1", 50), { message: "the page's script did not finish within 0.05 s, most often because the machine is too busy: run again once it is less busy", slow: true });
  // Chrome's own answer before the limit, and a call that got none, are as they were.
  await assert.rejects(evaluate(page(0, answered()), "1", 5000), { message: "Internal error" });
  await assert.rejects(evaluate(page(80, new Error("Chrome stopped (exit 1)")), "1", 50), { message: "Chrome stopped (exit 1)" });
});

test("a render stopped with SIGTERM leaves the folder and the temp folder as they were", { skip: noShell, timeout: 240_000 }, async () => {
  const dir = await renderedFolder();
  const before = snap(dir);
  const child = spawn(process.execPath, [cli, "render", path.join(dir, "film.json"), "--jobs", "1"], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
  // Stopped while the second clip renders.
  await new Promise((resolve) => child.stderr.on("data", (d) => {
    stderr += d;
    if (/clip 1\//.test(stderr)) resolve();
  }));
  child.kill("SIGTERM");
  const { signal } = await ended;
  assert.equal(signal, "SIGTERM", stderr);
  // Stopped while its clips render, it says which folder it left as it was.
  assert.ok(stderr.endsWith(`\nlaunch-film: stopped, so ${dir} is as it was\n`), stderr);
  assert.deepEqual(snap(dir), before);
  assert.deepEqual(leftBy(child.pid), []);
  // No Chrome of it runs on: none names its profile. On a busy machine one that
  // was killed can take a moment to end.
  if (process.platform === "linux") {
    const running = () => fs.readdirSync("/proc").filter((p) => /^\d+$/.test(p)).filter((p) => {
      try {
        return fs.readFileSync(`/proc/${p}/cmdline`, "utf8").includes(`launch-film-chrome-${child.pid}-`);
      } catch {
        return false;
      }
    });
    for (let looks = 0; looks < 50 && running().length; looks++) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(running(), []);
  }
});

// Offline, every typeface is the system's, though Google Fonts may well have
// the brand's: the note says it could not be had.
test("a film rendered offline says its typefaces could not be had from Google Fonts, and that the look's own stood in", { skip, timeout: 240_000 }, async () => {
  const dir = filmFolder();
  const result = await renderFilm(path.join(dir, "film.json"), { jobs: 2, offline: true });
  assert.ok(result.notes.some((note) => /^Could not be had from Google Fonts, so the look's own typeface stood in: Inter(, [^,]+)*\.$/.test(note)), result.notes.join(" | "));
});

// A film.json or a brand.json can name a picture, a logo or a track by a whole
// path, by .. or through a link, and a project comes from somebody else at
// times: the film showed a file from elsewhere on the machine, and nothing said
// so. What the user's own --brand named is no such file.
test("a render and stills say once of each picture, logo and track they read from outside the film's folder where it lies, and of none in it", { skip: skip || (process.platform === "win32" && "links need rights on Windows"), timeout: 240_000 }, async (t) => {
  const { makeStills } = require("../src/stills");
  const web = require("../src/web");
  t.mock.method(web, "get", async () => {
    throw new Error("no network in this test");
  });
  const base = fs.realpathSync.native(tmp());
  const [dir, elsewhere] = ["film", "elsewhere"].map((name) => path.join(base, name));
  for (const at of [path.join(dir, "brand"), elsewhere]) fs.cpSync(path.join(__dirname, "fixtures", "acme"), at, { recursive: true });
  const bus = new audio.Bus(6);
  for (let i = 0; i < bus.length; i++) bus.L[i] = bus.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / audio.SR);
  audio.writeWav(path.join(elsewhere, "track.wav"), bus);
  // The kit's logo by a link in the film's own folder.
  fs.rmSync(path.join(dir, "brand", "logo-header.png"));
  fs.symlinkSync(path.join(elsewhere, "logo-header.png"), path.join(dir, "brand", "logo-header.png"));
  const film = (values) => fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ brand: "brand/brand.json", look: "launch", ...values }));
  const said = (notes) => notes.filter((note) => note.startsWith("This run reads "));
  const from = (name) => `This run reads ${name} from ${path.join(elsewhere, name)}, outside the film's folder.`;
  const far = path.join(elsewhere, "screenshot-1.png");
  film({ music: "../elsewhere/track.wav", clips: [{ kind: "screen", seconds: 2, image: far }, { kind: "logo", seconds: 2, logo: "brand/logo-header.png" }] });
  assert.deepEqual(said((await renderFilm(path.join(dir, "film.json"), { offline: true })).notes).sort(), [from("logo-header.png"), from("screenshot-1.png"), from("track.wav")]);
  // The same picture by a link of another name, twice.
  fs.symlinkSync(elsewhere, path.join(dir, "linked"));
  fs.symlinkSync(far, path.join(dir, "shot.png"));
  film({ clips: [{ kind: "screen", seconds: 2, image: "linked/screenshot-1.png" }, { kind: "shots", seconds: 2, images: ["shot.png", "../elsewhere/appstore-1.png"] }] });
  const stills = await makeStills(path.join(dir, "film.json"), { targets: "og" });
  assert.deepEqual(said(stills.notes).sort(), [from("appstore-1.png"), from("logo-header.png"), from("screenshot-1.png")]);
  assert.match(fs.readFileSync(path.join(dir, "stills", "STILLS.md"), "utf8"), /\n- This run reads /);
  // The kit --brand named, in a run that planned the film too, and a film whose
  // files are its own.
  assert.deepEqual(said((await makeStills(path.join(dir, "film.json"), { targets: "og", kit: elsewhere })).notes), []);
  fs.rmSync(path.join(dir, "brand", "logo-header.png"));
  fs.copyFileSync(path.join(elsewhere, "logo-header.png"), path.join(dir, "brand", "logo-header.png"));
  film({ clips: [{ kind: "screen", seconds: 2, image: path.join(dir, "brand", "screenshot-1.png") }] });
  assert.deepEqual(said((await makeStills(path.join(dir, "film.json"), { targets: "og" })).notes), []);
});
