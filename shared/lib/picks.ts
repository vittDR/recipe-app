// A deck for one ("just me", or a household of one): nobody to match with, so
// the cards liked in it are the person's picks and they choose dinner among
// them (pick_dinner()). The picks left over can be planned on other days, from
// that evening's page, for a week after it: they aren't brought up anywhere else. A shared deck's other
// matches (everyone's yes) are picks left over just the same; choosing one for
// the evening itself takes the others' yes (suggestions.ts). Platform-free.
import { useState } from 'react';
import { todayIn, useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { dateFormats, monthStart } from './dates.ts';
import { isLike, type LocalSwipes, mergeSwipes, orderPicks, ownDeckEnd, putOnDay } from './picksLogic.ts';
import { loadDinnersFrom, type PlannedDay } from './planDay.ts';
import type { DeckData } from './deckData.ts';
import type { Deck, DeckCard, Recipe, Verdict } from './types.ts';

/** How long after its evening a deck's other picks can still be planned. */
export const PICKS_KEPT_DAYS = 7;

/** This person's own deck: they are the only one choosing. */
export const isMyDeck = (deck: Pick<Deck, 'who_eating'>, userId: string | null | undefined) =>
  deck.who_eating.length === 1 && deck.who_eating[0] === userId;

/**
 * A deck for one as this screen knows it, without waiting for the server:
 * nobody else decides, so the last card's swipe already says how it ends. The
 * saves land behind it (a failed one takes its swipe back, and the card returns).
 */
export function ownDeckNow(data: DeckData, userId: string, local: LocalSwipes): DeckData {
  if (!local.size || data.deck.status !== 'open' || !isMyDeck(data.deck, userId)) return data;
  const mySwipes = mergeSwipes(data.mySwipes, local, (recipe_id, verdict) => (
    { deck_id: data.deck.id, recipe_id, user_id: userId, verdict, created_at: new Date().toISOString() }));
  const end = ownDeckEnd(data.cards.length, mySwipes);
  return {
    ...data, mySwipes,
    deck: end && end.status !== 'open' ? { ...data.deck, status: end.status, matched_recipe_id: end.dinner } : data.deck,
  };
}

export type PickedCard = DeckCard & { verdict: Verdict };

/** The cards liked in a deck: must-haves first, then the best fit. */
export function picksOf(data: Pick<DeckData, 'cards' | 'mySwipes'>): PickedCard[] {
  const verdicts = new Map(data.mySwipes.map((s) => [s.recipe_id, s.verdict]));
  return orderPicks(data.cards.flatMap((card) => {
    const verdict = verdicts.get(card.recipe_id);
    return verdict && isLike(verdict) ? [{ ...card, verdict }] : [];
  }));
}

export type OtherPick = {
  recipe_id: string; verdict: Verdict; score: number; position: number;
  recipe: Pick<Recipe, 'id' | 'title' | 'language' | 'translations' | 'image_path' | 'tags' | 'total_min' | 'difficulty'>;
};

/**
 * The picks of a decided deck that aren't dinner, nor planned already (today or
 * later) or eaten since its evening: what I liked in my own deck; what everyone liked in a shared one, the
 * best for everyone first (deck_matches()). `all` has dinner too, in its place.
 * Null deck: nothing to load.
 */
export function useOtherPicks(deck: Pick<Deck, 'id' | 'household_id' | 'for_date' | 'matched_recipe_id' | 'who_eating'> | null) {
  const { userId, household } = useSession();
  const today = todayIn(household!.timezone);
  const since = deck && deck.for_date < today ? deck.for_date : today;
  const { data, reload } = useLive<{ deckId: string; all: OtherPick[] }>(deck ? `other-picks:${deck.id}:${deck.matched_recipe_id}` : null, async () => {
    const alone = isMyDeck(deck!, userId);
    const [swipes, cards, matches] = await Promise.all([
      supabase.from('swipes').select('recipe_id, verdict').eq('deck_id', deck!.id).eq('user_id', userId!).neq('verdict', 'pass'),
      supabase.from('deck_cards')
        .select('recipe_id, score, position, recipe:recipes(id, title, language, translations, image_path, tags, total_min, difficulty)').eq('deck_id', deck!.id),
      alone ? null : supabase.rpc('deck_matches', { p_deck: deck!.id }),
    ]);
    const verdicts = new Map((must(swipes) as { recipe_id: string; verdict: Verdict }[]).map((s) => [s.recipe_id, s.verdict]));
    const liked = (must(cards) as unknown as (Omit<OtherPick, 'verdict' | 'recipe'> & { recipe: OtherPick['recipe'] | null })[]).flatMap((card) => {
      const verdict = verdicts.get(card.recipe_id);
      return verdict && card.recipe ? [{ ...card, recipe: card.recipe, verdict }] : [];
    });
    const byId = new Map(liked.map((x) => [x.recipe_id, x]));
    const ordered = matches ? ((must(matches) ?? []) as { recipe_id: string }[]).flatMap((m) => byId.get(m.recipe_id) ?? []) : orderPicks(liked);
    if (!ordered.length) return { deckId: deck!.id, all: [] };
    const planned = must(await supabase.from('meals').select('recipe_id').eq('household_id', deck!.household_id)
      .in('recipe_id', ordered.map((x) => x.recipe_id)).gte('for_date', since).neq('status', 'skipped')) as { recipe_id: string }[];
    const taken = new Set(planned.map((m) => m.recipe_id));
    return { deckId: deck!.id, all: ordered.filter((x) => x.recipe_id === deck!.matched_recipe_id || !taken.has(x.recipe_id)) };
  }, deck ? [{ table: 'meals', filter: `household_id=eq.${deck.household_id}` }] : []);
  const all = deck && data?.deckId === deck.id ? data.all : null;
  return { all, picks: all?.filter((x) => x.recipe_id !== deck!.matched_recipe_id) ?? [], reload };
}

/**
 * Planning those picks: a day chosen for each, nothing saved until `save`.
 * One dinner a day: a day given to a second pick is taken back from the first.
 */
export function usePlanPicks(open: boolean, done: (message: string) => void) {
  const { tn, t, locale } = useI18n();
  const { household } = useSession();
  const write = useSave();
  const today = todayIn(household!.timezone);
  const from = monthStart(today);
  const [days, setDays] = useState<Map<string, string>>(() => new Map());
  const [saving, setSaving] = useState(false);
  const { data: meals } = useLive<Map<string, PlannedDay>>(open ? `plan-days:${household!.id}:${from}:${locale}` : null,
    () => loadDinnersFrom(household!.id, from, locale), [{ table: 'meals', filter: `household_id=eq.${household!.id}` }]);
  const { dayNum } = dateFormats(locale);

  /** Saves the days chosen, one after another. True once all are saved; the ones saved before a failure stay saved. */
  const save = async (): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    let left = days;
    const planned = tn('picks.planned', days.size);
    for (const [recipeId, date] of days) {
      if (!(await write(supabase.rpc('plan_meal', { p_recipe: recipeId, p_date: date })))) break;
      left = new Map([...left].filter(([id]) => id !== recipeId));
    }
    setDays(left);
    setSaving(false);
    if (left.size) return false;
    done(planned);
    return true;
  };

  return {
    today,
    meals: meals ?? null,
    days,
    setDay: (recipeId: string, date: string) => setDays((d) => putOnDay(d, recipeId, date)),
    noDay: (recipeId: string) => setDays((d) => new Map([...d].filter(([id]) => id !== recipeId))),
    clear: () => setDays(new Map()),
    saving,
    save,
    /** "Wednesday 30", mid-sentence. */
    dayNum,
    /** Under the grid: the dinner this day already has. */
    replaces: (date: string) => {
      const there = meals?.get(date);
      return there ? t('picks.replaces', { title: there.title }) : null;
    },
    planLabel: days.size ? tn('picks.plan', days.size) : t('picks.planNone'),
  };
}
