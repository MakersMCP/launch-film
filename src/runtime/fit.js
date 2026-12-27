// ─── launch-film fitting ───────────────────────────────────────────────────
// Finds room for the words of a page before anything moves, in the page:
// fitWords() makes type smaller until its box holds it, and where that is not
// enough gives way in one order. First the lines: apart where letters of one
// stand on letters of the next, and the second place a type has for its words
// (the class "or"). Then the size, down to what still reads on a phone. Then a
// long word breaks. No word is cut, and none stands on another thing.
//
// What an element says of itself:
//   data-fit="30"      its type may be made smaller, down to this size
//   data-group="nbv"   one size for all of these, the smallest any needs, and
//                      none of them may touch another
//   data-room="400"    the width its words have, where that is not its box's
//   data-near=".ft-n"  what beside it its words may not touch
//   data-apart=".ft-n" what its words keep GAP from on every side
//   data-clear="h1"    the words its own ground may not cover
//   data-round="x y r" the circle its words stay inside
//   data-high="104"    the height its lines have, where that is not its box's
//   data-or            it has a second place: its class "or" in types.js
//   data-beside="fnv"  the group that gives together with it
//   data-tall="690"    the most a block that holds others may be high, and
//   data-row="pr"      the blocks that are as high as one another
//   data-yields        a round shape of the ground that makes way for words
//   data-past=".gg-v"  a needle, which begins where these words end
//   data-below="88"    the height its letters stay under, and the rule before it
//                      stays under them
//   data-above="900"   the height its letters end over
(() => {
  "use strict";
  // The size that still reads on a phone, for words that found no room at the
  // sizes their type is meant to have, and the least any word is set at.
  const READS = 26;
  const LEAST = 14;
  const STEP = 0.95;
  // What two things that stand side by side keep between them, in px.
  const GAP = 8;

  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const sizeOf = (el) => parseFloat(getComputedStyle(el).fontSize);
  const setSize = (el, size) => (el.style.fontSize = `${size}px`);
  const lowest = (el) => parseFloat(el.dataset.fit) || 20;

  // ─── ink ─────────────────────────────────────────────────────────────────
  // Where the letters are. A line's box says little about it: accents and
  // feet reach out of a tight one.
  const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  function dip({ font, spacing, direction }) {
    pen.font = font;
    // Measured and drawn from its left edge, whichever way it is read.
    Object.assign(pen, { textAlign: "left", direction });
    pen.letterSpacing = spacing;
  }
  const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

  // A piece of text that stands on one line: its letters as they are drawn,
  // where they begin and stand, and the box of their ink. In a block that is
  // drawn larger or smaller than it is laid out, `scaled`, so is the ink.
  function piece(text, style, rect, scaled) {
    const { fontStyle, fontWeight, fontSize, fontFamily, letterSpacing } = style;
    const type = { font: `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`, spacing: letterSpacing === "normal" ? "0px" : letterSpacing, direction: style.direction };
    const letters = style.textTransform === "uppercase" ? text.toLocaleUpperCase(document.documentElement.lang || "en") : text;
    dip(type);
    const m = pen.measureText(letters);
    const k = scaled ? rect.height / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) : 1;
    const y = rect.top + k * m.fontBoundingBoxAscent;
    return { letters, ...type, k, size: k * parseFloat(fontSize), at: rect.left, y,
      left: rect.left - k * m.actualBoundingBoxLeft, right: rect.left + k * m.actualBoundingBoxRight,
      top: y - k * m.actualBoundingBoxAscent, bottom: y + k * m.actualBoundingBoxDescent };
  }

  // The words of an element, each a piece, and one that breaks a piece for
  // each of its letters.
  function wordsOf(el, scaled = false) {
    const found = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const node = walk.currentNode;
      const style = getComputedStyle(node.parentElement);
      const rectsOf = (from, to) => {
        const range = document.createRange();
        range.setStart(node, from);
        range.setEnd(node, to);
        return [...range.getClientRects()].filter((rect) => rect.width > 0);
      };
      for (const { 0: word, index } of node.data.matchAll(/[^\s\u00a0]+/g)) {
        const rects = rectsOf(index, index + word.length);
        if (rects.length === 1) found.push(piece(word, style, rects[0], scaled));
        else for (const { segment, index: at } of graphemes.segment(word)) {
          const [rect] = rectsOf(index + at, index + at + segment.length);
          if (rect) found.push(piece(segment, style, rect, scaled));
        }
      }
    }
    return found;
  }

  // Whether two pieces are drawn on one another, letter on letter: the boxes
  // of a "y" and of the "h" under it meet where the letters do not. Letters
  // that come in one by one stand a little to a side of where the whole word
  // has them, so one of the two is taken a little to both sides.
  function drawnOnEachOther(a, b) {
    const x = Math.floor(Math.max(a.left, b.left));
    const y = Math.floor(Math.max(a.top, b.top));
    const w = Math.ceil(Math.min(a.right, b.right)) - x;
    const h = Math.ceil(Math.min(a.bottom, b.bottom)) - y;
    if (w < 1 || h < 1) return false;
    pen.canvas.width = w;
    pen.canvas.height = h;
    const [one, other] = [[a, 0], [b, 3]].map(([some, aside]) => {
      pen.resetTransform();
      pen.clearRect(0, 0, w, h);
      dip(some);
      for (const by of [-aside, 0, aside]) {
        pen.setTransform(some.k, 0, 0, some.k, some.at - x + by, some.y - y);
        pen.fillText(some.letters, 0, 0);
      }
      return pen.getImageData(0, 0, w, h).data;
    });
    return one.some((alpha, i) => i % 4 === 3 && alpha > 128 && other[i] > 128);
  }

  // Pieces of one line are kept apart by GAP, those of two lines by their ink.
  const onOneLine = (a, b) => Math.abs(a.y - b.y) < 0.5 * Math.min(a.size, b.size);
  function touch(a, b) {
    if (a.top >= b.bottom || b.top >= a.bottom) return false;
    const gap = onOneLine(a, b) ? GAP : 0;
    return a.left < b.right + gap && b.left < a.right + gap && (gap > 0 || drawnOnEachOther(a, b));
  }
  const touching = (some, others) => some.some((a) => others.some((b) => touch(a, b)));
  // A small thing over the end of a line, whose foot stands higher than the
  // line's, looks like a part of its last letter with less than GAP round it.
  const crowding = (some, others) => some.some((a) => others.some((b) =>
    a.left < b.right + GAP && b.left < a.right + GAP && a.top < b.bottom + GAP && b.top < a.bottom + GAP));

  // How far the farthest corner of the words is from a point, and how near
  // the nearest of them comes to it.
  const farthest = (words, x, y) => Math.max(...words.map((word) => Math.hypot(Math.max(x - word.left, word.right - x), Math.max(y - word.top, word.bottom - y))));
  const nearest = (words, x, y) => Math.min(...words.map((word) => Math.hypot(Math.max(0, word.left - x, x - word.right), Math.max(0, word.top - y, y - word.bottom))));

  // ─── one element ─────────────────────────────────────────────────────────
  function extent(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect();
  }

  // Whether the words of an element pass its box. A block whose height flows
  // with its lines is checked for width alone: accents and descenders reach
  // past a tight line box, and that overflow is not a word that does not fit.
  function over(el) {
    const fixed = Boolean(el.style.height) && el.style.height !== "auto";
    const slack = Math.max(4, sizeOf(el) * 0.2);
    if (el.dataset.room && extent(el).width > Number(el.dataset.room) + 1) return true;
    if (el.dataset.room) return extent(el).height > Number(el.dataset.high || Infinity);
    if (el.scrollWidth > el.clientWidth + 1 || (fixed && el.scrollHeight > el.clientHeight + slack)) return true;
    // Words set on the foot of a box pass its top, which is not in its
    // scrollHeight.
    if (fixed && getComputedStyle(el).alignItems === "flex-end" && extent(el).height > el.clientHeight + slack) return true;
    return extent(el).height > Number(el.dataset.high || Infinity);
  }

  function shrinkToBox(el) {
    const min = lowest(el);
    let size = sizeOf(el);
    for (let i = 0; i < 60 && over(el) && size > min; i++) {
      size = Math.max(min, size * STEP);
      setSize(el, size);
    }
  }

  // Whether the words of an element leave the circle they belong in.
  function outOfRound(el) {
    if (!el.dataset.round || el.classList.contains("or")) return false;
    const [x, y, r] = el.dataset.round.split(" ").map(Number);
    return farthest(wordsOf(el), x, y) > r;
  }
  // What stands in one block with an element.
  const within = (el, selector) => (selector ? all(selector, el.closest(".card,.stk,.fn-s,.content")).filter((other) => other !== el) : []);
  // Whether an element's own ground lies over some words.
  const covers = (el, words) => words.some(({ left, right, top, bottom }) =>
    [left, (left + right) / 2, right].some((x) => [top, bottom].some((y) => document.elementsFromPoint(x, y).includes(el))));

  // ─── the elements that go together ───────────────────────────────────────
  // The elements a selector finds, those with one name in `key` together.
  function grouped(selector, key) {
    const groups = new Map();
    for (const el of all(selector)) {
      const name = el.dataset[key] || el;
      groups.set(name, [...(groups.get(name) || []), el]);
    }
    return [...groups.values()];
  }
  function oneSize(list) {
    const size = Math.min(...list.map(sizeOf));
    if (list[0].dataset.group) list.forEach((el) => setSize(el, size));
  }

  // Lines set as tight as a headline's hold no capital with a mark under it
  // over one with a mark on it (a Ş over an İ): they go apart as far as that
  // needs and a little further. The rows of a stack do so together.
  // Letters that join have dots, and those under one line that all but touch a
  // letter of the next are read as that letter's: such lines keep DOTS of their
  // size between them, and so do those of a page whose body has the class
  // "apart".
  const DOTS = 0.06;
  function lowered(word) {
    const by = DOTS * word.size;
    return { ...word, y: word.y + by, top: word.top + by, bottom: word.bottom + by };
  }
  function openLines(list) {
    const rows = list.length > 1 && list.every((el) => el.parentElement.matches(".stk"));
    const dotted = document.body.matches(".joined, .apart");
    const near = (a, b) => touch(a, b) || (dotted && touch(lowered(a), b));
    const meet = (words) => words.some((a, i) => words.slice(i + 1).some((b) => !onOneLine(a, b) && near(a, b)));
    const stand = () => (rows ? meet(list.flatMap((el) => wordsOf(el))) : list.some((el) => meet(wordsOf(el))));
    const heightOf = (el) => (parseFloat(getComputedStyle(el).lineHeight) || 1.2 * sizeOf(el)) / sizeOf(el);
    const open = () => list.forEach((el) => (el.style.lineHeight = (heightOf(el) + 0.04).toFixed(3)));
    let steps = 0;
    for (; steps < 12 && stand(); steps++) open();
    if (steps) open();
  }
  window.openLines = openLines;

  // Words under a mark or a name stand clear of it by `room` with their own
  // letters and not with their line's box: the signs over a capital reach far
  // above that in some typefaces, as in Vietnamese.
  window.standUnder = (el, above, room) => {
    const lowest = Math.max(above.getBoundingClientRect().bottom, ...wordsOf(above).map((word) => word.bottom));
    const by = lowest + room - Math.min(...wordsOf(el).map((word) => word.top));
    if (by > 0) el.style.marginTop = `${by}px`;
  };

  // A small line looks like a part of the title under it before the two touch,
  // where its signs reach low or the title's high, as in Hindi and Thai: this
  // much of its size stays between their letters, and a ground of its own.
  const APART = 0.4;
  const roomUnder = (label) => (word) => ({ ...word, room: APART * word.size + (parseFloat(getComputedStyle(label).paddingBottom) || 0) });
  // Whether title `b` stands too close under `a`, a word of a small line.
  const tooClose = (a, b) => a.room && b.size > a.size && b.y > a.y && a.left < b.right && b.left < a.right && a.bottom + a.room > b.top;

  // A small line with a place of its own makes way up.
  function keepOver(label) {
    const small = wordsOf(label).map(roomUnder(label));
    const titles = all("[data-fit]").filter((el) => el !== label).flatMap((el) => wordsOf(el));
    const by = Math.max(0, ...small.flatMap((a) => titles.filter((b) => tooClose(a, b)).map((b) => a.bottom + a.room - b.top)));
    if (by) label.style.top = `${parseFloat(label.style.top) - by}px`;
  }

  // The blocks of a stack stand apart by its gap, and letters that reach far
  // under their line, as in Arabic, went over it into the next: it goes down
  // until they are clear, and a title until it leaves a small line its room.
  function keepApart(stack) {
    const above = [];
    for (const el of stack.children) {
      const words = el.matches(".card") ? [] : wordsOf(el);
      const box = el.getBoundingClientRect();
      const things = words.length ? words : box.width && box.height ? [box] : [];
      const under = (a, b) => tooClose(a, b) || (a.bottom > b.top && a.left < b.right && b.left < a.right && (words.length ? touch(a, b) : true));
      const met = above.filter((a) => things.some((b) => under(a, b)));
      if (met.length) {
        const by = Math.max(...met.map((a) => a.bottom + Math.max(GAP, a.room || 0))) - Math.min(...things.map((b) => b.top));
        el.style.marginTop = `${(parseFloat(el.style.marginTop) || 0) + by}px`;
        words.forEach((word) => ["y", "top", "bottom"].forEach((side) => (word[side] += by)));
      }
      above.push(...(el.matches(".label") ? words.map(roomUnder(el)) : words));
    }
  }

  function wrong(list) {
    if (list.some((el) => over(el) || outOfRound(el))) return true;
    // A numeral set back in the page's depth is drawn smaller than laid out.
    const words = list.map((el) => wordsOf(el, el.matches(".numeral")));
    return words.some((some, i) => touching(some, words.slice(i + 1).flat()) ||
      within(list[i], list[i].dataset.near).some((other) => touching(some, wordsOf(other))) ||
      within(list[i], list[i].dataset.apart).some((other) => crowding(some, wordsOf(other))) ||
      within(list[i], list[i].dataset.clear).some((other) => covers(list[i], wordsOf(other))));
  }

  // Smaller by steps until nothing is wrong, but no smaller than `floor`.
  // Where a group gives together with them, the larger of the two does.
  function shrink(list, floor, beside = []) {
    for (let i = 0; i < 80 && wrong(list); i++) {
      const give = beside.length && sizeOf(beside[0]) > Math.max(READS, sizeOf(list[0])) ? beside : list;
      if (give.every((el) => sizeOf(el) <= floor)) return;
      give.forEach((el) => setSize(el, Math.max(floor, sizeOf(el) * STEP)));
    }
  }

  // `meant` holds the size each element is meant to have.
  function makeRoom(list, meant) {
    if (!wrong(list)) return;
    if (list.some((el) => "or" in el.dataset)) {
      list.forEach((el) => el.classList.add("or"));
      list.forEach((el) => setSize(el, meant.get(el)));
    }
    const { beside } = list[0].dataset;
    shrink(list, Math.min(READS, ...list.map(lowest)), beside ? all(`[data-group="${beside}"]`) : []);
    if (!wrong(list)) return;
    for (const el of list) {
      el.style.overflowWrap = "anywhere";
      all(".lf-part", el).forEach((part) => (part.style.whiteSpace = "normal"));
    }
    shrink(list, LEAST);
  }

  // ─── blocks that hold others ─────────────────────────────────────────────
  // How high a block has to be for what is in it.
  function needs(el) {
    if (!el.style.height) return el.offsetHeight;
    const feet = all("[data-fit]", el).map((part) => Math.max(part.style.height ? 0 : part.getBoundingClientRect().bottom, extent(part).bottom));
    return Math.max(...feet) - el.getBoundingClientRect().top + (parseFloat(getComputedStyle(el).paddingBottom) || 24);
  }

  // The blocks of a row grow together, up to the most they may be high, take
  // their second place, and then their words are made smaller: to what reads,
  // and on from there only where that is not enough. A block that flows is one
  // the page is made smaller for, to 0.6 (compose, motion.js): its words give
  // a quarter of its height, so that they come out larger than so small a page
  // would show them.
  function holdWords(row) {
    const has = (el) => parseFloat(el.style.height) || 0;
    const most = (el) => Math.max(has(el), Number(el.dataset.tall));
    const full = (share = 1) => row.some((el) => needs(el) > share * most(el) + 1);
    const high = Math.max(...row.map((el) => Math.min(most(el), needs(el))));
    if (has(row[0]) && high > has(row[0])) growTo(row, high);
    if (!full()) return;
    if ("or" in row[0].dataset) row.forEach((el) => el.classList.add("or"));
    const parts = row.flatMap((el) => all("[data-fit]", el));
    const share = has(row[0]) ? 1 : 0.75;
    for (const least of [(part) => Math.min(READS, lowest(part)), () => LEAST]) {
      for (let i = 0; i < 60 && full(share); i++) {
        for (const part of parts) if (sizeOf(part) > least(part)) setSize(part, Math.max(least(part), sizeOf(part) * STEP));
      }
    }
  }
  // Those that stand one under another make way for each other.
  function growTo(row, high) {
    const more = high - parseFloat(row[0].style.height);
    const column = row.length > 1 && row[1].style.top !== row[0].style.top;
    row.forEach((el, i) => {
      el.style.height = `${high}px`;
      if (column) el.style.top = `${parseFloat(el.style.top) + i * more}px`;
    });
  }

  // ─── the page ────────────────────────────────────────────────────────────
  window.fitWords = () => {
    const together = grouped("[data-fit]", "group");
    const rows = grouped("[data-tall]", "row");
    const meant = new Map(together.flat().map((el) => [el, sizeOf(el)]));
    const state = () => [...together, ...rows].flat().map((el) => el.style.cssText + el.className).join();
    together.flat().forEach(shrinkToBox);
    together.forEach(oneSize);
    // What one of them gives can take room from another, so all are asked
    // again until nothing moves.
    for (let round = 0, before = ""; round < 4 && before !== state(); round++) {
      before = state();
      together.forEach(openLines);
      all(".stk").forEach(keepApart);
      together.forEach((list) => makeRoom(list, meant));
      rows.forEach(holdWords);
      together.forEach(oneSize);
    }
    all("[data-past]").forEach(beginPast);
    all("[data-below]").forEach(keepBelow);
    all("[data-above]").forEach(keepAbove);
    all(".kick").forEach(keepOver);
  };

  // A needle turns on the middle of the words it points for, and ran through
  // them: it begins where they end, at the same turn.
  function beginPast(needle) {
    const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = needle;
    const end = farthest(all(needle.dataset.past).flatMap((el) => wordsOf(el)), left + width / 2, top + height);
    needle.style.height = `${Math.max(24, height - end - 2 * GAP)}px`;
    needle.style.transformOrigin = `50% ${height}px`;
  }

  const inkTop = (el) => Math.min(...wordsOf(el).map((word) => word.top));
  window.inkTop = inkTop;

  // Letters of a taller font than their element's, as Japanese ones may be,
  // stand that much lower than wordsOf has them.
  function lowerThanFound(el) {
    const mark = document.createElement("i");
    mark.style.display = "inline-block";
    el.lastElementChild.prepend(mark);
    const { bottom } = mark.getBoundingClientRect();
    mark.remove();
    return bottom - wordsOf(el)[0].y;
  }

  // Two marks over a capital, as in Vietnamese, reach a line of the ground that
  // letters without them stand clear of.
  function keepBelow(el) {
    const lower = lowerThanFound(el);
    const by = Number(el.dataset.below) - inkTop(el) - lower;
    if (by > 0) el.style.top = `${parseFloat(el.style.top) + by}px`;
    const rule = el.previousElementSibling;
    const foot = Math.max(...wordsOf(el).map((word) => word.bottom)) + lower + GAP / 2;
    if (rule.offsetTop < foot) rule.style.top = `${foot}px`;
  }

  // Figures hang lower in one typeface than in another, and old-style ones far
  // below their line: they are lifted onto their foot.
  function keepAbove(el) {
    const by = Math.max(...wordsOf(el).map((word) => word.bottom)) - Number(el.dataset.above);
    if (by > 0) el.style.bottom = `${parseFloat(getComputedStyle(el).bottom) + by}px`;
  }

  // The round shapes of the ground, once the words are in their last place:
  // one that words would stand on is made as small as they need, or goes.
  window.clearWords = () => {
    const shapes = all("[data-yields]");
    if (!shapes.length) return;
    const words = all("[data-fit]").flatMap((el) => wordsOf(el, true));
    for (const shape of shapes) {
      const [left, top, r] = [shape.offsetLeft, shape.offsetTop, shape.offsetWidth / 2];
      const [x, y] = [left + r, top + r];
      const free = nearest(words, x, y) - 2 * GAP;
      if (free >= r - 2 * GAP) continue;
      if (free < r / 3) shape.style.display = "none";
      else Object.assign(shape.style, { left: `${x - free}px`, right: "auto", top: `${y - free}px`, width: `${2 * free}px`, height: `${2 * free}px` });
    }
  };
})();
