// What the Us tab reads about this person (the web app's screens/Us.tsx
// loader): their taste rules, and their style by kind of plate from every
// choice they made, the same model the deck uses (style.ts), with what they
// set themselves. Null style until there's something to read it from.
import { useState } from 'react';
import { classifyRow, CLASSIFY_COLUMNS, type ClassifiableRow } from '@logic/classify.ts';
import type { Mood } from '@logic/deck.ts';
import { normaliseFilters } from '@logic/deckFilters.ts';
import type { Plate } from '@logic/plate.ts';
import { rowPlates } from '@logic/plate.ts';
import { macrosOf, splitPot, targetsOf } from '@logic/portions.ts';
import { recipeFeatures } from '@logic/preferences.ts';
import {
  signalsFor, type MealRow, type PortionRow, type StyleLevel, type SwipeRow, type TasteSignalRow,
} from '@logic/profile.ts';
import { fitStyle, observationsFor, styleSummary, type StyleRegion, withStyleEdits } from '@logic/style.ts';
import { useCatalog, useLive, useSave } from '@platform/hooks';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import type { TasteRule } from '@web/lib/types.ts';

export interface StyleProfile {
  rules: TasteRule[];
  /** Their style by kind of plate (style.ts styleSummary), and what they set themselves. */
  style: { summary: { region: StyleRegion; level: StyleLevel }[]; stated: [StyleRegion, StyleLevel][] } | null;
}

/** Choices the style is read from before the summary is shown: about a quiz's worth of a start. */
const STYLE_MIN_OBSERVATIONS = 5;

export function useStyleProfile() {
  const { userId, goals, household } = useSession();
  const ingredientCatalog = useCatalog();
  const save = useSave();
  const [edited, setEdited] = useState<Map<StyleRegion, StyleLevel>>(new Map());
  const { data, reload } = useLive<StyleProfile>(`us:${userId}:${ingredientCatalog ? 'c' : ''}`, async () => {
    const [r, swipes, signals, meals, portions] = await Promise.all([
      supabase.from('taste_rules').select('*').eq('user_id', userId!),
      supabase.from('swipes').select('user_id, deck_id, recipe_id, verdict, created_at, deck:decks(mood, filters)')
        .eq('user_id', userId!).order('created_at', { ascending: false }).limit(300),
      supabase.from('taste_signals').select('user_id, recipe_id, other_recipe_id, kind, value, deck_id, meal_id, created_at')
        .eq('user_id', userId!).order('created_at', { ascending: false }).limit(1000),
      supabase.from('meals').select('id, recipe_id, for_date, status, deck:decks(who_eating)')
        .eq('household_id', household!.id).eq('status', 'cooked').order('for_date', { ascending: false }).limit(200),
      // Own rows only (RLS): whether each card fit this person when it was dealt.
      supabase.from('member_portions').select('deck_id, recipe_id, user_id, fits').eq('user_id', userId!).limit(5000),
    ]);
    const one = <T,>(v: T | T[] | null | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
    const rows = {
      swipes: (must(swipes) as unknown as (SwipeRow & { deck: unknown })[])
        .map((x) => {
          const d = one(x.deck as { mood: Mood | null; filters: unknown } | null);
          return { ...x, mood: d?.mood ?? null, filters: normaliseFilters(d?.filters) };
        }),
      tasteSignals: must(signals) as TasteSignalRow[],
      meals: (must(meals) as unknown as (MealRow & { deck: unknown })[])
        .map((m) => ({ ...m, who_eating: one(m.deck as { who_eating: string[] } | null)?.who_eating ?? null })),
      portions: must(portions) as PortionRow[],
    };
    // Every recipe a choice was about, described the same way as for the deck (style edits are about none).
    const ids = [...new Set([
      ...[...rows.swipes, ...rows.meals].map((x) => x.recipe_id),
      ...rows.tasteSignals.flatMap((x) => [x.recipe_id, x.other_recipe_id ?? null]),
    ].filter((id): id is string => !!id))];
    const recipes = ids.length
      ? must(await supabase.from('recipes').select(`id, kcal_per_serving, protein_g_per_serving, ${CLASSIFY_COLUMNS}`).in('id', ids)) as unknown as
        (ClassifiableRow & { id: string; tags: string[]; kcal_per_serving: number | null; protein_g_per_serving: number | null })[]
      : [];
    const classes = new Map(recipes.map((x) => [x.id, ingredientCatalog ? classifyRow(x, ingredientCatalog) : null]));
    const features = new Map(recipes.map((x) => [x.id, recipeFeatures(x.tags, x.recipe_ingredients, classes.get(x.id))]));
    const plates = new Map<string, Plate[]>(ingredientCatalog
      ? recipes.map((x) => [x.id, rowPlates(x, ingredientCatalog, classes.get(x.id) ?? undefined)])
      : []);
    // The same profile the deck uses: quiz answers judged against today's goals.
    const byId = new Map(recipes.map((x) => [x.id, x]));
    const fitsNow = (id: string) => {
      const x = byId.get(id);
      const split = x && splitPot(macrosOf(x, classes.get(id)?.nutrition, classes.get(id)?.parts), [targetsOf(userId!, goals)]);
      return split ? split.plates[0].fits : null;
    };
    const mySignals = signalsFor(userId!, rows, (id) => features.get(id), fitsNow);
    const { observations, pairs, edits } = observationsFor(mySignals, (id) => plates.get(id));
    const style = ingredientCatalog && (observations.length >= STYLE_MIN_OBSERVATIONS || edits.length > 0)
      ? {
        summary: styleSummary(withStyleEdits(fitStyle(observations, pairs), edits)),
        stated: edits.map((e): [StyleRegion, StyleLevel] => [e.region, e.level]),
      }
      : null;
    // What was learned isn't shown as tastes: only what they said themselves (rules, the style edits).
    return { rules: must(r) as TasteRule[], style };
  });

  const setStyle = async (region: StyleRegion, level: StyleLevel) => {
    setEdited((e) => new Map(e).set(region, level));
    // The other kinds of plate move a little with it: read them again once it's saved.
    if (await save(supabase.from('taste_signals').upsert({ user_id: userId, kind: 'style', value: `${region}:${level}` }, { onConflict: 'user_id,key' }))) await reload();
  };

  return { data, edited, setStyle, reload };
}
