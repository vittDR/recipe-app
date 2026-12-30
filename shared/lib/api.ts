// Calls to Supabase (the app's @platform/supabase re-exports them, so
// `import { must } from '@platform/supabase'` keeps working).

import { supabase } from '@platform/supabase';

/**
 * Calls an edge function as the signed-in user; throws with the function's error code.
 * `timeout` (ms) gives up on a stalled request instead of waiting out the platform's limit.
 */
export async function callFunction<T>(name: string, body: Record<string, unknown>, timeout?: number): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body, timeout });
  if (error) throw new Error(await functionErrorCode(error));
  return data as T;
}

/** The function's own error code (`{ error: 'daily_limit' }`), else the client's message. */
export async function functionErrorCode(error: { message: string }): Promise<string> {
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === 'function') {
    const payload = await ctx.json().catch(() => null);
    if (typeof payload?.error === 'string') return payload.error;
  }
  return error.message;
}

/** Throws on a Supabase error so callers can use try/catch. */
export function must<T>(res: { data: T; error: { message: string } | null }): T {
  return mustRes(res).data;
}

/** The same, returning the whole response (for chains like `.then(mustRes)`). */
export function mustRes<R extends { error: { message: string } | null }>(res: R): R {
  if (res.error) throw new Error(res.error.message);
  return res;
}

/**
 * Rows per page for selectAll(). It must not be above the API's row limit
 * (PostgREST's max_rows, 1,000 by default): a short page means the last one.
 */
export const PAGE_ROWS = 1000;

type PageResult = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

/**
 * Every row of a select, past the API's row limit, a page at a time. `page`
 * builds the query for rows `from`–`to` (`.range(from, to)`), ordered on a
 * unique key so pages neither overlap nor skip rows when they're read.
 * `atOnce` pages are asked for together: for a table known to need several.
 */
export async function selectAll<T>(page: (from: number, to: number) => PageResult, atOnce = 1): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += atOnce * PAGE_ROWS) {
    const pages = await Promise.all(Array.from({ length: atOnce }, (_, i) =>
      page(from + i * PAGE_ROWS, from + (i + 1) * PAGE_ROWS - 1)));
    for (const { data, error } of pages) {
      if (error) throw new Error(error.message);
      rows.push(...((data ?? []) as T[]));
      if (!data || data.length < PAGE_ROWS) return rows;
    }
  }
}
