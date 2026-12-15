// "Deal the deck": the loader that plays between tapping Deal on Ce soir and
// the first Swipe card (design handoffs "Deal the deck: the four loading
// animations" and "…two additional loading animations"). One plays on each tap:
//   A · cut       Cut & mix: the deck splits in two halves, which fall back alternately onto a new pile.
//   B · spin      Deal & spin: cards fly one by one from the deck, spinning flat, onto a pile.
//   C · cascade   Cascade: the cards arc over from one pile to the other, a pass each way.
//   D · trick     Magic trick: the top card shows a dish, then three cards trade places (shell game).
//   E · fail      Thrown too hard: Cut & mix, one card overthrown ("Oops."), then clean shuffles.
//   F · cardTrick Card trick: a smug fan, a spinning launch that misses, "Nailed it.",
//                 then Cut & mix with the same cards until the deck is ready.
// They play by LOADER_ODDS: Cut & mix half the time, the magic trick and the card trick
// 22.5 % each, thrown too hard 5 % (never on someone's first deck); deal &
// spin and cascade are off. The magic trick's card always shows the same
// illustration (TRICK_DISH, deckArt.ts: the poke bowl, as in the handoff).
// A card only changes layer while it overlaps nothing it would cross: arcs go
// over and slides go under, decided before the move starts.
// Once the deck is ready, the reveal waits for the loader's next natural
// break (a shuffle's end, a landing, a pass's end, the trick's sparkle), then
// the card on top flips and grows into the Swipe screen's first card.
// Here: the timing, every card's pose at any moment (pure functions, also run
// as worklets on the native UI thread), the copy, and the pacing. The app
// draws it (mobile/src/features/tonight/DealLoader.tsx).
import { useCallback, useRef, useState } from 'react';
import { DECK_SIZE } from '@logic/deck.ts';
import { rememberLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { loadCardDetails, loadDeck, type DeckData } from './deckData.ts';

/** Timing (ms), from the handoff's motion spec. */
export const DEAL = {
  /** The deck rises into place. */
  enter: 450,
  /** The copy under the deck: the first line, the dealing line, and "Still shuffling…". */
  copyAt: [300, 2700, 8000] as const,
  /** Reveal: the hero card's growth, its flip, the card behind, the overline, the rest rising. */
  grow: 750,
  flip: 650,
  tuckDelay: 300,
  tuck: 500,
  overlineAt: 500,
  riseAt: 600,
  rise: 350,
  /** The whole reveal, after which the real Swipe screen takes over. */
  reveal: 950,
  /** The loader's other cards fade out as the reveal starts. */
  restFade: 300,
  /** Reduced motion: the Swipe card and buttons just fade in. */
  calmFade: 300,
  /** The longest the reveal waits for the first card's photo. */
  photoWait: 3000,
};

/** A card back (pt): its size and corners (every loader's), its inner rule, the white disc and the bowl on it. */
export const DECK_CARD = { width: 100, height: 134, radius: 13, inset: 7, innerRadius: 11, disc: 38, icon: 20 };
/** The deck's centre sits this much lower than the middle of the Swipe card's area (392 vs 376 on the 390 × 844 reference). */
export const DECK_DROP = 16;
/** Copy line: this far below the bottom of a 134 pt card centred on the deck; the dots 32 pt under it. */
export const COPY_GAP = 44;

/**
 * The cards' colours. ⚠ Saffron and blue break the design system (yellow is
 * the star's, blue the partner's): to confirm with design.
 */
export const DECK_COLORS = ['#C24E33', '#5E8B6A', '#D99A1E', '#6F7FD6', '#A23F28', '#8FB59A'];

/** Easing curves, as cubic-bezier control points. */
export const EASE = {
  /** Every card move. */
  move: [0.45, 0, 0.25, 1],
  grow: [0.3, 0.7, 0.2, 1],
  flip: [0.4, 0, 0.2, 1],
} as const;

export type LoaderKind = 'cut' | 'spin' | 'cascade' | 'trick' | 'fail' | 'cardTrick';

const SIZE = { width: DECK_CARD.width, height: DECK_CARD.height, radius: DECK_CARD.radius };
/** Each loader's deck: how many cards, their size and corners, their colours (card 0 at the bottom), and where they turn. */
export const LOADERS: Record<LoaderKind, { count: number; width: number; height: number; radius: number; colors: string[]; origin: 'bottom' | 'centre' }> = {
  // Every loader's cards are one size (DECK_CARD): small enough for Cut & mix's two halves to fit side by side.
  cut: { count: 6, ...SIZE, colors: DECK_COLORS, origin: 'bottom' },
  spin: { count: 6, ...SIZE, colors: DECK_COLORS, origin: 'centre' },
  cascade: { count: 6, ...SIZE, colors: DECK_COLORS, origin: 'centre' },
  // Sage, blue, and the dish card on top in terracotta.
  trick: { count: 3, ...SIZE, colors: ['#5E8B6A', '#6F7FD6', '#C24E33'], origin: 'centre' },
  // Cut & mix's deck.
  fail: { count: 6, ...SIZE, colors: DECK_COLORS, origin: 'bottom' },
  // Cut & mix's six colours, so it can go on into Cut & mix: the trick plays with the top four (sage, blue,
  // saffron, terracotta on top); deep red and light sage wait under them, hidden.
  cardTrick: { count: 6, ...SIZE, colors: ['#A23F28', '#8FB59A', '#5E8B6A', '#6F7FD6', '#D99A1E', '#C24E33'], origin: 'centre' },
};

/** The trick's dish card (it shows the first dish, and is the one revealed). */
export const DISH = 2;

/**
 * A card at a moment: offset from the deck's centre (pt), rotation (deg),
 * scale (`s` across, `sy` up and down: a squash), turn about its upright axis
 * (deg: 180 shows its face), stacking.
 */
export interface Pose { x: number; y: number; r: number; s: number; sy: number; ry: number; z: number }

/** One step up the stack (pt). */
const STEP = 2.2;

/** CSS's cubic-bezier(x1, y1, x2, y2) at `t` (0..1). */
export function cubic(e: readonly number[], t: number): number {
  'worklet';
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const [x1, y1, x2, y2] = e;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  // Solve x(u) = t (Newton, then bisection if it strays), then y(u).
  let u = t;
  for (let i = 0; i < 8; i++) {
    const x = ((ax * u + bx) * u + cx) * u - t;
    const dx = (3 * ax * u + 2 * bx) * u + cx;
    if (Math.abs(x) < 1e-5 || Math.abs(dx) < 1e-6) break;
    u -= x / dx;
  }
  if (u < 0 || u > 1) {
    let lo = 0;
    let hi = 1;
    u = t;
    for (let i = 0; i < 20; i++) {
      if (((ax * u + bx) * u + cx) * u < t) lo = u;
      else hi = u;
      u = (lo + hi) / 2;
    }
  }
  return ((ay * u + by) * u + cy) * u;
}

function pose(x: number, y: number, r: number, z: number, s = 1, ry = 0, sy = s): Pose {
  'worklet';
  return { x, y, r, s, sy, ry, z };
}

/** From `a` to `b`, `e` of the way (already eased); stacked at `z`. */
function mix(a: Pose, b: Pose, e: number, z: number): Pose {
  'worklet';
  return {
    x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, r: a.r + (b.r - a.r) * e,
    s: a.s + (b.s - a.s) * e, sy: a.sy + (b.sy - a.sy) * e, ry: a.ry + (b.ry - a.ry) * e, z,
  };
}

/** From `a` to `b`, `u` of the way (0..1) along a card move's easing (or `curve`); stacked at `z`. */
// The default curve is read in the body: a worklet doesn't capture what a default parameter reads,
// so on the UI thread `EASE` would not exist.
function move(a: Pose, b: Pose, u: number, z: number, curve?: readonly number[]): Pose {
  'worklet';
  return mix(a, b, cubic(curve ?? EASE.move, Math.min(1, Math.max(0, u))), z);
}

/** Through `mid`, each half eased on its own (as CSS eases between keyframes), `u` 0..1 over the whole. */
function arc(a: Pose, mid: Pose, b: Pose, u: number, z: number): Pose {
  'worklet';
  return u < 0.5 ? move(a, mid, u * 2, z) : move(mid, b, (u - 0.5) * 2, z);
}

// ── A · Cut & mix (board v9) ──
// The top 3 slide left and the bottom 3 right, tilting; then a card every
// 0.22 s falls onto a new pile in the centre, right and left in turn, each from
// the top of its half; it takes the top layer as it leaves, while it overlaps
// only its own half. 2.17 s a shuffle.
export const CUT = { start: 500, period: 2170, cut: 400, dropAt: 482, dropEvery: 220, drop: 340, x: 112, tilt: 4, lift: 8 };
/** The order cards fall in, by their place in the deck (0 bottom): right top, left top, … */
const CUT_DROPS = [2, 5, 1, 4, 0, 3];

/** Card `i` in one shuffle, `u` ms into it (before it: at rest), the deck in `order` (bottom first) as it starts. */
function cutShuffle(order: number[], i: number, u: number): Pose {
  'worklet';
  const at = order.indexOf(i);
  const rest = pose(0, -STEP * at, 0, 10 + at);
  if (u < 0) return rest;
  const left = at >= 3;
  const h = left ? at - 3 : at;
  const half = pose(left ? -CUT.x : CUT.x, -CUT.lift - STEP * h, left ? -CUT.tilt : CUT.tilt, 10 + at);
  const j = CUT_DROPS.indexOf(at);
  const fall = CUT.dropAt + j * CUT.dropEvery;
  if (u < fall) return move(rest, half, u / CUT.cut, 10 + at);
  return move(half, pose(0, -STEP * j, 0, 30 + j), (u - fall) / CUT.drop, 30 + j);
}

/** Shuffles from `start`, a shuffle every CUT.period, the deck in `order` at the first. */
function cutFrom(start: number, order: number[], i: number, t: number): Pose {
  'worklet';
  const k = t < start ? 0 : Math.floor((t - start) / CUT.period);
  let o = order;
  for (let n = 0; n < k; n++) o = CUT_DROPS.map((p) => o[p]);
  return cutShuffle(o, i, t < start ? -1 : t - start - k * CUT.period);
}

function cutPose(i: number, t: number): Pose {
  'worklet';
  return cutFrom(CUT.start, [0, 1, 2, 3, 4, 5], i, t);
}

// ── E · Thrown too hard (board v19) ──
// Cut & mix's first shuffle goes wrong: the 4th card is thrown too hard and
// curves past the pile to land low right, askew; "Oops." pops beside it, it
// slides back onto the pile, and the last two land cleanly. The card it
// passes under (the right half's) is held on a higher layer meanwhile; the
// pile's top card jolts as it brushes by. Then clean shuffles, as Cut & mix.
export const FAIL = {
  /** Its first shuffle's throws are a little quicker than Cut & mix's. */
  drop: 298,
  /** The wild throw: when it leaves (ms into the shuffle), its path (ms into the throw, x, y, rotation), the slide back. */
  wildAt: 1082,
  wild: [[0, -112, -10.2, -4], [42, -54.5, -1.8, -0.2], [83, -8.5, 10.9, 2.8], [146, 41.8, 29.5, 6.2], [208, 73.5, 43.3, 8.3], [292, 94.3, 53.2, 9.6], [417, 100, 56, 10]],
  backAt: 1880, back: 220,
  /** The right half's last card, held over the stray one from then; and the last two throws. */
  holdAt: 1183, late: [2002, 2202],
  /** The pile's top card jolts as the stray card passes. */
  bumpAt: 1260,
  /** The clean shuffles start here (ms after the tap): one at least before the reveal. */
  clean: 3230,
};
const NUDGE = [0.2, 0.8, 0.3, 1];

function failPose(i: number, t: number): Pose {
  'worklet';
  // From the first shuffle's end: clean shuffles, the deck as it left it.
  if (t >= FAIL.clean - 28) return cutFrom(FAIL.clean, CUT_DROPS, i, t);
  const rest = pose(0, -STEP * i, 0, 10 + i);
  if (t < CUT.start) return rest;
  const u = t - CUT.start;
  const left = i >= 3;
  const half = pose(left ? -CUT.x : CUT.x, -CUT.lift - STEP * (left ? i - 3 : i), left ? -CUT.tilt : CUT.tilt, 10 + i);
  const j = CUT_DROPS.indexOf(i);
  if (j === 3) {
    if (u < FAIL.wildAt) return move(rest, half, u / CUT.cut, 10 + i);
    const v = u - FAIL.wildAt;
    const path = FAIL.wild;
    const stray = pose(100, 56, 10, 33);
    if (v < path[path.length - 1][0]) {
      let k = 0;
      while (v > path[k + 1][0]) k++;
      const a = path[k];
      const b = path[k + 1];
      return mix(pose(a[1], a[2], a[3], 33), pose(b[1], b[2], b[3], 33), (v - a[0]) / (b[0] - a[0]), 33);
    }
    if (u < FAIL.backAt) return stray;
    return move(stray, pose(0, -STEP * 3, 0, 33), (u - FAIL.backAt) / FAIL.back, 33);
  }
  const fall = j < 3 ? CUT.dropAt + j * CUT.dropEvery : FAIL.late[j - 4];
  if (u < fall) return move(rest, half, u / CUT.cut, j === 4 && u >= FAIL.holdAt ? 40 : 10 + i);
  const home = pose(0, -STEP * j, 0, 30 + j);
  if (j === 2 && u >= FAIL.bumpAt && u < FAIL.bumpAt + 110) {
    const b = u - FAIL.bumpAt;
    const nudged = pose(5, -STEP * j + 1, 1.5, 30 + j);
    return b < 40 ? move(home, nudged, b / 40, 30 + j, NUDGE) : move(nudged, home, (b - 40) / 70, 30 + j);
  }
  return move(half, home, (u - fall) / FAIL.drop, 30 + j);
}

// ── F · Card trick (board v16) ──
// A smug fan (the two middle cards spread and close), then the terracotta top
// card wobbles, squashes, launches in a big spin … and misses: it drops behind
// the deck (changing layer high up, clear of it), the yellow card bobs up as
// if nothing happened, a 💨 puff and three ✦ sparkles. Scripted to its
// captions: about 4.9 s at least. If the deck is late, the six cards settle
// into one even stack and go on as Cut & mix, the reveal at a shuffle's end.
// The two bottom cards (0 and 1) sit hidden under the trick's four till then.
export const CARD_TRICK = { rest: 4890, settle: 300 };
/** When the Cut & mix shuffles start, once the trick has settled. */
const CARD_TRICK_LOOP = CARD_TRICK.rest + CARD_TRICK.settle;
/** The stack as the trick ends, bottom first: the terracotta card, having missed, lies under the saffron one. */
const CARD_TRICK_ORDER = [0, 1, 2, 3, 5, 4];
const HIDDEN = [[0, 0, 0, 0, 1, 1]];
const LAUNCH = [0.2, 0.7, 0.4, 1];
/** Keyframes per card: ms after the tap, x, y, rotation, scale across, scale up and down, and the easing to the next (linear when none). */
const CARD_TRICK_FRAMES: (readonly number[])[][] = [
  HIDDEN,
  HIDDEN,
  [[0, 0, 0, 0, 1, 1]],
  [[0, 0, 0, 0, 1, 1], [600, 0, 0, 0, 1, 1], [950, -38, 6, -12, 1, 1], [1250, -38, 6, -12, 1, 1], [1550, 0, -1, 0, 1, 1]],
  [[0, 0, -2.2, 0, 1, 1], [600, 0, -2.2, 0, 1, 1], [950, 38, 6, 12, 1, 1], [1250, 38, 6, 12, 1, 1], [1550, 0, -2.2, 0, 1, 1],
    [3250, 0, -2.2, 0, 1, 1, ...LAUNCH], [3350, 0, -9, 0, 1, 1], [3500, 0, -4.4, 0, 1, 1]],
  [[0, 0, -4.4, 0, 1, 1], [1550, 0, -4.4, 0, 1, 1], [1850, 0, -18, -5, 1.04, 1.04], [2000, 0, -20, 4, 1.04, 1.04],
    [2150, 0, -18, -2, 1.04, 1.04], [2350, 0, 8, 0, 1.02, 0.94, ...LAUNCH], [2750, 0, -215, 540, 1, 1, 0.5, 0, 0.9, 0.5],
    [3050, 0, -178, 1080, 1, 1], [3060, 0, -178, 1080, 1, 1, 0.4, 0.4, 0.6, 1], [3250, 0, -2.2, 1080, 1, 1]],
];
/** Layers: the hidden two at the bottom, the saffron card over the rest; the terracotta one on top, then (out of the deck's way, up high) under the saffron one. */
const CARD_TRICK_Z = [8, 9, 10, 11, 14];

/** The trick itself (to CARD_TRICK.rest; still after its last keyframe). */
function cardTrickScript(i: number, t: number): Pose {
  'worklet';
  const frames = CARD_TRICK_FRAMES[i];
  const z = i === 5 ? (t < 3060 ? 16 : 12) : CARD_TRICK_Z[i];
  let k = 0;
  while (k < frames.length - 1 && t >= frames[k + 1][0]) k++;
  const a = frames[k];
  let p = pose(a[1], a[2], a[3], z, a[4], 0, a[5]);
  if (k < frames.length - 1) {
    const b = frames[k + 1];
    const u = (t - a[0]) / (b[0] - a[0]);
    p = mix(p, pose(b[1], b[2], b[3], z, b[4], 0, b[5]), a.length > 6 ? cubic(a.slice(6), u) : u, z);
  }
  return p;
}

function cardTrickPose(i: number, t: number): Pose {
  'worklet';
  if (t <= CARD_TRICK.rest) return cardTrickScript(i, t);
  // Then Cut & mix: the cards settle from where the trick left them into its even stack (the spun card's
  // 1080° kept off, a whole number of turns), and shuffle on from there.
  if (t >= CARD_TRICK_LOOP) return cutFrom(CARD_TRICK_LOOP, CARD_TRICK_ORDER, i, t);
  const at = CARD_TRICK_ORDER.indexOf(i);
  const end = cardTrickScript(i, CARD_TRICK.rest);
  end.r = ((end.r % 360) + 540) % 360 - 180;
  return move(end, pose(0, -STEP * at, 0, 10 + at), (t - CARD_TRICK.rest) / CARD_TRICK.settle, 10 + at);
}

// ── B · Deal & spin (board v10) ──
// The top card leaves the deck (x −75) every 0.85 s and flies 0.55 s in an
// arc, 56 pt up at its peak and grown to 1.06×, to a pile at x +75, spinning
// one turn flat and staying face down; it lands on top, a little askew. With
// the deck down to its last card, the pile glides back onto it and dealing
// goes on.
export const SPIN = { start: 600, every: 850, fly: 550, deals: 5, x: 75, peak: 56, grow: 1.06, glideAt: 4200, glide: 500, round: 4950 };

function spinPose(i: number, t: number): Pose {
  'worklet';
  const k = t < SPIN.start ? 0 : Math.floor((t - SPIN.start) / SPIN.round);
  // Each round deals the top five, the last one stays: the pile lands back on it, its order reversed.
  let order = [0, 1, 2, 3, 4, 5];
  for (let n = 0; n < k; n++) order = [order[0], order[5], order[4], order[3], order[2], order[1]];
  const at = order.indexOf(i);
  const rest = pose(-SPIN.x, -STEP * at, 0, 10 + at);
  const u = t - SPIN.start - k * SPIN.round;
  const j = 5 - at;
  if (t < SPIN.start || at === 0 || u < j * SPIN.every) return rest;
  const tilt = j % 2 === 0 ? 2 : -2;
  const landed = pose(SPIN.x, -STEP * j, 360 + tilt, 30 + j);
  if (u < SPIN.glideAt) {
    return arc(rest, pose(0, -SPIN.peak, 190, 30 + j, SPIN.grow), landed, (u - j * SPIN.every) / SPIN.fly, 30 + j);
  }
  return move(landed, pose(-SPIN.x, -STEP * (j + 1), 360, 30 + j), (u - SPIN.glideAt) / SPIN.glide, 30 + j);
}

// ── C · Cascade (board v12) ──
// A card every 0.17 s leaves the top of one pile (x ±75) and arcs over, 96 pt
// up and tilting ±10°, onto the other: the order reverses each pass. A 0.2 s
// pause, then the next pass goes the other way. 1.39 s a pass.
export const CASCADE = { start: 500, every: 170, fly: 340, pause: 200, x: 75, peak: 96, tilt: 10, lean: 2 };
const PASS = CASCADE.every * 5 + CASCADE.fly + CASCADE.pause;

function cascadePose(i: number, t: number): Pose {
  'worklet';
  const k = t < CASCADE.start ? 0 : Math.floor((t - CASCADE.start) / PASS);
  // Pass k leaves the left pile when k is even, the right one when odd.
  const side = k % 2 === 0 ? -1 : 1;
  const at = k % 2 === 0 ? i : 5 - i;
  const rest = pose(side * CASCADE.x, -STEP * at, side * CASCADE.lean, 10 + at);
  const u = t - CASCADE.start - k * PASS;
  const j = 5 - at;
  if (t < CASCADE.start || u < j * CASCADE.every) return rest;
  return arc(rest, pose(0, -CASCADE.peak, -side * CASCADE.tilt, 30 + j),
    pose(-side * CASCADE.x, -STEP * j, -side * CASCADE.lean, 30 + j), (u - j * CASCADE.every) / CASCADE.fly, 30 + j);
}

// ── D · Magic trick (board v14) ──
// The top card lifts 44 pt and turns to show the first dish, then face down
// again; three cards go to x −106, 0, +106, the dish card in the middle; then
// pairs trade places, the dish card always arcing over (72 pt up, ±6°) and the
// other sliding under (14 pt down). Four swaps at least, more while the deck
// isn't ready; then five sparkles around the dish card, and it's revealed.
export const TRICK = {
  start: 500, lift: 350, show: 450, back: 300, up: 44,
  dealAt: 1700, deal: 450, slot: 106, lean: 2,
  swapAt: 2250, swapEvery: 580, swap: 460, arc: 72, under: 14, tilt: 6, swaps: 4,
  sparkGap: 120, beat: 320,
};
/** Where the dish card goes, swap after swap: left, right, middle, left… */
const TRICK_TO = [-1, 1, 0];

/** How many swaps play when the reveal comes at `stop` (null: not decided yet, as many as time allows). */
function trickSwaps(stop: number | null): number {
  'worklet';
  if (stop === null) return 1e9;
  return Math.round((stop - TRICK.beat - TRICK.sparkGap - TRICK.swap - TRICK.swapAt) / TRICK.swapEvery) + 1;
}

function trickPose(i: number, t: number, stop: number | null): Pose {
  'worklet';
  const rest = pose(0, -STEP * i, 0, 10 + i);
  if (t < TRICK.dealAt) {
    if (i !== DISH || t < TRICK.start) return rest;
    // The dish card: up, turned over, held, then back down.
    const up = pose(0, -TRICK.up, -4, 10 + i, 1, 180);
    const u = t - TRICK.start;
    if (u < TRICK.lift) return move(rest, up, u / TRICK.lift, 10 + i);
    if (u < TRICK.lift + TRICK.show) return up;
    return move(up, rest, (u - TRICK.lift - TRICK.show) / TRICK.back, 10 + i);
  }
  // Dealt to the three places, the dish card in the middle.
  const slot = [-1, 1, 0];
  const lean = [-TRICK.lean, TRICK.lean, 0];
  const z = [10, 11, 12];
  if (t < TRICK.swapAt) {
    return move(rest, pose(slot[i] * TRICK.slot, 0, lean[i], z[i]), (t - TRICK.dealAt) / TRICK.deal, z[i]);
  }
  const swaps = trickSwaps(stop);
  for (let m = 0; m < swaps; m++) {
    const begin = TRICK.swapAt + m * TRICK.swapEvery;
    if (t < begin) break;
    const from = slot[DISH];
    const to = TRICK_TO[m % 3];
    const other = slot[0] === to ? 0 : 1;
    const idle = 1 - other;
    // Decided before the move: the dish card over, the other under, the third between.
    z[DISH] = 30;
    z[other] = 10;
    z[idle] = 20;
    if (t < begin + TRICK.swap) {
      const u = (t - begin) / TRICK.swap;
      const mid = ((from + to) / 2) * TRICK.slot;
      if (i === DISH) {
        return arc(pose(from * TRICK.slot, 0, lean[i], 30), pose(mid, -TRICK.arc, to < from ? TRICK.tilt : -TRICK.tilt, 30),
          pose(to * TRICK.slot, 0, 0, 30), u, 30);
      }
      if (i === other) {
        return arc(pose(to * TRICK.slot, 0, lean[i], 10), pose(mid, TRICK.under, 0, 10), pose(from * TRICK.slot, 0, 0, 10), u, 10);
      }
      return pose(slot[i] * TRICK.slot, 0, lean[i], 20);
    }
    slot[other] = from;
    slot[DISH] = to;
    lean[other] = 0;
    lean[DISH] = 0;
  }
  return pose(slot[i] * TRICK.slot, 0, lean[i], z[i]);
}

/** The five sparkles around the dish card (offsets from its centre), and when each pops after the beat starts (ms). */
const SPARKS = [[-39, -79, 0], [42, -86, 60], [45, 59, 120], [-35, 77, 40], [3, -97, 100]];

/**
 * The marks drawn over a loader's deck: the trick's sparkles, "Oops." (thrown
 * too hard, its text from the copy), the card trick's puff and sparkles. Each is a
 * line of text `size` pt tall, turning about its centre (or its foot, left).
 */
export interface Mark { text: '✦' | '💨' | 'oops'; size: number; color: string; bold?: boolean; foot?: boolean }
const SPARK: Mark = { text: '✦', size: 18, color: '#C24E33' };
export const MARKS: Record<LoaderKind, Mark[]> = {
  cut: [], spin: [], cascade: [],
  trick: [SPARK, SPARK, SPARK, SPARK, SPARK],
  fail: [{ text: 'oops', size: 17, color: '#B4432A', bold: true, foot: true }],
  cardTrick: [{ text: '💨', size: 24, color: '#C24E33' }, SPARK, { text: '✦', size: 14, color: '#D99A1E' }, { text: '✦', size: 14, color: '#6F7FD6' }],
};

/** Thrown too hard's and the card trick's marks: top left (from the deck's centre), then when each starts, pops, settles, starts going and is gone (ms after the tap). */
const POPS: Partial<Record<LoaderKind, number[][]>> = {
  fail: [[67, 148, 1870, 1946, 1999, 2371, 2447]],
  cardTrick: [[40, -84, 3150, 3300, 3400, 3450, 3650], [-76, -96, 3200, 3350, 3450, 3700, 3900],
    [60, -84, 3280, 3430, 3530, 3750, 3950], [-72, 59, 3360, 3510, 3610, 3800, 4000]],
};

/** Mark `k` of loader `kind` at `t`: its top left (from the deck's centre), scale, turn and opacity (0: not showing). */
export function markAt(kind: LoaderKind, k: number, t: number, stop: number | null): { x: number; y: number; s: number; r: number; o: number } {
  'worklet';
  const none = { x: 0, y: 0, s: 0, r: 0, o: 0 };
  if (kind === 'trick') {
    // Round the dish card, in the beat before the reveal.
    if (stop === null) return none;
    const [dx, dy, delay] = SPARKS[k];
    const u = t - (stop - TRICK.beat) - delay;
    if (u < 0 || u > 340) return none;
    const dish = trickPose(DISH, stop, stop);
    const s = u < 160 ? 1.15 * (u / 160) : 1.15 * (1 - (u - 160) / 180);
    return { x: dish.x + dx - 9, y: dish.y + dy - 9, s, r: u < 160 ? 45 * (u / 160) : 45 + 45 * ((u - 160) / 180), o: 1 };
  }
  const pops = POPS[kind];
  if (!pops) return none;
  const [x, y, from, pop, settle, fade, gone] = pops[k];
  // "Oops." stays tilted and grows from 0.6; the others grow from 0.3 and drift up 8 pt as they go.
  const fail = kind === 'fail';
  const r = fail ? -6 : 0;
  const low = fail ? 0.6 : 0.3;
  const drift = fail ? 0 : 8;
  if (t < from || t >= gone) return none;
  if (t < pop) {
    const u = (t - from) / (pop - from);
    return { x, y, s: low + (1.15 - low) * u, r, o: u };
  }
  if (t < settle) return { x, y, s: 1.15 - 0.15 * ((t - pop) / (settle - pop)), r, o: 1 };
  if (t < fade) return { x, y, s: 1, r, o: 1 };
  const u = (t - fade) / (gone - fade);
  return { x, y: y - drift * u, s: 1, r, o: 1 - u };
}

/**
 * Card `i` of loader `kind`, `t` ms after the tap. Once the reveal's moment is
 * decided (`stop`, ms after the tap), the deck holds still there.
 */
export function cardPose(kind: LoaderKind, i: number, t: number, stop: number | null): Pose {
  'worklet';
  const at = stop === null ? t : Math.min(t, stop);
  if (kind === 'cut') return cutPose(i, at);
  if (kind === 'spin') return spinPose(i, at);
  if (kind === 'cascade') return cascadePose(i, at);
  if (kind === 'fail') return failPose(i, at);
  if (kind === 'cardTrick') return cardTrickPose(i, at);
  return trickPose(i, at, stop);
}

/**
 * When the reveal may start, the deck being ready `elapsed` ms after the tap:
 * the loader's next natural break, never mid-move, and not before its
 * minimum. Cut & mix: a shuffle's end (one shuffle at least); thrown too
 * hard: a clean shuffle's end. The card trick: its script's end, else the
 * settled stack, else a Cut & mix shuffle's end. Deal & spin: a
 * landing. Cascade: a pass's end. The trick: the sparkle beat after its last
 * swap, four at least, one more each 0.58 s late (decided before the next
 * swap would start).
 */
export function revealAt(kind: LoaderKind, elapsed: number): number {
  // Thrown too hard: the end of a clean shuffle, after the one that goes wrong.
  if (kind === 'fail') return FAIL.clean + Math.max(1, Math.ceil((elapsed - FAIL.clean) / CUT.period)) * CUT.period;
  // The card trick: its script's end, or once settled into a stack, or the end of a Cut & mix shuffle.
  if (kind === 'cardTrick') {
    if (elapsed <= CARD_TRICK.rest) return CARD_TRICK.rest;
    return CARD_TRICK_LOOP + Math.max(0, Math.ceil((elapsed - CARD_TRICK_LOOP) / CUT.period)) * CUT.period;
  }
  if (kind === 'cut') return CUT.start + Math.max(1, Math.ceil((elapsed - CUT.start) / CUT.period)) * CUT.period;
  if (kind === 'cascade') {
    const end = CASCADE.start + PASS - CASCADE.pause;
    return end + Math.max(0, Math.ceil((elapsed - end) / PASS)) * PASS;
  }
  if (kind === 'spin') {
    for (let k = 0; ; k++) {
      for (let j = 0; j < SPIN.deals; j++) {
        const landing = SPIN.start + k * SPIN.round + j * SPIN.every + SPIN.fly;
        if (landing >= elapsed) return landing;
      }
    }
  }
  // The trick: swap n+1 would start at swapAt + n × swapEvery; decided a little ahead of it.
  const n = Math.max(TRICK.swaps, Math.ceil((elapsed + 80 - TRICK.swapAt) / TRICK.swapEvery));
  return TRICK.swapAt + (n - 1) * TRICK.swapEvery + TRICK.swap + TRICK.sparkGap + TRICK.beat;
}

/** A card of the deck at the reveal: its colour, place (centre, from the deck's), size and pose. */
export interface DealtCard { color: string; x: number; y: number; r: number; width: number; height: number; radius: number; z: number }

/** The deck at `at` ms after the tap: every card, the one on top (the hero, which flips into the first card) last. */
export function deckAt(kind: LoaderKind, at: number): DealtCard[] {
  const spec = LOADERS[kind];
  return spec.colors.map((color, i) => {
    const p = cardPose(kind, i, at, at);
    // A card turning about its foot (cut) has its centre moved by its tilt; small enough to leave.
    return { color, x: p.x, y: p.y, r: ((p.r % 360) + 540) % 360 - 180, width: spec.width, height: spec.height, radius: spec.radius, z: p.z };
  }).sort((a, b) => a.z - b.z);
}

/**
 * How often each loader plays. Deal & spin and Cascade are off for now
 * (built, but never picked): put a share here to bring one back.
 */
export const LOADER_ODDS: Record<LoaderKind, number> = { cut: 0.5, trick: 0.225, cardTrick: 0.225, fail: 0.05, spin: 0, cascade: 0 };

/**
 * Which loader plays, by LOADER_ODDS. Thrown too hard never plays for someone's first deck (a
 * loader that goes wrong isn't a first impression). A share left out goes to
 * the rest.
 */
export function pickLoader(firstDeck = false, random: () => number = Math.random): LoaderKind {
  const kinds = (Object.keys(LOADER_ODDS) as LoaderKind[])
    .filter((k) => LOADER_ODDS[k] > 0 && (!firstDeck || k !== 'fail'));
  if (kinds.length === 0) return 'cut';
  const total = kinds.reduce((sum, k) => sum + LOADER_ODDS[k], 0);
  let roll = random() * total;
  for (const k of kinds) {
    roll -= LOADER_ODDS[k];
    if (roll < 0) return k;
  }
  return kinds[kinds.length - 1];
}

/**
 * The way in: the loader opens over Ce soir (its paper fades in over the
 * screen), and the cards start on the deal card's three fanned cards and
 * gather into the deck, in place of the deck's rise. Without the fan on
 * screen (a dinner changed from its card), the deck rises as before.
 */
export const GATHER = {
  /** The fan gathering into the deck: as long as the rise it replaces. */
  duration: 450,
  /** The cards fade in over the fan's art, early in the gather. */
  backsIn: 140,
  /** The loader's paper, header and copy fade in over Ce soir. */
  backdrop: 260,
  /** A deal that failed: the loader fades out, back to Ce soir. */
  out: 250,
};

/** A card of the deal card's fan, where it was at the tap: centre (window coordinates), height, rotation (deg). */
export interface FanPose { cx: number; cy: number; height: number; rotate: number }

/**
 * The fan's three cards (left, right, front) in the art panel whose box is
 * `art` (window coordinates): the cards are min(190, 72 % of the panel) tall,
 * centred, and spread by their height (web .deal-hero .fan, the native DealArt).
 */
export function fanPoses(art: { x: number; y: number; width: number; height: number }): FanPose[] {
  const h = Math.min(190, art.height * 0.72);
  const cx = art.x + art.width / 2;
  const cy = art.y + art.height / 2;
  return [
    { cx: cx - h * 0.24, cy, height: h, rotate: -12 },
    { cx: cx + h * 0.24, cy: cy - h * 0.04, height: h, rotate: 9 },
    { cx, cy: cy + h * 0.03, height: h, rotate: -2 },
  ];
}

/**
 * Where card `i` starts, from the deck's centre (`deck`, window coordinates):
 * the top card on the fan's front one, the next on the right one, the rest on
 * the left one.
 */
export function gatherStart(kind: LoaderKind, fan: FanPose[], deck: { x: number; y: number }, i: number) {
  const spec = LOADERS[kind];
  const rank = spec.count - 1 - i;
  const p = fan[rank === 0 ? 2 : rank === 1 ? 1 : 0];
  return { x: p.cx - deck.x, y: p.cy - deck.y, r: p.rotate, s: p.height / spec.height };
}

/** Which copy line shows `elapsed` ms after the tap: -1 none yet, then 0, 1, 2. */
/**
 * When each copy line shows (ms after the tap): the card trick's four are scripted to its motion, then
 * "Still shuffling…" as it goes on into Cut & mix (and holds).
 */
export function copyTimes(kind: LoaderKind): readonly number[] {
  return kind === 'cardTrick' ? CARD_TRICK_COPY : DEAL.copyAt;
}
const CARD_TRICK_COPY = [300, 1600, 3200, 4000, CARD_TRICK_LOOP] as const;

/** Which copy line shows `elapsed` ms after the tap: -1 none yet, then 0, 1, … */
export function copyStep(elapsed: number, times: readonly number[] = DEAL.copyAt): number {
  return times.reduce((step, at, k) => (elapsed >= at ? k : step), -1);
}

/** The loader's lines, worded for the evening and the table being dealt for. */
export function useDealCopy(evening: { tonight: boolean; tomorrow: boolean; weekday: string }, eating: number): string[] {
  const { t, list } = useI18n();
  const who = list('deal.who');
  const n = Math.max(1, eating);
  const whom = n <= who.length ? who[n - 1] : t('deal.whoMany', { n });
  return [
    evening.tonight ? t('deal.shuffleTonight') : evening.tomorrow ? t('deal.shuffleTomorrow') : t('deal.shuffleOn', { day: evening.weekday }),
    t('deal.dealing', { n: DECK_SIZE, who: whom }),
    t('deal.still'),
  ];
}

// Decks just dealt here, for their Swipe screen to open on the reveal. Read
// without taking (a screen can render twice); they go stale after a few seconds.
const dealt = new Map<string, { at: number; deck: DealtCard[] | null; kind: LoaderKind }>();
const FRESH_MS = 5000;

/** Marks the deck `id` as just dealt here by loader `kind`, revealed from its `deck` (deckAt; null: a calm fade). */
export function markDealt(id: string, deck: DealtCard[] | null, kind: LoaderKind) {
  dealt.set(id, { at: Date.now(), deck, kind });
}

/** The loader that dealt the deck `id` here (the reveal's overline is its own). */
export function dealtKind(id: string | null | undefined): LoaderKind | null {
  return (id && dealt.get(id)?.kind) || null;
}

/** The deck `id` was dealt here a moment ago: its Swipe screen opens on the reveal. */
export function freshlyDealt(id: string | null | undefined): boolean {
  const d = id ? dealt.get(id) : undefined;
  return d !== undefined && Date.now() - d.at < FRESH_MS;
}

/**
 * The loader's deck as the reveal started, for a deck just dealt here: its
 * cards in stacking order, the hero (which flips into the first card) last.
 * Null with reduced motion, or when unknown: the hero then grows from a
 * terracotta card at the deck's centre.
 */
export function dealtDeck(id: string | null | undefined): DealtCard[] | null {
  return (id && dealt.get(id)?.deck) || null;
}

/** The hero card of a deck just dealt here (or a terracotta card in the deck's centre). */
export function dealtHero(id: string | null | undefined): DealtCard {
  const deck = dealtDeck(id);
  return deck?.[deck.length - 1]
    ?? { color: DECK_COLORS[0], x: 0, y: 0, r: 0, width: DECK_CARD.width, height: DECK_CARD.height, radius: DECK_CARD.radius, z: 0 };
}

/** The card a dealt deck's Swipe screen opens on (as swipeQueue orders them: a partner's must-haves first). */
export function firstCard(data: DeckData) {
  const swiped = new Set(data.mySwipes.map((s) => s.recipe_id));
  const left = data.cards.filter((c) => !swiped.has(c.recipe_id));
  return left.find((c) => data.partnerMusts.has(c.recipe_id)) ?? left[0] ?? null;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));

