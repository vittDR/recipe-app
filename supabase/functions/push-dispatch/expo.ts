// Native pushes through the Expo push service (the iOS / Android app in
// mobile/). Up to 100 messages per request; a ticket per message, in order.
// A ticket only says Expo took the message: whether Apple or Google delivered
// it comes later as a receipt (getReceipts), which is where an uninstalled
// app shows up as DeviceNotRegistered.
// EXPO_ACCESS_TOKEN is needed only if "enhanced push security" is on for the
// Expo project.

const SEND = 'https://exp.host/--/api/v2/push/send';
const RECEIPTS = 'https://exp.host/--/api/v2/push/getReceipts';
const CHUNK = 100;
/** Receipt ids per getReceipts request (Expo's limit). */
export const RECEIPT_CHUNK = 1000;
/** Each request to Expo gives up after this long, so a slow run can't overlap the next. */
const TIMEOUT_MS = 15_000;
/** Ticket and receipt errors worth another try later; any other error is final. */
const TRANSIENT_ERRORS = new Set(['MessageRateExceeded']);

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
  /** A failure worth trying again (Expo down or rate limiting, a timeout, the network). */
  transient: boolean;
  error: string | null;
  /** The ticket of an accepted message, for its receipt. */
  ticketId: string | null;
}

const headers = () => {
  const token = Deno.env.get('EXPO_ACCESS_TOKEN');
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

/** Sends the messages; one result per message, in order. */
export async function sendExpo(messages: ExpoMessage[]): Promise<ExpoResult[]> {
  const results: ExpoResult[] = [];
  for (let i = 0; i < messages.length; i += CHUNK) {
    const chunk = messages.slice(i, i + CHUNK);
    const fail = (error: string, transient: boolean) =>
      results.push(...chunk.map(() => ({ ok: false, gone: false, transient, error, ticketId: null })));
    try {
      const res = await fetch(SEND, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify(chunk),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const payload = await res.json().catch(() => null) as
        | { data?: { status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } }[]; errors?: { message: string }[] }
        | null;
      if (!res.ok || !payload?.data) {
        fail(payload?.errors?.[0]?.message ?? `expo ${res.status}`, res.status >= 500 || res.status === 429 || res.ok);
        continue;
      }
      results.push(...chunk.map((_, k): ExpoResult => {
        const ticket = payload.data![k];
        if (ticket?.status === 'ok') return { ok: true, gone: false, transient: false, error: null, ticketId: ticket.id ?? null };
        const code = ticket?.details?.error;
        return {
          ok: false, gone: code === 'DeviceNotRegistered', transient: !ticket || TRANSIENT_ERRORS.has(code ?? ''),
          error: ticket?.message ?? code ?? 'expo error', ticketId: null,
        };
      }));
    } catch (e) {
      // A timeout: Expo has often taken the batch already, so sending it again
      // would notify people twice; it is closed, not retried. Any other error
      // (the connection never opened) is tried again on the next run.
      const timedOut = e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError');
      fail(String(e).slice(0, 300), !timedOut);
    }
  }
  return results;
}

/**
 * The receipts Expo has for these tickets: for each id it knows, whether the
 * device is gone (DeviceNotRegistered). Ids it doesn't list aren't ready yet.
 * Throws when Expo can't be asked.
 */
export async function expoReceipts(ids: string[]): Promise<Map<string, { gone: boolean; error: string | null }>> {
  const out = new Map<string, { gone: boolean; error: string | null }>();
  for (let i = 0; i < ids.length; i += RECEIPT_CHUNK) {
    const res = await fetch(RECEIPTS, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ ids: ids.slice(i, i + RECEIPT_CHUNK) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const payload = await res.json().catch(() => null) as
      | { data?: Record<string, { status: 'ok' | 'error'; message?: string; details?: { error?: string } }> }
      | null;
    if (!res.ok || !payload?.data) throw new Error(`expo receipts ${res.status}`);
    for (const [id, r] of Object.entries(payload.data)) {
      out.set(id, { gone: r.details?.error === 'DeviceNotRegistered', error: r.status === 'ok' ? null : r.message ?? r.details?.error ?? 'error' });
    }
  }
  return out;
}
