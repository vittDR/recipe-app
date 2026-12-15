// Grocery list grouping, "what's missing for this recipe" and where a recipe
// line lands on the list. Used by the app.

import { roundQuantity, type Aisle } from './ingredients.ts';
import { DAY_MS } from './time.ts';
import { addAmounts, measureKey, normUnit, sameMeasure } from './units.ts';

export const DEFAULT_AISLE_ORDER: Aisle[] = [
  'produce', 'meat_fish', 'dairy_eggs', 'bakery', 'pantry', 'spices', 'frozen', 'drinks', 'hygiene', 'household', 'other',
];

const STORE_PREFIX = 'store:';

/** Section key of a store, next to aisle keys in the list and its order. */
export const storeKey = (storeId: string): string => STORE_PREFIX + storeId;

/** The store a section key names, or null for an aisle key. */
export const storeOf = (sectionKey: string): string | null =>
  sectionKey.startsWith(STORE_PREFIX) ? sectionKey.slice(STORE_PREFIX.length) : null;

/** A section key as the database takes it: a store, or an aisle (null for a store). */
export function parseSectionKey(sectionKey: string): { store: string | null; aisle: Aisle | null } {
  const store = storeOf(sectionKey);
  return { store, aisle: store ? null : (sectionKey as Aisle) };
}

export const AT_HOME_DAYS = 7;

/**
 * The line a recipe ingredient adds to instead of starting a new one: the
 * same item, not ticked yet, in a unit its amount adds up in (the same unit,
 * or g into kg, ml into l: addAmounts), the same unit first. Lines without
 * an item never merge.
 */
export function mergeTarget<T extends { product_id: string | null; unit: string | null; checked_at: string | null; cleared_at?: string | null }>(
  lines: T[],
  productId: string | null,
  unit: string | null,
): T | undefined {
  if (!productId) return undefined;
  const u = normUnit(unit);
  const open = lines.filter((l) => l.product_id === productId && !l.checked_at && !l.cleared_at);
  return open.find((l) => normUnit(l.unit) === u) ?? open.find((l) => sameMeasure(unit, l.unit));
}

export interface GroceryItem {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  aisle: Aisle;
  /** A store (Picard...) puts the item in that store's section instead of its aisle. */
  store_id?: string | null;
  product_id?: string | null;
  /** Catalogue ingredient of the item's product, to match recipe ingredients. */
  ingredient?: string | null;
  recipe_id: string | null;
  checked_at: string | null;
  cleared_at?: string | null;
  sort_key: number;
}

export type GroupMode = 'aisle' | 'recipe' | 'az';

export interface GrocerySection<T extends GroceryItem = GroceryItem> {
  key: string; // aisle key, storeKey(id), recipe id, letter, or '' for "no recipe"
  items: T[];
}

/**
 * Groups the live list; checked items sink to the bottom of their group.
 * `sectionOrder` holds aisle keys and storeKey()s in the household's order.
 */
export function groupGroceries<T extends GroceryItem>(
  items: T[],
  mode: GroupMode,
  sectionOrder: string[] = DEFAULT_AISLE_ORDER,
): GrocerySection<T>[] {
  const live = items.filter((i) => !i.cleared_at);
  const known = new Set(sectionOrder);
  const sectionOf = (i: T): string => (i.store_id && known.has(storeKey(i.store_id)) ? storeKey(i.store_id) : i.aisle);
  const keyOf = (i: T): string =>
    mode === 'aisle' ? sectionOf(i)
      : mode === 'recipe' ? (i.recipe_id ?? '')
        : (i.name.normalize('NFD').replace(/^œ/i, 'o')[0] ?? '#').toUpperCase();

  const groups = new Map<string, T[]>();
  for (const item of live) {
    const k = keyOf(item);
    groups.set(k, [...(groups.get(k) ?? []), item]);
  }

  const rank = (k: string): number => {
    if (mode === 'aisle') {
      const i = sectionOrder.indexOf(k);
      return i === -1 ? sectionOrder.length : i;
    }
    return 0;
  };
  const sectionKeys = [...groups.keys()].sort((a, b) => {
    if (mode === 'recipe') return a === '' ? 1 : b === '' ? -1 : 0; // keep insertion order, loose items last
    return rank(a) - rank(b) || a.localeCompare(b, 'fr');
  });

  return sectionKeys.map((key) => ({
    key,
    items: groups.get(key)!.sort((a, b) => {
      const ca = a.checked_at ? 1 : 0;
      const cb = b.checked_at ? 1 : 0;
      if (ca !== cb) return ca - cb;
      return mode === 'az' ? a.name.localeCompare(b.name, 'fr') : a.sort_key - b.sort_key;
    }),
  }));
}

/**
 * Splits the live list into what's left to buy and "In the cart": checked
 * items leave their group for one flat section, last checked first.
 */
