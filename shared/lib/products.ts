// The household's grocery products, stores and section order, live on both phones.

import { storeKey } from '@logic/groceries.ts';
import { forRegion, groupsFrom, listedIn, PRODUCT_SELECT, ProductIndex, productName, type HouseholdProduct, type IngredientGroup, type Product } from '@logic/products.ts';
import type { Region } from '@logic/region.ts';
import { forgetCatalogueVersions, peekCatalogue, readCache, sharedCatalogue, writeCache } from './cache.ts';
import { useLive } from '@platform/hooks';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { selectAll } from './api.ts';
import type { Aisle, RecipeIngredient, Store } from './types.ts';
import { groupBy } from './sets.ts';

/** Recipe ingredient columns plus its product's names, for display. */
export const INGREDIENT_SELECT = '*, product:products(name_fr, name_en, default_unit)';

/** A new household item (or the one it already has under that name), as the list and Tastes add one. */
export function createHouseholdProduct(p: { id: string; name: string; aisle: Aisle; unit: string | null; store: string | null }) {
  return supabase.rpc('create_household_product', { p_id: p.id, p_name: p.name, p_aisle: p.aisle, p_unit: p.unit, p_store: p.store });
}

/** The lines of a recipe (or of several), in order, with their products' names. */
export async function loadRecipeLines(recipe: string | readonly string[]): Promise<RecipeIngredient[]> {
  const q = supabase.from('recipe_ingredients').select(INGREDIENT_SELECT);
  return must(await (typeof recipe === 'string' ? q.eq('recipe_id', recipe) : q.in('recipe_id', [...recipe])).order('position')) as RecipeIngredient[];
}

/** A recipe line's name in the shopping language: its product's, else as saved. */
export function ingredientName(i: Pick<RecipeIngredient, 'name' | 'product'>, locale: string): string {
  return i.product ? productName(i.product, locale) : i.name;
}

/**
 * A recipe's lines, one per item: sources often list an item once per use
 * ("garlic, for the beef" / "garlic, for the sauce"; light and dark soy
 * sauce), which on screen reads as the same name twice. Optional lines stay
 * apart so "Optional" still means something. Keeps the recipe's order.
 */
export function groupIngredients<T extends Pick<RecipeIngredient, 'id' | 'name' | 'product_id' | 'optional'>>(lines: T[]): T[][] {
  return [...groupBy(lines, (l) => `${l.product_id ?? l.name}|${l.optional}`).values()];
}

export interface GroceryCatalog {
  index: ProductIndex;
  products: Product[];
  prefs: Map<string, HouseholdProduct>;
  stores: Store[];
  /** Aisle keys and storeKey()s, in the household's order. */
  sectionOrder: string[];
}

/** The shared catalogue: kept on the phone, downloaded again only when it changed. */
const sharedProducts = sharedCatalogue<Product[]>(
  'products',
  () => selectAll<Product>((from, to) => supabase.from('products').select(PRODUCT_SELECT).is('household_id', null).order('id').range(from, to)),
);

/** After editing the shared catalogue: the next load checks for the new version. */
export function forgetSharedProducts(): void {
  sharedProducts.forget();
  forgetCatalogueVersions();
}

/** The household's own grocery rows, as stored on the phone between visits. */
interface HouseholdRows {
  own: Product[];
  prefs: HouseholdProduct[];
  stores: Store[];
  aisles: { aisle: Aisle; position: number }[];
}

function buildCatalog(shared: Product[], h: HouseholdRows, region: Region): GroceryCatalog {
  // Only what the household's shops sell, in their pack sizes and units (forRegion).
  const products = [...h.own, ...shared.filter((p) => listedIn(p, region))].map((p) => forRegion(p, region));
  const sections = [
    ...h.aisles.map((a) => ({ key: a.aisle as string, position: a.position })),
    ...h.stores.map((s) => ({ key: storeKey(s.id), position: s.position })),
  ].sort((a, b) => a.position - b.position);
  return {
    index: new ProductIndex(products),
    products,
    prefs: new Map(h.prefs.map((p) => [p.product_id, p])),
    stores: [...h.stores].sort((a, b) => a.position - b.position),
    sectionOrder: sections.map((s) => s.key),
  };
}

