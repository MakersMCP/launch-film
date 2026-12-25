"use strict";
// What a page in launch-film's Chrome may reach: Chrome's sandbox, and the
// files and addresses each of its two browsers lets a page have.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const dgram = require("dgram");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { findChrome, chromeArgs, launch, openPage, stillOf, snapshots, evaluate, busPath, pipeReader, MESSAGE_MOST } = require("../src/chrome");
const { available, readPixels, writePng } = require("../src/ffmpeg");
// Ends what the tests start and removes their temp folders: Chrome's too.
const { tmp, longFolder, shortTmp, SAVES_PID, pidIn, lateWords, alive, end, sh, preload, noChromeHere, EASYBRANDKIT_START } = require("./tmp");

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const root = typeof process.getuid === "function" && process.getuid() === 0;

// Chrome's sandbox does not start as root; anyone else keeps it.
test("Chrome keeps its sandbox unless launch-film runs as root", () => {
  const saved = process.getuid;
  try {
    process.getuid = () => 1000;
    for (const network of [false, true]) assert.ok(!chromeArgs({ network, profile: "/p" }).includes("--no-sandbox"), `network ${network}`);
    process.getuid = () => 0;
    for (const network of [false, true]) assert.ok(chromeArgs({ network, profile: "/p" }).includes("--no-sandbox"), `network ${network}`);
  } finally {
    process.getuid = saved;
  }
});

// What Chrome says of itself on chrome://sandbox, for both browsers.
test("Chrome says it is sandboxed, in the browser that renders and in the one that reads a site", { skip: ((!findChrome() && "Chrome not found") || (process.platform !== "linux" && "chrome://sandbox is Linux's") || (root && "Chrome's sandbox does not start as root")) || noChromeHere }, async () => {
  for (const network of [false, true]) {
    const browser = await launch({ W: 800, H: 600, network });
    try {
      const page = await browser.page();
      await page.call("Page.enable");
      await page.call("Page.navigate", { url: "chrome://sandbox" });
      let text = "";
      for (let i = 0; i < 100 && !/adequately sandboxed/.test(text); i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        text = String(await evaluate(page, "document.body ? document.body.innerText : ''"));
      }
      assert.match(text, /You are adequately sandboxed/, `network ${network}: ${text.slice(0, 300)}`);
    } finally {
      browser.close();
    }
  }
});

// Chrome ends at once when it cannot start its sandbox, as in a container
// whose seccomp keeps it from making namespaces, by a signal (SIGABRT there,
// SIGTRAP elsewhere), and the run said no more than "Chrome was stopped by
// SIGABRT". Chrome says why on its stderr, which Node can read only after
// it has told of the exit.
test("a Chrome that cannot start its sandbox is told of as that, with what to do", { skip: (process.platform === "win32" && "the stand-in Chrome is a shell script") || noChromeHere }, async () => {
  const lines = {
    ABRT: "[14:14:1110/174151.699093:FATAL:content/browser/zygote_host/zygote_host_impl_linux.cc:242] Zygote process exited prematurely with exit code 82 (setuid sandbox: failed to move to new namespaces)",
    TRAP: "[22:22:1110/180000.000000:FATAL:content/browser/zygote_host/zygote_host_impl_linux.cc:132] No usable sandbox! If you are running on Ubuntu 23.10+ or another Linux distro that has disabled unprivileged user namespaces with AppArmor, see https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md.",
  };
  const said = { ABRT: "Zygote process exited prematurely with exit code 82 (setuid sandbox: failed to move to new namespaces)", TRAP: "No usable sandbox" };
  const saved = process.env.LAUNCH_FILM_CHROME;
  try {
    for (const [signal, line] of Object.entries(lines)) {
      // Chrome writes the line as it ends, and a helper that holds its
      // stderr can write one once Chrome has gone.
      for (const write of [`echo '${line}' >&2`, `(while kill -0 $$ 2>/dev/null; do sleep 0.01; done; echo '${line}' >&2) &`]) {
        const chrome = path.join(tmp(), "chrome");
        fs.writeFileSync(chrome, `#!/bin/sh\n${write}\nkill -${signal} $$\n`, { mode: 0o755 });
        process.env.LAUNCH_FILM_CHROME = chrome;
        await assert.rejects(launch({ W: 800, H: 600 }), { message: `Chrome could not start its sandbox (${said[signal]}). Run launch-film where Chrome's sandbox can start: Google Chrome's own package sets it up, and a container needs --security-opt seccomp=unconfined` }, write);
      }
    }
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CHROME;
    else process.env.LAUNCH_FILM_CHROME = saved;
  }
});

