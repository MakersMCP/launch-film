"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { tmp, longFolder, shortTmp, farLink, WAITS, pidOf, alive, end, SAVES_PID, pidIn, sh, preload, noChromeHere, EASYBRANDKIT_START } = require("./tmp");
const { available, FFMPEG } = require("../src/ffmpeg");

const root = path.join(__dirname, "..");
const cli = (...args) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 30_000 });
// The same with these added to its environment, and a minute to end in.
const cliWith = (env, ...args) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 60_000, env: { ...process.env, ...env } });
// What a refusal of the easybrandkit given or named says to give, and what
// it says of a file that is not easybrandkit's.
const EASYBRANDKIT = "give the path of easybrandkit's skills/easybrandkit/scripts/easybrandkit.js or of the easybrandkit that npm installed";
const NOT_EBK = "is not easybrandkit's script (easybrandkit.js, .cjs or .mjs) or program (easybrandkit)";
// What it says of a file that leads elsewhere, links followed.
const leads = (file) => (fs.realpathSync.native(file) === path.resolve(file) ? "" : `leads to "${fs.realpathSync.native(file)}", which `);

test("help, looks and types", () => {
  const help = cli("--help");
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:\n {2}launch-film <url> \[options\]/);
  const looks = cli("looks").stdout.trim().split("\n");
  assert.deepEqual(looks.map((l) => l.split(" ")[0]), ["launch", "aurora", "gridline", "pop", "journal"]);
  assert.match(cli("types").stdout, /^features /m);
  assert.match(cli("icons", "rocket").stdout, /rocket-launch/);
});

// A reader that closes early, as head does once it has its lines, left the
// lists to end in Node's stack trace on the write that failed.
test("looks, types, icons and help end without a word when their reader stops reading", async () => {
  for (const args of [["types"], ["looks"], ["icons", "a"], ["--help"]]) {
    const child = spawn(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { stdio: ["ignore", "pipe", "pipe"] });
    // Closed before the command writes, so every write it makes fails.
    child.stdout.destroy();
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    const [code, signal] = await new Promise((resolve) => child.on("close", (...ended) => resolve(ended)));
    assert.deepEqual([code, signal, stderr], [0, null, ""], args.join(" "));
  }
});

test("a bad address is refused plainly", () => {
  const r = cli("not a url");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /is not a command or an address/);
});

// The words people read: the README, the skill, the CLI's help and the
// look descriptions. No dashes as punctuation and none of the stock words.
test("public text has no em or en dashes and no hype words", () => {
  const texts = {
    "README.md": fs.readFileSync(path.join(root, "README.md"), "utf8"),
    "SKILL.md": fs.readFileSync(path.join(root, "skills", "launch-film", "SKILL.md"), "utf8"),
    "THIRD_PARTY.md": fs.readFileSync(path.join(root, "THIRD_PARTY.md"), "utf8"),
    help: cli("--help").stdout,
    looks: cli("looks").stdout,
    types: cli("types").stdout,
    "bin/launch-film.js": fs.readFileSync(path.join(root, "bin", "launch-film.js"), "utf8"),
  };
  const banned = /\b(delve|unleash|seamless(ly)?|cutting-edge|game-?changer|elevate|empower|robust|harness|revolutioni[sz]e|supercharge|effortless(ly)?|stunning|magic(al)?|blazing|world-class|next-gen)\b/i;
  for (const [name, text] of Object.entries(texts)) {
    assert.ok(!/[\u2013\u2014]/.test(text), `${name} has a dash: ${(/.{0,40}[\u2013\u2014].{0,40}/.exec(text) || [""])[0]}`);
    const hit = banned.exec(text);
    assert.ok(!hit, `${name} uses "${hit && hit[0]}"`);
  }
});

// The Chrome that reads a page sends its requests through a proxy of
// launch-film's own, so the words people read say which proxy launch-film
// and its Chrome do not use, one the environment or the system names, and
// never that they use none.
test("the README and the skill say that launch-film and its Chrome use no proxy that the environment or the system names, never that they use none", () => {
  for (const name of ["README.md", path.join("skills", "launch-film", "SKILL.md")]) {
    const text = fs.readFileSync(path.join(root, name), "utf8").replace(/\s+/g, " ");
    const said = [...text.matchAll(/\b(?:uses? no proxy|nor its Chrome uses)\b.{0,60}/g)].map((m) => m[0]);
    assert.ok(said.length > 0, `${name} no longer says which proxy launch-film uses`);
    for (const one of said) assert.match(one, /^(?:uses? no proxy|nor its Chrome uses a proxy) that the environment or the system names/, `${name}: "${one}"`);
  }
});

// A film's folder as a plan leaves it: the test brand as brand/, words.json
// and film.json, and a film.mp4 from a render.
const os = require("os");
const crypto = require("crypto");
const fixture = path.join(root, "test", "fixtures", "acme");
function filmFolder() {
  const dir = tmp();
  fs.cpSync(fixture, path.join(dir, "brand"), { recursive: true });
  fs.copyFileSync(path.join(fixture, "words.json"), path.join(dir, "words.json"));
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ brand: "brand/brand.json", look: "launch", clips: [{ kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] }));
  fs.writeFileSync(path.join(dir, "film.mp4"), "a film");
  return dir;
}
// Every file and folder in it, hidden ones too, with a hash of each file;
// with links, a link as where it leads; a pipe as one, unread.
function snap(dir, { links = false } = {}) {
  const seen = {};
  const walk = (at, rel) => {
    for (const name of fs.readdirSync(at).sort()) {
      const file = path.join(at, name);
      const key = rel ? `${rel}/${name}` : name;
      const s = fs.lstatSync(file);
      if (links && s.isSymbolicLink()) seen[key] = `link to ${fs.readlinkSync(file)}`;
      else if (s.isDirectory()) walk(file, key);
      else if (s.isFIFO()) seen[key] = "a pipe";
      else seen[key] = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    }
  };
  if (fs.existsSync(dir)) walk(dir, "");
  return seen;
}
// An easybrandkit that empties the folder it is given and fails, as one
// that could not open the page did.
function failingEasybrandkit(dir) {
  const file = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(file, `${EASYBRANDKIT_START}const fs = require("fs");` +
    ' for (const f of fs.existsSync(out) ? fs.readdirSync(out) : []) fs.rmSync(out + "/" + f, { recursive: true, force: true });' +
    ' process.stderr.write("easybrandkit: Could not open the page\\n"); process.exit(1);');
  return file;
}

// A kit of its own: the test brand under another name, or with a brand.json
// that cannot be read.
function otherKit(text) {
  const dir = path.join(tmp(), "kit");
  fs.cpSync(fixture, dir, { recursive: true });
  const kit = JSON.parse(fs.readFileSync(path.join(dir, "brand.json"), "utf8"));
  fs.writeFileSync(path.join(dir, "brand.json"), text || JSON.stringify({ ...kit, name: "Other Notes" }));
  return dir;
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A plan run on a film's folder that fails: the folder is as it was, and
// the last line says so.
function planFails(args, said) {
  const dir = filmFolder();
  const before = snap(dir);
  const r = cli("plan", "https://acme-notes.example", "--out", dir, ...args);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, said);
  assert.match(r.stderr, new RegExp(`\\nlaunch-film: ${escape(dir)} is as it was\\.\\n$`));
  assert.deepEqual(snap(dir), before);
}

// A plan reads what it is given before any work, so a words.json that is not
// there, or a kit with no brand.json, refuses it before it begins: the
// folder is as it was and the refusal says only why.
test("a plan given another kit and a words.json that is not there, or a kit with no brand.json, is refused before it begins", () => {
  for (const [args, said] of [[["--brand", otherKit(), "--words", path.join(os.tmpdir(), "launch-film-no-such-words.json")], `--words ${path.join(os.tmpdir(), "launch-film-no-such-words.json")}: no such file`],
    [["--brand", tmp()], "no brand.json at "]]) {
    const dir = filmFolder();
    const before = snap(dir);
    const r = cli("plan", "https://acme-notes.example", "--out", dir, ...args);
    assert.equal(r.status, 1, r.stderr);
    assert.ok(r.stderr.startsWith(`launch-film: ${said}`) && r.stderr.split("\n").length === 2, r.stderr);
    assert.deepEqual(snap(dir), before);
  }
});

// A words.json and a kit's brand.json are read only as files of at most 16
// MB (src/words.js WORDS_MOST, src/brand.js BRAND_MOST), the kit's looked at
// before it is copied. 0.3.4 read them whole: a pipe given as --words held
// the plan for good, and a kit's brand.json that was a pipe or a device was
// left out of the kit's copy and told of as not there. Each plan here has
// 20 s to end, and is killed outright then, as a run waiting in a read
// hears no SIGTERM.
test("a plan refuses a words.json or a kit's brand.json larger than 16 MB, a pipe or a link to a device before it begins, by the bound or by what it is", { skip: process.platform === "win32" && "pipes" }, () => {
  const plan = (...args) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "plan", "https://acme-notes.example", ...args], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" });
  const words = path.join(tmp(), "words.json");
  const kit = otherKit();
  const brand = path.join(kit, "brand.json");
  const kinds = (file) => [["larger than 16 MB", () => {
    fs.writeFileSync(file, "");
    fs.truncateSync(file, 16 * 1024 * 1024 + 1);
  }], ["a pipe", () => assert.equal(spawnSync("mkfifo", [file]).status, 0)], ["a link to a device", () => fs.symlinkSync("/dev/null", file)]];
  // The line a refusal is, as the command writes it: after "launch-film: ",
  // but for one that starts with launch-film's name.
  const said = { "larger than 16 MB": (name) => `launch-film takes a file here only up to 16 MB, and ${name} is larger\n`, "a pipe": (name) => `launch-film: ${name} is a pipe, not a file\n`,
    "a link to a device": (name) => `launch-film: ${name} is a device, not a file\n` };
  for (const [what, make] of kinds(words)) {
    make();
    const dir = filmFolder();
    const before = snap(dir);
    const r = plan("--out", dir, "--brand", kit, "--words", words);
    assert.equal(r.signal, null, `--words ${what}: it did not end in 20 s`);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, said[what](`--words ${words}`), `--words ${what}`);
    assert.deepEqual(snap(dir), before, `--words ${what}`);
    fs.rmSync(words);
  }
  const kitText = fs.readFileSync(brand);
  fs.rmSync(brand);
  for (const [what, make] of kinds(brand)) {
    make();
    const dir = filmFolder();
    const before = snap(dir);
    const r = plan("--out", dir, "--brand", kit, "--words", path.join(fixture, "words.json"));
    assert.equal(r.signal, null, `the kit's brand.json ${what}: it did not end in 20 s`);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, said[what](brand), `the kit's brand.json ${what}`);
    assert.deepEqual(snap(dir), before, `the kit's brand.json ${what}`);
    fs.rmSync(brand);
  }
  // As it was, the kit plans.
  fs.writeFileSync(brand, kitText);
  const dir = filmFolder();
  const r = plan("--out", dir, "--brand", kit, "--words", path.join(fixture, "words.json"));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /Planned \d+ clips/);
});

// The brand.json easybrandkit writes for a store listing is read only as a
// file of at most 16 MB (src/brand.js BRAND_MOST), as any kit's. 0.3.4 read
// it whole.
test("a plan of a Google Play listing whose kit's brand.json is larger than 16 MB is refused by the bound", { skip: (!available() && "ffmpeg not found") || noChromeHere }, () => {
  const kit = path.join(tmp(), "easybrandkit.js");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs");
fs.cpSync(${JSON.stringify(fixture)}, out, { recursive: true, force: true });
fs.truncateSync(out + "/brand.json", 16 * 1024 * 1024 + 1);`);
  const dir = filmFolder();
  const before = snap(dir);
  const r = cliWith({}, "plan", "https://play.google.com/store/apps/details?id=com.acme.notes", "--out", dir, "--easybrandkit", kit, "--words", path.join(fixture, "words.json"));
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, `Reading the store listing with easybrandkit...\nlaunch-film takes a file here only up to 16 MB, and brand.json is larger\nlaunch-film: ${dir} is as it was.\n`);
  assert.deepEqual(snap(dir), before);
});

// A first screen can show another site's address, as an example of what to
// ask for, and the film then shows it too.
test("a plan of a page whose words name another site says to look at the pictures of its screens, and one of a page that names none does not", () => {
  const words = JSON.parse(fs.readFileSync(path.join(fixture, "words.json"), "utf8"));
  const note = "note: The page's words name shop.example.com, not its own site, near its top: look at the pictures of the film's screens before the render, as they are shown with all that is on them.\n";
  for (const [paragraphs, said] of [[["Ask for the plan of shop.example.com", ...words.paragraphs], true], [words.paragraphs, false]]) {
    const dir = filmFolder();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "given-words.json");
    fs.writeFileSync(file, JSON.stringify({ ...words, paragraphs }));
    const r = cli("plan", "https://acme-notes.example", "--out", path.join(dir, "film"), "--brand", otherKit(), "--words", file, "--seconds", "15");
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr.includes(note), said, r.stderr);
  }
});

// A plan writes no film.json a render refuses: a page's address of more
// than 8192 characters, which a page can write for itself, is left out of
// it with a note, as render and stills never read it, and a plan whose
// film.json would still be larger than the 1 MB a render reads, as with a
// kit's name of a megabyte that an app's close shows as its site, is refused
// before it is written. A plan of a kit whose address was of a megabyte
// wrote a film.json of a megabyte that its render refused.
test("a plan leaves a page's address of more than 8192 characters out of film.json, which renders, and refuses one whose film.json would be larger than 1 MB before it is written", () => {
  const kit = otherKit();
  const brandFile = path.join(kit, "brand.json");
  const brand = JSON.parse(fs.readFileSync(brandFile, "utf8"));
  const address = `https://acme-notes.example/?${"a".repeat(1101583)}`;
  fs.writeFileSync(brandFile, JSON.stringify({ ...brand, url: address }));
  const dir = filmFolder();
  const r = cli("plan", "https://acme-notes.example", "--out", dir, "--brand", kit, "--words", path.join(fixture, "words.json"));
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stderr.includes(`note: film.json leaves out the page's address, which is ${address.length} characters long, more than the 8192 it keeps; render and stills do not read it.\n`), r.stderr);
  const filmFile = path.join(dir, "film.json");
  const film = JSON.parse(fs.readFileSync(filmFile, "utf8"));
  assert.equal(film.url, undefined);
  assert.ok(fs.statSync(filmFile).size < 8192, `${fs.statSync(filmFile).size} bytes`);
  assert.deepEqual(require("../src/film").loadFilm(filmFile).problems, []);
  // An app whose kit names no site of its own closes on its name.
  fs.writeFileSync(brandFile, JSON.stringify({ ...brand, name: `Acme ${"n".repeat(1100000)}`, app: { name: "Acme Notes", by: "Acme", site: "" } }));
  const before = snap(dir);
  const refused = cli("plan", "https://acme-notes.example", "--out", dir, "--brand", kit, "--words", path.join(fixture, "words.json"));
  assert.equal(refused.status, 1, refused.stderr);
  assert.equal(refused.stderr, `launch-film takes a file here only up to 1 MB, and the film.json this plan makes is larger\nlaunch-film: ${dir} is as it was.\n`);
  assert.deepEqual(snap(dir), before);
});

// A plan writes no words.json that a plan given it with --words refuses:
// the paragraphs past the 16 MB that reader takes are left out, the first
// kept, with a note. Given a words.json whose paragraphs a plan wrote out
// on lines of their own came to more than that, a plan wrote it so, and a
// plan given what it wrote refused it.
test("a plan writes a words.json of at most 16 MB, leaving out the paragraphs past that with a note, and a plan given it reads it", () => {
  const words = JSON.parse(fs.readFileSync(path.join(fixture, "words.json"), "utf8"));
  const many = path.join(tmp(), "words.json");
  fs.writeFileSync(many, JSON.stringify({ ...words, paragraphs: Array.from({ length: 2000000 }, () => "ab") }));
  assert.ok(fs.statSync(many).size < 16 * 1024 * 1024);
  const dir = filmFolder();
  // So many paragraphs take a busy machine longer than cli() waits.
  const plan = (into, given) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "plan", "https://acme-notes.example", "--out", into, "--brand", otherKit(), "--words", given], { encoding: "utf8", timeout: 180_000 });
  const r = plan(dir, many);
  assert.equal(r.status, 0, r.stderr);
  const written = path.join(dir, "words.json");
  assert.ok(fs.statSync(written).size <= 16 * 1024 * 1024, `${fs.statSync(written).size} bytes`);
  const kept = JSON.parse(fs.readFileSync(written, "utf8")).paragraphs.length;
  assert.ok(kept > 0 && kept < 2000000, String(kept));
  assert.ok(r.stderr.includes(`note: words.json keeps the first ${kept} of the 2000000 paragraphs, as launch-film reads a words.json only up to 16 MB: the rest are left out.\n`), r.stderr);
  const again = plan(filmFolder(), written);
  assert.equal(again.status, 0, again.stderr);
  assert.ok(!again.stderr.includes("words.json keeps"), again.stderr);
});

// easybrandkit makes no kit in a brand/ of files that are not a kit's, so a
// plan without --brand into such a folder is refused as that before it looks
// at any program or starts easybrandkit: here the Chrome and the ffmpeg it
// is given are not there, and the stand-in easybrandkit notes that it ran.
test("a plan, the one-go command and stills of an address into a folder whose brand/ holds files and no kit are refused before any program is looked at", { skip: noChromeHere }, () => {
  const ran = path.join(tmp(), "ran");
  const kit = path.join(tmp(), "easybrandkit.js");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}require("fs").writeFileSync(${JSON.stringify(ran)}, ""); process.stderr.write("easybrandkit: it ran\\n"); process.exit(1);`);
  const nothing = path.join(tmp(), "nothing");
  for (const command of [["plan"], [], ["stills"]]) {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, "brand"));
    fs.writeFileSync(path.join(dir, "brand", "notes.txt"), "the user's");
    const before = snap(dir);
    const r = cliWith({ LAUNCH_FILM_CHROME: nothing, LAUNCH_FILM_FFMPEG: nothing, LAUNCH_FILM_FFPROBE: nothing }, ...command, "https://acme-notes.example", "--out", dir, "--easybrandkit", kit);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film: ${path.join(dir, "brand")} is not empty and holds no earlier brand kit, which a plan has easybrandkit make there: give a kit with --brand, move the files in it elsewhere, or pick another folder with --out\n`, command.join(" "));
    assert.deepEqual(snap(dir), before);
    assert.ok(!fs.existsSync(ran), `${command.join(" ")}: easybrandkit was started`);
  }
  // One whose brand/ holds only hidden files, or holds a brand.json, is left
  // to easybrandkit, as is one given a kit.
  for (const files of [{ ".DS_Store": "" }, { "brand.json": "{}", "notes.txt": "the user's" }]) {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, "brand"));
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, "brand", name), text);
    const r = cli("plan", "https://acme-notes.example", "--out", dir, "--easybrandkit", kit);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /easybrandkit failed \(exit 1\): easybrandkit: it ran\n/, Object.keys(files).join(" "));
    fs.rmSync(ran);
  }
});

