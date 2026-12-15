// Monday to Sunday under the Ce soir title;
// tapping an evening switches Ce soir to it.
//   out, or not logged             a plain grey number
//   eating in, nothing decided     dotted terracotta ring
//   deck launched                  dotted ring + the avatar of whoever launched it
//   dish chosen                    the dish, round, with a terracotta check
//   eaten, to rate                 the dish with an empty star
//   eaten, rated                   the dish with a filled gold star
//   eaten, favourite               the dish with a terracotta heart (favourites are rated)
//   today, not selected            terracotta number and a small dot under it
//   selected                       terracotta fill (number states) or a solid
//                                  terracotta ring round the dish; the badge stays
// Which evenings are in is set in WeekSheet, from the calendar button in Ce soir's title bar;
// its arrows turn the sheet's own week (Ce soir and this strip stay put); it opens on the selected evening's week.
// The calendar between the arrows opens any evening (app/calendar.tsx).
// The strip is one continuous row of weeks: it follows the finger and snaps to a Monday.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { Image } from 'expo-image';
// Gesture handler's, so a sideways drag on the strip turns the week rather than the tab ((tabs)/_layout.tsx).
import { ScrollView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { isoWeekday } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { addDays, dateFormats, noonUTC } from '@shared/lib/dates.ts';
import { useWeekdayNames } from '@/components/Choice.tsx';
import { Checkbox, Icon, List, ListRow, PhotoDim, Press, Sheet, SheetHeader, T } from '@/components/ui.tsx';
import { tick } from '@/lib/haptics.ts';
import { radius, space, type, useTheme } from '@/theme/index.tsx';
import { type DayState, type SheetDay, type StripDay, useBadgeLabel, useWeekTitle } from '@shared/lib/weekStrip.ts';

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
  const { long } = dateFormats(locale);
  const dayView = (d: StripDay) => {
    const isSelected = d.date === selected;
    const isToday = d.date === today;
    const picture = PICTURE.includes(d.state);
    const numberColor = isSelected ? c['on-accent'] : isToday || d.state === 'open' || d.state === 'deck' ? c['accent-strong'] : c['date-number'];
    return (
      <Pressable key={d.date} accessibilityRole="button" accessibilityState={{ selected: isSelected }}
        accessibilityLabel={[long.format(noonUTC(d.date)), badgeLabel(d)].filter(Boolean).join(', ')} onPress={() => onSelect(d.date)}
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
            <View style={{ width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, overflow: 'hidden' }}>
              <Image source={d.photo} style={{ width: CIRCLE, height: CIRCLE }} contentFit="cover" cachePolicy="disk" />
              <PhotoDim />
            </View>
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
      // A filled gold star on its soft tint (dark: a solid gold disc, the star in brown).
      return box(c['star-badge'], <Icon name="star" filled size={10} color={c['star-badge-icon']} />);
    case 'favourite':
      return box(c.accent, <Icon name="heart" filled size={10} color={c['on-accent']} />);
    default:
      return null;
  }
}

/** How far a swipe goes before it turns the week, and how fast a flick must be. */
const TURN_AT = 60;
const FLICK = 0.4;

/**
 * This week: Monday to Sunday, each switched in or out for that date only. It opens on the
 * selected evening's week; the arrows, or a swipe across the list, turn to the week before or
 * after without moving Ce soir or its strip. The calendar in between for the rest.
 */
/**
 * One evening of the week, switched on or off: the day and date as its icon, the
 * day spelt out, Today or Tomorrow under it, and the checkbox (the This week
 * sheet, and onboarding's week step with `tile` and a muted name when off).
 */
export function WeekDayRow({ date, today, name, short, on, label, onChange, disabled, waiting, tile }: {
  date: string; today: string; name: string; short: string; on: boolean; label: string;
  onChange: (on: boolean) => void; disabled?: boolean; waiting?: boolean; tile?: boolean;
}) {
  const { t } = useI18n();
  const { c } = useTheme();
  const isToday = date === today;
  return (
    <ListRow title={tile ? <T color={on ? 'ink' : 'muted'}>{name}</T> : name}
      icon={(
        <View accessible={false} style={tile
          ? { width: 40, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: isToday ? c['accent-soft'] : c.sunken }
          : { width: 34, alignItems: 'center' }}>
          <T v="caption" color={isToday ? 'accent-text' : 'muted'}>{short}</T>
          <Text style={[type.headline, { color: isToday ? c['accent-text'] : c.ink }]}>{Number(date.slice(8, 10))}</Text>
        </View>
      )}
      meta={isToday ? t('week.today') : date === addDays(today, 1) ? t('week.tomorrow') : undefined}
      trailing={(
        <View style={waiting ? { opacity: 0.4 } : null}>
          <Checkbox checked={on} label={label} disabled={disabled} onChange={onChange} color={tile ? undefined : c.accent} />
        </View>
      )} />
  );
}

export function WeekSheet({ open, onClose, days, loading, today, onToggle, onWeek, onThisWeek, onUsual, onCalendar }: {
  open: boolean;
  onClose: () => void;
  days: SheetDay[];
  /** The week was just turned and its evenings are loading: shown as the regular schedule has them, not switchable yet. */
  loading?: boolean;
  today: string;
  onToggle: (date: string, cook: boolean) => void;
  /** To the week before (-1) or after (1). */
  onWeek: (step: -1 | 1) => void;
  /** Back to the week today is in. */
  onThisWeek: () => void;
  /** Opens the regular schedule (Us). */
  onUsual: () => void;
  /** Opens the calendar (/calendar?from=: the evening Ce soir shows, or the week this sheet was turned to). */
  onCalendar: () => void;
}) {
  const { t, list, locale } = useI18n();
  const { c, shadow } = useTheme();
  const names = list('plan.daysLong');
  const short = list('plan.days');
  const { dayMonth } = dateFormats(locale);
  const { title, range, away } = useWeekTitle(days, today);

  // The list slides out the way the week goes and the next one slides in from the other side.
  const [width, setWidth] = useState(0);
  const [x] = useState(() => new Animated.Value(0));
  const reduceMotion = useReducedMotion();
  const turn = (step: -1 | 1, go: () => void = () => onWeek(step)) => {
    tick();
    if (reduceMotion || !width) {
      x.setValue(0);
      go();
      return;
    }
    Animated.timing(x, { toValue: -step * width, duration: 140, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
      go();
      x.setValue(step * width * 0.6);
      Animated.spring(x, { toValue: 0, useNativeDriver: true, friction: 11, tension: 90 }).start();
    });
  };
  const latest = useRef(turn);
  useEffect(() => {
    latest.current = turn;
  });
  const [swipe] = useState(() => PanResponder.create({
    // Only a sideways drag: the sheet still scrolls and the grabber still closes it.
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => x.setValue(g.dx),
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) > TURN_AT || Math.abs(g.vx) > FLICK) latest.current(g.dx < 0 ? 1 : -1);
      else Animated.spring(x, { toValue: 0, useNativeDriver: true, friction: 9 }).start();
    },
    onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(),
  }));

  const arrow = (step: -1 | 1) => (
    <Press onPress={() => turn(step)} accessibilityLabel={step < 0 ? t('week.prev') : t('week.following')} hitSlop={4}
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={step < 0 ? 'back' : 'chevron'} size={20} strokeWidth={2.4} color={c['ink-2']} />
    </Press>
  );
  const rule = <View style={{ width: StyleSheet.hairlineWidth * 2, height: 20, backgroundColor: c.line }} />;

  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <SheetHeader title={title}
        subtitle={(
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: space(4), marginTop: space(2), minHeight: 22 }}>
            {range && <T v="callout" color="muted">{range}</T>}
            {away && (
              <Press onPress={() => turn(days[0].date < today ? 1 : -1, onThisWeek)} accessibilityRole="button" hitSlop={8}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
                <Icon name="undo" size={15} strokeWidth={2.4} color={c['accent-text']} />
                <T v="callout" color="accent-text" weight="600">{t('week.back')}</T>
              </Press>
            )}
          </View>
        )}
        action={(
          // The same grouped pill as Ce soir's calendar / Today button: week before, calendar, week after.
          <View style={{ flexDirection: 'row', alignItems: 'center', height: 40, borderRadius: radius.full, backgroundColor: c.surface, boxShadow: shadow.card }}>
            {arrow(-1)}
            {rule}
            <Press onPress={onCalendar} accessibilityRole="link" accessibilityLabel={t('calendar.open')}
              style={{ width: 44, height: 40, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="calendar" size={19} color={c['accent-text']} />
            </Press>
            {rule}
            {arrow(1)}
          </View>
        )} />
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...swipe.panHandlers}>
        <Animated.View style={{ transform: [{ translateX: x }], opacity: width ? x.interpolate({ inputRange: [-width, 0, width], outputRange: [0.2, 1, 0.2] }) : 1 }}>
          <List>
            {days.map((d) => {
              const name = names[isoWeekday(d.date) - 1];
              // An evening gone by is what happened: shown, not switched.
              const past = d.date < today;
              return (
                <View key={d.date} style={past ? { opacity: 0.5 } : null}>
                  <WeekDayRow date={d.date} today={today} name={name} short={short[isoWeekday(d.date) - 1]}
                    on={d.together} label={`${name} ${dayMonth.format(noonUTC(d.date))}`} onChange={(v) => onToggle(d.date, v)}
                    disabled={past || loading} waiting={loading && !past} />
                </View>
              );
            })}
          </List>
        </Animated.View>
      </View>
      <List style={{ marginTop: space(6) }}>
        <ListRow onPress={onUsual} chevron tile="plain" icon="sync"
          title={t('week.usual')} meta={t('week.usualHint')} />
      </List>
    </Sheet>
  );
}
