"use strict";

// The files a film.json and a brand.json name, with LAUNCH_FILM_CONFINE set:
// what is said of one that is not to be read, and what is opened of one that
// is (src/confine.js, doc.js and media.js).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { loadFilm, checkMusic, pagePicture } = require("../src/film");
const { readBrand } = require("../src/brand");
const { readDoc, copyRead } = require("../src/doc");
const { tell, tellPicture } = require("../src/media");
const { available, probe } = require("../src/ffmpeg");
const { onePlace, outside, placeOf, saidPath } = require("../src/confine");
const { tmp } = require("./tmp");

const fixture = path.join(__dirname, "fixtures", "acme");
const links = process.platform === "win32" && "links need rights on Windows";
const NONE = (of) => `is not a file in ${of}'s folder, or leads out of it through a link`;
const RULE = "and LAUNCH_FILM_CONFINE allows only files in it";

// Runs `fn` with the setting at `value`, and puts it back.
async function confined(value, fn) {
  const saved = process.env.LAUNCH_FILM_CONFINE;
  process.env.LAUNCH_FILM_CONFINE = value;
  try {
    return await fn();
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CONFINE;
    else process.env.LAUNCH_FILM_CONFINE = saved;
  }
}

// A film's folder, and a folder of the machine beside it with a picture, a
// track and a kit in it.
function folders() {
  const base = tmp();
  const [film, private_] = ["film", "private"].map((name) => path.join(base, name));
  for (const at of [film, private_]) {
    fs.mkdirSync(at);
    fs.copyFileSync(path.join(fixture, at === film ? "screenshot-1.png" : "appstore-1.png"), path.join(at, "shot.png"));
    fs.writeFileSync(path.join(at, "track.wav"), Buffer.concat([Buffer.from("RIFF\x24\0\0\0WAVEfmt ", "latin1"), Buffer.alloc(40)]));
    fs.writeFileSync(path.join(at, "brand.json"), JSON.stringify({ name: path.basename(at), url: "https://acme-notes.example", logos: [{ file: "shot.png" }] }));
  }
  const file = path.join(film, "film.json");
  const write = (film_) => (fs.writeFileSync(file, JSON.stringify({ look: "launch", clips: [{ kind: "screen", seconds: 2.5, image: "shot.png" }], ...film_ })), file);
  return { base, film, private_, file, write };
}

// Two sentences told whoever wrote the film.json whether a file of the machine
// was there: a link they put in the folder, one that led to it, was said to
// lead out, and one that led to nothing was "not a file".
test("with LAUNCH_FILM_CONFINE set, a name that leads out through a link and one where nothing is are told of in the same words", { skip: links }, async () => {
  const { film, private_, write } = folders();
  const closed = path.join(film, "closed");
  fs.mkdirSync(closed);
  const names = { "out.png": path.join(private_, "shot.png"), "out-to-nothing.png": path.join(private_, "none.png"), "nowhere.png": path.join(film, "none.png"), "round.png": "round.png", "folder": private_ };
  for (const [name, to] of Object.entries(names)) fs.symlinkSync(to, path.join(film, name));
  fs.symlinkSync(path.join(private_, "shot.png"), path.join(closed, "out.png"));
  const all = [...Object.keys(names).filter((name) => name !== "folder"), "none.png", "none/none.png", "shot.png/none.png", "folder/shot.png", "folder/none.png", "closed/out.png", "closed/none.png"];
  fs.chmodSync(closed, 0o000);
  try {
    await confined("1", async () => {
      for (const name of all) {
        const loaded = loadFilm(write({ brand: name, music: name, clips: [{ kind: "screen", seconds: 2.5, image: name }, { kind: "logo", seconds: 2.5, icon: name }] }));
        assert.deepEqual(loaded.problems, [`"brand" "${name}" ${NONE("film.json")}, ${RULE}`, `clips[0].image "${name}" ${NONE("film.json")}, ${RULE}`, `clips[1].icon "${name}" ${NONE("film.json")}, ${RULE}`]);
        const [said] = (await checkMusic(loaded)).problems;
        assert.ok(said.startsWith(`"music" "${name}" ${NONE("film.json")}, ${RULE}: copy the track into that folder`), said);
      }
    });
    // Run by its user, launch-film says what it finds, as before.
    await confined("", async () => {
      const loaded = loadFilm(write({ music: "nowhere.png", clips: [{ kind: "screen", seconds: 2.5, image: "nowhere.png" }, { kind: "logo", seconds: 2.5, icon: "none.png" }] }));
      assert.deepEqual(loaded.problems, ['clips[0].image "nowhere.png" is not a file', 'clips[1].icon "none.png" is not a file']);
      assert.match((await checkMusic(loaded)).problems[0], /^"music" "nowhere\.png" is a link to .*none\.png, which is not there: /);
    });
  } finally {
    fs.chmodSync(closed, 0o700);
  }
});

