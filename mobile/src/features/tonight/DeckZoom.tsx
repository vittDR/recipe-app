// A running deck grows out of its card on Ce soir, and goes back into it.
// Tapping "Start / Continue swiping" fades Ce soir to paper around the deck
// card's front picture (DeckOpening, over Ce soir), then the deck opens with
// that picture in the same place and grows it into the top card (ZoomHero in
// Swipe.tsx). Closing the deck runs it backwards: the card shrinks back
// into its place, then Ce soir fades in around it. Reduced motion: neither.
import { useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import Animated, { FadeIn } from 'react-native-reanimated';
import { radius, useTheme } from '@/theme/index.tsx';

export const ZOOM = {
  /** Ce soir fading to paper around the card, before the deck opens. */
  fade: 160,
  /** The card growing into the top card. */
  grow: 440,
  /** When the header, the progress bar and the buttons rise in, during the grow. */
  riseAt: 220,
  /** When the stack's edge tucks in behind. */
  tuckAt: 260,
  /** The card going back into its place. */
  shrink: 320,
  /** The rest of the deck fading out as it does. */
  away: 160,
};

/** The deck card's front picture, where it is on screen (window points). */
export type ZoomCard = { x: number; y: number; width: number; height: number; rotate: number; src: string };

const cards = new Map<string, ZoomCard>();
let opening: string | null = null;

/** Ce soir: this deck is about to open from its card. */
export function openFromCard(deckId: string, card: ZoomCard) {
  cards.set(deckId, card);
  opening = deckId;
}

/** The deck: the card it's opening from, if it is. `take` once the grow has started. */
export function pendingOpening(deckId: string): ZoomCard | null {
  return opening === deckId ? cards.get(deckId) ?? null : null;
}
export function takeOpening(deckId: string) {
  if (opening === deckId) opening = null;
}

/** Where to shrink back to: the card it last opened from. */
export function cardOf(deckId: string): ZoomCard | null {
  return cards.get(deckId) ?? null;
}

let covered = false;
const watchers = new Set<() => void>();

/** Ce soir: something opens in front of it (the deal's loader, a deck growing out of its card), and of the tab bar. */
export function coverBar(on: boolean) {
  if (covered === on) return;
  covered = on;
  watchers.forEach((w) => w());
}
const watchBar = (w: () => void) => {
  watchers.add(w);
  return () => {
    watchers.delete(w);
  };
};
export const useBarCovered = () => useSyncExternalStore(watchBar, () => covered, () => false);

let switching: 'fade' | 'slide' | null = null;
let switchTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * For the switch back: Ce soir and the deck crossfade instead of the tabs'
 * shift, so the card stays where it is while Ce soir comes in around it.
 */
export function crossfadeNext() {
  switchNext('fade');
}

/**
 * For the next switch between Ce soir and a deck (its picks, or one with no card to go back into): they push each other
 * sideways like the app's other screens (in from the right, back out to the
 * right), the tab bar leaving and coming back with Ce soir. Reduced motion (`still`): a crossfade.
 */
export function slideNext(still: boolean) {
  switchNext(still ? 'fade' : 'slide');
}

function switchNext(how: 'fade' | 'slide') {
  switching = how;
  // One timer at a time: a second switch restarts it rather than ending its animation early.
  clearTimeout(switchTimer);
  switchTimer = setTimeout(() => {
    switching = null;
  }, 600);
}

/** How the tabs draw the switch under way, when it isn't their usual one. */
export const tabSwitch = () => switching;

/** The picture, at its place on screen: rounded, with the fan's shadow. */
export function ZoomArt({ card }: { card: ZoomCard }) {
  return (
    <View style={{
      position: 'absolute', left: card.x, top: card.y, width: card.width, height: card.height,
      borderRadius: radius.xl, boxShadow: '0 8px 20px rgba(0, 0, 0, 0.18)', transform: [{ rotate: `${card.rotate}deg` }],
    }}>
      <Image source={card.src} style={{ width: card.width, height: card.height, borderRadius: radius.xl }} contentFit="cover" />
    </View>
  );
}

/** Over Ce soir, for a moment: everything but the deck card's front picture fades to paper. */
export function DeckOpening({ card }: { card: ZoomCard }) {
  const { c } = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      <Animated.View entering={FadeIn.duration(ZOOM.fade)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.paper }} />
      <ZoomArt card={card} />
    </View>
  );
}
