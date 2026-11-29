// Your plate and the pot, part by part (logic/portions.ts planPlate, mirrored
// by my_portion() in SQL). The parts are worked out here from the recipe's
// lines, so a stale stored classification never decides a plate.
import { plateParts, platePartOf, traitsOf, type PlatePart } from '@logic/classify.ts';
import { scaleQuantity } from '@logic/groceries.ts';
import { gramsOf, type Catalog } from '@logic/ingredients.ts';
import { macrosOf, plateServings, splitPot, targetsOf, type PartFactors } from '@logic/portions.ts';
import { loadCatalog } from './hooks.ts';
import { supabase } from './supabase.ts';
import type { Member, MemberGoals, Recipe, RecipeIngredient } from './types.ts';

export interface Portion {
  kcal: number;
  protein_g: number;
  /** The servings you set for yourself. */
  servings: number;
  /** Everyone's servings at the table. */
  pot_servings: number;
  fits: boolean;
  /** How much of each part of a serving is on your plate. */
  factors: PartFactors | null;
  /** The same, summed over everyone at the table: what goes in the pot. */
  pot_factors: PartFactors | null;
}

/** Your plate for a recipe, for everyone in the household or the deck's eaters. */
export async function fetchPortion(
  recipe: Pick<Recipe, 'id' | 'servings'>,
  ingredients: RecipeIngredient[],
  table?: { eaters?: string[] | null; extra?: string[] | null },
): Promise<Portion | null> {
  const catalog = await loadCatalog().catch(() => null);
  const parts = catalog
    ? plateParts(ingredients.map((i) => ({ quantity: i.quantity, unit: i.unit, catalog: catalog.find(i.name) })), recipe.servings)
    : null;
  const { data } = await supabase.rpc('my_portion', {
    p_recipe: recipe.id, p_eaters: table?.eaters ?? null, p_extra: table?.extra ?? null, p_parts: parts,
  });
  return ((data ?? []) as Portion[])[0] ?? null;
}

/** The part of the plate a line belongs to. */
export function partOf(i: Pick<RecipeIngredient, 'name'>, catalog: Catalog | null): PlatePart {
  return platePartOf(catalog?.find(i.name));
}

/** A line's quantity for the pot: its part's share of everyone's plates. */
export function potQuantity(
  i: Pick<RecipeIngredient, 'name' | 'quantity'>,
  recipeServings: number,
  pot: { factors?: PartFactors | null; servings?: number | null } | null | undefined,
  catalog: Catalog | null,
): number | null {
  const factor = pot?.factors?.[partOf(i, catalog)] ?? pot?.servings ?? recipeServings;
  return scaleQuantity(i.quantity, recipeServings, factor);
}

/** The lines with their quantities scaled by part. */
export function scaleLines(
  ingredients: RecipeIngredient[],
  recipeServings: number,
  pot: { factors?: PartFactors | null; servings?: number | null } | null | undefined,
  catalog: Catalog | null,
): RecipeIngredient[] {
  return ingredients.map((i) => ({ ...i, quantity: potQuantity(i, recipeServings, pot, catalog) }));
}

/** The kcal and protein on one person's plate. */
export interface Plate {
  kcal: number;
  protein_g: number;
}

/**
 * My plate of a recipe from its stored macros alone: its serving times the
 * servings my plate starts from (one with a calorie goal, plateServings).
 * Where there's no my_portion() call (lists, the decided card) it stands in
 * for it; my_portion() also scales each part to my goals.
 */
export function myPlate(
  recipe: Pick<Recipe, 'kcal_per_serving' | 'protein_g_per_serving'>,
  goals: Pick<MemberGoals, 'dinner_kcal' | 'servings'> | null | undefined,
): Plate | null {
  if (!recipe.kcal_per_serving || recipe.kcal_per_serving <= 0) return null;
  const n = plateServings({ dinnerKcal: goals?.dinner_kcal ?? null, servings: goals?.servings ?? null });
  return { kcal: recipe.kcal_per_serving * n, protein_g: (recipe.protein_g_per_serving ?? 0) * n };
}

