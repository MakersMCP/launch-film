"use strict";
// ─── Chrome over a DevTools pipe ───────────────────────────────────────────
// Every clip is an HTML page rendered frame by frame in headless Chrome: the
// page's clock is virtual, so a frame is drawn for its time and captured,
// however long the drawing takes. No ports are opened: the DevTools protocol
// runs over the pipe Chrome gets as file descriptors 3 and 4.
//
// On a Mac, Chrome asks for the login keychain under a fresh profile unless
// it is given a mock keychain and a basic password store: without them a
// dialog came up on every render. The real HOME stays, so Chrome finds its
// own files; the profile is a temp folder of its own, removed once Chrome
// has gone (and on a stop, with the pages' folders: out.js).
//
// A page can make Chrome save a file of its choosing, of any size, into the
// Downloads folder of the user it runs as, where nothing removes it: a site a
// plan read filled that folder, outside every folder of the run's. So every
// Chrome is told to refuse downloads before any page opens, and its profile
// names a folder inside it for them, should one still be saved.
//
// The Chrome that reads a site's words sends its requests through a proxy
// of launch-film's own on 127.0.0.1 (proxy.js), which holds each to the
// run's rule for the addresses it opens (web.js): whatever asks for an
// address, a page, a frame, a picture, a script, the data a page fetches, a
// WebSocket, a service worker or the fetch of a certificate's issuer, the
// request goes there, and one the rule refuses gets no connection. One host
// alone it sends past the proxy, the one Chrome's own updater reports to,
// and a request for that host ends inside the browser (UPDATER_HOST). It
// looks no name up itself, and its WebRTC sends no UDP, which goes around a
// proxy. The ones that render the clips stay offline.

const fs = require("fs");
const os = require("os");
const path = require("path");
const dgram = require("dgram");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { startProxy, keyOf, OWN_NAME } = require("./proxy");
const { UNRESOLVED, withoutUser } = require("./address");
const { signIns } = require("./signin");
const confine = require("./confine");
const { readDoc } = require("./doc");
const { encoder } = require("./ffmpeg");
const { getSystemErrorMap } = require("util");
const { tempDir, release, track, socketFolder, closeProfile, save, socketFits, socketTemp, PID_MOST } = require("./out");
const { findProgram, placesOf, wholePath } = require("./program");

// A wait on Chrome that ran out, said with what to do: a machine too busy for
// Chrome is what made it this slow in the runs seen. A render of more than
// one clip at once adds that one at a time eases it (film.js).
function late(what) {
  return Object.assign(new Error(`${what}, most often because the machine is too busy: run again once it is less busy`), { slow: true });
}

// Chrome or its page ended part way, as the system ends a process when
// memory runs out, said with what to do. A render of more than one clip at
// once adds that one at a time needs less (film.js): in a container of 2 GB
// two clips at once ran out of it some of the time.
function starved(what) {
  return Object.assign(new Error(`${what}, most often because the system ran out of memory: run again once more of it is free`), { memory: true });
}

// The first program by `name` on PATH that the system would start: past a
// folder, a file it may not run and a script or a program whose interpreter
// or loader is not there, as programs.js looks. `passed`, when given, keeps
// the first it passed over in its `file`. A folder passed the X_OK this
// took, so a google-chrome folder first on PATH was taken for Chrome. It is
// looked for in PATH's absolute folders only, once a run, and its whole path
// is what starts it: never the bare name, which the system would look up in
// the folder the program starts in first on Windows, and on Linux wherever
// PATH holds an empty entry, "." or another relative folder (program.js).
function onPath(name, passed = null) {
  const { look, startable } = require("./programs");
  const found = findProgram(name, { accept: startable });
  if (found || !passed) return found;
  passed.file = passed.file || placesOf(name).find((file) => !look(file).missing) || null;
  return null;
}

// The browser to render with: LAUNCH_FILM_CHROME, else an installed Chrome
// or Chromium.
function findChrome() {
  const given = process.env.LAUNCH_FILM_CHROME || process.env.CHROME_PATH;
  // A whole path, or a name looked up on PATH as Chrome's own names are; a
  // relative path, which programs.js refuses in its words, finds none. On
  // Windows a path without .exe is the .exe, as spawn starts it.
  if (given) {
    const { file } = require("./programs").programSet(given);
    return file && fs.existsSync(file) ? file : null;
  }
  const mac = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
    path.join(os.homedir(), "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
  ];
  const win = [
    path.join(process.env.PROGRAMFILES || "C:\\Program Files", "Google\\Chrome\\Application\\chrome.exe"),
    path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google\\Chrome\\Application\\chrome.exe"),
    path.join(process.env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
  ];
  const listed = process.platform === "darwin" ? mac : process.platform === "win32" ? win : [];
  for (const file of listed) if (file && fs.existsSync(file)) return file;
  // When every one on PATH is passed over, the first is given, so that the
  // look at it says what is wrong with it (programs.js).
  const passed = {};
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"]) {
    const found = onPath(name, passed);
    if (found) return found;
  }
  return passed.file || null;
}

// Why Chrome stopped. A sandbox it could not start ends Chrome at once,
// whatever signal or code it ends with, and is said as that, with what to do:
// as root Chrome runs without one, but anyone else gets it.
function stoppedWhy(code, signal, stderr) {
  const fatal = /^.*:FATAL:[^\]]*\]\s*(.*\bsandbox\b.*)$/im.exec(stderr || "");
  if (fatal) {
    const said = fatal[1].split(/(?<=!)\s|\.\s/)[0].replace(/!$/, "").slice(0, 160);
    return `Chrome could not start its sandbox (${said}). Run launch-film where Chrome's sandbox can start: Google Chrome's own package sets it up, and a container needs --security-opt seccomp=unconfined`;
  }
  if (signal === "SIGKILL") return starved("Chrome was stopped by SIGKILL").message;
  if (signal) return `Chrome was stopped by ${signal}`;
  return `Chrome stopped (exit ${code})${stderr ? `: ${stderr.trim().split("\n").slice(-2).join(" | ")}` : ""}`;
}