// A clip's page was opened from the disk in a Chrome let read every file of
// the machine's, and WebRTC sent UDP past the proxy that keeps the page
// offline: a script in a page could read the machine's files and send them
// out. Now a page gets the files of its own folder, served by launch-film,
// and nothing else.
test("a clip's page gets its own files and nothing else: no file of the machine's, no address and no UDP", { skip: (!findChrome() && "Chrome not found") || noChromeHere }, async (t) => {
  const dir = tmp();
  const secret = path.join(tmp(), "secret.txt");
  fs.writeFileSync(secret, "a file no page may read");
  fs.copyFileSync(path.join(__dirname, "fixtures", "acme", "logo-header.png"), path.join(dir, "pic.png"));
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    res.end("an address no page may reach");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  // Closed whatever becomes of the test, as one left open keeps the file's
  // process from ending.
  t.after(() => server.close());
  const udp = dgram.createSocket("udp4");
  t.after(() => udp.close());
  let packets = 0;
  udp.on("message", () => packets++);
  await new Promise((resolve) => udp.bind(0, "127.0.0.1", resolve));
  const tried = (what) => `${what}.then((r) => r.ok ? "read" : "refused " + r.status, (e) => "failed")`;
  fs.writeFileSync(path.join(dir, "index.html"), `<!doctype html><html><body><script>
    window.__tries = Promise.all([
      ${tried(`fetch("pic.png", { mode: "cors" })`)},
      ${tried(`fetch(${JSON.stringify(`file://${secret}`)})`)},
      ${tried(`fetch(${JSON.stringify(`..%2F${path.basename(path.dirname(secret))}%2Fsecret.txt`)})`)},
      ${tried(`fetch("http://127.0.0.1:${server.address().port}/")`)},
      new Promise((resolve) => { const i = new Image(); i.onload = () => resolve("read"); i.onerror = () => resolve("failed"); i.src = ${JSON.stringify(`file://${path.join(dir, "pic.png")}`)}; }),
    ]);
    const rtc = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:${udp.address().port}" }] });
    rtc.createDataChannel("x");
    rtc.createOffer().then((offer) => rtc.setLocalDescription(offer));
  </script></body></html>`);
  const browser = await launch({ W: 800, H: 600 });
  try {
    const { page } = await openPage(browser, dir, { W: 800, H: 600 });
    assert.deepEqual(await evaluate(page, "window.__tries"), ["read", "failed", "failed", "failed", "failed"]);
    // ICE asks a STUN server at once; two seconds is long past that.
    await new Promise((resolve) => setTimeout(resolve, 2000));
    assert.equal(packets, 0, "UDP packets that reached the STUN server");
    assert.deepEqual(asked, []);
  } finally {
    browser.close();
  }
});

// Neither browser may read the machine's files as a page from the disk can
// be let: the one that renders is given its files, and the one that reads a
// site has the site's.
test("no browser of launch-film's is let read files, and the one that renders sends no UDP past its proxy", () => {
  for (const network of [false, true]) assert.ok(!chromeArgs({ network, profile: "/p" }).includes("--allow-file-access-from-files"), `network ${network}`);
  assert.ok(chromeArgs({ network: false, profile: "/p" }).includes("--webrtc-ip-handling-policy=disable_non_proxied_udp"));
});

// A picture's own pixels, at x and y of a still: [r, g, b].
const at = (still, x, y) => [...still.data.subarray(4 * (y * still.width + x), 4 * (y * still.width + x) + 3)];
function stillPixels(png) {
  const file = path.join(tmp(), "still.png");
  fs.writeFileSync(file, png);
  return readPixels(file);
}

// The logo close draws its sheen through a CSS mask of the logo, which
// Chrome asks for as a file of the page's own: one it may not have is no
// mask, and nothing is drawn.
test("a page's CSS mask of its own picture is drawn", { skip: ((!findChrome() && "Chrome not found") || (!available() && "ffmpeg not found")) || noChromeHere }, async () => {
  const dir = tmp();
  // A mask whose left half is clear and right half solid.
  const data = Buffer.alloc(40 * 20 * 4);
  for (let y = 0; y < 20; y++) for (let x = 20; x < 40; x++) data.writeUInt32BE(0xffffffff, 4 * (y * 40 + x));
  await writePng(path.join(dir, "mask.png"), { data, width: 40, height: 20 });
  const html = `<!doctype html><html><body style="margin:0;background:#000"><div style="width:400px;height:200px;background:#f00;-webkit-mask:url(mask.png) 0 0/100% 100%;mask:url(mask.png) 0 0/100% 100%"></div></body></html>`;
  const { png } = await stillOf({ html, files: { "mask.png": fs.readFileSync(path.join(dir, "mask.png")) }, W: 400, H: 200 });
  const still = stillPixels(png);
  assert.deepEqual(at(still, 100, 100), [0, 0, 0]);
  assert.deepEqual(at(still, 300, 100), [255, 0, 0]);
});

// Pages are served at addresses of their own: two pages with a file of one
// name, as each still's mark.png, each show their own, not the first one's
// from Chrome's cache.
test("two pages with a file of the same name each show their own", { skip: ((!findChrome() && "Chrome not found") || (!available() && "ffmpeg not found")) || noChromeHere }, async () => {
  const dir = tmp();
  const colours = { red: [255, 0, 0], blue: [0, 0, 255] };
  const pages = [];
  for (const [name, rgb] of Object.entries(colours)) {
    const data = Buffer.alloc(8 * 8 * 4);
    for (let i = 0; i < 64; i++) data.set([...rgb, 255], 4 * i);
    await writePng(path.join(dir, `${name}.png`), { data, width: 8, height: 8 });
    pages.push({ html: `<!doctype html><html><body style="margin:0"><img src="mark.png" style="width:200px;height:200px;display:block"></body></html>`,
      files: { "mark.png": fs.readFileSync(path.join(dir, `${name}.png`)) }, W: 200, H: 200 });
  }
  const shots = await snapshots(pages);
  assert.deepEqual(shots.map((shot) => at(stillPixels(shot.png), 100, 100)), Object.values(colours));
});

// Each of a page's files goes to Chrome in one DevTools message. One past
// what Chrome takes in a message got no answer, and from then on Chrome
// answered nothing: the page waited out its 30 s load and the run said the
// machine was too busy.
test("a page file larger than Chrome takes in one go fails the page at once, by name", { skip: (!findChrome() && "Chrome not found") || noChromeHere }, async () => {
  const { PAGE_FILE_MAX } = require("../src/chrome");
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), '<!doctype html><html><body><img src="pic.png"></body></html>');
  // 80 MB long, with nothing written in it: it takes no room on the disk.
  fs.writeFileSync(path.join(dir, "pic.png"), "");
  fs.truncateSync(path.join(dir, "pic.png"), 80 * 1024 * 1024);
  assert.ok(80 * 1024 * 1024 > PAGE_FILE_MAX);
  const browser = await launch({ W: 400, H: 300 });
  try {
    const started = Date.now();
    await assert.rejects(openPage(browser, dir, { W: 400, H: 300 }), { message: "the page's pic.png is 80 MB, more than the 64 MB Chrome is given in one file" });
    assert.ok(Date.now() - started < 20_000, `it took ${Date.now() - started} ms`);
    // Chrome still answers.
    assert.equal(await evaluate(await browser.page(), "1 + 1"), 2);
  } finally {
    browser.close();
  }
});

// The system ends Chrome's page process when memory runs out, as a container
// of 2 GB did with two clips at once. The page then answers nothing more, and
// the clip failed after 60 s as one on a machine too busy.
test("a page whose process the system ends part way through a clip fails at once, as Chrome short of memory", { skip: ((!findChrome() && "Chrome not found") || (!available() && "ffmpeg not found") || (process.platform !== "linux" && "/proc tells which processes are Chrome's pages")) || noChromeHere, timeout: 120_000 }, async () => {
  const { renderPage } = require("../src/chrome");
  // The page processes below this one, as Chrome runs them.
  const pages = () => {
    const kids = new Map();
    for (const name of fs.readdirSync("/proc").filter((n) => /^\d+$/.test(n))) {
      try {
        const stat = fs.readFileSync(`/proc/${name}/stat`, "utf8");
        const parent = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1];
        kids.set(parent, [...(kids.get(parent) || []), name]);
      } catch {
        // Gone meanwhile.
      }
    }
    const found = [];
    for (const queue = [String(process.pid)]; queue.length; ) {
      for (const kid of kids.get(queue.shift()) || []) {
        queue.push(kid);
        try {
          if (fs.readFileSync(`/proc/${kid}/cmdline`, "utf8").includes("--type=renderer")) found.push(Number(kid));
        } catch {
          // Gone meanwhile.
        }
      }
    }
    return found;
  };
  const html = '<!doctype html><html><body style="margin:0;background:#123"><div id="b" style="width:80px;height:80px;background:#fc0"></div>' +
    '<script>window.__seek = (ms) => { document.getElementById("b").style.transform = "translateX(" + ms / 10 + "px)"; };</script></body></html>';
  let killed = 0;
  const started = Date.now();
  await assert.rejects(renderPage({ html, output: path.join(tmp(), "clip.mp4"), seconds: 2, W: 320, H: 180, onFrame: (n) => {
    if (n !== 5) return;
    for (const pid of pages()) {
      process.kill(pid, "SIGKILL");
      killed++;
    }
  } }), { message: "Chrome's page crashed, most often because the system ran out of memory: run again once more of it is free", memory: true });
  assert.ok(killed > 0, "no page process was found");
  assert.ok(Date.now() - started < 30_000, `it took ${Date.now() - started} ms`);
});

// A Chrome that answers every call, and when the page is opened asks for its
// index.html and refuses the file it is given, as Chrome does a fulfilment
// it cannot take.
function refusingChrome() {
  const file = path.join(tmp(), "chrome");
  fs.writeFileSync(file, `#!${process.execPath}
const fs = require("fs");
const answer = (msg) => fs.writeSync(4, JSON.stringify(msg) + "\\0");
let buf = "";
fs.createReadStream("", { fd: 3 }).on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\0")) >= 0; buf = buf.slice(i + 1)) {
    const msg = JSON.parse(buf.slice(0, i));
    if (msg.method === "Fetch.fulfillRequest") answer({ id: msg.id, error: { code: -32602, message: "Invalid parameters" } });
    else answer({ id: msg.id, result: msg.method === "Target.attachToTarget" ? { sessionId: "S" } : {} });
    if (msg.method === "Page.navigate") answer({ method: "Fetch.requestPaused", sessionId: "S", params: { requestId: "R", request: { url: msg.params.url } } });
    if (msg.method === "Browser.close") process.exit(0);
  }
});
setTimeout(() => process.exit(0), 60000);
`, { mode: 0o755 });
  return file;
}

// A Chrome that is started and never answers on the DevTools pipe. It saves
// its pid in MUTE_PID and ends by itself only long after launch-film's wait
// for an answer, which the stub cuts from 60 s to 3.
function muteChrome() {
  const dir = tmp();
  const file = path.join(dir, "chrome");
  fs.writeFileSync(file, `#!${process.execPath}\n${SAVES_PID}\nsavePid(process.env.MUTE_PID, process.pid);\nsetTimeout(() => process.exit(0), 40000);\n`, { mode: 0o755 });
  const stub = path.join(dir, "stub.js");
  fs.writeFileSync(stub, `if (/launch-film\\.js$/.test(process.argv[1] || "")) {
  const real = global.setTimeout;
  global.setTimeout = (fn, ms, ...rest) => real(fn, ms === 60000 ? 3000 : ms, ...rest);
}`);
  return { chrome: file, stub };
}

