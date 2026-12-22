"use strict";
// The train's rule of 2026-12-16 on text from outside (kit lessons 3.18):
// a name or a text launch-film did not choose reaches no terminal and no
// file it writes with a character that acts on a terminal or hides in
// text. Each run here is given the same hostile text in every field it
// prints or writes from outside: the folders' and the film's names, a
// kit's name, its notes and its App Store listing, a page's words given as
// a words.json, the lines an easybrandkit prints with --verbose and the
// kit it makes, a film's timeline labels, a cues.json, and what ffmpeg says
// of its version. None of it may stand raw in stdout, stderr or any text
// file the run writes: JSON writes it as \u escapes, Markdown as ?, a line
// as its escape. Each run is one of flags, so the same file runs against
// launch-film 0.3.5, where film.json, words.json, check.json and CHECK.md
// held C1 controls, DEL, NEL and U+202E as they were, and doctor printed
// what a program said.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { tmp, noChromeHere } = require("./tmp");
const { available } = require("../src/ffmpeg");
const { findChrome } = require("../src/chrome");

const root = path.join(__dirname, "..");
const CLI = path.join(root, "bin", "launch-film.js");
const fixture = path.join(__dirname, "fixtures", "acme");
const FFMPEG = process.env.LAUNCH_FILM_FFMPEG || "ffmpeg";

