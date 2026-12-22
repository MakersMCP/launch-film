"use strict";
// An ffmpeg, ffprobe or Chrome that cannot be started stops a command before
// any work, with one line that names the variable or the PATH entry that gave
// it, what is wrong with it and how to point to one that works, and leaves no
// folder and nothing in the temp folder. Before, such a run said the video
// could not be read, gave the system's own words (spawn /opt/ffmpeg EACCES),
// or stopped at its first clip.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { tmp, preload, sh, noChromeHere, EASYBRANDKIT_START } = require("./tmp");
const { makeCases, onPath } = require("./programs-cases");

const root = path.join(__dirname, "..");
const ffmpeg = onPath(process.env.LAUNCH_FILM_FFMPEG || "ffmpeg");
const ffprobe = onPath(process.env.LAUNCH_FILM_FFPROBE || "ffprobe");
const skip = process.platform !== "linux" ? "the cases are Linux's" : !ffmpeg || !ffprobe ? "ffmpeg not found" : false;
const asUser = skip || (process.getuid() === 0 && "root may run what others may not");

const INSTALL = "brew install ffmpeg, sudo apt install ffmpeg or winget install ffmpeg";
const LEAD = { ffmpeg: "launch-film needs ffmpeg, and ", ffprobe: "launch-film needs ffprobe, and ", chrome: "launch-film needs Chrome, and " };
const VARIABLE = { ffmpeg: "LAUNCH_FILM_FFMPEG", ffprobe: "LAUNCH_FILM_FFPROBE", chrome: "LAUNCH_FILM_CHROME" };
const SET = {
  ffmpeg: `Set LAUNCH_FILM_FFMPEG to an ffmpeg 4.4 or newer, or unset it and install one (${INSTALL}).`,
  ffprobe: `Set LAUNCH_FILM_FFPROBE to the ffprobe of an ffmpeg 4.4 or newer, or unset it and install ffmpeg, which comes with one (${INSTALL}).`,
  chrome: "Set LAUNCH_FILM_CHROME to the Chrome program itself, or unset it and install Google Chrome or Chromium.",
};
const INSTALL_ONE = {
  ffmpeg: `Install ffmpeg 4.4 or newer (${INSTALL}), or set LAUNCH_FILM_FFMPEG to one.`,
  ffprobe: `Install ffmpeg 4.4 or newer, which comes with ffprobe (${INSTALL}), or set LAUNCH_FILM_FFPROBE to one.`,
};

// A film for check and frames, and a film.json for render and stills; none
// of them is read.
let base = null;
function where() {
  if (base) return base;
  const dir = tmp();
  const film = path.join(dir, "film.mp4");
  const made = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=25:d=1", "-pix_fmt", "yuv420p", film], { encoding: "utf8", timeout: 30_000 });
  assert.equal(made.status, 0, made.stderr);
  const folder = path.join(dir, "film");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "film.json"), JSON.stringify({ look: "launch", clips: [{ kind: "scene", seconds: 3, scene: { type: "headline", title: "A title" } }] }));
  base = { dir, film, folder, cases: makeCases(path.join(dir, "cases")) };
  return base;
}

// Runs a command that needs `program` with `env`: check for ffmpeg and
// ffprobe, render for Chrome. Returns what it said, and whether it made its
// folder or left anything in its temp folder.
function run(program, env) {
  const { dir, film, folder } = where();
  const temp = tmp();
  const out = path.join(dir, `out-${path.basename(temp)}`);
  const args = program === "chrome" ? ["render", path.join(folder, "film.json")] : ["check", film, "--out", out];
  const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: temp, ...env } });
  return { ...r, made: fs.existsSync(out) || fs.readdirSync(folder).join(",") !== "film.json", left: fs.readdirSync(temp) };
}

