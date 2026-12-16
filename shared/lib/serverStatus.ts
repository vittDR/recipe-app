// Whether the server (Supabase: the database and the API in front of it) is
// answering. Every reply supabase-js gets is reported here (the app's client
// wraps fetch), so screens can say "the server is down" rather than a vague
// "something went wrong", and reload once it's back.
//
// Down means the server itself answered that it can't serve: a gateway error
// or "service unavailable" (502 and up), which is what the API returns when the
// database is restarting, out of memory or paused. Not:
// - no answer at all (the phone is offline: the screens already say so);
// - a 500, which is one request's bug, not an outage;
// - Edge Functions, whose 5xx are their own (a slow page to import, a timeout).
// One such answer can be a blip, so it takes two in a row; any good answer
// clears it at once.

/** Consecutive unavailable answers before the server counts as down. */
export const DOWN_AFTER = 2;

/** True when this answer means the server can't serve right now. */
export function isUnavailable(status: number, url: string): boolean {
  if (status < 502) return false;
  return !new URL(url).pathname.startsWith('/functions/');
}

/** True when this answer means the server is serving (any reply but an outage). */
export function isServing(status: number, url: string): boolean {
  return !new URL(url).pathname.startsWith('/functions/') && status < 500;
}

export interface ServerStatus {
  /** Records one reply from the server. */
  report(status: number, url: string): void;
  down(): boolean;
  /** Calls `fn` whenever down() changes. Returns a function that stops it. */
  subscribe(fn: () => void): () => void;
}

export function createServerStatus(): ServerStatus {
  let failures = 0;
  let isDown = false;
  const listeners = new Set<() => void>();
  const set = (next: boolean) => {
    if (next === isDown) return;
    isDown = next;
    listeners.forEach((fn) => fn());
  };
  return {
    report(status, url) {
      if (isUnavailable(status, url)) {
        failures += 1;
        if (failures >= DOWN_AFTER) set(true);
      } else if (isServing(status, url)) {
        failures = 0;
        set(false);
      }
    },
    down: () => isDown,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

/** The app's one status, fed by its Supabase client. */
export const serverStatus = createServerStatus();

/** Calls `fn` when the server is back after being down. Returns a function that stops it. */
export function onServerBack(fn: () => void): () => void {
  let wasDown = serverStatus.down();
  return serverStatus.subscribe(() => {
    const down = serverStatus.down();
    if (wasDown && !down) fn();
    wasDown = down;
  });
}

/**
 * fetch, reporting every reply to `status`. A request that gets no reply
 * (offline) throws as before and reports nothing.
 */
export function watchedFetch(status: ServerStatus = serverStatus, base: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const res = await base(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    status.report(res.status, url);
    return res;
  };
}
