// Monday to Sunday under the Ce soir title (web/src/components/WeekStrip.tsx);
// tapping an evening switches Ce soir to it.
//   out, or not logged             a plain grey number
//   eating in, nothing decided     dotted terracotta ring
//   deck launched                  dotted ring + the avatar of whoever launched it
//   dish chosen                    the dish, round, with a terracotta check
//   eaten, to rate                 the dish with an empty star
//   eaten, rated                   the dish with an outline star in star-text
//   eaten, favourite               the dish with a terracotta heart (favourites are rated)
//   today, not selected            terracotta number and a small dot under it
//   selected                       terracotta fill (number states) or a solid
//                                  terracotta ring round the dish; the badge stays
// Which evenings are in is set in WeekSheet, from the calendar button in Ce soir's title bar;
// the sheet's Calendar pill opens every other evening (app/calendar.tsx).
// The strip is one continuous row of weeks: it follows the finger and snaps to a Monday.
import { useLayoutEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Circle } from 'react-native-svg';
import { isoWeekday } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { addDays } from '@web/lib/dates.ts';
import { useWeekdayNames } from '@/components/Choice.tsx';
import { Checkbox, Icon, List, ListRow, Press, Sheet, SheetHeader, T } from '@/components/ui.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';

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

const PICTURE: DayState[] = ['chosen', 'toRate', 'rated', 'favourite'];

const CIRCLE = 34;
/** 18 round dots spaced evenly round the ring. */
const RING_R = 16;
const RING_GAP = (2 * Math.PI * RING_R) / 18;
/** The week before, this one, the week after: one page each, this one in the middle. */
const PAGES = [-7, 0, 7] as const;

export function WeekStrip({ week, dayOf, today, selected, onSelect, onWeek }: {
  /** Monday to Sunday of the selected evening's week. */
  week: string[];
  /** How an evening shows, for this week and the ones either side. */
  dayOf: (date: string) => StripDay;
  today: string; selected: string; onSelect: (date: string) => void;
  /** Swiped to a neighbouring week: -1 the week before, 1 the week after. */
  onWeek?: (step: -1 | 1) => void;
}) {
  const { t, locale } = useI18n();
  const { c, shadow } = useTheme();
  const scroll = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const monday = week[0];

  // A new week (swiped to, or picked elsewhere) is the middle page again. Before paint, so the
  // dates under the finger don't move: the page it settled on now holds the same week.
  useLayoutEffect(() => {
    if (width) scroll.current?.scrollTo({ x: width, animated: false });
  }, [monday, width]);

  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const page = Math.round(e.nativeEvent.contentOffset.x / width);
    if (page !== 1) onWeek?.(page < 1 ? -1 : 1);
  };

  const names = useWeekdayNames();
  const badgeLabel = useBadgeLabel();
  const long = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const dayView = (d: StripDay) => {
    const isSelected = d.date === selected;
    const isToday = d.date === today;
    const picture = PICTURE.includes(d.state);
    const numberColor = isSelected ? c['on-accent'] : isToday || d.state === 'open' || d.state === 'deck' ? c['accent-strong'] : c.faint;
    return (
      <Pressable key={d.date} accessibilityRole="button" accessibilityState={{ selected: isSelected }}
        accessibilityLabel={[long.format(new Date(`${d.date}T12:00:00Z`)), badgeLabel(d)].filter(Boolean).join(', ')} onPress={() => onSelect(d.date)}
        hitSlop={4} style={{ alignItems: 'center', gap: space(2) }}>
        <Text style={{ fontSize: 11, lineHeight: 13, fontWeight: '600', color: isToday || isSelected ? c['accent-text'] : c.muted }}>
          {names[isoWeekday(d.date) - 1]}
        </Text>
        <View style={{
          width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center',
          backgroundColor: isSelected && !picture ? c.accent : undefined,
          boxShadow: isSelected && picture ? `0 0 0 2.5px ${c.accent}` : undefined,
        }}>
          {picture && d.photo ? (
            <Image source={d.photo} style={{ width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2 }} contentFit="cover" cachePolicy="disk" />
          ) : picture ? (
            <View style={{ width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, backgroundColor: c['accent-soft'], alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 18 }}>{d.emoji}</Text>
            </View>
          ) : (
            <Text style={{ fontSize: 14, lineHeight: 16, fontWeight: '700', fontVariant: ['tabular-nums'], color: numberColor }}>
              {Number(d.date.slice(8))}
            </Text>
          )}
          {(d.state === 'open' || d.state === 'deck') && !isSelected && (
            <Svg width={CIRCLE} height={CIRCLE} viewBox="0 0 34 34" style={{ position: 'absolute', top: 0, left: 0, overflow: 'visible' }}>
              <Circle cx={17} cy={17} r={RING_R} fill="none" stroke={c.accent} strokeWidth={2.6} strokeLinecap="round"
                strokeDasharray={[0, RING_GAP]} />
            </Svg>
          )}
          {isToday && !picture && !isSelected && (
            <View style={{ position: 'absolute', bottom: 4, width: 4, height: 4, borderRadius: 2, backgroundColor: c.accent }} />
          )}
          <DayBadge state={d.state} starter={d.starter} />
        </View>
      </Pressable>
    );
  };

  const page = (offset: number) => (
    <View key={offset} style={{ width, flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space(4), paddingHorizontal: space(5) }}>
      {week.map((date) => dayView(dayOf(offset ? addDays(date, offset) : date)))}
    </View>
  );

  return (
    <View accessibilityRole="none" accessibilityLabel={t('us.thisWeek')} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ overflow: 'hidden', borderRadius: radius.xl, backgroundColor: c.surface, boxShadow: shadow.card }}>
      {width === 0 || !onWeek ? (
        // Measuring (or nowhere to go): this week alone, laid out as it will be.
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space(4), paddingHorizontal: space(5) }}>
          {week.map((date) => dayView(dayOf(date)))}
        </View>
      ) : (
        <ScrollView ref={scroll} horizontal pagingEnabled showsHorizontalScrollIndicator={false} directionalLockEnabled
          contentOffset={{ x: width, y: 0 }} onMomentumScrollEnd={settle} scrollsToTop={false}>
          {PAGES.map(page)}
        </ScrollView>
      )}
    </View>
  );
}

