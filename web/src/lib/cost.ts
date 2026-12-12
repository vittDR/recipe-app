// A recipe's rough cost per portion, from the catalogue's reference prices
// (estimateCost): shown on the recipe page, web and phone.
import { estimateCost, type Catalog } from '@logic/ingredients.ts';
import type { RecipeIngredient } from './types.ts';

export interface PortionCost {
  /** Euros a portion, rounded to 10 cents: the figure is an estimate. */
  eur: number;
  /** Some ingredients couldn't be priced: the real cost is at least this. */
  partial: boolean;
}

/** The pot's ingredients over the portions they make; null when nothing could be priced. */
export function portionCost(ingredients: RecipeIngredient[], catalog: Catalog | null, portions: number | null | undefined): PortionCost | null {
  if (!catalog || !portions || portions <= 0) return null;
  const cost = estimateCost(ingredients.map((i) => ({
    name: i.name, quantity: i.quantity, unit: i.unit, optional: i.optional, catalog: catalog.find(i.name),
  })));
  if (cost.eur === null) return null;
  return { eur: Math.max(0.1, Math.round((cost.eur / portions) * 10) / 10), partial: cost.partial };
}

export function formatEuros(eur: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(eur);
}
