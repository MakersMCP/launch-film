"use strict";
// The Chrome that reads a site's words (words.js) sends its requests
// through launch-film's own proxy on 127.0.0.1 (chrome.js, proxy.js), which
// holds each to the run's rule for the addresses it opens (web.js): what a
// page asks for, whatever asks, reaches only what the rule lets it, the
// browser looks no name up itself, and its WebRTC sends no UDP. A browser
// that does not hold to that is not used. One host alone it sends past the
// proxy, that of Chrome's own updater, and what is asked of that host ends
// inside the browser.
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
const { findChrome, chromeArgs, launch, proxyNotes, updaterWhy, throughProxy, missedProxy, DROPPED, UPDATER_HOST } = require("../src/chrome");
const { UNRESOLVED } = require("../src/address");
const { OWN_NAME } = require("../src/proxy");
const { readWords, fromChrome } = require("../src/words");
const web = require("../src/web");
const dialLib = require("../src/dial");
const { tmp, sh, noChromeHere, pidIn, alive } = require("./tmp");

const noChrome = (!findChrome() && "Chrome not found") || noChromeHere;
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
// given once, and each list is held whole and in its order: one entry taken
// out, moved or changed fails here. What each entry of the Chrome that reads
// a site ends is told at it (chrome.js chromeArgs).
test("the Chrome that reads a site is started with its requests through launch-film's proxy but those for Chrome's updater, which end in its own lookup, no name looked up itself, no HTTP/3, its WebRTC through a proxy alone and what Chrome asks for by itself off or asked of a port it refuses, and the Chrome that renders as before", () => {
  const saved = [process.getuid, process.env.LAUNCH_FILM_GPU];
  process.getuid = () => 1000;
  delete process.env.LAUNCH_FILM_GPU;
  try {
    assert.equal(UPDATER_HOST, "update.googleapis.com");
    const reads = chromeArgs({ W: 1440, H: 900, network: true, profile: "/p", proxy: 4567 });
    assert.deepEqual(reads, [
      "--headless=new", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
      "--disable-extensions", "--disable-sync", "--disable-default-apps", "--disable-background-networking",
      "--disable-component-update", "--disable-domain-reliability", "--disable-breakpad", "--metrics-recording-only",
      "--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,WebRtcHideLocalIpsWithMdns,CertVerificationNetworkTime,NetworkTimeServiceQuerying,AimEnabled,SafeBrowsingHashPrefixRealTimeLookups",
      "--use-mock-keychain", "--password-store=basic", "--force-color-profile=srgb", "--font-render-hinting=none", "--disable-lcd-text",
      ...(process.platform === "linux" ? ["--disable-dev-shm-usage"] : []),
      "--host-resolver-rules=MAP * ^NOTFOUND, EXCLUDE 127.0.0.1", "--disable-quic",
      "--gaia-url=http://127.0.0.1:9/", "--gcm-checkin-url=http://127.0.0.1:9/", "--disable-auto-reload",
      "--proxy-server=http://127.0.0.1:4567", "--proxy-bypass-list=<-loopback>;update.googleapis.com", "--webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--remote-debugging-pipe", "--user-data-dir=/p", "--window-size=1440,900", "about:blank",
    ]);
    // The one that renders is started as 0.3.1 started it, but for the
    // letters' colored edges, which are off since 0.4.4: offline, behind
    // a proxy at 127.0.0.1:9, where launch-film runs none, and with no host
    // sent past it.
    const renders = chromeArgs({ W: 1920, H: 1080, profile: "/p" });
    assert.deepEqual(renders, [
      "--headless=new", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
      "--disable-extensions", "--disable-sync", "--disable-default-apps", "--disable-background-networking",
      "--disable-component-update", "--disable-domain-reliability", "--disable-breakpad", "--metrics-recording-only",
      "--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication",
      "--use-mock-keychain", "--password-store=basic", "--force-color-profile=srgb", "--font-render-hinting=none", "--disable-lcd-text",
      ...(process.platform === "linux" ? ["--disable-dev-shm-usage"] : []),
      "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>", "--webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--remote-debugging-pipe", "--user-data-dir=/p", "--window-size=1920,1080", "about:blank",
    ]);
    for (const [args, names] of [[reads, ["proxy-server", "proxy-bypass-list", "webrtc-ip-handling-policy", "host-resolver-rules", "disable-features", "gaia-url", "gcm-checkin-url"]], [renders, ["proxy-server", "proxy-bypass-list", "webrtc-ip-handling-policy", "disable-features"]]]) {
      for (const name of names) assert.equal(args.filter((arg) => arg.startsWith(`--${name}`)).length, 1, name);
    }
  } finally {
    process.getuid = saved[0];
    if (saved[1] === undefined) delete process.env.LAUNCH_FILM_GPU;
    else process.env.LAUNCH_FILM_GPU = saved[1];
  }
});