test("a plan whose easybrandkit fails leaves the folder's kit as it was", { skip: noChromeHere }, () => {
  planFails(["--easybrandkit", failingEasybrandkit(tmp())], /easybrandkit failed \(exit 1\): easybrandkit: Could not open the page/);
});

test("a plan whose easybrandkit fails leaves a kit that brand/ links to as it was", { skip: process.platform === "win32" && "links need rights on Windows" }, () => {
  // brand/ links to a kit in the film's folder, the one place it may lead.
  const dir = filmFolder();
  const shared = path.join(dir, "shared-kit");
  fs.renameSync(path.join(dir, "brand"), shared);
  fs.symlinkSync("shared-kit", path.join(dir, "brand"));
  const [before, kit] = [snap(dir, { links: true }), snap(shared)];
  const r = cli("plan", "https://acme-notes.example", "--out", dir, "--easybrandkit", failingEasybrandkit(tmp()));
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(snap(shared), kit);
  assert.deepEqual(snap(dir, { links: true }), before);
});

test("a plan whose easybrandkit fails cannot reach through a link inside the folder's kit", { skip: process.platform === "win32" && "links need rights on Windows" }, () => {
  // A file and a folder in brand/ that link to others in it, as an
  // easybrandkit working on the run's copy would write and clear them.
  const dir = filmFolder();
  const shared = path.join(dir, "brand", "shared");
  fs.mkdirSync(path.join(shared, "pages"), { recursive: true });
  fs.writeFileSync(path.join(shared, "logo.png"), "the shared logo");
  fs.writeFileSync(path.join(shared, "pages", "home.md"), "the shared page");
  fs.symlinkSync(path.join(shared, "logo.png"), path.join(dir, "brand", "logo-01.png"));
  fs.symlinkSync(path.join("shared", "pages"), path.join(dir, "brand", "pages"));
  const kit = path.join(tmp(), "easybrandkit.js");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs");` +
    ' if (fs.lstatSync(out + "/logo-01.png").isSymbolicLink()) process.stderr.write("a link reached the copy\\n");' +
    ' fs.writeFileSync(out + "/logo-01.png", "new"); fs.writeFileSync(out + "/pages/home.md", "new"); fs.rmSync(out + "/pages/home.md");' +
    ' process.stderr.write("easybrandkit: Could not open the page\\n"); process.exit(1);');
  const [before, theirs] = [snap(dir, { links: true }), snap(shared)];
  const r = cli("plan", "https://acme-notes.example", "--out", dir, "--easybrandkit", kit);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(!r.stderr.includes("a link reached the copy"), r.stderr);
  assert.deepEqual(snap(shared), theirs);
  assert.deepEqual(snap(dir, { links: true }), before);
});

test("a plan makes the folder's brand/ of plain files, however the kit it was given holds them", { skip: process.platform === "win32" && "links need rights on Windows" }, () => {
  const kit = otherKit();
  const shared = path.join(kit, "shared");
  fs.mkdirSync(path.join(shared, "pages"), { recursive: true });
  fs.writeFileSync(path.join(shared, "pages", "home.md"), "the shared page");
  fs.renameSync(path.join(kit, "logo-header.png"), path.join(shared, "logo-header.png"));
  fs.symlinkSync(path.join(shared, "logo-header.png"), path.join(kit, "logo-header.png"));
  fs.symlinkSync(path.join("shared", "pages"), path.join(kit, "pages"));
  const dir = filmFolder();
  const r = cli("plan", "https://acme-notes.example", "--out", dir, "--brand", kit, "--words", path.join(kit, "words.json"));
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.lstatSync(path.join(dir, "brand", "logo-header.png")).isSymbolicLink());
  assert.ok(!fs.lstatSync(path.join(dir, "brand", "pages")).isSymbolicLink());
  assert.equal(fs.readFileSync(path.join(dir, "brand", "pages", "home.md"), "utf8"), "the shared page");
  assert.equal(fs.readdirSync(shared).length, 2);
});

test("easybrandkit's own words about the folder it was given name it as the user knows it", { skip: noChromeHere }, () => {
  // The run gives it its copy of brand/; the folder it speaks of is the
  // user's own, not a new one.
  const dir = filmFolder();
  const kit = path.join(tmp(), "easybrandkit.js");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}process.stderr.write("easybrandkit: " + out + " is not empty and holds no earlier brand kit. Pick another folder with --out.\\n"); process.exit(1);`);
  const r = cli("plan", "https://acme-notes.example", "--out", dir, "--easybrandkit", kit);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr.split("\n").slice(-3, -1).join("\n"), `launch-film: easybrandkit failed (exit 1): easybrandkit: ${path.join(dir, "brand")} is not empty and holds no earlier brand kit. Pick another folder with --out.\nlaunch-film: ${dir} is as it was.`);
});

test("a plan that ends well keeps the files of the user's in the folder's kit", { skip: noChromeHere }, () => {
  // easybrandkit makes its kit again where one is and leaves the other
  // files: it is given the run's copy of the folder's brand/.
  const dir = filmFolder();
  fs.writeFileSync(path.join(dir, "brand", "my-notes.txt"), "the user's own notes");
  const kit = path.join(tmp(), "easybrandkit.js");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs"); fs.cpSync(${JSON.stringify(fixture)}, out, { recursive: true, force: true });`);
  const r = cli("plan", "https://acme-notes.example", "--out", dir, "--easybrandkit", kit, "--words", path.join(fixture, "words.json"));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(dir, "brand", "my-notes.txt"), "utf8"), "the user's own notes");
});

test("a kit that cannot be copied is named, with the new folder and the reason", { skip: (process.platform === "win32" || process.getuid() === 0) && "a file its user may not read" }, () => {
  const kit = otherKit();
  fs.chmodSync(path.join(kit, "logo-header.png"), 0o000);
  planFails(["--brand", kit, "--words", path.join(fixture, "words.json")], new RegExp(`^launch-film: copying the brand kit ${escape(kit)} to the new .*/brand: permission denied \\(EACCES\\)\\n`));
});

test("a plan given a kit that cannot be read leaves the folder's kit as it was", { skip: noChromeHere }, () => {
  planFails(["--brand", otherKit("{ this is not JSON")], /^launch-film: brand\.json is not JSON: it breaks at line 1, column 3\n/);
  // A brand.json that holds no object ended the plan in Node's own words, or
  // was planned as a brand with nothing in it.
  for (const text of ["null", "[1, 2]", "3"]) planFails(["--brand", otherKit(text)], /^launch-film: brand\.json must hold an object, as easybrandkit's brand\.json does\n/);
});

// JSON.parse's own words quote the text where it broke, a short one whole.
// film.json, which can come from someone else, names its brand, and a file
// itself can be a link, so any small text file of the machine's named so had
// its first words told in the refusal (kit lessons 3.25).
test("a film.json, a brand.json and a --words file that are no JSON are refused by the place they break, quoting nothing they hold", { skip: process.platform === "win32" && "links need rights on Windows" }, () => {
  const outside = tmp();
  const short = path.join(outside, "short.txt");
  const long = path.join(outside, "long.txt");
  fs.writeFileSync(short, "PLAIN-MARK-ONE");
  fs.writeFileSync(long, "PLAIN-MARK-TWO, which goes on for a good while\n");
  const dir = tmp();
  const film = path.join(dir, "film.json");
  const words = path.join(fixture, "words.json");
  const linked = otherKit();
  fs.rmSync(path.join(linked, "brand.json"));
  fs.symlinkSync(short, path.join(linked, "brand.json"));
  const plan = ["plan", "https://acme-notes.example", "--out", path.join(dir, "new")];
  const names = (brand) => fs.writeFileSync(film, JSON.stringify({ look: "launch", brand, clips: [{ kind: "scene", bars: 2, scene: { type: "opener", title: "Notes" } }] }));
  // A render asks for a Chrome before it reads the film.
  const { chrome } = noteChrome();
  const said = {};
  for (const [name, args, before] of [
    ["film.json's brand", ["render", film], () => names(path.relative(dir, long))],
    ["film.json's brand, a short one", ["stills", film], () => names(short)],
    ["film.json", ["render", film], () => (fs.rmSync(film), fs.symlinkSync(short, film))],
    ["--brand", [...plan, "--brand", linked, "--words", words], () => {}],
    ["--words", [...plan, "--brand", fixture, "--words", short], () => {}],
    ["--words that ends too soon", [...plan, "--brand", fixture, "--words", path.join(dir, "cut.json")], () => fs.writeFileSync(path.join(dir, "cut.json"), '{"title": "PLAIN')],
  ]) {
    before();
    const r = cliWith({ LAUNCH_FILM_CHROME: chrome }, ...args);
    assert.equal(r.status, 1, r.stderr);
    said[name] = r.stderr;
  }
  assert.deepEqual(said, {
    "film.json's brand": `launch-film: film.json has problems:\n  - the brand could not be read from ${path.relative(dir, long)}: long.txt is not JSON: it breaks at line 1, column 1\n`,
    "film.json's brand, a short one": `launch-film: film.json has problems:\n  - the brand could not be read from ${short}: short.txt is not JSON: it breaks at line 1, column 1\n`,
    "film.json": `launch-film: film.json has problems:\n  - ${film} is not valid JSON: it breaks at line 1, column 1\n`,
    "--brand": `launch-film: ${path.join(linked, "brand.json")} leads out of the kit's folder through a link: put the file itself there\nlaunch-film: ${path.join(dir, "new")} was not made.\n`,
    "--words": `launch-film: --words ${short} is not JSON: it breaks at line 1, column 1\n`,
    "--words that ends too soon": `launch-film: --words ${path.join(dir, "cut.json")} is not JSON: it ends before its JSON does\n`,
  });
  // One that is not there is told in the system's words, as before.
  fs.rmSync(film);
  assert.match(cliWith({ LAUNCH_FILM_CHROME: chrome }, "render", film).stderr, /film\.json/);
  assert.match(cli(...plan, "--brand", fixture, "--words", path.join(dir, "none.json")).stderr, /^launch-film: --words .*none\.json: no such file\n/);
});

// A plan given a kit and no words reads the words on the page. Offline it
// took the words of Chrome's own error page, "Press space to play", and
// ended well. Offline is a network namespace of the plan's own, where
// unshare can make one.
const offline = process.platform === "linux" && spawnSync("unshare", ["-rn", "true"]).status === 0;
// A port on this machine that nothing listens on.
async function closedPort() {
  const server = require("net").createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}
for (const where of ["offline", "at an address that does not answer"]) {
  test(`a plan given a kit and no words that cannot read the page ${where} is refused by name and leaves the folder as it was`, { skip: (where === "offline" && !offline && "unshare cannot make a network namespace here") || noChromeHere }, async () => {
    const dir = filmFolder();
    const before = snap(dir);
    let url = "https://acme-notes.example/";
    let kit = otherKit();
    if (where !== "offline") {
      url = `http://127.0.0.1:${await closedPort()}/`;
      kit = otherKit(JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fixture, "brand.json"), "utf8")), url }));
    }
    const run = [path.join(root, "bin", "launch-film.js"), "plan", url, "--out", dir, "--brand", kit];
    const r = where === "offline" ? spawnSync("unshare", ["-rn", process.execPath, ...run], { encoding: "utf8", timeout: 60_000 })
      : spawnSync(process.execPath, run, { encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 1, r.stderr);
    // Chrome says why it could not open the page; with no Chrome, the fetch
    // says. Offline, the name of the site is not found, and no Chrome can
    // reach the proxy its requests go through, so the fetch says.
    const why = where === "offline" ? "it is on a host whose name could not be looked up" : require("../src/chrome").findChrome() ? "net::ERR_[A-Z_]+" : "[^)]+";
    assert.match(r.stderr, new RegExp(`\\nlaunch-film: the page ${escape(url)} could not be read \\(${why}\\): check the address and the network, or give a words\\.json with --words\\nlaunch-film: ${escape(dir)} is as it was\\.\\n$`));
    assert.deepEqual(snap(dir), before);
  });
}

// The audit's way in: a kit whose brand.json is a page as well, with a
// script in it, gives that same file as the site's address. Chrome opened it
// as a page, with the files of the machine in reach, and the script read one
// into words.json.
test("a plan refuses a kit whose address is a file of the machine's, before anything opens it", { skip: noChromeHere }, () => {
  const secret = path.join(tmp(), "secret.txt");
  fs.writeFileSync(secret, "a file no page may read");
  const kit = path.join(tmp(), "kit");
  fs.mkdirSync(kit);
  const file = path.join(kit, "brand.html");
  const script = `<h1>Acme</h1><script>fetch('file://${secret}').then(r=>r.text()).then(t=>{document.body.innerHTML='<h1>'+t+'</h1><h2>a</h2><h3>b</h3>'})</script>`;
  fs.writeFileSync(file, JSON.stringify({ url: `file://${file}`, name: script }));
  const dir = filmFolder();
  const before = snap(dir);
  const r = cli("plan", "https://acme-notes.example", "--out", dir, "--brand", file);
  assert.equal(r.status, 1, r.stderr);
  // An address of more than 120 characters is said cut in the middle, as
  // this one is where TMPDIR's path has more than 64.
  const url = `file://${file}`;
  const shown = url.length > 120 ? `${url.slice(0, 60)}...${url.slice(-50)}` : url;
  assert.match(r.stderr, new RegExp(`^launch-film: brand\\.html gives the site's address as "${escape(shown)}", which is not an http or https address: ` +
    `give a kit made from the site, or the page's words with --words\\nlaunch-film: ${escape(dir)} is as it was\\.\\n$`));
  assert.deepEqual(snap(dir), before);
  // An address with a line break in it, after which the rest read as a line
  // of launch-film's own, is said on one line, and cut when long.
  fs.writeFileSync(file, JSON.stringify({ url: `file:///etc/hostname\nlaunch-film: Planned 6 clips in the launch look: film.json${"x".repeat(300)}`, name: "Acme" }));
  const forged = cli("plan", "https://acme-notes.example", "--out", dir, "--brand", file);
  assert.equal(forged.status, 1, forged.stderr);
  assert.equal(forged.stderr, `launch-film: brand.html gives the site's address as "file:///etc/hostname\\nlaunch-film: Planned 6 clips in the la...${"x".repeat(50)}", ` +
    `which is not an http or https address: give a kit made from the site, or the page's words with --words\nlaunch-film: ${dir} is as it was.\n`);
  assert.deepEqual(snap(dir), before);
});

// Where launch-film runs for others, LAUNCH_FILM_CONFINE keeps a film.json
// and a brand.json to the files in their own folders. A name made to slip
// past a check of its length drew a file of the machine's into the film.
test("with LAUNCH_FILM_CONFINE set, a render, stills and a plan refuse a file named outside its folder before anything renders", { skip: noChromeHere }, () => {
  const dir = filmFolder();
  const elsewhere = path.join(tmp(), "private.png");
  fs.copyFileSync(path.join(fixture, "screenshot-1.png"), elsewhere);
  const name = `/${"./".repeat(2100)}${elsewhere.slice(1)}`;
  const said = `${name.slice(0, 50)}...${name.slice(-40)}`;
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ brand: "brand/brand.json", look: "launch", clips: [
    { kind: "screen", seconds: 2.5, image: name }, { kind: "logo", seconds: 2.5, logo: "brand/logo-header.png" }] }));
  const before = snap(dir);
  const chrome = noteChrome();
  for (const command of ["render", "stills"]) {
    const r = cliWith({ LAUNCH_FILM_CONFINE: "1", LAUNCH_FILM_CHROME: chrome.chrome }, command, path.join(dir, "film.json"));
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, new RegExp(`^launch-film: film\\.json has problems:\\n  - clips\\[0\\]\\.image "${escape(said)}" is outside film\\.json's folder, and LAUNCH_FILM_CONFINE allows only files in it\\n`), command);
    assert.deepEqual(snap(dir), before, command);
  }
  assert.ok(!chrome.started(), "a Chrome was started");
  // A plan given a kit that names one.
  const raw = JSON.parse(fs.readFileSync(path.join(fixture, "brand.json"), "utf8"));
  raw.logos[0].file = name;
  const kit = otherKit(JSON.stringify(raw));
  const r = cliWith({ LAUNCH_FILM_CONFINE: "1" }, "plan", "https://acme-notes.example", "--out", dir, "--brand", kit, "--words", path.join(fixture, "words.json"));
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, `launch-film: brand.json names files outside its folder, which LAUNCH_FILM_CONFINE does not allow: logos[0].file "${said}" is outside brand.json's folder\nlaunch-film: ${dir} is as it was.\n`);
  assert.deepEqual(snap(dir), before);
  // Run by its user, the same plan ends well.
  assert.equal(cli("plan", "https://acme-notes.example", "--out", dir, "--brand", kit, "--words", path.join(fixture, "words.json")).status, 0);
});