async function loadGroceryCatalog(hid: string, region: Region): Promise<GroceryCatalog> {
  const [shared, own, prefs, stores, aisles] = await Promise.all([
    sharedProducts.load(),
    selectAll<Product>((from, to) => supabase.from('products').select('*').eq('household_id', hid).order('id').range(from, to)),
    selectAll<HouseholdProduct>((from, to) => supabase.from('household_products').select('*').eq('household_id', hid).order('product_id').range(from, to)),
    supabase.from('household_stores').select('id, name, position').eq('household_id', hid),
    supabase.from('household_aisle_order').select('aisle, position').eq('household_id', hid),
  ]);
  const rows: HouseholdRows = {
    own,
    prefs,
    stores: must(stores) as Store[],
    aisles: must(aisles) as HouseholdRows['aisles'],
  };
  writeCache(`household:${hid}`, rows);
  return buildCatalog(shared, rows, region);
}

/** Last session's catalogue, to show while the live one loads. */
function storedGroceryCatalog(hid: string, region: Region): GroceryCatalog | null {
  const shared = peekCatalogue<Product[]>('products');
  const rows = readCache<HouseholdRows>(`household:${hid}`);
  return shared && rows ? buildCatalog(shared, rows, region) : null;
}

/**
 * The items a typed name matches: the exact one first, then the closest
 * names, the household's most-added first. Every item search uses this.
 */
export function searchProducts(
  catalog: GroceryCatalog | null,
  name: string,
  { limit = 6, index = catalog?.index }: { limit?: number; /** e.g. with items not saved yet */ index?: ProductIndex | null } = {},
): { results: Product[]; exact?: Product } {
  if (!catalog || !index || !name.trim()) return { results: [] };
  const exact = index.find(name);
  const results = index.search(name, limit, (p) => catalog.prefs.get(p.id)?.add_count ?? 0);
  if (exact && !results.some((p) => p.id === exact.id)) results.unshift(exact);
  return { results, exact };
}

export function useGroceryCatalog(hid: string) {
  const region = useSession().household?.region ?? 'eu';
  return useLive<GroceryCatalog>(`grocery-catalog:${hid}:${region}`, () => loadGroceryCatalog(hid, region), [
    { table: 'household_products', filter: `household_id=eq.${hid}` },
    { table: 'household_stores', filter: `household_id=eq.${hid}` },
  ], () => storedGroceryCatalog(hid, region));
}

/** Ingredient groups ("Pork (all)", "Cow's milk and dairy"), for never rules. */
export function useIngredientGroups() {
  return useLive<IngredientGroup[]>('ingredient-groups', async () => {
    const [rows, members] = await Promise.all([
      supabase.from('ingredient_groups').select('key, name_fr, name_en, aliases, position'),
      selectAll<{ group_key: string; ingredient: string }>((from, to) => supabase.from('ingredient_group_members')
        .select('group_key, ingredient').order('group_key').order('ingredient').range(from, to)),
    ]);
    return groupsFrom(must(rows) as Omit<IngredientGroup, 'ingredients'>[], members);
  });
}

/**
 * Whether these never rules leave out garlic (its group or the item itself):
 * most recipes hold some, so the screens say what that costs.
 */
export function avoidsGarlic(rules: { kind: string; product_id: string | null; group_key: string | null }[], catalog: GroceryCatalog | null): boolean {
  return rules.some((r) => r.kind === 'never'
    && (r.group_key === 'garlic' || (!!r.product_id && catalog?.index.get(r.product_id)?.ingredient === 'garlic')));
}

/** A group's name in the app's language. */
export function groupName(g: Pick<IngredientGroup, 'name_fr' | 'name_en'>, locale: string): string {
  return locale === 'en' ? g.name_en : g.name_fr;
}

/** A group's name by key, or the key while the groups aren't loaded. */
export function groupLabel(key: string, groups: IngredientGroup[] | null | undefined, locale: string): string {
  const g = groups?.find((x) => x.key === key);
  return g ? groupName(g, locale) : key;
}

/** A catalogue item's name by id, '' when it isn't in the catalogue. */
export function productLabel(id: string, catalog: GroceryCatalog | null | undefined, locale: string): string {
  const p = catalog?.index.get(id);
  return p ? productName(p, locale) : '';
}

/** What a taste rule is about: its group or catalogue item in the app's language, else the text it was saved with. */
export function ruleLabel(
  r: { group_key: string | null; product_id: string | null; value: string },
  catalog: GroceryCatalog | null | undefined, groups: IngredientGroup[] | null | undefined, locale: string,
): string {
  const g = r.group_key ? groups?.find((x) => x.key === r.group_key) : undefined;
  if (g) return groupName(g, locale);
  const p = r.product_id ? catalog?.index.get(r.product_id) : undefined;
  return p ? productName(p, locale) : r.value;
}
