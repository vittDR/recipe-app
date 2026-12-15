// Calendar (design/calendar/HANDOFF.md §3,
// design/HANDOFF-redesign §8): every evening, month by month. Starts on this
// month (or the month of ?from=); earlier months are above, back to the household's first logged
// dinner. Tapping any date opens Ce soir on that evening (?date=); Today
// scrolls back to today. Every cell is the same height (52) and draws "a day"
// with the shared DayCell:
//   today                          filled terracotta circle
//   dinner planned                 its photo in a 2px sage ring
//   dinner cooked (or past)        its photo, no ring
//   at home, nothing decided       dotted terracotta ring, this week and next only
//   later, or eating out           a plain ink-2 number
//   past, nothing logged           a muted number
//   the date you came from         a dark ring
// with the week strip's badges on the top right: who launched a running deck,
// a check on a dish decided, and on a dish eaten an empty star (to rate), an
// outline star in star-text (rated) or a heart (favourite).
// No legend, on purpose.
// The months are one FlatList whose heights are known up front (every row of
// dates is the same height), so it opens on this month with initialScrollIndex.
import { memo, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isoWeekday, todayIn, useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { addDays, isDate, monthDays, monthStart, noonUTC, weekOf } from '@shared/lib/dates.ts';
import { cooksOn, eveningPath } from '@shared/lib/plan.ts';
import type { Deck, HouseholdRecipe, PlanDate, PlanDay, Recipe } from '@shared/lib/types.ts';
import { DayCell, type DayMeal, useWeekdayNames } from '@/components/Choice.tsx';
import { IconButton, Spinner, T, useBack } from '@/components/ui.tsx';
import { HOUSEHOLD_RECIPE } from '@/features/recipes/Rating.tsx';
import { space, touch, type, useTheme } from '@/theme/index.tsx';
import { DayBadge } from './WeekStrip.tsx';
import { eveningBadge, type DayState, useBadgeLabel } from '@shared/lib/weekStrip.ts';
import { cap } from '@shared/lib/text.ts';

/** How far ahead the calendar goes, in months after this one. */
const MONTHS_AHEAD = 3;
/** How far back it can go at most, in months. */
const MONTHS_BACK = 24;

/** A date's cell, the same with a photo or a number, so the numbers never shift. */
const CELL = 52;
const ROW_GAP = space(3);
/** Above a month's dates: its padding and name. */
const MONTH_HEAD = space(7) + (type['title-s'].lineHeight ?? 28) + space(5);
/** At-home evenings get the dotted ring this many days from this week's Monday: this week and next. */
const RINGED_DAYS = 14;

type CalendarMeal = { for_date: string; status: string; recipe_id: string; recipe: Pick<Recipe, 'title' | 'tags' | 'image_path'> | null };
interface CalendarData {
  meals: CalendarMeal[];
  plan: PlanDay[];
  dates: PlanDate[];
  /** The household's ratings and hearts. */
  marks: Pick<HouseholdRecipe, 'recipe_id' | 'stars' | 'favorite'>[];
  /** Decks running from today on. */
  running: Pick<Deck, 'for_date' | 'started_by'>[];
}

type CellState = 'today' | 'meal' | 'open' | 'plain';
interface Cell {
  date: string;
  state: CellState;
  past: boolean;
  meal: DayMeal | null;
  badge: { state: DayState; starter?: { name: string; color: string }; stars?: number } | null;
}

/** Rows of dates in a month: from its first weekday to its last day. */
const rowsOf = (first: string) => Math.ceil((isoWeekday(first) - 1 + monthDays(first).length) / 7);
const monthHeight = (first: string) => {
  const rows = rowsOf(first);
  return MONTH_HEAD + rows * CELL + (rows - 1) * ROW_GAP;
};

export function CalendarScreen() {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const { household, memberName, memberColor } = useSession();
  const router = useRouter();
  const goBack = useBack('/');
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const params = useLocalSearchParams<{ from?: string }>();
  const today = todayIn(household!.timezone);
  const from = typeof params.from === 'string' && isDate(params.from) ? params.from : today;
  const first = monthStart(today, -MONTHS_BACK);
  const last = addDays(monthStart(today, MONTHS_AHEAD + 1), -1);

  const { data } = useLive<CalendarData>(`calendar:${household!.id}:${today}`, async () => {
    const [meals, plan, dates, marks, running] = await Promise.all([
      supabase.from('meals').select('for_date, status, recipe_id, recipe:recipes(title, tags, image_path)')
        .eq('household_id', household!.id).gte('for_date', first).lte('for_date', last).neq('status', 'skipped'),
      supabase.from('plan_days').select('*').eq('household_id', household!.id),
      supabase.from('plan_dates').select('*').eq('household_id', household!.id).gte('for_date', today).lte('for_date', last),
      supabase.from('household_recipes').select(HOUSEHOLD_RECIPE).eq('household_id', household!.id),
      supabase.from('decks').select('for_date, started_by').eq('household_id', household!.id).eq('status', 'open')
        .gte('for_date', today).order('created_at', { ascending: false }),
    ]);
    return {
      meals: must(meals) as unknown as CalendarMeal[],
      plan: must(plan) as PlanDay[],
      dates: must(dates) as PlanDate[],
      marks: must(marks) as HouseholdRecipe[],
      running: must(running) as Pick<Deck, 'for_date' | 'started_by'>[],
    };
  }, [
    { table: 'meals', filter: `household_id=eq.${household!.id}` },
    { table: 'plan_dates', filter: `household_id=eq.${household!.id}` },
    { table: 'decks', filter: `household_id=eq.${household!.id}` },
    { table: 'household_recipes', filter: `household_id=eq.${household!.id}` },
  ]);

  // From the month of the first logged dinner (this one when there's none) to MONTHS_AHEAD later.
  const earliest = data?.meals.reduce((min, m) => (m.for_date < min ? m.for_date : min), today) ?? today;
  const months = useMemo(() => {
    const out: string[] = [];
    for (let m = monthStart(earliest); m <= last; m = monthStart(m, 1)) out.push(m);
    return out;
  }, [earliest, last]);
  const layouts = useMemo(() => {
    let offset = 0;
    return months.map((m) => {
      const length = monthHeight(m);
      const at = { length, offset };
      offset += length;
      return at;
    });
  }, [months]);
  const current = Math.max(0, months.indexOf(monthStart(today)));
  // Opens on the month of the date you came from (This week turned to another month), else this one.
  const opening = months.includes(monthStart(from)) ? months.indexOf(monthStart(from)) : current;

  // Each date as the calendar shows it, by month.
  const cells = useMemo(() => {
    const meals = new Map((data?.meals ?? []).filter((m) => m.recipe).map((m) => [m.for_date, m]));
    const marks = new Map((data?.marks ?? []).map((x) => [x.recipe_id, x]));
    // Newest first: the first deck of a date is the one running.
    const running = new Map<string, { started_by: string }>();
    for (const d of data?.running ?? []) if (!running.has(d.for_date)) running.set(d.for_date, d);
    // The badge, as on the week strip: a running deck first, then the dish and its rating.
    const badgeOf = (date: string): Cell['badge'] => {
      const meal = meals.get(date);
      const badge = eveningBadge(date, today, { running: running.get(date), meal, mark: meal && marks.get(meal.recipe_id) });
      if (badge?.state === 'deck') return { state: 'deck', starter: { name: memberName(badge.startedBy), color: memberColor(badge.startedBy) } };
      return badge;
    };
    const ringedUntil = addDays(weekOf(today)[0], RINGED_DAYS);
    return new Map(months.map((m) => [m, monthDays(m).map((date): Cell => {
      const meal = meals.get(date);
      const past = date < today;
      const badge = badgeOf(date);
      const state: CellState = date === today ? 'today'
        : badge?.state === 'deck' ? 'open'
          : meal?.recipe ? 'meal'
            : !past && date < ringedUntil && cooksOn(date, data?.plan, data?.dates) ? 'open' : 'plain';
      return {
        date, state, past, badge,
        meal: meal?.recipe ? { title: meal.recipe.title, image_path: meal.recipe.image_path, cooked: past || meal.status === 'cooked' } : null,
      };
    })]));
  }, [data, months, today, memberName, memberColor]);

  // Today: back to today's date, wherever the calendar is scrolled (its row in the middle).
  const listRef = useRef<FlatList<string>>(null);
  const [viewport, setViewport] = useState(0);
  const scrollToToday = () => {
    const at = layouts[current];
    if (!at) return;
    const row = Math.floor((isoWeekday(monthStart(today)) - 1 + Number(today.slice(8)) - 1) / 7);
    const y = at.offset + MONTH_HEAD + row * (CELL + ROW_GAP) + CELL / 2 - viewport / 2;
    listRef.current?.scrollToOffset({ offset: Math.max(0, y), animated: !reduceMotion });
  };

  const monthName = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });
  const monthYear = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const long = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const weekdays = useWeekdayNames();
  const thisYear = today.slice(0, 4);
  const open = (date: string) => router.dismissTo(eveningPath(date, today) as never);

  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <View style={{ paddingTop: insets.top + space(4), paddingHorizontal: space(5), borderBottomWidth: 1, borderBottomColor: c.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: touch }}>
          <View style={{ flex: 1, alignItems: 'flex-start', marginLeft: -space(2) }}>
            <IconButton name="back" filled label={t('app.back')} onPress={goBack} />
          </View>
          <T v="headline" accessibilityRole="header" style={{ fontSize: 17, fontWeight: '700' }}>{t('calendar.title')}</T>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Pressable onPress={scrollToToday} accessibilityRole="button" hitSlop={6}
              style={({ pressed }) => ({
                paddingVertical: space(2), paddingHorizontal: space(5), borderRadius: 999, backgroundColor: c['accent-soft'],
                opacity: pressed ? 0.8 : 1,
              })}>
              <Text style={{ fontSize: 15, lineHeight: 18, fontWeight: '700', color: c['accent-text'] }}>{t('calendar.today')}</Text>
            </Pressable>
          </View>
        </View>
        <View style={{ flexDirection: 'row', paddingTop: space(4), paddingBottom: space(3) }} importantForAccessibility="no-hide-descendants">
          {weekdays.map((l) => (
            <Text key={l} style={{ flex: 1, textAlign: 'center', fontSize: 12, lineHeight: 12, fontWeight: '600', color: c.muted }}>{l}</Text>
          ))}
        </View>
      </View>
      {!data ? <Spinner /> : (
        <FlatList ref={listRef} data={months} keyExtractor={(m) => m}
          onLayout={(e) => setViewport(e.nativeEvent.layout.height)}
          initialScrollIndex={opening}
          getItemLayout={(_, i) => ({ ...layouts[i], index: i })}
          initialNumToRender={2} windowSize={5}
          contentContainerStyle={{ paddingHorizontal: space(5) }}
          ListFooterComponent={months[0] < monthStart(today) ? (
            <T color="muted" center style={{ marginTop: space(8), marginBottom: insets.bottom + space(9) }}>{t('calendar.earlier')}</T>
          ) : <View style={{ height: insets.bottom + space(9) }} />}
          renderItem={({ item: m }) => (
            <Month label={cap((m.slice(0, 4) === thisYear ? monthName : monthYear).format(noonUTC(m)))}
              first={m} cells={cells.get(m) ?? []} from={from} long={long} onOpen={open} />
          )} />
      )}
    </View>
  );
}

