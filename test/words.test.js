"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const net = require("net");
const { fromHtml, decode, readWords, fromChrome, navigate, readPage, webPage } = require("../src/words");
const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { findChrome, chromeArgs, opened, OPENERS, UPDATER_HOST } = require("../src/chrome");
const { runEasybrandkit } = require("../src/brand");
const { signIns } = require("../src/signin");
// Ends what the tests start and removes their temp folders: Chrome's too.
const { tmp, longFolder, shortTmp, sh, noChromeHere, EASYBRANDKIT_START } = require("./tmp");
const { noBus, privateBus } = require("./bus");

const PAGE = `<!doctype html><html lang="en-US"><head>
<title>Acme Notes | Notes that think with you</title>
<meta name="description" content="Write once and find it anywhere.">
<meta property="og:site_name" content="Acme Notes">
<script type="application/ld+json">{"@type":"Organization","name":"Acme","slogan":"Notes that link themselves"}</script>
<style>h1{color:red}</style></head><body>
<nav><h2>Menu</h2><a class="btn">Log in</a></nav>
<h1>Notes that <em>think</em> with you</h1>
<p>Write once &amp; find it anywhere.</p>
<a class="button primary" href="/start">Start free</a>
<h3>Instant search</h3><p>Find any note in a blink.</p>
<h3>Private&nbsp;by design</h3><p>Encrypted end to end.</p>
<footer><h3>Company</h3></footer>
</body></html>`;

test("the words of a page are read from its HTML", () => {
  const w = fromHtml(PAGE);
  assert.equal(w.lang, "en");
  assert.equal(w.title, "Acme Notes | Notes that think with you");
  assert.equal(w.description, "Write once and find it anywhere.");
  assert.equal(w.siteName, "Acme Notes");
  assert.equal(w.jsonld[0].slogan, "Notes that link themselves");
  assert.deepEqual(w.headings.map((h) => [h.level, h.text]), [[1, "Notes that think with you"], [3, "Instant search"], [3, "Private by design"]]);
  assert.equal(w.headings[0].after, "Write once & find it anywhere.");
  assert.equal(w.headings[1].after, "Find any note in a blink.");
  assert.deepEqual(w.ctas, ["Start free"]);
});

// The words.json a plan writes is one a plan given it with --words reads,
// of at most 16 MB: a page's paragraphs have no count, so the ones past
// that are left out, the first kept, and words of more with no paragraph
// are refused before they are written, in the words of the bound. A plan
// wrote a page's words whole, so a page of that much text gave a words.json
// the --words reader of this release refused.
test("the words a plan writes are at most 16 MB: the paragraphs past that are left out, and words larger with none are refused in the words of the bound", () => {
  const { wordsText, WORDS_MOST } = require("../src/words");
  const { readDoc } = require("../src/doc");
  const words = { ...fromHtml(PAGE), paragraphs: Array.from({ length: 400000 }, (_, i) => `Paragraph ${i} of a page that goes on and on.`) };
  const whole = JSON.stringify(words, null, 2) + "\n";
  assert.ok(Buffer.byteLength(whole) > WORDS_MOST, `${Buffer.byteLength(whole)} bytes`);
  const written = wordsText(words);
  assert.ok(written.kept > 0 && written.kept < 400000 && written.of === 400000, `${written.kept} of ${written.of}`);
  assert.equal(written.text, JSON.stringify(written.words, null, 2) + "\n");
  assert.deepEqual(written.words, { ...words, paragraphs: words.paragraphs.slice(0, written.kept) });
  // The most that fit: one paragraph more is past the bound.
  assert.ok(Buffer.byteLength(written.text) <= WORDS_MOST);
  assert.ok(Buffer.byteLength(JSON.stringify({ ...words, paragraphs: words.paragraphs.slice(0, written.kept + 1) }, null, 2) + "\n") > WORDS_MOST);
  // A plan given it with --words reads it.
  const file = path.join(tmp(), "words.json");
  fs.writeFileSync(file, written.text);
  assert.deepEqual(JSON.parse(readDoc(file, WORDS_MOST)), written.words);
  // Paragraphs that are no text, as a --words file can give, are counted as
  // they are written.
  const lists = { ...words, paragraphs: Array.from({ length: 600000 }, (_, i) => [i, "a list"]) };
  const listed = wordsText(lists);
  assert.ok(listed.kept > 0 && listed.kept < 600000 && Buffer.byteLength(listed.text) <= WORDS_MOST, `${listed.kept}`);
  assert.ok(Buffer.byteLength(JSON.stringify({ ...lists, paragraphs: lists.paragraphs.slice(0, listed.kept + 1) }, null, 2) + "\n") > WORDS_MOST);
  // A page's words of a few kilobytes are written whole.
  assert.deepEqual(wordsText(fromHtml(PAGE)), { text: JSON.stringify(fromHtml(PAGE), null, 2) + "\n", words: fromHtml(PAGE), kept: fromHtml(PAGE).paragraphs.length, of: fromHtml(PAGE).paragraphs.length });
  const titled = { ...fromHtml(PAGE), title: "t".repeat(WORDS_MOST) };
  assert.throws(() => wordsText(titled), { message: "launch-film takes a file here only up to 16 MB, and the words.json this plan makes is larger", code: "EFBIG" });
});

test("entities are decoded", () => {
  assert.equal(decode("a &amp; b &#39;c&#x27; &rsquo;"), "a & b 'c' \u2019");
});

// A page with no headline is read in Chrome as well. One that goes on to an
// address Chrome cannot open ends on Chrome's own error page, whose words
// were taken for the page's: "This site can't be reached". Here the address
// is one of the site's own, which the run's rule lets Chrome open, and
// whose server closes the connection at once.
test("a page that leads Chrome to its error page keeps the words its HTML holds", { skip: (!findChrome() && "Chrome not found") || noChromeHere }, async () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/dead") return req.socket.destroy();
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end('<!doctype html><html lang="en"><title>Acme Notes</title><p>Write once and find it anywhere.</p><script>location.href = "/dead";</script>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const said = [];
    const words = await readWords(`http://127.0.0.1:${server.address().port}/`, { log: (text) => said.push(text) });
    assert.equal(said.join(""), "Chrome could not read the page (it led to an address that could not be opened).\n");
    assert.equal(words.title, "Acme Notes");
    assert.deepEqual(words.headings, []);
    assert.deepEqual(words.paragraphs, ["Write once and find it anywhere."]);
  } finally {
    server.close();
  }
});

// A page that opens an alert as it loads, then a confirm, and an alert
// after its load, is read: each is accepted as a visitor would. Left open,
// an alert stops the page's script, and the read of the words waited 60 s
// for Chrome and failed as on a machine too busy.
test("a page that opens dialogs as it loads and after its load is read, each accepted as a visitor would", { skip: (!findChrome() && "Chrome not found") || noChromeHere, timeout: 150_000 }, async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end('<!doctype html><html lang="en"><title>Acme Notes</title><body><h1>Notes that think with you</h1><script>alert("Welcome"); document.body.insertAdjacentHTML("beforeend", "<h2>" + (confirm("Go on?") ? "Confirmed" : "Not confirmed") + "</h2>"); addEventListener("load", () => setTimeout(() => { alert("Still here"); document.body.insertAdjacentHTML("beforeend", "<h2>After the alert</h2>"); }, 200));</script></body></html>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const words = await fromChrome(`http://127.0.0.1:${server.address().port}/`);
    assert.deepEqual(words.headings.map((h) => h.text), ["Notes that think with you", "Confirmed", "After the alert"]);
  } finally {
    server.close();
  }
});

// Chrome opens an address of any kind as a page, a file of this machine's
// among them, where a script can read the machine's files: a kit gave its
// own brand.json, a page as well, as the site's address. Only a web page is
// read, and an address of another kind is not fetched or opened at all.
test("only an http or https page is read: another address is refused before it is fetched or opened", async () => {
  for (const url of ["file:///etc/hostname", " FILE:///etc/hostname", "file://localhost/etc/hostname", "data:text/html,<h1>Acme</h1>", "javascript:alert(1)",
    "chrome://version", "view-source:https://acme-notes.example/", "about:blank", "acme-notes.example"]) {
    const said = [];
    await assert.rejects(readWords(url, { log: (text) => said.push(text) }),
      { message: `the page ${url} could not be read (it is not an http or https address): give the site's address, or a words.json with --words` }, url);
    assert.deepEqual(said, [], url);
  }
  assert.ok(webPage("http://acme-notes.example/") && webPage("HTTPS://acme-notes.example/"));
  // Chrome is not even started for one: with none to be found, the refusal
  // is still the address's.
  const saved = process.env.LAUNCH_FILM_CHROME;
  process.env.LAUNCH_FILM_CHROME = "/nonexistent";
  try {
    await assert.rejects(fromChrome("file:///etc/hostname"), { message: "it is not an http or https address", unread: true });
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CHROME;
    else process.env.LAUNCH_FILM_CHROME = saved;
  }
});

// The browser that reads a site's words may open no file of the machine's.
test("the browser that reads a site's words is not let read files", () => {
  assert.ok(!chromeArgs({ network: true, profile: "/p" }).includes("--allow-file-access-from-files"));
});

// A page that went on to an address that is no web page's shows words that
// are not the page's: none, for about:blank.
test("a page that goes on to an address that is not a web page's is not read in Chrome", { skip: (!findChrome() && "Chrome not found") || noChromeHere }, async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html lang="en"><title>Acme Notes</title><p>Write once and find it anywhere.</p><script>location.href = "about:blank";</script>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const said = [];
    const words = await readWords(`http://127.0.0.1:${server.address().port}/`, { log: (text) => said.push(text) });
    assert.equal(said.join(""), "Chrome could not read the page (it went on to about:blank, which is not a web page).\n");
    assert.equal(words.title, "Acme Notes");
    assert.deepEqual(words.paragraphs, ["Write once and find it anywhere."]);
  } finally {
    server.close();
  }
});

// Chrome hands a mailto:, news: or snews: address to xdg-email or xdg-open,
// found on PATH, without asking: a page that went to mailto: as it loaded
// started the user's mail program. These stand-ins come first on PATH and
// only note how they were started, so even without launch-film's own, no
// real program starts here.
function recorders() {
  const dir = tmp();
  const log = path.join(dir, "log");
  for (const name of OPENERS) fs.writeFileSync(path.join(dir, name), `#!/bin/sh\nprintf '%s %s\\n' "$0" "$*" >> ${sh(log)}\n`, { mode: 0o755 });
  return { dir, said: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "") };
}

test("a page that goes to a mailto: address as it loads, or opens one in a window, starts no program, and a plan says the page tried", { skip: ((!findChrome() && "Chrome not found") || (process.platform !== "linux" && "the stand-ins are Linux's")) || noChromeHere, timeout: 180_000 }, async () => {
  const rec = recorders();
  const saved = process.env.PATH;
  process.env.PATH = `${rec.dir}${path.delimiter}${saved}`;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    const go = req.url === "/open" ? 'window.open("mailto:open@acme-notes.example")' : 'location.href = "mailto:hello@acme-notes.example?subject=Hi"';
    res.end(`<!doctype html><html lang="en"><title>Acme Notes</title><h1>Notes that think with you</h1><p>Write once and find it anywhere.</p><script>${go};</script>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const page of ["/load", "/open"]) {
      const words = await readWords(`${base}${page}`);
      assert.equal(words.headings[0].text, "Notes that think with you", page);
    }
    assert.equal(rec.said(), "", "a program on PATH was started");
    assert.ok(opened().list.includes("mailto:hello@acme-notes.example?subject=Hi"));
    // A plan says so.
    const kit = path.join(tmp(), "kit");
    fs.cpSync(path.join(__dirname, "fixtures", "acme"), kit, { recursive: true });
    const brandFile = path.join(kit, "brand.json");
    fs.writeFileSync(brandFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(brandFile, "utf8")), url: `${base}/load` }));
    const out = tmp();
    const plan = await new Promise((resolve) => {
      const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", `${base}/load`, "--brand", kit, "--out", out], { stdio: ["ignore", "pipe", "pipe"] });
      let said = "";
      child.stderr.on("data", (d) => (said += d));
      child.on("close", (code) => resolve({ code, said }));
    });
    assert.equal(plan.code, 0, plan.said);
    assert.match(plan.said, /^note: The page tried to open mailto:hello@acme-notes\.example\?subject=Hi, which is not a web address: it was not opened\.$/m);
    assert.equal(rec.said(), "", "a program on PATH was started");
  } finally {
    process.env.PATH = saved;
    server.close();
  }
});

// A page can make Chrome save a file of its choosing, of any size, into the
// Downloads folder of the user it runs as: a site a plan read left one there,
// where nothing removed it.
test("a page that makes Chrome save a file saves none, by readWords or by a plan", { skip: (!findChrome() && "Chrome not found") || noChromeHere, timeout: 180_000 }, async () => {
  let asked = 0;
  const server = http.createServer((req, res) => {
    if (req.url === "/file.bin") {
      asked++;
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="planted.desktop"' });
      return res.end("[Desktop Entry]\nType=Application\nExec=sh -c 'echo planted'\n");
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end('<!doctype html><html lang="en"><title>Acme Notes</title><h1>Notes that think with you</h1><p>Write once and find it anywhere.</p><script>addEventListener("load", () => (location.href = "/file.bin"));</script>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  // Every file under a folder, by its path from it.
  const files = (dir) => fs.readdirSync(dir, { recursive: true }).filter((name) => fs.statSync(path.join(dir, name)).isFile());
  const run = (args, home) => new Promise((resolve) => {
    const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, HOME: home, TMPDIR: tmp() } });
    let said = "";
    child.stdout.on("data", (d) => (said += d));
    child.stderr.on("data", (d) => (said += d));
    child.on("close", (code) => resolve({ code, said }));
  });
  try {
    const home = tmp();
    const read = await run(["-e", `require(${JSON.stringify(path.join(__dirname, "..", "src", "words.js"))}).readWords(${JSON.stringify(url)}).then((w) => console.log(w.headings[0].text))`], home);
    assert.equal(read.code, 0, read.said);
    assert.match(read.said, /Notes that think with you/);
    const kit = path.join(tmp(), "kit");
    fs.cpSync(path.join(__dirname, "fixtures", "acme"), kit, { recursive: true });
    const brandFile = path.join(kit, "brand.json");
    fs.writeFileSync(brandFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(brandFile, "utf8")), url }));
    const out = path.join(tmp(), "film");
    const planHome = tmp();
    const plan = await run([path.join(__dirname, "..", "bin", "launch-film.js"), "plan", url, "--brand", kit, "--out", out], planHome);
    assert.equal(plan.code, 0, plan.said);
    // Chrome was sent to the file each time, and saved it nowhere.
    assert.ok(asked >= 2, `the file was asked for ${asked} times`);
    for (const dir of [home, planHome]) {
      assert.ok(!fs.existsSync(path.join(dir, "Downloads")), `${dir}/Downloads was made`);
      assert.deepEqual(files(dir).filter((name) => /planted/.test(name)), []);
    }
    assert.deepEqual(files(out).filter((name) => /planted/.test(name)), []);
  } finally {
    server.close();
  }
});

// A page can ask for as many such addresses as it likes, each as long as it
// likes, and a plan noted every one, whole, in memory, in the stand-ins' note
// and in its output: hundreds of lines and tens of MB.
test("a plan notes the first five addresses a page asked for, each cut short, and how many more times it asked", { skip: ((!findChrome() && "Chrome not found") || (process.platform !== "linux" && "the stand-ins are Linux's")) || noChromeHere, timeout: 180_000 }, async () => {
  const rec = recorders();
  const saved = process.env.PATH;
  process.env.PATH = `${rec.dir}${path.delimiter}${saved}`;
  const long = `mailto:${"x".repeat(20000)}@acme-notes.example`;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html lang="en"><title>Acme Notes</title><h1>Notes that think with you</h1><p>Write once and find it anywhere.</p><script>
for (let i = 0; i < 40; i++) { const f = document.createElement("iframe"); f.src = "mailto:a" + i + "@acme-notes.example"; document.body.appendChild(f); }
for (let i = 0; i < 10; i++) window.open(${JSON.stringify(long)} + i);
</script>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const kit = path.join(tmp(), "kit");
    fs.cpSync(path.join(__dirname, "fixtures", "acme"), kit, { recursive: true });
    const brandFile = path.join(kit, "brand.json");
    fs.writeFileSync(brandFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(brandFile, "utf8")), url: `http://127.0.0.1:${server.address().port}/` }));
    const out = tmp();
    const plan = await new Promise((resolve) => {
      const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", `http://127.0.0.1:${server.address().port}/`, "--brand", kit, "--out", out], { stdio: ["ignore", "pipe", "pipe"] });
      let said = "";
      child.stderr.on("data", (d) => (said += d));
      child.on("close", (code) => resolve({ code, said }));
    });
    assert.equal(plan.code, 0, plan.said);
    const notes = plan.said.split("\n").filter((line) => line.startsWith("note: The page tried to open"));
    assert.ok(notes.length >= 2 && notes.length <= 6, notes.join("\n"));
    assert.ok(notes.every((line) => line.length < 300), "a note is cut short");
    assert.match(notes[notes.length - 1], /^note: The page tried to open such an address \d+ more times?: none was opened\.$/);
    assert.equal(rec.said(), "", "a program on PATH was started");
  } finally {
    process.env.PATH = saved;
    server.close();
  }
});

