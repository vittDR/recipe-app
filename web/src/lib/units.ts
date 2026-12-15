// Quantities and units as shown in the app: "2 l", "6 pcs", "3 bottles",
// "1 c. à s.". Known units (the list's and the ones recipes are read in) are
// translated; others (typed by someone) show as typed. A US household reads
// recipes in cups, spoons, ounces and pounds and metric list amounts in US
// measures (logic/measures.ts), with fractions: "1½ cups"; small weights in
// spoons, by the ingredient ("10 g ginger" → "1½ tbsp").

import { combineAmounts, kitchenAmount, type CatalogEntry } from '@logic/ingredients.ts';
import { fractionText, renderMeasures, stepIngredients, usKitchenAmount, usShopAmount } from '@logic/measures.ts';
import { unitKey } from '@logic/units.ts';
import { useI18n } from '@platform/i18n';
import { useMeasureSystem } from './region.ts';
import type { RecipeIngredient } from './types.ts';

/** Units only step text writes (logic/measures.ts): shown the same in every language, but inches. */
const STEP_UNITS: Record<string, string> = { '°C': '°C', '°F': '°F', cm: 'cm', mm: 'mm' };

export function useAmount() {
  const { t, locale } = useI18n();
  const system = useMeasureSystem();
  const us = system === 'us';
  const number = (q: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(q);
  /**
   * Metric amounts in decimals: "1,5", "0,25 c. à s.", "1,25 kg" (fraction
   * glyphs read badly next to metric digits). US amounts as a US cook writes
   * them: "1½", "¾", else decimals.
   */
  const quantityText = (q: number) => (us ? fractionText(q) ?? number(q) : number(q));
  // Singular follows the language: "1,5 kg" / "1,5 paquet" in French, "1.5 packs" in English.
  const plural = new Intl.PluralRules(locale);
  const unitLabel = (unit: string, quantity: number | null = 1) => {
    if (STEP_UNITS[unit]) return STEP_UNITS[unit];
    if (unit === 'in') return t('groceries.units.in');
    // Known units (logic/units.ts) are translated; one someone typed shows as typed.
    const u = unitKey(unit);
    if (!u) return unit;
    // Fractions under one read singular in English ("¾ cup"), as does one.
    const one = quantity === null || (us && quantity <= 1) || plural.select(quantity) === 'one';
    return t(`groceries.${one ? 'units' : 'unitsPlural'}.${u}`);
  };
  const format = (quantity: number | null, unit: string | null) =>
    quantity === null ? '' : unit ? `${quantityText(quantity)} ${unitLabel(unit, quantity)}` : quantityText(quantity);
  /**
   * "800 g"; '' without a quantity (the row then shows the name only). For a
   * US household a metric amount reads in US measures, rounded ("1¾ lb");
   * what's written in pieces, cans or US units stays as it is.
   */
  const amount = (quantity: number | null, unit: string | null) => {
    const shown = us ? usShopAmount(quantity, unit) : { quantity, unit };
    return format(shown.quantity, shown.unit);
  };
  /** On a recipe, whole items read as a bare count: "2", not "2 pcs". */
  const recipeAmount = (quantity: number | null, unit: string | null) =>
    format(quantity, unit?.trim().toLowerCase() === 'piece' ? null : unit);
  /** An amount in the measure a cook uses (kitchenAmount): "1,25 kg", "1 c. à s.", "1 pincée"; "1 cup", "8 oz" in the US. */
  const kitchenText = (quantity: number | null, unit: string | null, entry?: CatalogEntry) => {
    const metric = kitchenAmount(quantity, unit, entry);
    const shown = us ? usKitchenAmount(metric.quantity, metric.unit, entry?.name) : metric;
    return recipeAmount(shown.quantity, shown.unit);
  };
  /** Several lines of one item, in one unit: "1.5 cloves" + "1 tsp" of garlic reads "2 cloves" or so; shown in the measure a cook uses (kitchenAmount). */
  const linesAmount = (lines: { quantity: number | null; unit: string | null }[], entry?: CatalogEntry) => {
    const total = combineAmounts(lines, entry);
    return total ? kitchenText(total.quantity, total.unit, entry) : '';
  };
  /** A step's text with its measures ("[[200 °C]]") in the household's system: "200 °C", or "400 °F". */
  const stepText = (text: string) => renderMeasures(text, { system, number: quantityText, unitLabel });
  /**
   * A recipe's steps with their measures in the household's system, weights
   * read by the ingredient they're of: "[[10 g]] butter" → "2 tsp butter".
   */
  const stepsText = (steps: string[], ingredients: Pick<RecipeIngredient, 'name' | 'product'>[]) => {
    const after = system === 'us'
      ? stepIngredients(ingredients.map((i) => ({ name: i.name, labels: [i.product?.name_en, i.product?.name_fr] })))
      : undefined;
    return steps.map((text) => renderMeasures(text, { system, number: quantityText, unitLabel }, after));
  };
  return { system, number, unitLabel, amount, recipeAmount, kitchenText, linesAmount, stepText, stepsText };
}
