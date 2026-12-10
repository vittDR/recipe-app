// Ce soir (web/src/screens/Tonight.tsx): one evening at a time, tonight by
// default, another from the week strip or the calendar (?date=). No deck: deal
// one, with its settings a bar away, or pick a recipe. A deck running: start
// or continue swiping. Done swiping: who's still swiping, my yeses, the
// nudge. Decided: the dish, with Change, Move and Remove; what's coming up,
// and one groceries card for the planned meals not yet sent to the list. A
// past evening: what we ate and its rating, or a way to log it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { combineProposals } from '@logic/groceries.ts';
import { filtersForDiet } from '@logic/deckFilters.ts';
import { isoWeekday, loadCatalog, todayIn, useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { callFunction, must, supabase } from '@platform/supabase';
import { addDays, daysBetween, isDate, weekOf } from '@web/lib/dates.ts';
import { everyone, type DeckSettings, type Table, useDeckLabels } from '@web/lib/deckOptions.ts';
import { householdDefaults, loadLastSettings, saveLastSettings, type LastSettings } from '@web/lib/deckSettings.ts';
import { useDiet } from '@web/lib/diet.ts';
import { useEaters } from '@web/lib/eaters.ts';
import { comingDays, cooksOn, useEveningName } from '@web/lib/plan.ts';
import { fetchPortion, myPlate, potQuantity } from '@web/lib/portion.ts';
import { INGREDIENT_SELECT } from '@web/lib/products.ts';
import { recipeTitle } from '@web/lib/recipeText.ts';
import type {
  Deck, DeckMemberProgress, HouseholdRecipe, Meal, PlanDate, PlanDay, Recipe, RecipeIngredient, Verdict,
} from '@web/lib/types.ts';
import { DateSheet, DayCell, type DayMeal, StatPills, useWeekdayNames } from '@/components/Choice.tsx';
import {
  Avatar, AvatarPair, Button, Card, confirmSheet, Icon, List, ListRow, Press, RecipePhoto, Screen, Section, Spinner, T, TabHeader, Tag, thumbUrl, recipeEmoji,
} from '@/components/ui.tsx';
import { AddToListSheet, loadProposalsMany, type MealForList } from '@/features/groceries/AddToListSheet.tsx';
import { HOUSEHOLD_RECIPE, RateSheet, Stars } from '@/features/recipes/Rating.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';
import { DealArt, JoinArt } from './DeckArt.tsx';
import { DeckSettingsBar, DeckSettingsSheet, Notice } from './DeckSettings.tsx';
import { GlassBadge, IconTile, PersonProgress } from './parts.tsx';
import { PickRecipeSheet, RowThumb } from './PickRecipeSheet.tsx';
import { WeekSheet, WeekStrip, type DayState, type SheetDay, type StripDay } from './WeekStrip.tsx';

type MealRecipe = Pick<Recipe, 'id' | 'title' | 'language' | 'translations' | 'image_path' | 'tags' | 'total_min' | 'difficulty'
  | 'kcal_per_serving' | 'protein_g_per_serving' | 'servings'>;
type PlannedMeal = Meal & { listed_at: string | null; recipe: MealRecipe | null; deck: { who_eating: string[]; extra_eaters: string[]; guests: number } | null };
type RateMeal = { id: string; recipe_id: string; for_date: string; recipe: MealRecipe | null };

interface TonightData {
  /** The evening the deck part was loaded for. */
  forDate: string;
  deck: Deck | null;
  progress: DeckMemberProgress[];
  /** Cards in the deck. */
  total: number;
  /** My yes and must-have swipes on an open deck, for the waiting state. */
  yeses: { recipe_id: string; verdict: Verdict; recipe: Pick<Recipe, 'title' | 'language' | 'translations' | 'image_path' | 'tags'> | null }[];
  meals: PlannedMeal[];
  /** The decks running on the strip's evenings, for the launcher's avatar. */
  running: Pick<Deck, 'for_date' | 'started_by'>[];
  plan: PlanDay[];
  dates: PlanDate[];
  /** The household's ratings and hearts. */
  marks: HouseholdRecipe[];
  /** The settings of the last deck this person dealt, on any device. */
  lastDeck: LastSettings | null;
  /** Who ate at the household's last deck (anyone's): tonight starts from them. */
  lastWho: { members: string[]; eaters: string[] } | null;
}

const MEAL_RECIPE = 'id, title, language, translations, image_path, tags, total_min, difficulty, kcal_per_serving, protein_g_per_serving, servings';

export function TonightScreen() {
  const { t, tn, list, locale } = useI18n();
  const { c } = useTheme();
  const { userId, profile, household, partners, members, memberName, memberColor, goals } = useSession();
  const router = useRouter();
  const save = useSave();
  const labels = useDeckLabels();
  const { data: eaters } = useEaters();
  const tz = household!.timezone;
  const today = todayIn(tz);
  const shared = partners.length > 0;

  const [picked, setPicked] = useState<DeckSettings | null>(null);
  const [remembered, setRemembered] = useState(() => loadLastSettings(userId!));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsView, setSettingsView] = useState<'main' | 'filters'>('main');
  const openSettings = (view: 'main' | 'filters') => {
    setSettingsView(view);
    setSettingsOpen(true);
  };
  const [listOpen, setListOpen] = useState(false);
  const [weekOpen, setWeekOpen] = useState(false);
  const [dealing, setDealing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nudged, setNudged] = useState(false);
  const [rateOpen, setRateOpen] = useState<{ meal: RateMeal; stars?: number } | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moving, setMoving] = useState(false);

  // Any evening, from the strip, the calendar or a link (/?date=; links from before read
  // /?day=). The strip and This week show Monday to Sunday of its week.
  const coming = comingDays(tz);
  const params = useLocalSearchParams<{ date?: string; day?: string }>();
  const day = typeof params.date === 'string' ? params.date : typeof params.day === 'string' ? params.day : null;
  const selected = isDate(day) ? day : today;
  const week = weekOf(selected);
  const isToday = selected === today;
  const isPast = selected < today;
  const eveningName = useEveningName();
  // The title: Tonight, Tomorrow, a weekday this week, Yesterday, In 8 days, 9 days ago.
  const titleOf = (date: string) => {
    if (coming.includes(date)) return eveningName(date, today);
    const n = daysBetween(today, date);
    return n === -1 ? t('calendar.yesterday') : n > 0 ? tn('calendar.inDays', n) : tn('calendar.daysAgo', -n);
  };
  const selectDay = (date: string) => {
    if (date === selected) return;
    setPicked(null);
    setError(null);
    setNudged(false);
    router.setParams({ date: date === today ? undefined : date, day: undefined });
  };
  // Swiping the strip: the same evening a week before or after.
  const moveWeek = (step: -1 | 1) => selectDay(addDays(selected, 7 * step));
  const backToTonight = () => selectDay(today);

  // The art, the protein choices and the deck follow this person's diet.
  const diet = useDiet();
  const { data, loading, set, reload } = useLive<TonightData>(
    `tonight:${household!.id}:${today}:${selected}`,
    async () => {
      // The strip's week, and the coming evenings (the groceries and what's coming).
      const days = [...new Set([...week, ...coming])];
      const [decks, meals, plan, dates, marks, mine, lastAny, running] = await Promise.all([
        supabase.from('decks').select('*').eq('household_id', household!.id).eq('for_date', selected)
          .neq('status', 'closed').order('created_at', { ascending: false }).limit(1),
        supabase.from('meals').select(`id, for_date, recipe_id, status, deck_id, listed_at, deck:decks(who_eating, extra_eaters, guests), recipe:recipes(${MEAL_RECIPE})`)
          .eq('household_id', household!.id).in('for_date', days),
        supabase.from('plan_days').select('*').eq('household_id', household!.id),
        supabase.from('plan_dates').select('*').eq('household_id', household!.id).in('for_date', days),
        supabase.from('household_recipes').select(HOUSEHOLD_RECIPE).eq('household_id', household!.id),
        supabase.from('decks').select('max_minutes, mood, filters, created_at').eq('household_id', household!.id)
          .eq('started_by', userId!).order('created_at', { ascending: false }).limit(1),
        supabase.from('decks').select('who_eating, extra_eaters').eq('household_id', household!.id)
          .order('created_at', { ascending: false }).limit(1),
        supabase.from('decks').select('for_date, started_by').eq('household_id', household!.id).eq('status', 'open')
          .in('for_date', week).order('created_at', { ascending: false }),
      ]);
      const householdMarks = must(marks) as HouseholdRecipe[];
      const deck = (must(decks) as Deck[])[0] ?? null;
      const [progress, yeses, cards] = deck
        ? await Promise.all([
          supabase.from('deck_members').select('*').eq('deck_id', deck.id),
          supabase.from('swipes').select('recipe_id, verdict, created_at, recipe:recipes(title, language, translations, image_path, tags)')
            .eq('deck_id', deck.id).eq('user_id', userId!).neq('verdict', 'pass').order('created_at'),
          supabase.from('deck_cards').select('recipe_id', { count: 'exact', head: true }).eq('deck_id', deck.id),
        ])
        : [{ data: [], error: null }, { data: [], error: null }, { count: 0 }];
      const last = (must(mine) as Pick<Deck, 'max_minutes' | 'mood' | 'filters' | 'created_at'>[])[0];
      return {
        forDate: selected,
        deck,
        progress: must(progress) as DeckMemberProgress[],
        total: cards.count ?? 15,
        yeses: must(yeses) as unknown as TonightData['yeses'],
        meals: must(meals) as unknown as PlannedMeal[],
        running: must(running) as Pick<Deck, 'for_date' | 'started_by'>[],
        plan: must(plan) as PlanDay[],
        dates: must(dates) as PlanDate[],
        marks: householdMarks,
        lastDeck: last ? { maxMinutes: last.max_minutes, mood: last.mood ?? 'any', filters: last.filters ?? {}, at: last.created_at } : null,
        lastWho: ((w) => (w ? { members: w.who_eating, eaters: w.extra_eaters ?? [] } : null))(
          (must(lastAny) as Pick<Deck, 'who_eating' | 'extra_eaters'>[])[0]),
      };
    },
    [
      { table: 'decks', filter: `household_id=eq.${household!.id}` },
      { table: 'meals', filter: `household_id=eq.${household!.id}` },
      { table: 'plan_dates', filter: `household_id=eq.${household!.id}` },
      { table: 'household_recipes', filter: `household_id=eq.${household!.id}` },
    ],
  );

  // Deck defaults are silent: both of us, with the time, mood and filters this
  // person last picked (here, or in the last deck they dealt anywhere, whichever
  // is newer); the first time, the household's weeknight defaults (onboarding:
  // time, effort, mood; Any mood when none was set).

  // Who could eat tonight: members (you first), then the extra eaters.
  const table: Table = useMemo(() => ({
    me: userId!,
    members: [...members].sort((a, b) => (a.user_id === userId ? -1 : b.user_id === userId ? 1 : 0))
      .map((m) => ({ id: m.user_id, name: m.profile.first_name, color: memberColor(m.user_id) })),
    eaters: (eaters ?? []).map((e) => ({ id: e.id, name: e.name, portion: e.portion })),
  }), [members, eaters, userId, memberColor]);
  // Whoever ate last time, still in the household (you always); the first time, everyone.
  const who = data?.lastWho
    ? {
      members: table.members.map((m) => m.id).filter((id) => id === userId || data.lastWho!.members.includes(id)),
      eaters: table.eaters.map((e) => e.id).filter((id) => data.lastWho!.eaters.includes(id)),
    }
    : everyone(table);

  // Picks from before onboarding was (last) finished don't count: the weeknight defaults chosen then win.
  const since = profile?.onboarded_at ? Date.parse(profile.onboarded_at) : 0;
  const last = [remembered, data?.lastDeck].filter((x): x is LastSettings => !!x && Date.parse(x.at) >= since)
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const chosen: DeckSettings = picked ?? (last
    ? { ...who, guests: 0, maxMinutes: last.maxMinutes, mood: last.mood, filters: last.filters }
    : { ...who, guests: 0, ...householdDefaults(household) });
  // A protein picked before the diet changed (chicken, now vegetarian) would leave nothing to deal.
  const settings: DeckSettings = { ...chosen, filters: filtersForDiet(chosen.filters, diet ?? 'everything') };
  const pick = (s: DeckSettings) => {
    setPicked(s);
    setRemembered(saveLastSettings(userId!, s));
  };

  // Meals still to cook this week, tonight first: what the groceries card covers.
  const planned = useMemo(() => (data?.meals ?? [])
    .filter((m) => m.recipe && m.status !== 'skipped' && m.status !== 'cooked' && m.for_date >= today)
    .sort((a, b) => a.for_date.localeCompare(b.for_date)), [data?.meals, today]);
  // The groceries card only counts meals whose ingredients haven't gone to the list yet.
  const unlisted = useMemo(() => planned.filter((m) => !m.listed_at), [planned]);
  const unlistedKey = unlisted.map((m) => m.id).join(',');
  const shortDays = list('plan.days');
  const weekdayNames = useWeekdayNames();

  const { data: groceries } = useLive<{ meals: MealForList[]; total: number; toBuy: number }>(
    unlistedKey ? `tonight-groceries:${unlistedKey}` : null,
    async () => {
      const ingredients = must(await supabase.from('recipe_ingredients').select(INGREDIENT_SELECT)
        .in('recipe_id', unlisted.map((m) => m.recipe_id)).order('position')) as RecipeIngredient[];
      // One pot: everyone eating, each plate scaled part by part, as on the match screen.
      const linesOf = (m: (typeof unlisted)[number]) => ingredients.filter((i) => i.recipe_id === m.recipe_id);
      const [pots, catalog] = await Promise.all([
        Promise.all(unlisted.map((m) => fetchPortion(m.recipe as Recipe, linesOf(m), {
          eaters: m.deck?.who_eating ?? members.map((x) => x.user_id), extra: m.deck?.extra_eaters ?? null, guests: m.deck?.guests ?? 0,
        }))),
        loadCatalog().catch(() => null),
      ]);
      const lists: MealForList[] = unlisted.map((m, k) => ({
        recipe: m.recipe as Recipe,
        ingredients: linesOf(m),
        potServings: pots[k]?.pot_servings ?? null,
        potFactors: pots[k]?.pot_factors ?? null,
        mealId: m.id,
        day: shortDays[isoWeekday(m.for_date) - 1],
      }));
      // Counted as the sheet shows them: one line per product, whatever the number of meals.
      const lines = combineProposals(await loadProposalsMany(household!.id, lists.map((l) => l.ingredients)),
        (k, i) => potQuantity(i, lists[k].recipe.servings, { factors: lists[k].potFactors, servings: lists[k].potServings }, catalog));
      return { meals: lists, total: lines.length, toBuy: lines.filter((l) => l.add).length };
    },
  );

  // My plate of the evening's dinner, as the recipe page works it out (my_portion(),
  // each part scaled to my goals), so the two show the same kcal and protein.
  const selectedRecipe = (data?.meals ?? []).find((m) => m.for_date === selected && m.status !== 'skipped' && m.recipe)?.recipe as Recipe | undefined;
  const goalsKey = goals ? `${goals.dinner_kcal ?? ''}:${goals.dinner_protein_g ?? ''}:${goals.servings ?? ''}` : '';
  const { data: selectedPortion } = useLive<{ recipeId: string; plate: { kcal: number; protein_g: number } | null }>(
    selectedRecipe ? `tonight-plate:${selectedRecipe.id}:${goalsKey}` : null,
    async () => {
      const ingredients = must(await supabase.from('recipe_ingredients').select(INGREDIENT_SELECT)
        .eq('recipe_id', selectedRecipe!.id).order('position')) as RecipeIngredient[];
      const p = await fetchPortion(selectedRecipe!, ingredients);
      return { recipeId: selectedRecipe!.id, plate: p && { kcal: p.kcal, protein_g: p.protein_g } };
    },
  );

  // Switched in This week: shown at once, saved in the background.
  const toggleDay = async (date: string, cook: boolean) => {
    set((d) => d && { ...d, dates: [...d.dates.filter((x) => x.for_date !== date), { household_id: household!.id, for_date: date, cook_at_home: cook }] });
    await save(supabase.from('plan_dates').upsert({ household_id: household!.id, for_date: date, cook_at_home: cook }));
  };

  const deal = async () => {
    setDealing(true);
    setError(null);
    try {
      const res = await callFunction<{ deck_id: string }>('deal-deck', {
        who_eating: settings.members, extra_eaters: settings.eaters, guests: settings.guests, max_minutes: settings.maxMinutes, mood: settings.mood, filters: settings.filters, for_date: selected,
      }, 30_000);
      setSettingsOpen(false);
      setDealing(false);
      router.push(`/deck/${res.deck_id}`);
    } catch (e) {
      // The function's error code: shown only as "something went wrong", so keep it for development.
      if (__DEV__) console.warn('deal-deck failed:', e instanceof Error ? e.message : e);
      // No recipe fits: the settings are what to change, so they open. Anything else (offline): say so under the hero.
      if (e instanceof Error && e.message === 'no_recipes') {
        setError(t('tonight.noRecipes'));
        openSettings('main');
      } else {
        setError(t('tonight.dealFailed'));
      }
      setDealing(false);
    }
  };

  // A recipe picked for the evening. A past one is what was eaten, as cooked (it was);
  // tonight or later it is planned (plan_meal tells the others).
  const logMeal = async (recipeId: string) => {
    setPickOpen(false);
    if (isPast) {
      await save(supabase.from('meals').upsert(
        { household_id: household!.id, for_date: selected, recipe_id: recipeId, status: 'cooked' },
        { onConflict: 'household_id,for_date' },
      ));
    } else if (await save(supabase.rpc('plan_meal', { p_recipe: recipeId, p_date: selected }))) {
      await reload();
    }
  };

  // A decided dinner can change (design/HANDOFF-redesign §3). Days inside a sentence
  // ("Move to Saturday 12", "Déplacer au samedi 12"): as the locale writes them mid-sentence.
  const at = (d: string) => new Date(`${d}T12:00:00Z`);
  const weekday = (d: string) => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(at(d));
  // Built by hand: Intl writes "12 Saturday" in some English locales.
  const dayNum = (d: string) => `${weekday(d)} ${Number(d.slice(8))}`;
  const changeMeal = async (meal: PlannedMeal) => {
    const detail = isToday ? t('tonight.changeDetailTonight')
      : selected === coming[1] ? t('tonight.changeDetailTomorrow') : t('tonight.changeDetailOn', { day: weekday(selected) });
    if (!(await confirmSheet(t('tonight.changeQuestion'), { confirmLabel: t('tonight.changeConfirm'), detail }))) return;
    // Dropped without telling the others (the new match will), then straight to a new deck for the evening.
    if (await save(supabase.rpc('change_meal', { p_meal: meal.id }))) await deal();
  };
  const moveMeal = async (meal: PlannedMeal, to: string) => {
    if (to === meal.for_date) {
      setMoveOpen(false);
      return;
    }
    const swap = moveMeals?.has(to) ?? false;
    setMoving(true);
    const ok = await save(supabase.rpc('move_meal', { p_meal: meal.id, p_to: to }),
      swap ? t('tonight.swapped') : t('tonight.moved', { day: dayNum(to) }));
    setMoving(false);
    if (ok) {
      setMoveOpen(false);
      await reload();
    }
  };
  const removeMeal = async (meal: PlannedMeal) => {
    if (!(await confirmSheet(t('tonight.removeQuestion'), { confirmLabel: t('tonight.removeConfirm'), detail: t('tonight.removeDetail') }))) return;
    if (await save(supabase.rpc('remove_meal', { p_meal: meal.id }), t('tonight.removed'))) await reload();
  };
  // The dinners to come, by date, for the Move sheet's month grid.
  const { data: moveMeals } = useLive<Map<string, DayMeal>>(moveOpen ? `move-meals:${household!.id}:${today}:${locale}` : null, async () => {
    const rows = must(await supabase.from('meals').select('for_date, status, recipe:recipes(title, language, translations, image_path)')
      .eq('household_id', household!.id).gte('for_date', today).neq('status', 'skipped')) as unknown as
      { for_date: string; status: string; recipe: Pick<Recipe, 'title' | 'language' | 'translations' | 'image_path'> | null }[];
    return new Map(rows.filter((m) => m.recipe).map((m) => [m.for_date,
      { title: recipeTitle(m.recipe!, locale), image_path: m.recipe!.image_path, cooked: m.status === 'cooked' }]));
  }, [{ table: 'meals', filter: `household_id=eq.${household!.id}` }]);

  const nudge = async (deckId: string) => {
    const res = await supabase.rpc('nudge', { p_deck: deckId });
    if (await save(Promise.resolve(res))) setNudged(res.data !== false);
  };

  // Starts the evening over: the deck is closed (everyone's swipes on it with it) and a new one can be dealt.
  const resetDeck = async (deckId: string) => {
    if (!(await confirmSheet(t('waiting.resetQuestion'), { confirmLabel: t('waiting.resetConfirm'), detail: t('waiting.resetDetail') }))) return;
    if (await save(supabase.rpc('close_deck', { p_deck: deckId }))) {
      setNudged(false);
      await reload();
    }
  };

  const cook = async (meal: PlannedMeal) => {
    await save(supabase.from('meals').update({ status: 'cooked' }).eq('id', meal.id));
    router.push(`/recipes/${meal.recipe_id}/cook`);
  };
  const openRecipe = (id: string) => router.push(`/recipes/${id}`);

  const longFormat = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  // Coming up: "Tomorrow · Thu 10", "Fri 11".
  const dayLabel = (date: string) => {
    const short = `${weekdayNames[isoWeekday(date) - 1]} ${Number(date.slice(8))}`;
    const near = date === today ? t('tonight.title') : date === coming[1] ? t('tonight.tomorrow') : null;
    return near ? `${near} · ${short}` : cap(short);
  };

  const header = (
    <TabHeader overline={cap(longFormat.format(new Date(`${selected}T12:00:00Z`)))} title={titleOf(selected)}
      right={(
        // The calendar button; on another evening than tonight it extends into "Today".
        // It grows and shrinks round "Today" (LinearTransition) instead of jumping; Reduce Motion skips it.
        <Animated.View layout={LinearTransition.duration(260)}
          style={{ flexDirection: 'row', alignItems: 'center', height: 40, borderRadius: 20, backgroundColor: c.surface, overflow: 'hidden' }}>
          <Press onPress={() => setWeekOpen(true)} accessibilityLabel={t('week.open')}
            style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="calendar" size={20} color={c['ink-2']} />
          </Press>
          {!isToday && (
            <Animated.View entering={FadeIn.duration(200).delay(80)} exiting={FadeOut.duration(120)} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ width: 1, height: 20, backgroundColor: c.line }} />
              <Press onPress={backToTonight} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), height: 40, paddingLeft: space(3), paddingRight: space(4) }}>
                <Icon name="undo" size={16} strokeWidth={2.4} color={c['accent-text']} />
                <T v="callout" color="accent-text" weight="600">{t('calendar.today')}</T>
              </Press>
            </Animated.View>
          )}
        </Animated.View>
      )} />
  );

  // An evening eaten and not rated yet opens on its rating, however it was reached
  // (the strip, a link); once per evening, so closing it stays closed.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!data || data.forDate !== selected || asked.current.has(selected)) return;
    if (data.deck?.status === 'open') return;
    const meal = data.meals.find((m) => m.for_date === selected && m.status !== 'skipped' && m.recipe);
    if (!meal || !(selected < today || meal.status === 'cooked')) return;
    const mark = data.marks.find((x) => x.recipe_id === meal.recipe_id);
    if (mark?.stars || mark?.favorite) return;
    asked.current.add(selected);
    setRateOpen({ meal: { id: meal.id, recipe_id: meal.recipe_id, for_date: meal.for_date, recipe: meal.recipe } });
  }, [data, selected, today]);

  // The week (strip, meals) carries over while another evening's deck loads.
  const dayLoading = !data || data.forDate !== selected;
  if ((loading && !data) || !diet) return <Screen tabs>{header}<Spinner /></Screen>;

  const deck = dayLoading ? null : data?.deck ?? null;
  const open = deck?.status === 'open';
  const dayMeal = (data?.meals ?? []).find((m) => m.for_date === selected && m.status !== 'skipped' && m.recipe);
  // Everything else still to cook this week, today included when looking at another evening.
  const upcoming = planned.filter((m) => m.for_date !== selected);
  const myProgress = deck ? data?.progress.find((p) => p.user_id === userId) : undefined;
  const iAmEating = !!deck && deck.who_eating.includes(userId!);
  const iSwipe = open && iAmEating && !myProgress?.finished_at;
  const total = data?.total || 15;
  const deckSummary = deck && labels.summary({
    members: deck.who_eating, eaters: deck.extra_eaters ?? [], guests: deck.guests ?? 0, maxMinutes: deck.max_minutes, mood: deck.mood, filters: deck.filters ?? {},
  }, table);

  const markOf = (recipeId: string) => data?.marks.find((x) => x.recipe_id === recipeId) ?? null;

  // Each evening of the strip, as Ce soir would show it: a running deck first, then the dish.
  // Also the weeks either side while the strip is dragged (their dishes come with that week's data).
  const stripDay = (date: string): StripDay => {
    const meal = data?.meals.find((m) => m.for_date === date && m.status !== 'skipped' && m.recipe);
    const running = date >= today ? data?.running.find((d) => d.for_date === date) : undefined;
    if (running) {
      return { date, state: 'deck', starter: { name: memberName(running.started_by), color: memberColor(running.started_by) } };
    }
    if (meal) {
      const mark = markOf(meal.recipe_id);
      const eaten = date < today || meal.status === 'cooked';
      const state: DayState = !eaten ? 'chosen' : mark?.favorite ? 'favourite' : mark?.stars ? 'rated' : 'toRate';
      return { date, state, photo: thumbUrl(meal.recipe!.image_path), emoji: recipeEmoji(meal.recipe!.title, meal.recipe!.tags), stars: mark?.stars ?? undefined };
    }
    // A past evening is what happened: nothing logged reads as out.
    return { date, state: date >= today && cooksOn(date, data?.plan, data?.dates) ? 'open' : 'out' };
  };
  // This week's sheet: the same Monday to Sunday, each evening to come switched in or out.
  const weekDays: SheetDay[] = week.map((date) => ({ date, together: cooksOn(date, data?.plan, data?.dates) }));

  const gap = { gap: space(5) };
  const upcomingSection = upcoming.length > 0 && (
    <Section label={t('tonight.upcoming')} style={{ marginTop: -space(3) }}>
      <View style={{ gap: space(3) }}>
        {upcoming.map((m) => (
          <Card key={m.id} style={{ padding: 0 }}>
            <Press onPress={() => openRecipe(m.recipe_id)} accessibilityRole="link"
              style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), padding: space(4) }}>
              <DayCell date={m.for_date} meal={m.recipe} size={44} />
              <View style={{ flex: 1 }}>
                <T v="label" color="muted">{dayLabel(m.for_date)}</T>
                <T v="headline" numberOfLines={2}>{recipeTitle(m.recipe!, locale)}</T>
              </View>
              <Icon name="chevron" size={18} color={c.faint} />
            </Press>
          </Card>
        ))}
      </View>
    </Section>
  );

  const groceriesLine = () => {
    if (unlisted.length === 0) return t('tonight.groceriesListed');
    if (!groceries) return null;
    if (groceries.toBuy === 0) return t('tonight.groceriesNone');
    if (unlisted.length > 1) return t('tonight.groceriesMany', { recipes: unlisted.length, n: groceries.toBuy });
    const d = unlisted[0].for_date;
    return d === today ? t('tonight.groceriesTonight', { n: groceries.toBuy })
      : d === coming[1] ? t('tonight.groceriesTomorrow', { n: groceries.toBuy })
        : t('tonight.groceriesOn', { day: weekday(d), n: groceries.toBuy });
  };
  const groceriesCard = planned.length > 0 && (unlisted.length === 0 || groceries) && (
    <Card tone="sage" style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), paddingVertical: space(6), paddingHorizontal: space(5) }}>
      <IconTile name="basket" tone="sage" solid />
      <View style={{ flex: 1 }}>
        <T v="headline">{t('tonight.groceries')}</T>
        <T v="callout" color="sage-strong">{groceriesLine() ?? ''}</T>
      </View>
      {unlisted.length > 0 && groceries && groceries.toBuy > 0 && (
        <Button small variant="sage" onPress={() => setListOpen(true)}>{t('tonight.groceriesAdd')}</Button>
      )}
    </Card>
  );

  /** A dish's big photo, opening its recipe; the badge over it. */
  const bigPhoto = (r: MealRecipe, badge: React.ReactNode, height = 250) => (
    <Pressable accessibilityRole="link" accessibilityLabel={recipeTitle(r, locale)} onPress={() => openRecipe(r.id)}>
      <RecipePhoto recipe={r} emojiSize={64} style={{ height }} />
      {badge}
    </Pressable>
  );

  let main: React.ReactNode;
  if (dayLoading) {
    main = <Spinner />;
  } else if (dayMeal && !open && (isPast || dayMeal.status === 'cooked')) {
    // Eaten (a past evening, or tonight once cooked): what we ate, who ate, and the household's
    // rating, with Rate right in the card. The picture opens the recipe.
    const r = dayMeal.recipe!;
    const mark = markOf(r.id);
    const ate = dayMeal.deck?.who_eating ?? members.map((m) => m.user_id);
    const portions = ate.length + (dayMeal.deck?.extra_eaters?.length ?? 0) + (dayMeal.deck?.guests ?? 0);
    const facts = [r.total_min && t('swipe.minutes', { n: r.total_min }), portions > 0 && tn('calendar.portions', portions)]
      .filter(Boolean).join(' · ');
    const people = ate.map((id) => ({ id, name: memberName(id), color: memberColor(id) }));
    const openRate = (stars?: number) => setRateOpen({ meal: { id: dayMeal.id, recipe_id: r.id, for_date: dayMeal.for_date, recipe: r }, stars });
    main = (
      <View style={gap}>
        <Card flush>
          {bigPhoto(r, isToday && <GlassBadge icon="check">{t('tonight.cookedBadge')}</GlassBadge>, 220)}
          <View style={{ gap: space(4), padding: space(6) }}>
            <T v="title-s">{recipeTitle(r, locale)}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              {people.length > 0 && <AvatarPair people={people} size="sm" />}
              <T v="callout" color="muted">{facts}</T>
            </View>
            {mark?.stars ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
                <Stars value={mark.stars} size={20} />
                {mark.favorite && <Tag tone="accent" icon="heart">{t('rating.favorite')}</Tag>}
              </View>
            ) : (
              <Press onPress={() => openRate()} accessibilityLabel={t('rating.rate')} style={{ alignSelf: 'flex-start' }}>
                <Stars value={null} size={20} />
              </Press>
            )}
            {mark?.stars
              ? <Button block variant="secondary" onPress={() => openRate()}>{t('rating.edit')}</Button>
              : <Button block icon="star" onPress={() => openRate()}>{t('rating.rate')}</Button>}
          </View>
        </Card>
        {!isPast && upcomingSection}
        {!isPast && groceriesCard}
      </View>
    );
  } else if (isPast) {
    // Nothing logged that evening: a way to add what we ate.
    main = (
      <Card style={{ alignItems: 'center', gap: space(4), padding: space(7) }}>
        <IconTile name="utensils" />
        <T v="title-s" center>{t('calendar.nothing')}</T>
        <T color="muted" center>{t('calendar.nothingHint')}</T>
        <Button block variant="secondary" icon="plus" onPress={() => setPickOpen(true)}>{t('calendar.add')}</Button>
      </Card>
    );
  } else if (dayMeal && !open) {
    // Decided: this evening first, then what's coming, then one groceries card for all.
    const r = dayMeal.recipe!;
    const cooked = dayMeal.status === 'cooked';
    main = (
      <View style={gap}>
        <Card flush>
          {bigPhoto(r, (
            <GlassBadge icon="check">
              {cooked ? t('tonight.cookedBadge') : isToday ? t('tonight.decidedBadge') : t('tonight.decidedOn', { day: eveningName(selected, today) })}
            </GlassBadge>
          ))}
          <View style={{ gap: space(3), padding: space(6) }}>
            <T v="title-s">{recipeTitle(r, locale)}</T>
            {(() => {
              const plate = selectedPortion?.recipeId === r.id && selectedPortion.plate ? selectedPortion.plate : myPlate(r, goals);
              return <StatPills minutes={r.total_min} difficulty={r.difficulty} kcal={plate?.kcal ?? r.kcal_per_serving} protein={plate?.protein_g ?? r.protein_g_per_serving} />;
            })()}
            <View style={{ marginTop: space(3) }}>
              {/* Tonight, the dinner is to cook now; another evening, it is to read. */}
              {isToday && !cooked
                ? <Button block icon="pot" onPress={() => void cook(dayMeal)}>{t('tonight.startCooking')}</Button>
                : <Button block onPress={() => openRecipe(r.id)}>{t('match.viewRecipe')}</Button>}
            </View>
            {!cooked && (
              // Change, move or remove: a quiet row under the one big action, a hairline above, no containers.
              <View style={{ flexDirection: 'row', marginTop: space(2), paddingTop: space(2), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }}>
                {([['swap', t('tonight.change'), () => void changeMeal(dayMeal)], ['calendar', t('tonight.move'), () => setMoveOpen(true)],
                  ['x', t('tonight.remove'), () => void removeMeal(dayMeal)]] as const).map(([icon, label, onPress]) => (
                  <Press key={icon} onPress={onPress} accessibilityRole="button"
                    style={{ flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space(2), borderRadius: radius.md }}>
                    <Icon name={icon} size={18} color={c['ink-2']} />
                    <Text style={{ fontSize: 15, fontWeight: '600', color: c['ink-2'] }}>{label}</Text>
                  </Press>
                ))}
              </View>
            )}
          </View>
        </Card>
        {upcomingSection}
        {groceriesCard}
      </View>
    );
  } else if (deck && open && iSwipe) {
    // A deck is running and I still have cards: only "start swiping".
    const starter = deck.started_by !== userId && !myProgress?.swiped_count;
    const others = deck.who_eating.filter((u) => u !== userId);
    main = (
      <Card flush>
        {/* Same cards as this deck's no-match screen, should it come to that. */}
        <JoinArt deckId={deck.id} mood={deck.mood} diet={diet} iris={starter} />
        <View style={{ gap: space(5), padding: space(6) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
            {starter
              ? <Avatar name={memberName(deck.started_by)} color={memberColor(deck.started_by)} size="lg" />
              : <IconTile name="heart" filled />}
            <View style={{ flex: 1 }}>
              <T v="headline">{starter ? t('tonight.partnerLaunched', { name: memberName(deck.started_by) }) : t('tonight.yourDeck')}</T>
              <T color="muted">{deckSummary ?? ''}</T>
            </View>
          </View>
          {others.map((u) => (
            <PersonProgress key={u} name={memberName(u)} n={data?.progress.find((p) => p.user_id === u)?.swiped_count ?? 0} total={total} />
          ))}
          <Button block onPress={() => router.push(`/deck/${deck.id}`)}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              <Icon name="heart" filled size={20} color={c['on-accent']} />
              <Text style={[type.body, { color: c['on-accent'], fontWeight: '600' }]}>
                {myProgress?.swiped_count ? t('tonight.continueDeck') : t('tonight.startSwiping')}
              </Text>
            </View>
          </Button>
        </View>
      </Card>
    );
  } else if (deck && open) {
    // I'm done (or not eating): waiting for the others.
    const waitingFor = deck.who_eating.filter((u) => u !== userId && !data?.progress.find((p) => p.user_id === u)?.finished_at);
    const names = waitingFor.map(memberName).join(', ');
    main = (
      <View style={gap}>
        {waitingFor.map((u) => {
          const n = data?.progress.find((p) => p.user_id === u)?.swiped_count ?? 0;
          return (
            <Card key={u} tone="iris" style={{ gap: space(4), padding: space(6) }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
                <Avatar name={memberName(u)} color={memberColor(u)} size="lg" />
                <View style={{ flex: 1 }}>
                  <T v="headline">{n ? t('tonight.swiping', { name: memberName(u) }) : t('tonight.notStarted', { name: memberName(u) })}</T>
                  <T color="iris-strong">{t('tonight.justThem', { name: memberName(u) })}</T>
                </View>
              </View>
              {n > 0 && <PersonProgress n={n} total={total} />}
            </Card>
          );
        })}
        {waitingFor.length > 0 && (
          <Button block variant="iris" icon="bell" disabled={nudged} onPress={() => void nudge(deck.id)}>
            {nudged ? t('waiting.nudged') : t('waiting.nudge', { name: names })}
          </Button>
        )}
        {(data?.yeses.length ?? 0) > 0 && (
          <Section label={t('tonight.yourYes', { n: data!.yeses.length })} style={{ marginTop: -space(3) }}>
            <List>
              {data!.yeses.map((s) => (
                <ListRow key={s.recipe_id} onPress={() => openRecipe(s.recipe_id)}
                  icon={s.recipe ? <RowThumb recipe={s.recipe} /> : undefined}
                  title={s.recipe ? recipeTitle(s.recipe, locale) : ''}
                  trailing={s.verdict === 'must' ? <Tag tone="warning" icon="star">{t('swipe.must')}</Tag> : undefined} />
              ))}
            </List>
          </Section>
        )}
        <Button block variant="text" icon="reset" onPress={() => void resetDeck(deck.id)}>{t('waiting.reset')}</Button>
      </View>
    );
  } else {
    // No deck yet: dealing the deck is the only big action. New cards each
    // evening, to the mood about to be dealt; the best fit in front.
    const ask = isToday ? t('tonight.ask')
      : selected === coming[1] ? t('tonight.askTomorrow') : t('tonight.askOn', { day: weekday(selected) });
    const question = deck?.status === 'no_match' ? t('noMatch.again') : ask;
    main = (
      <View style={gap}>
        <Card style={{ gap: space(5), padding: space(5), borderRadius: radius['2xl'] }}>
          {/* The art panel is capped at 150px: the settings and the button carry the card. */}
          <DealArt seed={selected} mood={settings.mood} diet={diet} height={150} />
          {/* One line: smaller for a long question ("…on Wednesday?"). */}
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} accessibilityRole="header"
            style={{ marginHorizontal: space(2), marginTop: space(2), marginBottom: space(3) - space(5), color: c.ink, fontSize: 20, lineHeight: 24, fontWeight: '700', letterSpacing: -0.4 }}>
            {question}
          </Text>
          <DeckSettingsBar settings={settings} table={table} onOpen={openSettings} inCard />
          <Button block disabled={dealing} onPress={() => void deal()}>{dealing ? t('tonight.dealing') : t('tonight.deal')}</Button>
        </Card>
        {error && !settingsOpen && <Notice>{error}</Notice>}
        {/* Already know what to cook: plan it without a deck. */}
        <Button variant="text" onPress={() => setPickOpen(true)} style={{ marginTop: -space(2) }}>{t('tonight.pickRecipe')}</Button>
        {!shared && (
          <List>
            <ListRow href="/us/invite" tile="accent" icon={<Icon name="people" size={18} color={c['accent-text']} />} title={t('tonight.noPartner')} />
          </List>
        )}
        {upcomingSection}
        {groceriesCard}
      </View>
    );
  }

  return (
    <>
      <Screen tabs>
        {header}
        <View style={{ marginBottom: space(5) }}>
          <WeekStrip today={today} selected={selected} onSelect={selectDay} onWeek={moveWeek} week={week} dayOf={stripDay} />
        </View>
        <View key={selected}>{main}</View>
      </Screen>
      <DeckSettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} startOn={settingsView}
        title={isToday ? t('tonight.settingsTitle')
          : selected === coming[1] ? t('tonight.settingsTitleTomorrow') : t('tonight.settingsTitleOn', { day: weekday(selected) })}
        settings={settings} onApply={pick} table={table} diet={diet} error={error} />
      <WeekSheet open={weekOpen} onClose={() => setWeekOpen(false)} days={weekDays} today={today}
        onToggle={(d, on) => void toggleDay(d, on)}
        onUsual={() => {
          setWeekOpen(false);
          router.push('/us/plan');
        }}
        onCalendar={() => {
          setWeekOpen(false);
          router.push(`/calendar?from=${selected}`);
        }} />
      {rateOpen?.meal.recipe && (
        <RateSheet open onClose={() => setRateOpen(null)} recipe={rateOpen.meal.recipe} initialStars={rateOpen.stars}
          dateLabel={cap(longFormat.format(new Date(`${rateOpen.meal.for_date}T12:00:00Z`)))} rating={markOf(rateOpen.meal.recipe_id)} />
      )}
      <PickRecipeSheet open={pickOpen} onClose={() => setPickOpen(false)} onPick={(id) => void logMeal(id)}
        title={isPast ? undefined : t('tonight.pickTitle')} />
      {dayMeal?.recipe && (
        <DateSheet open={moveOpen} onClose={() => setMoveOpen(false)} title={t('tonight.moveTitle')} subtitle={recipeTitle(dayMeal.recipe, locale)}
          today={today} meals={moveMeals ?? new Map()} busy={moving || !moveMeals}
          action={(d) => (d && d !== selected && moveMeals?.has(d) ? t('tonight.moveSwap') : d ? t('tonight.moveTo', { day: dayNum(d) }) : t('tonight.move'))}
          note={(d) => {
            const other = d !== selected ? moveMeals?.get(d) : undefined;
            return other ? t('tonight.moveNote', { day: weekday(d), title: other.title, from: weekday(selected) }) : null;
          }}
          onPick={(d) => void moveMeal(dayMeal, d)} />
      )}
      {groceries && (
        <AddToListSheet open={listOpen} onClose={() => setListOpen(false)} meals={groceries.meals} />
      )}
    </>
  );
}