// A kit can list a file that is gone, which it is read without: that is said of
// a name in the film's own folder alone, no link on its way.
test("with LAUNCH_FILM_CONFINE set, a kit's file that is not there is left out with a note, and one that a link leads to nothing refuses the kit as one that leads out does", { skip: links }, async () => {
  const { film, private_ } = folders();
  const kit = path.join(film, "brand.json");
  const read = (name) => {
    fs.writeFileSync(kit, JSON.stringify({ name: "Acme", logos: [{ file: "shot.png" }, { file: name }] }));
    return readBrand(kit, film);
  };
  fs.symlinkSync(path.join(private_, "shot.png"), path.join(film, "out.png"));
  fs.symlinkSync(path.join(private_, "none.png"), path.join(film, "out-to-nothing.png"));
  await confined("1", () => {
    for (const name of ["none.png", "none/none.png"]) assert.deepEqual(read(name).notes, [`${name} is listed in brand.json but missing`]);
    for (const name of ["out.png", "out-to-nothing.png"]) {
      assert.throws(() => read(name), { message: `brand.json names files outside its folder, which LAUNCH_FILM_CONFINE does not allow: logos[1].file "${name}" ${NONE("film.json")}` });
    }
  });
});

// The folder a brand.json is in is the one its text's path names, which a link
// can lead out of the film's folder, with a brand.json there that is a link
// back in: its own place is in the film's folder, and its logos were read from
// the folder of the machine.
test("with LAUNCH_FILM_CONFINE set, what a brand.json names is held to the film's folder too, where a link leads its own folder out of it", { skip: links }, async () => {
  const { film, private_, write } = folders();
  fs.rmSync(path.join(private_, "brand.json"));
  fs.symlinkSync(path.join(film, "brand.json"), path.join(private_, "brand.json"));
  fs.symlinkSync(private_, path.join(film, "kit"));
  const file = write({ brand: "kit/brand.json" });
  const refused = `the brand could not be read from kit/brand.json: brand.json names files outside its folder, which LAUNCH_FILM_CONFINE does not allow: logos[0].file "shot.png" ${NONE("film.json")}`;
  await confined("1", () => assert.deepEqual(loadFilm(file).problems, [refused]));
  // Whether the file is there or not.
  fs.rmSync(path.join(private_, "shot.png"));
  await confined("1", () => assert.deepEqual(loadFilm(file).problems, [refused]));
  fs.copyFileSync(path.join(fixture, "appstore-1.png"), path.join(private_, "shot.png"));
  await confined("", () => assert.equal(loadFilm(file).brand.logos[0].file, path.join(film, "kit", "shot.png")));
});

