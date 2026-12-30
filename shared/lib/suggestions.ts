// A shared deck, decided: anyone eating can suggest another of its matches for
// the evening, and dinner changes once the others agree (suggest_dinner(),
// answer_dinner(), cancel_suggestion()). The matches themselves are useOtherPicks()
// (picks.ts), as for a deck for one. Platform-free.
import { reloadLive, todayIn, useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { type DinnerSuggestion, openSuggestion, refusedDishes, stillToAnswer } from './picksLogic.ts';
import { listFormat } from './text.ts';
import type { Deck, Recipe } from './types.ts';

export type SuggestedDish = DinnerSuggestion & {
  recipe: Pick<Recipe, 'id' | 'title' | 'language' | 'translations' | 'image_path' | 'tags' | 'total_min' | 'difficulty'> | null;
};

/** Suggestions about a decided deck's dinner, and answering them. Null deck, or a deck for one: nothing to load. */
export function useSuggestions(deck: Pick<Deck, 'id' | 'household_id' | 'for_date' | 'who_eating' | 'status' | 'matched_recipe_id'> | null) {
  const { userId, household, memberName } = useSession();
  const { t, locale } = useI18n();
  const write = useSave();
  const today = todayIn(household!.timezone);
  const shared = deck && deck.status === 'matched' && deck.who_eating.length > 1 && deck.who_eating.includes(userId!) ? deck : null;
  const { data, reload } = useLive<{ deckId: string; rows: SuggestedDish[]; planned: string | null }>(shared ? `suggestions:${shared.id}` : null, async () => {
    const [rows, meal] = await Promise.all([
      supabase.from('dinner_suggestions')
        .select('id, recipe_id, suggested_by, status, agreed, declined_by, recipe:recipes(id, title, language, translations, image_path, tags, total_min, difficulty)')
        .eq('deck_id', shared!.id).neq('status', 'cancelled').order('created_at'),
      supabase.from('meals').select('recipe_id, status').eq('household_id', shared!.household_id).eq('for_date', shared!.for_date)
        .eq('deck_id', shared!.id).maybeSingle(),
    ]);
    const dinner = must(meal) as { recipe_id: string; status: string } | null;
    return { deckId: shared!.id, rows: must(rows) as unknown as SuggestedDish[], planned: dinner?.status === 'planned' ? dinner.recipe_id : null };
  }, shared ? [
    { table: 'dinner_suggestions', filter: `household_id=eq.${shared.household_id}` },
    { table: 'meals', filter: `household_id=eq.${shared.household_id}` },
  ] : []);
  const now = shared && data?.deckId === shared.id ? data : null;
  /** Dinner can still change: this deck's, not cooked, its evening not over. */
  const switchable = !!now && !!now.planned && now.planned === shared!.matched_recipe_id && shared!.for_date >= today;
  const open = switchable ? openSuggestion(now.rows, userId!) : null;
  const names = (ids: string[]) => listFormat(ids.map(memberName), locale);
  const voters = open ? stillToAnswer(open.suggestion, shared!.who_eating) : [];

  /** Saves, then reads again whatever it says: a refused answer means what's on screen was out of date. */
  const send = async (request: Parameters<typeof write>[0], done?: string) => {
    const ok = await write(request, done);
    await reload();
    reloadLive(`tonight:${household!.id}:`);
    return ok;
  };

  return {
    /** Known: loaded, or nothing to load. */
    ready: !shared || !!now,
    switchable,
    open,
    refused: refusedDishes(now?.rows ?? [], userId!),
    /** Who the open suggestion waits for. */
    waitingFor: names(voters),
    /** Who a new suggestion goes to: one name, or null for several people. */
    askedName: shared?.who_eating.length === 2 ? memberName(shared.who_eating.find((u) => u !== userId)!) : null,
    suggest: (recipeId: string) => send(supabase.rpc('suggest_dinner', {
      p_deck: shared!.id, p_recipe: recipeId, p_replaces: open && !open.waiting ? open.suggestion.id : null,
    })),
    answer: (yes: boolean) => send(supabase.rpc('answer_dinner', { p_suggestion: open!.suggestion.id, p_yes: yes }),
      !yes ? t(shared!.for_date === today ? 'matches.kept' : 'matches.keptOther')
        : voters.some((u) => u !== userId) ? t('matches.agreed') : t('matches.switched')),
    cancel: () => send(supabase.rpc('cancel_suggestion', { p_suggestion: open!.suggestion.id })),
  };
}