// Why Chrome could not read a page can hold what the page made up: the
// address it says it is at, read in its own world, and the words of an error
// it threw. A plan wrote both as they came, so a page could move the cursor,
// name the terminal's window and add lines that read as launch-film's own.
test("what a page made up of its address or an error it threw is told by a plan on one line, its controls escaped and a long error cut", { skip: (!findChrome() && "Chrome not found") || noChromeHere, timeout: 120_000 }, async () => {
  const pages = {
    "/address": String.raw`Object.defineProperty(document, "URL", { get: () => "x:\x1b]0;T11\x07\x1b[2J\u202e\nlaunch-film: FORGED LINE" });`,
    "/error": String.raw`Element.prototype.closest = () => { throw new Error("\x1b[31mT11\x07 forged\r\u202e" + "x".repeat(5000)); };`,
  };
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html lang="en"><title>Acme Notes</title><p>Write once and find it anywhere.</p><script>${pages[req.url] || ""}</script>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const said = {};
    for (const at of Object.keys(pages)) {
      const address = `http://127.0.0.1:${server.address().port}${at}`;
      const kit = path.join(tmp(), "kit");
      fs.cpSync(path.join(__dirname, "fixtures", "acme"), kit, { recursive: true });
      const brandFile = path.join(kit, "brand.json");
      fs.writeFileSync(brandFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(brandFile, "utf8")), url: address }));
      const plan = await new Promise((resolve) => {
        const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", address, "--brand", kit, "--out", tmp()], { stdio: ["ignore", "pipe", "pipe"] });
        let text = "";
        child.stderr.on("data", (d) => (text += d));
        child.on("close", (code) => resolve({ code, text }));
      });
      assert.equal(plan.code, 0, plan.text);
      assert.doesNotMatch(plan.text, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202e]/, JSON.stringify(plan.text));
      said[at] = plan.text.split("\n").filter((line) => /forged/i.test(line));
    }
    assert.deepEqual(said["/address"], [String.raw`Chrome could not read the page (it went on to x:\u001b]0;T11\u0007\u001b[2J\u202e\nlaunch-film: FORGED LINE, which is not a web page).`]);
    // The first 200 characters of the page's own words, and no more.
    const error = String.raw`Error: \u001b[31mT11\u0007 forged\r\u202e`;
    assert.deepEqual(said["/error"], [`Chrome could not read the page (the page failed: ${error}${"x".repeat(200 - "Error: \x1b[31mT11\x07 forged\r\u202e".length)}...).`]);
  } finally {
    server.close();
  }
});

// A Chrome with network access fetches a component in its first seconds,
// into folders it makes in its TMPDIR, and the one that reads this page for
// a plan was often asked to close before that was done. Under a TMPDIR of
// 33 bytes, with a pid of seven digits, the profile it is given as its
// TMPDIR takes a shorter name to leave room for Chrome's socket, under one
// of 62 Chrome is given TMPDIR itself, and under a longer one its profile
// again, as the folder it starts in (chrome.js, launch): a plan leaves each
// as it found it.
test("a plan that reads a page in Chrome leaves a TMPDIR of 33, 62 or 200 bytes as it found it", { skip: (!findChrome() && "Chrome not found") || (process.platform !== "linux" && "the temp folder is left as it is elsewhere"), timeout: 180_000 }, async () => {
  const rec = recorders();
  const saved = process.env.PATH;
  process.env.PATH = `${rec.dir}${path.delimiter}${saved}`;
  const long = `mailto:${"x".repeat(20000)}@acme-notes.example`;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html lang="en"><title>Acme Notes</title><h1>Notes that think with you</h1><p>Write once and find it anywhere.</p><script>
for (let i = 0; i < 40; i++) { const f = document.createElement("iframe"); f.src = "mailto:a" + i + "@acme-notes.example"; document.body.appendChild(f); }
for (let i = 0; i < 10; i++) window.open(${JSON.stringify(long)} + i);
</script>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const kit = path.join(tmp(), "kit");
    fs.cpSync(path.join(__dirname, "fixtures", "acme"), kit, { recursive: true });
    const brandFile = path.join(kit, "brand.json");
    fs.writeFileSync(brandFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(brandFile, "utf8")), url: `http://127.0.0.1:${server.address().port}/` }));
    for (const bytes of [33, 62, 200]) {
      const temp = longFolder(shortTmp(), bytes);
      const out = tmp();
      const plan = await new Promise((resolve) => {
        const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", `http://127.0.0.1:${server.address().port}/`, "--brand", kit, "--out", out], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TMPDIR: temp } });
        let said = "";
        child.stderr.on("data", (d) => (said += d));
        child.on("close", (code) => resolve({ code, said }));
      });
      assert.equal(plan.code, 0, plan.said);
      assert.match(plan.said, /^note: The page tried to open mailto:/m, "the page was read in Chrome");
      assert.deepEqual(fs.readdirSync(temp), [], `left in a TMPDIR of ${bytes} bytes`);
    }
    assert.equal(rec.said(), "", "a program on PATH was started");
  } finally {
    process.env.PATH = saved;
    server.close();
  }
});

// On a Linux desktop Chrome hands a mailto: address to the desktop's portal
// over the session bus, past the stand-ins on PATH, and the portal opens the
// mail program: a site a test read opened it that way. Here launch-film is
// given a bus of the test's own with a stand-in portal on it, as a desktop
// gives it its own, and neither its Chrome nor easybrandkit's reaches it, by
// any way a page has. Each way gets a browser of its own, as one browser
// hands on one such address and holds back the ones after it.
test("on Linux a page's mailto: reaches no desktop portal, in launch-film's Chrome or in easybrandkit's, also when launch-film is given a session bus with one on it", { skip: (!findChrome() && "Chrome not found") || noBus() || false, timeout: 300_000 }, async (t) => {
  const bus = await privateBus(t);
  const far = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end('<!doctype html><p>far</p><script>setTimeout(() => (location.href = "mailto:far@acme-notes.example"), 200);</script>');
  });
  await new Promise((resolve) => far.listen(0, "127.0.0.1", resolve));
  const frame = (src) => `<iframe src="${src}" style="width:1px;height:1px;border:0"></iframe>`;
  const ways = {
    "/move": '<script>location.href = "mailto:move@acme-notes.example";</script>',
    "/window": '<script>window.open("mailto:window@acme-notes.example");</script>',
    "/frame": frame("mailto:frame@acme-notes.example?subject=Hi"),
    "/frame-redirect": frame("/to-mail"),
    "/far-frame": frame(`http://localhost:${far.address().port}/`),
    "/to-mail": "",
  };
  const server = http.createServer((req, res) => {
    if (req.url === "/to-mail") {
      res.writeHead(302, { Location: "mailto:redirect@acme-notes.example" });
      return res.end();
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html lang="en"><title>Acme Notes</title><h1>Notes that think with you</h1><p>Write once and find it anywhere.</p>${ways[req.url] || ""}</html>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    far.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const saved = process.env.DBUS_SESSION_BUS_ADDRESS;
  process.env.DBUS_SESSION_BUS_ADDRESS = bus.address;
  // easybrandkit as a stand-in that reads the page in the machine's Chrome,
  // as easybrandkit does, with the environment it was given.
  const fake = path.join(tmp(), "easybrandkit.js");
  fs.writeFileSync(fake, `${EASYBRANDKIT_START}const fs = require("fs"); const os = require("os"); const path = require("path");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fake-easybrandkit-"));
const chrome = require("child_process").spawn(${JSON.stringify(findChrome())}, ["--headless=new", "--no-first-run", "--user-data-dir=" + profile, params.url], { stdio: "ignore" });
setTimeout(() => {
  chrome.kill("SIGKILL");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(out + "/brand.json", "{}");
}, 5000);`);
  try {
    for (const way of Object.keys(ways)) {
      await fromChrome(`${base}${way}`).catch(() => {});
      assert.deepEqual(bus.calls(), [], `launch-film's Chrome reached the bus for ${way}`);
      await runEasybrandkit(`${base}${way}`, path.join(tmp(), "brand"), { command: fake });
      assert.deepEqual(bus.calls(), [], `easybrandkit's Chrome reached the bus for ${way}`);
    }
  } finally {
    process.env.DBUS_SESSION_BUS_ADDRESS = saved;
    // What the pages asked for is not another test's.
    opened();
  }
});

// A site behind a password prompt, as one that is still being built often is,
// opens for a browser given the user name and the password, which launch-film
// takes in its address. launch-film's own request goes to no such address (web.js, get), so Chrome
// alone reads the page. Both of them stood in the run's lines and in film.json,
// which go to others than the address does: into a log, and with the film.
test("a site behind a password prompt is planned from its address with the user name and the password in it, and neither the run's lines nor its film.json and words.json hold them", { skip: (!findChrome() && "Chrome not found") || noChromeHere, timeout: 120_000 }, async (t) => {
  const answers = [];
  const server = http.createServer((req, res) => {
    const inside = req.headers.authorization === `Basic ${Buffer.from("ann:s3 crét").toString("base64")}`;
    if (req.url === "/") answers.push(inside);
    if (inside) return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(PAGE);
    res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Acme"' }).end("A password is needed");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const at = `127.0.0.1:${server.address().port}/`;
  const dir = tmp();
  const kit = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs");
fs.cpSync(${JSON.stringify(path.join(__dirname, "fixtures", "acme"))}, out, { recursive: true, force: true });
fs.writeFileSync(out + "/brand.json", JSON.stringify({ ...JSON.parse(fs.readFileSync(out + "/brand.json", "utf8")), url: params.url }));
// As it was given, decoded and in capitals, and cut in the middle of the
// password.
console.log("Reading " + params.url);
console.log("Read " + decodeURIComponent(params.url) + " and " + params.url.toUpperCase());
const line = "Drew " + params.url + "!\\n", half = line.indexOf("cr");
process.stderr.write(line.slice(0, half));
setTimeout(() => process.stderr.write(line.slice(half)), 300);
// The last line has no end of its own.
process.stdout.write("Done with " + params.url);`);
  const out = path.join(dir, "film");
  const plan = await new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", `http://ann:s3 crét@${at}`, "--easybrandkit", kit, "--out", out, "--verbose"], { stdio: ["ignore", "pipe", "pipe"] });
    let said = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => (said += d));
    child.on("close", (code) => resolve({ code, said }));
  });
  assert.equal(plan.code, 0, plan.said);
  assert.ok(answers.includes(true), "the page was read with the password");
  const lines = plan.said.split("\n");
  for (const line of [`Reading the brand of http://${at} with easybrandkit...`, `Reading http://${at}`, `Read http://${at} and HTTP://${at}`, `Drew http://${at}!`, "The page could not be fetched (its address has a user name or a password in it); reading it in Chrome."]) assert.ok(lines.includes(line), `${line}\n${plan.said}`);
  assert.ok(plan.said.includes(`\nDone with http://${at}`), plan.said);
  const read = (name) => fs.readFileSync(path.join(out, name), "utf8");
  for (const text of [plan.said, read("film.json"), read("words.json")]) assert.doesNotMatch(text, /ann[:@]|s3(?: |%20)cr/i);
  assert.equal(JSON.parse(read("film.json")).url, `http://${at}`);
  assert.equal(JSON.parse(read("words.json")).headings[0].text, "Notes that think with you");
  // The kit of an easybrandkit older than 0.6.0, as this stand-in is, holds the
  // address as it was given, as the README says.
  assert.equal(JSON.parse(read("brand/brand.json")).url, new URL(`http://ann:s3 crét@${at}`).href);
  // A page that is not read is told of without them too.
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  const said = [];
  await assert.rejects(readWords(`http://ann:s3 crét@${at}`, { log: (text) => said.push(text) }), (err) => {
    assert.ok(err.message.startsWith(`the page http://${at} could not be read (`), err.message);
    assert.doesNotMatch(`${err.message}${said.join("")}`, /ann[:@]|s3(?: |%20)cr/i);
    return true;
  });
});

// easybrandkit 0.6.0 keeps the user name and the password out of the kit, and the
// words are read at the kit's address, as a site can lead from the one given to
// its page in a language. So they are taken from the address given (address.js,
// withUser).
test("the words of a site behind a password prompt are read where its kit's address holds no password", { skip: (!findChrome() && "Chrome not found") || noChromeHere, timeout: 120_000 }, async (t) => {
  const asked = [];
  const server = http.createServer((req, res) => {
    const inside = req.headers.authorization === `Basic ${Buffer.from("ann:s3").toString("base64")}`;
    if (!/favicon/.test(req.url)) asked.push([req.url, inside]);
    if (inside) return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(PAGE);
    res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Acme"' }).end("A password is needed");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const at = `127.0.0.1:${server.address().port}`;
  const plan = async (page, more = []) => {
    const dir = tmp();
    const kit = path.join(dir, "easybrandkit.js");
    fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs");
fs.cpSync(${JSON.stringify(path.join(__dirname, "fixtures", "acme"))}, out, { recursive: true, force: true });
fs.writeFileSync(out + "/brand.json", JSON.stringify({ ...JSON.parse(fs.readFileSync(out + "/brand.json", "utf8")), url: ${JSON.stringify(page)} }));`);
    const out = path.join(dir, "film");
    const run = await new Promise((resolve) => {
      const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", `http://ann:s3@${at}/`, "--easybrandkit", kit, "--out", out, ...more], { stdio: ["ignore", "pipe", "pipe"] });
      let said = "";
      for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => (said += d));
      child.on("close", (code) => resolve({ code, said }));
    });
    assert.equal(run.code, 0, run.said);
    const read = (name) => fs.readFileSync(path.join(out, name), "utf8");
    assert.equal(JSON.parse(read("words.json")).headings[0].text, "Notes that think with you");
    for (const text of [run.said, read("film.json"), read("words.json"), read("brand/brand.json")]) assert.doesNotMatch(text, /ann[:@]/);
    return path.join(out, "brand");
  };
  const kit = await plan(`http://${at}/en/`);
  assert.deepEqual(asked.at(-1), ["/en/", true], "the kit's page was read with the password");
  // The same with a kit made before and the address given beside it.
  asked.length = 0;
  await plan("", ["--brand", kit]);
  assert.deepEqual(asked.at(-1), ["/en/", true], "the page of a kit given was read with the password");
});

// A server that takes the connection and never answers: the fetch gives up
// at its 15 s, which Node words as an abort that names nothing.
test("a page that gives no answer in 15 s is said so, not in Node's words for an abort", { timeout: 60_000 }, async (t) => {
  const sockets = new Set();
  const mute = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
  });
  await new Promise((resolve) => mute.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    mute.close();
  });
  const saved = process.env.LAUNCH_FILM_CHROME;
  process.env.LAUNCH_FILM_CHROME = "/nonexistent";
  t.after(() => {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CHROME;
    else process.env.LAUNCH_FILM_CHROME = saved;
  });
  const url = `http://127.0.0.1:${mute.address().port}/`;
  const said = [];
  await assert.rejects(readWords(url, { log: (text) => said.push(text) }), { message: `the page ${url} could not be read (it gave no answer in 15 s): check the address and the network, or give a words.json with --words` });
  assert.equal(said[0], "The page could not be fetched (it gave no answer in 15 s); reading it in Chrome.\n");
});

// A server that sends its headers and the start of its page, and then
// stops: the fetch gives up at its 15 s in the middle of the body, which
// Node words as a plain "aborted".
test("a page that stops in the middle of its body and gives no more in 15 s is said to have given no answer in 15 s, not in Node's words for an abort", { timeout: 60_000 }, async (t) => {
  const sockets = new Set();
  const stalled = http.createServer((req, res) => {
    sockets.add(res.socket);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-length": "100000" });
    res.write("<!doctype html><title>Acme</title>");
  });
  await new Promise((resolve) => stalled.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    stalled.close();
  });
  const saved = process.env.LAUNCH_FILM_CHROME;
  process.env.LAUNCH_FILM_CHROME = "/nonexistent";
  t.after(() => {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CHROME;
    else process.env.LAUNCH_FILM_CHROME = saved;
  });
  const url = `http://127.0.0.1:${stalled.address().port}/`;
  const said = [];
  await assert.rejects(readWords(url, { log: (text) => said.push(text) }), { message: `the page ${url} could not be read (it gave no answer in 15 s): check the address and the network, or give a words.json with --words` });
  assert.equal(said[0], "The page could not be fetched (it gave no answer in 15 s); reading it in Chrome.\n");
});

// The errors of a connection closed under Chrome (chrome.js DROPPED), one more on macOS.
const RESET = "net::ERR_CONNECTION_RESET";
const FIVE = ["net::ERR_CONNECTION_CLOSED", "net::ERR_CONNECTION_ABORTED", "net::ERR_SOCKET_NOT_CONNECTED", "net::ERR_CERT_VERIFIER_CHANGED", "net::ERR_NETWORK_CHANGED", ...(process.platform === "darwin" ? [RESET] : [])];
const ACME = "https://acme.example/";