// ─── addresses that are no web page's ──────────────────────────────────────
// Chrome hands an address of a kind no page shows to the system, and a
// mailto:, news: or snews: one without asking: on Linux to xdg-email or
// xdg-open, which it finds on PATH. A page that went to mailto: as it loaded
// started the user's mail program, and on a server ran xdg-open with the
// site's address. So every Chrome launch-film starts, and the one
// easybrandkit starts for it (brand.js), has a folder of stand-ins first on
// its PATH, in a temp folder of the run's own, for each program Chrome or
// xdg-open hands such an address to, and for xdg-settings, which Chrome asks
// first which program takes its kind, and xdg-mime, which xdg-settings runs.
// Each stand-in is a link to itself. Chrome starts such a program by its name
// with execvp, whose search of PATH ends at the first file of that name it
// cannot run for any reason but that it is not there or may not be run: a
// link round a loop (ELOOP) is such a file, so the search ends at the
// stand-in and no program is started. Each was a script that noted the
// address it was given and ended well, but it was started all the same, the
// address on its command line, where every user of the machine could read it
// in /proc while it ran, and on grep's after it (the injection audit, D6 of
// the I2 design). A link to itself is that on a disk mounted noexec too, as
// the system follows the link before it looks at the mount. Linux only:
// macOS and Windows hand the address to the system by no PATH, and no switch
// of Chrome's, preference of its profile or call of the DevTools protocol
// stops these three kinds there (README). A plan says which addresses the
// pages of launch-film's own Chrome went to or opened a window for (opened),
// as the DevTools protocol tells it; easybrandkit's notes name those of the
// pages it read. A page can ask for as many as it likes, each as long as it
// likes: the first NOTED of them are kept, each cut to NOTED_LENGTH
// characters, and the rest are counted.
const OPENERS = ["xdg-open", "xdg-email", "x-www-browser", "www-browser", "sensible-browser", "xdg-settings", "xdg-mime"];
const NOTED = 5;
const NOTED_LENGTH = 200;
let openers = null;
const asked = new Set();
let askedMore = 0;
// An address a page of launch-film's Chrome asked for, kept for opened().
function ask(url) {
  const address = String(url).replace(/[\r\n]/g, "").slice(0, NOTED_LENGTH);
  if (asked.has(address)) return;
  if (asked.size < NOTED) asked.add(address);
  else askedMore++;
}
// The kinds of address a page shows, or that Chrome keeps to itself: any
// other it hands to the system.
const SHOWN = new Set(["http:", "https:", "data:", "blob:", "about:", "javascript:", "file:", "filesystem:", "chrome:", "chrome-error:", "chrome-untrusted:", "devtools:", "view-source:", "ws:", "wss:"]);
function handedOn(url) {
  try {
    return !SHOWN.has(new URL(String(url)).protocol);
  } catch {
    return false;
  }
}
// Whether `file` is a link to itself.
function selfLink(file) {
  try {
    return fs.lstatSync(file).isSymbolicLink() && path.resolve(path.dirname(file), fs.readlinkSync(file)) === file;
  } catch {
    return false;
  }
}
// The longest path the system takes, and the longest temp folder it leaves
// room for Chrome's paths in. Under one too long for Chrome's socket Chrome's
// own temp folder is its profile, named "." (tempOf), so what it makes there can
// have a whole path longer than the system takes, and could then not be
// removed by it: the profile stayed behind. The longest is a file its
// component updater fetches, named as in the address it comes from, up to
// the 255 bytes of a name, in a folder of its own: 347 bytes past the temp
// folder's own path. That is room as well for the folder Chrome's crash
// handler makes in its config folder, which is the profile too
// (offTheDesktop): with none, Chrome stopped with SIGTRAP as it started.
const PATH_MOST = 4095;
const TEMP_MOST = PATH_MOST - "/launch-film-chrome-".length - PID_MOST - 1 - 6 - "/.org.chromium.Chromium.chrome_chrome_url_fetcher_.XXXXXX/".length - 255;
function openerFolder() {
  if (process.platform !== "linux") return null;
  if (openers && OPENERS.every((name) => selfLink(path.join(openers, name)))) return openers;
  // PATH reads a ":" as the end of a folder, so a stand-ins' folder whose
  // path holds one would be passed over for what comes after it on PATH,
  // while the try below, which runs a stand-in by its path, still passed.
  if (os.tmpdir().includes(path.delimiter)) {
    throw new Error(`launch-film cannot put its stand-ins for xdg-open, which keep a page from starting a program of the machine's, first on Chrome's PATH from the temp folder ${confine.saidPath(os.tmpdir())}, ` +
      `as PATH reads the "${path.delimiter}" in its path as the end of a folder: set TMPDIR to a folder whose path has no "${path.delimiter}"`);
  }
  // A temp folder that leaves Chrome's paths no room is told of before any
  // work, as is one with a ":". A path is counted in bytes, and a letter
  // outside ASCII takes two or more, so the message counts in bytes too. Up
  // to 0.3.5 one of more than 66 bytes was refused here, for the socket
  // Chrome makes in it, which has other places (tempOf).
  const size = Buffer.byteLength(os.tmpdir());
  if (size > TEMP_MOST) {
    throw new Error(`launch-film cannot start Chrome from the temp folder ${confine.saidPath(os.tmpdir())}, as the paths Chrome makes there could be longer than the ${PATH_MOST} bytes a path may have: ` +
      `set TMPDIR to a folder whose path takes at most ${TEMP_MOST} bytes (this one takes ${size}, and a letter outside ASCII takes two or more)`);
  }
  const dir = tempDir("launch-film-bin-");
  const said = (err) => `${(getSystemErrorMap().get(err.errno) || [])[1] || err.code}, ${err.code}`;
  try {
    for (const name of OPENERS) fs.symlinkSync(path.join(dir, name), path.join(dir, name));
  } catch (err) {
    release(dir);
    throw new Error(`launch-film could not make its stand-ins for xdg-open in ${confine.saidPath(dir)} (${said(err)}), which keep a page from starting a program of the machine's: ` +
      "set TMPDIR to a folder on a disk that takes links");
  }
  // Each name Chrome would start leads to its stand-in, which the system
  // will not run: a try of each by its path ends with ELOOP, as the search
  // of PATH does at it, and starts nothing.
  const { short: shortOf } = require("./programs");
  for (const name of OPENERS) {
    const tried = require("child_process").spawnSync(path.join(dir, name), []);
    if (tried.error && tried.error.code === "ELOOP" && selfLink(path.join(dir, name))) continue;
    release(dir);
    // The system short of a file descriptor or a process is not the disk.
    const short = shortOf(tried.error, "its stand-ins for xdg-open");
    if (short) throw Object.assign(new Error(short), { short: true });
    throw new Error(`launch-film could not make its stand-ins for xdg-open in ${confine.saidPath(dir)} (${tried.error ? `trying ${name} there gave ${said(tried.error)}` : `the system ran ${name} there`}, where it should refuse to), which keep a page from starting a program of the machine's: ` +
      "set TMPDIR to a folder on another disk");
  }
  openers = dir;
  return dir;
}

// The environment `env` for a Chrome launch-film starts, and for
// easybrandkit, which starts one: the stand-ins first on its PATH (Linux),
// then PATH's absolute folders alone (program.js wholePath). Google
// Chrome's google-chrome is a script that starts readlink, dirname, mkdir
// and cat by their names, and easybrandkit looks for Chrome and node by
// theirs: with ".", an empty entry or another relative one kept on PATH, a
// program of such a name in the folder it starts in ran in its place.
function withoutOpeners(env = process.env) {
  const dir = openerFolder();
  return wholePath(env, { first: dir ? [dir] : [] });
}

// On a Linux desktop Chrome hands such an address, from a frame, a redirect
// or a page, to the desktop's portal over the session bus
// (org.freedesktop.portal.OpenURI), which opens the program set for it, and
// never looks on PATH: a page read on a desktop opened the mail program so.
// So every Chrome launch-film starts there, and easybrandkit with the Chrome
// it starts, is given a session bus that leads nowhere, a socket in a folder
// of the run's own (`folder`) that is never made. Left unset, the bus would
// be looked for in XDG_RUNTIME_DIR, where the desktop's is. Chrome draws
// offscreen, so it is given no display either: no X display, and as its
// Wayland display a path in that folder that is never made, which Wayland
// takes as the display's socket itself. Left unset, that display too is
// looked for in XDG_RUNTIME_DIR, as wayland-0, which a Wayland desktop's
// is, so a program Chrome starts could open a window there. A display
// handed down already open (WAYLAND_SOCKET) goes as well. Chrome's own
// config folder is that folder too (CHROME_CONFIG_HOME), where its crash
// handler keeps its database and the dumps of a Chrome that crashes, which
// went into the user's own ~/.config/google-chrome/Crash Reports, holding
// Chrome's command line, and stayed there, --disable-breakpad or not.
function offTheDesktop(env, folder) {
  if (process.platform !== "linux") return env;
  const { DISPLAY, WAYLAND_DISPLAY, WAYLAND_SOCKET, ...rest } = env;
  return { ...rest, DBUS_SESSION_BUS_ADDRESS: `unix:path=${busPath(path.join(folder, "no-bus"))}`, WAYLAND_DISPLAY: path.join(folder, "no-display"), CHROME_CONFIG_HOME: folder };
}

// A path as a bus address holds it: every byte but a letter, a digit and
// -_/.\* as %xx, so a comma, a semicolon or an equals sign in the temp
// folder's path is not read as the address's own.
function busPath(file) {
  return [...Buffer.from(file, "utf8")].map((b) => (/[-0-9A-Za-z_/.\\*]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : `%${b.toString(16).padStart(2, "0")}`)).join("");
}

// What Chrome prints of the bus it was kept from, at every start
// ("ERROR:dbus/bus.cc:405] Failed to connect to the bus"): a line to pass
// over when what it said is told.
const BUS_NOISE = /^\[[^\]]*:ERROR:dbus\//;

// The addresses no page shows that pages of launch-film's Chrome asked for
// since the last call, as it saw a page go to or open a window for one:
// { list, more }, the first NOTED, each once, and how many more times one
// was asked for.
function opened() {
  const list = [...asked];
  const more = askedMore;
  asked.clear();
  askedMore = 0;
  return { list, more };
}

// The host Chrome's updater sends its report to
// (https://update.googleapis.com/service/update2/json). No switch, feature
// or preference was found that keeps Chrome from asking for it: behind
// launch-film's proxy Chrome 155 asked 0.2 s after its start, and Chrome 158
// asked for it too. So the browser that reads a site sends this one host
// past the proxy (chromeArgs), where its name fails in the browser's own
// lookup as every name does (^NOTFOUND): the request ends inside the
// browser with net::ERR_NAME_NOT_RESOLVED and nothing is sent. So does what
// a page asks that host for, on any port, so nothing on it can be read, and
// a run is told why (updaterWhy). The name with a dot at its end is another
// host to Chrome's list: a request for it goes to the proxy as any.
const UPDATER_HOST = "update.googleapis.com";

