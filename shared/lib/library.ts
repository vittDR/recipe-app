// The Recipes tab's library, platform-free (web and native): the daily order
// and the search with the collection and facet filters.
import type { ClassifiableRow } from '@logic/classify.ts';
import { matchesFilters, type FacetRecipe, type RecipeFilter } from '@logic/facets.ts';
import type { Catalog } from '@logic/ingredients.ts';
import type { TagCatalog } from '@logic/tags.ts';
import { facetsOf } from './facets.ts';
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
export type LibraryRow = Recipe & { recipe_ingredients: ClassifiableRow['recipe_ingredients'] };

/** A household's rating and heart on a recipe (household_recipes), as the rating sheet and Ce soir read it. */
export const HOUSEHOLD_RECIPE = 'recipe_id, stars, rated_by, rated_at, favorite';

/** What the library list selects: the recipe and the ingredient columns search and facets read. */
export const LIBRARY_SELECT = '*, recipe_ingredients(name, quantity, unit, optional, is_staple, guessed)';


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
