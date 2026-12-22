"use strict";
// The fonts cache, with Google Fonts stood in for by a request of our own
// (web.js get).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const web = require("../src/web");
const { loadFont, cacheDir } = require("../src/fonts");
const { familyName } = require("../src/brand");
const { tmp } = require("./tmp");

const CSS = "/* latin */\n@font-face {\n  font-family: 'Acme Sans';\n  font-weight: 400;\n  src: url(https://fonts.gstatic.com/s/acme.woff2) format('woff2');\n}\n";

// Google's answer to url as web.get gives one: the CSS, or a face's bytes.
const answer = (url, css = CSS) => ({ ok: true, status: 200, url, headers: {}, body: /fonts\.gstatic\.com/.test(url) ? Buffer.from([1, 2, 3]) : Buffer.from(css) });

test("a family is cached whole, and a cached file cut short is fetched again", async () => {
  const saved = [process.env.LAUNCH_FILM_CACHE, web.get];
  process.env.LAUNCH_FILM_CACHE = tmp();
  let fetched = 0;
  web.get = async (url) => {
    fetched++;
    return answer(url);
  };
  try {
    const css = await loadFont("Acme Sans", [400]);
    assert.match(css, /src: url\(data:font\/woff2;base64,AQID\)/);
    // Only the whole file is there: written under a name of its own, then renamed.
    assert.deepEqual(fs.readdirSync(cacheDir()), ["Acme_Sans-400.css"]);
    const file = path.join(cacheDir(), "Acme_Sans-400.css");
    assert.equal(fs.readFileSync(file, "utf8"), css);
    fetched = 0;
    assert.equal(await loadFont("Acme Sans", [400]), css);
    assert.equal(fetched, 0, "a whole file is read from the cache");
    // A file an older release left cut short, killed mid-write.
    fs.writeFileSync(file, css.slice(0, 60));
    assert.equal(await loadFont("Acme Sans", [400]), css);
    assert.ok(fetched > 0, "fetched again");
    assert.equal(fs.readFileSync(file, "utf8"), css);
  } finally {
    if (saved[0] === undefined) delete process.env.LAUNCH_FILM_CACHE;
    else process.env.LAUNCH_FILM_CACHE = saved[0];
    web.get = saved[1];
  }
});

test("a cached family is whole or not there: a write cut off midway leaves nothing a later run would read", async () => {
  const saved = [process.env.LAUNCH_FILM_CACHE, web.get, fs.writeFileSync];
  process.env.LAUNCH_FILM_CACHE = tmp();
  web.get = async (url) => answer(url);
  // As a disk that fills up, or a run killed, while the cache is written.
  fs.writeFileSync = (file, data, ...rest) => {
    saved[2](file, String(data).slice(0, 40), ...rest);
    throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
  };
  try {
    const css = await loadFont("Acme Sans", [400]);
    assert.match(css, /src: url\(data:font\/woff2;base64,AQID\)/, "the run has its font all the same");
    fs.writeFileSync = saved[2];
    assert.deepEqual(fs.readdirSync(cacheDir()), []);
  } finally {
    if (saved[0] === undefined) delete process.env.LAUNCH_FILM_CACHE;
    else process.env.LAUNCH_FILM_CACHE = saved[0];
    web.get = saved[1];
    fs.writeFileSync = saved[2];
  }
});

// Google Fonts answered "Open  Sans", with two spaces, with 400, and that
// noted Open Sans as missing in the cache that every later run shares, so
// every later film, anyone's where launch-film runs for others, drew it in
// a fallback. Google tells names apart by case, as a Mac's file names do
// not. A stand-in Google that has Open Sans, by that name alone.
function google() {
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    if (/fonts\.gstatic\.com/.test(url)) return answer(url);
    const family = new URL(url).searchParams.get("family").split(":")[0];
    if (family !== "Open Sans" || google.down) return { ok: false, status: 400, url, headers: {}, body: Buffer.alloc(0) };
    return answer(url, CSS.replace("Acme Sans", "Open Sans"));
  };
  return { asked, fetch };
}

test("a family's name is asked for and kept in one form, so a name spelt otherwise notes no other family as missing", async () => {
  const saved = [process.env.LAUNCH_FILM_CACHE, web.get];
  process.env.LAUNCH_FILM_CACHE = tmp();
  const { asked, fetch } = google();
  web.get = fetch;
  try {
    assert.match(await loadFont("Open  Sans", [400]), /font-family: 'Open Sans'/);
    assert.ok(asked.every((url) => !/Open\+\+Sans/.test(url)), asked.join("\n"));
    fs.rmSync(path.join(cacheDir(), "Open_Sans-400.css"));
    // Names Google does not have, as it spells them.
    for (const name of ["open sans", "OPEN SANS", "Open Sans Pro"]) assert.equal(await loadFont(name, [400]), "", name);
    assert.match(await loadFont("Open Sans", [400]), /font-family: 'Open Sans'/);
    // On a Mac the names of these notes would be one file but for case.
    const notes = fs.readdirSync(cacheDir()).filter((f) => f.endsWith(".missing")).map((f) => f.toLowerCase());
    assert.equal(new Set(notes).size, 3, notes.join(" "));
    // A brand's typeface is read in that one form too.
    assert.equal(familyName("Open  Sans, sans-serif"), "Open Sans");
  } finally {
    if (saved[0] === undefined) delete process.env.LAUNCH_FILM_CACHE;
    else process.env.LAUNCH_FILM_CACHE = saved[0];
    web.get = saved[1];
  }
});

