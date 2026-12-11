import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { Screen, Spinner } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { todayIn, useLive } from '../../lib/hooks.ts';
import { eveningPath } from '../../lib/plan.ts';
import { useSession } from '../../lib/session.tsx';
import { loadDeck, type DeckData } from '../../lib/deckData.ts';
import { freshlyDealt } from '../../lib/dealLoader.ts';
import { withMotion } from '../../lib/navMotion.ts';
import { MatchView } from './Match.tsx';
import { SwipeView } from './Swipe.tsx';
import { NoMatchView } from './NoMatch.tsx';

/** One route for the whole deck: shows whichever step the deck is at. */
export function DeckScreen() {
  const { id } = useParams();
  const { userId, household } = useSession();
  const { t } = useI18n();
  // Just dealt on Ce soir: the Swipe screen opens on the deal loader's reveal.
  const [dealt] = useState(() => freshlyDealt(id));
  const { data, loading, reload } = useLive<DeckData>(
    id ? `deck:${id}` : null,
    () => loadDeck(id!, userId!),
    [
      { table: 'decks', filter: `id=eq.${id}` },
      { table: 'deck_members', filter: `deck_id=eq.${id}` },
    ],
  );
  // The step on screen. It follows the deck's, except that a match landing
  // while you swipe comes in as a view transition (app.css, data-nav="match"):
  // the swipe screen draws back and fades over the match moment.
  const status = data?.deck.status;
  const [shown, setShown] = useState(status);
  const swipedIntoMatch = status === 'matched' && shown === 'open';
  if (status !== shown && !swipedIntoMatch) setShown(status);
  useEffect(() => {
    if (swipedIntoMatch) withMotion(() => setShown('matched'), 'match');
  }, [swipedIntoMatch]);

  if (loading && !data) return <Screen back="/"><Spinner /></Screen>;
  if (!data) return <Screen back="/"><p className="notice">{t('app.error')}</p></Screen>;

  const { deck } = data;
  // Back to Ce soir on this deck's evening.
  const home = eveningPath(deck.for_date, todayIn(household!.timezone));
  if (deck.status === 'closed') return <Navigate to={home} replace />;
  // The match is in, its transition a frame away: the swipe screen stays until then.
  if (swipedIntoMatch) return <SwipeView data={data} onDone={reload} dealt={dealt} />;
  if (deck.status === 'matched') return <MatchView data={data} />;
  if (deck.status === 'no_match') return <NoMatchView data={data} />;

  const mine = data.progress.find((p) => p.user_id === userId);
  const swiping = deck.who_eating.includes(userId!) && !mine?.finished_at && data.mySwipes.length < data.cards.length;
  // Done swiping: Ce soir shows the wait (who's still swiping, your yeses, the nudge).
  return swiping ? <SwipeView data={data} onDone={reload} dealt={dealt} /> : <Navigate to={home} replace />;
}
