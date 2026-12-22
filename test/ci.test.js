"use strict";
// What the tests need where CI runs them (.github/workflows/test.yml).
// GitHub's runners set CI, and its ubuntu-latest runner comes with Google
// Chrome. Where launch-film finds no Chrome, or can start none from the
// tests' temp folders (tmp.js noChromeHere), each test that starts Chrome is
// skipped with its reason, and a run that skipped them all passed as well.
// On CI such a run fails instead, unless its job runs without Chrome on
// purpose and says why in LAUNCH_FILM_TESTS_WITHOUT_CHROME, as test.yml's
// ffmpeg-4-4 job does. Elsewhere it is skipped, as those tests are.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { findChrome } = require("../src/chrome");
const { shortTmp, noChromeHere } = require("./tmp");

// CI set to anything but "", "0" or "false".
const onCi = (env) => !["", "0", "false"].includes(String(env.CI || "").trim().toLowerCase());
const without = String(process.env.LAUNCH_FILM_TESTS_WITHOUT_CHROME || "").trim();
// Node 22's test runner skips a test whose skip is a string, an empty one
// too, and then a failure in it ends no run: the test that runs has false.
const elsewhere = !onCi(process.env) ? "not on CI" : without ? `the job runs without Chrome: ${without}` : false;

test("on CI the tests that start Chrome find one and can start it from the tests' temp folders, unless the job says it runs without Chrome", { skip: elsewhere }, () => {
  const skipped = "so each test that starts Chrome would be skipped and the run would pass";
  assert.ok(findChrome(), `no Chrome was found, ${skipped}: give the job a Chrome, or say why it runs without one in LAUNCH_FILM_TESTS_WITHOUT_CHROME`);
  assert.equal(noChromeHere, false, `${noChromeHere}, ${skipped}`);
});

