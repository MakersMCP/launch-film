"use strict";
// The requests launch-film makes itself (web.js): the page a plan reads the
// words of, an App Store listing's lookup with its icon and screenshots, and
// Google Fonts' faces, each held to the rule the kits share (address.js) at
// every hop, connected only to an address the run's one lookup judged, and
// through no proxy the environment names.
const test = require("node:test");
const assert = require("node:assert/strict");
const dns = require("node:dns");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const zlib = require("node:zlib");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const web = require("../src/web");
const { withoutUser } = require("../src/address");
const dialLib = require("../src/dial");
const { readWords } = require("../src/words");
const { loadFont } = require("../src/fonts");
const { storeBrand, appStoreListing } = require("../src/store");
const { tmp, preload, noChromeHere, EASYBRANDKIT_START } = require("./tmp");

const root = path.join(__dirname, "..");
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A server of the test's own on 127.0.0.1, each request kept in asked, its
// answers by path in pages: [status, headers, body].
async function server(t, pages = {}) {
  const asked = [];
  const one = http.createServer((req, res) => {
    asked.push(req.url);
    const [status, headers, body] = pages[req.url] || [404, {}, ""];
    res.writeHead(status, headers).end(body);
  });
  one.listen(0, "127.0.0.1");
  await once(one, "listening");
  t.after(() => one.close());
  one.asked = asked;
  one.base = `http://127.0.0.1:${one.address().port}`;
  return one;
}

// Names the DNS answers with the addresses given, each lookup kept.
function names(t, table) {
  const asked = [];
  t.mock.method(dns.promises, "lookup", async (host) => {
    asked.push(host);
    if (!table[host]) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
    return table[host].map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  });
  return asked;
}

const HTML = { "content-type": "text/html; charset=utf-8" };

// Apple's lookup's answer for an app whose maker's site is seller, with its
// icon on Apple's host for pictures and the screenshots shots.
const lookup = (seller, shots) => ({ resultCount: 1, results: [{ kind: "software", trackName: "Acme Notes", sellerName: "Acme Inc.", sellerUrl: seller,
  artworkUrl512: "https://is1-ssl.mzstatic.com/image/thumb/icon/512x512bb.jpg", screenshotUrls: shots, description: "Notes." }] });
const PAGE = "<!doctype html><title>Acme Notes</title><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p>";

test("a request launch-film makes itself follows a redirect only where the rule lets it: the address given and its own pages are read, and a hop to another port of this machine, a private address or a name that answers this machine is refused before it is asked for, as is an address with a user name or password in it", async (t) => {
  const other = await server(t, { "/secret": [200, {}, "another program's page"] });
  const pages = {
    "/a": [302, { location: "/b" }, ""],
    "/b": [200, HTML, PAGE],
    "/port": [302, { location: `${other.base}/secret` }, ""],
    "/private": [302, { location: "http://10.0.0.5/admin" }, ""],
    "/named": [301, { location: "http://inside.test/" }, ""],
    "/mail": [302, { location: "mailto:a@acme-notes.example" }, ""],
  };
  const site = await server(t, pages);
  // The site's own page, with a user name and password in its address.
  const withPassword = `${site.base.replace("http://", "http://user:secret@")}/b`;
  pages["/password"] = [302, { location: withPassword }, ""];
  names(t, { "inside.test": ["127.0.0.1"] });
  const guard = web.ruleFor(`${site.base}/`);
  const read = await web.get(`${site.base}/a`, { guard });
  assert.deepEqual([read.status, read.ok, read.url, web.textOf(read.body)], [200, true, `${site.base}/b`, PAGE]);
  for (const [from, at, why] of [
    ["/port", `${other.base}/secret`, `is on port ${other.address().port}, not 80 or 443`],
    ["/private", "http://10.0.0.5/admin", "is not on the public internet"],
    ["/named", "http://inside.test/", "is at 127.0.0.1, an address not on the public internet"],
  ]) {
    await assert.rejects(web.get(`${site.base}${from}`, { guard }), (err) => {
      assert.deepEqual(err.refused, { at, why, hop: 1 }, from);
      assert.equal(err.message, `${site.base}${from} led to ${at}, which ${why}`);
      assert.equal(web.refusedWords(err.refused), `it led to ${at}, which ${why}`);
      return true;
    });
  }
  await assert.rejects(web.get(`${site.base}/mail`, { guard }), { message: `${site.base}/mail led to mailto:a@acme-notes.example, which is not an http or https address` });
  // An address with a user name or password in it, given or led to, is not
  // asked for, as fetch() asked for none.
  await assert.rejects(web.get(withPassword, { guard }), { message: "its address has a user name or a password in it" });
  await assert.rejects(web.get(`${site.base}/password`, { guard }), { message: `${site.base}/password led to ${withoutUser(withPassword)}, which was given with a user name or a password in it` });
  assert.deepEqual(other.asked, [], "another program of this machine was asked");
  // With no address given, as for a render's typefaces, this machine's own
  // site is refused itself.
  await assert.rejects(web.get(`${site.base}/b`, { guard: web.ruleFor(null) }), (err) => err.refused.hop === 0 && err.refused.why === `is on port ${site.address().port}, not 80 or 443`);
  assert.deepEqual(site.asked, ["/a", "/b", "/port", "/private", "/named", "/mail", "/password"]);
});

