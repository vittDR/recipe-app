import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUNCTIONS, healthProbes, runProbe, type Probe } from '../health.ts';

const probe = (over: Partial<Probe>): Probe => ({ service: 'S', name: 'n', ...over });
let clock = 0;
const now = () => clock;

test('a 2xx answer in time is up', async () => {
  clock = 0;
  const r = await runProbe(probe({ request: async () => { clock = 120; return new Response('ok'); } }), { now });
  assert.deepEqual(r, { service: 'S', name: 'n', status: 'up', latency_ms: 120, http_status: 200, error: null });
});

test('a slow answer is slow, with its time', async () => {
  clock = 0;
  const r = await runProbe(probe({ request: async () => { clock = 5000; return new Response('ok'); } }), { now, slowMs: 3000 });
  assert.equal(r.status, 'slow');
  assert.match(r.error!, /5000 ms/);
});

test('an error status is down, with the status and the start of the body', async () => {
  const r = await runProbe(probe({ request: async () => new Response('Function not found\n  here', { status: 404 }) }));
  assert.equal(r.status, 'down');
  assert.equal(r.http_status, 404);
  assert.equal(r.error, 'HTTP 404: Function not found here');
});

test('a listed non-2xx status still counts as up', async () => {
  const r = await runProbe(probe({ okStatuses: [401], request: async () => new Response('', { status: 401 }) }));
  assert.equal(r.status, 'up');
});

test('a 2xx with the wrong body is down', async () => {
  const r = await runProbe(probe({
    request: async () => new Response('{"status":700}'),
    expect: async (res) => ((await res.json()).status === 0 ? null : 'not ok'),
  }));
  assert.equal(r.status, 'down');
  assert.equal(r.error, 'not ok');
});

test('a network error is down with its message', async () => {
  const r = await runProbe(probe({ request: async () => { throw new TypeError('fetch failed'); } }));
  assert.equal(r.status, 'down');
  assert.equal(r.error, 'Network error: fetch failed');
});

test('no answer within the timeout is down', async () => {
  const r = await runProbe(probe({
    request: (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
  }), { timeoutMs: 20 });
  assert.equal(r.status, 'down');
  assert.match(r.error!, /No answer within/);
  assert.equal(r.latency_ms, null);
});

test('a probe with a reason to skip is skipped, not run', async () => {
  const r = await runProbe(probe({ skip: 'KEY missing', request: async () => { throw new Error('ran'); } }));
  assert.equal(r.status, 'skipped');
  assert.equal(r.error, 'KEY missing');
});

test('the probe list: every service, secrets missing means skipped', async () => {
  const calls: string[] = [];
  const fakeFetch = (async (url: string) => { calls.push(String(url)); return new Response('[]'); }) as typeof fetch;
  const list = healthProbes({ env: () => undefined, fetch: fakeFetch, r2Head: null, samplePhoto: null });
  const names = list.map((p) => `${p.service}/${p.name}`);
  assert.ok(names.includes('Supabase/Database API (PostgREST)'));
  assert.equal(list.filter((p) => p.name.startsWith('Edge function')).length, FUNCTIONS.length);
  assert.equal(new Set(names).size, names.length, 'names are unique');
  const skipped = list.filter((p) => p.skip).map((p) => p.name);
  for (const n of ['Database API (PostgREST)', 'Auth', 'Photos (public address)', 'Photo uploads (R2 API)', 'Recipe import AI']) {
    assert.ok(skipped.includes(n), `${n} skipped without its secrets`);
  }
});

test('the probe list uses the configured addresses', async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fakeFetch = (async (url: string, init?: RequestInit) => { calls.push({ url: String(url), init }); return new Response('[]'); }) as typeof fetch;
  const env: Record<string, string> = { SUPABASE_URL: 'https://x.supabase.co/', PUBLISHABLE_KEY: 'pk', PHOTOS_URL: 'https://img.example/', WEB_ORIGIN: 'https://app.example' };
  const list = healthProbes({ env: (n) => env[n], fetch: fakeFetch, r2Head: null, samplePhoto: 'seed/a b.jpg' });
  const signal = new AbortController().signal;
  for (const p of list) if (!p.skip) await p.request!(signal);
  const urls = calls.map((c) => c.url);
  assert.ok(urls.includes('https://x.supabase.co/rest/v1/ingredient_catalog?select=name&limit=1'));
  assert.ok(urls.includes('https://x.supabase.co/functions/v1/deal-deck'));
  assert.ok(urls.includes('https://img.example/seed/a%20b.jpg'));
  assert.ok(urls.includes('https://app.example/'));
  const rest = calls.find((c) => c.url.includes('/rest/v1/'))!;
  assert.equal((rest.init!.headers as Record<string, string>).apikey, 'pk');
});
