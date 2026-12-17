"use strict";
// Loads launch-film's script in this fresh process, not as a program, as
// makersmcp and MakersMCP-Api load it to judge a call, and notes everything
// its load did: each read of the environment, each use of fs, net,
// child_process and the like by its own code (a read of a file by Node's
// loader, as it loads a module, is not its own), each listener and timer
// set, and whether the process's listeners, handles and exit code changed.
// Given a file of calls, it then runs build(readObject(call)) or
// build(readArgv(words)) over each with all of those made to throw, and the
// environment too, and notes what each call came to: taken, refused in
// build's words, or stopped by one of them. Writes its report as JSON.
// Usage: node purity.js <script> [calls.json]
const script = process.argv[2];
const callsFile = process.argv[3] || null;
const fs = require("fs");
const writeSync = fs.writeSync;
const calls = callsFile ? JSON.parse(fs.readFileSync(callsFile, "utf8")) : [];
const used = [];
const STUB = "PURITY-STUB ";
let phase = "load";
// Each function of a module, wrapped: noted when it is the script's own
// call, and once the load is done, made to throw for every caller, Node's
// loader too, so a module loaded then fails as well.
const watch = (label, target) => {
  for (const key of Object.keys(target)) {
    // A getter, as crypto's getRandomValues, is no function to replace.
    const own = Object.getOwnPropertyDescriptor(target, key);
    if (!own || !("value" in own) || !own.writable) continue;
    const fn = own.value;
    if (typeof fn !== "function" || /^[A-Z]/.test(key) || key === "promises") continue;
    target[key] = Object.assign(function (...args) {
      const caller = (new Error().stack || "").split("\n")[2] || "";
      if (phase === "build") {
        used.push({ phase, what: `${label}.${key}` });
        throw new Error(`${STUB}${label}.${key}`);
      }
      if (!caller.includes("node:internal/")) used.push({ phase, what: `${label}.${key}` });
      return fn.apply(this, args);
    }, fn);
  }
};
watch("fs", fs);
watch("fs.promises", fs.promises);
for (const name of ["net", "tls", "http", "https", "http2", "dns", "dgram", "child_process", "worker_threads", "crypto"]) watch(name, require(name));
watch("dns.promises", require("dns").promises);
for (const key of ["on", "addListener", "once", "prependListener", "prependOnceListener"]) {
  const fn = process[key];
  process[key] = function (event, ...rest) {
    used.push({ phase, what: `process.${key}(${String(event)})` });
    return fn.call(this, event, ...rest);
  };
}
for (const key of ["setTimeout", "setInterval", "setImmediate"]) {
  const fn = globalThis[key];
  globalThis[key] = function (...args) {
    used.push({ phase, what: key });
    return fn.apply(this, args);
  };
}
const env = [];
const real = process.env;
Object.defineProperty(process, "env", {
  configurable: true,
  writable: true,
  enumerable: true,
  value: new Proxy(real, {
    get(target, key) {
      if (typeof key !== "string") return Reflect.get(target, key);
      env.push({ phase, what: key });
      if (phase === "build") throw new Error(`${STUB}process.env.${key}`);
      return Reflect.get(target, key);
    },
    has(target, key) {
      env.push({ phase, what: `${String(key)}?` });
      if (phase === "build") throw new Error(`${STUB}process.env`);
      return Reflect.has(target, key);
    },
    ownKeys(target) {
      env.push({ phase, what: "*" });
      if (phase === "build") throw new Error(`${STUB}process.env`);
      return Reflect.ownKeys(target);
    },
    set(target, key, value) {
      env.push({ phase, what: `set ${String(key)}` });
      return Reflect.set(target, key, value);
    },
    deleteProperty(target, key) {
      env.push({ phase, what: `delete ${String(key)}` });
      return Reflect.deleteProperty(target, key);
    },
  }),
});
const state = () => ({
  listeners: Object.fromEntries(process.eventNames().map((name) => [String(name), process.listenerCount(name)])),
  handles: process.getActiveResourcesInfo(),
  exitCode: process.exitCode,
});
const before = state();
let kit = null;
let loadError = null;
try {
  kit = require(script);
} catch (err) {
  loadError = String((err && err.message) || err);
}
const after = state();
const load = { before, after, used: used.filter((u) => u.phase === "load"), env: env.filter((e) => e.phase === "load"), exports: kit ? Object.keys(kit) : [], loadError };
phase = "build";
const outcomes = calls.map((call) => {
  try {
    kit.build(call.argv ? kit.readArgv(call.argv) : kit.readObject(JSON.parse(JSON.stringify(call.object))));
    return { taken: true };
  } catch (err) {
    const message = String((err && err.message) || err);
    return message.startsWith(STUB) ? { stub: message.slice(STUB.length) } : { refused: message };
  }
});
phase = "report";
writeSync(1, `${JSON.stringify({ load, outcomes, build: { used: used.filter((u) => u.phase === "build"), env: env.filter((e) => e.phase === "build") } })}\n`);
