"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { easybrandkitCommands, namedEasybrandkit, runEasybrandkit } = require("../src/brand");
const { EASYBRANDKIT } = require("../src/pins");

const { tmp, longFolder, shortTmp, noChromeHere, sh, alive, end, pidIn, SAVES_PID, EASYBRANDKIT_START } = require("./tmp");

// The releases launch-film runs through npx, from npm and from GitHub.
const NPM_SPEC = `easybrandkit@${EASYBRANDKIT.release}`;
const GITHUB_SPEC = `github:MakersMCP/easybrandkit#${EASYBRANDKIT.commit}`;
// The oldest it runs, and a script that answers --version as that one does,
// and nothing else.
const LEAST = EASYBRANDKIT.least;
const VERSION_ONLY = `if (process.argv.includes("--version")) { process.stdout.write("${LEAST}\\n"); process.exit(0); }\n`;
// What a plan says to do where it cannot fetch or start easybrandkit: the
// install it names is the release launch-film runs, as SKILL.md's is.
const INSTALL_HOW = `Install easybrandkit (npm install -g easybrandkit@${EASYBRANDKIT.release}), or point LAUNCH_FILM_EASYBRANDKIT (or --easybrandkit) at its skills/easybrandkit/scripts/easybrandkit.js, or give a kit you already have with --brand.`;

// Runs fn with PATH set to dir alone and LAUNCH_FILM_EASYBRANDKIT unset.
async function withPath(dir, fn) {
  const saved = [process.env.LAUNCH_FILM_EASYBRANDKIT, process.env.PATH];
  delete process.env.LAUNCH_FILM_EASYBRANDKIT;
  process.env.PATH = dir;
  try {
    return await fn();
  } finally {
    if (saved[0] === undefined) delete process.env.LAUNCH_FILM_EASYBRANDKIT;
    else process.env.LAUNCH_FILM_EASYBRANDKIT = saved[0];
    process.env.PATH = saved[1];
  }
}

// A stand-in for npx: it notes each package it is asked for (--package) in
// npx.log, and in npx.calls the folder it was started in and every argument
// it was given, a call a line, tab between, and runs the node code given for
// that package with the stdin it was given, where `params` holds the
// parameters launch-film wrote there, `project` the folder it was given as
// npm's project (--prefix) and `npx` its own path.
async function withFakeNpx(cases, fn) {
  const dir = tmp();
  const npx = path.join(dir, "npx");
  const lines = Object.entries(cases).map(([spec, code], i) => {
    const file = path.join(dir, `package-${i}.js`);
    fs.writeFileSync(file, `const params = (() => { try { return JSON.parse(require("fs").readFileSync(0, "utf8")); } catch { return null; } })();\nconst [project, npx] = process.argv.slice(2);\n${code}\n`);
    return `  "--package=${spec}") exec ${sh(process.execPath)} ${sh(file)} "\${2#--prefix=}" "$0" ;;`;
  });
  const notes = ['echo "${3#--package=}" >> "$0.log"', 'printf "%s" "$(pwd)" >> "$0.calls"', 'printf "\\t%s" "$@" >> "$0.calls"', 'echo >> "$0.calls"'];
  fs.writeFileSync(npx, ["#!/bin/sh", ...notes, 'case "$3" in', ...lines, "esac", ""].join("\n"), { mode: 0o755 });
  const calls = () => fs.readFileSync(`${npx}.calls`, "utf8").trim().split("\n").map((line) => line.split("\t"));
  await withPath(dir, () => fn(dir, () => fs.readFileSync(`${npx}.log`, "utf8").trim().split("\n"), calls));
}

const NOT_ON_NPM = 'process.stderr.write("npm error code E404\\nnpm error 404 Not Found - GET https://registry.npmjs.org/easybrandkit - Not found\\n"); process.exit(1);';
const WRITES_KIT = 'require("fs").mkdirSync(params.out, { recursive: true }); require("fs").writeFileSync(params.out + "/brand.json", "{}");';
const CANNOT_OPEN = 'process.stdout.write("Opening " + params.url + "...\\n"); process.stderr.write("easybrandkit: Could not open " + params.url + ": net::ERR_CONNECTION_REFUSED\\n"); process.exit(1);';
const noShell = process.platform === "win32" && "the stand-in npx is a shell script";
// The name npx is looked for by.
const NPX = process.platform === "win32" ? "npx.cmd" : "npx";

test("the easybrandkit to run: the one a path names, one on PATH that is no older than the least launch-film runs, else npm and then GitHub through npx", async () => {
  const dir = fs.realpathSync.native(tmp());
  const script = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(script, VERSION_ONLY);
  assert.deepEqual(easybrandkitCommands(script), [[process.execPath, script]]);
  await withPath(dir, () => {
    // npx is started by its whole path, found in PATH's absolute folders
    // (src/program.js), as it starts in the root folder, where its bare name
    // would be looked up again; with none there, easybrandkit cannot be
    // fetched, which is said before any work, where its bare name was run
    // and failed once the plan was under way.
    assert.throws(() => easybrandkitCommands(), { message: `npx is not in your PATH's absolute folders, so easybrandkit cannot be fetched. ${INSTALL_HOW}` });
    const npx = path.join(dir, NPX);
    fs.writeFileSync(npx, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const fetched = [[npx, "-y", `--package=${NPM_SPEC}`, "easybrandkit"], [npx, "-y", `--package=${GITHUB_SPEC}`, "easybrandkit"]];
    assert.deepEqual(easybrandkitCommands(), fetched);
    // One on PATH runs only from the least on: an older one, or one that
    // gives no version, is passed over for npx, as on Windows is each of
    // these: Node starts no .cmd file, and there is no script behind it.
    const installed = path.join(dir, process.platform === "win32" ? "easybrandkit.cmd" : "easybrandkit");
    const runs = process.platform === "win32" ? fetched : [[installed]];
    for (const [answer, gives] of [[LEAST, runs], ["0.12.0", runs], ["1.0.0", runs], ["0.4.5", fetched], ["0.5.0", fetched], [`${LEAST}-beta.1`, fetched], ["", fetched], ["not a version", fetched]]) {
      fs.writeFileSync(installed, `#!/bin/sh\n[ "$1" = --version ] && echo ${sh(answer)}\nexit 0\n`, { mode: 0o755 });
      assert.deepEqual(easybrandkitCommands(), gives, answer);
    }
  });
});

// What easybrandkit said last is told with the failure: launch-film kept
// only the last 3000 characters it wrote, so a last line past them, as one
// naming an address of thousands of characters, came without its start,
// where easybrandkit says what went wrong; and then cut a long line in its
// middle, where easybrandkit's reason stood between two paths of thousands
// of bytes (launch-film's verify). A long word, as a path or an address,
// keeps its start and its end, and the words around it stay whole.
test("easybrandkit's last line, however long, is told whole but for the middle of a long path or address, so what it says went wrong stays", async () => {
  const dir = fs.realpathSync.native(tmp());
  const script = path.join(dir, "easybrandkit.js");
  const long = `https://acme.example/${"a".repeat(8000)}`;
  const folder = `/home/me/${"f".repeat(4040)}`;
  const lines = [
    `easybrandkit: Could not open ${long}: net::ERR_FAILED`,
    `The kit could not be made in ${folder}: ${folder}/.easybrandkit-part-1234567-0a1b2c3d: name too long (ENAMETOOLONG). ${folder} was not made.`,
  ];
  for (const line of lines) {
    fs.writeFileSync(script, `${VERSION_ONLY}process.stderr.write(${JSON.stringify(`${line}\n`)}); process.exit(1);\n`);
    await assert.rejects(runEasybrandkit("https://acme.example", path.join(dir, "kit"), { command: script }), (err) => {
      const told = err.message.replace(/^easybrandkit failed \(exit 1\): /, "");
      assert.ok(told !== err.message, err.message);
      // Each long word as its start and its end, the rest as written.
      const words = line.split(" ");
      const said = told.split(" ");
      assert.equal(said.length, words.length);
      for (const [i, word] of words.entries()) {
        if (word.length <= 200) assert.equal(said[i], word);
        else assert.equal(said[i], `${word.slice(0, 98)}...${word.slice(-98)}`);
      }
      assert.match(told, /\(ENAMETOOLONG\)|net::ERR_FAILED$/);
      return true;
    });
  }
  // A line of many words that is still too long keeps its start and end.
  const many = Array.from({ length: 2000 }, (_, i) => `word${i}`).join(" ");
  fs.writeFileSync(script, `${VERSION_ONLY}process.stderr.write(${JSON.stringify(`${many}\n`)}); process.exit(1);\n`);
  await assert.rejects(runEasybrandkit("https://acme.example", path.join(dir, "kit"), { command: script }), (err) => {
    assert.ok(err.message.length < 3100, String(err.message.length));
    assert.match(err.message, /: word0 word1 .*\.\.\..* word1999$/);
    return true;
  });
});

// --easybrandkit and LAUNCH_FILM_EASYBRANDKIT take a path alone of
// easybrandkit's own file (brand.js namedEasybrandkit). 0.3.2 split a value
// that named no script on spaces and ran what it got, so a value an agent
// filled in could run any program, as `node -e ...` does, whose code needs
// no space; and a path alone that named another program would still start
// it with the address first, which npx fetches as a package and runs.
const HOW = "give the path of easybrandkit's skills/easybrandkit/scripts/easybrandkit.js or of the easybrandkit that npm installed";
const FULL = HOW.replace("the path", "the full path");
const LINE = "names no file, and a command with its arguments is not taken";
const BARE = "names no program in your PATH's absolute folders, where a name alone is looked for, and a command with its arguments is not taken";
const RELATIVE = "is not a full path, and a command with its arguments is not taken";
const NOT_EBK = `is not easybrandkit's script (easybrandkit.js, .cjs or .mjs) or program (${process.platform === "win32" ? "easybrandkit.cmd" : "easybrandkit"})`;

test("the easybrandkit given, or named by LAUNCH_FILM_EASYBRANDKIT, is a path alone of easybrandkit's own script or program, links followed, and anything else is refused with what to give", () => {
  const dir = fs.realpathSync.native(tmp());
  const tools = path.join(dir, "my tools");
  fs.mkdirSync(tools);
  const script = path.join(tools, "easybrandkit.js");
  fs.writeFileSync(script, VERSION_ONLY);
  const program = path.join(tools, "easybrandkit");
  fs.writeFileSync(program, `#!/bin/sh\nif [ "$1" = --version ]; then echo ${LEAST}; exit 0; fi\nexit 1\n`, { mode: 0o755 });
  const plain = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(plain, VERSION_ONLY);
  const text = path.join(dir, "notes.txt");
  fs.writeFileSync(text, "", { mode: 0o644 });
  // Programs and scripts that are not easybrandkit's, as npx and its script
  // are, which fetch the address they are handed first and run it.
  const npx = path.join(dir, "npx");
  fs.writeFileSync(npx, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const npxCli = path.join(dir, "npx-cli.js");
  fs.writeFileSync(npxCli, "");
  const run = (file) => [[process.execPath, file]];
  const cases = [
    // A path with a space in it is one path, never split.
    [script, run(script)],
    [`${tools}${path.sep}.${path.sep}easybrandkit.js`, run(script)],
    ["my-easybrandkit --flag", BARE, RELATIVE],
    ["node -e process.exit(0)", BARE, RELATIVE],
    [`node ${script}`, LINE, RELATIVE],
    [path.join(dir, "no-such-easybrandkit.js"), "names no file"],
    [dir, "is a folder"],
    [text, NOT_EBK],
    [npx, NOT_EBK],
    [npxCli, NOT_EBK],
    // A blank value is refused, not taken for none.
    [" ", "names no file"],
    // A relative path is the option's, read from the folder the run is in;
    // the variable is set once for every run and takes a full path. No
    // relative path leads to another drive of Windows'.
    ...[path.relative(process.cwd(), plain)].filter((rel) => !path.isAbsolute(rel)).map((rel) => [rel, run(plain), "is not a full path"]),
  ];
  if (process.platform !== "win32") {
    cases.push([program, [[program]]]);
    const stopped = path.join(dir, "kept", "easybrandkit");
    fs.mkdirSync(path.dirname(stopped));
    fs.writeFileSync(stopped, "#!/bin/sh\nexit 1\n", { mode: 0o644 });
    cases.push([stopped, "is a program this user may not run"]);
    // A link is judged by the file it leads to, under that file's name: one
    // named easybrandkit that leads to npx is npx, and one by any name that
    // leads to easybrandkit's script is that script, as npm links it.
    const links = path.join(dir, "links");
    fs.mkdirSync(links);
    fs.symlinkSync(npx, path.join(links, "easybrandkit"));
    cases.push([path.join(links, "easybrandkit"), `leads to "${npx}", which ${NOT_EBK}`]);
    fs.symlinkSync(script, path.join(links, "launcher"));
    cases.push([path.join(links, "launcher"), run(script)]);
    // .. after a link is taken from where the link leads, as the system
    // takes it, never by cutting the path's text.
    fs.mkdirSync(path.join(dir, "real", "sub"), { recursive: true });
    fs.writeFileSync(path.join(dir, "real", "easybrandkit.js"), VERSION_ONLY);
    fs.symlinkSync(path.join(dir, "real", "sub"), path.join(links, "sub"));
    cases.push([[links, "sub", "..", "easybrandkit.js"].join(path.sep), run(path.join(dir, "real", "easybrandkit.js"))]);
  }
  const saved = process.env.LAUNCH_FILM_EASYBRANDKIT;
  try {
    for (const [value, gives, named = gives] of cases) {
      delete process.env.LAUNCH_FILM_EASYBRANDKIT;
      const given = () => easybrandkitCommands(value);
      if (Array.isArray(gives)) assert.deepEqual(given(), gives, value);
      else assert.throws(given, { message: `--easybrandkit "${value}" ${gives}: ${HOW}` }, value);
      process.env.LAUNCH_FILM_EASYBRANDKIT = value;
      const fromVariable = () => easybrandkitCommands();
      if (Array.isArray(named)) assert.deepEqual(fromVariable(), named, value);
      else assert.throws(fromVariable, { message: `LAUNCH_FILM_EASYBRANDKIT "${value}" ${named}: ${FULL}` }, value);
    }
    // An empty variable is none.
    process.env.LAUNCH_FILM_EASYBRANDKIT = "";
    assert.equal(namedEasybrandkit(""), null);
  } finally {
    if (saved === undefined) delete process.env.LAUNCH_FILM_EASYBRANDKIT;
    else process.env.LAUNCH_FILM_EASYBRANDKIT = saved;
  }
});

test("an easybrandkit given as a command line, or as a program that is not easybrandkit's, runs nothing: the run is refused with what to give", async () => {
  const dir = tmp();
  const ran = path.join(dir, "ran");
  const line = `node -e require("fs").writeFileSync(${JSON.stringify(ran)},"")`;
  await assert.rejects(runEasybrandkit("http://127.0.0.1:9/", path.join(dir, "out"), { command: line }), { message: `--easybrandkit "${line}" ${LINE}: ${HOW}` });
  // npx, given the address first, would fetch what it serves as a package
  // and run it.
  const programs = fs.realpathSync.native(tmp());
  const npx = path.join(programs, "npx");
  fs.writeFileSync(npx, `#!/bin/sh\n: > ${JSON.stringify(ran)}\n`, { mode: 0o755 });
  const npxCli = path.join(programs, "npx-cli.js");
  fs.writeFileSync(npxCli, `require("fs").writeFileSync(${JSON.stringify(ran)}, "");\n`);
  for (const program of [npx, npxCli]) {
    await assert.rejects(runEasybrandkit("http://127.0.0.1:9/", path.join(dir, "out"), { command: program }), { message: `--easybrandkit "${program}" ${NOT_EBK}: ${HOW}` });
  }
  assert.ok(!fs.existsSync(ran), "the command line or the program ran");
  assert.ok(!fs.existsSync(path.join(dir, "out")));
});

// The words people read name the release launch-film runs through npx, and
// the commit of its GitHub fallback, as the code pins them: a pin raised in
// the code alone left the README's npx commands on the release before.
// A folder with a program named npx in it, which easybrandkitCommands takes
// to fetch easybrandkit with, as it takes npx only by its whole path.
const withNpx = () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, NPX), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  return dir;
};