test("the page a plan reads is held to the run's rule: one that is not the address given and is not on the public internet's web ports is neither fetched nor opened in Chrome, and a redirect of the fetch to such an address is named", async (t) => {
  const other = await server(t, { "/secret": [200, HTML, PAGE] });
  const site = await server(t, { "/": [200, HTML, PAGE], "/away": [302, { location: `${other.base}/secret` }, ""] });
  const said = [];
  // A kit given with --brand whose address is a program of this machine's,
  // for a plan given another site.
  await assert.rejects(readWords(`${site.base}/`, { log: (text) => said.push(text), guard: web.ruleFor("https://acme-notes.example/") }),
    { message: `the page ${site.base}/ could not be read (it is on port ${site.address().port}, not 80 or 443): check the address and the network, or give a words.json with --words` });
  assert.deepEqual(said, [], "the page was fetched or opened");
  assert.deepEqual(site.asked, []);
  // Given, it is read.
  const words = await readWords(`${site.base}/`, { guard: web.ruleFor(`${site.base}/`) });
  assert.equal(words.headings[0].text, "Notes that think with you");
  // Its fetch's redirect to another port is refused, and so is Chrome's,
  // where Chrome is found, with the same words.
  const saved = process.env.LAUNCH_FILM_CHROME;
  process.env.LAUNCH_FILM_CHROME = "/nonexistent";
  try {
    const log = [];
    await assert.rejects(readWords(`${site.base}/away`, { log: (text) => log.push(text), guard: web.ruleFor(`${site.base}/`) }),
      { message: `the page ${site.base}/away could not be read (it led to ${other.base}/secret, which is on port ${other.address().port}, not 80 or 443): check the address and the network, or give a words.json with --words` });
    assert.equal(log[0], `The page could not be fetched (it led to ${other.base}/secret, which is on port ${other.address().port}, not 80 or 443); reading it in Chrome.\n`);
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CHROME;
    else process.env.LAUNCH_FILM_CHROME = saved;
  }
  assert.deepEqual(other.asked, [], "another program of this machine was asked");
});

test("a name whose answers mix, some on the public internet and some not, is fetched nowhere, the address given included, and MAKERSMCP_REFUSE_ADDRESSES refuses the address given and every other", async (t) => {
  const site = await server(t, { "/": [200, HTML, PAGE] });
  names(t, { "mixed.test": ["93.184.216.34", "127.0.0.1"], "fine.test": ["93.184.216.34"] });
  const dials = [];
  t.mock.method(dialLib.wire, "dial", (address, port, name) => {
    dials.push(`${name} ${address}:${port}`);
    return net.connect({ host: "127.0.0.1", port: site.address().port });
  });
  const mixed = "is on a host whose name answers with an address on the public internet, 93.184.216.34, and with one that is not, 127.0.0.1";
  for (const guard of [web.ruleFor("http://mixed.test/"), web.ruleFor("https://acme-notes.example/")]) {
    await assert.rejects(web.get("http://mixed.test/", { guard }), (err) => err.refused.why === mixed);
    await assert.rejects(readWords("http://mixed.test/", { guard }), { message: `the page http://mixed.test/ could not be read (it ${mixed}): check the address and the network, or give a words.json with --words` });
  }
  const saved = process.env.MAKERSMCP_REFUSE_ADDRESSES;
  process.env.MAKERSMCP_REFUSE_ADDRESSES = "127.0.0.0/8, 93.184.216.34";
  try {
    await assert.rejects(readWords(`${site.base}/`, { guard: web.ruleFor(`${site.base}/`) }),
      { message: `the page ${site.base}/ could not be read (it is at 127.0.0.1, an address MAKERSMCP_REFUSE_ADDRESSES refuses): check the address and the network, or give a words.json with --words` });
    await assert.rejects(web.get("http://fine.test/", { guard: web.ruleFor("http://fine.test/") }), (err) => err.refused.why === "is at 93.184.216.34, an address MAKERSMCP_REFUSE_ADDRESSES refuses");
  } finally {
    if (saved === undefined) delete process.env.MAKERSMCP_REFUSE_ADDRESSES;
    else process.env.MAKERSMCP_REFUSE_ADDRESSES = saved;
  }
  assert.deepEqual(dials, [], "a connection was made");
  assert.deepEqual(site.asked, []);
  // With the setting empty again, the same site is read.
  assert.equal((await web.get("http://fine.test/", { guard: web.ruleFor("http://fine.test/") })).status, 200);
  assert.deepEqual(dials, [`fine.test 93.184.216.34:80`]);
});

test("each name is looked up once a run, by the run's rule, and a request connects to an address that lookup found and to no other", async (t) => {
  const site = await server(t, { "/": [302, { location: "/page" }, ""], "/page": [200, HTML, PAGE], "/other": [200, HTML, PAGE] });
  const asked = names(t, { "site.test": ["93.184.216.34"] });
  const dials = [];
  t.mock.method(dialLib.wire, "dial", (address, port, name) => {
    dials.push(`${name} ${address}:${port}`);
    return net.connect({ host: "127.0.0.1", port: site.address().port });
  });
  const guard = web.setRun("http://site.test/");
  try {
    assert.equal(web.run(), guard, "the run's rule is the one set");
    await web.get("http://site.test/");
    await readWords("http://site.test/other", { guard: web.run() });
    // A name the DNS now answers with another address is not asked again.
    const later = names(t, { "site.test": ["127.0.0.1"] });
    assert.equal((await web.get("http://site.test/page")).status, 200);
    assert.deepEqual(later, []);
  } finally {
    web.setRun(null);
  }
  assert.deepEqual(asked, ["site.test"]);
  assert.deepEqual(dials, Array(4).fill("site.test 93.184.216.34:80"));
  assert.deepEqual(site.asked, ["/", "/page", "/other", "/page"]);
});

