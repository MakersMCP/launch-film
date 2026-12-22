"use strict";
// ─── the addresses launch-film opens ───────────────────────────────────────
// Every request launch-film makes itself (the page a plan reads the words
// of, an App Store listing's lookup with its icon and screenshots, and the
// faces Google Fonts gives) and every request the Chrome that reads a site's
// words sends (chrome.js, through its proxy, proxy.js) is held to the rule
// the kits share (address.js): the address the run was given keeps its
// scheme, host and port, and any other address is asked for only on port 80
// or 443 of the public internet, never at an address of this machine or on
// one of its networks. A name whose answers mix, some on the public internet
// and some not, is asked for nowhere, the address given included, and
// MAKERSMCP_REFUSE_ADDRESSES names more addresses that are refused, the
// address given's among them. Each hop of a redirect is judged before it is
// asked for. Each name is looked up once a run, by the run's rule, and a
// request connects only to an address that lookup found and the rule took,
// through no proxy the environment names (dial.js).

const http = require("http");
const https = require("https");
const zlib = require("zlib");
const { guardFor, refusedAddresses, interfacesUnread, withoutUser, UNRESOLVED } = require("./address");
const { judgedRequest } = require("./dial");

// The rule for a run that was given `given`, a web address, or none (null):
// a value of MAKERSMCP_REFUSE_ADDRESSES that does not parse fails it, in
// words that name the setting.
const ruleFor = (given = null) => guardFor(given || null, { refused: refusedAddresses() });

// The run's own rule, which the command sets for the address it was given
// (setRun), and which is one with no address given where it sets none, as
// for a render. Every request of the run, and every one its browser that
// reads a site sends, goes by it, so a name is looked up once a run.
let current = null;
function setRun(given = null) {
  current = ruleFor(given);
  return current;
}
const run = () => current || setRun(null);

// Why a command that opens addresses cannot run, said before any work, or
// null: a MAKERSMCP_REFUSE_ADDRESSES that does not parse, or a system that
// does not let it read this machine's network interfaces, whose addresses
// and networks the rule refuses away from the address given (address.js
// ownIp), so no address could be told from one of this machine's.
function unready() {
  try {
    refusedAddresses();
  } catch (err) {
    return err.message;
  }
  const unread = interfacesUnread();
  if (!unread) return null;
  return `this machine's network interfaces could not be read: ${unread.words}. Without them launch-film cannot tell this machine's own addresses from those on the public internet, ` +
    "so it opens none: run it where the system lets a program read them; on Linux, a service needs AF_NETLINK among its RestrictAddressFamilies";
}

// What a request sends besides the headers it is given, as fetch() sends
// them, so a site answers it as it answered fetch().
const ASKED = { accept: "*/*", "accept-language": "*", "sec-fetch-mode": "cors", "accept-encoding": "gzip, deflate" };

// The redirects a request follows, as fetch() follows them.
const FOLLOWED = 20;
const MOVES = new Set([301, 302, 303, 307, 308]);

// A request the rule did not let go to `at`, the address asked for itself
// (hop 0) or one its redirects led to: refused { at, why, hop }, why as the
// rule says it, to follow "it" or "which".
function refusal(raw, at, why, hop) {
  return Object.assign(new Error(hop ? `${raw} led to ${withoutUser(at)}, which ${why}` : `${withoutUser(raw)} ${why}`), { refused: { at, why, hop } });
}

// The answer to a GET of url, connected to one of the addresses the rule
// took for its host, which addressesOf() resolves to (dial.js).
function answerOf(url, { headers, signal, addressesOf }) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const req = client.get(url, { headers, signal, ...judgedRequest(url, addressesOf, { signal }) }, resolve);
    req.on("error", reject);
  });
}

// The most bytes an answer's body may come to, as it came or once
// decompressed: past it the request fails, as a small answer can unpack to
// gigabytes.
const BODY_MOST = 64 * 1024 * 1024;