/** One month: its name over its dates, Monday first. Exactly monthHeight() tall. */
const Month = memo(function Month({ label, first, cells, from, long, onOpen }: {
  label: string; first: string; cells: Cell[]; from: string; long: Intl.DateTimeFormat; onOpen: (date: string) => void;
}) {
  const lead = isoWeekday(first) - 1;
  const rows: (Cell | null)[][] = [];
  const slots: (Cell | null)[] = [...Array<null>(lead).fill(null), ...cells];
  for (let i = 0; i < slots.length; i += 7) rows.push(slots.slice(i, i + 7));
  return (
    <View style={{ height: monthHeight(first), paddingTop: space(7) }} accessibilityLabel={label}>
      <T v="title-s" accessibilityRole="header" numberOfLines={1} style={{ marginBottom: space(5), marginLeft: space(2) }}>{label}</T>
      <View style={{ gap: ROW_GAP }}>
        {rows.map((row, r) => (
          <View key={r} style={{ flexDirection: 'row' }}>
            {Array.from({ length: 7 }, (_, i) => {
              const cell = row[i];
              return cell
                ? <Day key={cell.date} cell={cell} from={cell.date === from} label={long.format(noonUTC(cell.date))} onOpen={onOpen} />
                : <View key={`_${i}`} style={{ flex: 1 }} />;
            })}
          </View>
        ))}
      </View>
    </View>
  );
});

