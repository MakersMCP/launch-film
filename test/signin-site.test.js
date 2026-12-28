"use strict";
// A site behind HTTP Basic, whose address is given with the user name and the
// password in it, as Chrome reads its words (words.js): the page gets its own
// data, the two go to the site alone, and nothing launch-film keeps holds them.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { findChrome, launch, evaluate } = require("../src/chrome");
const { readWords, fromChrome, navigate } = require("../src/words");
const { ruleFor } = require("../src/web");
const { tmp, noChromeHere, EASYBRANDKIT_START } = require("./tmp");

const skip = (!findChrome() && "Chrome not found") || noChromeHere;

const basic = (name, password) => `Basic ${Buffer.from(`${name}:${password}`).toString("base64")}`;

// A server of the test's own on 127.0.0.1, which keeps the path and the
// Authorization header of each request in `asked` and tells each to `on`. Given a sign-in (the header
// it takes, or none that would do), it asks every request for one. pages: by
// path, the HTML of a page, or a function that answers.
async function site(t, pages, takes) {
  const own = { asked: [], on: () => {} };
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, "http://site.example");
    const one = { path: req.url, authorization: req.headers.authorization };
    own.asked.push(one);
    own.on(one);
    if (takes !== undefined && req.headers.authorization !== takes) return res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Acme"' }).end("A password is needed");
    const page = pages[pathname];
    if (typeof page === "function") return page(req, res);
    if (page === undefined) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": pathname.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" }).end(page);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address();
  return Object.assign(own, { port, host: `127.0.0.1:${port}` });
}

// A rule that lets every address through, each at 127.0.0.1, so a test can
// give its servers names of sites of their own.
const ALL_HERE = { judge: async () => "", route: async () => ({ why: "", addresses: ["127.0.0.1"] }) };

// Opened with the two in its address, a page has them in its own, and Chrome
// refuses what it asks for by a relative one: "Request cannot be constructed
// from a URL that includes credentials". The words read were the page's error.
test("a page behind a password prompt that gets its words by a relative fetch, its own or a worker's, is read with them, and sees its address without the user name and the password", { skip, timeout: 120_000 }, async (t) => {
  const words = (text) => (req, res) => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ text }));
  const { asked, host } = await site(t, {
    "/": `<!doctype html><html lang="en"><title>Acme Notes</title><h1></h1><h2></h2><script>
const show = (tag, text) => (document.querySelector(tag).textContent = text);
fetch("/seen?" + new URLSearchParams({ url: document.URL, base: document.baseURI })).catch(() => {});
fetch("api/words").then((res) => res.json()).then(({ text }) => show("h1", text), (err) => show("h1", err.message));
const worker = new Worker("/worker.js");
worker.onmessage = (event) => show("h2", event.data);
</script></html>`,
    "/worker.js": 'fetch("/api/more").then((res) => res.json()).then(({ text }) => postMessage(text), (err) => postMessage(err.message));',
    "/api/words": words("Notes that light the way"),
    "/api/more": words("Read by the worker"),
    "/seen": words(""),
  }, basic("ann", "s3cret"));
  const read = await readWords(`http://ann:s3cret@${host}/`);
  assert.deepEqual(read.headings.map((one) => one.text), ["Notes that light the way", "Read by the worker"]);
  const seen = asked.map((one) => new URL(one.path, "http://site.example")).find((url) => url.pathname === "/seen");
  assert.deepEqual(Object.fromEntries(seen.searchParams), { url: `http://${host}/`, base: `http://${host}/` });
});

// Chrome asks launch-film about all that is asked of the site itself too
// (signin.js, patterns). Without that nobody answered for the page's script,
// and Chrome waited for it, and the page with it, until the reading's time was
// up.
test("a page open to all whose style sheet, script and data are behind the password is read with them", { skip, timeout: 120_000 }, async (t) => {
  const behind = (type, body) => (req, res) => {
    if (req.headers.authorization === basic("ann", "s3cret")) res.writeHead(200, { "Content-Type": type }).end(body);
    else res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Acme"' }).end("A password is needed");
  };
  const { asked, host } = await site(t, {
    "/": '<!doctype html><title>Acme Notes</title><link rel="stylesheet" href="/s.css"><h1></h1><script src="/words.js"></script>',
    "/s.css": behind("text/css", "h1 { color: #123 }"),
    "/words.js": behind("text/javascript", 'fetch("/api/words").then((res) => res.json()).then(({ text }) => (document.querySelector("h1").textContent = text));'),
    "/api/words": behind("application/json", '{"text":"Notes that light the way"}'),
  });
  const read = await readWords(`http://ann:s3cret@${host}/`);
  assert.deepEqual(read.headings.map((one) => one.text), ["Notes that light the way"]);
  assert.equal(asked.filter((one) => one.path === "/").length, 1);
});

