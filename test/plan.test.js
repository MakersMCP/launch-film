"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");
const os = require("os");
const net = require("net");
const { once } = require("events");
const { spawnSync } = require("child_process");
const { readBrand, pickLook } = require("../src/brand");
const { planFilm, otherSites, copyFrom, markEnd, findNumber, withoutName, fit } = require("../src/plan");
const { loadFilm, checkMusic, musicfitRun, trackNote, pagePicture, markFor } = require("../src/film");
const { realScreens } = require("../src/stills");
const { MUSICFIT } = require("../src/pins");
const { MOODS, Bus, SR, writeWav } = require("../src/audio");
const { available, readSound } = require("../src/ffmpeg");
const { SOUNDS, tell } = require("../src/media");
const { readDoc } = require("../src/doc");
const { tmp, farLink } = require("./tmp");

const fixture = path.join(__dirname, "fixtures", "acme");
const words = JSON.parse(fs.readFileSync(path.join(fixture, "words.json"), "utf8"));

// A path as a run started in the tests' own folder reads it, as the run of
// musicfit a refusal gives names it (film.js, fromHere).
const fromHere = (file) => {
  const rel = path.relative(process.cwd(), file);
  return path.isAbsolute(rel) || rel === ".." || rel.startsWith(`..${path.sep}`) ? rel : `.${path.sep}${rel}`;
};
// The run of musicfit a refusal gives, as it is written: musicfit's
// parameters, and the words after the object.
const RUN = `into a new file and run npx -y musicfit@${MUSICFIT.release} --params-once with that file from the folder this run was started in`;
const runOf = (object, after = "") => `write {${Object.entries(object).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(", ")}} ${RUN}${after}`;
// The parameters of the run a refusal gives, as musicfit reads them.
const paramsIn = (refusal) => JSON.parse(/: write (\{.*?\}) into a new file/.exec(refusal)[1]);

test("brand.json is read with absolute paths and its colours sorted out", () => {
  const brand = readBrand(path.join(fixture, "brand.json"));
  assert.equal(brand.name, "Acme Notes");
  assert.equal(brand.host, "acme-notes.example");
  assert.equal(brand.accent, "#5B4FE9");
  assert.equal(brand.darkSite, false);
  assert.equal(brand.headingFont, "Inter");
  assert.ok(path.isAbsolute(brand.logos[0].file) && fs.existsSync(brand.logos[0].file));
  assert.equal(brand.phoneScreens.length, 1);
  assert.ok(brand.appIcon);
});

test("the copy comes from the page's own words", () => {
  const brand = readBrand(path.join(fixture, "brand.json"));
  const copy = copyFrom(brand, words);
  assert.equal(copy.name, "Acme Notes");
  assert.equal(copy.promise, "Notes that think with you");
  assert.equal(copy.statement, "Write once and find it anywhere");
  assert.deepEqual(copy.features.map((f) => f.title), ["Instant search", "Private by design", "Shared spaces"]);
  assert.deepEqual(copy.features.map((f) => f.icon), ["lightning", "shield-check", "users-three"]);
  assert.deepEqual(copy.stat, { value: "12,000+", text: "teams worldwide" });
});

test("the plan is whole bars of the look's music and 20-40 s long", () => {
  const brand = readBrand(path.join(fixture, "brand.json"));
  for (const look of ["launch", "aurora", "gridline", "pop", "journal"]) {
    const film = planFilm(brand, words, { look, filmDir: fixture });
    const bar = 240 / MOODS[look].bpm;
    const seconds = film.clips.reduce((s, c) => s + c.bars * bar, 0);
    assert.ok(seconds >= 20 && seconds <= 42, `${look}: ${seconds}`);
    assert.equal(film.clips[0].scene.type, "opener");
    assert.equal(film.clips[film.clips.length - 1].kind, "logo");
    assert.ok(film.clips.some((c) => c.kind === "screen"));
  }
});

test("a plan of 15 seconds is made, an opener first and the logo last, no more than a bar past them", () => {
  const brand = readBrand(path.join(fixture, "brand.json"));
  for (const look of ["launch", "aurora", "gridline", "pop", "journal"]) {
    for (const seconds of [15, 17.5]) {
      const film = planFilm(brand, words, { look, seconds, filmDir: fixture });
      const bar = 240 / MOODS[look].bpm;
      const length = film.clips.reduce((s, c) => s + c.bars * bar, 0);
      const label = `${look}, ${seconds}: ${length}`;
      assert.ok(length >= 15 - 0.001 && length <= seconds + bar + 0.001, label);
      assert.equal(film.clips[0].scene.type, "opener", label);
      assert.equal(film.clips.at(-1).kind, "logo", label);
      assert.ok(film.clips.some((c) => c.kind === "screen"), label);
    }
  }
});

test("a plan of a page with few words is as near to a length under 20 s as its bars allow", () => {
  const brand = { host: "acme.example", name: "Acme", dir: fixture, url: "https://acme.example/", colors: {}, screens: [{ file: path.join(fixture, "s.png"), w: 1600, h: 1000 }], phoneScreens: [], logos: [{ file: path.join(fixture, "l.png") }] };
  for (const look of ["launch", "aurora", "gridline", "pop", "journal"]) {
    const bar = 240 / MOODS[look].bpm;
    for (let seconds = 15; seconds < 20; seconds += 0.5) {
      const film = planFilm(brand, { headings: [{ level: 1, text: "Notes that think with you" }] }, { look, seconds });
      const length = film.clips.reduce((s, c) => s + c.bars * bar, 0);
      // Clips are two bars long.
      assert.ok(Math.abs(length - seconds) <= bar + 0.001, `${look}, ${seconds}: ${length}, ${film.clips.map((c) => (c.scene ? c.scene.type : c.kind))}`);
    }
  }
});

test("a feature's cards are the page's first three, without the second or third where it alone has no line to read, and else titles alone", () => {
  const long = "Upload every contract and letter once and then find them again in a second";
  // A card is a heading of level 3; a text alone is a section's heading.
  const of = (...page) => copyFrom({ name: "Quarrel" }, { lang: "en", title: "Quarrel", headings: [{ level: 1, text: "Settle it in writing" },
    ...page.map((h) => (typeof h === "string" ? { level: 2, text: h, after: "" } : { level: h[2] || 3, text: h[0], after: h[1] }))] }).features.map((f) => [f.title, f.text]);
  const rooms = ["Private rooms", "One for each side"];
  const evidence = ["Evidence rooms", "Everything stays in order"];
  const agreements = ["Signed agreements", "Both sides sign online"];
  const calendar = ["Shared calendar", long];
  const titles = (...cards) => cards.map(([title]) => [title, ""]);
  assert.deepEqual(of(rooms, evidence, agreements, calendar), [rooms, evidence, agreements]);
  assert.deepEqual(of(rooms, calendar, evidence, agreements), [rooms, evidence]);
  assert.deepEqual(of(rooms, evidence, calendar), [rooms, evidence]);
  assert.deepEqual(of(rooms, calendar, ["Signed agreements", long]), titles(rooms, calendar, agreements));
  assert.deepEqual(of(calendar, rooms, evidence), titles(calendar, rooms, evidence));
  assert.deepEqual(of(["Private rooms", ""], ["Shared calendar", ""]), titles(rooms, calendar));
  // Short cards further down, or of another section, never stand for the
  // product's own.
  const news = [["Winter timetable", "Boats sail until nine"], ["Meet the crew", "Twelve captains and one dog"]];
  const product = [["Live berth map", long], ["Customs on file", long], ["Calm invoices", long]];
  assert.deepEqual(of("What it does for a harbour", ...product, "More from us", ...news), titles(...product));
  assert.deepEqual(of(...[...product, ...news].map(([title, line]) => [title, line, 2])), titles(...product));
  assert.deepEqual(of("What it does for a harbour", product[0], "Company", ...news), titles(product[0], ...news));
  assert.deepEqual(of("What it does for a harbour", ["Live berth map", "See every free berth"], product[1], "More from us", ...news), titles(product[0], product[1], news[0]));
  assert.deepEqual(of(...[product[0], ...news].map(([title, line]) => [title, line, 2])), titles(product[0], ...news));
});

test("a card the page shows twice, once in capitals, is one card, and takes no other away", () => {
  const long = "Upload every contract and letter once and then find them again in a second";
  const of = (...cards) => copyFrom({ name: "Quarrel" }, { lang: "en", title: "Quarrel", headings: [{ level: 1, text: "Settle it in writing" }, ...cards.map(([text, after]) => ({ level: 3, text, after }))] }).features.map((f) => [f.title, f.text]);
  const map = ["Live berth map", "See every free berth"];
  const again = ["LIVE BERTH MAP", "See every free berth"];
  assert.deepEqual(of(map, ["Customs on file", long], ["Calm invoices", long], again), [["Live berth map", ""], ["Customs on file", ""], ["Calm invoices", ""]]);
  assert.deepEqual(of(map, again, ["Customs on file", long], ["Calm invoices", "One bill a month"]), [map, ["Calm invoices", "One bill a month"]]);
  assert.deepEqual(of(map, again, ["Customs on file", ""], ["Calm invoices", ""]), [["Live berth map", ""], ["Customs on file", ""], ["Calm invoices", ""]]);
});

test("a feature's card takes the first clause of a line too long for it, in English and where that clause says something by itself, and all cards or none have a line", () => {
  const linesIn = (lang, ...after) => copyFrom({ name: "Acme" }, { lang, title: "Acme", headings: [{ level: 1, text: "Notes that think with you" }, ...after.map((a, i) => ({ level: 3, text: `Feature number ${"abc"[i]}`, after: a }))] }).features.map((f) => f.text);
  const lines = (...after) => linesIn("en", ...after);
  const short = "Find any note in a blink";
  assert.deepEqual(lines(short, "Nothing to install: the kits run on our own servers, and you get back links."), [short, "Nothing to install"]);
  assert.deepEqual(lines(short, "Everything runs on your own computer, with no account and no key."), [short, "Everything runs on your own computer"]);
  for (const long of ["Everything runs on your own computer with no account and no key at all.", "Write notes, tasks, plans and meeting minutes in one quiet place.", "When your team grows, the whole workspace grows along with it.",
    "It never costs you anything, unless you go past a thousand notes a month.", "Search all your notes, and share them with everyone on the team.",
    "Exports your report to PDF, Word, Excel and any other format in one click.", "Works with Slack, Teams, Linear and fifty more services you already use.",
    "It is not a chatbot, it is a colleague who reads your whole codebase.", "It isn\u2019t a chatbot: it is a colleague who reads your whole codebase.", "Built for designers, developers and the people who have to sell it.",
    "Save files as PNG, JPG, SVG or anything else your printer can take.", "Here is what you get: a workspace, a calendar and a place for files."]) {
    assert.deepEqual(lines(short, long), ["", ""], long);
  }
  // The words that rule a clause out are English ones.
  for (const [lang, long] of [["de", "Wenn du offline arbeitest: alles bleibt auf deinem Rechner gespeichert."], ["fr", "Si vous travaillez hors ligne, tout reste sur votre propre ordinateur."], ["", "Nothing to install: the kits run on our own servers, and you get back links."]]) {
    assert.deepEqual(linesIn(lang, short, long), ["", ""], long);
  }
});

