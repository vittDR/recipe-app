// The Recipes tab's library, platform-free (web and native): the slim rows it
// loads, the daily order and the search with the collection and facet filters.
import { storedClassification, TEXT_COLUMNS, type ClassifiableRow } from '@logic/classify.ts';
import { matchesFilters, type FacetRecipe, type RecipeFilter } from '@logic/facets.ts';
import type { Catalog } from '@logic/ingredients.ts';
import { loadCatalog, useLive } from '@platform/hooks';
import { must, supabase } from '@platform/supabase';
import { LOCALES } from '../i18n/core.ts';
import { selectAll } from './api.ts';
import { bigCacheWriter, readBigCache } from './cache.ts';
import type { TagCatalog } from '@logic/tags.ts';
import { facetsOf } from './facets.ts';
import { loadInSteps } from './libraryLoad.ts';
import { allTitles } from './recipeText.ts';
import type { Recipe, RecipeCollection } from './types.ts';
import { fnv1a } from '@logic/random.ts';
import { foldKey } from '@logic/text.ts';
import { DAY_MS } from '@logic/time.ts';

/** 'social': recipes imported from an Instagram or TikTok post, whatever their collection. */
export type LibraryFilter = 'all' | RecipeCollection | 'social';

/** The collection chips, in order: the social chip sits beside the imports it's part of. */
export const LIBRARY_FILTERS: LibraryFilter[] = ['all', 'original', 'web', 'our_import', 'social', 'our_recipe'];

const fromSocial = (r: Pick<Recipe, 'source_type'>) => r.source_type === 'instagram' || r.source_type === 'tiktok';
/**
 * A library recipe as the list loads it: what tiles, facets, search and the
 * diet filter read, without the steps (and with only the translations' titles,
 * as `{ title, steps: [] }`), the bulk of a row. A row whose stored
 * classification is stale gets its steps and full translations too, since
 * classifying reads them (loadLibrary).
 */
export type LibraryRow = Pick<Recipe,
  | 'id' | 'household_id' | 'title' | 'source_type' | 'collection' | 'language' | 'translations' | 'image_path' | 'servings'
  | 'total_min' | 'prep_min' | 'cook_min' | 'tags' | 'kcal_per_serving' | 'protein_g_per_serving' | 'difficulty' | 'equipment'
  | 'created_at'> & Partial<Pick<Recipe, 'steps'>> & {
  cuisine: string | null;
  classification: unknown;
  classified_with: string | null;
  recipe_ingredients: ClassifiableRow['recipe_ingredients'];
};

/** A household's rating and heart on a recipe (household_recipes), as the rating sheet and Ce soir read it. */
export const HOUSEHOLD_RECIPE = 'recipe_id, stars, rated_by, rated_at, favorite';

/** Every rating and heart of a household (one per recipe it marked: can pass the API's row limit). */
export function loadHouseholdRecipes<T>(householdId: string): Promise<T[]> {
  return selectAll<T>((from, to) => supabase.from('household_recipes').select(HOUSEHOLD_RECIPE)
    .eq('household_id', householdId).order('recipe_id').range(from, to));
}

/** What the library list selects (LibraryRow): the recipe's own columns, its titles in each language and the ingredient columns search and facets read. */
const LIBRARY_SELECT = 'id, household_id, title, source_type, collection, language, image_path, servings, total_min, prep_min, cook_min, '
  + 'tags, cuisine, kcal_per_serving, protein_g_per_serving, difficulty, equipment, created_at, classification, classified_with, '
  + LOCALES.map((l) => `title_${l}:translations->${l}->>title`).join(', ')
  + ', recipe_ingredients(name, quantity, unit, optional, is_staple, guessed)';

type LoadedRow = Omit<LibraryRow, 'translations'> & Partial<Record<`title_${string}`, string | null>>;
/** Pages asked for together: the library is past one page (1,339 recipes in December 2026). */
const PAGES_AT_ONCE = 2;

/** Every row, without the recipes' text: newest first, page by page past the API's row limit. */
async function loadRows(): Promise<LibraryRow[]> {
  const loaded = await selectAll<LoadedRow>((from, to) => supabase.from('library_recipes').select(LIBRARY_SELECT)
    .order('created_at', { ascending: false }).order('id').range(from, to), PAGES_AT_ONCE);
  return loaded.map((r) => {
    const translations: LibraryRow['translations'] = {};
    for (const l of LOCALES) {
      const title = r[`title_${l}`];
      delete r[`title_${l}`];
      if (title) translations[l] = { title, steps: [] };
    }
    return { ...r, translations } as LibraryRow;
  });
}