// A plan copies the kit as plain files, every link followed: a link in the
// kit to a file outside it made that file the kit's own in brand/, a folder
// of a project people pass on, and the film's logo where brand.json named
// it. Only LAUNCH_FILM_CONFINE had a plan refuse such a kit.
test("a plan refuses a kit with a link that leads out of it, given with --brand or the folder's own brand/, before anything is copied, whoever runs it", { skip: (process.platform === "win32" && "links need rights on Windows") || noChromeHere }, () => {
  const outside = tmp();
  fs.copyFileSync(path.join(fixture, "logo-header.png"), path.join(outside, "secret.png"));
  fs.mkdirSync(path.join(outside, "pages"));
  fs.writeFileSync(path.join(outside, "pages", "home.md"), "a page of the machine's");
  const words = ["--words", path.join(fixture, "words.json")];
  const confined = (...args) => cliWith({ LAUNCH_FILM_CONFINE: "1" }, "plan", "https://acme-notes.example", ...args);
  const plain = (...args) => cliWith({ LAUNCH_FILM_CONFINE: "" }, "plan", "https://acme-notes.example", ...args);
  const rule = (what, whose = "the kit's folder") => `leads out of ${whose} through a link: put the ${what} itself there`;
  // A kit whose logo is a link to a file outside, and one with a link to a
  // folder outside that nothing names.
  const logo = otherKit();
  fs.rmSync(path.join(logo, "logo-header.png"));
  fs.symlinkSync(path.join(outside, "secret.png"), path.join(logo, "logo-header.png"));
  const folder = otherKit();
  fs.symlinkSync(path.join(outside, "pages"), path.join(folder, "pages"));
  for (const plan of [plain, confined]) {
    for (const [kit, name, what] of [[logo, "logo-header.png", "file"], [folder, "pages", "folder"]]) {
      const dir = filmFolder();
      const before = snap(dir);
      const r = plan("--out", dir, "--brand", kit, ...words);
      assert.equal(r.status, 1, r.stderr);
      assert.equal(r.stderr, `launch-film: ${path.join(kit, name)} ${rule(what)}\nlaunch-film: ${dir} is as it was.\n`);
      assert.deepEqual(snap(dir), before);
      // Into a new folder, none is made.
      const fresh = path.join(tmp(), "film");
      assert.equal(plan("--out", fresh, "--brand", kit, ...words).status, 1);
      assert.ok(!fs.existsSync(fresh));
    }
    // A link that stays in the kit is followed, and so is a kit's folder
    // that is itself a link.
    const inner = otherKit();
    fs.symlinkSync("logo-header.png", path.join(inner, "logo-link.png"));
    const dir = filmFolder();
    const link = path.join(tmp(), "kit");
    fs.symlinkSync(inner, link);
    assert.equal(plan("--out", dir, "--brand", link, ...words).status, 0);
    assert.equal(fs.readFileSync(path.join(dir, "brand", "logo-link.png")).length, fs.statSync(path.join(fixture, "logo-header.png")).size);
    assert.ok(!fs.lstatSync(path.join(dir, "brand", "logo-link.png")).isSymbolicLink());
  }
  // The folder's own brand/, which a plan without --brand copies for
  // easybrandkit: a link in it, and brand/ itself a link out of the folder,
  // to a kit, to a folder that is none and by a second link, which had the
  // whole folder it leads to copied. The stand-in easybrandkit says so if it
  // is ever run.
  const kit = path.join(tmp(), "easybrandkit.js");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}process.stderr.write("easybrandkit ran\\n"); process.exit(1);`);
  const own = filmFolder();
  fs.rmSync(path.join(own, "brand", "logo-header.png"));
  fs.symlinkSync(path.join(outside, "secret.png"), path.join(own, "brand", "logo-header.png"));
  const linked = filmFolder();
  fs.renameSync(path.join(linked, "brand"), path.join(outside, "kit"));
  fs.symlinkSync(path.join(outside, "kit"), path.join(linked, "brand"));
  const other = path.join(tmp(), "film");
  fs.mkdirSync(other);
  fs.symlinkSync(path.join(outside, "pages"), path.join(other, "brand"));
  const twice = path.join(tmp(), "film");
  fs.mkdirSync(twice);
  fs.symlinkSync("kit", path.join(twice, "brand"));
  fs.symlinkSync(path.join(outside, "kit"), path.join(twice, "kit"));
  const theirs = snap(outside);
  const ours = `${path.join(own, "brand", "logo-header.png")} ${rule("file", "the folder's own brand/")}`;
  const whole = (film) => `${path.join(film, "brand")} leads out of the film's folder through a link: put the kit's folder itself there, or give the kit with --brand`;
  for (const plan of [plain, confined]) {
    // That brand/ is a link out of the folder is said before any work, for
    // the page of an app too, as easybrandkit reads that one first.
    for (const [film, said] of [[own, `${ours}\nlaunch-film: ${own} is as it was.`], [linked, whole(linked)], [other, whole(other)], [twice, whole(twice)]]) {
      const before = snap(film, { links: true });
      const r = plan("--out", film, "--easybrandkit", kit, ...words);
      assert.equal(r.status, 1, r.stderr);
      assert.equal(r.stderr, `launch-film: ${said}\n`);
      assert.deepEqual(snap(film, { links: true }), before);
    }
    const app = cliWith({ LAUNCH_FILM_CONFINE: plan === confined ? "1" : "" }, "plan", "https://apps.apple.com/us/app/acme/id1234567890", "--out", other, "--easybrandkit", kit, ...words);
    assert.deepEqual([app.status, app.stderr], [1, `launch-film: ${whole(other)}\n`]);
    // One that stays in the film's folder is followed, also where the way to
    // that folder goes over a link.
    const film = filmFolder();
    fs.renameSync(path.join(film, "brand"), path.join(film, "acme"));
    fs.symlinkSync("acme", path.join(film, "brand"));
    const link = path.join(tmp(), "films");
    fs.symlinkSync(path.dirname(film), link);
    for (const dir of [film, path.join(link, path.basename(film))]) {
      assert.match(plan("--out", dir, "--easybrandkit", kit, ...words).stderr, /easybrandkit failed \(exit 1\): easybrandkit ran\n/);
    }
  }
  assert.deepEqual(snap(outside), theirs);
});

// The system follows a link name by name, and a .. after a link in it climbs
// from where that one leads. Node's own realpathSync takes the .. out of the
// link's text instead: a link through another one and up again was judged by
// what has its name in the kit or in the film's folder, while what it leads
// to, outside, was copied and drawn. One whose text so read names itself had
// it look for good.
test("a link that goes through another link and up again is judged by where the system follows it, in a kit, as the folder's own brand/ and in a film.json", { skip: (process.platform === "win32" && "links need rights on Windows") || noChromeHere }, () => {
  const home = tmp();
  // A folder and a file of each name, the user's own in `home`, and in a kit
  // or a film's folder what the links' text alone names there.
  const put = (dir, text) => ["private", "real"].forEach((name) => {
    fs.mkdirSync(path.join(dir, name), { recursive: true });
    fs.writeFileSync(path.join(dir, name, "plan.md"), text);
  });
  put(home, "the user's own");
  fs.mkdirSync(path.join(home, "Documents"));
  for (const name of ["shot.png", "loop.png"]) fs.copyFileSync(path.join(fixture, "screenshot-1.png"), path.join(home, name));
  // The links of a kit, each through a link out of it with a name a copy
  // passes over, or through one to the kit itself, which stays in it.
  const kits = [["notes.md", ".launch-film-x", "private/plan.md", "file"], ["pages", ".launch-film-x", "real", "folder"], ["more", "self", "real", "folder"], ["loop.png", ".launch-film-x", "loop.png", "file"]].map(([name, by, to, what], i) => {
    const kit = path.join(home, `kit-${i}`);
    fs.cpSync(fixture, kit, { recursive: true });
    put(kit, "the kit's own");
    fs.symlinkSync(by === "self" ? "." : path.join(home, "Documents"), path.join(kit, by));
    fs.symlinkSync(`${by}/../${to}`, path.join(kit, name));
    return [kit, name, what];
  });
  const theirs = snap(home, { links: true });
  const words = ["--words", path.join(fixture, "words.json")];
  for (const confine of ["", "1"]) {
    const plan = (...args) => cliWith({ LAUNCH_FILM_CONFINE: confine }, "plan", "https://acme-notes.example", ...args, ...words);
    for (const [kit, name, what] of kits) {
      const film = filmFolder();
      const before = snap(film);
      const r = plan("--out", film, "--brand", kit);
      assert.deepEqual([r.status, r.stderr], [1, `launch-film: ${path.join(kit, name)} leads out of the kit's folder through a link: put the ${what} itself there\nlaunch-film: ${film} is as it was.\n`]);
      assert.deepEqual(snap(film), before);
    }
    // The folder's own brand/ is such a link, and one the system follows and
    // cannot say the end of, which a tar archive can bring (farLink).
    for (const far of process.platform === "linux" ? [false, true] : [false]) {
      const base = tmp();
      const film = path.join(base, "film");
      put(film, "the film's own");
      fs.symlinkSync(path.join(home, "Documents"), path.join(film, "L"));
      const apart = far ? farLink(base, "way", path.join(home, "real")) : () => {};
      try {
        fs.symlinkSync(far ? path.join(base, "way") : "L/../real", path.join(film, "brand"));
        const before = snap(film, { links: true });
        const r = plan("--out", film, "--easybrandkit", failingEasybrandkit(tmp()));
        assert.deepEqual([r.status, r.stderr], [1, `launch-film: ${path.join(film, "brand")} leads out of the film's folder through a link: put the kit's folder itself there, or give the kit with --brand\n`]);
        assert.deepEqual(snap(film, { links: true }), before);
      } finally {
        apart();
      }
    }
  }
  // The pictures a film.json names, where it may name only files in its
  // folder.
  const film = filmFolder();
  fs.symlinkSync(path.join(home, "Documents"), path.join(film, "L"));
  fs.copyFileSync(path.join(fixture, "screenshot-1.png"), path.join(film, "shot.png"));
  fs.symlinkSync("L/../shot.png", path.join(film, "drawn.png"));
  fs.symlinkSync("L/../loop.png", path.join(film, "loop.png"));
  const chrome = noteChrome();
  for (const image of ["drawn.png", "loop.png"]) {
    fs.writeFileSync(path.join(film, "film.json"), JSON.stringify({ brand: "brand/brand.json", look: "launch", clips: [{ kind: "screen", seconds: 2.5, image }] }));
    for (const command of ["render", "stills"]) {
      const r = cliWith({ LAUNCH_FILM_CONFINE: "1", LAUNCH_FILM_CHROME: chrome.chrome }, command, path.join(film, "film.json"));
      assert.deepEqual([r.status, r.stderr], [1, `launch-film: film.json has problems:\n  - clips[0].image "${image}" is not a file in film.json's folder, or leads out of it through a link, and LAUNCH_FILM_CONFINE allows only files in it\n`], command);
    }
  }
  assert.ok(!chrome.started(), "a Chrome was started");
  assert.deepEqual(snap(home, { links: true }), theirs);
});

// brand/ is looked at as the plan begins and again right before it is copied,
// and the copy is held to the place it was found at, as another program can
// put a link in its place meanwhile: this easybrandkit does as it is asked its
// version, between the two looks, and the file Node loads first right after
// the second.
test("a brand/ that becomes a link out of the folder once a plan has begun is refused before anything is copied", { skip: (process.platform === "win32" && "links need rights on Windows") || noChromeHere }, () => {
  for (const [when, said] of [["between the looks", (own) => `${own} leads out of the film's folder through a link: put the kit's folder itself there, or give the kit with --brand`],
    ["after them", (own) => `${path.join(own, "notes.txt")} leads out of the folder's own brand/ through a link: put the file itself there`]]) {
    const film = filmFolder();
    const own = path.join(film, "brand");
    const outside = tmp();
    fs.writeFileSync(path.join(outside, "notes.txt"), "the user's own");
    const swap = `fs.renameSync(${JSON.stringify(own)}, ${JSON.stringify(`${own}.was`)}); fs.symlinkSync(${JSON.stringify(outside)}, ${JSON.stringify(own)});`;
    const kit = path.join(tmp(), "easybrandkit.js");
    fs.writeFileSync(kit, `${when === "between the looks" ? `if (process.argv.includes("--version")) { const fs = require("fs"); ${swap} }\n` : ""}${EASYBRANDKIT_START}process.stderr.write("easybrandkit ran\\n"); process.exit(1);`);
    const first = path.join(tmp(), "first.js");
    fs.writeFileSync(first, `const fs = require("fs"); const real = fs.realpathSync.native; let looks = 0;
fs.realpathSync.native = (file, ...rest) => {
  const at = real(file, ...rest);
  if (String(file) === ${JSON.stringify(own)} && ++looks === 2) { ${swap} }
  return at;
};`);
    const before = snap(film);
    const r = cliWith(when === "after them" ? { NODE_OPTIONS: preload(first) } : {}, "plan", "https://acme-notes.example", "--out", film, "--easybrandkit", kit, "--words", path.join(fixture, "words.json"));
    assert.deepEqual([r.status, r.stderr], [1, `launch-film: ${said(own)}\nlaunch-film: ${film} is as it was.\n`], when);
    // What the other program did is all that changed.
    fs.unlinkSync(own);
    fs.renameSync(`${own}.was`, own);
    assert.deepEqual(snap(film), before, when);
    assert.deepEqual(fs.readdirSync(outside), ["notes.txt"], when);
  }
});

// Where no --out names a folder, a plan, the film in one go and the stills of
// a site write to launch-film-<site> in the folder they are started in. One
// there that was a link took the new files in the folder it led to, in place
// of the film.json there, though nobody had named that folder, and so did one
// given with --out up to 0.4.1.
test("the folder a plan, a film in one go or the stills of a site make by default is refused before any work where it is a link, and so is one given with --out", { skip: (process.platform === "win32" && "links need rights on Windows") || noChromeHere }, () => {
  const url = "https://acme-notes.example";
  const kit = otherKit();
  const given = ["--brand", kit, "--words", path.join(kit, "words.json")];
  for (const leads of [filmFolder(), path.join(tmp(), "none")]) {
    const start = fs.realpathSync(tmp());
    const run = (...args) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args, ...given], { cwd: start, encoding: "utf8", timeout: 60_000 });
    const link = path.join(start, "launch-film-acme-notes.example");
    fs.symlinkSync(leads, link);
    const there = fs.existsSync(leads);
    const before = there && snap(leads);
    const name = path.basename(link);
    const said = (at) => (there ? `Cannot write to ${at}: it is a link, and launch-film writes to no folder that is one: give the folder it leads to as --out` : `${link} is a link to ${leads}, a folder that is not there`);
    for (const args of [["plan", url], [url], ["stills", url, "--for", "og"]]) {
      for (const [out, at] of [[[], link], [["--out", name], name], [["--out", link], link]]) {
        const r = run(...args, ...out);
        assert.deepEqual([r.status, r.stderr], [1, `launch-film: ${said(at)}\n`], [...args, ...out].join(" "));
      }
    }
    assert.deepEqual(there && snap(leads), before);
    assert.equal(fs.existsSync(leads), there);
    if (!there) continue;
    // The folder it leads to, given by its own name, takes the plan.
    const r = run("plan", url, "--out", leads);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(fs.lstatSync(link).isSymbolicLink());
    assert.equal(JSON.parse(fs.readFileSync(path.join(leads, "brand", "brand.json"), "utf8")).name, "Other Notes");
    assert.notDeepEqual(snap(leads), before);
  }
});

// A film in one go puts its frames in frames/ of its folder, and the stills
// of a site go in stills/ of theirs. One of them that was a link took them in
// the folder it led to, over the pictures and the STILLS.md there, though the
// film's folder can come from someone else.
test("frames/ in the folder of a film in one go and stills/ in that of a site's stills are refused before any work where they are links, whoever named the folder", { skip: process.platform === "win32" && "links need rights on Windows" }, () => {
  const url = "https://acme-notes.example";
  const kit = otherKit();
  const given = ["--brand", kit, "--words", path.join(kit, "words.json")];
  const elsewhere = tmp();
  for (const name of ["clip-1-a.jpg", "sheet.jpg", "og.png", "STILLS.md"]) fs.writeFileSync(path.join(elsewhere, name), "the user's own");
  const theirs = snap(elsewhere);
  for (const [name, command] of [["frames", [url]], ["stills", ["stills", url, "--for", "og"]]]) {
    for (const leads of [elsewhere, path.join(elsewhere, "none")]) {
      for (const [folder, out] of [["launch-film-acme-notes.example", []], ["film", ["--out", "film"]]]) {
        const start = fs.realpathSync(tmp());
        const run = (args) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args, ...out, ...given], { cwd: start, encoding: "utf8", timeout: 60_000 });
        const link = path.join(start, folder, name);
        fs.mkdirSync(path.join(start, folder));
        fs.symlinkSync(leads, link);
        const before = snap(start, { links: true });
        const r = run(command);
        const why = leads === elsewhere ? `Cannot write to ${out.length ? path.join(folder, name) : link}: it is a link, and launch-film writes to no folder that is one` : `${link} is a link to ${leads}, a folder that is not there`;
        assert.deepEqual([r.status, r.stderr], [1, `launch-film: ${why}: take it away, and the ${name} go in a new folder there\n`], `${command.join(" ")} ${out.join(" ")}`);
        assert.deepEqual(snap(start, { links: true }), before);
        // A plan writes to neither, so it goes on beside one.
        const plan = run(["plan", url]);
        assert.equal(plan.status, 0, plan.stderr);
        assert.ok(fs.lstatSync(link).isSymbolicLink());
      }
    }
  }
  assert.deepEqual(snap(elsewhere), theirs);
});

test("a plan that fails makes no folder", { skip: noChromeHere }, () => {
  const base = tmp();
  const r = cli("plan", "https://acme-notes.example", "--out", path.join(base, "films", "acme"), "--easybrandkit", failingEasybrandkit(base));
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, new RegExp(`\\nlaunch-film: ${escape(path.join(base, "films", "acme"))} was not made\\.\\n$`));
  assert.deepEqual(fs.readdirSync(base), ["easybrandkit.js"]);
});