test("a plan tells the other sites the words near the page's top name, not its own nor what only looks like one", () => {
  const named = (words, host = "acme-notes.example") => otherSites({ host }, words);
  assert.deepEqual(named({ paragraphs: ["get the brand kit of shop.example.com", "Ask for “screenshots of www.other-site.io”."] }), ["shop.example.com", "other-site.io"]);
  assert.deepEqual(named({ headings: [{ text: "Try it", after: "Paste https://example.com/pricing here" }] }), ["example.com"]);
  assert.deepEqual(named({ paragraphs: ["Open app.acme.com or mail help@else.com", "Works with Node.js, index.html and v2.0", "acme.company"] }, "www.acme.com"), []);
  assert.deepEqual(named({ paragraphs: ["See docs.acme.co.uk"] }, "acme.co.uk"), []);
  assert.deepEqual(named({ paragraphs: [...Array(8).fill("Notes"), "far.example.com"] }), []);
  assert.deepEqual(named({ paragraphs: ["Ask for the brand kit of shop.example.it", "or of shop.example.es, shop.example.me and shop.example.ch", "made for example.gg, HTTPS://WWW.EXAMPLE.COM and b\u00fccher.example.de"] }),
    ["shop.example.it", "shop.example.es", "shop.example.me", "shop.example.ch", "example.gg", "example.com", "b\u00fccher.example.de"]);
  assert.deepEqual(named({ paragraphs: ["Willkommen bei b\u00fccher.de", "Just log in.It works"] }, "xn--bcher-kva.de"), []);
  assert.deepEqual([named({}), named(null)], [[], []]);
  // The brand's own address on a page planned from this computer or from a
  // staging host; a name that only begins as the brand's does is another's.
  const from = (name, host, ...paragraphs) => otherSites({ name, host }, { paragraphs });
  assert.deepEqual(from("Acme Notes", "127.0.0.1", "Add mcp.acmenotes.com to your client", "or open https://www.acme-notes.co.uk"), []);
  assert.deepEqual(from("Acme Notes", "staging.host.example", "Like acmenotesmail.com and acme.com"), ["acmenotesmail.com", "acme.com"]);
  assert.deepEqual(from("", "127.0.0.1", "Open example.com"), ["example.com"]);
});

test("a planned film.json loads without problems", () => {
  const brand = readBrand(path.join(fixture, "brand.json"));
  const film = planFilm(brand, words, { filmDir: fixture });
  // In a copy of the kit: other test files read that one meanwhile.
  const kit = path.join(tmp(), "kit");
  fs.cpSync(fixture, kit, { recursive: true });
  const file = path.join(kit, "film.json");
  fs.writeFileSync(file, JSON.stringify(film));
  const loaded = loadFilm(file);
  assert.deepEqual(loaded.problems, []);
  assert.equal(loaded.clips.length, film.clips.length);
});

test("the language film.json names is that of every scene that names none", () => {
  const file = path.join(tmp(), "film.json");
  const clips = [{ type: "headline", title: "Kitap", kicker: "iyi" }, { type: "headline", title: "Books", lang: "en" }].map((scene) => ({ kind: "scene", seconds: 2, scene }));
  const langs = (lang) => {
    fs.writeFileSync(file, JSON.stringify({ look: "launch", lang, clips }));
    const loaded = loadFilm(file);
    assert.deepEqual(loaded.problems, []);
    return loaded.clips.map((clip) => clip.parsed.lang);
  };
  assert.deepEqual([langs("tr"), langs(undefined)], [["tr", "en"], ["en", "en"]]);
});

test("a plan writes the site's address as a browser shows it, and compares it in its coded form", () => {
  const from = (url, over = {}) => {
    const dir = tmp();
    fs.cpSync(fixture, dir, { recursive: true });
    const kit = { ...JSON.parse(fs.readFileSync(path.join(fixture, "brand.json"), "utf8")), url, ...over };
    fs.writeFileSync(path.join(dir, "brand.json"), JSON.stringify(kit));
    return readBrand(path.join(dir, "brand.json"));
  };
  const siteIn = (brand) => planFilm(brand, words, { filmDir: brand.dir }).clips.at(-1).site;
  const brand = from("https://www.\u015fekerleme.com/");
  assert.equal(brand.host, "xn--ekerleme-mwb.com");
  assert.equal(siteIn(brand), "\u015fekerleme.com");
  assert.deepEqual(otherSites(brand, { paragraphs: ["\u015fekerleme.com ve xn--ekerleme-mwb.com", "example.com"] }), ["example.com"]);
  assert.equal(siteIn(from("https://\u0430cme.example/")), "xn--cme-5cd.example");
  assert.equal(siteIn(from("https://acme-notes.example/")), "acme-notes.example");
  // A page that names nobody has its address for a name.
  assert.equal(from("https://www.\u015fekerleme.com/", { name: "", stores: [] }).name, "\u015fekerleme.com");
  // An app closes on the address of its listing's own site.
  const app = { site: "https://www.\u015fekerleme.com/app" };
  assert.equal(siteIn({ ...brand, app }), "\u015fekerleme.com");
});

// A plan keeps the page's address in film.json up to 8192 characters, more
// than a page a server sends has, and leaves a longer one out: render and
// stills never read it, and kept whole, an address a page wrote of a
// megabyte made a plan larger than its render reads. Whatever is left, the
// text a plan writes is refused before it is written where it is larger
// than the 1 MB a render reads, as with a kit's name of more than a megabyte
// that the close of an app shows as its site.
test("a plan keeps the page's address up to 8192 characters and leaves a longer one out, and its text past 1 MB is refused in the words of the bound", () => {
  const { filmText } = require("../src/film");
  const brand = readBrand(path.join(fixture, "brand.json"));
  const at = (length) => `https://acme-notes.example/?${"a".repeat(length - 28)}`;
  assert.equal(planFilm({ ...brand, url: at(8192) }, words, { filmDir: fixture }).url, at(8192));
  for (const length of [8193, 1101611]) assert.equal(planFilm({ ...brand, url: at(length) }, words, { filmDir: fixture }).url, undefined, String(length));
  const film = planFilm({ ...brand, url: at(1101611) }, words, { filmDir: fixture });
  assert.equal(filmText(film), JSON.stringify(film, null, 2) + "\n");
  assert.ok(Buffer.byteLength(filmText(film)) < 8192, `${Buffer.byteLength(filmText(film))} bytes`);
  // A name of more than a megabyte, which an app's close shows as its site.
  const named = planFilm({ ...brand, name: `Acme ${"n".repeat(1100000)}`, app: { name: "Acme Notes", by: "Acme", site: "" } }, words, { filmDir: fixture });
  assert.equal(named.clips.at(-1).site.length, 1100005);
  assert.throws(() => filmText(named), { message: "launch-film takes a file here only up to 1 MB, and the film.json this plan makes is larger", code: "EFBIG" });
});

test("a broken film.json says what is wrong", () => {
  const file = path.join(fixture, ".film-bad.json");
  fs.writeFileSync(file, JSON.stringify({ look: "neon", clips: [{ kind: "scene", scene: { type: "headline" } }, { kind: "screen", image: "nope.png" }] }));
  try {
    const { problems } = loadFilm(file);
    assert.match(problems.join("\n"), /"look" must be one of/);
    assert.match(problems.join("\n"), /clips\[1\]\.image "nope.png" is not a file/);
  } finally {
    fs.rmSync(file, { force: true });
  }
});

// A film of one clip, as film.json's text, `size` bytes long with spaces
// after it, which JSON takes as nothing.
const MB = 1024 * 1024;
const filmOf = (size) => JSON.stringify({ look: "launch", clips: [{ kind: "scene", seconds: 2.5, scene: { type: "opener", title: "Acme Notes" } }] }).padEnd(size);

// film.json is read only as a file of at most 1 MB (doc.js), the most
// makersmcp reads of one before it starts launch-film. 0.3.4 read it whole,
// whatever its size.
test("a film.json of 1 MB is read, and one a byte larger is refused before it is read, by the bound in makersmcp's words for it", () => {
  const file = path.join(tmp(), "film.json");
  fs.writeFileSync(file, filmOf(MB));
  const loaded = loadFilm(file);
  assert.deepEqual(loaded.problems, []);
  assert.deepEqual(loaded.clips.map((c) => [c.kind, c.parsed.type]), [["scene", "opener"]]);
  fs.appendFileSync(file, " ");
  assert.deepEqual(loadFilm(file).problems, [`launch-film takes a file here only up to 1 MB, and ${file} is larger`]);
});

// A film.json that grows once it has been looked at is read as it was then,
// so no further than the bound. 0.3.4 read it whole in one call that
// looked at it nowhere else, so there it grows as that call is made.
test("a film.json that grows past 1 MB between the look and the read is read no further than its size at the look", () => {
  const file = path.join(tmp(), "film.json");
  fs.writeFileSync(file, filmOf(MB));
  // What is added once it has been looked at: twice the bound, and no JSON.
  const grow = () => fs.appendFileSync(file, "x".repeat(2 * MB));
  const { openSync, readSync, readFileSync } = fs;
  let opened = null;
  fs.openSync = (at, ...rest) => {
    const fd = openSync(at, ...rest);
    if (at === file) opened = fd;
    return fd;
  };
  fs.readSync = (fd, ...rest) => {
    if (fd === opened) {
      opened = null;
      grow();
    }
    return readSync(fd, ...rest);
  };
  fs.readFileSync = (at, ...rest) => {
    if (at === file) grow();
    return readFileSync(at, ...rest);
  };
  let loaded;
  try {
    loaded = loadFilm(file);
  } finally {
    Object.assign(fs, { openSync, readSync, readFileSync });
  }
  assert.equal(fs.statSync(file).size, 3 * MB, "it grew");
  assert.deepEqual(loaded.problems, []);
  assert.deepEqual(loaded.clips.map((c) => [c.kind, c.parsed.type]), [["scene", "opener"]]);
});

// Windows PowerShell 5 and Notepad start a file they save as UTF-8 with a byte
// order mark, which is no JSON to JSON.parse: a film.json saved so was refused
// as one that "breaks at line 1, column 1", where a --params file with one is
// read. The reader takes the one at the start off, as a text's reader does, and
// gives the rest as fs.readFileSync gives it, a second one and bytes that are
// no UTF-8 included, and reads a file no further than the size the system gives
// for it, which for a file of /proc that reads on is 0.
test("a document is read as the text it holds, without the byte order mark one saved on Windows starts with", () => {
  const file = path.join(tmp(), "film.json");
  fs.writeFileSync(file, `\ufeff${filmOf(0)}`);
  assert.deepEqual(loadFilm(file).problems, []);
  fs.writeFileSync(file, `\ufeff\ufeff${filmOf(0)}`);
  assert.deepEqual(loadFilm(file).problems, [`${file} is not valid JSON: it breaks at line 1, column 1`]);
  fs.writeFileSync(file, Buffer.concat([Buffer.from('\ufeff{"a": "'), Buffer.from([0xe2, 0x82, 0xed, 0xa0, 0x80, 0xf0, 0x9f, 0x98, 0xc0, 0xff]), Buffer.from('"}')]));
  assert.equal(readDoc(file, MB), fs.readFileSync(file, "utf8").slice(1));
  assert.ok(readDoc(file, MB).startsWith("{"));
  if (process.platform === "linux") assert.equal(readDoc("/proc/self/status", MB), "");
});