test("the requests of a page in the Chrome that reads a site go through launch-film's proxy: its picture, style, script, frame, data, beacon, WebSocket, service worker's fetch, prefetch and speculation rules on another port of this machine reach nothing, and its own on the address given are read", { skip: noChrome, timeout: 120_000 }, async (t) => {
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
  // The browser may ask the proxy for addresses of its own as well, which
  // it judges as any: their names are not found here.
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
  fs.writeFileSync(file, `#!/bin/sh\nexec ${sh(chrome)} "$@" ${switches}\n`, { mode: 0o755 });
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

// The errors of a connection closed under Chrome (chrome.js DROPPED), one more on macOS.
const FIVE = ["net::ERR_CONNECTION_CLOSED", "net::ERR_CONNECTION_ABORTED", "net::ERR_SOCKET_NOT_CONNECTED", "net::ERR_CERT_VERIFIER_CHANGED", "net::ERR_NETWORK_CHANGED", ...(process.platform === "darwin" ? ["net::ERR_CONNECTION_RESET"] : [])];
const HELPS = "so it was not used: a page could have it reach an address launch-film does not open without launch-film judging that address: lift that policy, or set LAUNCH_FILM_CHROME to Chrome's own program or to another Chrome";
const PAST_FIRST = `Chrome does not send its requests through launch-film's proxy, as a Chrome policy (ProxyMode, ProxySettings or ProxyBypassList) or a program that starts it with switches of its own makes it do, ${HELPS}`;
const PAST_OWN = `Chrome sends its requests for this machine's own addresses past launch-film's proxy, as a Chrome policy (ProxyMode, ProxySettings or ProxyBypassList) or a program that starts it with switches of its own makes it do, ${HELPS}`;
const unreachable = (why) => `Chrome could not connect to the proxy its requests go through (${why}), so it was not used: let Chrome connect to 127.0.0.1, which a firewall of this machine can keep it from`;
const closedTwice = (why) => `Chrome's connection for launch-film's check of its proxy was closed twice before the request came to the proxy (${why}), as Chrome closes its connections when an address of this machine changes, so Chrome was not used: run again, and if this comes again, a Chrome policy (ProxyMode, ProxySettings or ProxyBypassList) or a program that starts Chrome with switches of its own may send its requests elsewhere: lift that policy, or set LAUNCH_FILM_CHROME to Chrome's own program or to another Chrome`;

// A stand-in for the Chrome that reads a site and its proxy, for the check
// of chrome.js throughProxy. `answers` gives, for each address of the check
// by its number, what each Page.navigate of it comes to, in turn: "through"
// (the proxy got it and the page came), { through, errorText } (the proxy
// got it and the browser still answered with an error), an error's text or
// "" (the proxy got nothing), or "silent" (no answer). The browser says it
// asked for an address as it is asked, unless it is `quiet`. asked keeps the
// number of each Page.navigate; a call the test did not plan fails with
// words that say which and is kept in unexpected, so a third ask, or one
// after an error that gets none, reads as what it is.
function checking(answers, { accepted = 1, quiet = false } = {}) {
  const proxy = { port: 41234, token: "0123456789abcdef01234567", through: new Set(), accepted };
  const left = Object.fromEntries(Object.entries(answers).map(([n, list]) => [n, [...list]]));
  const listeners = new Set();
  const asked = [];
  const unexpected = [];
  const odd = (what) => {
    unexpected.push(what);
    return new Error(`the stand-in browser got a call the test did not plan: ${what}`);
  };
  const page = {
    sessionId: "CHECK",
    targetId: "CHECK-TAB",
    call: async (method, params = {}) => {
      if (method === "Network.enable") return {};
      if (method === "Runtime.evaluate") return { result: { value: "asked" } };
      if (method !== "Page.navigate") throw odd(method);
      const n = Number(/\/(\d)$/.exec(params.url)[1]);
      asked.push(n);
      const next = (left[n] || []).shift();
      if (next === undefined) throw odd(`Page.navigate of the check's address ${n} (${params.url}), asked ${asked.length - 1} times before`);
      if (!quiet) for (const listener of [...listeners]) listener({ sessionId: "CHECK", method: "Network.requestWillBeSent", params: { request: { url: params.url } } });
      if (next === "silent") return new Promise(() => {});
      if (next === "through" || (next && next.through)) proxy.through.add(n);
      const errorText = typeof next === "string" ? (next === "through" ? "" : next) : next.errorText;
      return errorText ? { frameId: "F", loaderId: `L${asked.length}`, errorText } : { frameId: "F", loaderId: `L${asked.length}` };
    },
  };
  const browser = {
    page: async () => page,
    on: (fn) => listeners.add(fn),
    off: (fn) => listeners.delete(fn),
    send: async (method) => {
      if (method !== "Target.closeTarget") throw odd(method);
      return {};
    },
  };
  return { browser, proxy, asked, unexpected };
}
const ALL_THROUGH = { 1: ["through"], 2: ["through"], 3: ["through"], 4: ["through"] };

// Chrome 158 closed its connections once as it started, where launch-film
// checks that it sends its requests through the proxy: a check's address
// asked for at that moment would end with an error of a connection the
// browser closed itself, and the check would fail though Chrome sends its
// requests through the proxy. Chrome 155 ended a check's address so when an
// address of the machine changed as it connected, and 0.3.2 refused that
// Chrome.
// Such an address is asked for once more, and passes only as any address of
// the check does, by coming to the proxy. A second failure of that kind is
// told as what it is, with the advice to run again before that of a Chrome
// that sends its requests elsewhere; any other is told as before.
test("an address of the start check that the proxy did not get, whose answer is an error of a connection Chrome closed itself, is asked for once more and passes only by coming to the proxy, and a second failure is told in the words of a first", { timeout: 20_000 }, async () => {
  for (const errorText of FIVE) {
    for (const n of [1, 3]) {
      const one = checking({ ...ALL_THROUGH, [n]: [errorText, "through"] });
      assert.equal(await throughProxy(one.browser, one.proxy), null, `${errorText} at ${n}`);
      assert.deepEqual(one.asked, n === 1 ? [1, 1, 2, 3, 4] : [1, 2, 3, 3, 4], `${errorText} at ${n}`);
      assert.deepEqual(one.unexpected, []);
    }
  }
  // A second failure ends the check with what the browser said the second
  // time, in the words a first failure of that kind has, or for one of the
  // four in words of its own, and there is no third ask.
  for (const [n, second, words] of [
    [1, "net::ERR_CONNECTION_CLOSED", closedTwice("net::ERR_CONNECTION_CLOSED")],
    [1, "net::ERR_NAME_NOT_RESOLVED", PAST_FIRST],
    [1, "net::ERR_PROXY_CONNECTION_FAILED", unreachable("net::ERR_PROXY_CONNECTION_FAILED")],
    [2, "net::ERR_HTTP_RESPONSE_CODE_FAILURE", PAST_OWN],
    [4, "net::ERR_SOCKET_NOT_CONNECTED", closedTwice("net::ERR_SOCKET_NOT_CONNECTED")],
    [3, "net::ERR_CERT_VERIFIER_CHANGED", closedTwice("net::ERR_CERT_VERIFIER_CHANGED")],
    [2, "net::ERR_NETWORK_CHANGED", closedTwice("net::ERR_NETWORK_CHANGED")],
  ]) {
    const one = checking({ ...ALL_THROUGH, [n]: ["net::ERR_NETWORK_CHANGED", second] });
    const missed = await throughProxy(one.browser, one.proxy);
    assert.deepEqual(missed, { n, errorText: second }, second);
    assert.equal(missedProxy(missed, one.proxy), words, second);
    assert.deepEqual(one.asked, [...[1, 2, 3, 4].slice(0, n - 1), n, n], second);
    assert.deepEqual(one.unexpected, []);
  }
});

// What the check refuses at once it still refuses at once: an address the
// proxy got passes whatever the browser said of it, and one that came to
// the proxy's port past it got the proxy's 400, which Chrome 155 told as
// net::ERR_HTTP_RESPONSE_CODE_FAILURE (127.0.0.1 and localhost; [::1], where
// the proxy does not listen, net::ERR_CONNECTION_REFUSED), as a page from
// elsewhere tells no error at all.
test("the start check asks no address again that the proxy got, that came past it, that failed in another way or that came from elsewhere, and says what it said before", { timeout: 20_000 }, async () => {
  for (const errorText of FIVE) {
    const one = checking({ ...ALL_THROUGH, 2: [{ through: true, errorText }] });
    assert.equal(await throughProxy(one.browser, one.proxy), null, errorText);
    assert.deepEqual(one.asked, [1, 2, 3, 4], errorText);
  }
  for (const [n, errorText, words] of [
    [2, "net::ERR_HTTP_RESPONSE_CODE_FAILURE", PAST_OWN],
    [3, "net::ERR_HTTP_RESPONSE_CODE_FAILURE", PAST_OWN],
    [4, "net::ERR_CONNECTION_REFUSED", PAST_OWN],
    [1, "", PAST_FIRST],
    [2, "", PAST_OWN],
    [1, "net::ERR_NAME_NOT_RESOLVED", PAST_FIRST],
    [1, "net::ERR_PROXY_CONNECTION_FAILED", unreachable("net::ERR_PROXY_CONNECTION_FAILED")],
    [1, "net::ERR_EMPTY_RESPONSE", PAST_FIRST],
    [3, "net::ERR_TIMED_OUT", PAST_OWN],
    [1, "net::ERR_ABORTED", PAST_FIRST],
  ]) {
    const one = checking({ ...ALL_THROUGH, [n]: [errorText] });
    const missed = await throughProxy(one.browser, one.proxy);
    assert.deepEqual(missed, { n, errorText }, `${errorText} at ${n}`);
    assert.equal(missedProxy(missed, one.proxy), words, `${errorText} at ${n}`);
    assert.deepEqual(one.asked, [...[1, 2, 3, 4].slice(0, n - 1), n], `${errorText} at ${n}`);
    assert.deepEqual(one.unexpected, []);
  }
});

// A proxy the browser cannot reach is told by the 15 s in which it took no
// connection once the first address was asked for: then no address is asked
// again. Asked a second time, the browser has asked for that address
// before, and the 15 s begin at once, here with a browser that never says
// it asked.
test("the start check's wait for a proxy that took no connection holds on a second ask of the first address, begins at once then, and asks nothing once it has run out", { timeout: 20_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const turns = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  for (const [answers, asked, quiet] of [[{ 1: ["silent"] }, [1], false], [{ 1: ["net::ERR_CONNECTION_CLOSED", "silent"] }, [1, 1], true]]) {
    const one = checking(answers, { accepted: 0, quiet });
    let missed;
    const checked = throughProxy(one.browser, one.proxy).then((value) => (missed = value));
    await turns();
    t.mock.timers.tick(14_999);
    await turns();
    assert.equal(missed, undefined, "the wait ended before its 15 s");
    t.mock.timers.tick(1);
    await turns();
    assert.notEqual(missed, undefined, `the wait did not end 15 s after the ${asked.length === 1 ? "first" : "second"} ask`);
    await checked;
    assert.deepEqual(missed, { n: 1, errorText: "", unanswered: 15_000 });
    assert.equal(missedProxy(missed, one.proxy), unreachable("its connection to 127.0.0.1:41234 got no answer in 15 s"));
    assert.deepEqual(one.asked, asked);
    assert.deepEqual(one.unexpected, []);
  }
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
  fs.writeFileSync(stand, `#!/bin/sh\n: > ${sh(started)}\nexit 1\n`, { mode: 0o755 });
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = stand;
  await assert.rejects(fromChrome("http://10.0.0.5/", { guard: web.ruleFor("https://acme-notes.example/") }), { message: "it is not on the public internet", unread: true });
  assert.ok(!fs.existsSync(started), "Chrome was started");
});

// The host of Chrome's updater, which the Chrome that reads a site keeps in
// (chrome.js UPDATER_HOST), is read as Chrome reads a host for its bypass
// list: in any case, on any port and with any user before it. A name beside
// it is another host, which the run's rule judges as any. An address on it
// is refused before any Chrome is looked at, with why, and not in Chrome's
// own words for it, which are that the name was not found. The page's
// fetch is launch-film's own and goes on as before: here a server of the
// test's stands in for the host and has no page.
test("an address on the host of Chrome's updater is not opened in Chrome, which is not even started, and the run is told why", { skip: process.platform === "win32" && "a shell script stands in for Chrome" }, async (t) => {
  const started = path.join(tmp(), "started");
  const stand = path.join(tmp(), "chrome");
  fs.writeFileSync(stand, `#!/bin/sh\n: > ${sh(started)}\nexit 1\n`, { mode: 0o755 });
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = stand;
  const host = await site(t, {});
  t.mock.method(dns.promises, "lookup", async (name) => {
    if (name === UPDATER_HOST) return [{ address: "93.184.216.34", family: 4 }];
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: "ENOTFOUND" });
  });
  t.mock.method(dialLib.wire, "dial", () => net.connect({ host: "127.0.0.1", port: host.address().port }));
  const why = `is on ${UPDATER_HOST}, where launch-film's Chrome opens nothing because Chrome's own reports go there`;
  for (const url of [`https://${UPDATER_HOST}/service/update2/json`, "http://Update.GoogleApis.Com:8080/", `https://user:word@${UPDATER_HOST}/`, "https://%75pdate.googleapis.com/"]) {
    assert.equal(updaterWhy(url), why, url);
    await assert.rejects(fromChrome(url), { message: `it ${why}`, unread: true }, url);
  }
  for (const url of [`https://${UPDATER_HOST}./`, `https://sub.${UPDATER_HOST}/`, "https://notupdate.googleapis.com/", "https://googleapis.com/", `https://${UPDATER_HOST}.example.test/`, UPDATER_HOST]) {
    assert.equal(updaterWhy(url), "", url);
  }
  const given = `http://${UPDATER_HOST}/`;
  const said = [];
  await assert.rejects(readWords(given, { log: (text) => said.push(text) }), { message: `the page ${given} could not be read (it ${why}): check the address and the network, or give a words.json with --words` });
  assert.deepEqual(said, [`Chrome could not read the page (it ${why}).\n`]);
  assert.deepEqual(host.asked, ["/"]);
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

// The Preferences and the Local State launch writes into the profile before
// Chrome starts, which a program standing in for Chrome copies out before it
// starts Chrome.
test("the Chrome that reads a site starts with a profile that has it predict no address, send its WebRTC's UDP through a proxy alone and ask Google nothing about a page that failed, the Chrome that renders with one that names its downloads alone, and each with its DNS over HTTPS off", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome"), timeout: 120_000 }, async (t) => {
  const stand = path.join(tmp(), "chrome");
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = stand;
  const seen = {};
  for (const network of [true, false]) {
    const kept = tmp();
    fs.writeFileSync(stand, `#!/bin/sh\nfor a in "$@"; do case "$a" in --user-data-dir=*) cp "\${a#--user-data-dir=}/Default/Preferences" "\${a#--user-data-dir=}/Local State" ${sh(kept)};; esac; done\nexec ${sh(chrome)} "$@"\n`, { mode: 0o755 });
    const browser = await launch({ W: 400, H: 300, network });
    browser.close();
    seen[network] = Object.fromEntries(["Preferences", "Local State"].map((name) => [name, JSON.parse(fs.readFileSync(path.join(kept, name), "utf8"))]));
  }
  const reads = seen.true.Preferences;
  assert.deepEqual(Object.keys(reads), ["download", "net", "webrtc", "alternate_error_pages"]);
  assert.deepEqual(reads.net, { network_prediction_options: 2 });
  assert.deepEqual(reads.webrtc, { ip_handling_policy: "disable_non_proxied_udp", ip_handling_url: [] });
  assert.deepEqual(reads.alternate_error_pages, { enabled: false });
  assert.deepEqual(Object.keys(seen.false.Preferences), ["download"]);
  for (const network of [true, false]) assert.deepEqual(seen[network]["Local State"], { dns_over_https: { mode: "off" } }, `network ${network}`);
});

// Without that Local State a Chrome on a machine that asks 8.8.8.8 or
// 1.1.1.1 for its names asks them itself, over HTTPS (chrome.js launch), so
// neither Chrome is started with a profile that could not be given it. The
// stand-in needs no Chrome, but launch starts none from a temp folder too
// long for Chrome's socket, and says so before it writes the profile, so
// this test is skipped there as the others that launch one are.
test("a profile that cannot be given the Local State that has Chrome's DNS over HTTPS off starts no Chrome, and the run is told the file and why", { skip: noChromeHere || (process.platform === "win32" && "a shell script stands in for Chrome") }, async (t) => {
  const started = path.join(tmp(), "started");
  const stand = path.join(tmp(), "chrome");
  fs.writeFileSync(stand, `#!/bin/sh\n: > ${sh(started)}\nexit 1\n`, { mode: 0o755 });
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = stand;
  const write = fs.writeFileSync;
  const files = [];
  t.mock.method(fs, "writeFileSync", (file, ...rest) => {
    if (path.basename(String(file)) !== "Local State") return write(file, ...rest);
    // A profile with the shorter name is held, and written into by its
    // descriptor (out.js, through); the message has its path.
    files.push(String(file).startsWith("/proc/") ? path.join(fs.readlinkSync(path.dirname(String(file))), "Local State") : String(file));
    throw Object.assign(new Error(`EACCES: permission denied, open '${file}'`), { code: "EACCES" });
  });
  for (const network of [true, false]) {
    await assert.rejects(launch({ W: 400, H: 300, network }), (err) => {
      assert.equal(err.message, `writing ${files.at(-1)}: permission denied (EACCES)`);
      return true;
    });
  }
  assert.equal(files.length, 2, files.join(" "));
  assert.ok(!fs.existsSync(started), "Chrome was started");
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

// A guard of the run's rule for `given` (web.js) that keeps in judged every
// address launch-film's proxy has it judge, with a lookup that finds the
// names of `names` alone, so that nothing a browser asks the proxy for
// leaves this machine.
function judging(t, given, names = {}) {
  const guard = web.ruleFor(given);
  const judged = [];
  const route = guard.route;
  guard.route = (raw) => {
    judged.push(String(raw));
    return route(raw);
  };
  t.mock.method(dns.promises, "lookup", async (host) => {
    if (names[host]) return [{ address: names[host], family: 4 }];
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
  });
  return { guard, judged };
}

// A program in Chrome's place that starts the machine's Chrome (chrome,
// above) with Chrome's own log of its network written into `log`, once it
// has saved its pid beside the log as pidIn reads one, which stays Chrome's.
function logging(log) {
  const file = path.join(path.dirname(log), "chrome");
  const pid = `${log}.pid`;
  fs.writeFileSync(file, `#!/bin/sh\nprintf %s $$ > ${sh(`${pid}.part`)} && mv ${sh(`${pid}.part`)} ${sh(pid)}\nexec ${sh(chrome)} "$@" ${sh(`--log-net-log=${log}`)}\n`, { mode: 0o755 });
  return file;
}

// Chrome's log of its network (logging), read once that Chrome has ended: a
// Chrome that was killed leaves the list of its events open, which is closed
// here. of(name) gives the events of a kind and begun(name) those that begin
// one, known holds the kinds the log has a name for, version the Chrome
// that wrote it, and requests each request the browser made, with its
// address and how it ended. A request still under way when the browser
// closed ends with no error, and with an event of its own that says it was
// cancelled: it was not answered.
async function netLog(log) {
  const pid = await pidIn(`${log}.pid`);
  for (const started = Date.now(); alive(pid) && Date.now() - started < 10_000;) await new Promise((resolve) => setTimeout(resolve, 50));
  let text = fs.readFileSync(log, "utf8");
  try {
    JSON.parse(text);
  } catch {
    text = `${text.trimEnd().replace(/,$/, "")}]}`;
  }
  const { constants, events } = JSON.parse(text);
  const type = Object.fromEntries(Object.entries(constants.logEventTypes).map(([name, number]) => [number, name]));
  const error = Object.fromEntries(Object.entries(constants.netError).map(([name, number]) => [number, name]));
  const of = (name) => events.filter((event) => type[event.type] === name);
  const begun = (name) => of(name).filter((event) => event.phase === 1);
  const ends = new Map(of("REQUEST_ALIVE").filter((event) => event.phase === 2).map((event) => [event.source.id, event]));
  const cancelled = new Set(of("CANCELLED").map((event) => event.source.id));
  const requests = begun("REQUEST_ALIVE").map((begin) => {
    const end = ends.get(begin.source.id);
    const how = !end ? "not ended when the browser closed" : end.params && end.params.net_error ? error[end.params.net_error] || `error ${end.params.net_error}` : cancelled.has(begin.source.id) ? "cancelled" : "answered";
    return { url: String(begin.params && begin.params.url), how };
  });
  return { known: new Set(Object.keys(constants.logEventTypes)), version: String((constants.clientInfo && constants.clientInfo.version) || "of no version"), of, begun, requests };
}

// The kinds of event the tests below want absent or held to an address. A
// log has to have a name for each, or their absence proves nothing.
const NET_KINDS = ["REQUEST_ALIVE", "CANCELLED", "DNS_TRANSACTION", "HOST_RESOLVER_MANAGER_JOB", "TCP_CONNECT_ATTEMPT", "UDP_CONNECT", "UDP_BYTES_SENT", "UDP_SEND_ERROR", "QUIC_SESSION"];

// What a log of Chrome's network (netLog) shows the Chrome that reads a site
// doing that it may not: a name looked up, by Chrome's own DNS client
// (DNS_TRANSACTION) or by any other way of its resolver, the system's
// included (HOST_RESOLVER_MANAGER_JOB, which an address alone never gets), a
// connection to another address than the proxy's (`proxy`,
// 127.0.0.1:<port>), UDP sent, a UDP socket for an address off this
// machine, a QUIC session. A UDP socket for Google's IPv6 address through
// which nothing is sent is let be: Chrome looks with it whether the machine
// has a route over IPv6.
function leftTheBrowser({ of, begun }, proxy) {
  const found = [];
  for (const event of begun("DNS_TRANSACTION")) if (event.params && event.params.hostname) found.push(`looked up ${event.params.hostname} (query type ${event.params.query_type})`);
  for (const event of begun("HOST_RESOLVER_MANAGER_JOB")) found.push(`looked up ${event.params && event.params.host} (a job of its resolver)`);
  for (const event of begun("TCP_CONNECT_ATTEMPT")) if (!event.params || event.params.address !== proxy) found.push(`connected to ${event.params && event.params.address}`);
  const udp = new Map();
  for (const event of of("UDP_CONNECT")) {
    const at = event.params && event.params.address;
    if (!at) continue;
    udp.set(event.source.id, at);
    if (!/^(127(\.\d+){3}|\[::1\]):\d+$/.test(at) && at !== "[2001:4860:4860::8888]:443") found.push(`made a UDP socket for ${at}`);
  }
  for (const name of ["UDP_BYTES_SENT", "UDP_SEND_ERROR"]) for (const event of of(name)) found.push(`sent UDP to ${udp.get(event.source.id) || "an address the log does not name"} (${name})`);
  if (begun("QUIC_SESSION").length) found.push(`started ${begun("QUIC_SESSION").length} QUIC sessions`);
  return found;
}

// launch-film's proxy as a log of Chrome's network (netLog) shows it: the
// host and port of the start check's second address, which is the proxy's
// own on 127.0.0.1 (chrome.js throughProxy).
const proxyIn = ({ requests }) => (requests.map(({ url }) => /^http:\/\/(127\.0\.0\.1:\d+)\/[0-9a-f]{24}\/2$/.exec(url)).find(Boolean) || [])[1];

// A Chrome that has just started asks Google for much by itself: the time,
// the accounts signed in, a sign-up for its push messages, a question to its
// AI Mode, the key of Safe Browsing and its updater's report among them
// (chrome.js chromeArgs). What left the Chrome that reads a site is read
// here from Chrome's own log of its network while the browser is held on a
// page of the test's for 13 s, as some requests come late (DNS over HTTPS
// 5 s after the start, the models of Chrome's optimization guide 10 s
// after, where either is on). The updater's report does not come in every
// run, so the page asks that host for a picture too. A Chrome that brings a
// request of its own that leaves it fails this test, and the message names
// the address.
test("the Chrome that reads a site, held on a page for 13 s, asks launch-film's proxy for that page and the kit's own checks alone: it looks up no name, connects to the proxy alone, sends no UDP, starts no QUIC session, and every other request it makes, its own and those for Chrome's updater, ends inside it", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome"), timeout: 120_000 }, async (t) => {
  const own = await site(t, { "/": `<!doctype html><html lang="en"><title>Acme Notes</title><body><img src="https://${UPDATER_HOST}/logo.png"><script>${BUILT}</script></body></html>` });
  const page = `${own.base}/`;
  const log = path.join(tmp(), "net.json");
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = logging(log);
  const { guard, judged } = judging(t, page);
  const browser = await launch({ W: 1440, H: 900, network: true, guard });
  const { port, token } = browser.proxy;
  try {
    const tab = await browser.page();
    await tab.call("Page.enable");
    const { errorText } = await tab.call("Page.navigate", { url: page });
    assert.equal(errorText, undefined);
    await new Promise((resolve) => setTimeout(resolve, 13_000));
  } finally {
    browser.close();
  }
  const read = await netLog(log);
  for (const kind of NET_KINDS) assert.ok(read.known.has(kind), `the log has no name for ${kind}`);
  const checks = [`http://${OWN_NAME}/${token}/1`, `http://127.0.0.1:${port}/${token}/2`, `http://localhost:${port}/${token}/3`, `http://[::1]:${port}/${token}/4`];
  for (const [url, how] of [[page, "answered"], [`https://${UPDATER_HOST}/logo.png`, "ERR_NAME_NOT_RESOLVED"], ...checks.map((url) => [url, "answered"])]) {
    assert.ok(read.requests.some((one) => one.url === url && one.how === how), `the log has no request for ${url} that was ${how}`);
  }
  assert.ok(read.begun("TCP_CONNECT_ATTEMPT").length > 0, "the log has no connection");
  assert.ok(judged.includes(page), `the proxy did not judge the page: ${judged.join(" ")}`);
  const found = leftTheBrowser(read, `127.0.0.1:${port}`);
  const pageHost = new URL(page).host;
  for (const { url, how } of read.requests) {
    let at = null;
    try {
      at = new URL(url);
    } catch {
      // Not an address: it is named below as it is.
    }
    if (at && (at.host === pageHost || at.hostname === OWN_NAME || (["127.0.0.1", "localhost", "[::1]"].includes(at.hostname) && at.port === String(port)))) continue;
    if (how !== "ERR_UNSAFE_PORT" && how !== "ERR_NAME_NOT_RESOLVED") found.push(`asked for ${url.split("?")[0]} (${how})`);
  }
  for (const raw of judged) if (new URL(raw).host !== pageHost) found.push(`had launch-film's proxy judge ${raw.split("?")[0]}`);
  assert.deepEqual(found, [], `Chrome ${read.version}: the browser ${[...new Set(found)].join(", ")}`);
});

// What a page loads from the host of Chrome's updater, which the Chrome
// that reads a site keeps in (chrome.js UPDATER_HOST), fails for the page as
// what it loads from a name that is not found does: the page hears of each
// failure, as its headings here say, and neither leaves a note. The proxy
// is not asked for that host.
test("what a page in the Chrome that reads a site loads from the host of Chrome's updater fails for the page as a load from a name not found does, leaves no note and is not asked of launch-film's proxy", { skip: noChrome, timeout: 120_000 }, async (t) => {
  const own = await site(t, { "/": `<!doctype html><html lang="en"><title>Acme Notes</title><body><script>
${BUILT}
const said = (text) => document.body.insertAdjacentHTML("beforeend", "<h2>" + text + "</h2>");
for (const [address, text] of [["https://${UPDATER_HOST}/logo.png", "No picture of the updater's"], ["https://nowhere.test/logo.png", "No picture of a name not found"]]) {
  const picture = new Image();
  picture.onerror = () => said(text);
  picture.src = address;
}
fetch("https://${UPDATER_HOST}:8443/data").catch(() => said("No data of the updater's"));
</script></body></html>` });
  const given = `${own.base}/`;
  const { guard, judged } = judging(t, given);
  const notes = [];
  const words = await readWords(given, { guard, notes });
  assert.deepEqual(words.headings.map((h) => h.text).sort(), ["Notes that think with you", "Instant search", "Private by design", "No picture of the updater's", "No picture of a name not found", "No data of the updater's"].sort());
  assert.deepEqual(notes, []);
  assert.ok(judged.some((raw) => new URL(raw).hostname === "nowhere.test"), judged.join(" "));
  assert.deepEqual(judged.filter((raw) => new URL(raw).hostname === UPDATER_HOST), []);
});

// A page that leads its main frame to the host of Chrome's updater, by a
// redirect or a move of its own, ends on Chrome's error page for a name not
// found, as the Chrome that reads a site keeps that host in (chrome.js
// UPDATER_HOST). The reason names where it led and why, in launch-film's
// words and not Chrome's. From such an error page Chrome 155 asked Google's
// DNS and the machine's resolver for google.com over UDP when it was let
// look into a page it could not open (chrome.js launch,
// alternate_error_pages): Chrome's own log of its network shows the browser
// asking nothing while launch-film waits on the page.
test("a page the Chrome that reads a site is led away from to the host of Chrome's updater, by a redirect or a move of its own, is not read, the reason names where it led and why, the proxy is not asked for that host, and on Chrome's error page the browser looks up no name and sends no UDP", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome"), timeout: 120_000 }, async (t) => {
  const own = await site(t, {
    "/to-updater": (req, res) => res.writeHead(302, { location: `https://${UPDATER_HOST}/service/update2/json` }).end(),
    "/move": `<!doctype html><title>Acme Notes</title><p>Write once.</p><script>addEventListener("load", () => (location.href = "https://${UPDATER_HOST}/"));</script>`,
  });
  const { guard, judged } = judging(t, `${own.base}/`);
  const why = `is on ${UPDATER_HOST}, where launch-film's Chrome opens nothing because Chrome's own reports go there`;
  await assert.rejects(fromChrome(`${own.base}/to-updater`, { guard }), { message: `it led to https://${UPDATER_HOST}/service/update2/json, which ${why}`, unread: true });
  const log = path.join(tmp(), "net.json");
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = logging(log);
  const notes = [];
  await assert.rejects(fromChrome(`${own.base}/move`, { guard, notes }), { message: `it led to https://${UPDATER_HOST}/, which ${why}`, unread: true });
  assert.deepEqual(notes, []);
  const read = await netLog(log);
  for (const kind of NET_KINDS) assert.ok(read.known.has(kind), `the log has no name for ${kind}`);
  const proxy = proxyIn(read);
  assert.ok(proxy, "the log has no request of the start check's");
  assert.ok(read.requests.some(({ url, how }) => url === `${own.base}/move` && how === "answered"), "the log has no request for the page");
  assert.ok(read.requests.some(({ url, how }) => url === `https://${UPDATER_HOST}/` && how === "ERR_NAME_NOT_RESOLVED"), `the main frame was not led to https://${UPDATER_HOST}/`);
  assert.ok(read.begun("TCP_CONNECT_ATTEMPT").length > 0, "the log has no connection");
  assert.deepEqual(leftTheBrowser(read, proxy), [], `Chrome ${read.version}`);
  assert.ok(judged.includes(`${own.base}/move`), judged.join(" "));
  assert.deepEqual(judged.filter((raw) => new URL(raw).hostname === UPDATER_HOST), []);
});

// Left on its error page, Chrome 155 asked for the address that failed once
// more a second later, and again five seconds after that, unless told not
// to (chrome.js chromeArgs). launch-film waits 2.5 s on a page that led
// itself away before it reads it (words.js), so the site got a request
// launch-film did not make. The requests of the navigation itself come at
// once: Chrome sends its request again on a new connection when one it had
// used before is closed under it, and so does launch-film's proxy.
test("an address a page in the Chrome that reads a site leads to, whose server ends the connection, is asked for no more while launch-film waits on Chrome's error page, and the page is told as one that led to an address that could not be opened", { skip: noChrome, timeout: 120_000 }, async (t) => {
  const times = [];
  const own = await site(t, {
    "/": '<!doctype html><title>Acme Notes</title><p>Write once.</p><script>addEventListener("load", () => (location.href = "/reset"));</script>',
    "/reset": (req) => {
      times.push(Date.now());
      req.socket.destroy();
    },
  });
  const { guard } = judging(t, `${own.base}/`);
  await assert.rejects(fromChrome(`${own.base}/`, { guard }), { message: "it led to an address that could not be opened", unread: true });
  assert.ok(times.length > 0, "the address that fails was not asked for");
  assert.deepEqual(times.filter((time) => time - times[0] >= 800).map((time) => `${time - times[0]} ms`), [], "the address that failed was asked for again from Chrome's error page");
});

// After a certificate it refused, Chrome 155 asked the proxy for
// http://connectivitycheck.gstatic.com/generate_204 when it was let look
// into a page it could not open (chrome.js launch, alternate_error_pages).
// The page is read as a run reads it, then opened once more and held on
// Chrome's error page for 2 s.
test("the Chrome that reads a site asks launch-film's proxy for nothing but a page whose certificate it refuses, also when it is held on Chrome's error page for it, and nothing of that page is read", { skip: noChrome || (!openssl && "no openssl to make the test site's certificate"), timeout: 120_000 }, async (t) => {
  const https = require("node:https");
  const dir = tmp();
  openssls(dir, ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"]);
  const one = https.createServer({ key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) }, (req, res) => res.writeHead(200, HTML).end(`<!doctype html><title>Acme Notes</title><body><script>${BUILT}</script></body>`));
  one.on("tlsClientError", () => {});
  one.listen(0, "127.0.0.1");
  await once(one, "listening");
  t.after(() => one.close());
  const given = `https://127.0.0.1:${one.address().port}/`;
  const { guard, judged } = judging(t, given);
  const notes = [];
  await assert.rejects(fromChrome(given, { guard, notes }), { message: "net::ERR_CERT_AUTHORITY_INVALID", unread: true });
  assert.deepEqual(notes, []);
  const browser = await launch({ W: 1440, H: 900, network: true, guard });
  try {
    const tab = await browser.page();
    await tab.call("Page.enable");
    const { errorText } = await tab.call("Page.navigate", { url: given });
    assert.equal(errorText, "net::ERR_CERT_AUTHORITY_INVALID");
    await new Promise((resolve) => setTimeout(resolve, 2000));
  } finally {
    browser.close();
  }
  assert.ok(judged.length > 0, "the proxy judged nothing");
  assert.deepEqual(judged.filter((raw) => new URL(raw).host !== `127.0.0.1:${one.address().port}`), []);
});

// The fetch of a certificate's issuer from an address of the public
// internet, as a site's certificate can name one: it comes to launch-film's
// proxy as a request for that whole address, which the run's rule judges
// and the proxy makes itself. The lookup here gives the site and the issuer
// addresses of the public internet, and the proxy's connections are led to
// servers of the test's.
test("the fetch of a site certificate's issuer, from an address of the public internet the certificate names, goes through launch-film's proxy, which judges it by the run's rule and makes it itself", { skip: noChrome || (!openssl && "no openssl to make the test site's certificates"), timeout: 120_000 }, async (t) => {
  const https = require("node:https");
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "ext.cnf"), "[inter]\nbasicConstraints = critical,CA:true\nkeyUsage = critical,keyCertSign,cRLSign\n[leaf]\nbasicConstraints = CA:false\nkeyUsage = critical,digitalSignature\nextendedKeyUsage = serverAuth\nsubjectAltName = DNS:site.test\nauthorityInfoAccess = caIssuers;URI:http://issuer.test/issuer.crt\n");
  const key = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"];
  openssls(dir,
    ["req", "-x509", ...key, "-keyout", "root-key.pem", "-out", "root.pem", "-days", "2", "-subj", "/CN=Root"],
    ["req", ...key, "-keyout", "inter-key.pem", "-out", "inter.csr", "-subj", "/CN=Issuer"],
    ["x509", "-req", "-in", "inter.csr", "-CA", "root.pem", "-CAkey", "root-key.pem", "-CAcreateserial", "-out", "inter.pem", "-days", "2", "-extfile", "ext.cnf", "-extensions", "inter"],
    ["x509", "-in", "inter.pem", "-outform", "DER", "-out", "inter.der"],
    ["req", ...key, "-keyout", "leaf-key.pem", "-out", "leaf.csr", "-subj", "/CN=site.test"],
    ["x509", "-req", "-in", "leaf.csr", "-CA", "inter.pem", "-CAkey", "inter-key.pem", "-CAcreateserial", "-out", "leaf.pem", "-days", "2", "-extfile", "ext.cnf", "-extensions", "leaf"]);
  const one = https.createServer({ key: fs.readFileSync(path.join(dir, "leaf-key.pem")), cert: fs.readFileSync(path.join(dir, "leaf.pem")) }, (req, res) => res.writeHead(200, HTML).end(`<!doctype html><title>Acme Notes</title><body><script>${BUILT}</script></body>`));
  one.on("tlsClientError", () => {});
  one.listen(0, "127.0.0.1");
  await once(one, "listening");
  t.after(() => one.close());
  const issuer = await site(t, { "/issuer.crt": ["application/pkix-cert", fs.readFileSync(path.join(dir, "inter.der"))] });
  const given = "https://site.test/";
  const { guard, judged } = judging(t, given, { "site.test": "93.184.216.34", "issuer.test": "93.184.216.35" });
  const dials = [];
  t.mock.method(dialLib.wire, "dial", (address, port, name) => {
    dials.push(`${name} ${address}:${port}`);
    return net.connect({ host: "127.0.0.1", port: name === "issuer.test" ? issuer.address().port : one.address().port });
  });
  const notes = [];
  await assert.rejects(fromChrome(given, { guard, notes }), { message: "net::ERR_CERT_AUTHORITY_INVALID", unread: true });
  assert.ok(judged.includes("http://issuer.test/issuer.crt"), judged.join(" "));
  assert.ok(dials.includes("issuer.test 93.184.216.35:80"), dials.join(" "));
  assert.ok(issuer.asked.length > 0 && issuer.asked.every((url) => url === "/issuer.crt"), issuer.asked.join(" "));
  assert.deepEqual(notes, []);
});