function refused(r, said, name) {
  assert.equal(r.status, 1, `${name}: ${r.stderr}`);
  if (said instanceof RegExp) assert.match(r.stderr, said, name);
  else assert.equal(r.stderr, `${said.startsWith("launch-film ") ? "" : "launch-film: "}${said}\n`, name);
  assert.ok(!r.made, `${name}: a folder was made`);
  assert.deepEqual(r.left, [], `${name}: left in the temp folder`);
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Each case, by its name, given by the variable of each program.
const NAMES = ["nothing there", "a folder", "a link to a folder", "a link to nothing", "a loop of links", "a path through a file", "a file without the execute bit",
  "execute bits for other users only", "in a folder this user may not enter", "an empty file", "a text file with no #! line", "a script whose #! program is not there",
  "a script whose #! program is a folder", "a script whose #! program may not be run", "a script whose env program is not on PATH", "a Windows program", "a macOS program",
  "a program for another processor", "a program whose loader is missing", "a program that needs a library that is missing", "ffprobe in ffmpeg's place", "ffmpeg in ffprobe's place"];
for (const name of NAMES) {
  test(`an ffmpeg, ffprobe or Chrome that is ${name} is refused before any work, with what is wrong with it`, { skip: asUser }, (t) => {
    const c = where().cases.find((k) => k.name === name);
    if (!c) return t.skip("this machine's ffmpeg is no program to make it from");
    if (c.before) c.before();
    try {
      for (const program of ["ffmpeg", "ffprobe", "chrome"].filter((p) => !c.only || c.only === p)) {
        const r = run(program, { [VARIABLE[program]]: c.file });
        // A Chrome that has to be run to tell what is wrong with it is run
        // once launch-film has made its stand-ins, which it does not do in
        // a temp folder whose path holds a colon.
        if (program === "chrome" && noChromeHere && r.stderr.startsWith("launch-film cannot put its stand-ins for xdg-open")) {
          t.skip(noChromeHere);
          continue;
        }
        const said = c.said instanceof RegExp ? new RegExp(`^${escape(`${LEAD[program]}${VARIABLE[program]} points to ${c.file}, `)}${c.said.source.replace(/^\^/, "")}.*\\. ${escape(SET[program])}\\n$`)
          : `${LEAD[program]}${VARIABLE[program]} points to ${c.file}, ${c.said}. ${SET[program]}`;
        refused(r, said, `${program}: ${name}`);
      }
    } finally {
      if (c.after) c.after();
    }
  });
}

// GitHub's ubuntu-22.04 runner hands a file that starts with MZ to
// binfmt-support's run-detectors, which says it found no interpreter for it
// and exits with 2, where this machine refuses to start it, and reframekit's
// test of a Windows ffmpeg failed there. launch-film tells a Windows program
// by its first bytes before it runs one, so it says the same on either
// system. Here a spawn that answers as run-detectors does stands in for such
// a system.
test("a Windows program is told of by its first bytes, also where the system hands such a file to a program of its own, as binfmt-support does", { skip }, () => {
  const c = where().cases.find((k) => k.name === "a Windows program");
  const stub = path.join(tmp(), "binfmt.js");
  fs.writeFileSync(stub, `const fs = require("fs");
const cp = require("child_process");
const windows = (file) => {
  try {
    return fs.readFileSync(file).subarray(0, 2).toString("latin1") === "MZ";
  } catch {
    return false;
  }
};
const detectors = 'echo "run-detectors: unable to find an interpreter for $0" >&2; exit 2';
for (const name of ["spawnSync", "spawn"]) {
  const real = cp[name];
  cp[name] = (file, args, ...rest) => (windows(file) ? real("/bin/sh", ["-c", detectors, file], ...rest) : real(file, args, ...rest));
}
`);
  for (const program of ["ffmpeg", "ffprobe", "chrome"]) {
    const r = run(program, { [VARIABLE[program]]: c.file, NODE_OPTIONS: preload(stub) });
    refused(r, `${LEAD[program]}${VARIABLE[program]} points to ${c.file}, ${c.said}. ${SET[program]}`, `${program}: a Windows program`);
  }
});

test("an ffmpeg or ffprobe named by a name that is not on PATH, and none on PATH at all, are refused", { skip }, () => {
  const empty = tmp();
  for (const program of ["ffmpeg", "ffprobe"]) {
    refused(run(program, { [VARIABLE[program]]: "launch-film-no-such-program" }), `${LEAD[program]}${VARIABLE[program]} names launch-film-no-such-program, which is not in your PATH's absolute folders. ${SET[program]}`, program);
    refused(run(program, { PATH: empty, LAUNCH_FILM_FFMPEG: "", LAUNCH_FILM_FFPROBE: "", ...(program === "ffprobe" ? { LAUNCH_FILM_FFMPEG: ffmpeg } : {}) }),
      `${LEAD[program]}none is in your PATH's absolute folders. ${INSTALL_ONE[program]}`, `${program} with nothing on PATH`);
  }
  // Chrome, found nowhere, in the words makersmcp reads.
  const r = run("chrome", { PATH: empty, LAUNCH_FILM_FFMPEG: ffmpeg, LAUNCH_FILM_FFPROBE: ffprobe, LAUNCH_FILM_CHROME: "", CHROME_PATH: "" });
  refused(r, "Chrome was not found. Install Google Chrome or Chromium, or set LAUNCH_FILM_CHROME to its path.", "chrome with nothing on PATH");
});

// The system passes over a folder or a file it may not run on PATH, for the
// next program of that name, but runs one that is no program.
test("on PATH the program named is the one the system would start, past a folder and a file it may not run", { skip: asUser }, () => {
  const { cases } = where();
  const folder = path.dirname(cases.find((k) => k.name === "a folder").file);
  const plain = path.dirname(cases.find((k) => k.name === "a file without the execute bit").file);
  const empty = path.dirname(cases.find((k) => k.name === "an empty file").file);
  // Each holds `program`: given under its name, with no other on PATH.
  const as = (name, from) => {
    const dir = tmp();
    fs.cpSync(path.join(from, "program"), path.join(dir, name), { recursive: true });
    return dir;
  };
  const nothing = tmp();
  for (const program of ["ffmpeg", "ffprobe"]) {
    const others = program === "ffprobe" ? { LAUNCH_FILM_FFMPEG: ffmpeg } : { LAUNCH_FILM_FFPROBE: ffprobe };
    const unset = { LAUNCH_FILM_FFMPEG: "", LAUNCH_FILM_FFPROBE: "", ...others };
    const dir = as(program, folder);
    refused(run(program, { ...unset, PATH: `${dir}:${nothing}` }), `${LEAD[program]}${path.join(dir, program)}, the ${program} on your PATH, is a folder, not a program. ${INSTALL_ONE[program]}`, `${program}: a folder`);
    const noRun = as(program, plain);
    refused(run(program, { ...unset, PATH: `${noRun}:${nothing}` }),
      `${LEAD[program]}${path.join(noRun, program)}, the ${program} on your PATH, is a file without the permission to run it, which chmod +x gives. ${INSTALL_ONE[program]}`, `${program}: a file it may not run`);
    // With a real one after them, that one runs.
    const real = tmp();
    fs.symlinkSync(program === "ffmpeg" ? ffmpeg : ffprobe, path.join(real, program));
    const passed = run(program, { ...unset, PATH: `${dir}:${noRun}:${real}` });
    assert.equal(passed.status, 0, passed.stderr);
    // An empty file is run, by the shell, so it is the one named.
    const blank = as(program, empty);
    refused(run(program, { ...unset, PATH: `${blank}:${real}` }), `${LEAD[program]}${path.join(blank, program)}, the ${program} on your PATH, is an empty file, not a program. ${INSTALL_ONE[program]}`, `${program}: an empty file`);
  }
});

// Every program launch-film starts by a name is found in PATH's absolute
// folders only, once a run, and started by its whole path (src/program.js):
// an empty entry of PATH, "." and every other relative entry stand for the
// folder a program starts in, which the system would look in for the bare
// name, as Windows does first, so a program of that name put there would
// run. A setting that names one is a whole path, a bare name in it is looked
// up the same way, and a relative path in it is refused, as the folder a
// program starts in would read it. 0.3.5 looked a bare name up from the
// folder launch-film runs in, "." among PATH's entries, there first on
// Windows, and took a relative path in a setting from that folder.
test("a program named ffmpeg or ffprobe in the folder launch-film runs in never runs, with . or an empty entry on PATH, whether its name is ffmpeg's own or a setting's; a relative path in LAUNCH_FILM_FFMPEG, LAUNCH_FILM_FFPROBE or LAUNCH_FILM_CHROME is refused before any work", { skip }, () => {
  const { film } = where();
  const real = path.dirname(ffmpeg);
  assert.equal(path.dirname(ffprobe), real, "ffmpeg and ffprobe in one folder");
  const start = tmp();
  const ran = path.join(tmp(), "ran.log");
  // A program of each name there, and one under bin/, each noting it ran.
  fs.mkdirSync(path.join(start, "bin"));
  for (const name of ["ffmpeg", "ffprobe", "chrome", "bin/ffmpeg", "bin/ffprobe", "bin/chrome"]) {
    fs.writeFileSync(path.join(start, name), `#!/bin/sh\necho ${name} >> '${ran}'\nexit 1\n`, { mode: 0o755 });
  }
  const checkFrom = (env) => {
    const out = path.join(tmp(), "check");
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "check", film, "--out", out], { cwd: start, encoding: "utf8", timeout: 120_000, env: { ...process.env, LAUNCH_FILM_FFMPEG: "", LAUNCH_FILM_FFPROBE: "", ...env } });
    return { ...r, made: fs.existsSync(out) };
  };
  for (const PATH of [`.:${real}`, `:${real}`, `bin:.:${real}`]) {
    for (const env of [{}, { LAUNCH_FILM_FFMPEG: "ffmpeg", LAUNCH_FILM_FFPROBE: "ffprobe" }]) {
      const r = checkFrom({ PATH, ...env });
      assert.equal(r.status, 0, `${PATH} ${JSON.stringify(env)}: ${r.stderr}`);
      assert.ok(r.made, PATH);
    }
  }
  assert.ok(!fs.existsSync(ran), `ran: ${fs.existsSync(ran) && fs.readFileSync(ran, "utf8")}`);
  // A relative path in a setting, refused in launch-film's words before any
  // work, the program there never asked anything.
  for (const [program, value] of [["ffmpeg", "bin/ffmpeg"], ["ffmpeg", "./ffmpeg"], ["ffprobe", "bin/ffprobe"], ["ffprobe", "../" + path.basename(start) + "/ffprobe"]]) {
    const others = program === "ffprobe" ? { LAUNCH_FILM_FFMPEG: ffmpeg } : { LAUNCH_FILM_FFPROBE: ffprobe };
    const r = checkFrom({ ...others, [VARIABLE[program]]: value });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `${LEAD[program]}${VARIABLE[program]} is ${value}, a path from no folder in particular, as the folder a program starts in would read it: give its whole path, or a name on your PATH. ${SET[program]}\n`);
    assert.ok(!r.made);
  }
  const chrome = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "render", path.join(where().folder, "film.json")], { cwd: start, encoding: "utf8", timeout: 120_000,
    env: { ...process.env, LAUNCH_FILM_FFMPEG: ffmpeg, LAUNCH_FILM_FFPROBE: ffprobe, LAUNCH_FILM_CHROME: "bin/chrome", CHROME_PATH: "" } });
  assert.equal(chrome.status, 1, chrome.stderr);
  assert.equal(chrome.stderr, `${LEAD.chrome}LAUNCH_FILM_CHROME is bin/chrome, a path from no folder in particular, as the folder a program starts in would read it: give its whole path, or a name on your PATH. ${SET.chrome}\n`);
  assert.ok(!fs.existsSync(ran), "nothing ran");
});

