// "Deal the deck": the loader that plays between tapping Deal on Ce soir and
// the first Swipe card (design handoff "Deal the deck: the four loading
// animations"). One of four plays on each tap:
//   A · cut      Cut & mix: the deck splits in two halves, which fall back alternately onto a new pile.
//   B · spin     Deal & spin: cards fly one by one from the deck, spinning flat, onto a pile.
//   C · cascade  Cascade: the cards arc over from one pile to the other, a pass each way.
//   D · trick    Magic trick: the top card shows a dish, then three cards trade places (shell game).
// Cut & mix plays half the time; the rest share the other half (the handoff
// has them even). The trick's card shows the deal card's front illustration.
// A card only changes layer while it overlaps nothing it would cross: arcs go
// over and slides go under, decided before the move starts.
// Once the deck is ready, the reveal waits for the loader's next natural
// break (a shuffle's end, a landing, a pass's end, the trick's sparkle), then
// the card on top flips and grows into the Swipe screen's first card.
// Shared by both apps: the timing, every card's pose at any moment (pure
// functions, also run as worklets on the native UI thread), the copy, and the
// pacing. Each app draws it (web screens/deck/DealLoader.tsx, the native
// app's features/tonight/DealLoader.tsx).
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

/** A card back's drawing (pt): its inner rule, the white disc and the bowl on it. Size and corners are each loader's. */
export const DECK_CARD = { width: 120, height: 160, radius: 15, inset: 7, innerRadius: 11, disc: 38, icon: 20 };
/** The deck's centre sits this much lower than the middle of the Swipe card's area (392 vs 376 on the 390 × 844 reference). */
export const DECK_DROP = 16;
/** Copy line: this far below the bottom of a 160 pt card centred on the deck; the dots 32 pt under it. */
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

export type LoaderKind = 'cut' | 'spin' | 'cascade' | 'trick';

/** Each loader's deck: how many cards, their size and corners, their colours (card 0 at the bottom), and where they turn. */
export const LOADERS: Record<LoaderKind, { count: number; width: number; height: number; radius: number; colors: string[]; origin: 'bottom' | 'centre' }> = {
  // Smaller, so its two halves fit side by side.
  cut: { count: 6, width: 100, height: 134, radius: 13, colors: DECK_COLORS, origin: 'bottom' },
  spin: { count: 6, width: 120, height: 160, radius: 15, colors: DECK_COLORS, origin: 'centre' },
  cascade: { count: 6, width: 120, height: 160, radius: 15, colors: DECK_COLORS, origin: 'centre' },
  // Sage, blue, and the dish card on top in terracotta.
  trick: { count: 3, width: 120, height: 160, radius: 15, colors: ['#5E8B6A', '#6F7FD6', '#C24E33'], origin: 'centre' },
};

/** The trick's dish card (it shows the first dish, and is the one revealed). */
export const DISH = 2;

/**
 * A card at a moment: offset from the deck's centre (pt), rotation (deg),
 * scale, turn about its upright axis (deg: 180 shows its face), stacking.
 */
export interface Pose { x: number; y: number; r: number; s: number; ry: number; z: number }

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

function pose(x: number, y: number, r: number, z: number, s = 1, ry = 0): Pose {
  'worklet';
  return { x, y, r, s, ry, z };
}

