"use strict";
// ─── the brand ─────────────────────────────────────────────────────────────
// What a film takes from the product: its name, colours, typefaces, logo
// captures, screens and store pages, read from an easybrandkit folder
// (`easybrandkit <url> --out <dir>` writes <dir>/brand.json and the pictures
// next to it). Paths in brand.json are relative to its folder.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { withoutGiven } = require("./address");
const { onPath, withoutOpeners, offTheDesktop } = require("./chrome");
const { findProgram, wholePath, isBare } = require("./program");
const { track, letGo, tempDir, tempEnv, closeFolder, release, stopping, save } = require("./out");
const confine = require("./confine");
const { readGiven, lookAt } = require("./doc");
const { ofFile } = require("./given");
const { whereItBreaks } = require("./json");
const { pictureList } = require("./media");
const { EASYBRANDKIT } = require("./pins");
const { shownHost } = require("./stand");

// The largest brand.json read, 16 MB (doc.js): a kit's that film.json
// names or that a plan is given (--brand), and the one an easybrandkit run
// of a plan writes (bin/launch-film.js, store.js). easybrandkit 0.4.5 to
// 0.6.5 write it (its kit.js) and cut each text they take from a page or a
// listing, a listing's description at 4000 characters and the rest
// shorter, and most of its lists, as 6 logos, 8 colors and the listing
// with 6 more listings or profiles, so a site's kit is a few kilobytes, 12
// KB the largest of those on the machine this was written on, an App Store
// listing's. Only the icons, preview pictures and links to listings and
// profiles that a page names have no count there, and a page passes the
// bound with them only as one made to.
const BRAND_MOST = 16 * 1024 * 1024;

// The text of the brand.json `file`, named by its file's name in messages:
// one that is no file, as a pipe or a device, or that is larger than
// BRAND_MOST, is refused as that before it is read (doc.js).
const brandText = (file) => readGiven(file, BRAND_MOST, path.basename(file));

// Throws brandText's refusal of `file` without opening it, as a plan does
// for the kit it is given before any work (bin/launch-film.js, planArgs).
const lookAtBrand = (file) => lookAt(file, BRAND_MOST);

// ─── colour ────────────────────────────────────────────────────────────────
const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => rgb(hex).reduce((s, v, i) => s + [0.2126, 0.7152, 0.0722][i] * lin(v), 0);
const saturation = (hex) => {
  const c = rgb(hex);
  const hi = Math.max(...c);
  return hi ? (hi - Math.min(...c)) / hi : 0;
};
const hue = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const hi = Math.max(r, g, b);
  const d = hi - Math.min(r, g, b);
  if (!d) return 0;
  const h = hi === r ? ((g - b) / d) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
const normHex = (v) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(v || "").trim()) || /^#?([0-9a-f]{3})$/i.exec(String(v || "").trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${h.toUpperCase()}`;
};

// The commands that may run easybrandkit, in the order they are tried: the
// one the path given names, else the one LAUNCH_FILM_EASYBRANDKIT names
// (namedEasybrandkit), else an easybrandkit installed on PATH, else
// easybrandkit at EASYBRANDKIT.release from npm through npx, then the same
// release from its GitHub repository when npm cannot give it, by the commit
// that release was published from, which no one can move as a tag can be
// moved (pins.js). The version is pinned, and npx runs where nothing of the
// user's can stand in for it (runOnce), so a run never picks up another
// easybrandkit on its own. npx is given the package with --package and the
// program to run by its name: given the package alone, npm first looks for
// a program named after it in the node_modules/.bin of its project and of
// every folder above that one. launch-film hands easybrandkit its address,
// its folder and the page that named the site as one JSON object on stdin
// (runOnce), and is none older than EASYBRANDKIT.least: one named that is
// older, or that gives no version when asked, is refused in words that name
// it, its version and the version needed, and one on PATH that is older is
// passed over for the pinned release. It is never handed them on its command
// line.
const FETCHED = new WeakSet();
function easybrandkitCommands(given = "") {
  const named = namedEasybrandkit(given);
  if (named) {
    if (named.refused) throw new Error(named.refused);
    const old = tooOld(named.command);
    if (old) {
      const raw = String(given || process.env.LAUNCH_FILM_EASYBRANDKIT || "").trim();
      throw new Error(`${given ? "--easybrandkit" : "LAUNCH_FILM_EASYBRANDKIT"} "${confine.saidPath(raw)}" ${old}, and launch-film needs easybrandkit ${EASYBRANDKIT.least} or newer, ` +
        `a security release: give the ${given ? "" : "full "}path of a newer easybrandkit's skills/easybrandkit/scripts/easybrandkit.js or of the easybrandkit that npm installed`);
    }
    return [named.command];
  }
  const windows = process.platform === "win32";
  const installed = onPath(windows ? "easybrandkit.cmd" : "easybrandkit");
  if (installed) {
    const command = windows ? scriptOfInstalled(installed) : scriptBehind(installed);
    if (!tooOld(command)) return [command];
  }
  const npx = windows ? scriptOfNpx() : [npxOnPath("npx")];
  return [`easybrandkit@${EASYBRANDKIT.release}`, `github:MakersMCP/easybrandkit#${EASYBRANDKIT.commit}`].map((spec) => {
    const command = [...npx, "-y", `--package=${spec}`, "easybrandkit"];
    FETCHED.add(command);
    return command;
  });
}