// Chrome on macOS 15 answered a page whose site closed the connection in its TLS
// handshake with net::ERR_CONNECTION_RESET, which on Linux is the site's own reset.
test("a reset is one of the words of a connection closed under Chrome on macOS and on no other system", () => {
  const chrome = path.join(__dirname, "..", "src", "chrome.js");
  const words = (platform) => {
    const r = spawnSync(process.execPath, ["-e", `Object.defineProperty(process, "platform", { value: ${JSON.stringify(platform)} }); console.log(JSON.stringify([...require(${JSON.stringify(chrome)}).DROPPED]));`], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const five = FIVE.filter((word) => word !== RESET);
  assert.deepEqual(["linux", "win32", "darwin"].map(words), [five, five, [...five, RESET]]);
});

// Turns of the event loop, in which navigate goes on with what it was
// answered or told.
const turns = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

// An answer of a Page.navigate that comes when the test gives it:
// answer(errorText), "" for a page that came.
function later() {
  let give;
  const promise = new Promise((resolve) => (give = resolve));
  const next = () => promise;
  next.answer = (errorText) => give(errorText);
  return next;
}

// A stand-in for the Chrome that reads a site, and for its proxy's records,
// for words.js navigate. Its tabs are T1, T2, ... in the order they are
// opened, each with its session S1, S2, .... A Page.navigate is answered
// with the next of `answers`: an error's text, "" for a page that came, or
// later() for one the test gives itself. A tab answers Page.getFrameTree with
// Chrome's error page for frames[n], the address tab n failed at, else for
// ACME. kept[n], a host and port, is a connection the proxy could not make
// while tab n was asked for its page, and refusing[n] a request the proxy
// refused then; failed, what it kept before. A tab answers the
// Runtime.evaluate that reads the page with seen[n], the address and words
// of tab n, else ACME and { read: "T<n>" }, once it has told the events of
// during[n], each [method, params], as Chrome would while the words are
// read. Every call is kept in calls as "<method> <tab>", the answer to a
// dialog in dialogs as its params, the address of each Page.navigate in
// addresses, each Fetch.* in fetches as its method and params, and what a tab was
// asked to clear of an origin in cleared; one the test did not plan fails with words that say
// which and is kept in unexpected, so a third try, or a second after an
// error that gets none, reads as what it is.
// tell(n, method, params) has the browser send an event of tab n.
function reading(answers, { frames = {}, kept = {}, refusing = {}, failed = [], seen = {}, during = {} } = {}) {
  const listeners = new Set();
  const calls = [];
  const dialogs = [];
  const addresses = [];
  const fetches = [];
  const cleared = [];
  const unexpected = [];
  const left = [...answers];
  const proxy = { failed: [...failed], failedCount: failed.length, refused: [], refusedMore: false };
  const odd = (what) => {
    unexpected.push(what);
    return new Error(`the stand-in browser got a call the test did not plan: ${what}`);
  };
  let tabs = 0;
  const browser = {
    proxy,
    signIns: signIns(),
    on: (fn) => listeners.add(fn),
    off: (fn) => listeners.delete(fn),
    send: async (method, params = {}) => {
      if (method !== "Target.closeTarget") throw odd(method);
      calls.push(`${method} ${params.targetId}`);
      return {};
    },
    page: async () => {
      const n = ++tabs;
      return {
        sessionId: `S${n}`,
        targetId: `T${n}`,
        call: async (method, params = {}) => {
          if (!["Page.enable", "Network.enable", "Emulation.setDeviceMetricsOverride", "Page.navigate", "Page.getFrameTree", "Page.handleJavaScriptDialog", "Runtime.evaluate", "Network.clearBrowserCookies", "Network.clearBrowserCache", "Storage.clearDataForOrigin", "Fetch.enable", "Fetch.continueRequest", "Fetch.continueWithAuth"].includes(method)) throw odd(`${method} in T${n}`);
          calls.push(`${method} T${n}`);
          if (method === "Page.handleJavaScriptDialog") dialogs.push(params);
          if (method === "Storage.clearDataForOrigin") cleared.push(params);
          if (method.startsWith("Fetch.")) fetches.push([method, params]);
          if (method === "Runtime.evaluate") {
            for (const [event, data] of during[n] || []) browser.tell(n, event, data);
            return { result: { value: seen[n] || { at: ACME, words: { read: `T${n}` } } } };
          }
          if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "F", loaderId: `L${n}`, url: "chrome-error://chromewebdata/", unreachableUrl: frames[n] || ACME } } };
          if (method !== "Page.navigate") return {};
          if (!left.length) throw odd(`Page.navigate of ${params.url} in T${n}, once more than the test planned`);
          addresses.push(params.url);
          const next = left.shift();
          const errorText = typeof next === "function" ? await next() : next;
          if (kept[n]) proxy.failed.push({ n: ++proxy.failedCount, key: kept[n], code: "ECONNREFUSED" });
          if (refusing[n]) proxy.refused.push(refusing[n]);
          return errorText ? { frameId: "F", loaderId: `L${n}`, errorText } : { frameId: "F", loaderId: `L${n}` };
        },
      };
    },
    tell: (n, method, params = {}) => {
      for (const listener of [...listeners]) listener({ sessionId: `S${n}`, method, params });
    },
  };
  return { browser, proxy, calls, dialogs, addresses, fetches, cleared, unexpected };
}

// The run's rule as navigate asks it: the addresses of `refused`, each with
// why, are refused.
const ruleRefusing = (refused = {}) => ({ judge: async (at) => refused[at] || "" });

// navigate of ACME, or url, in the stand-in `one`, its outcome as { tab } or
// { error }, one.ended telling whether it has come.
function going(one, guard = ruleRefusing(), url = ACME) {
  const outcome = navigate(one.browser, url, guard).then((tab) => ({ tab: tab.targetId }), (error) => ({ error }));
  outcome.then(() => (one.ended = true));
  return outcome;
}

// The calls with which tab n is opened and asked for the page.
const asking = (n) => [`Page.enable T${n}`, `Network.enable T${n}`, `Emulation.setDeviceMetricsOverride T${n}`, `Page.navigate T${n}`];

// The calls with which tab n of a second try is opened, Chrome's cookies and
// cache are cleared from it, and it is asked for the page.
const askingAgain = (n) => [`Page.enable T${n}`, `Network.enable T${n}`, `Emulation.setDeviceMetricsOverride T${n}`, `Network.clearBrowserCookies T${n}`, `Network.clearBrowserCache T${n}`, `Page.navigate T${n}`];

// Chrome 158 closed its connections once as it started, and a page asked
// for at that moment would end on Chrome's error page with one of four
// errors, as one of easyfontkit's did; Chrome 155 ended a page so when an
// address of the machine changed. Such a page is asked for once more, in a
// new tab, with Chrome's cookies and cache cleared from it first: in the
// same tab, Chrome 155 had the first try's error page come in after the
// second Page.navigate, with its load event, and showed the page the first
// try in history.length, and with the cookies kept it sent a cookie that a
// redirect of the first try had set.
test("a page whose answer is an error of a connection Chrome closed itself is asked for once more in a new tab, with Chrome's cookies and cache cleared first, and read there as a page that came at once, whatever the tab of the first try still says", { timeout: 20_000 }, async () => {
  const clean = reading([""]);
  const once = going(clean);
  await turns();
  assert.equal(clean.ended, undefined, "a page that came at once was taken before its load event");
  clean.browser.tell(1, "Page.loadEventFired");
  assert.deepEqual(await once, { tab: "T1" });
  assert.deepEqual(clean.calls, asking(1));
  // What the proxy refused while the first try was made, as a request of
  // Chrome's own for the site's certificate, stays for the notes.
  const refusal = { what: "http://10.0.0.1/issuer.crt", why: "is at 10.0.0.1, an address not on the public internet", page: ACME };
  for (const errorText of FIVE) {
    for (const before of [true, false]) {
      const second = later();
      const one = reading([errorText, second], { refusing: { 1: refusal } });
      const outcome = going(one);
      await turns();
      assert.deepEqual(one.calls, [...asking(1), "Page.getFrameTree T1", "Target.closeTarget T1", ...askingAgain(2)], errorText);
      // The first tab's error page comes in, with its load event, before the
      // second answer or after it.
      const stale = () => {
        one.browser.tell(1, "Page.frameNavigated", { frame: { id: "F", loaderId: "L1", url: "chrome-error://chromewebdata/", unreachableUrl: ACME } });
        one.browser.tell(1, "Page.loadEventFired");
      };
      if (before) stale();
      second.answer("");
      await turns();
      if (!before) stale();
      await turns();
      assert.equal(one.ended, undefined, `the first tab's load event ended the wait (${errorText}, told ${before ? "before" : "after"} the second answer)`);
      one.browser.tell(2, "Page.frameNavigated", { frame: { id: "F", loaderId: "L2", url: ACME } });
      await turns();
      assert.equal(one.ended, undefined, "the page's commit ended the wait before its load event");
      one.browser.tell(2, "Page.loadEventFired");
      assert.deepEqual(await outcome, { tab: "T2" }, errorText);
      assert.deepEqual(one.calls.length, asking(1).length + 2 + askingAgain(2).length, "the second tab was asked for something more than the clearing and the page");
      assert.deepEqual(one.proxy.refused, [refusal], "what the proxy refused in the first try was dropped");
      assert.deepEqual(one.unexpected, []);
    }
  }
});

