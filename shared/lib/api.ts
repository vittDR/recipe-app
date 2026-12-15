// Calls to Supabase (the app's @platform/supabase re-exports them, so
// `import { must } from '@platform/supabase'` keeps working).

import { supabase } from '@platform/supabase';

/**
 * Calls an edge function as the signed-in user; throws with the function's error code.
 * `timeout` (ms) gives up on a stalled request instead of waiting out the platform's limit.
 */
export async function callFunction<T>(name: string, body: Record<string, unknown>, timeout?: number): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body, timeout });
  if (error) {
    let code = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      const payload = await ctx.json().catch(() => null);
      if (payload?.error) code = payload.error;
    }
    throw new Error(code);
  }
  return data as T;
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
