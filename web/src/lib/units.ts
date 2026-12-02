// Quantities and units as shown in the app: "2 l", "6 pcs", "3 bottles",
// "1 c. à s.". Known units (the list's and the ones recipes are read in) are
// translated; others (typed by someone) show as typed.

import { combineAmounts, kitchenAmount, type CatalogEntry } from '@logic/ingredients.ts';
import { GROCERY_UNITS } from '@logic/products.ts';
import { useI18n } from '../i18n/index.tsx';

/** Units recipe lines are read in (parseIngredientLine) that the list doesn't offer. */
const RECIPE_UNITS = ['tbsp', 'tsp', 'cup', 'oz', 'lb', 'clove', 'pinch', 'slice'] as const;
const KNOWN_UNITS = [...GROCERY_UNITS, ...RECIPE_UNITS] as const;

const METRIC_UNITS = new Set(['g', 'kg', 'ml', 'cl', 'l']);
// Keyed by the fraction to two decimals: ⅛ is 0.125 → 0.13.
const FRACTIONS: Record<number, string> = { 0.13: '⅛', 0.25: '¼', 0.33: '⅓', 0.5: '½', 0.67: '⅔', 0.75: '¾' };

type KnownUnit = (typeof KNOWN_UNITS)[number];
const isKnown = (u: string): u is KnownUnit => (KNOWN_UNITS as readonly string[]).includes(u);

export function useAmount() {
  const { t, locale } = useI18n();
  const number = (q: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(q);
  /** Spoons, cloves and pieces as cooks write them: "1½", "¾"; metric amounts in decimals: "1,25 kg". */
  const quantityText = (q: number, unit: string | null) => {
    if (unit && METRIC_UNITS.has(unit.trim().toLowerCase())) return number(q);
    const whole = Math.floor(q + 1e-9);
    const glyph = FRACTIONS[Math.round((q - whole) * 100) / 100];
    if (!glyph) return number(q);
    return whole === 0 ? glyph : `${number(whole)}${glyph}`;
  };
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
    quantity === null ? '' : unit ? `${quantityText(quantity, unit)} ${unitLabel(unit, quantity)}` : quantityText(quantity, null);
  /** On a recipe, whole items read as a bare count: "2", not "2 pcs". */
  const recipeAmount = (quantity: number | null, unit: string | null) =>
    amount(quantity, unit?.trim().toLowerCase() === 'piece' ? null : unit);
  /** An amount in the measure a cook uses (kitchenAmount): "1,25 kg", "1 c. à s.", "1 pincée". */
  const kitchenText = (quantity: number | null, unit: string | null, entry?: CatalogEntry) => {
    const shown = kitchenAmount(quantity, unit, entry);
    return recipeAmount(shown.quantity, shown.unit);
  };
  /** Several lines of one item, in one unit: "1.5 cloves" + "1 tsp" of garlic reads "2 cloves" or so; shown in the measure a cook uses (kitchenAmount). */
  const linesAmount = (lines: { quantity: number | null; unit: string | null }[], entry?: CatalogEntry) => {
    const total = combineAmounts(lines, entry);
    return total ? kitchenText(total.quantity, total.unit, entry) : '';
  };
  return { number, unitLabel, amount, recipeAmount, kitchenText, linesAmount };
}