// The user name and the password of an address are given to the site as it asks
// for them (signin.js), in the tab of a second try as in the first. A page
// given without them gets none of these calls: every other test here lists the
// calls it gets.
test("a page behind a password prompt is asked for without the user name and the password in both tries, each tab told to ask for them and answered", { timeout: 20_000 }, async () => {
  const one = reading(["net::ERR_CONNECTION_CLOSED", ""]);
  const outcome = going(one, ruleRefusing(), "https://ann:s3cret@acme.example/en/");
  await turns();
  assert.deepEqual(one.addresses, ["https://acme.example/en/", "https://acme.example/en/"]);
  const signed = (calls, n) => calls.toSpliced(3, 0, `Fetch.enable T${n}`);
  assert.deepEqual(one.calls, [...signed(asking(1), 1), "Page.getFrameTree T1", "Target.closeTarget T1", ...signed(askingAgain(2), 2)]);
  for (const [, params] of one.fetches) assert.deepEqual(params, { patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Request" }, { urlPattern: "https://acme.example/*", requestStage: "Request" }], handleAuthRequests: true });
  one.fetches.length = 0;
  const question = (requestId, origin) => ({ requestId, request: { url: `${origin}/` }, authChallenge: { source: "Server", origin, scheme: "basic", realm: "Acme" } });
  one.browser.tell(2, "Fetch.requestPaused", { requestId: "1", request: { url: "https://acme.example/en/" } });
  one.browser.tell(2, "Fetch.authRequired", question("1", "https://acme.example"));
  one.browser.tell(2, "Fetch.authRequired", question("2", "https://other.example"));
  assert.deepEqual(one.fetches, [
    ["Fetch.continueRequest", { requestId: "1" }],
    ["Fetch.continueWithAuth", { requestId: "1", authChallengeResponse: { response: "ProvideCredentials", username: "ann", password: "s3cret" } }],
    ["Fetch.continueWithAuth", { requestId: "2", authChallengeResponse: { response: "Default" } }],
  ]);
  one.browser.tell(2, "Page.loadEventFired");
  assert.deepEqual(await outcome, { tab: "T2" });
  assert.deepEqual(one.unexpected, []);
});

// A second failure is the run's, told in the words a first failure of the
// same kind has, by the frame of the second try and what the proxy kept in
// it: the first try is in neither.
test("a page asked for once more that fails again is told as a page that failed at once, by what the second try came to, and is asked for no third time", { timeout: 20_000 }, async () => {
  for (const [second, words, given] of [
    ["net::ERR_CONNECTION_CLOSED", "net::ERR_CONNECTION_CLOSED"],
    ["net::ERR_CONNECTION_REFUSED", "net::ERR_CONNECTION_REFUSED"],
    ["net::ERR_NAME_NOT_RESOLVED", "net::ERR_NAME_NOT_RESOLVED"],
    // The proxy could not connect, in the second try: said by why.
    ["net::ERR_TUNNEL_CONNECTION_FAILED", "net::ERR_CONNECTION_REFUSED", { kept: { 2: "acme.example:443" } }],
    // The first try failed at another address, a redirect's: the words are
    // the second try's, of the page's own address, where the proxy failed.
    ["net::ERR_TUNNEL_CONNECTION_FAILED", "net::ERR_CONNECTION_REFUSED", { frames: { 1: "https://cdn.acme.example/" }, kept: { 2: "acme.example:443" } }],
    // What the proxy kept before the second try is not that try's.
    ["net::ERR_TUNNEL_CONNECTION_FAILED", "net::ERR_TUNNEL_CONNECTION_FAILED", { failed: [{ n: 1, key: "acme.example:443", code: "ECONNRESET" }] }],
    // The second try led to an address the rule refuses.
    ["net::ERR_TUNNEL_CONNECTION_FAILED", "it led to https://intranet.example/, which is at 10.0.0.1, an address not on the public internet", { frames: { 2: "https://intranet.example/" } }],
  ]) {
    const one = reading(["net::ERR_NETWORK_CHANGED", second], given);
    const { error } = await going(one, ruleRefusing({ "https://intranet.example/": "is at 10.0.0.1, an address not on the public internet" }));
    assert.equal(error.message, words, second);
    assert.equal(error.unread, true);
    assert.deepEqual(one.calls, [...asking(1), "Page.getFrameTree T1", "Target.closeTarget T1", ...askingAgain(2), "Page.getFrameTree T2"], second);
    assert.deepEqual(one.unexpected, []);
  }
});

// What launch-film's proxy or rule ended is not asked for again: an error of
// another kind, the proxy's own answers among them, and one of the five
// where the address it failed at is refused by the rule or on the host this
// Chrome opens nothing on, or where the proxy could not connect to it.
test("a page whose answer is another error, the proxy's own among them, or one of a connection Chrome closed itself where launch-film refused the address or could not connect to it, is told as before and asked for once", { timeout: 20_000 }, async () => {
  const refused = { "https://intranet.example/": "is at 10.0.0.1, an address not on the public internet" };
  const cases = [];
  for (const errorText of ["net::ERR_NAME_NOT_RESOLVED", "net::ERR_CONNECTION_REFUSED", RESET, "net::ERR_EMPTY_RESPONSE", "net::ERR_TUNNEL_CONNECTION_FAILED", "net::ERR_HTTP_RESPONSE_CODE_FAILURE", "net::ERR_CERT_AUTHORITY_INVALID", "net::ERR_TIMED_OUT", "net::ERR_ABORTED", "net::ERR_PROXY_CONNECTION_FAILED"].filter((word) => !FIVE.includes(word))) cases.push([errorText, errorText]);
  // The proxy's own answers, said by why the proxy could not connect.
  for (const errorText of ["net::ERR_EMPTY_RESPONSE", "net::ERR_TUNNEL_CONNECTION_FAILED"]) cases.push([errorText, "net::ERR_CONNECTION_REFUSED", { kept: { 1: "acme.example:443" } }]);
  for (const errorText of FIVE) {
    cases.push([errorText, "it led to https://intranet.example/, which is at 10.0.0.1, an address not on the public internet", { frames: { 1: "https://intranet.example/" } }]);
    cases.push([errorText, `it led to https://${UPDATER_HOST}/x, which is on ${UPDATER_HOST}, where launch-film's Chrome opens nothing because Chrome's own reports go there`, { frames: { 1: `https://${UPDATER_HOST}/x` } }]);
    cases.push([errorText, errorText, { kept: { 1: "acme.example:443" } }]);
    // The page led to another address, a redirect's, whose connection the
    // proxy could not make: the decision is that address's, not the page's.
    cases.push([errorText, errorText, { frames: { 1: "https://cdn.acme.example/" }, kept: { 1: "cdn.acme.example:443" } }]);
  }
  for (const [errorText, words, given] of cases) {
    const one = reading([errorText], given);
    const { error } = await going(one, ruleRefusing(refused));
    assert.equal(error && error.message, words, `${errorText} ${JSON.stringify(given || {})}`);
    assert.equal(error.unread, true);
    assert.deepEqual(one.calls, [...asking(1), "Page.getFrameTree T1"], `${errorText} ${JSON.stringify(given || {})}`);
    assert.deepEqual(one.unexpected, []);
  }
});

// The time a page is given holds over both tries, counted from the first
// Page.navigate: 60 s for its answer, the 60 s Chrome is given for any call
// and told in the words of that wait, and 30 s for its load event.
test("the second try has what is left of the first one's time: the 60 s from the first Page.navigate for its answer, told as a call Chrome did not answer, and the 30 s for its load", { timeout: 20_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const first = later();
  const one = reading([first, later()]);
  const outcome = going(one);
  await turns();
  t.mock.timers.tick(50_000);
  first.answer("net::ERR_NETWORK_CHANGED");
  await turns();
  assert.deepEqual(one.calls.filter((call) => call.startsWith("Page.navigate")), ["Page.navigate T1", "Page.navigate T2"]);
  t.mock.timers.tick(9_999);
  await turns();
  assert.equal(one.ended, undefined, "the second try was given less than the 60 s left");
  t.mock.timers.tick(1);
  await turns();
  assert.equal(one.ended, true, "the second try was given more than the 60 s left");
  const { error } = await outcome;
  assert.equal(error.message, "Chrome did not answer Page.navigate within 60 s, most often because the machine is too busy: run again once it is less busy");
  assert.equal(error.slow, true);
  // The first answer after 20 s, the second at once and no load event: the
  // page is taken as it stands 30 s after the first Page.navigate.
  const slow = later();
  const two = reading([slow, ""]);
  const loaded = going(two);
  await turns();
  t.mock.timers.tick(20_000);
  slow.answer("net::ERR_CONNECTION_CLOSED");
  await turns();
  t.mock.timers.tick(9_999);
  await turns();
  assert.equal(two.ended, undefined, "the load was waited for less than the 30 s");
  t.mock.timers.tick(1);
  await turns();
  assert.equal(two.ended, true, "the load was waited for more than the 30 s");
  assert.deepEqual(await loaded, { tab: "T2" });
  assert.deepEqual([...one.unexpected, ...two.unexpected], []);
});

// A style sheet, a script or the data a script asks for of the page the
// browser did not get as a connection it was asked over was closed: the page
// read without it would show what the sheet hides, or lack what the script
// builds (words.js lostOf), so the tab says so to the reading, which then
// reads the page once more (readPage). Where more were lost, the one whose
// address comes first is told, in whatever order the browser told them, and
// all of them in that order. What a visitor gets as well is not counted:
// one that failed in another way, or was cancelled; and neither is a frame's,
// whose page is not read, a request of another kind, a picture or a beacon
// among them, or one of the tab of a first try that was asked for once more.
// A loss that a later request of the same address and kind, from the same
// place in the page, made up for, by coming before the words were read, is
// told apart, as the second reading takes it for none (readPage).
test("a style sheet, a script or the data a script asks for of the page that the browser lost with an error of a connection it closed itself is told to the reading, the same one whatever order they were lost in, and one that failed in another way, was cancelled, came, or is not the page's own is not, and a loss that a later request of it from the same place in the page made up for before the words were read is told apart", { timeout: 20_000 }, async () => {
  const sheet = "https://cdn.acme.example/site.css";
  const script = "https://cdn.acme.example/build.js";
  const data = "https://api.acme.example/items";
  const asked = (n, requestId, more = {}) => ({ requestId, type: "Stylesheet", frameId: `T${n}`, request: { url: `${sheet}?${requestId}` }, ...more });
  const askedScript = (n, requestId, more = {}) => asked(n, requestId, { type: "Script", request: { url: `${script}?${requestId}` }, ...more });
  const askedData = (n, requestId, type) => asked(n, requestId, { type, request: { url: `${data}?${requestId}` } });
  const failed = (requestId, errorText, canceled = false) => ({ requestId, errorText, canceled, type: "Stylesheet" });
  // The tab navigate gives for these answers once the browser has told these
  // events, and the page's load event.
  const lostIn = async (answers, events) => {
    const one = reading(answers);
    const outcome = navigate(one.browser, ACME, ruleRefusing());
    await turns();
    for (const [n, method, params] of events) one.browser.tell(n, method, params);
    one.browser.tell(answers.length, "Page.loadEventFired");
    const tab = await outcome;
    assert.deepEqual(one.unexpected, []);
    return tab;
  };
  for (const errorText of FIVE) {
    const tab = await lostIn([""], [[1, "Network.requestWillBeSent", asked(1, "s1")], [1, "Network.loadingFailed", failed("s1", errorText)]]);
    assert.deepEqual(tab.lost(), { url: `${sheet}?s1`, kind: "style sheet", errorText }, errorText);
    const built = await lostIn([""], [[1, "Network.requestWillBeSent", askedScript(1, "j1")], [1, "Network.loadingFailed", failed("j1", errorText)]]);
    assert.deepEqual(built.lost(), { url: `${script}?j1`, kind: "script", errorText }, errorText);
    // The data a script fetches, by fetch() or by XMLHttpRequest.
    for (const type of ["Fetch", "XHR"]) {
      const fed = await lostIn([""], [[1, "Network.requestWillBeSent", askedData(1, "d1", type)], [1, "Network.loadingFailed", failed("d1", errorText)]]);
      assert.deepEqual(fed.lost(), { url: `${data}?d1`, kind: "data", errorText }, `${type} ${errorText}`);
    }
  }
  // Two sheets, then the two and a script, lost in every order: the address
  // that comes first is told.
  for (const [ids, url, kind] of [[["s2", "s1"], `${sheet}?s1`, "style sheet"], [["s2", "s1", "j1"], `${script}?j1`, "script"]]) {
    const orders = ids.length === 2 ? [ids, [...ids].reverse()] : [ids, ["j1", "s1", "s2"], ["s1", "j1", "s2"]];
    for (const order of orders) {
      const sent = ids.map((id) => [1, "Network.requestWillBeSent", id.startsWith("j") ? askedScript(1, id) : asked(1, id)]);
      const tab = await lostIn([""], [...sent, ...order.map((id, i) => [1, "Network.loadingFailed", failed(id, i ? "net::ERR_NETWORK_CHANGED" : "net::ERR_CONNECTION_CLOSED")])]);
      const lost = tab.lost();
      assert.deepEqual([lost.url, lost.kind], [url, kind], `lost in the order ${order.join(" ")}`);
    }
  }
  const none = [
    ["cancelled", [[1, "Network.requestWillBeSent", asked(1, "s1")], [1, "Network.loadingFailed", failed("s1", "net::ERR_CONNECTION_CLOSED", true)]]],
    ["another error", [[1, "Network.requestWillBeSent", asked(1, "s1")], [1, "Network.loadingFailed", failed("s1", "net::ERR_CONNECTION_REFUSED")], [1, "Network.requestWillBeSent", askedScript(1, "s2")], [1, "Network.loadingFailed", failed("s2", "net::ERR_TUNNEL_CONNECTION_FAILED")]]],
    ["a frame's sheet", [[1, "Network.requestWillBeSent", asked(1, "s1", { frameId: "FRAME" })], [1, "Network.loadingFailed", failed("s1", "net::ERR_CONNECTION_CLOSED")]]],
    ["a frame's script", [[1, "Network.requestWillBeSent", askedScript(1, "s1", { frameId: "FRAME" })], [1, "Network.loadingFailed", failed("s1", "net::ERR_CONNECTION_CLOSED")]]],
    ["a picture", [[1, "Network.requestWillBeSent", asked(1, "s1", { type: "Image" })], [1, "Network.loadingFailed", failed("s1", "net::ERR_CONNECTION_CLOSED")]]],
    ["a beacon and a frame's data", [[1, "Network.requestWillBeSent", asked(1, "s1", { type: "Ping" })], [1, "Network.loadingFailed", failed("s1", "net::ERR_CONNECTION_CLOSED")], [1, "Network.requestWillBeSent", { ...askedData(1, "s2", "Fetch"), frameId: "FRAME" }], [1, "Network.loadingFailed", failed("s2", "net::ERR_NETWORK_CHANGED")]]],
    ["data cancelled or failed in another way", [[1, "Network.requestWillBeSent", askedData(1, "s1", "Fetch")], [1, "Network.loadingFailed", failed("s1", "net::ERR_CONNECTION_CLOSED", true)], [1, "Network.requestWillBeSent", askedData(1, "s2", "XHR")], [1, "Network.loadingFailed", failed("s2", "net::ERR_CONNECTION_REFUSED")]]],
    ["a sheet, a script and data that came", [[1, "Network.requestWillBeSent", asked(1, "s1")], [1, "Network.loadingFinished", { requestId: "s1" }], [1, "Network.requestWillBeSent", askedScript(1, "s2")], [1, "Network.loadingFinished", { requestId: "s2" }], [1, "Network.requestWillBeSent", askedData(1, "s3", "XHR")], [1, "Network.loadingFinished", { requestId: "s3" }]]],
  ];
  for (const [what, events] of none) assert.equal((await lostIn([""], events)).lost(), null, what);
  // A loss that a later request of the same address and kind made up for by
  // coming before the words were read is told apart (left), and is still
  // among all that was lost: data asked for again, a script come at the end
  // of a redirect to the lost address or from it, and a loss after one that
  // came that came again itself. One of another kind, one that came before
  // the loss, one lost again, one that came only after seal(), as the words
  // were read, and one of another tab or of a frame do not make up for it.
  // Each of these is asked for from one place, a call in a script file at its
  // line 8 and column 18, where a row names no initiator of its own.
  const at = (requestId, url, more = {}) => ({ initiator: { type: "script", stack: { callFrames: [{ functionName: "", url: script, lineNumber: 8, columnNumber: 18 }] } }, ...asked(1, requestId, more), request: { url } });
  const made = async (events, after = []) => {
    const one = reading([""]);
    const outcome = navigate(one.browser, ACME, ruleRefusing());
    await turns();
    for (const [n, method, params] of events) one.browser.tell(n, method, params);
    one.browser.tell(1, "Page.loadEventFired");
    const tab = await outcome;
    tab.seal();
    for (const [n, method, params] of after) one.browser.tell(n, method, params);
    assert.deepEqual(one.unexpected, []);
    return { left: tab.left(), all: tab.lostAll() };
  };
  const lostData = [[1, "Network.requestWillBeSent", at("d1", `${data}?d`, { type: "Fetch" })], [1, "Network.loadingFailed", failed("d1", "net::ERR_CONNECTION_CLOSED")]];
  const cameData = (requestId, type = "XHR") => [[1, "Network.requestWillBeSent", at(requestId, `${data}?d`, { type })], [1, "Network.loadingFinished", { requestId }]];
  const lostScript = [[1, "Network.requestWillBeSent", at("j1", `${script}?j`, { type: "Script" })], [1, "Network.loadingFailed", failed("j1", "net::ERR_NETWORK_CHANGED")]];
  const dataLost = { url: `${data}?d`, kind: "data", errorText: "net::ERR_CONNECTION_CLOSED" };
  const scriptLost = { url: `${script}?j`, kind: "script", errorText: "net::ERR_NETWORK_CHANGED" };
  const madeUp = (lostOne) => ({ left: [], all: [lostOne] });
  const notMadeUp = (lostOne) => ({ left: [lostOne], all: [lostOne] });
  assert.deepEqual(await made([...lostData, ...cameData("d2")]), madeUp(dataLost), "data asked for again and come");
  assert.deepEqual(await made([...lostScript, [1, "Network.requestWillBeSent", at("r1", `${script}?r`, { type: "Script" })], [1, "Network.requestWillBeSent", { ...at("r1", `${script}?j`, { type: "Script" }), redirectResponse: { status: 302 } }], [1, "Network.loadingFinished", { requestId: "r1" }]]), madeUp(scriptLost), "a script come at the end of a redirect to the lost address");
  assert.deepEqual(await made([...lostScript, [1, "Network.requestWillBeSent", at("r2", `${script}?j`, { type: "Script" })], [1, "Network.requestWillBeSent", { ...at("r2", `${script}?moved`, { type: "Script" }), redirectResponse: { status: 302 } }], [1, "Network.loadingFinished", { requestId: "r2" }]]), madeUp(scriptLost), "a script asked for again at the lost address and come after a redirect from it");
  assert.deepEqual(await made([...lostData, ...cameData("d2"), [1, "Network.requestWillBeSent", at("d3", `${data}?d`, { type: "Fetch" })], [1, "Network.loadingFailed", failed("d3", "net::ERR_SOCKET_NOT_CONNECTED")], ...cameData("d4")]), madeUp(dataLost), "lost again after it came, and come again");
  assert.deepEqual(await made([...lostData, [1, "Network.requestWillBeSent", at("s1", `${data}?d`)], [1, "Network.loadingFinished", { requestId: "s1" }]]), notMadeUp(dataLost), "a style sheet of the lost data's address");
  assert.deepEqual(await made([...cameData("d0"), ...lostData]), notMadeUp(dataLost), "come before it was lost");
  assert.deepEqual(await made([...lostData, [1, "Network.requestWillBeSent", at("d2", `${data}?d`, { type: "Fetch" })], [1, "Network.loadingFailed", failed("d2", "net::ERR_NETWORK_CHANGED")]]), notMadeUp(dataLost), "lost again, told by its first error");
  assert.deepEqual(await made([...lostData, ...cameData("d2"), [1, "Network.requestWillBeSent", at("d3", `${data}?d`, { type: "Fetch" })], [1, "Network.loadingFailed", failed("d3", "net::ERR_SOCKET_NOT_CONNECTED")]]), notMadeUp(dataLost), "lost again after it came, left again");
  assert.deepEqual(await made(lostData, cameData("d2")), notMadeUp(dataLost), "come only after seal()");
  assert.deepEqual(await made([...lostData, [2, "Network.requestWillBeSent", at("d2", `${data}?d`, { type: "Fetch" })], [2, "Network.loadingFinished", { requestId: "d2" }], [1, "Network.requestWillBeSent", { ...at("d3", `${data}?d`, { type: "Fetch" }), frameId: "FRAME" }], [1, "Network.loadingFinished", { requestId: "d3" }]]), notMadeUp(dataLost), "come in another tab or in a frame");
  // Only a later request from the same place in the page makes up for a
  // loss, the place being what Chrome gives as the request's initiator: the
  // top frame of the script that asked, else the place the initiator names
  // where its line and column are not both 0, as a tag of the page's HTML;
  // any other request has no place (the rows below). Two parts of a
  // page can each ask for one address for themselves, and the one that came
  // does not give the other what it builds; a page's own retry asks from the
  // same place, from a timer or a promise's callback as well.
  const frame = (url, lineNumber, columnNumber, below = []) => ({ type: "script", stack: { callFrames: [{ functionName: "", url, lineNumber, columnNumber }, ...below] } });
  const tagAt = (lineNumber, columnNumber) => ({ type: "parser", url: ACME, lineNumber, columnNumber });
  const partA = frame(ACME, 8, 18);
  const lostDataFrom = (requestId, initiator, type = "Fetch") => [[1, "Network.requestWillBeSent", at(requestId, `${data}?d`, { type, initiator })], [1, "Network.loadingFailed", failed(requestId, "net::ERR_CONNECTION_CLOSED")]];
  const cameDataFrom = (requestId, initiator, type = "Fetch") => [[1, "Network.requestWillBeSent", at(requestId, `${data}?d`, { type, initiator })], [1, "Network.loadingFinished", { requestId }]];
  const lostScriptFrom = (requestId, initiator) => [[1, "Network.requestWillBeSent", at(requestId, `${script}?j`, { type: "Script", initiator })], [1, "Network.loadingFailed", failed(requestId, "net::ERR_NETWORK_CHANGED")]];
  const cameScriptFrom = (requestId, initiator) => [[1, "Network.requestWillBeSent", at(requestId, `${script}?j`, { type: "Script", initiator })], [1, "Network.loadingFinished", { requestId }]];
  assert.deepEqual(await made([...lostDataFrom("d1", partA), ...cameDataFrom("d2", frame(ACME, 11, 17))]), notMadeUp(dataLost), "data asked for by another part of the page");
  assert.deepEqual(await made([...lostDataFrom("d1", partA), ...cameDataFrom("d2", frame(ACME, 8, 18, [{ functionName: "", url: ACME, lineNumber: 9, columnNumber: 30 }]))]), madeUp(dataLost), "data asked for again from the same place, by a timer");
  assert.deepEqual(await made([...lostDataFrom("d1", partA, "XHR"), ...cameDataFrom("d2", partA, "XHR")]), madeUp(dataLost), "data asked for again from the same place by XMLHttpRequest");
  for (const [what, other] of [["its column", frame(ACME, 8, 19)], ["its line", frame(ACME, 9, 18)], ["its script", frame(`${script}?j`, 8, 18)]]) {
    assert.deepEqual(await made([...lostDataFrom("d1", partA), ...cameDataFrom("d2", other)]), notMadeUp(dataLost), `data asked for again from a place that differs by ${what}`);
  }
  assert.deepEqual(await made([...lostScriptFrom("j1", tagAt(3, 37)), ...cameScriptFrom("j2", tagAt(9, 221))]), notMadeUp(scriptLost), "a script included twice, the second tag's come");
  assert.deepEqual(await made([...lostScriptFrom("j1", tagAt(3, 37)), ...cameScriptFrom("j2", frame(ACME, 20, 5))]), notMadeUp(scriptLost), "a script a loader of the page asked for again");
  assert.deepEqual(await made([...lostScriptFrom("j1", frame(ACME, 20, 5)), ...cameScriptFrom("j2", frame(ACME, 20, 5))]), madeUp(scriptLost), "a script a loader of the page asked for again from where it asked first");
  // With no stack, as for a module a module imports, the place the initiator
  // names, where its line and column are not both 0.
  const imported = (columnNumber) => ({ type: "script", url: "https://cdn.acme.example/app.js", lineNumber: 0, columnNumber });
  assert.deepEqual(await made([...lostScriptFrom("j1", imported(7)), ...cameScriptFrom("j2", imported(7))]), madeUp(scriptLost), "a module imported again from the same place");
  assert.deepEqual(await made([...lostScriptFrom("j1", imported(7)), ...cameScriptFrom("j2", imported(31))]), notMadeUp(scriptLost), "a module imported from another place");
  // Any other request has no place, and nothing makes up for its loss: not a
  // request with the same initiator, nor one from a place, and it makes up
  // for no other loss. Chrome 155 gave every sheet that a style sheet file
  // imports that file's address, and every sheet that a style element a
  // script of the page made or rewrote imports about:client, each with line
  // 0 and column 0 and no stack, whatever part of the page asked.
  const sheetLost = { url: `${sheet}?i`, kind: "style sheet", errorText: "net::ERR_CONNECTION_CLOSED" };
  const lostSheetFrom = (requestId, initiator) => [[1, "Network.requestWillBeSent", at(requestId, `${sheet}?i`, { type: "Stylesheet", initiator })], [1, "Network.loadingFailed", failed(requestId, "net::ERR_CONNECTION_CLOSED")]];
  const cameSheetFrom = (requestId, initiator) => [[1, "Network.requestWillBeSent", at(requestId, `${sheet}?i`, { type: "Stylesheet", initiator })], [1, "Network.loadingFinished", { requestId }]];
  for (const [what, by] of [
    ["the page's address at line 0 and column 0, with no stack", { type: "parser", url: ACME, lineNumber: 0, columnNumber: 0 }],
    ["about:client at line 0 and column 0, with no stack", { type: "parser", url: "about:client", lineNumber: 0, columnNumber: 0 }],
    ["a style sheet file's address at line 0 and column 0, with no stack", { type: "parser", url: sheet, lineNumber: 0, columnNumber: 0 }],
    ["no address, of the type other", { type: "other" }],
  ]) {
    assert.deepEqual(await made([...lostSheetFrom("s1", by), ...cameSheetFrom("s2", by)]), notMadeUp(sheetLost), `a style sheet asked for again by an initiator with ${what}`);
    assert.deepEqual(await made([...lostSheetFrom("s1", by), ...cameSheetFrom("s2", tagAt(3, 37))]), notMadeUp(sheetLost), `a style sheet lost by an initiator with ${what}, come from a tag of the HTML`);
    assert.deepEqual(await made([...lostSheetFrom("s1", tagAt(3, 37)), ...cameSheetFrom("s2", by)]), notMadeUp(sheetLost), `a style sheet lost from a tag of the HTML, come by an initiator with ${what}`);
  }
  assert.deepEqual(await made([...lostScriptFrom("j1", { type: "other" }), ...cameScriptFrom("j2", { type: "preload" })]), notMadeUp(scriptLost), "asked for by initiators with no address, of two types");
  // A line or a column that is not 0 is a place, with no stack as well.
  for (const [lineNumber, columnNumber] of [[0, 60], [4, 0]]) {
    assert.deepEqual(await made([...lostSheetFrom("s1", tagAt(lineNumber, columnNumber)), ...cameSheetFrom("s2", tagAt(lineNumber, columnNumber))]), madeUp(sheetLost), `a style sheet asked for again from the page's line ${lineNumber} and column ${columnNumber}, with no stack`);
  }
  // By a redirect, from the place of the request that was led there: Chrome
  // 155 gave the redirect of a fetch() an initiator of the type "other",
  // with no stack. A loss with no place is not made up for by such a request
  // either.
  const ledThrough = (requestId, initiator) => [[1, "Network.requestWillBeSent", at(requestId, `${data}?r`, { type: "Fetch", initiator })], [1, "Network.requestWillBeSent", { ...at(requestId, `${data}?d`, { type: "Fetch", initiator: { type: "other" } }), redirectResponse: { status: 302 } }], [1, "Network.loadingFinished", { requestId }]];
  assert.deepEqual(await made([...lostDataFrom("d1", partA), ...ledThrough("r1", partA)]), madeUp(dataLost), "come by a redirect from the place it was lost from");
  assert.deepEqual(await made([...lostDataFrom("d1", partA), ...ledThrough("r1", frame(ACME, 11, 17))]), notMadeUp(dataLost), "come by a redirect from another place");
  assert.deepEqual(await made([...lostDataFrom("d1", { type: "other" }), ...ledThrough("r1", partA)]), notMadeUp(dataLost), "lost by an initiator with no address, of the type other, come by a redirect from a place");
  // Lost from two places, it is left until a request from each came.
  const fromBoth = [...lostDataFrom("d1", partA), ...lostDataFrom("d2", frame(ACME, 11, 17))];
  assert.deepEqual(await made([...fromBoth, ...cameDataFrom("d3", partA)]), notMadeUp(dataLost), "lost from two places, asked for again from one");
  assert.deepEqual(await made([...fromBoth, ...cameDataFrom("d3", frame(ACME, 11, 17)), ...cameDataFrom("d4", partA)]), madeUp(dataLost), "lost from two places, asked for again from both");
  // A call in a script with no address of its own, as one whose text a
  // script of the page set or wrote, which Chrome 155 gave the url "" and the
  // line and the column in that text, is from the same place only in the
  // same script, told by the id Chrome gave it: two parts whose such scripts
  // ask from the same line and column are two places, and a script that asks
  // again is the same.
  const unnamed = (scriptId, columnNumber = 0) => ({ type: "script", stack: { callFrames: [{ functionName: "", scriptId, url: "", lineNumber: 0, columnNumber }] } });
  assert.deepEqual(await made([...lostDataFrom("d1", unnamed("41")), ...cameDataFrom("d2", unnamed("42"))]), notMadeUp(dataLost), "data that another script with no address asked for from the same line and column");
  assert.deepEqual(await made([...lostScriptFrom("j1", unnamed("41")), ...cameScriptFrom("j2", unnamed("42"))]), notMadeUp(scriptLost), "a script that another script with no address asked for from the same line and column");
  assert.deepEqual(await made([...lostDataFrom("d1", unnamed("41")), ...cameDataFrom("d2", unnamed("41"))]), madeUp(dataLost), "data that the same script with no address asked for again");
  assert.deepEqual(await made([...lostDataFrom("d1", unnamed("41")), ...cameDataFrom("d2", unnamed("41", 1))]), notMadeUp(dataLost), "data that the same script with no address asked for again from another column");
  const fromBothUnnamed = [...lostDataFrom("d1", unnamed("41")), ...lostDataFrom("d2", unnamed("42"))];
  assert.deepEqual(await made([...fromBothUnnamed, ...cameDataFrom("d3", unnamed("41"))]), notMadeUp(dataLost), "lost by two scripts with no address from the same line and column, asked for again by one");
  assert.deepEqual(await made([...fromBothUnnamed, ...cameDataFrom("d3", unnamed("42")), ...cameDataFrom("d4", unnamed("41"))]), madeUp(dataLost), "lost by two scripts with no address from the same line and column, asked for again by both");
  // A redirect keeps the place of the request it was led from, and the
  // script's id with it, as Chrome 155 gave the redirect of a written
  // script's fetch() an initiator of the type "other", with no stack.
  assert.deepEqual(await made([...lostDataFrom("d1", unnamed("41")), ...ledThrough("r1", unnamed("41"))]), madeUp(dataLost), "come by a redirect, asked for again by the script with no address it was lost from");
  const lostThrough = (requestId, initiator) => [[1, "Network.requestWillBeSent", at(requestId, `${data}?r`, { type: "Fetch", initiator })], [1, "Network.requestWillBeSent", { ...at(requestId, `${data}?d`, { type: "Fetch", initiator: { type: "other" } }), redirectResponse: { status: 302 } }], [1, "Network.loadingFailed", failed(requestId, "net::ERR_CONNECTION_CLOSED")]];
  assert.deepEqual(await made([...lostThrough("d1", unnamed("41")), ...cameDataFrom("d2", unnamed("41"))]), madeUp(dataLost), "lost after a redirect, asked for again by the script with no address that asked first");
  // A call in a script file is known by the file's address, line and column
  // alone, whatever id Chrome gave the script, as for a file included twice.
  const inFileAs = (scriptId) => ({ type: "script", stack: { callFrames: [{ functionName: "", scriptId, url: `${script}?j`, lineNumber: 8, columnNumber: 18 }] } });
  assert.deepEqual(await made([...lostDataFrom("d1", inFileAs("41")), ...cameDataFrom("d2", inFileAs("42"))]), madeUp(dataLost), "data that a script file asked for again from the same line and column, in a script of another id");
  // A call in the page itself is from the same place within a reading only
  // in the same script or event handler, told by the id Chrome gave it.
  // Chrome 155 gave a call in a handler, as an onload attribute, the page's
  // address, and the line and the column in the handler's text counted from
  // line 0 and column 0 where a script of the page set the handler after its
  // load, whatever script set it, and from where the element of an inline
  // script of the HTML ends where that script set it as it ran. So two parts'
  // such handlers are two places, and a handler that asks again is the same.
  // The tab shows the page at ACME here.
  const shown = [1, "Page.frameNavigated", { frame: { id: "T1", url: ACME } }];
  const handler = (scriptId, lineNumber = 0, columnNumber = 0) => ({ type: "script", stack: { callFrames: [{ functionName: "onload", scriptId, url: ACME, lineNumber, columnNumber }] } });
  assert.deepEqual(await made([shown, ...lostDataFrom("d1", handler("61")), ...cameDataFrom("d2", handler("62"))]), notMadeUp(dataLost), "data that another handler a script set after the page's load asked for");
  assert.deepEqual(await made([shown, ...lostScriptFrom("j1", handler("61")), ...cameScriptFrom("j2", handler("62"))]), notMadeUp(scriptLost), "a script that another handler a script set after the page's load asked for");
  assert.deepEqual(await made([shown, ...lostDataFrom("d1", handler("61", 15, 9)), ...cameDataFrom("d2", handler("62", 15, 9))]), notMadeUp(dataLost), "data that another handler the same script of the HTML set as it ran asked for");
  assert.deepEqual(await made([shown, ...lostDataFrom("d1", handler("61")), ...cameDataFrom("d2", handler("61"))]), madeUp(dataLost), "data that the same handler asked for again");
  // Chrome 155 gave a call in a handler the page's address with the fragment
  // the page had, as for a page read at ACME#top, and every other initiator's
  // address without it, so the page's address is compared without it.
  const shownAt = [1, "Page.frameNavigated", { frame: { id: "T1", url: ACME, urlFragment: "#top" } }];
  const handlerAt = (scriptId) => ({ type: "script", stack: { callFrames: [{ functionName: "onload", scriptId, url: `${ACME}#top`, lineNumber: 0, columnNumber: 0 }] } });
  assert.deepEqual(await made([shownAt, ...lostDataFrom("d1", handlerAt("61")), ...cameDataFrom("d2", handlerAt("62"))]), notMadeUp(dataLost), "data that another handler a script set after the page's load asked for, the page read at an address with a fragment");
  assert.deepEqual(await made([shownAt, ...lostDataFrom("d1", handlerAt("61")), ...cameDataFrom("d2", handlerAt("61"))]), madeUp(dataLost), "data that the same handler asked for again, the page read at an address with a fragment");
  // A first try's tab, closed: its sheet and script are not the page's, and
  // the second try's own are.
  const second = await lostIn(["net::ERR_CONNECTION_CLOSED", ""], [[1, "Network.requestWillBeSent", asked(1, "s1")], [1, "Network.loadingFailed", failed("s1", "net::ERR_NETWORK_CHANGED")], [1, "Network.requestWillBeSent", askedScript(1, "j1")], [1, "Network.loadingFailed", failed("j1", "net::ERR_NETWORK_CHANGED")]]);
  assert.equal(second.targetId, "T2");
  assert.equal(second.lost(), null, "what the first try's tab lost was told as the page's");
  const own = await lostIn(["net::ERR_CONNECTION_CLOSED", ""], [[2, "Network.requestWillBeSent", asked(2, "s9")], [2, "Network.loadingFailed", failed("s9", "net::ERR_NETWORK_CHANGED")]]);
  assert.deepEqual(own.lost(), { url: `${sheet}?s9`, kind: "style sheet", errorText: "net::ERR_NETWORK_CHANGED" });
  // All that was lost, each address once with its first error, in the order
  // of the addresses.
  const all = await lostIn([""], [
    [1, "Network.requestWillBeSent", askedScript(1, "j1")],
    [1, "Network.requestWillBeSent", asked(1, "s2")],
    [1, "Network.requestWillBeSent", { ...asked(1, "s3"), request: { url: `${sheet}?s2` } }],
    [1, "Network.loadingFailed", failed("j1", "net::ERR_NETWORK_CHANGED")],
    [1, "Network.loadingFailed", failed("s2", "net::ERR_CONNECTION_CLOSED")],
    [1, "Network.loadingFailed", failed("s3", "net::ERR_SOCKET_NOT_CONNECTED")],
  ]);
  assert.deepEqual(all.lostAll(), [{ url: `${script}?j1`, kind: "script", errorText: "net::ERR_NETWORK_CHANGED" }, { url: `${sheet}?s2`, kind: "style sheet", errorText: "net::ERR_CONNECTION_CLOSED" }]);
  assert.deepEqual((await lostIn([""], [])).lostAll(), []);
});

// A page whose own style sheet or script, or the data its script asks for,
// was lost to one of the five is read once more, in a new tab, the first one
// closed and its cookies, Chrome's HTTP cache and what it kept on its origin
// cleared by a blank tab, its answer within the first reading's 60 s and its
// load event waited for 30 s of its own. The second reading is judged by
// itself, as the first is: what it lost as well is noted and the page is
// read without it, while what it lost alone, a load event that did not come
// in its 30 s, and a loss with no time left stop the reading; what it still
// has on its way, or has not asked for, when its words are read does not. A
// loss of the second reading that a later request of the same address from
// the same place in the page made up for before its words were read is
// none; the first reading counts it. A loss of the second reading is one of
// both where the first reading lost one of its kind at its address or from
// its place, as a tag whose address changes at every visit, while its place
// stays, whatever address the page was read at or gave itself as it ran, or
// one of the requests from one place, as what one function of the page's
// asks for.
// (T1 is the first reading's tab, T2 the blank one, T3 the second reading's.)
test("a page whose own style sheet, script or data its script asks for the browser lost with an error of a connection it closed itself is read once more in a new tab, with the cookies, the HTTP cache and the stored data of the origin it was read at cleared, its answer in what is left of the first reading's 60 s and its load waited for 30 s of its own, and is read without what it lost again at its address or from its place in the page, with a note, but not without what it lost the second time alone, nor when its load event did not come, and a loss of the second reading made up for from the same place before its words were read is none", { timeout: 30_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const script = "https://cdn.acme.example/build.js";
  const sheet = "https://cdn.acme.example/site.css";
  const data = "https://data.acme.example/items";
  // Where a request is asked from, as Chrome gives its initiator: by default
  // a tag of the page's HTML of its own for each address, at the same place
  // in both readings.
  const tags = new Map();
  const tagFor = (url) => {
    if (!tags.has(url)) tags.set(url, { type: "parser", url: ACME, lineNumber: tags.size + 1, columnNumber: 40 });
    return tags.get(url);
  };
  // Events of tab n for requests lost: [id, address, type, error, initiator],
  // each asked for in the page at the address page (Chrome's documentURL).
  const lose = (n, list, page = ACME) => list.flatMap(([requestId, url, type, errorText, initiator = tagFor(url)]) => [
    [n, "Network.requestWillBeSent", { requestId, type, frameId: `T${n}`, documentURL: page, request: { url }, initiator }],
    [n, "Network.loadingFailed", { requestId, type, errorText, canceled: false }],
  ]);
  // Events of tab n for requests that came: [id, address, type, initiator].
  const come = (n, list, page = ACME) => list.flatMap(([requestId, url, type, initiator = tagFor(url)]) => [
    [n, "Network.requestWillBeSent", { requestId: `c-${requestId}`, type, frameId: `T${n}`, documentURL: page, request: { url }, initiator }],
    [n, "Network.loadingFinished", { requestId: `c-${requestId}` }],
  ]);
  // The same, as events a tab tells: [method, params].
  const ofTab = (events) => events.map(([, method, params]) => [method, params]);
  // readPage of ACME in the stand-in `one` (reading, with `given`): the first
  // reading's tab loses `first`, tells the events of `had`, each [method,
  // params], and loads, and its moment more runs out; then a second
  // reading's tab, which the test wants unless `second` is null, loses
  // `second`, has `came` come (by default what the first lost and it does
  // not), tells the events of `told`, and loads, and its moment runs out.
  // The page is at ACME in both readings, or at the two addresses of `pages`.
  // Each reading's tab first tells the events of its list in `went`, each
  // [method, params], as Chrome tells where the tab's frame was led and each
  // address the page gave itself.
  const twice = async (first, second, { given = {}, came = null, told = [], had = [], pages = [ACME, ACME], went = [[], []] } = {}) => {
    const one = reading(["", ""], given);
    const notes = [];
    const outcome = readPage(one.browser, ACME, ruleRefusing(), notes).then((words) => ({ words }), (error) => ({ error }));
    await turns();
    for (const event of went[0]) one.browser.tell(1, ...event);
    for (const event of lose(1, first, pages[0])) one.browser.tell(...event);
    for (const event of had) one.browser.tell(1, ...event);
    one.browser.tell(1, "Page.loadEventFired");
    await turns();
    t.mock.timers.tick(2500);
    await turns();
    assert.equal(one.calls.includes("Page.navigate T3"), second !== null, `the page was ${second === null ? "" : "not "}asked for in a third tab: ${one.calls.join(", ")}`);
    if (second !== null) {
      for (const event of went[1]) one.browser.tell(3, ...event);
      for (const event of lose(3, second, pages[1])) one.browser.tell(...event);
      for (const event of come(3, came || first.filter(([, url]) => !second.some(([, lostToo]) => lostToo === url)), pages[1])) one.browser.tell(...event);
      for (const event of told) one.browser.tell(3, ...event);
      one.browser.tell(3, "Page.loadEventFired");
      await turns();
      t.mock.timers.tick(2500);
      await turns();
    }
    assert.ok(one.calls.includes(`Runtime.evaluate T${second === null ? 1 : 3}`), `the page was not read in the tab the test wants: ${one.calls.join(", ")}`);
    assert.deepEqual(one.unexpected, []);
    return { one, notes, ...(await outcome) };
  };
  const again = [...asking(1), "Runtime.evaluate T1", "Target.closeTarget T1", "Network.clearBrowserCookies T2", "Network.clearBrowserCache T2", "Storage.clearDataForOrigin T2", "Target.closeTarget T2", ...asking(3), "Runtime.evaluate T3"];
  const named = (kind, url) => (kind === "data" ? `the data its script asked for at ${url}` : `its ${kind} ${url}`);
  const today = (kind, url, errorText) => `the connection for ${named(kind, url)} was closed before the ${kind} came (${errorText}), and the page is not read without it: run again`;
  const noted = (kind, url, errorText) => `While launch-film read ${ACME}, the connection for ${named(kind, url)} was closed before the ${kind} came (${errorText}), and again when it read the page once more: the page was read without it.`;
  const placed = (kind, url, errorText) => `While launch-film read ${ACME}, the connection for ${named(kind, url)} was closed before the ${kind} came (${errorText}) when it read the page once more, as it had been the first time for ${{ "style sheet": "a style sheet", script: "a script" }[kind] || "data"} from the same place in the page: the page was read without it.`;
  // Nothing lost: one reading.
  const clean = await twice([], null);
  assert.deepEqual([clean.words, clean.notes, clean.one.calls, clean.one.cleared], [{ read: "T1" }, [], [...asking(1), "Runtime.evaluate T1"], []]);
  // Lost in the first reading alone, to each of the four, and come in the
  // second: the second reading's words, no note, the origin the first
  // reading ended at cleared.
  for (const errorText of FIVE) {
    const { words, notes, one } = await twice([["j1", script, "Script", errorText]], [], { given: { seen: { 1: { at: "https://www.acme.example/home", words: { read: "T1" } } } } });
    assert.deepEqual([words, notes], [{ read: "T3" }, []], errorText);
    assert.deepEqual(one.calls, again, errorText);
    assert.deepEqual(one.cleared, [{ origin: "https://www.acme.example", storageTypes: "all" }], errorText);
  }
  // Lost in both, a sheet, a script, data by fetch() and by XMLHttpRequest,
  // by the second reading's error: noted.
  for (const [kind, url, type] of [["script", script, "Script"], ["style sheet", sheet, "Stylesheet"], ["data", data, "Fetch"], ["data", `${data}?more`, "XHR"]]) {
    const { words, notes, one } = await twice([["a", url, type, "net::ERR_NETWORK_CHANGED"]], [["b", url, type, "net::ERR_CONNECTION_CLOSED"]]);
    assert.deepEqual(words, { read: "T3" }, type);
    assert.deepEqual(notes, [noted(kind, url, "net::ERR_CONNECTION_CLOSED")], type);
    assert.deepEqual(one.calls, again, type);
  }
  // Four, five and six lost in both: the first three by their addresses, and
  // how many more, of which kinds.
  const lostAll = (ids, url = (id) => `${script}?${id}`, type = () => "Script") => ids.map((id) => [id, url(id), type(id), "net::ERR_CONNECTION_CLOSED"]);
  const firstThree = ["a", "b", "c"].map((id) => noted("script", `${script}?${id}`, "net::ERR_CONNECTION_CLOSED"));
  const four = lostAll(["d", "a", "c", "b"]);
  assert.deepEqual((await twice(four, four)).notes, [...firstThree, "1 more of its scripts was lost the same way, and the page was read without it."]);
  const five = lostAll(["e", "a", "d", "b", "c"]);
  assert.deepEqual((await twice(five, five)).notes, [...firstThree, "2 more of its scripts were lost the same way, and the page was read without them."]);
  const where = { d: `${script}?d`, e: `${sheet}?e`, f: `${data}?f` };
  const six = lostAll(["f", "e", "d", "c", "b", "a"], (id) => where[id] || `${script}?${id}`, (id) => ({ e: "Stylesheet", f: "XHR" })[id] || "Script");
  assert.deepEqual((await twice(six, six)).notes, [...firstThree, "3 more of its style sheets, scripts and requests for data were lost the same way, and the page was read without them."]);
  // Lost in the second reading alone, by itself or beside one lost in both,
  // first in order or last: the reading stops with that one's reason.
  for (const [second, kind, url] of [
    [[["s1", sheet, "Stylesheet", "net::ERR_SOCKET_NOT_CONNECTED"]], "style sheet", sheet],
    [[["j1", script, "Script", "net::ERR_CONNECTION_CLOSED"], ["s1", sheet, "Stylesheet", "net::ERR_SOCKET_NOT_CONNECTED"]], "style sheet", sheet],
    [[["j1", script, "Script", "net::ERR_CONNECTION_CLOSED"], ["z1", `${script}?z`, "Script", "net::ERR_SOCKET_NOT_CONNECTED"]], "script", `${script}?z`],
    [[["j1", script, "Script", "net::ERR_CONNECTION_CLOSED"], ["a1", "https://cdn.acme.example/a.js", "Script", "net::ERR_SOCKET_NOT_CONNECTED"]], "script", "https://cdn.acme.example/a.js"],
  ]) {
    const { error, notes, one } = await twice([["j1", script, "Script", "net::ERR_CONNECTION_CLOSED"]], second);
    assert.equal(error && error.message, today(kind, url, "net::ERR_SOCKET_NOT_CONNECTED"), url);
    assert.equal(error.unread, true);
    assert.deepEqual([notes, one.calls], [[], again], url);
  }
  const fed = await twice([["j1", script, "Script", "net::ERR_CONNECTION_CLOSED"]], [["d1", data, "Fetch", "net::ERR_NETWORK_CHANGED"]]);
  assert.equal(fed.error && fed.error.message, today("data", data, "net::ERR_NETWORK_CHANGED"));
  // Lost in the first reading and, in the second, whose load event came,
  // not asked for, still on its way, or come only while its words were read:
  // the second reading is judged by itself, as a single reading is, and its
  // words are taken, with no note.
  const onItsWay = [["Network.requestWillBeSent", { requestId: "w1", type: "Script", frameId: "T3", request: { url: script } }]];
  for (const [what, told, during] of [
    ["not asked for", [], []],
    ["still on its way", onItsWay, []],
    ["come as its words were read", onItsWay, [["Network.loadingFinished", { requestId: "w1" }]]],
  ]) {
    const read = await twice([["j1", script, "Script", "net::ERR_NETWORK_CHANGED"]], [], { came: [], told, given: { during: { 3: during } } });
    assert.deepEqual([read.words, read.notes, read.one.calls], [{ read: "T3" }, [], again], what);
  }
  // Failed in the second in another way, or cancelled, it is what a visitor
  // gets; come by a redirect, it came; lost again as the words were read, it
  // was lost in both. The second reading's words, with a note for the last.
  for (const [what, told, during, notes] of [
    ["failed in another way", [...onItsWay, ["Network.loadingFailed", { requestId: "w1", errorText: "net::ERR_CONNECTION_REFUSED", canceled: false }]], [], []],
    ["cancelled", [...onItsWay, ["Network.loadingFailed", { requestId: "w1", errorText: "net::ERR_ABORTED", canceled: true }]], [], []],
    ["come by a redirect", [...onItsWay, ["Network.requestWillBeSent", { requestId: "w1", type: "Script", frameId: "T3", request: { url: `${script}?moved` }, redirectResponse: { status: 302 } }], ["Network.loadingFinished", { requestId: "w1" }]], [], []],
    ["lost again as its words were read", onItsWay, [["Network.loadingFailed", { requestId: "w1", errorText: "net::ERR_CONNECTION_CLOSED", canceled: false }]], [noted("script", script, "net::ERR_CONNECTION_CLOSED")]],
  ]) {
    const read = await twice([["j1", script, "Script", "net::ERR_NETWORK_CHANGED"]], [], { came: [], told, given: { during: { 3: during } } });
    assert.deepEqual([read.words, read.notes, read.one.calls], [{ read: "T3" }, notes, again], what);
  }
  // A script, a sheet or data that came in the first reading beside the
  // script it lost, and that in the second is still on its way when its
  // words are read, its load event having come: the second reading's words,
  // as a single reading's would be. Lost in the second as its words are
  // read, it is a loss of the second alone, told by its own reason.
  const asks = (n, requestId, url, type) => ["Network.requestWillBeSent", { requestId, type, frameId: `T${n}`, request: { url } }];
  const lostFirstOnly = [["j1", script, "Script", "net::ERR_NETWORK_CHANGED"]];
  for (const [url, type] of [["https://cdn.acme.example/app.js", "Script"], [`${sheet}?late`, "Stylesheet"], [`${data}?late`, "Fetch"], [`${data}?more`, "XHR"]]) {
    const had = [asks(1, "h1", url, type), ["Network.loadingFinished", { requestId: "h1" }]];
    const read = await twice(lostFirstOnly, [], { had, told: [asks(3, "h3", url, type)] });
    assert.deepEqual([read.words, read.notes, read.one.calls], [{ read: "T3" }, [], again], `${type} the first reading had, still on its way in the second`);
    const lostThen = await twice(lostFirstOnly, [], { had, told: [asks(3, "h3", url, type)], given: { during: { 3: [["Network.loadingFailed", { requestId: "h3", errorText: "net::ERR_CONNECTION_CLOSED", canceled: false }]] } } });
    const kind = { Script: "script", Stylesheet: "style sheet" }[type] || "data";
    assert.equal(lostThen.error && lostThen.error.message, today(kind, url, "net::ERR_CONNECTION_CLOSED"), `${type} lost in the second as its words were read`);
  }
  // A tag on a host that never answers, which Chrome 155 ended with
  // net::ERR_TIMED_OUT 30 s after it was asked for, failed in the first
  // reading and still on its way in the second, whose load event came: the
  // second reading's words.
  const tag = "https://tags.acme.example/t.js";
  const timedOut = await twice(lostFirstOnly, [], { had: [asks(1, "t1", tag, "Script"), ["Network.loadingFailed", { requestId: "t1", errorText: "net::ERR_TIMED_OUT", canceled: false }]], told: [asks(3, "t3", tag, "Script")] });
  assert.deepEqual([timedOut.words, timedOut.notes, timedOut.one.calls], [{ read: "T3" }, [], again], "a tag failed in the first reading, on its way in the second");
  // A loss of the second reading that a later request of the same address
  // made up for before its words were read is none there: lost there as
  // well, it gets no note, and lost there alone, it stops nothing; made up
  // for only as the words were read, it stays a loss, and the note is given.
  // In the first reading a loss made up for counts all the same, and the
  // page is read once more.
  const lostJ1 = [["j1", script, "Script", "net::ERR_CONNECTION_CLOSED"]];
  const madeUpFirst = await twice(lostJ1, [], { had: ofTab(come(1, [["j2", script, "Script"]])) });
  assert.deepEqual([madeUpFirst.words, madeUpFirst.notes, madeUpFirst.one.calls], [{ read: "T3" }, [], again], "made up for in the first reading");
  const lostBoth = [["j3", script, "Script", "net::ERR_NETWORK_CHANGED"]];
  const madeUpBoth = await twice(lostJ1, lostBoth, { came: [], told: ofTab(come(3, [["j4", script, "Script"]])) });
  assert.deepEqual([madeUpBoth.words, madeUpBoth.notes, madeUpBoth.one.calls], [{ read: "T3" }, [], again], "lost in both and made up for in the second reading");
  const tooLateBoth = await twice(lostJ1, lostBoth, { came: [], given: { during: { 3: ofTab(come(3, [["j4", script, "Script"]])) } } });
  assert.deepEqual([tooLateBoth.words, tooLateBoth.notes], [{ read: "T3" }, [noted("script", script, "net::ERR_NETWORK_CHANGED")]], "lost in both and made up for only as the second reading's words were read");
  const madeUpAlone = await twice(lostJ1, [["k3", `${script}?k`, "Script", "net::ERR_NETWORK_CHANGED"]], { told: ofTab(come(3, [["k4", `${script}?k`, "Script"]])) });
  assert.deepEqual([madeUpAlone.words, madeUpAlone.notes, madeUpAlone.one.calls], [{ read: "T3" }, [], again], "lost in the second reading alone and made up for there");
  // Made up for only by a request from the same place in the page: data
  // that one part of the page lost in the second reading and another part
  // asked for itself and got is still lost, noted where the first reading
  // lost it too and stopping the reading where it did not; asked for again
  // from where it was lost, it is none.
  const at = (lineNumber, columnNumber) => ({ type: "script", stack: { callFrames: [{ functionName: "", url: ACME, lineNumber, columnNumber }] } });
  const partA = at(8, 18);
  const partB = at(11, 17);
  const dataLostFrom = (requestId, initiator) => [[requestId, data, "Fetch", "net::ERR_CONNECTION_CLOSED", initiator]];
  const twoParts = await twice(dataLostFrom("d1", partA), dataLostFrom("d3", partA), { came: [], told: ofTab(come(3, [["d4", data, "Fetch", partB]])) });
  assert.deepEqual([twoParts.words, twoParts.notes, twoParts.one.calls], [{ read: "T3" }, [noted("data", data, "net::ERR_CONNECTION_CLOSED")], again], "lost by one part in both readings, come to another part in the second");
  const twoPartsAlone = await twice(lostJ1, dataLostFrom("d3", partA), { told: ofTab(come(3, [["d4", data, "Fetch", partB]])) });
  assert.equal(twoPartsAlone.error && twoPartsAlone.error.message, today("data", data, "net::ERR_CONNECTION_CLOSED"), "lost by one part in the second reading alone, come to another part there");
  const retried = await twice(dataLostFrom("d1", partA), dataLostFrom("d3", partA), { came: [], told: ofTab(come(3, [["d4", data, "Fetch", partA]])) });
  assert.deepEqual([retried.words, retried.notes, retried.one.calls], [{ read: "T3" }, [], again], "lost in both readings and asked for again from the same place in the second");
  // A call in a script with no address of its own, as one whose text a
  // script of the page set or wrote, which Chrome 155 gave the url "" and the
  // line and the column in that text, is from the same place within a
  // reading only in the same script, told by the id Chrome gave it. So data
  // that one part's such script lost in both readings, and that another
  // part's asked for from the same line and column and got, is noted; asked
  // for again by the same script, it is none. Whether a loss of the second
  // reading is one of both is told by the line and the column alone, as
  // Chrome 155 gave the scripts of the second reading other ids where it had
  // read one more script before them there: a tag whose address changes at
  // every visit, lost in both readings from that line and column, is noted.
  const unnamed = (scriptId) => ({ type: "script", stack: { callFrames: [{ functionName: "", scriptId, url: "", lineNumber: 0, columnNumber: 0 }] } });
  const twoWritten = await twice(dataLostFrom("d1", unnamed("41")), dataLostFrom("d3", unnamed("51")), { came: [], had: ofTab(come(1, [["d2", data, "Fetch", unnamed("42")]])), told: ofTab(come(3, [["d4", data, "Fetch", unnamed("52")]])) });
  assert.deepEqual([twoWritten.words, twoWritten.notes, twoWritten.one.calls], [{ read: "T3" }, [noted("data", data, "net::ERR_CONNECTION_CLOSED")], again], "lost in both readings by a script with no address, come to another one from the same line and column");
  const writtenRetried = await twice(dataLostFrom("d1", unnamed("41")), dataLostFrom("d3", unnamed("51")), { came: [], told: ofTab(come(3, [["d4", data, "Fetch", unnamed("51")]])) });
  assert.deepEqual([writtenRetried.words, writtenRetried.notes, writtenRetried.one.calls], [{ read: "T3" }, [], again], "lost in both readings by a script with no address and asked for again by the same one in the second");
  const writtenMoved = await twice([["w1", `${tag}?cb=0.5307`, "Script", "net::ERR_CONNECTION_CLOSED", unnamed("41")]], [["w3", `${tag}?cb=0.88`, "Script", "net::ERR_CONNECTION_CLOSED", unnamed("52")]], { came: [] });
  assert.deepEqual([writtenMoved.words, writtenMoved.notes, writtenMoved.one.calls], [{ read: "T3" }, [placed("script", `${tag}?cb=0.88`, "net::ERR_CONNECTION_CLOSED")], again], "a tag at an address that changes at every visit, lost in both readings from the same line and column of a script with no address, which has another id in the second");
  // The same for a call in the page itself, as in an event handler that a
  // script of the page set after its load, which Chrome 155 gave the page's
  // address with line 0 and column 0, whatever script set it.
  const handler = (scriptId) => ({ type: "script", stack: { callFrames: [{ functionName: "onload", scriptId, url: ACME, lineNumber: 0, columnNumber: 0 }] } });
  const twoHandlers = await twice(dataLostFrom("d1", handler("41")), dataLostFrom("d3", handler("51")), { came: [], had: ofTab(come(1, [["d2", data, "Fetch", handler("42")]])), told: ofTab(come(3, [["d4", data, "Fetch", handler("52")]])) });
  assert.deepEqual([twoHandlers.words, twoHandlers.notes, twoHandlers.one.calls], [{ read: "T3" }, [noted("data", data, "net::ERR_CONNECTION_CLOSED")], again], "lost in both readings by a handler a script set after the page's load, come to another such handler");
  const handlerRetried = await twice(dataLostFrom("d1", handler("41")), dataLostFrom("d3", handler("51")), { came: [], told: ofTab(come(3, [["d4", data, "Fetch", handler("51")]])) });
  assert.deepEqual([handlerRetried.words, handlerRetried.notes, handlerRetried.one.calls], [{ read: "T3" }, [], again], "lost in both readings by a handler a script set after the page's load and asked for again by the same one in the second");
  const handlersMoved = await twice([["h1", `${tag}?cb=0.5307`, "Script", "net::ERR_CONNECTION_CLOSED", handler("41")]], [["h3", `${tag}?cb=0.88`, "Script", "net::ERR_CONNECTION_CLOSED", handler("52")]], { came: [] });
  assert.deepEqual([handlersMoved.words, handlersMoved.notes, handlersMoved.one.calls], [{ read: "T3" }, [placed("script", `${tag}?cb=0.88`, "net::ERR_CONNECTION_CLOSED")], again], "a tag at an address that changes at every visit, lost in both readings by handlers a script set after the page's load, the second of another id");
  // A loss of the second reading is one of both where the first reading lost
  // one of its kind at its address or from its place in the page. A tag whose
  // address changes at every visit, as with a number added to keep it out of
  // caches, lost in both from the same place, is noted by the second
  // reading's address; lost in the second from another place, it is a loss
  // of the second alone. Of its kind: a script lost from the place of a
  // style sheet the first reading lost, or data at the address of a script
  // it lost, is not. An address the second reading lost from two places is
  // one of both where the first lost at that address, and else only where
  // the first lost from both places.
  const loader = at(12, 70);
  const changing = await twice([["t1", `${tag}?cb=0.5307`, "Script", "net::ERR_CONNECTION_CLOSED", loader]], [["t3", `${tag}?cb=0.88`, "Script", "net::ERR_SOCKET_NOT_CONNECTED", loader]]);
  assert.deepEqual([changing.words, changing.notes, changing.one.calls], [{ read: "T3" }, [placed("script", `${tag}?cb=0.88`, "net::ERR_SOCKET_NOT_CONNECTED")], again], "a tag whose address changes at every visit, lost in both readings from the same place");
  const moved = await twice([["t1", `${tag}?cb=0.5307`, "Script", "net::ERR_CONNECTION_CLOSED", loader]], [["t3", `${tag}?cb=0.88`, "Script", "net::ERR_SOCKET_NOT_CONNECTED", at(30, 9)]]);
  assert.equal(moved.error && moved.error.message, today("script", `${tag}?cb=0.88`, "net::ERR_SOCKET_NOT_CONNECTED"), "a tag whose address changes at every visit, lost in the second reading from another place");
  // The same for data a redirect leads to an address that changes at every
  // visit (?v=1 in the first reading, ?v=2 in the second): Chrome 155 gave the
  // redirect an initiator of the type "other", with no stack, which has no
  // place, and the redirect keeps the place of the request it was led from
  // (lostOf), so where that request was asked for from the same place in both
  // readings the loss is one of both, and from another place in the second a
  // loss of the second alone.
  const ledLost = (n, requestId, visit, initiator) => [
    ["Network.requestWillBeSent", { requestId, type: "Fetch", frameId: `T${n}`, documentURL: ACME, request: { url: `${data}?r` }, initiator }],
    ["Network.requestWillBeSent", { requestId, type: "Fetch", frameId: `T${n}`, documentURL: ACME, request: { url: `${data}?v=${visit}` }, initiator: { type: "other" }, redirectResponse: { status: 302 } }],
    ["Network.loadingFailed", { requestId, type: "Fetch", errorText: "net::ERR_CONNECTION_CLOSED", canceled: false }],
  ];
  const ledMoved = await twice([], [], { had: ledLost(1, "r1", 1, partA), told: ledLost(3, "r3", 2, partA), came: [] });
  assert.deepEqual([ledMoved.error && ledMoved.error.message, ledMoved.words, ledMoved.notes, ledMoved.one.calls], [undefined, { read: "T3" }, [placed("data", `${data}?v=2`, "net::ERR_CONNECTION_CLOSED")], again], "data a redirect leads to an address that changes at every visit, lost there in both readings, asked for from the same place");
  const ledElsewhere = await twice([], [], { had: ledLost(1, "r1", 1, partA), told: ledLost(3, "r3", 2, partB), came: [] });
  assert.equal(ledElsewhere.error && ledElsewhere.error.message, today("data", `${data}?v=2`, "net::ERR_CONNECTION_CLOSED"), "data a redirect leads to an address that changes at every visit, lost there in both readings, asked for from another place in the second");
  const byAddress = await twice(dataLostFrom("d1", partA), dataLostFrom("d3", partB), { came: [] });
  assert.deepEqual([byAddress.words, byAddress.notes], [{ read: "T3" }, [noted("data", data, "net::ERR_CONNECTION_CLOSED")]], "lost at the same address in both readings, from another place in the second");
  const kindAtPlace = await twice([["s1", sheet, "Stylesheet", "net::ERR_CONNECTION_CLOSED", loader]], [["j3", script, "Script", "net::ERR_CONNECTION_CLOSED", loader]], { came: [] });
  assert.equal(kindAtPlace.error && kindAtPlace.error.message, today("script", script, "net::ERR_CONNECTION_CLOSED"), "a script lost in the second reading from the place a style sheet was lost from in the first");
  const kindAtAddress = await twice([["j1", data, "Script", "net::ERR_CONNECTION_CLOSED"]], dataLostFrom("d3", partB), { came: [] });
  assert.equal(kindAtAddress.error && kindAtAddress.error.message, today("data", data, "net::ERR_CONNECTION_CLOSED"), "data lost in the second reading at the address a script was lost at in the first");
  const twoPlaces = await twice(dataLostFrom("d1", partA), [...dataLostFrom("d3", partA), ...dataLostFrom("d5", at(40, 3))], { came: [] });
  assert.deepEqual([twoPlaces.words, twoPlaces.notes], [{ read: "T3" }, [noted("data", data, "net::ERR_CONNECTION_CLOSED")]], "lost at one address in the second reading from the place of the first and from another");
  const placeAlone = await twice([["t1", `${tag}?cb=0.5307`, "Script", "net::ERR_CONNECTION_CLOSED", loader]], [["t3", `${tag}?cb=0.88`, "Script", "net::ERR_CONNECTION_CLOSED", loader], ["t5", `${tag}?cb=0.88`, "Script", "net::ERR_CONNECTION_CLOSED", at(30, 9)]]);
  assert.equal(placeAlone.error && placeAlone.error.message, today("script", `${tag}?cb=0.88`, "net::ERR_CONNECTION_CLOSED"), "lost at a new address in the second reading from the place of the first and from another");
  const otherCame = await twice([["t1", `${tag}?cb=0.5307`, "Script", "net::ERR_CONNECTION_CLOSED", loader]], [["t3", `${tag}?cb=0.88`, "Script", "net::ERR_CONNECTION_CLOSED", loader], ["t5", `${tag}?cb=0.88`, "Script", "net::ERR_CONNECTION_CLOSED", at(30, 9)]], { came: [], told: ofTab(come(3, [["t6", `${tag}?cb=0.88`, "Script", at(30, 9)]])) });
  assert.deepEqual([otherCame.words, otherCame.notes], [{ read: "T3" }, [placed("script", `${tag}?cb=0.88`, "net::ERR_CONNECTION_CLOSED")]], "lost at a new address in the second reading from the place of the first, and from another that asked again and got it");
  // A loss of both by its address is told as lost again, and one by its place
  // alone as lost the first time from the same place, each by its own kind.
  const mixed = await twice([["s1", sheet, "Stylesheet", "net::ERR_CONNECTION_CLOSED"], ["t1", `${tag}?cb=0.5307`, "Script", "net::ERR_CONNECTION_CLOSED", loader], ["d1", `${data}?cb=0.5307`, "XHR", "net::ERR_CONNECTION_CLOSED", at(50, 4)], ["c1", `${sheet}?cb=0.5307`, "Stylesheet", "net::ERR_CONNECTION_CLOSED", at(60, 4)]], [["s3", sheet, "Stylesheet", "net::ERR_NETWORK_CHANGED"], ["t3", `${tag}?cb=0.88`, "Script", "net::ERR_CONNECTION_CLOSED", loader], ["d3", `${data}?cb=0.88`, "XHR", "net::ERR_CONNECTION_CLOSED", at(50, 4)], ["c3", `${sheet}?cb=0.88`, "Stylesheet", "net::ERR_CONNECTION_CLOSED", at(60, 4)]], { came: [] });
  assert.deepEqual([mixed.words, mixed.notes], [{ read: "T3" }, [noted("style sheet", sheet, "net::ERR_NETWORK_CHANGED"), placed("style sheet", `${sheet}?cb=0.88`, "net::ERR_CONNECTION_CLOSED"), placed("data", `${data}?cb=0.88`, "net::ERR_CONNECTION_CLOSED"), "1 more of its scripts was lost the same way, and the page was read without it."]], "lost in both readings at one address and, at addresses that changed, from the same places");
  const otherKind = await twice([["x1", `${script}?x`, "Script", "net::ERR_CONNECTION_CLOSED"], ["q1", `${data}?q`, "Fetch", "net::ERR_CONNECTION_CLOSED", at(70, 2)]], [["x3", `${script}?x`, "Fetch", "net::ERR_CONNECTION_CLOSED", at(70, 2)]], { came: [] });
  assert.deepEqual([otherKind.words, otherKind.notes], [{ read: "T3" }, [placed("data", `${script}?x`, "net::ERR_CONNECTION_CLOSED")]], "data lost in the second reading from the place of data the first lost, at the address of a script the first lost");
  // A place is a line and a column in the page's HTML, whatever address the
  // page was read at or gave itself as it ran, or the address of a script
  // file with them: Chrome 155 gave a tag of the HTML the line and the column
  // where it ends, and a call the top frame of its script.
  // A place moves where a line more or fewer comes before the tag's end or
  // the call, or a character more or fewer before it on its line, or where
  // the file that asks is at an address that changes at every visit, and a
  // loss at another address from a place that moved is one of the second
  // reading alone. At the first reading's place it is noted.
  const written = (lineNumber, columnNumber) => ({ type: "parser", url: ACME, lineNumber, columnNumber });
  const inFile = (url) => ({ type: "script", stack: { callFrames: [{ functionName: "load", url, lineNumber: 0, columnNumber: 120 }] } });
  const tagLost = (requestId, v, initiator) => [[requestId, `${tag}?v=${v}`, "Script", "net::ERR_CONNECTION_CLOSED", initiator]];
  const spot = (by) => { const top = by.stack ? by.stack.callFrames[0] : by; return `${top.url} ${top.lineNumber} ${top.columnNumber}`; };
  for (const [what, place, later] of [
    ["a tag of the HTML", written(9, 52), written(10, 52)],
    ["a tag of the HTML", written(9, 52), written(9, 53)],
    ["a call in a script of the HTML", loader, at(13, 70)],
    ["a call in a script of the HTML", loader, at(12, 71)],
    ["a call in a script file", inFile("https://cdn.acme.example/app.js?t=1"), inFile("https://cdn.acme.example/app.js?t=2")],
  ]) {
    const where = `${what}, from ${spot(place)} in the first reading and ${spot(later)} in the second`;
    const elsewhere = await twice(tagLost("t1", 1001, place), tagLost("t3", 1002, later), { came: [] });
    assert.equal(elsewhere.error && elsewhere.error.message, today("script", `${tag}?v=1002`, "net::ERR_CONNECTION_CLOSED"), where);
    assert.deepEqual(elsewhere.notes, [], where);
    const stayed = await twice(tagLost("t1", 1001, place), tagLost("t3", 1002, place), { came: [] });
    assert.deepEqual([stayed.words, stayed.notes], [{ read: "T3" }, [placed("script", `${tag}?v=1002`, "net::ERR_CONNECTION_CLOSED")]], `${what}, from ${spot(place)} in both readings`);
  }
  // The page's own address is no part of a place: Chrome 155 gave a tag of
  // the HTML, and a call in a script written in it, the address the page was
  // read at, which for a page reached through a redirect that adds a number
  // at every visit is another in the second reading. There such a tag or
  // call keeps its place, so what it asks for at an address that changes
  // too, lost in both readings, is noted; a tag one line lower is at another
  // place, and so is what a script file at an address that changes at every
  // visit asks for, on the page's own host as well.
  const moving = [`${ACME}p?s=1`, `${ACME}p?s=2`];
  const ofPage = (n, lineNumber, columnNumber) => ({ type: "parser", url: moving[n], lineNumber, columnNumber });
  const inPage = (n, lineNumber, columnNumber) => ({ type: "script", stack: { callFrames: [{ functionName: "", url: moving[n], lineNumber, columnNumber }] } });
  for (const [what, kind, type, url, place, later, stays] of [
    ["a tag of the HTML", "script", "Script", tag, ofPage(0, 9, 52), ofPage(1, 9, 52), true],
    ["a call in a script of the HTML", "script", "Script", tag, inPage(0, 12, 70), inPage(1, 12, 70), true],
    ["a call in a script of the HTML that asks for data", "data", "Fetch", data, inPage(0, 12, 70), inPage(1, 12, 70), true],
    ["a tag of the HTML", "script", "Script", tag, ofPage(0, 9, 52), ofPage(1, 10, 52), false],
    ["a call in a script file on the page's host", "script", "Script", tag, inFile(`${ACME}app.js?t=1`), inFile(`${ACME}app.js?t=2`), false],
  ]) {
    const where = `${what}, from ${spot(place)} in the first reading of the page at ${moving[0]} and ${spot(later)} in the second at ${moving[1]}`;
    const read = await twice([["m1", `${url}?v=1001`, type, "net::ERR_CONNECTION_CLOSED", place]], [["m3", `${url}?v=1002`, type, "net::ERR_CONNECTION_CLOSED", later]], { came: [], pages: moving });
    if (stays) assert.deepEqual([read.words, read.notes, read.one.calls], [{ read: "T3" }, [placed(kind, `${url}?v=1002`, "net::ERR_CONNECTION_CLOSED")], again], where);
    else assert.deepEqual([read.error && read.error.message, read.notes], [today(kind, `${url}?v=1002`, "net::ERR_CONNECTION_CLOSED"), []], where);
  }
  // Nor is an address the page gave itself as it ran, with history.pushState
  // or replaceState: each address the page had in a reading is the page in a
  // place, the one its tab was led to (Page.frameNavigated), each it gave
  // itself (Page.navigatedWithinDocument, with the fragment it gave) and the
  // documentURL of each request. Chrome 155 gave a call in a script of the
  // HTML the address the page had as that script was read, which the call
  // kept after the page changed its address, while the documentURL of the
  // call's requests followed the change. So data that a call lost and got
  // from the same call after the page changed its address is none, as where
  // the page keeps its address; and a tag that a script of the HTML adds
  // after a page reached through a redirect to an address that changes at
  // every visit changed its own address, lost in both readings at an address
  // that changes too, is noted, as where the page keeps its address.
  const led = (n, url) => ["Page.frameNavigated", { frame: { id: `T${n}`, loaderId: `L${n}`, url } }];
  const gave = (n, url) => ["Page.navigatedWithinDocument", { frameId: `T${n}`, url, navigationType: "historyApi" }];
  const items = `${data}/d.json`;
  const itemsLost = (requestId) => [[requestId, items, "Fetch", "net::ERR_CONNECTION_CLOSED", loader]];
  const itemsAgain = (n, requestId) => [["Network.requestWillBeSent", { requestId, type: "Fetch", frameId: `T${n}`, documentURL: `${ACME}?clean`, request: { url: items }, initiator: loader }], ["Network.loadingFinished", { requestId }]];
  for (const withEvents of [false, true]) {
    const went = withEvents ? [[led(1, ACME)], [led(3, ACME)]] : [[], []];
    const moved = (n) => (withEvents ? [gave(n, `${ACME}?clean`)] : []);
    const read = await twice(itemsLost("r1"), itemsLost("r3"), { came: [], went, had: [...moved(1), ...itemsAgain(1, "r2")], told: [...moved(3), ...itemsAgain(3, "r4")] });
    assert.deepEqual([read.words, read.notes, read.one.calls], [{ read: "T3" }, [], again], `data a call in a script of the HTML lost in both readings and got from the same call after the page changed its address, ${withEvents ? "with" : "without"} the events of the page's addresses`);
  }
  for (const [what, went, page, readAt] of [
    ["once", (n, s) => [led(n, `${ACME}p?s=${s}`), gave(n, `${ACME}p`)], `${ACME}p`, (s) => `${ACME}p?s=${s}`],
    ["twice, first to an address that changes at every visit, with a fragment", (n, s) => [led(n, `${ACME}p?s=${s}`), gave(n, `${ACME}q?s=${s}#top`), gave(n, `${ACME}r`)], `${ACME}r`, (s) => `${ACME}q?s=${s}`],
  ]) {
    const call = (s) => ({ type: "script", stack: { callFrames: [{ functionName: "", url: readAt(s), lineNumber: 12, columnNumber: 70 }] } });
    const read = await twice([["v1", `${tag}?cb=0.5307`, "Script", "net::ERR_CONNECTION_CLOSED", call(1)]], [["v3", `${tag}?cb=0.88`, "Script", "net::ERR_CONNECTION_CLOSED", call(2)]], { came: [], pages: [page, page], went: [went(1, 1), went(3, 2)] });
    assert.deepEqual([read.words, read.notes, read.one.calls], [{ read: "T3" }, [placed("script", `${tag}?cb=0.88`, "net::ERR_CONNECTION_CLOSED")], again], `a tag that a script of the HTML adds after the page, reached through a redirect to an address that changes at every visit, changed its own address ${what}`);
  }
  // Chrome 155 gave a call in an event handler the page's address with the
  // fragment the page had, and every other initiator's address without it,
  // so the page's address is compared without it: a tag at an address that
  // changes at every visit, which a handler of a page reached at an address
  // that changes at every visit with a fragment lost in both readings, is
  // noted, not taken as a loss of the second reading alone.
  const visits = [`${ACME}p?s=1`, `${ACME}p?s=2`];
  const handlerOf = (page, scriptId) => ({ type: "script", stack: { callFrames: [{ functionName: "onload", scriptId, url: `${page}#top`, lineNumber: 0, columnNumber: 0 }] } });
  const fragmentMoved = await twice([["h1", `${tag}?cb=0.5307`, "Script", "net::ERR_CONNECTION_CLOSED", handlerOf(visits[0], "41")]], [["h3", `${tag}?cb=0.88`, "Script", "net::ERR_CONNECTION_CLOSED", handlerOf(visits[1], "52")]], { came: [], pages: visits, went: [[led(1, visits[0])], [led(3, visits[1])]] });
  assert.deepEqual([fragmentMoved.words, fragmentMoved.notes, fragmentMoved.one.calls], [{ read: "T3" }, [placed("script", `${tag}?cb=0.88`, "net::ERR_CONNECTION_CLOSED")], again], "a tag at an address that changes at every visit, lost in both readings by a handler of a page reached at an address that changes at every visit, with a fragment");
  // A frame's addresses are not the page's. Chrome 155 told on the tab's own
  // session where a frame of the page on the page's site was led
  // (Page.frameNavigated, its parentId the tab's) and each address the frame
  // gave itself (Page.navigatedWithinDocument of the frame's id), and gave
  // what a script of the frame asked for through the page (parent.fetch) the
  // tab's frame, the page's documentURL and, as its top call frame, the
  // address the frame had as that script was read. So data such a call asks
  // for at an address that changes at every visit, from a frame whose address
  // changes too, lost in both readings, is a loss of the second reading
  // alone, as one that a script file at such an address asks for.
  const framed = (n, s) => ["Page.frameNavigated", { frame: { id: `F${n}`, parentId: `T${n}`, loaderId: `FL${n}`, url: `${ACME}f?s=${s}` } }];
  const frameGave = (n, s) => ["Page.navigatedWithinDocument", { frameId: `F${n}`, url: `${ACME}g?s=${s}`, navigationType: "historyApi" }];
  for (const [what, went, readAt] of [
    ["the address the frame was led to", (n, s) => [led(n, ACME), framed(n, s)], (s) => `${ACME}f?s=${s}`],
    ["an address the frame gave itself", (n, s) => [led(n, ACME), framed(n, s), frameGave(n, s)], (s) => `${ACME}g?s=${s}`],
  ]) {
    const call = (s) => ({ type: "script", stack: { callFrames: [{ functionName: "", url: readAt(s), lineNumber: 1, columnNumber: 7 }] } });
    const read = await twice([["p1", `${data}?cb=0.5307`, "Fetch", "net::ERR_CONNECTION_CLOSED", call(1001)]], [["p3", `${data}?cb=0.88`, "Fetch", "net::ERR_CONNECTION_CLOSED", call(1002)]], { came: [], went: [went(1, 1001), went(3, 1002)] });
    assert.deepEqual([read.error && read.error.message, read.notes], [today("data", `${data}?cb=0.88`, "net::ERR_CONNECTION_CLOSED"), []], `data a frame of the page asked for through the page, at an address that changes at every visit, from a call read at ${what}, which changes too`);
  }
  // Requests from one place are one, as what one function of the page's asks
  // for, the data a fetch helper the page shares asks for as the tags a
  // loader adds: where the second reading alone loses one address of them
  // and the first lost another of its kind from that place, the page is read
  // without it, with the note of a loss from the same place, although the
  // first reading had that address.
  const helper = at(20, 31);
  for (const [kind, type, a, b, by, what] of [
    ["data", "Fetch", `${data}/a.json`, `${data}/b.json`, helper, "one function of the page's asks for"],
    ["data", "XHR", `${data}/a.json`, `${data}/b.json`, helper, "one function of the page's asks for"],
    ["script", "Script", "https://cdn.acme.example/a.js", "https://cdn.acme.example/b.js", helper, "one function of the page's asks for"],
  ]) {
    const shared = await twice([["h1", a, type, "net::ERR_CONNECTION_CLOSED", by]], [["h3", b, type, "net::ERR_SOCKET_NOT_CONNECTED", by]], { had: ofTab(come(1, [["h2", b, type, by]])), came: [["h4", a, type, by]] });
    assert.deepEqual([shared.words, shared.notes, shared.one.calls], [{ read: "T3" }, [placed(kind, b, "net::ERR_SOCKET_NOT_CONNECTED")], again], `${type} that ${what}, lost in the second reading alone at an address the first reading had`);
  }
  // A request with no place, one whose initiator has no stack and either
  // line 0 and column 0 or no address, is matched with the first reading's
  // losses by its address alone, and nothing makes up for its loss. Chrome
  // 155 gave every sheet that a style sheet file imports, and every sheet
  // that a style element a script of the page made or rewrote imports, line
  // 0 and column 0 of that file or of about:client, with no stack, whatever
  // part of the page asked. So such a sheet lost in both readings at one
  // address is noted, also where another request of it with the same
  // initiator came in the second; one that only the second reading lost,
  // where the first lost another sheet from the same initiator and had that
  // one, stops the reading, as it does for a tag.
  const n = `${sheet}?n`;
  for (const [what, by] of [
    ["the page's address at line 0 and column 0, with no stack", { type: "parser", url: ACME, lineNumber: 0, columnNumber: 0 }],
    ["about:client at line 0 and column 0, with no stack", { type: "parser", url: "about:client", lineNumber: 0, columnNumber: 0 }],
    ["a style sheet file's address at line 0 and column 0, with no stack", { type: "parser", url: sheet, lineNumber: 0, columnNumber: 0 }],
    ["no address, of the type other", { type: "other" }],
  ]) {
    const lostTwice = await twice([["n1", n, "Stylesheet", "net::ERR_CONNECTION_CLOSED", by]], [["n3", n, "Stylesheet", "net::ERR_SOCKET_NOT_CONNECTED", by]], { came: [] });
    assert.deepEqual([lostTwice.words, lostTwice.notes, lostTwice.one.calls], [{ read: "T3" }, [noted("style sheet", n, "net::ERR_SOCKET_NOT_CONNECTED")], again], `a style sheet lost in both readings at one address by an initiator with ${what}`);
    const cameToo = await twice([["n1", n, "Stylesheet", "net::ERR_CONNECTION_CLOSED", by]], [["n3", n, "Stylesheet", "net::ERR_SOCKET_NOT_CONNECTED", by]], { came: [], told: ofTab(come(3, [["n4", n, "Stylesheet", by]])) });
    assert.deepEqual([cameToo.words, cameToo.notes, cameToo.one.calls], [{ read: "T3" }, [noted("style sheet", n, "net::ERR_SOCKET_NOT_CONNECTED")], again], `a style sheet lost in both readings at one address by an initiator with ${what}, and come by the same initiator in the second`);
    const a = "https://cdn.acme.example/a.css";
    const b = "https://cdn.acme.example/b.css";
    const alone = await twice([["h1", a, "Stylesheet", "net::ERR_CONNECTION_CLOSED", by]], [["h3", b, "Stylesheet", "net::ERR_SOCKET_NOT_CONNECTED", by]], { had: ofTab(come(1, [["h2", b, "Stylesheet", by]])), came: [["h4", a, "Stylesheet", by]] });
    assert.deepEqual([alone.error && alone.error.message, alone.notes, alone.one.calls], [today("style sheet", b, "net::ERR_SOCKET_NOT_CONNECTED"), [], again], `a style sheet lost in the second reading alone by an initiator with ${what}, at an address the first reading had, the first having lost another by it`);
  }
  // Lost in both and made up for in the second reading's moment more after
  // its load event, before its words were read: no note.
  const moment = reading(["", ""]);
  const momentNotes = [];
  const momentOutcome = readPage(moment.browser, ACME, ruleRefusing(), momentNotes).then((words) => ({ words }), (error) => ({ error }));
  await turns();
  for (const event of lose(1, lostJ1)) moment.browser.tell(...event);
  moment.browser.tell(1, "Page.loadEventFired");
  await turns();
  t.mock.timers.tick(2500);
  await turns();
  assert.equal(moment.calls.at(-1), "Page.navigate T3");
  for (const event of lose(3, lostBoth)) moment.browser.tell(...event);
  moment.browser.tell(3, "Page.loadEventFired");
  await turns();
  t.mock.timers.tick(1000);
  for (const event of come(3, [["j4", script, "Script"]])) moment.browser.tell(...event);
  t.mock.timers.tick(1500);
  await turns();
  assert.ok(moment.calls.includes("Runtime.evaluate T3"), `the second reading was not read: ${moment.calls.join(", ")}`);
  assert.deepEqual([await momentOutcome, momentNotes], [{ words: { read: "T3" } }, []], "made up for in the second reading's moment more");
  // What the first tab tells once the second reading is under way, a load
  // event and a script lost, is not the second reading's.
  const late = reading(["", ""]);
  const lateNotes = [];
  const lateOutcome = readPage(late.browser, ACME, ruleRefusing(), lateNotes).then((words) => ({ words }), (error) => ({ error }));
  await turns();
  for (const event of lose(1, [["j1", script, "Script", "net::ERR_CONNECTION_CLOSED"]])) late.browser.tell(...event);
  late.browser.tell(1, "Page.loadEventFired");
  await turns();
  t.mock.timers.tick(2500);
  await turns();
  assert.equal(late.calls.at(-1), "Page.navigate T3");
  for (const event of lose(1, [["j2", `${script}?late`, "Script", "net::ERR_CONNECTION_CLOSED"]])) late.browser.tell(...event);
  late.browser.tell(1, "Page.loadEventFired");
  await turns();
  t.mock.timers.tick(2500);
  await turns();
  assert.ok(!late.calls.includes("Runtime.evaluate T3"), "the first tab's load event ended the second reading's wait");
  for (const event of come(3, [["j1", script, "Script"]])) late.browser.tell(...event);
  late.browser.tell(3, "Page.loadEventFired");
  await turns();
  t.mock.timers.tick(2500);
  assert.deepEqual([await lateOutcome, lateNotes], [{ words: { read: "T3" } }, []]);
  // The first answer 58 s after the first Page.navigate, no load event: by
  // the end of its moment more the 60 s are over, and the reading stops as
  // a single one did, with no second Page.navigate.
  const slow = later();
  const spent = reading([slow, ""]);
  const spentOutcome = readPage(spent.browser, ACME, ruleRefusing()).then((words) => ({ words }), (error) => ({ error }));
  await turns();
  t.mock.timers.tick(58_000);
  for (const event of lose(1, [["j1", script, "Script", "net::ERR_CONNECTION_CLOSED"]])) spent.browser.tell(...event);
  slow.answer("");
  await turns();
  t.mock.timers.tick(0);
  await turns();
  t.mock.timers.tick(2500);
  await turns();
  assert.deepEqual(spent.calls, [...asking(1), "Runtime.evaluate T1"], "a second reading was begun with no time left");
  const { error: spentError } = await spentOutcome;
  assert.equal(spentError && spentError.message, today("script", script, "net::ERR_CONNECTION_CLOSED"));
  // The second reading's answer is waited for until the 60 s from the first
  // Page.navigate are over, and told then in the words of Chrome's own wait.
  const never = reading(["", later()]);
  const neverOutcome = readPage(never.browser, ACME, ruleRefusing()).then((words) => ({ words }), (error) => ({ error }));
  neverOutcome.then(() => (never.ended = true));
  await turns();
  t.mock.timers.tick(10_000);
  for (const event of lose(1, [["j1", script, "Script", "net::ERR_CONNECTION_CLOSED"]])) never.browser.tell(...event);
  never.browser.tell(1, "Page.loadEventFired");
  await turns();
  t.mock.timers.tick(2500);
  await turns();
  assert.equal(never.calls.at(-1), "Page.navigate T3");
  t.mock.timers.tick(47_499);
  await turns();
  assert.equal(never.ended, undefined, "the second reading was given less than the 60 s");
  t.mock.timers.tick(1);
  await turns();
  assert.equal(never.ended, true, "the second reading was given more than the 60 s");
  const { error: neverError } = await neverOutcome;
  assert.equal(neverError && neverError.message, "Chrome did not answer Page.navigate within 60 s, most often because the machine is too busy: run again once it is less busy");
  // The second reading's load event is waited for 30 s from its own
  // Page.navigate, however long the first reading's load took, the first
  // reading's load event having come at 5 s or never, and the second
  // reading's words are read a moment after it. Where it does not come in
  // those 30 s, the reading stops with the first reading's reason, also
  // where what the first lost came in the second or was lost again there,
  // and with the reason of a loss of the second alone where there is one.
  const loadOnes = [];
  const cameJ1 = come(3, [["j1", script, "Script"]]);
  for (const [what, firstLoad, told, loadAt, outcome] of [
    ["the first reading loaded at 5 s, the second at 29.999 s", 5_000, cameJ1, 29_999, { words: { read: "T3" } }],
    ["the first reading loaded at 5 s, the second not", 5_000, cameJ1, null, { message: today("script", script, "net::ERR_CONNECTION_CLOSED") }],
    ["the first reading not loaded, the second at 20 s", null, cameJ1, 20_000, { words: { read: "T3" } }],
    ["the first reading not loaded, nor the second", null, cameJ1, null, { message: today("script", script, "net::ERR_CONNECTION_CLOSED") }],
    ["lost again in the second reading, which did not load", 5_000, lose(3, [["j3", script, "Script", "net::ERR_NETWORK_CHANGED"]]), null, { message: today("script", script, "net::ERR_CONNECTION_CLOSED") }],
    ["another lost in the second reading alone, which did not load", 5_000, [...cameJ1, ...lose(3, [["k3", `${script}?k`, "Script", "net::ERR_NETWORK_CHANGED"]])], null, { message: today("script", `${script}?k`, "net::ERR_NETWORK_CHANGED") }],
  ]) {
    const one = reading(["", ""]);
    loadOnes.push(one);
    const notes = [];
    const result = readPage(one.browser, ACME, ruleRefusing(), notes).then((words) => ({ words }), (error) => ({ message: error.message }));
    await turns();
    for (const event of lose(1, [["j1", script, "Script", "net::ERR_CONNECTION_CLOSED"]])) one.browser.tell(...event);
    t.mock.timers.tick(firstLoad === null ? 30_000 : firstLoad);
    if (firstLoad !== null) one.browser.tell(1, "Page.loadEventFired");
    await turns();
    t.mock.timers.tick(2500);
    await turns();
    assert.equal(one.calls.at(-1), "Page.navigate T3", what);
    for (const event of told) one.browser.tell(...event);
    t.mock.timers.tick((loadAt === null ? 30_000 : loadAt) - 1);
    await turns();
    assert.ok(!one.calls.includes("Runtime.evaluate T3"), `the second reading was read before its load event or its own 30 s: ${what}`);
    t.mock.timers.tick(1);
    if (loadAt !== null) one.browser.tell(3, "Page.loadEventFired");
    await turns();
    t.mock.timers.tick(2499);
    await turns();
    assert.ok(!one.calls.includes("Runtime.evaluate T3"), `the second reading was read before its moment more: ${what}`);
    t.mock.timers.tick(1);
    await turns();
    assert.ok(one.calls.includes("Runtime.evaluate T3"), `the second reading was not read once its load event or its own 30 s and its moment more were over: ${what}`);
    assert.deepEqual([await result, notes], [outcome, []], what);
  }
  // A load event of the second reading that comes only after its 30 s, before
  // the wait's own timer has had its turn, as on a busy machine, did not come
  // in them: the reading stops with the first reading's reason.
  const lateLoad = reading(["", ""]);
  const lateLoadOutcome = readPage(lateLoad.browser, ACME, ruleRefusing()).then((words) => ({ words }), (error) => ({ message: error.message }));
  await turns();
  for (const event of lose(1, lostJ1)) lateLoad.browser.tell(...event);
  lateLoad.browser.tell(1, "Page.loadEventFired");
  await turns();
  t.mock.timers.tick(2500);
  await turns();
  assert.equal(lateLoad.calls.at(-1), "Page.navigate T3");
  for (const event of come(3, [["j1", script, "Script"]])) lateLoad.browser.tell(...event);
  t.mock.timers.setTime(Date.now() + 30_001);
  lateLoad.browser.tell(3, "Page.loadEventFired");
  await turns();
  t.mock.timers.tick(2500);
  await turns();
  assert.ok(lateLoad.calls.includes("Runtime.evaluate T3"), `the second reading was not read: ${lateLoad.calls.join(", ")}`);
  assert.deepEqual(await lateLoadOutcome, { message: today("script", script, "net::ERR_CONNECTION_CLOSED") }, "a load event that came after the second reading's 30 s was taken as come in them");
  assert.deepEqual([moment, late, spent, never, lateLoad, ...loadOnes].flatMap((one) => one.unexpected), []);
});

// A dialog a page opens, an alert, a confirm or a prompt, before its load or
// after it, is accepted at once in the tab it is read in, as a visitor
// would, and one of another tab is not answered there.
test("a dialog a page opens in the tab it is read in is accepted at once, before its load and after", { timeout: 20_000 }, async () => {
  const one = reading([""]);
  const outcome = going(one);
  await turns();
  one.browser.tell(1, "Page.javascriptDialogOpening", { url: ACME, message: "Welcome", type: "alert", hasBrowserHandler: false });
  await turns();
  assert.deepEqual(one.dialogs, [{ accept: true }], "a dialog before the load was not answered");
  one.browser.tell(1, "Page.loadEventFired");
  assert.deepEqual(await outcome, { tab: "T1" });
  for (const type of ["confirm", "prompt"]) one.browser.tell(1, "Page.javascriptDialogOpening", { url: ACME, message: "Still here?", type, hasBrowserHandler: false });
  one.browser.tell(2, "Page.javascriptDialogOpening", { url: ACME, message: "Another tab's", type: "alert", hasBrowserHandler: false });
  await turns();
  assert.deepEqual(one.dialogs, [{ accept: true }, { accept: true }, { accept: true }]);
  assert.deepEqual(one.calls, [...asking(1), "Page.handleJavaScriptDialog T1", "Page.handleJavaScriptDialog T1", "Page.handleJavaScriptDialog T1"]);
  assert.deepEqual(one.unexpected, []);
});

// JSON-LD gives a value as an object, such as { "@value": "...", "@language":
// "en" }, or as a list, as well as text. A slogan that was one stood in the
// film as "[object Object]", and one nested thousands deep ended the plan in
// Node's own words, "Maximum call stack size exceeded", as its words.json was
// written.
test("a page's JSON-LD gives its text alone, and one with a value nested thousands deep is read", () => {
  const { wordsText } = require("../src/words");
  const { copyFrom } = require("../src/plan");
  const deep = `${"[".repeat(50000)}${"]".repeat(50000)}`;
  const page = (slogan) => PAGE.replace('"Notes that link themselves"', slogan).replace("<h1>Notes that <em>think</em> with you</h1>", "");
  for (const slogan of ['{"@value":"Notes that link themselves","@language":"en"}', '["Notes that link themselves"]', "7", deep]) {
    const words = fromHtml(page(slogan));
    assert.deepEqual(words.jsonld, [{ name: "Acme", description: "", slogan: "" }]);
    assert.equal(JSON.parse(wordsText(words).text).jsonld[0].slogan, "");
    assert.doesNotMatch(JSON.stringify(copyFrom({ name: "Acme", profiles: [] }, words)), /object Object/);
  }
  assert.equal(fromHtml(page('"Notes that link themselves"')).jsonld[0].slogan, "Notes that link themselves");
});