// What `code` writes to its output, read as JSON, run in a process of its
// own that has 20 s to end and is killed outright then: a read that waits
// on a pipe holds that process, not the one the tests run in.
function inChild(code) {
  const r = spawnSync(process.execPath, ["-e", code], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" });
  assert.equal(r.signal, null, `it did not end in 20 s: ${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const filmModule = JSON.stringify(path.join(__dirname, "..", "src", "film.js"));

// A kit's brand.json, as film.json names it, is read only as a file of at
// most 16 MB (brand.js, BRAND_MOST). 0.3.4 read it whole, and a pipe held
// render and stills for good.
test("a brand.json that film.json names is refused when it is larger than 16 MB, a pipe or a link to a device, by the bound or by what it is", { skip: process.platform === "win32" && "pipes" }, () => {
  const dir = tmp();
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  const file = path.join(dir, "film.json");
  fs.writeFileSync(file, JSON.stringify({ look: "launch", brand: "kit.json", clips: [{ kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] }));
  const kit = path.join(dir, "kit.json");
  fs.writeFileSync(kit, "");
  fs.truncateSync(kit, 16 * MB + 1);
  assert.deepEqual(loadFilm(file).problems, ["the brand could not be read from kit.json: launch-film takes a file here only up to 16 MB, and kit.json is larger"]);
  fs.rmSync(kit);
  assert.equal(spawnSync("mkfifo", [kit]).status, 0);
  const problems = () => inChild(`process.stdout.write(JSON.stringify(require(${filmModule}).loadFilm(${JSON.stringify(file)}).problems))`);
  assert.deepEqual(problems(), ["the brand could not be read from kit.json: kit.json is a pipe, not a file"]);
  fs.rmSync(kit);
  fs.symlinkSync("/dev/null", kit);
  assert.deepEqual(problems(), ["the brand could not be read from kit.json: kit.json is a device, not a file"]);
});

test("the look follows the brand", () => {
  const base = { headingFont: "Inter", bodyFont: "Inter", stores: [], accent: "#3366FF", darkSite: false };
  assert.equal(pickLook({ ...base, darkSite: true }), "launch");
  assert.equal(pickLook({ ...base, darkSite: true, accent: "#8B5CF6" }), "aurora");
  assert.equal(pickLook({ ...base, headingFont: "Playfair Display" }), "journal");
  assert.equal(pickLook({ ...base, stores: [{}], accent: "#FF4F7B" }), "pop");
  assert.equal(pickLook(base), "gridline");
});

test("text helpers", () => {
  assert.equal(markEnd("Ship software faster."), "Ship *software faster*.");
  assert.equal(markEnd("Notes that think with you"), "Notes that *think* with you");
  assert.equal(withoutName("Acme Notes | Notes that think with you", "Acme Notes"), "Notes that think with you");
  assert.equal(fit("one two three four", 9), "one two");
  assert.equal(findNumber(["Founded in 2015", "Loved by 2M+ creators every day"]).value, "2M+");
  assert.equal(findNumber(["We have 3 offices"]), null);
});

test("easybrandkit's headings come first, with the page's line under each", () => {
  const { copyFrom: copy } = require("../src/plan");
  const brand = { name: "Linear", host: "linear.app", profiles: [], description: "",
    text: { title: "", description: "", headings: [{ level: 1, text: "Plan and build" }, { level: 2, text: "Intake and integrations" }, { level: 2, text: "Planning and monitoring" }] } };
  const read = { headings: [{ level: 3, text: "Faster app launch", after: "Render UI before vehicle_state sync." },
    { level: 2, text: "Intake and integrations", after: "Turn feedback into issues." }, { level: 2, text: "Planning and monitoring", after: "Plan from idea to launch." }] };
  const c = copy(brand, read);
  assert.deepEqual(c.features.map((f) => [f.title, f.text]), [["Intake and integrations", "Turn feedback into issues"], ["Planning and monitoring", "Plan from idea to launch"]]);
});

// A film of two clips, 5 s long, its last clip at 2.5 s, in a folder of its
// own (named `name` when given) with the test brand: loadFilm's answer for
// each "music" value given.
function filmWithMusic(name = "") {
  const dir = path.join(tmp(), name);
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  const file = path.join(dir, "film.json");
  const load = (music) => {
    fs.writeFileSync(file, JSON.stringify({ brand: "brand/brand.json", look: "launch", ...(music === undefined ? {} : { music }), clips: [
      { kind: "scene", seconds: 2.5, scene: { type: "opener", title: "Acme Notes" } },
      { kind: "logo", seconds: 2.5, logo: "brand/logo-header.png", site: "acme-notes.example" }] }));
    return loadFilm(file);
  };
  return { dir, load };
}

test("film.json's music is checked before anything renders", async () => {
  const { dir, load } = filmWithMusic();
  for (const value of [undefined, true, false, { volume: 0.4 }, { volume: 2 }, {}]) assert.deepEqual(load(value).problems, [], JSON.stringify(value));
  const kinds = '"music" must be true, false, { "volume": 0.55 } or the path of an audio file';
  for (const value of [3, "", ["a.wav"], { file: "a.wav" }]) assert.deepEqual(load(value).problems, [`${kinds} (it is ${JSON.stringify(value)})`], JSON.stringify(value));
  assert.deepEqual(load({ volume: "loud" }).problems, ['"music" "volume" must be a number from 0 to 2 (it is "loud")']);
  assert.deepEqual(load({ volume: 3 }).problems, ['"music" "volume" must be a number from 0 to 2 (it is 3)']);
  // The track's file is read when the film renders, so stills of a film
  // whose track has moved are still made.
  const missing = load("nope.wav");
  assert.deepEqual(missing.problems, []);
  // Each refusal says where the track was looked for and what to give.
  assert.deepEqual((await checkMusic(missing)).problems, [`"music" "nope.wav" is not a file. It was looked for at ${path.join(dir, "nope.wav")}, ` +
    "as a path there is read from film.json's folder: give the track's path from that folder or an absolute one (true plays the look's own music, false none)"]);
  const elsewhere = path.join(os.tmpdir(), "launch-film-no-such-track.wav");
  assert.deepEqual((await checkMusic(load(elsewhere))).problems, [`"music" ${JSON.stringify(elsewhere)} is not a file: give the path of a track (true plays the look's own music, false none)`]);
  // A path is said whole as long as a path gets: one in a project's folder
  // was cut in the middle, where its folders are named.
  const deep = path.join(os.tmpdir(), "launch-film-no-such-folder", "a".repeat(150), "track.wav");
  assert.deepEqual((await checkMusic(load(deep))).problems, [`"music" ${JSON.stringify(deep)} is not a file: give the path of a track (true plays the look's own music, false none)`]);
  assert.deepEqual((await checkMusic(load("brand"))).problems, ['"music" "brand" is a folder, not a file: give the path of the track in it']);
  assert.deepEqual((await checkMusic(load("https://example.com/a.mp3"))).problems, ['"music" "https://example.com/a.mp3" is an address: download the track and give the path of the file, from film.json\'s folder or absolute']);
  assert.deepEqual((await checkMusic(load(true))).problems, []);
});

// A number where a path goes ended the run in Node's own words, which name
// no clip and no field, and "sfx": "false" played the effects without a word.
test("a value of another kind than its field takes is refused by the field, before anything renders", () => {
  const dir = tmp();
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  const file = path.join(dir, "film.json");
  const load = (film) => {
    fs.writeFileSync(file, typeof film === "string" ? film : JSON.stringify(film));
    return loadFilm(file).problems;
  };
  const clips = [{ kind: "screen", seconds: 2.5, image: 3 }, { kind: "shots", seconds: 2.5, images: ["brand/appstore-1.png", true] },
    { kind: "logo", seconds: 2.5, logo: 5 }, { kind: "logo", seconds: 2.5, icon: { file: "x.png" } }];
  assert.deepEqual(load({ brand: 5, look: "launch", sfx: "false", clips }), ['"brand" must be the path of a brand.json (it is 5)',
    "clips[0].image must be the path of a picture (it is 3)", "clips[1].images[1] must be the path of a picture (it is true)",
    "clips[2].logo must be the path of a picture (it is 5)", 'clips[3].icon must be the path of a picture (it is {"file":"x.png"})',
    '"sfx" must be true or false (it is "false")']);
  for (const sfx of [undefined, null, true, false]) assert.deepEqual(load({ look: "launch", sfx, clips: [{ kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] }), [], String(sfx));
  for (const brand of [undefined, null, "", false]) assert.deepEqual(load({ look: "launch", brand, clips: [{ kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] }), [], String(brand));
  for (const film of ["null", "[]", "3", '"film"']) assert.deepEqual(load(film), [`${file} must hold an object, such as { "look": "launch", "clips": [] }`], film);
  // So must the brand.json it names.
  for (const kit of ["null", "[1, 2]", "3"]) {
    fs.writeFileSync(path.join(dir, "kit.json"), kit);
    assert.throws(() => readBrand(path.join(dir, "kit.json")), { message: "kit.json must hold an object, as easybrandkit's brand.json does" }, kit);
    assert.deepEqual(load({ look: "launch", brand: "kit.json", clips: [{ kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] }),
      ["the brand could not be read from kit.json: kit.json must hold an object, as easybrandkit's brand.json does"], kit);
  }
  // A long value is said on one line and cut, as a name is, the music's
  // volume too.
  const [music] = load({ look: "launch", music: Array(3000).fill("a"), clips: [{ kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] });
  assert.ok(music.length < 300, `${music.length} characters`);
  const volume = load({ look: "launch", music: { volume: `a\n${"x".repeat(3000)}` }, clips: [{ kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] });
  assert.equal(volume.length, 1, volume.join(" | "));
  assert.ok(volume[0].length < 300 && volume[0].startsWith('"music" "volume" must be a number from 0 to 2 (it is "a\\nxxx') && !volume[0].includes("\n"), volume[0]);
});

test("a track's path that leads to something other than a file is refused as what it is, not as one that is not there", { skip: process.platform === "win32" && "pipes, sockets and links" }, async () => {
  const { dir, load } = filmWithMusic();
  const instead = "give the path of a track (true plays the look's own music, false none)";
  const refusal = async (value) => (await checkMusic(load(value))).problems;
  assert.equal(spawnSync("mkfifo", [path.join(dir, "pipe.wav")]).status, 0);
  assert.deepEqual(await refusal("pipe.wav"), [`"music" "pipe.wav" is a pipe, not a file: ${instead}`]);
  assert.deepEqual(await refusal("/dev/null"), [`"music" "/dev/null" is a device, not a file: ${instead}`]);
  // A socket's path may take 107 bytes at most: under a TMPDIR that leaves
  // no room for one, there is no socket to give.
  const socket = path.join(dir, "s.wav");
  if (Buffer.byteLength(socket) <= 107) {
    const server = net.createServer().listen(socket);
    await once(server, "listening");
    try {
      assert.deepEqual(await refusal("s.wav"), [`"music" "s.wav" is a socket, not a file: ${instead}`]);
    } finally {
      server.close();
    }
  }
  // A link whose track is gone, also at the end of a chain of links, and a
  // circle of links.
  fs.symlinkSync("gone.wav", path.join(dir, "link.wav"));
  fs.symlinkSync("link.wav", path.join(dir, "chain.wav"));
  for (const name of ["link.wav", "chain.wav"]) assert.deepEqual(await refusal(name), [`"music" "${name}" is a link to ${path.join(dir, "gone.wav")}, which is not there: ${instead}`]);
  fs.symlinkSync("round-b.wav", path.join(dir, "round-a.wav"));
  fs.symlinkSync("round-a.wav", path.join(dir, "round-b.wav"));
  assert.deepEqual(await refusal("round-a.wav"), [`"music" "round-a.wav" is a link that never reaches a file, through too many links one after another: ${instead}`]);
  // A track in a folder the user may not open is one that cannot be read.
  if (process.getuid() === 0) return;
  fs.mkdirSync(path.join(dir, "locked"));
  fs.writeFileSync(path.join(dir, "locked", "t.wav"), "");
  fs.chmodSync(path.join(dir, "locked"), 0o000);
  try {
    assert.deepEqual(await refusal("locked/t.wav"), ['"music" "locked/t.wav" cannot be read: permission denied (EACCES). Make it readable, or give a copy of it you can read']);
  } finally {
    fs.chmodSync(path.join(dir, "locked"), 0o755);
  }
});

// Where launch-film runs for others, who give it the film.json or the
// brand.json, LAUNCH_FILM_CONFINE is set and such a file may name only files
// in its own folder. A name made to slip past a check of its length, "/" and
// then "./" thousands of times, or one that climbs with "..", drew a file of
// the machine's into the film.
test("with LAUNCH_FILM_CONFINE set, a film.json or brand.json that names a file outside its own folder is refused", { skip: process.platform === "win32" && "links need rights on Windows" }, async () => {
  const { dir } = filmWithMusic();
  const elsewhere = path.join(tmp(), "private.png");
  fs.copyFileSync(path.join(fixture, "screenshot-1.png"), elsewhere);
  fs.copyFileSync(path.join(fixture, "brand.json"), path.join(path.dirname(elsewhere), "brand.json"));
  const long = `/${"./".repeat(2100)}${elsewhere.slice(1)}`;
  const climb = `${"../".repeat(30)}${elsewhere.slice(1)}`;
  const said = (name) => (name.length > 100 ? `${name.slice(0, 50)}...${name.slice(-40)}` : name);
  const saidPath = (name) => (name.length > 300 ? `${name.slice(0, 150)}...${name.slice(-140)}` : name);
  // A folder in the film's folder that a link leads out of.
  fs.symlinkSync(path.dirname(elsewhere), path.join(dir, "linked"));
  const film = { brand: "brand/brand.json", look: "launch", clips: [
    { kind: "screen", seconds: 2.5, image: long },
    { kind: "screen", seconds: 2.5, image: climb },
    // An absolute name in the folder is taken, and so is one that climbs back in.
    { kind: "shots", seconds: 2.5, images: [path.join(dir, "brand", "appstore-1.png"), "linked/private.png"] },
    { kind: "logo", seconds: 2.5, logo: "brand/../brand/logo-header.png" }] };
  const file = path.join(dir, "film.json");
  fs.writeFileSync(file, JSON.stringify(film));
  const saved = process.env.LAUNCH_FILM_CONFINE;
  try {
    // Run by its user, launch-film reads any file, as before.
    for (const value of [undefined, "", "0"]) {
      if (value === undefined) delete process.env.LAUNCH_FILM_CONFINE;
      else process.env.LAUNCH_FILM_CONFINE = value;
      assert.deepEqual(loadFilm(file).problems, [], String(value));
    }
    process.env.LAUNCH_FILM_CONFINE = "1";
    const rule = "and LAUNCH_FILM_CONFINE allows only files in it";
    assert.deepEqual(loadFilm(file).problems, [
      `clips[0].image "${said(long)}" is outside film.json's folder, ${rule}`,
      `clips[1].image "${said(climb)}" is outside film.json's folder, ${rule}`,
      `clips[2].images[1] "linked/private.png" is not a file in film.json's folder, or leads out of it through a link, ${rule}`]);
    // The brand and the track, which only a render reads, whether or not a
    // file is there.
    const brand = `${"../".repeat(30)}${path.join(path.dirname(elsewhere), "brand.json").slice(1)}`;
    // The refusal of the track says what to do: a fit made next to the
    // film's folder, as makersmcp's fit_music makes one, is outside it.
    const fit = runOf({ track: "<track>", length: 2.5, hit: 0, fps: 25, out: fromHere(path.join(dir, "music")) }, ", <track> being the path of the track to fit");
    for (const music of [long, "../no-such-track.wav", "../musicfit-track/fitted.wav"]) {
      fs.writeFileSync(file, JSON.stringify({ ...film, brand, music, clips: film.clips.slice(3) }));
      const loaded = loadFilm(file);
      assert.deepEqual(loaded.problems, [`"brand" "${said(brand)}" is outside film.json's folder, ${rule}`]);
      assert.deepEqual((await checkMusic(loaded)).problems, [`"music" "${saidPath(music)}" is outside film.json's folder, ${rule}: copy the track into that folder and give its path from there, ` +
        `or fit it into that folder: ${fit}, then set "music" in film.json to "music/fitted.wav"`]);
    }
    // A kit's files, by each place brand.json names one.
    const kit = path.join(dir, "brand", "brand.json");
    const raw = JSON.parse(fs.readFileSync(kit, "utf8"));
    fs.symlinkSync(elsewhere, path.join(dir, "brand", "shot.png"));
    raw.logos[0].file = climb;
    raw.screenshots[0].file = "shot.png";
    raw.stores[0].assets[0].file = long;
    fs.writeFileSync(kit, JSON.stringify(raw));
    assert.throws(() => readBrand(kit), { message: `brand.json names files outside its folder, which LAUNCH_FILM_CONFINE does not allow: logos[0].file "${said(climb)}" is outside brand.json's folder, ` +
      `screenshots[0].file "shot.png" is not a file in brand.json's folder, or leads out of it through a link, stores[0].assets[0].file "${said(long)}" is outside brand.json's folder` });
    delete process.env.LAUNCH_FILM_CONFINE;
    assert.equal(readBrand(kit).logos[0].file, elsewhere);
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CONFINE;
    else process.env.LAUNCH_FILM_CONFINE = saved;
  }
});

// launch-film keeps the path of each file it has judged in its own clip, as
// iconFile, logoFile, imageFile or imageFiles, and up to 0.4.1 that clip
// began as film.json's own, whole: one that held such a member had the file
// it names there opened as it stood, with LAUNCH_FILM_CONFINE set too.
const ofEveryKind = () => [
  { kind: "scene", scene: { type: "opener", title: "Acme Notes", text: "Notes that think with you" } },
  { kind: "screen", image: "brand/screenshot-1.png", mode: "zoom", box: [10, 10, 200, 100], side: "top" },
  { kind: "phone", image: "brand/appstore-1.png" },
  { kind: "scroll", image: "brand/screenshot-1.png" },
  { kind: "shots", images: ["brand/appstore-1.png", "brand/screenshot-1.png"] },
  { kind: "logo", logo: "brand/logo-header.png", site: "acme-notes.example" },
  { kind: "logo", icon: "brand/app-icon.png" }].map((clip) => ({ ...clip, seconds: 2.5 }));
const namedIn = (clip) => [clip.iconFile, clip.logoFile, clip.imageFile, ...(clip.imageFiles || [])].filter((file) => file !== undefined);
for (const name of ["iconFile", "logoFile", "imageFile", "imageFiles"]) {
  test(`a clip of film.json that holds ${name}, a name of launch-film's own, has no file opened by it, with LAUNCH_FILM_CONFINE set or not`, { skip: !available() && "ffmpeg not found" }, async () => {
    const { dir } = filmWithMusic();
    const elsewhere = path.join(tmp(), "private.png");
    fs.copyFileSync(path.join(fixture, "screenshot-1.png"), elsewhere);
    const file = path.join(dir, "film.json");
    const saved = process.env.LAUNCH_FILM_CONFINE;
    try {
      for (const set of ["1", ""]) {
        process.env.LAUNCH_FILM_CONFINE = set;
        fs.writeFileSync(file, JSON.stringify({ brand: "brand/brand.json", look: "launch", clips: ofEveryKind() }));
        const plain = loadFilm(file);
        assert.deepEqual(plain.problems, []);
        fs.writeFileSync(file, JSON.stringify({ brand: "brand/brand.json", look: "launch", clips: ofEveryKind().map((clip) => ({ ...clip, [name]: name === "imageFiles" ? [elsewhere] : elsewhere })) }));
        const loaded = loadFilm(file);
        assert.deepEqual(loaded.problems, []);
        assert.deepEqual(loaded.clips.map(namedIn), plain.clips.map(namedIn));
        assert.deepEqual(loaded.clips, plain.clips);
        // The mark a close shows, and the screens a still shows, which are
        // opened by these names.
        const close = loaded.clips.find((clip) => clip.kind === "logo");
        const mark = await markFor({ logoFile: close.logoFile, iconFile: close.iconFile, out: path.join(tmp(), "mark.png"), what: "The logo close" });
        assert.equal(Boolean(mark.icon), false, "the close shows its logo, not a file named beside it");
        for (const kind of ["shots", "phone"]) {
          const { shots } = realScreens(loaded.clips.filter((clip) => clip.kind === kind));
          assert.deepEqual(shots.map((shot) => path.dirname(shot.src)), shots.map(() => path.join(dir, "brand")), kind);
        }
      }
    } finally {
      if (saved === undefined) delete process.env.LAUNCH_FILM_CONFINE;
      else process.env.LAUNCH_FILM_CONFINE = saved;
    }
  });
}

test("a clip launch-film works with holds the members it reads and no other of film.json's", () => {
  const { dir } = filmWithMusic();
  const file = path.join(dir, "film.json");
  const members = (clips) => clips.map((clip) => Object.keys(clip).sort().join(" "));
  fs.writeFileSync(file, JSON.stringify({ look: "launch", clips: ofEveryKind() }));
  const plain = loadFilm(file);
  assert.deepEqual(plain.problems, []);
  assert.deepEqual(members(plain.clips), ["index kind parsed scene seconds undrawn", "box image imageFile index kind mode seconds side", "image imageFile index kind seconds", "image imageFile index kind seconds",
    "imageFiles images index kind seconds", "index kind logoFile seconds site", "iconFile index kind seconds site"]);
  assert.deepEqual(plain.clips[0].scene, { type: "opener", title: "Acme Notes", text: "Notes that think with you" });
  // Every name launch-film uses on a clip of its own, and some it does not,
  // on a clip of each kind: what a clip of another kind takes is not taken.
  const more = { index: 7, parsed: { type: "../../x" }, undrawn: "a note", render: 99, start: 99, images: ["brand/app-icon.png"], constructor: 1, toString: 1, title: "x", length: 3 };
  const taken = { scene: [], screen: [], phone: [], scroll: [], shots: ["images"], logo: [] };
  const text = JSON.stringify({ look: "launch", clips: ofEveryKind().map((clip) => ({ ...Object.fromEntries(Object.entries(more).filter(([key]) => !taken[clip.kind].includes(key))), ...clip })) });
  fs.writeFileSync(file, text.replaceAll('{"index":7', '{"__proto__":{"imageFile":"/etc/passwd"},"index":7'));
  const loaded = loadFilm(file);
  assert.deepEqual(loaded.problems, []);
  assert.deepEqual(loaded.clips, plain.clips);
});

// A link is judged by where the system goes, which its text alone does not
// say: x.mp3 leads to the z.mp3 two folders up, not to the one beside it. And
// a link to a file the system opens and cannot say the place of, as its whole
// path is longer than it takes, passed for one that is not there.
test("with LAUNCH_FILM_CONFINE set, a picture and a track are judged by where the system follows a link to, and one whose real place it does not say is refused", { skip: process.platform !== "linux" && "the longest path is another there" }, async () => {
  const { dir } = filmWithMusic(path.join("in", "film"));
  const elsewhere = tmp();
  fs.copyFileSync(path.join(fixture, "screenshot-1.png"), path.join(elsewhere, "private.png"));
  fs.writeFileSync(path.join(elsewhere, "private.mp3"), "a track");
  const apart = farLink(dir, "way", elsewhere);
  const saved = process.env.LAUNCH_FILM_CONFINE;
  try {
    const file = path.join(dir, "film.json");
    fs.symlinkSync(path.join("way", "private.png"), path.join(dir, "way.png"));
    fs.symlinkSync(path.join("way", "private.mp3"), path.join(dir, "way.mp3"));
    fs.symlinkSync(path.join(dir, "nowhere.png"), path.join(dir, "gone.png"));
    fs.writeFileSync(path.join(dir, "..", "..", "z.mp3"), "beside the folder's own folder");
    fs.writeFileSync(path.join(dir, "z.mp3"), "the film's own");
    fs.symlinkSync("..", path.join(dir, "y"));
    fs.symlinkSync("y/../z.mp3", path.join(dir, "x.mp3"));
    const film = (music) => fs.writeFileSync(file, JSON.stringify({ brand: "brand/brand.json", look: "launch", music, clips: [{ kind: "screen", seconds: 2.5, image: "way.png" }, { kind: "screen", seconds: 2.5, image: "gone.png" }] }));
    film(false);
    process.env.LAUNCH_FILM_CONFINE = "";
    assert.deepEqual(loadFilm(file).problems, ['clips[1].image "gone.png" is not a file']);
    process.env.LAUNCH_FILM_CONFINE = "1";
    const rule = "is not a file in film.json's folder, or leads out of it through a link, and LAUNCH_FILM_CONFINE allows only files in it";
    for (const track of ["way.mp3", "x.mp3"]) {
      assert.ok(fs.statSync(path.join(dir, track)).isFile());
      film(track);
      const loaded = loadFilm(file);
      assert.deepEqual(loaded.problems, [`clips[0].image "way.png" ${rule}`, `clips[1].image "gone.png" ${rule}`]);
      const [said] = (await checkMusic(loaded)).problems;
      assert.ok(said.startsWith(`"music" "${track}" ${rule}: copy the track into that folder`), said);
    }
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CONFINE;
    else process.env.LAUNCH_FILM_CONFINE = saved;
    apart();
  }
});

// A name film.json or brand.json gives can hold a line break, after which
// the rest of a message read as a line of launch-film's own, and can run to
// thousands of characters, which a message printed whole.
test("every refusal of a name film.json or brand.json gives shows it on one line, cut in the middle when it is long", { skip: process.platform === "win32" && "links need rights on Windows" }, async () => {
  const { dir, load } = filmWithMusic();
  // A path is said whole up to 300 characters, and a refusal can name two.
  const lines = (problems) => {
    for (const problem of problems) {
      assert.doesNotMatch(problem, /[\p{Cc}\u2028\u2029]/u, problem);
      assert.ok(problem.length < 1000, `${problem.length} characters: ${problem.slice(0, 200)}`);
    }
    return problems;
  };
  const forged = "a\nlaunch-film: Rendered 30.0 s: film.mp4";
  const long = `songs/${forged}/${"./".repeat(2000)}a.wav`;
  // A track that is not there, by a short name and by a long one.
  const [short] = lines((await checkMusic(load(`songs/${forged}.wav`))).problems);
  assert.equal(short, `"music" "songs/a\\nlaunch-film: Rendered 30.0 s: film.mp4.wav" is not a file. It was looked for at ${path.join(dir, "songs", "a\\nlaunch-film: Rendered 30.0 s: film.mp4.wav")}, ` +
    "as a path there is read from film.json's folder: give the track's path from that folder or an absolute one (true plays the look's own music, false none)");
  const [cut] = lines((await checkMusic(load(long))).problems);
  assert.ok(cut.startsWith(`"music" "${`songs/a\\nlaunch-film: Rendered 30.0 s: film.mp4/${"./".repeat(80)}`.slice(0, 150)}...${`${"./".repeat(2000)}a.wav`.slice(-140)}" is not a file. `), cut);
  // A link to a track that is not there.
  fs.symlinkSync(`gone\n${"x".repeat(200)}.wav`, path.join(dir, "link.wav"));
  lines((await checkMusic(load("link.wav"))).problems);
  // A clip's picture and the brand that are not there.
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ brand: `brand/${forged}/${"./".repeat(2000)}brand.json`, look: "launch",
    clips: [{ kind: "screen", seconds: 2.5, image: `brand/${forged}.png` }, { kind: "logo", seconds: 2.5, logo: long }] }));
  const problems = lines(loadFilm(path.join(dir, "film.json")).problems);
  assert.equal(problems.length, 3, problems.join(" | "));
  assert.ok(problems[0].startsWith("the brand could not be read from brand/a\\nlaunch-film: Rendered 30.0 s: film.mp4/./..."), problems[0]);
  assert.ok(problems[0].endsWith(": no such file or directory (ENOENT)"), problems[0]);
  assert.equal(problems[1], 'clips[0].image "brand/a\\nlaunch-film: Rendered 30.0 s: film.mp4.png" is not a file');
  // A scene's icon that is not one.
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ look: "launch", clips: [{ kind: "scene", seconds: 2.5, scene: { type: "features",
    items: [{ icon: forged, title: "A" }, { icon: "lightning", title: "B" }] } }] }));
  const [icon] = lines(loadFilm(path.join(dir, "film.json")).problems);
  assert.ok(icon.startsWith('clips[0].scene: items[0].icon "a\\nlaunch-film: rendered 30.0 s: film.mp4" is not an icon'), icon);
  // With LAUNCH_FILM_CONFINE set: a track and a kit's file outside, and a
  // track inside film.json's folder that is not there.
  const saved = process.env.LAUNCH_FILM_CONFINE;
  process.env.LAUNCH_FILM_CONFINE = "1";
  try {
    lines((await checkMusic(load(`../${forged}.wav`))).problems);
    const [inside] = lines((await checkMusic(load(`${"./".repeat(2100)}missing.wav`))).problems);
    assert.match(inside, /^"music" "(\.\/){75}\.\.\.\/(\.\/){64}missing\.wav" is not a file in film\.json's folder, or leads out of it through a link, and /);
    const kit = path.join(dir, "brand", "brand.json");
    const raw = JSON.parse(fs.readFileSync(kit, "utf8"));
    raw.logos[0].file = `../${forged}/${"./".repeat(2000)}logo.png`;
    fs.writeFileSync(kit, JSON.stringify(raw));
    assert.throws(() => readBrand(kit), (err) => lines([err.message]).length === 1);
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CONFINE;
    else process.env.LAUNCH_FILM_CONFINE = saved;
  }
});

// A file in film.json's folder can be a list of other files that ffmpeg
// opens wherever they are: ffmpeg 4.4.2 read an HLS playlist given as the
// track, whose one part was a sound outside the folder, into the film. Up to
// 0.4.0 only LAUNCH_FILM_CONFINE had such a track refused.
test("a track that is a list of other files for ffmpeg to open is refused, and with LAUNCH_FILM_CONFINE set a picture that is one is as film.json is read", async () => {
  const { dir } = filmWithMusic();
  const outside = path.join(tmp(), "other-job.wav");
  fs.writeFileSync(outside, "");
  fs.mkdirSync(path.join(dir, "music"));
  fs.writeFileSync(path.join(dir, "music", "track.m3u8"), `#EXTM3U\n#EXT-X-TARGETDURATION:12\n#EXTINF:12,\n${outside}\n#EXT-X-ENDLIST\n`);
  // A DASH manifest saved as a picture, found past its first 200 KB, an
  // ffconcat list with a byte order mark, and an IMF composition.
  fs.writeFileSync(path.join(dir, "brand", "screen.png"), `<?xml version="1.0"?>\n<!--${" ".repeat(200_000)}-->\n<MPD><BaseURL>${outside}</BaseURL></MPD>\n`);
  fs.writeFileSync(path.join(dir, "brand", "mark.png"), `\ufeffffconcat version 1.0\nfile ${outside}\n`);
  fs.writeFileSync(path.join(dir, "brand", "cpl.png"), `<?xml version="1.0"?>\n<CompositionPlaylist xmlns="http://www.smpte-ra.org/schemas/2067-3/2016"></CompositionPlaylist>\n`);
  // A picture whose bytes hold such a mark only past a NUL byte is a picture.
  fs.writeFileSync(path.join(dir, "brand", "past.png"), Buffer.concat([fs.readFileSync(path.join(fixture, "logo-header.png")), Buffer.from("\0#EXTM3U <MPD")]));
  const file = path.join(dir, "film.json");
  fs.writeFileSync(file, JSON.stringify({ brand: "brand/brand.json", look: "launch", music: "music/track.m3u8", clips: [
    { kind: "screen", seconds: 2.5, image: "brand/screen.png" }, { kind: "shots", seconds: 2.5, images: ["brand/past.png"] },
    { kind: "logo", seconds: 2.5, logo: "brand/mark.png" }] }));
  const kit = path.join(dir, "brand", "brand.json");
  const raw = JSON.parse(fs.readFileSync(kit, "utf8"));
  raw.screenshots[0].file = "cpl.png";
  fs.writeFileSync(kit, JSON.stringify(raw));
  const saved = process.env.LAUNCH_FILM_CONFINE;
  try {
    delete process.env.LAUNCH_FILM_CONFINE;
    assert.deepEqual(loadFilm(file).problems, []);
    assert.deepEqual((await checkMusic(loadFilm(file))).problems, ['"music" "music/track.m3u8" is an HLS playlist, whose files ffmpeg would open wherever they are: give the track itself']);
    process.env.LAUNCH_FILM_CONFINE = "1";
    const rule = "whose files ffmpeg would open wherever they are, and LAUNCH_FILM_CONFINE allows only files in film.json's folder";
    const loaded = loadFilm(file);
    assert.deepEqual(loaded.problems, ["the brand could not be read from brand/brand.json: brand.json names lists of other files where pictures go, whose files ffmpeg would open wherever they are, " +
      'which LAUNCH_FILM_CONFINE does not allow: screenshots[0].file "cpl.png" is an IMF composition playlist',
      `clips[0].image "brand/screen.png" is a DASH manifest, ${rule}: give the picture itself`, `clips[2].logo "brand/mark.png" is an ffconcat list, ${rule}: give the picture itself`]);
    assert.deepEqual((await checkMusic(loaded)).problems, [`"music" "music/track.m3u8" is an HLS playlist, ${rule}: give the track itself`]);
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CONFINE;
    else process.env.LAUNCH_FILM_CONFINE = saved;
  }
});

// ffmpeg skips an ID3v2 tag at a file's start before it looks for its kind,
// and reads past every tag there before it reads a list: ffmpeg 4.4.2 read
// an HLS playlist behind a tag of 10 bytes, whose header has a NUL byte, and
// 4.4.2 and 8.0.1 a DASH manifest so, each naming a sound outside the folder.
// ffmpeg's probe looks past the first tag only, where a second tag with no
// NUL in its header can hold the manifest's mark, while the manifest past it
// names its root with a prefix, as <d:MPD.
test("a list of other files behind ID3v2 tags is refused as the track, and with LAUNCH_FILM_CONFINE set as a picture as film.json is read, while a track behind one is read", async () => {
  const { dir } = filmWithMusic();
  const outside = path.join(tmp(), "other-job.m4a");
  fs.writeFileSync(outside, "");
  // A tag of `size` bytes after its header, or, given `mark`, one with no NUL
  // in its header and the mark in its body, as ffmpeg's probe reads it.
  const tag = (size = 0, mark = null) => {
    if (mark === null) return Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f, ...Buffer.alloc(size)]);
    const body = Buffer.alloc(2 ** 21 + 2 ** 14 + 2 ** 7 + 1, 0x20);
    body.write(mark);
    return Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 1, 1, 1, 1, 1, 1]), body]);
  };
  const hls = `#EXTM3U\n#EXT-X-TARGETDURATION:12\n#EXTINF:12,\n${outside}\n#EXT-X-ENDLIST\n`;
  const mpd = (p = "") => `<?xml version="1.0"?>\n<${p}MPD xmlns${p ? `:${p.slice(0, -1)}` : ""}="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" type="static">` +
    `<${p}Period><${p}AdaptationSet mimeType="audio/mp4"><${p}Representation id="a" bandwidth="1"><${p}BaseURL>${outside}</${p}BaseURL></${p}Representation></${p}AdaptationSet></${p}Period></${p}MPD>\n`;
  const files = {
    "music/hls.wav": [tag(), hls],
    "music/dash.wav": [tag(), mpd()],
    "music/footer.wav": [Buffer.from([0x49, 0x44, 0x33, 4, 0, 0x10, 0, 0, 0, 2]), Buffer.alloc(12), mpd()],
    "music/two.wav": [tag(), tag(20), hls],
    "music/marked.wav": [tag(), tag(0, "<MPD "), mpd("d:")],
    "brand/hls.png": [tag(), hls],
    "brand/dash.png": [tag(), mpd()],
  };
  fs.mkdirSync(path.join(dir, "music"));
  for (const [name, parts] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), Buffer.concat(parts.map((p) => Buffer.from(p))));
  // A track whose tag holds such a mark only in a frame past a NUL is a track.
  const song = new Bus(6);
  for (let i = 0; i < song.length; i++) song.L[i] = song.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
  writeWav(path.join(dir, "music", "song.wav"), song);
  fs.writeFileSync(path.join(dir, "music", "tagged.wav"), Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 20]), Buffer.from("TIT2\0\0\0\x0a\0\0\0<MPD>#EXT", "latin1"),
    fs.readFileSync(path.join(dir, "music", "song.wav"))]));
  const file = path.join(dir, "film.json");
  const film = (music, image) => fs.writeFileSync(file, JSON.stringify({ look: "launch", music, clips: [
    { kind: "screen", seconds: 2.5, image }, { kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] }));
  const saved = process.env.LAUNCH_FILM_CONFINE;
  const open = "whose files ffmpeg would open wherever they are";
  const rule = `${open}, and LAUNCH_FILM_CONFINE allows only files in film.json's folder`;
  try {
    for (const [track, list] of [["hls", "an HLS playlist"], ["dash", "a DASH manifest"], ["footer", "a DASH manifest"], ["two", "an HLS playlist"], ["marked", "a DASH manifest"]]) {
      film(`music/${track}.wav`, "brand/screenshot-1.png");
      for (const [set, words] of [[null, open], ["1", rule]]) {
        if (set === null) delete process.env.LAUNCH_FILM_CONFINE;
        else process.env.LAUNCH_FILM_CONFINE = set;
        const loaded = loadFilm(file);
        assert.deepEqual(loaded.problems, [], track);
        assert.deepEqual((await checkMusic(loaded)).problems, [`"music" "music/${track}.wav" is ${list}, ${words}: give the track itself`], track);
      }
    }
    for (const [picture, list] of [["hls", "an HLS playlist"], ["dash", "a DASH manifest"]]) {
      film(false, `brand/${picture}.png`);
      assert.deepEqual(loadFilm(file).problems, [`clips[0].image "brand/${picture}.png" is ${list}, ${rule}: give the picture itself`], picture);
    }
    film("music/tagged.wav", "brand/screenshot-1.png");
    assert.deepEqual(loadFilm(file).problems, []);
    // Its tag's length is passed, so ffmpeg 9.0.2, which read a WAV behind a
    // tag as having no sound, reads it as 4.4.2 and 8.0.1 do.
    if (available()) assert.deepEqual((await checkMusic(loadFilm(file))).problems, [], available());
    delete process.env.LAUNCH_FILM_CONFINE;
    film("music/dash.wav", "brand/dash.png");
    assert.deepEqual(loadFilm(file).problems, []);
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CONFINE;
    else process.env.LAUNCH_FILM_CONFINE = saved;
  }
});

