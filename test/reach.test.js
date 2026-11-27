"use strict";
// The Chrome that reads a site's words (words.js) sends every request
// through launch-film's own proxy on 127.0.0.1 (chrome.js, proxy.js), which
// holds it to the run's rule for the addresses it opens (web.js): what a
// page asks for, whatever asks, reaches only what the rule lets it, the
// browser looks no name up itself, and its WebRTC sends no UDP. A browser
// that does not hold to that is not used.
const test = require("node:test");
const assert = require("node:assert/strict");
const dgram = require("node:dgram");
const dns = require("node:dns");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const { findChrome, chromeArgs, launch, proxyNotes } = require("../src/chrome");
const { UNRESOLVED } = require("../src/address");
const { readWords, fromChrome } = require("../src/words");
const web = require("../src/web");
const dialLib = require("../src/dial");
const { tmp } = require("./tmp");

const noChrome = !findChrome() && "Chrome not found";
const HTML = { "content-type": "text/html; charset=utf-8" };
// What a page builds in the browser, so its HTML alone has too few headings
// and it is read in Chrome as well.
const BUILT = 'document.body.insertAdjacentHTML("beforeend", "<h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p>");';

// A program of this machine on a port of its own that counts every
// connection it is given, whatever comes on it.
async function listener(t) {
  const one = net.createServer((socket) => {
    one.connections++;
    socket.destroy();
  });
  one.connections = 0;
  one.listen(0, "127.0.0.1");
  await once(one, "listening");
  t.after(() => one.close());
  return one;
}

// A site of the test's own on 127.0.0.1, its pages by path, each request
// kept in asked.
async function site(t, pages) {
  const asked = [];
  const one = http.createServer((req, res) => {
    asked.push(req.url);
    const page = pages[req.url];
    if (typeof page === "function") return page(req, res);
    if (page === undefined) return res.writeHead(404).end();
    const [type, body] = Array.isArray(page) ? page : ["text/html; charset=utf-8", page];
    res.writeHead(200, { "content-type": type }).end(body);
  });
  one.listen(0, "127.0.0.1");
  await once(one, "listening");
  t.after(() => one.close());
  one.asked = asked;
  one.base = `http://127.0.0.1:${one.address().port}`;
  return one;
}

// Chrome takes the last value of a switch it is given twice, so each is
// given once.
test("the Chrome that reads a site is started with every request through launch-film's proxy, no name looked up itself, no HTTP/3 and its WebRTC through a proxy alone, and the Chrome that renders as before", () => {
  const saved = [process.getuid, process.env.LAUNCH_FILM_GPU];
  process.getuid = () => 1000;
  delete process.env.LAUNCH_FILM_GPU;
  try {
    const reads = chromeArgs({ network: true, profile: "/p", proxy: 4567 });
    for (const one of ["--proxy-server=http://127.0.0.1:4567", "--proxy-bypass-list=<-loopback>", "--webrtc-ip-handling-policy=disable_non_proxied_udp", "--host-resolver-rules=MAP * ^NOTFOUND, EXCLUDE 127.0.0.1", "--disable-quic",
      "--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,WebRtcHideLocalIpsWithMdns"]) {
      assert.equal(reads.filter((arg) => arg === one).length, 1, one);
    }
    for (const name of ["proxy-server", "proxy-bypass-list", "webrtc-ip-handling-policy", "host-resolver-rules", "disable-features"]) assert.equal(reads.filter((arg) => arg.startsWith(`--${name}=`)).length, 1, name);
    // The one that renders is started as 0.3.1 started it: offline, behind
    // a proxy where nothing listens.
    assert.deepEqual(chromeArgs({ W: 1920, H: 1080, profile: "/p" }), [
      "--headless=new", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
      "--disable-extensions", "--disable-sync", "--disable-default-apps", "--disable-background-networking",
      "--disable-component-update", "--disable-domain-reliability", "--disable-breakpad", "--metrics-recording-only",
      "--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication",
      "--use-mock-keychain", "--password-store=basic", "--force-color-profile=srgb", "--font-render-hinting=none",
      ...(process.platform === "linux" ? ["--disable-dev-shm-usage"] : []),
      "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>", "--webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--remote-debugging-pipe", "--user-data-dir=/p", "--window-size=1920,1080", "about:blank",
    ]);
  } finally {
    process.getuid = saved[0];
    if (saved[1] === undefined) delete process.env.LAUNCH_FILM_GPU;
    else process.env.LAUNCH_FILM_GPU = saved[1];
  }
});

