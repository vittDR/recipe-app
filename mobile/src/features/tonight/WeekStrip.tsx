// Monday to Sunday under the Ce soir title (web/src/components/WeekStrip.tsx);
// tapping an evening switches Ce soir to it.
//   out, or not logged             a plain grey number
//   eating in, nothing decided     dotted terracotta ring
//   deck launched                  dotted ring + the avatar of whoever launched it
//   dish chosen                    the dish, round, with a terracotta check
//   eaten, to rate                 the dish with an empty star
//   eaten, rated                   the dish with a gold star
//   eaten, favourite               the dish with a terracotta heart (favourites are rated)
//   today, not selected            terracotta number and a small dot under it
//   selected                       terracotta fill (number states) or a solid
//                                  terracotta ring round the dish; the badge stays
// Which evenings are in is set in WeekSheet, from the calendar button in Ce soir's title bar;
// the sheet's Calendar pill opens every other evening (app/calendar.tsx).
// Swiping drags the dates with the finger; the new week slides in from that side.
import { useEffect, useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { isoWeekday } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { addDays } from '@web/lib/dates.ts';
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
}

/** An evening This week switches in or out. */
export interface SheetDay {
  date: string;
  together: boolean;
}

const PICTURE: DayState[] = ['chosen', 'toRate', 'rated', 'favourite'];

/** A horizontal swipe at least this long (pt) changes the week. */
const SWIPE_MIN = 40;
const CIRCLE = 34;
/** 18 round dots spaced evenly round the ring. */
const RING_R = 16;
const RING_GAP = (2 * Math.PI * RING_R) / 18;

export function WeekStrip({ days, today, selected, onSelect, onWeek }: {
  days: StripDay[]; today: string; selected: string; onSelect: (date: string) => void;
  /** Swiped: -1 the week before, 1 the week after. */
  onWeek?: (step: -1 | 1) => void;
}) {
  const { t, list, locale } = useI18n();
  const { c, shadow } = useTheme();
  const x = useSharedValue(0);
  const width = useRef(0);
  // The week shown last: when it changes, the new one slides in from the side it came from.
  const first = days[0]?.date;
  const shown = useRef(first);
  useEffect(() => {
    const was = shown.current;
    shown.current = first;
    if (!was || !first || was === first) return;
    const dir = first > was ? 1 : -1;
    // From where the finger left the dates.
    x.set(dir * Math.max(width.current, 200) + x.get());
    x.set(withTiming(0, { duration: 320 }));
  }, [first, x]);

  const go = (step: -1 | 1) => onWeek?.(step);
  const pan = Gesture.Pan()
    .enabled(!!onWeek)
    .activeOffsetX([-10, 10])
    .failOffsetY([-12, 12])
    .onUpdate((e) => {
      x.set(e.translationX);
    })
    .onEnd((e) => {
      if (Math.abs(e.translationX) >= SWIPE_MIN) {
        scheduleOnRN(go, e.translationX < 0 ? 1 : -1);
      } else {
        x.set(withSpring(0));
      }
    });
  const trackStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));

  const names = list('plan.days');
  const long = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return (
    <GestureDetector gesture={pan}>
      <View accessibilityRole="none" accessibilityLabel={t('us.thisWeek')} onLayout={(e) => (width.current = e.nativeEvent.layout.width)}
        style={{ overflow: 'hidden', paddingVertical: space(4), paddingHorizontal: space(5), borderRadius: radius.xl, backgroundColor: c.surface, boxShadow: shadow.card }}>
        <Animated.View style={[{ flexDirection: 'row', justifyContent: 'space-between' }, trackStyle]}>
          {days.map((d) => {
            const isSelected = d.date === selected;
            const isToday = d.date === today;
            const picture = PICTURE.includes(d.state);
            const numberColor = isSelected ? c['on-accent'] : isToday || d.state === 'open' || d.state === 'deck' ? c['accent-strong'] : c.faint;
            return (
              <Pressable key={d.date} accessibilityRole="button" accessibilityState={{ selected: isSelected }}
                accessibilityLabel={long.format(new Date(`${d.date}T12:00:00Z`))} onPress={() => onSelect(d.date)}
                hitSlop={4} style={{ alignItems: 'center', gap: space(2) }}>
                <Text style={{ fontSize: 11, lineHeight: 13, fontWeight: '600', color: isToday || isSelected ? c['accent-text'] : c.muted }}>
                  {names[isoWeekday(d.date) - 1].slice(0, 1)}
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
          })}
        </Animated.View>
      </View>
    </GestureDetector>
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
      return box(c.star, <Icon name="star" filled size={10} color={c.surface} />);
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