test("a Ctrl-C that ends ffprobe as launch-film waits on it is told of as a stop", { skip: process.platform === "win32" && "POSIX signals" }, async () => {
  // frames reads the film with ffprobe first, once its first bytes say that
  // it is a film. Ctrl-C reaches every process of the group at once, so it
  // ends ffprobe while launch-film waits on it.
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "film.mp4"), Buffer.from("\0\0\0\x10ftypisom\0\0\0\0\0\0\0\x08moov", "latin1"));
  const ffprobe = path.join(dir, "ffprobe");
  fs.writeFileSync(ffprobe, `#!/bin/sh\ncase "$*" in *-version*) exec ffprobe "$@";; esac\n: > ${sh(path.join(dir, "started"))}\nsleep 20\nexec ffprobe "$@"\n`, { mode: 0o755 });
  const child = spawn(process.execPath, [path.join(root, "bin", "launch-film.js"), "frames", path.join(dir, "film.mp4")], {
    detached: true, stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, LAUNCH_FILM_FFPROBE: ffprobe } });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
  for (let i = 0; i < 1000 && !fs.existsSync(path.join(dir, "started")); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  process.kill(-pidOf(child.pid), "SIGINT");
  const { code, signal } = await ended;
  assert.deepEqual({ code, signal, stderr }, { code: null, signal: "SIGINT", stderr: "launch-film: stopped\n" });
});

// A stand-in easybrandkit that starts a stand-in Chrome and waits, with no
// handler for a signal, as easybrandkit 0.4.0, which an easybrandkit on PATH
// can still be. Its Chrome makes its profile
// and its socket folder in the temp folder, as Chrome does, saves its pid
// in STAND_IN_PID, lets SIGTERM go, and on Ctrl-C removes its socket folder
// and ends a moment later.
function easybrandkitWithChrome(dir) {
  const chrome = path.join(dir, "chrome.js");
  fs.writeFileSync(chrome, `
const fs = require("fs");
const path = require("path");
const profile = process.argv.find((a) => a.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);
const sock = fs.mkdtempSync(path.join(process.env.TMPDIR, "com.google.Chrome."));
fs.writeFileSync(path.join(sock, "SingletonSocket"), "");
fs.symlinkSync(path.join(sock, "SingletonSocket"), path.join(profile, "SingletonSocket"));
process.on("SIGTERM", () => {});
process.on("SIGINT", () => {
  if (process.env.STAND_IN_STUBBORN) return;
  fs.rmSync(path.join(profile, "SingletonSocket"));
  fs.rmSync(sock, { recursive: true });
  setTimeout(() => process.exit(0), 200);
});
${SAVES_PID}
savePid(process.env.STAND_IN_PID, process.pid);
${WAITS}
`);
  const kit = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}
const fs = require("fs");
const os = require("os");
const path = require("path");
const profile = process.env.STAND_IN_PROFILE || fs.mkdtempSync(path.join(os.tmpdir(), "easybrandkit-chrome-"));
require("child_process").spawn(process.execPath, [${JSON.stringify(chrome)}, "--headless=new", "--user-data-dir=" + profile], { stdio: "ignore" });
${WAITS}
`);
  return kit;
}

test("a plan stopped while easybrandkit reads the brand ends the Chrome easybrandkit started and removes its profile", { skip: (process.platform !== "linux" && "/proc tells what easybrandkit started") || noChromeHere }, async () => {
  // With a temp folder long enough that easybrandkit keeps to it, and one
  // short enough for easybrandkit to get a temp folder of the run's own.
  for (const [how, temp] of [["SIGTERM", tmp()], ["SIGINT", tmp()], ["SIGTERM", shortTmp()], ["SIGINT", shortTmp()]]) {
    const dir = filmFolder();
    const before = snap(dir);
    const pidFile = path.join(tmp(), "chrome.pid");
    const child = spawn(process.execPath, [path.join(root, "bin", "launch-film.js"), "plan", "https://acme-notes.example", "--out", dir, "--easybrandkit", easybrandkitWithChrome(tmp())],
      { detached: true, stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, TMPDIR: temp, STAND_IN_PID: pidFile } });
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
    const chrome = await pidIn(pidFile);
    try {
      if (how === "SIGTERM") {
        // To launch-film alone: easybrandkit ends, its Chrome would not.
        child.kill("SIGTERM");
      } else {
        // Ctrl-C reaches every process of the group: easybrandkit ends at
        // once and its Chrome is moved out of its tree before launch-film
        // looks, so this comes a moment into the brand, as a Ctrl-C does.
        await new Promise((resolve) => setTimeout(resolve, 1000));
        process.kill(-pidOf(child.pid), "SIGINT");
      }
      const { signal } = await ended;
      assert.equal(signal, how, stderr);
      assert.ok(stderr.endsWith(`launch-film: stopped, so ${dir} is as it was\n`), stderr);
      for (let i = 0; i < 50 && alive(chrome); i++) await new Promise((resolve) => setTimeout(resolve, 20));
      assert.ok(!alive(chrome), `${how}: easybrandkit's Chrome is gone`);
      assert.deepEqual(fs.readdirSync(temp), [], `${how}: neither its profile nor its socket folder is left`);
      assert.deepEqual(snap(dir), before);
    } finally {
      end(chrome);
    }
  }
});

test("a Chrome that outlives easybrandkit at a Ctrl-C is ended by the profile it uses in the run's own temp folder", { skip: process.platform !== "linux" && "/proc tells what easybrandkit started" }, async () => {
  const dir = filmFolder();
  const temp = shortTmp();
  const pidFile = path.join(tmp(), "chrome.pid");
  const child = spawn(process.execPath, [path.join(root, "bin", "launch-film.js"), "plan", "https://acme-notes.example", "--out", dir, "--easybrandkit", easybrandkitWithChrome(tmp())],
    { detached: true, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, TMPDIR: temp, STAND_IN_PID: pidFile, STAND_IN_STUBBORN: "1" } });
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve(signal)));
  const chrome = await pidIn(pidFile);
  try {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    process.kill(-pidOf(child.pid), "SIGINT");
    assert.equal(await ended, "SIGINT");
    for (let i = 0; i < 50 && alive(chrome); i++) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(!alive(chrome), "its Chrome is gone");
    assert.deepEqual(fs.readdirSync(temp), []);
  } finally {
    end(chrome);
  }
});

// A plan into the test's film folder whose easybrandkit starts its Chrome,
// stopped with SIGTERM to launch-film alone once that Chrome is up: the
// Chrome's pid, what the plan said, and a way to end that Chrome. `stub` is
// loaded into the CLI first.
async function planStoppedAtChrome({ temp, env = {}, stub = "" }) {
  const dir = filmFolder();
  const before = snap(dir);
  const work = tmp();
  const pidFile = path.join(work, "chrome.pid");
  const stubFile = path.join(work, "stub.js");
  fs.writeFileSync(stubFile, stub);
  const child = spawn(process.execPath, [path.join(root, "bin", "launch-film.js"), "plan", "https://acme-notes.example", "--out", dir, "--easybrandkit", easybrandkitWithChrome(tmp())],
    { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, TMPDIR: temp, STAND_IN_PID: pidFile, NODE_OPTIONS: preload(stubFile), ...env } });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
  const chrome = await pidIn(pidFile);
  child.kill("SIGTERM");
  const { signal } = await ended;
  assert.equal(signal, "SIGTERM", stderr);
  assert.deepEqual(snap(dir), before);
  for (let i = 0; i < 50 && alive(chrome); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  return { chrome, stillRuns: alive(chrome), end: () => end(chrome) };
}

test("a stop that comes before the first look at what easybrandkit started still ends its Chrome", { skip: (process.platform !== "linux" && "/proc tells what easybrandkit started") || noChromeHere }, async () => {
  // The looks four times a second never happen here, so the stop has to
  // look for itself as it begins, while easybrandkit's tree is whole.
  const temp = tmp();
  const plan = await planStoppedAtChrome({ temp, stub: "const real = global.setInterval; global.setInterval = (fn, ms, ...rest) => (ms === 250 ? { unref() {} } : real(fn, ms, ...rest));" });
  try {
    assert.ok(!plan.stillRuns, "easybrandkit's Chrome is gone");
    assert.deepEqual(fs.readdirSync(temp), [], "neither its profile nor its socket folder is left");
  } finally {
    plan.end();
  }
});

test("a Chrome of easybrandkit's that uses a profile outside the temp folder is ended and its profile left", { skip: (process.platform !== "linux" && "/proc tells what easybrandkit started") || noChromeHere }, async () => {
  const profile = path.join(tmp(), "a-chrome-profile-of-the-user's");
  fs.mkdirSync(profile);
  fs.writeFileSync(path.join(profile, "Preferences"), "{}");
  const plan = await planStoppedAtChrome({ temp: tmp(), env: { STAND_IN_PROFILE: profile } });
  try {
    assert.ok(!plan.stillRuns, "easybrandkit's Chrome is gone");
    assert.equal(fs.readFileSync(path.join(profile, "Preferences"), "utf8"), "{}");
  } finally {
    plan.end();
  }
});

test("a profile in the temp folder that is not this user's is left, whatever a process below easybrandkit names", { skip: (process.platform !== "linux" && "/proc tells what easybrandkit started") || noChromeHere }, async () => {
  const temp = tmp();
  const plan = await planStoppedAtChrome({ temp, stub: `const fs = require("fs"); const path = require("path"); const real = fs.lstatSync; fs.lstatSync = (at, ...rest) => { const s = real(at, ...rest); if (s && path.basename(String(at)).startsWith("easybrandkit-chrome-")) s.uid += 1; return s; };` });
  try {
    assert.ok(!plan.stillRuns, "easybrandkit's Chrome is gone");
    assert.equal(fs.readdirSync(temp).filter((n) => n.startsWith("easybrandkit-chrome-")).length, 1, fs.readdirSync(temp).join(", "));
  } finally {
    plan.end();
    for (const name of fs.readdirSync(temp)) fs.rmSync(path.join(temp, name), { recursive: true, force: true });
  }
});

test("a stop while a process still writes in easybrandkit's temp folder ends within a second", { skip: process.platform !== "linux" && "easybrandkit gets a temp folder of the run's own on Linux" }, async () => {
  // easybrandkit, with no handler for a signal, ends at the stop, while the
  // process it started writes on in its temp folder, as its Chrome does: a
  // removal then waits through all its retries. makersmcp kills a canceled
  // kit a second after the stop. Three tries, as a loaded machine can take
  // that long by itself; a removal that waits takes 1.5 s every time.
  const writer = `const fs = require("fs"); const path = require("path");
const at = (i) => path.join(process.env.TMPDIR, "f" + (i % 2000));
for (let i = 0; i < 2000; i++) fs.writeFileSync(at(i), "x");
${SAVES_PID}
savePid(process.env.STAND_IN_PID, process.pid);
for (let i = 0, t = Date.now(); Date.now() - t < 20000; i++) { try { fs.writeFileSync(at(i), "x"); } catch {} }`;
  let took = Infinity;
  for (let t = 0; t < 3 && took >= 1000; t++) {
    const work = tmp();
    const kit = path.join(work, "easybrandkit.js");
    fs.writeFileSync(kit, `${EASYBRANDKIT_START}require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(writer)}], { stdio: "ignore" });\n${WAITS}`);
    const dir = filmFolder();
    const before = snap(dir);
    const temp = shortTmp();
    const pidFile = path.join(work, "writer.pid");
    const child = spawn(process.execPath, [path.join(root, "bin", "launch-film.js"), "plan", "https://acme-notes.example", "--out", dir, "--easybrandkit", kit],
      { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, TMPDIR: temp, STAND_IN_PID: pidFile } });
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
    const writing = await pidIn(pidFile);
    try {
      assert.match(fs.readdirSync(temp).join(" "), /launch-film-brand-\d+-/, "it writes in the run's own temp folder");
      const sent = Date.now();
      child.kill("SIGTERM");
      const { signal } = await ended;
      took = Date.now() - sent;
      assert.equal(signal, "SIGTERM", stderr);
      assert.ok(stderr.endsWith(`launch-film: stopped, so ${dir} is as it was\n`), stderr);
      for (let i = 0; i < 50 && alive(writing); i++) await new Promise((resolve) => setTimeout(resolve, 20));
      assert.ok(!alive(writing), "what wrote there is gone");
      assert.deepEqual(fs.readdirSync(temp), [], "nothing is left in the temp folder");
      assert.deepEqual(snap(dir), before);
    } finally {
      end(writing);
    }
  }
  assert.ok(took < 1000, `it ended ${took} ms after the stop`);
});

test("--verbose shows easybrandkit's words with the folder as it will be, not the part folder", { skip: noChromeHere }, () => {
  // A site's address, and a store listing, which easybrandkit reads too.
  for (const url of ["https://acme-notes.example", "https://apps.apple.com/us/app/acme-notes/id1234567"]) {
    const dir = filmFolder();
    const kit = path.join(tmp(), "easybrandkit.js");
    fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs");
fs.cpSync(${JSON.stringify(fixture)}, out, { recursive: true, force: true });
const brand = JSON.parse(fs.readFileSync(out + "/brand.json", "utf8"));
brand.stores = [{ type: "appstore", ok: true, name: "Acme Notes" }];
fs.writeFileSync(out + "/brand.json", JSON.stringify(brand));
console.log("Saved the kit to " + out);
console.log("Read " + out + "/BRAND.md for the details.");`);
    const r = cli("plan", url, "--out", dir, "--easybrandkit", kit, "--words", path.join(fixture, "words.json"), "--verbose");
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stderr.includes(`Saved the kit to ${path.join(dir, "brand")}\nRead ${path.join(dir, "brand", "BRAND.md")} for the details.\n`), r.stderr);
    assert.ok(!r.stderr.includes(".launch-film-part-"), r.stderr);
  }
});

// Where easybrandkit cannot read an App Store listing, launch-film makes the
// kit itself in the folder easybrandkit had: what is left of easybrandkit's
// would be part of it. A file loaded first leaves one there at each of the six
// tries a removal gets (out.js remove) and says nothing, as where something
// still writes in that folder, and then lets the run take its own files away.
test("a plan of an App Store listing whose easybrandkit fails, and leaves files that cannot be removed, says so and makes no kit among them", { skip: noChromeHere }, () => {
  const dir = path.join(tmp(), "film");
  const kit = path.join(tmp(), "easybrandkit.js");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(out + "/logo-01.png", "half a logo");
console.error("the listing could not be read");
process.exit(1);`);
  const silent = path.join(tmp(), "silent.js");
  fs.writeFileSync(silent, `const fs = require("fs");
const real = fs.rmSync;
let tries = 0;
fs.rmSync = (at, options) => (require("path").basename(String(at)) === "logo-01.png" && ++tries <= 6 ? undefined : real(at, options));`);
  const r = cliWith({ NODE_OPTIONS: preload(silent) }, "plan", "https://apps.apple.com/us/app/acme-notes/id1234567", "--out", dir, "--easybrandkit", kit);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /reading it from the App Store instead\.\n/);
  assert.ok(r.stderr.endsWith(`launch-film: what easybrandkit left in the new ${path.join(dir, "brand")} could not be removed (directory not empty (ENOTEMPTY)), so no kit is made there from the App Store: run again\nlaunch-film: ${dir} was not made.\n`), r.stderr);
  assert.ok(!fs.existsSync(dir));
});

// A run whose plan is made and whose next step fails: Chrome does not start.
for (const [what, args] of [["the one-go command", []], ["stills of an address", ["stills"]]]) {
  test(`${what} puts the plan in with what it makes, or not at all`, { skip: ((process.platform === "win32" && "the stand-in Chrome is a shell script") || (!available() && "ffmpeg not found")) || noChromeHere }, () => {
    const dir = filmFolder();
    const before = snap(dir);
    const r = cliWith({ LAUNCH_FILM_CHROME: noteChrome().chrome }, ...args, "https://acme-notes.example", "--out", dir, "--brand", otherKit(), "--words", path.join(fixture, "words.json"), "--look", "journal");
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /Planned \d+ clips/);
    assert.match(r.stderr, /Chrome stopped \(exit 1\)/);
    assert.match(r.stderr, new RegExp(`\\nlaunch-film: ${escape(dir)} is as it was\\.\\n$`));
    assert.deepEqual(snap(dir), before);
  });
}

// A film.json is read only as a file of at most 1 MB (src/doc.js). 0.3.4
// read one whole, whatever its size and whatever it was: a pipe with nothing
// writing to it held the run for good, and a device was read on until the
// run was killed. Each refusal comes before any work, in a run that has 20
// s to end and is killed outright then, as a run waiting in a read hears no
// SIGTERM: film.json is set by `make` in a film's folder, and render and
// stills of it are each refused with `said`, before any Chrome starts, the
// folder as it was.
const FILM_TESTS = { skip: ((process.platform === "win32" && "a pipe, and the stand-in Chrome is a shell script") || (!available() && "ffmpeg not found")) || noChromeHere };
function filmRefused(make, said) {
  const dir = filmFolder();
  const file = path.join(dir, "film.json");
  make(file);
  for (const command of ["render", "stills"]) {
    const chrome = noteChrome();
    const before = snap(dir, { links: true });
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), command, file], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL", env: { ...process.env, LAUNCH_FILM_CHROME: chrome.chrome } });
    assert.equal(r.signal, null, `${command} did not end in 20 s`);
    assert.equal(r.status, 1, `${command}: ${r.stderr}`);
    assert.equal(r.stderr, `launch-film: film.json has problems:\n  - ${said(file)}\n`, command);
    assert.ok(!chrome.started(), `${command}: a Chrome was started`);
    assert.deepEqual(snap(dir, { links: true }), before, command);
  }
}

test("render and stills read a film.json of 1 MB, and refuse one a byte larger before any work, by the bound in makersmcp's words for it", FILM_TESTS, () => {
  const dir = filmFolder();
  const file = path.join(dir, "film.json");
  const film = fs.readFileSync(file, "utf8");
  // Of 1 MB, it is read, and the run goes on to start Chrome, which fails.
  fs.writeFileSync(file, film.padEnd(1024 * 1024));
  for (const command of ["render", "stills"]) {
    const chrome = noteChrome();
    const before = snap(dir);
    const r = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, command, file);
    assert.equal(r.status, 1, `${command}: ${r.stderr}`);
    assert.match(r.stderr, /Chrome stopped \(exit 1\)/, command);
    assert.ok(chrome.started(), `${command}: no Chrome was started`);
    assert.deepEqual(snap(dir), before, command);
  }
  filmRefused((at) => fs.writeFileSync(at, film.padEnd(1024 * 1024 + 1)), (at) => `launch-film takes a file here only up to 1 MB, and ${at} is larger`);
});

