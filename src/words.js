"use strict";
// ─── the words ─────────────────────────────────────────────────────────────
// A film made without a brief takes its words from the product's own page:
// its title and description, its headline, the headings of its sections with
// the line under each, and the numbers it is proud of. They are read from
// the page's HTML; a page that builds its text in the browser is read in
// Chrome instead.
//
// The page, each hop of its redirects and every request that Chrome sends
// are held to the run's rule for the addresses it opens (web.js): a page the
// rule refuses is not read, and an address it refuses that a page leads to
// is not opened, the reason naming that address and why.

const { launch, evaluate, late: lateCall, proxyFailure, proxyNotes, updaterWhy, DROPPED, PROXY_SAID } = require("./chrome");
const web = require("./web");
const { said } = require("./confine");
const { withoutUser } = require("./address");
const { largerThan } = require("./doc");
const { toJson } = require("./json");

// The largest words.json a plan is given (--words), 16 MB (doc.js). A plan
// writes one of the words it read (bin/launch-film.js, makePlan): the
// title, description, headings, button labels and paragraphs of a page
// (fromHtml, IN_PAGE), or a store listing's (store.js, wordsFromListing),
// or those it was given. A site's are a few kilobytes, 8 KB the largest of
// those on the machine this was written on, but a page's paragraphs have
// no count, so a plan keeps only as many as the bound holds and never
// writes a words.json a later plan given it refuses (wordsText).
const WORDS_MOST = 16 * 1024 * 1024;

// The text of the words.json a plan writes, JSON with two spaces, at most
// WORDS_MOST bytes, and the words it holds: { text, words, kept, of }. Where
// the words come to more, only the first `kept` of their `of` paragraphs are
// kept, the most the bound holds, so what is left out is the end of a long
// page's text, of which a plan uses no more than its first 40 paragraphs
// (plan.js, copyFrom), and the plan says so. Where they come to more with no
// paragraph, as only a page or a --words file made to can, the words.json is
// refused before it is written, in the words a --words file past the bound
// is refused in (doc.js, largerThan).
function wordsText(words) {
  // Written as every file of launch-film's is, a page's controls escaped
  // (json.js, toJson), and measured so.
  const textOf = (w) => toJson(w, 2) + "\n";
  const paragraphs = words && typeof words === "object" && !Array.isArray(words) && Array.isArray(words.paragraphs) ? words.paragraphs : null;
  const whole = textOf(words);
  if (Buffer.byteLength(whole) <= WORDS_MOST) return { text: whole, words, kept: paragraphs ? paragraphs.length : 0, of: paragraphs ? paragraphs.length : 0 };
  const refused = () => largerThan("the words.json this plan makes", WORDS_MOST);
  if (!paragraphs) throw refused();
  const fits = (kept) => {
    const cut = { ...words, paragraphs: paragraphs.slice(0, kept) };
    const text = textOf(cut);
    return Buffer.byteLength(text) <= WORDS_MOST ? { text, words: cut, kept, of: paragraphs.length } : null;
  };
  // A paragraph of text takes its JSON with four spaces before it and a
  // comma and a line break after it, and a list of them two bytes more than
  // an empty list, the last one's comma left out, so this many fit.
  let room = WORDS_MOST - Buffer.byteLength(textOf({ ...words, paragraphs: [] })) - 2;
  let kept = 0;
  while (kept < paragraphs.length) {
    const size = Buffer.byteLength(toJson(paragraphs[kept]) ?? "null") + 6;
    if (size > room) break;
    room -= size;
    kept++;
  }
  const counted = fits(kept);
  if (counted) return counted;
  // A paragraph that is no text, as a --words file can hold, takes more
  // room than its JSON on one line: the most that fit, found by halves.
  let found = null;
  for (let low = -1, high = kept; high - low > 1;) {
    const middle = (low + high) >> 1;
    const cut = fits(middle);
    if (cut) {
      found = cut;
      low = middle;
    } else {
      high = middle;
    }
  }
  if (!found) throw refused();
  return found;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "\u2019", lsquo: "\u2018", rdquo: "\u201d", ldquo: "\u201c",
  hellip: "\u2026", mdash: "\u2014", ndash: "\u2013", middot: "\u00b7", bull: "\u2022", copy: "\u00a9", reg: "\u00ae", trade: "\u2122", times: "\u00d7" };
function decode(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
const textOf = (html) => decode(String(html).replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " "))
  .replace(/\s+/g, " ").trim();
const attr = (tag, name) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? decode(m[2] ?? m[3] ?? m[4] ?? "") : "";
};

