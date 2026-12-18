// Sends queued pushes (public.push_outbox) to each person's Web Push
// subscriptions (the PWA) and native devices (the iOS / Android app, through
// Expo). Called every minute by pg_cron (POST, with the CRON_SECRET); not
// callable by app users.
// Secrets: CRON_SECRET; VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT
// (mailto:...) for Web Push: without all three, Web Push is skipped (logged)
// and native pushes still go; EXPO_ACCESS_TOKEN only if enhanced push security
// is on for the Expo project.
//
// Delivery (migrations/20261227000001_push_claim.sql): rows are claimed with
// claim_push_outbox(), a lease (claimed_at) that overlapping runs never share.
// Each row is marked sent (sent_at, error) as soon as its outcome is known, so
// a run that dies leaves only its unmarked rows, which the next run claims again
// once the lease is over (at most MAX_ATTEMPTS tries, then 'gave_up').
// A row that reached nobody because of a passing failure (a 5xx or 429, a
// timeout, the network) is handed back for the next run instead, until its
// last attempt. A row that reached some of its targets is closed (retrying it
// would repeat the push on those).
//
// The duplicate window: a row is sent and then marked. If the run dies between
// the two, the row goes out once more on its next attempt. For a row with Web
// Push only, that window is one database update. Native messages are batched,
// so a row with devices is marked only after its Expo batch returns: if the run
// dies in between, its Web Push (already sent) and its batch repeat once.
// Each run stops starting new rows after RUN_BUDGET_MS and hands the rest back,
// so it ends well inside the lease and a live run's rows are never reclaimed.
//
// Receipts: each ticket Expo accepts is kept (push_receipts, migrations/
// 20270112000003_edge_quotas.sql); from RECEIPT_DELAY_MS on, a run asks Expo
// for its receipt and removes the device when it is DeviceNotRegistered.
//
// Duplicates across apps: a person's Web Push subscription from the same kind
// of phone as one of their native devices (the iPhone home-screen app next to
// the iOS app) is skipped, so that phone shows each push once
// (_shared/logic/pushTargets.ts). Their computers' browsers still get it.

import webpush from 'npm:web-push@3.6.7';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { hasBearer, json, serve, serviceClient } from '../_shared/http.ts';
import { pushMessage } from '../_shared/push-messages.ts';
import { webSubsToSend } from '../_shared/logic/pushTargets.ts';
import { expoReceipts, RECEIPT_CHUNK, sendExpo, type ExpoMessage } from './expo.ts';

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
/** Expo has a ticket's receipt ready within about 15 minutes. */
const RECEIPT_DELAY_MS = 15 * 60_000;
/** A receipt still not ready after this is given up (Expo keeps them a day). */
const RECEIPT_GIVE_UP_MS = 24 * 3_600_000;

interface OutboxRow {
  id: number;
  user_id: string;
  kind: string;
  payload: Record<string, unknown> | null;
  created_at: string;
  attempts: number;
}
interface Sub { endpoint: string; user_id: string; p256dh: string; auth: string; user_agent: string | null }
interface Device { token: string; user_id: string; platform: string }
interface Targets { subs: Sub[]; devices: Device[]; locale: Map<string, string> }