// A shell finds a program through a relative folder of PATH too, and one
// that only such a folder holds was told as "not on your PATH", which is
// untrue to a user whose shell starts it by that name.
test("a program that only a relative folder of PATH holds, which a shell finds there, is told as in none of PATH's absolute folders, and never runs", { skip }, () => {
  const { film, folder } = where();
  const start = tmp();
  const ran = path.join(tmp(), "ran.log");
  fs.mkdirSync(path.join(start, "tools"));
  for (const name of ["ffmpeg", "ffprobe", "npx", "easybrandkit", "my-program"]) fs.writeFileSync(path.join(start, "tools", name), `#!/bin/sh\necho ${name} >> '${ran}'\n`, { mode: 0o755 });
  const PATH = `tools:${tmp()}`;
  assert.equal(spawnSync("/bin/sh", ["-c", "command -v my-program ffmpeg npx"], { cwd: start, encoding: "utf8", env: { PATH } }).stdout.split("\n")[0], "tools/my-program");
  const both = { LAUNCH_FILM_FFMPEG: ffmpeg, LAUNCH_FILM_FFPROBE: ffprobe };
  const how = "nstall easybrandkit (npm install -g easybrandkit@";
  for (const [args, env, said] of [
    [["check", film], { LAUNCH_FILM_FFMPEG: "my-program" }, `${LEAD.ffmpeg}LAUNCH_FILM_FFMPEG names my-program, which is not in your PATH's absolute folders. ${SET.ffmpeg}`],
    [["check", film], {}, `${LEAD.ffmpeg}none is in your PATH's absolute folders. ${INSTALL_ONE.ffmpeg}`],
    [["check", film], { LAUNCH_FILM_FFMPEG: ffmpeg, LAUNCH_FILM_FFPROBE: "my-program" }, `${LEAD.ffprobe}LAUNCH_FILM_FFPROBE names my-program, which is not in your PATH's absolute folders. ${SET.ffprobe}`],
    [["render", path.join(folder, "film.json")], { ...both, LAUNCH_FILM_CHROME: "my-program" }, `${LEAD.chrome}LAUNCH_FILM_CHROME names my-program, which is not in your PATH's absolute folders. ${SET.chrome}`],
    [["plan", "acme.example"], { ...both, LAUNCH_FILM_CHROME: ffmpeg }, `launch-film: npx is not in your PATH's absolute folders, so easybrandkit cannot be fetched. I${how}`],
    [["plan", "acme.example", "--easybrandkit", "easybrandkit"], both, `launch-film: --easybrandkit "easybrandkit" names no program in your PATH's absolute folders, where a name alone is looked for`],
  ]) {
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { cwd: start, encoding: "utf8", timeout: 60_000,
      env: { ...process.env, LAUNCH_FILM_FFMPEG: "", LAUNCH_FILM_FFPROBE: "", LAUNCH_FILM_CHROME: "", CHROME_PATH: "", LAUNCH_FILM_EASYBRANDKIT: "", PATH, ...env } });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr.slice(0, said.length), said, args.join(" "));
  }
  assert.ok(!fs.existsSync(ran), `ran: ${fs.existsSync(ran) && fs.readFileSync(ran, "utf8")}`);
  assert.deepEqual(fs.readdirSync(start), ["tools"]);
});