test("render and stills refuse a film.json that is a pipe at once, before any work", FILM_TESTS, () => {
  filmRefused((at) => {
    fs.rmSync(at);
    assert.equal(spawnSync("mkfifo", [at]).status, 0);
  }, (at) => `${at} is a pipe, not a file`);
});

test("render and stills refuse a film.json that is a link to a device before any work", FILM_TESTS, () => {
  filmRefused((at) => {
    fs.rmSync(at);
    fs.symlinkSync("/dev/null", at);
  }, (at) => `${at} is a device, not a file`);
});

test("a render stops on a track it refuses, before any Chrome is started", { skip: ((process.platform === "win32" && "the stand-in Chrome is a shell script") || (!available() && "ffmpeg not found")) || noChromeHere }, () => {
  const dir = filmFolder();
  fs.rmSync(path.join(dir, "film.mp4"));
  const started = path.join(tmp(), "chrome-started");
  const chrome = path.join(tmp(), "chrome");
  fs.writeFileSync(chrome, `#!/bin/sh\n: > ${sh(started)}\nexit 1\n`, { mode: 0o755 });
  const film = JSON.parse(fs.readFileSync(path.join(dir, "film.json"), "utf8"));
  const render = (music) => {
    fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ ...film, music }));
    return cliWith({ LAUNCH_FILM_CHROME: chrome }, "render", path.join(dir, "film.json"));
  };
  const missing = render("no-such-track.wav");
  assert.equal(missing.status, 1, missing.stderr);
  assert.equal(missing.stderr, `launch-film: film.json has problems:\n  - "music" "no-such-track.wav" is not a file. It was looked for at ${path.join(dir, "no-such-track.wav")}, as a path there is read from film.json's folder: give the track's path from that folder or an absolute one (true plays the look's own music, false none)\n`);
  const made = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", path.join(dir, "short.wav")], { encoding: "utf8", timeout: 30_000 });
  assert.equal(made.status, 0, made.stderr);
  const short = render("short.wav");
  assert.equal(short.status, 1, short.stderr);
  assert.match(short.stderr, /^launch-film: film\.json has problems:\n {2}- "music" "short\.wav" lasts 1\.00 s and the film 2\.50 s: give a track at least as long as the film\./);
  assert.ok(!fs.existsSync(path.join(dir, "film.mp4")), "no film is made");
  assert.ok(!fs.existsSync(started), "no Chrome was started");
});

// A picture's name that is a number ended the render with Node's own
// 'The "paths[1]" argument must be of type string', which names no clip.
test("a render stops on a picture or a brand given as a number, and on an sfx given as text, by their fields, before any Chrome is started", { skip: (process.platform === "win32" && "the stand-in Chrome is a shell script") || noChromeHere }, () => {
  const dir = filmFolder();
  const before = snap(dir);
  const chrome = noteChrome();
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ brand: 5, look: "launch", sfx: "false", clips: [{ kind: "screen", seconds: 2.5, image: 3 }, { kind: "logo", seconds: 2.5, logo: 5 }] }));
  const r = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, "render", path.join(dir, "film.json"));
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, 'launch-film: film.json has problems:\n  - "brand" must be the path of a brand.json (it is 5)\n  - clips[0].image must be the path of a picture (it is 3)\n' +
    '  - clips[1].logo must be the path of a picture (it is 5)\n  - "sfx" must be true or false (it is "false")\n');
  delete before["film.json"];
  const after = snap(dir);
  delete after["film.json"];
  assert.deepEqual(after, before);
  assert.ok(!chrome.started(), "a Chrome was started");
});

// An ffmpeg or ffprobe that will not open a file whose name holds a %, as
// the guards of makersmcp's hosted service do, and runs the real one for
// the rest. A hosted user's good track named so was told to give an audio
// file.
function guarded(name, real) {
  const file = path.join(tmp(), name);
  fs.writeFileSync(file, `#!/bin/sh
for a in "$@"; do case "$a" in *%*) echo "kits ${name}: $a: an input named with % or ending in .y is not opened" >&2; exit 1;; esac; done
exec ${JSON.stringify(real)} "$@"
`, { mode: 0o755 });
  return file;
}

test("a track or a picture that ffmpeg or ffprobe will not open is refused in their own words, and one with no sound or no picture as before", { skip: ((process.platform === "win32" && "the stand-ins are shell scripts") || (!available() && "ffmpeg not found")) || noChromeHere }, () => {
  const { FFPROBE } = require("../src/ffmpeg");
  const env = { LAUNCH_FILM_FFMPEG: guarded("ffmpeg", FFMPEG), LAUNCH_FILM_FFPROBE: guarded("ffprobe", FFPROBE) };
  const dir = filmFolder();
  fs.rmSync(path.join(dir, "film.mp4"));
  const made = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=4", path.join(dir, "100% mix.wav")], { encoding: "utf8", timeout: 30_000 });
  assert.equal(made.status, 0, made.stderr);
  fs.copyFileSync(path.join(fixture, "screenshot-1.png"), path.join(dir, "50% off.png"));
  const film = JSON.parse(fs.readFileSync(path.join(dir, "film.json"), "utf8"));
  const chrome = noteChrome();
  const render = (changes) => {
    fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ ...film, ...changes }));
    return cliWith({ ...env, LAUNCH_FILM_CHROME: chrome.chrome }, "render", path.join(dir, "film.json"));
  };
  const track = render({ music: "100% mix.wav" });
  assert.equal(track.status, 1, track.stderr);
  assert.equal(track.stderr, `launch-film: film.json has problems:\n  - "music" "100% mix.wav" could not be read: ffmpeg failed: kits ffmpeg: ${path.join(dir, "100% mix.wav")}: an input named with % or ending in .y is not opened\n`);
  // A picture where the track goes holds no sound, as ffmpeg itself says.
  const picture = render({ music: "brand/logo-header.png" });
  assert.equal(picture.stderr, 'launch-film: film.json has problems:\n  - "music" "brand/logo-header.png" has no sound ffmpeg can read: give an audio file, such as a WAV, MP3, M4A or FLAC file, or a video with sound\n');
  // A screen clip's picture whose name holds a %.
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ ...film, music: false, clips: [{ kind: "screen", seconds: 2.5, image: "50% off.png" }] }));
  const before = snap(dir);
  const screen = cliWith({ ...env, LAUNCH_FILM_CHROME: chrome.chrome }, "render", path.join(dir, "film.json"));
  assert.equal(screen.status, 1, screen.stderr);
  assert.equal(screen.stderr, `launch-film: ${path.join(dir, "50% off.png")} could not be read as a picture (ffprobe failed: kits ffprobe: ${path.join(dir, "50% off.png")}: an input named with % or ending in .y is not opened)\nlaunch-film: ${dir} is as it was.\n`);
  // With no ffprobe at all, it says so before any work.
  const none = cliWith({ LAUNCH_FILM_FFPROBE: path.join(dir, "no-such-ffprobe"), LAUNCH_FILM_CHROME: chrome.chrome }, "render", path.join(dir, "film.json"));
  assert.equal(none.stderr, `launch-film needs ffprobe, and LAUNCH_FILM_FFPROBE points to ${path.join(dir, "no-such-ffprobe")}, which is not there. ` +
    "Set LAUNCH_FILM_FFPROBE to the ffprobe of an ffmpeg 4.4 or newer, or unset it and install ffmpeg, which comes with one (brew install ffmpeg, sudo apt install ffmpeg or winget install ffmpeg).\n");
  assert.deepEqual(snap(dir), before);
  assert.ok(!chrome.started(), "no Chrome was started");
});

// A film ffprobe would not read for a reason of its own was said to be no
// video, as a picture and a track were: a good film read as a broken one.
test("check and frames say why ffprobe would not read a film, as a guard that opens no name with a % in it, or a film the user may not read", { skip: (process.platform === "win32" && "the stand-ins are shell scripts") || (!available() && "ffmpeg not found") }, () => {
  const { FFPROBE } = require("../src/ffmpeg");
  const dir = tmp();
  const film = path.join(dir, "50% promo.mp4");
  const made = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=25:d=1", "-pix_fmt", "yuv420p", film], { encoding: "utf8", timeout: 30_000 });
  assert.equal(made.status, 0, made.stderr);
  const guard = guarded("ffprobe", FFPROBE);
  for (const command of ["check", "frames"]) {
    const r = cliWith({ LAUNCH_FILM_FFPROBE: guard }, command, film, "--out", path.join(dir, command));
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film: ${film} could not be read as a video (ffprobe failed: kits ffprobe: ${film}: an input named with % or ending in .y is not opened)\n`, command);
    assert.ok(!fs.existsSync(path.join(dir, command)), command);
  }
  if (process.getuid && process.getuid() !== 0) {
    const locked = path.join(dir, "locked.mp4");
    fs.copyFileSync(film, locked);
    fs.chmodSync(locked, 0o000);
    for (const command of ["check", "frames"]) {
      const r = cliWith({}, command, locked, "--out", path.join(dir, command));
      assert.equal(r.stderr, `launch-film: ${locked} could not be read as a video: permission denied (EACCES)\n`, command);
    }
  }
});

// A film given to check or frames is read by ffprobe and ffmpeg as a track
// or a picture is: a DASH manifest behind an ID3v2 tag, named film.mp4, made
// both open a film of another job's, in 0.4.0 still where
// LAUNCH_FILM_CONFINE was not set.
test("check and frames refuse a film that is a list of other files before ffprobe opens it, with LAUNCH_FILM_CONFINE set or not", { skip: (process.platform === "win32" && "the stand-in is a shell script") || (!available() && "ffmpeg not found") }, () => {
  const { FFPROBE } = require("../src/ffmpeg");
  const dir = tmp();
  const outside = path.join(tmp(), "other-job.mp4");
  const made = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=25:d=1", "-pix_fmt", "yuv420p", outside], { encoding: "utf8", timeout: 30_000 });
  assert.equal(made.status, 0, made.stderr);
  const film = path.join(dir, "film.mp4");
  fs.writeFileSync(film, Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]), Buffer.from(`<?xml version="1.0"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" ` +
    `profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" type="static" mediaPresentationDuration="PT1S"><Period><AdaptationSet mimeType="video/mp4"><Representation id="v" bandwidth="1">` +
    `<BaseURL>${outside}</BaseURL></Representation></AdaptationSet></Period></MPD>\n`)]));
  const opened = path.join(dir, "opened");
  const probe = path.join(tmp(), "ffprobe");
  fs.writeFileSync(probe, `#!/bin/sh\ncase " $* " in *" "${sh(film)}" "*) : > ${sh(opened)};; esac\nexec ${JSON.stringify(FFPROBE)} "$@"\n`, { mode: 0o755 });
  for (const command of ["check", "frames"]) {
    for (const [set, rule] of [["1", ", which LAUNCH_FILM_CONFINE does not allow"], ["", ""]]) {
      const r = cliWith({ LAUNCH_FILM_CONFINE: set, LAUNCH_FILM_FFPROBE: probe }, command, film, "--out", path.join(dir, command));
      assert.equal(r.status, 1, r.stderr);
      assert.equal(r.stderr, `launch-film: ${film} is a DASH manifest, whose files ffmpeg would open wherever they are${rule}: give the film itself\n`, command);
      assert.ok(!fs.existsSync(path.join(dir, command)), `${command}: its folder was made`);
      assert.ok(!fs.existsSync(opened), `${command}: ffprobe opened the film`);
    }
  }
});

// A Chrome that notes it was started and fails, in place of the real one.
function noteChrome() {
  const started = path.join(tmp(), "chrome-started");
  const chrome = path.join(tmp(), "chrome");
  fs.writeFileSync(chrome, `#!/bin/sh\n: > ${sh(started)}\nexit 1\n`, { mode: 0o755 });
  return { chrome, started: () => fs.existsSync(started) };
}

// An earlier file the user made read-only is not replaced: the commit
// refused it, after a render's clips or a plan's read of the site.
test("an earlier film or plan the user made read-only refuses a render or a plan before any work", { skip: ((process.platform === "win32" || process.getuid() === 0 || !available()) && "a file its user may not write, and ffmpeg") || noChromeHere }, () => {
  const dir = filmFolder();
  fs.chmodSync(path.join(dir, "film.mp4"), 0o444);
  const before = snap(dir);
  const chrome = noteChrome();
  const render = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, "render", path.join(dir, "film.json"));
  assert.equal(render.status, 1, render.stderr);
  assert.equal(render.stderr, `launch-film: ${path.join(dir, "film.mp4")} may not be written (EACCES), so the run would not replace it: make it writable or remove it, and run again\n`);
  fs.chmodSync(path.join(dir, "words.json"), 0o444);
  const plan = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, "plan", "https://acme-notes.example", "--out", dir, "--brand", fixture, "--words", path.join(fixture, "words.json"));
  assert.equal(plan.status, 1, plan.stderr);
  assert.equal(plan.stderr, `launch-film: ${path.join(dir, "words.json")} may not be written (EACCES), so the run would not replace it: make it writable or remove it, and run again\n`);
  const film = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, "https://acme-notes.example", "--out", dir, "--brand", fixture, "--words", path.join(fixture, "words.json"));
  assert.equal(film.status, 1, film.stderr);
  assert.equal(film.stderr, plan.stderr);
  assert.deepEqual(snap(dir), before);
  assert.ok(!chrome.started(), "a Chrome was started");
});

// The one-go film saves its frames, and stills of an address their pictures,
// in folders of the film's, and an earlier one the user made read-only was
// named only once the plan, the render and the frames were done. One the run
// would not replace is no reason to stop it, as a frame of a clip or a
// gallery picture of an earlier, longer film is not: how many of those a run
// makes is its plan's, so they are looked at once the plan is made, and the
// sheet, STILLS.md and the other pictures before any work.
test("an earlier frame or still the user made read-only refuses the one-go film or stills of an address before the render or the stills, and one they would not replace does not", { skip: ((process.platform === "win32" || process.getuid() === 0 || !available()) && "a file its user may not write, and ffmpeg") || noChromeHere }, () => {
  const given = ["--brand", fixture, "--words", path.join(fixture, "words.json")];
  const film = ["https://acme-notes.example"];
  const stills = ["stills", "https://acme-notes.example", "--for", "og,ph"];
  // Refused before any work, once the plan is made, or not at all. The test
  // brand's plan has 7 clips, and at 20 s 5: Product Hunt's gallery then
  // ends at ph-6.png, and at ph-4.png.
  for (const [args, file, refused] of [[film, "frames/sheet.jpg", "first"], [film, "frames/clip-7-b.jpg", "planned"], [film, "frames/clip-9-a.jpg", false], [film, "frames/notes.txt", false],
    [stills, "stills/og.png", "first"], [stills, "stills/STILLS.md", "first"], [stills, "stills/ph-6.png", "planned"], [[...stills, "--seconds", "20"], "stills/ph-6.png", false],
    [stills, "stills/x.png", false]]) {
    const dir = filmFolder();
    const earlier = path.join(dir, file);
    fs.mkdirSync(path.dirname(earlier), { recursive: true });
    fs.writeFileSync(earlier, "an earlier one");
    fs.chmodSync(earlier, 0o444);
    const before = snap(dir);
    const chrome = noteChrome();
    const r = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, ...args, "--out", dir, ...given);
    const named = `${args.join(" ")}: ${file}`;
    assert.equal(r.status, 1, r.stderr);
    const line = `launch-film: ${earlier} may not be written (EACCES), so the run would not replace it: make it writable or remove it, and run again\n`;
    if (refused === "first") assert.equal(r.stderr, line, named);
    else if (refused) assert.ok(r.stderr.endsWith(`\n${line}launch-film: ${dir} is as it was.\n`), `${named}: ${r.stderr}`);
    else assert.doesNotMatch(r.stderr, /may not be written/, named);
    assert.equal(chrome.started(), !refused, named);
    assert.deepEqual(snap(dir), before, named);
  }
});

// A folder a plan moves aside whole (brand/), or that the one-go film or
// stills of an address put their files in (frames/, stills/), that the user
// may not write in was refused only once all the work was done, as held open
// by another program.
test("a brand, frames or stills folder the user may not write in refuses a plan, the one-go film or stills of an address before any work", { skip: (process.platform === "win32" || process.getuid() === 0) && "a folder its user may not write in" }, () => {
  const chrome = noteChrome();
  const given = ["--brand", fixture, "--words", path.join(fixture, "words.json")];
  for (const [args, name] of [[["plan", "https://acme-notes.example"], "brand"], [["https://acme-notes.example"], "frames"], [["stills", "https://acme-notes.example", "--for", "og"], "stills"]]) {
    const dir = filmFolder();
    const folder = path.join(dir, name);
    fs.mkdirSync(folder, { recursive: true });
    fs.chmodSync(folder, 0o555);
    try {
      const before = snap(dir);
      const r = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, ...args, "--out", dir, ...given);
      assert.equal(r.status, 1, r.stderr);
      assert.equal(r.stderr, `launch-film: ${folder} may not be written in (EACCES), so the run would not change it: make it writable, and run again\n`, name);
      assert.deepEqual(snap(dir), before, name);
    } finally {
      fs.chmodSync(folder, 0o755);
    }
  }
  assert.ok(!chrome.started(), "a Chrome was started");
});

// The look for such a file before any work ended a render or a plan into a
// folder this user may not search in Node's own words ("EACCES: permission
// denied, lstat '<file>'"): what it cannot look at is left to the run, which
// names the folder and the reason as it begins.
test("a render or a plan into a folder this user may not search says so as it begins, in its own words", { skip: ((process.platform === "win32" || process.getuid() === 0 || !available()) && "a folder its user may not search, and ffmpeg") || noChromeHere }, () => {
  const dir = filmFolder();
  const chrome = noteChrome();
  const locked = path.join(tmp(), "locked");
  fs.mkdirSync(locked);
  fs.chmodSync(locked, 0o600);
  try {
    const render = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, "render", path.join(dir, "film.json"), "--output", path.join(locked, "film.mp4"));
    assert.equal(render.status, 1, render.stderr);
    assert.equal(render.stderr, `launch-film: cannot write in ${locked}: permission denied (EACCES)\n`);
    const plan = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, "plan", "https://acme-notes.example", "--out", locked, "--brand", fixture, "--words", path.join(fixture, "words.json"));
    assert.equal(plan.status, 1, plan.stderr);
    assert.equal(plan.stderr, `launch-film: cannot write in ${locked}: permission denied (EACCES)\n`);
  } finally {
    fs.chmodSync(locked, 0o755);
  }
  assert.deepEqual(fs.readdirSync(locked), []);
  assert.ok(!chrome.started(), "a Chrome was started");
});