test("every request of the Chrome that reads a site goes through launch-film's proxy: a page's picture, style, script, frame, data, beacon, WebSocket, service worker's fetch, prefetch and speculation rules on another port of this machine reach nothing, and its own on the address given are read", { skip: noChrome, timeout: 120_000 }, async (t) => {
  const other = await listener(t);
  const far = `127.0.0.1:${other.address().port}`;
  const own = await site(t, {
    "/": `<!doctype html><html lang="en"><title>Acme Notes</title>
<link rel="stylesheet" href="http://${far}/style.css"><script src="http://${far}/script.js"></script><img src="http://${far}/pic.png"><img src="/own.png">
<iframe src="http://${far}/frame"></iframe><iframe src="https://${far}/secure-frame"></iframe>
<link rel="prefetch" href="http://${far}/prefetched">
<script type="speculationrules">{ "prefetch": [{ "source": "list", "urls": ["http://${far}/speculated"] }], "prerender": [{ "source": "list", "urls": ["http://${far}/prerendered"] }] }</script>
<body><script>
fetch("http://${far}/data").catch(() => {});
navigator.sendBeacon("http://${far}/beacon", "x");
try { new WebSocket("ws://${far}/socket"); } catch {}
try { new WebSocket("wss://${far}/secure-socket"); } catch {}
if (navigator.serviceWorker) navigator.serviceWorker.register("/sw.js").catch(() => {});
${BUILT}
</script></body></html>`,
    "/own.png": ["image/png", fs.readFileSync(path.join(__dirname, "fixtures", "acme", "logo-header.png"))],
    "/sw.js": ["text/javascript", `self.addEventListener("install", (e) => e.waitUntil(fetch("http://${far}/from-worker").catch(() => {})));`],
  });
  const said = [];
  const words = await readWords(`${own.base}/`, { log: (text) => said.push(text) });
  assert.deepEqual(said, []);
  assert.deepEqual(words.headings.map((h) => h.text), ["Notes that think with you", "Instant search", "Private by design"]);
  assert.ok(own.asked.includes("/own.png"), own.asked.join(" "));
  assert.equal(other.connections, 0, "another program of this machine was reached");
});

test("a page's WebRTC in the Chrome that reads a site sends no UDP past launch-film's proxy", { skip: noChrome, timeout: 120_000 }, async (t) => {
  const udp = dgram.createSocket("udp4");
  let packets = 0;
  udp.on("message", () => packets++);
  await new Promise((resolve) => udp.bind(0, "127.0.0.1", resolve));
  t.after(() => udp.close());
  const own = await site(t, {
    "/": `<!doctype html><html lang="en"><title>Acme Notes</title><body><script>
const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:${udp.address().port}" }, { urls: "turn:127.0.0.1:${udp.address().port}?transport=udp", username: "a", credential: "b" }] });
peer.createDataChannel("x");
peer.createOffer().then((offer) => peer.setLocalDescription(offer));
${BUILT}
</script></body></html>`,
  });
  const words = await readWords(`${own.base}/`);
  assert.equal(words.headings[0].text, "Notes that think with you");
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(packets, 0, "a packet reached a STUN or TURN server of this machine");
});

