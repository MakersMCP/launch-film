"use strict";
// ─── the logo ──────────────────────────────────────────────────────────────
// The close shows the brand's own mark: its pixels, cut out of the capture
// and keyed off the ground they were captured on, never redrawn or
// recoloured. A capture is checked before it is used: one whose mark runs
// off an edge (a header cut through the icon), one that is a photo or a
// page, and one too small to close on sharply are refused, so the next
// capture is tried. Such a refusal is marked as one (refused); any other
// failure, as a full disk where the prepared mark is written or an ffmpeg
// the system stopped, is the run's, and no other capture is tried for it.

const { readPixels, writePng } = require("./ffmpeg");

const refuse = (why) => Object.assign(new Error(why), { refused: true });

// A capture's pixels: one that ffmpeg cannot read as a picture is refused, and
// one written over while the run works ends the run (doc.js, asGiven).
function pixelsOf(file, max) {
  try {
    return readPixels(file, max);
  } catch (err) {
    if (err.signal || err.given) throw err;
    throw Object.assign(err, { refused: true });
  }
}

const hexOf = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const lumOf = (c) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;

// A colour clearly unlike the ground it stands on is the mark's.
const unlike = (c, ground) => Math.abs(c[0] - ground[0]) + Math.abs(c[1] - ground[1]) + Math.abs(c[2] - ground[2]) > 60;

// The mark's box in a capture, after edge bands are cut away: neighbours a
// header capture caught at its edges (half a line of text under the logo,
// the tops of two buttons, a border line) touch the edge and stand apart
// from the band that holds most of the mark.
function measure(px, sw, sh, bg) {
  const inMark = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    const j = 4 * i;
    inMark[i] = px[j + 3] > 128 && unlike([px[j], px[j + 1], px[j + 2]], bg) ? 1 : 0;
  }
  const keep = { y0: 0, y1: sh - 1, x0: 0, x1: sw - 1 };
  const cut = (count, length, gap, edgeAt) => {
    const bands = [];
    for (let a = 0; a < length; ) {
      if (!count(a)) {
        a++;
        continue;
      }
      let b = a;
      let empty = 0;
      for (let c = a + 1; c < length && empty < gap; c++) {
        if (count(c)) {
          b = c;
          empty = 0;
        } else empty++;
      }
      let pixels = 0;
      let edge = a === 0 || b === length - 1;
      for (let c = a; c <= b; c++) {
        pixels += count(c);
        edge = edge || edgeAt(c);
      }
      bands.push({ a, b, pixels, edge });
      a = b + gap;
    }
    if (bands.length < 2) return null;
    const main = bands.reduce((m, band) => (band.pixels > m.pixels ? band : m));
    const total = bands.reduce((sum, band) => sum + band.pixels, 0);
    const kept = bands.filter((band) => band === main || !band.edge);
    if (kept.length === bands.length || kept.reduce((sum, band) => sum + band.pixels, 0) < 0.5 * total) return null;
    const dropped = bands.filter((band) => !kept.includes(band));
    const lo = Math.max(0, ...dropped.filter((band) => band.b < main.a).map((band) => band.b + 1));
    const hi = Math.min(length - 1, ...dropped.filter((band) => band.a > main.b).map((band) => band.a - 1));
    return [lo, hi];
  };
  const inRow = (y) => {
    let n = 0;
    for (let x = keep.x0; x <= keep.x1; x++) n += inMark[y * sw + x];
    return n;
  };
  const rows = cut(inRow, sh, Math.max(2, Math.round(0.02 * sh)), (y) => inMark[y * sw + keep.x0] || inMark[y * sw + keep.x1]);
  if (rows) [keep.y0, keep.y1] = rows;
  let height = 0;
  for (let y = keep.y0; y <= keep.y1; y++) if (inRow(y)) height++;
  const inColumn = (x) => {
    let n = 0;
    for (let y = keep.y0; y <= keep.y1; y++) n += inMark[y * sw + x];
    return n;
  };
  // Columns need a wide gap: letters stand apart too.
  const columns = cut(inColumn, sw, Math.max(3, Math.round(0.6 * height)), (x) => inMark[keep.y0 * sw + x] || inMark[keep.y1 * sw + x]);
  if (columns) [keep.x0, keep.x1] = columns;
  let [x0, y0, x1, y1] = [sw, sh, -1, -1];
  for (let y = keep.y0; y <= keep.y1; y++) {
    for (let x = keep.x0; x <= keep.x1; x++) {
      if (inMark[y * sw + x]) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
  }
  return { inMark, keep, box: x1 < 0 ? null : [x0, y0, x1, y1], trimmed: Boolean(rows || columns) };
}