export function splitCart<T extends GroceryItem>(items: T[]): { toBuy: T[]; cart: T[] } {
  const live = items.filter((i) => !i.cleared_at);
  return {
    toBuy: live.filter((i) => !i.checked_at),
    cart: live.filter((i) => i.checked_at).sort((a, b) => Date.parse(b.checked_at!) - Date.parse(a.checked_at!)),
  };
}

export interface RecipeIngredientLike {
  name: string;
  product_id?: string | null;
  quantity: number | null;
  unit: string | null;
  aisle: Aisle;
  is_staple: boolean;
}

export interface ListProposal<T extends RecipeIngredientLike> {
  ingredient: T;
  /** Proposed checked state in the sheet: true = add to list. */
  add: boolean;
  why: 'to_buy' | 'staple' | 'bought_recently' | 'on_list';
}

/**
 * Splits a recipe's ingredients into "to buy" (checked) and "probably at home"
 * (unchecked): staples, things checked off in the last few days, and things
 * already on the list. `staples` are the household's staple products (ids).
 */
export function proposeListItems<T extends RecipeIngredientLike>(
  ingredients: T[],
  list: GroceryItem[],
  staples: string[],
  now: Date = new Date(),
  atHomeDays: number = AT_HOME_DAYS,
): ListProposal<T>[] {
  const since = now.getTime() - atHomeDays * DAY_MS;
  const stapleSet = new Set(staples);
  // Same product, or for older rows the same catalogue ingredient or name.
  const keysOf = (i: GroceryItem) => [i.product_id, (i.ingredient ?? i.name).toLowerCase()].filter(Boolean) as string[];
  const onList = new Set(list.filter((i) => !i.checked_at && !i.cleared_at).flatMap(keysOf));
  const bought = new Set(list.filter((i) => i.checked_at && Date.parse(i.checked_at) >= since).flatMap(keysOf));

  return ingredients.map((ingredient) => {
    const n = ingredient.name.toLowerCase();
    const has = (set: Set<string>) => set.has(n) || (!!ingredient.product_id && set.has(ingredient.product_id));
    if (has(onList)) return { ingredient, add: false, why: 'on_list' as const };
    if (!!ingredient.product_id && stapleSet.has(ingredient.product_id)) return { ingredient, add: false, why: 'staple' as const };
    if (has(bought)) return { ingredient, add: false, why: 'bought_recently' as const };
    return { ingredient, add: true, why: 'to_buy' as const };
  });
}

/** One line of the "What do you need to buy?" sheet, across several meals. */
export interface CombinedProposal<T extends RecipeIngredientLike> {
  /** Product (or name) + measure: the same thing bought the same way (g and kg are one). */
  key: string;
  /** The first meal's ingredient, for its name, product and aisle. */
  ingredient: T;
  /** The amounts of every meal needing it, added up in the first one's unit; null when none says. */
  quantity: number | null;
  unit: string | null;
  /** Indexes of the meals that need it, in meal order. */
  meals: number[];
  /** Proposed to buy when any meal's ingredient is. */
  add: boolean;
  /** Already on the list or bought recently for some meal: leaving it out says nothing about the pantry. */
  covered: boolean;
}

const isCovered = (p: ListProposal<RecipeIngredientLike>) => p.why === 'on_list' || p.why === 'bought_recently';

/**
 * Folds several meals' proposals into one line per product and measure, so
 * onions for Wednesday and Thursday are one line ticked once, with both
 * amounts added up (300 g and 1 kg of potatoes: 1.3 kg in the first one's unit). Ingredients without a product match on their name. `quantityOf`
 * gives a meal's amount (scaled to its pot).
 */
export function combineProposals<T extends RecipeIngredientLike>(
  perMeal: ListProposal<T>[][],
  quantityOf: (meal: number, ingredient: T) => number | null,
): CombinedProposal<T>[] {
  const lines = new Map<string, CombinedProposal<T>>();
  perMeal.forEach((proposals, meal) => {
    for (const p of proposals) {
      const i = p.ingredient;
      const unit = normUnit(i.unit);
      const key = `${i.product_id ?? `name:${i.name.trim().toLowerCase()}`}|${measureKey(unit)}`;
      const q = quantityOf(meal, i);
      const line = lines.get(key);
      if (!line) {
        lines.set(key, { key, ingredient: i, quantity: q, unit, meals: [meal], add: p.add, covered: isCovered(p) });
        continue;
      }
      line.quantity = addAmounts(line, { quantity: q, unit })!.quantity;
      if (!line.meals.includes(meal)) line.meals.push(meal);
      line.add ||= p.add;
      line.covered ||= isCovered(p);
    }
  });
  return [...lines.values()];
}

/**
 * Scales recipe quantities to the pot actually being cooked, rounded to an
 * amount a cook would use (roundQuantity). Unscaled amounts stay as written.
 */
export function scaleQuantity(q: number | null, recipeServings: number, potServings: number, unit?: string | null): number | null {
  if (q === null || recipeServings <= 0 || potServings === recipeServings) return q;
  return roundQuantity((q * potServings) / recipeServings, unit);
}
