// Checks every service the app depends on and stores the results
// (public.health_checks) for the back office's Dashboard › System health.
// Called by pg_cron (once a day while in development) (POST, with the CRON_SECRET; see
// migrations/20270115000001_health_checks.sql), and by the back office's
// "Check now" through the same SQL function. Not callable by app users.
//
// The checks themselves are in _shared/logic/health.ts. Optional secrets:
// PHOTOS_URL (the public photo address, as EXPO_PUBLIC_PHOTOS_URL), WEB_ORIGIN
// (default https://dineamite.pages.dev); the others it uses are the ones the
// other functions already have (R2_*, OPEN_PRICES_URL, ANTHROPIC_API_KEY).
// A check whose secret is missing is stored as skipped.

import { hasBearer, json, serve, serviceClient } from '../_shared/http.ts';
import { headBucket, r2Configured } from '../_shared/r2.ts';
import { healthProbes, runProbes } from '../_shared/logic/health.ts';

serve(async (req) => {
  if (!(await hasBearer(req, Deno.env.get('CRON_SECRET')))) return json({ error: 'forbidden' }, 403);
  const db = serviceClient();

  const { data: photo } = await db.from('recipes').select('image_path')
    .like('image_path', 'seed/%').limit(1).maybeSingle();

  const results = await runProbes(healthProbes({
    env: (name) => Deno.env.get(name),
    fetch,
    r2Head: r2Configured() ? headBucket : null,
    samplePhoto: (photo?.image_path as string | undefined) ?? null,
  }));

  const runId = crypto.randomUUID();
  const { error } = await db.from('health_checks').insert(results.map((r) => ({ run_id: runId, ...r })));
  if (error) {
    console.error('health_checks insert', error.message);
    return json({ error: 'not_saved', results }, 500);
  }
  const down = results.filter((r) => r.status === 'down');
  if (down.length) console.warn('down:', down.map((r) => `${r.service} / ${r.name}: ${r.error}`).join('; '));
  return json({ run_id: runId, results });
}, { methods: ['POST'] });