test("a page the Chrome that reads a site is led away from, by a redirect or a move of its own to an address the rule refuses, over http or https, is not read, and the reason names where it led and why", { skip: noChrome, timeout: 180_000 }, async (t) => {
  const other = await listener(t);
  const port = other.address().port;
  const own = await site(t, {
    "/to-https": (req, res) => res.writeHead(302, { location: `https://127.0.0.1:${port}/secret` }).end(),
    "/to-http": (req, res) => res.writeHead(302, { location: `http://127.0.0.1:${port}/secret` }).end(),
    "/move-https": `<!doctype html><title>Acme Notes</title><p>Write once.</p><script>location.href = "https://127.0.0.1:${port}/moved";</script>`,
    "/move-http": `<!doctype html><title>Acme Notes</title><p>Write once.</p><script>location.href = "http://127.0.0.1:${port}/moved";</script>`,
    "/reset": (req) => req.socket.destroy(),
    "/move-reset": '<!doctype html><title>Acme Notes</title><p>Write once.</p><script>location.href = "/reset";</script>',
  });
  const guard = web.ruleFor(`${own.base}/`);
  for (const [from, to] of [["/to-https", `https://127.0.0.1:${port}/secret`], ["/to-http", `http://127.0.0.1:${port}/secret`], ["/move-https", `https://127.0.0.1:${port}/moved`], ["/move-http", `http://127.0.0.1:${port}/moved`]]) {
    await assert.rejects(fromChrome(`${own.base}${from}`, { guard }), { message: `it led to ${to}, which is on port ${port}, not 80 or 443`, unread: true }, from);
  }
  // A page of its own that cannot be opened is told as one, as before.
  await assert.rejects(fromChrome(`${own.base}/move-reset`, { guard }), { message: "it led to an address that could not be opened", unread: true });
  await assert.rejects(fromChrome(`${own.base}/reset`, { guard }), { message: "net::ERR_EMPTY_RESPONSE", unread: true });
  assert.equal(other.connections, 0, "another program of this machine was reached");
});

test("a site the proxy cannot reach is told in the words Chrome has for one it cannot reach by itself", { skip: noChrome, timeout: 120_000 }, async (t) => {
  const closed = await listener(t);
  const port = closed.address().port;
  await new Promise((resolve) => closed.close(resolve));
  t.mock.method(dns.promises, "lookup", async (host) => {
    if (host === "acme-notes.example") return [{ address: "93.184.216.34", family: 4 }];
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
  });
  t.mock.method(dialLib.wire, "dial", (address, at, name) => net.connect({ host: "127.0.0.1", port }));
  await assert.rejects(fromChrome("https://acme-notes.example/", { guard: web.ruleFor("https://acme-notes.example/") }), { message: "net::ERR_CONNECTION_REFUSED", unread: true });
  await assert.rejects(fromChrome("https://nowhere.example/", { guard: web.ruleFor("https://nowhere.example/") }), { message: "net::ERR_NAME_NOT_RESOLVED", unread: true });
});

test("the pages of the Chrome that reads a site come through launch-film's proxy, which looks each name up once a run, by the lookup the page's fetch made, and connects where it found it", { skip: noChrome, timeout: 120_000 }, async (t) => {
  const own = await site(t, { "/": `<!doctype html><html lang="en"><title>Acme Notes</title><body><img src="/own.png"><script>${BUILT}</script></body></html>`, "/own.png": ["image/png", fs.readFileSync(path.join(__dirname, "fixtures", "acme", "logo-header.png"))] });
  const asked = [];
  t.mock.method(dns.promises, "lookup", async (host) => {
    asked.push(host);
    if (host === "acme-notes.test") return [{ address: "93.184.216.34", family: 4 }];
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
  });
  const dials = [];
  t.mock.method(dialLib.wire, "dial", (address, port, name) => {
    dials.push(`${name} ${address}:${port}`);
    return net.connect({ host: "127.0.0.1", port: own.address().port });
  });
  const guard = web.setRun("http://acme-notes.test/");
  try {
    const words = await readWords("http://acme-notes.test/", { guard });
    assert.equal(words.headings[0].text, "Notes that think with you");
  } finally {
    web.setRun(null);
  }
  // The browser asks for addresses of its own as well, as for its updates,
  // which the proxy judges as any: their names are not found here.
  assert.deepEqual(asked.filter((host) => host === "acme-notes.test"), ["acme-notes.test"], asked.join(" "));
  assert.ok(own.asked.filter((one) => one === "/").length >= 2 && own.asked.includes("/own.png"), own.asked.join(" "));
  // The fetch's connection and the browser's, which the proxy keeps open
  // for the page's picture.
  assert.ok(dials.length >= 2 && dials.every((one) => /^acme-notes\.test 93\.184\.216\.34:(80|443)$/.test(one)), dials.join("\n"));
});

