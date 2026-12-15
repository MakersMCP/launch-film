"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { appStoreId, isStoreUrl, wordsFromListing, storeBrand } = require("../src/store");
const { copyFrom } = require("../src/plan");
const motion = require("../src/motion");
const web = require("../src/web");
const { tmp } = require("./tmp");

test("App Store addresses are told apart from sites", () => {
  assert.deepEqual(appStoreId("https://apps.apple.com/gb/app/some-app/id123456789"), { id: "123456789", country: "gb" });
  assert.deepEqual(appStoreId("https://apps.apple.com/app/id123456789"), { id: "123456789", country: "us" });
  assert.equal(appStoreId("https://apps.apple.com/"), null);
  assert.equal(appStoreId("https://example.com/id123456789"), null);
  assert.ok(isStoreUrl("https://play.google.com/store/apps/details?id=com.example"));
  assert.ok(!isStoreUrl("https://example.com"));
});

// easybrandkit reads a listing at apps.apple.com and itunes.apple.com alone,
// so another name under them is a site to it: a plan read Apple's lookup for
// such an address when easybrandkit could not read it as a site, and had
// easybrandkit read the site the listing names as the address given.
test("an App Store page is one at apps.apple.com or itunes.apple.com, the hosts easybrandkit reads a listing at, and no other name under them", () => {
  assert.deepEqual(appStoreId("https://itunes.apple.com/us/app/acme/id123456789"), { id: "123456789", country: "us" });
  assert.deepEqual(appStoreId("HTTPS://APPS.APPLE.COM/tr/app/acme/id123456789"), { id: "123456789", country: "tr" });
  for (const url of ["https://x.apps.apple.com/us/app/acme/id123456789", "https://beta.itunes.apple.com/app/id123456789", "https://apps.apple.com.acme.example/us/app/acme/id123456789"]) {
    assert.equal(appStoreId(url), null, url);
    assert.ok(!isStoreUrl(url), url);
  }
});

const LISTING = {
  name: "Acme Notes",
  description: [
    "Get it all down! Acme Notes keeps your notes, meetings and tasks in one calm place.",
    "",
    "\u201cThe best notes app we tried.\u201d",
    "",
    "KEY FEATURES",
    "\u2022 Your Notes",
    "Write in plain text and find anything later, even offline.",
    "\u2022 Reminders \u2014 set a time and Acme will remind you.",
    "\u2022 Tags: sort notes your own way.",
  ].join("\n"),
};

test("a listing's description gives the words and the feature lines", () => {
  const w = wordsFromListing(LISTING);
  assert.equal(w.title, "Acme Notes");
  assert.deepEqual(w.headings.map((h) => h.text), ["Your Notes", "Reminders", "Tags"]);
  assert.equal(w.headings[0].after, "Write in plain text and find anything later, even offline.");
  assert.equal(w.headings[1].after, "set a time and Acme will remind you.");
  assert.ok(!w.paragraphs.some((p) => p.startsWith("\u201c")), "press quotes are left out");
});

test("an app's film copy comes from its listing", () => {
  const brand = { name: "Acme Notes", host: "", profiles: [], text: null, description: "" };
  const copy = copyFrom(brand, wordsFromListing(LISTING));
  assert.equal(copy.promise, "Get it all down!");
  assert.equal(copy.statement, "Acme Notes keeps your notes, meetings and tasks in one calm place");
  assert.deepEqual(copy.features.map((f) => f.title), ["Your Notes", "Reminders", "Tags"]);
});

// The brand.json easybrandkit writes for the maker's site an App Store
// listing names is read only as a file of at most 16 MB (brand.js,
// BRAND_MOST), and a larger one is passed over as a kit that could not be
// read, so the film is made from the listing alone. 0.3.4 read it whole.
// Here Apple's lookup answers with a listing that names the site and no
// pictures, and easybrandkit writes a brand.json a byte past the bound.
test("a kit of the maker's site whose brand.json is larger than 16 MB is passed over, and the film made from the App Store listing alone", async (t) => {
  const lookup = { results: [{ kind: "software", trackName: "Acme Notes", sellerName: "Acme", sellerUrl: "https://acme-notes.example/", description: "Notes that think with you." }] };
  t.mock.method(web, "get", async () => ({ ok: true, status: 200, body: Buffer.from(JSON.stringify(lookup)) }));
  const dir = path.join(tmp(), "brand");
  const said = [];
  const runEasybrandkit = async (url, out) => {
    fs.writeFileSync(path.join(out, "brand.json"), "");
    fs.truncateSync(path.join(out, "brand.json"), 16 * 1024 * 1024 + 1);
  };
  const { brandFile } = await storeBrand("https://apps.apple.com/us/app/acme-notes/id1234567890", dir, { runEasybrandkit, log: (line) => said.push(line), guard: { judge: async () => "" } });
  assert.deepEqual(said, ["Reading the maker's site https://acme-notes.example/ with easybrandkit...\n",
    "The maker's site could not be read (launch-film takes a file here only up to 16 MB, and brand.json is larger); the film is made from the App Store listing alone.\n"]);
  const kit = JSON.parse(fs.readFileSync(brandFile, "utf8"));
  assert.deepEqual([kit.name, kit.notes], ["Acme Notes", ["Made from the App Store listing alone: the colors are the app icon's."]]);
});

test("store screenshots are drawn side by side in every look", () => {
  for (const look of Object.keys(motion.LOOKS)) {
    for (const port of [false, true]) {
      const page = motion.galleryHtml({ look, port, seconds: 4, accent: "#3366FF", images: [1, 2, 3].map((i) => ({ file: `shot-${i}.jpg`, w: 1290, h: 2796 })) });
      assert.equal((page.html.match(/class="shot"/g) || []).length, 3, `${look} ${port}`);
      assert.ok(page.cues.length >= 4);
    }
  }
});