// Why the easybrandkit `command` runs is older than the least launch-film
// runs (pins.js), in words, or null where it is that one or newer: it is
// asked its version, with its path and --version alone on its command line,
// as easybrandkit answers it with its release alone. One that does not
// answer so, as an easybrandkit that cannot start, is told of as giving
// none, with the error Node ended it with (lastLines).
//
// Each command is asked once in a run, its answer kept with the file it
// runs as it was then: a plan asks it as the run begins, where an older one
// is refused before any work, and takes the answer kept as it starts it
// (launch-film's verify found it asked twice in every plan). A file written
// again since is asked again.
const ASKED = new Map();
function tooOld(command) {
  let stamp = "";
  try {
    const s = fs.statSync(command[command.length - 1], { bigint: true });
    stamp = `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
  } catch {
    // Asked by its name alone.
  }
  const key = `${JSON.stringify(command)}\u0000${stamp}`;
  if (!ASKED.has(key)) ASKED.set(key, versionProblem(command));
  return ASKED.get(key);
}
// It is asked as it is run (runOnce): in an empty folder of the run's own,
// with PATH's absolute folders alone.
function versionProblem([cmd, ...pre]) {
  const { ASK } = require("./programs");
  const work = tempDir("launch-film-work-");
  let r;
  try {
    r = spawnSync(cmd, [...pre, "--version"], { encoding: "utf8", timeout: ASK, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, cwd: work, env: wholePath(process.env) });
  } finally {
    release(work);
  }
  const said = String(r.stdout || "").trim();
  const m = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})(-\S+)?$/.exec(said);
  if (r.error || r.status !== 0 || !m) {
    const kept = lastLines();
    kept.add(String(r.stderr || ""));
    const thrown = kept.thrown();
    const why = r.error ? (r.error.code === "ETIMEDOUT" ? "it did not answer within two minutes" : `it could not be started, ${r.error.code || r.error.message}`)
      : r.status !== 0 ? `it ended with ${r.signal || `exit code ${r.status}`}${thrown ? `: ${confine.said(thrown, 300)}` : ""}` : "it gave none";
    return `gave no version of easybrandkit's when asked with --version (${why})`;
  }
  const needed = EASYBRANDKIT.least.split(".").map(Number);
  const found = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = found.findIndex((part, i) => part !== needed[i]);
  // A release before needed, or needed's own prerelease, is older.
  const older = at < 0 ? Boolean(m[4]) : found[at] < needed[at];
  return older ? `is easybrandkit ${confine.said(said, 40)}` : null;
}

