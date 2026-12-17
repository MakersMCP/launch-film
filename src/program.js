"use strict";
// ─── a program a kit starts by its name ────────────────────────────────────
// A program a kit starts by a bare name, as ffmpeg, ffprobe, npx or a
// browser, is found here, once a run, and started by the whole path found:
// never by the bare name, which the system then looks up itself, where the
// program starts. On Windows libuv looks in the folder the program starts
// in before PATH, and a kit's programs start in the folder the user runs it
// from by default, which can hold files downloaded from anywhere; on Linux
// and macOS an empty entry of PATH, ".", or any other relative entry stands
// for that folder too. So a program of that name put there would run in its
// place.
//
// The rule:
// 1. A bare name is looked for only in PATH's absolute folders, in their
//    order: an empty entry, "." and every other relative one are passed over.
// 2. It is looked for once a run, and the program is started by the whole
//    path found (findProgram keeps what it found for each name and PATH).
// 3. On Windows each folder is looked in for the name as it is, where it has
//    an extension, and then for the name with each extension of PATHEXT, in
//    its order, as cmd.exe looks: from absolute folders only, never from the
//    folder the program starts in.
// 4. A setting that names the program, as an override of the kit's, is taken
//    as a whole path; one with no folder in it, a bare name, is looked up as
//    above; and a path with a folder in it that is not whole is refused, as
//    it would be read from whatever folder the program starts in
//    (programPath).
// 5. What is said of a program not found, or of a setting refused, is the
//    kit's own: this file says only what it found.
//
// It holds nothing of any kit's but what it is given, so every kit takes it
// as it is.

const fs = require("fs");
const path = require("path");

// The path functions of `platform`'s system.
const pathOf = (platform) => (platform === "win32" ? path.win32 : path.posix);

// PATH as the system holds it: on Windows its name takes any case.
function pathText(env, platform) {
  if (platform !== "win32") return String(env.PATH ?? "");
  const key = Object.keys(env).find((name) => name.toUpperCase() === "PATH");
  return String((key && env[key]) ?? "");
}

// The folders a bare name is looked for in: PATH's absolute folders, in
// their order. On Windows a folder may stand in double quotes.
function folders({ env = process.env, platform = process.platform } = {}) {
  const p = pathOf(platform);
  return pathText(env, platform)
    .split(p.delimiter)
    .map((dir) => (platform === "win32" ? dir.trim().replace(/^"(.*)"$/, "$1") : dir))
    .filter((dir) => dir && p.isAbsolute(dir) && !(platform === "win32" && /^[\\/](?![\\/])/.test(dir)));
}

// The extensions of PATHEXT, in its order, in lower case.
function extensions(env) {
  const key = Object.keys(env).find((name) => name.toUpperCase() === "PATHEXT");
  return String((key && env[key]) || ".COM;.EXE;.BAT;.CMD")
    .split(";")
    .map((ext) => ext.trim().toLowerCase())
    .filter((ext) => /^\.[^.\\/:*?"<>|\s]+$/.test(ext));
}

// The names a program's name stands for: on Windows the name as it is,
// where it has an extension, and then the name with each of PATHEXT's;
// elsewhere the name alone.
function namesOf(name, { env = process.env, platform = process.platform } = {}) {
  if (platform !== "win32") return [name];
  return [...(path.win32.extname(name) ? [name] : []), ...extensions(env).map((ext) => `${name}${ext}`)];
}

// Each place a bare name is looked for, in order: every name of it
// (namesOf) in every folder (folders).
function placesOf(name, { env = process.env, platform = process.platform } = {}) {
  const p = pathOf(platform);
  return folders({ env, platform }).flatMap((dir) => namesOf(name, { env, platform }).map((each) => p.join(dir, each)));
}

// Whether the system would start `file`: a file that is there, not a
// folder, that this user may run; on Windows, which has no such bit, a file
// that is there.
function runnable(file, platform = process.platform) {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (platform !== "win32") fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// Whether `text` names a program by a bare name, with no folder in it.
function isBare(text, platform = process.platform) {
  return platform === "win32" ? !/[\\/]/.test(text) && !/^[A-Za-z]:/.test(text) : !text.includes("/");
}

// What findProgram has found, for each test of a place (accept), name and
// PATH: a program is looked for once a run, so the one a kit checked as it
// began is the one it starts.
let found = new WeakMap();
const DEFAULT = (platform) => (file) => runnable(file, platform);

// The whole path of the program `name`, a bare name, or null: the first of
// its places (placesOf) that `accept` takes, by default the first the system
// would start (runnable). A kit that judges a program more closely, as one
// whose interpreter is not there, gives its own `accept`.
function findProgram(name, { env = process.env, platform = process.platform, accept = null } = {}) {
  const test = accept || DEFAULT(platform);
  const key = accept || DEFAULT;
  if (!found.has(key)) found.set(key, new Map());
  const kept = found.get(key);
  const at = [name, platform, pathText(env, platform), platform === "win32" ? extensions(env).join(";") : ""].join("\0");
  if (!kept.has(at)) kept.set(at, placesOf(name, { env, platform }).find(test) || null);
  return kept.get(at);
}

// Forgets what findProgram found, as a test that puts programs in place
// between two looks needs.
function forgetPrograms() {
  found = new WeakMap();
}

// The program a setting names, or the program's own bare name where none is
// set (`value`): { file }, its whole path, the setting's own when it is a
// whole path, else the one its bare name finds; { relative: true } for a
// path with a folder in it that is not whole, which is refused, as it would
// be read from whatever folder the program starts in; { missing: true } for
// a bare name found in no folder of PATH. On Windows a whole path is the
// first of its names that is there (namesOf), as the system starts it, else
// the path as it is.
function programPath(value, { env = process.env, platform = process.platform, accept = null } = {}) {
  const text = String(value);
  if (isBare(text, platform)) {
    const file = findProgram(text, { env, platform, accept });
    return file ? { file } : { missing: true };
  }
  const p = pathOf(platform);
  if (!p.isAbsolute(text) || (platform === "win32" && /^[\\/](?![\\/])/.test(text))) return { relative: true };
  if (platform !== "win32") return { file: text };
  return { file: namesOf(text, { env, platform }).find((each) => fs.existsSync(each)) || text };
}

module.exports = { findProgram, programPath, placesOf, folders, namesOf, runnable, isBare, forgetPrograms };