// Why the browser that reads a site cannot open the address `raw`, where it
// is on the updater's host, in words that follow "it" or "which" as the
// rule's own do (address.js), else "". The host is read as Chrome reads it
// for its bypass list: in small letters, whatever the scheme, the port and
// the user named before it.
function updaterWhy(raw) {
  let host = "";
  try {
    host = new URL(String(raw)).hostname;
  } catch {
    return "";
  }
  return host === UPDATER_HOST ? `is on ${UPDATER_HOST}, where launch-film's Chrome opens nothing because Chrome's own reports go there` : "";
}

// What the browser that reads a site has off beside what both browsers have
// off, each with what it did with the feature on, behind launch-film's
// proxy, none of it for a page. Chrome 155 is Google Chrome on Ubuntu 26.04,
// Chrome 158 Google Chrome on Ubuntu 22.04.
const READING_FEATURES = [
  // No names of WebRTC's for this machine's own addresses, for which it
  // joined the mDNS group on each of this machine's networks as a page made
  // a connection, past the proxy, though its WebRTC gathers no address of
  // this machine.
  "WebRtcHideLocalIpsWithMdns",
  // Chrome 158 makes its certificate verifier anew whenever a network time
  // reaches it, and with every new verifier closes the connections of all
  // three of its network contexts: a request whose connection is being made
  // just then ends with net::ERR_CONNECTION_CLOSED or
  // net::ERR_SOCKET_NOT_CONNECTED, one already sent with
  // net::ERR_CERT_VERIFIER_CHANGED. This browser's log held four such sweeps
  // a run; no run of launch-film's was seen to end so, one of easyfontkit's
  // was. With the feature off a time that arrives brings no sweep, and a
  // certificate's dates are judged by the machine's clock, as before Chrome
  // had the feature. With these features and the switches below one sweep a
  // run was left, of a single context, about half a second before the page
  // is asked for.
  "CertVerificationNetworkTime",
  // The request for that time itself, which Chrome 155 and 158 asked of the
  // proxy in their first second
  // (http://clients2.google.com/time/1/current).
  "NetworkTimeServiceQuerying",
  // Chrome's question to Google's AI Mode as it starts, asked of the proxy by
  // Chrome 155 and 158 (https://www.google.com/async/folae).
  "AimEnabled",
  // The key for Safe Browsing's lookups in real time, which Chrome 155 and
  // 158 fetched through the proxy as they started
  // (https://www.gstatic.com/ohttp_gateway/hpke_public_keys/v1/sbc_prod).
  "SafeBrowsingHashPrefixRealTimeLookups",
];

