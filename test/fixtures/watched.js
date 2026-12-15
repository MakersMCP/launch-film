"use strict";

// Loaded with --require before the kit: each time the run starts a program,
// through any of child_process's ways, and each time it looks at, opens,
// reads or makes something inside the folder WATCHED_FOLDER names, notes
// whether the file WATCHED_FILE names is still there, a line in the file
// WATCHED_LOG names. A --params-once file has to be gone before the first.

const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");

const file = process.env.WATCHED_FILE;
const folder = path.resolve(process.env.WATCHED_FOLDER);
const log = process.env.WATCHED_LOG;
const exists = fs.existsSync;
const append = fs.appendFileSync;
const note = (what) => append(log, `${exists(file) ? "there" : "gone"} ${what}\n`);
for (const name of ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync", "fork"]) {
  const original = cp[name];
  cp[name] = function (...args) {
    note(`${name} ${JSON.stringify(String(args[0]))}`);
    return original.apply(this, args);
  };
}
const inside = (at) => {
  try {
    const p = path.resolve(String(at));
    return p === folder || p.startsWith(folder + path.sep);
  } catch {
    return false;
  }
};
for (const name of ["statSync", "lstatSync", "existsSync", "readdirSync", "mkdirSync", "openSync", "readFileSync", "accessSync"]) {
  const original = fs[name];
  fs[name] = function (at, ...rest) {
    if (inside(at)) note(`${name} ${JSON.stringify(path.relative(folder, path.resolve(String(at))))}`);
    return original.call(this, at, ...rest);
  };
}