/** Where each person's pushes go, or null if a lookup failed. */
async function lookup(admin: SupabaseClient, users: string[]): Promise<Targets | null> {
  const [subs, devices, profiles] = await Promise.all([
    admin.from('push_subscriptions').select('endpoint, user_id, p256dh, auth, user_agent').in('user_id', users),
    admin.from('push_devices').select('token, user_id, platform').in('user_id', users),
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

let vapid: boolean | null = null;
/** Whether Web Push can be sent: the three VAPID secrets set and accepted (checked once per instance). */
function webPushReady(): boolean {
  if (vapid !== null) return vapid;
  const subject = Deno.env.get('VAPID_SUBJECT');
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!subject || !publicKey || !privateKey) {
    console.error('push-dispatch: VAPID_SUBJECT, VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY not set, Web Push skipped');
    return (vapid = false);
  }
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    return (vapid = true);
  } catch (e) {
    console.error('push-dispatch: VAPID secrets rejected, Web Push skipped:', e instanceof Error ? e.message : e);
    return (vapid = false);
  }
}

/** A Web Push failure worth trying again: the push service is down or busy, or it never answered. */
const transientWebPush = (status: number | undefined) => status === undefined || status === 429 || status >= 500;

/** Reads the receipts of tickets old enough to have one, and drops the devices Expo says are gone. */
async function readReceipts(admin: SupabaseClient): Promise<{ checked: number; gone: number }> {
  const now = Date.now();
  const { data, error } = await admin.from('push_receipts').select('ticket_id, token, created_at')
    .lt('created_at', new Date(now - RECEIPT_DELAY_MS).toISOString())
    .order('created_at').limit(RECEIPT_CHUNK);
  if (error) {
    console.error('push_receipts', error.message);
    return { checked: 0, gone: 0 };
  }
  if (!data?.length) return { checked: 0, gone: 0 };
  let receipts: Awaited<ReturnType<typeof expoReceipts>>;
  try {
    receipts = await expoReceipts(data.map((r) => r.ticket_id as string));
  } catch (e) {
    console.warn('push-dispatch: receipts', String(e));
    return { checked: 0, gone: 0 };
  }
  const done: string[] = [];
  const goneTokens = new Set<string>();
  for (const r of data) {
    const receipt = receipts.get(r.ticket_id as string);
    if (receipt) {
      done.push(r.ticket_id as string);
      if (receipt.gone) goneTokens.add(r.token as string);
      else if (receipt.error) console.warn('push-dispatch: receipt', receipt.error);
    } else if (now - Date.parse(r.created_at as string) > RECEIPT_GIVE_UP_MS) done.push(r.ticket_id as string);
  }
  if (goneTokens.size) {
    const { error: goneErr } = await deleteIn(admin, 'push_devices', 'token', [...goneTokens]);
    if (goneErr) console.error('push_devices cleanup', goneErr.message);
  }
  if (done.length) {
    const { error: delErr } = await deleteIn(admin, 'push_receipts', 'ticket_id', done);
    if (delErr) console.error('push_receipts cleanup', delErr.message);
  }
  return { checked: done.length, gone: goneTokens.size };
}

/**
 * Deletes rows by a list of values, a slice at a time: the list travels in the
 * request's address, and a thousand tokens or ids would pass its length limit.
 */
async function deleteIn(admin: SupabaseClient, table: string, column: string, values: string[]): Promise<{ error: { message: string } | null }> {
  for (let i = 0; i < values.length; i += DELETE_BATCH) {
    const { error } = await admin.from(table).delete().in(column, values.slice(i, i + DELETE_BATCH));
    if (error) return { error };
  }
  return { error: null };
}
const DELETE_BATCH = 100;

serve(async (req) => {
  if (!(await hasBearer(req, Deno.env.get('CRON_SECRET')))) return json({ error: 'forbidden' }, 403);
  const admin = serviceClient();
  const started = Date.now();
  const webPush = webPushReady();

  // A look at what the claim will most likely return, so the targets are
  // looked up before anything is claimed: if a lookup fails nothing is touched.
  const leaseOver = new Date(started - LEASE_MS).toISOString();
  const { data: candidates, error } = await admin.from('push_outbox')
    .select('user_id')
    .is('sent_at', null)
    .or(`claimed_at.is.null,claimed_at.lt.${leaseOver}`)
    .order('created_at').limit(BATCH);
  if (error) return json({ error: 'outbox_failed' }, 500);
  if (!candidates?.length) return json({ sent: 0, receipts: await readReceipts(admin) });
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
  if (!pending.length) return json({ sent: 0, receipts: await readReceipts(admin) });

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

  /** What became of one row's pushes so far. */
  interface Outcome { row: OutboxRow; delivered: number; transient: boolean; error: string | null }
  let sent = 0;
  let retried = 0;
  /** Closes the row, or hands it back when nothing reached anyone for a passing reason and tries are left. */
  const settle = async (o: Outcome) => {
    if (o.delivered === 0 && o.transient && o.row.attempts < MAX_ATTEMPTS) {
      retried += 1;
      await release([o.row.id]);
    } else {
      await mark([o.row.id], o.error);
    }
  };

  const gone = new Set<string>();
  const goneTokens = new Set<string>();
  const tickets: { ticket_id: string; token: string }[] = [];
  // Rows with native devices wait for their Expo batch.
  let batch: { outcome: Outcome; messages: ExpoMessage[] }[] = [];
  let batchSize = 0;

  const flushNative = async () => {
    if (!batch.length) return;
    const current = batch;
    batch = [];
    batchSize = 0;
    const results = await sendExpo(current.flatMap((b) => b.messages));
    let k = 0;
    for (const { outcome, messages } of current) {
      for (const m of messages) {
        const r = results[k++];
        if (r.ok) {
          sent += 1;
          outcome.delivered += 1;
          if (r.ticketId) tickets.push({ ticket_id: r.ticketId, token: m.to });
        } else if (r.gone) goneTokens.add(m.to);
        else {
          outcome.transient ||= r.transient;
          outcome.error ??= r.error ?? 'expo error';
        }
      }
      await settle(outcome);
    }
  };

  let processed = 0;
  let webSkipped = false;
  const unstarted: number[] = [];
  for (const item of pending) {
    if (Date.now() - started > RUN_BUDGET_MS) {
      unstarted.push(item.id);
      continue;
    }
    processed += 1;
    // One bad row (an odd payload, a broken subscription) is marked with its error; the rest go on.
    const outcome: Outcome = { row: item, delivered: 0, transient: false, error: null };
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
      const myDevices = devices.filter((x) => x.user_id === item.user_id);
      const mySubs = webSubsToSend(subs.filter((x) => x.user_id === item.user_id && !gone.has(x.endpoint)), myDevices);
      if (mySubs.length && !webPush) {
        webSkipped = true;
        outcome.error = 'web push not configured';
      }
      for (const s of webPush ? mySubs : []) {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ ...msg, tag: item.kind }),
            { TTL: 3600, urgency: 'high', timeout: WEB_PUSH_TIMEOUT_MS },
          );
          sent += 1;
          outcome.delivered += 1;
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) gone.add(s.endpoint);
          else {
            outcome.transient ||= transientWebPush(status);
            outcome.error = String(e).slice(0, 500);
          }
        }
      }
      messages = myDevices.map((d) => ({
        to: d.token, title: msg.title, body: msg.body, data: { url: msg.url, kind: item.kind },
        sound: 'default', priority: 'high', ttl: 3600,
      }));
    } catch (e) {
      console.error('push item', item.id, e);
      await mark([item.id], `failed: ${String(e).slice(0, 480)}`);
      continue;
    }
    if (!messages.length) {
      await settle(outcome);
      continue;
    }
    // A row's messages stay in one Expo request, so it is settled as soon as that request returns.
    if (batchSize && batchSize + messages.length > EXPO_CHUNK) await flushNative();
    batch.push({ outcome, messages });
    batchSize += messages.length;
  }
  await flushNative();
  await release(unstarted);

  if (gone.size) {
    const { error: goneErr } = await deleteIn(admin, 'push_subscriptions', 'endpoint', [...gone]);
    if (goneErr) console.error('push_subscriptions cleanup', goneErr.message);
  }
  if (goneTokens.size) {
    const { error: goneErr } = await deleteIn(admin, 'push_devices', 'token', [...goneTokens]);
    if (goneErr) console.error('push_devices cleanup', goneErr.message);
  }
  if (tickets.length) {
    const { error: ticketErr } = await admin.from('push_receipts').upsert(tickets, { ignoreDuplicates: true });
    if (ticketErr) console.warn('push_receipts', ticketErr.message); // only the receipt check is lost
  }
  const receipts = Date.now() - started < RUN_BUDGET_MS ? await readReceipts(admin) : null;
  return json({ sent, processed, retried, released: unstarted.length, web_push_skipped: webSkipped, receipts });
}, { methods: ['POST'] });