// What Chrome is started with: the browser that renders the clips' pages
// (offline), or the one that reads a site's words (network), whose requests
// go through launch-film's proxy on 127.0.0.1 at the port `proxy`. The one
// that renders is given port 9 of 127.0.0.1 as its proxy, where launch-film
// runs none. Its own requests to Google go there: on the machine measured,
// where nothing listened on that port, Chrome 155 tried to connect to it for
// each of them, and each ended with net::ERR_PROXY_CONNECTION_FAILED. A
// program that listens there gets them, as a proxy would.
function chromeArgs({ W = 1920, H = 1080, network = false, profile, proxy = 9 }) {
  return [
    "--headless=new", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--disable-sync", "--disable-default-apps", "--disable-background-networking",
    "--disable-component-update", "--disable-domain-reliability", "--disable-breakpad", "--metrics-recording-only",
    // Chrome reads one value of this switch, the last it is given, so the
    // browser that reads a site has its own in it too (READING_FEATURES).
    `--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication${network ? `,${READING_FEATURES.join(",")}` : ""}`,
    "--use-mock-keychain", "--password-store=basic", "--force-color-profile=srgb", "--font-render-hinting=none",
    // No red and blue edges on the letters, which a desktop's own setting can
    // give them: they are drawn alike on every computer.
    "--disable-lcd-text",
    // Chrome's sandbox does not start as root; anyone else keeps it, so a
    // page that breaks into Chrome's renderer is held there.
    ...(process.getuid && process.getuid() === 0 ? ["--no-sandbox"] : []),
    ...(process.platform === "linux" ? ["--disable-dev-shm-usage"] : []),
    ...(process.env.LAUNCH_FILM_GPU === "0" ? ["--disable-gpu"] : []),
    // Pages render offline: they carry their fonts and pictures with them,
    // and are given their files by openPage. WebRTC goes around a proxy over
    // UDP, so it is let send nothing but through the proxy, at port 9.
    // The browser that reads a site sends its requests through launch-film's
    // proxy, those for this machine's own addresses too, which a browser
    // otherwise sends past a proxy (<-loopback>), and its WebRTC sends no
    // UDP, as that proxy takes none. It looks no name up itself: every name
    // fails in its own lookup (^NOTFOUND), but 127.0.0.1, the proxy's
    // address, so a name a page gives WebRTC is looked up nowhere, and its
    // own DNS over HTTPS reaches no server. And no HTTP/3, with which a
    // site's answer sends the browser's next requests to another port or
    // host over UDP.
    ...(network ? [
      "--host-resolver-rules=MAP * ^NOTFOUND, EXCLUDE 127.0.0.1", "--disable-quic",
      // The list of Google accounts, which Chrome 155 asked the proxy for
      // four times in its first 12 s
      // (https://accounts.google.com/ListAccounts), and its sign-up for
      // Google's push messages 2.5 s after its start
      // (https://android.clients.google.com/checkin) are asked of port 9 of
      // this machine instead, a port Chrome refuses to send to: each ends
      // inside the browser with net::ERR_UNSAFE_PORT.
      "--gaia-url=http://127.0.0.1:9/", "--gcm-checkin-url=http://127.0.0.1:9/",
      // No reload of Chrome's error page by itself. Left on its error page,
      // Chrome 155 asked for the address that failed once more after one
      // second and again five seconds later, so a site whose page led to an
      // address that failed got a request launch-film did not make while
      // its words were waited for (words.js). With this switch nothing more
      // came in 13 s.
      "--disable-auto-reload",
    ] : []),
    // One host alone the browser that reads a site sends past the proxy,
    // that of Chrome's updater, so that its requests end in the browser's
    // own lookup (UPDATER_HOST). The one that renders looks names up: given
    // that entry, Chrome 155 asked the machine's resolver for that host and
    // connected to the address it was told, past its proxy at port 9.
    `--proxy-server=http://127.0.0.1:${network ? proxy : 9}`, `--proxy-bypass-list=<-loopback>${network ? `;${UPDATER_HOST}` : ""}`, "--webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--remote-debugging-pipe", `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank",
  ];
}

// Whether the folder `dir` is a profile launch made: it holds the
// Preferences launch writes there before Chrome starts, which Chrome keeps,
// naming the folder's own Downloads. Other programs may name their folders
// lf- too, so of the folders so named that killed runs may have left, only
// such a profile goes (out.js, tempDir). It is read as a document is, by one
// open and up to PREFERENCES_MOST (doc.js): a pipe of that name would keep the
// read waiting, and one could come to it after a look. The 38 profiles that
// tests of these kits had left on one machine held 19 to 35 KB of it each.
const PREFERENCES_MOST = 1024 * 1024;
function ownProfile(dir) {
  const file = path.join(dir, "Default", "Preferences");
  try {
    return fs.lstatSync(file).isFile() && JSON.parse(readDoc(file, PREFERENCES_MOST)).download.default_directory === path.join(dir, "Downloads");
  } catch {
    return false;
  }
}

// What a profile's Local State holds before Chrome starts: its DNS over
// HTTPS off (launch).
const LOCAL_STATE = { dns_over_https: { mode: "off" } };

// The largest message launch-film takes from Chrome's pipe, as easybrandkit
// takes. The tab that reads a site has Chrome tell what it loads (words.js
// tabFor), and with that a page's own data comes down the pipe whole: an
// EventSource message of 64 MB, which a page can send itself, held a reading
// 36 s and took 409 MB of memory while each piece of it was added to what had
// come and searched from the start again. An alert's text does not come
// whole: Chrome 155 sent one of 32 MB as an event of 10,488 bytes. The
// largest picture launch-film has drawn is 3840x2560 (stills.js), and that is
// far below it.
const MESSAGE_MOST = 128 * 1024 * 1024;

// What reads Chrome's pipe: its messages each end with a zero byte, which is
// looked for in each piece as it comes, and each whole message is handed to
// take. One of more than most bytes is not kept: once it has gone by, its
// first 64 bytes are handed to tooLarge, as an answer names the call it
// answers there ({"id":<n>,).
function pipeReader(take, tooLarge, most = MESSAGE_MOST) {
  let parts = [];
  let size = 0;
  // The start of a message too large to keep, while the rest of it goes by.
  let dropping = null;
  return (chunk) => {
    for (let at = 0; at < chunk.length; ) {
      const zero = chunk.indexOf(0, at);
      const piece = chunk.subarray(at, zero === -1 ? chunk.length : zero);
      at = zero === -1 ? chunk.length : zero + 1;
      if (dropping === null && size + piece.length > most) {
        const head = [];
        let kept = 0;
        for (const part of [...parts, piece]) {
          head.push(part.subarray(0, 64 - kept));
          kept += head[head.length - 1].length;
          if (kept >= 64) break;
        }
        dropping = Buffer.concat(head).toString("latin1");
        parts = [];
        size = 0;
      }
      if (dropping !== null) {
        if (zero === -1) continue;
        const head = dropping;
        dropping = null;
        tooLarge(head);
        continue;
      }
      parts.push(piece);
      size += piece.length;
      if (zero === -1) continue;
      const whole = parts.length === 1 ? parts[0] : Buffer.concat(parts, size);
      parts = [];
      size = 0;
      if (whole.length) take(whole);
    }
  };
}

// The environment with the temp folder of a Chrome that starts in its
// `profile`: `elsewhere`, a folder of the run's own, where the profile's disk
// would have Chrome end as it starts (out.js, socketTemp), else on Linux the
// profile, so that all Chrome makes there goes with it. By its path where
// Chrome's socket fits under that, and else as ".", the profile it starts in,
// which leaves the socket room however long the path is: under a longer one
// Chrome stopped as it started. Up to 0.4.3 one without network access, and
// one whose profile's path left no room, had the system's temp folder where
// that left some. Chrome makes each piece of memory it shares as a hidden file
// in its temp folder and takes the name away a moment later
// (--disable-dev-shm-usage), so one killed right then left it there. Up to
// 0.3.5 Chrome started in the folder the run was started from and read a
// TMPDIR of tmp as a folder there, and one given whole that takes more than
// 66 bytes was refused.
function tempOf(profile, elsewhere) {
  if (elsewhere) return { ...process.env, TMPDIR: elsewhere };
  return process.platform === "linux" ? { ...process.env, TMPDIR: socketFits(profile) ? profile : "." } : process.env;
}

// A browser with its own temp profile, answering protocol calls by promise.
// One with the network on (network) reads a site: guard is the run's rule
// for the addresses it opens (web.js), which its proxy holds its requests
// to; with none, it reaches no address at all.
async function launch({ W = 1920, H = 1080, network = false, guard = null } = {}) {
  const chrome = findChrome();
  if (!chrome) throw new Error("Chrome was not found. Install Google Chrome or Chromium, or set LAUNCH_FILM_CHROME to its path.");
  // The stand-ins first, so a temp folder they cannot run in starts no Chrome.
  openerFolder();
  // Removed with the socket folder Chrome links from it, however the run
  // ends: Chrome killed by a stop leaves that folder in the temp folder.
  let socket = null;
  // On Linux Chrome is given its profile as its TMPDIR (tempOf), so what it
  // makes there goes with the profile, as the folders one with network access
  // fetches a component into in its first seconds, and leaves there where it
  // ends before that is done. The socket Chrome makes in a folder there has to
  // fit under it too (socketFits): where TMPDIR leaves no room for that under
  // the usual name of the profile of one with network access, that profile
  // takes a shorter one where that leaves some. On a disk that gives every
  // folder the same mode Chrome is given a folder elsewhere, which goes with
  // the profile (socketTemp).
  const named = (prefix) => path.join(os.tmpdir(), `${prefix}${process.pid}-XXXXXX`);
  const short = network && process.platform === "linux" && !socketFits(named("launch-film-chrome-")) && socketFits(named("lf-"));
  let elsewhere = null;
  const profile = tempDir(short ? "lf-" : "launch-film-chrome-", (dir) => {
    closeProfile(dir, socket);
    if (elsewhere) release(elsewhere);
  }, short ? ownProfile : null);
  elsewhere = socketTemp(profile);
  // Downloads, should Chrome save one in spite of the refusal below, go in
  // the profile, which goes with the run. The browser that reads a site
  // makes no connection ahead of a request and preloads no page
  // (network_prediction_options 2, never), and its WebRTC sends UDP to a
  // proxy's alone and has no handling of its own for any site: a Chrome
  // policy that recommends WebRTC's handling for some sites alone comes
  // before the switch for those sites, and a user's own setting, which this
  // profile is, before such a policy. And it is told not to look into a
  // page it could not open (alternate_error_pages). With that on, Chrome 155
  // asked 8.8.8.8 and the machine's resolver for google.com over UDP, past
  // the proxy, when a page led to the one host it sends past the proxy,
  // whose name its own lookup fails (UPDATER_HOST), and asked the proxy for
  // http://connectivitycheck.gstatic.com/generate_204 after a certificate
  // it refused and after an https address that took the connection and
  // never answered; with it off, none of the three was asked.
  fs.mkdirSync(path.join(profile, "Default"));
  const download = { default_directory: path.join(profile, "Downloads"), prompt_for_download: false };
  save(path.join(profile, "Default", "Preferences"), JSON.stringify(network ? { download, net: { network_prediction_options: 2 }, webrtc: { ip_handling_policy: "disable_non_proxied_udp", ip_handling_url: [] }, alternate_error_pages: { enabled: false } } : { download }));
  // Neither browser is let turn to DNS over HTTPS by itself. Where the
  // machine's resolver is one Chrome knows such a server for (8.8.8.8 and
  // 1.1.1.1 were tried), Chrome 155 did so 5 s after its start: the browser
  // that renders asked that resolver for dns.google or
  // chrome.cloudflare-dns.com and connected on port 443 to the address it was
  // given, past its proxy at port 9, and the one that reads a site made the
  // same requests, which ended in its own lookup. With this file neither
  // did, in 13 s. A profile that cannot be given the file starts no Chrome.
  save(path.join(profile, "Local State"), JSON.stringify(LOCAL_STATE));
  // The proxy the browser that reads a site sends its requests through, on
  // a port of 127.0.0.1 the system picks, for as long as that browser runs.
  let proxy = null;
  if (network) {
    try {
      proxy = await startProxy(guard);
    } catch (err) {
      release(profile);
      throw new Error(`launch-film could not start the proxy that its Chrome sends its requests through, on 127.0.0.1 (${err.message})`);
    }
  }
  const args = chromeArgs({ W, H, network, profile, proxy: proxy && proxy.port });
  const env = tempOf(profile, elsewhere);
  let child;
  try {
    // It starts in its profile, a folder of the run's own, never the one the
    // run started in, where a program its script starts could be put.
    child = track(spawn(chrome, args, { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], env: withoutOpeners(offTheDesktop(env, profile)), cwd: profile }));
  } catch (err) {
    // A Chrome the system will not start in a way Node throws for leaves no
    // proxy listening.
    if (proxy) proxy.close();
    throw err;
  }
  // One the system had no file descriptor for comes back with no pipes, and
  // its error comes next (ffmpeg.js run): that is all there is to wait for.
  if (!child.stdio) {
    const err = await new Promise((resolve) => child.once("error", resolve));
    release(profile);
    if (proxy) proxy.close();
    const { short } = require("./programs");
    throw Object.assign(new Error(short(err, "Chrome") || `Chrome could not be started from ${confine.saidPath(chrome)}: ${confine.saidPath(err.message)}`), { short: Boolean(short(err, "Chrome")) });
  }
  // What Chrome says, its lines about the bus it was kept from passed over,
  // so they do not crowd out the line that says why it stopped.
  let stderr = "";
  let partial = "";
  const keep = (line) => {
    if (!BUS_NOISE.test(line)) stderr = `${stderr}${line}\n`.slice(-4000);
  };
  child.stderr.on("data", (d) => {
    const lines = `${partial}${d}`.split("\n");
    partial = lines.pop().slice(-4000);
    lines.forEach(keep);
  });
  // A last line with no line feed: told as Chrome's pipes are let go of too,
  // as no end comes while a program it left running holds its stderr.
  const rest = () => {
    if (partial) keep(partial);
    partial = "";
  };
  child.stderr.on("end", rest);
  const pending = new Map();
  const listeners = new Set();
  let id = 0;
  let dead = null;
  let exited = false;
  let closing = false;
  const end = (err) => {
    dead = err;
    for (const w of pending.values()) w.reject(dead);
    pending.clear();
  };
  // What Chrome printed last can come in after it exits, from a helper that
  // holds its stderr: what is said of it waits for that, a second at most.
  // Then launch-film lets go of its ends of Chrome's pipes: a program that
  // Chrome, or the script that starts it, left running holds the other ends,
  // and launch-film's process stayed for as long as that program ran, on
  // macOS for minutes after a film was done.
  child.on("exit", (code, signal) => {
    exited = true;
    if (proxy) proxy.close();
    let told = false;
    const tell = () => {
      if (told) return;
      told = true;
      rest();
      end(Object.assign(new Error(stoppedWhy(code, signal, stderr)), { memory: signal === "SIGKILL" }));
    };
    const letGo = () => {
      tell();
      for (const stream of [child.stderr, child.stdio[3], child.stdio[4]]) stream.destroy();
    };
    if (child.stderr.readableEnded) return letGo();
    child.stderr.once("end", letGo);
    // In an immediate, as in out.js letGo.
    setTimeout(() => setImmediate(letGo), 1000).unref();
  });
  // A Chrome that cannot be started at all (a file that may not be run, or
  // the folder Google Chrome.app) has no process to end, so its calls fail
  // here. They waited for an answer that never came, and with nothing left
  // to wait on, the run ended with 0 and no word.
  child.on("error", (err) => {
    const { short } = require("./programs");
    if (short(err, "Chrome")) return end(Object.assign(new Error(short(err, "Chrome")), { short: true }));
    const why = { EACCES: "permission denied", ENOENT: "no such file" }[err.code];
    end(new Error(`Chrome could not be started from ${confine.saidPath(chrome)}: ${why ? `${why} (${err.code})` : confine.saidPath(err.message)}. Set LAUNCH_FILM_CHROME to the Chrome program itself, or install Google Chrome or Chromium`));
  });
  child.stdio[4].on("data", pipeReader((bytes) => {
    const msg = JSON.parse(bytes.toString("utf8"));
    // An address no page shows, that a page went to or opened a window
    // for: Chrome would hand it to the system (above).
    if ((msg.method === "Page.frameRequestedNavigation" || msg.method === "Page.windowOpen") && msg.params && handedOn(msg.params.url)) ask(msg.params.url);
    if (msg.id && pending.has(msg.id)) {
      const w = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) w.reject(Object.assign(new Error(msg.error.message), { answered: true }));
      else w.resolve(msg.result || {});
    } else for (const l of listeners) l(msg);
  }, (head) => {
    // An answer too large to take fails its call alone; anything else that
    // large is passed over.
    const answer = /^\{"id":(\d+)[,}]/.exec(head);
    const w = answer && pending.get(Number(answer[1]));
    if (!w) return;
    pending.delete(Number(answer[1]));
    w.reject(new Error(`Chrome's answer to ${w.method} was larger than the ${MESSAGE_MOST / 1024 / 1024} MB launch-film takes`));
  }));
  child.stdio[3].on("error", () => {});
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (dead) return reject(dead);
    const n = ++id;
    // A call with no answer in 60 s is an error, not a hang.
    const timer = setTimeout(() => {
      if (pending.delete(n)) reject(late(`Chrome did not answer ${method} within 60 s`));
    }, 60_000);
    timer.unref();
    pending.set(n, { method, resolve: (v) => (clearTimeout(timer), resolve(v)), reject: (e) => (clearTimeout(timer), reject(e)) });
    child.stdio[3].write(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }) + "\0");
  });
  // A Chrome that does not answer its first call, in time or at all, is
  // ended here with its profile, since the caller never gets it to close:
  // left running, its pipes kept the process up after doctor or a plan that
  // went on with the page's HTML had ended. One that does not take the
  // refusal of downloads is ended the same way, before it opens a page.
  const unstarted = (err) => {
    if (!exited) child.kill("SIGKILL");
    release(profile);
    if (proxy) proxy.close();
    for (const stream of [child.stderr, child.stdio[3], child.stdio[4]]) if (stream) stream.destroy();
    throw err;
  };
  try {
    await send("Browser.getVersion");
    await send("Browser.setDownloadBehavior", { behavior: "deny" });
  } catch (err) {
    unstarted(err);
  }
  socket = socketFolder(profile);
  const browser = {
    send,
    on: (fn) => listeners.add(fn),
    off: (fn) => listeners.delete(fn),
    async page() {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      return { sessionId, targetId, call: (m, p) => send(m, p, sessionId) };
    },
    // The proxy the browser that reads a site sends its requests through,
    // with what it refused and the connections it could not make
    // (proxy.js), else null.
    proxy,
    // The user names and the passwords of the sites it opens, as it is given
    // them when a site asks (signin.js, words.js navigate), else null.
    signIns: network ? signIns() : null,
    // Chrome is asked to close, so its helpers (the GPU, network and page
    // processes) end with it: killed outright, they went on writing to the
    // profile for seconds. One that has not gone in 3 s is killed. The
    // profile is removed once it has gone, and the proxy closed.
    close() {
      if (closing) return;
      closing = true;
      const gone = () => {
        release(profile);
        if (proxy) proxy.close();
      };
      if (dead || exited) return gone();
      child.once("exit", gone);
      const timer = setTimeout(() => child.kill("SIGKILL"), 3000);
      timer.unref();
      child.once("exit", () => clearTimeout(timer));
      send("Browser.close").catch(() => {});
    },
  };
  // The browser that reads a site sends its requests through the proxy, as
  // it is started to: asked before any page is opened (throughProxy). One
  // whose requests of the check go past it or elsewhere, or whose WebRTC
  // sends UDP, is not used: it is asked to close as any is, its profile
  // removed once it has gone. The check does not see every change a program
  // that starts Chrome can make: given a resolver rule of such a program's
  // own in place of launch-film's, Chrome 155 passed it and connected to its
  // updater's host past the proxy (README). One that does not answer the
  // check is ended as one that does not answer its first call.
  if (network) {
    let missed;
    try {
      missed = await throughProxy(browser, proxy);
    } catch (err) {
      unstarted(err);
    }
    if (missed) {
      const why = missedProxy(missed, proxy);
      browser.close();
      throw new Error(why);
    }
  }
  return browser;
}