test("the typefaces a render fetches are held to the run's rule: a face Google's answer names elsewhere is not fetched, and gives no face", async (t) => {
  const other = await server(t, { "/face.woff2": [200, {}, "a face"] });
  const saved = process.env.LAUNCH_FILM_CACHE;
  process.env.LAUNCH_FILM_CACHE = tmp();
  t.after(() => {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CACHE;
    else process.env.LAUNCH_FILM_CACHE = saved;
  });
  const get = web.get;
  t.mock.method(web, "get", async (url, options) => {
    if (/^https:\/\/fonts\.googleapis\.com\//.test(url)) return { status: 200, ok: true, url, headers: {}, body: Buffer.from(`/* latin */\n@font-face {\n  font-family: 'Acme Sans';\n  src: url(${other.base.replace("http:", "https:")}/face.woff2) format('woff2');\n}\n`) };
    return get(url, options);
  });
  await assert.rejects(loadFont("Acme Sans", [400]), (err) => err.refused && err.refused.why === `is on port ${other.address().port}, not 80 or 443`);
  assert.deepEqual(other.asked, []);
});

test("an App Store listing's icon and screenshots are held to the run's rule: one at an address the rule refuses is not fetched, and fails the read or is left out as one that cannot be fetched", async (t) => {
  const other = await server(t, { "/shot/1290x0w.jpg": [200, {}, "a picture"] });
  names(t, { "is1-ssl.mzstatic.com": ["10.0.0.7"] });
  let answer = null;
  const get = web.get;
  t.mock.method(web, "get", async (url, options) => {
    if (/^https:\/\/itunes\.apple\.com\/lookup\?/.test(url)) return { status: 200, ok: true, url, headers: {}, body: Buffer.from(JSON.stringify(answer)) };
    return get(url, options);
  });
  const runEasybrandkit = async () => {
    throw new Error("not run here");
  };
  const listing = "https://apps.apple.com/us/app/acme-notes/id1234567890";
  // The icon on a private address fails the listing's read, as an icon that
  // cannot be fetched does.
  answer = lookup("", []);
  await assert.rejects(storeBrand(listing, path.join(tmp(), "brand"), { runEasybrandkit, log: () => {} }),
    { message: "https://is1-ssl.mzstatic.com/image/thumb/icon/1024x1024bb.png is at 10.0.0.7, an address not on the public internet" });
  // A screenshot on another port of this machine is not fetched and is left
  // out, as one that cannot be fetched is, and the kit is made from the
  // listing.
  answer = lookup("", [`${other.base}/shot/392x696bb.jpg`]);
  delete answer.results[0].artworkUrl512;
  const log = [];
  const made = await storeBrand(listing, path.join(tmp(), "brand"), { runEasybrandkit, log: (text) => log.push(text) });
  assert.deepEqual(log, [`A screenshot could not be fetched (${other.base}/shot/1290x0w.jpg is on port ${other.address().port}, not 80 or 443).\n`]);
  assert.equal(JSON.parse(fs.readFileSync(made.brandFile, "utf8")).name, "Acme Notes");
  assert.deepEqual(other.asked, []);
});

// The maker's site an App Store listing names is no address the user gave.
test("the maker's site an App Store listing names is judged by the run's rule before easybrandkit reads it, which is told the listing named it, and one the rule refuses leaves the film to the listing alone", async (t) => {
  names(t, { "acme-notes.example": ["93.184.216.34"] });
  let answer = null;
  t.mock.method(web, "get", async (url) => {
    if (/^https:\/\/itunes\.apple\.com\/lookup\?/.test(url)) return { status: 200, ok: true, url, headers: {}, body: Buffer.from(JSON.stringify(answer)) };
    throw new Error(`asked for ${url}`);
  });
  const ran = [];
  const runEasybrandkit = async (url, dir, options) => {
    ran.push([url, options.namedBy]);
    throw new Error("not run here");
  };
  const listing = "https://apps.apple.com/us/app/acme-notes/id1234567890";
  for (const [seller, why] of [["https://acme-notes.example:8443/", "is on port 8443, not 80 or 443"], ["http://10.0.0.5/", "is not on the public internet"]]) {
    answer = lookup(seller, []);
    delete answer.results[0].artworkUrl512;
    const said = [];
    await storeBrand(listing, path.join(tmp(), "brand"), { runEasybrandkit, log: (text) => said.push(text) });
    assert.deepEqual(said, [`The maker's site ${seller} ${why}, so it was not read; the film is made from the App Store listing alone.\n`]);
  }
  assert.deepEqual(ran, [], "easybrandkit read a site the rule refuses");
  // A site the rule takes is read by easybrandkit as one the listing named.
  answer = lookup("https://acme-notes.example/", []);
  delete answer.results[0].artworkUrl512;
  const said = [];
  await storeBrand(listing, path.join(tmp(), "brand"), { runEasybrandkit, log: (text) => said.push(text) });
  assert.deepEqual(ran, [["https://acme-notes.example/", listing]]);
  assert.deepEqual(said, ["Reading the maker's site https://acme-notes.example/ with easybrandkit...\n", "The maker's site could not be read (not run here); the film is made from the App Store listing alone.\n"]);
});

test("an answer is read as fetch() reads one: gzip, deflate and br taken off, and the byte order mark left off its text", async (t) => {
  const body = Buffer.from("﻿<!doctype html><h1>Acme</h1>");
  const site = await server(t, {
    "/gzip": [200, { "content-encoding": "gzip" }, zlib.gzipSync(body)],
    "/deflate": [200, { "content-encoding": "deflate" }, zlib.deflateSync(body)],
    "/br": [200, { "content-encoding": "br" }, zlib.brotliCompressSync(body)],
    "/plain": [200, {}, body],
    "/other": [200, { "content-encoding": "zz" }, Buffer.from("as it came")],
  });
  const guard = web.ruleFor(`${site.base}/`);
  for (const way of ["gzip", "deflate", "br", "plain"]) {
    const res = await web.get(`${site.base}/${way}`, { guard });
    assert.deepEqual(res.body, body, way);
    assert.equal(web.textOf(res.body), "<!doctype html><h1>Acme</h1>", way);
  }
  assert.equal(web.textOf((await web.get(`${site.base}/other`, { guard })).body), "as it came");
});

// The environment of a program run with a proxy named the ways Node.js
// takes one from it, and none of the others: Node.js sends a request on
// its global agent through the proxy HTTP_PROXY or HTTPS_PROXY names once
// NODE_USE_ENV_PROXY or --use-env-proxy is set.
function proxied(env, way, proxy) {
  const out = Object.fromEntries(Object.entries(env).filter(([name]) => !/^(https?_proxy|all_proxy|no_proxy|node_use_env_proxy|node_options)$/i.test(name)));
  Object.assign(out, { HTTP_PROXY: proxy, HTTPS_PROXY: proxy });
  if (way === "NODE_USE_ENV_PROXY") out.NODE_USE_ENV_PROXY = "1";
  else out.NODE_OPTIONS = "--use-env-proxy";
  return out;
}

test("launch-film's own requests take no proxy the environment names, NODE_USE_ENV_PROXY or --use-env-proxy set: the page a plan reads and its redirect go to the addresses the rule judged, and the proxy is asked nothing", async (t) => {
  const parent = tmp();
  const start = path.join(parent, "start.js");
  // In a program of its own, as Node.js reads these settings as it starts:
  // a site on this machine whose page leads to another site, which a lookup
  // puts on the public internet, every connection to that address going to
  // the site here. A request on Node's global agent shows whether this
  // Node.js takes a proxy from the environment at all.
  fs.writeFileSync(start, [
    `const http = require("http");`,
    `const net = require("net");`,
    `const dns = require("dns");`,
    `const dialLib = require(${JSON.stringify(path.join(root, "src", "dial.js"))});`,
    `const web = require(${JSON.stringify(path.join(root, "src", "web.js"))});`,
    `const siteAsked = [];`,
    `const site = http.createServer((req, res) => {`,
    `  siteAsked.push(req.headers.host.replace(/:\\d+$/, "") + " " + req.url);`,
    `  if (req.url === "/") return res.writeHead(302, { location: "http://hop.test/page" }).end();`,
    `  res.writeHead(200, { "content-type": "text/html" }).end("<h1>Acme</h1>");`,
    `});`,
    `dns.promises.lookup = async () => [{ address: "93.184.216.34", family: 4 }];`,
    `const dials = [];`,
    `site.listen(0, "127.0.0.1", async () => {`,
    `  const real = dialLib.wire.dial;`,
    `  dialLib.wire.dial = (address, port, name) => {`,
    `    dials.push(name + " " + address + ":" + port);`,
    `    return address === "127.0.0.1" ? real(address, port, name) : net.connect({ host: "127.0.0.1", port: site.address().port });`,
    `  };`,
    `  const takes = await new Promise((resolve) => http.get("http://control.test/", () => resolve(true)).on("error", () => resolve(false)));`,
    `  const given = "http://127.0.0.1:" + site.address().port + "/";`,
    `  const res = await web.get(given, { guard: web.ruleFor(given) });`,
    `  console.log(JSON.stringify({ takes, status: res.status, url: res.url, dials, siteAsked }));`,
    `  site.close();`,
    `});`,
    ``,
  ].join("\n"));
  // The proxy the settings name: a server of the test's that keeps the
  // first line of each request it gets and answers 502.
  const relay = net.createServer();
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");
  t.after(() => relay.close());
  const ways = ["NODE_USE_ENV_PROXY"];
  if (process.allowedNodeEnvironmentFlags.has("--use-env-proxy")) ways.push("--use-env-proxy");
  for (const way of ways) {
    const seen = [];
    relay.removeAllListeners("connection");
    relay.on("connection", (socket) => {
      socket.once("data", (chunk) => seen.push(chunk.toString("latin1").split("\r\n")[0]));
      socket.on("error", () => {});
      socket.end("HTTP/1.1 502 Bad Gateway\r\ncontent-length: 0\r\n\r\n");
    });
    const child = spawn(process.execPath, [start], { env: proxied(process.env, way, `http://127.0.0.1:${relay.address().port}`), stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    const [code] = await once(child, "close");
    assert.equal(code, 0, err);
    const said = JSON.parse(out.trim().split("\n").pop());
    if (!said.takes && !seen.length) {
      t.diagnostic(`${way}: this Node.js sends no request through a proxy the environment names`);
      continue;
    }
    // Node's own agent went through the proxy; launch-film's requests did not.
    assert.deepEqual(seen, ["GET http://control.test/ HTTP/1.1"], `${way}: only the program's own request on Node's agent reached the proxy`);
    assert.deepEqual([said.status, said.url], [200, "http://hop.test/page"], way);
    assert.deepEqual(said.siteAsked, ["127.0.0.1 /", "hop.test /page"], way);
    assert.deepEqual(said.dials.map((one) => one.replace(/:\d+$/, "")), ["127.0.0.1 127.0.0.1", "hop.test 93.184.216.34"], way);
  }
});

const openssl = spawnSync("openssl", ["version"], { encoding: "utf8" }).status === 0;

test("launch-film's own requests over https start TLS for their host: the page a plan reads, its redirect and an App Store listing's lookup are read from a server whose certificate names that host, which is told it as the name the request is for, and nothing is asked of one whose certificate this machine does not trust or names another host", { skip: !openssl && "no openssl to make the test server's certificate" }, async () => {
  const parent = tmp();
  // A certificate of the test's own for the three hosts, which the program
  // below trusts (NODE_EXTRA_CA_CERTS) and no other program does; a second
  // for the same hosts that nothing trusts, and a third that the program
  // trusts but that names another host alone.
  const certificates = [
    ["key.pem", "cert.pem", "subjectAltName=DNS:site.test,DNS:hop.test,DNS:itunes.apple.com"],
    ["untrusted-key.pem", "untrusted-cert.pem", "subjectAltName=DNS:site.test,DNS:hop.test,DNS:itunes.apple.com"],
    ["other-key.pem", "other-cert.pem", "subjectAltName=DNS:other.test"],
  ];
  for (const [key, cert, hosts] of certificates) {
    const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=site.test", "-addext", hosts], { cwd: parent, encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
  }
  fs.writeFileSync(path.join(parent, "trusted.pem"), ["cert.pem", "other-cert.pem"].map((cert) => fs.readFileSync(path.join(parent, cert), "utf8")).join(""));
  const start = path.join(parent, "start.js");
  fs.writeFileSync(start, [
    `const https = require("https");`,
    `const net = require("net");`,
    `const dns = require("dns");`,
    `const fs = require("fs");`,
    `const path = require("path");`,
    `const dialLib = require(${JSON.stringify(path.join(root, "src", "dial.js"))});`,
    `const web = require(${JSON.stringify(path.join(root, "src", "web.js"))});`,
    `const { appStoreListing } = require(${JSON.stringify(path.join(root, "src", "store.js"))});`,
    `const serve = (key, cert) => {`,
    `  const asked = [];`,
    `  const server = https.createServer({ key: fs.readFileSync(path.join(${JSON.stringify(parent)}, key)), cert: fs.readFileSync(path.join(${JSON.stringify(parent)}, cert)) }, (req, res) => {`,
    `    asked.push(req.socket.servername + " " + req.headers.host + " " + req.url.split("?")[0]);`,
    `    if (req.url === "/") return res.writeHead(302, { location: "https://hop.test/page" }).end();`,
    `    if (req.url === "/page") return res.writeHead(200, { "content-type": "text/html" }).end("<h1>Acme</h1>");`,
    `    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ resultCount: 1, results: [{ kind: "software", trackName: "Acme", sellerName: "Acme Inc." }] }));`,
    `  });`,
    `  return { server, asked };`,
    `};`,
    `dns.promises.lookup = async (host) => [{ address: host === "itunes.apple.com" ? "17.253.144.10" : "93.184.216.34", family: 4 }];`,
    `(async () => {`,
    `  const said = {};`,
    `  for (const [name, key, cert] of [["trusted", "key.pem", "cert.pem"], ["untrusted", "untrusted-key.pem", "untrusted-cert.pem"], ["other", "other-key.pem", "other-cert.pem"]]) {`,
    `    const { server, asked } = serve(key, cert);`,
    `    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));`,
    `    dialLib.wire.dial = () => net.connect({ host: "127.0.0.1", port: server.address().port });`,
    `    const page = await web.get("https://site.test/", { guard: web.ruleFor("https://site.test/") }).then((res) => res.status + " " + res.url, (err) => "failed: " + err.message);`,
    `    const listing = await appStoreListing("https://apps.apple.com/us/app/acme/id1234567890").then((one) => one.name, (err) => "failed: " + err.message);`,
    `    said[name] = { page, listing, asked };`,
    `    server.close();`,
    `  }`,
    `  console.log(JSON.stringify(said));`,
    `})();`,
    ``,
  ].join("\n"));
  const child = spawn(process.execPath, [start], { env: { ...process.env, NODE_EXTRA_CA_CERTS: path.join(parent, "trusted.pem") }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => (err += chunk));
  const [code] = await once(child, "close");
  assert.equal(code, 0, err);
  const said = JSON.parse(out.trim().split("\n").pop());
  assert.deepEqual(said.trusted, { page: "200 https://hop.test/page", listing: "Acme", asked: ["site.test site.test /", "hop.test hop.test /page", "itunes.apple.com itunes.apple.com /lookup"] });
  // A certificate this machine does not trust, or one for another host:
  // nothing is read, the request fails with the certificate's error, and
  // the server is asked nothing. Node.js 24 adds advice of its own after
  // the first error.
  for (const [name, error] of [["untrusted", /^failed: self[- ]signed certificate\b/], ["other", /^failed: Hostname\/IP does not match certificate's altnames: Host: site\.test\. is not in the cert's altnames: DNS:other\.test\b/]]) {
    assert.match(said[name].page, error, name);
    assert.match(said[name].listing, /^failed: /, name);
    assert.deepEqual(said[name].asked, [], name);
  }
});

// A command that opens addresses reads the setting and this machine's
// network interfaces before any work: a plan, the one-go command, stills
// and a render. One that opens none, as check, does not.
test("a MAKERSMCP_REFUSE_ADDRESSES that does not parse, or network interfaces the system does not let launch-film read, stop a command that opens addresses before any work, and leave the rest alone", () => {
  const dir = tmp();
  const temp = tmp();
  const film = path.join(dir, "film.json");
  fs.writeFileSync(film, "{}");
  const run = (args, env) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: temp, ...env } });
  const setting = 'launch-film: MAKERSMCP_REFUSE_ADDRESSES holds "10.0.0.0/33", which is neither an IP address nor a range such as 10.0.0.0/8, so nothing was read. Give IP addresses and ranges parted by commas, or leave it empty.\n';
  const out = path.join(dir, "out");
  for (const args of [["plan", "acme-notes.example", "--out", out], ["acme-notes.example", "--out", out], ["stills", "acme-notes.example", "--out", out], ["stills", film], ["render", film]]) {
    const r = run(args, { MAKERSMCP_REFUSE_ADDRESSES: "10.0.0.0/33" });
    assert.equal(r.status, 1, args.join(" "));
    assert.equal(r.stderr, setting, args.join(" "));
    assert.ok(!fs.existsSync(out), `${args.join(" ")} made ${out}`);
  }
  // Interfaces the system does not let a program read, as a Linux service
  // whose RestrictAddressFamilies leaves out AF_NETLINK.
  const stub = path.join(dir, "no-interfaces.js");
  fs.writeFileSync(stub, 'require("os").networkInterfaces = () => { throw Object.assign(new Error("A system error occurred: uv_interface_addresses returned Unknown system error 97"), { errno: 97, code: "ERR_SYSTEM_ERROR" }); };\n');
  const r = run(["plan", "acme-notes.example", "--out", out], { NODE_OPTIONS: preload(stub) });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /^launch-film: this machine's network interfaces could not be read: .+\. Without them launch-film cannot tell this machine's own addresses from those on the public internet, so it opens none: run it where the system lets a program read them; on Linux, a service needs AF_NETLINK among its RestrictAddressFamilies\n$/);
  assert.ok(!fs.existsSync(out));
  // check opens no address, and goes as far as its film.
  const check = run(["check", path.join(dir, "none.mp4")], { MAKERSMCP_REFUSE_ADDRESSES: "10.0.0.0/33" });
  assert.equal(check.status, 1);
  assert.doesNotMatch(check.stderr, /MAKERSMCP_REFUSE_ADDRESSES/);
  assert.deepEqual(fs.readdirSync(temp), [], "left in the temp folder");
});