/** The small round mark on an evening's top right corner (the strip and the calendar). `cut`: what it sits on. */
export function DayBadge({ state, starter, cut }: { state: DayState; starter?: { name: string; color: string }; cut?: string }) {
  const { c } = useTheme();
  const box = (bg: string, child: React.ReactNode) => (
    <View style={{
      position: 'absolute', top: -4, right: -6, width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center',
      backgroundColor: bg, boxShadow: `0 0 0 2px ${cut ?? c.surface}`,
    }}>
      {child}
    </View>
  );
  switch (state) {
    case 'deck':
      return starter ? box(starter.color, (
        <Text style={{ color: c['on-accent'], fontSize: 9, lineHeight: 10, fontWeight: '700' }}>{(starter.name || '?').slice(0, 1).toUpperCase()}</Text>
      )) : null;
    case 'chosen':
      return box(c.accent, <Icon name="check" size={10} strokeWidth={3} color={c['on-accent']} />);
    case 'toRate':
      return box(c.muted, <Icon name="star" size={10} strokeWidth={2.4} color={c.surface} />);
    case 'rated':
      // An outline star in star-text: the gold is 2.2:1 on white.
      return box(c['star-soft'], <Icon name="star" size={10} strokeWidth={2.6} color={c['star-text']} />);
    case 'favourite':
      return box(c.accent, <Icon name="heart" filled size={10} color={c['on-accent']} />);
    default:
      return null;
  }
}

/** This week: Monday to Sunday, each switched in or out for that date only; the calendar for the rest. */
export function WeekSheet({ open, onClose, days, today, onToggle, onUsual, onCalendar }: {
  open: boolean;
  onClose: () => void;
  days: SheetDay[];
  today: string;
  onToggle: (date: string, cook: boolean) => void;
  /** Opens the regular schedule (Us). */
  onUsual: () => void;
  /** Opens the calendar (/calendar?from=, the evening Ce soir shows). */
  onCalendar: () => void;
}) {
  const { t, list, locale } = useI18n();
  const { c } = useTheme();
  const names = list('plan.daysLong');
  const short = list('plan.days');
  const dayMonth = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  // "Nov 30 – Dec 6": the week the list switches; "This week" over it when it is this one.
  const rangeFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const ends = days.length ? [new Date(`${days[0].date}T12:00:00Z`), new Date(`${days[days.length - 1].date}T12:00:00Z`)] as const : null;
  const range = ends ? (typeof rangeFormat.formatRange === 'function'
    ? rangeFormat.formatRange(ends[0], ends[1]) : `${rangeFormat.format(ends[0])} – ${rangeFormat.format(ends[1])}`) : undefined;
  const current = days.some((d) => d.date === today);
  const title = current || !range ? t('us.thisWeek') : range;
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <SheetHeader title={title} subtitle={current ? range : undefined}
        action={(
          <Press onPress={onCalendar} accessibilityRole="link"
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 7, height: 40, paddingLeft: space(4), paddingRight: space(5),
              borderRadius: radius.full, backgroundColor: c['accent-soft'],
            }}>
            <Icon name="calendar" size={18} color={c['accent-text']} />
            <Text style={{ fontSize: 15, lineHeight: 18, fontWeight: '700', color: c['accent-text'] }}>{t('calendar.open')}</Text>
          </Press>
        )} />
      <List>
        {days.map((d) => {
          const name = names[isoWeekday(d.date) - 1];
          // An evening gone by is what happened: shown, not switched.
          const past = d.date < today;
          const isToday = d.date === today;
          return (
            <View key={d.date} style={past ? { opacity: 0.5 } : null}>
              <ListRow title={name}
                icon={(
                  <View style={{ width: 34, alignItems: 'center' }}>
                    <T v="caption" color={isToday ? 'accent-text' : 'muted'}>{short[isoWeekday(d.date) - 1]}</T>
                    <Text style={[type.headline, { color: isToday ? c['accent-text'] : c.ink }]}>{Number(d.date.slice(8))}</Text>
                  </View>
                )}
                meta={isToday ? t('week.today') : d.date === addDays(today, 1) ? t('week.tomorrow') : undefined}
                trailing={<Checkbox checked={d.together} label={`${name} ${dayMonth.format(new Date(`${d.date}T12:00:00Z`))}`}
                  disabled={past} onChange={(v) => onToggle(d.date, v)} color={c.accent} />} />
            </View>
          );
        })}
      </List>
      <List style={{ marginTop: space(6) }}>
        <ListRow onPress={onUsual} chevron tile="plain" icon={<Icon name="sync" size={18} color={c['ink-2']} />}
          title={t('week.usual')} meta={t('week.usualHint')} />
      </List>
    </Sheet>
  );
}