// A link can come to a name between the look at it and its open: here it does as
// the file is opened, and in the second round it is gone again right after, so
// that a look at the name finds what it found before. Linux says by its
// descriptor where an open file is; where it does not, as on macOS or without
// /proc, the file opened is held against the one in the folder.
for (const proc of [true, false]) {
  test(`with LAUNCH_FILM_CONFINE set, a file that a link put in its place as it is opened is not read${proc ? "" : ", where the system does not say where an open file is"}`, { skip: links || (proc && process.platform !== "linux" && "/proc is Linux's") }, async (t) => {
    const { film, private_, write } = folders();
    const real = fs.realpathSync.native(film);
    if (!proc) {
      const readlink = fs.readlinkSync;
      t.mock.method(fs, "readlinkSync", (at, ...rest) => {
        if (String(at).startsWith("/proc/self/fd/")) throw Object.assign(new Error("no /proc"), { code: "ENOENT" });
        return readlink(at, ...rest);
      });
    }
    await confined("1", async () => {
      const loaded = loadFilm(write({ brand: "brand.json", music: "track.wav" }));
      assert.deepEqual(loaded.problems, []);
      await checkMusic(loaded);
      const copy = path.join(tmp(), "copy.png");
      const reads = {
        "brand.json": (at) => readDoc(at, 1024 * 1024),
        "track.wav": tell,
        "shot.png": tellPicture,
        "shot.png given to a page": (at) => pagePicture(at, { maxW: 100, out: copy, what: "a copy" }),
        "shot.png copied for ffmpeg": (at) => copyRead(at, copy),
      };
      const open = fs.openSync;
      for (const [what, read] of Object.entries(reads)) {
        const name = what.split(" ")[0];
        const at = path.join(film, name);
        fs.rmSync(copy, { force: true });
        await read(at);
        for (const back of [false, true]) {
          fs.rmSync(copy, { force: true });
          let swapped = 0;
          const opens = what === "shot.png given to a page" ? 2 : 1;
          const mock = t.mock.method(fs, "openSync", (file, ...rest) => {
            if (file !== path.join(real, name) || ++swapped !== opens) return open(file, ...rest);
            fs.renameSync(at, `${at}.was`);
            fs.symlinkSync(path.join(private_, name), at);
            const fd = open(file, ...rest);
            if (back) fs.renameSync(`${at}.was`, at);
            return fd;
          });
          try {
            await assert.rejects(async () => read(at), { message: `${at} ${NONE("film.json")}` }, `${what}, ${back ? "back" : "left"}`);
            assert.equal(swapped, opens, what);
            assert.ok(!fs.existsSync(copy), what);
          } finally {
            mock.mock.restore();
            if (!back) fs.renameSync(`${at}.was`, at);
          }
        }
      }
    });
  });
}

// On a disk that ignores letter case Linux says where an open file is with each
// name as it was first looked up: once a program had opened film/, every file
// of a film given as Film/ was said to be in no folder of the film's.
test("with LAUNCH_FILM_CONFINE set, a film's file is in its folder in whatever letters a disk that ignores letter case knows that folder, and not in another folder of such a name", { skip: process.platform !== "linux" && "/proc is Linux's" }, async (t) => {
  const { base, film, file, write } = folders();
  write({ brand: "brand.json" });
  const [own, other] = ["film", "FILM"].map((name) => path.join(fs.realpathSync.native(base), name));
  const { readlinkSync, lstatSync } = fs;
  t.mock.method(fs, "readlinkSync", (at, ...rest) => {
    const text = readlinkSync(at, ...rest);
    return String(at).startsWith("/proc/self/fd/") ? text.replace(own, other) : text;
  });
  const problems = () => confined("1", () => loadFilm(file).problems);
  const refused = [`the brand could not be read from brand.json: ${path.join(film, "brand.json")} ${NONE("film.json")}`];
  assert.deepEqual(await problems(), refused, "nothing has that name");
  fs.mkdirSync(other);
  assert.deepEqual(await problems(), refused, "another folder has it");
  t.mock.method(fs, "lstatSync", (at, ...rest) => lstatSync(String(at).replace(other, own), ...rest));
  assert.deepEqual(await problems(), []);
  assert.deepEqual([[other, own], [other, path.dirname(own)], [path.dirname(other), own]].map(([one, two]) => onePlace(one, two)), [true, false, false]);
});