// A program that starts the machine's Chrome (chrome, as found before any
// test names another) with switches of its own after launch-film's, which
// Chrome takes in their place, as a Chrome policy can make it do too.
const chrome = findChrome();
function wrapped(switches) {
  const file = path.join(tmp(), "chrome");
  fs.writeFileSync(file, `#!/bin/sh\nexec ${JSON.stringify(chrome)} "$@" ${switches}\n`, { mode: 0o755 });
  return file;
}

test("a Chrome that sends a request past launch-film's proxy, or whose WebRTC sends UDP, is not used to read a site, and the plan goes on with the words of the page's HTML", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome"), timeout: 180_000 }, async (t) => {
  const other = await listener(t);
  const own = await site(t, { "/": `<!doctype html><html lang="en"><title>Acme Notes</title><h1>Notes that think with you</h1><p>Write once.</p><img src="http://127.0.0.1:${other.address().port}/pic.png">` });
  const saved = process.env.LAUNCH_FILM_CHROME;
  t.after(() => {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CHROME;
    else process.env.LAUNCH_FILM_CHROME = saved;
  });
  const helps = "so it was not used: a page could have it reach an address launch-film does not open without launch-film judging that address: lift that policy, or set LAUNCH_FILM_CHROME to Chrome's own program or to another Chrome";
  for (const [switches, why] of [
    ["--no-proxy-server", `Chrome does not send its requests through launch-film's proxy, as a Chrome policy (ProxyMode, ProxySettings or ProxyBypassList) or a program that starts it with switches of its own makes it do, ${helps}`],
    ["--proxy-bypass-list=*.example", `Chrome sends its requests for this machine's own addresses past launch-film's proxy, as a Chrome policy (ProxyMode, ProxySettings or ProxyBypassList) or a program that starts it with switches of its own makes it do, ${helps}`],
    ["--webrtc-ip-handling-policy=default", `Chrome's WebRTC sends UDP past launch-film's proxy, as a Chrome policy (WebRtcIPHandling) or a program that starts it with switches of its own makes it do, ${helps}`],
  ]) {
    process.env.LAUNCH_FILM_CHROME = wrapped(switches);
    const said = [];
    const words = await readWords(`${own.base}/`, { log: (text) => said.push(text) });
    assert.deepEqual(said, [`Chrome could not read the page (${why}).\n`], switches);
    assert.equal(words.headings[0].text, "Notes that think with you", switches);
  }
  assert.equal(other.connections, 0, "another program of this machine was reached");
  assert.deepEqual(own.asked, ["/", "/", "/"], "the page was opened in Chrome");
});

