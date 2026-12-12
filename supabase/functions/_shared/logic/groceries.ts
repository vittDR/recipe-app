// Grocery list grouping, "what's missing for this recipe" and where a recipe
// line lands on the list. Used by the app.

import { roundQuantity, type Aisle, type CatalogEntry } from './ingredients.ts';
import { DAY_MS } from './time.ts';

export const DEFAULT_AISLE_ORDER: Aisle[] = [
  'produce', 'meat_fish', 'dairy_eggs', 'bakery', 'pantry', 'spices', 'frozen', 'drinks', 'hygiene', 'household', 'other',
];

/** Section key of a store, next to aisle keys in the list and its order. */
export const storeKey = (storeId: string): string => `store:${storeId}`;

export const AT_HOME_DAYS = 7;

/**
 * The line a recipe ingredient adds to instead of starting a new one: the
 * same item in the same unit, not ticked yet. Lines without an item never merge.
 */
export function mergeTarget<T extends { product_id: string | null; unit: string | null; checked_at: string | null; cleared_at?: string | null }>(
  lines: T[],
  productId: string | null,
  unit: string | null,
): T | undefined {
  if (!productId) return undefined;
  const u = unit?.trim().toLowerCase() || null;
  return lines.find((l) => l.product_id === productId && (l.unit?.toLowerCase() || null) === u && !l.checked_at && !l.cleared_at);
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
  /** Product (or name) + unit: the same thing bought the same way. */
  key: string;
  /** The first meal's ingredient, for its name, product and aisle. */
  ingredient: T;
  /** The amounts of every meal needing it, added up; null when none says. */
  quantity: number | null;
  unit: string | null;
  /** Indexes of the meals that need it, in meal order. */
  meals: number[];
  /** Proposed to buy when any meal's ingredient is. */
  add: boolean;
  /** Already on the list or bought recently for some meal: leaving it out says nothing about the pantry. */
  covered: boolean;
  /** Rounded up to the product's step (roundLines): what the recipes need, in the step's unit. */
  needed?: { quantity: number | null; unit: string };
}

const isCovered = (p: ListProposal<RecipeIngredientLike>) => p.why === 'on_list' || p.why === 'bought_recently';

/**
 * Folds several meals' proposals into one line per product and unit, so
 * onions for Wednesday and Thursday are one line ticked once, with both
 * amounts. Ingredients without a product match on their name. `quantityOf`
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
      const unit = i.unit?.trim().toLowerCase() || null;
      const key = `${i.product_id ?? `name:${i.name.trim().toLowerCase()}`}|${unit ?? ''}`;
      const q = quantityOf(meal, i);
      const line = lines.get(key);
      if (!line) {
        lines.set(key, { key, ingredient: i, quantity: q, unit, meals: [meal], add: p.add, covered: isCovered(p) });
        continue;
      }
      if (q !== null) line.quantity = (line.quantity ?? 0) + q;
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

/** The measure a product's recipe amounts round up to on the list: a value and a unit (1 piece, 50 g, 100 g of rice, 50 ml). */
export interface RoundStep {
  step_qty?: number | null;
  step_unit?: string | null;
}

/** What stepFor reads of a product: its usual unit, and a step set by hand that overrides the rule. */
export interface StepProduct extends RoundStep {
  default_unit?: string | null;
}

/** The steps the rule hands out (stepFor). Change one here and every product of that kind follows. */
export const STEP_RULES = {
  /** Bought by the piece (usual unit "piece"): eggs, onions, lemons, peppers. */
  piece: { step_qty: 1, step_unit: 'piece' },
  /** Bought by the bunch: fresh herbs. */
  herb: { step_qty: 10, step_unit: 'g' },
  /** Liquids: milk, cream, wine, stock, coconut milk. */
  liquid: { step_qty: 50, step_unit: 'ml' },
  /** Rice, pasta, grains, noodles, potatoes. */
  starch: { step_qty: 100, step_unit: 'g' },
  /** Anything else: meat, fish, cheese, vegetables by weight. */
  other: { step_qty: 50, step_unit: 'g' },
} as const satisfies Record<string, RoundStep>;

const STEP_STARCHES = ['starch:rice', 'starch:pasta', 'starch:grain', 'starch:noodles', 'starch:potato'];
const LIQUID_UNITS = ['ml', 'cl', 'l', 'bottle'];

/**
 * The step a product's recipe amounts round up to: the one set on it by hand
 * (step_qty, step_unit) when there is one, else the rule, from how it's
 * bought (its usual unit) and what its catalogue ingredient is (STEP_RULES).
 * Seasonings and spices get none (a spoonful stays a spoonful: the jar is
 * bought whatever the amount), nor does a product with no catalogue
 * ingredient (an everyday item a household added).
 */
export function stepFor(product: StepProduct, entry: CatalogEntry | null | undefined): RoundStep | null {
  if (validStep(product)) return { step_qty: product.step_qty, step_unit: product.step_unit };
  if (!entry || entry.seasoning || entry.default_aisle === 'spices') return null;
  const unit = norm(product.default_unit);
  const traits = entry.traits ?? [];
  if (unit === 'piece') return STEP_RULES.piece;
  if (unit === 'bunch') return STEP_RULES.herb;
  if (traits.includes('liquid') || (unit && LIQUID_UNITS.includes(unit))) return STEP_RULES.liquid;
  if (traits.some((t) => STEP_STARCHES.includes(t))) return STEP_RULES.starch;
  return STEP_RULES.other;
}