// The run of musicfit a refusal of a short track gives is musicfit's
// parameters as one JSON object, for the reader to write into a file and
// run with npx -y musicfit@0.3.11 --params-once: no name stands on a command
// line a shell reads, where 0.3.5 gave one with each name quoted for a POSIX
// shell, or in double quotes on Windows, where PowerShell still acted on a
// typographic quote and fish on other words (the injection audit, 3.19).
test("the run of musicfit a short track's refusal gives is musicfit's parameters, every name in it as JSON writes it, each path from the folder the run was started in", () => {
  const here = process.cwd();
  for (const name of ["song.wav", "Emin's films `touch PWNED` $HOME/song.wav", "C:\\films %PATH%\\song!.wav", 'say "hi".wav', "two\nlines.wav", "\u201cquoted\u201d.wav", "\u0622\u0647\u0646\u06af\u200c\u0647\u0627.wav"]) {
    const track = path.join(here, "films", name);
    const want = { track: `.${path.sep}${path.join("films", name)}`, length: 29.333, hit: 24, fps: 25, out: `.${path.sep}${path.join("films", "music")}` };
    const run = musicfitRun({ from: track, folder: path.join(here, "films", "music"), seconds: 29.3333, hit: 24 });
    assert.equal(run, runOf(want), name);
    assert.ok(!run.includes("\n"), run);
    // JSON reads every name back as it is.
    assert.deepEqual(JSON.parse(/^write (\{.*\}) into/.exec(run)[1]), want, name);
  }
  // A path outside the folder the run was started in, after ../.
  assert.equal(paramsIn(`: ${musicfitRun({ from: path.join(path.dirname(here), "song.wav"), folder: here, seconds: 5, hit: 2.5 })}`).track, `..${path.sep}song.wav`);
  // A track that was not found is a word in angle brackets, named after the
  // object; its name, which a cues.json gives, on one line.
  assert.equal(musicfitRun({ from: null, name: "Don't Stop; $(id)\n.mp3", folder: path.join(here, "music"), seconds: 5, hit: 2.5 }),
    runOf({ track: "<Don't Stop; $(id)\\n.mp3>", length: 5, hit: 2.5, fps: 25, out: `.${path.sep}music` }, ", <Don't Stop; $(id)\\n.mp3> being the path of Don't Stop; $(id)\\n.mp3"));
  assert.equal(musicfitRun({ from: null, of: "the track to fit", folder: path.join(here, "music"), seconds: 5, hit: 2.5 }),
    runOf({ track: "<track>", length: 5, hit: 2.5, fps: 25, out: `.${path.sep}music` }, ", <track> being the path of the track to fit"));
});