function Day({ cell, from, label, onOpen }: { cell: Cell; from: boolean; label: string; onOpen: (date: string) => void }) {
  const { c } = useTheme();
  const badgeLabel = useBadgeLabel();
  const { date, state, past, meal, badge } = cell;
  const badgeView = badge && <DayBadge state={badge.state} starter={badge.starter} cut={c.paper} />;
  return (
    <Pressable onPress={() => onOpen(date)} accessibilityRole="button"
      accessibilityLabel={[label, meal?.title, badge && badgeLabel(badge)].filter(Boolean).join(', ')}
      accessibilityState={{ selected: state === 'today' }}
      style={({ pressed }) => ({ flex: 1, height: CELL, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
      {/* The date you came from: a dark ring, the paper between. */}
      <View style={{ borderRadius: 20, boxShadow: from && state !== 'today' ? `0 0 0 2px ${c.paper}, 0 0 0 4px ${c.ink}` : undefined }}>
        {state === 'plain' && !past ? (
          // Later at home, or out: a plain ink-2 number, the badge (a running deck) still on it.
          <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'], color: c['ink-2'] }}>{Number(date.slice(8))}</Text>
            {badgeView}
          </View>
        ) : (
          <DayCell date={date} past={past} selected={state === 'today'} open={state === 'open'} meal={state === 'meal' ? meal : null}>
            {badgeView}
          </DayCell>
        )}
      </View>
    </Pressable>
  );
}