export interface DealPace {
  /** Shown while dealing, and for a moment after, while the Swipe screen takes over. */
  holding: boolean;
  /** The reveal's moment, once decided (ms after begin()): the loader's deck holds still there. */
  stopAt: number | null;
  /** The loader is on screen, playing `kind`: its clock counts from now. */
  begin: (kind: LoaderKind) => void;
  /**
   * deal-deck answered (a deck id, or null when it failed). With a deck: loads
   * it and its first photo, so the Swipe screen opens on the real card, and
   * marks it for the reveal. Resolves at the loader's next natural break: the
   * moment to go to the deck, or to fade back to Ce soir with the error.
   */
  settle: (deckId: string | null) => Promise<void>;
}

/**
 * Paces the loader. `preloadPhoto` fetches a photo (the app's own way) and
 * resolves once it can be drawn; `reduced` is reduced motion, where the deck
 * sits still and the reveal comes as soon as the deck is ready.
 */
export function useDealPace(preloadPhoto: (path: string | null) => Promise<void>, reduced: boolean): DealPace {
  const { userId, household } = useSession();
  const started = useRef<{ at: number; kind: LoaderKind } | null>(null);
  const [holding, setHolding] = useState(false);
  const [stopAt, setStopAt] = useState<number | null>(null);

  const begin = useCallback((kind: LoaderKind) => {
    started.current = { at: now(), kind };
    setStopAt(null);
  }, []);

  const settle = useCallback(async (deckId: string | null) => {
    const { at: t0, kind } = started.current ?? { at: now(), kind: 'cut' as LoaderKind };
    if (deckId) {
      try {
        const data = await loadDeck(deckId, userId!);
        rememberLive(`deck:${deckId}`, data);
        const top = firstCard(data);
        // The "at home" line on the card, and the photo: the flip never shows an empty card.
        await Promise.all([
          loadCardDetails(data, household!.id).then((d) => rememberLive(`deck-details:${deckId}`, d)).catch(() => undefined),
          Promise.race([preloadPhoto(top?.recipe.image_path ?? null).catch(() => undefined), wait(DEAL.photoWait)]),
        ]);
      } catch {
        // The deck screen loads it again, behind its own spinner.
      }
    }
    const stop = reduced ? null : revealAt(kind, now() - t0);
    if (stop !== null) {
      setStopAt(stop);
      await wait(t0 + stop - now());
    }
    started.current = null;
    if (deckId) {
      markDealt(deckId, stop === null ? null : deckAt(kind, stop), kind);
      // Held on screen until the deck's screen is up (the native app keeps Ce soir mounted underneath).
      setHolding(true);
      setTimeout(() => setHolding(false), 1200);
    }
  }, [userId, household, preloadPhoto, reduced]);

  return { holding, stopAt, begin, settle };
}
