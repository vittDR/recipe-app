// Your plate and the pot, part by part (logic/portions.ts planPlate, mirrored
// by my_portion() in SQL). The parts are worked out here from the recipe's
// lines, so a stale stored classification never decides a plate.
import { PLATE_PARTS, plateParts, platePartOf, type PartMacros, type PlatePart, type PlateParts } from '@logic/classify.ts';
import { scaleQuantity } from '@logic/groceries.ts';
import type { Catalog } from '@logic/ingredients.ts';
import { plateServings, type PartFactors } from '@logic/portions.ts';
import { loadCatalog } from './hooks.ts';
import { supabase } from './supabase.ts';
import type { MemberGoals, Recipe, RecipeIngredient } from './types.ts';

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

/** A plate's full macros; null where unknown. */
export interface Macros {
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fibre_g: number | null;
}

/** Each part of a serving times its factor, summed; null when no ingredient could be read. */
function partsTotal(parts: PlateParts | null, factors: PartFactors, key: keyof PartMacros): number | null {
  if (!parts || PLATE_PARTS.every((p) => parts[p].kcal === 0)) return null;
  return PLATE_PARTS.reduce((sum, p) => sum + parts[p][key] * factors[p], 0);
}

const uniform = (n: number): PartFactors => ({ protein: n, starch: n, veg: n, rest: n });

/** Macros for a plate made of these factors of each part of a serving. */
export function macrosOf(
  recipe: Pick<Recipe, 'kcal_per_serving' | 'protein_g_per_serving'>,
  parts: PlateParts | null,
  factors: PartFactors | null,
  servings: number,
  /** Known kcal and protein for this plate (my_portion()), else the stored per-serving ones times servings. */
  plate?: { kcal: number; protein_g: number } | null,
): Macros {
  const f = factors ?? uniform(servings);
  return {
    kcal: plate?.kcal ?? (recipe.kcal_per_serving != null ? recipe.kcal_per_serving * servings : null),
    protein_g: plate?.protein_g ?? (recipe.protein_g_per_serving != null ? recipe.protein_g_per_serving * servings : null),
    carbs_g: partsTotal(parts, f, 'carbs_g'),
    fat_g: partsTotal(parts, f, 'fat_g'),
    fibre_g: partsTotal(parts, f, 'fiber_g'),
  };
}
