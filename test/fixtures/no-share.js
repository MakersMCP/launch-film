"use strict";

// Loaded with --require before the kit: stands in for Windows where the shares \\nas.example
// and \\files.example cannot be reached. Whatever is asked of one ends in UNKNOWN there, also
// a look that wants no error for what is not there, and only existsSync says no. With
// SHARE_ANSWERS=EPERM they are there and shut to this user. A Windows that runs the tests asks
// no network this way.

const fs = require("node:fs");

const ANSWERS = {
  UNKNOWN: { errno: -4094, words: "unknown error" },
  EPERM: { errno: -4048, words: "operation not permitted" },
};
const code = process.env.SHARE_ANSWERS || "UNKNOWN";
const ON_SHARE = /^[\\/]{1,2}(?:.*@)?(?:nas|files)\.example(?:[\\/]|$)/;

function unreachable(ask, syscall) {
  return (at, ...rest) => {
    if (!ON_SHARE.test(String(at))) return ask(at, ...rest);
    const { errno, words } = ANSWERS[code];
    throw Object.assign(new Error(`${code}: ${words}, ${syscall} '${at}'`), { errno, code, syscall, path: at });
  };
}
const { existsSync, realpathSync } = fs;
for (const syscall of ["lstat", "stat", "mkdir"]) fs[`${syscall}Sync`] = unreachable(fs[`${syscall}Sync`], syscall);
fs.realpathSync = unreachable(realpathSync, "realpath");
fs.realpathSync.native = unreachable(realpathSync.native, "realpath");
fs.existsSync = (at) => !ON_SHARE.test(String(at)) && existsSync(at);
