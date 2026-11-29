// Your plate and the pot, part by part (logic/portions.ts planPlate, mirrored
// by my_portion() in SQL). The parts are worked out here from the recipe's
// lines, so a stale stored classification never decides a plate.
import { plateParts, platePartOf, type PlatePart } from '@logic/classify.ts';
import { scaleQuantity } from '@logic/groceries.ts';
import type { Catalog } from '@logic/ingredients.ts';
import type { PartFactors } from '@logic/portions.ts';
import { loadCatalog } from './hooks.ts';
import { supabase } from './supabase.ts';
import type { Recipe, RecipeIngredient } from './types.ts';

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

/**
 * Your share of the lines that are scaled to you, when it isn't simply your
 * servings of everything: the protein, the starch base and the vegetables.
 * Empty when you eat alone (the pot is your plate) or your plate is even.
 */
export function myPlateLines(ingredients: RecipeIngredient[], recipeServings: number, portion: Portion | null, catalog: Catalog | null): RecipeIngredient[] {
  const f = portion?.factors;
  if (!f || !portion || !catalog || portion.pot_servings <= portion.servings) return [];
  const even = (['protein', 'starch', 'veg'] as const).every((p) => Math.abs(f[p] - portion.servings) < 0.01);
  if (even) return [];
  return ingredients
    .filter((i) => !i.optional && i.quantity !== null && partOf(i, catalog) !== 'rest')
    .map((i) => ({ ...i, quantity: potQuantity(i, recipeServings, { factors: f }, catalog) }));
}
