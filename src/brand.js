"use strict";
// ─── the brand ─────────────────────────────────────────────────────────────
// What a film takes from the product: its name, colours, typefaces, logo
// captures, screens and store pages, read from an easybrandkit folder
// (`easybrandkit <url> --out <dir>` writes <dir>/brand.json and the pictures
// next to it). Paths in brand.json are relative to its folder.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { onPath, withoutOpeners, offTheDesktop } = require("./chrome");
const { track, tempDir, tempEnv, release, stopping, save } = require("./out");
const confine = require("./confine");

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
// one given (a command, or the path of easybrandkit's script), else
// LAUNCH_FILM_EASYBRANDKIT, else an easybrandkit installed on PATH, else
// easybrandkit 0.4.3 from npm through npx, then the same release from its
// GitHub repository when npm cannot give it, by the commit 0.4.3 was
// published from, which no one can move as a tag can be moved. The version
// is pinned, so a run never picks up another easybrandkit on its own.
function easybrandkitCommands(given = "") {
  const raw = String(given || process.env.LAUNCH_FILM_EASYBRANDKIT || "").trim();
  if (raw) {
    if (/\.(c?js|mjs)$/i.test(raw) && fs.existsSync(raw)) return [[process.execPath, raw]];
    return [raw.split(" ").filter(Boolean)];
  }
  const windows = process.platform === "win32";
  const installed = onPath(windows ? "easybrandkit.cmd" : "easybrandkit");
  if (installed) return [windows ? scriptOfInstalled(installed) : [installed]];
  const npx = windows ? scriptOfNpx() : ["npx"];
  return [[...npx, "-y", "easybrandkit@0.4.3"], [...npx, "-y", "github:MakersMCP/easybrandkit#e95088d7f366be18168c7583687a1e5d7f56bb53"]];
}

// On Windows npx and an installed easybrandkit are .cmd files. Node starts
// one only through a shell, and a shell would read the & and % of an address
// as its own, so the script behind it is run with Node, where it is found
// next to the .cmd file, as npm puts it.
function scriptOfInstalled(cmd) {
  const folder = path.join(path.dirname(cmd), "node_modules", "easybrandkit");
  try {
    const { bin } = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"));
    const script = path.join(folder, typeof bin === "string" ? bin : bin.easybrandkit);
    if (fs.existsSync(script)) return [process.execPath, script];
  } catch {
    // Not where npm puts it: started as it is, and refused with what to do.
  }
  return [cmd];
}

function scriptOfNpx() {
  const cmd = onPath("npx.cmd");
  const script = cmd ? path.join(path.dirname(cmd), "node_modules", "npm", "bin", "npx-cli.js") : null;
  return script && fs.existsSync(script) ? [process.execPath, script] : ["npx.cmd"];
}

const HOW = "Install easybrandkit (npm install -g easybrandkit), or point LAUNCH_FILM_EASYBRANDKIT (or --easybrandkit) at its skills/easybrandkit/scripts/easybrandkit.js, or give a kit you already have with --brand.";

// Runs easybrandkit for a URL into a folder. Resolves the path of brand.json.
// The next command is tried only when npx could not fetch easybrandkit; when
// easybrandkit ran and failed, running it again would fail the same way.
// namedBy: the address of the page that named the site, as an App Store
// listing names the maker's site (store.js), which easybrandkit then reads
// as a page it chose, held to its rule for one, and not as the address
// given (--named-by).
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