// A site whose server ends the connections of a first try as they are made,
// as Chrome 158 ended its own once as it started (chrome.js DROPPED). Chrome
// connects once more by itself when a handshake is cut (Chrome 155: two
// connections for one Page.navigate), so one Page.navigate in the kit's
// Chrome shows how many it makes of a server that ends every connection. The
// run asks such a site for its page once more, so it makes more than one
// Page.navigate makes (how many more was seen to vary on a busy machine),
// and tells it as before, in Chrome's words. A server that ends as many as
// one Page.navigate makes, and then serves the page, gives what a run gives
// that got the page at once (words.js navigate): the page's words, with what
// the page saw of how it was opened (history.length, document.referrer, the
// type of its navigation), and no note. Its answer comes 40 ms, then 300 ms,
// after the last connection it ended, so Chrome's error page of the first
// try comes in before it, and its words are written as it loads, which a
// picture holds back 3 s: a run that took the error page's load event for
// the page's would read none of them.
test("a page whose server ends the connections of the first try is asked for once more and read as a page that came at once, and one whose server ends every connection is told as before", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const https = require("node:https");
  const dir = tmp();
  openssls(dir, ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=site.test", "-addext", "subjectAltName=DNS:site.test"]);
  const SEEN = 'document.body.insertAdjacentHTML("beforeend", "<p>" + ["history " + history.length, "referrer " + (document.referrer || "none"), "opened by " + performance.getEntriesByType("navigation")[0].type].join(", ") + "</p>");';
  const run = { ends: 0, ended: 0, lastEnded: 0, delay: 0, connections: 0, pages: 0 };
  const served = https.createServer({ key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) }, (req, res) => {
    if (req.url === "/late.png") return setTimeout(() => res.writeHead(404).end(), 3_000);
    if (req.url !== "/") return res.writeHead(404).end();
    run.pages++;
    setTimeout(() => res.writeHead(200, HTML).end(`<!doctype html><html lang="en"><title>Acme Notes</title><body><img src="/late.png"><script>addEventListener("load", () => { ${BUILT}${SEEN} });</script></body></html>`), Math.max(0, run.lastEnded + run.delay - Date.now()));
  });
  served.on("tlsClientError", () => {});
  // The site's port: it ends the first run.ends connections as they come
  // and hands the rest to the server.
  const front = net.createServer((socket) => {
    run.connections++;
    socket.on("error", () => {});
    if (run.ended < run.ends) {
      run.ended++;
      run.lastEnded = Date.now();
      return socket.destroy();
    }
    served.emit("connection", socket);
  });
  front.listen(0, "127.0.0.1");
  await once(front, "listening");
  t.after(() => front.close());
  const given = "https://site.test/";
  const { guard } = judging(t, given, { "site.test": "93.184.216.34" });
  t.mock.method(dialLib.wire, "dial", () => net.connect({ host: "127.0.0.1", port: front.address().port }));
  // Chrome takes the site's certificate as a machine that trusts it would.
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = wrapped("--ignore-certificate-errors");
  const read = async (ends, delay) => {
    Object.assign(run, { ends, ended: 0, lastEnded: 0, delay, connections: 0, pages: 0 });
    const notes = [];
    const words = await fromChrome(given, { guard, notes });
    return { words, notes, ended: run.ended, pages: run.pages };
  };
  Object.assign(run, { ends: Infinity, ended: 0, connections: 0, pages: 0 });
  const browser = await launch({ W: 1440, H: 900, network: true, guard });
  try {
    const tab = await browser.page();
    assert.equal((await tab.call("Page.navigate", { url: given })).errorText, "net::ERR_CONNECTION_CLOSED");
  } finally {
    browser.close();
  }
  const each = run.connections;
  assert.ok(each > 0, "the server was not reached");
  Object.assign(run, { ends: Infinity, ended: 0, connections: 0, pages: 0 });
  const notes = [];
  await assert.rejects(fromChrome(given, { guard, notes }), { message: "net::ERR_CONNECTION_CLOSED", unread: true });
  assert.deepEqual(notes, []);
  assert.ok(run.connections > each, `the run made ${run.connections} connections, where one Page.navigate makes ${each}`);
  const atOnce = await read(0, 0);
  assert.equal(atOnce.pages, 1);
  assert.ok(atOnce.words.paragraphs.includes("history 2, referrer none, opened by navigate"), atOnce.words.paragraphs.join(" | "));
  assert.deepEqual(atOnce.notes, []);
  for (const delay of [40, 300]) {
    const again = await read(each, delay);
    assert.equal(again.ended, each, `the first try did not make the ${each} connections it made before`);
    assert.equal(again.pages, 1, `the page was asked for ${again.pages} times`);
    assert.deepEqual(again.words, atOnce.words, `the second answer ${delay} ms after the last connection ended`);
    assert.deepEqual(again.notes, []);
    assert.doesNotMatch(JSON.stringify(again.words), /ERR_|net::|chrome-error/);
  }
});