// A plan given its kit with --brand reads the page the kit names, and that
// page is not the address given unless the plan is given it.
test("a plan reads the page of a kit it is given only where the run's rule lets it: given the kit's own address it is read, and given another site the page is refused and named, the folder as it was", { skip: noChromeHere }, async (t) => {
  const site = await server(t, { "/": [200, HTML, PAGE] });
  const kit = path.join(tmp(), "kit");
  fs.cpSync(path.join(__dirname, "fixtures", "acme"), kit, { recursive: true });
  const brandFile = path.join(kit, "brand.json");
  fs.writeFileSync(brandFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(brandFile, "utf8")), url: `${site.base}/` }));
  const plan = (address, out) => new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(root, "bin", "launch-film.js"), "plan", address, "--brand", kit, "--out", out], { stdio: ["ignore", "pipe", "pipe"] });
    let said = "";
    child.stderr.on("data", (d) => (said += d));
    child.on("close", (code) => resolve({ code, said }));
  });
  const refused = path.join(tmp(), "film");
  const r = await plan("https://acme-notes.example", refused);
  assert.equal(r.code, 1, r.said);
  assert.match(r.said, new RegExp(`\\nlaunch-film: the page ${escape(site.base)}/ could not be read \\(it is on port ${site.address().port}, not 80 or 443\\): check the address and the network, or give a words\\.json with --words\\nlaunch-film: ${escape(refused)} was not made\\.\\n$`));
  assert.deepEqual(site.asked, []);
  const read = path.join(tmp(), "film");
  const ok = await plan(`${site.base}/`, read);
  assert.equal(ok.code, 0, ok.said);
  assert.equal(JSON.parse(fs.readFileSync(path.join(read, "words.json"), "utf8")).headings[0].text, "Notes that think with you");
  assert.deepEqual(site.asked, ["/"]);
});

