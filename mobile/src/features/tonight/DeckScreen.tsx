// One route for the whole deck: shows
// whichever step the deck is at. It lives among the tabs, so the tab bar
// stays while swiping; the match and no-match moments cover it.
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, SlideInRight, SlideOutRight, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { loadDeck, type DeckData } from '@shared/lib/deckData.ts';
import { isMyDeck, picksOf } from '@shared/lib/picks.ts';
import { useEveningHome } from '@shared/lib/plan.ts';
import { Screen, Spinner } from '@/components/ui.tsx';
import { useTheme } from '@/theme/index.tsx';
import { Notice } from './DeckSettings.tsx';
import { MatchView, NoMatchView } from './Moments.tsx';
import { PicksView } from './Picks.tsx';
import { SwipeView } from './Swipe.tsx';
import { useStill } from '@/lib/motion.ts';

/** The picks slide over the deck and back, as screens do. */
const PICKS_MS = 280;

/** How long the swipe screen takes to draw back before the match comes in. */
const SWIPE_OUT_MS = 240;

/**
 * Around the swipe screen, always (so it isn't remounted): once `leaving`, it
 * draws back and fades, then `onGone`. Reduced motion: at once.
 */
function SwipeOut({ leaving, onGone, children }: { leaving: boolean; onGone: () => void; children: ReactNode }) {
  const still = useStill();
  const p = useSharedValue(0);
  useEffect(() => {
    if (!leaving) return;
    p.set(withTiming(1, { duration: SWIPE_OUT_MS, easing: Easing.bezier(0.4, 0, 1, 1) }));
    const timer = setTimeout(onGone, still ? 0 : SWIPE_OUT_MS);
    return () => clearTimeout(timer);
  }, [leaving, onGone, still, p]);
  const style = useAnimatedStyle(() => ({ opacity: 1 - p.get(), transform: [{ scale: 1 - 0.04 * p.get() }] }));
  return <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>;
}

export function DeckScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = typeof params.id === 'string' ? params.id : null;
  const { userId } = useSession();
  const { t } = useI18n();
  const { c } = useTheme();
  const router = useRouter();
  const focused = useIsFocused();
  const { data: loaded, loading, error, reload } = useLive<DeckData>(
    id ? `deck:${id}` : null,
    () => loadDeck(id!, userId!),
    [
      { table: 'decks', filter: `id=eq.${id}` },
      { table: 'deck_members', filter: `deck_id=eq.${id}` },
    ],
  );
  // Another deck's data (the one before a new deal) is not this one's.
  const data = loaded && loaded.deck.id === id ? loaded : null;

  const deck = data?.deck;
  // The step on screen. It follows the deck's, except that a match landing
  // while you swipe waits for the swipe screen to draw back (SwipeOut).
  const status = deck?.status;
  const [shown, setShown] = useState(status);
  const swipedIntoMatch = status === 'matched' && shown === 'open';
  if (status !== shown && !swipedIntoMatch) setShown(status);
  const [showMatch] = useState(() => () => setShown('matched'));
  // Back to Ce soir on this deck's evening.
  const home = useEveningHome(deck?.for_date);
  const mine = data?.progress.find((p) => p.user_id === userId);
  const swiping = !!deck && deck.who_eating.includes(userId!) && !mine?.finished_at && data!.mySwipes.length < data!.cards.length;
  // A deck for one: its picks, opened while swiping (that deck's id), or once every card is swiped until one is chosen.
  const still = useStill();
  const [picksFor, setPicksFor] = useState<string | null>(null);
  const [chosenIn, setChosenIn] = useState<string | null>(null);
  const mineAlone = !!deck && isMyDeck(deck, userId);
  const toChoose = mineAlone && deck!.status === 'open' && !swiping && picksOf(data!).length > 0;
  const picking = mineAlone && (toChoose
    || (picksFor === id && (deck!.status === 'open' || swipedIntoMatch))
    || (chosenIn === id && swipedIntoMatch));
  // Closed, or done swiping (Ce soir shows the wait: who's still swiping, your yeses, the nudge).
  const leave = !!deck && focused && (deck.status === 'closed' || (deck.status === 'open' && !swiping && !toChoose));
  useEffect(() => {
    if (leave) router.navigate(home);
  }, [leave, home, router]);

  if (!data) {
    if (loading || !error) return <Screen back="/" tabs><Spinner /></Screen>;
    return <Screen back="/" tabs><Notice>{t('app.error')}</Notice></Screen>;
  }
  if (deck!.status === 'matched' && !swipedIntoMatch) return <><View style={{ flex: 1, backgroundColor: c.paper }} /><MatchView data={data} visible={focused} /></>;
  if (deck!.status === 'no_match') return <><View style={{ flex: 1, backgroundColor: c.paper }} /><NoMatchView data={data} visible={focused} /></>;
  if (!swiping && !swipedIntoMatch && !toChoose) return <View style={{ flex: 1, backgroundColor: c.paper }} />;
  return (
    <SwipeOut leaving={swipedIntoMatch} onGone={showMatch}>
      <View style={{ flex: 1 }} accessibilityElementsHidden={picking} importantForAccessibility={picking ? 'no-hide-descendants' : 'auto'}>
        <SwipeView key={deck!.id} data={data} onDone={reload} covered={picking}
          onPicks={mineAlone ? () => setPicksFor(deck!.id) : undefined} />
      </View>
      {picking && (
        <Animated.View key={`picks-${deck!.id}`} style={StyleSheet.absoluteFill}
          entering={still ? FadeIn.duration(200) : SlideInRight.duration(PICKS_MS)} exiting={still ? FadeOut.duration(150) : SlideOutRight.duration(PICKS_MS)}>
          <PicksView data={data} onKeep={swiping ? () => setPicksFor(null) : undefined}
            onClose={() => (swiping ? setPicksFor(null) : router.navigate(home))}
            onPicked={async () => {
              setChosenIn(deck!.id);
              await reload();
            }} />
        </Animated.View>
      )}
    </SwipeOut>
  );
}