// The errors Chrome ends a request with when it closed that request's
// connection itself. Chrome 158 closes the connections of all its network
// contexts each time it builds its certificate verifier anew: a request whose
// connection was being made then ended with net::ERR_CONNECTION_CLOSED or
// net::ERR_SOCKET_NOT_CONNECTED, and one already sent with
// net::ERR_CERT_VERIFIER_CHANGED. With the switches of chromeArgs it still did
// so once in each of 30 runs on the hosted service's machine, for one of its
// contexts, 387 to 555 ms before the page was asked for, while launch-film
// checked its proxy (throughProxy). Chrome 155 ended a navigation with
// net::ERR_NETWORK_CHANGED when an address of the machine changed while its
// connection was being made. A check of throughProxy whose answer is one of
// these is asked for once more, and so is the page words.js reads (navigate). A
// site whose server ends the connection as it is made gets
// net::ERR_CONNECTION_CLOSED too, and is asked once more as well. What Chrome
// 155 said of a request launch-film's proxy refused, could not make or ended
// unanswered is none of these: net::ERR_TUNNEL_CONNECTION_FAILED and
// net::ERR_EMPTY_RESPONSE (PROXY_SAID), net::ERR_HTTP_RESPONSE_CODE_FAILURE
// and net::ERR_CONNECTION_RESET. On Windows and macOS the end of such a
// connection can reach Chrome as a reset: it then says
// net::ERR_CONNECTION_ABORTED of it there and net::ERR_CONNECTION_RESET here, a
// word that stays the site's own on Linux.
const DROPPED = new Set(["net::ERR_CONNECTION_CLOSED", "net::ERR_CONNECTION_ABORTED", "net::ERR_SOCKET_NOT_CONNECTED", "net::ERR_CERT_VERIFIER_CHANGED", "net::ERR_NETWORK_CHANGED", ...(process.platform === "darwin" ? ["net::ERR_CONNECTION_RESET"] : [])]);