// A Chrome that did not answer launch's first call was left running: its
// pipes kept doctor, and a plan that went on with the page's HTML, from
// ending until that Chrome did, for good with a Chrome that hangs.
test("a Chrome that never answers is ended with its profile, so doctor and a plan that reads the page's HTML instead end", { skip: (process.platform === "win32" && "the stand-in Chrome is a script") || noChromeHere, timeout: 120_000 }, async () => {
  const { chrome, stub } = muteChrome();
  const kit = path.join(tmp(), "kit");
  fs.cpSync(path.join(__dirname, "fixtures", "acme"), kit, { recursive: true });
  // A page whose HTML has too few headings, so the plan reads it in Chrome.
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end("<!doctype html><html lang=\"en\"><title>Acme Notes</title><h1>Notes that think with you</h1><p>Write once and find it anywhere.</p>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const brandFile = path.join(kit, "brand.json");
  fs.writeFileSync(brandFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(brandFile, "utf8")), url: `http://127.0.0.1:${server.address().port}/` }));
  const run = (pidFile, ...args) => new Promise((resolve) => {
    const temp = tmp();
    const started = Date.now();
    const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), ...args], {
      stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, LAUNCH_FILM_CHROME: chrome, MUTE_PID: pidFile, TMPDIR: temp, NODE_OPTIONS: preload(stub) } });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out, seconds: (Date.now() - started) / 1000, temp }));
  });
  const [doctorPid, planPid] = [path.join(tmp(), "doctor.pid"), path.join(tmp(), "plan.pid")];
  try {
    const out = tmp();
    const [doctor, plan] = await Promise.all([run(doctorPid, "doctor"), run(planPid, "plan", `http://127.0.0.1:${server.address().port}/`, "--brand", kit, "--out", out)]);
    const late = "Chrome did not answer Browser.getVersion within 60 s, most often because the machine is too busy: run again once it is less busy";
    assert.equal(doctor.code, 1, doctor.out);
    assert.match(doctor.out, new RegExp(`^chrome {2}${escape(chrome)}: ${escape(late)}$`, "m"));
    assert.equal(plan.code, 0, plan.out);
    assert.match(plan.out, new RegExp(`Chrome could not read the page \\(${escape(late)}\\)\\.\\n`));
    assert.match(plan.out, /Planned \d+ clips in the \w+ look: /);
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, "words.json"), "utf8")).headings[0].text, "Notes that think with you");
    // Each ended soon after the wait, its Chrome gone with it, and left its
    // temp folder as it found it.
    for (const [r, pidFile] of [[doctor, doctorPid], [plan, planPid]]) {
      assert.ok(r.seconds < 30, `it took ${r.seconds} s`);
      assert.ok(!alive(await pidIn(pidFile)), "the stand-in Chrome still runs");
      assert.deepEqual(fs.readdirSync(r.temp), []);
    }
  } finally {
    server.close();
  }
});

// A Chrome that answers launch's first call and not its refusal of downloads
// would open pages that may save a file: it is ended with its profile before
// any page opens, as one that answers nothing is.
test("a Chrome that does not take the refusal of downloads is ended before any page opens", { skip: (process.platform === "win32" && "the stand-in Chrome is a script") || noChromeHere, timeout: 60_000 }, async () => {
  const dir = tmp();
  const chrome = path.join(dir, "chrome");
  fs.writeFileSync(chrome, `#!${process.execPath}
${SAVES_PID}
savePid(process.env.MUTE_PID, process.pid);
const fs = require("fs");
let buf = "";
fs.createReadStream("", { fd: 3 }).on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\0")) >= 0; buf = buf.slice(i + 1)) {
    const msg = JSON.parse(buf.slice(0, i));
    if (msg.method === "Browser.getVersion") fs.writeSync(4, JSON.stringify({ id: msg.id, result: { product: "Chrome/1" } }) + "\\0");
  }
});
setTimeout(() => process.exit(0), 40000);
`, { mode: 0o755 });
  // launch-film's wait for an answer cut from 60 s to 2, but for the first one,
  // which the stand-in answers: a busy machine takes longer than 2 s to start it.
  const stub = path.join(dir, "stub.js");
  fs.writeFileSync(stub, "const real = global.setTimeout;\nlet waits = 0;\nglobal.setTimeout = (fn, ms, ...rest) => real(fn, ms === 60000 && waits++ ? 2000 : ms, ...rest);\n");
  const temp = tmp();
  const pid = path.join(dir, "chrome.pid");
  const r = spawnSync(process.execPath, ["--require", stub, "-e", `require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))}).launch({ W: 320, H: 240 }).then(() => console.log("started"), (err) => console.log(err.message))`],
    { encoding: "utf8", timeout: 40_000, env: { ...process.env, LAUNCH_FILM_CHROME: chrome, MUTE_PID: pid, TMPDIR: temp } });
  assert.equal(r.stdout, "Chrome did not answer Browser.setDownloadBehavior within 60 s, most often because the machine is too busy: run again once it is less busy\n", r.stderr);
  assert.ok(!alive(await pidIn(pid)), "the stand-in Chrome still runs");
  assert.deepEqual(fs.readdirSync(temp), [], "its profile is left");
});

// Chrome's pipe as launch reads it (chrome.js pipeReader): each message
// whole, however the pipe cuts it, one over the most launch-film takes
// passed over, its first bytes told so that the call it answers fails, and
// the messages after it read; an empty one, which Chrome does not send, is
// passed over too.
test("Chrome's pipe gives each message whole however it is cut, and one larger than launch-film takes is passed over with its first bytes told", () => {
  const answer = `{"id":7,"result":{"value":"${"a".repeat(200)}"}}`;
  const event = `{"method":"Network.eventSourceMessageReceived","params":{"data":"${"b".repeat(200)}"}}`;
  const most = `"${"x".repeat(98)}"`;
  const stream = Buffer.from([`{"id":1}`, `{"id":2,"result":{"product":"Chrome/1"}}`, answer, `{"id":3}`, "", event, most, "y".repeat(101), `{"method":"Page.loadEventFired"}`].join("\0") + "\0");
  const reads = (pieces) => {
    const took = [];
    const large = [];
    const read = pipeReader((bytes) => took.push(bytes.toString("utf8")), (head) => large.push(head), 100);
    for (const piece of pieces) read(piece);
    return { took, large };
  };
  const want = { took: [`{"id":1}`, `{"id":2,"result":{"product":"Chrome/1"}}`, `{"id":3}`, most, `{"method":"Page.loadEventFired"}`], large: [answer.slice(0, 64), event.slice(0, 64), "y".repeat(64)] };
  for (let cut = 0; cut <= stream.length; cut++) assert.deepEqual(reads([stream.subarray(0, cut), stream.subarray(cut)]), want, `cut at ${cut}`);
  assert.deepEqual(reads([...stream].map((byte) => Buffer.from([byte]))), want, "a byte at a time");
  assert.equal(MESSAGE_MOST, 128 * 1024 * 1024);
});

// Each piece the pipe gives is searched alone: a message of 32 MB in the
// 64 KB pieces a pipe gives took 8 s of the thread's time when each piece
// was added to what had come and all of it searched again, and 0.1 s now.
// What else the machine does only adds to it, 4 s in a container at the end
// of its memory, so one past the bound is measured again, five times at most.
test("a message of 32 MB from Chrome's pipe takes the thread less than 2 s to read, where searching all it had for each piece took 8 s", () => {
  const msg = Buffer.concat([Buffer.from('{"method":"Network.eventSourceMessageReceived","params":{"data":"'), Buffer.alloc(32 * 1024 * 1024, 0x61), Buffer.from('"}}\0')]);
  const taken = [];
  do {
    let got = 0;
    const read = pipeReader((bytes) => (got = JSON.parse(bytes.toString("utf8")).params.data.length), () => assert.fail("taken as too large"));
    const before = process.threadCpuUsage();
    for (let at = 0; at < msg.length; at += 65536) read(msg.subarray(at, at + 65536));
    const used = process.threadCpuUsage(before);
    assert.equal(got, 32 * 1024 * 1024);
    taken.push((used.user + used.system) / 1e6);
  } while (taken.at(-1) >= 2 && taken.length < 5);
  assert.ok(taken.at(-1) < 2, `it took ${taken.join(", ")} s of the thread's time`);
});