// The texts say the rule for a name whose answers mix once each, in the
// general form of the refusal, with the way out that works, as the other
// kits' texts do, and name the setting that refuses more.
test("the README's Limits, SKILL.md and --help say once each that a name whose answers mix is opened nowhere, in the refusal's general form and with what helps, and name MAKERSMCP_REFUSE_ADDRESSES", () => {
  const general = '"on a host whose name answers with an address on the public internet, <address>, and with one ..."';
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const limits = readme.slice(readme.indexOf("\n## Limits\n"));
  for (const [where, text] of [
    ["the README's Limits", limits.slice(0, limits.indexOf("\n## ", 2))],
    ["SKILL.md", fs.readFileSync(path.join(root, "skills", "launch-film", "SKILL.md"), "utf8")],
    ["--help", spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "--help"], { encoding: "utf8" }).stdout],
  ]) {
    const flat = text.replace(/\s+/g, " ");
    assert.equal(flat.split(general).length, 2, where);
    assert.match(flat.slice(flat.indexOf(general) + general.length), /^[^.]*have the machine answer that name with the address (?:you|they|meant) (?:mean )?alone, as a line in its hosts file does\./, where);
    assert.ok(flat.includes("MAKERSMCP_REFUSE_ADDRESSES"), where);
  }
});