// An ffmpeg or an ffprobe a setting names can be a script, as a wrapper
// that finds its own folder with dirname is. Every program launch-film
// starts gets PATH's absolute folders alone (src/program.js wholePath), so
// such a script finds none in the folder launch-film runs in, asked its
// version, measuring a film and encoding a clip.
test("an ffmpeg and an ffprobe that are scripts find the programs they start by name in PATH's absolute folders alone, never in the folder launch-film runs in", { skip }, () => {
  const { film } = where();
  const start = tmp();
  const ran = path.join(tmp(), "ran.log");
  fs.mkdirSync(path.join(start, "rel"));
  for (const at of ["dirname", "rel/dirname"]) fs.writeFileSync(path.join(start, at), `#!/bin/sh\necho ${at} >> ${sh(ran)}\nexit 1\n`, { mode: 0o755 });
  const wrapped = tmp();
  for (const [name, real] of [["ffmpeg", ffmpeg], ["ffprobe", ffprobe]]) {
    fs.writeFileSync(path.join(wrapped, name), `#!/bin/sh\n[ "$(dirname "$0")" = ${sh(wrapped)} ] || { echo "found no folder of its own" >&2; exit 9; }\nexec ${sh(real)} "$@"\n`, { mode: 0o755 });
  }
  const picture = path.join(wrapped, "frame.jpg");
  assert.equal(spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", film, "-frames:v", "1", picture]).status, 0);
  for (const lead of [".", "", "rel"]) {
    const env = { ...process.env, PATH: `${lead}:/usr/bin:/bin`, LAUNCH_FILM_FFMPEG: path.join(wrapped, "ffmpeg"), LAUNCH_FILM_FFPROBE: path.join(wrapped, "ffprobe") };
    const out = path.join(tmp(), "check");
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "check", film, "--out", out], { cwd: start, encoding: "utf8", timeout: 120_000, env });
    assert.equal(r.status, 0, `${JSON.stringify(lead)}: ${r.stderr}`);
    const clip = path.join(tmp(), "clip.mp4");
    const encodes = spawnSync(process.execPath, ["-e", `const { available, encoder } = require(${JSON.stringify(path.join(root, "src", "ffmpeg.js"))});
const frame = require("fs").readFileSync(process.argv[1]);
(async () => {
  const clip = encoder({ output: process.argv[2] });
  for (let i = 0; i < 5; i++) await clip.write(frame);
  await clip.end();
  process.stdout.write(String(available() !== null));
})();`, picture, clip], { cwd: start, encoding: "utf8", timeout: 120_000, env });
    assert.deepEqual([encodes.status, encodes.stdout], [0, "true"], `${JSON.stringify(lead)}: ${encodes.stderr}`);
    assert.ok(fs.statSync(clip).size > 0);
  }
  assert.ok(!fs.existsSync(ran), `ran: ${fs.existsSync(ran) && fs.readFileSync(ran, "utf8")}`);
});

