// Small helpers shared by the edge functions.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';

/**
 * Web origins allowed to call the functions from a browser: ALLOWED_ORIGINS
 * (comma-separated, e.g. "https://dineamite.pages.dev,https://app.example.com";
 * an entry "https://*.example.com" allows its subdomains), else the hosted web
 * app and the Expo web dev server. Native apps send no Origin and are not
 * concerned: CORS only binds browsers, and every function checks the caller's
 * token (or CRON_SECRET) whatever the origin.
 */
const DEFAULT_ORIGINS = ['https://dineamite.pages.dev', 'http://localhost:8081', 'http://localhost:19006'];

let allowList: { exact: Set<string>; suffixes: { scheme: string; suffix: string }[] } | null = null;
function allowedOrigins() {
  if (allowList) return allowList;
  const raw = Deno.env.get('ALLOWED_ORIGINS');
  const entries = (raw ? raw.split(',') : DEFAULT_ORIGINS).map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);
  const exact = new Set<string>();
  const suffixes: { scheme: string; suffix: string }[] = [];
  for (const e of entries) {
    const wild = e.match(/^(https?:\/\/)\*(\..+)$/);
    if (wild) suffixes.push({ scheme: wild[1], suffix: wild[2] });
    else exact.add(e);
  }
  return (allowList = { exact, suffixes });
}

/** The request's Origin when it is allowed, else null. */
export function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  const { exact, suffixes } = allowedOrigins();
  if (exact.has(origin)) return origin;
  return suffixes.some((s) => origin.startsWith(s.scheme) && origin.endsWith(s.suffix)
    && /^[a-z0-9-]+$/i.test(origin.slice(s.scheme.length, -s.suffix.length))) ? origin : null;
}

/** CORS headers for a request: the origin echoed back only when allowed; always Vary: Origin. */
export function corsHeadersFor(req: Request): Record<string, string> {
  const origin = allowedOrigin(req.headers.get('Origin'));
  return {
    ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

/** A JSON answer. serve() adds the CORS headers. */
export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function withCors(res: Response, cors: Record<string, string>): Response {
  try {
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  } catch {
    // Immutable headers (a fetched response passed through): copied into a new one.
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
}

/**
 * Deno.serve with the plumbing every function needs: answers the CORS
 * preflight, refuses other methods than `methods` (when given), adds the CORS
 * headers to every answer, and turns anything the handler throws into a JSON
 * 500 that still carries them (without them the browser reports a CORS error
 * and the app never sees the status).
 */
export function serve(
  handler: (req: Request) => Response | Promise<Response>,
  { methods }: { methods?: string[] } = {},
): void {
  Deno.serve(async (req) => {
    const cors = corsHeadersFor(req);
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
    if (methods && !methods.includes(req.method)) return withCors(json({ error: 'method_not_allowed' }, 405), cors);
    try {
      return withCors(await handler(req), cors);
    } catch (e) {
      console.error('unhandled', e instanceof Error ? (e.stack ?? e.message) : e);
      return withCors(json({ error: 'internal' }, 500), cors);
    }
  });
}

/** Whether a request carries `Authorization: Bearer <secret>`, compared in constant time. */
export async function hasBearer(req: Request, secret: string | undefined): Promise<boolean> {
  if (!secret) return false;
  const given = req.headers.get('Authorization') ?? '';
  // Both sides hashed first, so the comparison never depends on where they differ or on their lengths.
  const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(given), digest(`Bearer ${secret}`)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/**
 * Rows per page when reading a whole table. PostgREST cuts every answer at the
 * project's Max Rows (1,000 by default, pinned in config.toml [api]); this must
 * not exceed it, or a full page would look short and the read would stop early.
 */
export const PAGE_ROWS = 1000;

/**
 * Every row of a query, page by page: `page(from, to)` builds the query with a
 * stable order and `.range(from, to)`; reading stops at the first short page.
 * `limit` caps the rows read (for "the latest N" reads).
 */
export async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>,
  { limit = Infinity }: { limit?: number } = {},
): Promise<{ data: T[]; error: { message: string; code?: string } | null }> {
  const rows: T[] = [];
  while (rows.length < limit) {
    const size = Math.min(PAGE_ROWS, limit - rows.length);
    const { data, error } = await page(rows.length, rows.length + size - 1);
    if (error) return { data: rows, error };
    rows.push(...(data ?? []));
    if ((data ?? []).length < size) break;
  }
  return { data: rows, error: null };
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
