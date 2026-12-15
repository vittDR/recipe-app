// "What do you need to buy?", without the screen: what a recipe's
// ingredients would add to the list, and putting the ticked lines on it
// through the list's queue. Shared by the web and native AddToListSheet.

import { AT_HOME_DAYS, mergeTarget, proposeListItems, type CombinedProposal, type ListProposal } from '@logic/groceries.ts';
import type { PartFactors } from '@logic/portions.ts';
import { isLiquid, sectionOf } from '@logic/products.ts';
import { shopAmountIn } from '@logic/measures.ts';
import { measureSystemOf, type Region } from '@logic/region.ts';
import { addAmounts, toShopAmount } from '@logic/units.ts';
import { loadCatalog } from '@platform/hooks';
import { must, supabase } from '@platform/supabase';
import { listQueue, withQueue } from './listQueue.ts';
import type { GroceryCatalog } from './products.ts';
import type { GroceryRow, Recipe, RecipeIngredient } from './types.ts';

/** Missing ingredients for a recipe given the live list and staples. */
export async function loadProposals(
  householdId: string,
  ingredients: RecipeIngredient[],
): Promise<ListProposal<RecipeIngredient>[]> {
  return (await loadProposalsMany(householdId, [ingredients]))[0];
}

/** The same for several recipes at once, reading the list and staples once. */
export async function loadProposalsMany(
  householdId: string,
  recipes: RecipeIngredient[][],
): Promise<ListProposal<RecipeIngredient>[][]> {
  const since = new Date(Date.now() - AT_HOME_DAYS * 86_400_000).toISOString();
  const [items, staples, ingredientCatalog] = await Promise.all([
    supabase.from('grocery_items').select('*, product:products(ingredient)').eq('household_id', householdId)
      .or(`cleared_at.is.null,checked_at.gte.${since}`),
    supabase.from('household_staples').select('product_id').eq('household_id', householdId),
    loadCatalog().catch(() => null),
  ]);
  const list = (must(items) as (GroceryRow & { product: { ingredient: string | null } | null })[])
    .map(({ product, ...i }) => ({ ...i, ingredient: product?.ingredient ?? null }));
  const stapleIds = (must(staples) as { product_id: string }[]).map((s) => s.product_id);
  // In the list's units, as if typed on the list: spoons, cups, cloves and slices
  // as grams, or millilitres for a liquid (2 tbsp of olive oil is 30 ml); g, kg,
  // pieces, cans... as they are. The same ingredient then adds up, here and on the list.
  const inListUnits = (i: RecipeIngredient) => {
    const entry = ingredientCatalog?.find(i.name);
    return { ...i, ...toShopAmount(i.quantity, i.unit,
      { liquid: isLiquid(entry, i.product?.default_unit), gramsPerUnit: entry?.grams_per_unit, name: entry?.name }) };
  };
  return recipes.map((ingredients) => proposeListItems(ingredients.map(inListUnits), list, stapleIds));
}

/** One planned meal whose ingredients may go to the list. */
export interface MealForList {
  recipe: Recipe;
  ingredients: RecipeIngredient[];
  /** Servings in the pot, when the deck worked it out; else the recipe's. */
  potServings?: number | null;
  /** Each part of the plate in the pot (my_portion pot_factors); scales its lines instead of potServings. */
  potFactors?: PartFactors | null;
  /** The planned meal, marked as listed once its ingredients went to the list. */
  mealId?: string;
  /** Its evening, short, to say which meals need a line ("Wed, Thu"). */
  day?: string;
}

/**
 * Puts the ticked lines on the list through its queue, like every other list
 * change: shown at once, saved in the background. A line already on the list
 * (same item, not checked off, in a unit the amount adds up in: mergeTarget)
 * gets the amount added to it instead of a second line. Then marks the meals as listed. `newId` makes the new
 * rows' ids on this device. 'unread' when the list couldn't be read (nothing
 * was added); 'unlisted' when, with nothing to add, the meals couldn't be marked.
 * A US household's lines go on in US measures, rounded as a shopper writes
 * them (450 g of chicken is 1 lb): shopAmountIn() in logic/measures.ts.
 */
export async function putLinesOnList({ householdId, userId, catalog, meals, lines, newId, region }: {
  householdId: string;
  region?: Region | null;
  userId: string;
  catalog: GroceryCatalog | null;
  meals: MealForList[];
  lines: CombinedProposal<RecipeIngredient>[];
  newId: () => string;
}): Promise<'ok' | 'unread' | 'unlisted'> {
  const queue = listQueue(householdId);
  let rows: GroceryRow[];
  try {
    const server = must(await supabase.from('grocery_items').select('*').eq('household_id', householdId).is('cleared_at', null)) as GroceryRow[];
    rows = withQueue(server, queue.getSnapshot().ops, householdId).rows;
  } catch {
    return 'unread';
  }
  const at = new Date().toISOString();
  for (const line of lines) {
    const i = line.ingredient;
    const { quantity, unit } = shopAmountIn(measureSystemOf(region), line.quantity, line.unit);
    const same = mergeTarget(rows, i.product_id, unit);
    if (same) {
      // Added in the line's own unit: 300 g into "1 kg" makes it 1.3 kg.
      const total = addAmounts(same, { quantity, unit });
      if (quantity !== null && total) {
        queue.push({ kind: 'patch', id: same.id, fields: { quantity: total.quantity, unit: total.unit } });
        same.quantity = total.quantity;
      }
      continue;
    }
    const product = i.product_id ? catalog?.index.get(i.product_id) : undefined;
    const place = product ? sectionOf(product, catalog?.prefs.get(product.id)) : { aisle: i.aisle, store_id: null };
    const op = {
      kind: 'add' as const, id: newId(), product_id: product?.id ?? i.product_id, name: product?.name_fr ?? i.name,
      quantity, unit, aisle: place.aisle, store_id: place.store_id, recipe_id: meals[line.meals[0]].recipe.id, added_by: userId, at,
    };
    queue.push(op);
    rows.push({ ...op, household_id: householdId, checked_at: null, checked_by: null, cleared_at: null, sort_key: 0, created_at: at });
  }
  // These meals' groceries are done: Ce soir's card stops counting them.
  const mealIds = meals.flatMap((m) => (m.mealId ? [m.mealId] : []));
  const [, listed] = await Promise.all([
    // Usually a moment, so what the recipe still needs is right when the sheet closes.
    lines.length > 0 ? queue.settled(3000) : Promise.resolve(),
    mealIds.length > 0 ? supabase.from('meals').update({ listed_at: at }).in('id', mealIds) : Promise.resolve({ error: null }),
  ]);
  return listed.error && lines.length === 0 ? 'unlisted' : 'ok';
}

/**
 * "Toujours à la maison" learns: an item left out (not on the list, not
 * bought recently) counts once; left out 3 times in a row, it becomes a
 * staple. Adding it resets its count. Resolves to the products that just
 * became staples.
 */
export async function learnStaples(
  lines: CombinedProposal<RecipeIngredient>[],
  picked: Set<string>,
): Promise<string[]> {
  const ids = (ls: CombinedProposal<RecipeIngredient>[]) => [...new Set(ls.flatMap((l) => (l.ingredient.product_id ? [l.ingredient.product_id] : [])))];
  const added = ids(lines.filter((l) => picked.has(l.key)));
  const skipped = ids(lines.filter((l) => !picked.has(l.key) && !l.covered)).filter((id) => !added.includes(id));
  if (added.length === 0 && skipped.length === 0) return [];
  const { data } = await supabase.rpc('record_list_choices', { p_added: added, p_skipped: skipped });
  return (data ?? []) as string[];
}