test("the user name and the password go to the site they were given for alone, and to no other that asks with the same realm, by a picture, a redirect or a frame", { skip, timeout: 120_000 }, async (t) => {
  const other = await site(t, {}, "none that would do");
  const elsewhere = `http://other.example:${other.port}`;
  const own = await site(t, {
    "/": `<!doctype html><title>Acme Notes</title><h1>Notes that light the way</h1><img src="${elsewhere}/picture.png"><iframe src="/framed"></iframe>`,
    "/framed": "<!doctype html><p>A frame of the site's own</p>",
    "/frames": `<!doctype html><iframe src="${elsewhere}/frame"></iframe>`,
    "/away": (req, res) => res.writeHead(302, { Location: `${elsewhere}/led` }).end(),
  }, basic("ann", "s3cret"));
  const at = `http://ann:s3cret@staging.acme.example:${own.port}`;
  const words = await fromChrome(`${at}/`, { guard: ALL_HERE });
  assert.deepEqual(words.headings.map((one) => one.text), ["Notes that light the way"]);
  assert.ok(own.asked.some((one) => one.path === "/framed" && one.authorization === basic("ann", "s3cret")), "the site's own frame was signed");
  // A frame that asks for a password holds the page's load for all of the
  // 30 s it has, so that page is left as it is once its frame was asked for,
  // and the redirect is opened beside it.
  const browser = await launch({ W: 1440, H: 900, network: true, guard: ALL_HERE });
  t.after(() => browser.close());
  const framed = new Promise((resolve) => (other.on = (one) => one.path === "/frame" && resolve()));
  navigate(browser, `${at}/frames`, ALL_HERE).catch(() => {});
  await framed;
  // The reason is the one a page that asks for a password has without them.
  await assert.rejects(navigate(browser, `${at}/away`, ALL_HERE), { message: "net::ERR_INVALID_AUTH_CREDENTIALS", unread: true });
  for (const wanted of ["/picture.png", "/frame", "/led"]) assert.ok(other.asked.some((one) => one.path === wanted), `${wanted} was asked for`);
  assert.deepEqual(other.asked.filter((one) => one.authorization !== undefined), []);
});

test("a wrong password ends the reading in the words it had, after no more than two requests for the page", { skip, timeout: 120_000 }, async (t) => {
  const { asked, host } = await site(t, { "/": "<!doctype html><h1>Notes that light the way</h1>" }, basic("ann", "s3cret"));
  const said = [];
  await assert.rejects(readWords(`http://ann:wrong@${host}/`, { log: (text) => said.push(text) }), { message: `the page http://${host}/ could not be read (net::ERR_INVALID_AUTH_CREDENTIALS): check the address and the network, or give a words.json with --words` });
  assert.deepEqual(said, ["The page could not be fetched (its address has a user name or a password in it); reading it in Chrome.\n", "Chrome could not read the page (net::ERR_INVALID_AUTH_CREDENTIALS).\n"]);
  assert.deepEqual(asked.filter((one) => one.path === "/").map((one) => one.authorization), [undefined, basic("ann", "wrong")]);
});

// Every other tab the browser reads the page in is one of a second try or a
// second reading (navigate, readPage), which clear the cookies and the cache
// first.
test("a password with escapes, a quote or letters beyond ASCII reaches the site as it was meant, in the first tab and in the one of a second try", { skip, timeout: 120_000 }, async (t) => {
  const browser = await launch({ W: 1440, H: 900, network: true, guard: ALL_HERE });
  t.after(() => browser.close());
  for (const [written, meant] of [["100%25", "100%"], ["p%40ss%3Aw:rd", "p@ss:w:rd"], ["Zq7'har\"x", "Zq7'har\"x"], ["cr%C3%A9t\u00e9", "cr\u00e9t\u00e9"]]) {
    const { asked, host } = await site(t, { "/": "<!doctype html><h1>Notes that light the way</h1>" }, basic("ann", meant));
    for (const reading of ["first", "second"]) {
      asked.length = 0;
      const tab = await navigate(browser, `http://ann:${written}@${host}/`, ALL_HERE);
      assert.deepEqual(await evaluate(tab, "[document.URL, document.querySelector('h1').textContent]"), [`http://${host}/`, "Notes that light the way"], `${written}, ${reading}`);
      assert.equal(asked.filter((one) => one.path === "/").at(-1).authorization, basic("ann", meant), `${written}, ${reading}`);
      await tab.call("Network.clearBrowserCookies");
      await tab.call("Network.clearBrowserCache");
    }
  }
});