// The words a page's HTML holds. The order of headings and paragraphs is the
// page's, so a section's heading is followed by its own line.
function fromHtml(html) {
  const out = { lang: "", title: "", description: "", siteName: "", ogTitle: "", ogDescription: "", headings: [], ctas: [], paragraphs: [], jsonld: [] };
  const htmlTag = /<html\b[^>]*>/i.exec(html);
  if (htmlTag) out.lang = attr(htmlTag[0], "lang").slice(0, 2).toLowerCase();
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (title) out.title = textOf(title[1]);
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = (attr(m[0], "property") || attr(m[0], "name")).toLowerCase();
    const content = attr(m[0], "content").replace(/\s+/g, " ").trim();
    if (!content) continue;
    if (key === "description" && !out.description) out.description = content;
    else if ((key === "og:description" || key === "twitter:description") && !out.ogDescription) out.ogDescription = content;
    else if ((key === "og:title" || key === "twitter:title") && !out.ogTitle) out.ogTitle = content;
    else if (key === "og:site_name" && !out.siteName) out.siteName = content;
  }
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      // Text alone: JSON-LD gives a value as an object or a list too, which a
      // film said as "[object Object]", and one nested thousands deep ended
      // the plan as it wrote its words.json.
      const said = (value) => (typeof value === "string" ? value : "");
      const data = JSON.parse(m[1].trim());
      for (const item of [data, ...(Array.isArray(data) ? data : []), ...((data && data["@graph"]) || [])]) {
        if (item && typeof item === "object" && !Array.isArray(item)) out.jsonld.push({ name: said(item.name), description: said(item.description), slogan: said(item.slogan) });
      }
    } catch {
      // Not JSON.
    }
  }
  const body = html.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ").replace(/<(nav|footer)\b[\s\S]*?<\/\1>/gi, " ");
  for (const m of body.matchAll(/<(h[1-4]|p)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = textOf(m[2]);
    if (!text) continue;
    const tag = m[1].toLowerCase();
    if (tag === "p") out.paragraphs.push(text);
    else out.headings.push({ level: Number(tag[1]), text, after: "" });
    // The first paragraph after a heading is its line.
    if (tag === "p" && out.headings.length) {
      const last = out.headings[out.headings.length - 1];
      if (!last.after) last.after = text;
    }
  }
  for (const m of body.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    const cls = attr(`<x ${m[2]}>`, "class");
    if (m[1].toLowerCase() === "a" && !/btn|button|cta|primary/i.test(cls)) continue;
    const text = textOf(m[3]);
    if (text && text.length <= 30 && !out.ctas.includes(text)) out.ctas.push(text);
  }
  return out;
}

// The same read in Chrome, from the page as it shows: only visible text.
const IN_PAGE = String.raw`(() => {
  const seen = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 2 && r.height > 2 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05; };
  const clean = (t) => String(t || "").replace(/\s+/g, " ").trim();
  const meta = (k) => { const m = document.querySelector('meta[property="' + k + '"],meta[name="' + k + '"]'); return m ? clean(m.content) : ""; };
  const out = { lang: (document.documentElement.lang || "").slice(0, 2).toLowerCase(), title: clean(document.title), description: meta("description"), siteName: meta("og:site_name"),
    ogTitle: meta("og:title") || meta("twitter:title"), ogDescription: meta("og:description") || meta("twitter:description"), headings: [], ctas: [], paragraphs: [], jsonld: [] };
  const inChrome = (el) => el.closest("nav,footer,header [role=navigation],dialog,[aria-modal=true]");
  for (const el of document.querySelectorAll("h1,h2,h3,h4,p")) {
    if (!seen(el) || inChrome(el)) continue;
    const text = clean(el.innerText);
    if (!text) continue;
    if (el.tagName === "P") {
      out.paragraphs.push(text);
      const last = out.headings[out.headings.length - 1];
      if (last && !last.after) last.after = text;
    } else out.headings.push({ level: Number(el.tagName[1]), text, after: "" });
  }
  for (const el of document.querySelectorAll("a,button")) {
    if (!seen(el) || inChrome(el)) continue;
    const cls = String(el.className || "");
    const s = getComputedStyle(el);
    const filled = s.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(s.backgroundColor);
    if (el.tagName === "A" && !/btn|button|cta|primary/i.test(cls) && !filled) continue;
    const text = clean(el.innerText);
    if (text && text.length <= 30 && !out.ctas.includes(text)) out.ctas.push(text);
  }
  return out;
})()`;

// Whether an address is a web page's, http or https. Only such a page is
// read: Chrome opens an address of another kind as well, a file of this
// machine's (file:) among them, and its scripts can read the machine's
// files from there.
function webPage(address) {
  try {
    return ["http:", "https:"].includes(new URL(String(address)).protocol);
  } catch {
    return false;
  }
}

// A page Chrome did not read, and why.
const unread = (why) => Object.assign(new Error(why), { unread: true });

// How long the page is given in Chrome (navigate, readPage): its address
// the 60 s Chrome is given to answer any call (chrome.js launch), from the
// first Page.navigate of it, both tries and both readings together; and its
// load event 30 s in each reading, from that reading's first Page.navigate,
// after which a page that never finishes loading (a stuck tracking script)
// is read as it stands, unless that was its second reading (readPage).
const ANSWER_WAIT = 60_000;
const LOAD_WAIT = 30_000;