// The test above, run on its own in a test runner of its own, with the
// environment of a runner of CI or of a machine elsewhere. LAUNCH_FILM_CHROME
// names a file that is there, Node itself, which findChrome takes for a
// Chrome found, or one that is not; TMPDIR is a short folder of its own, or
// one whose path holds a ":", from which launch-film starts no Chrome on
// Linux.
test("a run on CI that finds no Chrome, or can start none from its temp folder, fails, and one that can, one elsewhere and one whose job says it runs without Chrome do not", { timeout: 120_000 }, () => {
  const missing = path.join(shortTmp(), "no-chrome");
  const run = (env, temp = shortTmp()) => {
    const all = { ...process.env, TMPDIR: temp };
    // Node runs no test file from inside another one while this is set.
    delete all.NODE_TEST_CONTEXT;
    for (const name of ["CI", "LAUNCH_FILM_TESTS_WITHOUT_CHROME", "LAUNCH_FILM_CHROME", "CHROME_PATH"]) delete all[name];
    Object.assign(all, env);
    const ran = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "--test-name-pattern=^on CI ", __filename], { env: all, encoding: "utf8", timeout: 60_000 });
    const line = ran.stdout.split("\n").find((l) => /^(not )?ok \d+ - on CI /.test(l));
    assert.ok(line, `the test of CI did not run:\n${ran.stdout}${ran.stderr}`);
    return { status: ran.status, line: line.replace(/^(not )?ok \d+ - on CI .*? Chrome( #|$)/, "$1ok$2"), said: ran.stdout };
  };
  const failed = run({ CI: "true", LAUNCH_FILM_CHROME: missing });
  assert.equal(failed.status, 1, failed.said);
  assert.equal(failed.line, "not ok");
  assert.match(failed.said, /no Chrome was found, so each test that starts Chrome would be skipped and the run would pass: give the job a Chrome, or say why it runs without one in LAUNCH_FILM_TESTS_WITHOUT_CHROME/);
  const found = run({ CI: "true", LAUNCH_FILM_CHROME: process.execPath });
  assert.equal(found.status, 0, found.said);
  assert.equal(found.line, "ok");
  if (process.platform === "linux") {
    const colon = path.join(shortTmp(), "a:b");
    fs.mkdirSync(colon);
    const there = run({ CI: "true", LAUNCH_FILM_CHROME: process.execPath }, colon);
    assert.equal(there.status, 1, there.said);
    assert.equal(there.line, "not ok");
    assert.match(there.said, /run the tests with a TMPDIR whose path has no ":", so each test that starts Chrome would be skipped and the run would pass/);
  }
  const said = run({ CI: "true", LAUNCH_FILM_CHROME: missing, LAUNCH_FILM_TESTS_WITHOUT_CHROME: "a job of ffmpeg 4.4.2 alone" });
  assert.equal(said.status, 0, said.said);
  assert.equal(said.line, "ok # SKIP the job runs without Chrome: a job of ffmpeg 4.4.2 alone");
  for (const elsewhere of [{}, { CI: "" }, { CI: "0" }, { CI: "false" }]) {
    const off = run({ ...elsewhere, LAUNCH_FILM_CHROME: missing });
    assert.equal(off.status, 0, off.said);
    assert.equal(off.line, "ok # SKIP not on CI", JSON.stringify(elsewhere));
  }
  assert.ok(onCi({ CI: "true" }) && onCi({ CI: "1" }) && !onCi({}));
});

// The jobs of a workflow, each with its lines, comments left out.
function jobsOf(file) {
  const text = fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", file), "utf8");
  const jobs = {};
  let name = null;
  for (const line of text.slice(text.indexOf("\njobs:\n") + 1).split("\n").slice(1)) {
    if (/^\s*#/.test(line)) continue;
    const head = /^ {2}([\w-]+):\s*$/.exec(line);
    if (head) name = head[1];
    else if (name && /^\s/.test(line)) jobs[name] += `${line}\n`;
    if (head) jobs[name] = "";
  }
  return jobs;
}

// A job that said it runs without Chrome where Chrome is there would skip
// the tests that start it, and pass.
test("of the workflows' jobs only test.yml's ffmpeg-4-4, a container with no Chrome, says it runs without Chrome", () => {
  const saying = [];
  for (const file of ["test.yml", "publish.yml"]) {
    const jobs = jobsOf(file);
    assert.ok(Object.keys(jobs).length > 0, file);
    for (const [job, lines] of Object.entries(jobs)) if (lines.includes("LAUNCH_FILM_TESTS_WITHOUT_CHROME")) saying.push(`${file} ${job}`);
  }
  assert.deepEqual(saying, ["test.yml ffmpeg-4-4"]);
  const jobs = jobsOf("test.yml");
  assert.deepEqual(Object.keys(jobs), ["test", "ffmpeg-4-4"]);
  assert.match(jobs["ffmpeg-4-4"], /^ {4}container: ubuntu:22\.04$/m);
  assert.doesNotMatch(jobs.test, /container:/);
});

// The tests run on each runner the README names, Ubuntu 22.04 as the hosted
// service runs it among them, with Node.js 22, the lowest launch-film takes,
// and 24; each job runs on when another fails, lets Chrome's sandbox start
// and prints its ffmpeg's version before the tests; and a release is
// published only once all of them have passed. A workflow edit that drops
// one would otherwise show only at a release.
test("the workflows test on ubuntu-22.04, ubuntu-24.04 and ubuntu-latest with Node.js 22 and 24, let Chrome start and print ffmpeg's version before the tests, and publish only once those passed", () => {
  for (const [file, names] of [["test.yml", ["test", "ffmpeg-4-4"]], ["publish.yml", ["test", "publish"]]]) {
    const jobs = jobsOf(file);
    assert.deepEqual(Object.keys(jobs), names, file);
    const run = jobs.test;
    assert.match(run, /^ {6}fail-fast: false$/m, file);
    assert.match(run, /^ {8}os: \[ubuntu-22\.04, ubuntu-24\.04, ubuntu-latest\]$/m, file);
    assert.match(run, /^ {8}node: \[22, 24\]$/m, file);
    assert.match(run, /^ {4}runs-on: \$\{\{ matrix\.os \}\}$/m, file);
    assert.match(run, /^ {10}node-version: \$\{\{ matrix\.node \}\}$/m, file);
    assert.match(run, /^ {8}run: if \[ -e \/proc\/sys\/kernel\/apparmor_restrict_unprivileged_userns \]; then sudo sysctl -w kernel\.apparmor_restrict_unprivileged_userns=0; fi$/m, file);
    const at = (text) => run.indexOf(text);
    assert.ok(at("apparmor_restrict_unprivileged_userns=0") > 0 && at("ffmpeg -version | head -1") > 0, `${file}: a step is missing`);
    assert.ok(at("npm test") > at("apparmor_restrict_unprivileged_userns=0") && at("npm test") > at("ffmpeg -version | head -1"), `${file}: the tests run before Chrome is let start or ffmpeg is there`);
  }
  const publish = jobsOf("publish.yml").publish;
  assert.match(publish, /^ {4}needs: test$/m);
  assert.match(publish, /npm publish --provenance --access public/);
});

// GitHub lets a job go on for six hours, and an apt-get that hangs holds it for
// as long. A release's tag is no branch: its tests ran twice at once.
test("each job of the workflows ends by itself, and so does each step that runs apt-get, and test.yml runs for branches and no tag", () => {
  const limits = { "test.yml": { test: 60, "ffmpeg-4-4": 40 }, "publish.yml": { test: 60, publish: 15 } };
  for (const [file, jobs] of Object.entries(limits)) {
    const lines = jobsOf(file);
    assert.deepEqual(Object.keys(lines), Object.keys(jobs), file);
    for (const [job, minutes] of Object.entries(jobs)) {
      assert.deepEqual([...lines[job].matchAll(/^ {4}timeout-minutes: (\d+)$/gm)].map((m) => Number(m[1])), [minutes], `${file} ${job}`);
      for (const step of lines[job].split(/^ {6}- /m).slice(1)) if (step.includes("apt-get")) assert.match(step, /^ {8}timeout-minutes: 30$/m, `${file} ${job}: ${step}`);
    }
  }
  const text = fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", "test.yml"), "utf8");
  assert.match(text, /^on:\n {2}push:\n {4}branches: \["\*\*"\]\n {2}pull_request:\n/m);
});
