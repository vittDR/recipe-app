// The household's grocery products, stores and section order, live on both phones.

import { storeKey } from '@logic/groceries.ts';
import { forRegion, groupsFrom, ProductIndex, productName, type HouseholdProduct, type IngredientGroup, type Product } from '@logic/products.ts';
import type { Region } from '@logic/region.ts';
import { cachedCatalogue, forgetCatalogueVersions, peekCatalogue, readCache, writeCache } from './cache.ts';
import { useLive } from '@platform/hooks';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import type { Aisle, RecipeIngredient, Store } from './types.ts';

/** Recipe ingredient columns plus its product's names, for display. */
export const INGREDIENT_SELECT = '*, product:products(name_fr, name_en, default_unit)';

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
  const groups = new Map<string, T[]>();
  for (const l of lines) {
    const key = `${l.product_id ?? l.name}|${l.optional}`;
    const g = groups.get(key);
    if (g) g.push(l);
    else groups.set(key, [l]);
  }
  return [...groups.values()];
}

export interface GroceryCatalog {
  index: ProductIndex;
  products: Product[];
  prefs: Map<string, HouseholdProduct>;
  stores: Store[];
  /** Aisle keys and storeKey()s, in the household's order. */
  sectionOrder: string[];
}

let sharedProducts: Promise<Product[]> | null = null;

/** The shared catalogue: kept on the phone, downloaded again only when it changed. */
function loadSharedProducts(): Promise<Product[]> {
  sharedProducts ??= cachedCatalogue<Product[]>(
    'products',
    async () => must(await supabase.from('products').select('*').is('household_id', null)) as Product[],
    (fresh) => { sharedProducts = Promise.resolve(fresh); },
  ).catch((e) => {
    sharedProducts = null;
    throw e;
  });
  return sharedProducts;
}

/** After editing the shared catalogue: the next load checks for the new version. */
export function forgetSharedProducts(): void {
  sharedProducts = null;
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
  // Pack sizes and units as the household's shops sell them (forRegion).
  const products = [...h.own, ...shared].map((p) => forRegion(p, region));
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
    loadSharedProducts(),
    supabase.from('products').select('*').eq('household_id', hid),
    supabase.from('household_products').select('*').eq('household_id', hid),
    supabase.from('household_stores').select('id, name, position').eq('household_id', hid),
    supabase.from('household_aisle_order').select('aisle, position').eq('household_id', hid),
  ]);
  const rows: HouseholdRows = {
    own: must(own) as Product[],
    prefs: must(prefs) as HouseholdProduct[],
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
      supabase.from('ingredient_group_members').select('group_key, ingredient'),
    ]);
    return groupsFrom(must(rows) as Omit<IngredientGroup, 'ingredients'>[], must(members) as { group_key: string; ingredient: string }[]);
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