// A tab of the browser for the page, as large as the page is read, which
// tells of its requests (lostOf) and keeps none of their bodies. Every
// dialog a page opens in it, an alert, a confirm or a prompt, is accepted at
// once, as a visitor would: left open, an alert stops the page's script, and
// with one opened after its load launch-film waited 60 s for Chrome to answer
// its read of the words and was told, as on a machine too busy, that Chrome
// did not answer.
async function tabFor(browser) {
  const tab = await browser.page();
  browser.on((msg) => {
    if (msg.sessionId === tab.sessionId && msg.method === "Page.javascriptDialogOpening") tab.call("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
  });
  await tab.call("Page.enable");
  await tab.call("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 });
  await tab.call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  if (browser.signIns.any) await answerSignIns(browser, tab);
  return tab;
}

// Has the tab ask launch-film for the user name and the password a site wants,
// and answers with those of the page's address (signin.js), its site's alone.
// To be asked, launch-film has to be told of the documents the tab loads and
// of all that is asked of the site itself, as a page can be open to all while
// its style sheets and data are not; each waits until it is let go on. A
// browser given no address with the two in it is told none of this.
async function answerSignIns(browser, tab) {
  browser.on((msg) => {
    if (msg.sessionId !== tab.sessionId) return;
    if (msg.method === "Fetch.requestPaused") tab.call("Fetch.continueRequest", { requestId: msg.params.requestId }).catch(() => {});
    if (msg.method === "Fetch.authRequired") tab.call("Fetch.continueWithAuth", { requestId: msg.params.requestId, authChallengeResponse: browser.signIns.answer(msg.params) }).catch(() => {});
  });
  await tab.call("Fetch.enable", { patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Request" }, ...browser.signIns.patterns], handleAuthRequests: true });
}

// What the page in tab is not read without, by the type Chrome gives its
// request, as said in a reason: its style sheets, its scripts, and the data
// its scripts ask for, with fetch() (Fetch) or XMLHttpRequest (XHR).
const NEEDED = { Stylesheet: "style sheet", Script: "script", Fetch: "data", XHR: "data" };

// Where in the page a request was asked for, as lostOf tells one place from
// another, by what Chrome gives as the request's initiator: the top frame of
// the script that asked, its address, line and column, so a script that asks
// again from a timer or a promise's callback asks from the same place; else
// the place the initiator names where its line and column are not both 0, as
// the page's HTML for one of its tags, and
// for what a style element of it imports, at the line and the column where
// the tag ends, or a module for what it imports. In Chrome 155 a tag's column
// moved with the length of its address. Any other request has no place, null:
// one whose initiator has no stack and line 0 and column 0, or no stack and
// no address, whatever its type. Chrome 155 gave every sheet that a style
// sheet file imports that file's address, and every sheet that a style
// element a script of the page made or rewrote imports about:client, each
// with line 0 and column 0 and no stack, whatever part of the page asked, so
// nothing told two of them apart. While such an initiator was a place, a page
// whose two parts each made a style element that imported a sheet, the one's
// lost in the first reading and the other's in the second, was read without
// the second sheet, with a note that the first reading had lost one from the
// same place, where link elements that the same scripts added stopped the
// reading with the advice to run again. An address the page itself had in
// that reading (pages, as
// lostOf keeps them), the one its tab was led to or one it gave itself with
// history.pushState or replaceState, is written as PAGE, so a tag of the
// page's HTML and a call in a script written in it keep their place
// whatever address the page was read at or gave itself. Chrome 155 gave a
// tag the address the page had as the tag's request was made, and a call
// the one it had as Chrome read the call's script, which the call kept
// after the page changed its address. For a page reached through a redirect
// that adds a number at every visit that address was another in the second
// reading, and such a page whose tag was lost in both readings was not read
// at any run, with the advice to run again. While only the address the page
// had as a request was made counted, a page whose script asked again for
// data it had lost, after the page had changed its address, and got it was
// read with a note that said it was read without it. A call in a script with
// no address of its own has the url "" there, so its place is its line and
// column in that script's text, and a call in an event handler has a place
// that Chrome counts from where it put the handler (spotOf); within one
// reading spotOf tells these, and the scripts of the page itself, apart. An
// address is taken for the page's without its fragment: Chrome 155 gave a
// call in an event handler the page's address with the fragment the page had
// (https://site.test/#top), and every other initiator's address without it,
// and while that address was not the page's, the handlers of a page read at
// an address with a fragment were one place within a reading.
const PAGE = "the page";
const topOf = (by) => (by && by.stack && Array.isArray(by.stack.callFrames) ? by.stack.callFrames[0] : null);
function placeOf(initiator, pages = new Set()) {
  const by = initiator || {};
  const top = topOf(by);
  const where = (url) => (pages.has(String(url).split("#")[0]) ? PAGE : url);
  if (top) return `${where(top.url)} ${top.lineNumber} ${top.columnNumber}`;
  if (by.url && (by.lineNumber || by.columnNumber)) return `${where(by.url)} ${by.lineNumber} ${by.columnNumber}`;
  return null;
}

// Where in the page a request was asked for within one reading, as lostOf
// takes a later request to make up for a loss only from the same: its place
// (placeOf), and for a call in a script with no address of its own or in the
// page itself (PAGE) also the id Chrome gave the script it is in. Chrome 155
// gave a call in a script element whose text a script of the page set, in one
// that document.write wrote and in code run with eval the url "" and the line
// and the column in that script's text, so all such scripts of a page had one
// address. It gave a call in an event handler, as an onload attribute, the
// page's address and the line and the column in the handler's text counted
// from as far as it had read the page's HTML when the handler was set: from
// where the handler's tag ends in the HTML, from where the element of the
// script that set it ends where a script of the HTML that Chrome waited for
// set it as it ran, from
// where the HTML had been read to where an async script set it, from the end
// of the HTML in a DOMContentLoaded listener or a defer script, and from line
// 0 and column 0 once it was done with the HTML, as in a load listener,
// whatever script set it. While the place was that alone, two parts whose
// such scripts or handlers asked for the same data from the start of their
// text were one place, and a page whose one part lost it in both readings and
// whose other part got it was read without the first part's heading and with
// no note, for written scripts and for handlers. Each such script and handler
// had an id of its own, the same at each of its calls and when the handler
// ran again, and so did each script element of the page's HTML, which kept
// its id where the page loaded itself again in its tab. Script elements that
// a script set or wrote with one text had one id, as did new Function of one
// body, string timers of one text, javascript: addresses of one text and eval
// of one text run again from one place; eval of one text from two places had
// two ids, and a handler set again, with the same text or in a page that
// loaded itself again, had another. Whether a loss of the second reading is
// one of both is told by the place alone (readPage): Chrome numbered the
// scripts of each reading's tab in the order it read them, so two script
// files that came in the other order in the second tab traded their ids, and
// where a script lost in the first reading came in the second, every script
// read after it had another id there.
// A request with no place has no spot.
function spotOf(initiator, place) {
  const top = topOf(initiator);
  return top && (top.url === "" || place.startsWith(`${PAGE} `)) ? `${place} ${top.scriptId}` : place;
}

// The style sheets, scripts and data of the page in tab, the tab's own
// frame's (whose id is the tab's), whose load ended with one of the errors of
// chrome.js DROPPED, each as { url, kind, errorText }, an address once with
// the error it first had: all() gives them in the order of their addresses'
// characters, so the same losses are told the same way in whatever order
// Chrome tells them, and lost() the first of them, else null. left() gives
// those of them that no later request made up for: one of the same address
// and kind, asked for from the same place in the page (placeOf; from the same
// script or event handler as well where that is in the page itself or has no
// address of its own, by the id Chrome gave it, spotOf), whose load
// finished after the loss, at that address or led through it by redirects,
// before seal() (readOnce calls it as the words are about to be read), as
// when a page's script asks again for data it lost and gets it; lost once
// more after that, the address is left again, and an address lost from two
// places is left until a request from each of them came. Two parts of a page
// can each ask for one address for themselves, as a script included twice or
// data that two parts fetch, and what came to the one does not give the
// other what it builds: while any later request of the address made up for a
// loss, Chrome 155 read a page whose one part lost its data, in both
// readings, and whose other part asked for it 1.5 s later and got it,
// without the first part's heading and with no note. So a loss stays where
// the page asks again from another place, as a loader that adds a lost tag
// again does, although what it asked for came; and two parts that ask for
// one address through one function of the page's, a fetch helper they share,
// are one place, so the request of the one makes up for the loss of the
// other. A request with no place (placeOf) makes up for no loss, and nothing
// makes up for its own, as nothing tells where in the page it was asked for.
// from() gives each loss with where it was asked for, as { url, kind, place,
// left }, place null for one with no place, left while no later request made
// up for it. A page read
// without its sheet shows what the sheet hides and leaves out what it draws:
// with its sheet's connections closed, the words read in Chrome 155 held a
// heading the sheet kept hidden and missed a link the sheet drew as a
// button, and nothing said so. A page read without its script
// lacks what the script builds, and the page read in Chrome is one whose
// HTML lacks its headings (readWords): with its script's connection closed,
// Chrome 155 gave the page's one paragraph and no heading, and nothing said
// so. A page read without the data its script fetches lacks what the script
// builds from it in the same way. One the page's server answered with an
// error, one the page or the browser cancelled, and one that failed in
// another way are what a visitor gets as well, and are not counted; one the
// proxy refused is told as any request it refused (proxyNotes). stop() lets
// go of it.
function lostOf(browser, tab) {
  const asked = new Map();
  const lost = new Map();
  // For each address lost, the kind, the place and the spot (spotOf) of each
  // of its losses, each left until a later request of that kind from that
  // spot came, and for good where it has none.
  const from = new Map();
  // Every address the page in the tab had in this reading (placeOf): the
  // one the tab's frame was led to, each one the page gave itself, and the
  // documentURL of each of its requests, all without the fragment, as
  // placeOf compares an initiator's address. Chrome 155 gave the ones the
  // page gave itself with the fragment, and the others without. A frame's
  // are not the page's: Chrome 155 told where a frame of the page was led
  // and each address it gave itself on the tab's session as well, and gave a
  // call in the frame's script that asked through the page (parent.fetch) the
  // frame's address, so that call has its place in the frame, as one in a
  // file at that address.
  const pages = new Set();
  let sealed = false;
  const on = (msg) => {
    if (msg.sessionId !== tab.sessionId || !msg.params) return;
    const { requestId } = msg.params;
    if (msg.method === "Page.frameNavigated" && msg.params.frame && msg.params.frame.id === tab.targetId) pages.add(msg.params.frame.url);
    if (msg.method === "Page.navigatedWithinDocument" && msg.params.frameId === tab.targetId) pages.add(String(msg.params.url).split("#")[0]);
    if (msg.method === "Network.requestWillBeSent" && NEEDED[msg.params.type] && msg.params.frameId === tab.targetId && msg.params.request) {
      pages.add(msg.params.documentURL);
      // A redirect is told with the same requestId and its new address, and
      // keeps the place of the request it was led from.
      const url = String(msg.params.request.url);
      const was = asked.get(requestId);
      const place = was ? was.place : placeOf(msg.params.initiator, pages);
      asked.set(requestId, { url, kind: NEEDED[msg.params.type], way: was ? [...was.way, url] : [url], place, spot: was ? was.spot : spotOf(msg.params.initiator, place) });
    }
    if (!asked.has(requestId)) return;
    const { url, kind, way, place, spot } = asked.get(requestId);
    if (msg.method === "Network.loadingFinished" && !sealed && spot !== null) for (const address of way) for (const one of from.get(address) || []) if (one.kind === kind && one.spot === spot) one.left = false;
    if (msg.method === "Network.loadingFailed" && !msg.params.canceled && DROPPED.has(msg.params.errorText)) {
      if (!lost.has(url)) lost.set(url, { url, kind, errorText: msg.params.errorText });
      if (!from.has(url)) from.set(url, []);
      const one = from.get(url).find((was) => was.kind === kind && was.spot === spot);
      if (one) one.left = true;
      else from.get(url).push({ kind, place, spot, left: true });
    }
  };
  browser.on(on);
  const all = () => [...lost.values()].sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
  return {
    lost: () => all()[0] || null,
    all,
    left: () => all().filter((one) => from.get(one.url).some((was) => was.left)),
    from: () => [...from].flatMap(([url, ones]) => ones.map(({ kind, place, left }) => ({ url, kind, place, left }))),
    seal: () => (sealed = true),
    stop: () => browser.off(on),
  };
}

// The wait for the load event of the page in tab: loaded resolves to true
// once the tab's first load event came by `by` (a time in ms), and to false
// at `by` or when that event comes only after it, as it can before a timer
// that runs late on a busy machine has had its turn; stop() lets go of it,
// its timer and its listener with it.
function loadOf(browser, tab, by) {
  let done;
  let timer;
  const loaded = new Promise((resolve) => (done = resolve));
  const on = (msg) => {
    if (msg.sessionId !== tab.sessionId || msg.method !== "Page.loadEventFired") return;
    stop();
    done(Date.now() <= by);
  };
  const stop = () => {
    browser.off(on);
    clearTimeout(timer);
  };
  browser.on(on);
  timer = setTimeout(() => {
    stop();
    done(false);
  }, Math.max(0, by - Date.now()));
  timer.unref();
  return { loaded, stop };
}

// The address a tab on Chrome's error page failed at, as its frame tells
// it, else url, the one it was asked for. Chrome 155 had the error page in
// the frame by the time it answered a Page.getFrameTree sent on its answer.
async function failedAt(tab, url) {
  const { frameTree } = await tab.call("Page.getFrameTree").catch(() => ({}));
  return (frameTree && frameTree.frame && frameTree.frame.unreachableUrl) || url;
}

// Why the page at url was not read, its tab having ended on Chrome's error
// page for the address `at` (failedAt): that address, when it is on the host
// this Chrome opens nothing on or the rule refuses it, else what Chrome said
// of it (said), told by why the proxy could not reach it where Chrome says
// only that the proxy gave no answer, from the failed connections the proxy
// kept after its since-th (chrome.js proxyFailure).
async function failedWhy({ proxy, url, guard }, at, said, since = 0) {
  const why = updaterWhy(at) || (await guard.judge(at));
  if (why) return withoutUser(at) === withoutUser(url) ? `it ${why}` : `it led to ${withoutUser(at)}, which ${why}`;
  return (said && PROXY_SAID.has(said) && proxyFailure(proxy, at, since)) || said;
}

// What promise comes to, or, once `by` (a time in ms) has come first, the
// error of a Page.navigate that Chrome did not answer in the 60 s it is given
// (chrome.js launch), in the same words.
function within(promise, by) {
  promise.catch(() => {});
  let timer;
  const out = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(lateCall("Chrome did not answer Page.navigate within 60 s")), Math.max(0, by - Date.now()));
  });
  return Promise.race([promise, out]).finally(() => clearTimeout(timer));
}

// Opens url in a new tab of browser, the Chrome that reads a site (launch,
// with its proxy and the run's rule, guard), and gives that tab once the
// page's load event came, or once LOAD_WAIT is up. A page that ends on
// Chrome's error page is not read, and the error says why (failedWhy).
//
// The address is opened without the user name and the password it may have,
// which Chrome gets as the site asks for them (answerSignIns), in each tab: a
// page opened with them in its address cannot get its words by a relative
// one, and every script on it reads them (signin.js).
//
// A page whose answer is one of the errors of chrome.js DROPPED, those of a
// connection Chrome closed itself, is asked for once more, unless
// launch-film ended it: the address it failed at is on the host this Chrome
// opens nothing on or the rule refuses it, or the proxy kept a connection to
// it that it could not make in this try. The second try is a Page.navigate
// of the same address in a new tab, the first one closed, with Chrome's
// cookies and HTTP cache cleared from that tab first, as they are between
// two readings (forget). In Chrome 155, with the cookies kept, a cookie that
// a redirect of the first try had set came with the second try's request,
// so a site that counted visits by it gave that try the words of a second
// visit, where a run that got the page at once had those of a first; with
// the cache kept, a redirect of the first try that may be kept was taken
// from the cache, and the page's address was not asked for again. Chrome's
// open connections stay: the server of a redirect got the second try's
// request on the connection of the first try's. Asked for once more in the
// same tab, on Chrome 155, the page saw the first try when the second
// Page.navigate went before the first try's error page had come into the
// tab (history.length 3, where a page asked for once has 2), and that error
// page's load event, which came after the second Page.navigate, ended a
// wait made anew for the page's own. The new tab has its own wait for the
// load event, which nothing of the first tab can end, the frame it is read
// from is the second try's alone, and what the proxy kept of failed
// connections before the second try is left out of its words. What the
// proxy refused in the first try stays in the notes, as it was asked for
// (proxyNotes).
//
// The two tries share the time of the first: ANSWER_WAIT for the answer, the
// second try ending in the words of Chrome's own wait when it runs out, and
// LOAD_WAIT for the load. A second failure is told as a first one is, and
// nothing tells of the first try.
//
// by, where given, is the tab's `by` of an earlier reading of the page,
// { answerBy }, whose ANSWER_WAIT this one shares as a second try does, while
// its load has a LOAD_WAIT of its own (readPage). The tab tells whether the
// page's load event came, loaded, and what the page was read without, lost(),
// lostAll(), left() and, with where in the page each was asked for,
// lostFrom() (lostOf).
async function navigate(browser, url, guard, by = null) {
  const run = { proxy: browser.proxy, url, guard };
  const address = browser.signIns.openAs(url);
  let tab = await tabFor(browser);
  const answerBy = by ? by.answerBy : Date.now() + ANSWER_WAIT;
  const loadBy = Date.now() + LOAD_WAIT;
  let load = loadOf(browser, tab, loadBy);
  let lost = lostOf(browser, tab);
  const before = run.proxy.failedCount;
  let since = 0;
  const asked = tab.call("Page.navigate", { url: address });
  let { errorText } = await (by ? within(asked, answerBy) : asked);
  let at = errorText ? await failedAt(tab, url) : "";
  if (DROPPED.has(errorText) && !(updaterWhy(at) || (await guard.judge(at)) || proxyFailure(run.proxy, at, before))) {
    load.stop();
    lost.stop();
    browser.send("Target.closeTarget", { targetId: tab.targetId }).catch(() => {});
    since = run.proxy.failedCount;
    ({ errorText } = await within((async () => {
      tab = await tabFor(browser);
      await tab.call("Network.clearBrowserCookies");
      await tab.call("Network.clearBrowserCache");
      load = loadOf(browser, tab, loadBy);
      lost = lostOf(browser, tab);
      return tab.call("Page.navigate", { url: address });
    })(), answerBy));
    if (errorText) at = await failedAt(tab, url);
  }
  if (errorText) {
    load.stop();
    lost.stop();
    throw unread(await failedWhy(run, at, errorText, since));
  }
  tab.loaded = await load.loaded;
  tab.lost = lost.lost;
  tab.lostAll = lost.all;
  tab.left = lost.left;
  tab.lostFrom = lost.from;
  tab.seal = lost.seal;
  tab.by = { answerBy };
  return tab;
}

// One reading of the page at url in browser: its tab (navigate, its answer
// in the time `by` leaves, else in its own), a moment more for pages that
// fetch their text after load, then its address and words in one go, so the
// words are of the page whose address passed. Nothing that comes from the
// moment they are read on makes up for a loss (lostOf seal), so the page is
// not taken to have what came only as they were read. A tab that ended on
// Chrome's error page, or on an address that is not a web page's, is not
// read.
async function readOnce(browser, url, guard, by = null) {
  const page = await navigate(browser, url, guard, by);
  await new Promise((r) => setTimeout(r, 2500));
  page.seal();
  const seen = await evaluate(page, `({ at: document.URL, words: ${IN_PAGE} })`);
  const at = String(seen.at);
  if (/^chrome-error:/.test(at)) {
    const why = await failedWhy({ proxy: browser.proxy, url, guard }, await failedAt(page, url), "");
    throw unread(why || "it led to an address that could not be opened");
  }
  if (!webPage(at)) throw unread(`it went on to ${at.length > 80 ? `${at.slice(0, 80)}...` : at}, which is not a web page`);
  return { page, at, words: seen.words };
}

// What a reading of the page at `at` left in browser for the next to see,
// cleared: every cookie, Chrome's HTTP cache, and all that the page kept on
// its origin, its local storage and IndexedDB among them. A second tab of
// the same Chrome 155 saw the first tab's cookies, local storage and
// IndexedDB, and asked for a script whose answer had come with an ETag in
// the first tab with that ETag (If-None-Match), so the script's server could
// tell it had been there. That Chrome answered Storage.clearDataForOrigin
// with "Internal error" when the browser was asked and did it when a tab
// was, so a blank tab asks, and is closed. What a frame of another site kept
// for itself stays: such a frame in the page found the local storage it had
// written in the first tab. So do Chrome's open connections: the page's
// server got the second tab's request for the page on the connection that
// had brought the first tab's, so it can tell the two apart by it.
async function forget(browser, at) {
  const blank = await browser.page();
  try {
    await blank.call("Network.clearBrowserCookies");
    await blank.call("Network.clearBrowserCache");
    await blank.call("Storage.clearDataForOrigin", { origin: new URL(at).origin, storageTypes: "all" });
  } finally {
    await browser.send("Target.closeTarget", { targetId: blank.targetId }).catch(() => {});
  }
}

// What a page was read without (lostOf), as a reason or a note names it, and
// many of a kind, as the last note counts them.
const lostThing = (one) => (one.kind === "data" ? `the data its script asked for at ${said(withoutUser(one.url), 300)}` : `its ${one.kind} ${said(withoutUser(one.url), 300)}`);
const MANY = { "style sheet": "style sheets", script: "scripts", data: "requests for data" };

// Why a page is not read: its style sheet, script or data `one` was lost
// (lostOf).
const lostWhy = (one) => `the connection for ${lostThing(one)} was closed before the ${one.kind} came (${one.errorText}), and the page is not read without it: run again`;

// The notes on the style sheets, scripts and data of the page at url lost
// in both of its readings (readPage): the first three by the addresses the
// second reading lost them at, each on one line, and how many more, of
// which kinds. One the first reading lost at that address is told as lost
// again; one it lost only from the same place in the page, at another
// address, as a tag whose address changes at every visit or one of the
// requests from one place beside another, a loader's tag or the data a fetch
// helper asked for, is told so, as the first reading may have had that
// address.
const FROM_PLACE = { "style sheet": "a style sheet", script: "a script", data: "data" };
function lostNotes(url, lost) {
  const notes = lost.slice(0, 3).map((one) => (one.same
    ? `While launch-film read ${said(withoutUser(url), 300)}, the connection for ${lostThing(one)} was closed before the ${one.kind} came (${one.errorText}), and again when it read the page once more: the page was read without it.`
    : `While launch-film read ${said(withoutUser(url), 300)}, the connection for ${lostThing(one)} was closed before the ${one.kind} came (${one.errorText}) when it read the page once more, as it had been the first time for ${FROM_PLACE[one.kind]} from the same place in the page: the page was read without it.`));
  const more = lost.slice(3);
  if (!more.length) return notes;
  const kinds = Object.keys(MANY).filter((kind) => more.some((one) => one.kind === kind)).map((kind) => MANY[kind]);
  const named = kinds.length > 1 ? `${kinds.slice(0, -1).join(", ")} and ${kinds.at(-1)}` : kinds[0];
  notes.push(more.length === 1 ? `1 more of its ${named} was lost the same way, and the page was read without it.` : `${more.length} more of its ${named} were lost the same way, and the page was read without them.`);
  return notes;
}

// The words of the page at url in browser, the Chrome that reads a site
// (readOnce), with notes, where given, taking those on what they were read
// without. A page whose own style sheet or script, or the data its script
// asked for, was lost to one of the errors of chrome.js DROPPED is read once
// more, in a new tab, the first one closed and what its reading left in the
// browser cleared (forget), its answer in what is left of the first
// reading's 60 s (navigate). That clearing leaves what a frame of another
// site kept for itself, and Chrome's open connections, on which the page's
// server got the second reading's request for the page, so a site can still
// tell the second reading from a first visit. Chrome 155 closed a script's
// or a style sheet's connection that way when an address of the machine
// changed, and the second reading had it. A server that ends every
// connection as it comes ends them in both readings, as it would for any
// visitor: with one reading only, a page whose tag script or style sheet
// came from such a server was refused at every run, with the advice to run
// again. So what is lost in both readings is told in a note and the page is
// read without it.
//
// The second reading is judged by itself, as the first is: it waits for its
// own load event, 30 s at most from its own Page.navigate (navigate), and
// its words are read a moment after. What it lost alone and no later request
// from the same place in the page made up for before its words were read
// (lostOf left), a load event that did not come in those 30 s, and a loss
// with no time left for a second reading stop the reading as a loss in a
// single reading did. A loss of the second reading is one of both where the
// first reading lost one of its kind at its address or from its place in the
// page (placeOf), and its note names the address the second reading lost it
// at, and says where the first reading lost one only from that place
// (lostNotes): a tag whose address changes at every visit, as with a number
// added to keep it out of caches, from a server that ends every connection,
// was not read in Chrome 155 at any run while a loss counted as one of both
// by its address alone, and the advice to run again could not help. A place
// is a line and a column in the page's HTML, whatever address the page was
// read at or gave itself as it ran, or the address of a script file with them
// (placeOf). A call
// in a script with no address of its own, as one whose text a script of the
// page set or wrote, is at a line and a column in that text, and a call in an
// event handler, as an onload attribute, at the line and the column in the
// handler's text, counted from a point of the page's HTML that depends on
// when the handler was set, as from where its tag ends for a handler in the
// HTML, and from line 0 and column 0 for every handler set after the page's
// load, so those all start at one place (spotOf). Within a reading such a
// call, and one
// in a script of the page's HTML, is at that script or handler as well
// (lostOf, spotOf), of which Chrome 155 gave script elements that a script
// set or wrote with one text one id, and eval of one text run from two
// places, and a handler set again, other ids. Whether its loss in the second
// reading is one of both is told by the line and the column alone. A request
// that Chrome gives no place (placeOf), as a sheet that a style sheet file or
// a style element a script of the page made imports, is one of both only
// where the first reading lost one of its kind at its address, and nothing
// makes up for its loss (lostOf): while all such imports of a page were one
// place, Chrome 155 read a page without a sheet that only the second reading
// lost, which a style element of another part of the page imported, with the
// note of a loss from the same place. A
// place moves where a line more or fewer comes before the tag's end or the
// call, or a character more or fewer before it on its line, as when a tag's
// own number grows by a digit, or where the file that asks is at an address
// that changes at every visit. A character more on a line above kept it in
// Chrome 155. A loss at another address from a place that moved is one of
// the second reading alone: Chrome 155 gave such tags another place in the
// second reading, and such a page was not read at any run. Requests from
// one place, as what one function of the page's asks for, the tags a loader
// of scripts adds or the data a fetch helper the page shares asks for, make
// up for each other at one
// address (lostOf) and count as lost in both: a loss of one of them in the
// second reading is one of both where the first reading lost another of its
// kind, although the first reading may have had that one. Chrome 155 read a
// page without the data that its helper asked for and the second reading
// alone lost, with the note of a loss from the same
// place. In the first reading every loss counts, made up for or not, so a
// page whose loss a request from the same place made up for, which may be
// another part's asking through one function of the page's, is read once
// more, and read whole where nothing is lost then.
// Waited for only until the first reading's 30 s were up, the second reading
// of a page whose picture held its load 20 s was read in Chrome 155 before
// its script had asked for the data it builds a heading from once the page
// has loaded, and nothing said so. A tag on a host that never answers holds
// the load event: Chrome 155 ended one only 30 s after it was asked for, a
// few hundredths of a second after the second reading's own 30 s were up, so
// such a page was not read once something of it was lost.
async function readPage(browser, url, guard, notes = null) {
  const first = await readOnce(browser, url, guard);
  const lost = first.page.lost();
  if (!lost) return first.words;
  const { by } = first.page;
  if (Date.now() >= by.answerBy) throw unread(lostWhy(lost));
  const before = first.page.lostFrom();
  await browser.send("Target.closeTarget", { targetId: first.page.targetId }).catch(() => {});
  await forget(browser, first.at);
  const second = await readOnce(browser, url, guard, by);
  const again = second.page.left();
  const both = (one) => before.some((was) => was.kind === one.kind && (was.url === one.url || (one.place !== null && was.place === one.place)));
  const alone = new Set(second.page.lostFrom().filter((one) => one.left && !both(one)).map((one) => one.url));
  const anew = again.find((one) => alone.has(one.url));
  if (anew) throw unread(lostWhy(anew));
  if (!second.page.loaded) throw unread(lostWhy(lost));
  if (notes) notes.push(...lostNotes(url, again.map((one) => ({ ...one, same: before.some((was) => was.kind === one.kind && was.url === one.url) }))));
  return second.words;
}

// A page Chrome cannot open is shown as Chrome's own error page, whose words
// are Chrome's ("Press space to play" offline), so it is a page not read:
// one whose address failed, and one that went on to an address that failed.
// A page that went on to an address that is no web page's (about:blank) is
// not read either: its words are not the page's.
//
// The Chrome is looked at first, as a command looks at the programs it runs
// before any work (programs.js): one that cannot be started is told of in
// those words, and the plan goes on with the words of the page's HTML, as it
// does when no Chrome is found.
//
// guard is the run's rule for the addresses it opens (web.js), which by
// default takes url for the address given. A page it refuses is not opened.
// Every request the Chrome sends goes through a proxy that holds it to the
// rule (chrome.js), so a page that leads to an address the rule refuses, by
// a redirect or a move of its own, ends on Chrome's error page and is not
// read: the reason names where it led and why. One the proxy could not
// reach is told in the words Chrome has for a page it could not reach by
// itself. notes, where given, takes the notes on what the proxy refused
// while the page was read, as a site's scripts or data on another port
// (chrome.js proxyNotes), and on a style sheet, a script or data the page
// was read without (readPage).
//
// One host this Chrome opens nothing on, the one Chrome's own updater
// reports to (chrome.js UPDATER_HOST). An address on it is refused before a
// Chrome is started, and a page that leads there is not read, each with
// that reason: Chrome's own words for it are that the name was not found,
// which is not so. What a page loads from that host fails for the page as
// any request that failed, and leaves no note.
//
// A page whose answer is one of the errors of chrome.js DROPPED, those of a
// connection Chrome closed itself, is asked for once more (navigate), and a
// page whose style sheet, script or data its script asked for was lost to
// one of them is read once more (readPage): come then, it is read with it;
// lost again, it is read without it, with a note; and else the reason says
// to run again.
async function fromChrome(url, { guard = null, notes = null } = {}) {
  if (!webPage(url)) throw unread("it is not an http or https address");
  const kept = updaterWhy(url);
  if (kept) throw unread(`it ${kept}`);
  guard = guard || web.ruleFor(url);
  const barred = await guard.judge(url);
  if (barred) throw unread(`it ${barred}`);
  const chrome = require("./programs").check("chrome");
  if (chrome.problem) throw new Error(chrome.problem);
  const browser = await launch({ W: 1440, H: 900, network: true, guard });
  try {
    // What the proxy refuses from here on is the page's (proxyNotes).
    browser.proxy.reading = url;
    return await readPage(browser, url, guard, notes);
  } finally {
    if (notes) notes.push(...proxyNotes(browser.proxy.refused, browser.proxy.refusedMore));
    browser.close();
  }
}

// The page's words: from its HTML, or from Chrome when the HTML has no
// headline. A page neither of them could read stops the plan, which went on
// with no words of the page's, or with those of Chrome's error page. An
// address that is not a web page's is refused before either is tried, and
// so is one the run's rule refuses (guard, web.js, which by default takes
// url for the address given). The fetch, its redirects and every request the
// Chrome sends are held to that rule; notes, where given, takes the notes on
// what that Chrome's proxy refused and what it read the page without
// (fromChrome).
async function readWords(url, { log = () => {}, guard = null, notes = null } = {}) {
  if (!webPage(url)) throw new Error(`the page ${withoutUser(url)} could not be read (it is not an http or https address): give the site's address, or a words.json with --words`);
  guard = guard || web.ruleFor(url);
  const barred = await guard.judge(url);
  if (barred) throw new Error(`the page ${withoutUser(url)} could not be read (it ${barred}): check the address and the network, or give a words.json with --words`);
  let words = null;
  // Why the page was not read: what Chrome said of an address it could not
  // open, else what the fetch said.
  let why = "";
  // The fetch's time, its body's included: a page that sent its headers and
  // then stopped is given up on by it too.
  const signal = AbortSignal.timeout(15_000);
  try {
    const res = await web.get(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36", "Accept-Language": "en;q=0.9,*;q=0.5" },
      signal,
      guard,
    });
    const type = String(res.headers["content-type"] || "");
    if (res.ok && /html/i.test(type)) words = fromHtml(web.textOf(res.body));
    else why = res.ok ? `${type || "a file of no type"}, not HTML` : `HTTP ${res.status}`;
  } catch (err) {
    // An address the rule refused, said by where it is; a page that gave no
    // answer in its time, said so, where Node's words for it name nothing,
    // as the plain "aborted" of a body cut off in the middle; else Node's own
    // words, of a cause where it gives one.
    const late = signal.aborted || err.name === "TimeoutError" || (err.cause && err.cause.name === "TimeoutError");
    why = err.refused ? web.refusedWords(err.refused) : late ? "it gave no answer in 15 s" : (err.cause && err.cause.message) || err.message;
    log(`The page could not be fetched (${why}); reading it in Chrome.\n`);
  }
  const enough = (w) => w && w.headings.some((h) => h.level === 1) && w.headings.length >= 3;
  if (!enough(words)) {
    try {
      const seen = await fromChrome(url, { guard, notes });
      if (seen && (!words || seen.headings.length > words.headings.length)) words = { ...(words || {}), ...seen, jsonld: (words && words.jsonld) || [] };
    } catch (err) {
      if (err.unread) why = err.message;
      log(`Chrome could not read the page (${err.message.replace(/(?<!\.)\.$/, "")}).\n`);
    }
  }
  if (!words) throw new Error(`the page ${withoutUser(url)} could not be read (${why}): check the address and the network, or give a words.json with --words`);
  return words;
}

module.exports = { readWords, fromChrome, navigate, readPage, fromHtml, decode, webPage, wordsText, WORDS_MOST };
