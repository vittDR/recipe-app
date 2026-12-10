// Sends queued pushes (public.push_outbox) to each person's Web Push
// subscriptions (the PWA) and native devices (the iOS / Android app, through
// Expo). Called every minute by pg_cron with the CRON_SECRET; not callable by app users.
// Secrets: CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...),
// and EXPO_ACCESS_TOKEN only if enhanced push security is on for the Expo project.
//
// Rows are claimed before anything is sent: an update that sets sent_at only
// where it is still null, so of two overlapping runs only one gets each row
// (the other's update finds it taken and skips it). A run that dies after
// claiming loses those pushes rather than sending them twice: they are
// prompts, a late duplicate is worse than a missed one.

import webpush from 'npm:web-push@3.6.7';
import { json, serve, serviceClient } from '../_shared/http.ts';
import { pushMessage } from '../_shared/push-messages.ts';
import { sendExpo, type ExpoMessage } from './expo.ts';

const BATCH = 100;
/** Each Web Push request gives up after this long, so a slow endpoint can't hold the queue. */
const WEB_PUSH_TIMEOUT_MS = 10_000;
/** Older prompts are not worth sending. */
const STALE_MS = 2 * 3_600_000;
/** What a claimed row says until its outcome is written (and forever, if the run dies). */
const CLAIMED = 'claimed';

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

  const { data: candidates, error } = await admin.from('push_outbox')
    .select('id, user_id')
    .is('sent_at', null).order('created_at').limit(BATCH);
  if (error) return json({ error: 'outbox_failed' }, 500);
  if (!candidates?.length) return json({ sent: 0 });

  // Where to send, looked up before claiming: if a lookup fails nothing is marked sent.
  const users = [...new Set(candidates.map((p) => p.user_id))];
  const [subs, devices, profiles] = await Promise.all([
    admin.from('push_subscriptions').select('endpoint, user_id, p256dh, auth').in('user_id', users),
    admin.from('push_devices').select('token, user_id').in('user_id', users),
    admin.from('profiles').select('id, locale').in('id', users),
  ]);
  for (const [what, r] of Object.entries({ subs, devices, profiles })) {
    if (r.error) {
      console.error(what, r.error.message);
      return json({ error: 'lookup_failed' }, 500);
    }
  }
  const localeOf = new Map((profiles.data ?? []).map((p) => [p.id, p.locale]));

  // The claim: only rows still unsent come back, each to one run only.
  const { data: pending, error: claimErr } = await admin.from('push_outbox')
    .update({ sent_at: new Date().toISOString(), error: CLAIMED })
    .in('id', candidates.map((c) => c.id))
    .is('sent_at', null)
    .select('id, user_id, kind, payload, created_at');
  if (claimErr) return json({ error: 'claim_failed' }, 500);
  if (!pending?.length) return json({ sent: 0 });

  let sent = 0;
  const gone = new Set<string>();
  /** Each claimed row's outcome: null when delivered (or nobody to deliver to), else why not. */
  const outcome = new Map<number, string | null>(pending.map((p) => [p.id, null]));
  // Native messages are sent together at the end, in batches; each remembers its outbox item.
  const native: { item: number; message: ExpoMessage }[] = [];

  for (const item of pending) {
    // One bad row (an odd payload, a broken subscription) is marked with its error; the rest go on.
    try {
      if (Date.now() - Date.parse(item.created_at) > STALE_MS) {
        outcome.set(item.id, 'stale');
        continue;
      }
      const msg = pushMessage(item.kind, localeOf.get(item.user_id) ?? 'en', item.payload ?? {});
      if (!msg) continue;
      for (const s of (subs.data ?? []).filter((x) => x.user_id === item.user_id && !gone.has(x.endpoint))) {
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
          else outcome.set(item.id, String(e).slice(0, 500));
        }
      }
      for (const d of (devices.data ?? []).filter((x) => x.user_id === item.user_id)) {
        native.push({
          item: item.id,
          message: { to: d.token, title: msg.title, body: msg.body, data: { url: msg.url, kind: item.kind }, sound: 'default', priority: 'high', ttl: 3600 },
        });
      }
    } catch (e) {
      console.error('push item', item.id, e);
      outcome.set(item.id, `failed: ${String(e).slice(0, 480)}`);
    }
  }

  const goneTokens = new Set<string>();
  if (native.length) {
    const results = await sendExpo(native.map((n) => n.message));
    results.forEach((r, i) => {
      if (r.ok) sent += 1;
      else if (r.gone) goneTokens.add(native[i].message.to);
      else outcome.set(native[i].item, r.error ?? 'expo error');
    });
  }

  // Outcomes: the delivered all at once, the others one by one (each has its own error).
  const delivered = [...outcome].filter(([, e]) => e === null).map(([id]) => id);
  const writes = [
    ...(delivered.length ? [admin.from('push_outbox').update({ error: null }).in('id', delivered)] : []),
    ...[...outcome].filter(([, e]) => e !== null).map(([id, e]) => admin.from('push_outbox').update({ error: e }).eq('id', id)),
  ];
  for (const r of await Promise.all(writes)) if (r.error) console.error('push_outbox outcome', r.error.message);
  if (gone.size) {
    const { error: goneErr } = await admin.from('push_subscriptions').delete().in('endpoint', [...gone]);
    if (goneErr) console.error('push_subscriptions cleanup', goneErr.message);
  }
  if (goneTokens.size) {
    const { error: goneErr } = await admin.from('push_devices').delete().in('token', [...goneTokens]);
    if (goneErr) console.error('push_devices cleanup', goneErr.message);
  }
  return json({ sent, processed: pending.length });
});
