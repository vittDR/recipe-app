// Cook-at-home days: a date set on the This week screen wins, otherwise the
// usual week's weekday, otherwise yes. Mirrors is_cook_day() on the server.

import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { addDays, isoWeekday, todayIn } from './dates.ts';
import type { PlanDate, PlanDay } from './types.ts';

/** Today and the six days after it, in the household's time zone. */
export function comingDays(timeZone: string): string[] {
  const today = todayIn(timeZone);
  return Array.from({ length: 7 }, (_, i) => addDays(today, i));
}

export function cooksOn(date: string, usual: PlanDay[] | null | undefined, dates: PlanDate[] | null | undefined): boolean {
  return dates?.find((d) => d.for_date === date)?.cook_at_home
    ?? usual?.find((d) => d.weekday === isoWeekday(date))?.cook_at_home
    ?? true;
}

/** Ce soir for one evening of the week: today is plain "/", another day "/?date=…" (Ce soir still reads the older "/?day=…"). */
export function eveningPath(date: string, today: string): string {
  return date === today ? '/' : `/?date=${date}`;
}

/** Ce soir for an evening in the household's time zone (no evening: plain Ce soir). */
export function useEveningHome(date: string | null | undefined): string {
  const { household } = useSession();
  return date ? eveningPath(date, todayIn(household!.timezone)) : '/';
}

/** "Tonight", "Tomorrow" or the weekday's name, for an evening of the week. */
export function useEveningName(): (date: string, today: string) => string {
  const { t, list } = useI18n();
  const names = list('plan.daysLong');
  return (date, today) => {
    if (date === today) return t('tonight.title');
    if (date === addDays(today, 1)) return t('tonight.tomorrow');
    return names[isoWeekday(date) - 1];
  };
}