// The easybrandkit that the path given names, else the one that
// LAUNCH_FILM_EASYBRANDKIT names: { command } that runs it, { refused }
// that says why it cannot and what to give, or null where neither names
// one. A value is a path alone, spaces and all: it is never split into a
// command and its arguments and never read by a shell, and the file it
// leads to, with links and .. followed as the system follows them, is run
// only when it is easybrandkit's own: its script, easybrandkit.js (.cjs,
// .mjs), with the Node that runs launch-film, or its program, easybrandkit
// (on Windows easybrandkit.cmd, whose script is run so, scriptOfInstalled).
// A value an agent fills in must start no program of its own choosing: the
// code that `node -e` runs needs no space, and npx, or any program that
// fetches what an address serves, runs code from the address it is handed
// first. LAUNCH_FILM_EASYBRANDKIT, set once for every run, takes a full
// path, as a relative one would name another file in each folder a run
// starts in; a blank value in either is refused, not taken for none. On
// Windows a path that starts with two slashes, as \\host\share\... and
// //host/share/... do, names a file on another machine: Windows opens it
// over the network, or over WebDAV (\\host@SSL\...), signing in to that
// machine as the user. \\?\, \\.\ and \??\ hand the system a path as it
// is, another machine's among them. Such a path passes by its name, so it
// is refused before anything looks at it; else a value an agent fills in
// could have launch-film run a script from a machine the agent chose. The
// CLI asks this before any work (bin/launch-film.js, unusable).
function namedEasybrandkit(given = "", { look = true } = {}) {
  const value = String(given || process.env.LAUNCH_FILM_EASYBRANDKIT || "");
  const raw = value.trim();
  const refuse = (why, said = raw) => ({
    refused: `${given ? "--easybrandkit" : "LAUNCH_FILM_EASYBRANDKIT"} "${confine.saidPath(said)}" ${why}: give the ${given ? "" : "full "}path of easybrandkit's skills/easybrandkit/scripts/easybrandkit.js or of the easybrandkit that npm installed`,
  });
  if (!raw) return value ? refuse("names no file", value) : null;
  const windows = process.platform === "win32";
  if (windows && /^[\\/](?:[\\/]|\?\?[\\/])/.test(raw)) return refuse("is a network or device path");
  const line = /\s/.test(raw) ? ", and a command with its arguments is not taken" : "";
  if (!given && !path.isAbsolute(raw)) return refuse(`is not a full path${line}`);
  // What the value is alone, looked at as the parameters are taken, before
  // a --params-once file goes (bin/launch-film.js): the rest is a look at
  // the disk.
  if (!look) return null;
  // A name alone is looked for in PATH's absolute folders only, as every
  // program launch-film starts by its name is (program.js): read from the
  // folder the run started in, it ran a file of that name there. On Windows
  // npm installs easybrandkit as easybrandkit.cmd, which that search passes
  // over, as Node starts no .cmd file without a shell, so where it finds
  // nothing for a name with no extension, the .cmd is asked for by its
  // whole name.
  const cmd = windows && !path.win32.extname(raw) ? `${raw}.cmd` : "";
  const named = given && isBare(raw) ? findProgram(raw) || (cmd && findProgram(cmd)) : raw;
  if (!named) return refuse(`names no program in your PATH's absolute folders, where a name alone is looked for${line}`);
  let file;
  let stat;
  try {
    file = fs.realpathSync.native(named);
    stat = fs.statSync(file);
  } catch (err) {
    if (err.code === "ENAMETOOLONG") return refuse("is a path, or holds a name, longer than the system takes");
    if (err.code !== "ENOENT" && err.code !== "ENOTDIR") return refuse(`cannot be looked at (${err.code})`);
    return refuse(`names no file${line}`);
  }
  if (stat.isDirectory()) return refuse("is a folder");
  if (!stat.isFile()) return refuse("is not a file");
  const name = path.basename(file);
  if (/^easybrandkit\.(?:c?js|mjs)$/i.test(name)) return { command: [process.execPath, file] };
  if (windows && /^easybrandkit\.cmd$/i.test(name)) return { command: scriptOfInstalled(file) };
  if (!windows && /^easybrandkit$/i.test(name)) return mayRun(file) ? { command: [file] } : refuse("is a program this user may not run");
  const led = file === path.resolve(raw) ? "" : `leads to "${confine.saidPath(file)}", which `;
  return refuse(`${led}is not easybrandkit's script (easybrandkit.js, .cjs or .mjs) or program (${windows ? "easybrandkit.cmd" : "easybrandkit"})`);
}