// A run reads each file it is given once more, to know it again (given.js). It
// did so before the name was held to the folder in one state of 0.4.2, and a
// file outside it was read there, though no picture or line showed it. Tried in
// a process of its own, as doc.js keeps the files for one run.
test("with LAUNCH_FILM_CONFINE set, a run opens nothing and looks at nothing by a name that leads out of the folder by then", { skip: links || (!available() && "ffmpeg not found") }, () => {
  const { film, private_ } = folders();
  const script = `const fs = require("fs"), path = require("path");
const src = (name) => require(path.join(${JSON.stringify(path.join(__dirname, "..", "src"))}, name));
const doc = src("doc"), media = src("media"), ffmpeg = src("ffmpeg"), { outside } = src("confine");
const [film, other, copy] = process.argv.slice(1);
const reads = {
  "track.wav told": media.tell,
  "track.wav given to ffmpeg": async (at) => { throw new Error((await ffmpeg.run(["-i", at, "-f", "null", "-"])).stderr); },
  "shot.png told": media.tellPicture,
  "shot.png read": (at) => doc.readBytes(at, 1024 * 1024),
  "shot.png copied": (at) => doc.copyRead(at, copy),
  "brand.json read": (at) => doc.readGiven(at, 1024 * 1024),
};
(async () => {
  doc.keepsGiven();
  const met = [];
  for (const call of ["openSync", "statSync"]) { const real = fs[call]; fs[call] = (at, ...rest) => { met.push([call, at]); return real(at, ...rest); }; }
  const said = {};
  for (const [what, read] of Object.entries(reads)) {
    const name = what.split(" ")[0], at = path.join(film, name);
    const out = outside(film, name, "film.json");
    fs.renameSync(at, at + ".was");
    fs.symlinkSync(path.join(other, name), at);
    met.length = 0;
    const message = await Promise.resolve().then(() => read(at)).then(() => "read", (err) => err.message);
    said[what] = [out, message, met.filter(([, one]) => one === at).map(([call]) => call)];
    fs.renameSync(at + ".was", at);
  }
  process.stdout.write(JSON.stringify(said));
})();`;
  const r = spawnSync(process.execPath, ["-e", script, film, private_, path.join(tmp(), "copy.png")], { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_CONFINE: "1" } });
  assert.equal(r.status, 0, r.stderr);
  const said = Object.entries(JSON.parse(r.stdout));
  assert.equal(said.length, 6);
  for (const [what, got] of said) assert.deepEqual(got, [null, `${path.join(film, what.split(" ")[0])} ${NONE("film.json")}`, []], what);
});

// A name where nothing was at the look was opened by its name later, wherever a
// link that had come to it since led.
test("with LAUNCH_FILM_CONFINE set, a name where nothing was as it was looked at is held to the folder all the same", { skip: links }, async () => {
  const { film, private_ } = folders();
  const late = path.join(film, "late.png");
  const copy = path.join(tmp(), "copy.png");
  await confined("1", () => {
    assert.equal(outside(film, "late.png", "film.json"), NONE("film.json"));
    fs.symlinkSync(path.join(private_, "shot.png"), late);
    for (const open of [() => placeOf(late), () => copyRead(late, copy)]) assert.throws(open, { message: `${late} ${NONE("film.json")}` });
    assert.ok(!fs.existsSync(copy));
    // A file that comes to it is the folder's own.
    fs.rmSync(late);
    fs.copyFileSync(path.join(film, "shot.png"), late);
    assert.equal(copyRead(late, copy), true);
  });
});

// So Node 22.12 to 22.16, 24.0 and 24.1 look at a file on Windows 11: with
// LAUNCH_FILM_CONFINE set, no film was read there.
test("with LAUNCH_FILM_CONFINE set, a file is read on macOS and Windows where a look at it by its name gives no disk, or its disk in 64 bits, and another file at its name is not", async () => {
  const { film } = folders();
  const copy = path.join(tmp(), "copy.png");
  const { statSync } = fs;
  const system = Object.getOwnPropertyDescriptor(process, "platform");
  await confined("1", () => {
    const shot = path.join(film, "shot.png");
    assert.ok(!outside(film, "shot.png", "film.json"));
    Object.defineProperty(process, "platform", { ...system, value: "win32" });
    try {
      for (const [look, read] of [[(st) => st, true], [(st) => ({ dev: 0n, ino: st.ino }), true], [(st) => ({ dev: st.dev + 2n ** 40n, ino: st.ino }), true], [(st) => ({ dev: 0n, ino: st.ino + 1n }), false], [(st) => ({ dev: st.dev + 1n, ino: st.ino }), false]]) {
        fs.statSync = (at, options, ...rest) => {
          const st = statSync(at, options, ...rest);
          return st && options?.bigint ? look(st) : st;
        };
        fs.rmSync(copy, { force: true });
        if (read) assert.equal(copyRead(shot, copy), true, String(look));
        else assert.throws(() => copyRead(shot, copy), { message: `${shot} ${NONE("film.json")}` }, String(look));
      }
    } finally {
      fs.statSync = statSync;
      Object.defineProperty(process, "platform", system);
    }
  });
});

