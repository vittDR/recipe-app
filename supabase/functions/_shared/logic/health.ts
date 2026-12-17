// The checks behind Dashboard › System health (back office): one small,
// harmless request to each service the app depends on, timed, and judged up,
// slow, down or skipped (not configured here). The health-check edge function
// runs them on a schedule and stores the results (public.health_checks).
//
// Plain fetch, no Deno or Node specifics, so the tests run under node --test.

export type HealthStatus = 'up' | 'slow' | 'down' | 'skipped';

export interface CheckResult {
  service: string;
  name: string;
  status: HealthStatus;
  latency_ms: number | null;
  http_status: number | null;
  error: string | null;
}

export interface Probe {
  service: string;
  name: string;
  /** Why the check can't run here (a secret missing): reported as skipped. */
  skip?: string;
  /** The request. Must honour the signal (timeout). */
  request?: (signal: AbortSignal) => Promise<Response>;
  /** Given a 2xx answer, an error message when its body isn't what the service should say, else null. */
  expect?: (res: Response) => Promise<string | null>;
  /** Statuses other than 2xx that still mean the service is up (e.g. 401 without a key). */
  okStatuses?: number[];
}

/** Slower than this is "slow" (still working). */
export const SLOW_MS = 3_000;
/** A check that takes longer than this is "down". */
export const TIMEOUT_MS = 12_000;

/** OpenStreetMap's and Open Food Facts' services ask clients to say who they are. */
export const USER_AGENT = 'Dineamite/1.0 (health check)';