// musicfit 0.3.11's members, as its build reads them and 0.3.0's did: the
// track, the length and the hit as seconds, the frame rate and the folder.
test("the run of musicfit a refusal gives names only members musicfit 0.3.11 takes, its numbers as JSON numbers", () => {
  const object = paramsIn(`: ${musicfitRun({ from: path.join(process.cwd(), "song.wav"), folder: path.join(process.cwd(), "music"), seconds: 29.33333, hit: 24.5 })}`);
  assert.deepEqual(Object.keys(object), ["track", "length", "hit", "fps", "out"]);
  for (const key of ["length", "hit", "fps"]) assert.equal(typeof object[key], "number", key);
  assert.equal(MUSICFIT.release, "0.3.11");
});

// musicfit 0.3.2 writes to no folder that is a link, nor through one that
// leads out of the folder it is run from: a film kept elsewhere and reached
// through such a link had a run that musicfit refused, as every path in it
// is given from the folder the run was started in.
test("the run of musicfit a short track's refusal gives names the fit's folder through no link, so it works as it is written where the film's folder, or the music folder in it, is reached through one", { skip: (process.platform === "win32" || !available()) && "links, and ffmpeg" }, () => {
  const { dir, load } = filmWithMusic("film");
  const bus = new Bus(1);
  for (let i = 0; i < bus.length; i++) bus.L[i] = bus.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
  writeWav(path.join(dir, "short.wav"), bus);
  load("short.wav");
  // A run started in `from`, which names the film's folder as `named`: what
  // its refusal gives, the folder of the fit as a run there reads it.
  const given = (from, named, env = {}) => {
    const r = spawnSync(process.execPath, ["-e", `const f = require(${filmModule}); f.checkMusic(f.loadFilm(process.argv[1])).then((r) => process.stdout.write(r.problems[0]))`, path.join(named, "film.json")],
      { cwd: from, encoding: "utf8", timeout: 30_000, env: { ...process.env, ...env } });
    assert.equal(r.status, 0, r.stderr);
    const { track, out } = paramsIn(r.stdout);
    return { track, out, at: path.resolve(fs.realpathSync(from), out) };
  };
  const real = fs.realpathSync(dir);
  const start = fs.realpathSync(tmp());
  // The film's folder itself, and one in the folder the run was started in.
  assert.equal(given(path.dirname(dir), "film").out, "./film/music");
  // Through a link that leads out of that folder, at its name or on its way.
  fs.symlinkSync(dir, path.join(start, "film"));
  fs.symlinkSync(path.dirname(dir), path.join(start, "work"));
  for (const named of ["film", "work/film"]) {
    const fit = given(start, named);
    assert.equal(fit.at, path.join(real, "music"), named);
    assert.equal(fit.out, path.relative(start, path.join(real, "music")), named);
    assert.equal(fit.track, `./${named}/short.wav`, named);
  }
  // A music folder that is a link itself, which is not followed for others.
  const kept = fs.realpathSync(tmp());
  fs.symlinkSync(kept, path.join(dir, "music"));
  assert.equal(given(path.dirname(dir), "film").at, kept);
  assert.equal(given(start, "film").at, kept);
  assert.equal(given(path.dirname(dir), "film", { LAUNCH_FILM_CONFINE: "1" }).out, "./film/music");
  assert.equal(given(start, "film", { LAUNCH_FILM_CONFINE: "1" }).at, path.join(real, "music"));
});