// A small answer can unpack to gigabytes, which a plan would hold in memory:
// no body is read past 64 MB, as it came or once unpacked.
test("an answer whose body comes to more than 64 MB, once unpacked or as it came, fails the request, naming where it came from, and one of 64 MB is read", async (t) => {
  const most = 64 * 1024 * 1024;
  const bytes = "application/octet-stream";
  const site = await server(t, {
    "/packed": [200, { "content-type": bytes, "content-encoding": "gzip" }, zlib.gzipSync(Buffer.alloc(most + 1))],
    "/plain": [200, { "content-type": bytes }, Buffer.alloc(most + 1)],
    "/whole": [200, { "content-type": bytes, "content-encoding": "gzip" }, zlib.gzipSync(Buffer.alloc(most))],
  });
  const guard = web.ruleFor(`${site.base}/`);
  await assert.rejects(web.get(`${site.base}/packed`, { guard }), { message: `${site.base}/packed answered with more than 64 MB once unpacked, which launch-film does not read` });
  await assert.rejects(web.get(`${site.base}/plain`, { guard }), { message: `${site.base}/plain answered with more than 64 MB, which launch-film does not read` });
  assert.equal((await web.get(`${site.base}/whole`, { guard })).body.length, most);
});

// A request launch-film makes itself is made as fetch() made it in 0.3.1, so
// a site answers it as it answered fetch().
test("a request launch-film makes itself asks as fetch() does, for any type and language, with the encodings it takes off, and follows 20 redirects, not 21", async (t) => {
  let headers = null;
  let loops = 0;
  const one = http.createServer((req, res) => {
    if (req.url === "/loop") {
      loops++;
      return res.writeHead(302, { location: "/loop" }).end();
    }
    headers = req.headers;
    res.writeHead(200, HTML).end(PAGE);
  });
  one.listen(0, "127.0.0.1");
  await once(one, "listening");
  t.after(() => one.close());
  const base = `http://127.0.0.1:${one.address().port}`;
  const guard = web.ruleFor(`${base}/`);
  await web.get(`${base}/`, { guard });
  assert.deepEqual([headers.accept, headers["accept-language"], headers["sec-fetch-mode"], headers["accept-encoding"]], ["*/*", "*", "cors", "gzip, deflate"]);
  await assert.rejects(web.get(`${base}/loop`, { guard }), { message: `${base}/loop was redirected more than 20 times` });
  assert.equal(loops, 21);
});

// The maker's site is said in two lines of a plan and handed to easybrandkit:
// only a web address is kept, as the URL parser writes it, which writes no
// control character and no line break.
test("the maker's site an App Store listing names is kept only when it is an http or https address, as the URL parser writes it", async (t) => {
  let answer = null;
  t.mock.method(web, "get", async (url) => {
    if (/^https:\/\/itunes\.apple\.com\/lookup\?/.test(url)) return { status: 200, ok: true, url, headers: {}, body: Buffer.from(JSON.stringify(answer)) };
    throw new Error(`asked for ${url}`);
  });
  const listing = "https://apps.apple.com/us/app/acme-notes/id1234567890";
  for (const [seller, kept] of [
    ["https://acme-notes.example", "https://acme-notes.example/"],
    [" HTTPS://Acme-Notes.example/start ", "https://acme-notes.example/start"],
    ["https://acme-notes.example/\n\tne\u0007xt", "https://acme-notes.example/ne%07xt"],
    ["javascript:alert(1)", ""],
    ["ftp://acme-notes.example/", ""],
    ["file:///etc/passwd", ""],
    ["acme-notes.example", ""],
    ["https://apps.apple.com/us/developer/acme/id1", ""],
  ]) {
    answer = lookup(seller, []);
    assert.equal((await appStoreListing(listing)).seller, kept, JSON.stringify(seller));
  }
});