// /proc is there and takes no folder: the system answers a mkdir in it with
// ENOENT, as if it were not there. Node's recursive mkdir then asked for the
// folder above, was told that it is there, and asked for the same one again,
// for good, with the process held, so that no Ctrl-C ended it. Each run here
// is killed after 20 s.
test("a folder to write to that the system makes nowhere, as one in /proc, is refused at once by each command, before any Chrome is started", { skip: process.platform !== "linux" ? "/proc is Linux's" : (!available() && "ffmpeg not found") || noChromeHere }, () => {
  const dir = filmFolder();
  const film = path.join(dir, "real.mp4");
  assert.equal(spawnSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=10:d=1", "-pix_fmt", "yuv420p", film]).status, 0);
  const chrome = noteChrome();
  const site = ["https://acme-notes.example", "--brand", fixture, "--words", path.join(fixture, "words.json")];
  for (const args of [
    ["plan", ...site, "--out", "/proc/films/acme"], [...site, "--out", "/proc/films/acme"], ["stills", ...site, "--out", "/proc/films/acme"],
    ["render", path.join(dir, "film.json"), "--output", "/proc/films/acme/film.mp4"], ["check", film, "--out", "/proc/films/a/check"], ["frames", film, "--out", "/proc/films/a/frames"],
    ["check", film, "--out", "/proc/check"],
  ]) {
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL", env: { ...process.env, LAUNCH_FILM_CHROME: chrome.chrome } });
    assert.deepEqual([r.status, r.stderr], [1, "launch-film: cannot write in /proc: the system makes no folder there (ENOENT)\n"], args.slice(0, 2).join(" "));
  }
  assert.ok(!chrome.started(), "a Chrome was started");
});

test("a render refuses an --output it could not write the film to before any Chrome is started", { skip: ((process.platform === "win32" && "the stand-in Chrome is a shell script") || (!available() && "ffmpeg not found")) || noChromeHere }, () => {
  const dir = filmFolder();
  fs.rmSync(path.join(dir, "film.mp4"));
  fs.mkdirSync(path.join(dir, "adir"));
  fs.writeFileSync(path.join(dir, "adir", "notes.txt"), "the user's");
  fs.mkdirSync(path.join(dir, "adir.mp4"));
  const chrome = noteChrome();
  const before = snap(dir);
  const render = (...args) => cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, "render", path.join(dir, "film.json"), ...args);
  const out = (name) => path.join(dir, name);
  for (const [name, said] of [
    [".launch-film-x.mp4", `--output ${out(".launch-film-x.mp4")}: a name that starts with .launch-film- is one of launch-film's own: give another`],
    // A folder by its name alone, which has no extension, is refused for
    // that with the other values given, before any work and in words that
    // fit a folder too; one whose name ends as a film's, once launch-film
    // looks at it.
    ["adir", `--output ${out("adir")} has no extension, so ffmpeg cannot tell what kind of file to write: give a name that ends in .mp4, as ${path.join("adir", "film.mp4")} where adir is a folder`],
    ["adir.mp4", `--output ${out("adir.mp4")} is a folder: give the film's file in it, such as ${path.join(out("adir.mp4"), "film.mp4")}`],
    ["noext", `--output ${out("noext")} has no extension, so ffmpeg cannot tell what kind of file to write: give a name that ends in .mp4, as ${path.join("noext", "film.mp4")} where noext is a folder`],
    ["film.webm", `--output ${out("film.webm")}: ffmpeg cannot write the film as a .webm file (H.264 video and AAC sound): give a name that ends in .mp4, .mov or .mkv`],
    // A kind that is no one file of a film, refused by its name: ffmpeg
    // wrote .m3u8 as a playlist and segments beside it, which the run's
    // own files took away, and said "Rendered 6.0 s" (launch-film's
    // verify), .mpd as a manifest and chunks, and a picture's kind as one.
    ...[".m3u8", ".mpd", ".png", ".M3U8"].map((kind) => [`film${kind}`, `--output ${out(`film${kind}`)}: ${kind.toLowerCase()} is no kind of film file launch-film writes as one file, as a playlist with its segments or a picture is not: give a name that ends in .mp4, .mov or .mkv`]),
  ]) {
    const r = render("--output", out(name));
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film: ${said}\n`, name);
  }
  // The film's own place, when a folder holds it.
  fs.mkdirSync(out("film.mp4"));
  const taken = render();
  assert.equal(taken.stderr, `launch-film: ${out("film.mp4")} is a folder, where the film goes: move it, or give --output another file\n`);
  fs.rmdirSync(out("film.mp4"));
  assert.ok(!chrome.started(), "no Chrome was started");
  assert.deepEqual(snap(dir), before);
  // A kind of file ffmpeg writes the film in goes on to the render.
  const avi = render("--output", out("film.avi"));
  assert.match(avi.stderr, /^launch-film: rendering clip 1: Chrome stopped \(exit 1\)/);
  assert.ok(chrome.started());
});

test("an --output of another kind is refused for its kind only when ffmpeg refuses it and writes the same frame as an .mp4", { skip: ((process.platform === "win32" && "the stand-in ffmpeg and Chrome are shell scripts") || (!available() && "ffmpeg not found")) || noChromeHere }, () => {
  const dir = filmFolder();
  fs.rmSync(path.join(dir, "film.mp4"));
  const before = snap(dir);
  // A line of sh that may answer for ffmpeg first, then the real one.
  const ffmpeg = (line) => {
    const file = path.join(tmp(), "ffmpeg");
    fs.writeFileSync(file, `#!/bin/sh\n${line}\nexec '${FFMPEG.replace(/'/g, "'\\''")}' "$@"\n`, { mode: 0o755 });
    return file;
  };
  const render = (stand, name) => {
    const chrome = noteChrome();
    const r = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome, LAUNCH_FILM_FFMPEG: stand }, "render", path.join(dir, "film.json"), "--output", path.join(dir, name));
    return { status: r.status, stderr: r.stderr, started: chrome.started() };
  };
  // An ffmpeg that cannot be started fails the render in the words it has
  // for a film.mp4, where it was refused as one that cannot write a .avi.
  const none = path.join(tmp(), "no-such-ffmpeg");
  const avi = render(none, "film.avi");
  assert.equal(avi.status, 1, avi.stderr);
  assert.ok(!avi.stderr.includes("cannot write the film as"), avi.stderr);
  assert.equal(avi.stderr, render(none, "film.mp4").stderr);
  // One that cannot write H.264 at all, and one a signal ends during the
  // try, say nothing about the kind either: the render goes on to Chrome.
  for (const line of [`case "$*" in *libx264*) echo "Unknown encoder 'libx264'" >&2; exit 1;; esac`, `case "$*" in *film.avi*) kill -KILL $$;; esac`]) {
    const r = render(ffmpeg(line), "film.avi");
    assert.match(r.stderr, /^launch-film: rendering clip 1: Chrome stopped \(exit 1\)/, line);
    assert.ok(r.started, line);
  }
  assert.deepEqual(snap(dir), before);
});

test("a clip's picture that is no picture is refused before the clip renders, and the folder is left as it was", { skip: ((process.platform === "win32" && "the stand-in Chrome is a shell script") || (!available() && "ffmpeg not found")) || noChromeHere }, () => {
  // A screen clip once rendered an empty page here, and the render ended
  // well. The phone clip already refused such a file.
  const dir = filmFolder();
  fs.writeFileSync(path.join(dir, "notes.png"), "not a picture");
  const film = JSON.parse(fs.readFileSync(path.join(dir, "film.json"), "utf8"));
  const chrome = noteChrome();
  for (const clip of [{ kind: "screen", seconds: 2.5, image: "notes.png" }, { kind: "shots", seconds: 2.5, images: ["notes.png"] }, { kind: "phone", seconds: 2.5, image: "notes.png" }]) {
    fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ ...film, clips: [clip] }));
    const before = snap(dir);
    const r = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, "render", path.join(dir, "film.json"));
    assert.equal(r.stderr, `launch-film: ${path.join(dir, "notes.png")} could not be read as a picture\nlaunch-film: ${dir} is as it was.\n`, clip.kind);
    assert.deepEqual(snap(dir), before);
  }
  // The stills draw the film's screen too.
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ ...film, clips: [{ kind: "screen", seconds: 2.5, image: "notes.png" }, ...film.clips] }));
  const stills = cliWith({ LAUNCH_FILM_CHROME: chrome.chrome }, "stills", path.join(dir, "film.json"), "--for", "og");
  assert.equal(stills.stderr, `launch-film: ${path.join(dir, "notes.png")} could not be read as a picture\nlaunch-film: ${path.join(dir, "stills")} was not made.\n`);
  assert.ok(!fs.existsSync(path.join(dir, "stills")));
  assert.ok(!chrome.started(), "no Chrome was started");
});

test("a folder asked for inside a file is refused as the file it is, and nothing is made", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "afile"), "the user's");
  for (const out of [path.join(dir, "afile", "sub"), path.join(dir, "afile", "sub", "deeper")]) {
    const r = cli("plan", "https://acme-notes.example", "--out", out, "--brand", fixture, "--words", path.join(fixture, "words.json"));
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `launch-film: ${path.join(dir, "afile")} is a file, not a folder\n`);
  }
  assert.deepEqual(fs.readdirSync(dir), ["afile"]);
});

test("a plan into a folder already there writes the path of a file outside the kit so the film finds it", () => {
  // A kit whose brand.json names its screen by an absolute path outside it.
  const kit = otherKit();
  const shared = path.join(path.dirname(kit), "shared");
  fs.mkdirSync(shared);
  fs.renameSync(path.join(kit, "screenshot-1.png"), path.join(shared, "screen.png"));
  const brand = JSON.parse(fs.readFileSync(path.join(kit, "brand.json"), "utf8"));
  brand.screenshots[0].file = path.join(shared, "screen.png");
  fs.writeFileSync(path.join(kit, "brand.json"), JSON.stringify(brand));
  const dir = filmFolder();
  const r = cli("plan", "https://acme-notes.example", "--out", dir, "--brand", kit, "--words", path.join(kit, "words.json"));
  assert.equal(r.status, 0, r.stderr);
  const film = JSON.parse(fs.readFileSync(path.join(dir, "film.json"), "utf8"));
  assert.ok(film.clips.some((c) => c.image && path.resolve(dir, c.image) === path.join(shared, "screen.png")), JSON.stringify(film.clips.map((c) => c.image || c.logo || c.icon).filter(Boolean)));
  const { loadFilm } = require("../src/film");
  assert.deepEqual(loadFilm(path.join(dir, "film.json")).problems, []);
});

test("an option's value is all that follows its first =", () => {
  // The folder's name holds an =: cut there, the plan would land on the
  // film in a folder named "my".
  const base = tmp();
  fs.mkdirSync(path.join(base, "my"));
  fs.writeFileSync(path.join(base, "my", "film.json"), "another film's plan");
  const r = cli("plan", "https://acme-notes.example", `--out=${base}/my=film`, `--brand=${fixture}`, "--words", path.join(fixture, "words.json"));
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(base, "my=film", "film.json")));
  assert.equal(fs.readFileSync(path.join(base, "my", "film.json"), "utf8"), "another film's plan");
});

// What each command takes, as its refusal lists it.
const TAKES = {
  check: "--out, --expect, --seconds, --lufs, --cues, --cuts and --allow",
  plan: "--out, --brand, --words, --easybrandkit, --look, --seconds, --aspect, --no-music, --no-sfx and --verbose",
  url: "--out, --brand, --words, --easybrandkit, --look, --seconds, --aspect, --no-music, --no-sfx, --verbose, --jobs and --keep",
};