// The browser that reads a site sends its requests through launch-film's
// proxy, as it is started to (launch): asked before any page is opened, in
// a tab of its own, with four addresses the proxy answers itself, by a word
// of its own in their paths: a name under .invalid, which no DNS answers,
// and this machine's 127.0.0.1, localhost and [::1] on the proxy's own
// port. Each has to come to the proxy as a request for the whole address,
// as a browser sends a proxy. One that comes to the proxy's port as an
// address of its own came past the proxy, and one that does not come went
// elsewhere: a Chrome policy (ProxyMode, ProxySettings, ProxyBypassList) or
// a program that starts the browser with switches of its own can make it do
// that. One the proxy did not get, whose answer is one of the errors of
// DROPPED, is asked for once more in the same tab, and passes only as any
// does: by coming to the proxy. One that came to the proxy's port as an
// address of its own got the proxy's 400, which Chrome 155 told as
// net::ERR_HTTP_RESPONSE_CODE_FAILURE, and is asked no more. Then, in the
// same tab, the browser's WebRTC is to send no UDP (see udpPastProxy). null
// when all of it holds, else the first that did not: its number and what
// the browser said of it the last time it was asked, { udp }, or { deaf }
// for a check of the browser's WebRTC that could not be made. As
// easybrandkit checks its own.
async function throughProxy(browser, proxy) {
  const addresses = [`http://${OWN_NAME}/${proxy.token}/1`, `http://127.0.0.1:${proxy.port}/${proxy.token}/2`, `http://localhost:${proxy.port}/${proxy.token}/3`, `http://[::1]:${proxy.port}/${proxy.token}/4`];
  const page = await browser.page();
  // A browser whose connection to the proxy gets no answer, as behind a
  // firewall that drops it, waits for as long as the system tries, two
  // minutes and more on Linux: once it has asked for the first address, a
  // proxy that has taken no connection at all in 15 s is one it cannot
  // reach. Asked for that address a second time, the browser has asked for
  // it before, and the 15 s begin at once.
  let asked = null;
  const askedFirst = new Promise((resolve) => (asked = resolve));
  const heard = (msg) => {
    if (msg.sessionId === page.sessionId && msg.method === "Network.requestWillBeSent" && msg.params && msg.params.request && msg.params.request.url === addresses[0]) asked();
  };
  browser.on(heard);
  // The browser's answer for the check's address n, { answer }, or { none }
  // for a proxy it cannot reach.
  const ask = async (n, address, again) => {
    const navigating = page.call("Page.navigate", { url: address });
    let timer;
    const unreached = n === 1 ? (again ? Promise.resolve() : askedFirst).then(() => new Promise((resolve) => (timer = setTimeout(() => resolve(!proxy.accepted), PROXY_CONNECT_WAIT)))) : new Promise(() => {});
    const told = await Promise.race([navigating.then((answer) => ({ answer })), unreached.then((none) => (none ? { none } : navigating.then((answer) => ({ answer }))))]).finally(() => clearTimeout(timer));
    if (told.none) navigating.catch(() => {});
    return told;
  };
  try {
    await page.call("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 });
    for (const [at, address] of addresses.entries()) {
      const n = at + 1;
      let told = await ask(n, address, false);
      if (!told.none && !proxy.through.has(n) && DROPPED.has(told.answer.errorText)) told = await ask(n, address, true);
      if (told.none) return { n, errorText: "", unanswered: PROXY_CONNECT_WAIT };
      if (!proxy.through.has(n)) return { n, errorText: told.answer.errorText || "" };
    }
    return await udpPastProxy(page);
  } finally {
    browser.off(heard);
    browser.send("Target.closeTarget", { targetId: page.targetId }).catch(() => {});
  }
}

// How long the browser is given to make its first connection to the proxy,
// once it has asked for the first address of the check.
const PROXY_CONNECT_WAIT = 15_000;

// How long a datagram launch-film sends its own STUN port is waited for: one
// on this machine's loopback comes at once.
const OWN_DATAGRAM_WAIT = 2_000;

// Whether the browser's WebRTC sends UDP, which goes around a proxy: asked
// in the tab of throughProxy, with a STUN server of this machine that
// launch-film listens for itself, for as long as the browser gathers its
// ways to reach a peer, 1.5 s at most, and a moment after. Started as
// launch-film starts it, the browser sends none; a Chrome policy
// (WebRtcIPHandling) or a program that starts it with switches of its own
// can turn that back, and then its first STUN packet comes at once. The
// check hears only what reaches that port, so a datagram of launch-film's
// own is sent there first, from a socket of its own: one that does not
// come, as behind a firewall that drops UDP to 127.0.0.1, would leave it
// deaf to the browser's packets too. { udp } for a browser that sends UDP,
// { deaf } for a check that could not be made, the error of a socket that
// could not listen or true, else null. As easybrandkit checks its own.
async function udpPastProxy(page) {
  const udp = dgram.createSocket("udp4");
  const mark = crypto.randomBytes(16);
  let packets = 0;
  let own = false;
  let came;
  const ownCame = new Promise((resolve) => (came = resolve));
  udp.on("message", (message) => {
    if (message.equals(mark)) {
      own = true;
      came();
    } else packets++;
  });
  try {
    await new Promise((resolve, reject) => {
      udp.once("error", reject);
      udp.bind(0, "127.0.0.1", resolve);
    });
  } catch (err) {
    udp.close();
    return { deaf: err };
  }
  udp.on("error", () => {});
  try {
    if (!(await ownDatagram(udp.address().port, mark, ownCame, () => own, OWN_DATAGRAM_WAIT))) return { deaf: true };
    const expression = `(async () => {
      if (typeof RTCPeerConnection === "undefined") return "none";
      const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:${udp.address().port}" }] });
      peer.createDataChannel("launch-film");
      await peer.setLocalDescription(await peer.createOffer());
      await new Promise((done) => {
        if (peer.iceGatheringState === "complete") return done();
        peer.onicegatheringstatechange = () => peer.iceGatheringState === "complete" && done();
        setTimeout(done, 1500);
      });
      peer.close();
      return "asked";
    })()`;
    await page.call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (!packets) await new Promise((resolve) => setTimeout(resolve, 50));
    return packets > 0 ? { udp: true } : null;
  } finally {
    udp.close();
  }
}

// Whether mark, sent to port on 127.0.0.1 from a socket of its own, came
// (came resolves then, and own() says so) within ms. A datagram that has
// come by the time ms runs out is read before that is decided: on a busy
// machine the timer and the datagram can be due at once, and the timer's
// turn comes first.
function ownDatagram(port, mark, came, own, ms) {
  const sender = dgram.createSocket("udp4");
  sender.on("error", () => {});
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(resolve, ms))).then(() => new Promise((resolve) => setImmediate(resolve)));
  const sent = new Promise((resolve) => sender.send(mark, port, "127.0.0.1", (err) => (err ? resolve() : null)));
  return Promise.race([came, late, sent]).then(() => {
    clearTimeout(timer);
    sender.close();
    return own();
  });
}

// Why the browser that reads a site was not used, when it does not send a
// request of the check through launch-film's proxy, or its WebRTC could not
// be checked (see throughProxy).
function missedProxy({ n, errorText, udp, deaf, unanswered }, proxy) {
  const helps = "lift that policy, or set LAUNCH_FILM_CHROME to Chrome's own program or to another Chrome";
  const risk = "so it was not used: a page could have it reach an address launch-film does not open without launch-film judging that address";
  if (deaf === true) {
    return "launch-film could not check that Chrome's WebRTC sends no UDP past its proxy, as a datagram it sent to a port of its own on 127.0.0.1 did not come there, as a firewall of this machine that drops UDP to 127.0.0.1 makes it do, " +
      "so Chrome was not used: one whose WebRTC sends UDP could have a page send UDP to an address launch-film does not open. Let this machine's programs send UDP to 127.0.0.1";
  }
  if (deaf) return `launch-film could not check that Chrome's WebRTC sends no UDP past its proxy, as it could not listen for UDP on 127.0.0.1 (${deaf.message}), so Chrome was not used`;
  if (udp) return `Chrome's WebRTC sends UDP past launch-film's proxy, as a Chrome policy (WebRtcIPHandling) or a program that starts it with switches of its own makes it do, ${risk}: ${helps}`;
  // One that gave up on its connection to the proxy, as a browser can on
  // one that gets no answer, before any reached the proxy, could not
  // connect to it either.
  if (errorText === "net::ERR_PROXY_CONNECTION_FAILED" || unanswered || (!proxy.accepted && (errorText === "net::ERR_TIMED_OUT" || errorText === "net::ERR_CONNECTION_TIMED_OUT"))) {
    const why = unanswered ? `its connection to 127.0.0.1:${proxy.port} got no answer in ${Math.round(unanswered / 1_000)} s` : errorText;
    return `Chrome could not connect to the proxy its requests go through (${why}), so it was not used: let Chrome connect to 127.0.0.1, which a firewall of this machine can keep it from`;
  }
  // An address whose two asks both ended with an error of a connection
  // closed before the proxy got the request (DROPPED). Chrome 155 ended both
  // so when an address of the machine changed as each connection was made,
  // though it sends its requests through the proxy, so the words of a Chrome
  // that sends them elsewhere come only after the advice to run again.
  if (DROPPED.has(errorText)) return `Chrome's connection for launch-film's check of its proxy was closed twice before the request came to the proxy (${errorText}), as Chrome closes its connections when an address of this machine changes, so Chrome was not used: run again, and if this comes again, a Chrome policy (ProxyMode, ProxySettings or ProxyBypassList) or a program that starts Chrome with switches of its own may send its requests elsewhere: ${helps}`;
  if (n === 1) return `Chrome does not send its requests through launch-film's proxy, as a Chrome policy (ProxyMode, ProxySettings or ProxyBypassList) or a program that starts it with switches of its own makes it do, ${risk}: ${helps}`;
  return `Chrome sends its requests for this machine's own addresses past launch-film's proxy, as a Chrome policy (ProxyMode, ProxySettings or ProxyBypassList) or a program that starts it with switches of its own makes it do, ${risk}: ${helps}`;
}