// The separate pieces of a mark, each the pixels that touch one another, by a
// corner too: { at (their places), box }. A speck of one or two pixels is none.
function piecesOf(inMark, sw, [x0, y0, x1, y1]) {
  const seen = new Uint8Array(inMark.length);
  const pieces = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!inMark[y * sw + x] || seen[y * sw + x]) continue;
      const at = [y * sw + x];
      const box = [x, y, x, y];
      seen[at[0]] = 1;
      for (let i = 0; i < at.length; i++) {
        const [ax, ay] = [at[i] % sw, Math.floor(at[i] / sw)];
        [box[0], box[1], box[2], box[3]] = [Math.min(box[0], ax), Math.min(box[1], ay), Math.max(box[2], ax), Math.max(box[3], ay)];
        for (let ny = Math.max(y0, ay - 1); ny <= Math.min(y1, ay + 1); ny++) {
          for (let nx = Math.max(x0, ax - 1); nx <= Math.min(x1, ax + 1); nx++) {
            const next = ny * sw + nx;
            if (!inMark[next] || seen[next]) continue;
            seen[next] = 1;
            at.push(next);
          }
        }
      }
      if (at.length >= 3) pieces.push({ at, box });
    }
  }
  return pieces;
}

// Whether a capture is a photo or a page, by how its mark looks on the copy
// of at most 400 px. Two things raise the question. One is tones spread as a
// photo's are, over hundreds, its eight commonest under 60% of the mark: a
// sign with a gradient saved as a JPEG has them too. The other is the size and
// shape of a screen with a mark that fills it: a logo's own file of 2000 px
// has them too. Which it is, the way it is drawn tells. The limits were
// measured on logos, photos and captures of whole pages, some 900 pictures.
// - pieces: nearly all logos fell into 49 at most, those in a screen's shape
//   into 34; a page of text falls into hundreds, a brand's board into 49 and
//   more.
// - fill, the share of its box the mark covers. With a photo's tones: a logo
//   up to 33%, a product on a plain ground 37% and more, a page of a few thin
//   lines 4%. A line of letters covers more of its box by itself, a gradient
//   sign with its name 39%, and no product alone is that wide. In a screen's
//   shape: a sign with its name 15 to 47%, a page of the middle (a headline
//   and a button, a form, three cards) 2 to 14%, a card over a page and a
//   product seen close more than half (a badge in such a file is refused with
//   them: nothing here tells it from the card).
// - common, the share of the eight commonest tones: in a screen's shape 91%
//   and more of a logo (one with a gradient sign has less and is refused),
//   under 80% of nearly every photo and of most pages.
// - aside, how far the mark's middle stands from the picture's, as a share of
//   its size: 4% at most for a logo, 9% and more for the start of a page,
//   whose words begin at its top and leave its foot empty.
function isPhotoOrPage({ tones, common, pieces, fill, wide, aside, screen }) {
  const spread = tones > 150 && common < 0.6;
  if (spread && (pieces > 60 || fill < 1 / 8 || fill > (wide > 3 ? 1 / 2 : 1 / 3))) return true;
  return screen && (pieces > 40 || fill < 1 / 8 || fill > 1 / 2 || common < 0.85 || aside > 0.05);
}

// The close's light is a band of white (motion.js) that takes a colour this
// far to white: lit is how bright it is under it.
const LIGHT = 0.6;
const lit = (colour) => lumOf(colour) + (1 - lumOf(colour)) * LIGHT;
// Whether that light may cross a mark of these colours on this ground. It
// lifts light letters off a dark ground and rubs dark ones out on a light one,
// so it crosses where at most a tenth of the mark would come nearer to the
// ground, and where it is seen at all, which on white letters it is not.
// `under`: the colours the light is looked for on, where they are not all of
// the mark's.
function takesLight(colours, ground, under = colours) {
  const on = lumOf(ground);
  const nearer = colours.filter((c) => Math.abs(lit(c) - on) < Math.abs(lumOf(c) - on)).length;
  const seen = under.filter((c) => lit(c) - lumOf(c) > 0.15).length;
  return nearer <= 0.1 * colours.length && seen > 0.1 * under.length;
}

// The places of a mark without its soft edges: a pixel with a neighbour that
// is clearly further from the ground is part ink and part ground. Of small
// white letters that is half, grey pixels on which a light would seem to show.
function withoutSoftEdges(places, colourAt, sw, inMark, ground) {
  const far = (at) => colourAt(at).reduce((sum, v, i) => sum + Math.abs(v - ground[i]), 0);
  const around = [-sw - 1, -sw, -sw + 1, -1, 1, sw - 1, sw, sw + 1];
  return places.filter((at) => !around.some((step) => inMark[at + step] && far(at + step) > 1.1 * far(at)));
}