test("a track with no sound, a silent one and one shorter than the film are refused", { skip: !available() && "ffmpeg not found" }, async () => {
  const { dir, load } = filmWithMusic();
  const wav = (name, seconds, level) => {
    const bus = new Bus(seconds);
    for (let i = 0; i < bus.length; i++) bus.L[i] = bus.R[i] = level * Math.sin((2 * Math.PI * 440 * i) / SR);
    writeWav(path.join(dir, name), bus);
    return name;
  };
  assert.deepEqual((await checkMusic(load("brand/brand.json"))).problems, [`"music" "brand/brand.json" is not a kind of file launch-film reads, or it is cut short or damaged. It reads ${SOUNDS}, and the sound of a video: turn any other into one of them first`]);
  const [short] = (await checkMusic(load(wav("short.wav", 1, 0.3)))).problems;
  assert.match(short, /^"music" "short\.wav" lasts 1\.00 s and the film 5\.00 s: give a track at least as long as the film\. musicfit makes one/);
  assert.ok(short.endsWith(`${runOf({ track: fromHere(path.join(dir, "short.wav")), length: 5, hit: 2.5, fps: 25, out: fromHere(path.join(dir, "music")) })}, then set "music" in film.json to "music/fitted.wav"`), short);
  assert.deepEqual((await checkMusic(load(wav("silent.wav", 6, 0)))).problems, ['"music" "silent.wav" is silent over the film\'s 5.00 s: give a track with sound in it, or false for no music']);
  // A track as long as the film, give or take half a frame, is taken.
  for (const seconds of [6, 4.99]) {
    const { track, problems } = await checkMusic(load(wav("tone.wav", seconds, 0.3)));
    assert.deepEqual(problems, []);
    assert.ok(track.seconds >= 4.98 && track.left.length === track.right.length, `${track.seconds} s`);
    assert.ok(track.integrated > -30 && track.integrated < -5 && track.peak < 0, `${track.integrated} LUFS, peak ${track.peak}`);
  }
  // Its path may be absolute.
  assert.deepEqual((await checkMusic(load(path.join(dir, "tone.wav")))).problems, []);
});