/** One person's plate at the table: how much of each part, and its kcal and protein. */
export interface TablePlate {
  id: string;
  name: string;
  color: string | null;
  /** A household member (with goals) or an extra eater (a fixed portion). */
  member: boolean;
  servings: number;
  kcal: number;
  protein_g: number;
  factors: PartFactors;
}

/**
 * Everyone's plate at the table, the caller first: members scaled part by
 * part to their goals (logic/portions.ts, as my_portion() does), extra eaters
 * at their portion of every part. Their sum is the pot. Null when the recipe
 * has no calories to work from.
 */
export async function fetchTablePlates(
  recipe: Pick<Recipe, 'servings' | 'kcal_per_serving' | 'protein_g_per_serving'>,
  ingredients: RecipeIngredient[],
  members: Member[],
  userId: string,
  householdId: string,
): Promise<TablePlate[] | null> {
  const kcal = recipe.kcal_per_serving ?? 0;
  if (kcal <= 0) return null;
  const ids = members.map((m) => m.user_id);
  const [catalog, goals, extra] = await Promise.all([
    loadCatalog().catch(() => null),
    supabase.from('member_goals').select('*').in('user_id', ids),
    supabase.from('household_eaters').select('id, name, portion').eq('household_id', householdId).order('created_at'),
  ]);
  const parts = catalog
    ? plateParts(ingredients.map((i) => ({ quantity: i.quantity, unit: i.unit, catalog: catalog.find(i.name) })), recipe.servings)
    : null;
  const byUser = new Map(((goals.data ?? []) as MemberGoals[]).map((g) => [g.user_id, g]));
  const ordered = [...members].sort((a, b) => Number(b.user_id === userId) - Number(a.user_id === userId));
  const split = splitPot(macrosOf(recipe, null, parts), ordered.map((m) => targetsOf(m.user_id, byUser.get(m.user_id))));
  if (!split) return null;
  const plates: TablePlate[] = split.plates.map((p, k) => ({
    id: p.userId, name: ordered[k].profile?.first_name ?? '', color: ordered[k].profile?.color ?? null, member: true,
    servings: p.servings, kcal: p.kcal, protein_g: p.proteinG, factors: p.factors,
  }));
  for (const e of (extra.data ?? []) as { id: string; name: string; portion: number }[]) {
    plates.push({
      id: e.id, name: e.name, color: null, member: false, servings: e.portion,
      kcal: kcal * e.portion, protein_g: (recipe.protein_g_per_serving ?? 0) * e.portion,
      factors: { protein: e.portion, starch: e.portion, veg: e.portion, rest: e.portion },
    });
  }
  return plates;
}

/** Below this many grams per serving, a line flavours the dish (a shallot, chives) rather than fills the plate. */
export const CORE_MIN_G_PER_SERVING = 25;

/**
 * The lines worth splitting between plates: the protein, the starch and the
 * vegetables, as they're served. What goes into a sauce (stock, cream, yogurt,
 * cheese, passata: any line with a sauce trait), fats, seasonings, staples,
 * aromatics and herbs (too little to count, CORE_MIN_G_PER_SERVING) and
 * optional lines stay in the pot.
 */
export function coreLines(ingredients: RecipeIngredient[], recipeServings: number, catalog: Catalog | null): RecipeIngredient[] {
  const servings = recipeServings > 0 ? recipeServings : 1;
  return ingredients.filter((i) => {
    if (i.optional || i.is_staple || i.quantity === null) return false;
    const entry = catalog?.find(i.name);
    if (entry?.is_staple || entry?.seasoning) return false;
    if (traitsOf(entry).some((t) => t.kind === 'sauce')) return false;
    if (partOf(i, catalog) === 'rest') return false;
    const grams = gramsOf(i, entry);
    return grams === null || grams / servings >= CORE_MIN_G_PER_SERVING;
  });
}