// The run's environment as it was, once a test that changes it has run.
function restoring(t, names) {
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

// fromChrome judges the address itself before any Chrome is looked at, as
// a caller of its own may hand it one no rule judged.
test("an address the rule refuses is not opened in Chrome, which is not even started", { skip: process.platform === "win32" && "a shell script stands in for Chrome" }, async (t) => {
  const started = path.join(tmp(), "started");
  const stand = path.join(tmp(), "chrome");
  fs.writeFileSync(stand, `#!/bin/sh\n: > ${JSON.stringify(started)}\nexit 1\n`, { mode: 0o755 });
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = stand;
  await assert.rejects(fromChrome("http://10.0.0.5/", { guard: web.ruleFor("https://acme-notes.example/") }), { message: "it is not on the public internet", unread: true });
  assert.ok(!fs.existsSync(started), "Chrome was started");
});

test("the notes on what the proxy refused name each address once, the first three and how many more, each on one line, and leave out a name not found, what Chrome asked for before a page was read and its own push channel", () => {
  const page = "http://127.0.0.1:3000/";
  assert.deepEqual(proxyNotes([
    { what: "update.example:443", why: "is at 10.0.0.1, an address not on the public internet", page: "" },
    { what: "mtalk.google.com:5228", why: "is on port 5228, not 80 or 443", page },
    { what: "nowhere.example:443", why: UNRESOLVED, page },
    { what: "http://127.0.0.1:5173/src/app.js", why: "is on port 5173, not 80 or 443", page },
  ]), [`While launch-film read ${page}, the browser asked for http://127.0.0.1:5173/src/app.js, which is on port 5173, not 80 or 443: it was not reached.`]);
  const five = [1, 2, 3, 4, 5].map((n) => ({ what: `http://127.0.0.1:${5170 + n}/`, why: `is on port ${5170 + n}, not 80 or 443`, page: `${page}?\n${"x".repeat(400)}` }));
  const notes = proxyNotes(five);
  assert.equal(notes.length, 4, notes.join("\n"));
  assert.ok(notes.slice(0, 3).every((note) => /^While launch-film read http:\/\/127\.0\.0\.1:3000\/\?.*\.\.\.x+, the browser asked for /.test(note) && note.length < 450), notes.join("\n"));
  assert.equal(notes[3], "2 more addresses the browser asked for were not reached either.");
  assert.deepEqual(proxyNotes(five.slice(0, 3), true).slice(3), ["At least 1 more address the browser asked for was not reached either."]);
  assert.deepEqual(proxyNotes(five.slice(0, 4), true).slice(3), ["At least 2 more addresses the browser asked for were not reached either."]);
  assert.deepEqual(proxyNotes([]), []);
});

test("the notes of the Chrome that reads a site name what its page took from an address launch-film does not open, the first three and how many more", { skip: noChrome, timeout: 120_000 }, async (t) => {
  const other = await listener(t);
  const port = other.address().port;
  const far = `127.0.0.1:${port}`;
  const own = await site(t, { "/": `<!doctype html><html lang="en"><title>Acme Notes</title><body>${["a", "b", "c", "d", "e"].map((n) => `<img src="http://${far}/${n}.png">`).join("")}<script>${BUILT}</script></body></html>` });
  const notes = [];
  const words = await readWords(`${own.base}/`, { notes });
  assert.equal(words.headings[0].text, "Notes that think with you");
  const of = (n) => `While launch-film read ${own.base}/, the browser asked for http://${far}/${n}.png, which is on port ${port}, not 80 or 443: it was not reached.`;
  assert.equal(notes.length, 4, notes.join("\n"));
  assert.equal(new Set(notes.slice(0, 3)).size, 3, notes.join("\n"));
  assert.ok(notes.slice(0, 3).every((note) => ["a", "b", "c", "d", "e"].some((n) => note === of(n))), notes.join("\n"));
  assert.equal(notes[3], "2 more addresses the browser asked for were not reached either.");
  assert.equal(other.connections, 0, "another program of this machine was reached");
});

test("a plan's notes name what the Chrome that read the page was refused, and pass on the notes of a kit's own on what easybrandkit's browser did not reach, and no other of its notes", { skip: noChrome, timeout: 180_000 }, async (t) => {
  const other = await listener(t);
  const port = other.address().port;
  const own = await site(t, { "/": `<!doctype html><html lang="en"><title>Acme Notes</title><body><img src="http://127.0.0.1:${port}/pic.png"><script>${BUILT}</script></body></html>` });
  const kit = path.join(tmp(), "kit");
  fs.cpSync(path.join(__dirname, "fixtures", "acme"), kit, { recursive: true });
  const brandFile = path.join(kit, "brand.json");
  const theirs = `While easybrandkit read ${own.base}/, the browser asked for http://127.0.0.1:5173/src/app.js, which is on port 5173, not 80 or 443: it was not reached.`;
  fs.writeFileSync(brandFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(brandFile, "utf8")), url: `${own.base}/`, notes: [theirs, "No logo was found on the page itself.", `${theirs}\nlaunch-film: done`, "1 more address the browser asked for was not reached either."] }));
  const out = path.join(tmp(), "film");
  const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", `${own.base}/`, "--brand", kit, "--out", out], { stdio: ["ignore", "pipe", "pipe"] });
  let said = "";
  child.stderr.on("data", (d) => (said += d));
  child.stdout.on("data", (d) => (said += d));
  const [code] = await once(child, "close");
  assert.equal(code, 0, said);
  const notes = said.split("\n").filter((line) => line.startsWith("note: "));
  assert.deepEqual(notes, [`note: ${theirs}`, "note: 1 more address the browser asked for was not reached either.",
    `note: While launch-film read ${own.base}/, the browser asked for http://127.0.0.1:${port}/pic.png, which is on port ${port}, not 80 or 443: it was not reached.`], said);
  assert.equal(other.connections, 0, "another program of this machine was reached");
});