// An easybrandkit older than 0.4.3, as one on PATH or given can be, refuses
// neither an address MAKERSMCP_REFUSE_ADDRESSES names nor a name whose
// answers mix: a plan, stills and the one-go command judge the address given
// themselves before easybrandkit is started, as they judge a listing's site.
test("a plan, stills and the one-go command refuse an address given that the run's rule refuses before easybrandkit starts, whatever easybrandkit judges, and point to --brand and --words, with which a plan goes through", { skip: noChromeHere, timeout: 120_000 }, async (t) => {
  const site = await server(t, { "/": [200, HTML, PAGE] });
  const dir = tmp();
  const started = path.join(dir, "started");
  // An easybrandkit that judges nothing: it notes the address it was given
  // and makes a kit of it.
  const standIn = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(standIn, `${EASYBRANDKIT_START}const fs = require("fs");
fs.writeFileSync(process.env.STAND_IN_STARTED, params.url);
fs.cpSync(${JSON.stringify(path.join(__dirname, "fixtures", "acme"))}, out, { recursive: true });
const file = out + "/brand.json";
fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), url: params.url }));`);
  // A name that answers both on the public internet and at this machine,
  // and one that is not found.
  const lookups = path.join(dir, "lookups.js");
  fs.writeFileSync(lookups, `const dns = require("dns");
const lookup = dns.promises.lookup;
dns.promises.lookup = async (host, options) => {
  if (host === "mixed.lf.test") return [{ address: "93.184.216.34", family: 4 }, { address: "127.0.0.1", family: 4 }];
  if (host === "gone.lf.test") throw Object.assign(new Error("getaddrinfo ENOTFOUND gone.lf.test"), { code: "ENOTFOUND" });
  return lookup.call(dns.promises, host, options);
};`);
  const run = (args, env = {}) => new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args, "--easybrandkit", standIn, "--out", path.join(tmp(), "film")],
      { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, STAND_IN_STARTED: started, ...env } });
    let said = "";
    child.stderr.on("data", (d) => (said += d));
    child.on("close", (code) => resolve({ code, said }));
  });
  const given = `${site.base}/`;
  const refused = { MAKERSMCP_REFUSE_ADDRESSES: "127.0.0.1" };
  const atRefused = "is at 127.0.0.1, an address MAKERSMCP_REFUSE_ADDRESSES refuses";
  const refusal = (url, why) => `launch-film: the page ${url} could not be read (it ${why}): check the address and the network, or give a kit you already have with --brand and the page's words with --words\n`;
  const words = path.join(__dirname, "fixtures", "acme", "words.json");
  // Stills and the one-go command check for ffmpeg and Chrome first.
  const renders = require("../src/ffmpeg").available() && require("../src/chrome").findChrome();
  for (const args of [["plan", given], ["plan", given, "--words", words], ...(renders ? [["stills", given, "--for", "og"], [given]] : [])]) {
    const r = await run(args, refused);
    assert.equal(r.code, 1, r.said);
    assert.ok(r.said.includes(refusal(given, atRefused)), r.said);
    assert.ok(!fs.existsSync(started), `easybrandkit was started: ${args.join(" ")}`);
  }
  const mixed = `http://mixed.lf.test:${site.address().port}/`;
  const r = await run(["plan", mixed], { NODE_OPTIONS: preload(lookups) });
  assert.equal(r.code, 1, r.said);
  assert.ok(r.said.includes(refusal(mixed, "is on a host whose name answers with an address on the public internet, 93.184.216.34, and with one that is not, 127.0.0.1")), r.said);
  assert.ok(!fs.existsSync(started), "easybrandkit was started for a name whose answers mix");
  // A kit of the site and its words given, the address is opened by
  // nothing, and the plan goes through; either alone is refused.
  const kit = path.join(tmp(), "kit");
  fs.cpSync(path.join(__dirname, "fixtures", "acme"), kit, { recursive: true });
  fs.writeFileSync(path.join(kit, "brand.json"), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(kit, "brand.json"), "utf8")), url: given }));
  const kitAlone = await run(["plan", given, "--brand", kit], refused);
  assert.equal(kitAlone.code, 1, kitAlone.said);
  assert.ok(kitAlone.said.includes(`launch-film: the page ${given} could not be read (it ${atRefused}): check the address and the network, or give a words.json with --words\n`), kitAlone.said);
  const both = await run(["plan", given, "--brand", kit, "--words", words], refused);
  assert.equal(both.code, 0, both.said);
  assert.ok(!fs.existsSync(started), "easybrandkit was started with a kit given");
  assert.deepEqual(site.asked, []);
  // A name launch-film could not look up is left to easybrandkit, which says
  // so in its own words.
  const gone = `http://gone.lf.test:${site.address().port}/`;
  await run(["plan", gone], { ...refused, NODE_OPTIONS: preload(lookups) });
  assert.equal(fs.readFileSync(started, "utf8"), gone);
  // The user's own site at 127.0.0.1 is read as ever, with easybrandkit.
  const ok = await run(["plan", given]);
  assert.equal(ok.code, 0, ok.said);
  assert.equal(fs.readFileSync(started, "utf8"), given);
});

// Namespaces of a test's own, a network of the loopback alone and a mount
// namespace in which /etc/resolv.conf and /etc/hosts are the test's.
const namespaces = process.platform !== "linux" ? "the namespaces are Linux's"
  : spawnSync("unshare", ["-rmn", "sh", "-c", 'ip link set lo up && mount --bind "$0" "$0"', __filename]).status !== 0 && "unshare -rmn cannot make the namespaces here";

// A DNS server of the test's own, for a script to start in the namespaces:
// on 127.0.0.1:53 it answers A for the names given with 93.184.216.34, and
// takes any other question and answers none; on 127.0.0.2:53 it answers
// nothing at all, as a nameserver that does not answer.
const DNS_SERVER = `const dgram = require("dgram");
function serve(names) {
  const answer = dgram.createSocket("udp4");
  answer.on("message", (query, from) => {
    let at = 12;
    const labels = [];
    while (query[at]) {
      labels.push(query.toString("latin1", at + 1, at + 1 + query[at]));
      at += 1 + query[at];
    }
    const type = query.readUInt16BE(at + 1);
    if (!names.includes(labels.join(".").toLowerCase())) return;
    const head = Buffer.alloc(12);
    query.copy(head, 0, 0, 2);
    head.writeUInt16BE(0x8180, 2);
    head.writeUInt16BE(1, 4);
    head.writeUInt16BE(type === 1 ? 1 : 0, 6);
    const record = type === 1 ? Buffer.from([0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 93, 184, 216, 34]) : Buffer.alloc(0);
    answer.send(Buffer.concat([head, query.subarray(12, at + 5), record]), from.port, from.address);
  });
  const silent = dgram.createSocket("udp4").on("message", () => {});
  return Promise.all([new Promise((resolve) => answer.bind(53, "127.0.0.1", resolve)), new Promise((resolve) => silent.bind(53, "127.0.0.2", resolve))]);
}
`;