// A Chrome whose answer to launch's first call is larger than launch-film
// takes, 128 MB and a byte, written a megabyte at a time: that call fails
// by itself, in words that say so, and the Chrome is ended with its
// profile. One that tells such a message of its own before it answers is
// started: the message is passed over and the answers after it are read.
test("an answer of Chrome's larger than launch-film takes fails its call, and a message as large that answers none is passed over", { skip: (process.platform === "win32" && "the stand-in Chrome is a script") || noChromeHere, timeout: 120_000 }, async () => {
  const dir = tmp();
  const chrome = path.join(dir, "chrome");
  fs.writeFileSync(chrome, `#!${process.execPath}
${SAVES_PID}
savePid(process.env.MUTE_PID, process.pid);
const fs = require("fs");
const put = (data) => {
  for (let at = 0; at < data.length; ) {
    try {
      at += fs.writeSync(4, data, at);
    } catch (err) {
      if (err.code !== "EAGAIN") throw err;
    }
  }
};
const large = (head) => {
  put(Buffer.from(head + '"'));
  const mb = Buffer.alloc(1024 * 1024, 0x61);
  for (let i = 0; i < 128; i++) put(mb);
  put(Buffer.from('a"}}\\0'));
};
let buf = "";
fs.createReadStream("", { fd: 3 }).on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\0")) >= 0; buf = buf.slice(i + 1)) {
    const msg = JSON.parse(buf.slice(0, i));
    if (msg.method === "Browser.getVersion" && process.env.STAND_IN === "answer") large('{"id":' + msg.id + ',"result":{"product":');
    else {
      if (msg.method === "Browser.getVersion") large('{"method":"Network.eventSourceMessageReceived","params":{"data":');
      put(Buffer.from(JSON.stringify({ id: msg.id, result: {} }) + "\\0"));
    }
  }
});
setTimeout(() => process.exit(0), 100000);
`, { mode: 0o755 });
  for (const [kind, said] of [["answer", "Chrome's answer to Browser.getVersion was larger than the 128 MB launch-film takes"], ["event", "started"]]) {
    const temp = tmp();
    const pid = path.join(dir, `${kind}.pid`);
    const r = spawnSync(process.execPath, ["-e", `require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))}).launch({ W: 320, H: 240 }).then((b) => (console.log("started"), b.close()), (err) => console.log(err.message))`],
      { encoding: "utf8", timeout: 100_000, env: { ...process.env, LAUNCH_FILM_CHROME: chrome, MUTE_PID: pid, STAND_IN: kind, TMPDIR: temp } });
    assert.equal(r.stdout, `${said}\n`, `${kind}: ${r.stderr}${r.error ? r.error.message : ""}`);
    assert.ok(!alive(await pidIn(pid)), `${kind}: the stand-in Chrome still runs`);
    assert.deepEqual(fs.readdirSync(temp), [], `${kind}: its profile is left`);
  }
});

// On a Linux desktop Chrome hands a mailto: address to the desktop's portal
// over the session bus, which opens the mail program, past the stand-ins on
// PATH. Every Chrome launch-film starts gets a bus that leads nowhere
// instead, a socket in its profile that is never made, and no display: no X
// display, and as its Wayland display a path in its profile that is never
// made, as a program Chrome starts would find a Wayland desktop's display
// in XDG_RUNTIME_DIR without one. This stand-in Chrome writes down what it
// was given, and what a Wayland program it started would find, and ends.
const WAYLAND_CLIENT = 'import ctypes; w = ctypes.CDLL("libwayland-client.so.0"); w.wl_display_connect.restype = ctypes.c_void_p; print("connected" if w.wl_display_connect(None) else "none")';
const waylandClient = spawnSync("python3", ["-c", "import ctypes; ctypes.CDLL('libwayland-client.so.0')"]).status === 0;
test("every Chrome launch-film starts on Linux gets a session bus that leads nowhere and no display", { skip: (process.platform !== "linux" && "the session bus and the stand-ins are Linux's") || noChromeHere }, async () => {
  const dir = tmp();
  // A desktop's bus and its Wayland display, sockets that are there.
  const desktop = path.join(dir, "desktop-bus");
  const runtime = path.join(dir, "run");
  fs.mkdirSync(runtime, { mode: 0o700 });
  const listening = [desktop, path.join(runtime, "wayland-0")].map((socket) => require("net").createServer().listen(socket));
  await Promise.all(listening.map((server) => new Promise((resolve) => server.once("listening", resolve))));
  const seen = path.join(dir, "seen");
  const chrome = path.join(dir, "chrome");
  fs.writeFileSync(chrome, `#!/bin/sh
bus=\${DBUS_SESSION_BUS_ADDRESS#unix:path=}
{ echo "$DBUS_SESSION_BUS_ADDRESS"; [ -e "$bus" ] && echo there || echo nothing; echo "display \${DISPLAY-unset} \${WAYLAND_SOCKET-unset}"; echo "$WAYLAND_DISPLAY"; [ -e "$WAYLAND_DISPLAY" ] && echo there || echo nothing
  echo "\${PATH%%:*}"; env -u WAYLAND_SOCKET python3 -c '${WAYLAND_CLIENT}' 2>/dev/null || echo "no client"; } > ${sh(seen)}
exit 3
`, { mode: 0o755 });
  try {
    for (const network of [false, true]) {
      const temp = tmp();
      const r = spawnSync(process.execPath, ["-e", `require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))}).launch({ W: 320, H: 240, network: ${network} }).then(() => console.log("started"), (err) => console.log(err.message))`],
        { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_CHROME: chrome, TMPDIR: temp, DBUS_SESSION_BUS_ADDRESS: `unix:path=${desktop}`, DISPLAY: ":99", WAYLAND_DISPLAY: "wayland-0", WAYLAND_SOCKET: "9", XDG_RUNTIME_DIR: runtime } });
      assert.equal(r.stdout, "Chrome stopped (exit 3)\n", r.stderr);
      const [address, there, display, wayland, made, first, client] = fs.readFileSync(seen, "utf8").trim().split("\n");
      const profile = /^unix:path=(.+)\/no-bus$/.exec(address);
      assert.ok(profile, `network ${network}: ${address}`);
      // The folder as the bus address holds it, a $ or a space in it as %xx.
      profile[1] = decodeURIComponent(profile[1]);
      assert.equal(address, `unix:path=${busPath(path.join(profile[1], "no-bus"))}`, `network ${network}`);
      assert.equal(path.dirname(profile[1]), temp);
      // The Chrome that reads a site has a profile named lf- where the temp
      // folder leaves no room for its socket under the usual name and does
      // under that one (chrome.js, launch), as a test's folder in /tmp does.
      assert.match(path.basename(profile[1]), network ? /^(launch-film-chrome|lf)-\d+-[A-Za-z0-9]{6}$/ : /^launch-film-chrome-/, `network ${network}`);
      assert.equal(there, "nothing", `network ${network}: the bus Chrome was given leads somewhere`);
      assert.equal(display, "display unset unset", `network ${network}`);
      assert.equal(wayland, path.join(profile[1], "no-display"), `network ${network}`);
      assert.equal(made, "nothing", `network ${network}: the Wayland display Chrome was given is there`);
      if (waylandClient) assert.equal(client, "none", `network ${network}: a Wayland program Chrome started found a display`);
      assert.match(path.basename(first), /^launch-film-bin-/, `network ${network}: the stand-ins are not first on PATH`);
      assert.deepEqual(fs.readdirSync(temp), [], `network ${network}: left in the temp folder`);
    }
  } finally {
    for (const server of listening) server.close();
  }
});

