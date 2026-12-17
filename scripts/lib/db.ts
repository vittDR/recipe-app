// What the scripts read from a local database (PGDATABASE, else the one
// npm run test:sql builds), through psql: one query's JSON result at a time.
import { execFileSync } from 'node:child_process';
import { Catalog, type CatalogEntry } from '../../supabase/functions/_shared/logic/ingredients.ts';

export const DB = process.env.PGDATABASE ?? 'dineamite_test';

/**
 * A query returning one JSON value (json_agg, row_to_json…), parsed; null when it returns no row.
 * The SQL goes through stdin, so it can be longer than a command-line argument, and stops at the first error.
 */
// deno-lint-ignore no-explicit-any
export function q<T = any>(sql: string): T {
  const out = execFileSync('psql', ['-At', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', '-'], { input: sql, encoding: 'utf8', maxBuffer: 1 << 28 });
  return JSON.parse(out || 'null') as T;
}

/** A value as an SQL literal: null, a number, a boolean, or anything else as a quoted string. */
export function lit(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return `'${String(v).replace(/'/g, "''")}'`;
}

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