// The notes on the requests the proxy refused while launch-film read a page
// (proxy.refused, proxy.js): each address once, the first three of them, and
// how many more there were, at least that many when the proxy did not keep
// them all (past), as easybrandkit says them. One refused because its name
// was not found is left out, as a browser of its own would not have reached
// it either, and so are those Chrome asked for before a page was read, and
// its own push channel at mtalk.google.com:5228, which no page asks for: the
// sign-up before it is asked of a port Chrome refuses to send to
// (chromeArgs), which a program given as LAUNCH_FILM_CHROME can undo. The
// page is said on one line, as a kit's address can hold anything.
function proxyNotes(refused = [], past = false) {
  const list = refused.filter(({ why, page, what }) => page && why !== UNRESOLVED && what !== "mtalk.google.com:5228");
  const notes = list.slice(0, 3).map(({ page, what, why }) => `While launch-film read ${confine.said(withoutUser(page), 300)}, the browser asked for ${what}, which ${why}: it was not reached.`);
  const more = Math.max(0, list.length - 3) + (past ? 1 : 0);
  if (more > 0) notes.push(`${past ? "At least " : ""}${more} more ${more === 1 ? "address the browser asked for was" : "addresses the browser asked for were"} not reached either.`);
  return notes;
}

// What Chrome says of a connection that cannot be made, by the system's
// word for it, as it says it of one of its own: the proxy makes the
// browser's connections (proxy.js), and the browser tells one the proxy
// could not make only as an empty answer or a tunnel that failed. As
// easybrandkit tells it.
const NET_WORDS = {
  ECONNREFUSED: "net::ERR_CONNECTION_REFUSED",
  ECONNRESET: "net::ERR_CONNECTION_RESET",
  ECONNABORTED: "net::ERR_CONNECTION_ABORTED",
  ETIMEDOUT: "net::ERR_CONNECTION_TIMED_OUT",
  EHOSTUNREACH: "net::ERR_ADDRESS_UNREACHABLE",
  ENETUNREACH: "net::ERR_ADDRESS_UNREACHABLE",
  EHOSTDOWN: "net::ERR_ADDRESS_UNREACHABLE",
  EADDRNOTAVAIL: "net::ERR_ADDRESS_INVALID",
  ENOTFOUND: "net::ERR_NAME_NOT_RESOLVED",
};

// What the browser says of a page the proxy could not reach.
const PROXY_SAID = new Set(["net::ERR_EMPTY_RESPONSE", "net::ERR_TUNNEL_CONNECTION_FAILED"]);

// Chrome's word for the last connection to `at` that the proxy could not
// make, "" when it made it. An answer that is not HTTP as the proxy reads
// one (an error of Node's parser, HPE_...), which the browser was told
// nothing of, is told as Chrome tells such an answer of its own. since, the
// proxy's failedCount as a try of a page began, leaves out what an earlier
// try of it came to (words.js navigate).
function proxyFailure(proxy, at, since = 0) {
  let key;
  try {
    key = keyOf(new URL(at));
  } catch {
    return "";
  }
  const one = proxy.failed.filter((failed) => failed.key === key && failed.n > since).pop();
  if (!one) return "";
  return NET_WORDS[one.code] || (/^HPE_/.test(one.code) ? "net::ERR_INVALID_HTTP_RESPONSE" : "net::ERR_CONNECTION_FAILED");
}

// ─── the virtual clock ─────────────────────────────────────────────────────
// Time stands still in the page until the renderer moves it: animation
// frames never fire on their own, timers wait for the clock, Math.random is
// seeded. __lfAdvance(ms) moves the clock, seeks every CSS animation to it
// and calls the page's own __seek(ms).
const CLOCK = String.raw`(() => {
  if (window.__lfAdvance) return;
  let now = 0;
  let seq = 0;
  const timers = new Map();
  let nextId = 1;
  let seed = 0x2f6b9a1d;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const EPOCH = 1767225600000;
  const RealDate = Date;
  function VirtualDate(...args) {
    if (!new.target) return new RealDate(EPOCH + now).toString();
    return args.length ? new RealDate(...args) : new RealDate(EPOCH + now);
  }
  VirtualDate.prototype = RealDate.prototype;
  VirtualDate.now = () => EPOCH + now;
  VirtualDate.parse = RealDate.parse;
  VirtualDate.UTC = RealDate.UTC;
  window.Date = VirtualDate;
  try {
    Object.defineProperty(performance, "now", { value: () => now, configurable: true, writable: true });
  } catch {}
  const frames = new Map();
  window.requestAnimationFrame = (cb) => {
    const id = nextId++;
    frames.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = (id) => frames.delete(id);
  window.setTimeout = (fn, ms, ...args) => {
    const id = nextId++;
    timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn, args, seq: seq++ });
    return id;
  };
  window.setInterval = (fn, ms, ...args) => {
    const id = nextId++;
    const every = Math.max(1, Number(ms) || 0);
    timers.set(id, { at: now + every, every, fn, args, seq: seq++ });
    return id;
  };
  window.clearTimeout = window.clearInterval = (id) => timers.delete(id);
  const errors = [];
  window.addEventListener("error", (e) => errors.length < 20 && errors.push(String(e.message || e)));
  window.__lfErrors = () => errors;
  window.__lfAdvance = (ms) => {
    now = ms;
    // Timers due by now, in order. Animation frames are not run: a page
    // here draws from __seek, and a frame loop of its own would race it.
    for (let guard = 0; guard < 1000; guard++) {
      let due = null;
      for (const [id, t] of timers) if (t.at <= now && (!due || t.at < due[1].at || (t.at === due[1].at && t.seq < due[1].seq))) due = [id, t];
      if (!due) break;
      const [id, t] = due;
      if (t.every) t.at += t.every;
      else timers.delete(id);
      try { if (typeof t.fn === "function") t.fn(...t.args); } catch (e) { errors.length < 20 && errors.push(String(e && e.message || e)); }
    }
    for (const a of document.getAnimations()) {
      try {
        a.pause();
        a.currentTime = ms;
      } catch {}
    }
    if (typeof window.__seek === "function") window.__seek(ms);
    return true;
  };
})();`;

// Runs `expression` in the page. Chrome ends a script that runs on past
// `timeout` with no word but "Internal error", which is said here as that.
// An error the page's own script throws is as long as the page likes, so no
// more than the first 200 characters of its first line are told.
async function evaluate(page, expression, timeout = 20_000) {
  const started = Date.now();
  const r = await page.call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, timeout }).catch((err) => {
    throw err.answered && Date.now() - started >= timeout ? late(`the page's script did not finish within ${timeout / 1000} s`) : err;
  });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    const words = ((d.exception && d.exception.description) || d.text || "error").split("\n", 1)[0];
    throw new Error(`the page failed: ${words.length > 200 ? `${words.slice(0, 200)}...` : words}`);
  }
  return r.result ? r.result.value : undefined;
}