const clip = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Runs one probe and judges it. Never throws. */
export async function runProbe(
  p: Probe,
  { slowMs = SLOW_MS, timeoutMs = TIMEOUT_MS, now = () => performance.now() }: { slowMs?: number; timeoutMs?: number; now?: () => number } = {},
): Promise<CheckResult> {
  const base = { service: p.service, name: p.name };
  if (p.skip || !p.request) {
    return { ...base, status: 'skipped', latency_ms: null, http_status: null, error: p.skip ?? 'Not configured' };
  }
  const started = now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await p.request(controller.signal);
    const ms = Math.round(now() - started);
    const fine = res.ok || (p.okStatuses ?? []).includes(res.status);
    if (!fine) {
      const body = await res.text().catch(() => '');
      return { ...base, status: 'down', latency_ms: ms, http_status: res.status, error: clip(`HTTP ${res.status}${body ? `: ${body.replace(/\s+/g, ' ').trim()}` : ''}`) };
    }
    const wrong = p.expect && res.ok ? await p.expect(res).catch((e) => `Unreadable answer: ${(e as Error).message}`) : null;
    if (!p.expect || !res.ok) await res.body?.cancel().catch(() => {});
    if (wrong) return { ...base, status: 'down', latency_ms: ms, http_status: res.status, error: clip(wrong) };
    return { ...base, status: ms > slowMs ? 'slow' : 'up', latency_ms: ms, http_status: res.status, error: ms > slowMs ? `Answered in ${ms} ms` : null };
  } catch (e) {
    const ms = Math.round(now() - started);
    const err = e as Error;
    const timedOut = controller.signal.aborted;
    return {
      ...base, status: 'down', latency_ms: timedOut ? null : ms, http_status: null,
      error: clip(timedOut ? `No answer within ${timeoutMs / 1000} s` : `${err.name === 'TypeError' ? 'Network error' : err.name}: ${err.message}`),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Runs every probe at once. */
export function runProbes(probes: Probe[], opts?: Parameters<typeof runProbe>[1]): Promise<CheckResult[]> {
  return Promise.all(probes.map((p) => runProbe(p, opts)));
}

// ---------------------------------------------------------------------------
// The probes

/** The edge functions pinged (a CORS preflight: answered by the function itself, touches nothing). */
export const FUNCTIONS = ['deal-deck', 'import-recipe', 'photo-upload', 'price-sightings', 'delete-account', 'push-dispatch'];

/** A product every Open Food Facts mirror has. */
const OFF_BARCODE = '3017620422003';

const jsonCheck = (test: (body: unknown) => string | null) => async (res: Response) => test(await res.json());

export interface ProbeDeps {
  env: (name: string) => string | undefined;
  fetch: typeof fetch;
  /** A signed HEAD of the R2 bucket through its S3 API (photo uploads), or null when its secrets are missing. */
  r2Head: ((signal: AbortSignal) => Promise<Response>) | null;
  /** The key of a photo the app shows (a seed recipe's), to fetch from the public photo address. */
  samplePhoto: string | null;
}

export function healthProbes({ env, fetch: f, r2Head, samplePhoto }: ProbeDeps): Probe[] {
  const supabaseUrl = env('SUPABASE_URL')?.replace(/\/+$/, '');
  const publishable = env('PUBLISHABLE_KEY') ?? env('SUPABASE_ANON_KEY');
  const photosUrl = env('PHOTOS_URL')?.replace(/\/+$/, '');
  const webOrigin = (env('WEB_ORIGIN') ?? 'https://dineamite.pages.dev').replace(/\/+$/, '');
  const openPrices = (env('OPEN_PRICES_URL') ?? 'https://prices.openfoodfacts.org').replace(/\/+$/, '');
  const anthropicKey = env('ANTHROPIC_API_KEY');
  const ua = { 'User-Agent': USER_AGENT };
  const needSupabase = !supabaseUrl || !publishable ? 'SUPABASE_URL or PUBLISHABLE_KEY missing' : undefined;

  return [
    {
      service: 'Supabase', name: 'Database API (PostgREST)', skip: needSupabase,
      request: (signal) => f(`${supabaseUrl}/rest/v1/ingredient_catalog?select=name&limit=1`, { headers: { apikey: publishable! }, signal }),
      expect: jsonCheck((b) => (Array.isArray(b) ? null : 'Expected a list of rows')),
    },
    {
      service: 'Supabase', name: 'Auth', skip: needSupabase,
      request: (signal) => f(`${supabaseUrl}/auth/v1/health`, { headers: { apikey: publishable! }, signal }),
    },
    ...FUNCTIONS.map((fn): Probe => ({
      service: 'Supabase', name: `Edge function ${fn}`, skip: supabaseUrl ? undefined : 'SUPABASE_URL missing',
      request: (signal) => f(`${supabaseUrl}/functions/v1/${fn}`, { method: 'OPTIONS', headers: { Origin: webOrigin }, signal }),
    })),
    {
      service: 'Cloudflare', name: 'Web app (Pages)',
      request: (signal) => f(`${webOrigin}/`, { signal }),
      expect: async (res) => (/<html/i.test(await res.text()) ? null : 'The page is not HTML'),
    },
    {
      service: 'Cloudflare', name: 'Photos (public address)',
      skip: !photosUrl ? 'PHOTOS_URL missing (the address in EXPO_PUBLIC_PHOTOS_URL)' : !samplePhoto ? 'No seed photo to fetch' : undefined,
      request: (signal) => f(`${photosUrl}/${samplePhoto!.split('/').map(encodeURIComponent).join('/')}`, { method: 'HEAD', signal }),
    },
    {
      service: 'Cloudflare', name: 'Photo uploads (R2 API)', skip: r2Head ? undefined : 'R2 secrets missing',
      request: (signal) => r2Head!(signal),
    },
    {
      service: 'Open Food Facts', name: 'Open Prices API',
      request: (signal) => f(`${openPrices}/api/v1/prices?size=1`, { headers: ua, signal }),
      expect: jsonCheck((b) => (b && typeof b === 'object' && 'items' in b ? null : 'Expected { items }')),
    },
    {
      service: 'Open Food Facts', name: 'Product lookup',
      request: (signal) => f(`https://world.openfoodfacts.org/api/v2/product/${OFF_BARCODE}?fields=code`, { headers: ua, signal }),
      expect: jsonCheck((b) => ((b as { code?: string })?.code ? null : 'No product in the answer')),
    },
    {
      service: 'Open Food Facts', name: 'Weekly price dump (Hugging Face)',
      request: (signal) => f('https://huggingface.co/api/datasets/openfoodfacts/open-prices', { headers: ua, signal }),
    },
    {
      // The way price-sightings asks it (a POSTed query), with the smallest query there is.
      service: 'OpenStreetMap', name: 'Shops near me (Overpass)',
      request: (signal) => f('https://overpass-api.de/api/interpreter', {
        method: 'POST', headers: { ...ua, Accept: 'application/json' },
        body: new URLSearchParams({ data: '[out:json][timeout:10];node(1);out ids;' }), signal,
      }),
      expect: jsonCheck((b) => (b && typeof b === 'object' && 'elements' in b ? null : 'Expected { elements }')),
    },
    {
      service: 'OpenStreetMap', name: 'Shop search (Nominatim)',
      request: (signal) => f('https://nominatim.openstreetmap.org/status?format=json', { headers: ua, signal }),
      expect: jsonCheck((b) => ((b as { status?: number })?.status === 0 ? null : `Status: ${JSON.stringify(b)}`)),
    },
    {
      service: 'Expo', name: 'Push service',
      request: (signal) => f('https://exp.host/--/api/v2/push/getReceipts', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{"ids":[]}', signal,
      }),
      expect: jsonCheck((b) => (b && typeof b === 'object' && 'data' in b ? null : 'Expected { data }')),
    },
    {
      service: 'Anthropic', name: 'Recipe import AI',
      skip: anthropicKey ? undefined : 'ANTHROPIC_API_KEY not set (AI import off)',
      request: (signal) => f('https://api.anthropic.com/v1/models?limit=1', {
        headers: { 'x-api-key': anthropicKey!, 'anthropic-version': '2023-06-01' }, signal,
      }),
    },
  ];
}