// The second try of a page is made with Chrome's cookies and cache cleared
// (words.js navigate). Here the page's address answers with a redirect to
// www.site.test and a cookie that counts the visits it has seen, and the
// page there names the visit that cookie counts; www.site.test closes every
// connection until the page's address has been asked for a second time, so
// the first try ends on Chrome's error page after the redirect and the
// second gets the page. With the cookies kept, the cookie of the first
// try's redirect came with the second try's request, and the page named a
// second visit, where a run that got the page at once named a first. A
// redirect that may be kept for an hour, as this 301 may, is kept in
// Chrome's cache: with the cache kept, the second try took it from there and
// did not ask the page's address again, so www.site.test went on closing
// its connections and the second try failed too. The page's address is on
// plain http, as Chrome keeps no answer that came with a certificate it was
// told to ignore.
test("a page whose first try ended after a redirect that set a cookie is asked for once more with Chrome's cookies and cache cleared and read as a page that came at once", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  let redirect = {};
  const { read } = await losing(t, "http://site.test/", { "www.site.test": "https" }, (host, req, res) => {
    const visits = Number((/(?:^|;\s*)visits=(\d+)/.exec(String(req.headers.cookie || "")) || [])[1] || 0);
    if (host === "site.test" && req.url === "/") return res.writeHead(redirect.status, { location: "https://www.site.test/", "set-cookie": `visits=${visits + 1}; Domain=site.test; Path=/; Max-Age=3600; SameSite=Lax`, ...redirect.head }).end();
    if (host === "www.site.test" && req.url === "/") {
      const visit = visits === 0 ? "No visit counted" : visits === 1 ? "Welcome, first visit" : `Welcome back, visit ${visits}`;
      return res.writeHead(200, HTML).end(`<!doctype html><html lang="en"><head><title>Acme Notes</title></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>${visit}</h2><p>Encrypted end to end.</p></body></html>`);
    }
    res.writeHead(404).end();
  });
  for (const kind of [{ status: 302, head: {} }, { status: 301, head: { "cache-control": "max-age=3600" } }]) {
    redirect = kind;
    const atOnce = await read();
    assert.deepEqual(atOnce, { headings: ["Notes that think with you", "Instant search", "Welcome, first visit"], notes: [], pages: 1 }, `read at once after a ${kind.status}`);
    assert.deepEqual(await read({ "www.site.test": "once" }), { ...atOnce, pages: 2 }, `its first try ended after a ${kind.status}`);
  }
});