// A plan reads the site with a Chrome, easybrandkit's or its own for the
// page's words, and easybrandkit reads CHROME_PATH from the folder it
// starts in: launch-film's verify had a google-chrome put in the folder a
// plan started in run through easybrandkit with CHROME_PATH=./google-chrome,
// as a plan looked at no setting of Chrome's. A setting's form is looked at
// as the parameters are taken, before a --params-once file goes, every
// setting of Chrome's, as easybrandkit reads CHROME_PATH where launch-film
// reads LAUNCH_FILM_CHROME first; so a relative path in one, a
// LAUNCH_FILM_EASYBRANDKIT that is not a full path, or a plan that would
// fetch easybrandkit with npx where PATH holds none, leaves the file as it
// was, where they were refused once it was gone. With flags, the run stops
// before any work all the same.
test("a plan, the one-go command and stills refuse a relative CHROME_PATH or LAUNCH_FILM_CHROME before any work, and a relative setting, a LAUNCH_FILM_EASYBRANDKIT that is not a full path or a missing npx given a --params-once file leaves it as it was", { skip }, () => {
  const { film } = where();
  const start = tmp();
  const ran = path.join(tmp(), "ran.log");
  fs.mkdirSync(path.join(start, "rel"));
  for (const name of ["google-chrome", "rel/google-chrome", "rel/ffmpeg"]) fs.writeFileSync(path.join(start, name), `#!/bin/sh\necho ${name} >> '${ran}'\nexit 1\n`, { mode: 0o755 });
  const box = tmp();
  const launch = (args, env) => {
    const out = path.join(tmp(), "film");
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args, ...(args[0] === "--params-once" ? [] : ["--out", out])], { cwd: start, encoding: "utf8", timeout: 60_000,
      env: { ...process.env, LAUNCH_FILM_CHROME: "", CHROME_PATH: "", LAUNCH_FILM_EASYBRANDKIT: "", LAUNCH_FILM_FFMPEG: ffmpeg, LAUNCH_FILM_FFPROBE: ffprobe, ...env } });
    return { ...r, made: fs.existsSync(out) };
  };
  const once = (params, env) => {
    const file = path.join(box, `params-${fs.readdirSync(box).length}.json`);
    const text = JSON.stringify(params);
    fs.writeFileSync(file, text);
    const r = launch(["--params-once", file], env);
    assert.equal(fs.readFileSync(file, "utf8"), text, `${file} was not left as it was: ${r.stderr}`);
    return { ...r, file };
  };
  const relative = (variable, value) => `${LEAD.chrome}${variable} is ${value}, a path from no folder in particular, as the folder a program starts in would read it: give its whole path, or a name on your PATH. Set ${variable} to the Chrome program itself, or unset it and install Google Chrome or Chromium.`;
  const url = "http://127.0.0.1:9/";
  for (const [variable, value] of [["CHROME_PATH", "./google-chrome"], ["CHROME_PATH", "rel/google-chrome"], ["LAUNCH_FILM_CHROME", "rel/google-chrome"]]) {
    for (const args of [["plan", url], [url], ["stills", url], ["plan", url, "--brand", path.join(box, "no-kit")], ["plan", url, "--words", path.join(box, "no-words.json")]]) {
      const r = launch(args, { [variable]: value });
      assert.equal(r.stderr, `${relative(variable, value)}\n`, `${variable}=${value} ${args.join(" ")}`);
      assert.equal(r.status, 1);
      assert.ok(!r.made, args.join(" "));
    }
    // LAUNCH_FILM_CHROME, which launch-film reads first, leaves CHROME_PATH,
    // which easybrandkit reads, to be looked at all the same.
    if (variable === "CHROME_PATH") assert.equal(launch(["plan", url], { CHROME_PATH: value, LAUNCH_FILM_CHROME: "/usr/bin/google-chrome" }).stderr, `${relative(variable, value)}\n`);
    for (const params of [{ command: "plan", url }, { url }, { command: "stills", source: url }]) {
      const r = once(params, { [variable]: value });
      assert.equal(r.stderr, `${relative(variable, value).slice(0, -1)}, and ${r.file} was left as it was.\n`, JSON.stringify(params));
      assert.equal(r.status, 1);
    }
  }
  // A plan given both a kit and the page's words starts no Chrome, and
  // looks at no setting of its: here it goes on to the kit it is given,
  // which is not there.
  const both = launch(["plan", url, "--brand", path.join(box, "no-kit"), "--words", path.join(box, "no-words.json")], { CHROME_PATH: "./google-chrome" });
  assert.equal(both.status, 1);
  assert.doesNotMatch(both.stderr, /CHROME_PATH/);
  // A relative ffmpeg for check, and a LAUNCH_FILM_EASYBRANDKIT that is not
  // a full path for a plan, given a --params-once file.
  const check = once({ command: "check", film }, { LAUNCH_FILM_FFMPEG: "rel/ffmpeg" });
  assert.equal(check.stderr, `${LEAD.ffmpeg}LAUNCH_FILM_FFMPEG is rel/ffmpeg, a path from no folder in particular, as the folder a program starts in would read it: give its whole path, or a name on your PATH. ${SET.ffmpeg.slice(0, -1)}, and ${check.file} was left as it was.\n`);
  const named = once({ command: "plan", url }, { LAUNCH_FILM_EASYBRANDKIT: "rel/easybrandkit.js" });
  assert.match(named.stderr, new RegExp(`^launch-film: LAUNCH_FILM_EASYBRANDKIT "rel/easybrandkit\\.js" is not a full path: .*, and ${escape(named.file)} was left as it was\\n$`));
  // No npx and no easybrandkit on PATH: a plan could not run easybrandkit.
  const none = tmp();
  const missing = once({ command: "plan", url }, { PATH: none });
  assert.match(missing.stderr, new RegExp(`^launch-film: npx is not in your PATH's absolute folders, so easybrandkit cannot be fetched\\. Install easybrandkit \\(npm install -g easybrandkit@\\S+\\), .*, and ${escape(missing.file)} was left as it was\\.\\n$`));
  assert.ok(!fs.existsSync(ran), `ran: ${fs.existsSync(ran) && fs.readFileSync(ran, "utf8")}`);
});

// Chrome is found on PATH the same way: a google-chrome folder first on PATH
// was taken for Chrome, while the system starts the next one.
// A setting's whole path may go through a link and up again with "..": the
// system goes up from where the link leads, while path.resolve, by which
// program.js reads a whole path, works the ".." out by its letters and so
// names a file beside the link. 0.3.5 looked at that one and started the
// other, so it refused the setting where only the program the system goes to
// is there, and where both are, looked at one and started the other.
test("a setting whose whole path goes through a link and up again names the program the system goes to, for ffmpeg, ffprobe and Chrome", { skip: skip || noChromeHere }, () => {
  const { film, folder } = where();
  const base = fs.realpathSync.native(tmp());
  const ran = path.join(base, "ran");
  for (const dir of ["beside/bin", "led/real", "led/bin"]) fs.mkdirSync(path.join(base, dir), { recursive: true });
  fs.symlinkSync(path.join(base, "led", "real"), path.join(base, "beside", "link"));
  const PROGRAM = { ffmpeg: `exec ${sh(ffmpeg)} "$@"`, ffprobe: `exec ${sh(ffprobe)} "$@"`, chrome: "exit 3" };
  const put = (side) => {
    for (const [name, does] of Object.entries(PROGRAM)) fs.writeFileSync(path.join(base, side, "bin", name), `#!/bin/sh\necho "${side} ${name}" >> ${sh(ran)}\n${does}\n`, { mode: 0o755 });
  };
  const through = (name) => `${base}/beside/link/../bin/${name}`;
  const cli = (env, ...args) => {
    fs.rmSync(ran, { force: true });
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_CHROME: "", CHROME_PATH: "", ...env } });
    return { ...r, ran: fs.existsSync(ran) ? [...new Set(fs.readFileSync(ran, "utf8").trim().split("\n"))].sort() : [] };
  };
  for (const sides of [["led"], ["beside", "led"]]) {
    sides.forEach(put);
    const frames = cli({ LAUNCH_FILM_FFMPEG: through("ffmpeg"), LAUNCH_FILM_FFPROBE: through("ffprobe") }, "frames", film, "--out", path.join(base, "frames"));
    assert.equal(frames.status, 0, frames.stderr);
    assert.deepEqual(frames.ran, ["led ffmpeg", "led ffprobe"]);
    for (const variable of ["LAUNCH_FILM_CHROME", "CHROME_PATH"]) {
      const render = cli({ [variable]: through("chrome") }, "render", path.join(folder, "film.json"));
      assert.equal(render.status, 1, render.stderr);
      assert.match(render.stderr, /Chrome stopped \(exit 3\)/, variable);
      assert.deepEqual(render.ran, ["led chrome"], variable);
    }
  }
  // One that is not there is named as it was written.
  fs.rmSync(path.join(base, "led", "bin"), { recursive: true });
  assert.equal(cli({ LAUNCH_FILM_FFMPEG: through("ffmpeg") }, "check", film).stderr, `${LEAD.ffmpeg}LAUNCH_FILM_FFMPEG points to ${through("ffmpeg")}, which is not there. ${SET.ffmpeg}\n`);
});