// Google Chrome's google-chrome is a script that starts readlink,
// dirname, mkdir and cat by their names: started in the folder the run
// started in, with "." or a relative entry kept on its PATH, a readlink put
// there ran (launch-film's verify, by strace). Every Chrome launch-film
// starts gets PATH's absolute folders alone after the stand-ins, and starts
// in its profile, a folder of the run's own.
test("Chrome starts in a folder of the run's own with PATH's absolute folders alone, so a program its script starts by name, put in the folder the run started in, never runs", { skip: (process.platform !== "linux" && "the stand-in Chrome is a shell script and the stand-ins are Linux's") || noChromeHere }, () => {
  const dir = fs.realpathSync.native(tmp());
  const start = path.join(dir, "start");
  const ran = path.join(dir, "ran.log");
  for (const at of [start, path.join(start, "rel")]) {
    fs.mkdirSync(at);
    for (const name of ["readlink", "dirname", "cat"]) fs.writeFileSync(path.join(at, name), `#!/bin/sh\necho ${sh(path.join(at, name))} >> ${sh(ran)}\n`, { mode: 0o755 });
  }
  const seen = path.join(dir, "seen");
  // As google-chrome begins: its own path through readlink and dirname.
  const chrome = path.join(dir, "chrome");
  fs.writeFileSync(chrome, `#!/bin/sh
here=$(readlink -f "$0")
dirname "$here" > /dev/null
cat /dev/null
{ pwd; echo "$PATH"; } > ${sh(seen)}
exit 3
`, { mode: 0o755 });
  for (const lead of [".", "", "rel"]) {
    for (const network of [false, true]) {
      const temp = tmp();
      const r = spawnSync(process.execPath, ["-e", `require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))}).launch({ W: 320, H: 240, network: ${network} }).then(() => console.log("started"), (err) => console.log(err.message))`],
        { cwd: start, encoding: "utf8", timeout: 60_000, env: { ...process.env, PATH: [lead, "/usr/bin", "/bin"].join(path.delimiter), LAUNCH_FILM_CHROME: chrome, CHROME_PATH: "", TMPDIR: temp } });
      const label = `PATH led by ${JSON.stringify(lead)}, network ${network}`;
      assert.equal(r.stdout, "Chrome stopped (exit 3)\n", `${label}: ${r.stderr}`);
      const [cwd, PATH] = fs.readFileSync(seen, "utf8").trim().split("\n");
      assert.equal(path.dirname(cwd), temp, label);
      assert.match(path.basename(cwd), /^(launch-film-chrome|lf)-\d+-[A-Za-z0-9]{6}$/, label);
      const [first, ...rest] = PATH.split(path.delimiter);
      assert.match(path.basename(first), /^launch-film-bin-/, label);
      assert.deepEqual(rest, ["/usr/bin", "/bin"], label);
      assert.deepEqual(fs.readdirSync(temp), [], `${label}: left in the temp folder`);
    }
  }
  assert.ok(!fs.existsSync(ran), `ran: ${fs.existsSync(ran) && fs.readFileSync(ran, "utf8")}`);
});

// TMPDIR can name a folder from the one a run starts in, as ./t. Every
// program launch-film starts in a folder of its own is handed it whole, and
// so are the stand-ins, links to their own whole paths: with a relative
// one 0.4.0's first form of them led nowhere, so a render, stills and a
// plan were refused, "trying xdg-open there gave no such file or
// directory", where 0.3.5 worked. Chrome alone is handed its profile, and
// "." where the profile's whole path takes more than 62 bytes, as from many a
// project's folder, too long for the socket it makes there: that is its
// profile too, which it starts in
// (chrome.js tempOf). 0.3.5's started in the folder the run did and read the
// relative one, and 0.4.0's next form refused the whole one.
test("a temp folder named from the folder the run starts in, as TMPDIR=./t, is a whole path for the easybrandkit the run starts, the run's Chrome has its own profile for one, by a whole path where its socket fits there, and the folder holds nothing of theirs once the run has ended", { skip: (process.platform !== "linux" && "the stand-ins are Linux's") || noChromeHere }, () => {
  for (const bytes of [26, 61, 130]) {
    const dir = longFolder(shortTmp(), bytes);
    fs.mkdirSync(path.join(dir, "t"));
    const seen = path.join(dir, "seen");
    const chrome = path.join(dir, "chrome");
    fs.writeFileSync(chrome, `#!/bin/sh
for one in "$@"; do case "$one" in --user-data-dir=*) profile="\${one#--user-data-dir=}" ;; esac; done
{ echo "$TMPDIR"; echo "$profile"; [ -d "$TMPDIR" ] && [ "$(pwd)" = "$profile" ] && echo there; } >> ${sh(seen)}
exit 3
`, { mode: 0o755 });
    const kit = path.join(dir, "easybrandkit.js");
    fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs");
fs.appendFileSync(${JSON.stringify(seen)}, [process.env.TMPDIR, out, fs.existsSync(process.env.TMPDIR) ? "there" : "nowhere", ""].join("\\n"));
process.exit(1);
`);
    fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ look: "launch", music: false, sfx: false, clips: [{ kind: "scene", seconds: 2, scene: { type: "headline", title: "A title" } }] }));
    const env = { ...process.env, TMPDIR: "./t", LAUNCH_FILM_CHROME: chrome, CHROME_PATH: "", LAUNCH_FILM_EASYBRANDKIT: "" };
    const cli = path.join(__dirname, "..", "bin", "launch-film.js");
    for (const [args, said] of [[["render", "film.json"], /Chrome stopped \(exit 3\)/], [["plan", "http://127.0.0.1:9/", "--out", "film", "--easybrandkit", kit], /easybrandkit failed \(exit 1\)/]]) {
      // In a folder this short a plan gives easybrandkit one of its own in it.
      if (bytes === 26 && args[0] !== "render") continue;
      const label = `${args[0]}, ${bytes} bytes`;
      fs.rmSync(seen, { force: true });
      const r = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8", timeout: 60_000, env });
      assert.equal(r.status, 1, r.stderr);
      assert.match(r.stderr, said, label);
      const [temp, folder, is] = fs.readFileSync(seen, "utf8").split("\n");
      assert.equal(temp, args[0] !== "render" ? path.join(dir, "t") : bytes > 26 ? "." : folder, label);
      assert.ok(path.isAbsolute(folder) && folder.startsWith(dir), folder);
      assert.equal(is, "there", label);
      assert.deepEqual(fs.readdirSync(path.join(dir, "t")), [], label);
    }
  }
});

test("a plan and stills run under a temp folder given from the folder they start in, as TMPDIR=./tmp, in a folder of 130 bytes too, and under a whole one of 200 bytes", { skip: (process.platform !== "linux" && "the stand-ins are Linux's") || (!findChrome() && "Chrome not found") || (!available() && "ffmpeg not found") || noChromeHere, timeout: 240_000 }, () => {
  const acme = path.join(__dirname, "fixtures", "acme");
  const cli = path.join(__dirname, "..", "bin", "launch-film.js");
  for (const [dir, TMPDIR] of [[fs.realpathSync.native(tmp()), "./tmp"], [longFolder(fs.realpathSync.native(tmp()), 130), "./tmp"], [fs.realpathSync.native(tmp()), longFolder(tmp(), 200)]]) {
    const temp = path.resolve(dir, TMPDIR);
    fs.mkdirSync(temp, { recursive: true });
    const kit = path.join(dir, "easybrandkit.js");
    fs.writeFileSync(kit, `${EASYBRANDKIT_START}const fs = require("fs");
const made = fs.mkdtempSync(process.env.TMPDIR + "/kit-");
fs.cpSync(${JSON.stringify(acme)}, out, { recursive: true });
fs.rmdirSync(made);
`);
    const env = { ...process.env, TMPDIR, LAUNCH_FILM_EASYBRANDKIT: "" };
    const plan = spawnSync(process.execPath, [cli, "plan", "http://127.0.0.1:9/", "--out", "film", "--words", path.join(acme, "words.json"), "--easybrandkit", "./easybrandkit.js"], { cwd: dir, encoding: "utf8", timeout: 60_000, env });
    assert.equal(plan.status, 0, plan.stderr);
    const stills = spawnSync(process.execPath, [cli, "stills", "film/film.json", "--for", "og"], { cwd: dir, encoding: "utf8", timeout: 170_000, env });
    assert.equal(stills.status, 0, stills.stderr);
    assert.ok(fs.statSync(path.join(dir, "film", "stills", "og.png")).size > 0);
    assert.deepEqual(fs.readdirSync(temp), [], TMPDIR);
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name !== "tmp").sort(), ["easybrandkit.js", "film"]);
  }
});

// Chrome hides each piece of memory it shares in its temp folder for a moment
// (.com.google.Chrome.XXXXXX), beside the folder of its socket: one killed
// right then has no time to take the name away. So all of it is in the
// profile, which goes with it. Up to 0.4.3 the browser that renders made it
// in the run's own temp folder, as did one that reads a site from a folder of
// 45 to 62 bytes. The Chrome this ends is the one it started, told by its
// profile.
test("all a Chrome of launch-film's makes for a moment is in its profile, which goes with it, so one that is killed leaves nothing in the temp folder, in the browser that renders and in the one that reads a site, whatever the folder's path takes", { skip: ((!findChrome() && "Chrome not found") || (process.platform !== "linux" && "reads /proc, and elsewhere Chrome makes it in the temp folder")) || noChromeHere, timeout: 120_000 }, async () => {
  const saved = process.env.TMPDIR;
  for (const [bytes, network] of [[28, false], [50, false], [50, true], [130, false]]) {
    const temp = longFolder(shortTmp(), bytes);
    process.env.TMPDIR = temp;
    const label = `${bytes} bytes, network ${network}`;
    try {
      const browser = await launch({ W: 400, H: 300, network });
      const page = await browser.page();
      const [profile, ...more] = fs.readdirSync(temp).filter((name) => !name.startsWith("launch-film-bin-"));
      assert.match(profile, new RegExp(`^(?:launch-film-chrome|lf)-${process.pid}-\\w{6}$`), label);
      assert.deepEqual(more, [], label);
      const at = path.join(temp, profile);
      const main = fs.readdirSync("/proc").filter((name) => /^\d+$/.test(name)).find((name) => {
        try {
          const line = fs.readFileSync(`/proc/${name}/cmdline`, "latin1");
          return line.includes(`--user-data-dir=${at}`) && !line.includes("--type=");
        } catch {
          return false;
        }
      });
      const waiting = page.call("Runtime.evaluate", { expression: "new Promise(() => {})", awaitPromise: true });
      process.kill(Number(main), "SIGKILL");
      await assert.rejects(waiting, /SIGKILL/, label);
      browser.close();
      for (let i = 0; i < 200 && fs.existsSync(at); i++) await new Promise((resolve) => setTimeout(resolve, 20));
      assert.deepEqual(fs.readdirSync(temp).filter((name) => !name.startsWith("launch-film-bin-")), [], label);
    } finally {
      if (saved === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = saved;
    }
  }
});

// Chrome is found in PATH's absolute folders alone (program.js), and a name
// alone in LAUNCH_FILM_CHROME or CHROME_PATH is looked up there the same
// way: a google-chrome in the folder the run started in, which ".", an
// empty entry and a relative one of PATH stand for, is never the one. Up to
// 0.3.5 PATH's entries were read from that folder, and a name alone in a
// setting was taken as a file there, then started by that name, which the
// system looked up again.
test("the Chrome found on PATH, and the one a name alone in a setting names, is in PATH's absolute folders, never in the folder the run started in", { skip: process.platform !== "linux" && "macOS and Windows have places of their own for Chrome" }, () => {
  const start = fs.realpathSync.native(tmp());
  const real = fs.realpathSync.native(tmp());
  fs.mkdirSync(path.join(start, "rel"));
  for (const at of [start, path.join(start, "rel"), real]) fs.writeFileSync(path.join(at, "google-chrome"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const cases = [];
  for (const PATH of [`.:${real}`, `:${real}`, `rel:${real}`, `${real}:.`]) {
    cases.push([PATH, "", ""]);
    cases.push([PATH, "google-chrome", ""]);
    cases.push([PATH, "", "google-chrome"]);
  }
  const r = spawnSync(process.execPath, ["-e", `const { findChrome } = require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))});
