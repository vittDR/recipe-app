// "Deal the deck": the loader that plays between tapping Deal on Ce soir and
// the first Swipe card (design handoff "Tonight · Deal the deck · loading v6").
// A small deck of four coloured cards shuffles calmly while deal-deck works:
// every 0.75 s the bottom card slides out to one side, comes back in front and
// lands on top, sides alternating. A card only changes layer while it is fully
// clear of the deck, so no card ever passes through another. Once the deck is
// ready, the top card grows and flips into the Swipe screen's first card.
// Shared by both apps: the timing, the shuffle's keyframes, the copy, and the
// pacing that holds the reveal for a card landing. Each app draws it (web
// screens/deck/DealLoader.tsx with CSS, the native app's
// features/tonight/DealLoader.tsx with Reanimated).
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
  /** The shuffle starts this long after the tap. */
  shuffleStart: 500,
  /** One move: a card slides clear, comes back in front and lands on top. */
  move: 750,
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
  /** Reduced motion: the Swipe card and buttons just fade in. */
  calmFade: 300,
  /** The longest the reveal waits for the first card's photo. */
  photoWait: 3000,
};

/** The deck's cards (pt, on the 390 × 844 reference screen); each rests `step` above the one below. */
export const DECK_CARD = { width: 120, height: 160, radius: 15, inset: 7, innerRadius: 11, disc: 38, icon: 20, step: 1.8, count: 4 };
/** The deck sits this much lower than the middle of the Swipe card's area (centre y 392 vs 376 on the reference). */
export const DECK_DROP = 16;
/** The top card sits this far above the deck's box: the reveal's hero card starts there. */
export const DECK_TOP = -(DECK_CARD.count - 1) * DECK_CARD.step;
/** Copy line: this far below the deck; the dots 32 pt under it. */
export const COPY_GAP = 44;

/**
 * The cards' colours, card 0 on top at the start. ⚠ Saffron and blue break the
 * design system (yellow is the star's, blue the partner's): to confirm with
 * design, or swap for tints of terracotta, sage and beige.
 */
export const DECK_COLORS = ['#C24E33', '#5E8B6A', '#D99A1E', '#6F7FD6'];

/** Easing curves, as cubic-bezier control points. */
export const EASE = {
  /** A card sliding out, clear of the deck. */
  out: [0.45, 0, 0.2, 1],
  /** …and back in front, onto the top. */
  back: [0.3, 0, 0.25, 1],
  grow: [0.3, 0.7, 0.2, 1],
  flip: [0.4, 0, 0.2, 1],
} as const;

/**
 * One keyframe of a card's cycle: at (0..1 of the cycle), offset (pt),
 * rotation (deg), stacking, and how the stretch from it to the next eases
 * (linear when not given; 'step' holds it, then jumps).
 */
export interface ShuffleFrame { at: number; x: number; y: number; r: number; z: number; ease?: 'out' | 'back' | 'step' }

/** One card's 3 s cycle (4 moves), side `s` (-1 left, 1 right), from prototype.html's rf0–rf3. */
function cycle(s: number): ShuffleFrame[] {
  const top = -3 * DECK_CARD.step;
  return [
    // From the bottom layer, out to the side, fully clear of the deck…
    { at: 0, x: 0, y: 0, r: 0, z: 16, ease: 'out' },
    { at: 0.125, x: 134 * s, y: -14, r: 5 * s, z: 16, ease: 'step' },
    // …to the top layer only while clear, then back in front onto the stack.
    { at: 0.12533, x: 134 * s, y: -14, r: 5 * s, z: 30, ease: 'back' },
    { at: 0.25, x: 0, y: top, r: 0, z: 30, ease: 'step' },
    // On top; each later landing pushes it down a slot (about 0.12 s).
    { at: 0.251, x: 0, y: top, r: 0, z: 20 },
    { at: 0.5, x: 0, y: top, r: 0, z: 20 },
    { at: 0.50033, x: 0, y: top, r: 0, z: 19 },
    { at: 0.54, x: 0, y: -2 * DECK_CARD.step, r: 0, z: 19 },
    { at: 0.75, x: 0, y: -2 * DECK_CARD.step, r: 0, z: 19 },
    { at: 0.75033, x: 0, y: -2 * DECK_CARD.step, r: 0, z: 18 },
    { at: 0.79, x: 0, y: -DECK_CARD.step, r: 0, z: 18 },
    { at: 1, x: 0, y: 0, r: 0, z: 17 },
  ];
}

