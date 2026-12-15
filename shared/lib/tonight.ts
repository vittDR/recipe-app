// Ce soir's logic (the app's features/tonight/TonightScreen.tsx draws it): one
// evening at a time, tonight by default. What it loads (the evening's deck, the
// week's meals and plan, the household's ratings), the deck settings it deals
// with, the groceries card's count, my plate of the evening's dinner, and the
// actions (deal, log, change, move, remove, nudge, reset, cook). The screens
// only draw it; the router is theirs, passed in as `actions`. Platform-free.
import { useEffect, useMemo, useRef, useState } from 'react';
import { combineProposals } from '@logic/groceries.ts';
import { filtersForDiet } from '@logic/deckFilters.ts';
import { loadCatalog, useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { callFunction, must, supabase } from '@platform/supabase';
import { addDays, daysBetween, isDate, isoWeekday, noonUTC, todayIn, weekOf } from './dates.ts';
import { everyone, type DeckSettings, type Table, useDeckLabels } from './deckOptions.ts';
import { householdDefaults, loadLastSettings, saveLastSettings, type LastSettings } from './deckSettings.ts';
import { useDiet } from './diet.ts';
import { useEaters } from './eaters.ts';
import { HOUSEHOLD_RECIPE } from './library.ts';
import { loadProposalsMany, type MealForList } from './listProposals.ts';
import { comingDays, cooksOn, useEveningName } from './plan.ts';
import { fetchPortion, myPlate, potQuantity } from './portion.ts';
import { INGREDIENT_SELECT } from './products.ts';
import { recipeEmoji, recipeTitle } from './recipeText.ts';
import { cap } from './text.ts';
import type {
  Deck, DeckMemberProgress, HouseholdRecipe, Meal, PlanDate, PlanDay, Recipe, RecipeIngredient, Verdict,
} from './types.ts';
import { eveningBadge, type SheetDay, type StripDay } from './weekStrip.ts';
import { groupBy } from './sets.ts';

export type MealRecipe = Pick<Recipe, 'id' | 'title' | 'language' | 'translations' | 'image_path' | 'tags' | 'total_min' | 'difficulty'
  | 'kcal_per_serving' | 'protein_g_per_serving' | 'servings'>;
export type PlannedMeal = Meal & { listed_at: string | null; recipe: MealRecipe | null; deck: { who_eating: string[]; extra_eaters: string[]; guests: number } | null };
export type RateMeal = { id: string; recipe_id: string; for_date: string; recipe: MealRecipe | null };
/** A dinner to come, for the Move sheet's month grid (Choice.tsx's DayMeal). */
export interface MoveMeal { title: string; image_path: string | null; cooked: boolean }

export interface TonightData {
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

/** Everything Ce soir shows for an evening and the week (strip) it is in, plus the coming evenings. */
export async function loadTonight(householdId: string, userId: string, selected: string, week: string[], coming: string[]): Promise<TonightData> {
  // The strip's week, and the coming evenings (the groceries and what's coming).
  const days = [...new Set([...week, ...coming])];
  const [decks, meals, plan, dates, marks, mine, lastAny, running] = await Promise.all([
    supabase.from('decks').select('*').eq('household_id', householdId).eq('for_date', selected)
      .neq('status', 'closed').order('created_at', { ascending: false }).limit(1),
    supabase.from('meals').select(`id, for_date, recipe_id, status, deck_id, listed_at, deck:decks(who_eating, extra_eaters, guests), recipe:recipes(${MEAL_RECIPE})`)
      .eq('household_id', householdId).in('for_date', days),
    supabase.from('plan_days').select('*').eq('household_id', householdId),
    supabase.from('plan_dates').select('*').eq('household_id', householdId).in('for_date', days),
    supabase.from('household_recipes').select(HOUSEHOLD_RECIPE).eq('household_id', householdId),
    supabase.from('decks').select('max_minutes, mood, filters, created_at').eq('household_id', householdId)
      .eq('started_by', userId).order('created_at', { ascending: false }).limit(1),
    supabase.from('decks').select('who_eating, extra_eaters').eq('household_id', householdId)
      .order('created_at', { ascending: false }).limit(1),
    supabase.from('decks').select('for_date, started_by').eq('household_id', householdId).eq('status', 'open')
      .in('for_date', week).order('created_at', { ascending: false }),
  ]);
  const householdMarks = must(marks) as HouseholdRecipe[];
  const deck = (must(decks) as Deck[])[0] ?? null;
  const [progress, yeses, cards] = deck
    ? await Promise.all([
      supabase.from('deck_members').select('*').eq('deck_id', deck.id),
      supabase.from('swipes').select('recipe_id, verdict, created_at, recipe:recipes(title, language, translations, image_path, tags)')
        .eq('deck_id', deck.id).eq('user_id', userId).neq('verdict', 'pass').order('created_at'),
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
}

/** The groceries card: the meals not yet sent to the list, and how many lines (and lines to buy) they make. */
export async function loadTonightGroceries(householdId: string, unlisted: PlannedMeal[], members: string[], shortDays: readonly string[]) {
  const ingredients = must(await supabase.from('recipe_ingredients').select(INGREDIENT_SELECT)
    .in('recipe_id', unlisted.map((m) => m.recipe_id)).order('position')) as RecipeIngredient[];
  // One pot: everyone eating, each plate scaled part by part, as on the match screen.
  const byRecipe = groupBy(ingredients, (i) => i.recipe_id);
  const linesOf = (m: PlannedMeal) => byRecipe.get(m.recipe_id) ?? [];
  const [pots, catalog] = await Promise.all([
    Promise.all(unlisted.map((m) => fetchPortion(m.recipe as Recipe, linesOf(m), {
      eaters: m.deck?.who_eating ?? members, extra: m.deck?.extra_eaters ?? null, guests: m.deck?.guests ?? 0,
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
  const lines = combineProposals(await loadProposalsMany(householdId, lists.map((l) => l.ingredients)),
    (k, i) => potQuantity(i, lists[k].recipe.servings, { factors: lists[k].potFactors, servings: lists[k].potServings }, catalog));
  return { meals: lists, total: lines.length, toBuy: lines.filter((l) => l.add).length };
}

/** My plate of a dinner, as the recipe page works it out (my_portion(), each part scaled to my goals). */
export async function loadPlate(recipe: Recipe) {
  const ingredients = must(await supabase.from('recipe_ingredients').select(INGREDIENT_SELECT)
    .eq('recipe_id', recipe.id).order('position')) as RecipeIngredient[];
  const p = await fetchPortion(recipe, ingredients);
  return { recipeId: recipe.id, plate: p && { kcal: p.kcal, protein_g: p.protein_g } };
}

/** The dinners to come, by date, for the Move sheet's month grid. */
export async function loadMoveMeals(householdId: string, today: string, locale: string): Promise<Map<string, MoveMeal>> {
  const rows = must(await supabase.from('meals').select('for_date, status, recipe:recipes(title, language, translations, image_path)')
    .eq('household_id', householdId).gte('for_date', today).neq('status', 'skipped')) as unknown as
    { for_date: string; status: string; recipe: Pick<Recipe, 'title' | 'language' | 'translations' | 'image_path'> | null }[];
  return new Map(rows.filter((m) => m.recipe).map((m) => [m.for_date,
    { title: recipeTitle(m.recipe!, locale), image_path: m.recipe!.image_path, cooked: m.status === 'cooked' }]));
}

/** What Ce soir asks of its app: the router, the confirmation sheet and the photo URLs. */
export interface TonightActions {
  /** Opens a screen (a deck, a recipe, cooking mode). */
  navigate: (path: string) => void;
  /** Switches Ce soir to another evening: null is tonight (no ?date=). */
  setDate: (date: string | null) => void;
  confirm: (question: string, opts: { confirmLabel: string; detail?: string }) => Promise<boolean>;
  /** A dish's thumbnail URL, for the week strip. */
  thumbUrl: (path: string | null) => string | null;
  /** Development builds: the deal-deck error code goes to the console (it is only shown as "something went wrong"). */
  debug?: boolean;
  /**
   * deal-deck answered (the deck's id, or null when it failed): resolves when
   * the deal loader is ready to hand over (lib/dealLoader.ts, at the loader's next
   * natural break), before the deck opens or the error shows.
   */
  dealt?: (deckId: string | null) => Promise<void>;
}

/**
 * Ce soir for the evening asked for (`requested`, from ?date= or the older
 * ?day=; tonight when missing or not a date).
 */
export function useTonight(requested: string | null | undefined, actions: TonightActions) {
  const { navigate, setDate, confirm, thumbUrl, debug, dealt } = actions;
  const { t, tn, list, locale } = useI18n();
  const { userId, profile, household, members, memberName, memberColor, goals } = useSession();
  const save = useSave();
  const labels = useDeckLabels();
  const { data: eaters } = useEaters();
  const tz = household!.timezone;
  const today = todayIn(tz);

  const [picked, setPicked] = useState<DeckSettings | null>(null);
  const [remembered, setRemembered] = useState(() => loadLastSettings(userId!));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsView, setSettingsView] = useState<'main' | 'filters'>('main');
  const openSettings = (view: 'main' | 'filters') => {
    setSettingsView(view);
    setSettingsOpen(true);
  };
  const [listOpen, setListOpen] = useState(false);
  const [weekOpen, setWeekShown] = useState(false);
  // The week This week shows: its own, turned with its arrows without touching Ce soir; null, the selected evening's.
  const [sheetMonday, setSheetMonday] = useState<string | null>(null);
  /** Opens This week on the selected evening's week (wherever it was last turned to), or closes it. */
  const setWeekOpen = (show: boolean) => {
    if (show) setSheetMonday(null);
    setWeekShown(show);
  };
  const [dealing, setDealing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nudged, setNudged] = useState(false);
  const [rateOpen, setRateOpen] = useState<{ meal: RateMeal; stars?: number } | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moving, setMoving] = useState(false);

  // Any evening, from the strip, the calendar or a link. The strip and This week show Monday to Sunday of its week.
  const coming = comingDays(tz);
  const selected = isDate(requested) ? requested : today;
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
    setDate(date === today ? null : date);
  };
  // Swiping the strip: the same evening a week before or after.
  const moveWeek = (step: -1 | 1) => selectDay(addDays(selected, 7 * step));
  const backToTonight = () => selectDay(today);

  // The art, the protein choices and the deck follow this person's diet.
  const diet = useDiet();
  const { data, loading, set, reload } = useLive<TonightData>(
    `tonight:${household!.id}:${today}:${selected}`,
    () => loadTonight(household!.id, userId!, selected, week, coming),
    [
      { table: 'decks', filter: `household_id=eq.${household!.id}` },
      { table: 'meals', filter: `household_id=eq.${household!.id}` },
      { table: 'plan_dates', filter: `household_id=eq.${household!.id}` },
      { table: 'household_recipes', filter: `household_id=eq.${household!.id}` },
    ],
  );

  // This week turned to another week than the selected evening's: that week's one-off evenings,
  // loaded on their own (the regular schedule, plan_days, comes with Ce soir's data).
  const sheetStart = sheetMonday ?? week[0];
  const sheetOwn = weekOpen && sheetStart !== week[0];
  const sheetWeek = weekOf(sheetStart);
  const { data: sheetData, set: setSheetData } = useLive<{ monday: string; dates: PlanDate[] }>(
    sheetOwn ? `tonight-week:${household!.id}:${sheetStart}` : null,
    async () => ({
      monday: sheetStart,
      dates: must(await supabase.from('plan_dates').select('*').eq('household_id', household!.id).in('for_date', sheetWeek)) as PlanDate[],
    }),
    [{ table: 'plan_dates', filter: `household_id=eq.${household!.id}` }],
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
  // The week's dinners, running decks and ratings by date and recipe, read once per load:
  // the strip, the rate prompt and the evening's card all look them up.
  const lookups = useMemo(() => {
    const meals = new Map<string, TonightData['meals'][number]>();
    for (const m of data?.meals ?? []) if (m.status !== 'skipped' && m.recipe && !meals.has(m.for_date)) meals.set(m.for_date, m);
    const running = new Map<string, TonightData['running'][number]>();
    for (const d of data?.running ?? []) if (!running.has(d.for_date)) running.set(d.for_date, d);
    return { meals, running, marks: new Map((data?.marks ?? []).map((x) => [x.recipe_id, x])) };
  }, [data?.meals, data?.running, data?.marks]);
  const mealOn = (date: string) => lookups.meals.get(date);
  const runningOn = lookups.running;
  const markOf = (recipeId: string) => lookups.marks.get(recipeId) ?? null;
  const unlistedKey = unlisted.map((m) => m.id).join(',');
  const shortDays = list('plan.days');

  const { data: groceries } = useLive<{ meals: MealForList[]; total: number; toBuy: number }>(
    unlistedKey ? `tonight-groceries:${unlistedKey}` : null,
    () => loadTonightGroceries(household!.id, unlisted, members.map((x) => x.user_id), shortDays),
  );

  // My plate of the evening's dinner, as the recipe page works it out (my_portion(),
  // each part scaled to my goals), so the two show the same kcal and protein.
  const selectedRecipe = mealOn(selected)?.recipe as Recipe | undefined;
  const goalsKey = goals ? `${goals.dinner_kcal ?? ''}:${goals.dinner_protein_g ?? ''}:${goals.servings ?? ''}` : '';
  const { data: selectedPortion } = useLive<{ recipeId: string; plate: { kcal: number; protein_g: number } | null }>(
    selectedRecipe ? `tonight-plate:${selectedRecipe.id}:${goalsKey}` : null,
    () => loadPlate(selectedRecipe!),
  );
  /** My plate of a dinner: worked out on the server when loaded, else from the recipe and my goals. */
  const plateOf = (r: MealRecipe) => (selectedPortion?.recipeId === r.id && selectedPortion.plate ? selectedPortion.plate : myPlate(r, goals));

  // Switched in This week: shown at once, saved in the background.
  const toggleDay = async (date: string, cook: boolean) => {
    const row: PlanDate = { household_id: household!.id, for_date: date, cook_at_home: cook };
    set((d) => d && { ...d, dates: [...d.dates.filter((x) => x.for_date !== date), row] });
    setSheetData((d) => d && { ...d, dates: [...d.dates.filter((x) => x.for_date !== date), row] });
    await save(supabase.from('plan_dates').upsert({ household_id: household!.id, for_date: date, cook_at_home: cook }));
  };

  const deal = async () => {
    setDealing(true);
    setError(null);
    let deckId: string;
    try {
      const res = await callFunction<{ deck_id: string }>('deal-deck', {
        who_eating: settings.members, extra_eaters: settings.eaters, guests: settings.guests, max_minutes: settings.maxMinutes, mood: settings.mood, filters: settings.filters, for_date: selected,
      }, 30_000);
      deckId = res.deck_id;
    } catch (e) {
      // The function's error code: shown only as "something went wrong", so keep it for development.
      if (debug) console.warn('deal-deck failed:', e instanceof Error ? e.message : e);
      // The loader stops once the card under way has landed, then fades back to Ce soir.
      await dealt?.(null);
      // No recipe fits: the settings are what to change, so they open. Anything else (offline): say so under the hero.
      if (e instanceof Error && e.message === 'no_recipes') {
        setError(t('tonight.noRecipes'));
        openSettings('main');
      } else {
        setError(t('tonight.dealFailed'));
      }
      setDealing(false);
      return;
    }
    // The loader loads the deck and its first card, and waits for a card to land on top.
    await dealt?.(deckId);
    setSettingsOpen(false);
    setDealing(false);
    navigate(`/deck/${deckId}`);
  };

  const logMeal = async (recipeId: string) => {
    setPickOpen(false);
    await save(supabase.from('meals').upsert(
      { household_id: household!.id, for_date: selected, recipe_id: recipeId, status: 'cooked' },
      { onConflict: 'household_id,for_date' },
    ));
  };

  // A decided dinner can change (design/HANDOFF-redesign §3). Days inside a sentence
  // ("Move to Saturday 12", "Déplacer au samedi 12"): as the locale writes them mid-sentence.
  const weekday = (d: string) => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(noonUTC(d));
  // Built by hand: Intl writes "12 Saturday" in some English locales.
  const dayNum = (d: string) => `${weekday(d)} ${Number(d.slice(8))}`;
  /** "Tonight", "Tomorrow" or "On Saturday" versions of a sentence about the selected evening. */
  const forEvening = (tonight: string, tomorrow: string, on: (day: string) => string) =>
    isToday ? tonight : selected === coming[1] ? tomorrow : on(weekday(selected));
  const changeMeal = async (meal: PlannedMeal) => {
    const detail = forEvening(t('tonight.changeDetailTonight'), t('tonight.changeDetailTomorrow'), (day) => t('tonight.changeDetailOn', { day }));
    if (!(await confirm(t('tonight.changeQuestion'), { confirmLabel: t('tonight.changeConfirm'), detail }))) return;
    // Dropped without telling the others (the new match will), then straight to a new deck for the evening.
    if (await save(supabase.rpc('change_meal', { p_meal: meal.id }))) await deal();
  };
  // The dinners to come, by date, for the Move sheet's month grid.
  const { data: moveMeals } = useLive<Map<string, MoveMeal>>(moveOpen ? `move-meals:${household!.id}:${today}:${locale}` : null,
    () => loadMoveMeals(household!.id, today, locale), [{ table: 'meals', filter: `household_id=eq.${household!.id}` }]);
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
  // The Move sheet's button and note for a picked date.
  const moveAction = (d: string | null) => (d && d !== selected && moveMeals?.has(d) ? t('tonight.moveSwap') : d ? t('tonight.moveTo', { day: dayNum(d) }) : t('tonight.move'));
  const moveNote = (d: string) => {
    const other = d !== selected ? moveMeals?.get(d) : undefined;
    return other ? t('tonight.moveNote', { day: weekday(d), title: other.title, from: weekday(selected) }) : null;
  };
  const removeMeal = async (meal: PlannedMeal) => {
    if (!(await confirm(t('tonight.removeQuestion'), { confirmLabel: t('tonight.removeConfirm'), detail: t('tonight.removeDetail') }))) return;
    if (await save(supabase.rpc('remove_meal', { p_meal: meal.id }), t('tonight.removed'))) await reload();
  };

  const nudge = async (deckId: string) => {
    const res = await supabase.rpc('nudge', { p_deck: deckId });
    if (await save(Promise.resolve(res))) setNudged(res.data !== false);
  };

  // Starts the evening over: the deck is closed (everyone's swipes on it with it) and a new one can be dealt.
  const resetDeck = async (deckId: string) => {
    if (!(await confirm(t('waiting.resetQuestion'), { confirmLabel: t('waiting.resetConfirm'), detail: t('waiting.resetDetail') }))) return;
    if (await save(supabase.rpc('close_deck', { p_deck: deckId }))) {
      setNudged(false);
      await reload();
    }
  };

  const cook = async (meal: PlannedMeal) => {
    await save(supabase.from('meals').update({ status: 'cooked' }).eq('id', meal.id));
    navigate(`/recipes/${meal.recipe_id}/cook`);
  };
  const openRecipe = (id: string) => navigate(`/recipes/${id}`);

  const longFormat = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  /** "Saturday 12 December", capitalised: the title's overline, the rating sheet's date. */
  const longDate = (date: string) => cap(longFormat.format(noonUTC(date)));
  // Coming up: "Tomorrow · Thu 10", "Fri 11" (the weekday names are those the strip uses).
  const dayLabel = (date: string, weekdayNames: readonly string[]) => {
    const short = `${weekdayNames[isoWeekday(date) - 1]} ${Number(date.slice(8))}`;
    const near = date === today ? t('tonight.title') : date === coming[1] ? t('tonight.tomorrow') : null;
    return near ? `${near} · ${short}` : cap(short);
  };

  // An evening eaten and not rated yet opens on its rating, however it was reached
  // (the strip, the calendar, a link); once per evening, so closing it stays closed.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!data || data.forDate !== selected || asked.current.has(selected)) return;
    if (data.deck?.status === 'open') return;
    const meal = mealOn(selected);
    if (!meal || !(selected < today || meal.status === 'cooked')) return;
    const mark = markOf(meal.recipe_id);
    if (mark?.stars || mark?.favorite) return;
    asked.current.add(selected);
    setRateOpen({ meal: { id: meal.id, recipe_id: meal.recipe_id, for_date: meal.for_date, recipe: meal.recipe } });
  }, [data, selected, today]);

  // The week (strip, meals) carries over while another evening's deck loads.
  const dayLoading = !data || data.forDate !== selected;
  const deck = dayLoading ? null : data?.deck ?? null;
  const open = deck?.status === 'open';
  const dayMeal = mealOn(selected);
  // Everything else still to cook this week, today included when looking at another evening.
  const upcoming = planned.filter((m) => m.for_date !== selected);
  const myProgress = deck ? data?.progress.find((p) => p.user_id === userId) : undefined;
  const iAmEating = !!deck && deck.who_eating.includes(userId!);
  const iSwipe = open && iAmEating && !myProgress?.finished_at;
  const total = data?.total || 15;
  const deckSummary = deck && labels.summary({
    members: deck.who_eating, eaters: deck.extra_eaters ?? [], guests: deck.guests ?? 0, maxMinutes: deck.max_minutes, mood: deck.mood, filters: deck.filters ?? {},
  }, table);
  const progressOf = (u: string) => data?.progress.find((p) => p.user_id === u);

  // Each evening of the strip, as Ce soir would show it: a running deck first, then the dish.
  // Also the weeks either side while the strip is dragged (their dishes come with that week's data).
  const stripDay = (date: string): StripDay => {
    const meal = mealOn(date);
    const badge = eveningBadge(date, today, { running: runningOn.get(date), meal, mark: meal && markOf(meal.recipe_id) });
    if (badge?.state === 'deck') {
      return { date, state: 'deck', starter: { name: memberName(badge.startedBy), color: memberColor(badge.startedBy) } };
    }
    if (badge && meal) {
      return { date, state: badge.state, photo: thumbUrl(meal.recipe!.image_path), emoji: recipeEmoji(meal.recipe!.title, meal.recipe!.tags), stars: badge.stars };
    }
    // A past evening is what happened: nothing logged reads as out.
    return { date, state: date >= today && cooksOn(date, data?.plan, data?.dates) ? 'open' : 'out' };
  };
  // This week's sheet: the same Monday to Sunday, each evening to come switched in or out.
  // Its own week once turned; until that week's evenings load, its switches wait (they'd show the regular schedule).
  const sheetDates = sheetOwn ? (sheetData?.monday === sheetStart ? sheetData.dates : undefined) : data?.dates;
  const weekDays: SheetDay[] = sheetWeek.map((date) => ({ date, together: cooksOn(date, data?.plan, sheetDates) }));
  const weekLoading = !data || (sheetOwn ? !sheetDates : weekOf(data.forDate)[0] !== week[0]);
  /** This week's arrows: the week before or after, Ce soir stays where it is. */
  const turnSheetWeek = (step: -1 | 1) => setSheetMonday(addDays(sheetStart, 7 * step));
  /**
   * Where This week's calendar button opens the calendar (?from=, ringed there): the selected
   * evening while the sheet shows its week; turned elsewhere, that week (today in it, else its Monday).
   */
  const calendarFrom = !sheetOwn ? selected : sheetWeek.includes(today) ? today : sheetWeek[0];
  /** This week's way back: the week today is in. */
  const sheetThisWeek = () => setSheetMonday(weekOf(today)[0]);

  // The groceries card's line: listed already, nothing to buy, or how many things for which evening(s).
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
  // Shown once there are meals to cook and their count is known (or all are on the list).
  const showGroceries = planned.length > 0 && (unlisted.length === 0 || !!groceries);
  const canAddGroceries = unlisted.length > 0 && !!groceries && groceries.toBuy > 0;

  return {
    // The evening
    today, coming, selected, week, isToday, isPast, titleOf, eveningName, selectDay, moveWeek, backToTonight, longDate, dayLabel, weekday, dayNum, forEvening,
    // Data
    diet, data, loading, dayLoading, deck, open, dayMeal, upcoming, myProgress, iSwipe, total, deckSummary, progressOf, markOf, plateOf,
    stripDay, weekDays, weekLoading, turnSheetWeek, sheetThisWeek, calendarFrom, groceries, groceriesLine, showGroceries, canAddGroceries,
    // Deck settings
    table, settings, pick, settingsOpen, setSettingsOpen, settingsView, openSettings, dealing, error, deal,
    // Sheets
    listOpen, setListOpen, weekOpen, setWeekOpen, rateOpen, setRateOpen, pickOpen, setPickOpen, moveOpen, setMoveOpen, moving, moveMeals,
    moveAction, moveNote,
    // Actions
    toggleDay, logMeal, changeMeal, moveMeal, removeMeal, nudge, nudged, resetDeck, cook, openRecipe,
  };
}