// The plate a mark stands on, a badge's or the ring of a seal: a piece as large
// as the whole mark, whose outline takes in seven tenths of its box, more than
// a bold letter's does, and which covers a third of it itself. A thin line
// inside a badge's edge parts it into a rim and a plate: then the plate is a
// little smaller than the mark and stands within the rim. Returns { piece, rims }
// or null.
function plateOf(pieces, sw, size, [x0, y0, x1, y1]) {
  if (!pieces.length) return null;
  const piece = pieces.reduce((most, one) => (one.at.length > most.at.length ? one : most));
  const [left, top, right, bottom] = piece.box;
  const area = (right - left + 1) * (bottom - top + 1);
  const takes = ({ box }, share) => box[2] - box[0] + 1 >= share * (x1 - x0 + 1) && box[3] - box[1] + 1 >= share * (y1 - y0 + 1);
  const rims = pieces.filter(({ box }) => box[0] < left && box[1] < top && box[2] > right && box[3] > bottom);
  if (piece.at.length < area / 3) return null;
  if (!takes(piece, 0.9) && !(takes(piece, 0.7) && rims.some((rim) => takes(rim, 0.9)))) return null;
  // What is not the piece's and reaches its box's edge lies outside of it.
  const rest = new Uint8Array(size).fill(1);
  for (const at of piece.at) rest[at] = 0;
  const outside = piecesOf(rest, sw, piece.box).filter(({ box }) => box[0] === left || box[1] === top || box[2] === right || box[3] === bottom);
  return outside.reduce((sum, one) => sum + one.at.length, 0) > 0.3 * area ? null : { piece, rims };
}

// White letters on a plate this bright or brighter go pale with it under the
// light, a red one's as a yellow one's; on a darker plate it is a shine.
const PALE = 0.25;
// Whether a mark is a dark badge, the ground of its own letters. Little that is
// dark may stand apart from its plate: that would be letters on the light
// ground.
function isDarkBadge(plate, pieces, colourAt) {
  if (!plate || [plate.piece, ...plate.rims].some(({ at }) => lumOf(commonest(at.map(colourAt))) >= PALE)) return false;
  const apart = pieces.filter((piece) => piece !== plate.piece && !plate.rims.includes(piece)).flatMap((piece) => piece.at);
  return apart.filter((at) => lumOf(colourAt(at)) < 0.55).length <= 0.2 * plate.piece.at.length;
}
// Whether a mark is a bright plate with lighter letters on it.
function isPaleBadge(plate, colourAt) {
  if (!plate) return false;
  const colours = plate.piece.at.map(colourAt);
  const own = lumOf(commonest(colours));
  return own >= PALE && colours.filter((c) => lumOf(c) > own + 0.2).length > 0.05 * colours.length;
}

// Colours by their tone, sixteen steps a channel: how many of each.
function tonesOf(colours) {
  const tones = new Map();
  for (const c of colours) {
    const tone = ((c[0] >> 4) << 8) | ((c[1] >> 4) << 4) | (c[2] >> 4);
    tones.set(tone, (tones.get(tone) || 0) + 1);
  }
  return tones;
}
function commonest(colours) {
  const [tone] = [...tonesOf(colours)].reduce((most, one) => (one[1] > most[1] ? one : most));
  return [tone >> 8, (tone >> 4) & 15, tone & 15].map((v) => 16 * v + 8);
}

// The ground a capture was taken on: the middle colour of its border.
function borderColour(px, sw, sh) {
  const border = [];
  for (let x = 0; x < sw; x++) border.push(x, (sh - 1) * sw + x);
  for (let y = 1; y < sh - 1; y++) border.push(y * sw, y * sw + sw - 1);
  return [0, 1, 2].map((c) => border.map((i) => px[4 * i + c]).sort((a, b) => a - b)[border.length >> 1]);
}

