// A recipe line being reviewed or typed when adding a recipe, with the item it
// is: platform-free (the web and native ingredient editors share it).
import { parseIngredientLine, type Catalog } from '@logic/ingredients.ts';
import { matchProduct } from '@logic/products.ts';
import { COOK_UNITS } from '@logic/units.ts';
import type { GroceryCatalog } from './products.ts';

/** A recipe line being reviewed or typed, with the item it is. */
export interface DraftIngredient {
  key: string;
  /** The line as written: "200 g framboises fraîches". */
  text: string;
  original_text?: string | null;
  guessed: boolean;
  /** Null with match 'new': a new household item named after the line. */
  product_id: string | null;
  /**
   * exact: matched automatically. close: matched, worth a look (kept unless
   * changed). chosen: by hand. new: a new item, maybe with a guess to confirm.
   */
  match: 'exact' | 'close' | 'chosen' | 'new';
  /** A weak guess for a new item: "C'est X ?" */
  suggestion_id?: string | null;
}

let nextKey = 0;
export const newDraftKey = () => `ing-${++nextKey}`;

/** Matches a line to the catalogue: the parser's catalogue ingredient, then any item. */
export function draftFromLine(
  text: string,
  catalog: GroceryCatalog,
  ingredients: Catalog | null,
  extra: Partial<DraftIngredient> = {},
): DraftIngredient {
  const parsed = parseIngredientLine(text);
  const ingredient = ingredients?.normalise(parsed).catalog?.name;
  const m = parsed.name ? matchProduct(catalog.index, parsed.name, ingredient) : null;
  const base = { key: newDraftKey(), text: parsed.raw_text, guessed: false };
  if (m?.confidence === 'weak') return { ...base, product_id: null, match: 'new', suggestion_id: m.product.id, ...extra };
  return { ...base, product_id: m?.product.id ?? null, match: m?.confidence ?? 'new', ...extra };
}

/** Units a recipe line can be written in and read back from (parseIngredientLine): units.ts COOK_UNITS. */
export const RECIPE_LINE_UNITS = COOK_UNITS;
/**
 * The same for a US cook: cups, spoons, ounces and pounds. The server stores
 * a saved line in metric (toMetric in import-recipe), like an imported one.
 */
export const US_RECIPE_LINE_UNITS = ['piece', 'cup', 'tbsp', 'tsp', 'oz', 'lb', 'floz', 'pinch', 'clove', 'slice', 'pack', 'can', 'bunch'];
/** Units a recipe line offers in a measure system. */
export const recipeLineUnitsFor = (system: 'metric' | 'us'): string[] => (system === 'us' ? US_RECIPE_LINE_UNITS : RECIPE_LINE_UNITS);

/** The line again from an amount and a name: "200 g framboises"; whole items as a bare count. */
export function lineText(quantity: number | null, unit: string | null, name: string): string {
  if (quantity === null) return name;
  return `${quantity}${unit && unit !== 'piece' ? ` ${unit}` : ''} ${name}`;
}