test("on PATH the Chrome found is the one the system would start, past a folder and a file it may not run", { skip: (asUser) || noChromeHere }, () => {
  const folder = tmp();
  fs.mkdirSync(path.join(folder, "google-chrome"));
  const plain = tmp();
  fs.writeFileSync(path.join(plain, "google-chrome"), "#!/bin/sh\nexit 1\n", { mode: 0o644 });
  const real = tmp();
  fs.writeFileSync(path.join(real, "google-chrome"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const doctor = (PATH) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "doctor"], { encoding: "utf8", timeout: 60_000,
    env: { ...process.env, PATH, LAUNCH_FILM_CHROME: "", CHROME_PATH: "", LAUNCH_FILM_FFMPEG: ffmpeg, LAUNCH_FILM_FFPROBE: ffprobe } });
  const chromeLine = (r) => r.stdout.split("\n").find((l) => l.startsWith("chrome  "));
  // The one that may run: doctor starts it, and it stops.
  assert.match(chromeLine(doctor(`${folder}:${plain}:${real}`)), new RegExp(`^chrome {2}${escape(path.join(real, "google-chrome"))}: `));
  // None that may: the first is named, with what is wrong with it.
  assert.equal(chromeLine(doctor(`${folder}:${plain}`)), `chrome  ${path.join(folder, "google-chrome")}, the Chrome it found, is a folder, not a program. Install Google Chrome or Chromium again, or set LAUNCH_FILM_CHROME to the Chrome program itself.`);
});

test("a program on a disk mounted noexec is refused as that", { skip: asUser || (spawnSync("unshare", ["-rm", "true"]).status !== 0 && "unshare -rm cannot make a mount namespace here") }, () => {
  const { dir, film } = where();
  const mount = tmp();
  for (const program of ["ffmpeg", "ffprobe"]) {
    const out = path.join(dir, `noexec-${program}`);
    const script = `mount -t tmpfs -o noexec,size=1m none ${sh(mount)} && printf '#!/bin/sh\\nexit 0\\n' > ${sh(`${mount}/${program}`)} && chmod 755 ${sh(`${mount}/${program}`)} && exec "$@"`;
    const r = spawnSync("unshare", ["-rm", "sh", "-c", script, "sh", process.execPath, path.join(root, "bin", "launch-film.js"), "check", film, "--out", out],
      { encoding: "utf8", timeout: 60_000, env: { ...process.env, [VARIABLE[program]]: path.join(mount, program) } });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `${LEAD[program]}${VARIABLE[program]} points to ${path.join(mount, program)}, which is on ${mount}, which is mounted noexec, so no program on it may run. ${SET[program]}\n`);
    assert.ok(!fs.existsSync(out));
  }
});

// Node starts no program with no file descriptor left: this stub takes all
// but three, which loading launch-film needs one at a time.
test("a run that has no file descriptor left to start ffmpeg says so and what to do", { skip }, () => {
  const stub = path.join(tmp(), "fds.js");
  fs.writeFileSync(stub, `const fs = require("fs");\nconst held = [];\ntry { for (;;) held.push(fs.openSync("/dev/null", "r")); } catch {}\nfor (let i = 0; i < 3 && held.length; i++) fs.closeSync(held.pop());\n`);
  const r = run("ffmpeg", { NODE_OPTIONS: preload(stub) });
  refused(r, "launch-film could not start ffmpeg: too many files are open (EMFILE). Raise the limit on open files, as ulimit -n does, and run it again.", "EMFILE");
});

// A program is given two minutes to say its version, as the other kits give
// it: a machine busy with other work took more than the 20 s it once had.
test("a program that does not answer within two minutes when asked its version is told of as a machine too busy", { skip }, () => {
  const asked = path.join(tmp(), "asked");
  const stub = path.join(tmp(), "late.js");
  fs.writeFileSync(stub, `const fs = require("fs");
const cp = require("child_process");
const real = cp.spawnSync;
cp.spawnSync = (file, args, opts = {}) => {
  if (!(Array.isArray(args) && args.includes("-version"))) return real(file, args, opts);
  fs.writeFileSync(${JSON.stringify(asked)}, String(opts.timeout));
  return { error: Object.assign(new Error(\`spawnSync \${file} ETIMEDOUT\`), { code: "ETIMEDOUT", errno: -110 }), status: null, signal: "SIGTERM", stdout: "", stderr: "" };
};
`);
  const r = run("ffmpeg", { NODE_OPTIONS: preload(stub) });
  refused(r, "launch-film could not start ffmpeg: it did not answer within two minutes when asked its version, most often because the machine is too busy. Run it again once it is less busy.", "a late ffmpeg");
  assert.equal(fs.readFileSync(asked, "utf8"), "120000");
});

test("doctor says what is wrong with each program on its line, and exits with 1", { skip }, () => {
  const { cases } = where();
  const file = (name) => cases.find((k) => k.name === name).file;
  const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "doctor"], { encoding: "utf8", timeout: 60_000,
    env: { ...process.env, LAUNCH_FILM_FFMPEG: file("a folder"), LAUNCH_FILM_FFPROBE: file("an empty file"), LAUNCH_FILM_CHROME: file("a text file with no #! line") } });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, new RegExp(`^chrome {2}LAUNCH_FILM_CHROME points to ${escape(file("a text file with no #! line"))}, which is a text file with no #! line, not a program\\. ${escape(SET.chrome)}$`, "m"));
  assert.match(r.stdout, new RegExp(`^ffmpeg {2}LAUNCH_FILM_FFMPEG points to ${escape(file("a folder"))}, which is a folder, not a program\\. ${escape(SET.ffmpeg)}$`, "m"));
  assert.match(r.stdout, new RegExp(`^ffprobe LAUNCH_FILM_FFPROBE points to ${escape(file("an empty file"))}, which is an empty file, not a program\\. ${escape(SET.ffprobe)}$`, "m"));
});