// A page is given its files by this process, at an https address of its
// own that leads nowhere on the network, and is never opened from the disk:
// it gets the files of its folder and nothing else. Chrome lets an https
// page open no file of the machine's, and every other address it asks for
// fails here. The folder's name is in the address, so no page is given
// another's file of the same name from Chrome's cache. Returns the page's
// address.
//
// Each file goes to Chrome in one DevTools message, which Chrome takes only
// up to 100 MB once the file is in base64: past that it answered nothing
// more, and the page waited out its load. So a file larger than
// PAGE_FILE_MAX fails the page at once, by name, and so does one Chrome
// refuses (fail): the pictures a film names are given as smaller copies when
// they are larger than this (film.js).
const PAGES = "https://launch-film.invalid";
const TYPES = { ".html": "text/html; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp" };
const PAGE_FILE_MAX = 64 * 1024 * 1024;
function serve(browser, page, dir, fail = () => {}) {
  const base = `/${encodeURIComponent(path.basename(dir))}/`;
  browser.on((msg) => {
    if (msg.sessionId !== page.sessionId || msg.method !== "Fetch.requestPaused") return;
    const { requestId, request } = msg.params;
    let file = null;
    try {
      const u = new URL(request.url);
      if (u.origin === PAGES && u.pathname.startsWith(base)) {
        const at = path.join(dir, ...u.pathname.slice(base.length).split("/").map(decodeURIComponent));
        const rel = path.relative(dir, at);
        if (rel && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)) file = at;
      }
    } catch {
      // An address no page of ours has.
    }
    if (!file) return page.call("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }).catch(() => {});
    const name = path.relative(dir, file).split(path.sep).join("/");
    let size = 0;
    try {
      size = fs.statSync(file).size;
    } catch {
      // Not there: it is answered with a 404 below.
    }
    if (size > PAGE_FILE_MAX) {
      page.call("Fetch.failRequest", { requestId, errorReason: "Failed" }).catch(() => {});
      return fail(new Error(`the page's ${name} is ${Math.round(size / 1048576)} MB, more than the ${PAGE_FILE_MAX / 1048576} MB Chrome is given in one file`));
    }
    fs.readFile(file, (err, data) => {
      const headers = [{ name: "Cache-Control", value: "no-store" }];
      const answer = err ? { responseCode: 404, responseHeaders: headers, body: "" }
        : { responseCode: 200, responseHeaders: [...headers, { name: "Content-Type", value: TYPES[path.extname(file).toLowerCase()] || "application/octet-stream" }], body: data.toString("base64") };
      // A Chrome that refuses the file, or that has stopped, fails the page
      // now. One too slow to answer is told of as that by the page's load.
      page.call("Fetch.fulfillRequest", { requestId, ...answer }).catch((e) => e.slow || fail(e.answered ? new Error(`Chrome did not take the page's ${name}: ${e.message}`) : e));
    });
  });
  return `${PAGES}${base}index.html`;
}

// Opens a page from a folder (index.html and the files next to it) with the
// clock in place, and waits for its fonts and pictures.
async function openPage(browser, dir, { W, H, scale = 1 }) {
  const page = await browser.page();
  const exceptions = [];
  // A page whose process the system ended, as it does when memory runs out,
  // answers no call again: Chrome says so once, and every call that waits
  // on the page fails then, where it failed after 60 s as a busy machine.
  let crash = null;
  const crashed = new Promise((resolve, reject) => (crash = reject));
  crashed.catch(() => {});
  const call = page.call;
  page.call = (method, params) => Promise.race([call(method, params), crashed]);
  browser.on((msg) => {
    if (msg.sessionId !== page.sessionId) return;
    if (msg.method === "Inspector.targetCrashed") crash(starved("Chrome's page crashed"));
    if (msg.method === "Runtime.exceptionThrown" && exceptions.length < 20) {
      const d = msg.params.exceptionDetails || {};
      exceptions.push(String((d.exception && d.exception.description) || d.text || "error").split("\n")[0].slice(0, 300));
    }
  });
  await page.call("Page.enable");
  await page.call("Runtime.enable");
  await page.call("Page.addScriptToEvaluateOnNewDocument", { source: CLOCK });
  await page.call("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: scale, mobile: false });
  const loaded = new Promise((resolve) => {
    const on = (msg) => {
      if (msg.sessionId === page.sessionId && msg.method === "Page.loadEventFired") {
        browser.off(on);
        resolve(true);
      }
    };
    browser.on(on);
    setTimeout(() => resolve(false), 30_000).unref();
  });
  // A file the page cannot be given fails it at once (serve).
  let fail = null;
  const failed = new Promise((resolve, reject) => (fail = reject));
  failed.catch(() => {});
  const url = serve(browser, page, dir, (err) => fail(err));
  await page.call("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await page.call("Page.navigate", { url });
  if (!(await Promise.race([loaded, failed, crashed]))) throw late("the page did not load within 30 s");
  const failedFonts = await evaluate(page, `Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode().catch(() => {}))])
    .then(() => document.fonts.ready).then(() => [...document.fonts].filter((f) => f.status === "error").map((f) => f.family))`);
  return { page, exceptions, failedFonts: failedFonts || [] };
}

// Renders a page to a silent MP4: `seconds` at `fps`, each frame drawn for
// its time and captured as a JPEG into ffmpeg, whose libx264 is given
// `threads` when it is given. files: { name: Buffer } served next to the
// page.
async function renderPage({ html, files = {}, output, seconds, W = 1920, H = 1080, scale = 1, fps = 25, threads = 0, onFrame = null }) {
  const dir = tempDir("launch-film-page-");
  save(path.join(dir, "index.html"), html);
  for (const [name, data] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    save(file, data);
  }
  const browser = await launch({ W, H });
  const enc = encoder({ output, fps, threads });
  try {
    const { page, exceptions, failedFonts } = await openPage(browser, dir, { W, H, scale });
    const frames = Math.round(seconds * fps);
    for (let f = 0; f < frames; f++) {
      await evaluate(page, `__lfAdvance(${((f * 1000) / fps).toFixed(3)})`);
      // Chrome refused a frame of a page it had drawn others of: the page is
      // fine, and what failed was Chrome, short of memory in the runs seen.
      const shot = await page.call("Page.captureScreenshot", { format: "jpeg", quality: 92, optimizeForSpeed: true })
        .catch((err) => Promise.reject(f > 0 && err.answered ? starved(`Chrome could not capture frame ${f + 1} (${err.message})`) : err));
      await enc.write(Buffer.from(shot.data, "base64"));
      if (onFrame) onFrame(f + 1, frames);
    }
    await enc.end();
    const errors = [...exceptions, ...((await evaluate(page, "window.__lfErrors ? window.__lfErrors() : []").catch(() => [])) || [])];
    return { frames, errors, failedFonts };
  } catch (err) {
    enc.kill();
    throw err;
  } finally {
    browser.close();
    release(dir);
  }
}

// One still of a page at a time (ms), as PNG: for checks and tests.
async function stillOf({ html, files = {}, at = 0, W = 1920, H = 1080, scale = 1 }) {
  const dir = tempDir("launch-film-page-");
  save(path.join(dir, "index.html"), html);
  for (const [name, data] of Object.entries(files)) save(path.join(dir, name), data);
  const browser = await launch({ W, H });
  try {
    const { page, exceptions } = await openPage(browser, dir, { W, H, scale });
    // The clock moves forward to the time, as in a render.
    const step = 40;
    for (let ms = 0; ms < at; ms += step) await evaluate(page, `__lfAdvance(${ms})`);
    await evaluate(page, `__lfAdvance(${at})`);
    const shot = await page.call("Page.captureScreenshot", { format: "png" });
    return { png: Buffer.from(shot.data, "base64"), errors: exceptions };
  } finally {
    browser.close();
    release(dir);
  }
}

// PNGs of pages, one browser for them all. Each page { html, files, W, H,
// at, until } is shot at `at` ms, or once its entrances have played when
// `at` is "end" (but not after `until`).
async function snapshots(pages) {
  const browser = await launch({ W: 1920, H: 1080 });
  const out = [];
  try {
    for (const p of pages) {
      const dir = tempDir("launch-film-page-");
      try {
        save(path.join(dir, "index.html"), p.html);
        for (const [name, data] of Object.entries(p.files || {})) save(path.join(dir, name), data);
        const { page, exceptions } = await openPage(browser, dir, { W: p.W, H: p.H, scale: p.scale || 1 });
        let at = p.at || 0;
        if (at === "end") at = Math.round(Number(await evaluate(page, "window.__end ? window.__end() : 0")) || 0) + 150;
        if (p.until) at = Math.min(at, p.until);
        // The clock moves forward to the time, as in a render.
        for (let ms = 0; ms < at; ms += 40) await evaluate(page, `__lfAdvance(${ms})`);
        await evaluate(page, `__lfAdvance(${at}); if (window.__fit) window.__fit(); true`);
        const shot = await page.call("Page.captureScreenshot", { format: "png" });
        out.push({ png: Buffer.from(shot.data, "base64"), errors: exceptions });
        await browser.send("Target.closeTarget", { targetId: page.targetId }).catch(() => {});
      } finally {
        release(dir);
      }
    }
  } finally {
    browser.close();
  }
  return out;
}

module.exports = { findChrome, onPath, chromeArgs, launch, pipeReader, openPage, renderPage, stillOf, snapshots, evaluate, standIns: openerFolder, withoutOpeners, offTheDesktop, busPath, opened, late, throughProxy, missedProxy, proxyFailure, proxyNotes, updaterWhy, CLOCK, PAGE_FILE_MAX, OPENERS, DROPPED, PROXY_SAID, UPDATER_HOST, MESSAGE_MOST };
