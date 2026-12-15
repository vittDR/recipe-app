// What the Ce soir week strip shows for each evening, and how a screen reader
// reads its badge. Platform-free: used by WeekStrip and the calendar.
import { useI18n } from '@platform/i18n';
import { daysBetween, noonUTC, weekOf } from './dates.ts';

/** What an evening shows in the strip. */
export type DayState = 'out' | 'open' | 'deck' | 'chosen' | 'toRate' | 'rated' | 'favourite';

export interface StripDay {
  date: string;
  state: DayState;
  /** The dish's thumbnail (picture states); its emoji when it has no photo. */
  photo?: string | null;
  emoji?: string;
  /** Who launched the evening's deck (deck state). */
  starter?: { name: string; color: string };
  /** The household's rating (rated state), for the badge's label. */
  stars?: number;
}

/** An evening's badge, without its person: who launched a running deck, else the dish and how it was rated. */
export type EveningBadge =
  | { state: 'deck'; startedBy: string }
  | { state: 'chosen' | 'toRate' | 'rated' | 'favourite'; stars?: number };

/**
 * The badge the strip and the calendar draw on an evening: a deck still
 * running from today on comes first; then the dish, chosen until it's eaten
 * (a past evening, or cooked), then a favourite, rated or still to rate.
 * Null when the evening has neither.
 */
export function eveningBadge(date: string, today: string, { running, meal, mark }: {
  running?: { started_by: string } | null;
  meal?: { status: string } | null;
  mark?: { favorite?: boolean | null; stars?: number | null } | null;
}): EveningBadge | null {
  if (running && date >= today) return { state: 'deck', startedBy: running.started_by };
  if (!meal) return null;
  const stars = mark?.stars ?? undefined;
  if (date >= today && meal.status !== 'cooked') return { state: 'chosen', stars };
  return { state: mark?.favorite ? 'favourite' : mark?.stars ? 'rated' : 'toRate', stars };
}

/** What an evening's badge says to a screen reader ("Cooked, rated 4"); null when it has none. */
export function useBadgeLabel() {
  const { t } = useI18n();
  return (d: Pick<StripDay, 'state' | 'starter' | 'stars'>): string | null => {
    switch (d.state) {
      case 'open': return t('tonight.badges.open');
      case 'deck': return d.starter ? t('tonight.partnerLaunched', { name: d.starter.name }) : t('tonight.badges.open');
      case 'chosen': return t('tonight.badges.chosen');
      case 'toRate': return t('tonight.badges.toRate');
      case 'rated': return d.stars ? t('tonight.badges.rated', { n: d.stars }) : t('tonight.badges.toRate');
      case 'favourite': return t('tonight.badges.favourite');
      default: return null;
    }
  };
}

/** An evening This week switches in or out. */
export interface SheetDay {
  date: string;
  together: boolean;
}

/**
 * This week's sheet header for the week `days` covers: "This week", "Next week", "Last week",
 * else "Week of Dec 21"; under it, the dates ("Dec 7 – 13"). `away`: not the week today is in.
 */
export function useWeekTitle(days: SheetDay[], today: string) {
  const { t, locale } = useI18n();
  if (!days.length) return { title: t('us.thisWeek'), range: undefined, away: false };
  const short = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const first = noonUTC(days[0].date);
  const last = noonUTC(days[days.length - 1].date);
  const range = typeof short.formatRange === 'function' ? short.formatRange(first, last) : `${short.format(first)} – ${short.format(last)}`;
  const weeks = Math.round(daysBetween(weekOf(today)[0], days[0].date) / 7);
  const title = weeks === 0 ? t('us.thisWeek') : weeks === 1 ? t('week.next') : weeks === -1 ? t('week.last')
    : t('week.of', { date: short.format(first) });
  return { title, range, away: weeks !== 0 };
}