test("the run of musicfit a short track's refusal gives holds the film's folder as it is, whatever it is named, and no command line holds it", { skip: !available() && "ffmpeg" }, async () => {
  const { dir, load } = filmWithMusic("Emin's films `touch PWNED` $HOME");
  const bus = new Bus(1);
  for (let i = 0; i < bus.length; i++) bus.L[i] = bus.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
  writeWav(path.join(dir, "short.wav"), bus);
  const [short] = (await checkMusic(load("short.wav"))).problems;
  assert.ok(short.endsWith(`${RUN}, then set "music" in film.json to "music/fitted.wav"`), short);
  assert.deepEqual(paramsIn(short), { track: fromHere(path.join(dir, "short.wav")), length: 5, hit: 2.5, fps: 25, out: fromHere(path.join(dir, "music")) });
  // The only command it names holds no name.
  assert.deepEqual(short.match(/npx [^,]*/g), [`npx -y musicfit@${MUSICFIT.release} --params-once with that file from the folder this run was started in`]);
});

// A film that grew since its track was fitted: the track film.json names is
// musicfit's fitted.wav in the music folder the refusal's command writes to.
// musicfit refuses to fit a track it would replace, and a fit's faded end
// fitted again would play twice, so the command names the track it was made
// from, which musicfit's cues.json beside it gives.
test("the musicfit command for a short earlier fit names the track it was fitted from, not the fit", { skip: (process.platform === "win32" || !available()) && "a POSIX shell, and ffmpeg" }, async () => {
  const { dir, load } = filmWithMusic();
  const wav = (file, seconds) => {
    const bus = new Bus(seconds);
    for (let i = 0; i < bus.length; i++) bus.L[i] = bus.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
    writeWav(file, bus);
  };
  const music = path.join(dir, "music");
  fs.mkdirSync(music);
  wav(path.join(music, "fitted.wav"), 1);
  const refusal = async () => (await checkMusic(load("music/fitted.wav"))).problems[0];
  const lead = '"music" "music/fitted.wav" lasts 1.00 s and the film 5.00 s: give a track at least as long as the film. ';
  const then = 'then set "music" in film.json to "music/fitted.wav"';
  const tail = "musicfit makes one exactly that long with its hit on the beat you choose, such as the last clip at 2.50 s: ";
  const out = fromHere(music);
  // Without a cues.json, by what it is.
  assert.equal(await refusal(), `${lead}That track is an earlier fit, so fit the track it was made from again: ${tail}${runOf({ track: "<track>", length: 5, hit: 2.5, fps: 25, out }, ", <track> being the path of the track it was made from")}, ${then}`);
  // With musicfit's cues.json, by the track it names.
  fs.writeFileSync(path.join(music, "cues.json"), JSON.stringify({ musicfit: "0.2.1", track: "song.wav", file: "fitted.wav", fps: 25 }));
  const nameOnly = await refusal();
  assert.equal(nameOnly, `${lead}That track is musicfit's earlier fit of song.wav, so fit song.wav again: ${tail}${runOf({ track: "<song.wav>", length: 5, hit: 2.5, fps: 25, out }, ", <song.wav> being the path of song.wav")}, ${then}`);
  // Beside film.json, or beside the fit, by its path from here.
  for (const place of [dir, music]) {
    wav(path.join(place, "song.wav"), 8);
    assert.equal(await refusal(), `${lead}That track is musicfit's earlier fit of song.wav, so fit song.wav again: ${tail}${runOf({ track: fromHere(path.join(place, "song.wav")), length: 5, hit: 2.5, fps: 25, out })}, ${then}`);
    fs.rmSync(path.join(place, "song.wav"));
  }
  // A fit kept elsewhere is one all the same, when its cues.json lists it.
  const kept = path.join(dir, "fits");
  fs.mkdirSync(kept);
  fs.renameSync(path.join(music, "fitted.wav"), path.join(kept, "fitted.wav"));
  fs.renameSync(path.join(music, "cues.json"), path.join(kept, "cues.json"));
  assert.equal(paramsIn((await checkMusic(load("fits/fitted.wav"))).problems[0]).track, "<song.wav>");
  // A track of the user's in the music folder is fitted as it is.
  wav(path.join(music, "mine.wav"), 1);
  const mine = (await checkMusic(load("music/mine.wav"))).problems[0];
  assert.match(mine, /5\.00 s: give a track at least as long as the film\. musicfit makes one /);
  assert.equal(paramsIn(mine).track, fromHere(path.join(music, "mine.wav")));
});

// The cues.json beside a track is read only as a file of at most 16 MB, the
// most musicfit reads one back itself (cues.js, CUES_MOST), and passed over
// otherwise, as one that is not there is. 0.3.4 read it whole, and a pipe
// held the render for good.
test("a cues.json beside an earlier fit that is larger than 16 MB, a pipe or a link to a device is passed over, as one that is not there", { skip: (process.platform === "win32" || !available()) && "pipes, and ffmpeg" }, async () => {
  const { dir, load } = filmWithMusic();
  const music = path.join(dir, "music");
  fs.mkdirSync(music);
  const bus = new Bus(1);
  for (let i = 0; i < bus.length; i++) bus.L[i] = bus.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
  writeWav(path.join(music, "fitted.wav"), bus);
  // As it is told without a cues.json, by its name in the music folder.
  const passed = '"music" "music/fitted.wav" lasts 1.00 s and the film 5.00 s: give a track at least as long as the film. That track is an earlier fit, so fit the track it was made from again: ' +
    `musicfit makes one exactly that long with its hit on the beat you choose, such as the last clip at 2.50 s: ${runOf({ track: "<track>", length: 5, hit: 2.5, fps: 25, out: fromHere(music) }, ", <track> being the path of the track it was made from")}, ` +
    'then set "music" in film.json to "music/fitted.wav"';
  const cues = path.join(music, "cues.json");
  // musicfit's, naming the track it was made from, one byte past the bound.
  fs.writeFileSync(cues, JSON.stringify({ musicfit: "0.2.3", track: "song.wav", file: "fitted.wav", fps: 25 }).padEnd(16 * MB + 1));
  assert.deepEqual((await checkMusic(load("music/fitted.wav"))).problems, [passed]);
  fs.rmSync(cues);
  assert.equal(spawnSync("mkfifo", [cues]).status, 0);
  load("music/fitted.wav");
  const problems = () => inChild(`const f = require(${filmModule}); f.checkMusic(f.loadFilm(${JSON.stringify(path.join(dir, "film.json"))})).then((r) => process.stdout.write(JSON.stringify(r.problems)))`);
  assert.deepEqual(problems(), [passed]);
  fs.rmSync(cues);
  fs.symlinkSync("/dev/null", cues);
  assert.deepEqual(problems(), [passed]);
});

// A track's name in cues.json is anyone's: an apostrophe in a song's title
// broke the command a shell runs as it is, and a ; or a $( ) in it ran a
// command of its own there. The run is musicfit's parameters, and in place
// of a track not to be found it has a word in angle brackets with the name
// on one line, which no shell reads.
test("the run of musicfit for an earlier fit whose track is not found names it on one line, in parameters a shell never reads", { skip: !available() && "ffmpeg" }, async () => {
  const { dir, load } = filmWithMusic();
  const music = path.join(dir, "music");
  fs.mkdirSync(music);
  const bus = new Bus(1);
  for (let i = 0; i < bus.length; i++) bus.L[i] = bus.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
  writeWav(path.join(music, "fitted.wav"), bus);
  for (const name of ["Don't Stop Me Now.mp3", "Don't Stop; touch PWNED; It's Over $(touch PWNED2) `touch PWNED3`.mp3", "two\nlines.mp3"]) {
    fs.writeFileSync(path.join(music, "cues.json"), JSON.stringify({ musicfit: "0.2.1", track: name, file: "fitted.wav", fps: 25 }));
    const [refusal] = (await checkMusic(load("music/fitted.wav"))).problems;
    // A line break in the name is written escaped, so the refusal is one line.
    assert.ok(!refusal.includes("\n"), refusal);
    const shown = name.replace("\n", "\\n");
    assert.ok(refusal.includes(`That track is musicfit's earlier fit of ${shown}, so fit ${shown} again: `), refusal);
    assert.deepEqual(paramsIn(refusal), { track: `<${shown}>`, length: 5, hit: 2.5, fps: 25, out: fromHere(music) }, name);
    assert.ok(refusal.includes(`, <${shown}> being the path of ${shown}, then set "music"`), refusal);
  }
});

// With LAUNCH_FILM_CONFINE set, film.json may name only files in its own
// folder, and the track an earlier fit's cues.json names is held to it too:
// the command named a track elsewhere by its path only when a file was
// there, so a cues.json could learn whether any path of the machine was.
test("with LAUNCH_FILM_CONFINE set, the command for an earlier fit names no track outside film.json's folder by its path", { skip: !available() && "ffmpeg" }, async () => {
  const { dir, load } = filmWithMusic();
  const music = path.join(dir, "music");
  fs.mkdirSync(music);
  const wav = (file, seconds) => {
    const bus = new Bus(seconds);
    for (let i = 0; i < bus.length; i++) bus.L[i] = bus.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
    writeWav(file, bus);
  };
  wav(path.join(music, "fitted.wav"), 1);
  const elsewhere = path.join(tmp(), "song.wav");
  wav(elsewhere, 8);
  const commandFor = async (track) => {
    fs.writeFileSync(path.join(music, "cues.json"), JSON.stringify({ musicfit: "0.2.1", track, file: "fitted.wav", fps: 25 }));
    return paramsIn((await checkMusic(load("music/fitted.wav"))).problems[0]).track;
  };
  const climbs = path.relative(music, elsewhere);
  const saved = process.env.LAUNCH_FILM_CONFINE;
  try {
    delete process.env.LAUNCH_FILM_CONFINE;
    assert.equal(await commandFor(elsewhere), fromHere(elsewhere));
    assert.equal(await commandFor(climbs), fromHere(elsewhere));
    process.env.LAUNCH_FILM_CONFINE = "1";
    for (const track of [elsewhere, climbs, path.join(path.dirname(elsewhere), "nothing-there.wav")]) assert.equal(await commandFor(track), `<${path.basename(track)}>`, track);
    // One in film.json's folder is named by its path as before.
    wav(path.join(dir, "song.wav"), 8);
    assert.equal(await commandFor("song.wav"), fromHere(path.join(dir, "song.wav")));
    // A cues.json that a link leads out of that folder is not read: the
    // refusal gave the name of the track another fit was made from.
    const cues = path.join(music, "cues.json");
    const theirs = path.join(tmp(), "cues.json");
    fs.writeFileSync(theirs, JSON.stringify({ musicfit: "0.2.1", track: "theirs.wav", file: "fitted.wav", fps: 25 }));
    fs.rmSync(cues);
    fs.symlinkSync(theirs, cues);
    assert.equal(paramsIn((await checkMusic(load("music/fitted.wav"))).problems[0]).track, "<track>");
    delete process.env.LAUNCH_FILM_CONFINE;
    assert.equal(paramsIn((await checkMusic(load("music/fitted.wav"))).problems[0]).track, "<theirs.wav>");
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CONFINE;
    else process.env.LAUNCH_FILM_CONFINE = saved;
  }
});