// The ground a see-through picture is set on: the one of white and near-black
// that less of the mark's outline is lost on, so a bright sign does not take a
// dark name with it onto near-black. Only the outline meets the ground: white
// letters inside a dark badge are not lost on white. Where both do about as
// well, white is for a dark mark and near-black for a light one. None for a
// picture that has its own ground.
const LIGHT_GROUND = [255, 255, 255];
const DARK_GROUND = [17, 19, 24];
function groundFor({ data: px, width }) {
  const lost = (i, ground) => Math.abs(px[i] - ground[0]) + Math.abs(px[i + 1] - ground[1]) + Math.abs(px[i + 2] - ground[2]) < 150;
  const row = 4 * width;
  let [clear, solid, lum, outline, lostOnLight, lostOnDark] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 16) clear++;
    if (px[i + 3] <= 200) continue;
    solid++;
    lum += lumOf([px[i], px[i + 1], px[i + 2]]);
    if (!(px[i - 1] <= 200 || px[i + 7] <= 200 || px[i + 3 - row] <= 200 || px[i + 3 + row] <= 200)) continue;
    outline++;
    if (lost(i, LIGHT_GROUND)) lostOnLight++;
    if (lost(i, DARK_GROUND)) lostOnDark++;
  }
  if (clear <= 0.05 * (px.length / 4) || !solid) return null;
  if (Math.abs(lostOnLight - lostOnDark) > 0.05 * outline) return lostOnLight < lostOnDark ? LIGHT_GROUND : DARK_GROUND;
  return lum / solid < 0.55 ? LIGHT_GROUND : DARK_GROUND;
}