process.stdout.write(JSON.stringify(JSON.parse(process.argv[1]).map(([PATH, own, chromePath]) => {
  Object.assign(process.env, { PATH, LAUNCH_FILM_CHROME: own, CHROME_PATH: chromePath });
  return findChrome();
})));`, JSON.stringify(cases)], { cwd: start, encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  const found = JSON.parse(r.stdout);
  for (const [i, [PATH, own, chromePath]] of cases.entries()) assert.equal(found[i], path.join(real, "google-chrome"), `PATH ${PATH}, LAUNCH_FILM_CHROME ${own}, CHROME_PATH ${chromePath}`);
});

test("the path of the bus Chrome is given is written as a bus address holds it", () => {
  // Every byte but a letter, a digit and -_/.\* as %xx, so a comma, a
  // semicolon or an equals sign in a temp folder's path is not read as part
  // of the address's own syntax.
  assert.equal(busPath("/tmp/a b,c;d=é%/x-y_z.1*"), "/tmp/a%20b%2cc%3bd%3d%c3%a9%25/x-y_z.1*");
  assert.equal(busPath("/home/u/.kt/launch-film-chrome-12-AbC123/no-bus"), "/home/u/.kt/launch-film-chrome-12-AbC123/no-bus");
});

// Chrome prints a line for each call to the bus it was kept from, at every
// start: what is told of a Chrome that stops is what it said past them.
test("Chrome's lines about the bus it was kept from are passed over when it stops", { skip: (process.platform === "win32" && "the stand-in Chrome is a shell script") || noChromeHere }, () => {
  const dir = tmp();
  const chrome = path.join(dir, "chrome");
  const bus = "[3576670:3576879:1111/085053.785861:ERROR:dbus/bus.cc:405] Failed to connect to the bus: Failed to connect to socket /tmp/p/no-bus: No such file or directory";
  const proxy = "[3576670:3576670:1111/085053.972419:ERROR:dbus/object_proxy.cc:572] Failed to call method: org.freedesktop.DBus.NameHasOwner: object_path= /org/freedesktop/DBus: unknown error type: ";
  fs.writeFileSync(chrome, `#!/bin/sh
cat >&2 <<'EOF'
${bus}
${proxy}
[3576670:3576670:1111/085054.000001:ERROR:chrome/browser/ui/startup.cc:12] Cannot open the profile
${bus}
${proxy}
EOF
exit 21
`, { mode: 0o755 });
  const r = spawnSync(process.execPath, ["-e", `require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))}).launch({ W: 320, H: 240 }).then(() => console.log("started"), (err) => console.log(err.message))`],
    { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_CHROME: chrome, TMPDIR: tmp() } });
  assert.equal(r.stdout, "Chrome stopped (exit 21): [3576670:3576670:1111/085054.000001:ERROR:chrome/browser/ui/startup.cc:12] Cannot open the profile\n", r.stderr);
});

// A program that Chrome, or the script that starts it, left running holds
// Chrome's stderr open: its last line, one with no line feed among them, is
// told a second after Chrome ended, however busy launch-film is as it ends.
test("why Chrome stopped is told though a program left running holds its stderr: a last line with no line feed, and one that comes while launch-film is busy", { skip: (process.platform === "win32" && "the stand-in Chrome is a shell script") || noChromeHere, timeout: 180_000 }, async () => {
  const module = JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"));
  for (const [what, code, make] of [
    ["no line feed", 3, (dir) => ({ left: path.join(dir, "left.pid"), leaves: `sleep 600 &\nprintf %s $! > ${sh(path.join(dir, "part"))}\nmv ${sh(path.join(dir, "part"))} ${sh(path.join(dir, "left.pid"))}\nprintf 'starting\\ncannot open display' >&2`, busy: "", said: "starting | cannot open display" })],
    ["busy", 4, (dir) => ({ ...lateWords(dir, "the disk is full"), said: "the disk is full" })],
  ]) {
    const dir = tmp();
    const { left, leaves, busy, said } = make(dir);
    const chrome = path.join(dir, "chrome");
    fs.writeFileSync(chrome, `#!/bin/sh\n${leaves}\nexit ${code}\n`, { mode: 0o755 });
    const r = spawnSync(process.execPath, ["-e", `require(${module}).launch({ W: 320, H: 240 }).then(() => console.log("started"), (err) => console.log(err.message));\n${busy}`],
      { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_CHROME: chrome, TMPDIR: tmp() } });
    end(await pidIn(left));
    assert.equal(r.stdout, `Chrome stopped (exit ${code}): ${said}\n`, `${what}: ${r.stderr}`);
  }
});