test("an option a command does not take, or a value it cannot use, is refused by name, and nothing is made", () => {
  const dir = tmp();
  const film = path.join(dir, "film.json");
  const url = "https://acme-notes.example";
  const out = path.join(dir, "out");
  const plan = ["plan", url, "--out", out, "--brand", fixture, "--words", path.join(fixture, "words.json")];
  for (const [args, said] of [
    // Values that were put right or dropped without a word.
    [[...plan, "--aspect", "4:3"], '--aspect "4:3": choose 16:9 or 9:16'],
    [[...plan, "--aspect", "9:16 "], '--aspect "9:16 ": choose 16:9 or 9:16'],
    [[...plan, "--seconds", "abc"], '--seconds "abc": give a length from 15 to 40 seconds, such as 30'],
    [[...plan, "--seconds", "1e9"], '--seconds "1e9": give a length from 15 to 40 seconds, such as 30'],
    [[...plan, "--seconds", "14"], '--seconds "14": give a length from 15 to 40 seconds, such as 30'],
    [[url, "--out", out, "--seconds", "41"], '--seconds "41": give a length from 15 to 40 seconds, such as 30'],
    [["stills", url, "--out", out, "--aspect", "1:1"], '--aspect "1:1": choose 16:9 or 9:16'],
    [["render", film, "--jobs", "0"], '--jobs "0": give a whole number from 1 to 4'],
    [["render", film, "--jobs", "abc"], '--jobs "abc": give a whole number from 1 to 4'],
    [["render", film, "--jobs", "8"], '--jobs "8": give a whole number from 1 to 4'],
    [[url, "--out", out, "--jobs", "1.5"], '--jobs "1.5": give a whole number from 1 to 4'],
    [["render", film, "--keep=false"], "--keep takes no value: give it alone, or leave it out"],
    [[...plan, "--verbose=yes"], "--verbose takes no value: give it alone, or leave it out"],
    [["check", "film.mp4", "--expect", "0x0@0"], '--expect "0x0@0": the size and the frame rate must be above 0, as in 1920x1080@30'],
    [["check", "film.mp4", "--expect", "1920x1080@0"], '--expect "1920x1080@0": the size and the frame rate must be above 0, as in 1920x1080@30'],
    [["check", "film.mp4", "--expect", "0x1080"], '--expect "0x1080": the size and the frame rate must be above 0, as in 1920x1080@30'],
    // An easybrandkit is given by a path alone, whether or not the command
    // comes to run it.
    [[...plan, "--easybrandkit", "node -e process.exit(0)"], `--easybrandkit "node -e process.exit(0)" names no program in your PATH's absolute folders, where a name alone is looked for, and a command with its arguments is not taken: ${EASYBRANDKIT}`],
    [[url, "--out", out, "--easybrandkit", dir], `--easybrandkit "${dir}" is a folder: ${EASYBRANDKIT}`],
    [["stills", film, "--easybrandkit", path.join(dir, "easybrandkit.js")], `--easybrandkit "${path.join(dir, "easybrandkit.js")}" names no file: ${EASYBRANDKIT}`],
    // A program that is not easybrandkit's is not run, as npx would fetch
    // the address it is handed first and run that; nor is a blank value
    // taken for none.
    [[...plan, "--easybrandkit", process.execPath], `--easybrandkit "${process.execPath}" ${leads(process.execPath)}${NOT_EBK}: ${EASYBRANDKIT}`],
    [[url, "--out", out, "--easybrandkit", " "], `--easybrandkit " " names no file: ${EASYBRANDKIT}`],
    // Options a command does not take.
    [["check", "film.mp4", "--outt", out], `--outt is not an option of launch-film check, which takes ${TAKES.check}.`],
    [["render", film, "--music", "track.wav"], '--music is not an option: a film plays what "music" in film.json says. Give the path of the track there, from film.json\'s folder or absolute'],
    [["plan", url, "--out", out, "--music=track.wav"], '--music is not an option: a film plays what "music" in film.json says. Give the path of the track there, from film.json\'s folder or absolute'],
    [["render", film, "--no-music"], '--no-music is for a plan: a render plays what "music" in film.json says. Set it to false there and render again'],
    [["render", film, "--no-sfx"], '--no-sfx is for a plan: a render plays what "sfx" in film.json says. Set it to false there and render again'],
    [["render", film, "--out", out], "--out is not an option of launch-film render, which takes --jobs, --keep and --output."],
    [["plan", url, "--out", out, "--jobs", "1"], `--jobs is not an option of launch-film plan, which takes ${TAKES.plan}.`],
    [["frames", "film.mp4", "--for", "og"], "--for is not an option of launch-film frames, which takes --out."],
    [["stills", film, "--look", "pop"], "--look is not an option of launch-film stills <film.json>, which takes --for and --easybrandkit."],
    [[url, "--out", out, "--output", path.join(dir, "movie.mp4")], `--output is not an option of launch-film <url>, which takes ${TAKES.url}.`],
    [["looks", "--everything"], "--everything is not an option of launch-film looks, which takes no options."],
    [["plan", url, "--out", out, "--__proto__", "x"], `--__proto__ is not an option of launch-film plan, which takes ${TAKES.plan}.`],
  ]) {
    const r = cli(...args);
    assert.equal(r.status, 1, args.join(" "));
    // A message that names launch-film first says it once.
    assert.equal(r.stderr, `${said.startsWith("launch-film ") ? "" : "launch-film: "}${said}\n`, args.join(" "));
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

// LAUNCH_FILM_EASYBRANDKIT, as --easybrandkit, names an easybrandkit by the
// path of its own script or program alone (brand.js namedEasybrandkit): a
// command line in either, a program that is not easybrandkit's, a blank
// value, and a variable that is not a full path stop a plan, the one-go
// command and stills before any work, and nothing in them runs, where 0.3.2
// split a value on spaces and ran it as easybrandkit, and a path alone that
// named npx would have had npx fetch the address given and run what it
// served.
test("an easybrandkit named by a command line, by a program that is not easybrandkit's, by a blank value or by a relative path in LAUNCH_FILM_EASYBRANDKIT stops a plan, the one-go command and stills before any work, and nothing in it runs", () => {
  const dir = tmp();
  const ran = path.join(dir, "ran");
  const line = `node -e require("fs").writeFileSync(${JSON.stringify(ran)},"")`;
  const out = path.join(dir, "film");
  const url = "http://127.0.0.1:9/";
  // Each would write `ran` if it ran: npx as a program, and a script that
  // is easybrandkit's by its name, for the variable a blank option hides.
  const programs = tmp();
  const npx = path.join(programs, "npx");
  fs.writeFileSync(npx, `#!/bin/sh\n: > ${JSON.stringify(ran)}\n`, { mode: 0o755 });
  const script = path.join(programs, "easybrandkit.js");
  fs.writeFileSync(script, `require("fs").writeFileSync(${JSON.stringify(ran)}, "");\n`);
  const FULL = EASYBRANDKIT.replace("the path", "the full path");
  for (const command of [["plan"], [], ["stills"]]) {
    for (const [env, args, said] of [
      [{ LAUNCH_FILM_EASYBRANDKIT: line }, [], `LAUNCH_FILM_EASYBRANDKIT "${line}" is not a full path, and a command with its arguments is not taken: ${FULL}`],
      [{ LAUNCH_FILM_EASYBRANDKIT: "" }, ["--easybrandkit", line], `--easybrandkit "${line}" names no file, and a command with its arguments is not taken: ${EASYBRANDKIT}`],
      [{ LAUNCH_FILM_EASYBRANDKIT: npx }, [], `LAUNCH_FILM_EASYBRANDKIT "${npx}" ${leads(npx)}${NOT_EBK}: ${FULL}`],
      [{ LAUNCH_FILM_EASYBRANDKIT: "" }, ["--easybrandkit", npx], `--easybrandkit "${npx}" ${leads(npx)}${NOT_EBK}: ${EASYBRANDKIT}`],
      [{ LAUNCH_FILM_EASYBRANDKIT: script }, ["--easybrandkit", " "], `--easybrandkit " " names no file: ${EASYBRANDKIT}`],
      [{ LAUNCH_FILM_EASYBRANDKIT: "  " }, [], `LAUNCH_FILM_EASYBRANDKIT "  " names no file: ${FULL}`],
      [{ LAUNCH_FILM_EASYBRANDKIT: "easybrandkit.js" }, [], `LAUNCH_FILM_EASYBRANDKIT "easybrandkit.js" is not a full path: ${FULL}`],
    ]) {
      const r = cliWith(env, ...command, url, "--out", out, ...args);
      assert.equal(r.status, 1, r.stderr);
      assert.equal(r.stderr, `launch-film: ${said}\n`, [...command, ...args].join(" "));
    }
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("an option given without its value is refused by name, and nothing is made", () => {
  const dir = tmp();
  const film = path.join(dir, "film.json");
  const url = "https://acme-notes.example";
  const out = path.join(dir, "out");
  const words = path.join(fixture, "words.json");
  for (const [args, option] of [
    [["check", "a.mp4", "--out", "--lufs", "-14"], "--out"],
    [["check", "a.mp4", "--seconds"], "--seconds"],
    [["check", "a.mp4", "--out="], "--out"],
    [["check", "a.mp4", "--out", ""], "--out"],
    [["plan", url, "--out", out, "--brand", "--words", words], "--brand"],
    [["plan", url, "--out", out, "--brand=", "--words="], "--brand"],
    [["plan", url, "--look"], "--look"],
    [["render", film, "--jobs"], "--jobs"],
    [["render", film, "--output="], "--output"],
    [["frames", "a.mp4", "--out"], "--out"],
    [["stills", film, "--for"], "--for"],
    [[url, "--aspect", "--no-sfx"], "--aspect"],
  ]) {
    const r = cli(...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.equal(r.stderr, `launch-film: ${option} needs a value\n`, args.join(" "));
  }
  assert.deepEqual(fs.readdirSync(dir), []);
  // What a command does not take is told of as that first.
  assert.equal(cli("render", film, "--out").stderr, "launch-film: --out is not an option of launch-film render, which takes --jobs, --keep and --output.\n");
  // A value given with = can start with two dashes.
  assert.match(cli("check", path.join(dir, "no-such.mp4"), "--out=--a-folder").stderr, /no-such\.mp4/);
});

test("a word that starts with a dash and an argument past the ones a command reads are refused by name, and nothing is made", () => {
  const dir = tmp();
  const film = path.join(dir, "film.json");
  const other = path.join(dir, "other");
  const url = "https://acme-notes.example";
  for (const [args, said] of [
    [["check", "a.mp4", "-o", "x"], `-o is not an option of launch-film check, which takes ${TAKES.check}.`],
    [["plan", url, "-x"], `-x is not an option of launch-film plan, which takes ${TAKES.plan}.`],
    [["-x"], `-x is not an option of launch-film <url>, which takes ${TAKES.url}.`],
    [[url, "-"], `- is not an option of launch-film <url>, which takes ${TAKES.url}.`],
    [["check", "a.mp4", other, "--out", path.join(dir, "out")], `launch-film check takes one film, so "${other}" would not be read.`],
    [["render", film, other], `launch-film render takes one film.json, so "${other}" would not be read.`],
    [["frames", "a.mp4", other], `launch-film frames takes one film, so "${other}" would not be read.`],
    [["stills", film, other], `launch-film stills <film.json> takes one address or film.json, so "${other}" would not be read.`],
    [["stills", url, other], `launch-film stills takes one address or film.json, so "${other}" would not be read.`],
    [["plan", url, other], `launch-film plan takes one address, so "${other}" would not be read.`],
    [[url, other], `launch-film <url> takes one address, so "${other}" would not be read.`],
    [["looks", other], `launch-film looks takes no arguments, so "${other}" would not be read.`],
    [["types", other], `launch-film types takes no arguments, so "${other}" would not be read.`],
    [["doctor", other], `launch-film doctor takes no arguments, so "${other}" would not be read.`],
    [["icons", "rocket", "launch"], 'launch-film icons takes one word, so "launch" would not be read.'],
  ]) {
    const r = cli(...args);
    assert.equal(r.status, 1, args.join(" "));
    // A message that names launch-film first says it once.
    assert.equal(r.stderr, `${said.startsWith("launch-film ") ? "" : "launch-film: "}${said}\n`, args.join(" "));
  }
  assert.deepEqual(fs.readdirSync(dir), []);
  // A first word that is neither a command nor an address is told of as that.
  assert.equal(cli("rendr", film).stderr, 'launch-film: "rendr" is not a command or an address. Run launch-film --help.\n');
  // -h and -v are options of every command, and a value can start with a dash.
  assert.match(cli("-h").stdout, /^launch-film: a 15-40 second/);
  assert.equal(cli("-v").stdout, `${require("../package.json").version}\n`);
  assert.doesNotMatch(cli("check", path.join(dir, "no-such.mp4"), "--lufs", "-14").stderr, /needs a value|is not an option/);
});

test("the texts name easybrandkit's script as its package has it, and --help lists --verbose", () => {
  const help = cli("--help").stdout;
  assert.match(help, /--verbose/);
  for (const text of [help, fs.readFileSync(path.join(root, "src", "brand.js"), "utf8"), fs.readFileSync(path.join(root, "skills", "launch-film", "SKILL.md"), "utf8")]) {
    assert.match(text, /skills\/easybrandkit\/scripts\/easybrandkit\.js/);
    assert.doesNotMatch(text, /(?<!skills\/easybrandkit\/)scripts\/easybrandkit\.js/);
  }
});

test("every option a command takes gets past the refusal, also as makersmcp gives them", () => {
  const dir = tmp();
  const none = path.join(dir, "none.json");
  // An option the command does not take, or a value it cannot use.
  const notAnOption = /is not an option|is for a plan|needs a value|would not be read|takes no value|choose 16:9 or 9:16|from 15 to 40|from 1 to 4|above 0|give the (?:full )?path of easybrandkit's/;
  const url = "https://acme-notes.example";
  const kit = path.join(dir, "no-such-kit");
  // makersmcp gives the path of the easybrandkit script it installed.
  const ebk = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(ebk, "process.exit(1);\n");
  const plans = ["--out", path.join(dir, "out"), "--brand", kit, "--words", path.join(fixture, "words.json"), "--easybrandkit", ebk, "--look", "pop", "--seconds", "20", "--aspect", "9:16", "--no-music", "--no-sfx", "--verbose"];
  for (const args of [
    [url, ...plans, "--jobs", "2", "--keep"],
    [url, "--out", path.join(dir, "out"), "--brand", kit, "--seconds", "40", "--aspect", "16:9", "--jobs", "4"],
    ["plan", url, "--out", path.join(dir, "out"), "--brand", kit, "--seconds", "30.5"],
    ["plan", url, ...plans],
    ["stills", url, ...plans, "--for", "og"],
    ["stills", none, "--for", "og", "--easybrandkit", ebk],
    ["render", none, "--jobs", "1", "--keep", "--output", path.join(dir, "m.mp4")],
    ["frames", none, "--out", path.join(dir, "f")],
    ["check", none, "--out", path.join(dir, "c"), "--expect", "1920x1080@25", "--seconds", "20-40", "--lufs", "-14", "--cues", none, "--cuts", "1,2", "--allow", "1-2"],
  ]) {
    const r = cli(...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.ok(!notAnOption.test(r.stderr), r.stderr);
  }
  // --keep and --verbose take no value: what follows them is read as usual.
  assert.match(cli("plan", url, "--verbose", "--brand", kit, "--out", path.join(dir, "out")).stderr, /no brand\.json at/);
});

test("a look or a place named as one of JavaScript's own properties is refused", () => {
  const dir = tmp();
  const r = cli("plan", "https://acme-notes.example", "--out", path.join(dir, "out"), "--brand", fixture, "--words", path.join(fixture, "words.json"), "--look", "constructor");
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, 'launch-film: --look "constructor": choose from launch, aurora, gridline, pop, journal\n');
  // A first word named so is no command, with an option of a command's.
  for (const [word, ...rest] of [["toString", "--out", path.join(dir, "x")], ["constructor", "--look", "launch"], ["hasOwnProperty", "--jobs", "2"]]) {
    const named = cli(word, ...rest);
    assert.equal(named.status, 1, named.stderr);
    assert.equal(named.stderr, `launch-film: "${word}" is not a command or an address. Run launch-film --help.\n`);
  }
  assert.deepEqual(fs.readdirSync(dir), []);
  const { parseTargets } = require("../src/stills");
  assert.throws(() => parseTargets("constructor"), /--for "constructor": choose from ph, og, x, play, chrome, appstore/);
  const { loadFilm } = require("../src/film");
  const { parseScene } = require("../src/scene");
  const file = path.join(dir, "film.json");
  fs.writeFileSync(file, JSON.stringify({ look: "toString", clips: [{ kind: "scene", seconds: 3, scene: { type: "headline", title: "A title" } }] }));
  assert.deepEqual(loadFilm(file).problems.filter((p) => !p.includes("clips[0].scene")), ['"look" must be one of launch, aurora, gridline, pop, journal']);
  assert.match(parseScene({ type: "constructor" }).problems[0], /^"type" must be one of/);
  assert.match(parseScene({ type: "headline", title: "A title", look: "valueOf" }).problems[0], /^"look" must be one of/);
  assert.match(parseScene({ type: "features", items: [{ icon: "constructor", title: "A" }, { icon: "constructor", title: "B" }] }).problems[0], /"constructor" is not an icon/);
});

// A Chrome that answers every call on the DevTools pipe and ends when it is
// asked to close.
function answeringChrome() {
  const file = path.join(tmp(), "chrome");
  fs.writeFileSync(file, `#!${process.execPath}
const fs = require("fs");
let buf = "";
fs.createReadStream("", { fd: 3 }).on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\0")) >= 0; buf = buf.slice(i + 1)) {
    const msg = JSON.parse(buf.slice(0, i));
    fs.writeSync(4, JSON.stringify({ id: msg.id, result: {} }) + "\\0");
    if (msg.method === "Browser.close") process.exit(0);
  }
});
${WAITS}
`, { mode: 0o755 });
  return file;
}
// An ffmpeg that says it is this version.
function ffmpegOf(version) {
  const file = path.join(tmp(), "ffmpeg");
  fs.writeFileSync(file, `#!/bin/sh\necho 'ffmpeg version ${version} Copyright (c) 2000-2022 the FFmpeg developers'\n`, { mode: 0o755 });
  return file;
}
const doctor = (env) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "doctor"], { encoding: "utf8", timeout: 90_000, env: { ...process.env, ...env } });

test("doctor says when ffmpeg is older than 4.4, and passes a version it cannot read", { skip: (process.platform === "win32" && "the stand-in ffmpeg is a shell script") || noChromeHere }, () => {
  const chrome = answeringChrome();
  const old = doctor({ LAUNCH_FILM_FFMPEG: ffmpegOf("4.2.7-0ubuntu0.1"), LAUNCH_FILM_CHROME: chrome });
  assert.match(old.stdout, /^ffmpeg {2}4\.2\.7-0ubuntu0\.1 \(4\.4 or newer is needed\)$/m);
  assert.equal(old.status, 1);
  for (const version of ["4.4.2-0ubuntu0.22.04.1", "n7.1", "N-112233-gabcdef0"]) {
    const r = doctor({ LAUNCH_FILM_FFMPEG: ffmpegOf(version), LAUNCH_FILM_CHROME: chrome });
    assert.match(r.stdout, new RegExp(`^ffmpeg {2}${escape(version)}$`, "m"));
    assert.equal(r.status, 0, r.stdout);
  }
});

// Since Chrome keeps its sandbox, a Chrome that cannot start one fails every
// render and stills, and doctor, which only looked for the file, passed.
test("doctor starts Chrome, and fails with what to do when Chrome cannot start its sandbox", { skip: (process.platform === "win32" && "the stand-ins are scripts") || noChromeHere }, () => {
  const ffmpeg = ffmpegOf("4.4.2-0ubuntu0.22.04.1");
  const sandbox = path.join(tmp(), "chrome");
  fs.writeFileSync(sandbox, "#!/bin/sh\necho '[14:14:1110/174151.699093:FATAL:content/browser/zygote_host/zygote_host_impl_linux.cc:242] Zygote process exited prematurely with exit code 82 (setuid sandbox: failed to move to new namespaces)' >&2\nkill -ABRT $$\n", { mode: 0o755 });
  const temp = tmp();
  const failed = doctor({ LAUNCH_FILM_FFMPEG: ffmpeg, LAUNCH_FILM_CHROME: sandbox, TMPDIR: temp });
  assert.equal(failed.status, 1, failed.stdout);
  assert.match(failed.stdout, new RegExp(`^chrome {2}${escape(sandbox)}: Chrome could not start its sandbox \\(Zygote process exited prematurely with exit code 82 \\(setuid sandbox: failed to move to new namespaces\\)\\)\\. ` +
    "Run launch-film where Chrome's sandbox can start: Google Chrome's own package sets it up, and a container needs --security-opt seccomp=unconfined$", "m"));
  // One that starts passes, and leaves no profile behind.
  const started = doctor({ LAUNCH_FILM_FFMPEG: ffmpeg, LAUNCH_FILM_CHROME: answeringChrome(), TMPDIR: temp });
  assert.equal(started.status, 0, started.stdout);
  assert.deepEqual(fs.readdirSync(temp), []);
  // And so does this machine's own Chrome, where it keeps its sandbox.
  const { findChrome } = require("../src/chrome");
  if (findChrome() && process.platform === "linux" && process.getuid() !== 0) {
    const real = doctor({ LAUNCH_FILM_FFMPEG: ffmpeg, TMPDIR: temp });
    assert.equal(real.status, 0, real.stdout);
    assert.match(real.stdout, new RegExp(`^chrome {2}${escape(findChrome())}$`, "m"));
    assert.deepEqual(fs.readdirSync(temp), []);
  }
});

// On macOS a program that Chrome starts runs on once Chrome has ended and
// holds its pipes, all of them or all but its stderr, and launch-film's
// process stayed for as long as that one ran, for minutes after its film was
// done. A script in Chrome's place that leaves one running stands in for it.
test("a command ends once its work is done, though a program that Chrome's own script left running holds its pipes", { skip: (process.platform === "win32" && "the stand-ins are scripts") || noChromeHere, timeout: 180_000 }, async () => {
  const ffmpeg = ffmpegOf("4.4.2-0ubuntu0.22.04.1");
  for (const [holds, closed] of [["all its pipes", ""], ["all but its stderr", "2>/dev/null "]]) {
    const dir = tmp();
    const left = path.join(dir, "left.pid");
    const chrome = path.join(dir, "chrome");
    fs.writeFileSync(chrome, `#!/bin/sh\nsleep 600 ${closed}&\nprintf %s $! > ${sh(`${left}.part`)}\nmv ${sh(`${left}.part`)} ${sh(left)}\nexec ${sh(answeringChrome())} "$@"\n`, { mode: 0o755 });
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "doctor"], { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: ffmpeg, LAUNCH_FILM_CHROME: chrome } });
    const pid = await pidIn(left);
    try {
      assert.match(r.stdout, /^chrome {2}/m, r.stderr);
      assert.equal(r.signal, null, `${holds}: doctor had said all and was still there 60 s after its start`);
      assert.equal(r.status, 0, r.stdout);
      assert.ok(alive(pid), `${holds}: the program left running holds them still`);
    } finally {
      end(pid);
    }
  }
});

// A host with a label of broken punycode is read by no kit (address.js,
// brokenPunycode), and the URL parsers of Node 22 and 24 differ on such
// hosts: up to 0.4.0 build took xn---l8h.com on both and xn--a.com on 24, so
// the call was good, a --params-once file was gone, and the run then said
// "it is not an address launch-film can read". A text with no scheme and a
// user's name in it is no web address either: mailto:a@acme.com was read as
// the user mailto at acme.com, and the film made of that site.
test("an address whose host is broken punycode, and one of mail, is refused with the call, on each Node alike, and a name in good punycode is taken", () => {
  const { readObject, build } = require("../bin/launch-film");
  const refused = { plan: "give the site's address, for example {\"command\": \"plan\", \"url\": \"example.com\"}", make: (url) => `"${url}" is not a command or an address. Give the site's address, for example {"url": "example.com"}.`, stills: (url) => `"${url}" is not an address or a film.json` };
  const judge = (object) => build(readObject(object));
  for (const url of ["https://xn---l8h.com/", "xn---l8h.com", "https://xn--a.com/", "http://XN--A.com", "https://a.xn--zz.com/x", "mailto:a@acme.com", "a@acme.com", "ann:secret@acme.com/x"]) {
    assert.throws(() => judge({ command: "plan", url }), { message: refused.plan }, url);
    // What stands before an @ is said back by no refusal (params.test.js).
    const said = url.replace(/^.*@/, "...@");
    assert.throws(() => judge({ url }), { message: refused.make(said) }, url);
    assert.throws(() => judge({ command: "stills", source: url }), { message: refused.stills(said) }, url);
  }
  for (const url of ["https://xn--bcher-kva.example/", "xn--bcher-kva.example", "https://www.xn--80ak6aa92e.com/", "https://b\u00fccher.example/", "acme.com:8443", "https://ann@acme.com/"]) assert.equal(judge({ command: "plan", url }).rest[0], url, url);
  // The command line says the same, and a --params-once file stays.
  assert.equal(cli("plan", "https://xn---l8h.com/").stderr, "launch-film: give the site's address, e.g. launch-film plan example.com\n");
  const file = path.join(tmp(), "params.json");
  fs.writeFileSync(file, JSON.stringify({ command: "plan", url: "https://xn---l8h.com/" }));
  const r = cli("--params-once", file);
  assert.deepEqual([r.status, r.stderr], [1, `launch-film: ${refused.plan}, and ${file} was left as it was\n`]);
  assert.ok(fs.existsSync(file));
});

// localhost and [::1] are no address a run takes, as no host without a dot
// is: the refusal says what to give in their place, a name under localhost
// for a server that listens on ::1 alone, as one started on localhost can.
test("an address at localhost or [::1] is refused before any work with what to give in its place, and any other host without a dot as before", () => {
  const hint = (scheme, port) => `: localhost and [::1] are refused before any work, so give ${scheme}//127.0.0.1${port}/, or for a server that listens on ::1 alone a name under localhost, such as ${scheme}//dev.localhost${port}/\n`;
  for (const [args, message] of [
    [["plan", "localhost:3000"], `launch-film: give the site's address, e.g. launch-film plan example.com${hint("http:", ":3000")}`],
    [["plan", "http://[::1]:5173/app"], `launch-film: give the site's address, e.g. launch-film plan example.com${hint("http:", ":5173")}`],
    [["plan", "https://LOCALHOST/"], `launch-film: give the site's address, e.g. launch-film plan example.com${hint("https:", "")}`],
    [["stills", "http://localhost:4321/", "--for", "og"], `launch-film: "http://localhost:4321/" is not an address or a film.json${hint("http:", ":4321")}`],
    [["localhost:3000"], `launch-film: "localhost:3000" is not a command or an address${hint("http:", ":3000")}`],
    [["plan", "intranet"], "launch-film: give the site's address, e.g. launch-film plan example.com\n"],
    [["intranet:3000"], 'launch-film: "intranet:3000" is not a command or an address. Run launch-film --help.\n'],
  ]) {
    const r = cli(...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.equal(r.stderr, message, args.join(" "));
  }
});

// ─── links on the way to the folder a run writes to ────────────────────────
// src/links.js holds the rule, and test/links.test.js its cases. Here: that
// each command goes by it before any work, over the folder --out or --output
// names and over the one it makes by default, held against the folder the run
// is started in and against those of the files it is given, and that the
// refusal says what helps there.
const throughLinks = { skip: process.platform === "win32" && "links need rights on Windows" };
const url = "https://acme-notes.example";
// A render asks for a Chrome before it reads the film. Any program there is does
// for a run that ends before it starts one, on a machine that has none too.
const NO_CHROME_YET = process.execPath;
// The project a run is started in, a film's folder elsewhere, and a folder of
// the user's own that links in both lead to.
function linkedFolders() {
  const base = fs.realpathSync.native(tmp());
  const [project, film, own] = ["project", "film", "own"].map((name) => path.join(base, name));
  for (const dir of [project, own]) fs.mkdirSync(dir);
  fs.renameSync(filmFolder(), film);
  fs.writeFileSync(path.join(film, "film.json"), "{}");
  fs.copyFileSync(path.join(film, "film.json"), path.join(own, "film.json"));
  fs.writeFileSync(path.join(own, "sheet.jpg"), "the user's own");
  for (const dir of [project, film]) fs.symlinkSync(own, path.join(dir, "away"));
  fs.mkdirSync(path.join(project, "in"));
  fs.symlinkSync("in", path.join(project, "same"));
  const run = (...args) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { cwd: project, encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_CHROME: NO_CHROME_YET } });
  return { base, project, film, own, run };
}

test("a folder on whose way a link leads out of the folder the run is started in, or of that of a file it is given, is refused before any work, with what helps", throughLinks, () => {
  const { base, film, own, run } = linkedFolders();
  const [mp4, json, brand, words] = ["film.mp4", "film.json", "brand", "words.json"].map((name) => path.join(film, name));
  const away = path.join(film, "away");
  const kit = ["--brand", brand, "--words", words];
  const real = "give the folder by its real path as --out";
  const from = (link, of) => `${link}, on its way, is a link that leads out of ${of}`;
  const started = from("away", "the folder launch-film runs in");
  const before = snap(base, { links: true });
  for (const [args, message] of [
    [["check", mp4, "--out", "away/check"], `away/check: ${started}: ${real}`],
    [["frames", mp4, "--out", "away/frames"], `away/frames: ${started}: ${real}`],
    [["plan", url, ...kit, "--out", "away/film"], `away/film: ${started}: ${real}`],
    [[url, ...kit, "--out", "away/film"], `away/film: ${started}: ${real}`],
    [["stills", url, ...kit, "--out", "away/film"], `away/film: ${started}: ${real}`],
    [["check", mp4, "--out", path.join(away, "check")], `${path.join(away, "check")}: ${from(away, `the folder ${mp4} is in`)}: ${real}`],
    [["plan", url, "--brand", brand, "--words", path.join(brand, "words.json"), "--out", path.join(away, "x")], `${path.join(away, "x")}: ${from(away, `the folder ${brand} is in`)}: ${real}`],
    [["plan", url, "--brand", fixture, "--words", words, "--out", path.join(away, "x")], `${path.join(away, "x")}: ${from(away, `the folder ${words} is in`)}: ${real}`],
    // The folder a render's film goes in, which no --out names, and those that
    // are made beside a film or a film.json reached over such a link.
    [["render", json, "--output", "away/film.mp4"], `away/film.mp4: ${started}: give --output a file in the folder by its real path`],
    [["render", "away/film.json"], `away/film.mp4: ${started}: give the film.json by its real path, or --output a file in another folder`],
    [["stills", "away/film.json"], `away/stills: ${started}: give the film.json by its real path`],
    [["check", "away/sheet.jpg"], `away/check: ${started}: ${real}`],
  ]) {
    const r = run(...args);
    assert.deepEqual([r.status, r.stdout, r.stderr], [1, "", `launch-film: Cannot write to ${message}\n`], args.join(" "));
  }
  // By parameters the same, and a --params-once file stays as it was.
  const params = path.join(tmp(), "params.json");
  fs.writeFileSync(params, JSON.stringify({ command: "check", film: mp4, out: "away/check" }));
  assert.equal(run("--params", params).stderr, `launch-film: Cannot write to away/check: ${started}: ${real}\n`);
  assert.deepEqual(snap(base, { links: true }), before);
  assert.deepEqual(fs.readdirSync(own).sort(), ["film.json", "sheet.jpg"]);
  // One whose end only the system can tell has no real path to give.
  if (process.platform !== "linux") return;
  const apart = farLink(path.join(base, "project"), "deep", own);
  try {
    const lost = (words) => `deep, on its way, is a link launch-film cannot follow to its end: ${words}\n`;
    for (const [args, message] of [
      [["check", mp4, "--out", "deep/check"], `deep/check: ${lost("give a folder that is not below it as --out")}`],
      [["render", json, "--output", "deep/film.mp4"], `deep/film.mp4: ${lost("give --output a file in a folder that is not below it")}`],
      [["render", "deep/film.json"], `deep/film.mp4: ${lost("give --output a file in a folder that is not below it")}`],
      [["stills", "deep/film.json"], `deep/stills: ${lost("give a film.json in a folder that is not below it")}`],
    ]) assert.equal(run(...args).stderr, `launch-film: Cannot write to ${message}`, args.join(" "));
  } finally {
    apart();
  }
});

test("a link that stays in the folder the run is started in is gone over, and so is one at the name of the folder a render's film is given in", throughLinks, () => {
  const { project, film, run } = linkedFolders();
  const r = run("plan", url, "--brand", path.join(film, "brand"), "--words", path.join(film, "words.json"), "--out", "same/film");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(project, "in", "film", "film.json")));
  assert.ok(fs.lstatSync(path.join(project, "same")).isSymbolicLink());
  // These come to the film.json, which holds nothing to render.
  fs.writeFileSync(path.join(project, "in", "film.json"), "{}");
  for (const args of [["render", "same/film.json"], ["render", "in/film.json", "--output", "same/other.mp4"], ["stills", "same/film.json"]]) assert.match(run(...args).stderr, /^launch-film: film\.json has problems:\n/, args.join(" "));
});

