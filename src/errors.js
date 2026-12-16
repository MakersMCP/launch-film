"use strict";
// ─── a wrong argument ──────────────────────────────────────────────────────
// What params.js takes from the kit (its header, item a): a wrong argument,
// as the command line or the parameters give one, and what a file is that
// is no regular file or folder, in words. launch-film exits with 1 for a
// wrong argument, as it did before the parameters, and for every other
// failure: params.js never reads an error's exit code.

class ArgumentError extends Error {
  constructor(message) {
    super(message);
    this.name = "ArgumentError";
    this.exitCode = 1;
  }
}

// What a file is that is no regular file, in words: a named pipe, a socket
// or a device. null for a regular file or a folder. Given a stat of bigints
// too, as params.js gives one: only its methods are read.
function notFile(stat) {
  if (stat.isFile() || stat.isDirectory()) return null;
  return stat.isFIFO() ? "a named pipe" : stat.isSocket() ? "a socket" : stat.isCharacterDevice() || stat.isBlockDevice() ? "a device" : "no regular file";
}

module.exports = { ArgumentError, notFile };