// The Preferences launch writes into the profile before Chrome starts, which
// a program standing in for Chrome copies out before it starts Chrome.
test("the Chrome that reads a site starts with a profile that has it predict no address and its WebRTC send UDP through a proxy alone, and the Chrome that renders with one that names its downloads alone", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome"), timeout: 120_000 }, async (t) => {
  const kept = path.join(tmp(), "Preferences");
  const stand = path.join(tmp(), "chrome");
  fs.writeFileSync(stand, `#!/bin/sh\nfor a in "$@"; do case "$a" in --user-data-dir=*) cp "\${a#--user-data-dir=}/Default/Preferences" ${JSON.stringify(kept)};; esac; done\nexec ${JSON.stringify(chrome)} "$@"\n`, { mode: 0o755 });
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = stand;
  const seen = {};
  for (const network of [true, false]) {
    const browser = await launch({ W: 400, H: 300, network });
    browser.close();
    seen[network] = JSON.parse(fs.readFileSync(kept, "utf8"));
  }
  assert.deepEqual(seen.true.net, { network_prediction_options: 2 });
  assert.deepEqual(seen.true.webrtc, { ip_handling_policy: "disable_non_proxied_udp", ip_handling_url: [] });
  assert.deepEqual(Object.keys(seen.false), ["download"]);
});

// The check of the browser's WebRTC hears only what reaches its port: where
// a datagram of launch-film's own does not come there, as behind a firewall
// that drops UDP to 127.0.0.1, it would hear none of the browser's either.
test("a Chrome whose WebRTC cannot be checked, as where launch-film's own datagram to a port of its own on 127.0.0.1 does not come, is not used to read a site, and the plan goes on with the words of the page's HTML", { skip: noChrome, timeout: 120_000 }, async (t) => {
  const own = await site(t, { "/": `<!doctype html><html lang="en"><title>Acme Notes</title><h1>Notes that think with you</h1><p>Write once.</p><script>${BUILT}</script>` });
  const send = dgram.Socket.prototype.send;
  // launch-film's own mark is 16 bytes: it goes nowhere.
  t.mock.method(dgram.Socket.prototype, "send", function (message, ...rest) {
    if (Buffer.isBuffer(message) && message.length === 16) return undefined;
    return send.call(this, message, ...rest);
  });
  const said = [];
  const words = await readWords(`${own.base}/`, { log: (text) => said.push(text) });
  assert.deepEqual(said, ["Chrome could not read the page (launch-film could not check that Chrome's WebRTC sends no UDP past its proxy, as a datagram it sent to a port of its own on 127.0.0.1 did not come there, " +
    "as a firewall of this machine that drops UDP to 127.0.0.1 makes it do, so Chrome was not used: one whose WebRTC sends UDP could have a page send UDP to an address launch-film does not open. Let this machine's programs send UDP to 127.0.0.1).\n"]);
  assert.deepEqual(words.headings.map((h) => h.text), ["Notes that think with you"]);
});

