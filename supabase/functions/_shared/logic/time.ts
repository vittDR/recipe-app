// Days, dates and fading: small helpers shared by the logic and the edge functions.

export const DAY_MS = 86_400_000;

/** A weight that halves every `halfLifeDays`: 1 now (or in the future), ½ one half-life ago. */
export function decay(ageDays: number, halfLifeDays: number): number {
  return 0.5 ** (Math.max(0, ageDays) / halfLifeDays);
}

/** Whether `s` is a real calendar date written YYYY-MM-DD ("2026-13-01" and "2026-02-30" are not). */
export function isIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T12:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/** Midday UTC of a YYYY-MM-DD date, in ms: whole days apart from any other, whatever the DST. */
export const noonUTC = (date: string) => Date.parse(`${date}T12:00:00Z`);

/** Calendar days from `a` to `b` (both YYYY-MM-DD): negative when `b` is earlier. */
export function daysBetween(a: string, b: string): number {
  return Math.round((noonUTC(b) - noonUTC(a)) / DAY_MS);
}

/** The YYYY-MM-DD date `days` after `date` (before it when negative). */
export function addDays(date: string, days: number): string {
  return new Date(noonUTC(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Resolves after `ms` milliseconds (at once when it is negative). */
export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}
