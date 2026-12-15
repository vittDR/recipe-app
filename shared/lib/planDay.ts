// "Plan for a day" from a recipe page (design/HANDOFF-redesign: section 4),
// platform-free: PlanSheet puts this in a DateSheet. The days that have a
// dinner show its photo; picking one asks before replacing it; saving goes
// through plan_meal, which also tells the other members.
import { useMemo, useState } from 'react';
import { todayIn, useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { addDays, monthStart, noonUTC } from './dates.ts';
import { recipeTitle } from './recipeText.ts';
import type { Recipe } from './types.ts';

type PlanRecipe = Pick<Recipe, 'id' | 'title' | 'language' | 'translations'>;

/** A dinner on a month grid (the plan and move sheets): what the day cell shows, and which recipe it is. */
export interface PlannedDay {
  title: string;
  image_path: string | null;
  cooked: boolean;
  recipeId: string;
}

/** The household's dinners from `from` on, by date, titled in `locale`. */
export async function loadDinnersFrom(householdId: string, from: string, locale: string): Promise<Map<string, PlannedDay>> {
  const rows = must(await supabase.from('meals').select('for_date, status, recipe_id, recipe:recipes(title, language, translations, image_path)')
    .eq('household_id', householdId).gte('for_date', from).neq('status', 'skipped')) as unknown as {
      for_date: string; status: string; recipe_id: string; recipe: Pick<Recipe, 'title' | 'language' | 'translations' | 'image_path'> | null;
    }[];
  return new Map(rows.flatMap((m) => (m.recipe ? [[m.for_date, {
    title: recipeTitle(m.recipe, locale), image_path: m.recipe.image_path, cooked: m.status === 'cooked', recipeId: m.recipe_id,
  }] as const] : [])));
}

/**
 * The household's dinners from this month on, the button's label for a day,
 * and `pick`: asks `confirm` before replacing another dinner, saves, toasts
 * "Planned for Saturday". Resolves true once saved.
 */
export function usePlanDay(recipe: PlanRecipe, open: boolean, confirm: (question: string, confirmLabel: string) => Promise<boolean>) {
  const { t, locale } = useI18n();
  const { household } = useSession();
  const save = useSave();
  const [busy, setBusy] = useState(false);
  const today = todayIn(household!.timezone);
  // The sheet opens on this month and can't go back: its dinners and every later one.
  const from = monthStart(today);
  const { data } = useLive<Map<string, PlannedDay>>(open ? `plan-days:${household!.id}:${from}:${locale}` : null,
    () => loadDinnersFrom(household!.id, from, locale), [{ table: 'meals', filter: `household_id=eq.${household!.id}` }]);
  const meals = useMemo(() => data ?? new Map<string, PlannedDay>(), [data]);

  // "Saturday 12" / "samedi 12": the weekday as the language writes it mid-sentence.
  const words = useMemo(() => {
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
    const day = (d: string) => weekday.format(noonUTC(d));
    const dayNum = (d: string) => `${day(d)} ${Number(d.slice(8))}`;
    return {
      dayNum,
      // Tonight, tomorrow, a weekday this week; further on, the weekday and its number.
      planned: (d: string) => (d === today ? t('recipe.plannedTonight')
        : d === addDays(today, 1) ? t('recipe.plannedTomorrow')
          : t('recipe.plannedOn', { day: d < addDays(today, 7) ? day(d) : dayNum(d) })),
    };
  }, [locale, today, t]);

  const pick = async (date: string): Promise<boolean> => {
    const there = meals.get(date);
    if (there && there.recipeId !== recipe.id
      && !(await confirm(t('recipe.planReplace', { title: there.title }), t('recipe.planReplaceConfirm')))) return false;
    setBusy(true);
    const ok = await save(supabase.rpc('plan_meal', { p_recipe: recipe.id, p_date: date }), words.planned(date));
    setBusy(false);
    return ok;
  };

  return {
    today,
    meals,
    busy,
    title: t('recipe.planForDay'),
    subtitle: recipeTitle(recipe, locale),
    action: (d: string | null) => (d ? t('recipe.planOn', { day: words.dayNum(d) }) : t('recipe.planForDay')),
    pick,
  };
}