// Whether this user may run a file, asked where the system has such a
// permission: Windows has none.
function mayRun(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// Whether anything is at a path, a link that leads nowhere among it, or the
// system cannot say.
function somethingAt(file) {
  try {
    fs.lstatSync(file);
    return true;
  } catch (err) {
    return err.code !== "ENOENT";
  }
}

// On Windows npx and an installed easybrandkit are .cmd files. Node starts
// one only through a shell, and a shell would read the & and % of an address
// as its own, so the script behind it is run with Node, where npm puts it: in
// the node_modules beside the .cmd file, or, in a project, in the one whose
// .bin holds that.
function scriptOfInstalled(cmd) {
  const at = path.dirname(cmd);
  const folder = path.join(path.basename(at) === ".bin" ? path.dirname(at) : path.join(at, "node_modules"), "easybrandkit");
  try {
    const { bin } = JSON.parse(ofFile(path.join(folder, "package.json"), (fd) => fs.readFileSync(fd, "utf8")));
    const script = path.join(folder, typeof bin === "string" ? bin : bin.easybrandkit);
    if (fs.existsSync(script)) return [process.execPath, script];
  } catch {
    // Not where npm puts it: started as it is, and refused with what to do.
  }
  return [cmd];
}

// An easybrandkit installed on PATH, as npm installs it there: a link to
// easybrandkit's script, which is run with the Node that runs launch-film,
// as a script given by its path is (namedEasybrandkit). Started by the
// link, its first line, #!/usr/bin/env node, had node looked up on PATH,
// where a node in the folder it started in could stand in for it. Any other
// program is started as it is.
function scriptBehind(file) {
  try {
    const real = fs.realpathSync.native(file);
    if (/^easybrandkit\.(?:c?js|mjs)$/i.test(path.basename(real))) return [process.execPath, real];
  } catch {
    // Started as it is, and refused with what to do.
  }
  return [file];
}

function scriptOfNpx() {
  const cmd = npxOnPath("npx.cmd");
  const script = path.join(path.dirname(cmd), "node_modules", "npm", "bin", "npx-cli.js");
  return fs.existsSync(script) ? [process.execPath, script] : [cmd];
}

// npx (`name`, npx.cmd on Windows) by its whole path, found in PATH's
// absolute folders only (program.js), as it starts in the root folder
// (runOnce), where its bare name would be looked up again, in that folder
// first on Windows, which any signed-in user can write in. With none found,
// easybrandkit cannot be fetched, which is said before any work.
function npxOnPath(name) {
  const file = findProgram(name);
  if (!file) throw new Error(`npx is not in your PATH's absolute folders, so easybrandkit cannot be fetched. ${HOW}`);
  return file;
}

const HOW = `Install easybrandkit (npm install -g easybrandkit@${EASYBRANDKIT.release}), or point LAUNCH_FILM_EASYBRANDKIT (or --easybrandkit) at its skills/easybrandkit/scripts/easybrandkit.js, or give a kit you already have with --brand.`;

// Why a plan could not run easybrandkit, found by a look at PATH alone, or
// null: where none is named and none is installed, npx fetches it, and with
// no npx on PATH either, nothing could. Looked at as the parameters are
// taken (bin/launch-film.js), before a --params-once file goes; whether an
// installed one is new enough is asked once they are (easybrandkitCommands).
function unfetchable(given = "") {
  if (given || process.env.LAUNCH_FILM_EASYBRANDKIT) return null;
  const windows = process.platform === "win32";
  if (onPath(windows ? "easybrandkit.cmd" : "easybrandkit")) return null;
  return findProgram(windows ? "npx.cmd" : "npx") ? null : `npx is not in your PATH's absolute folders, so easybrandkit cannot be fetched. ${HOW}`;
}

// Runs easybrandkit for a URL into a folder. Resolves the path of brand.json.
// The next command is tried only when npx could not fetch easybrandkit; when
// easybrandkit ran and failed, running it again would fail the same way.
// namedBy: the address of the page that named the site, as an App Store
// listing names the maker's site (store.js), which easybrandkit then reads
// as a page it chose, held to its rule for one, and not as the address
// given (its named-by).
async function runEasybrandkit(url, dir, { log = () => {}, command = "", namedBy = "" } = {}) {
  const commands = easybrandkitCommands(command);
  for (const [i, cmd] of commands.entries()) {
    try {
      return await runOnce(cmd, url, dir, log, namedBy);
    } catch (err) {
      if (!err.unfetched || i === commands.length - 1) throw err;
      log(`${err.message.split(". ")[0]}; trying ${commands[i + 1].join(" ")}\n`);
    }
  }
}

// The Chrome of easybrandkit 0.4.0 and older saved a file a page made it
// download, of any size, into the Downloads folder of the user it runs as,
// where nothing removed it, as launch-film's own Chrome no longer does
// (chrome.js). The release launch-film runs refuses downloads, and none
// older than 0.5.1 runs (easybrandkitCommands); the folder stays should one
// save a file all the same. On Linux
// Chrome finds that folder in $XDG_CONFIG_HOME/user-dirs.dirs, so easybrandkit
// is given such a folder in the run's temp folder, `temp`, that names one
// there: a download goes with the run. The user's own fontconfig settings,
// which that folder would hide from Chrome, are linked into it.
function downloadsIn(temp, env) {
  const config = path.join(temp, "config");
  fs.mkdirSync(config);
  save(path.join(config, "user-dirs.dirs"), downloadLine(path.join(temp, "downloads")));
  const fonts = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "fontconfig");
  if (fs.existsSync(fonts)) fs.symlinkSync(fonts, path.join(config, "fontconfig"));
  return { ...env, XDG_CONFIG_HOME: config };
}

// The line of user-dirs.dirs that names the folder `downloads`. Chrome reads
// the file by lines, 511 bytes at most at a time, and has no form for a line
// feed in a path, so a path that has one, or that makes the line longer, was
// cut there, and a download went into the folder the part before the cut
// names, outside the run's temp folder. For such a path the line names a
// folder no program can make.
const LINE_READ = 511;
function downloadLine(downloads) {
  const line = `XDG_DOWNLOAD_DIR="${downloads.replace(/["\\]/g, "\\$&")}"\n`;
  return downloads.includes("\n") || Buffer.byteLength(line) > LINE_READ ? 'XDG_DOWNLOAD_DIR="/dev/null/Downloads"\n' : line;
}