/** Units a recipe amount converts from, by what they measure. */
const MEASURES: Record<string, { base: 'g' | 'ml' | 'piece'; factor: number }> = {
  g: { base: 'g', factor: 1 }, kg: { base: 'g', factor: 1000 },
  ml: { base: 'ml', factor: 1 }, cl: { base: 'ml', factor: 10 }, l: { base: 'ml', factor: 1000 },
  piece: { base: 'piece', factor: 1 },
};
/** Units a step is given in. */
export const STEP_UNITS = ['g', 'ml', 'piece'] as const;
type Base = (typeof STEP_UNITS)[number];

const norm = (u: string | null | undefined) => u?.trim().toLowerCase() || null;

const validStep = (step: RoundStep | null | undefined) => {
  const unit = norm(step?.step_unit);
  return step?.step_qty && step.step_qty > 0 && unit && (STEP_UNITS as readonly string[]).includes(unit)
    ? { qty: step.step_qty, unit: unit as Base } : null;
};

/**
 * A recipe amount rounded up to the next multiple of the product's step:
 * rice by 100 g (22 g → 100 g, 160 g → 200 g), cream by 50 ml (130 ml →
 * 150 ml), lemons by the piece (½ → 1, 150 g → 2 with the catalogue's weight
 * of one). Grams and millilitres are taken as equal, and the amount keeps the
 * one the recipe used (400 g of tinned tomatoes by 50 ml stays 400 g). A count
 * stays a count, up to whole pieces (2 eggs stay 2, 4 drumsticks stay 4).
 * `needed` is the amount before rounding, in the result's unit. Null when
 * there's no step, no amount, or the amount is in spoons, pinches or a unit
 * of its own (a bunch, a clove, a can): the line stays as the recipe says.
 */
export function roundUpToStep(
  quantity: number | null,
  unit: string | null,
  step: RoundStep | null | undefined,
  entry?: CatalogEntry,
): { quantity: number; unit: string; needed: number } | null {
  const s = validStep(step);
  if (!s || quantity === null || !(quantity > 0)) return null;
  const m = MEASURES[norm(unit) ?? 'piece'];
  if (!m) return null;
  let needed = quantity * m.factor;
  let out: Base = m.base;
  let size = s.qty;
  if (s.unit === 'piece' && m.base !== 'piece') {
    // Weighed amount, bought by the piece: through the weight of one.
    if (!entry?.grams_per_unit) return null;
    needed /= entry.grams_per_unit;
    out = 'piece';
  } else if (m.base === 'piece' && s.unit !== 'piece') {
    size = 1; // a count, for something measured by weight: whole pieces
  }
  // Up, but a float's dust (0.30000000000000004 of a step) isn't another step.
  const steps = Math.max(1, Math.ceil(needed / size - 1e-9));
  return { quantity: Number((steps * size).toFixed(3)), unit: out, needed };
}

/**
 * Rounds the sheet's lines up to each product's step (roundUpToStep), one
 * line per product and rounded unit: every meal's need is added up first,
 * whatever unit each recipe wrote it in, so 130 ml and 10 cl of cream are
 * 250 ml, not 150 + 100 ml. Products without a step, lines without an amount
 * and amounts that can't be rounded stay as they were.
 */
export function roundLines<T extends RecipeIngredientLike>(
  lines: CombinedProposal<T>[],
  stepOf: (ingredient: T) => { step: RoundStep | null | undefined; entry?: CatalogEntry } | null,
): CombinedProposal<T>[] {
  const out: CombinedProposal<T>[] = [];
  const groups = new Map<string, { line: CombinedProposal<T>; need: number; unit: string; step: RoundStep; entry?: CatalogEntry }>();
  for (const line of lines) {
    const id = line.ingredient.product_id;
    const info = id ? stepOf(line.ingredient) : null;
    const probe = info && roundUpToStep(line.quantity, line.unit, info.step, info.entry);
    if (!id || !info || !probe) {
      out.push(line);
      continue;
    }
    const key = `${id}|${probe.unit}`;
    const group = groups.get(key);
    if (!group) {
      const g = { line: { ...line, meals: [...line.meals], key }, need: probe.needed, unit: probe.unit, step: info.step!, entry: info.entry };
      groups.set(key, g);
      out.push(g.line);
      continue;
    }
    group.need += probe.needed;
    for (const m of line.meals) if (!group.line.meals.includes(m)) group.line.meals.push(m);
    group.line.add ||= line.add;
    group.line.covered ||= line.covered;
  }
  for (const g of groups.values()) {
    const rounded = roundUpToStep(g.need, g.unit, g.step, g.entry)!;
    g.line.quantity = rounded.quantity;
    g.line.unit = rounded.unit;
    g.line.needed = { quantity: Number(g.need.toFixed(2)), unit: g.unit };
  }
  return out;
}