// Once a run is under way, a program the system cannot start for want of a
// file descriptor was a film that could not be read.
test("a run that runs out of file descriptors once it is under way says so, not that its film could not be read", { skip }, () => {
  const stub = path.join(tmp(), "fds.js");
  fs.writeFileSync(stub, `const cp = require("child_process");
const real = cp.spawnSync;
cp.spawnSync = (file, args, ...rest) => (Array.isArray(args) && args.includes("-show_entries") ? { error: Object.assign(new Error(\`spawnSync \${file} EMFILE\`), { code: "EMFILE", errno: -24 }), status: null, signal: null, stdout: "", stderr: "" } : real(file, args, ...rest));
`);
  refused(run("ffprobe", { NODE_OPTIONS: preload(stub) }), "launch-film could not start ffprobe: too many files are open (EMFILE). Raise the limit on open files, as ulimit -n does, and run it again.", "EMFILE under way");
});

// Node starts no process when no file descriptor is left for its pipes: it
// comes back from spawn with none, and its error comes next. Touched as they
// were, the pipes threw, and the error had no listener, which ended the run
// with Node's stack trace. This stub holds every free descriptor while a
// spawn whose arguments hold EMFILE_ON starts.
function spawnStub() {
  const stub = path.join(tmp(), "spawn-emfile.js");
  fs.writeFileSync(stub, `const cp = require("child_process");
const fs = require("fs");
const real = cp.spawn;
cp.spawn = function (file, args, opts) {
  if (!(Array.isArray(args) && args.join(" ").includes(process.env.EMFILE_ON))) return real.call(this, file, args, opts);
  const held = [];
  try { for (;;) held.push(fs.openSync("/dev/null", "r")); } catch {}
  try { return real.call(this, file, args, opts); } finally { for (const fd of held) fs.closeSync(fd); }
};
`);
  return stub;
}
const OUT_OF_FILES = "too many files are open (EMFILE). Raise the limit on open files, as ulimit -n does, and run it again.";

test("a run that runs out of file descriptors as it starts ffmpeg, Chrome or easybrandkit says so, and leaves its folder as it was", { skip: skip || noChromeHere }, () => {
  const { dir, film, folder } = where();
  const stub = spawnStub();
  const chrome = path.join(tmp(), "chrome");
  fs.writeFileSync(chrome, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const cli = (args, on) => {
    const temp = tmp();
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...args], { encoding: "utf8", timeout: 120_000,
      env: { ...process.env, TMPDIR: temp, NODE_OPTIONS: preload(stub), EMFILE_ON: on, LAUNCH_FILM_CHROME: chrome } });
    return { ...r, left: fs.readdirSync(temp) };
  };
  // check's first ffmpeg, and Chrome as a render starts it.
  const out = path.join(dir, "check-emfile");
  const check = cli(["check", film, "--out", out], "scdet");
  assert.equal(check.status, 1, check.stderr);
  assert.match(check.stderr, new RegExp(`^launch-film could not start ffmpeg: ${escape(OUT_OF_FILES)}\\nlaunch-film: ${escape(out)} was not made\\.\\n$`));
  assert.ok(!fs.existsSync(out));
  const render = cli(["render", path.join(folder, "film.json")], "--remote-debugging-pipe");
  assert.equal(render.status, 1, render.stderr);
  assert.match(render.stderr, new RegExp(`(?:^|\\n)launch-film could not start Chrome: ${escape(OUT_OF_FILES)}\\nlaunch-film: ${escape(folder)} is as it was\\.\\n$`));
  assert.deepEqual(fs.readdirSync(folder), ["film.json"]);
  // easybrandkit, as a plan starts it.
  const kit = path.join(tmp(), "easybrandkit.js");
  fs.writeFileSync(kit, `${EASYBRANDKIT_START}process.exit(1);\n`);
  const plan = cli(["plan", "https://acme-notes.example", "--easybrandkit", kit, "--out", path.join(dir, "plan-emfile")], "--params");
  assert.equal(plan.status, 1, plan.stderr);
  assert.match(plan.stderr, new RegExp(`(?:^|\\n)launch-film could not start easybrandkit: ${escape(OUT_OF_FILES)}\\nlaunch-film: ${escape(path.join(dir, "plan-emfile"))} was not made\\.\\n$`));
  for (const r of [check, render, plan]) assert.deepEqual(r.left, [], "left in the temp folder");
});

test("a render that runs out of file descriptors as it starts a clip's encoder says so, and leaves its folder as it was", { skip: skip || (!require("../src/chrome").findChrome() && "Chrome not found") || noChromeHere, timeout: 180_000 }, () => {
  const { folder } = where();
  const temp = tmp();
  const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "render", path.join(folder, "film.json")], { encoding: "utf8", timeout: 150_000,
    env: { ...process.env, TMPDIR: temp, NODE_OPTIONS: preload(spawnStub()), EMFILE_ON: "image2pipe" } });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, new RegExp(`(?:^|\\n)launch-film could not start ffmpeg: ${escape(OUT_OF_FILES)}\\nlaunch-film: ${escape(folder)} is as it was\\.\\n$`));
  assert.deepEqual(fs.readdirSync(folder), ["film.json"]);
  assert.deepEqual(fs.readdirSync(temp), []);
});