// easybrandkit runs a Chrome of its own, which a stop or a failure of the
// run ends with it (out.js, watch). On Linux both get a temp folder of the
// run's own, so what they leave goes with it, a download among it.
// easybrandkit's own words name the folder it was given as the user knows it
// (ownWords): that is the run's copy of the folder's brand/, not a new file.
// A stop removes the temp folder itself once what uses it has been killed:
// removed here while Chrome still writes there, the removal's retries would
// hold the stop up past the moment a supervisor kills the run.
// npx, where it fetches easybrandkit (easybrandkitCommands), is given an
// empty folder of the run's own, `project`, as npm's project, and starts in
// the root folder. Left to itself, npm takes its project to be the nearest
// folder with a node_modules folder or a package.json at or above the one it
// starts in, takes the package it is asked for from there when one there
// says it is that release, and reads settings from an .npmrc there; and it
// puts the node_modules/.bin of the folder it starts in, and of every folder
// above it, on the PATH of easybrandkit's script ahead of the user's, where
// the script finds node. So in the folder the run started in, or one above
// it, whoever could make a node_modules folder or an .npmrc would choose
// what runs. On Linux and macOS only the system can make a folder in the
// root folder. On Windows any signed-in user can make one in C:\ by default,
// and npm still puts C:\node_modules\.bin on that PATH, so there npx is not
// started while the root folder of Node's drive holds a node_modules, a
// link by that name among them, or the system cannot say whether it does,
// and the run says to install easybrandkit or give its path. That is
// looked at once, as npx starts: a node_modules made there while npm
// fetches easybrandkit, before its script runs, is not seen. Where that
// root folder lets other users make files, a program named easybrandkit or
// node put in it would run instead, and is not looked for: npm runs the
// script through the command prompt, started there, which looks in the
// folder it starts in before PATH.
function runOnce(command, url, dir, log, namedBy = "") {
  const [cmd, ...pre] = command;
  const fetched = FETCHED.has(command);
  const root = path.parse(process.execPath).root;
  const planted = path.join(root, "node_modules");
  return new Promise((resolve, reject) => {
    if (fetched && process.platform === "win32" && somethingAt(planted)) {
      return reject(new Error(`npx was not started to fetch easybrandkit, as ${planted} is there: any signed-in user can make it, and npm, started in ${root}, would run the programs in its .bin, node among them, ahead of the user's. ${HOW}`));
    }
    // What easybrandkit's Chrome leaves running there is ended before the
    // folder goes (out.js closeFolder).
    const temp = process.platform === "linux" ? tempDir("launch-film-brand-", closeFolder) : null;
    const project = fetched ? tempDir("launch-film-npm-") : null;
    // An easybrandkit named or installed starts in an empty folder of the
    // run's own, never the one the run started in: the one launch-film's
    // verify ran read a relative CHROME_PATH from the folder it started in,
    // and looked for Chrome there too where PATH held ".", an empty or a
    // relative entry, so a google-chrome put there ran in Chrome's place.
    const work = project ? null : tempDir("launch-film-work-");
    const done = () => {
      if (stopping()) return;
      if (temp) release(temp);
      if (project) release(project);
      if (work) release(work);
    };
    // The system short of a file descriptor or a process says so, as a
    // command that cannot start ffmpeg does (programs.js).
    const unstarted = (e) => {
      done();
      const short = require("./programs").short(e, "easybrandkit");
      reject(short ? Object.assign(new Error(short), { short: true }) : new Error(`easybrandkit could not be started (${confine.saidPath(e.message)}). ${HOW}`));
    };
    // The Chrome easybrandkit starts takes its environment, and with it the
    // stand-ins that keep a page from starting a program and the session bus
    // that leads nowhere, which keeps it from the desktop's, and a PATH of
    // absolute folders alone, where easybrandkit looks for Chrome and npm
    // and the script's first line for node (chrome.js withoutOpeners).
    let env;
    try {
      env = withoutOpeners(temp ? offTheDesktop(downloadsIn(temp, tempEnv(temp)), temp) : process.env);
    } catch (err) {
      done();
      return reject(err);
    }
    const at = pre.indexOf("-y") + 1;
    const own = project ? [...pre.slice(0, at), `--prefix=${project}`, ...pre.slice(at)] : pre;
    const where = { cwd: project ? root : work };
    let child;
    try {
      // The address, the folder and the page that named the site go on its
      // stdin as one JSON object, one line, and none of them on a command
      // line: easybrandkit's, npx's or that of the shell npm runs it in,
      // where every user of the machine could read them in /proc.
      child = track(spawn(cmd, [...own, "--params", "-"], { stdio: ["pipe", "pipe", "pipe"], env, ...where }), { watch: true });
    } catch (e) {
      // A .cmd file on Windows, given without a shell.
      return unstarted(e);
    }
    // Its error listener first: one the system had no file descriptor for
    // has no pipes, and its error comes next (ffmpeg.js run).
    child.on("error", unstarted);
    if (!child.stdout) return;
    letGo(child);
    // A stdin closed early, as by an easybrandkit that ends before it reads
    // it, says nothing of its own: the run says what easybrandkit did.
    child.stdin.on("error", () => {});
    child.stdin.end(`${JSON.stringify({ url, out: dir, ...(namedBy ? { "named-by": namedBy } : {}) })}\n`);
    const kept = lastLines();
    const heard = (text) => {
      if (!text) return;
      kept.add(text);
      log(text);
    };
    const streams = [child.stdout, child.stderr].map((from) => {
      const plain = unsigned(url);
      from.setEncoding("utf8");
      from.on("data", (text) => heard(plain.add(text)));
      return plain;
    });
    child.on("close", (code) => {
      for (const plain of streams) heard(plain.rest());
      done();
      const out = kept.text();
      if (code === 0 && fs.existsSync(path.join(dir, "brand.json"))) return resolve(path.join(dir, "brand.json"));
      // npm's notices and warnings, as the one npx prints as it ends when a
      // newer npm is out, are not easybrandkit's words: its last two lines
      // are, or, where Node ended it on an error, that error's line.
      const said = kept.thrown() || out.trim().split("\n").filter((line) => line.trim() && !/^npm (?:notice|warn)\b/i.test(line)).slice(-2).join(" ");
      // npm's own error lines mean npx could not fetch easybrandkit (no such
      // package, no network) before it ran; easybrandkit never prints them.
      const npm = /^npm (?:error|ERR!) code \S+/m.exec(out) || /^npm (?:error|ERR!) .+/m.exec(out);
      if (npm) reject(Object.assign(new Error(`easybrandkit could not be fetched (${npm[0].trim()}). ${HOW}`), { unfetched: true }));
      else if (/bot check/i.test(out)) reject(Object.assign(new Error(`${said} The brand could not be read: ask for the logo file and the main colors, or give a kit with --brand.`), { ownWords: true }));
      else reject(Object.assign(new Error(`easybrandkit failed (exit ${code})${said ? `: ${said}` : ""}`), { ownWords: true }));
    });
  });
}