/**
 * Where each card is in its cycle when the shuffle starts: card 0 has just
 * landed on top, card 3 is at the bottom and moves first. Cards land on top
 * in the order 3, 2, 1, 0, 3… (after card 0, on top at the start).
 */
const PHASE = [0.25, 0.5, 0.75, 0];
const SIDE = [-1, 1, -1, 1];

/** Card `i`'s keyframes, starting where it is when the shuffle starts (a whole cycle, 0 to 1). */
export const SHUFFLE: ShuffleFrame[][] = PHASE.map((phase, i) => {
  const frames = cycle(SIDE[i]);
  const from = frames.findIndex((k) => k.at === phase);
  if (phase === 0) return frames;
  // Turned round to start at `phase`; the cycle's own end (100 %, the same place as 0 %) drops out, and it ends where it starts.
  return [...frames.slice(from, -1).map((k) => ({ ...k, at: k.at - phase })),
    ...frames.slice(0, from).map((k) => ({ ...k, at: k.at + 1 - phase })), { ...frames[from], at: 1 }];
});

/** One whole cycle (ms): every card moves once. */
export const CYCLE = DEAL.move * DECK_CARD.count;

/**
 * When the reveal may start, `elapsed` ms after the tap: the next moment a
 * card lands on top, after at least one move (1.25 s at the soonest, and at
 * most one move after the deck is ready).
 */
export function nextRest(elapsed: number): number {
  const k = Math.max(1, Math.ceil((elapsed - DEAL.shuffleStart) / DEAL.move));
  return DEAL.shuffleStart + k * DEAL.move;
}

/** The colour of the card on top at `rest` ms after the tap (a landing, from nextRest()): the hero card's. */
export function topColorAt(rest: number): string {
  const k = Math.max(0, Math.round((rest - DEAL.shuffleStart) / DEAL.move));
  return DECK_COLORS[(DECK_CARD.count - (k % DECK_CARD.count)) % DECK_CARD.count];
}

/**
 * The way in: the loader opens over Ce soir (its paper fades in over the
 * screen), and the four cards start on the deal card's three fanned cards and
 * gather into the deck, in place of the deck's rise. Without the fan on
 * screen (a dinner changed from its card), the deck rises as before.
 */
export const GATHER = {
  /** The fan gathering into the deck: as long as the rise it replaces, so the shuffle starts on time. */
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

/** Which fan card each card gathers from: card 0 (on top) from the front one, then the right, the left, the left. */
const FROM_FAN = [2, 1, 0, 0];

/** Where card `i` starts, relative to its place in the deck at rest (centre `deck`, window coordinates). */
export function gatherStart(fan: FanPose[], deck: { x: number; y: number }, i: number) {
  const p = fan[FROM_FAN[i]];
  return { x: p.cx - deck.x, y: p.cy - deck.y, r: p.rotate, s: p.height / DECK_CARD.height };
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
const dealt = new Map<string, { at: number; color: string }>();
const FRESH_MS = 5000;

/** The deck `id` was dealt here a moment ago: its Swipe screen opens on the reveal. */
export function freshlyDealt(id: string | null | undefined): boolean {
  const d = id ? dealt.get(id) : undefined;
  return d !== undefined && Date.now() - d.at < FRESH_MS;
}

/** The colour of the card on top when a deck just dealt here was revealed: its hero card's back. */
export function dealtColor(id: string | null | undefined): string {
  return (id && dealt.get(id)?.color) || DECK_COLORS[0];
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
  /** The loader is on screen: the shuffle counts from now. */
  begin: () => void;
  /**
   * deal-deck answered (a deck id, or null when it failed). With a deck: loads
   * it and its first photo, so the Swipe screen opens on the real card, and
   * marks it for the reveal. Resolves when the next card lands on top: the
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
  const started = useRef<number | null>(null);
  const [holding, setHolding] = useState(false);

  const begin = useCallback(() => {
    started.current = now();
  }, []);

  const settle = useCallback(async (deckId: string | null) => {
    const t0 = started.current ?? now();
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
    const rest = reduced ? null : nextRest(now() - t0);
    if (rest !== null) await wait(t0 + rest - now());
    started.current = null;
    if (deckId) {
      dealt.set(deckId, { at: Date.now(), color: rest === null ? DECK_COLORS[0] : topColorAt(rest) });
      // Held on screen until the deck's screen is up (the native app keeps Ce soir mounted underneath).
      setHolding(true);
      setTimeout(() => setHolding(false), 1200);
    }
  }, [userId, household, preloadPhoto, reduced]);

  return { holding, begin, settle };
}