// A film's pictures and its track are opened minutes after its film.json was
// read, when a link can have come in their way: each is judged again as it is
// opened, and opened at the place it is found at then (src/confine.js).
test("with LAUNCH_FILM_CONFINE set, a link that comes in the way of a picture or a track after film.json was read is not followed out of its folder", { skip: (process.platform === "win32" || !available()) && "links need rights on Windows, and ffmpeg" }, async (t) => {
  const { dir } = filmWithMusic();
  const elsewhere = tmp();
  const bus = new Bus(1);
  for (let i = 0; i < bus.length; i++) bus.L[i] = bus.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
  for (const at of [path.join(dir, "kept"), elsewhere]) {
    fs.mkdirSync(at, { recursive: true });
    fs.copyFileSync(path.join(fixture, at === elsewhere ? "appstore-1.png" : "screenshot-1.png"), path.join(at, "shot.png"));
    writeWav(path.join(at, "track.wav"), bus);
  }
  for (const name of ["shot.png", "track.wav"]) fs.symlinkSync(path.join("kept", name), path.join(dir, name));
  fs.copyFileSync(path.join(dir, "kept", "shot.png"), path.join(dir, "plain.png"));
  const file = path.join(dir, "film.json");
  fs.writeFileSync(file, JSON.stringify({ brand: "brand/brand.json", look: "launch", music: "track.wav", clips: ["shot.png", "plain.png"].map((image) => ({ kind: "screen", seconds: 2.5, image })) }));
  const saved = process.env.LAUNCH_FILM_CONFINE;
  try {
    process.env.LAUNCH_FILM_CONFINE = "1";
    const loaded = loadFilm(file);
    assert.deepEqual(loaded.problems, []);
    const [shot, plain] = loaded.clips.map((clip) => clip.imageFile);
    // Compared as bytes: Node writes out both pictures where they differ.
    const own = fs.readFileSync(plain);
    const theirs = fs.readFileSync(path.join(elsewhere, "shot.png"));
    const page = async (picture) => {
      const bytes = await pagePicture(picture, { maxW: 100, out: path.join(tmp(), "copy.png"), what: "a copy" });
      return bytes.equals(own) ? "its own" : bytes.equals(theirs) ? "theirs" : `${bytes.length} other bytes`;
    };
    assert.deepEqual([shot, plain, loaded.music.track], ["shot.png", "plain.png", "track.wav"].map((name) => path.join(dir, name)), "each by its name");
    assert.equal((await checkMusic(loaded)).problems[0].startsWith('"music" "track.wav" lasts 1.00 s and the film 5.00 s: '), true);
    for (const picture of [shot, plain]) assert.equal(await page(picture), "its own");
    // A link that changes between the look at a picture and its reading is
    // looked at again: nothing is read through it.
    const leads = (at, to) => {
      fs.rmSync(at);
      fs.symlinkSync(to, at);
    };
    const close = fs.closeSync;
    const closing = t.mock.method(fs, "closeSync", (fd) => {
      close(fd);
      closing.mock.restore();
      leads(shot, path.join(elsewhere, "shot.png"));
    });
    const out = (at) => ({ message: `${at} is not a file in film.json's folder, or leads out of it through a link` });
    await assert.rejects(page(shot), out(shot));
    leads(shot, path.join("kept", "shot.png"));
    // The folder a link leads through, and files themselves, give way to links.
    fs.renameSync(path.join(dir, "kept"), path.join(dir, "was"));
    fs.symlinkSync(elsewhere, path.join(dir, "kept"));
    leads(plain, path.join(elsewhere, "shot.png"));
    const kit = path.join(dir, "brand", "brand.json");
    leads(kit, path.join(elsewhere, "shot.png"));
    for (const picture of [shot, plain]) await assert.rejects(page(picture), out(picture));
    assert.throws(() => readDoc(kit, MB), out(kit));
    for (const read of [tell, (track) => readSound(track, { seconds: 1 })]) assert.throws(() => read(loaded.music.track), out(loaded.music.track));
    // Without the setting they are followed, as a film.json may name any file.
    delete process.env.LAUNCH_FILM_CONFINE;
    for (const picture of [shot, plain]) assert.equal(await page(picture), "theirs");
    assert.ok(readSound(loaded.music.track, { seconds: 1 }).left.length > 0);
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CONFINE;
    else process.env.LAUNCH_FILM_CONFINE = saved;
  }
});

// A film.json's music is anyone's where others give launch-film their
// film.json: a name of thousands of characters ran on in the render's note.
// It is a path, said whole as long as a path gets: a track's absolute path
// in a project's folder was cut in the middle, where its folders are named.
test("the render's note shows the track's path on one line, cut in the middle only when it is longer than a path gets", () => {
  assert.equal(trackNote({ name: "music/a\nb.wav", integrated: -14, peak: -3 }, 5), "The music is music/a\\nb.wav, at the bed's level, from the film's first frame to its end at 5.00 s, faded out over the last second.");
  const project = `/home/someone/Documents/Projects/${"Launch films of the year/".repeat(6)}music/track.wav`;
  assert.ok(project.length > 150 && project.length < 300);
  assert.equal(trackNote({ name: project, integrated: -14, peak: -3 }, 5), `The music is ${project}, at the bed's level, from the film's first frame to its end at 5.00 s, faded out over the last second.`);
  const long = `/${"./".repeat(2100)}x.wav`;
  const note = trackNote({ name: long, integrated: -14, peak: -3 }, 5);
  assert.equal(note, `The music is ${long.slice(0, 150)}...${long.slice(-140)}, at the bed's level, from the film's first frame to its end at 5.00 s, faded out over the last second.`);
});

test("a track the user may not read is refused for that, not as a file with no sound", { skip: (process.platform === "win32" || process.getuid() === 0 || !available()) && "a file its user may not read, and ffmpeg" }, async () => {
  const { dir, load } = filmWithMusic();
  const bus = new Bus(6);
  for (let i = 0; i < bus.length; i++) bus.L[i] = bus.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
  const file = path.join(dir, "noread.wav");
  writeWav(file, bus);
  fs.chmodSync(file, 0o000);
  assert.deepEqual((await checkMusic(load("noread.wav"))).problems, ['"music" "noread.wav" cannot be read: permission denied (EACCES). Make it readable, or give a copy of it you can read']);
});

// easybrandkit 0.4.4 and 0.4.5 note each address its browser asked for and did not
// reach, as what a page takes from another port of a site under
// development: a plan passes those notes on, and no other of the kit's.
test("a kit's notes on what easybrandkit's browser did not reach are passed on, cut when long, no more than easybrandkit writes, and no other note of the kit's, nor one on more than a line", () => {
  const dir = tmp();
  fs.cpSync(fixture, dir, { recursive: true });
  const file = path.join(dir, "brand.json");
  const kit = JSON.parse(fs.readFileSync(file, "utf8"));
  const note = (n) => `While easybrandkit read https://acme-notes.example/, the browser asked for http://127.0.0.1:${5170 + n}/app.js, which is on port ${5170 + n}, not 80 or 443: it was not reached.`;
  const long = `While easybrandkit read https://acme-notes.example/${"x".repeat(900)}, the browser asked for rp.example:443, which is at 127.0.0.1, an address not on the public internet: it was not reached.`;
  // Kept apart from the kit's other notes, which a render says again.
  const write = (notes) => {
    fs.writeFileSync(file, JSON.stringify({ ...kit, notes }));
    const brand = readBrand(file);
    assert.deepEqual(brand.notes, []);
    return brand.unreached;
  };
  assert.deepEqual(write([note(1), "No logo was found on the page itself.", `${note(2)}\nlaunch-film: done`, 7, null, "2 more addresses the browser asked for were not reached either.", "While easybrandkit read x, the browser asked for y: it was not reached."]),
    [note(1), "2 more addresses the browser asked for were not reached either."]);
  // Neither the user name nor the password of the site's own address is said.
  const signed = note(1).replaceAll("https://", "https://ann:s3cret@").replaceAll("http://127", "http://ann:s3cret@127");
  assert.deepEqual(write([signed]), [signed.replaceAll("ann:s3cret@", "...@")]);
  const [cut] = write([long]);
  assert.ok(cut.length <= 600 && cut.includes("...") && cut.endsWith(": it was not reached."), cut);
  assert.deepEqual(write([1, 2, 3, 4, 5].map(note)), [1, 2, 3, 4].map(note));
  assert.deepEqual(write("not a list"), []);
  // One built to slow a pattern that has three open parts is told apart at
  // once: 6 s for such a pattern on this one, and growing as its cube.
  const built = `While easybrandkit read x${", the browser asked for y, which z".repeat(800)}: it was not reached`;
  const start = process.hrtime.bigint();
  assert.deepEqual(write([built, `${built}.`]), [confineSaid(`${built}.`)]);
  assert.ok(Number(process.hrtime.bigint() - start) / 1e6 < 1000, "the notes took a second or more to read");
});
const confineSaid = (text) => require("../src/confine").said(text, 600);

// A kit can name anything: a character that shows nothing, turns the text
// after it around or carries text no reader sees is written by its code
// point in what a plan, a render or stills say of it.
test("a kit's names and notes are said with each bidi control, zero-width character and tag character written by its code point", () => {
  const dir = tmp();
  fs.cpSync(fixture, dir, { recursive: true });
  const file = path.join(dir, "brand.json");
  const kit = JSON.parse(fs.readFileSync(file, "utf8"));
  const odd = "l‮o​g\u{e0041}.png";
  const note = "While easybrandkit read https://acme-notes.example/, the browser asked for http://127.0.0.1:5173/a‮.js\u{e0072}\u{e0075}\u{e006e}​, which is on port 5173, not 80 or 443: it was not reached.";
  fs.writeFileSync(file, JSON.stringify({ ...kit, logos: [...kit.logos, { ...kit.logos[0], file: odd }], notes: [note] }));
  const brand = readBrand(file);
  assert.ok(brand.notes.includes("l\\u202eo\\u200bg\\u{e0041}.png is listed in brand.json but missing"), brand.notes.join(" | "));
  assert.deepEqual(brand.unreached, ["While easybrandkit read https://acme-notes.example/, the browser asked for http://127.0.0.1:5173/a\\u202e.js\\u{e0072}\\u{e0075}\\u{e006e}\\u200b, which is on port 5173, not 80 or 443: it was not reached."]);
});

// The zero-width non-joiner of Persian spelling, as in a track named
// "songs" in Persian, breaks no line: the run names the track as it is,
// where a message writes the character by its code point.
test("the run of musicfit for a short track whose name holds a zero-width non-joiner names the track as it is", { skip: !available() && "ffmpeg" }, async () => {
  const { dir, load } = filmWithMusic();
  const name = "\u0622\u0647\u0646\u06af\u200c\u0647\u0627.wav";
  const bus = new Bus(1);
  for (let i = 0; i < bus.length; i++) bus.L[i] = bus.R[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
  writeWav(path.join(dir, name), bus);
  const [short] = (await checkMusic(load(name))).problems;
  assert.ok(short.startsWith('"music" "\u0622\u0647\u0646\u06af\\u200c\u0647\u0627.wav" lasts 1.00 s'), short);
  assert.equal(paramsIn(short).track, fromHere(path.join(dir, name)));
});
