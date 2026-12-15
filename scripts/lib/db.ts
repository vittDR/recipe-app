// What the scripts read from a local database (PGDATABASE, else the one
// npm run test:sql builds), through psql: one query's JSON result at a time.
import { execFileSync } from 'node:child_process';
import { Catalog, type CatalogEntry } from '../../supabase/functions/_shared/logic/ingredients.ts';

export const DB = process.env.PGDATABASE ?? 'dineamite_test';

/** A query returning one JSON value (json_agg, row_to_json…), parsed; null when it returns no row. */
// deno-lint-ignore no-explicit-any
export function q<T = any>(sql: string): T {
  return JSON.parse(execFileSync('psql', ['-At', '-d', DB, '-c', sql], { encoding: 'utf8', maxBuffer: 1 << 28 }) || 'null') as T;
}

/** A string as an SQL literal. */
export const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The ingredient catalogue's rows. */
export const catalogEntries = () => q<CatalogEntry[]>("select coalesce(json_agg(c), '[]') from public.ingredient_catalog c");

/** The ingredient catalogue, as the logic reads it. */
export const loadCatalog = () => new Catalog(catalogEntries());

/**
 * Recipes with their ingredient lines in order (`recipe_ingredients`, [] for
 * none), as classifyRow() reads them: `columns` of `public.recipes r` where
 * `where`, optionally ordered (`order`, e.g. 'x.id').
 */
// deno-lint-ignore no-explicit-any
export function loadRecipes<T = any>(columns: string, where: string, order?: string): T[] {
  return q<T[]>(`select coalesce(json_agg(x${order ? ` order by ${order}` : ''}), '[]') from (select ${columns},
    coalesce((select json_agg(i order by i.position) from public.recipe_ingredients i where i.recipe_id = r.id), '[]') recipe_ingredients
    from public.recipes r where ${where}) x`);
}