// CSI (a colour, and the screen cleared), OSC 52 (a write to the
// clipboard), OSC 0 (the window's title), the 8-bit C1 forms of CSI, OSC
// and ST, DEL, NEL and U+202E, which turns what follows around.
const HOSTILE = "\u001b[31m\u001b[2J\u001b]52;c;SGVsbG8=\u0007\u001b]0;title\u0007\u009b31m\u009d0;x\u009c\u007f\u0085\u202e";
// What may not stand raw: every C0 control but the line feed a line ends
// with, DEL, every C1 control, and the bidi controls.
const RAW = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
// The first such character in `text`, with its place, or null.
function rawIn(text) {
  const m = RAW.exec(text);
  return m ? `U+${m[0].charCodeAt(0).toString(16).padStart(4, "0")} at ${m.index}: ${JSON.stringify(text.slice(Math.max(0, m.index - 40), m.index + 10))}` : null;
}
// JSON as a careful writer writes it, every such character as its escape,
// so the files the test gives hold none raw: what a run writes holds one
// only where the run wrote it so.
const asJson = (value) => JSON.stringify(value, null, 2).replace(/[\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
// Every text file under `dir`, by its path from there: JSON, Markdown and
// text, not the pictures, films and sounds.
function texts(dir) {
  const found = {};
  for (const name of fs.readdirSync(dir, { recursive: true })) {
    const at = path.join(dir, name);
    if (!fs.lstatSync(at).isFile() || !/\.(?:json|md|txt|css|ya?ml)$/i.test(name)) continue;
    found[name] = fs.readFileSync(at, "utf8");
  }
  return found;
}
const cliIn = (cwd, args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", timeout: 300_000, env: { ...process.env, ...env } });
// No raw character in what a run printed, nor in any text file under the
// folders given, each said by where it was found.
function clean(what, r, folders) {
  const found = [];
  for (const [stream, text] of [["stdout", r.stdout], ["stderr", r.stderr]]) {
    const raw = rawIn(text || "");
    if (raw) found.push(`${what} ${stream}: ${raw}`);
  }
  for (const folder of folders) {
    for (const [name, text] of Object.entries(texts(folder))) {
      const raw = rawIn(text);
      if (raw) found.push(`${what} ${JSON.stringify(path.join(path.basename(folder), name))}: ${raw}`);
    }
  }
  return found;
}

// A kit of the test's, its name, its notes and its App Store listing
// holding the text, in a folder whose name holds it too.
function hostileKit(dir, { app = false } = {}) {
  const kit = path.join(dir, `kit ${HOSTILE}`);
  fs.cpSync(fixture, kit, { recursive: true });
  const brand = JSON.parse(fs.readFileSync(path.join(kit, "brand.json"), "utf8"));
  brand.name = `Acme ${HOSTILE} Notes`;
  brand.notes = [`a note ${HOSTILE} of the kit's`];
  brand.stores[0].name = `Acme ${HOSTILE}`;
  brand.stores[0].by = `Acme ${HOSTILE} Inc.`;
  brand.stores[0].description = `Notes ${HOSTILE} that link themselves. Find them ${HOSTILE} anywhere.`;
  if (app) brand.app = { name: `Acme ${HOSTILE}`, by: `Acme ${HOSTILE} Inc.`, site: "" };
  fs.writeFileSync(path.join(kit, "brand.json"), asJson(brand));
  return kit;
}
// A page's words, as a words.json gives them, each field holding the text.
function hostileWords(dir) {
  const words = JSON.parse(fs.readFileSync(path.join(fixture, "words.json"), "utf8"));
  words.title = `Acme ${HOSTILE} | Notes`;
  words.description = `Write once ${HOSTILE} and find it anywhere.`;
  words.siteName = `Acme ${HOSTILE}`;
  words.ctas = [`Start ${HOSTILE} free`];
  words.paragraphs = [`Trusted ${HOSTILE} by teams`];
  for (const h of words.headings) {
    h.text = `${h.text} ${HOSTILE}`;
    h.after = `${h.after} ${HOSTILE}`;
  }
  const file = path.join(dir, `words ${HOSTILE}.json`);
  fs.writeFileSync(file, asJson(words));
  return file;
}

// One set of characters for all that launch-film writes: a message, a report
// (CHECK.md, STILLS.md) and JSON each had one of its own, and the report's
// and JSON's let a Hangul filler, a soft hyphen or a selector of a font's
// variants past, which show nothing and can carry a text no reader sees
// (kit lessons 3.18). A joiner and a selector stay in a report where a word
// or an emoji needs them.
test("a character that shows nothing or acts on a terminal is a ? in a report, but a joiner or a selector where a word or an emoji needs it, and written by its code point in a message and in JSON", () => {
  const { md, oneLine } = require("../src/confine");
  const { toJson } = require("../src/json");
  const hidden = ["\u00ad", "\u034f", "\u061c", "\u115f", "\u1160", "\u17b4", "\u180b", "\u200b", "\u200c", "\u200d", "\u200e", "\u202e", "\u2028", "\u2060", "\u2066", "\u3164", "\ufe0f", "\ufeff", "\uffa0", "\ufffb", "\u{13430}", "\u{1d173}", "\u{e0041}", "\u{e0141}", "\u0085", "\u007f", "\u001b", "\ud800"];
  for (const c of hidden) {
    const code = c.codePointAt(0).toString(16);
    const name = `a${c}b.mp4`;
    assert.equal(md(name), "a?b.mp4", code);
    assert.equal(oneLine(name), `a${c.codePointAt(0) > 0xffff ? `\\u{${code}}` : `\\u${code.padStart(4, "0")}`}b.mp4`, code);
    const written = toJson({ name }, 2);
    assert.match(written, /^\{\n {2}"name": "a(?:\\u[0-9a-f]{4}){1,2}b\.mp4"\n\}$/, code);
    assert.deepEqual(JSON.parse(written), { name }, code);
  }
  assert.equal(md("clip\u3164\u{e0141}\u00ad.mp4"), "clip???.mp4");
  // A heart, a family, a Persian word, a keycap and an ideograph's variant
  // are as they were written; two joiners, or one after a plain letter, hide.
  for (const name of ["\u2764\ufe0f.mp4", "\u{1f469}\u{1f3fd}\u200d\u{1f467}.mp4", "\u0622\u0647\u0646\u06af\u200c\u0647\u0627.mp4", "1\ufe0f\u20e3.mp4", "\u845b\u{e0100}.mp4"]) assert.equal(md(name), name);
  assert.equal(md("\u0622\u200c\u200c\u0647 a\u200cb \u0622\ufe0f.mp4"), "\u0622\u200c?\u0647 a?b \u0622?.mp4");
});

// The rule on such characters is one file, the same in every kit
// (src/unseen.js). launch-film's own took a joiner after any letter outside
// ASCII for one a word needs, so a row of them behind Cyrillic letters or an
// accented one stayed in CHECK.md, and one of the 240 selectors behind each
// ideograph could spell a text there; it made a ? of the half space Persian
// writes after a digit or a Latin name, and of the sign Arabic writes before
// a number, which shows.
test("a report keeps a joiner and a selector by the rule every kit has: Persian's after a digit or a Latin name, none behind Cyrillic or accented letters, of an ideograph's selectors the registered ones, and Arabic's number sign, which shows", () => {
  const { md, oneLine } = require("../src/confine");
  for (const name of ["\u06f2\u06f0\u200c\u0633\u0627\u0644\u0647.mp4", "PDF\u200c\u0647\u0627.mp4", "\u{10d00}\u200c\u{10d01}.mp4", "\u845b\u{e0101}.mp4", "\u0600\u0661\u0662.mp4"]) assert.equal(md(name), name);
  assert.equal(md("\u0434\u200c\u0430\u200d.mp4"), "\u0434?\u0430?.mp4");
  assert.equal(md("caf\u00e9\u200c.mp4"), "caf\u00e9?.mp4");
  assert.equal(md("\u845b\u{e0141}\u6d77\u{e01ef}\u6d77\ufe09.mp4"), "\u845b?\u6d77?\u6d77?.mp4");
  // In a message each is written out as before, needed or not.
  assert.equal(oneLine("\u0600\u0661 PDF\u200c\u0647\u0627"), "\u0600\u0661 PDF\\u200c\u0647\u0627");
});

// GitHub reads every character after a web address, up to a space or a <, as a
// part of the address, a backslash too, so \< behind one started HTML: a clip's
// label or a film's name could show a picture from another site in CHECK.md, or
// hide what came after it behind <!--. A backslash holds back no reference there
// either.
test("a report writes a < as &lt; and the & of a reference as &amp;, so a name or a label with a web address starts no HTML behind it", () => {
  const { md } = require("../src/confine");
  assert.equal(md("www.a.example<!-- .mp4"), "www.a.example&lt;\\!-- .mp4");
  assert.equal(md("http://a.example/<img src=x>"), "http://a.example/&lt;img src=x\\>");
  assert.equal(md("http://a.example/&lt;b&gt; &#60;i &shy;"), "http://a.example/&amp;lt;b&amp;gt; &\\#60;i &amp;shy;");
  assert.equal(md("R&B & co; a&b.mp4"), "R&B & co; a&b.mp4");
  for (const file of ["check.js", "stills.js"]) assert.doesNotMatch(fs.readFileSync(path.join(root, "src", file), "utf8"), /\\\\\$&/, `${file} writes a name of its own way`);
});

// A set of its own in one file misses what the next one knows, as three of
// launch-film's did.
test("no file of launch-film's but src/unseen.js has a set of the characters no screen shows", () => {
  const files = ["src", "src/runtime", "bin"].flatMap((folder) => fs.readdirSync(path.join(root, folder)).filter((name) => name.endsWith(".js")).map((name) => path.join(root, folder, name)));
  assert.ok(files.length > 30, String(files.length));
  const own = files.filter((file) => /Default_Ignorable|\\p\{Cf\}|\\u200[b-f]|\\u202[a-e]|\\u206\d|\\ufe0[0-9a-f]|\\u00ad/i.test(fs.readFileSync(file, "utf8")));
  assert.deepEqual(own.map((file) => path.basename(file)), ["unseen.js"]);
});

const skip = (!available() && "ffmpeg not found") || (process.platform === "win32" && "a file's name here holds characters Windows refuses");

test("a plan writes film.json and words.json with a kit's name, its notes, its App Store listing and a page's words escaped, and prints them escaped, into a folder whose name holds the same", { skip }, () => {
  const dir = tmp();
  const found = [];
  // From the listing of a kit made from an App Store page, no words given.
  const fromListing = path.join(dir, `listing ${HOSTILE}`);
  const listing = cliIn(dir, ["plan", "https://acme-notes.example", "--brand", hostileKit(path.join(dir, "a"), { app: true }), "--out", fromListing, "--verbose"]);
  assert.equal(listing.status, 0, listing.stderr);
  found.push(...clean("plan from a listing", listing, [fromListing]));
  // From a words.json given with --words.
  const fromWords = path.join(dir, `words-out ${HOSTILE}`);
  const words = cliIn(dir, ["plan", "https://acme-notes.example", "--brand", hostileKit(path.join(dir, "b")), "--words", hostileWords(dir), "--out", fromWords]);
  assert.equal(words.status, 0, words.stderr);
  found.push(...clean("plan from words", words, [fromWords]));
  // The text reached both as data, read back as it was given.
  for (const folder of [fromListing, fromWords]) {
    const read = ["film.json", "words.json"].map((name) => JSON.parse(fs.readFileSync(path.join(folder, name), "utf8")));
    const holds = (value) => (typeof value === "string" ? value.includes(HOSTILE) : Boolean(value) && typeof value === "object" && Object.values(value).some(holds));
    assert.ok(holds(read), `${path.basename(folder)}: the text never reached the plan`);
  }
  assert.deepEqual(found, []);
});

test("an easybrandkit's lines that --verbose passes on are escaped, line by line, and so is a plan's every line of its kit", { skip: skip || (!findChrome() && "Chrome not found") || noChromeHere }, () => {
  const dir = tmp();
  // An easybrandkit of the test's: it prints the text on stdout and stderr
  // as easybrandkit prints a page's names, and makes the test's kit with a
  // name that holds it, its brand.json written with the text escaped. It
  // takes its parameters on stdin, as launch-film hands them from 0.4.0
  // on, or on its command line, as 0.3.5 handed them.
  const kit = hostileKit(path.join(dir, "k"));
  const fake = path.join(dir, "programs", "easybrandkit.js");
  fs.mkdirSync(path.dirname(fake));
  fs.writeFileSync(fake, `const fs = require("fs");
if (process.argv.includes("--version")) { process.stdout.write("${require("../src/pins").EASYBRANDKIT.least}\\n"); process.exit(0); }
const out = process.argv.includes("--params") ? JSON.parse(fs.readFileSync(0, "utf8")).out : process.argv[process.argv.indexOf("--out") + 1];
const text = ${JSON.stringify(HOSTILE)};
process.stdout.write("Opening the page " + text + "...\\n");
process.stderr.write("A font named " + text + " was left out\\r\\n");
fs.cpSync(${JSON.stringify(kit)}, out, { recursive: true });
process.stdout.write("Saved the kit in " + out + "\\n");`);
  const out = path.join(dir, `made ${HOSTILE}`);
  const r = cliIn(dir, ["plan", "http://127.0.0.1:9/", "--easybrandkit", fake, "--words", hostileWords(dir), "--out", out, "--verbose"], { MAKERSMCP_REFUSE_ADDRESSES: "" });
  assert.equal(r.status, 0, r.stderr);
  // Its lines were passed on, each on its own.
  assert.match(r.stderr, /^Opening the page .*\.\.\.$/m);
  assert.match(r.stderr, /^A font named .* was left out$/m);
  assert.deepEqual(clean("plan through easybrandkit", r, [out]), []);
});

test("check and frames write CHECK.md, check.json and their lines with a film's name, its timeline's labels and a cues.json's names escaped, and doctor prints what ffmpeg and a setting say escaped", { skip }, () => {
  const dir = tmp();
  const films = path.join(dir, `films ${HOSTILE}`);
  fs.mkdirSync(films);
  const made = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=25:d=3", "-f", "lavfi", "-i", "sine=f=220:r=48000:d=3",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "take.mp4"], { cwd: films, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const film = path.join(films, `take ${HOSTILE}.mp4`);
  fs.renameSync(path.join(films, "take.mp4"), film);
  // Its timeline, as a render writes one beside the film, its labels the
  // text, and a cues.json that names the text as its track.
  fs.writeFileSync(path.join(films, `take ${HOSTILE}.timeline.json`), asJson({ film: `film ${HOSTILE}.json`, seconds: 3, look: "launch",
    clips: [{ index: 1, kind: `scene ${HOSTILE}`, type: `headline ${HOSTILE}`, start: 0, seconds: 1.5 }, { index: 2, kind: `logo ${HOSTILE}`, start: 1.5, seconds: 1.5 }] }));
  const cues = path.join(films, `cues ${HOSTILE}.json`);
  fs.writeFileSync(cues, asJson({ fps: 25, beats: [0, 25, 50], bars: [0], hits: [25], frames: 75, bpm: 120, source: `track ${HOSTILE}.wav`, file: `track ${HOSTILE}.wav` }));
  const found = [];
  const checked = path.join(dir, `checked ${HOSTILE}`);
  const check = cliIn(dir, ["check", film, "--cues", cues, "--out", checked]);
  assert.ok(check.status === 0 || check.status === 1, check.stderr);
  assert.ok(fs.existsSync(path.join(checked, "CHECK.md")), check.stderr);
  found.push(...clean("check", check, [checked]));
  // Given no cues, CHECK.md lists the cuts by their kinds, the timeline's
  // labels, which a check given cues shows in no column.
  const labelled = path.join(dir, `labelled ${HOSTILE}`);
  const kinds = cliIn(dir, ["check", film, "--out", labelled]);
  assert.ok(kinds.status === 0 || kinds.status === 1, kinds.stderr);
  assert.match(fs.readFileSync(path.join(labelled, "CHECK.md"), "utf8"), /^\| 1 \| [\d.]+ s \| \d+ \| scene \?\\\[31m/m);
  found.push(...clean("check without cues", kinds, [labelled]));
  const framed = path.join(dir, `frames ${HOSTILE}`);
  const frames = cliIn(dir, ["frames", film, "--out", framed]);
  assert.equal(frames.status, 0, frames.stderr);
  found.push(...clean("frames", frames, [framed]));
  // doctor: an ffmpeg and an ffprobe of the test's that say their versions
  // with the text, and a Chrome setting that names a file that is not there.
  const programs = path.join(dir, "programs");
  fs.mkdirSync(programs);
  for (const name of ["ffmpeg", "ffprobe"]) {
    // The text as it is, in single quotes, which it holds none of.
    fs.writeFileSync(path.join(programs, name), `#!/bin/sh\nprintf '%s version 6.1%s Copyright the authors\\n' ${name} '${HOSTILE}'\n`, { mode: 0o755 });
  }
  const doctor = cliIn(dir, ["doctor"], { LAUNCH_FILM_FFMPEG: path.join(programs, "ffmpeg"), LAUNCH_FILM_FFPROBE: path.join(programs, "ffprobe"), LAUNCH_FILM_CHROME: path.join(dir, `chrome ${HOSTILE}`) });
  assert.match(doctor.stdout, /^ffmpeg  /m, doctor.stderr);
  found.push(...clean("doctor", doctor, []));
  assert.deepEqual(found, []);
});

// A kit made from an App Store listing, as Apple's lookup gives it: its
// name, maker, description and the maker's site's words reach brand.json,
// which launch-film writes itself (store.js storeBrand).
test("a kit made from an App Store listing is written with the listing's name, maker and description escaped", async (t) => {
  const web = require("../src/web");
  const { storeBrand } = require("../src/store");
  const lookup = { results: [{ kind: "software", trackName: `Acme ${HOSTILE}`, sellerName: `Acme ${HOSTILE} Inc.`, sellerUrl: "https://acme-notes.example/", description: `Notes ${HOSTILE} that think with you.` }] };
  t.mock.method(web, "get", async () => ({ ok: true, status: 200, body: Buffer.from(JSON.stringify(lookup)) }));
  const dir = path.join(tmp(), "brand");
  const said = [];
  const runEasybrandkit = async () => {
    throw new Error(`easybrandkit failed (exit 1): A page named ${HOSTILE} could not be read`);
  };
  const { brandFile } = await storeBrand("https://apps.apple.com/us/app/acme-notes/id1234567890", dir, { runEasybrandkit, log: (line) => said.push(line), guard: { judge: async () => "" } });
  const text = fs.readFileSync(brandFile, "utf8");
  assert.equal(rawIn(text), null);
  assert.equal(JSON.parse(text).stores[0].description, `Notes ${HOSTILE} that think with you.`);
});

// STILLS.md names the film.json it was made from by its path from the
// stills' folder, and its notes name typefaces, pictures and what a page
// said: each is written as a Markdown report takes a name from outside.
test("STILLS.md names the film.json and writes its notes with every control and bidi character as ?", () => {
  const { stillsReport } = require("../src/stills");
  const dir = tmp();
  const report = stillsReport({ outDir: path.join(dir, "stills"), filmFile: path.join(dir, `film ${HOSTILE}`, "film.json"), look: "launch",
    made: [{ name: "og.png", W: 1200, H: 630, use: "Open Graph" }],
    notes: [`Could not be had from Google Fonts, so the look's own typeface stood in: Inter ${HOSTILE}.`, `og: the page reported ${HOSTILE}`] });
  assert.equal(rawIn(report), null);
  assert.match(report, /^Made by launch-film from \.\.\/film \?\\\[31m/m);
  assert.equal(report.split("\n").filter((line) => line.startsWith("- ")).length, 2);
});

// A render writes the film's timeline beside the film, which names the
// film.json it was made from by its path from there: a folder's name with
// the text reached it as it was.
test("a render writes the film's timeline and its lines with the folders' names escaped", { skip: skip || (!findChrome() && "Chrome not found") || noChromeHere, timeout: 600_000 }, () => {
  const dir = tmp();
  const films = path.join(dir, `film ${HOSTILE}`);
  fs.mkdirSync(films);
  fs.cpSync(fixture, path.join(films, "brand"), { recursive: true });
  fs.copyFileSync(path.join(fixture, "screenshot-1.png"), path.join(films, "shot.png"));
  fs.writeFileSync(path.join(films, "film.json"), JSON.stringify({ brand: "brand/brand.json", look: "launch", music: false, sfx: false, clips: [
    { kind: "screen", seconds: 2, image: "shot.png", mode: "pan" }, { kind: "logo", seconds: 2, logo: "brand/logo-header.png", site: "acme.example" }] }));
  const rendered = path.join(dir, `rendered ${HOSTILE}`);
  fs.mkdirSync(rendered);
  // Kept, its work files are named by their folder, in the temp folder.
  const temp = path.join(dir, `temp ${HOSTILE}`);
  fs.mkdirSync(temp);
  const r = cliIn(dir, ["render", path.join(films, "film.json"), "--output", path.join(rendered, "movie.mp4"), "--jobs", "1", "--keep"], { TMPDIR: temp });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /\nwork files kept in \S.*\\u202e.*\n/);
  const timeline = fs.readFileSync(path.join(rendered, "movie.timeline.json"), "utf8");
  assert.ok(JSON.parse(timeline).film.includes(HOSTILE), timeline);
  assert.deepEqual(clean("render", r, [rendered]), []);
});
