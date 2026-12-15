// Small helpers shared by the edge functions.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/**
 * Deno.serve with the plumbing every function needs: answers the CORS
 * preflight, refuses other methods than `methods` (when given), and turns anything the handler throws into a JSON 500 that still
 * carries the CORS headers (without them the browser reports a CORS error and
 * the app never sees the status).
 */
export function serve(
  handler: (req: Request) => Response | Promise<Response>,
  { methods }: { methods?: string[] } = {},
): void {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (methods && !methods.includes(req.method)) return json({ error: 'method_not_allowed' }, 405);
    try {
      return await handler(req);
    } catch (e) {
      console.error('unhandled', e instanceof Error ? (e.stack ?? e.message) : e);
      return json({ error: 'internal' }, 500);
    }
  });
}

/** The request's JSON body when it is an object (not an array, not a value), else null. */
export async function readObject(req: Request): Promise<Record<string, unknown> | null> {
  const raw: unknown = await req.json().catch(() => null);
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

// Projects on the newer API keys may not expose the legacy anon / service_role
// keys to functions; SECRET_KEY and PUBLISHABLE_KEY are then set as function
// secrets (the CLI refuses names starting with SUPABASE_).
export function serviceClient(): SupabaseClient {
  const key = Deno.env.get('SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return createClient(Deno.env.get('SUPABASE_URL')!, key, {
    auth: { persistSession: false },
  });
}

/** Client acting as the caller, so RLS applies. */
function userClient(req: Request): SupabaseClient {
  const key = Deno.env.get('PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY')!;
  return createClient(Deno.env.get('SUPABASE_URL')!, key, {
    auth: { persistSession: false },
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
}

export interface Caller {
  userId: string;
  householdId: string;
  db: SupabaseClient; // as the caller
}

/** Whoever the request's token says, checked by Auth (not only decoded), household or not. */
export async function requireUser(req: Request): Promise<{ userId: string; db: SupabaseClient } | Response> {
  const db = userClient(req);
  const { data: auth, error } = await db.auth.getUser();
  if (error || !auth.user) return json({ error: 'not_authenticated' }, 401);
  return { userId: auth.user.id, db };
}

/** The caller and their household: 401 signed out, 403 without a household. */
export async function requireMember(req: Request): Promise<Caller | Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { db } = user;
  const { data: householdId, error: hhError } = await db.rpc('my_household_id');
  if (hhError) {
    console.error('my_household_id', hhError.message);
    return json({ error: 'unavailable' }, 503);
  }
  if (!householdId) return json({ error: 'no_household' }, 403);
  return { userId: user.userId, householdId: householdId as string, db };
}

/**
 * Removes a row whose child rows failed to save, so nothing half-made is left.
 * A failed removal is logged loudly: someone has to remove it by hand.
 */
export async function rollback(db: SupabaseClient, table: string, id: string): Promise<void> {
  const { error } = await db.from(table).delete().eq('id', id);
  if (error) console.error(`${table} cleanup`, id, error.message);
}