test("a page file Chrome refuses fails the page at once, with Chrome's words", { skip: (process.platform === "win32" && "the stand-in Chrome is a script") || noChromeHere }, async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><html><body></body></html>");
  const saved = process.env.LAUNCH_FILM_CHROME;
  process.env.LAUNCH_FILM_CHROME = refusingChrome();
  try {
    const browser = await launch({ W: 400, H: 300 });
    try {
      const started = Date.now();
      await assert.rejects(openPage(browser, dir, { W: 400, H: 300 }), { message: "Chrome did not take the page's index.html: Invalid parameters" });
      assert.ok(Date.now() - started < 20_000, `it took ${Date.now() - started} ms`);
    } finally {
      browser.close();
    }
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_CHROME;
    else process.env.LAUNCH_FILM_CHROME = saved;
  }
});

// PATH reads a ":" as the end of a folder: a stand-ins' folder in a temp
// folder whose path holds one was split, and Chrome ran what came after it.
test("no Chrome starts where the temp folder's path holds a colon, and a render and a plan say so before any work", { skip: process.platform !== "linux" && "the stand-ins are Linux's" }, () => {
  const temp = path.join(tmp(), "a:b");
  fs.mkdirSync(temp);
  const said = `launch-film cannot put its stand-ins for xdg-open, which keep a page from starting a program of the machine's, first on Chrome's PATH from the temp folder ${temp}, ` +
    'as PATH reads the ":" in its path as the end of a folder: set TMPDIR to a folder whose path has no ":"\n';
  const chrome = path.join(tmp(), "chrome");
  fs.writeFileSync(chrome, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const cli = (...args) => spawnSync(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: temp, LAUNCH_FILM_CHROME: chrome } });
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ look: "launch", clips: [{ kind: "scene", seconds: 3, scene: { type: "headline", title: "A title" } }] }));
  const render = cli("render", path.join(dir, "film.json"));
  assert.equal(render.status, 1, render.stderr);
  assert.equal(render.stderr, said);
  assert.deepEqual(fs.readdirSync(dir), ["film.json"]);
  const out = path.join(tmp(), "film");
  // An easybrandkit is given by the path of a file that is there.
  const easybrandkit = path.join(tmp(), "easybrandkit.js");
  fs.writeFileSync(easybrandkit, "process.exit(1);\n");
  const plan = cli("plan", "https://acme-notes.example", "--out", out, "--easybrandkit", easybrandkit);
  assert.equal(plan.status, 1, plan.stderr);
  assert.equal(plan.stderr, said);
  assert.ok(!fs.existsSync(out));
  assert.deepEqual(fs.readdirSync(temp), []);
});

// A TMPDIR can name a folder that is not there, a file, or a folder this user
// may not write in. A run that needs the temp folder ended there in Node's
// words, which name a folder of launch-film's that was never made: "ENOENT:
// no such file or directory, mkdtemp '/x/launch-film-bin-1234-XXXXXX'".
test("a temp folder that is not there, that is a file or that takes no folder of the user's is told as that, with what to do, by a render, stills, a plan and doctor, before any work", { skip: process.platform === "win32" && "the temp folder is Windows's own" }, () => {
  const base = fs.realpathSync.native(tmp());
  const film = path.join(base, "film.json");
  fs.writeFileSync(film, JSON.stringify({ look: "launch", clips: [{ kind: "scene", seconds: 3, scene: { type: "headline", title: "A title" } }] }));
  const chrome = path.join(base, "chrome");
  fs.writeFileSync(chrome, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const easybrandkit = path.join(base, "easybrandkit.js");
  fs.writeFileSync(easybrandkit, "process.exit(1);\n");
  fs.writeFileSync(path.join(base, "file"), "");
  fs.mkdirSync(path.join(base, "shut"), { mode: 0o555 });
  const there = fs.readdirSync(base);
  for (const [name, why] of [
    ["none", "no such file or directory (ENOENT)"],
    ["file", "not a directory (ENOTDIR)"],
    ...(process.getuid() === 0 ? [] : [["shut", "permission denied (EACCES)"]]),
  ]) {
    const temp = path.join(base, name);
    const said = `launch-film cannot make a folder in the temp folder ${temp}: ${why}. Set TMPDIR to a folder that is there and that you may write in`;
    const cli = (...args) => spawnSync(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: temp, LAUNCH_FILM_CHROME: chrome } });
    for (const args of [["render", film, "--output", path.join(base, "film.mp4")], ["stills", film], ["plan", "https://acme-notes.example", "--out", path.join(base, "plan"), "--easybrandkit", easybrandkit]]) {
      const r = cli(...args);
      assert.deepEqual([r.status, r.stderr], [1, `${said}\n`], `${args[0]} with ${name}`);
    }
    assert.match(cli("doctor").stdout, new RegExp(`^chrome {2}${said.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"), name);
  }
  assert.deepEqual(fs.readdirSync(base), there);
});

// What Chrome makes in a temp folder has to stay within the 4095 bytes a path
// may have (chrome.js, TEMP_MOST): under one of 4009 bytes a file fetched
// there could not be removed again, and the profile stayed, and under one of
// 4024 Google Chrome 155 stopped with SIGTRAP as it started. Up to 0.3.5 a
// temp folder of more than 66 bytes was refused, as too long for the socket
// Chrome makes there. A letter outside ASCII takes two bytes or more, so a
// path of fewer characters can be too long.
test("no Chrome starts where the temp folder's path leaves Chrome's own no room, past 3748 bytes, and a render and doctor say so before any work", { skip: process.platform !== "linux" && "the stand-ins are Linux's" }, () => {
  const temp = longFolder(shortTmp(), 3749);
  const said = `launch-film cannot start Chrome from the temp folder ${temp.slice(0, 150)}...${temp.slice(-140)}, as the paths Chrome makes there could be longer than the 4095 bytes a path may have: ` +
    "set TMPDIR to a folder whose path takes at most 3748 bytes (this one takes 3749, and a letter outside ASCII takes two or more)";
  const chrome = path.join(tmp(), "chrome");
  fs.writeFileSync(chrome, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const cli = (TMPDIR, ...args) => spawnSync(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR, LAUNCH_FILM_CHROME: chrome } });
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ look: "launch", clips: [{ kind: "scene", seconds: 3, scene: { type: "headline", title: "A title" } }] }));
  const render = cli(temp, "render", path.join(dir, "film.json"));
  assert.equal(render.status, 1, render.stderr);
  assert.equal(render.stderr, `${said}\n`);
  assert.deepEqual(fs.readdirSync(dir), ["film.json"]);
  const doctor = cli(temp, "doctor");
  assert.equal(doctor.status, 1, doctor.stdout + doctor.stderr);
  assert.match(doctor.stdout, new RegExp(`^chrome  ${escape(said)}$`, "m"));
  assert.deepEqual(fs.readdirSync(temp), []);
  // A byte less, and the stand-ins that every Chrome starts with are made
  // there.
  const fits = longFolder(shortTmp(), 3748);
  const r = spawnSync(process.execPath, ["-e", `console.log(require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))}).standIns())`], { encoding: "utf8", env: { ...process.env, TMPDIR: fits } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`^${escape(fits)}/launch-film-bin-\\d+-\\w+\n$`));
  assert.deepEqual(fs.readdirSync(fits), []);
  // 3748 characters, one of them a letter outside ASCII, are 3749 bytes.
  const letter = path.join(longFolder(shortTmp(), 3744), "ab\u00e9");
  fs.mkdirSync(letter);
  assert.deepEqual([letter.length, Buffer.byteLength(letter)], [3748, 3749]);
  const refused = cli(letter, "render", path.join(dir, "film.json"));
  assert.equal(refused.status, 1, refused.stderr);
  assert.match(refused.stderr, /: set TMPDIR to a folder whose path takes at most 3748 bytes \(this one takes 3749, and a letter outside ASCII takes two or more\)\n$/);
  assert.deepEqual(fs.readdirSync(letter), []);
});

// Each stand-in is a link to itself, which the system will not run, and
// each is tried by its path before any Chrome starts: one that the system
// ran, where it should refuse to, would keep no page from starting a program
// of the machine's, so no Chrome starts then.
test("no Chrome starts where the system would run a stand-in for xdg-open and the like, and a render says so before any work", { skip: (process.platform !== "linux" && "the stand-ins are Linux's") || noChromeHere }, () => {
  const stub = path.join(tmp(), "runs.js");
  fs.writeFileSync(stub, `const cp = require("child_process");
