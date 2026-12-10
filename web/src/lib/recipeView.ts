// A recipe page's data, the same in both apps (web components/RecipeView.tsx,
// the native app's features/recipes/RecipeView.tsx): the recipe, its
// ingredients, the pot and every plate at the table, what is probably at home,
// how often it was eaten and the household's rating. Platform-free.
import { useMemo } from 'react';
import { todayIn, useLive } from '@platform/hooks';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { HOUSEHOLD_RECIPE } from './library.ts';
import { loadProposals } from './listProposals.ts';
import { fetchPortion, fetchTablePlates, type Portion, type TablePlate } from './portion.ts';
import { INGREDIENT_SELECT } from './products.ts';
import type { HouseholdRecipe, Recipe, RecipeIngredient } from './types.ts';

/** Who's at the table: a deck's eaters. Left out, everyone in the household. */
export interface Table {
  eaters: string[];
  extra?: string[] | null;
  /** Guests at the table: a plain portion each. */
  guests?: number | null;
}

export interface RecipeData {
  recipe: Recipe;
  ingredients: RecipeIngredient[];
  portion: Portion | null;
  /** Everyone's plate at the table, you first. */
  plates: TablePlate[] | null;
  /** Ingredient ids probably at home. */
  atHome: Set<string>;
  cooked: number;
  /** The household's rating and heart. */
  mark: HouseholdRecipe | null;
}

/** The recipe page's data (live on the household's ratings), and the one meal its Add to list sheet takes. */
export function useRecipeData(id: string, table: Table | undefined) {
  const { household, members, userId } = useSession();
  const today = todayIn(household!.timezone);
  const tableKey = table ? `:${[...table.eaters].sort().join(',')}+${[...(table.extra ?? [])].sort().join(',')}+${table.guests ?? 0}` : '';
  const live = useLive<RecipeData>(`recipe:${id}${tableKey}`, async () => {
    const [r, ings, cooked, mark] = await Promise.all([
      supabase.from('recipes').select('*').eq('id', id).single(),
      supabase.from('recipe_ingredients').select(INGREDIENT_SELECT).eq('recipe_id', id).order('position'),
      // Cooked, or planned for an evening that's past: eaten all the same.
      supabase.from('meals').select('id', { count: 'exact', head: true })
        .eq('household_id', household!.id).eq('recipe_id', id).neq('status', 'skipped')
        .or(`status.eq.cooked,for_date.lt.${today}`),
      supabase.from('household_recipes').select(HOUSEHOLD_RECIPE).eq('household_id', household!.id).eq('recipe_id', id).maybeSingle(),
    ]);
    const recipe = must(r) as Recipe;
    const ingredients = must(ings) as RecipeIngredient[];
    // Everyone at the table, each plate scaled part by part.
    const at = table && { eaters: table.eaters, extra: table.extra ?? [], guests: table.guests ?? 0 };
    const [proposals, portion, plates] = await Promise.all([
      loadProposals(household!.id, ingredients),
      fetchPortion(recipe, ingredients, at),
      fetchTablePlates(recipe, ingredients, members, userId!, household!.id, at).catch(() => null),
    ]);
    return {
      recipe,
      ingredients,
      portion,
      plates,
      atHome: new Set(proposals.filter((x) => !x.add).map((x) => x.ingredient.id)),
      cooked: cooked.count ?? 0,
      mark: (mark.data as HouseholdRecipe | null) ?? null,
    };
  }, [{ table: 'household_recipes', filter: `household_id=eq.${household!.id}` }]);
  const { data } = live;
  const listMeals = useMemo(() => (data
    ? [{ recipe: data.recipe, ingredients: data.ingredients, potServings: data.portion?.pot_servings, potFactors: data.portion?.pot_factors }]
    : []), [data]);
  return { ...live, listMeals };
}