// A page whose style sheet's connections are closed before the sheet comes
// (words.js lostOf): read without it, its words held a heading the sheet
// hides and missed the link the sheet draws as a button, and nothing said so.
// A page whose script's connections are closed is read without what the
// script builds. Such a page is read once more, with the cookies and what
// the page stored on its origin cleared (words.js readPage, forget): where
// the sheet or script comes then, its words are those of the page with it;
// where its server ends every connection, it is lost again, and the page is
// read without it, with a note. The page's own script writes another
// heading where it finds the cookie or the local storage of an earlier
// reading, and the script's server serves another script to a browser with
// its own cookie, so a second reading that saw what the first left would
// read other words. A sheet or a script its server answers with an error is
// what every visitor gets, and the page is read without it, as before.
test("a page whose style sheet's or script's connections are closed before it comes is read once more with its cookies and stored data cleared and read whole where it comes then, read without it and with a note where it is lost again, and one whose sheet or script its server refuses is read as every visitor sees it", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const https = require("node:https");
  const dir = tmp();
  openssls(dir, ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=site.test", "-addext", "subjectAltName=DNS:site.test,DNS:cdn.test,DNS:js.test"]);
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title><link rel="stylesheet" href="https://cdn.test/site.css"></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div class="menu"><h2>Only in the menu</h2><p>A line the sheet hides.</p></div><a class="go" href="/start">Start free</a><script src="https://js.test/build.js"></script><script>document.body.insertAdjacentHTML("beforeend", document.cookie.includes("seen=1") || localStorage.getItem("seen") ? "<h3>Seen before</h3>" : "<h3>Built in the browser</h3>"); document.cookie = "seen=1; max-age=3600; secure"; localStorage.setItem("seen", "1");</script></body></html>`;
  // What the sheet's host and the script's host do: serve, refuse (404),
  // close (end each connection as it comes) or once (close until the page
  // has been asked for a second time in the reading).
  const does = { "cdn.test": "serve", "js.test": "serve" };
  let pages = 0;
  const served = https.createServer({ key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) }, (req, res) => {
    const host = req.headers.host;
    if (does[host] === "refuse") return res.writeHead(404).end();
    if (host === "cdn.test") return res.writeHead(200, { "content-type": "text/css" }).end(".menu { display: none } .go { background: #224; color: #fff; padding: 8px }");
    if (host === "js.test") {
      const known = /(^|;\s*)tag=1/.test(String(req.headers.cookie || ""));
      return res.writeHead(200, { "content-type": "text/javascript", "set-cookie": "tag=1; Max-Age=3600; SameSite=None; Secure" }).end(`document.body.insertAdjacentHTML("beforeend", "<h2>${known ? "Built for a visitor seen before" : "Built by its script"}</h2>");`);
    }
    if (req.url === "/") {
      pages++;
      return res.writeHead(200, HTML).end(PAGE);
    }
    res.writeHead(404).end();
  });
  served.on("tlsClientError", () => {});
  const fronts = {};
  for (const name of ["site.test", "cdn.test", "js.test"]) {
    fronts[name] = net.createServer((socket) => {
      socket.on("error", () => {});
      if (does[name] === "close" || (does[name] === "once" && pages < 2)) return socket.destroy();
      served.emit("connection", socket);
    });
    fronts[name].listen(0, "127.0.0.1");
    await once(fronts[name], "listening");
    t.after(() => fronts[name].close());
  }
  const given = "https://site.test/";
  const { guard } = judging(t, given, { "site.test": "93.184.216.34", "cdn.test": "93.184.216.35", "js.test": "93.184.216.36" });
  t.mock.method(dialLib.wire, "dial", (address, port, name) => net.connect({ host: "127.0.0.1", port: fronts[name].address().port }));
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = wrapped("--ignore-certificate-errors");
  // The headings and calls to action read, the notes, and how many times the
  // page itself was asked for.
  const reading = async (sheet, script) => {
    Object.assign(does, { "cdn.test": sheet, "js.test": script });
    pages = 0;
    const notes = [];
    const read = await fromChrome(given, { guard, notes });
    return [read.headings.map((h) => h.text), read.ctas, notes, pages];
  };
  const whole = [["Notes that think with you", "Instant search", "Private by design", "Built by its script", "Built in the browser"], ["Start free"]];
  assert.deepEqual(await reading("serve", "serve"), [...whole, [], 1]);
  assert.deepEqual(await reading("once", "serve"), [...whole, [], 2], "the sheet lost in the first reading alone");
  assert.deepEqual(await reading("serve", "once"), [...whole, [], 2], "the script lost in the first reading alone");
  const noted = (kind, url) => [`While launch-film read ${given}, the connection for its ${kind} ${url} was closed before the ${kind} came (net::ERR_CONNECTION_CLOSED), and again when it read the page once more: the page was read without it.`];
  assert.deepEqual(await reading("close", "serve"), [["Notes that think with you", "Instant search", "Private by design", "Only in the menu", "Built by its script", "Built in the browser"], [], noted("style sheet", "https://cdn.test/site.css"), 2], "the sheet lost in both readings");
  assert.deepEqual(await reading("serve", "close"), [["Notes that think with you", "Instant search", "Private by design", "Built in the browser"], ["Start free"], noted("script", "https://js.test/build.js"), 2], "the script lost in both readings");
  assert.deepEqual(await reading("refuse", "serve"), [["Notes that think with you", "Instant search", "Private by design", "Only in the menu", "Built by its script", "Built in the browser"], [], [], 1]);
  assert.deepEqual(await reading("serve", "refuse"), [["Notes that think with you", "Instant search", "Private by design", "Built in the browser"], ["Start free"], [], 1]);
});

// A site of the test's own whose page, at `given` on site.test, loads from
// the hosts named in `hosts`, each over "http" or "https" as the page asks
// for it. launch-film's proxy reaches each host at a front on 127.0.0.1
// that does what the modes given to read() say of it, serve where they say
// nothing: serve, refuse (404), close (end each connection as it comes),
// once (close until the page has been asked for a second time in the
// reading), late (serve until then, then close), hold (close until then,
// then take the request and answer nothing) or gate (close until the page
// asks site.test for /open/<host>, each time after the page itself was asked
// for). answer(host, req, res)
// serves what a host is asked for, the page at "/" of site.test among it.
// read(modes) reads the page with fromChrome and gives its headings, its
// notes, or the error it was not read with, and how many times the page was
// asked for.
async function losing(t, given, hosts, answer) {
  const https = require("node:https");
  const dir = tmp();
  const names = ["site.test", ...Object.keys(hosts)];
  openssls(dir, ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=site.test", "-addext", `subjectAltName=${names.map((name) => `DNS:${name}`).join(",")}`]);
  let does = {};
  let pages = 0;
  const open = new Set();
  const handle = (req, res) => {
    const host = String(req.headers.host).replace(/:\d+$/, "");
    if (host === "site.test" && req.url === "/") {
      pages++;
      open.clear();
    }
    if (host === "site.test" && req.url.startsWith("/open/")) {
      open.add(req.url.slice(6));
      return res.writeHead(204).end();
    }
    if (does[host] === "refuse") return res.writeHead(404).end();
    if (does[host] === "hold") return;
    answer(host, req, res);
  };
  const servers = { http: http.createServer(handle), https: https.createServer({ key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) }, handle) };
  servers.https.on("tlsClientError", () => {});
  const schemes = { "site.test": new URL(given).protocol.slice(0, -1), ...hosts };
  const fronts = {};
  for (const name of names) {
    fronts[name] = net.createServer((socket) => {
      socket.on("error", () => {});
      const mode = does[name] || "serve";
      if (mode === "close" || ((mode === "once" || mode === "hold") && pages < 2) || (mode === "late" && pages >= 2) || (mode === "gate" && !open.has(name))) return socket.destroy();
      servers[schemes[name]].emit("connection", socket);
    });
    fronts[name].listen(0, "127.0.0.1");
    await once(fronts[name], "listening");
    t.after(() => fronts[name].close());
  }
  const { guard } = judging(t, given, Object.fromEntries(names.map((name, i) => [name, `93.184.216.${34 + i}`])));
  t.mock.method(dialLib.wire, "dial", (address, port, name) => net.connect({ host: "127.0.0.1", port: fronts[name].address().port }));
  restoring(t, ["LAUNCH_FILM_CHROME"]);
  process.env.LAUNCH_FILM_CHROME = wrapped("--ignore-certificate-errors");
  const read = async (modes = {}) => {
    does = modes;
    pages = 0;
    open.clear();
    const notes = [];
    try {
      const words = await fromChrome(given, { guard, notes });
      return { headings: words.headings.map((h) => h.text), notes, pages };
    } catch (error) {
      return { error, notes, pages };
    }
  };
  return { read };
}

// A page whose style sheet the first reading lost is read once more, and
// that reading is read once its own load event came, or not at all where
// that event does not come in the 30 s it is waited for, counted from the
// second reading's own start (words.js readPage). Here the sheet's host
// closes every connection until the page has been asked for a second time
// and then answers nothing, so the second reading's load event does not
// come: the page is not read, and the reason says to run again, as for a
// sheet lost in a single reading.
test("a page whose style sheet the first reading lost and that does not come in the second reading, which then does not load in 30 s of its own, is not read, and the reason says to run again", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title><link rel="stylesheet" href="https://cdn.test/site.css"></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div class="menu"><h2>Only in the menu</h2><p>A line the sheet hides.</p></div></body></html>`;
  const { read } = await losing(t, "https://site.test/", { "cdn.test": "https" }, (host, req, res) => {
    if (host === "cdn.test") return res.writeHead(200, { "content-type": "text/css" }).end(".menu { display: none }");
    if (req.url === "/") return res.writeHead(200, HTML).end(PAGE);
    res.writeHead(404).end();
  });
  // The sheet lost in the first reading alone and come in the second.
  assert.deepEqual(await read({ "cdn.test": "once" }), { headings: ["Notes that think with you", "Instant search", "Private by design"], notes: [], pages: 2 });
  const begun = Date.now();
  const held = await read({ "cdn.test": "hold" });
  const took = Date.now() - begun;
  assert.equal(held.error && held.error.message, "the connection for its style sheet https://cdn.test/site.css was closed before the style sheet came (net::ERR_CONNECTION_CLOSED), and the page is not read without it: run again", `read without its sheet: ${JSON.stringify(held.headings)}`);
  assert.equal(held.error.unread, true);
  assert.deepEqual([held.notes, held.pages], [[], 2]);
  assert.ok(took >= 35_000, `the reading ended ${took} ms after it began, before the first reading's moment more, the second reading's own 30 s for its load and its moment more were over`);
});

