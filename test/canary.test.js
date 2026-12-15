"use strict";
// The proof by canary of the owner's rule of 2026-11-23 (I9 of the
// injection plan): every way launch-film starts, through --params -,
// --params-once and --params, as SKILL.md runs it through npx, and as it
// starts easybrandkit, runs with a canary in every value from outside, the
// site's address, its page, the folders, the film, the files film.json and
// brand.json name, the cues, the word for icons, while every process this
// user may see is read every 50 ms and a preload notes every program a node
// process of the runs starts, as /proc read every 50 ms can miss one that
// ends sooner. No process may hold the canary on its command line or in
// its environment, but as a whole path on the command line of ffmpeg or
// ffprobe, which take files by their paths (I3's one exception), the folder
// a run writes in among them, as makersmcp names it from a site's host on
// makersmcp.com (D7 of the I2 design). The canary is never put in TMPDIR,
// CHROME_PATH or the path of easybrandkit's script, which the user sets as
// a folder or a program to run, and so names on a command line. The page
// goes to mailto: and to a scheme of the canary's as it loads, and strace
// shows every exec of a stand-in Chrome tries for them end with ELOOP, so
// no program starts with them (D6). The outputs hold the canary only where
// launch-film writes the user's text as data.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { tmp, preload, noChromeHere, tooLongForChrome } = require("./tmp");
const { findChrome } = require("../src/chrome");
const { available, FFMPEG } = require("../src/ffmpeg");

const root = path.join(__dirname, "..");
const CLI = path.join(root, "bin", "launch-film.js");
const fixture = path.join(__dirname, "fixtures", "acme");

// Every 50 ms, the command line and the environment of every process on the
// machine this user may read: where one holds the canary, its pid, its
// program and which argument, whether that argument is a whole path, or
// which variable holds it, never their text.
function watcher(canary) {
  const seen = new Map();
  const look = () => {
    let pids = [];
    try {
      pids = fs.readdirSync("/proc").filter((n) => /^\d+$/.test(n));
    } catch {
      return;
    }
    for (const pid of pids) {
      for (const what of ["cmdline", "environ"]) {
        let parts;
        try {
          parts = fs.readFileSync(`/proc/${pid}/${what}`, "latin1").split("\0");
        } catch {
          continue;
        }
        parts.forEach((part, i) => {
          if (!part.includes(canary)) return;
          let program = "a program gone";
          try {
            program = fs.readFileSync(`/proc/${pid}/comm`, "latin1").trim();
          } catch {
            // Ended since.
          }
          const hit = what === "cmdline" ? { pid, program, argument: i, whole: path.isAbsolute(part) && i > 0 } : { pid, program, variable: part.split("=")[0] };
          seen.set(JSON.stringify(hit), hit);
        });
      }
    }
  };
  look();
  const timer = setInterval(look, 50);
  return () => {
    clearInterval(timer);
    look();
    return [...seen.values()];
  };
}

// Loaded in each node process of a run through NODE_OPTIONS, as the test
// writes it to a file: each program started, through any of
// child_process's ways, as a line in the file CANARY_SPAWNS names, with its
// name and the arguments and variables that hold the canary in the file
// CANARY_WORDS names, as whether each is a whole path.
function canarySpawns() {
  const fs = require("node:fs");
  const path = require("node:path");
  const cp = require("node:child_process");
  const canary = fs.readFileSync(process.env.CANARY_WORDS, "utf8");
  for (const name of ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync", "fork"]) {
    const original = cp[name];
    cp[name] = function (file, ...rest) {
      const args = Array.isArray(rest[0]) ? rest[0] : [];
      const options = (Array.isArray(rest[0]) ? rest[1] : rest[0]) || {};
      const program = path.basename(String(file));
      const argv = [file, ...args].map(String).filter((a) => a.includes(canary)).map((a) => path.isAbsolute(a));
      const env = Object.entries(options.env || process.env).filter(([k, v]) => `${k}=${v}`.includes(canary)).map(([k]) => k);
      fs.appendFileSync(process.env.CANARY_SPAWNS, `${JSON.stringify({ name, program, argv, env })}\n`);
      return original.call(this, file, ...rest);
    };
  }
}

// The words of a string strace wrote, as C writes them.
const unescaped = (text) => text.replace(/\\(?:x([0-9a-f]{2})|([0-7]{1,3})|(.))/gi, (_, hex, oct, c) => (hex ? String.fromCharCode(parseInt(hex, 16)) : oct ? String.fromCharCode(parseInt(oct, 8)) : ({ n: "\n", t: "\t", r: "\r" }[c] || c)));
// The program and the arguments of an execve line of strace's.
function execOf(line) {
  const m = /execve(?:at)?\((?:\d+, )?"((?:[^"\\]|\\.)*)", \[(.*?)\](?:\.\.\.)?, /.exec(line);
  if (!m) return null;
  return { file: unescaped(m[1]), args: [...m[2].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((a) => unescaped(a[1])), loop: / = -1 ELOOP /.test(line), ok: / = 0$/.test(line.trim()) };
}