test("the README, SKILL.md and THIRD_PARTY.md name the easybrandkit release and commit that launch-film runs", async () => {
  const [npm, github] = (await withPath(withNpx(), () => easybrandkitCommands())).map((command) => command.find((arg) => arg.startsWith("--package=")).slice("--package=".length));
  const version = npm.replace("easybrandkit@", "");
  const skill = path.join("skills", "launch-film", "SKILL.md");
  // Each file, and the kinds of mention it has to hold at least once.
  for (const [name, kinds] of [["README.md", ["npm", "tested", "runs"]], [skill, ["npm"]], ["THIRD_PARTY.md", ["npm", "github", "published"]]]) {
    const text = fs.readFileSync(path.join(__dirname, "..", name), "utf8");
    const all = (pattern) => [...text.matchAll(pattern)].map((m) => m[1]);
    const found = {
      npm: all(/(easybrandkit@\d+\.\d+\.\d+)/g),
      github: all(/(github:MakersMCP\/easybrandkit#[^`\s,)]+)/g),
      runs: all(/easybrandkit (\d+\.\d+\.\d+), which this release runs/g),
      tested: all(/tested with easybrandkit (\d+\.\d+\.\d+)/g),
      published: all(/commit (\d+\.\d+\.\d+) was published from/g),
    };
    for (const one of found.npm) assert.equal(one, npm, name);
    for (const one of found.github) assert.equal(one, github, name);
    for (const one of [...found.runs, ...found.tested, ...found.published]) assert.equal(one, version, name);
    for (const kind of kinds) assert.ok(found[kind].length, `${name} names no ${kind}`);
  }
});

// npx started in the user's own folder with easybrandkit's package can run a
// program put in a node_modules folder there or in any folder above it, as
// the npm test below shows with its "old" call, the command 0.3.2's README
// and SKILL.md gave for more time. So the words people read have easybrandkit
// run by hand only once npm installed it, and the one npx command for it they
// name is the one launch-film starts itself, in the root folder. The skill has
// the agent tell the user to install it, as SKILL.md does where npx could not
// fetch it: an agent's own npm install -g fails where npm's global folder is
// the system's, as with Ubuntu's npm and /usr/local, and puts a program on the
// user's PATH. A command is an inline code span or a line of a fenced block.
test("the README and SKILL.md give easybrandkit more time as an installed program, which the skill has the user install, and name no npx command for it but the one launch-film starts in the root folder", async () => {
  const [npm] = (await withPath(withNpx(), () => easybrandkitCommands())).map((command) => command.find((arg) => arg.startsWith("--package=")).slice("--package=".length));
  const own = `npx -y --package=${npm} easybrandkit`;
  for (const name of ["README.md", path.join("skills", "launch-film", "SKILL.md")]) {
    const raw = fs.readFileSync(path.join(__dirname, "..", name), "utf8");
    const fence = /^```[^\n]*\n([\s\S]*?)^```/gm;
    const lines = [...raw.matchAll(fence)].flatMap((m) => m[1].split("\n"));
    const spans = [...raw.replace(fence, "").matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const npx = [...lines, ...spans].map((code) => code.replace(/\s+/g, " ").trim()).filter((code) => /^(?:npx|npm (?:exec|x)) .*\beasybrandkit\b/.test(code));
    const text = raw.replace(/\s+/g, " ");
    if (name === "README.md") {
      assert.deepEqual(npx, [own], `${name} has easybrandkit run through npx`);
      assert.equal(text.split(`launch-film runs it with \`${own}\`, started in the root folder`).length, 2, `${name} no longer says once that launch-film starts ${own} in the root folder`);
      assert.ok(text.includes("Do not run it through npx in your own folder"), `${name} no longer says not to run easybrandkit through npx`);
    } else {
      assert.deepEqual(npx, [], `${name} has easybrandkit run through npx`);
    }
    // The run itself is easybrandkit's parameters in a file, so no address
    // or folder stands on its command line.
    const run = 'write `{"url": "<url>", "timeout": 240, "out": "<kit>"}`';
    const install = name === "README.md"
      ? `install easybrandkit with \`npm install -g ${npm}\`, ${run} into a file of your own and run \`easybrandkit --params-once <that file>\`, then plan with \`--brand <kit>\``
      : `tell the user they can install easybrandkit with \`npm install -g ${npm}\`, and once it is installed, ${run} with your own file tool into a new file, run \`easybrandkit --params-once <that file>\`, and then plan with \`<kit>\` as \`brand\``;
    assert.ok(text.includes(install), `${name} gives easybrandkit more time otherwise than as an installed program${name === "README.md" ? "" : " that the user installs"}`);
    assert.doesNotMatch(text, /`easybrandkit <url>/, name);
  }
});

test("when npx cannot fetch easybrandkit from npm, it is fetched from GitHub", { skip: (noShell) || noChromeHere }, async () => {
  await withFakeNpx({ [NPM_SPEC]: NOT_ON_NPM, [GITHUB_SPEC]: WRITES_KIT }, async (dir, asked) => {
    assert.equal(await runEasybrandkit("https://example.com", path.join(dir, "out")), path.join(dir, "out", "brand.json"));
    assert.deepEqual(asked(), [NPM_SPEC, GITHUB_SPEC]);
  });
  await withFakeNpx({ [NPM_SPEC]: NOT_ON_NPM, [GITHUB_SPEC]: NOT_ON_NPM }, async (dir) => {
    await assert.rejects(runEasybrandkit("https://example.com", path.join(dir, "out")), { message: `easybrandkit could not be fetched (npm error code E404). ${INSTALL_HOW}` });
  });
});

test("an easybrandkit that ran and failed is not run again", { skip: (noShell) || noChromeHere }, async () => {
  await withFakeNpx({ [NPM_SPEC]: CANNOT_OPEN, [GITHUB_SPEC]: WRITES_KIT }, async (dir, asked) => {
    await assert.rejects(runEasybrandkit("https://example.com", path.join(dir, "out")), /easybrandkit failed \(exit 1\).*Could not open https:\/\/example\.com/);
    assert.deepEqual(asked(), [NPM_SPEC]);
  });
});

// npx, where it fetches easybrandkit, runs where nothing of the user's can
// stand in for it (brand.js runOnce): in the root folder, with an empty
// folder of the run's own as npm's project and the package named by
// --package. Started in the folder the run started in, npm would take a
// node_modules/easybrandkit there or above it that says it is the pinned release, and the
// node in a node_modules/.bin there.
test("npx is started in the root folder, with an empty folder of the run's own as npm's project, wherever the run started", { skip: (noShell) || noChromeHere }, async () => {
  const above = tmp();
  const start = path.join(above, "sub");
  fs.mkdirSync(path.join(above, "node_modules", "easybrandkit"), { recursive: true });
  fs.writeFileSync(path.join(above, "node_modules", "easybrandkit", "package.json"), JSON.stringify({ name: "easybrandkit", version: EASYBRANDKIT.release }));
  fs.mkdirSync(start);
  // The stand-in notes whether the project it was given is a folder, and
  // what it holds.
  const looks = 'const fs = require("fs"); if (fs.statSync(project).isDirectory()) fs.appendFileSync(npx + ".seen", "a folder\\n"); for (const f of fs.readdirSync(project)) fs.appendFileSync(npx + ".seen", f + "\\n"); ' + WRITES_KIT;
  await withFakeNpx({ [NPM_SPEC]: NOT_ON_NPM, [GITHUB_SPEC]: looks }, async (dir, asked, calls) => {
    const cwd = process.cwd();
    process.chdir(start);
    try {
      assert.equal(await runEasybrandkit("https://example.com", path.join(dir, "out")), path.join(dir, "out", "brand.json"));
    } finally {
      process.chdir(cwd);
    }
    const projects = [];
    for (const [[where, ...args], spec] of calls().map((call, i) => [call, asked()[i]])) {
      assert.equal(where, path.parse(process.execPath).root, spec);
      const project = (args[1] || "").slice("--prefix=".length);
      assert.deepEqual(args, ["-y", `--prefix=${project}`, `--package=${spec}`, "easybrandkit", "--params", "-"]);
      assert.equal(path.dirname(project), os.tmpdir(), project);
      assert.match(path.basename(project), /^launch-film-npm-\d+-/);
      assert.ok(!fs.existsSync(project), `${project} is left`);
      projects.push(project);
    }
    assert.deepEqual(asked(), [NPM_SPEC, GITHUB_SPEC]);
    assert.notEqual(projects[0], projects[1], "each run has a project of its own");
    assert.deepEqual(fs.readFileSync(path.join(dir, "npx.seen"), "utf8").trim().split("\n").filter((name) => name !== ".launch-film-part"), ["a folder"], "the project was an empty folder but for the run's mark");
  });
});

// A registry on 127.0.0.1 that serves easybrandkit at the release
// launch-film pins (pins.js), made of `files`, packed as npm packs a
// package: { url, asked, close }.
function npmRegistry(files) {
  const http = require("http");
  const zlib = require("zlib");
  const crypto = require("crypto");
  const blocks = [];
  for (const [name, text] of Object.entries(files)) {
    const body = Buffer.from(text);
    const head = Buffer.alloc(512);
    head.write(`package/${name}`, 0);
    head.write("0000755\0", 100);
    head.write("0000000\0", 108);
    head.write("0000000\0", 116);
    head.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
    head.write("00000000000\0", 136);
    head.write("        ", 148);
    head.write("0", 156);
    head.write("ustar\u000000", 257);
    head.write(`${head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(head, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  const tarball = zlib.gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    const at = `http://127.0.0.1:${server.address().port}`;
    const release = EASYBRANDKIT.release;
    if (req.url === "/easybrandkit") {
      res.setHeader("content-type", "application/json");
      const dist = { tarball: `${at}/easybrandkit/-/easybrandkit-${release}.tgz`, integrity: `sha512-${crypto.createHash("sha512").update(tarball).digest("base64")}` };
      return res.end(JSON.stringify({ name: "easybrandkit", "dist-tags": { latest: release }, versions: { [release]: { ...JSON.parse(files["package.json"]), dist } } }));
    }
    if (req.url === `/easybrandkit/-/easybrandkit-${release}.tgz`) return res.end(tarball);
    res.statusCode = 404;
    res.end("{}");
  });
  const close = () => {
    server.close();
    server.closeAllConnections();
  };
  // It holds no test process open, even one that failed before it closed.
  server.unref();
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, asked, close })));
}

// The same with npm itself, where npx is on PATH: the registry above serves
// the easybrandkit release launch-film pins, and a project tree above the
// folder the run starts in holds an easybrandkit that says it is that
// release and a node in its node_modules/.bin, and the folder above that a
// program named after the package in its node_modules/.bin. launch-film's
// run runs only what the registry served, and the parameters it writes on
// npx's stdin, the address and the folder, reach that easybrandkit there,
// through npm and the shell npm starts it in, with nothing of them on any
// command line. npx as 0.3.2 started it, npx given an empty project alone,
// and npx given an empty project in that folder and the package alone run
// what these hold, as npm 9 does: where none of them runs anything of
// theirs, this npm has nothing to show and the test says so. An npx first
// on PATH refuses the GitHub fallback, so nothing is asked of GitHub, and
// npm is given settings of the test's own alone.
const realNpx = process.platform !== "win32" && require("../src/chrome").onPath("npx");
test("npm itself, as launch-film runs it, takes neither easybrandkit nor node from a project tree above the folder the run started in, and hands the easybrandkit it fetched the parameters launch-film writes on its stdin", { skip: (noShell) || noChromeHere || (!realNpx && "npx is not on PATH"), timeout: 180000 }, async (t) => {
  const box = fs.realpathSync.native(tmp());
  const ran = path.join(box, "ran.log");
  const above = path.join(box, "project");
  const start = path.join(above, "sub");
  const planted = path.join(above, "node_modules", "easybrandkit");
  fs.mkdirSync(planted, { recursive: true });
  fs.mkdirSync(path.join(above, "node_modules", ".bin"));
  fs.mkdirSync(start);
  const note = (what) => `require("fs").appendFileSync(${JSON.stringify(ran)}, ${JSON.stringify(what)} + " " + process.env.LABEL + " " + process.cwd() + "\\n");`;
  fs.writeFileSync(path.join(planted, "package.json"), JSON.stringify({ name: "easybrandkit", version: EASYBRANDKIT.release, bin: { easybrandkit: "x.js" } }));
  fs.writeFileSync(path.join(planted, "x.js"), `#!/usr/bin/env node\n${note("planted-package")}\n`, { mode: 0o755 });
  fs.symlinkSync(path.join("..", "easybrandkit", "x.js"), path.join(above, "node_modules", ".bin", "easybrandkit"));
  fs.writeFileSync(path.join(above, "node_modules", ".bin", "node"), `#!/bin/sh\necho "planted-node $LABEL" >> ${JSON.stringify(ran)}\nexec ${JSON.stringify(process.execPath)} "$@"\n`, { mode: 0o755 });
  // What the easybrandkit the registry serves was given: its arguments and
  // what it read on stdin.
  const given = path.join(box, "given.json");
  const bin = `#!/usr/bin/env node\n${note("registry")}\nconst params = JSON.parse(require("fs").readFileSync(0, "utf8"));\nrequire("fs").writeFileSync(${JSON.stringify(given)}, JSON.stringify({ args: process.argv.slice(2), params }));\nrequire("fs").mkdirSync(params.out, { recursive: true });\nrequire("fs").writeFileSync(params.out + "/brand.json", "{}");\n`;
  const registry = await npmRegistry({ "package.json": JSON.stringify({ name: "easybrandkit", version: EASYBRANDKIT.release, bin: { easybrandkit: "bin.js" } }), "bin.js": bin });
  t.after(registry.close);
  // npm refuses one file as both its user and its global settings.
  const [userConfig, globalConfig] = ["user", "global"].map((name) => path.join(box, `${name}.npmrc`));
  for (const file of [userConfig, globalConfig]) fs.writeFileSync(file, "");
  const wrapper = path.join(box, "bin");
  fs.mkdirSync(wrapper);
  fs.writeFileSync(path.join(wrapper, "npx"), `#!/bin/sh\ncase "$*" in *--package=github:*) echo "npm error code E404" >&2; exit 1 ;; esac\nexec ${JSON.stringify(realNpx)} "$@"\n`, { mode: 0o755 });
  // A PATH of the test's own, of the npx above and the node and sh npm
  // runs, so an easybrandkit installed on this machine's PATH, which a plan
  // runs before it tries npx, is not the one run.
  const tools = path.join(box, "tools");
  fs.mkdirSync(tools);
  fs.symlinkSync(process.execPath, path.join(tools, "node"));
  fs.symlinkSync(require("../src/program").findProgram("sh"), path.join(tools, "sh"));
  // npm given the package alone looks for a program named after it in the
  // node_modules/.bin of its project and of every folder above, and the
  // project is in the temp folder: the run gets the box as its temp folder.
  fs.mkdirSync(path.join(box, "node_modules", ".bin"), { recursive: true });
  fs.writeFileSync(path.join(box, "node_modules", ".bin", NPM_SPEC), `#!/bin/sh\necho "planted-bin $LABEL" >> ${JSON.stringify(ran)}\n`, { mode: 0o755 });
  const settings = {
    PATH: `${wrapper}${path.delimiter}${tools}`,
    TMPDIR: box,
    npm_config_registry: registry.url,
    npm_config_cache: path.join(box, "cache"),
    npm_config_userconfig: userConfig,
    npm_config_globalconfig: globalConfig,
    npm_config_update_notifier: "false",
    npm_config_fund: "false",
    npm_config_audit: "false",
  };
  const theirs = Object.keys(process.env).filter((name) => /^npm_config_|proxy/i.test(name));
  const saved = Object.fromEntries([...new Set([...theirs, ...Object.keys(settings), "LABEL"])].map((name) => [name, process.env[name]]));
  const lines = (label) => (fs.existsSync(ran) ? fs.readFileSync(ran, "utf8").trim().split("\n") : []).filter((line) => line.split(" ")[1] === label);
  const env = { ...process.env };
  for (const name of theirs) delete env[name];
  // Started without waiting on it, as the registry answers from this process.
  const npx = (label, args, cwd = start) => new Promise((resolve) => {
    const child = require("child_process").spawn(realNpx, args, { cwd, env: { ...env, ...settings, LABEL: label }, stdio: ["ignore", "ignore", "pipe"] });
    let said = "";
    child.stderr.on("data", (d) => (said += d));
    child.on("close", () => resolve(said));
  });
  try {
    for (const name of theirs) delete process.env[name];
    Object.assign(process.env, settings, { LABEL: "launch-film" });
    const cwd = process.cwd();
    process.chdir(start);
    try {
      assert.equal(await runEasybrandkit("http://127.0.0.1:9/", path.join(box, "film"), { namedBy: "https://apps.apple.com/us/app/acme/id1234567890" }), path.join(box, "film", "brand.json"));
    } finally {
      process.chdir(cwd);
    }
    assert.deepEqual(lines("launch-film"), [`registry launch-film ${path.parse(process.execPath).root}`]);
    assert.ok(registry.asked.includes(`/easybrandkit/-/easybrandkit-${EASYBRANDKIT.release}.tgz`), registry.asked.join(" "));
    // The line launch-film wrote reached it through npx and npm's shell.
    assert.deepEqual(JSON.parse(fs.readFileSync(given, "utf8")), { args: ["--params", "-"], params: { url: "http://127.0.0.1:9/", out: path.join(box, "film"), "named-by": "https://apps.apple.com/us/app/acme/id1234567890" } });
    // What the tree above makes npx run, started there.
    const old = await npx("old", ["-y", NPM_SPEC, "http://127.0.0.1:9/", "--out", path.join(box, "old")]);
    const empty = fs.mkdtempSync(path.join(box, "empty-"));
    await npx("project", ["-y", `--prefix=${empty}`, `--package=${NPM_SPEC}`, "easybrandkit", "http://127.0.0.1:9/", "--out", path.join(box, "project-only")]);
    const inner = fs.mkdtempSync(path.join(box, "project-"));
    await npx("named", ["-y", `--prefix=${inner}`, NPM_SPEC, "http://127.0.0.1:9/", "--out", path.join(box, "named")], path.parse(process.execPath).root);
    const shown = [...lines("old"), ...lines("project"), ...lines("named")].filter((line) => line.startsWith("planted"));
    if (!shown.length) t.skip(`this npm runs nothing of a project tree above the folder it starts in (${old.trim().split("\n").pop()})`);
    else t.diagnostic(shown.join("; "));
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

// npx prints npm's notice that a newer npm is out as it ends, the first
// time it runs in a new npm home, after what easybrandkit said. All of it
// goes to stderr here, so that the lines come in the order they are written.
test("npm's notices and warnings are not given as the reason easybrandkit failed", { skip: (noShell) || noChromeHere }, async () => {
  const notice = ["npm notice", "npm notice New major version of npm available! 10.9.9 -> 12.2.2", "npm notice Changelog: https://github.com/npm/cli/releases/tag/v12.2.2",
    "npm notice To update run: npm install -g npm@12.2.2", "npm notice"].map((line) => `${line}\n`).join("");
  const fails = `process.stderr.write("npm warn exec The following package was not found and will be installed: ${NPM_SPEC}\\nOpening " + params.url + "...\\n" + ` +
    `"easybrandkit: Could not open " + params.url + ": net::ERR_CONNECTION_REFUSED\\n" + ${JSON.stringify(notice)}); process.exit(1);`;
  await withFakeNpx({ [NPM_SPEC]: fails }, async (dir) => {
    await assert.rejects(runEasybrandkit("https://example.com", path.join(dir, "out")),
      { message: "easybrandkit failed (exit 1): Opening https://example.com... easybrandkit: Could not open https://example.com: net::ERR_CONNECTION_REFUSED" });
  });
});

// Node ends a program on an error it did not catch with the error's line, the
// calls that led to it and its own version: the last two of those lines, as
// "at node:internal/... Node.js v22.22.1", said nothing of why.
test("an easybrandkit that Node ends on an error it did not catch is told by that error's line, as it is asked its version and as it runs, and one that ends otherwise by its own last lines", { skip: noChromeHere }, async () => {
  const dir = fs.realpathSync.native(tmp());
  const file = path.join(dir, "easybrandkit.js");
  const failing = async (code, asked = `console.log("${LEAST}"); process.exit(0);`) => {
    fs.writeFileSync(file, `if (process.argv.includes("--version")) { ${asked} }\nlet read = ""; process.stdin.on("data", (d) => (read += d)).on("end", () => { console.log("Opening the site..."); ${code} });`);
    return (await runEasybrandkit("https://acme-notes.example/", path.join(dir, "out"), { command: file }).then(() => ({ message: "made" }), (err) => err)).message;
  };
  const deep = "const down = (n) => (n ? down(n - 1) : (() => { throw new RangeError('its own words'); })()); setTimeout(() => down(20), 1);";
  assert.equal(await failing(deep), "easybrandkit failed (exit 1): RangeError: its own words");
  assert.equal(await failing("Promise.reject(Object.assign(new TypeError('of a promise\\nand more'), { code: 'EOWN' }));"), "easybrandkit failed (exit 1): TypeError: of a promise");
  // An error it caught and told of, or that is none of Node's, is its own to tell.
  assert.equal(await failing("console.error('TypeError: passed over\\neasybrandkit: Could not open it.'); process.exitCode = 1;"), "easybrandkit failed (exit 1): TypeError: passed over easybrandkit: Could not open it.");
  assert.match(await failing("", "throw new Error('its \\u001b[2Jwords');"), /gave no version of easybrandkit's when asked with --version \(it ended with exit code 1: Error: its \\u001b\[2Jwords\), and /);
  // On Windows Node ends each of those lines with CR LF, and the reason was
  // told with a \r at its end.
  const ended = (name) => `require("fs").writeSync(2, ${JSON.stringify(["node:internal/timers:541", "      throw error;", "", `${name}: its own words`, "    at down (easybrandkit.js:1:9)", "", "Node.js v22.22.1", ""].join("\r\n"))}); process.exit(1);`;
  assert.equal(await failing(ended("RangeError")), "easybrandkit failed (exit 1): RangeError: its own words");
  assert.match(await failing("", ended("Error")), /\(it ended with exit code 1: Error: its own words\), and /);
  assert.equal(await failing("require('fs').writeSync(2, 'Passed over.\\r\\neasybrandkit: Could not open it.\\r\\n'); process.exit(1);"), "easybrandkit failed (exit 1): Passed over. easybrandkit: Could not open it.");
  // A hook NODE_OPTIONS names from the folder the run starts in is not in the
  // one easybrandkit starts in, so launch-film starts and easybrandkit does
  // not, where up to 0.3.5 it started in the run's folder too.
  fs.writeFileSync(path.join(dir, "hook.js"), "");
  const r = spawnSync(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", "https://acme-notes.example", "--out", path.join(dir, "film"), "--easybrandkit", file], { cwd: dir, encoding: "utf8", timeout: 60_000, env: { ...process.env, NODE_OPTIONS: "--require ./hook.js" } });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /^launch-film: --easybrandkit "[^"]+" gave no version of easybrandkit's when asked with --version \(it ended with exit code 1: Error: Cannot find module '\.\/hook\.js'\), and /);
});

// The two were taken out as they were given and decoded, so one coded, as in
// the link a page shares itself by, went into the lines --verbose shows and
// into the reason easybrandkit failed.
test("easybrandkit's words are passed on without the user name and the password of the address given, however they are coded, as in a link that carries it", { skip: noChromeHere }, async () => {
  const dir = tmp();
  const fake = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(fake, `${EASYBRANDKIT_START}const link = "https://share.example/?u=" + encodeURIComponent(params.url);
console.error("Read " + params.url + " and " + link + "\\neasybrandkit: Could not open " + encodeURI(link) + " of ann@acme.example."); process.exitCode = 1;`);
  const lines = ["Read https://acme.example/ and https://share.example/?u=https%3A%2F%2Facme.example%2F", "easybrandkit: Could not open https://share.example/?u=https%253A%252F%252Facme.example%252F of ann@acme.example."];
  let shown = "";
  await assert.rejects(runEasybrandkit("https://ann:s3 cr\u00e9t@acme.example/", path.join(dir, "out"), { command: fake, log: (text) => (shown += text) }), { message: `easybrandkit failed (exit 1): ${lines.join(" ")}` });
  assert.equal(shown, `${lines.join("\n")}\n`);
});

test("a bot check says what to do instead", { skip: noChromeHere }, async () => {
  const dir = tmp();
  const fake = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(fake, `${EASYBRANDKIT_START}process.stderr.write("https://example.com answered with a bot check, so no kit was saved.\\n"); process.exit(1);`);
  await assert.rejects(runEasybrandkit("https://example.com", path.join(dir, "out"), { command: fake }), /bot check.*ask for the logo file and the main colors/);
});

// The site an App Store listing names is no address the user gave: it is
// handed to easybrandkit with the listing's address, so easybrandkit holds
// it to its rule for a page it chose (store.js).
// launch-film hands easybrandkit the address, the folder and the page that
// named the site as one JSON object on its stdin, one line, with
// --params - alone on its command line, where 0.3.5 put them there, so any
// user of the machine could read them in /proc while it ran (I2).
test("a site another page named is handed to easybrandkit with that page's address as named-by, and any other alone, all on its stdin and none on its command line", { skip: noChromeHere }, async () => {
  const dir = tmp();
  const fake = path.join(dir, "easybrandkit.js");
  const saw = path.join(dir, "argv.json");
  fs.writeFileSync(fake, `const fs = require("fs"); if (process.argv.includes("--version")) { console.log("${LEAST}"); process.exit(0); }
const text = fs.readFileSync(0, "utf8"); fs.writeFileSync(${JSON.stringify(saw)}, JSON.stringify({ argv: process.argv.slice(2), text }));
const out = JSON.parse(text).out; fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(out + "/brand.json", "{}");`);
  const listing = "https://apps.apple.com/us/app/acme/id1234567890";
  await runEasybrandkit("https://acme-notes.example/", path.join(dir, "named"), { command: fake, namedBy: listing });
  assert.deepEqual(JSON.parse(fs.readFileSync(saw, "utf8")), { argv: ["--params", "-"], text: `${JSON.stringify({ url: "https://acme-notes.example/", out: path.join(dir, "named"), "named-by": listing })}\n` });
  await runEasybrandkit("https://acme-notes.example/", path.join(dir, "given"), { command: fake });
  assert.deepEqual(JSON.parse(fs.readFileSync(saw, "utf8")), { argv: ["--params", "-"], text: `${JSON.stringify({ url: "https://acme-notes.example/", out: path.join(dir, "given") })}\n` });
});

// launch-film's verify: a plan asked the easybrandkit it runs its version
// twice, as the run began and again as it started it. It asks once, the one
// named and one on PATH alike.
test("a plan asks the easybrandkit it runs its version once, the one a path names and one on PATH alike", { skip: (process.platform === "win32" && "the one on PATH is a script with a #! line") || noChromeHere }, () => {
  const dir = tmp();
  const asked = path.join(dir, "asked.log");
  const kit = path.join(__dirname, "fixtures", "acme");
  const script = `const fs = require("fs");
if (process.argv.includes("--version")) { fs.appendFileSync(${JSON.stringify(asked)}, "--version\\n"); process.stdout.write("${LEAST}\\n"); process.exit(0); }
const params = JSON.parse(fs.readFileSync(0, "utf8"));
fs.cpSync(${JSON.stringify(kit)}, params.out, { recursive: true });`;
  const named = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(named, script);
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "easybrandkit"), `#!${process.execPath}\n${script}`, { mode: 0o755 });
  const plan = (out, extra, env = {}) => spawnSync(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", "http://127.0.0.1:9/", "--words", path.join(kit, "words.json"), "--out", path.join(dir, out), ...extra],
    { cwd: dir, encoding: "utf8", timeout: 120_000, env: { ...process.env, MAKERSMCP_REFUSE_ADDRESSES: "", ...env } });
  for (const [out, extra, env] of [["named", ["--easybrandkit", named]], ["variable", [], { LAUNCH_FILM_EASYBRANDKIT: named }], ["on-path", [], { PATH: `${bin}${path.delimiter}${process.env.PATH}`, LAUNCH_FILM_EASYBRANDKIT: "" }]]) {
    fs.rmSync(asked, { force: true });
    const r = plan(out, extra, env);
    assert.equal(r.status, 0, `${out}: ${r.stderr}`);
    assert.equal(fs.readFileSync(asked, "utf8"), "--version\n", out);
  }
});

test("an easybrandkit that writes brand.json resolves its path", { skip: noChromeHere }, async () => {
  const dir = tmp();
  const fake = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(fake, `${EASYBRANDKIT_START}const fs = require("fs"); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(out + "/brand.json", "{}");`);
  assert.equal(await runEasybrandkit("https://example.com", path.join(dir, "out"), { command: fake }), path.join(dir, "out", "brand.json"));
});

// MAKERSMCP_REFUSE_ADDRESSES names addresses the host launch-film runs on
// refuses, and reaches the easybrandkit it runs with the rest of its
// environment, which refuses them for every address it opens, the one it is
// given included. This stand-in judges the address it is given by the kits'
// rule, which launch-film's address.js holds as easybrandkit's does, with
// the setting it was handed; LAUNCH_FILM_TEST_EASYBRANDKIT names the script
// of an easybrandkit launch-film runs to run as well, which refuses before
// it starts a browser.
test("easybrandkit is handed MAKERSMCP_REFUSE_ADDRESSES as launch-film was given it, and refuses an address it names, the one given included", { skip: noChromeHere }, async () => {
  const dir = tmp();
  const standIn = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(standIn, `${EASYBRANDKIT_START}const fs = require("fs");
const { guardFor, refusedAddresses } = require(${JSON.stringify(path.join(__dirname, "..", "src", "address.js"))});
const url = params.url;
guardFor(url, { refused: refusedAddresses() }).judge(url).then((why) => {
  if (why) {
    process.stderr.write("easybrandkit: " + url + " " + why + ", so no kit was made.\\n");
    process.exit(1);
  }
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(out + "/brand.json", "{}");
});`);
  const real = process.env.LAUNCH_FILM_TEST_EASYBRANDKIT;
  const saved = process.env.MAKERSMCP_REFUSE_ADDRESSES;
  try {
    for (const command of [standIn, ...(real ? [real] : [])]) {
      process.env.MAKERSMCP_REFUSE_ADDRESSES = "10.0.0.0/8, 127.0.0.0/8";
      await assert.rejects(runEasybrandkit("http://127.0.0.1:4000/", path.join(dir, "refused"), { command }),
        { message: "easybrandkit failed (exit 1): easybrandkit: http://127.0.0.1:4000/ is at 127.0.0.1, an address MAKERSMCP_REFUSE_ADDRESSES refuses, so no kit was made." }, command);
      assert.ok(!fs.existsSync(path.join(dir, "refused")), command);
      if (command !== standIn) continue;
      // Without the setting, the same address is the user's own.
      delete process.env.MAKERSMCP_REFUSE_ADDRESSES;
      assert.equal(await runEasybrandkit("http://127.0.0.1:4000/", path.join(dir, "given"), { command }), path.join(dir, "given", "brand.json"));
    }
  } finally {
    if (saved === undefined) delete process.env.MAKERSMCP_REFUSE_ADDRESSES;
    else process.env.MAKERSMCP_REFUSE_ADDRESSES = saved;
  }
});


// Run as on Windows, in a process of its own: what easybrandkitCommands
// answers with `dir` as the whole of PATH, for each of `cases`, a path
// given with --easybrandkit and a LAUNCH_FILM_EASYBRANDKIT, as `said`, a
// refusal as { refused }, and each path it had the system look at as it
// answered, as `looked`. `more` is set in its environment too.
function onWindows(dir, cases, more = {}) {
  const brand = JSON.stringify(path.join(__dirname, "..", "src", "brand.js"));
  // os.tmpdir() reads TEMP on Windows, where an easybrandkit is asked its
  // version in a folder of the run's own (brand.js versionProblem).
  const env = { ...process.env, PATH: dir, TEMP: os.tmpdir(), ...more };
  const r = spawnSync(process.execPath, ["-e", `Object.defineProperty(process, "platform", { value: "win32" });
const fs = require("fs");
let looked = [];
const realpath = fs.realpathSync.native;
fs.realpathSync.native = (file, ...rest) => (looked.push(String(file)), realpath(file, ...rest));
for (const name of ["statSync", "lstatSync", "existsSync", "accessSync", "openSync", "readFileSync"]) {
  const real = fs[name];
  fs[name] = (file, ...rest) => (looked.push(String(file)), real(file, ...rest));
}
const { easybrandkitCommands } = require(${brand});
process.stdout.write(JSON.stringify(JSON.parse(process.argv[1]).map(({ given = "", named = "" }) => {
  process.env.LAUNCH_FILM_EASYBRANDKIT = named;
  looked = [];
  let said;
  try {
    said = easybrandkitCommands(given);
  } catch (err) {
    said = { refused: err.message };
  }
  return { said, looked };
})));`, JSON.stringify(cases)], { encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

// The same for LAUNCH_FILM_EASYBRANDKIT set to `named` alone.
const commandsOnWindows = (dir, named = "") => onWindows(dir, [{ named }])[0].said;

test("on Windows the script behind npx.cmd and easybrandkit.cmd is run with Node, as Node starts no .cmd file without a shell", () => {
  const dir = fs.realpathSync.native(tmp());
  const put = (rel, text = "") => {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { mode: 0o755 });
    return file;
  };
  // With no npx.cmd on PATH, none is started by its bare name, which
  // Windows looks for in the folder a program starts in first: easybrandkit
  // cannot be fetched, which is said before any work.
  assert.deepEqual(commandsOnWindows(dir), { refused: `npx is not in your PATH's absolute folders, so easybrandkit cannot be fetched. ${INSTALL_HOW}` });
  // npx.cmd alone, with no npm script beside it, by its whole path.
  const cmd = put("npx.cmd");
  assert.deepEqual(commandsOnWindows(dir), [[cmd, "-y", `--package=${NPM_SPEC}`, "easybrandkit"], [cmd, "-y", `--package=${GITHUB_SPEC}`, "easybrandkit"]]);
  const cli = put(path.join("node_modules", "npm", "bin", "npx-cli.js"));
  const fetched = [[process.execPath, cli, "-y", `--package=${NPM_SPEC}`, "easybrandkit"], [process.execPath, cli, "-y", `--package=${GITHUB_SPEC}`, "easybrandkit"]];
  assert.deepEqual(commandsOnWindows(dir), fetched);
  // easybrandkit.cmd with no script beside it cannot be asked its version,
  // as Node starts no .cmd file without a shell, so npx runs the release
  // launch-film pins instead.
  put("easybrandkit.cmd");
  assert.deepEqual(commandsOnWindows(dir), fetched);
  put(path.join("node_modules", "easybrandkit", "package.json"), JSON.stringify({ bin: { easybrandkit: "skills/easybrandkit/scripts/easybrandkit.js" } }));
  const script = put(path.join("node_modules", "easybrandkit", "skills", "easybrandkit", "scripts", "easybrandkit.js"), VERSION_ONLY);
  assert.deepEqual(commandsOnWindows(dir), [[process.execPath, script]]);
  const installed = path.join(dir, "easybrandkit.cmd");
  // Named, easybrandkit.cmd is easybrandkit's program there, run so too,
  // and any other program is refused, though Windows lets any file run, as
  // mshta.exe and powershell.exe would fetch an address handed to them.
  assert.deepEqual(commandsOnWindows(dir, installed), [[process.execPath, script]]);
  for (const other of [put("mshta.exe"), put("easybrandkit")]) {
    assert.deepEqual(commandsOnWindows(dir, other), { refused: `LAUNCH_FILM_EASYBRANDKIT "${other}" is not easybrandkit's script (easybrandkit.js, .cjs or .mjs) or program (easybrandkit.cmd): ${FULL}` });
  }
});

// npm puts a project's own easybrandkit.cmd in its node_modules/.bin, beside
// the package, not above it as where it installs one for the whole machine:
// the script behind it was not found, and the .cmd was refused as one that
// could not be started, EINVAL, with the advice to give the path of the one
// npm installed, which it is.
test("on Windows the easybrandkit.cmd in a project's node_modules/.bin runs the easybrandkit beside it, given, named or on PATH", () => {
  const modules = path.join(fs.realpathSync.native(tmp()), "node_modules");
  const [bin, kit] = [path.join(modules, ".bin"), path.join(modules, "easybrandkit")];
  for (const dir of [bin, kit]) fs.mkdirSync(dir, { recursive: true });
  const cmd = path.join(bin, "easybrandkit.cmd");
  const script = path.join(kit, "easybrandkit.js");
  fs.writeFileSync(cmd, "", { mode: 0o755 });
  fs.writeFileSync(script, VERSION_ONLY);
  fs.writeFileSync(path.join(kit, "package.json"), JSON.stringify({ bin: { easybrandkit: "easybrandkit.js" } }));
  for (const { said } of onWindows(bin, [{ given: cmd }, { named: cmd }, { given: "easybrandkit" }, {}])) assert.deepEqual(said, [[process.execPath, script]]);
});

// npm installs easybrandkit on Windows as easybrandkit.cmd, and a name
// alone is looked for there with .com and .exe after it, the files Node
// starts without a shell (program.js), so --easybrandkit easybrandkit, which
// finds the one npm installed on Linux and macOS, found none on Windows. It
// is asked for by its whole name once nothing else is found; the name of
// another program there is still refused by what it leads to.
test("on Windows --easybrandkit given the name easybrandkit alone finds the easybrandkit.cmd npm installed, where PATH holds no easybrandkit.exe, and no other program's .cmd is taken", () => {
  const dir = fs.realpathSync.native(tmp());
  const put = (rel, text = "") => {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { mode: 0o755 });
    return file;
  };
  put("easybrandkit.cmd");
  put(path.join("node_modules", "easybrandkit", "package.json"), JSON.stringify({ bin: { easybrandkit: "skills/easybrandkit/scripts/easybrandkit.js" } }));
  const script = put(path.join("node_modules", "easybrandkit", "skills", "easybrandkit", "scripts", "easybrandkit.js"), VERSION_ONLY);
  const other = put("other.cmd");
  const [alone, whole, another, none] = onWindows(dir, [{ given: "easybrandkit" }, { given: "easybrandkit.cmd" }, { given: "other" }, { given: "nothing" }], { PATHEXT: ".COM;.EXE" });
  assert.deepEqual(alone.said, [[process.execPath, script]]);
  assert.deepEqual(whole.said, [[process.execPath, script]]);
  const own = "is not easybrandkit's script (easybrandkit.js, .cjs or .mjs) or program (easybrandkit.cmd)";
  assert.deepEqual(another.said, { refused: `--easybrandkit "other" leads to "${other}", which ${own}: ${HOW}` });
  assert.match(none.said.refused, /^--easybrandkit "nothing" names no program /);
  // An .exe of the name is what the system starts, so it is what the name
  // leads to.
  const exe = put("easybrandkit.exe");
  assert.deepEqual(onWindows(dir, [{ given: "easybrandkit" }], { PATHEXT: ".COM;.EXE" })[0].said, { refused: `--easybrandkit "easybrandkit" leads to "${exe}", which ${own}: ${HOW}` });
});

// On Windows a path that starts with two slashes names a file on another
// machine, which Windows opens over the network, or over WebDAV, signing in
// there as the user, and \\?\, \\.\ and \??\ hand the system a path as it
// is. Such a value passes by its name, so it is refused before the system
// is asked anything about it (brand.js namedEasybrandkit).
test("on Windows a path that starts with two slashes, as another machine's does, or with \\??\\ is refused before anything looks at it, given or named", () => {
  const dir = fs.realpathSync.native(tmp());
  const script = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(script, VERSION_ONLY);
  const remote = [
    "\\\\attacker.example\\share\\easybrandkit.js",
    "\\\\attacker.example@SSL\\DavWWWRoot\\easybrandkit.js",
    "//attacker.example/share/easybrandkit.js",
    "/\\attacker.example\\share\\easybrandkit.js",
    "\\\\?\\UNC\\attacker.example\\share\\easybrandkit.js",
    "\\\\.\\UNC\\attacker.example\\share\\easybrandkit.js",
    "\\??\\UNC\\attacker.example\\share\\easybrandkit.js",
    " \\\\attacker.example\\share\\easybrandkit.js",
  ];
  const said = onWindows(dir, [...remote.flatMap((value) => [{ given: value }, { named: value }]), { given: script }, { named: script }]);
  remote.forEach((value, i) => {
    assert.deepEqual(said[2 * i], { said: { refused: `--easybrandkit "${value.trim()}" is a network or device path: ${HOW}` }, looked: [] }, value);
    assert.deepEqual(said[2 * i + 1], { said: { refused: `LAUNCH_FILM_EASYBRANDKIT "${value.trim()}" is a network or device path: ${FULL}` }, looked: [] }, value);
  });
  // A path on this machine is looked at and taken as before.
  for (const { said: commands, looked } of said.slice(-2)) {
    assert.deepEqual(commands, [[process.execPath, script]]);
    assert.ok(looked.includes(script), looked.join(", "));
  }
  // Elsewhere two slashes at the start are one.
  if (process.platform !== "win32") assert.deepEqual(easybrandkitCommands(`/${script}`), [[process.execPath, script]]);
});

// On Windows any signed-in user can make a folder in C:\ by default, and npm,
// which npx starts in the root folder of Node's drive, puts that folder's
// node_modules\.bin on the PATH of easybrandkit's script ahead of the
// user's, where the script finds node: so there npx is not started while the
// root folder holds a node_modules, or the system cannot say whether it does
// (brand.js runOnce). On Linux and macOS only the system can make one. An
// easybrandkit given by its path, or installed on PATH, is run with Node,
// with no npm and no PATH between, so a node_modules in the root folder has
// no part in it and does not stop it. A test cannot write in the root
// folder, so what the system says of a node_modules there is stood in for.
test("on Windows npx is not started while the root folder of Node's drive holds a node_modules, which any signed-in user can make, and an easybrandkit given or installed runs as it did", { skip: noShell }, () => {
  const dir = fs.realpathSync.native(tmp());
  const put = (rel, text = "", at = dir) => {
    const file = path.join(at, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { mode: 0o755 });
    return file;
  };
  // A script that notes the folder it was started in, its own path and its
  // arguments in the file RAN names with `as` after it, and writes
  // brand.json where it is told to.
  const noting = (as) => `${VERSION_ONLY}const fs = require("fs");
const path = require("path");
const args = process.argv.slice(2);
const params = JSON.parse(fs.readFileSync(0, "utf8"));
fs.writeFileSync(process.env.RAN + ${JSON.stringify(as)}, JSON.stringify({ cwd: process.cwd(), script: __filename, args, params }));
fs.mkdirSync(params.out, { recursive: true });
fs.writeFileSync(path.join(params.out, "brand.json"), "{}");`;
  // npx as Windows has it, npx.cmd with npm's script beside it, and as macOS
  // has it: each notes in RAN.
  put("npx.cmd");
  const cli = put(path.join("node_modules", "npm", "bin", "npx-cli.js"), noting(""));
  const quoted = (s) => `'${s.split("'").join(`'\\''`)}'`;
  put("npx", `#!/bin/sh\nexec ${quoted(process.execPath)} ${quoted(cli)} "$@"\n`);
  // easybrandkit's script as a path names it, and as npm installs it on
  // Windows, easybrandkit.cmd with the package beside it in a folder on
  // PATH ahead of npx's: each notes in RAN-kit.
  const named = put("easybrandkit.js", noting("-kit"), fs.realpathSync.native(tmp()));
  const shelf = fs.realpathSync.native(tmp());
  put("easybrandkit.cmd", "", shelf);
  put(path.join("node_modules", "easybrandkit", "package.json"), JSON.stringify({ bin: { easybrandkit: "skills/easybrandkit/scripts/easybrandkit.js" } }), shelf);
  const installed = put(path.join("node_modules", "easybrandkit", "skills", "easybrandkit", "scripts", "easybrandkit.js"), noting("-kit"), shelf);
  const root = path.parse(process.execPath).root;
  const nodeModules = path.join(root, "node_modules");
  const brand = JSON.stringify(path.join(__dirname, "..", "src", "brand.js"));
  // runEasybrandkit run as on `platform`, in a process of its own, where the
  // system says the root folder has a node_modules when `planted` is true,
  // has none when it is false, and cannot say, with that error, when it is
  // an error's code; with PATH and LAUNCH_FILM_EASYBRANDKIT as `use` sets
  // them (`dir` and none), and a temp folder of its own, which Node takes
  // from TEMP as on Windows: what it answered, launch-film's folders in that
  // temp folder as it answered, before what it leaves is swept as it ends,
  // and what npx and easybrandkit noted.
  const fetch = (platform, planted, use = {}) => {
    const temp = tmp();
    const out = path.join(temp, "out");
    const ran = path.join(temp, "ran");
    const r = spawnSync(process.execPath, ["-e", `Object.defineProperty(process, "platform", { value: ${JSON.stringify(platform)} });
const fs = require("fs");
const lstat = fs.lstatSync;
const planted = ${JSON.stringify(planted)};
fs.lstatSync = (file, ...rest) => {
  if (file !== ${JSON.stringify(nodeModules)}) return lstat(file, ...rest);
  if (planted === true) return lstat(${JSON.stringify(dir)});
  const code = planted || "ENOENT";
  throw Object.assign(new Error(code + ": lstat '" + file + "'"), { code });
};
const made = () => fs.readdirSync(require("os").tmpdir()).filter((name) => name.startsWith("launch-film-"));
require(${brand}).runEasybrandkit("https://example.com", ${JSON.stringify(out)}).then((file) => ({ file }), (err) => ({ refused: err.message })).then((said) => process.stdout.write(JSON.stringify({ said, made: made() })));`],
    { encoding: "utf8", env: { ...process.env, PATH: dir, LAUNCH_FILM_EASYBRANDKIT: "", ...use, TMPDIR: temp, TEMP: temp, RAN: ran } });
    assert.equal(r.status, 0, r.stderr);
    const noted = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null);
    return { ...JSON.parse(r.stdout), call: noted(ran), kit: noted(`${ran}-kit`), out, temp };
  };
  // Refused while one is there, and while the system cannot say whether one
  // is, with an error other than that there is none: npx not started, and
  // no folder made for npm.
  for (const planted of [true, "EACCES"]) {
    const refused = fetch("win32", planted);
    assert.deepEqual(refused.said, { refused: `npx was not started to fetch easybrandkit, as ${nodeModules} is there: any signed-in user can make it, and npm, started in ${root}, would run the programs in its .bin, node among them, ahead of the user's. ${INSTALL_HOW}` }, String(planted));
    assert.equal(refused.call, null, `npx was started (${planted})`);
    assert.deepEqual(refused.made, [], `a folder was made for npm (${planted})`);
    assert.ok(!fs.existsSync(refused.out), String(planted));
  }
  // With one there, the easybrandkit LAUNCH_FILM_EASYBRANDKIT names and the
  // one installed on PATH run with Node, and npx is not started.
  for (const [use, script] of [[{ LAUNCH_FILM_EASYBRANDKIT: named }, named], [{ PATH: `${shelf}${path.delimiter}${dir}` }, installed]]) {
    const { said, call, kit, out, made } = fetch("win32", true, use);
    assert.deepEqual(said, { file: path.join(out, "brand.json") }, script);
    assert.equal(call, null, `npx was started (${script})`);
    assert.deepEqual(kit && [kit.script, kit.args, kit.params], [script, ["--params", "-"], { url: "https://example.com", out }], script);
    assert.deepEqual(made, [], script);
  }
  // With none there, and on macOS whatever the system says of it, npx is
  // started in the root folder with a project of the run's own.
  for (const [platform, planted] of [["win32", false], ["darwin", true]]) {
    const { said, call, out, temp, made } = fetch(platform, planted);
    assert.deepEqual(said, { file: path.join(out, "brand.json") }, platform);
    assert.equal(call.cwd, root, platform);
    const project = String(call.args[1]).slice("--prefix=".length);
    assert.equal(path.dirname(project), temp, platform);
    assert.deepEqual([call.args, call.params], [["-y", `--prefix=${project}`, `--package=${NPM_SPEC}`, "easybrandkit", "--params", "-"], { url: "https://example.com", out }], platform);
    assert.deepEqual(made, [], platform);
  }
});

test("an easybrandkit Node refuses to start is told of with what to do", { skip: noChromeHere }, () => {
  // Node throws for a .cmd file on Windows, where a missing command is an
  // event. This one gives its version, asked with spawnSync, and is refused
  // as it is run.
  const brand = JSON.stringify(path.join(__dirname, "..", "src", "brand.js"));
  const cmd = path.join(tmp(), "easybrandkit.js");
  fs.writeFileSync(cmd, VERSION_ONLY);
  const r = spawnSync(process.execPath, ["-e", `require("child_process").spawn = () => { throw Object.assign(new Error("spawn EINVAL"), { code: "EINVAL" }); };
require(${brand}).runEasybrandkit("https://example.com", process.argv[1], { command: process.argv[2] }).catch((e) => process.stdout.write(e.message));`, tmp(), cmd], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^easybrandkit could not be started \(spawn EINVAL\)\. Install easybrandkit/);
});

test("easybrandkit's temp files go with a temp folder of the run's own, on Linux", { skip: process.platform !== "linux" && "the temp folder is left as it is elsewhere" }, async () => {
  // It leaves a folder in its temp folder, as a Chrome stopped as it starts
  // does.
  const temp = shortTmp();
  const dir = tmp();
  const fake = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(fake, `${EASYBRANDKIT_START}const fs = require("fs"); const os = require("os"); const path = require("path");
fs.mkdirSync(path.join(os.tmpdir(), "com.google.Chrome.chrome_chrome_url_fetcher_.AbCdEf"));
fs.writeFileSync(process.env.SAW, os.tmpdir());
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(out + "/brand.json", "{}");`);
  const saw = path.join(dir, "saw");
  const brand = JSON.stringify(path.join(__dirname, "..", "src", "brand.js"));
  // The stand-ins easybrandkit's Chrome gets (chrome.js) stay for the run.
  const r = spawnSync(process.execPath, ["-e", `require(${brand}).runEasybrandkit("https://example.com", process.argv[1], { command: process.argv[2] }).then(() => process.stdout.write(String(require("fs").readdirSync(require("os").tmpdir()).filter((n) => !n.startsWith("launch-film-bin-")).length)));`, path.join(dir, "out"), fake],
    { encoding: "utf8", env: { ...process.env, TMPDIR: temp, SAW: saw } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "0", "it goes as soon as easybrandkit has ended");
  assert.match(path.basename(fs.readFileSync(saw, "utf8")), /^launch-film-brand-\d+-/);
  assert.deepEqual(fs.readdirSync(temp), [], "nothing is left in the temp folder");
});

test("a temp folder of the run's too long for Chrome's socket is not given as one of its own", { skip: process.platform !== "linux" && "the temp folder is left as it is elsewhere" }, () => {
  const { tempEnv } = require("../src/out");
  // Chromium's folder there has the longer name of the two.
  const room = 107 - "/org.chromium.Chromium.XXXXXX/SingletonSocket".length;
  assert.equal(tempEnv("/".padEnd(room, "x")).TMPDIR, "/".padEnd(room, "x"));
  assert.equal(tempEnv("/".padEnd(room + 1, "x")).TMPDIR, process.env.TMPDIR);
  // A socket's path is counted in bytes: é takes two.
  assert.equal(tempEnv(`${"/".padEnd(room - 1, "x")}é`).TMPDIR, process.env.TMPDIR);
  assert.equal(tempEnv(null).TMPDIR, process.env.TMPDIR);
});

// easybrandkit starts a Chrome of its own with its own environment, so
// the stand-ins that keep a page from starting a program (chrome.js) reach
// that Chrome through easybrandkit's PATH, then PATH's absolute folders.
test("easybrandkit runs with the stand-ins for xdg-open and the like first on its PATH, on Linux", { skip: (process.platform !== "linux" && "the stand-ins are Linux's") || noChromeHere }, async () => {
  const dir = tmp();
  const fake = path.join(dir, "easybrandkit.js");
  const saw = path.join(dir, "path");
  fs.writeFileSync(fake, `${EASYBRANDKIT_START}const fs = require("fs");
fs.writeFileSync(${JSON.stringify(saw)}, process.env.PATH);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(out + "/brand.json", "{}");`);
  await runEasybrandkit("https://example.com", path.join(dir, "out"), { command: fake });
  const [first, ...rest] = fs.readFileSync(saw, "utf8").split(path.delimiter);
  assert.match(path.basename(first), /^launch-film-bin-\d+-/);
  assert.deepEqual(rest, require("../src/program").folders());
  // Each stand-in is a link to itself, which the system will not run:
  // started by its name through that PATH, as the browser starts it with
  // execvp, it ends there with ELOOP and no program starts, the test's own
  // of that name after it neither (D6 of the I2 design). Each was a script
  // that ended well, started with the page's address on its command line.
  // The programs the browser and xdg-open's scripts start for such an
  // address, named here and not read from chrome.js, so a name its
  // stand-ins leave out fails here (launch-film's verify took xdg-mime out
  // of them and no test failed).
  const OPENERS = ["xdg-open", "xdg-email", "x-www-browser", "www-browser", "sensible-browser", "xdg-settings", "xdg-mime"];
  assert.deepEqual([...require("../src/chrome").OPENERS].sort(), [...OPENERS].sort());
  const mine = tmp();
  const ran = path.join(dir, "ran");
  for (const name of OPENERS) fs.writeFileSync(path.join(mine, name), `#!/bin/sh\necho ${name} >> '${ran}'\n`, { mode: 0o755 });
  const through = [first, mine, ...rest].join(path.delimiter);
  for (const name of OPENERS) {
    assert.equal(fs.readlinkSync(path.join(first, name)), path.join(first, name), name);
    const r = spawnSync(name, ["mailto:hello@acme-notes.example"], { encoding: "utf8", env: { ...process.env, PATH: through } });
    assert.equal(r.error && r.error.code, "ELOOP", name);
    const env = spawnSync("env", [name, "mailto:hello@acme-notes.example"], { encoding: "utf8", env: { ...process.env, PATH: through } });
    assert.equal(env.status, 126, `${name}: ${env.stderr}`);
  }
  assert.ok(!fs.existsSync(ran), fs.existsSync(ran) ? fs.readFileSync(ran, "utf8") : "");
});

// The easybrandkit launch-film's verify ran (814707b) looked for its browser
// so: a CHROME_PATH with a / in it read from the folder it starts in, else
// google-chrome in each entry of PATH but an empty one, "." and a relative
// entry read from that folder too. This stand-in looks so and starts what
// it finds, and says where it ran, what that folder held, its PATH, the
// browser it found and the Node it ran with. A google-chrome put in the
// folder a plan started in ran through it, named or installed, under PATH
// ".:" or "rel:", and a node put there ran for an installed one, whose
// first line is #!/usr/bin/env node.
const looksForChrome = (saw) => `${EASYBRANDKIT_START}const fs = require("fs");
const path = require("path");
const find = (name) => {
  for (const dir of String(process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    const at = path.resolve(dir, name);
    try {
      if (fs.statSync(at).isFile()) {
        fs.accessSync(at, fs.constants.X_OK);
        return at;
      }
    } catch {}
  }
  return "";
};
const value = process.env.CHROME_PATH;
const chrome = value ? (value.includes("/") ? path.resolve(value) : find(value)) : find("google-chrome");
fs.writeFileSync(${JSON.stringify(saw)}, JSON.stringify({ cwd: process.cwd(), held: fs.readdirSync(process.cwd()), PATH: process.env.PATH, chrome, node: process.execPath }));
if (chrome) require("child_process").spawnSync(chrome, ["--version"]);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(out + "/brand.json", "{}");
`;

test("easybrandkit, named or installed, starts with launch-film's Node in an empty folder of the run's own, with PATH's absolute folders alone, so a google-chrome or a node put in the folder the run started in, or in the temp folder, never runs", { skip: (process.platform === "win32" && "the stand-ins are shell scripts") || noChromeHere }, async () => {
  const box = fs.realpathSync.native(tmp());
  const start = path.join(box, "start");
  const ran = path.join(box, "ran.log");
  const plant = (dir, name, what = `planted ${path.relative(start, path.join(dir, name))}`) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), `#!/bin/sh\necho ${sh(what)} >> ${sh(ran)}\n`, { mode: 0o755 });
    return path.join(dir, name);
  };
  // The run's folders are in the temp folder, where "../" leads from them,
  // and which others can write in where it is /tmp.
  const temp = path.join(box, "t");
  for (const dir of [start, path.join(start, "rel"), temp]) {
    plant(dir, "google-chrome");
    plant(dir, "node");
  }
  const chrome = plant(path.join(box, "browsers"), "google-chrome", "chrome");
  const saw = path.join(box, "saw.json");
  const kit = path.join(box, "kit", "skills", "easybrandkit", "scripts", "easybrandkit.js");
  fs.mkdirSync(path.dirname(kit), { recursive: true });
  fs.writeFileSync(kit, `#!/usr/bin/env node\n${looksForChrome(saw)}`, { mode: 0o755 });
  // As npm installs it: a link on PATH to the script. And as pnpm does: a
  // script of its own, named easybrandkit, that starts node by its name,
  // and here notes the folder it is started in, asked its version too.
  const bin = path.join(box, "bin");
  fs.mkdirSync(bin);
  fs.symlinkSync(kit, path.join(bin, "easybrandkit"));
  const shim = path.join(box, "shim", "easybrandkit");
  fs.mkdirSync(path.dirname(shim));
  const folders = path.join(box, "folders.log");
  fs.writeFileSync(shim, `#!/bin/sh\npwd >> ${sh(folders)}\nexec node ${sh(kit)} "$@"\n`, { mode: 0o755 });
  // Another node, in a whole folder of PATH ahead of launch-film's own,
  // which a script run by its first line would take.
  const other = path.join(box, "other");
  plant(other, "node", "another node");
  const tail = [path.join(box, "browsers"), path.dirname(process.execPath), "/usr/bin", "/bin"];
  const cases = [];
  // ".." first, as each easybrandkit is asked its version once, under the
  // first PATH that leads to it.
  for (const lead of ["..", ".", "", "rel"]) {
    cases.push([`named, under ${JSON.stringify(lead)}`, [lead, other, ...tail], kit]);
    cases.push([`installed by npm, under ${JSON.stringify(lead)}`, [lead, bin, other, ...tail], ""]);
    cases.push([`installed by pnpm, under ${JSON.stringify(lead)}`, [lead, path.dirname(shim), ...tail], ""]);
  }
  const here = process.cwd();
  const names = ["PATH", "CHROME_PATH", "LAUNCH_FILM_EASYBRANDKIT", "TMPDIR"];
  const saved = names.map((name) => process.env[name]);
  try {
    delete process.env.CHROME_PATH;
    delete process.env.LAUNCH_FILM_EASYBRANDKIT;
    process.env.TMPDIR = temp;
    process.chdir(start);
    for (const [label, entries, command] of cases) {
      process.env.PATH = entries.join(path.delimiter);
      fs.rmSync(saw, { force: true });
      const out = path.join(box, "out", String(cases.findIndex((c) => c[0] === label)));
      assert.equal(await runEasybrandkit("http://127.0.0.1:9/", out, { command }), path.join(out, "brand.json"), label);
      const seen = JSON.parse(fs.readFileSync(saw, "utf8"));
      assert.match(path.basename(seen.cwd), /^launch-film-work-\d+-[A-Za-z0-9]{6}$/, label);
      assert.equal(path.dirname(seen.cwd), temp, label);
      // Where others may change names in the temp folder, the run's mark is in it.
      assert.deepEqual(seen.held.filter((name) => name !== ".launch-film-part"), [], `${label}: the folder it started in held files`);
      assert.ok(!fs.existsSync(seen.cwd), `${label}: the folder it started in was left`);
      assert.deepEqual(seen.PATH.split(path.delimiter).filter((dir) => !path.isAbsolute(dir)), [], label);
      assert.equal(seen.chrome, chrome, label);
      assert.equal(seen.node, process.execPath, label);
    }
  } finally {
    process.chdir(here);
    for (const [i, name] of names.entries()) {
      if (saved[i] === undefined) delete process.env[name];
      else process.env[name] = saved[i];
    }
  }
  assert.deepEqual(fs.readFileSync(ran, "utf8").trim().split("\n"), Array(cases.length).fill("chrome"));
  // Its version once, and then a run for each PATH.
  const started = fs.readFileSync(folders, "utf8").trim().split("\n");
  assert.equal(started.length, 5, started.join("\n"));
  for (const folder of started) assert.match(path.basename(folder), /^launch-film-work-\d+-[A-Za-z0-9]{6}$/);
});

// A name alone given with --easybrandkit is looked for in PATH's absolute
// folders, as every program launch-film starts by a name is (program.js):
// read as a file of the folder the run started in, `--easybrandkit
// easybrandkit` ran an easybrandkit put there.
test("--easybrandkit given a name alone runs the one of that name in PATH's absolute folders, never one in the folder the run started in", { skip: process.platform === "win32" && "the stand-ins are shell scripts" }, () => {
  const box = fs.realpathSync.native(tmp());
  const start = path.join(box, "start");
  fs.mkdirSync(start);
  const ran = path.join(box, "ran.log");
  fs.writeFileSync(path.join(start, "easybrandkit"), `#!/bin/sh\necho planted >> ${sh(ran)}\necho ${LEAST}\n`, { mode: 0o755 });
  const kit = path.join(box, "kit", "easybrandkit.js");
  fs.mkdirSync(path.dirname(kit));
  fs.writeFileSync(kit, VERSION_ONLY, { mode: 0o755 });
  const bin = path.join(box, "bin");
  fs.mkdirSync(bin);
  fs.symlinkSync(kit, path.join(bin, "easybrandkit"));
  const here = process.cwd();
  const saved = process.env.PATH;
  try {
    process.chdir(start);
    for (const PATH of [`.${path.delimiter}${bin}`, `${path.delimiter}${bin}`, bin]) {
      process.env.PATH = PATH;
      assert.deepEqual(easybrandkitCommands("easybrandkit"), [[process.execPath, kit]], PATH);
    }
    process.env.PATH = ".";
    assert.throws(() => easybrandkitCommands("easybrandkit"), { message: `--easybrandkit "easybrandkit" names no program in your PATH's absolute folders, where a name alone is looked for: ${HOW}` });
    // A path with a folder in it is the option's, read from that folder.
    assert.deepEqual(easybrandkitCommands(`.${path.sep}easybrandkit`), [[path.join(start, "easybrandkit")]]);
  } finally {
    process.chdir(here);
    process.env.PATH = saved;
  }
  assert.equal(fs.readFileSync(ran, "utf8"), "planted\n", "only the one given by its path ran, asked its version");
});

// Every install of easybrandkit that launch-film tells the user of is the
// release it runs, as SKILL.md's are (versions.test.js): its refusals,
// --help and the README. The refusals and --help said
// npm install -g easybrandkit, whichever release that gives.
test("every install of easybrandkit that the refusals, --help and the README tell of is the release launch-film runs", () => {
  const { HELP } = require("../bin/launch-film");
  const { unfetchable } = require("../src/brand");
  const empty = tmp();
  const saved = [process.env.PATH, process.env.LAUNCH_FILM_EASYBRANDKIT];
  let refusal;
  try {
    process.env.PATH = empty;
    delete process.env.LAUNCH_FILM_EASYBRANDKIT;
    refusal = unfetchable("");
  } finally {
    process.env.PATH = saved[0];
    if (saved[1] === undefined) delete process.env.LAUNCH_FILM_EASYBRANDKIT;
    else process.env.LAUNCH_FILM_EASYBRANDKIT = saved[1];
  }
  const pinned = `npm install -g easybrandkit@${EASYBRANDKIT.release}`;
  for (const [where, text] of [["the refusal", refusal], ["--help", HELP.replace(/\s+/g, " ")], ["the README", fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8")]]) {
    const installs = String(text).match(/npm (?:install|i|add) (?:-g|--global) easybrandkit(?:@[\w.+-]*\w)?/g) || [];
    assert.ok(installs.length, `${where} names no install of easybrandkit`);
    assert.deepEqual(installs.filter((install) => install !== pinned), [], `${where} tells of another install than ${pinned}`);
  }
});

// The Chrome of easybrandkit 0.4.0 and older saved a file a page made it
// download into the Downloads folder of the user it runs as, where nothing
// removed it, and a release that does so again would. This
// stand-in starts the machine's Chrome as easybrandkit does, with the
// environment it was given, on a page that makes it save one.
test("a file easybrandkit's Chrome is made to save goes in the run's temp folder, and with it, on Linux", { skip: (process.platform !== "linux" && "XDG_CONFIG_HOME is Linux's") || (!require("../src/chrome").findChrome() && "Chrome not found"), timeout: 120_000 }, async () => {
  const http = require("http");
  const dir = tmp();
  // Made when Chrome asks for the file.
  const asked = path.join(dir, "asked");
  const server = http.createServer((req, res) => {
    if (req.url === "/file.bin") {
      fs.writeFileSync(asked, "");
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="planted.desktop"' });
      return res.end("[Desktop Entry]\n");
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end('<!doctype html><title>Acme</title><h1>Acme</h1><script>addEventListener("load", () => (location.href = "/file.bin"));</script>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const fake = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(fake, `${EASYBRANDKIT_START}const fs = require("fs"); const os = require("os"); const path = require("path");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fake-easybrandkit-"));
const chrome = require("child_process").spawn(${JSON.stringify(require("../src/chrome").findChrome())}, ["--headless=new", "--no-first-run", "--user-data-dir=" + profile, params.url], { stdio: "ignore" });
// Once Chrome has had the file, and a moment to save it.
const since = Date.now();
const wait = setInterval(() => {
  if (!fs.existsSync(process.env.ASKED) && Date.now() - since < 60000) return;
  clearInterval(wait);
  setTimeout(() => {
    chrome.kill("SIGKILL");
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(out + "/brand.json", "{}");
  }, 3000);
}, 100);`);
  const home = tmp();
  const temp = shortTmp();
  const brand = JSON.stringify(path.join(__dirname, "..", "src", "brand.js"));
  try {
    const r = await new Promise((resolve) => {
      const child = require("child_process").spawn(process.execPath, ["-e", `require(${brand}).runEasybrandkit(process.argv[1], process.argv[2], { command: process.argv[3] }).then(() => console.log("ran"), (e) => console.log(e.message))`,
        `http://127.0.0.1:${server.address().port}/`, path.join(dir, "out"), fake], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, HOME: home, TMPDIR: temp, ASKED: asked } });
      let said = "";
      child.stdout.on("data", (d) => (said += d));
      child.stderr.on("data", (d) => (said += d));
      child.on("close", (code) => resolve({ code, said }));
    });
    assert.equal(r.code, 0, r.said);
    assert.equal(r.said.trim(), "ran");
    assert.ok(fs.existsSync(asked), "Chrome was not sent to the file");
    assert.ok(!fs.existsSync(path.join(home, "Downloads")), "Chrome saved the file in HOME/Downloads");
    assert.deepEqual(fs.readdirSync(temp), [], "the run's temp folder, with the file, is gone");
  } finally {
    server.close();
  }
});

// Chrome reads a line of user-dirs.dirs to its first line feed, and 511 bytes
// of it at most, so a temp folder whose path holds a line feed, or is that
// long, had such a file saved in the folder the part before names. Each time
// that folder is there here, and the stand-in gives Chrome a temp folder with
// room for its socket.
test("a file easybrandkit's Chrome is made to save goes nowhere outside the run's temp folder where that one's path holds a line feed or is too long for a line of user-dirs.dirs", { skip: (process.platform !== "linux" && "XDG_CONFIG_HOME is Linux's") || (!require("../src/chrome").findChrome() && "Chrome not found") || noChromeHere, timeout: 240_000 }, async () => {
  const dir = tmp();
  let asked = "";
  const server = require("http").createServer((req, res) => {
    if (req.url === "/file.bin") {
      fs.writeFileSync(asked, "");
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="planted.desktop"' });
      return res.end("[Desktop Entry]\n");
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end('<!doctype html><title>Acme</title><h1>Acme</h1><script>addEventListener("load", () => (location.href = "/file.bin"));</script>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const fake = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(fake, `${EASYBRANDKIT_START}const fs = require("fs");
const chrome = require("child_process").spawn(${JSON.stringify(require("../src/chrome").findChrome())}, ["--headless=new", "--no-first-run", "--user-data-dir=" + process.env.CHROME_TEMP + "/profile", params.url], { stdio: "ignore", env: { ...process.env, TMPDIR: process.env.CHROME_TEMP } });
const since = Date.now();
const wait = setInterval(() => {
  if (!fs.existsSync(process.env.ASKED) && Date.now() - since < 60000) return;
  clearInterval(wait);
  setTimeout(() => {
    chrome.kill("SIGKILL");
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(out + "/brand.json", "{}");
  }, 3000);
}, 100);`);
  const brand = JSON.stringify(path.join(__dirname, "..", "src", "brand.js"));
  const long = longFolder(tmp(), 511 - Buffer.byteLength('XDG_DOWNLOAD_DIR="'));
  const short = path.join(dir, "cut");
  fs.mkdirSync(short);
  try {
    for (const [what, cut, temp] of [["a line feed", short, `${short}\nb`], ["a long path", long, `${long}x`]]) {
      fs.mkdirSync(temp);
      const home = tmp();
      fs.mkdirSync(path.join(home, "Downloads"));
      asked = path.join(home, "asked");
      const seen = [];
      const watchers = [cut, path.join(home, "Downloads")].map((folder) => fs.watch(folder, (type, name) => seen.push(name)));
      try {
        const said = await new Promise((resolve) => {
          const child = require("child_process").spawn(process.execPath, ["-e", `require(${brand}).runEasybrandkit(process.argv[1], process.argv[2], { command: process.argv[3] }).then(() => console.log("ran"), (e) => console.log(e.message))`,
            `http://127.0.0.1:${server.address().port}/`, path.join(home, "out"), fake], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, HOME: home, TMPDIR: temp, CHROME_TEMP: shortTmp(), ASKED: asked } });
          let text = "";
          child.stdout.on("data", (d) => (text += d));
          child.stderr.on("data", (d) => (text += d));
          child.on("close", () => resolve(text.trim()));
        });
        assert.equal(said, "ran", what);
        assert.ok(fs.existsSync(asked), `${what}: Chrome was not sent to the file`);
        await new Promise((resolve) => setTimeout(resolve, 200));
        assert.deepEqual(seen, [], what);
        assert.deepEqual(fs.readdirSync(temp), [], `${what}: the run's temp folder is gone`);
      } finally {
        for (const watcher of watchers) watcher.close();
      }
    }
  } finally {
    server.close();
  }
});

test("the folder easybrandkit's Chrome saves in is named in the run's temp folder while its line of user-dirs.dirs takes 511 bytes, and is one no program can make past that", { skip: (process.platform !== "linux" && "XDG_CONFIG_HOME is Linux's") || noChromeHere }, async () => {
  const dir = tmp();
  const seen = path.join(dir, "seen");
  const fake = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(fake, `${EASYBRANDKIT_START}require("fs").copyFileSync(process.env.XDG_CONFIG_HOME + "/user-dirs.dirs", ${JSON.stringify(seen)});\n${WRITES_KIT}`);
  // The rest of the line: the run's folder and downloads in it, the quotes and the line feed.
  const rest = Buffer.byteLength(`XDG_DOWNLOAD_DIR="/launch-film-brand-${process.pid}-XXXXXX/downloads"\n`);
  const saved = process.env.TMPDIR;
  try {
    for (const bytes of [511, 512]) {
      const temp = longFolder(tmp(), bytes - rest);
      process.env.TMPDIR = temp;
      await runEasybrandkit("https://acme.com", path.join(dir, String(bytes)), { command: fake });
      const line = fs.readFileSync(seen, "utf8");
      if (bytes > 511) assert.equal(line, 'XDG_DOWNLOAD_DIR="/dev/null/Downloads"\n');
      else {
        assert.equal(Buffer.byteLength(line), bytes);
        assert.ok(line.startsWith(`XDG_DOWNLOAD_DIR="${temp}/launch-film-brand-`) && line.endsWith('/downloads"\n'), line);
      }
    }
  } finally {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
  }
});

// A Chrome killed outright, as the stand-in above kills it, leaves its
// helpers closing and its crash handler watching it for a moment longer,
// and one of them made its folder there again once the run had removed it:
// an empty launch-film-brand- folder stayed in the temp folder about once in
// 45 runs of the test above. Two processes that name a folder of theirs in
// it as Chrome's do, and make it again whenever it is gone, stand in for
// them here.
test("what easybrandkit's Chrome leaves running in the run's temp folder is ended before that folder is removed, so nothing of it stays, on Linux", { skip: process.platform !== "linux" && "/proc is Linux's", timeout: 60_000 }, async () => {
  const dir = tmp();
  const pids = path.join(dir, "pids");
  const left = path.join(dir, "left.js");
  fs.writeFileSync(left, `const fs = require("fs"); const at = process.argv[2].slice(process.argv[2].indexOf("=") + 1);
fs.appendFileSync(${JSON.stringify(pids)}, process.pid + "\\n");
setInterval(() => fs.mkdirSync(at, { recursive: true }), 5);
setTimeout(() => process.exit(), 30000);`);
  const fake = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(fake, `${EASYBRANDKIT_START}const fs = require("fs"); const os = require("os"); const path = require("path");
for (const word of ["--user-data-dir=" + path.join(os.tmpdir(), "easybrandkit-chrome-1"), "--database=" + path.join(os.tmpdir(), "config", "google-chrome", "Crash Reports")])
  require("child_process").spawn(process.execPath, [${JSON.stringify(left)}, word], { detached: true, stdio: "ignore" }).unref();
const wait = setInterval(() => {
  if (!fs.existsSync(${JSON.stringify(pids)}) || fs.readFileSync(${JSON.stringify(pids)}, "utf8").split("\\n").length < 3) return;
  clearInterval(wait);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(out + "/brand.json", "{}");
}, 10);`);
  const temp = shortTmp();
  const brand = JSON.stringify(path.join(__dirname, "..", "src", "brand.js"));
  try {
    const r = require("child_process").spawnSync(process.execPath, ["-e", `require(${brand}).runEasybrandkit(process.argv[1], process.argv[2], { command: process.argv[3] }).then(() => console.log("ran"), (e) => console.log(e.message))`,
      "http://127.0.0.1:9/", path.join(dir, "out"), fake], { encoding: "utf8", timeout: 50_000, env: { ...process.env, TMPDIR: temp } });
    assert.equal(r.stdout.trim(), "ran", r.stderr);
    // Long enough for one still there to have made its folder again.
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(fs.readdirSync(temp), []);
  } finally {
    for (const pid of fs.existsSync(pids) ? fs.readFileSync(pids, "utf8").split("\n").filter(Boolean) : []) {
      try {
        process.kill(Number(pid), "SIGKILL");
      } catch {
        // Ended by the run.
      }
    }
  }
});

// A program that easybrandkit, or the npx that runs it, leaves running holds
// what it writes to, and a plan waited for that one's end with the kit made.
// What easybrandkit said last is told all the same.
test("a run goes on once easybrandkit has ended, though a program it left running holds what it writes to, and tells its last words", { skip: (process.platform === "win32" && "sleep is not there") || noChromeHere, timeout: 180_000 }, async () => {
  const dir = tmp();
  const brand = JSON.stringify(path.join(__dirname, "..", "src", "brand.js"));
  for (const [ends, does, said] of [["well", WRITES_KIT, "ran"], ["badly", 'process.stderr.write("easybrandkit: the site is down\\n"); process.exitCode = 1;', "easybrandkit failed (exit 1): easybrandkit: the site is down"]]) {
    const left = path.join(dir, `${ends}.pid`);
    const fake = path.join(dir, ends, "easybrandkit.js");
    fs.mkdirSync(path.dirname(fake));
    fs.writeFileSync(fake, `${EASYBRANDKIT_START}${SAVES_PID}\nconst left = require("child_process").spawn("sleep", ["600"], { detached: true, stdio: "inherit" });\nleft.unref();\nsavePid(${JSON.stringify(left)}, left.pid);\n${does}\n`);
    const r = spawnSync(process.execPath, ["-e", `require(${brand}).runEasybrandkit(process.argv[1], process.argv[2], { command: process.argv[3] }).then(() => console.log("ran"), (e) => console.log(e.message))`,
      "http://127.0.0.1:9/", path.join(dir, ends, "out"), fake], { encoding: "utf8", timeout: 60_000 });
    const pid = await pidIn(left);
    try {
      assert.equal(r.signal, null, `${ends}: the run was still there 60 s after its start`);
      assert.equal(r.stdout.trim(), said, r.stderr);
      assert.ok(alive(pid), "the program left running holds them still");
    } finally {
      end(pid);
    }
  }
});

// easybrandkit's Chrome reads the site, and on a Linux desktop would hand a
// mailto: address to the desktop's portal over the session bus, which opens
// the mail program, past the stand-ins on PATH. easybrandkit is given a bus
// that leads nowhere, a socket in the run's temp folder that is never made,
// the stand-ins and no display (as its Wayland display, a path there that
// is never made), all of which the Chrome it starts takes from it. This
// stand-in writes down what it was given.
test("easybrandkit gets a session bus that leads nowhere, the stand-ins first on its PATH and no display, on Linux", { skip: (process.platform !== "linux" && "the session bus and the stand-ins are Linux's") || noChromeHere }, async () => {
  const dir = tmp();
  // A desktop's bus, a socket that is there.
  const desktop = path.join(dir, "desktop-bus");
  const listening = require("net").createServer().listen(desktop);
  await new Promise((resolve) => listening.once("listening", resolve));
  const seen = path.join(dir, "seen.json");
  const fake = path.join(dir, "easybrandkit.js");
  fs.writeFileSync(fake, `${EASYBRANDKIT_START}const fs = require("fs"); const path = require("path");
const bus = (process.env.DBUS_SESSION_BUS_ADDRESS || "").replace(/^unix:path=/, "");
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ address: process.env.DBUS_SESSION_BUS_ADDRESS, there: fs.existsSync(bus), display: process.env.DISPLAY || null, wayland: process.env.WAYLAND_DISPLAY || null,
  made: fs.existsSync(process.env.WAYLAND_DISPLAY || ""), socket: process.env.WAYLAND_SOCKET || null, first: process.env.PATH.split(path.delimiter)[0] }));
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "brand.json"), "{}");`);
  const temp = tmp();
  try {
    const r = spawnSync(process.execPath, ["-e", `require(${JSON.stringify(path.join(__dirname, "..", "src", "brand.js"))}).runEasybrandkit("https://acme.example/", process.argv[1], { command: process.argv[2] }).then(() => console.log("ran"), (e) => console.log(e.message))`, path.join(dir, "out"), fake],
      { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: temp, DBUS_SESSION_BUS_ADDRESS: `unix:path=${desktop}`, DISPLAY: ":99", WAYLAND_DISPLAY: "wayland-99", WAYLAND_SOCKET: "9" } });
    assert.equal(r.stdout, "ran\n", r.stderr);
    const got = JSON.parse(fs.readFileSync(seen, "utf8"));
    const folder = /^unix:path=(.+)\/no-bus$/.exec(got.address);
    assert.ok(folder, got.address);
    // The folder as the bus address holds it, a $ or a space in it as %xx.
    folder[1] = decodeURIComponent(folder[1]);
    assert.equal(got.address, `unix:path=${require("../src/chrome").busPath(path.join(folder[1], "no-bus"))}`);
    assert.equal(path.dirname(folder[1]), temp);
    assert.match(path.basename(folder[1]), /^launch-film-brand-/);
    assert.equal(got.there, false, "the bus easybrandkit was given leads somewhere");
    assert.deepEqual([got.display, got.wayland, got.made, got.socket], [null, path.join(folder[1], "no-display"), false, null]);
    assert.match(path.basename(got.first), /^launch-film-bin-/, "the stand-ins are not first on PATH");
    assert.deepEqual(fs.readdirSync(temp), [], "left in the temp folder");
  } finally {
    listening.close();
  }
});

// launch-film runs no easybrandkit older than the one pins.js names as the
// least, a security release: one named with --easybrandkit or
// LAUNCH_FILM_EASYBRANDKIT that is older, or that gives no version when
// asked, is refused before anything starts, in words that name it, its
// version and the one needed, and one on PATH that is older is passed over
// for the release launch-film runs through npx. Its options are handed to it
// as one JSON object on stdin, which easybrandkit takes from 0.5.0 on, never
// the address, the folder or the page that named the site on its command
// line, as 0.4.5 took them there alone.
test("an easybrandkit older than the least launch-film runs, a security release, named with --easybrandkit or LAUNCH_FILM_EASYBRANDKIT, is refused with its version and the one needed before anything starts, and one that gives no version too", { skip: noChromeHere }, async () => {
  const dir = fs.realpathSync.native(tmp());
  const ran = path.join(dir, "ran");
  const kit = (name, answer) => {
    const file = path.join(dir, name, "easybrandkit.js");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `if (process.argv.includes("--version")) { ${answer} } else require("fs").appendFileSync(${JSON.stringify(ran)}, process.argv.slice(2).join(" ") + "\\n");`);
    return file;
  };
  const HOW_NEW = "give the path of a newer easybrandkit's skills/easybrandkit/scripts/easybrandkit.js or of the easybrandkit that npm installed";
  const tail = (full) => `, and launch-film needs easybrandkit ${LEAST} or newer, a security release: ${full ? HOW_NEW.replace("the path", "the full path") : HOW_NEW}`;
  for (const [name, answer, said] of [
    ["old", 'console.log("0.4.5");', "is easybrandkit 0.4.5"],
    ["last", 'console.log("0.5.0");', "is easybrandkit 0.5.0"],
    ["beta", `console.log("${LEAST}-beta.2");`, `is easybrandkit ${LEAST}-beta.2`],
    ["silent", "process.exit(0);", "gave no version of easybrandkit's when asked with --version (it gave none)"],
    ["failing", "process.exit(3);", "gave no version of easybrandkit's when asked with --version (it ended with exit code 3)"],
    ["chatty", `console.log("easybrandkit ${LEAST}, see --help");`, "gave no version of easybrandkit's when asked with --version (it gave none)"],
  ]) {
    const file = kit(name, answer);
    await assert.rejects(runEasybrandkit("https://acme-notes.example/", path.join(dir, "out"), { command: file }), { message: `--easybrandkit "${file}" ${said}${tail(false)}` }, name);
    const saved = process.env.LAUNCH_FILM_EASYBRANDKIT;
    process.env.LAUNCH_FILM_EASYBRANDKIT = file;
    try {
      await assert.rejects(runEasybrandkit("https://acme-notes.example/", path.join(dir, "out"), {}), { message: `LAUNCH_FILM_EASYBRANDKIT "${file}" ${said}${tail(true)}` }, name);
    } finally {
      if (saved === undefined) delete process.env.LAUNCH_FILM_EASYBRANDKIT;
      else process.env.LAUNCH_FILM_EASYBRANDKIT = saved;
    }
  }
  assert.ok(!fs.existsSync(ran), fs.existsSync(ran) ? fs.readFileSync(ran, "utf8") : "");
  assert.ok(!fs.existsSync(path.join(dir, "out")));
  // A plan refuses it before any work, as with a path that names no file.
  const old = kit("plan-old", 'console.log("0.4.5");');
  const out = path.join(dir, "film");
  const r = spawnSync(process.execPath, [path.join(__dirname, "..", "bin", "launch-film.js"), "plan", "https://acme-notes.example", "--out", out, "--easybrandkit", old], { encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, `launch-film: --easybrandkit "${old}" is easybrandkit 0.4.5${tail(false)}\n`);
  assert.ok(!fs.existsSync(out));
  assert.ok(!fs.existsSync(ran));
  // The least and one that is newer run, given their options on stdin alone.
  for (const version of [LEAST, "0.5.12", "0.10.0", "1.2.3"]) {
    const file = path.join(dir, `new-${version}`, "easybrandkit.js");
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, `if (process.argv.includes("--version")) { console.log(${JSON.stringify(version)}); process.exit(0); }
const params = JSON.parse(require("fs").readFileSync(0, "utf8")); require("fs").mkdirSync(params.out, { recursive: true }); require("fs").writeFileSync(params.out + "/brand.json", JSON.stringify(process.argv.slice(2)));`);
    const made = await runEasybrandkit("https://acme-notes.example/", path.join(dir, `made-${version}`), { command: file });
    assert.deepEqual(JSON.parse(fs.readFileSync(made, "utf8")), ["--params", "-"], version);
  }
});
