// Calendar dates as YYYY-MM-DD strings, worked out at noon UTC so a time zone
// or a daylight-saving change never moves a day.

import { addDays, daysBetween, noonUTC } from '@logic/time.ts';

// One set of day maths for the app and the edge functions.
export { addDays, DAY_MS, daysBetween, isIsoDate as isDate, noonUTC } from '@logic/time.ts';

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Today's date in a time zone. Add days to it with addDays, never by adding
 * 24 h to now: around a daylight-saving change that repeats or skips a day.
 */
export function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
}

/** ISO weekday (1 = Monday) of a YYYY-MM-DD date. */
export function isoWeekday(date: string): number {
  const d = new Date(noonUTC(date)).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Monday to Sunday of the week a date is in. */
export function weekOf(date: string): string[] {
  const monday = addDays(date, 1 - isoWeekday(date));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** The first day of the date's month, and of the month `n` months later. */
export function monthStart(date: string, n = 0): string {
  const d = new Date(noonUTC(date));
  return iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1, 12));
}

/** Every day of the month that starts on `first`. */
export function monthDays(first: string): string[] {
  const next = monthStart(first, 1);
  return Array.from({ length: daysBetween(first, next) }, (_, i) => addDays(first, i));
}