// An answer's body, decompressed as fetch() decompresses one: gzip, deflate
// and br, and one in an encoding it does not know as it came; one of more
// than BODY_MOST fails the request, naming where it came from (at).
async function bodyOf(res, at) {
  const codings = String(res.headers["content-encoding"] || "").toLowerCase().split(",").map((one) => one.trim()).filter((one) => one && one !== "identity");
  const flush = { flush: zlib.constants.Z_SYNC_FLUSH, finishFlush: zlib.constants.Z_SYNC_FLUSH };
  const decoders = [];
  for (const coding of codings.reverse()) {
    const decoder = coding === "gzip" || coding === "x-gzip" ? zlib.createGunzip(flush) : coding === "deflate" ? zlib.createInflate(flush) : coding === "br" ? zlib.createBrotliDecompress() : null;
    if (!decoder) {
      decoders.length = 0;
      break;
    }
    decoders.push(decoder);
  }
  let stream = res;
  for (const decoder of decoders) {
    const from = stream;
    from.on("error", (err) => decoder.destroy(err));
    stream = from.pipe(decoder);
  }
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of stream) {
      size += chunk.length;
      if (size > BODY_MOST) throw new Error(`${at} answered with more than ${BODY_MOST / 1024 / 1024} MB${decoders.length ? " once unpacked" : ""}, which launch-film does not read`);
      chunks.push(chunk);
    }
  } finally {
    res.destroy();
    for (const decoder of decoders) decoder.destroy();
  }
  return Buffer.concat(chunks);
}

// A GET of raw, as fetch() makes one: its redirects followed, each hop
// judged by the rule (guard, the run's own unless another is given) before
// it is asked for, and connected only to an address the rule took. Resolves
// to { status, ok, url, headers, body }, url being where the redirects led
// and body the bytes of the answer. A hop the rule refuses fails it with
// refused (see refusal), and so does a name not found, which the rule cannot
// judge, in its words. signal gives the whole request up, its redirects and
// its body too.
async function get(raw, { headers = {}, signal = null, guard = run() } = {}) {
  let url = new URL(raw);
  for (let hop = 0; ; hop++) {
    if (!/^https?:$/.test(url.protocol)) throw new Error(`${hop ? `${raw} led to ${url.href}, which` : raw} is not an http or https address`);
    // No request goes to an address with a user name or password in it, at
    // any hop, as fetch() sends none: Node's own request sends them as the
    // answer to a password prompt the server did not give.
    if (url.username || url.password) throw new Error(hop ? `${raw} led to ${withoutUser(url.href)}, which was given with a user name or a password in it` : "its address has a user name or a password in it");
    const why = await guard.judge(url.href);
    if (why) throw refusal(raw, url.href, why, hop);
    const at = url.href;
    let res;
    try {
      res = await answerOf(url, { headers: { ...ASKED, ...headers }, signal, addressesOf: () => guard.addressesFor(at) });
    } catch (err) {
      // The address given at a name not found, which the rule lets go.
      if (err.code === "ENOTFOUND" && err.message.endsWith(UNRESOLVED)) throw refusal(raw, at, UNRESOLVED, hop);
      throw err;
    }
    const location = MOVES.has(res.statusCode) ? res.headers.location : undefined;
    if (location === undefined) {
      const body = await bodyOf(res, at);
      return { status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, url: url.href, headers: res.headers, body };
    }
    res.destroy();
    if (hop >= FOLLOWED) throw new Error(`${raw} was redirected more than ${FOLLOWED} times`);
    url = new URL(location, url);
  }
}

// How a request the rule refused is said after "could not be read" or the
// like: "it ..." for the address asked for, "it led to ..., which ..." for a
// hop of its redirects.
const refusedWords = ({ at, why, hop }) => (hop ? `it led to ${withoutUser(at)}, which ${why}` : `it ${why}`);

// A body as fetch()'s text() reads one: UTF-8, a byte order mark left off.
const textOf = (body) => new TextDecoder().decode(body);

module.exports = { ruleFor, setRun, run, unready, get, refusedWords, textOf };