/** The device's copy. `select`: what its rows were loaded with, so an update that reads other columns doesn't use it. */
interface StoredLibrary { select: string; rows: LibraryRow[] }

/**
 * Every recipe the household can see (the shared library and its own). The
 * copy kept on the device shows at once and the server's replaces it.
 */
function loadLibrary(householdId: string, show: ((rows: LibraryRow[]) => void) | null): Promise<LibraryRow[]> {
  const key = `library:${householdId}`;
  const write = bigCacheWriter();
  return loadInSteps<LibraryRow>({
    stored: async () => {
      const copy = await readBigCache<StoredLibrary>(key);
      return copy?.select === LIBRARY_SELECT ? copy.rows : null;
    },
    rows: loadRows,
    store: (rows) => write(key, { select: LIBRARY_SELECT, rows } satisfies StoredLibrary),
    // Rows classified with an older catalogue (or never) are classified here, which reads their steps.
    needText: async (rows) => {
      const catalog = await loadCatalog().catch(() => null);
      return catalog ? rows.filter((r) => !storedClassification(r, catalog)) : [];
    },
    text: async (ids) => must(await supabase.from('library_recipes').select(`id, ${TEXT_COLUMNS}`).in('id', ids)) as
      Pick<LibraryRow, 'id' | 'steps' | 'translations'>[],
  }, show);
}

/**
 * The library, live: one load shared by every screen that shows it (the
 * Recipes tab, "What did you eat?"), again when the household's recipes change.
 */
export function useLibrary(householdId: string) {
  return useLive<LibraryRow[]>(`library:${householdId}`, (show) => loadLibrary(householdId, show),
    [{ table: 'recipes', filter: `household_id=eq.${householdId}` }]);
}

const FRESH_MS = 2 * DAY_MS;

/**
 * The library in a new order each day, so other recipes come up, but the same
 * order all day (going back finds things where they were). Recipes the
 * household added in the last two days stay first, newest first.
 */
export function dailyOrder<T extends Pick<Recipe, 'id' | 'household_id' | 'created_at'>>(rows: T[], day: string): T[] {
  const now = Date.now();
  // Only the household's own: the shared library can be (re)seeded any day.
  const fresh = (r: T) => r.household_id !== null && now - Date.parse(r.created_at) < FRESH_MS;
  const newest = rows.filter(fresh);
  const rest = rows.filter((r) => !fresh(r)).map((r) => [fnv1a(`${day}:${r.id}`), r] as const);
  return [...newest, ...rest.sort((a, b) => a[0] - b[0]).map(([, r]) => r)];
}

/**
 * The recipes shown for a search, a collection and facet chips. Every word
 * must match the title, a tag or an ingredient, in either language: "quick
 * chicken" and "poulet rapide" work.
 */
export function searchLibrary<T extends LibraryRow>(rows: T[], { query, filter, facets, catalog, tags }: {
  query: string;
  filter: LibraryFilter;
  facets: Set<RecipeFilter>;
  catalog: Catalog;
  tags: TagCatalog | null;
}): T[] {
  const words = foldKey(query).split(' ').filter(Boolean);
  return rows.filter((r) => {
    if (filter === 'social' ? !fromSocial(r) : filter !== 'all' && r.collection !== filter) return false;
    // Nothing to match: the rows aren't read, so the full list opens without classifying any.
    if (!facets.size && !words.length) return true;
    const read = readRow(r, catalog, tags);
    if (facets.size && !matchesFilters(read.facets, facets)) return false;
    return words.every((w) => read.hay.includes(w));
  });
}

/**
 * What the search reads of a row (its facets, and its titles, tags and
 * ingredients as one folded text), worked out once per row and catalogue
 * rather than on every keystroke.
 */
const rowCache = new WeakMap<LibraryRow, { catalog: Catalog; tags: TagCatalog | null; facets: FacetRecipe; hay: string }>();

function readRow(r: LibraryRow, catalog: Catalog, tags: TagCatalog | null) {
  const hit = rowCache.get(r);
  if (hit && hit.catalog === catalog && hit.tags === tags) return hit;
  const read = {
    catalog, tags,
    facets: facetsOf(r, r.recipe_ingredients, catalog),
    hay: foldKey([
      ...allTitles(r),
      ...r.tags.flatMap((tag) => [tag, tags?.label(tag, 'en') ?? '', tags?.label(tag, 'fr') ?? '']),
      ...r.recipe_ingredients.flatMap((i) => [i.name, catalog.find(i.name)?.name_fr ?? '']),
    ].join(' ')),
  };
  rowCache.set(r, read);
  return read;
}
