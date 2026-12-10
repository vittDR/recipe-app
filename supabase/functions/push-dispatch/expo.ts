// Native pushes through the Expo push service (the iOS / Android app in
// mobile/). Up to 100 messages per request; a ticket per message, in order.
// EXPO_ACCESS_TOKEN is needed only if "enhanced push security" is on for the
// Expo project.

const ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const CHUNK = 100;
/** Each request to Expo gives up after this long, so a slow run can't overlap the next. */
const TIMEOUT_MS = 15_000;

export interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  /** Read by the app when the notification is tapped: the screen to open. */
  data: { url: string; kind: string };
  sound: 'default';
  priority: 'high';
  ttl: number;
}

export interface ExpoResult {
  ok: boolean;
  /** The token can't receive pushes any more (app uninstalled, permission revoked). */
  gone: boolean;
  error: string | null;
}

/** Sends the messages; one result per message, in order. */
export async function sendExpo(messages: ExpoMessage[]): Promise<ExpoResult[]> {
  const token = Deno.env.get('EXPO_ACCESS_TOKEN');
  const results: ExpoResult[] = [];
  for (let i = 0; i < messages.length; i += CHUNK) {
    const chunk = messages.slice(i, i + CHUNK);
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(chunk),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const payload = await res.json().catch(() => null) as
        | { data?: { status: 'ok' | 'error'; message?: string; details?: { error?: string } }[]; errors?: { message: string }[] }
        | null;
      if (!res.ok || !payload?.data) {
        const error = payload?.errors?.[0]?.message ?? `expo ${res.status}`;
        results.push(...chunk.map(() => ({ ok: false, gone: false, error })));
        continue;
      }
      results.push(...chunk.map((_, k) => {
        const ticket = payload.data![k];
        if (ticket?.status === 'ok') return { ok: true, gone: false, error: null };
        return { ok: false, gone: ticket?.details?.error === 'DeviceNotRegistered', error: ticket?.message ?? 'expo error' };
      }));
    } catch (e) {
      results.push(...chunk.map(() => ({ ok: false, gone: false, error: String(e) })));
    }
  }
  return results;
}