// A page read a second time waits for its own load event, as the first
// reading does (words.js readPage). Here the page has a second style sheet,
// which hides a heading and comes `wait` ms after it is asked for, and a
// script that asks for data once the page has loaded and writes a heading
// from it. With nothing lost the page is read once, with both. Where its
// first sheet is lost in the first reading alone, the second reading waits
// the 20 s for the late sheet as well and is read whole, with the data:
// read once the first reading's 30 s were up, as it was before, it had
// neither. Where the late sheet does not come in the second reading, which
// so does not load in its 30 s, the page is not read, with the reason of
// the first reading's loss, which says to run again.
test("a page read a second time waits for its own load event and is read whole where it loads in 30 s, with the data its script asks for once it has loaded, and is not read where it does not load", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title><link rel="stylesheet" href="https://cdn.test/site.css"><link rel="stylesheet" href="https://late.test/late.css"></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div class="menu"><h2>Only in the menu</h2><p>A line the sheet hides.</p></div><div class="late"><h2>Only before the late sheet</h2><p>A line the late sheet hides.</p></div><div id="items"></div><script>addEventListener("load", () => fetch("https://api.test/items.json").then((r) => r.json()).then((items) => { document.getElementById("items").innerHTML = items.map((item) => "<h2>" + item + "</h2>").join(""); }).catch(() => {}));</script></body></html>`;
  let wait = 0;
  const { read } = await losing(t, "https://site.test/", { "cdn.test": "https", "late.test": "https", "api.test": "https" }, (host, req, res) => {
    if (host === "cdn.test") return res.writeHead(200, { "content-type": "text/css" }).end(".menu { display: none }");
    if (host === "late.test") return setTimeout(() => res.writeHead(200, { "content-type": "text/css" }).end(".late { display: none }"), wait).unref();
    if (host === "api.test" && req.url === "/items.json") return res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" }).end(JSON.stringify(["Shared notebooks"]));
    if (host === "site.test" && req.url === "/") return res.writeHead(200, HTML).end(PAGE);
    res.writeHead(404).end();
  });
  const whole = ["Notes that think with you", "Instant search", "Private by design", "Shared notebooks"];
  wait = 20_000;
  assert.deepEqual(await read(), { headings: whole, notes: [], pages: 1 }, "nothing lost");
  assert.deepEqual(await read({ "cdn.test": "once" }), { headings: whole, notes: [], pages: 2 }, "the late sheet and the data come in the second reading, read whole");
  const unloaded = await read({ "cdn.test": "once", "late.test": "hold" });
  assert.equal(unloaded.error && unloaded.error.message, "the connection for its style sheet https://cdn.test/site.css was closed before the style sheet came (net::ERR_CONNECTION_CLOSED), and the page is not read without it: run again", `read without the late sheet: ${JSON.stringify(unloaded.headings)}`);
  assert.equal(unloaded.error.unread, true);
  assert.deepEqual([unloaded.notes, unloaded.pages], [[], 2]);
});

// The data a page's script asks for, with fetch() or XMLHttpRequest, is
// what the script builds the page from, so it is lost as a style sheet or a
// script is (words.js lostOf): read without it, the page lacks what the
// script builds. Such a page is read once more: where the data comes then,
// the page is read with it; where its server ends every connection, the
// page is read without it, with a note on each address. Data its server
// answers with an error is what every visitor gets, and the page is read
// without it.
test("a page whose data, which its script asks for, has its connections closed before it comes is read once more and read whole where it comes then, read without it and with a note where it is lost again, and one whose data its server refuses is read as every visitor sees it", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div id="items"></div><div id="more"></div><script>
fetch("https://api.test/items.json").then((r) => r.json()).then((items) => { document.getElementById("items").innerHTML = items.map((item) => "<h2>" + item + "</h2>").join(""); }).catch(() => {});
const more = new XMLHttpRequest();
more.open("GET", "https://api.test/more.json");
more.onload = () => { try { document.getElementById("more").innerHTML = JSON.parse(more.responseText).map((item) => "<h2>" + item + "</h2>").join(""); } catch {} };
more.send();
</script></body></html>`;
  const { read } = await losing(t, "https://site.test/", { "api.test": "https" }, (host, req, res) => {
    const json = { "/items.json": ["Shared notebooks"], "/more.json": ["Works offline"] }[req.url];
    if (host === "api.test" && json) return res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" }).end(JSON.stringify(json));
    if (host === "site.test" && req.url === "/") return res.writeHead(200, HTML).end(PAGE);
    res.writeHead(404).end();
  });
  const page = ["Notes that think with you", "Instant search", "Private by design"];
  const whole = [...page, "Shared notebooks", "Works offline"];
  assert.deepEqual(await read(), { headings: whole, notes: [], pages: 1 });
  assert.deepEqual(await read({ "api.test": "once" }), { headings: whole, notes: [], pages: 2 }, "the data lost in the first reading alone");
  const noted = (url) => `While launch-film read https://site.test/, the connection for the data its script asked for at ${url} was closed before the data came (net::ERR_CONNECTION_CLOSED), and again when it read the page once more: the page was read without it.`;
  assert.deepEqual(await read({ "api.test": "close" }), { headings: page, notes: [noted("https://api.test/items.json"), noted("https://api.test/more.json")], pages: 2 }, "the data lost in both readings");
  assert.deepEqual(await read({ "api.test": "refuse" }), { headings: page, notes: [], pages: 1 });
});

// A loss is made up for only by a later request from the same place in the
// page (words.js lostOf, placeOf). Here two parts of the page ask for the
// same data, each for itself: part A at once, part B once A's request has
// ended; and a third part asks for other data, from another host, and where
// that fails asks again from the same place. Each data host closes every
// connection until the page has asked site.test for /open/<host>, which a
// part does when its first request failed, in each reading. What A lost in
// both readings is not made up for by what came to B, so the page is read
// without A's heading, with a note on its data; what the third part asked
// for again came, so its heading is read and nothing is noted of it. While
// any later request of the address made up for a loss, the page was read so
// with no note.
test("a page whose one part lost data in both readings, which another part of it asked for itself and got, is read without what the first part builds and with a note, and data that the part that lost it asked for again and got is read with no note", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div id="a"></div><div id="b"></div><div id="again"></div><script>
const add = (id, text) => document.getElementById(id).insertAdjacentHTML("beforeend", "<h2>" + text + "</h2>");
const partA = fetch("https://api.test/items.json").then((r) => r.json()).then(() => add("a", "From part A"), () => fetch("/open/api.test"));
partA.then(() => fetch("https://api.test/items.json")).then((r) => r.json()).then(() => add("b", "From part B")).catch(() => {});
const ask = (again) => fetch("https://more.test/more.json").then((r) => r.json()).then((items) => items.forEach((item) => add("again", item)), () => { if (again) fetch("/open/more.test").then(() => ask(false)); });
ask(true);
</script></body></html>`;
  const { read } = await losing(t, "https://site.test/", { "api.test": "https", "more.test": "https" }, (host, req, res) => {
    const json = { "api.test /items.json": ["Shared notebooks"], "more.test /more.json": ["Works offline"] }[`${host} ${req.url}`];
    if (json) return res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*", connection: "close" }).end(JSON.stringify(json));
    if (host === "site.test" && req.url === "/") return res.writeHead(200, HTML).end(PAGE);
    res.writeHead(404).end();
  });
  const page = ["Notes that think with you", "Instant search", "Private by design"];
  assert.deepEqual(await read(), { headings: [...page, "From part A", "From part B", "Works offline"], notes: [], pages: 1 }, "nothing lost");
  const noted = "While launch-film read https://site.test/, the connection for the data its script asked for at https://api.test/items.json was closed before the data came (net::ERR_CONNECTION_CLOSED), and again when it read the page once more: the page was read without it.";
  assert.deepEqual(await read({ "api.test": "gate", "more.test": "gate" }), { headings: [...page, "From part B", "Works offline"], notes: [noted], pages: 2 }, "part A's data lost in both readings and come to part B, the third part's data asked for again and come");
});

// A tag whose address changes at every visit, as with a number added to
// keep it out of caches, from a server that ends every connection, is lost
// in both readings at two addresses, from the same place in the page
// (words.js readPage, placeOf): the page is read without it, as a tag at one
// address is, and the note names the address of the second reading and says
// that the first lost a script from the same place. Here one tag is added by
// a script of the page with a random number, and one is in the page's HTML
// with a number of four digits that its server counts up. While a loss
// counted as one of both by its address alone, the second reading's tags
// were losses of the second alone, and the page was not read at any run,
// with the advice to run again.
test("a page whose tag, at an address that changes at every visit, is lost in both readings from the same place in the page, by a script of the page or in its HTML, is read without it and with a note that names the second reading's address and the place", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  let visits = 0;
  let last = "";
  const { read } = await losing(t, "https://site.test/", { "tags.test": "https" }, (host, req, res) => {
    if (host === "tags.test") {
      const [where, text] = req.url.startsWith("/added.js?") ? ["added", "Built by the added tag"] : ["written", "Built by the tag in the HTML"];
      return res.writeHead(200, { "content-type": "text/javascript", connection: "close" }).end(`(() => { const go = () => document.getElementById("${where}").insertAdjacentHTML("beforeend", "<h2>${text}</h2>"); if (document.readyState === "loading") addEventListener("DOMContentLoaded", go); else go(); })();`);
    }
    if (host === "site.test" && req.url === "/") {
      last = `https://tags.test/written.js?v=${1000 + ++visits}`;
      return res.writeHead(200, HTML).end(`<!doctype html><html lang="en"><head><title>Acme Notes</title><script>const tag = document.createElement("script"); tag.src = "https://tags.test/added.js?cb=" + Math.random(); document.head.appendChild(tag);</script></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div id="added"></div><div id="written"></div><script src="${last}"></script></body></html>`);
    }
    res.writeHead(404).end();
  });
  const page = ["Notes that think with you", "Instant search", "Private by design"];
  assert.deepEqual(await read(), { headings: [...page, "Built by the added tag", "Built by the tag in the HTML"], notes: [], pages: 1 }, "nothing lost");
  const closed = await read({ "tags.test": "close" });
  assert.equal(closed.error, undefined, `not read: ${closed.error && closed.error.message}`);
  assert.deepEqual([closed.headings, closed.notes.length, closed.pages], [page, 2, 2], JSON.stringify(closed.notes));
  const noted = (url) => `While launch-film read https://site.test/, the connection for its script ${url} was closed before the script came (net::ERR_CONNECTION_CLOSED) when it read the page once more, as it had been the first time for a script from the same place in the page: the page was read without it.`;
  const added = /^https:\/\/tags\.test\/added\.js\?cb=0\.\d+$/.exec((/its script (\S+) was closed/.exec(closed.notes[0]) || [])[1]);
  assert.ok(added, `the first note names no address of the added tag: ${closed.notes[0]}`);
  assert.deepEqual(closed.notes, [noted(added[0]), noted(last)]);
});

// Data a page's script asks for at an address that a redirect leads on to an
// address that changes at every visit, as a server that adds a visit number
// does, is lost at another address in the second reading. Chrome 155 gave the
// redirect an initiator of its own, of the type "other" with no stack, which
// has no place, and launch-film keeps for the redirect the place of the
// request it was led from (words.js lostOf), so the data's place stays. Here
// the data's host ends every connection: the data is lost in both readings,
// and the page is read without it and with a note that names the second
// reading's address and the place. While a redirect took the place of its own
// initiator, which has none, such a page was not read at any run, with the
// advice to run again.
test("a page whose data, which its script asks for through a redirect to an address that changes at every visit, is lost in both readings, is read without it and with a note that names the second reading's address and the place", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  let visits = 0;
  let last = "";
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><div id="items"></div><script>
fetch("/r").then((r) => r.json()).then((items) => { document.getElementById("items").innerHTML = items.map((item) => "<h2>" + item + "</h2>").join(""); }).catch(() => {});
</script></body></html>`;
  const { read } = await losing(t, "https://site.test/", { "api.test": "https" }, (host, req, res) => {
    if (host === "api.test" && req.url.startsWith("/items.json?v=")) return res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" }).end(JSON.stringify(["Shared notebooks"]));
    if (host === "site.test" && req.url === "/r") {
      last = `https://api.test/items.json?v=${1000 + ++visits}`;
      return res.writeHead(302, { location: last }).end();
    }
    if (host === "site.test" && req.url === "/") return res.writeHead(200, HTML).end(PAGE);
    res.writeHead(404).end();
  });
  const page = ["Notes that think with you", "Instant search"];
  assert.deepEqual(await read(), { headings: [...page, "Shared notebooks"], notes: [], pages: 1 }, "nothing lost");
  const closed = await read({ "api.test": "close" });
  assert.equal(closed.error, undefined, `not read: ${closed.error && closed.error.message}`);
  assert.deepEqual([closed.headings, closed.pages, visits], [page, 2, 3]);
  assert.deepEqual(closed.notes, [`While launch-film read https://site.test/, the connection for the data its script asked for at ${last} was closed before the data came (net::ERR_CONNECTION_CLOSED) when it read the page once more, as it had been the first time for data from the same place in the page: the page was read without it.`]);
});