// What a program that was given the address `url` writes, by whole lines, as it
// can come in pieces: add(text) gives those that ended, and rest() what is left.
// They go to a run's log, or say why it failed, so the user name and the password
// an address may have are taken out of them: those of `url` however they are
// written, as coded in another link (address.js withoutGiven), and those of any
// other address (confine.js). A line longer than LINE_HELD is given as it comes.
function unsigned(url) {
  const plain = (text) => confine.unsigned(withoutGiven(text, url));
  let held = "";
  return {
    add(text) {
      const all = held + text;
      const end = all.length > LINE_HELD ? all.length : all.lastIndexOf("\n") + 1;
      held = all.slice(end);
      return plain(all.slice(0, end));
    },
    rest() {
      const last = plain(held);
      held = "";
      return last;
    },
  };
}

// The last lines a program wrote, as it writes them in pieces: the last
// LINES_KEPT, each told in LINE_MOST characters at most. A word longer than
// WORD_MOST, as a path or an address, keeps its start and its end, so the
// words around it stay whole: launch-film's verify found easybrandkit's
// line of a folder it could not make cut in its middle, where its reason,
// "(ENAMETOOLONG)", stood between two paths of 4000 bytes. A line that is
// still longer keeps its start and its end; of a line that comes longer
// than LINE_HELD, only its start and its end are held as it comes. Where Node
// ended the program on an error nothing caught, thrown() gives the line that
// names the error, held apart, as more lines than LINES_KEPT can follow it:
// the calls that led to it, and Node's own version, the last. "" elsewhere.
const LINE_MOST = 3000;
const LINES_KEPT = 8;
const WORD_MOST = 200;
const LINE_HELD = 65536;
const THROWN = /^(?:Uncaught )?[\w$]*(?:Error|Exception)\b[^:]*: \S/;
const NODE_ENDED = /^Node\.js v\d+\.\d+\.\d+/;
const toldLine = (line) => {
  const short = line.replace(new RegExp(`\\S{${WORD_MOST + 1},}`, "g"), (word) => `${word.slice(0, WORD_MOST / 2 - 2)}...${word.slice(2 - WORD_MOST / 2)}`);
  return short.length > LINE_MOST ? `${short.slice(0, LINE_MOST / 2)}...${short.slice(-LINE_MOST / 2)}` : short;
};
function lastLines() {
  const lines = [];
  let line = "";
  let thrown = "";
  return {
    add(text) {
      for (const [i, piece] of String(text).split("\n").entries()) {
        if (i > 0) {
          // Node ends its own lines with CR LF on Windows.
          line = line.replace(/\r$/, "");
          if (THROWN.test(line)) thrown = toldLine(line);
          lines.push(toldLine(line));
          if (lines.length > LINES_KEPT) lines.shift();
          line = "";
        }
        line += piece;
        if (line.length > LINE_HELD) line = `${line.slice(0, LINE_HELD / 2)}${line.slice(-LINE_HELD / 2)}`;
      }
    },
    text: () => [...lines, toldLine(line)].join("\n"),
    thrown: () => (NODE_ENDED.test([...lines, line].filter((one) => one.trim()).pop() || "") ? thrown : ""),
  };
}