// The folder is looked at before any work, and the brand is read for a minute
// or more before anything goes in it.
test("a plan whose folder is moved away while easybrandkit works, a link put at its name, ends there and puts nothing where that leads", { skip: throughLinks.skip || noChromeHere }, () => {
  for (const there of [true, false]) {
    const { base, project, own } = linkedFolders();
    const dir = path.join(project, "film");
    if (there) fs.cpSync(path.join(base, "film", "brand"), path.join(dir, "brand"), { recursive: true });
    const theirs = snap(own);
    const kit = path.join(tmp(), "easybrandkit.js");
    fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs");
fs.cpSync(${JSON.stringify(fixture)}, out, { recursive: true });
${there ? `fs.renameSync(${JSON.stringify(dir)}, ${JSON.stringify(`${dir}-was`)});` : ""}
fs.symlinkSync(${JSON.stringify(own)}, ${JSON.stringify(dir)});
`);
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "plan", url, "--out", "film", "--words", path.join(base, "film", "words.json"), "--easybrandkit", kit], { cwd: project, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 1, r.stderr);
    // Where the folder was there, easybrandkit's files are looked for by its
    // name, and are not found any more.
    assert.match(r.stderr, there ? /\nlaunch-film: easybrandkit failed \(exit 0\)\n/ : /\nlaunch-film: Cannot write to film: it is a link, and launch-film writes to no folder that is one: give the folder it leads to as --out\n/);
    assert.deepEqual(snap(own), theirs);
    // Where the run's own folder is, which it left as it was, is said last.
    const at = there ? `${dir}-was` : project;
    const [part] = fs.readdirSync(at).filter((name) => name.startsWith(".launch-film-part-"));
    assert.ok(r.stderr.endsWith(`the folder the run made its files in is ${path.join(at, part)} now: remove it.\n`), r.stderr);
  }
});

// A film in one go asked for its frames' folder only where one was there, so a
// file of that name was told of once the film had rendered.
test("a file where a run puts a folder, or a folder where it puts a file, is told before the site is read", { skip: noChromeHere || (!available() && "ffmpeg not found") }, () => {
  const kit = path.join(tmp(), "easybrandkit.js");
  const started = path.join(tmp(), "started");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}require("fs").writeFileSync(${JSON.stringify(started)}, ""); process.exit(1);`);
  for (const [command, name, folder] of [[[url], "frames"], [["stills", url, "--for", "og"], "stills"], [["plan", url], "brand"], [[url], "film.mp4", true], [["plan", url], "film.json", true], [["stills", url, "--for", "og"], "stills/og.png", true]]) {
    const dir = tmp();
    const at = path.join(dir, name);
    if (folder) fs.mkdirSync(at, { recursive: true });
    else fs.writeFileSync(at, "the user's own");
    const before = snap(dir, { links: true });
    const r = cli(...command, "--out", dir, "--easybrandkit", kit);
    const why = folder ? "is a folder, and the run puts a file there" : "is a file, and the run puts a folder there";
    assert.deepEqual([r.status, r.stderr], [1, `launch-film: ${at} ${why}: move it elsewhere, and run again\n`], name);
    assert.deepEqual(snap(dir, { links: true }), before);
    assert.equal(fs.existsSync(started), false, `${name}: easybrandkit was started`);
  }
});

// ─── what a refusal says of a path ─────────────────────────────────────────
// A path can take thousands of bytes, and up to 0.4.1 most refusals held one of
// 1,600 whole, once or twice. Each is cut in the middle past 300 characters
// (src/confine.js), so what is wrong with it stays in sight.
test("no refusal of a command holds a long path whole, and each still tells which file it is", () => {
  const base = fs.realpathSync.native(tmp());
  const deep = longFolder(base, 1600);
  const at = (...names) => path.join(deep, ...names);
  for (const [name, text] of Object.entries({ "bad.json": "{ not json", "empty.json": "{}", "list.json": "[1]", "nested.json": `{"clips": ${"[".repeat(100)}${"]".repeat(100)}}`, "bad.mp4": "no film", "a-file": "x" })) fs.writeFileSync(at(name), text);
  fs.mkdirSync(at("folder"));
  fs.cpSync(fixture, at("brand"), { recursive: true });
  const plan = ["plan", url, "--brand", at("brand"), "--words"];
  const film = available() ? ["good.mp4"] : [];
  for (const name of film) assert.equal(spawnSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "color=s=64x64:r=10:d=1", at(name)]).status, 0);
  for (const [args, name, why] of [
    [["check", at("none.mp4")], "none.mp4", " is not a file"],
    [["check", at("folder")], "folder", " could not be read as a video: it is a folder, not a file"],
    [["frames", at("bad.mp4")], "bad.mp4", " could not be read as a video: it is not a kind of file launch-film reads"],
    [["render", at("none.json")], "none.json", " is not valid JSON: no such file or directory (ENOENT)"],
    [["render", at("folder")], "folder", " is a folder, not a file"],
    [["render", at("list.json")], "list.json", " must hold an object"],
    [["render", at("nested.json")], "nested.json", " nests lists and objects more than 64 deep"],
    [["render", at("empty.json"), "--output", at("film.txt")], "film.txt", ": .txt is no kind of film file launch-film writes"],
    [["render", at("empty.json"), "--output", at("folder")], "folder", " has no extension, so ffmpeg cannot tell what kind of file to write"],
    [["render", at("empty.json"), "--output", at("a-file", "film.mp4")], "a-file", " is a file, not a folder"],
    [["stills", at("bad.json")], "bad.json", " is not valid JSON: it breaks at line 1, column 3"],
    [["plan", url, "--brand", at("none"), "--words", at("empty.json")], "none", "\n"],
    [[...plan, at("none.json")], "none.json", ": no such file"],
    [[...plan, at("bad.json")], "bad.json", " is not JSON: it breaks at line 1, column 3"],
    [[...plan, at("folder")], "folder", " is a folder, not a file"],
    [[...plan, at("brand", "words.json"), "--out", at("a-file")], "a-file", " is a file, not a folder"],
    [["plan", url, "--easybrandkit", at("none.js")], "none.js", '" names no file'],
    ...film.flatMap((name) => [
      [["check", at(name), "--cues", at("none.json")], "none.json", " could not be read as JSON: no such file or directory (ENOENT)"],
      [["check", at(name), "--cuts", at("bad.json")], "bad.json", " is not JSON: it breaks at line 1, column 3"],
      [["check", at(name), "--cuts", at("empty.json")], "empty.json", " holds no cuts"],
    ]),
  ]) {
    const r = cliWith({ LAUNCH_FILM_CHROME: NO_CHROME_YET }, ...args);
    const label = `${args[0]} ${name}: ${r.stderr}`;
    assert.equal(r.status, 1, label);
    assert.ok(!r.stderr.includes(deep), label);
    assert.match(r.stderr, new RegExp(`${escape(base)}/x[x/]*\\.\\.\\.[x/]+/${escape(name)}${escape(why)}`), label);
  }
});

// The system says ENAMETOOLONG of a name of 301 bytes before it looks for the
// folder it is in. Such a name was told as too long where the folder is not
// there: a shorter one would not have been found either.
test("a file named too long in a folder that is not there is told as not there, and one a run would make there by its length", () => {
  const cwd = fs.realpathSync.native(tmp());
  fs.writeFileSync(path.join(cwd, "film.json"), "{}");
  // 101 letters, 301 bytes.
  const name = `${"\u20ac".repeat(100)}a`;
  assert.deepEqual([name.length, Buffer.byteLength(name)], [101, 301]);
  const words = path.join(fixture, "words.json");
  const far = path.join(cwd, "none", name);
  const long = (what) => new RegExp(`^launch-film: ${what} holds a name of 301 bytes, longer than the disk it is for takes in one name: give a shorter one\\n$`);
  for (const [args, message] of [
    [["check", `none/${name}`], new RegExp(`^launch-film: ${far} is not a file\\n$`)],
    [["plan", url, "--brand", fixture, "--words", `none/${name}`], new RegExp(`^launch-film: --words none/${name}: no such file\\n$`)],
    [["plan", url, "--brand", `none/${name}`, "--words", words], new RegExp(`^launch-film: no brand\\.json at ${far}\\n$`)],
    // In a folder that is there the name is what is wrong.
    [["check", name], long("The film \u20ac+\\.\\.\\.")],
    [["plan", url, "--brand", fixture, "--words", name], long("--words \u20ac+\\.\\.\\.")],
    // A run makes the folders it writes to, and cannot make this one.
    [["plan", url, "--brand", fixture, "--words", words, "--out", `none/${name}`], long("--out none/\u20ac+\\.\\.\\.")],
    [["render", "film.json", "--output", `none/${"\u20ac".repeat(99)}.mp4`], long("--output none/\u20ac+\\.\\.\\.")],
  ]) {
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { cwd, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 1, args[0]);
    assert.match(r.stderr, message);
  }
  assert.deepEqual(fs.readdirSync(cwd), ["film.json"]);
});