// Each command looks at the programs it runs before any work: frames at
// ffmpeg and ffprobe, stills and the one-go command at Chrome too, a plan of
// a store's address at ffmpeg and ffprobe. render and check are held above.
test("frames, stills, the one-go command and a plan of a store's address look at the programs they run before any work", { skip }, () => {
  const { dir, film, folder } = where();
  const fixture = path.join(__dirname, "fixtures", "acme");
  const words = path.join(fixture, "words.json");
  const nothing = path.join(tmp(), "nothing");
  const cases = [
    ["frames", [film, "--out", path.join(dir, "frames-none")], "ffprobe", path.join(dir, "frames-none")],
    ["stills of a film.json", ["stills", path.join(folder, "film.json")], "chrome", path.join(folder, "stills")],
    ["stills of an address", ["stills", "acme-notes.example", "--brand", fixture, "--words", words, "--out", path.join(dir, "stills-none")], "chrome", path.join(dir, "stills-none")],
    ["the one-go command", ["acme-notes.example", "--brand", fixture, "--words", words, "--out", path.join(dir, "go-none")], "chrome", path.join(dir, "go-none")],
    ["a plan of a store's address", ["plan", "https://apps.apple.com/us/app/acme/id1234567890", "--out", path.join(dir, "store-none")], "ffprobe", path.join(dir, "store-none")],
  ];
  for (const [name, args, program, out] of cases) {
    const temp = tmp();
    const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), ...(name === "frames" ? ["frames"] : []), ...args], { encoding: "utf8", timeout: 60_000,
      env: { ...process.env, TMPDIR: temp, [VARIABLE[program]]: nothing } });
    assert.equal(r.status, 1, `${name}: ${r.stderr}`);
    assert.equal(r.stderr, `${LEAD[program]}${VARIABLE[program]} points to ${nothing}, which is not there. ${SET[program]}\n`, name);
    assert.ok(!fs.existsSync(out), `${name}: ${out} was made`);
    assert.deepEqual(fs.readdirSync(temp), [], `${name}: left in the temp folder`);
  }
  // A command given wrong is told so first, a plan's kit and words too.
  const r = spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "plan", "https://apps.apple.com/us/app/acme/id1234567890", "--brand", folder, "--out", path.join(dir, "store-none")],
    { encoding: "utf8", timeout: 60_000, env: { ...process.env, LAUNCH_FILM_FFPROBE: nothing } });
  assert.equal(r.stderr, `launch-film: no brand.json at ${path.join(folder, "brand.json")}\n`);
});

// A plan given its kit and the page's words starts no Chrome, so a Chrome
// that cannot be started is nothing to it. One that reads the page in
// Chrome, as one given a kit and no words does when the page's HTML has too
// few headings, looks at that Chrome as it is about to start it, and goes on
// with the words of the HTML.
test("a plan looks at Chrome only as it is about to start it to read the page, and goes on without it", { skip: (asUser) || noChromeHere }, async () => {
  const http = require("http");
  const { dir } = where();
  const { cases } = where();
  const noRun = cases.find((k) => k.name === "a file without the execute bit").file;
  const fixture = path.join(__dirname, "fixtures", "acme");
  const plan = (args, env) => spawnSync(process.execPath, [path.join(root, "bin", "launch-film.js"), "plan", "https://acme-notes.example", ...args], { encoding: "utf8", timeout: 120_000, env: { ...process.env, ...env } });
  const given = plan(["--brand", fixture, "--words", path.join(fixture, "words.json"), "--out", path.join(dir, "given")], { LAUNCH_FILM_CHROME: noRun, CHROME_PATH: noRun });
  assert.equal(given.status, 0, given.stderr);
  assert.match(given.stderr, /^Planned \d+ clips in the \w+ look: /m);
  // A page whose HTML holds one heading.
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end('<!doctype html><html lang="en"><title>Acme Notes</title><h1>Notes that think with you</h1><p>Write once and find it anywhere.</p>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const kit = path.join(tmp(), "kit");
    fs.cpSync(fixture, kit, { recursive: true });
    const brandFile = path.join(kit, "brand.json");
    fs.writeFileSync(brandFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(brandFile, "utf8")), url: `http://127.0.0.1:${server.address().port}/` }));
    const read = await new Promise((resolve) => {
      const child = require("child_process").spawn(process.execPath, [path.join(root, "bin", "launch-film.js"), "plan", `http://127.0.0.1:${server.address().port}/`, "--brand", kit, "--out", path.join(dir, "read")],
        { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, LAUNCH_FILM_CHROME: noRun } });
      let said = "";
      child.stderr.on("data", (d) => (said += d));
      child.on("close", (code) => resolve({ code, said }));
    });
    assert.equal(read.code, 0, read.said);
    assert.ok(read.said.includes(`Chrome could not read the page (${LEAD.chrome}LAUNCH_FILM_CHROME points to ${noRun}, which is a file without the permission to run it, which chmod +x gives. ${SET.chrome.replace(/\.$/, "")}).\n`), read.said);
    assert.match(read.said, /^Planned \d+ clips in the \w+ look: /m);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "read", "words.json"), "utf8")).headings[0].text, "Notes that think with you");
  } finally {
    server.close();
  }
});

// Node's spawn starts a program named without an extension on Windows as
// that name with .com, else .exe, added (libuv's search_path), so such a
// name given in LAUNCH_FILM_FFMPEG, or found on PATH, is looked at so too,
// where it was refused as not there: with .com and .exe after it, whatever
// PATHEXT holds, as program.js looks (test/program.test.js).
test("on Windows a program named without .exe is looked at as spawn starts it, with .com and then .exe", () => {
  const { namesOf } = require("../src/program");
  const win = { env: { PATHEXT: ".CMD" }, platform: "win32" };
  assert.deepEqual(namesOf("C:\\ffmpeg\\bin\\ffmpeg", win), ["C:\\ffmpeg\\bin\\ffmpeg.com", "C:\\ffmpeg\\bin\\ffmpeg.exe"]);
  assert.deepEqual(namesOf("C:\\ffmpeg\\bin\\ffmpeg.exe", win), ["C:\\ffmpeg\\bin\\ffmpeg.exe", "C:\\ffmpeg\\bin\\ffmpeg.exe.com", "C:\\ffmpeg\\bin\\ffmpeg.exe.exe"]);
  assert.deepEqual(namesOf("C:\\tools\\my.ffmpeg", win), ["C:\\tools\\my.ffmpeg", "C:\\tools\\my.ffmpeg.com", "C:\\tools\\my.ffmpeg.exe"]);
  assert.deepEqual(namesOf("/usr/bin/ffmpeg", { env: {}, platform: "linux" }), ["/usr/bin/ffmpeg"]);
  assert.deepEqual(namesOf("/opt/homebrew/bin/ffmpeg", { env: {}, platform: "darwin" }), ["/opt/homebrew/bin/ffmpeg"]);
});
