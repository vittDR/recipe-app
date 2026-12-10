// What the Ce soir week strip shows for each evening, and how a screen reader
// reads its badge. Platform-free: shared by both apps' WeekStrip and calendar.
import { useI18n } from '@platform/i18n';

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