// The system goes up from the folder a link leads to, and path.resolve() from
// the one the link is in: media/../shot.png is the film's own shot.png to
// launch-film, whichever way media leads. It is judged by that path and opened
// by it, so the file beside the folder media leads to is never read.
test("a name with a .. after a link is judged and opened as the one file its path reads as, with LAUNCH_FILM_CONFINE set and without it", { skip: links || (!available() && "ffmpeg not found") }, async () => {
  const { film, private_, write } = folders();
  fs.mkdirSync(path.join(private_, "sub"));
  fs.symlinkSync("../private/sub", path.join(film, "media"));
  // What the system finds by the name itself.
  assert.equal(fs.realpathSync.native(`${film}/media/../shot.png`), fs.realpathSync.native(path.join(private_, "shot.png")));
  const names = ["brand.json", "track.wav", "shot.png"].map((name) => `media/../${name}`);
  fs.writeFileSync(path.join(film, "brand.json"), JSON.stringify({ name: "film", logos: [{ file: names[2] }] }));
  const film_ = { brand: names[0], music: names[1], clips: [{ kind: "screen", seconds: 2.5, image: names[2] }, { kind: "logo", seconds: 2.5, icon: names[2] }] };
  const width = (file) => probe(file, { picture: true }).width;
  assert.notEqual(width(path.join(film, "shot.png")), width(path.join(private_, "shot.png")));
  fs.appendFileSync(path.join(film, "track.wav"), "the film's own");
  const copy = path.join(tmp(), "copy");
  for (const value of ["1", ""]) {
    await confined(value, () => {
      const loaded = loadFilm(write(film_));
      assert.deepEqual([loaded.problems, loaded.brand.name], [[], "film"]);
      const pictures = [loaded.clips[0].imageFile, loaded.clips[1].iconFile, loaded.brand.logos[0].file];
      assert.deepEqual([loaded.music.track, ...pictures], [path.join(film, "track.wav"), ...pictures.map(() => path.join(film, "shot.png"))]);
      // What is opened, by ffprobe and by launch-film.
      assert.equal(width(pictures[0]), width(path.join(film, "shot.png")));
      for (const file of [loaded.music.track, pictures[0]]) {
        fs.rmSync(copy, { force: true });
        copyRead(file, copy);
        assert.deepEqual(fs.readFileSync(copy), fs.readFileSync(file));
      }
    });
  }
  // With none of that name in the film's folder there is none.
  for (const name of ["brand.json", "track.wav", "shot.png"]) fs.rmSync(path.join(film, name));
  await confined("1", async () => {
    const loaded = loadFilm(write(film_));
    assert.deepEqual(loaded.problems, [`"brand" "${names[0]}" ${NONE("film.json")}, ${RULE}`, `clips[0].image "${names[2]}" ${NONE("film.json")}, ${RULE}`, `clips[1].icon "${names[2]}" ${NONE("film.json")}, ${RULE}`]);
    assert.ok((await checkMusic(loaded)).problems[0].startsWith(`"music" "${names[1]}" ${NONE("film.json")}, ${RULE}`));
  });
});

test("a path that is a share's address is told without the user name and the password typed into it, and any other as it is", () => {
  for (const [given, told] of [
    ["//ann:pw@files.acme.example/films/a.mp4", "//...@files.acme.example/films/a.mp4"],
    ["\\\\ann:p/w@files.acme.example\\films", "\\\\...@files.acme.example\\films"],
    // As the whole path has it off Windows.
    ["/ann:pw@files.acme.example/films", "/...@files.acme.example/films"],
    ...["//files.acme.example/films", "/home/ann/day 1: cut/me@home.mp4", "//C:/films/me@home.mp4", "C:\\films\\me@home.mp4", "ann:notes@home.md"].map((same) => [same, same]),
  ]) assert.equal(saidPath(given), told);
});