/** From `a` to `b`, `u` of the way (0..1) along a card move's easing; stacked at `z`. */
function move(a: Pose, b: Pose, u: number, z: number): Pose {
  'worklet';
  const e = cubic(EASE.move, Math.min(1, Math.max(0, u)));
  return {
    x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, r: a.r + (b.r - a.r) * e,
    s: a.s + (b.s - a.s) * e, ry: a.ry + (b.ry - a.ry) * e, z,
  };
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

function cutPose(i: number, t: number): Pose {
  'worklet';
  const k = t < CUT.start ? 0 : Math.floor((t - CUT.start) / CUT.period);
  let order = [0, 1, 2, 3, 4, 5];
  for (let n = 0; n < k; n++) order = CUT_DROPS.map((p) => order[p]);
  const at = order.indexOf(i);
  const rest = pose(0, -STEP * at, 0, 10 + at);
  const u = t - CUT.start - k * CUT.period;
  if (t < CUT.start) return rest;
  const left = at >= 3;
  const h = left ? at - 3 : at;
  const half = pose(left ? -CUT.x : CUT.x, -CUT.lift - STEP * h, left ? -CUT.tilt : CUT.tilt, 10 + at);
  const j = CUT_DROPS.indexOf(at);
  const fall = CUT.dropAt + j * CUT.dropEvery;
  if (u < fall) return move(rest, half, u / CUT.cut, 10 + at);
  return move(half, pose(0, -STEP * j, 0, 30 + j), (u - fall) / CUT.drop, 30 + j);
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
// again; three cards go to x −126, 0, +126, the dish card in the middle; then
// pairs trade places, the dish card always arcing over (72 pt up, ±6°) and the
// other sliding under (14 pt down). Four swaps at least, more while the deck
// isn't ready; then five sparkles around the dish card, and it's revealed.
export const TRICK = {
  start: 500, lift: 350, show: 450, back: 300, up: 44,
  dealAt: 1700, deal: 450, slot: 126, lean: 2,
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
const SPARKS = [[-46, -94, 0], [50, -102, 60], [54, 70, 120], [-42, 92, 40], [4, -116, 100]];

/** Sparkle `k` of the trick at `t`: where (from the deck's centre), its scale and turn; scale 0 when not showing. */
export function sparkle(k: number, t: number, stop: number | null): { x: number; y: number; s: number; r: number } {
  'worklet';
  const none = { x: 0, y: 0, s: 0, r: 0 };
  if (stop === null) return none;
  const [dx, dy, delay] = SPARKS[k];
  const u = t - (stop - TRICK.beat) - delay;
  if (u < 0 || u > 340) return none;
  const dish = trickPose(DISH, stop, stop);
  const s = u < 160 ? 1.15 * (u / 160) : 1.15 * (1 - (u - 160) / 180);
  return { x: dish.x + dx, y: dish.y + dy, s, r: u < 160 ? 45 * (u / 160) : 45 + 45 * ((u - 160) / 180) };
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
  return trickPose(i, at, stop);
}

/**
 * When the reveal may start, the deck being ready `elapsed` ms after the tap:
 * the loader's next natural break, never mid-move, and not before its
 * minimum. Cut & mix: a shuffle's end (one shuffle at least). Deal & spin: a
 * landing. Cascade: a pass's end. The trick: the sparkle beat after its last
 * swap, four at least, one more each 0.58 s late (decided before the next
 * swap would start).
 */
export function revealAt(kind: LoaderKind, elapsed: number): number {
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

/** Which loader plays: Cut & mix half the time, the others share the rest; never the same one of those twice in a row. The trick needs a dish to show (`dishKnown`). */
let lastPicked: LoaderKind | null = null;
const LAST_KEY = 'dineamite.dealLoader';
export function pickLoader(dishKnown: boolean, random: () => number = Math.random): LoaderKind {
  try {
    if (lastPicked === null && typeof localStorage !== 'undefined') lastPicked = localStorage.getItem(LAST_KEY) as LoaderKind | null;
  } catch { /* private mode: just this session */ }
  let kind: LoaderKind = 'cut';
  if (random() >= 0.5) {
    const others: LoaderKind[] = dishKnown ? ['spin', 'cascade', 'trick'] : ['spin', 'cascade'];
    const pool = others.filter((k) => k !== lastPicked);
    kind = pool[Math.floor(random() * pool.length) % pool.length];
  }
  lastPicked = kind;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LAST_KEY, kind);
  } catch { /* as above */ }
  return kind;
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
export function copyStep(elapsed: number): number {
  return DEAL.copyAt.reduce((step, at, k) => (elapsed >= at ? k : step), -1);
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
const dealt = new Map<string, { at: number; deck: DealtCard[] | null }>();
const FRESH_MS = 5000;

/** Marks the deck `id` as just dealt here, revealed from the loader's `deck` (deckAt; null: a calm fade). */
export function markDealt(id: string, deck: DealtCard[] | null) {
  dealt.set(id, { at: Date.now(), deck });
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
      markDealt(deckId, stop === null ? null : deckAt(kind, stop));
      // Held on screen until the deck's screen is up (the native app keeps Ce soir mounted underneath).
      setHolding(true);
      setTimeout(() => setHolding(false), 1200);
    }
  }, [userId, household, preloadPhoto, reduced]);

  return { holding, stopAt, begin, settle };
}
