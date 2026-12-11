// "Deal the deck": the loader that plays between tapping Deal on Ce soir and
// the first Swipe card (design handoff "Tonight · Deal the deck · loading v4").
// A deck of six card backs enters, riffles every 1.4 s while deal-deck works,
// and once the deck is ready its top card grows and flips into the Swipe
// screen's first card. Shared by both apps: the timing, the riffle's
// keyframes, the copy, and the pacing that holds the reveal for the end of a
// riffle. Each app draws it (web screens/deck/DealLoader.tsx with CSS, the
// native app's features/tonight/DealLoader.tsx with Reanimated).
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
  /** The first riffle starts this long after the tap. */
  firstRiffle: 500,
  /** One riffle, its last ~0.3 s a rest. */
  riffle: 1400,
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

/** The deck at rest, and the Swipe card it becomes (pt, on the 390 × 844 reference screen). */
export const DECK_CARD = { width: 164, height: 220, radius: 18, stackStep: 1.6, count: 6 };
/** The deck sits this much lower than the middle of the Swipe card's area (centre y 402 vs 376 on the reference). */
export const DECK_DROP = 26;
/** Copy line: this far below the deck; the dots under it. */
export const COPY_GAP = 44;

/** Easing curves, as cubic-bezier control points. */
export const EASE = {
  riffle: [0.65, 0, 0.35, 1],
  grow: [0.3, 0.7, 0.2, 1],
  flip: [0.4, 0, 0.2, 1],
} as const;

/** One keyframe of a card's riffle: at (0..1 of the riffle), offset (pt), rotation (deg), stacking. */
export interface RiffleFrame { at: number; x: number; y: number; r: number; z: number }

/**
 * Each card's riffle, bottom card first (prototype.html's rf0–rf5). Cards 0–2
 * are the left half, 3–5 the right; the halves drift apart (0–34 %), then
 * drop back in one at a time, alternating sides (landing order 3, 0, 4, 1,
 * 5, 2, one every 5.5 %), each taking its new place in the stack just before
 * it lands, so the halves interleave. 77.5–100 %: the deck rests.
 */
export const RIFFLE: RiffleFrame[][] = [
  [f(0, 0, 0, 0, 10), f(0.34, -50, -4, -4, 3), f(0.455, -47.5, -6, -3.8, 11), f(0.555, 0, -1.6, 0, 11), f(1, 0, -1.6, 0, 11)],
  [f(0, 0, -1.6, 0, 11), f(0.34, -62, -9, -7.5, 2), f(0.565, -58.9, -11, -7.1, 13), f(0.665, 0, -4.8, 0, 13), f(1, 0, -4.8, 0, 13)],
  [f(0, 0, -3.2, 0, 12), f(0.34, -74, -14, -11, 1), f(0.675, -70.3, -16, -10.4, 15), f(0.775, 0, -8, 0, 15), f(1, 0, -8, 0, 15)],
  [f(0, 0, -4.8, 0, 13), f(0.34, 50, -4, 4, 3), f(0.4, 47.5, -6, 3.8, 10), f(0.5, 0, 0, 0, 10), f(1, 0, 0, 0, 10)],
  [f(0, 0, -6.4, 0, 14), f(0.34, 62, -9, 7.5, 2), f(0.51, 58.9, -11, 7.1, 12), f(0.61, 0, -3.2, 0, 12), f(1, 0, -3.2, 0, 12)],
  [f(0, 0, -8, 0, 15), f(0.34, 74, -14, 11, 1), f(0.62, 70.3, -16, 10.4, 14), f(0.72, 0, -6.4, 0, 14), f(1, 0, -6.4, 0, 14)],
];

/**
 * The way in: the loader opens over Ce soir (its paper fades in over the
 * screen), and the six backs start on the deal card's three fanned cards and
 * gather into the deck, in place of the deck's rise. Without the fan on
 * screen (a dinner changed from its card), the deck rises as before.
 */
export const GATHER = {
  /** The fan gathering into the deck: as long as the rise it replaces, so the riffle starts on time. */
  duration: 450,
  /** The backs fade in over the fan's art, early in the gather. */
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

/** Which fan card each back gathers from, bottom card first: the left, the right, and the front one on top. */
const FROM_FAN = [0, 0, 1, 1, 2, 2];

/** Where back `i` starts, relative to its place in the deck at rest (centre `deck`, window coordinates). */
export function gatherStart(fan: FanPose[], deck: { x: number; y: number }, i: number) {
  const p = fan[FROM_FAN[i]];
  return { x: p.cx - deck.x, y: p.cy - deck.y, r: p.rotate, s: p.height / DECK_CARD.height };
}

function f(at: number, x: number, y: number, r: number, z: number): RiffleFrame {
  return { at, x, y, r, z };
}

/**
 * When the reveal may start, `elapsed` ms after the tap: the end of the
 * riffle under way, and never before the first riffle has played (so about
 * 1.9 s at the soonest, and at most one riffle after the deck is ready).
 */
export function nextRest(elapsed: number): number {
  const k = Math.max(1, Math.ceil((elapsed - DEAL.firstRiffle) / DEAL.riffle));
  return DEAL.firstRiffle + k * DEAL.riffle;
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
const dealt = new Map<string, number>();
const FRESH_MS = 5000;

/** The deck `id` was dealt here a moment ago: its Swipe screen opens on the reveal. */
export function freshlyDealt(id: string | null | undefined): boolean {
  const at = id ? dealt.get(id) : undefined;
  return at !== undefined && Date.now() - at < FRESH_MS;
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
  /** The loader is on screen: the riffles count from now. */
  begin: () => void;
  /**
   * deal-deck answered (a deck id, or null when it failed). With a deck: loads
   * it and its first photo, so the Swipe screen opens on the real card, and
   * marks it for the reveal. Resolves at the end of the riffle under way: the
   * moment to go to the deck, or to fade back to Ce soir with the error.
   */
  settle: (deckId: string | null) => Promise<void>;
}

/**
 * Paces the loader. `preloadPhoto` fetches a photo (the app's own way) and
 * resolves once it can be drawn; `reduced` is reduced motion, where nothing
 * riffles and the reveal comes as soon as the deck is ready.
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
    if (!reduced) await wait(t0 + nextRest(now() - t0) - now());
    started.current = null;
    if (deckId) {
      dealt.set(deckId, Date.now());
      // Held on screen until the deck's screen is up (the native app keeps Ce soir mounted underneath).
      setHolding(true);
      setTimeout(() => setHolding(false), 1200);
    }
  }, [userId, household, preloadPhoto, reduced]);

  return { holding, begin, settle };
}