// A family as Google Fonts names it: "Inter Variable", "InterVariable" and
// a framework's hashed "__Inter_d65c78" are all Inter.
function familyName(raw) {
  let f = String(raw || "").split(",")[0].replace(/["']/g, "").trim().replace(/\s+/g, " ");
  const hashed = /^__([A-Za-z0-9_]+?)(?:_Fallback)?_[0-9a-f]{5,}$/.exec(f);
  if (hashed) f = hashed[1].replace(/_/g, " ");
  f = f.replace(/\s*(Variable|VF|var)$/i, "").replace(/([a-z])Variable$/, "$1").trim();
  return /^[A-Za-z0-9 ]{2,60}$/.test(f) ? f : "";
}

// easybrandkit's "text" in the shape words.js gives: the page's title,
// description and headings in order.
function wordsOf(text) {
  if (!text || typeof text !== "object") return null;
  const headings = (Array.isArray(text.headings) ? text.headings : [])
    .map((h) => ({ level: Number(String((h && (h.tag || h.level)) || "").replace(/\D/g, "")) || 2, text: String((h && h.text) || "").replace(/\s+/g, " ").trim(), after: String((h && h.after) || "") }))
    .filter((h) => h.text);
  return { title: String(text.title || ""), description: String(text.description || ""), headings, ctas: Array.isArray(text.ctas) ? text.ctas.map(String) : [], paragraphs: [], jsonld: [] };
}

// Whether a note of a kit is one easybrandkit 0.4.4 to 0.6.5 give an address its
// browser asked for and its proxy did not reach, or how many more there
// were, by its fixed words on one line. The words are looked for with
// indexOf, in a time that grows as the note does, as a kit can hold any
// note: a pattern with three open parts took 6 s on a note of 27 kB built
// for it, and that time grows as the cube of the note's length.
function unreachedNote(note) {
  if (typeof note !== "string" || /[\n\r\u2028\u2029]/.test(note)) return false;
  if (/^(?:At least )?\d{1,9} more address(?:es)? the browser asked for (?:was|were) not reached either\.$/.test(note)) return true;
  const [start, asked, which, end] = ["While easybrandkit read ", ", the browser asked for ", ", which ", ": it was not reached."];
  if (!note.startsWith(start) || !note.endsWith(end)) return false;
  const at = note.indexOf(asked, start.length + 1);
  const why = at < 0 ? -1 : note.indexOf(which, at + asked.length + 1);
  return why >= 0 && why + which.length < note.length - end.length;
}

// brand.json read and put in the shape the film uses. Files that are
// missing are left out with a note. With LAUNCH_FILM_CONFINE set, a file
// named outside the kit's folder makes the kit one that cannot be read
// (confine.js). A brand.json that is no file, or that is larger than
// BRAND_MOST, cannot be read either (brandText), nor can one that is no
// JSON, which is told of by where it breaks, quoting none of it: a film.json
// can name any file of the machine as its brand (frames.js, givenCuts).
// `home` is the folder of the film.json that names it, where one does: with the
// setting, what the brand.json names is held to that folder as well as to its
// own. A link can lead the folder it is reached through out of the film's
// folder, with a brand.json there that is a link back into it, and its logos
// were read from wherever that folder is. The film's folder is asked first, as
// the words of the other would tell whether a file is there. A name that leads
// out through a link refuses the kit whether or not something is there, and
// only one that leads nowhere, no link on its way, is told of as missing.
function readBrand(file, home = null) {
  const dir = path.dirname(path.resolve(file));
  const text = brandText(file);
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${path.basename(file)} is not JSON: ${whereItBreaks(text)}`);
  }
  // One that holds null ended the plan in Node's own words, and one that
  // holds a list was planned as a brand with nothing in it.
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path.basename(file)} must hold an object, as easybrandkit's brand.json does`);
  const notes = [];
  const outside = [];
  const lists = [];
  const fileOf = (rel, where) => {
    if (!rel || typeof rel !== "string") return null;
    const abs = path.resolve(dir, rel);
    const out = (home && confine.inside(dir, abs) && confine.outside(home, abs, "film.json")) || confine.outside(dir, rel, path.basename(file));
    if (out && !confine.missing(dir, abs, home || dir)) {
      outside.push(`${where} "${confine.said(rel)}" ${out}`);
      return null;
    }
    if (!fs.existsSync(abs)) {
      notes.push(`${confine.said(rel)} is listed in brand.json but missing`);
      return null;
    }
    const list = pictureList(abs);
    if (list) lists.push(`${where} "${confine.said(rel)}" is ${list.words}`);
    return abs;
  };
  let host = "";
  try {
    host = new URL(raw.url).hostname.replace(/^www\./, "");
  } catch {
    // No address.
  }
  const colors = (Array.isArray(raw.colors) ? raw.colors : [])
    .map((c) => ({ hex: normHex(c && c.hex), role: String((c && c.role) || "") }))
    .filter((c) => c.hex);
  const surface = (colors.find((c) => c.role === "surface") || {}).hex || null;
  const vivid = colors.filter((c) => saturation(c.hex) > 0.3 && luminance(c.hex) > 0.03 && luminance(c.hex) < 0.9);
  // The accent is the button's colour when it has one; else the first
  // colourful one.
  const accent = (vivid.find((c) => c.role === "button") || vivid.find((c) => c.role === "logo") || vivid.find((c) => c.role === "link") || vivid[0] || {}).hex || null;
  const accent2 = (vivid.find((c) => c.hex !== accent && accent && Math.abs(hue(c.hex) - hue(accent)) > 25) || {}).hex || null;
  const dark = colors.filter((c) => luminance(c.hex) < 0.04).map((c) => c.hex);
  const fonts = raw.fonts && typeof raw.fonts === "object" ? raw.fonts : {};
  const logos = (Array.isArray(raw.logos) ? raw.logos : [])
    .map((l, i) => ({ file: fileOf(l && l.file, `logos[${i}].file`), where: String((l && l.where) || ""), kind: String((l && l.kind) || ""), background: normHex(l && l.background), alt: String((l && l.alt) || "") }))
    .filter((l) => l.file);
  const screens = (Array.isArray(raw.screenshots) ? raw.screenshots : [])
    .map((s, i) => ({ file: fileOf(s && s.file, `screenshots[${i}].file`), width: Number(s && s.width) || 0, height: Number(s && s.height) || 0 }))
    .filter((s) => s.file);
  const stores = (Array.isArray(raw.stores) ? raw.stores : []).map((s, i) => [s, i]).filter(([s]) => s && s.ok !== false).map(([s, i]) => ({
    type: String(s.type || ""),
    url: String(s.url || ""),
    name: String(s.name || ""),
    by: String(s.by || ""),
    description: String(s.description || ""),
    // A listing names the maker's own site.
    site: String(s.site || ""),
    assets: (Array.isArray(s.assets) ? s.assets : []).map((a, k) => ({ file: fileOf(a && a.file, `stores[${i}].assets[${k}].file`), kind: String((a && a.kind) || ""), width: Number(a && a.width) || 0, height: Number(a && a.height) || 0 })).filter((a) => a.file),
  }));
  if (outside.length) throw new Error(`${path.basename(file)} names files outside its folder, which LAUNCH_FILM_CONFINE does not allow: ${outside.join(", ")}`);
  // The kit's own notes that name an address its browser asked for and did
  // not reach, as easybrandkit 0.4.4 to 0.6.5 write them, as what its page
  // takes from another port of a site under development: kept apart
  // (unreached), so a
  // plan passes them on to say why the kit lacks what that address held, and
  // a render of its film does not say them again; cut when long, and no more
  // of them than easybrandkit writes (three and how many more).
  const unreached = (Array.isArray(raw.notes) ? raw.notes : []).filter(unreachedNote).slice(0, 4).map((note) => confine.said(note, 600));
  if (lists.length) throw new Error(`${path.basename(file)} names lists of other files where pictures go, whose files ffmpeg would open wherever they are, which LAUNCH_FILM_CONFINE does not allow: ${lists.join(", ")}`);
  const appStores = stores.filter((s) => /appstore|googleplay|play/i.test(s.type));
  const phoneScreens = appStores.flatMap((s) => s.assets.filter((a) => /screen/i.test(a.kind) && a.height > a.width));
  const appIcon = appStores.flatMap((s) => s.assets.filter((a) => /icon/i.test(a.kind)))[0] || null;
  const rated = (Array.isArray(raw.stores) ? raw.stores : []).find((st) => st && /appstore|googleplay|play/i.test(String(st.type)) && Number(st.rating) > 0);
  // What the brand says about itself on its profiles: often its tagline.
  const profiles = (Array.isArray(raw.stores) ? raw.stores : []).filter((st) => st && st.ok !== false && !/appstore|googleplay|play/i.test(String(st.type)))
    .map((st) => String(st.description || "").replace(/\s+/g, " ").trim()).filter(Boolean);
  return {
    dir,
    url: String(raw.url || ""),
    host,
    name: String(raw.name || (appStores[0] && appStores[0].name) || shownHost(host)).trim(),
    colors,
    accent,
    accent2,
    surface,
    darkSite: surface ? luminance(surface) < 0.2 : null,
    darkColour: dark[0] || null,
    headingFont: familyName(fonts.heading),
    bodyFont: familyName(fonts.body),
    logos,
    screens,
    phoneScreens,
    appIcon,
    stores: appStores,
    description: (appStores.find((s) => s.description) || {}).description || "",
    profiles,
    rating: rated ? { score: Number(rated.rating), count: Number(rated.ratings) || 0, store: String(rated.type) } : null,
    links: Array.isArray(raw.links) ? raw.links : [],
    // Set when the film is for an app given by its store page.
    app: raw.app && typeof raw.app === "object" ? { name: String(raw.app.name || ""), by: String(raw.app.by || ""), site: String(raw.app.site || "") } : null,
    text: wordsOf(raw.text),
    notes,
    unreached,
  };
}

// The look that suits a brand when none is asked for: a dark site gets the
// dark launch stage (aurora when its colours are vivid and cool), a serif
// headline the journal page, a consumer app with a vivid colour the pop
// fields, and a light site the Swiss grid.
const SERIFS = /serif|playfair|fraunces|lora|merriweather|georgia|times|garamond|baskerville|bodoni|caslon|crimson|spectral|newsreader|cormorant|libre caslon|tiempos|freight|domine|literata/i;
function pickLook(brand) {
  const font = `${brand.headingFont} ${brand.bodyFont}`;
  if (SERIFS.test(brand.headingFont) && !/sans/i.test(brand.headingFont)) return "journal";
  const vivid = brand.accent && saturation(brand.accent) > 0.55;
  if (brand.darkSite) {
    const h = brand.accent ? hue(brand.accent) : 0;
    return vivid && h >= 250 && h <= 330 ? "aurora" : "launch";
  }
  if (brand.stores.length && vivid && luminance(brand.accent) > 0.08) return "pop";
  if (brand.darkSite === null && /mono/i.test(font)) return "launch";
  return "gridline";
}

module.exports = { runEasybrandkit, easybrandkitCommands, namedEasybrandkit, unfetchable, tooOld, readBrand, brandText, lookAtBrand, pickLook, familyName, luminance, saturation, hue, normHex };
