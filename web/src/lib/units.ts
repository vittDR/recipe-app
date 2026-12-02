// Quantities and units as shown in the app: "2 l", "6 pcs", "3 bottles",
// "1 c. à s.". Known units (the list's and the ones recipes are read in) are
// translated; others (typed by someone) show as typed.

import { combineAmounts, spoonAmount, type CatalogEntry } from '@logic/ingredients.ts';
import { GROCERY_UNITS } from '@logic/products.ts';
import { useI18n } from '../i18n/index.tsx';

/** Units recipe lines are read in (parseIngredientLine) that the list doesn't offer. */
const RECIPE_UNITS = ['tbsp', 'tsp', 'cup', 'oz', 'lb', 'clove', 'pinch', 'slice'] as const;
const KNOWN_UNITS = [...GROCERY_UNITS, ...RECIPE_UNITS] as const;

type KnownUnit = (typeof KNOWN_UNITS)[number];
const isKnown = (u: string): u is KnownUnit => (KNOWN_UNITS as readonly string[]).includes(u);

export function useAmount() {
  const { t, locale } = useI18n();
  const number = (q: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(q);
  // Singular follows the language: "1,5 kg" / "1,5 paquet" in French, "1.5 packs" in English.
  const plural = new Intl.PluralRules(locale);
  const unitLabel = (unit: string, quantity: number | null = 1) => {
    const u = unit.trim().toLowerCase();
    if (!isKnown(u)) return unit;
    const one = quantity === null || plural.select(quantity) === 'one';
    return t(`groceries.${one ? 'units' : 'unitsPlural'}.${u}`);
  };
  /** "800 g"; '' without a quantity (the row then shows the name only). */
  const amount = (quantity: number | null, unit: string | null) =>
    quantity === null ? '' : unit ? `${number(quantity)} ${unitLabel(unit, quantity)}` : number(quantity);
  /** On a recipe, whole items read as a bare count: "2", not "2 pcs". */
  const recipeAmount = (quantity: number | null, unit: string | null) =>
    amount(quantity, unit?.trim().toLowerCase() === 'piece' ? null : unit);
  /** Several lines of one item, in one unit: "1.5 cloves" + "1 tsp" of garlic reads "2 cloves" or so; a sliver of a spoon reads "1 pinch". */
  const linesAmount = (lines: { quantity: number | null; unit: string | null }[], entry?: CatalogEntry) => {
    const total = combineAmounts(lines, entry);
    if (!total) return '';
    // A sliver of a spoon reads in teaspoons or as a pinch.
    const shown = spoonAmount(total.quantity, total.unit);
    return recipeAmount(shown.quantity, shown.unit);
  };
  return { number, unitLabel, amount, recipeAmount, linesAmount };
}