// Prepares a logo capture for the close. Returns { file, w, h, ground, light }
// (w, h: the size to show it at on a 1920x1080 page; light: whether the close
// lets its light cross it) or throws why it cannot be used.
async function prepareLogo(input, output, { portrait = false } = {}) {
  const full = pixelsOf(input);
  const { width: W0, height: H0 } = full;
  const px = Buffer.from(full.data);
  const g = groundFor(full);
  if (g) {
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3] / 255;
      for (let c = 0; c < 3; c++) px[i + c] = Math.round(px[i + c] * a + g[c] * (1 - a));
      px[i + 3] = 255;
    }
  }
  // Measured on a copy at most 400 px long: the background is the middle
  // colour of the border, the mark every pixel clearly unlike it.
  const k = Math.min(1, 400 / Math.max(W0, H0));
  const sw = Math.max(2, Math.round(W0 * k));
  const sh = Math.max(2, Math.round(H0 * k));
  const small = Buffer.alloc(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(W0 - 1, Math.floor(x / k));
      const sy = Math.min(H0 - 1, Math.floor(y / k));
      px.copy(small, 4 * (y * sw + x), 4 * (sy * W0 + sx), 4 * (sy * W0 + sx) + 4);
    }
  }
  const bg = borderColour(small, sw, sh);
  const { inMark, box, keep, trimmed } = measure(small, sw, sh, bg);
  if (!box) throw refuse("the picture is one colour");
  const [x0, y0, x1, y1] = box;
  // A mark that runs off one edge, with an empty margin on the other side,
  // is cut off (a tight crop touches both sides and passes).
  const off = [
    x1 >= sw - 2 && x0 > 0.25 * sw && "right",
    x0 <= 1 && x1 < 0.75 * sw && "left",
    y1 >= sh - 2 && y0 > 0.25 * sh && "bottom",
    y0 <= 1 && y1 < 0.75 * sh && "top",
  ].find(Boolean);
  if (off) throw refuse(`its mark runs off the ${off} edge`);
  const colourAt = (at) => [small[4 * at], small[4 * at + 1], small[4 * at + 2]];
  const places = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inMark[y * sw + x]) places.push(y * sw + x);
  const colours = places.map(colourAt);
  const tones = tonesOf(colours);
  const common = [...tones.values()].sort((a, b) => b - a).slice(0, 8).reduce((a, b) => a + b, 0) / colours.length;
  const pieces = piecesOf(inMark, sw, box);
  const bw = (x1 - x0 + 1) / k;
  const bh = (y1 - y0 + 1) / k;
  const shape = Math.max(W0, H0) / Math.min(W0, H0);
  const screen = Math.min(W0, H0) > 700 && shape >= 1.25 && shape <= 2.5 && bw * bh > 0.5 * W0 * H0;
  const fill = colours.length / ((x1 - x0 + 1) * (y1 - y0 + 1));
  const aside = Math.max(Math.abs((x0 + x1 + 1) / 2 / sw - 0.5), Math.abs((y0 + y1 + 1) / 2 / sh - 0.5));
  if (isPhotoOrPage({ tones: tones.size, common, pieces: pieces.length, fill, wide: bw / bh, aside, screen })) throw refuse("it looks like a photo or a page, not a logo");
  const room = Math.min((x0 - keep.x0) / k, (keep.x1 - x1) / k, (y0 - keep.y0) / k, (keep.y1 - y1) / k);
  const margin = trimmed ? Math.max(0, Math.min(Math.max(6, 0.15 * Math.min(bw, bh)), room)) : Math.max(6, 0.15 * Math.min(bw, bh));
  const cx = Math.max(0, Math.floor(x0 / k - margin));
  const cy = Math.max(0, Math.floor(y0 / k - margin));
  const cw = Math.min(W0, Math.ceil((x1 + 1) / k + margin)) - cx;
  const ch = Math.min(H0, Math.ceil((y1 + 1) / k + margin)) - cy;
  // On the page the mark is at most 42% of the width and 24% of the height
  // (9:16: 70% and 14%), and at most twice its captured size.
  const [PW, PH] = portrait ? [1080, 1920] : [1920, 1080];
  const scale = Math.min(((portrait ? 0.7 : 0.42) * PW) / bw, ((portrait ? 0.14 : 0.24) * PH) / bh, 2);
  if (Math.max(bw, bh) * scale < 0.15 * Math.min(PW, PH)) throw refuse(`its mark is too small to close on (${Math.round(bw)}x${Math.round(bh)} px)`);
  // A neutral mid-grey ground is a page dimmed by an open overlay, not the
  // brand's: the ground becomes white under a dark mark and near-black under
  // a light one.
  let ground = bg;
  let near = 0.08;
  const groundLum = lumOf(bg);
  if (Math.max(...bg) - Math.min(...bg) < 14 && groundLum > 0.25 && groundLum < 0.75) {
    let lum = 0;
    let n = 0;
    for (let i = 0; i < small.length; i += 4) {
      if (!unlike([small[i], small[i + 1], small[i + 2]], bg)) continue;
      lum += lumOf([small[i], small[i + 1], small[i + 2]]);
      n++;
    }
    ground = n && lum / n < groundLum ? LIGHT_GROUND : DARK_GROUND;
    near = 0.12;
  }
  // Keyed: a pixel as close to the ground as `near` is clear, one a little
  // further is part clear with the ground's colour taken out of it, so the
  // mark's soft edges sit cleanly on any stage. Near the cut the alpha
  // fades, so no box shows.
  const out = Buffer.alloc(cw * ch * 4);
  const feather = Math.max(1, Math.round(margin * 0.8));
  const far = near + 0.06;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const si = 4 * ((cy + y) * W0 + (cx + x));
      const o = 4 * (y * cw + x);
      const c = [px[si], px[si + 1], px[si + 2]];
      const d = Math.hypot(c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]) / (255 * Math.sqrt(3));
      let a = d <= near ? 0 : d >= far ? 1 : (d - near) / (far - near);
      a *= Math.min(1, Math.min(x, cw - 1 - x, y, ch - 1 - y) / feather);
      for (let i = 0; i < 3; i++) out[o + i] = a > 0.02 ? Math.max(0, Math.min(255, Math.round((c[i] - bg[i] * (1 - a)) / a))) : bg[i];
      out[o + 3] = Math.round(a * 255);
    }
  }
  await writePng(output, { data: out, width: cw, height: ch });
  const plate = plateOf(pieces, sw, sw * sh, box);
  const solid = withoutSoftEdges(places, colourAt, sw, inMark, bg).map(colourAt);
  const light = isDarkBadge(plate, pieces, colourAt) || (takesLight(colours, ground, solid) && !isPaleBadge(plate, colourAt));
  return { file: output, w: Math.round(cw * scale), h: Math.round(ch * scale), ground: hexOf(ground), size: [cw, ch], light };
}

// An app's store icon for the close: square art shown whole, with rounded
// corners drawn by the page.
async function prepareIcon(input, output) {
  const p = pixelsOf(input, 1024);
  if (Math.abs(p.width / p.height - 1) > 0.05) throw refuse("an app icon is square");
  if (p.width < 240) throw refuse("the icon is too small");
  await writePng(output, p);
  const ground = borderColour(p.data, p.width, p.height);
  // Every fourth pixel of every fourth row tells the art's colours.
  const colours = [];
  for (let y = 0; y < p.height; y += 4) {
    for (let x = 0; x < p.width; x += 4) {
      const i = 4 * (y * p.width + x);
      if (p.data[i + 3] > 128) colours.push([p.data[i], p.data[i + 1], p.data[i + 2]]);
    }
  }
  // The light crosses the art's own ground with what stands on it.
  const light = lumOf(ground) < 0.45 && takesLight(colours.filter((c) => unlike(c, ground)), ground, colours);
  return { file: output, w: 360, h: 360, ground: hexOf(ground), icon: true, light };
}

module.exports = { prepareLogo, prepareIcon, borderColour };
