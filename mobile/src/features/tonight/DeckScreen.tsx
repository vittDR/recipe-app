// One route for the whole deck (web/src/screens/deck/Deck.tsx): shows
// whichever step the deck is at. It lives among the tabs, so the tab bar
// stays while swiping; the match and no-match moments cover it.
import { useEffect } from 'react';
import { View } from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { todayIn, useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { loadDeck, type DeckData } from '@web/lib/deckData.ts';
import { eveningPath } from '@web/lib/plan.ts';
import { Screen, Spinner } from '@/components/ui.tsx';
import { useTheme } from '@/theme/index.tsx';
import { Notice } from './DeckSettings.tsx';
import { MatchView, NoMatchView } from './Moments.tsx';
import { SwipeView } from './Swipe.tsx';

export function DeckScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = typeof params.id === 'string' ? params.id : null;
  const { userId, household } = useSession();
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
  // Back to Ce soir on this deck's evening.
  const home = deck ? eveningPath(deck.for_date, todayIn(household!.timezone)) : '/';
  const mine = data?.progress.find((p) => p.user_id === userId);
  const swiping = !!deck && deck.who_eating.includes(userId!) && !mine?.finished_at && data!.mySwipes.length < data!.cards.length;
  // Closed, or done swiping (Ce soir shows the wait: who's still swiping, your yeses, the nudge).
  const leave = !!deck && focused && (deck.status === 'closed' || (deck.status === 'open' && !swiping));
  useEffect(() => {
    if (leave) router.navigate(home);
  }, [leave, home, router]);

  if (!data) {
    if (loading || !error) return <Screen back="/" tabs><Spinner /></Screen>;
    return <Screen back="/" tabs><Notice>{t('app.error')}</Notice></Screen>;
  }
  if (deck!.status === 'matched') return <><View style={{ flex: 1, backgroundColor: c.paper }} /><MatchView data={data} visible={focused} /></>;
  if (deck!.status === 'no_match') return <><View style={{ flex: 1, backgroundColor: c.paper }} /><NoMatchView data={data} visible={focused} /></>;
  if (!swiping) return <View style={{ flex: 1, backgroundColor: c.paper }} />;
  return <SwipeView key={deck!.id} data={data} onDone={reload} />;
}