test("a family noted as missing is asked for again a day later", async () => {
  const saved = [process.env.LAUNCH_FILM_CACHE, web.get];
  process.env.LAUNCH_FILM_CACHE = tmp();
  const { asked, fetch } = google();
  web.get = fetch;
  try {
    // Google refused it once, as a fault of its own can.
    google.down = true;
    assert.equal(await loadFont("Open Sans", [400]), "");
    google.down = false;
    const [note] = fs.readdirSync(cacheDir()).filter((f) => f.endsWith(".missing"));
    asked.length = 0;
    assert.equal(await loadFont("Open Sans", [400]), "", "within the day");
    assert.deepEqual(asked, []);
    const then = (Date.now() - 25 * 60 * 60 * 1000) / 1000;
    fs.utimesSync(path.join(cacheDir(), note), then, then);
    assert.match(await loadFont("Open Sans", [400]), /font-family: 'Open Sans'/);
  } finally {
    google.down = false;
    if (saved[0] === undefined) delete process.env.LAUNCH_FILM_CACHE;
    else process.env.LAUNCH_FILM_CACHE = saved[0];
    web.get = saved[1];
  }
});

// One in /proc, which takes no folder and says it is not there, held the run
// for good (out.js, makeFolder): the process here is killed after 20 s.
test("a cache folder that the system makes nowhere, as one in /proc, is none, at once", { skip: process.platform !== "linux" && "/proc is Linux's" }, () => {
  const script = `process.stdout.write(String(require(${JSON.stringify(path.join(__dirname, "..", "src", "fonts.js"))}).cacheDir()));`;
  const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL", env: { ...process.env, LAUNCH_FILM_CACHE: "/proc/films/cache" } });
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, "null", ""]);
});

// The cache is the run's to keep faces in, not a folder it needs: one that
// cannot be made, as one whose path is past what Linux takes or one under a
// file, or that can and holds no file, as one so long that a file's path in
// it is past that, leaves the run its faces, fetched for it alone, where a
// render and stills drew the system's sans in their place.
test("a cache folder that cannot be made, or in which no file can, leaves the run its faces, fetched for it alone, and says nothing raw", async () => {
  const dir = tmp();
  const file = path.join(dir, "a-file");
  fs.writeFileSync(file, "");
  let deep = dir;
  while (Buffer.byteLength(deep) < 4100) deep = path.join(deep, "c".repeat(200));
  // Its fonts/ takes 4090 bytes as a whole path.
  let full = dir;
  while (Buffer.byteLength(full) < 4090 - "/fonts".length) {
    const left = 4090 - "/fonts".length - Buffer.byteLength(full) - 1;
    full = path.join(full, "f".repeat(left > 250 ? 200 : left));
  }
  const saved = [process.env.LAUNCH_FILM_CACHE, web.get];
  try {
    for (const cache of [deep, path.join(file, "cache"), ...(process.platform === "linux" ? [full] : [])]) {
      process.env.LAUNCH_FILM_CACHE = cache;
      assert.equal(cacheDir(), cache === full ? path.join(full, "fonts") : null, cache.slice(0, 80));
      web.get = async (url) => answer(url);
      assert.match(await loadFont("Acme Sans", [400]), /src: url\(data:font\/woff2;base64,AQID\)/);
      // A family Google does not have, whose note cannot be kept either.
      web.get = async () => ({ ok: false, status: 400, url: "", headers: {}, body: Buffer.from("") });
      assert.equal(await loadFont("No Such Family", [400]), "");
    }
  } finally {
    if (saved[0] === undefined) delete process.env.LAUNCH_FILM_CACHE;
    else process.env.LAUNCH_FILM_CACHE = saved[0];
    web.get = saved[1];
  }
});

// The read of a pipe with nothing writing to it never ends, so the run is a
// process of its own here, given 20 s.
test("a cached family whose name a pipe has, or a file larger than any family is, is fetched, and its file takes the place", { skip: process.platform === "win32" && "no named pipes" }, () => {
  const file = (dir) => path.join(dir, "fonts", "Acme_Sans-400.css");
  const script = `
const web = require(${JSON.stringify(path.join(__dirname, "..", "src", "web.js"))});
web.get = async (url) => ({ ok: true, status: 200, url, headers: {}, body: /gstatic/.test(url) ? Buffer.from([1, 2, 3]) : Buffer.from(${JSON.stringify(CSS)}) });
require(${JSON.stringify(path.join(__dirname, "..", "src", "fonts.js"))}).loadFont("Acme Sans", [400]).then((css) => process.stdout.write(css));
`;
  for (const put of [(at) => assert.equal(spawnSync("mkfifo", [at]).status, 0), (at) => {
    fs.writeFileSync(at, "not the family's }");
    fs.truncateSync(at, 17 * 1024 * 1024);
    fs.appendFileSync(at, "}");
  }]) {
    const dir = tmp();
    fs.mkdirSync(path.dirname(file(dir)));
    put(file(dir));
    const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 20_000, env: { ...process.env, LAUNCH_FILM_CACHE: dir } });
    assert.deepEqual([r.status, r.stderr], [0, ""]);
    assert.match(r.stdout, /src: url\(data:font\/woff2;base64,AQID\)/);
    assert.equal(fs.readFileSync(file(dir), "utf8"), r.stdout);
  }
});