// Chrome wrote the address it opened into the History of its profile, in the
// run's temp folder. It writes that file some seconds late, and all that is
// left of it as it is asked to end, so it is asked here and its profile looked
// through before launch-film removes that.
test("no file of the browser's profile holds the password once its history is written", { skip, timeout: 120_000 }, async (t) => {
  const { host } = await site(t, { "/": "<!doctype html><title>Acme Notes</title><h1>Notes that light the way</h1>" }, basic("ann", "Zq7 har@way"));
  const names = ["TMPDIR", "TMP", "TEMP"];
  const saved = names.map((name) => process.env[name]);
  const temp = tmp();
  for (const name of names) process.env[name] = temp;
  t.after(() => names.forEach((name, i) => (saved[i] === undefined ? delete process.env[name] : (process.env[name] = saved[i]))));
  const url = `http://ann:Zq7%20har%40way@${host}/`;
  const browser = await launch({ W: 1440, H: 900, network: true, guard: ruleFor(url) });
  t.after(() => browser.close());
  await navigate(browser, url, ruleFor(url));
  await browser.send("Browser.close").catch(() => {});
  for (let gone = false; !gone;) await browser.send("Browser.getVersion").catch(() => (gone = true));
  const files = fs.readdirSync(temp, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => path.join(one.parentPath, one.name));
  // A file can go, or be held by the browser as it ends, while they are read.
  const bytesOf = (file) => {
    try {
      return fs.readFileSync(file);
    } catch {
      return Buffer.alloc(0);
    }
  };
  const holding = (text) => files.filter((file) => bytesOf(file).includes(text)).map((file) => path.basename(file));
  assert.ok(holding(host).includes("History"), "the page's address was written into the history");
  for (const text of ["Zq7 har@way", "Zq7%20har", basic("ann", "Zq7 har@way").slice(6, -2)]) assert.deepEqual(holding(text), [], text);
});

// A page can hold the two without its address: its server got them, and can
// write them into it. So can a kit made by an easybrandkit older than 0.6.0.
test("a plan leaves the user name and the password of the address given out of the page's title and texts, in words.json, film.json and its lines", { skip, timeout: 120_000 }, async (t) => {
  // The stand-ins that keep such an address from the system are Linux's.
  const linux = process.platform === "linux";
  const { host } = await site(t, {
    "/": (req, res) => {
      const [name, password] = Buffer.from(req.headers.authorization.slice(6), "base64").toString().split(/:(.*)/s);
      const self = `http://${name}:${encodeURIComponent(password)}@${req.headers.host}/`;
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><html lang="en"><title>${self}</title><meta name="description" content="Share http://share.example/?u=${encodeURIComponent(self)} with your team.">
<h1>Notes at ${self}</h1><p>Signed in as //${name}:${password}@${req.headers.host}</p><h2>Write to ann@acme.example</h2><p>As in https://user:word@acme.example</p>
${linux ? `<script>setTimeout(() => (location.href = ${JSON.stringify(`acme-notes:open?from=${self}`)}), 200);</script>` : ""}</html>`);
    },
  }, basic("ann", "s3 cr\u00e9t"));
  const dir = tmp();
  const kit = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs");
fs.cpSync(${JSON.stringify(path.join(__dirname, "fixtures", "acme"))}, out, { recursive: true, force: true });
const headings = ["Plan at " + params.url, "Write it down once", "Find it anywhere"].map((text) => ({ tag: "h2", text }));
fs.writeFileSync(out + "/brand.json", JSON.stringify({ ...JSON.parse(fs.readFileSync(out + "/brand.json", "utf8")), name: "Acme " + params.url, url: params.url, text: { title: params.url, headings } }));`);
  const out = path.join(dir, "film");
  const { code, said } = await new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", `http://ann:s3 cr\u00e9t@${host}/`, "--easybrandkit", kit, "--out", out], { stdio: ["ignore", "pipe", "pipe"] });
    let text = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => (text += data));
    child.on("close", (status) => resolve({ code: status, said: text }));
  });
  assert.equal(code, 0, said);
  const read = (name) => fs.readFileSync(path.join(out, name), "utf8");
  const words = JSON.parse(read("words.json"));
  assert.equal(words.title, `http://${host}/`);
  assert.equal(words.description, `Share http://share.example/?u=${encodeURIComponent(`http://${host}/`)} with your team.`);
  assert.deepEqual(words.headings.map((one) => one.text), [`Notes at http://${host}/`, "Write to ann@acme.example"]);
  // An address that shows how one is written is the page's to say.
  assert.deepEqual(words.paragraphs, [`Signed in as //${host}`, "As in https://user:word@acme.example"]);
  if (linux) assert.ok(said.includes(`The page tried to open acme-notes:open?from=http://${host}/, which is not a web address`), said);
  for (const text of [said, read("film.json"), read("words.json")]) assert.doesNotMatch(text, /ann(?::|%3A)|s3(?: |%20|%2520)cr/i);
  assert.match(read("film.json"), /"title": "Acme http/);
});