// Certificates of a test site's own, made with openssl.
const openssl = spawnSync("openssl", ["version"], { encoding: "utf8" }).status === 0;
function openssls(dir, ...runs) {
  for (const args of runs) {
    const made = spawnSync("openssl", args, { cwd: dir, encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
  }
}

test("the fetch of a site certificate's issuer, from the address the certificate names on a port of this machine, reaches nothing but launch-film's proxy, which refuses it, and the notes name it", { skip: noChrome || (!openssl && "no openssl to make the test site's certificates"), timeout: 120_000 }, async (t) => {
  const https = require("node:https");
  const other = await listener(t);
  const port = other.address().port;
  // A site whose certificate an issuer of its own signed, which it does not
  // send, so the browser fetches it from the address the certificate names.
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "ext.cnf"), `[inter]\nbasicConstraints = critical,CA:true\nkeyUsage = critical,keyCertSign,cRLSign\n[leaf]\nbasicConstraints = CA:false\nkeyUsage = critical,digitalSignature\nextendedKeyUsage = serverAuth\nsubjectAltName = IP:127.0.0.1\nauthorityInfoAccess = caIssuers;URI:http://127.0.0.1:${port}/issuer.crt\n`);
  const key = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"];
  openssls(dir,
    ["req", "-x509", ...key, "-keyout", "root-key.pem", "-out", "root.pem", "-days", "2", "-subj", "/CN=Root"],
    ["req", ...key, "-keyout", "inter-key.pem", "-out", "inter.csr", "-subj", "/CN=Issuer"],
    ["x509", "-req", "-in", "inter.csr", "-CA", "root.pem", "-CAkey", "root-key.pem", "-CAcreateserial", "-out", "inter.pem", "-days", "2", "-extfile", "ext.cnf", "-extensions", "inter"],
    ["req", ...key, "-keyout", "leaf-key.pem", "-out", "leaf.csr", "-subj", "/CN=127.0.0.1"],
    ["x509", "-req", "-in", "leaf.csr", "-CA", "inter.pem", "-CAkey", "inter-key.pem", "-CAcreateserial", "-out", "leaf.pem", "-days", "2", "-extfile", "ext.cnf", "-extensions", "leaf"]);
  const one = https.createServer({ key: fs.readFileSync(path.join(dir, "leaf-key.pem")), cert: fs.readFileSync(path.join(dir, "leaf.pem")) }, (req, res) => res.writeHead(200, HTML).end(`<!doctype html><title>Acme Notes</title><body><script>${BUILT}</script></body>`));
  one.listen(0, "127.0.0.1");
  await once(one, "listening");
  t.after(() => one.close());
  const given = `https://127.0.0.1:${one.address().port}/`;
  const notes = [];
  await assert.rejects(fromChrome(given, { guard: web.ruleFor(given), notes }), { message: "net::ERR_CERT_AUTHORITY_INVALID", unread: true });
  assert.deepEqual(notes, [`While launch-film read ${given}, the browser asked for http://127.0.0.1:${port}/issuer.crt, which is on port ${port}, not 80 or 443: it was not reached.`]);
  assert.equal(other.connections, 0, "nothing reached the program the certificate's address names");
});

test("a page's WebAuthn check of another name, which Chrome asks for at its well-known address, goes through launch-film's proxy, which refuses a name that answers 127.0.0.1, and the notes name it", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 120_000 }, async (t) => {
  const https = require("node:https");
  const dir = tmp();
  openssls(dir, ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=site.test", "-addext", "subjectAltName=DNS:site.test"]);
  const one = https.createServer({ key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) }, (req, res) => res.writeHead(200, HTML).end(`<!doctype html><html lang="en"><title>Acme Notes</title><body><script>
navigator.credentials.get({ publicKey: { challenge: new Uint8Array(16), rpId: "rp.test", timeout: 5000 } }).catch(() => {});
${BUILT}
</script></body></html>`));
  one.listen(0, "127.0.0.1");
  await once(one, "listening");
  t.after(() => one.close());
  // The site on the public internet, which the proxy reaches here, and
  // rp.test at this machine's address. Chrome takes the site's certificate
  // as a machine that trusts it would.
  t.mock.method(dns.promises, "lookup", async (host) => {
    if (host === "site.test") return [{ address: "93.184.216.34", family: 4 }];
    if (host === "rp.test") return [{ address: "127.0.0.1", family: 4 }];
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
  });
  t.mock.method(dialLib.wire, "dial", () => net.connect({ host: "127.0.0.1", port: one.address().port }));
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = wrapped("--ignore-certificate-errors");
  const given = `https://site.test:${one.address().port}/`;
  const notes = [];
  const words = await fromChrome(given, { guard: web.ruleFor(given), notes });
  assert.equal(words.headings[0].text, "Notes that think with you");
  assert.deepEqual(notes, [`While launch-film read ${given}, the browser asked for rp.test:443, which is at 127.0.0.1, an address not on the public internet: it was not reached.`]);
});
