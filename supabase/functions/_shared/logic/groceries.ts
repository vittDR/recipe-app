// Grocery list grouping, "what's missing for this recipe" and where a recipe
// line lands on the list. Used by the app.

import { gramsOf, roundQuantity, type Aisle, type CatalogEntry } from './ingredients.ts';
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
  /** Rounded up to the product's package (packLines): what the recipes need, in the package's unit. */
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

/** How a product is sold: what one package holds (pack_qty of pack_unit), and the unit it's bought in (default_unit). */
export interface PackInfo {
  default_unit?: string | null;
  pack_qty?: number | null;
  pack_unit?: string | null;
}

/** Units a package's content is given in, by what they measure. */
const MEASURES: Record<string, { base: 'g' | 'ml' | 'piece'; factor: number }> = {
  g: { base: 'g', factor: 1 }, kg: { base: 'g', factor: 1000 },
  ml: { base: 'ml', factor: 1 }, cl: { base: 'ml', factor: 10 }, l: { base: 'ml', factor: 1000 },
  piece: { base: 'piece', factor: 1 },
};
export const PACK_UNITS = Object.keys(MEASURES);

/** A package filled up to this much over is still one package: 210 g from a 200 g pack doesn't take a second. */
export const PACK_TOLERANCE = 0.1;

const norm = (u: string | null | undefined) => u?.trim().toLowerCase() || null;

/**
 * A recipe amount in the base unit of a package (g, ml or piece), or null
 * when it can't be told: grams and millilitres are taken as equal (a pot of
 * cream, a bottle of wine), pieces go through the catalogue's weight of one.
 * No unit is a count ("2 eggs"), like gramsOf.
 */
function inBase(quantity: number, unit: string | null, base: 'g' | 'ml' | 'piece', entry?: CatalogEntry): number | null {
  const u = norm(unit) ?? 'piece';
  const m = MEASURES[u];
  if (m && m.base === base) return quantity * m.factor;
  const grams = gramsOf({ quantity, unit: u }, entry);
  if (grams === null) return null;
  if (base !== 'piece') return grams;
  return entry?.grams_per_unit ? grams / entry.grams_per_unit : null;
}

/**
 * The packages to buy for an amount: how many, in the unit the product is
 * bought in. A product bought by weight, volume or count in the package's
 * kind of unit reads as the packages' total (lardons in 200 g packs: 150 g →
 * 200 g, 300 g → 400 g; eggs by 6: 3 → 6 pieces); one bought in jars, cans,
 * packs or bunches reads as that many of them (cream in 20 cl pots: 130 ml →
 * 1 jar). An amount in the unit it's bought in counts as is (2 cans → 2 cans);
 * no amount at all ("parsley") is one package. Null when the product has no
 * package size or the amount can't be put in its unit: the line stays exact.
 */
export function toPackages(
  quantity: number | null,
  unit: string | null,
  pack: PackInfo | null | undefined,
  entry?: CatalogEntry,
): { quantity: number; unit: string; needed: number | null } | null {
  const packUnit = norm(pack?.pack_unit);
  const measure = packUnit ? MEASURES[packUnit] : undefined;
  if (!pack?.pack_qty || !(pack.pack_qty > 0) || !measure) return null;
  const size = pack.pack_qty * measure.factor;
  const buyUnit = norm(pack.default_unit);
  const buyMeasure = buyUnit ? MEASURES[buyUnit] : undefined;
  // Bought as a total of the package's kind (g, kg, piece...), or counted in its own unit (jar, can...).
  const byTotal = !buyUnit || buyMeasure?.base === measure.base;

  let packs: number;
  let needed: number | null = null;
  if (quantity === null || !(quantity > 0)) {
    packs = 1;
  } else if (!byTotal && norm(unit) === buyUnit) {
    packs = Math.ceil(quantity - 1e-9);
  } else {
    const need = inBase(quantity, unit, measure.base, entry);
    if (need === null) return null;
    needed = need;
    packs = Math.max(1, Math.ceil(need / size - PACK_TOLERANCE));
  }
  if (!byTotal) return { quantity: packs, unit: buyUnit!, needed };
  // The total in the bought unit when it's of the same kind (2 × 500 g as 1 kg), else the package's.
  const out = buyMeasure ? buyUnit! : packUnit!;
  return { quantity: Number(((packs * size) / MEASURES[out].factor).toFixed(3)), unit: out, needed };
}

/**
 * Rounds the sheet's lines up to whole packages (toPackages), one line per
 * product: what every meal needs of it is added up in the package's unit
 * first, whatever unit each recipe wrote it in, so 130 ml and 2 tbsp of cream
 * are one pot, not two. Lines of a product without a package size, and
 * amounts that can't be converted, stay as they were.
 */
export function packLines<T extends RecipeIngredientLike>(
  lines: CombinedProposal<T>[],
  packOf: (ingredient: T) => { pack: PackInfo | null | undefined; entry?: CatalogEntry } | null,
): CombinedProposal<T>[] {
  const out: CombinedProposal<T>[] = [];
  const byProduct = new Map<string, { line: CombinedProposal<T>; need: number | null }>();
  for (const line of lines) {
    const id = line.ingredient.product_id;
    const info = id ? packOf(line.ingredient) : null;
    const packUnit = norm(info?.pack?.pack_unit);
    const measure = packUnit ? MEASURES[packUnit] : undefined;
    // Checked here so lines that can't be packed are left out of the product's total.
    const probe = info && toPackages(line.quantity, line.unit, info.pack, info.entry);
    if (!id || !info || !measure || !probe) {
      out.push(line);
      continue;
    }
    // In the unit it's bought in ("2 cans"): as many packages' worth.
    const need = line.quantity === null || !(line.quantity > 0) ? null
      : probe.needed ?? probe.quantity * info.pack!.pack_qty! * measure.factor;
    const group = byProduct.get(id);
    if (!group) {
      const entry = { line: { ...line, meals: [...line.meals] }, need };
      byProduct.set(id, entry);
      out.push(entry.line);
      continue;
    }
    // A meal that names no amount still needs some: at least one package, which an amount elsewhere already makes.
    if (need !== null) group.need = (group.need ?? 0) + need;
    for (const m of line.meals) if (!group.line.meals.includes(m)) group.line.meals.push(m);
    group.line.add ||= line.add;
    group.line.covered ||= line.covered;
  }
  for (const [id, g] of byProduct) {
    const { pack, entry } = packOf(g.line.ingredient)!;
    const base = MEASURES[norm(pack!.pack_unit)!].base;
    const packed = toPackages(g.need, base, pack, entry)!;
    g.line.quantity = packed.quantity;
    g.line.unit = packed.unit;
    g.line.key = `${id}|${packed.unit}`;
    g.line.needed = g.need === null ? undefined : { quantity: Number(g.need.toFixed(2)), unit: base };
  }
  return out;
}