// A page reached through a redirect to an address that changes at every
// visit, as a server that adds a visit number for a visitor with no cookie
// does, is at another address in the second reading. Chrome 155 gave a tag of
// its HTML, and a call in a script written in it, the address the page was
// read at, and launch-film writes that address as the page itself (words.js
// placeOf), so their places stay. Here the same page as above is reached that
// way: both tags are lost in both readings, and the page is read without them
// and with the notes. While the page's address counted in their places, such
// a page was not read at any run, with the advice to run again.
test("a page reached through a redirect to an address that changes at every visit, whose tag in its HTML and tag that a script of its HTML adds are lost in both readings, each at an address that changes too, is read without them and with a note on each, as their places in its HTML stay", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  let visits = 0;
  let last = "";
  const { read } = await losing(t, "https://site.test/", { "tags.test": "https" }, (host, req, res) => {
    if (host === "tags.test") {
      const [where, text] = req.url.startsWith("/added.js?") ? ["added", "Built by the added tag"] : ["written", "Built by the tag in the HTML"];
      return res.writeHead(200, { "content-type": "text/javascript", connection: "close" }).end(`(() => { const go = () => document.getElementById("${where}").insertAdjacentHTML("beforeend", "<h2>${text}</h2>"); if (document.readyState === "loading") addEventListener("DOMContentLoaded", go); else go(); })();`);
    }
    if (host === "site.test" && req.url === "/") return res.writeHead(302, { location: `/p?s=${++visits}`, "cache-control": "no-store" }).end();
    if (host === "site.test" && req.url === `/p?s=${visits}`) {
      last = `https://tags.test/written.js?v=${1000 + visits}`;
      return res.writeHead(200, { ...HTML, "cache-control": "no-store" }).end(`<!doctype html><html lang="en"><head><title>Acme Notes</title><script>const tag = document.createElement("script"); tag.src = "https://tags.test/added.js?cb=" + Math.random(); document.head.appendChild(tag);</script></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div id="added"></div><div id="written"></div><script src="${last}"></script></body></html>`);
    }
    res.writeHead(404).end();
  });
  const page = ["Notes that think with you", "Instant search", "Private by design"];
  assert.deepEqual(await read(), { headings: [...page, "Built by the added tag", "Built by the tag in the HTML"], notes: [], pages: 1 }, "nothing lost");
  const closed = await read({ "tags.test": "close" });
  assert.equal(closed.error, undefined, `not read: ${closed.error && closed.error.message}`);
  assert.deepEqual([closed.headings, closed.notes.length, closed.pages, visits], [page, 2, 2, 3], JSON.stringify(closed.notes));
  const noted = (url) => `While launch-film read https://site.test/, the connection for its script ${url} was closed before the script came (net::ERR_CONNECTION_CLOSED) when it read the page once more, as it had been the first time for a script from the same place in the page: the page was read without it.`;
  const added = /^https:\/\/tags\.test\/added\.js\?cb=0\.\d+$/.exec((/its script (\S+) was closed/.exec(closed.notes[0]) || [])[1]);
  assert.ok(added, `the first note names no address of the added tag: ${closed.notes[0]}`);
  assert.deepEqual(closed.notes, [noted(added[0]), noted(last)]);
});

// A page can give itself another address as it runs, with
// history.replaceState or pushState. Chrome 155 gave a call in a script of
// the page's HTML the address the page had as Chrome read that script, which
// the call kept after the page changed its address, while each request's
// documentURL took the new one. launch-film writes every address the page
// had in a reading as the page itself (words.js lostOf, placeOf), so such a
// call keeps its place. Here the page's script asks for its data, then gives
// the page the address /?clean; api.test closes every connection until the
// page has asked site.test for /open/api.test, which the script does when
// its first request failed, and then asks again from the same call and gets
// the data, in each reading. The page is read whole, with no note. While
// only the address the page had as a request was made counted, the second
// request was taken for one from another place, and the page was read with
// its data and a note that said it was read without it.
test("a page whose script asks again for data it lost and gets it, from the same call, after the page gave itself another address with history.replaceState, is read whole and with no note", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div id="items"></div><script>
const ask = (again) => fetch("https://api.test/items.json").then((r) => r.json()).then((items) => { document.getElementById("items").innerHTML = items.map((item) => "<h2>" + item + "</h2>").join(""); }, () => { if (again) fetch("/open/api.test").then(() => ask(false)); });
ask(true);
history.replaceState(null, "", "/?clean");
</script></body></html>`;
  const { read } = await losing(t, "https://site.test/", { "api.test": "https" }, (host, req, res) => {
    if (host === "api.test" && req.url === "/items.json") return res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*", connection: "close" }).end(JSON.stringify(["Shared notebooks"]));
    if (host === "site.test" && req.url === "/") return res.writeHead(200, HTML).end(PAGE);
    res.writeHead(404).end();
  });
  const whole = ["Notes that think with you", "Instant search", "Private by design", "Shared notebooks"];
  assert.deepEqual(await read(), { headings: whole, notes: [], pages: 1 }, "nothing lost");
  assert.deepEqual(await read({ "api.test": "gate" }), { headings: whole, notes: [], pages: 2 }, "the data lost in both readings and got again from the same call after the page changed its address");
});

// A page reached through a redirect to an address that changes at every
// visit, whose script gives the page another address with
// history.replaceState or pushState and then adds a tag at an address that
// changes too, from a host that ends every connection. In the first page the
// script gives it the fixed address /p, so the tag's request has /p for its
// documentURL, and the call that adds it the address of the visit, at which
// Chrome 155 read the script: launch-film knows that address from where
// Chrome led the tab (words.js lostOf). In the second a first script gives
// the page /q with the visit's number and a fragment, and a second script,
// read at that address, gives it /r with history.pushState before it adds the
// tag: Chrome 155 told the first address with its fragment, and gave the call
// the address without it. Each call's place stays, and the page is read
// without the tag and with a note. The page asks for nothing else, so no
// request's documentURL holds the address the call has. While only the
// address the page had as a request was made counted, the call was at another
// place in each reading, and such a page was not read at any run, with the
// advice to run again.
test("a page reached through a redirect to an address that changes at every visit, whose script gives the page another address with history.replaceState or pushState and then adds a tag at an address that changes too, lost in both readings, is read without it and with a note", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  let visits = 0;
  let scripts = "";
  const { read } = await losing(t, "https://site.test/", { "tags.test": "https" }, (host, req, res) => {
    if (host === "tags.test" && req.url.startsWith("/added.js?")) return res.writeHead(200, { "content-type": "text/javascript", connection: "close" }).end('document.getElementById("added").insertAdjacentHTML("beforeend", "<h2>Built by the added tag</h2>");');
    if (host === "site.test" && req.url === "/") return res.writeHead(302, { location: `/p?s=${++visits}`, "cache-control": "no-store" }).end();
    if (host === "site.test" && req.url === `/p?s=${visits}`) return res.writeHead(200, { ...HTML, "cache-control": "no-store" }).end(`<!doctype html><html lang="en"><head><title>Acme Notes</title></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div id="added"></div>${scripts}</body></html>`);
    res.writeHead(404).end();
  });
  const loader = 'const tag = document.createElement("script"); tag.src = "https://tags.test/added.js?cb=" + Math.random(); document.head.appendChild(tag);';
  const page = ["Notes that think with you", "Instant search", "Private by design"];
  for (const [what, given] of [
    ["given /p", `<script>history.replaceState(null, "", "/p"); ${loader}</script>`],
    ["given /q with the visit's number and a fragment, then /r", `<script>history.replaceState(null, "", "/q" + location.search + "#top");</script><script>history.pushState(null, "", "/r"); ${loader}</script>`],
  ]) {
    scripts = given;
    visits = 0;
    assert.deepEqual(await read(), { headings: [...page, "Built by the added tag"], notes: [], pages: 1 }, `${what}: nothing lost`);
    const closed = await read({ "tags.test": "close" });
    assert.equal(closed.error, undefined, `${what}: not read: ${closed.error && closed.error.message}`);
    assert.deepEqual([closed.headings, closed.notes.length, closed.pages, visits], [page, 1, 2, 3], `${what}: ${JSON.stringify(closed.notes)}`);
    const added = /^https:\/\/tags\.test\/added\.js\?cb=0\.\d+$/.exec((/its script (\S+) was closed/.exec(closed.notes[0]) || [])[1]);
    assert.ok(added, `${what}: the note names no address of the added tag: ${closed.notes[0]}`);
    assert.deepEqual(closed.notes, [`While launch-film read https://site.test/, the connection for its script ${added[0]} was closed before the script came (net::ERR_CONNECTION_CLOSED) when it read the page once more, as it had been the first time for a script from the same place in the page: the page was read without it.`], what);
  }
});

// A frame of the page is not the page (words.js lostOf). What a script of a
// frame on the page's site asks for through the page (parent.fetch) was, to
// Chrome 155, a request of the page's own frame at the page's documentURL,
// whose top call frame had the address the frame had as Chrome read that
// script: the one the frame was led to, or one it had given itself before.
// Here the page's frame is at an address that changes at every visit, /f
// with the visit's number, and asks through the page for data at an address
// that changes too, from a host that ends every connection: in the first
// frame from its own script, in the second from a script read after the
// frame gave itself /g with the visit's number. The call is at another place
// in each reading, as one in a script file at an address that changes at
// every visit is, so the page is not read and the reason says to run again.
// Had the frame's addresses been taken for the page's, the call would have
// kept its place, and the page been read without the data and with a note.
test("a page whose frame, at an address that changes at every visit, asks through the page for data at an address that changes too, lost in both readings, from a script read at the frame's address or at one the frame gave itself, is not read, and the reason says to run again", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  let visits = 0;
  let scripts = "";
  const { read } = await losing(t, "https://site.test/", { "api.test": "https" }, (host, req, res) => {
    if (host === "api.test" && req.url.startsWith("/items.json?cb=")) return res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*", connection: "close" }).end(JSON.stringify(["Shared notebooks"]));
    if (host === "site.test" && req.url === "/") return res.writeHead(200, { ...HTML, "cache-control": "no-store" }).end(`<!doctype html><html lang="en"><head><title>Acme Notes</title></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div id="items"></div><iframe src="/f?s=${++visits}"></iframe></body></html>`);
    if (host === "site.test" && req.url.startsWith("/f?s=")) return res.writeHead(200, { ...HTML, "cache-control": "no-store" }).end(`<!doctype html><html lang="en"><body><p>A frame of the page.</p>${scripts}</body></html>`);
    res.writeHead(404).end();
  });
  const ask = 'parent.fetch("https://api.test/items.json?cb=" + Math.random()).then((r) => r.json()).then((items) => { parent.document.getElementById("items").innerHTML = items.map((item) => "<h2>" + item + "</h2>").join(""); });';
  const page = ["Notes that think with you", "Instant search", "Private by design"];
  const why = /^the connection for the data its script asked for at https:\/\/api\.test\/items\.json\?cb=0\.\d+ was closed before the data came \(net::ERR_CONNECTION_CLOSED\), and the page is not read without it: run again$/;
  for (const [what, given] of [
    ["from the frame's own script", `<script>${ask}</script>`],
    ["from a script read after the frame gave itself /g with the visit's number", `<script>history.replaceState(null, "", "/g" + location.search);</script><script>${ask}</script>`],
  ]) {
    scripts = given;
    assert.deepEqual(await read(), { headings: [...page, "Shared notebooks"], notes: [], pages: 1 }, `${what}: nothing lost`);
    const closed = await read({ "api.test": "close" });
    assert.ok(closed.error && why.test(closed.error.message), `${what}: ${closed.error ? closed.error.message : `read: ${JSON.stringify(closed)}`}`);
    assert.deepEqual([closed.notes, closed.pages], [[], 2], what);
  }
});

