// Sends queued pushes (public.push_outbox) to each person's Web Push
// subscriptions (the PWA) and native devices (the iOS / Android app, through
// Expo). Called every minute by pg_cron with the CRON_SECRET; not callable by app users.
// Secrets: CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...),
// and EXPO_ACCESS_TOKEN only if enhanced push security is on for the Expo project.

import webpush from 'npm:web-push@3.6.7';
import { json, serviceClient } from '../_shared/http.ts';
import { pushMessage } from '../_shared/push-messages.ts';
import { sendExpo, type ExpoMessage } from './expo.ts';

const BATCH = 100;

Deno.serve(async (req) => {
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

  const { data: pending, error } = await admin.from('push_outbox')
    .select('id, user_id, kind, payload, created_at')
    .is('sent_at', null).order('created_at').limit(BATCH);
  if (error) return json({ error: error.message }, 500);
  if (!pending?.length) return json({ sent: 0 });

  const users = [...new Set(pending.map((p) => p.user_id))];
  const [{ data: subs }, { data: devices }, { data: profiles }] = await Promise.all([
    admin.from('push_subscriptions').select('endpoint, user_id, p256dh, auth').in('user_id', users),
    admin.from('push_devices').select('token, user_id').in('user_id', users),
    admin.from('profiles').select('id, locale').in('id', users),
  ]);
  const localeOf = new Map((profiles ?? []).map((p) => [p.id, p.locale]));

  let sent = 0;
  const gone = new Set<string>();
  const errors = new Map<string, string>();
  // Native messages are sent together at the end, in batches; each remembers its outbox item.
  const native: { item: string; message: ExpoMessage }[] = [];
  const stale = new Set<string>();

  for (const item of pending) {
    // Stale prompts are not worth sending.
    if (Date.now() - Date.parse(item.created_at) > 2 * 3_600_000) {
      stale.add(item.id);
      continue;
    }
    const msg = pushMessage(item.kind, localeOf.get(item.user_id) ?? 'en', item.payload ?? {});
    if (!msg) continue;
    for (const s of (subs ?? []).filter((x) => x.user_id === item.user_id && !gone.has(x.endpoint))) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ ...msg, tag: item.kind }),
          { TTL: 3600, urgency: 'high' },
        );
        sent += 1;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) gone.add(s.endpoint);
        else errors.set(item.id, String(e));
      }
    }
    for (const d of (devices ?? []).filter((x) => x.user_id === item.user_id)) {
      native.push({
        item: item.id,
        message: { to: d.token, title: msg.title, body: msg.body, data: { url: msg.url, kind: item.kind }, sound: 'default', priority: 'high', ttl: 3600 },
      });
    }
  }

  const goneTokens = new Set<string>();
  if (native.length) {
    const results = await sendExpo(native.map((n) => n.message));
    results.forEach((r, i) => {
      if (r.ok) sent += 1;
      else if (r.gone) goneTokens.add(native[i].message.to);
      else errors.set(native[i].item, r.error ?? 'expo error');
    });
  }

  for (const item of pending) {
    await admin.from('push_outbox')
      .update({ sent_at: new Date().toISOString(), error: stale.has(item.id) ? 'stale' : errors.get(item.id) ?? null })
      .eq('id', item.id);
  }
  if (gone.size) await admin.from('push_subscriptions').delete().in('endpoint', [...gone]);
  if (goneTokens.size) await admin.from('push_devices').delete().in('token', [...goneTokens]);
  return json({ sent, processed: pending.length });
});