const real = cp.spawnSync;
cp.spawnSync = (file, args, opts = {}) => {
  if (!/\\/launch-film-bin-[^/]+\\/xdg-open$/.test(String(file))) return real(file, args, opts);
  return { status: 0, signal: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) };
};
`);
  const chrome = path.join(tmp(), "chrome");
  fs.writeFileSync(chrome, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ look: "launch", clips: [{ kind: "scene", seconds: 3, scene: { type: "headline", title: "A title" } }] }));
  const temp = tmp();
  const r = spawnSync(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "render", path.join(dir, "film.json")],
    { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: temp, LAUNCH_FILM_CHROME: chrome, NODE_OPTIONS: preload(stub) } });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, new RegExp(`^launch-film could not make its stand-ins for xdg-open in ${escape(temp)}/launch-film-bin-\\d+-\\w+ \\(the system ran xdg-open there, where it should refuse to\\), which keep a page from starting a program of the machine's: set TMPDIR to a folder on another disk\\n$`));
  assert.deepEqual(fs.readdirSync(dir), ["film.json"]);
  assert.deepEqual(fs.readdirSync(temp), []);
});

// A temp folder on a disk mounted noexec holds the stand-ins as well: the
// system meets a link to itself before it looks at the mount. The scripts
// they were could not run there, and the system went on to the real
// xdg-open past them, so no Chrome started from such a folder.
test("the stand-ins stop the search for xdg-open and the like on a temp folder mounted noexec too, and Chrome starts from it", { skip: (process.platform !== "linux" && "the stand-ins are Linux's") || noChromeHere || (spawnSync("unshare", ["-rm", "true"]).status !== 0 && "unshare -rm cannot make a mount namespace here") }, () => {
  const mount = tmp();
  // A Chrome of the test's own, so the one this machine may not have is not
  // needed: it notes it was started, and fails.
  const started = path.join(tmp(), "started");
  const chrome = path.join(tmp(), "chrome");
  fs.writeFileSync(chrome, `#!/bin/sh\n: > ${sh(started)}\nexit 1\n`, { mode: 0o755 });
  // Programs of the test's own by the stand-ins' names, after them on PATH:
  // one that ran would note it.
  const mine = tmp();
  const ran = path.join(tmp(), "ran");
  // The names Chrome and xdg-open's scripts start, named here and not read
  // from chrome.js, so one its stand-ins leave out fails here.
  const OPENERS = ["xdg-open", "xdg-email", "x-www-browser", "www-browser", "sensible-browser", "xdg-settings", "xdg-mime"];
  for (const name of OPENERS) fs.writeFileSync(path.join(mine, name), `#!/bin/sh\necho ${name} >> ${sh(ran)}\n`, { mode: 0o755 });
  const inside = (...args) => spawnSync("unshare", ["-rm", "sh", "-c", `mount -t tmpfs -o noexec,size=1m none ${sh(mount)} && exec "$@"`, "sh", process.execPath, ...args],
    { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: mount, LAUNCH_FILM_CHROME: chrome } });
  // Each name started through PATH with the stand-ins first, by env, whose
  // execvp is the system's as Chrome's is: it ends at the stand-in, 126.
  const tried = inside("-e", `const c = require(${JSON.stringify(path.join(__dirname, "..", "src", "chrome.js"))}); const dir = c.standIns();
const { spawnSync } = require("child_process");
console.log(${JSON.stringify(OPENERS)}.map((name) => spawnSync("env", [name, "mailto:hello@acme-notes.example"], { env: { PATH: [dir, ${JSON.stringify(mine)}, process.env.PATH].join(":") } }).status).join(" "));`);
  assert.equal(tried.stdout, `${OPENERS.map(() => "126").join(" ")}\n`, tried.stderr);
  assert.ok(!fs.existsSync(ran), fs.existsSync(ran) ? fs.readFileSync(ran, "utf8") : "");
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify({ look: "launch", clips: [{ kind: "scene", seconds: 3, scene: { type: "headline", title: "A title" } }] }));
  const render = inside(path.join(__dirname, "..", "bin", "launch-film.js"), "render", path.join(dir, "film.json"));
  assert.equal(render.status, 1, render.stderr);
  assert.doesNotMatch(render.stderr, /stand-in/);
  assert.ok(fs.existsSync(started), `no Chrome was started: ${render.stderr}`);
  assert.deepEqual(fs.readdirSync(dir), ["film.json"]);
});

// On Linux, Chrome's crash handler keeps its database in the config folder
// of the user's own browser of its kind (~/.config/google-chrome/Crash
// Reports), whatever profile it is given, --disable-breakpad or not, and a
// Chrome that crashed left a report there with its memory and its command
// line, which nothing removed.
test("a Chrome of launch-film's that crashes leaves its crash report in its profile, which goes with it, and nothing in the user's own config folder, in the browser that renders and in the one that reads a site", { skip: (process.platform !== "linux" && "CHROME_CONFIG_HOME is Linux's") || (!findChrome() && "Chrome not found") || noChromeHere, timeout: 120_000 }, async (t) => {
  const home = tmp();
  // A program standing in for Chrome that keeps the profile it is given.
  const kept = path.join(tmp(), "profiles");
  const stand = path.join(tmp(), "chrome");
  fs.writeFileSync(stand, `#!/bin/sh\nfor a in "$@"; do case "$a" in --user-data-dir=*) printf '%s\\n' "\${a#--user-data-dir=}" >> ${sh(kept)};; esac; done\nexec ${sh(findChrome())} "$@"\n`, { mode: 0o755 });
  const saved = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, LAUNCH_FILM_CHROME: process.env.LAUNCH_FILM_CHROME };
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.LAUNCH_FILM_CHROME = stand;
  process.env.HOME = home;
  delete process.env.XDG_CONFIG_HOME;
  const files = (dir) => {
    try {
      return fs.readdirSync(dir, { recursive: true }).map(String);
    } catch {
      return [];
    }
  };
  const dumps = (dir) => files(dir).filter((file) => file.endsWith(".dmp"));
  // The processes that name a folder, as the crash handler names its
  // database's.
  const naming = (dir) => fs.readdirSync("/proc").filter((name) => /^\d+$/.test(name)).filter((name) => {
    try {
      return fs.readFileSync(`/proc/${name}/cmdline`, "utf8").includes(dir);
    } catch {
      return false;
    }
  });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (const network of [false, true]) {
    const browser = await launch({ W: 400, H: 300, network });
    // Closed whatever becomes of the checks, so that none leaves it running.
    let profile;
    let found = [];
    try {
      profile = fs.readFileSync(kept, "utf8").trim().split("\n").pop();
      await browser.send("Browser.crash").catch(() => {});
      // The crash handler writes the report once the browser has gone, and
      // ends on its own.
      for (let i = 0; i < 150 && !found.length; i++) {
        await wait(100);
        found = [...dumps(profile), ...dumps(home)];
      }
      for (let i = 0; i < 100 && naming(profile).length; i++) await wait(100);
    } finally {
      browser.close();
    }
    for (let i = 0; i < 100 && fs.existsSync(profile); i++) await wait(100);
    assert.ok(!fs.existsSync(profile), `network ${network}: the profile is still there`);
    assert.deepEqual(files(home).filter((file) => /Crash Reports|google-chrome|chromium/.test(file)), [], `network ${network}`);
    if (!found.length) return t.skip("this Chrome writes no crash report");
  }
});