// A call in a script with no address of its own, as one whose text a script
// of the page set, is known by its line and column in that text, and within
// a reading by that script as well (words.js lostOf, spotOf). Here two parts
// of the page each write such a script whose text begins with a fetch of
// the same data, part a at once and part b a second after the page loaded;
// api.test closes every connection until the page has asked site.test for
// /open/api.test, which a's script does when its request failed, in each
// reading. What a lost in both readings is not made up for by what came to
// b, from the same line and column of another script, so the page is read
// without a's heading and with a note on its data. A third part writes a
// script that asks more.test for other data, gated the same way, and asks
// again from the same call where that fails: what it asked for again came,
// so its heading is read and nothing is noted of it. While such calls were
// told by their line and column alone, the page was read without a's
// heading and with no note.
test("a page whose two parts each write a script that asks for the same data from the same line and column of its text, the one's lost in both readings and the other's come, is read without what the first part builds and with a note, and data that a written script asked for again and got is read with no note", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const write = (name, text) => `const ${name} = document.createElement("script"); ${name}.text = ${JSON.stringify(text)}; document.body.appendChild(${name});`;
  const draw = (id, list) => `for (const item of ${list}) document.getElementById("${id}").insertAdjacentHTML("beforeend", "<h2>${id}: " + item + "</h2>");`;
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div id="a"></div><div id="b"></div><div id="c"></div><script>
${write("partA", `fetch("https://api.test/items.json").then((r) => r.json()).then((items) => { ${draw("a", "items")} }, () => fetch("/open/api.test"));`)}
${write("partC", `const askC = (again) => fetch("https://more.test/more.json").then((r) => r.json()).then((items) => { ${draw("c", "items")} }, () => { if (again) fetch("/open/more.test").then(() => askC(false)); }); askC(true);`)}
addEventListener("load", () => setTimeout(() => { ${write("partB", `fetch("https://api.test/items.json").then((r) => r.json()).then((list) => { ${draw("b", "list")} });`)} }, 1000));
</script></body></html>`;
  const { read } = await losing(t, "https://site.test/", { "api.test": "https", "more.test": "https" }, (host, req, res) => {
    const json = { "api.test /items.json": ["Shared notebooks"], "more.test /more.json": ["Works offline"] }[`${host} ${req.url}`];
    if (json) return res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*", connection: "close" }).end(JSON.stringify(json));
    if (host === "site.test" && req.url === "/") return res.writeHead(200, HTML).end(PAGE);
    res.writeHead(404).end();
  });
  const page = ["Notes that think with you", "Instant search", "Private by design"];
  assert.deepEqual(await read(), { headings: [...page, "a: Shared notebooks", "b: Shared notebooks", "c: Works offline"], notes: [], pages: 1 }, "nothing lost");
  const noted = "While launch-film read https://site.test/, the connection for the data its script asked for at https://api.test/items.json was closed before the data came (net::ERR_CONNECTION_CLOSED), and again when it read the page once more: the page was read without it.";
  assert.deepEqual(await read({ "api.test": "gate", "more.test": "gate" }), { headings: [...page, "b: Shared notebooks", "c: Works offline"], notes: [noted], pages: 2 }, "part a's data lost in both readings and come to part b from the same line and column of its script, part c's asked for again and come");
});

// A call in the page itself, as one in an event handler that a script of the
// page set, is from the same place within a reading only in the same handler
// (words.js spotOf). Chrome 155 gave a call at the start of a handler's text
// line 0 and column 0 of the page where a script set the handler after the
// page's load, whatever script it was, and the place where the element of an
// inline script of the HTML ends where that script set the handler as it ran.
// While the place alone counted, a page whose one part's handler lost its
// data in both readings and whose other part's handler got it was read
// without what the first part builds and with no note. Here parts a and b
// each give a picture a handler after the page's load, b's picture coming a
// second later; one inline script gives parts c and d theirs as the page is
// parsed, d's picture coming a second later; and part e's handler asks again
// from the same call, through a redirect, where its data was lost.
test("a page whose two parts each give a picture an event handler that asks for the same data, the one's lost in both readings and the other's come, is read without what the first part builds and with a note, for handlers that a script set after the page's load and for two that one script of its HTML set as it ran, and data that a handler asked for again through a redirect and got is read with no note", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const GIF = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  const draw = (id) => `for (const item of items) document.getElementById("${id}").insertAdjacentHTML("beforeend", "<h2>${id}: " + item + "</h2>");`;
  const fetching = (id, host, open) => `fetch("https://${host}/items.json").then((r) => r.json()).then((items) => { ${draw(id)} }${open ? `, () => fetch("/open/${host}")` : ""});`;
  const retrying = `const ask = (again) => fetch("https://late.test/r").then((r) => r.json()).then((items) => { ${draw("e")} }, () => { if (again) fetch("/open/late.test").then(() => ask(false)); }); ask(true);`;
  const picture = (id, code, wait) => `{ const i = document.createElement("img"); i.setAttribute("onload", ${JSON.stringify(code)}); document.getElementById("${id}").appendChild(i); setTimeout(() => { i.src = ${JSON.stringify(GIF)}; }, ${wait}); }`;
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div id="a"></div><div id="b"></div><div id="c"></div><div id="d"></div><div id="e"></div><script>
${picture("c", fetching("c", "more.test", true), 0)}
${picture("d", fetching("d", "more.test", false), 1000)}
addEventListener("load", () => { ${picture("a", fetching("a", "api.test", true), 0)} ${picture("b", fetching("b", "api.test", false), 1000)} ${picture("e", retrying, 0)} });
</script></body></html>`;
  const { read } = await losing(t, "https://site.test/", { "api.test": "https", "more.test": "https", "late.test": "https" }, (host, req, res) => {
    const json = { "api.test /items.json": ["Shared notebooks"], "more.test /items.json": ["Works offline"], "late.test /items.json": ["Notes on every device"] }[`${host} ${req.url}`];
    if (json) return res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*", connection: "close" }).end(JSON.stringify(json));
    if (host === "late.test" && req.url === "/r") return res.writeHead(302, { location: "https://late.test/items.json", "access-control-allow-origin": "*", connection: "close" }).end();
    if (host === "site.test" && req.url === "/") return res.writeHead(200, HTML).end(PAGE);
    res.writeHead(404).end();
  });
  const page = ["Notes that think with you", "Instant search", "Private by design"];
  assert.deepEqual(await read(), { headings: [...page, "a: Shared notebooks", "b: Shared notebooks", "c: Works offline", "d: Works offline", "e: Notes on every device"], notes: [], pages: 1 }, "nothing lost");
  const noted = (url) => `While launch-film read https://site.test/, the connection for the data its script asked for at ${url} was closed before the data came (net::ERR_CONNECTION_CLOSED), and again when it read the page once more: the page was read without it.`;
  assert.deepEqual(await read({ "api.test": "gate", "more.test": "gate", "late.test": "gate" }), { headings: [...page, "b: Shared notebooks", "d: Works offline", "e: Notes on every device"], notes: [noted("https://api.test/items.json"), noted("https://more.test/items.json")], pages: 2 }, "part a's data lost in both readings and come to part b's handler, part c's come to part d's, part e's asked for again and come");
});

// Chrome 155 gave a call in an event handler the page's address with the
// fragment the page had, and a call in a script of the page or a tag the
// address without it (words.js placeOf). While the address with the fragment
// was not taken for the page's, the handlers of a page read at such an
// address were one place within a reading, whatever their ids. Here parts a
// and b each give a picture a handler after the page's load, b's picture
// coming a second later, in a page read at https://site.test/#notes.
test("a page read at an address with a fragment, whose two parts each give a picture an event handler after its load that asks for the same data, the one's lost in both readings and the other's come, is read without what the first part builds and with a note", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const GIF = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  const fetching = (id, open) => `fetch("https://api.test/items.json").then((r) => r.json()).then((items) => { for (const item of items) document.getElementById("${id}").insertAdjacentHTML("beforeend", "<h2>${id}: " + item + "</h2>"); }${open ? ', () => fetch("/open/api.test")' : ""});`;
  const picture = (id, code, wait) => `{ const i = document.createElement("img"); i.setAttribute("onload", ${JSON.stringify(code)}); document.getElementById("${id}").appendChild(i); setTimeout(() => { i.src = ${JSON.stringify(GIF)}; }, ${wait}); }`;
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><div id="a"></div><div id="b"></div><script>
addEventListener("load", () => { ${picture("a", fetching("a", true), 0)} ${picture("b", fetching("b", false), 1000)} });
</script></body></html>`;
  const { read } = await losing(t, "https://site.test/#notes", { "api.test": "https" }, (host, req, res) => {
    if (host === "api.test" && req.url === "/items.json") return res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*", connection: "close" }).end(JSON.stringify(["Shared notebooks"]));
    if (host === "site.test" && req.url === "/") return res.writeHead(200, HTML).end(PAGE);
    res.writeHead(404).end();
  });
  const page = ["Notes that think with you", "Instant search", "Private by design"];
  assert.deepEqual(await read(), { headings: [...page, "a: Shared notebooks", "b: Shared notebooks"], notes: [], pages: 1 }, "nothing lost");
  const noted = "While launch-film read https://site.test/#notes, the connection for the data its script asked for at https://api.test/items.json was closed before the data came (net::ERR_CONNECTION_CLOSED), and again when it read the page once more: the page was read without it.";
  assert.deepEqual(await read({ "api.test": "gate" }), { headings: [...page, "b: Shared notebooks"], notes: [noted], pages: 2 }, "part a's data lost in both readings and come to part b's handler");
});

// A request that Chrome gives no place in the page is made up for by
// nothing, and its loss in the second reading is one of both only at an
// address the first reading lost (words.js placeOf, lostOf, readPage).
// Chrome 155 gave the sheet that a style element a script of the page made
// imports about:client, line 0 and column 0, with no stack, whatever script
// made it. Here part a's script makes a style element that imports x.css,
// which hides a heading, once the page has loaded, and part b's script makes
// one that imports y.css, which hides another, 300 ms later. Where x.test
// closes its connections in the first reading and y.test in the second, the
// second reading lost y.css alone, and the page is not read: the reason says
// to run again, as it did where the same scripts added link elements. While
// such imports were one place, the page was read without y.css, its heading
// shown, with a note that the first reading had lost a style sheet from the
// same place. Where x.test closes them in both readings, the page is read
// without x.css, its heading shown, and the note says so.
test("a page whose two parts each make a style element that imports a style sheet, the one's lost in the first reading and the other's in the second, is not read, and the reason says to run again, while one lost in both readings is read without and noted", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const style = (host, name) => JSON.stringify(`<style>@import url("https://${host}/${name}.css");</style>`);
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2 class="x">Hidden by x</h2><h2 class="y">Hidden by y</h2><div id="a"></div><div id="b"></div><script>
addEventListener("load", () => { document.getElementById("a").insertAdjacentHTML("beforeend", ${style("x.test", "x")}); });
</script><script>
addEventListener("load", () => setTimeout(() => { document.getElementById("b").insertAdjacentHTML("beforeend", ${style("y.test", "y")}); }, 300));
</script></body></html>`;
  const { read } = await losing(t, "https://site.test/", { "x.test": "https", "y.test": "https" }, (host, req, res) => {
    const css = { "x.test /x.css": ".x { display: none }", "y.test /y.css": ".y { display: none }" }[`${host} ${req.url}`];
    if (css) return res.writeHead(200, { "content-type": "text/css", connection: "close" }).end(css);
    if (host === "site.test" && req.url === "/") return res.writeHead(200, HTML).end(PAGE);
    res.writeHead(404).end();
  });
  const page = ["Notes that think with you", "Instant search"];
  assert.deepEqual(await read(), { headings: page, notes: [], pages: 1 }, "nothing lost");
  const cut = await read({ "x.test": "once", "y.test": "late" });
  assert.deepEqual([cut.error && cut.error.message, cut.notes, cut.pages], ["the connection for its style sheet https://y.test/y.css was closed before the style sheet came (net::ERR_CONNECTION_CLOSED), and the page is not read without it: run again", [], 2], "x.css lost in the first reading alone and y.css in the second alone");
  const noted = "While launch-film read https://site.test/, the connection for its style sheet https://x.test/x.css was closed before the style sheet came (net::ERR_CONNECTION_CLOSED), and again when it read the page once more: the page was read without it.";
  assert.deepEqual(await read({ "x.test": "close" }), { headings: [...page, "Hidden by x"], notes: [noted], pages: 2 }, "x.css lost in both readings");
});

// What the first reading left in Chrome's HTTP cache is cleared before the
// second (words.js forget): kept, a script whose answer had come with an
// ETag was asked for again with that ETag, so its server could tell the
// browser had been there. The page and that script are on plain http here,
// as Chrome keeps no answer that came with a certificate it was told to
// ignore; the page's style sheet, lost in the first reading alone, has it
// read twice.
test("a page read a second time is asked for what the first reading was sent as by a browser that has not had it, with Chrome's HTTP cache cleared", { skip: noChrome || (process.platform === "win32" && "a shell script stands in for Chrome") || (!openssl && "no openssl to make the test site's certificate"), timeout: 300_000 }, async (t) => {
  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Notes</title><link rel="stylesheet" href="https://cdn.test/site.css"></head><body><h1>Notes that think with you</h1><h2>Instant search</h2><p>Find any note.</p><h2>Private by design</h2><p>Encrypted end to end.</p><script src="/who.js"></script></body></html>`;
  const tags = [];
  const { read } = await losing(t, "http://site.test/", { "cdn.test": "https" }, (host, req, res) => {
    if (host === "cdn.test") return res.writeHead(200, { "content-type": "text/css" }).end("p { color: #333 }");
    if (req.url === "/") return res.writeHead(200, HTML).end(PAGE);
    if (req.url !== "/who.js") return res.writeHead(404).end();
    const tag = req.headers["if-none-match"] || "";
    tags.push(tag);
    res.writeHead(200, { "content-type": "text/javascript", etag: '"v1"', "cache-control": "no-cache" }).end(`document.body.insertAdjacentHTML("beforeend", "<h2>${tag ? "Built for a visitor seen before" : "Built for a first visit"}</h2>");`);
  });
  assert.deepEqual(await read({ "cdn.test": "once" }), { headings: ["Notes that think with you", "Instant search", "Private by design", "Built for a first visit"], notes: [], pages: 2 });
  assert.deepEqual(tags, ["", ""], "the script was not asked for once in each reading, each time with no ETag");
});