// The Chrome of easybrandkit 0.4.0 and older saves a file a page makes it
// download, of any size, into the Downloads folder of the user it runs as,
// where nothing removes it, as launch-film's own Chrome no longer does
// (chrome.js). 0.4.3, which launch-film runs through npx, refuses downloads,
// but one on PATH or named by LAUNCH_FILM_EASYBRANDKIT can be older. On Linux
// Chrome finds that folder in $XDG_CONFIG_HOME/user-dirs.dirs, so easybrandkit
// is given such a folder in the run's temp folder, `temp`, that names one
// there: a download goes with the run. The user's own fontconfig settings,
// which that folder would hide from Chrome, are linked into it.
function downloadsIn(temp, env) {
  const config = path.join(temp, "config");
  fs.mkdirSync(config);
  const downloads = path.join(temp, "downloads").replace(/["\\]/g, "\\$&");
  save(path.join(config, "user-dirs.dirs"), `XDG_DOWNLOAD_DIR="${downloads}"\n`);
  const fonts = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "fontconfig");
  if (fs.existsSync(fonts)) fs.symlinkSync(fonts, path.join(config, "fontconfig"));
  return { ...env, XDG_CONFIG_HOME: config };
}

// easybrandkit runs a Chrome of its own, which a stop or a failure of the
// run ends with it (out.js, watch). On Linux both get a temp folder of the
// run's own, so what they leave goes with it, a download among it.
// easybrandkit's own words name the folder it was given as the user knows it
// (ownWords): that is the run's copy of the folder's brand/, not a new file.
// A stop removes the temp folder itself once what uses it has been killed:
// removed here while Chrome still writes there, the removal's retries would
// hold the stop up past the moment a supervisor kills the run.
function runOnce([cmd, ...pre], url, dir, log, namedBy = "") {
  return new Promise((resolve, reject) => {
    const temp = process.platform === "linux" ? tempDir("launch-film-brand-") : null;
    const done = () => temp && !stopping() && release(temp);
    // The system short of a file descriptor or a process says so, as a
    // command that cannot start ffmpeg does (programs.js).
    const unstarted = (e) => {
      done();
      const short = require("./programs").short(e, "easybrandkit");
      reject(short ? Object.assign(new Error(short), { short: true }) : new Error(`easybrandkit could not be started (${e.message}). ${HOW}`));
    };
    // The Chrome easybrandkit starts takes its environment, and with it the
    // stand-ins that keep a page from starting a program and the session bus
    // that leads nowhere, which keeps it from the desktop's (chrome.js).
    let env;
    try {
      env = withoutOpeners(temp ? offTheDesktop(downloadsIn(temp, tempEnv(temp)), temp) : process.env);
    } catch (err) {
      done();
      return reject(err);
    }
    let child;
    try {
      child = track(spawn(cmd, [...pre, url, "--out", dir, ...(namedBy ? ["--named-by", namedBy] : [])], { stdio: ["ignore", "pipe", "pipe"], env }), { watch: true });
    } catch (e) {
      // A .cmd file on Windows, given without a shell.
      return unstarted(e);
    }
    // Its error listener first: one the system had no file descriptor for
    // has no pipes, and its error comes next (ffmpeg.js run).
    child.on("error", unstarted);
    if (!child.stdout) return;
    let out = "";
    // The start of what it said, where an easybrandkit older than 0.4.3,
    // given --named-by, names that option before its usage text.
    let start = "";
    child.stdout.on("data", (d) => {
      out = (out + d).slice(-3000);
      log(String(d));
    });
    child.stderr.on("data", (d) => {
      out = (out + d).slice(-3000);
      if (start.length < 3000) start += d;
      log(String(d));
    });
    child.on("close", (code) => {
      done();
      if (code === 0 && fs.existsSync(path.join(dir, "brand.json"))) return resolve(path.join(dir, "brand.json"));
      // npm's notices and warnings, as the one npx prints as it ends when a
      // newer npm is out, are not easybrandkit's words: its last two lines
      // are.
      const said = out.trim().split("\n").filter((line) => line.trim() && !/^npm (?:notice|warn)\b/i.test(line)).slice(-2).join(" ");
      // npm's own error lines mean npx could not fetch easybrandkit (no such
      // package, no network) before it ran; easybrandkit never prints them.
      const npm = /^npm (?:error|ERR!) code \S+/m.exec(out) || /^npm (?:error|ERR!) .+/m.exec(out);
      if (npm) reject(Object.assign(new Error(`easybrandkit could not be fetched (${npm[0].trim()}). ${HOW}`), { unfetched: true }));
      else if (namedBy && /Unknown option: --named-by/.test(start)) reject(Object.assign(new Error(`easybrandkit failed (exit ${code}): Unknown option: --named-by, which easybrandkit takes from 0.4.3 on`), { ownWords: true }));
      else if (/bot check/i.test(out)) reject(Object.assign(new Error(`${said} The brand could not be read: ask for the logo file and the main colors, or give a kit with --brand.`), { ownWords: true }));
      else reject(Object.assign(new Error(`easybrandkit failed (exit ${code})${said ? `: ${said}` : ""}`), { ownWords: true }));
    });
  });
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

// Whether a note of a kit is one easybrandkit 0.4.3 gives an address its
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
// (confine.js).
function readBrand(file) {
  const dir = path.dirname(path.resolve(file));
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  // One that holds null ended the plan in Node's own words, and one that
  // holds a list was planned as a brand with nothing in it.
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path.basename(file)} must hold an object, as easybrandkit's brand.json does`);
  const notes = [];
  const outside = [];
  const lists = [];
  const fileOf = (rel, where) => {
    if (!rel || typeof rel !== "string") return null;
    const out = confine.outside(dir, rel, path.basename(file));
    if (out) {
      outside.push(`${where} "${confine.said(rel)}" ${out}`);
      return null;
    }
    const abs = path.resolve(dir, rel);
    if (!fs.existsSync(abs)) {
      notes.push(`${confine.said(rel)} is listed in brand.json but missing`);
      return null;
    }
    const list = confine.listOf(abs);
    if (list) lists.push(`${where} "${confine.said(rel)}" is ${list}`);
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
  // not reach, as easybrandkit 0.4.3 writes them, as what its page takes from
  // another port of a site under development: kept apart (unreached), so a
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
    name: String(raw.name || (appStores[0] && appStores[0].name) || host || "").trim(),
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

module.exports = { runEasybrandkit, easybrandkitCommands, readBrand, pickLook, familyName, luminance, saturation, hue, normHex };
