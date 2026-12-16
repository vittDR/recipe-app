import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServerStatus, isUnavailable, watchedFetch } from '../serverStatus.ts';

const REST = 'https://x.supabase.co/rest/v1/recipes?select=id';
const AUTH = 'https://x.supabase.co/auth/v1/token?grant_type=refresh_token';
const FN = 'https://x.supabase.co/functions/v1/import-recipe';

test('gateway errors and unavailable mean the server is down; a 500 or a client error does not', () => {
  assert.equal(isUnavailable(503, REST), true);
  assert.equal(isUnavailable(502, AUTH), true);
  assert.equal(isUnavailable(540, REST), true);
  assert.equal(isUnavailable(500, REST), false);
  assert.equal(isUnavailable(401, REST), false);
});

test('Edge Functions never count: their errors are their own', () => {
  assert.equal(isUnavailable(504, FN), false);
  const s = createServerStatus();
  s.report(503, REST);
  s.report(503, REST);
  s.report(200, FN);
  assert.equal(s.down(), true);
});

test('one unavailable answer is a blip; two in a row is down', () => {
  const s = createServerStatus();
  s.report(503, REST);
  assert.equal(s.down(), false);
  s.report(200, REST);
  s.report(503, REST);
  assert.equal(s.down(), false);
  s.report(503, AUTH);
  assert.equal(s.down(), true);
});

test('any good answer clears it at once, and listeners hear each change once', () => {
  const s = createServerStatus();
  let calls = 0;
  s.subscribe(() => calls++);
  s.report(503, REST);
  s.report(503, REST);
  s.report(503, REST);
  assert.equal(calls, 1);
  s.report(404, REST);
  assert.equal(s.down(), false);
  assert.equal(calls, 2);
});

test('a 500 between outages neither clears nor counts', () => {
  const s = createServerStatus();
  s.report(503, REST);
  s.report(500, REST);
  s.report(503, REST);
  assert.equal(s.down(), true);
  s.report(500, REST);
  assert.equal(s.down(), true);
});

test('watchedFetch reports replies and lets a failed request throw', async () => {
  const s = createServerStatus();
  const reply = (status: number) => (async () => new Response(null, { status })) as typeof fetch;
  await watchedFetch(s, reply(503))(REST);
  await watchedFetch(s, reply(503))(new URL(REST));
  assert.equal(s.down(), true);
  const offline = (async () => { throw new TypeError('Network request failed'); }) as typeof fetch;
  await assert.rejects(watchedFetch(s, offline)(REST));
  assert.equal(s.down(), true);
  await watchedFetch(s, reply(200))(new Request(REST));
  assert.equal(s.down(), false);
});
