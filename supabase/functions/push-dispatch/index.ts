// Sends queued pushes (public.push_outbox) to each person's Web Push
// subscriptions (the PWA) and native devices (the iOS / Android app, through
// Expo). Called every minute by pg_cron with the CRON_SECRET; not callable by app users.
// Secrets: CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...),
// and EXPO_ACCESS_TOKEN only if enhanced push security is on for the Expo project.
//
// Delivery (migrations/20261227000001_push_claim.sql): rows are claimed with
// claim_push_outbox(), a lease (claimed_at) that overlapping runs never share.
// Each row is marked sent (sent_at, error) as soon as its outcome is known, so
// a run that dies leaves only its unmarked rows, which the next run claims again
// once the lease is over (at most MAX_ATTEMPTS tries, then 'gave_up').
//
// The duplicate window: a row is sent and then marked. If the run dies between
// the two, the row goes out once more on its next attempt. For a row with Web
// Push only, that window is one database update. Native messages are batched,
// so a row with devices is marked only after its Expo batch returns: if the run
// dies in between, its Web Push (already sent) and its batch repeat once.
// Each run stops starting new rows after RUN_BUDGET_MS and hands the rest back,
// so it ends well inside the lease and a live run's rows are never reclaimed.

import webpush from 'npm:web-push@3.6.7';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { json, serve, serviceClient } from '../_shared/http.ts';
import { pushMessage } from '../_shared/push-messages.ts';
import { sendExpo, type ExpoMessage } from './expo.ts';

const BATCH = 100;
/** Each Web Push request gives up after this long, so a slow endpoint can't hold the queue. */
const WEB_PUSH_TIMEOUT_MS = 10_000;
/** Older prompts are not worth sending. */
const STALE_MS = 2 * 3_600_000;
/** How long a claim holds a row; a run that died gives its unmarked rows back after this. */
const LEASE = '5 minutes';
const LEASE_MS = 5 * 60_000;
/** Claims per row before it is closed as 'gave_up'. */
const MAX_ATTEMPTS = 3;
/** No new row is started after this, leaving room for the Expo batches inside the lease. */
const RUN_BUDGET_MS = 90_000;
/** Expo messages per request (Expo's own limit). */
const EXPO_CHUNK = 100;

interface OutboxRow {
  id: number;
  user_id: string;
  kind: string;
  payload: Record<string, unknown> | null;
  created_at: string;
}
interface Sub { endpoint: string; user_id: string; p256dh: string; auth: string }
interface Device { token: string; user_id: string }
interface Targets { subs: Sub[]; devices: Device[]; locale: Map<string, string> }

/** Where each person's pushes go, or null if a lookup failed. */
async function lookup(admin: SupabaseClient, users: string[]): Promise<Targets | null> {
  const [subs, devices, profiles] = await Promise.all([
    admin.from('push_subscriptions').select('endpoint, user_id, p256dh, auth').in('user_id', users),
    admin.from('push_devices').select('token, user_id').in('user_id', users),
    admin.from('profiles').select('id, locale').in('id', users),
  ]);
  for (const [what, r] of Object.entries({ subs, devices, profiles })) {
    if (r.error) {
      console.error(what, r.error.message);
      return null;
    }
  }
  return {
    subs: (subs.data ?? []) as Sub[],
    devices: (devices.data ?? []) as Device[],
    locale: new Map((profiles.data ?? []).map((p) => [p.id as string, p.locale as string])),
  };
}

function merge(a: Targets, b: Targets): Targets {
  return { subs: [...a.subs, ...b.subs], devices: [...a.devices, ...b.devices], locale: new Map([...a.locale, ...b.locale]) };
}

serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('Authorization') !== `Bearer ${secret}`) {
    return json({ error: 'forbidden' }, 403);
  }
  webpush.setVapidDetails(
    Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@example.com',
    Deno.env.get('VAPID_PUBLIC_KEY')!,
    Deno.env.get('VAPID_PRIVATE_KEY')!,
  );
  const admin = serviceClient();
  const started = Date.now();

  // A look at what the claim will most likely return, so the targets are
  // looked up before anything is claimed: if a lookup fails nothing is touched.
  const leaseOver = new Date(started - LEASE_MS).toISOString();
  const { data: candidates, error } = await admin.from('push_outbox')
    .select('user_id')
    .is('sent_at', null)
    .or(`claimed_at.is.null,claimed_at.lt.${leaseOver}`)
    .order('created_at').limit(BATCH);
  if (error) return json({ error: 'outbox_failed' }, 500);
  if (!candidates?.length) return json({ sent: 0 });
  let targets = await lookup(admin, [...new Set(candidates.map((c) => c.user_id as string))]);
  if (!targets) return json({ error: 'lookup_failed' }, 500);

  // The claim: each row to one run only, until its lease is over.
  const { data: claimed, error: claimErr } = await admin.rpc('claim_push_outbox', {
    p_limit: BATCH, p_lease: LEASE, p_max_attempts: MAX_ATTEMPTS,
  });
  if (claimErr) {
    console.error('claim', claimErr.message);
    return json({ error: 'claim_failed' }, 500);
  }
  const pending = (claimed ?? []) as OutboxRow[];
  if (!pending.length) return json({ sent: 0 });

  /** Gives rows back unsent (the attempt still counts), for the next run. */
  const release = async (ids: number[]) => {
    if (!ids.length) return;
    const { error: e } = await admin.from('push_outbox').update({ claimed_at: null })
      .in('id', ids).is('sent_at', null);
    if (e) console.error('push_outbox release', e.message);
  };

  // Rows queued since the look (rare): their people are looked up too.
  const known = new Set(candidates.map((c) => c.user_id as string));
  const extra = [...new Set(pending.map((p) => p.user_id))].filter((u) => !known.has(u));
  if (extra.length) {
    const more = await lookup(admin, extra);
    if (!more) {
      await release(pending.map((p) => p.id));
      return json({ error: 'lookup_failed' }, 500);
    }
    targets = merge(targets, more);
  }
  const { subs, devices, locale } = targets;

  /** Closes a row: sent_at now, error null when delivered (or nobody to deliver to), else why not. */
  const mark = async (ids: number[], err: string | null) => {
    if (!ids.length) return;
    const { error: e } = await admin.from('push_outbox')
      .update({ sent_at: new Date().toISOString(), error: err }).in('id', ids);
    if (e) console.error('push_outbox outcome', ids, e.message);
  };

  let sent = 0;
  const gone = new Set<string>();
  const goneTokens = new Set<string>();
  // Rows with native devices wait for their Expo batch; each keeps its Web Push error, if any.
  let batch: { item: number; error: string | null; messages: ExpoMessage[] }[] = [];
  let batchSize = 0;

  const flushNative = async () => {
    if (!batch.length) return;
    const current = batch;
    batch = [];
    batchSize = 0;
    const results = await sendExpo(current.flatMap((b) => b.messages));
    let k = 0;
    for (const b of current) {
      let err = b.error;
      for (const m of b.messages) {
        const r = results[k++];
        if (r.ok) sent += 1;
        else if (r.gone) goneTokens.add(m.to);
        else err ??= r.error ?? 'expo error';
      }
      await mark([b.item], err);
    }
  };

  let processed = 0;
  const unstarted: number[] = [];
  for (const item of pending) {
    if (Date.now() - started > RUN_BUDGET_MS) {
      unstarted.push(item.id);
      continue;
    }
    processed += 1;
    // One bad row (an odd payload, a broken subscription) is marked with its error; the rest go on.
    let err: string | null = null;
    let messages: ExpoMessage[] = [];
    try {
      if (Date.now() - Date.parse(item.created_at) > STALE_MS) {
        await mark([item.id], 'stale');
        continue;
      }
      const msg = pushMessage(item.kind, locale.get(item.user_id) ?? 'en', item.payload ?? {});
      if (!msg) {
        await mark([item.id], null);
        continue;
      }
      for (const s of subs.filter((x) => x.user_id === item.user_id && !gone.has(x.endpoint))) {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ ...msg, tag: item.kind }),
            { TTL: 3600, urgency: 'high', timeout: WEB_PUSH_TIMEOUT_MS },
          );
          sent += 1;
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) gone.add(s.endpoint);
          else err = String(e).slice(0, 500);
        }
      }
      messages = devices.filter((x) => x.user_id === item.user_id).map((d) => ({
        to: d.token, title: msg.title, body: msg.body, data: { url: msg.url, kind: item.kind },
        sound: 'default', priority: 'high', ttl: 3600,
      }));
    } catch (e) {
      console.error('push item', item.id, e);
      err = `failed: ${String(e).slice(0, 480)}`;
      messages = [];
    }
    if (!messages.length) {
      await mark([item.id], err);
      continue;
    }
    // A row's messages stay in one Expo request, so it is marked as soon as that request returns.
    if (batchSize && batchSize + messages.length > EXPO_CHUNK) await flushNative();
    batch.push({ item: item.id, error: err, messages });
    batchSize += messages.length;
  }
  await flushNative();
  await release(unstarted);

  if (gone.size) {
    const { error: goneErr } = await admin.from('push_subscriptions').delete().in('endpoint', [...gone]);
    if (goneErr) console.error('push_subscriptions cleanup', goneErr.message);
  }
  if (goneTokens.size) {
    const { error: goneErr } = await admin.from('push_devices').delete().in('token', [...goneTokens]);
    if (goneErr) console.error('push_devices cleanup', goneErr.message);
  }
  return json({ sent, processed, released: unstarted.length });
});