// The system waits 6 s here for the first nameserver, which does not answer,
// before it asks the second: a lookup has 10 s, counted from when it starts,
// and waits its turn while those asked before it hold the threads it runs on.
test("a name is looked up for 10 s, counted from when its lookup starts, so one answered past the first nameserver, which does not answer, is found, also after names that hold the lookups' turns", { skip: namespaces, timeout: 120_000 }, () => {
  const dir = tmp();
  const resolv = path.join(dir, "resolv.conf");
  fs.writeFileSync(resolv, "nameserver 127.0.0.2\nnameserver 127.0.0.1\noptions timeout:6 attempts:1\n");
  const script = path.join(dir, "lookups.js");
  fs.writeFileSync(script, `${DNS_SERVER}
const { guardFor } = require(${JSON.stringify(path.join(root, "src", "address.js"))});
serve(["one.lf.test", "live.lf.test"]).then(async () => {
  const guard = guardFor(null);
  const time = async (host) => {
    const at = Date.now();
    const found = await guard.found(host);
    return { found, ms: Date.now() - at };
  };
  const one = await time("one.lf.test");
  // With 4 threads, two lookups at once: two names that get no answer, 12 s
  // each here, hold both turns before live.lf.test is asked.
  const held = [guard.found("a.lf.test"), guard.found("b.lf.test")];
  const live = await time("live.lf.test");
  await Promise.all(held);
  process.stdout.write(JSON.stringify({ one, live }));
  process.exit(0);
});
`);
  const env = { ...process.env, UV_THREADPOOL_SIZE: "4" };
  const r = spawnSync("unshare", ["-rmn", "sh", "-c", 'ip link set lo up && mount --bind "$1" /etc/resolv.conf && exec "$2" "$3"', "sh", resolv, process.execPath, script], { encoding: "utf8", timeout: 90_000, env });
  assert.equal(r.status, 0, r.stderr);
  const { one, live } = JSON.parse(r.stdout);
  assert.deepEqual(one.found, ["93.184.216.34"], `${one.ms} ms`);
  assert.ok(one.ms >= 5_500, `${one.ms} ms`);
  assert.deepEqual(live.found, ["93.184.216.34"], `${live.ms} ms`);
  assert.ok(live.ms >= 15_000, `${live.ms} ms: live.lf.test did not wait its turn`);
});

// libuv runs at most half its threads' lookups at once, 2 of Node's 4: a
// name whose DNS gives no answer holds one as long as the system waits. The
// command starts with 32 threads, 16 lookups at once, where none is set.
test("names whose DNS gives no answer do not hold up the lookup of another name, as the command starts with 32 threads to look names up on", { skip: (namespaces) || noChromeHere, timeout: 120_000 }, () => {
  const dir = tmp();
  const resolv = path.join(dir, "resolv.conf");
  const hosts = path.join(dir, "hosts");
  const asked = path.join(dir, "asked.txt");
  const start = path.join(dir, "start.js");
  fs.writeFileSync(resolv, "nameserver 127.0.0.1\noptions timeout:8 attempts:1\n");
  fs.writeFileSync(hosts, "127.0.0.1 localhost\n93.184.216.34 site.example\n");
  // At the first lookup of the command: a DNS server that takes every
  // question and answers none, and three names a page asked for being
  // looked up, by the system's lookup, as the proxy looks them up.
  fs.writeFileSync(start, `const dgram = require("dgram");
const dns = require("dns");
const fs = require("fs");
const lookup = dns.promises.lookup;
let first = null;
dns.promises.lookup = (host, options) => {
  if (!first) {
    first = new Promise((resolve) => dgram.createSocket("udp4").on("message", () => {}).bind(53, "127.0.0.1", resolve)).then(() => {
      for (const name of ["a.nowhere.test", "b.nowhere.test", "c.nowhere.test"]) dns.lookup(name, { all: true }, () => {});
    });
  }
  return first.then(() => {
    const at = Date.now();
    return lookup.call(dns.promises, host, options).then((found) => {
      fs.appendFileSync(${JSON.stringify(asked)}, host + " " + found.map((one) => one.address).join(",") + " " + (Date.now() - at) + "\\n");
      return found;
    });
  });
};
`);
  const kit = path.join(dir, "kit");
  fs.cpSync(path.join(__dirname, "fixtures", "acme"), kit, { recursive: true });
  fs.writeFileSync(path.join(kit, "brand.json"), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(kit, "brand.json"), "utf8")), url: "https://site.example/" }));
  const env = { ...process.env, LAUNCH_FILM_CHROME: path.join(dir, "no-chrome") };
  delete env.UV_THREADPOOL_SIZE;
  const script = 'ip link set lo up && mount --bind "$1" /etc/resolv.conf && mount --bind "$2" /etc/hosts && exec "$3" --require "$4" "$5" plan https://site.example/ --brand "$6" --out "$7"';
  const r = spawnSync("unshare", ["-rmn", "sh", "-c", script, "sh", resolv, hosts, process.execPath, start, path.join(root, "bin", "launch-film.js"), kit, path.join(dir, "film")], { encoding: "utf8", timeout: 90_000, env });
  // The site's name was found at once; the page could not be fetched, as
  // the namespaces have no network.
  assert.equal(r.status, 1, r.stderr);
  assert.doesNotMatch(r.stderr, /could not be looked up/);
  const lines = (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "").trim().split("\n");
  assert.equal(lines.length, 1, lines.join("\n"));
  const [host, found, ms] = lines[0].split(" ");
  assert.deepEqual([host, found], ["site.example", "93.184.216.34"]);
  assert.ok(Number(ms) < 1_000, `the site's name was found in ${ms} ms`);
});