// A run of launch-film, not waited on, with the test's environment.
function run(argv, { input, env, cwd, command = null }) {
  return new Promise((resolve) => {
    const [program, ...args] = command ? [...command, process.execPath, CLI, ...argv] : [process.execPath, CLI, ...argv];
    const child = spawn(program, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (status, signal) => resolve({ status, signal, stdout, stderr }));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

const skip = (process.platform !== "linux" && "reads /proc") || (!findChrome() && "Chrome not found") || (!available() && "ffmpeg not found") || noChromeHere || tooLongForChrome;

test("the canary of I9: a plan, a render, frames, a check, stills and icons given through --params -, --params-once and --params, as SKILL.md runs one and with easybrandkit as a plan starts it, put a canary in every value from outside on no command line and in no environment but whole paths on ffmpeg's and ffprobe's, and the stand-ins start no program for the page's mailto: and its own scheme", { skip, timeout: 900_000 }, async (t) => {
  const canary = `zqL${process.pid}k${Date.now().toString(36)}`;
  const dir = tmp("canary-");
  const write = (name, value) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
    return file;
  };
  // A page with one heading, so launch-film's own Chrome reads its words,
  // which goes to mailto: and to a scheme of the canary's as it loads.
  const page = `<!doctype html><html lang="en"><head><title>Acme ${canary}</title></head><body><h1>Acme ${canary} notes</h1><p>Write once, ${canary}.</p>
<iframe src="mailto:${canary}@acme.example?subject=${canary}" style="width:1px;height:1px;border:0"></iframe>
<iframe src="${canary}:x" style="width:1px;height:1px;border:0"></iframe>
<script>setTimeout(() => (location.href = "mailto:top-${canary}@acme.example"), 300);</script></body></html>`;
  const server = http.createServer((req, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page)).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const site = `http://127.0.0.1:${server.address().port}/${canary}?q=${canary}`;
  // A kit with the canary in its files' names and its address, the page.
  const kit = path.join(dir, `kit-${canary}`);
  fs.cpSync(fixture, kit, { recursive: true });
  const brand = JSON.parse(fs.readFileSync(path.join(kit, "brand.json"), "utf8"));
  fs.renameSync(path.join(kit, "logo-header.png"), path.join(kit, `logo-${canary}.png`));
  fs.renameSync(path.join(kit, "screenshot-1.png"), path.join(kit, `screen-${canary}.png`));
  brand.logos[0].file = `logo-${canary}.png`;
  brand.screenshots[0].file = `screen-${canary}.png`;
  brand.url = site;
  fs.writeFileSync(path.join(kit, "brand.json"), JSON.stringify(brand));
  // An easybrandkit of the test's own, as launch-film runs one: it answers
  // its version, reads the parameters on stdin and makes the kit above.
  // A real one, 0.5.0 or newer, runs where LAUNCH_FILM_TEST_EASYBRANDKIT
  // names its script, its own browser reading the page.
  const real = process.env.LAUNCH_FILM_TEST_EASYBRANDKIT;
  const easybrandkit = real || write("programs/easybrandkit.js", `if (process.argv.includes("--version")) { console.log("0.5.0"); process.exit(0); }
const fs = require("fs"); const params = JSON.parse(fs.readFileSync(0, "utf8"));
fs.cpSync(${JSON.stringify(kit)}, params.out, { recursive: true });`);
  if (!real) t.diagnostic("LAUNCH_FILM_TEST_EASYBRANDKIT names no easybrandkit: a stand-in reads the parameters launch-film hands it");
  const words = write(`words-${canary}.json`, JSON.parse(fs.readFileSync(path.join(fixture, "words.json"), "utf8")));
  // A film.json of two short clips, its pictures named with the canary.
  const filmDir = path.join(dir, `film-${canary}`);
  fs.mkdirSync(filmDir);
  fs.copyFileSync(path.join(fixture, "screenshot-1.png"), path.join(filmDir, `shot-${canary}.png`));
  fs.cpSync(kit, path.join(filmDir, "brand"), { recursive: true });
  const film = write(`film-${canary}/film.json`, { brand: "brand/brand.json", look: "launch", music: false, sfx: false, clips: [
    { kind: "screen", seconds: 2, image: `shot-${canary}.png`, mode: "pan" },
    { kind: "logo", seconds: 2, logo: `brand/logo-${canary}.png`, site: `acme-${canary}.example` }] });
  const cues = write(`cues-${canary}.json`, { fps: 25, beats: [0, 25, 50, 75], bars: [0], hits: [50], frames: 100, bpm: 120 });
  const spawns = write("canary-spawns.log", "");
  const spawnsJs = write("canary-spawns.js", `"use strict";\n(${canarySpawns})();\n`);
  // The canary is never in TMPDIR, CHROME_PATH or easybrandkit's path.
  for (const value of [process.env.TMPDIR, process.env.CHROME_PATH, process.env.LAUNCH_FILM_CHROME, easybrandkit]) assert.ok(!String(value || "").includes(canary));
  const env = { ...process.env, CANARY_WORDS: write("canary-words.txt", canary), CANARY_SPAWNS: spawns, NODE_OPTIONS: preload(spawnsJs), MAKERSMCP_REFUSE_ADDRESSES: "" };
  const project = path.join(dir, "project");
  fs.mkdirSync(project);
  const out = (name) => path.join(dir, `${name}-${canary}`);
  // strace, where it is here, sees every exec the runs make, the ones that
  // fail at once among them, which no look at /proc is sure to see.
  const strace = spawnSync("strace", ["-V"], { encoding: "utf8" }).status === 0;
  if (!strace) t.diagnostic("no strace here: the execs Chrome tries are not traced");
  const traced = path.join(dir, "canary-strace.txt");
  const stop = watcher(canary);
  const runs = {};
  let seen;
  try {
    // A plan of the page, easybrandkit started as a plan starts it, through
    // --params -, one line as makersmcp writes it, under strace.
    runs.plan = await run(["--params", "-"], { cwd: dir, env, input: `${JSON.stringify({ command: "plan", url: site, out: out("plan"), easybrandkit })}\n`,
      command: strace ? ["strace", "-f", "-qq", "-s", "4096", "-e", "trace=execve,execveat", "-e", "signal=none", "-o", traced] : null });
    // A plan given the kit and the words, from a file it removes, and the
    // film in one go would plan the same: the render of the film.json above
    // from a file it keeps, its output named too.
    runs.given = await run(["--params-once", write("once-given.json", { command: "plan", url: site, brand: kit, words, out: out("given") })], { cwd: dir, env });
    runs.render = await run(["--params", write("kept-render.json", { command: "render", film, output: path.join(filmDir, `movie-${canary}.mp4`), jobs: 1 })], { cwd: dir, env });
    const movie = path.join(filmDir, `movie-${canary}.mp4`);
    runs.frames = await run(["--params", "-"], { cwd: dir, env, input: JSON.stringify({ command: "frames", film: movie, out: out("frames") }) });
    runs.check = await run(["--params-once", write("once-check.json", { command: "check", film: movie, out: out("check"), cues, cuts: [0, 2], lufs: -14, expect: "1920x1080@25", seconds: 4, allow: ["3-4"] })], { cwd: dir, env });
    runs.stills = await run(["--params", "-"], { cwd: dir, env, input: JSON.stringify({ command: "stills", source: film, for: ["og"] }) });
    runs.icons = await run(["--params", "-"], { cwd: dir, env, input: JSON.stringify({ command: "icons", word: `rocket${canary}` }) });
    // As SKILL.md has an assistant run one: its parameters in a new file of
    // its own, run from the user's project through npx, from the package as
    // npm packs it.
    const npm = spawnSync("npm", ["--version"], { encoding: "utf8" });
    if (npm.status === 0) {
      const work = fs.mkdtempSync(path.join(dir, "npx-"));
      const npmEnv = { ...env, npm_config_cache: path.join(work, "cache"), npm_config_update_notifier: "false", npm_config_audit: "false", npm_config_fund: "false" };
      const packed = spawnSync("npm", ["pack", "--pack-destination", work, "--silent"], { cwd: root, encoding: "utf8", timeout: 120_000, env: { ...npmEnv, NODE_OPTIONS: "" } });
      assert.equal(packed.status, 0, packed.stderr);
      const tarball = path.join(work, packed.stdout.trim().split("\n").pop());
      const job = path.join(project, "launch-film-job.json");
      fs.writeFileSync(job, JSON.stringify({ command: "check", film: movie, out: `checked-${canary}` }));
      runs.skill = await new Promise((resolve) => {
        const child = spawn("npx", ["--yes", "--offline", `--package=${tarball}`, "launch-film", "--params-once", job], { cwd: project, env: npmEnv, stdio: ["ignore", "pipe", "pipe"] });
        let stderr = "";
        child.stderr.on("data", (d) => (stderr += d));
        child.on("close", (status) => resolve({ status, stderr }));
      });
      assert.ok(!fs.existsSync(job), "the skill's file of parameters is still there");
    } else t.diagnostic("no npm here: the run as SKILL.md has it through npx is not tried");
  } finally {
    seen = stop();
  }
  for (const [name, r] of Object.entries(runs)) {
    // A plan of a page on this machine through a real easybrandkit ends
    // where easybrandkit refuses it; every other run ends well, check
    // passing or failing its film.
    if (name === "plan" && real) continue;
    assert.ok(r.status === 0 || (name === "check" && r.status === 1) || (name === "skill" && r.status === 1), `${name}: ${r.status} ${r.stderr}`);
  }
  assert.ok(fs.existsSync(path.join(filmDir, `movie-${canary}.mp4`)), runs.render.stderr);
  assert.ok(!fs.existsSync(path.join(dir, "once-given.json")) && !fs.existsSync(path.join(dir, "once-check.json")) && fs.existsSync(path.join(dir, "kept-render.json")));
  // No process held the canary but as a whole path on ffmpeg's or
  // ffprobe's command line: the film, its pictures and the folders a run
  // writes in, which ffmpeg takes by their paths.
  const media = /^(?:ffmpeg|ffprobe)$/;
  assert.deepEqual(seen.filter((hit) => !(media.test(hit.program) && hit.whole)), [], "a process held the canary");
  const started = fs.readFileSync(spawns, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  assert.ok(started.length >= 10, `${started.length} programs started`);
  const ffmpegs = [path.basename(FFMPEG), "ffprobe"];
  assert.deepEqual(started.filter((p) => p.env.length || (p.argv.length && !(ffmpegs.includes(p.program) && p.argv.every(Boolean)))), [], "a program was started with the canary");
  assert.ok(started.some((p) => ffmpegs.includes(p.program) && p.argv.length), "no ffmpeg was given a path with the canary: the test reached none");
  if (strace) {
    const execs = fs.readFileSync(traced, "utf8").split("\n").map(execOf).filter(Boolean);
    const holding = execs.filter((e) => [e.file, ...e.args].some((a) => a.includes(canary)));
    // Each exec Chrome tried for the page's addresses is a stand-in's, and
    // ends with ELOOP: no program started with them.
    const tries = holding.filter((e) => /\/(?:launch-film-bin-[^/]+|stand-ins)\/[^/]+$/.test(e.file));
    assert.ok(tries.length >= 1, "Chrome tried no stand-in with the page's address");
    t.diagnostic(`strace: ${tries.length} tries of a stand-in with the canary, each ELOOP; ${holding.length - tries.length} execs of ffmpeg or ffprobe with it in whole paths`);
    for (const e of tries) assert.ok(e.loop, `${path.basename(e.file)} ${e.args.slice(1).join(" ").replaceAll(canary, "<canary>")}`);
    // Every other exec that held it is ffmpeg's or ffprobe's, with whole
    // paths alone.
    for (const e of holding.filter((x) => !tries.includes(x))) {
      assert.ok(media.test(path.basename(e.file)) && e.args.filter((a) => a.includes(canary)).every((a) => path.isAbsolute(a)), `${path.basename(e.file)}: ${e.args.filter((a) => a.includes(canary)).map((a) => a.replaceAll(canary, "<canary>")).join(" ")}`);
    }
    // And no program started for those addresses past the stand-ins.
    assert.deepEqual(execs.filter((e) => e.ok && /(?:^|\/)(?:xdg-open|xdg-email|xdg-settings|xdg-mime|x-www-browser|www-browser|sensible-browser|gio)$/.test(e.file)).map((e) => e.file), []);
  }
  // The outputs hold it only where launch-film writes the user's text as
  // data: the plan's film.json and words.json, the kit it copied, a
  // render's timeline, a check's report and stills' STILLS.md; no picture,
  // no film, no file a run left in the temp folder.
  const holders = [];
  for (const name of fs.readdirSync(dir, { recursive: true })) {
    const at = path.join(dir, name);
    let stat;
    try {
      stat = fs.lstatSync(at);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.size > 64 * 1048576) continue;
    if (fs.readFileSync(at).includes(canary)) holders.push(name);
  }
  const ours = /^(?:canary-[^/]+|kept-render\.json|words-[^/]+\.json|cues-[^/]+\.json|kit-[^/]+\/brand\.json|film-[^/]+\/(?:film\.json|brand\/brand\.json)|programs\/easybrandkit\.js)$/;
  const data = /(?:^|\/)(?:film\.json|words\.json|brand\.json|BRAND\.md|FACTS\.md|facts\.json|film\.timeline\.json|movie-[^/]+\.timeline\.json|CHECK\.md|check\.json|STILLS\.md)$/;
  assert.deepEqual(holders.filter((name) => !ours.test(name) && !data.test(name)), [], "a file holds the canary that is no text launch-film writes as data");
  assert.ok(holders.some((name) => /^given-[^/]+\/film\.json$/.test(name)), holders.join(", "));
  assert.ok(holders.some((name) => /^check-[^/]+\/CHECK\.md$/.test(name)), holders.join(", "));
});
