import type { Recipe } from './types.ts';

/** The kcal and protein on one person's plate. */
export interface Plate {
  kcal: number;
  protein_g: number;
}

/** My plate of a recipe: its serving times my servings, as `my_portion` works it out. */
export function myPlate(recipe: Pick<Recipe, 'kcal_per_serving' | 'protein_g_per_serving'>, servings: number | null | undefined): Plate | null {
  if (!recipe.kcal_per_serving || recipe.kcal_per_serving <= 0) return null;
  const n = servings ?? 1;
  return { kcal: recipe.kcal_per_serving * n, protein_g: (recipe.protein_g_per_serving ?? 0) * n };
}
