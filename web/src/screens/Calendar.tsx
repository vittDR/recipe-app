// Calendar (design/calendar/HANDOFF.md §3, design/HANDOFF-redesign §8): every
// evening, month by month. Starts on this month (or ?from='s); earlier months are above,
// back to the household's first logged dinner. Tapping any date opens Ce soir
// on that evening (/?date=); Today scrolls back to today. Every cell is the
// same height (52px) and draws "a day" with the shared DayCell:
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
import { useLayoutEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { HOUSEHOLD_RECIPE } from '../components/Rating.tsx';
import { DayCell, useWeekdayNames } from '../components/Choice.tsx';
import { Spinner } from '../components/ui.tsx';
import { DayBadge } from '../components/WeekStrip.tsx';
import { type DayState, useBadgeLabel } from '../lib/weekStrip.ts';
import { useI18n } from '../i18n/index.tsx';
import { addDays, isDate, monthDays, monthStart, noonUTC, weekOf } from '../lib/dates.ts';
import { isoWeekday, todayIn, useLive } from '../lib/hooks.ts';
import { cooksOn, eveningPath } from '../lib/plan.ts';
import { useSession } from '../lib/session.tsx';
import { must, supabase } from '../lib/supabase.ts';
import type { Deck, HouseholdRecipe, PlanDate, PlanDay, Recipe } from '../lib/types.ts';
import { cap } from '../lib/text.ts';

/** How far ahead the calendar goes, in months after this one. */
const MONTHS_AHEAD = 3;
/** How far back it can go at most, in months. */
const MONTHS_BACK = 24;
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

export function CalendarScreen() {
  const { t, locale } = useI18n();
  const { household, memberName, memberColor } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const today = todayIn(household!.timezone);
  const from = isDate(params.get('from')) ? params.get('from')! : today;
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
  const months: string[] = [];
  for (let m = monthStart(earliest); m <= last; m = monthStart(m, 1)) months.push(m);
  const meals = new Map((data?.meals ?? []).filter((m) => m.recipe).map((m) => [m.for_date, m]));
  // The badge, as on the week strip: a running deck first, then the dish and its rating.
  const badgeOf = (date: string): { state: DayState; starter?: { name: string; color: string }; stars?: number } | null => {
    const deck = date >= today ? data?.running.find((d) => d.for_date === date) : undefined;
    if (deck) return { state: 'deck', starter: { name: memberName(deck.started_by), color: memberColor(deck.started_by) } };
    const meal = meals.get(date);
    if (!meal) return null;
    if (date >= today && meal.status !== 'cooked') return { state: 'chosen' };
    const mark = data?.marks.find((x) => x.recipe_id === meal.recipe_id);
    return { state: mark?.favorite ? 'favourite' : mark?.stars ? 'rated' : 'toRate', stars: mark?.stars ?? undefined };
  };

  // Today: back to today's date, wherever the calendar is scrolled.
  const todayCell = useRef<HTMLButtonElement>(null);
  const scrollToToday = () => todayCell.current?.scrollIntoView({
    block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  });

  // Opens on this month, or the month of the date you came from (This week turned to another
  // month) when the calendar has it: the earlier ones are a scroll up.
  const current = useRef<HTMLElement>(null);
  const scrolled = useRef(false);
  useLayoutEffect(() => {
    if (!data || scrolled.current || !current.current) return;
    scrolled.current = true;
    current.current.scrollIntoView({ block: 'start' });
  }, [data]);

  const monthName = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });
  const monthYear = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const long = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const weekdays = useWeekdayNames();
  const badgeLabel = useBadgeLabel();
  const ringedUntil = addDays(weekOf(today)[0], RINGED_DAYS);
  const thisYear = today.slice(0, 4);
  const openingMonth = months.includes(monthStart(from)) ? monthStart(from) : monthStart(today);

  return (
    <main className="calendar">
      <div className="calendar__top">
        <div className="calendar__bar">
          <button type="button" className="icon-btn icon-btn--filled" aria-label={t('app.back')} onClick={() => navigate(-1)}>
            <Icon name="back" />
          </button>
          <h1 className="calendar__title">{t('calendar.title')}</h1>
          <button type="button" className="calendar__today" onClick={scrollToToday}>{t('calendar.today')}</button>
        </div>
        <div className="calendar__weekdays" aria-hidden>
          {weekdays.map((l) => <span key={l}>{l}</span>)}
        </div>
      </div>
      {!data ? <Spinner /> : (
        <>
          {months.map((m) => {
            const days = monthDays(m);
            const label = cap((m.slice(0, 4) === thisYear ? monthName : monthYear).format(noonUTC(m)));
            return (
              <section key={m} className="calendar__month" ref={m === openingMonth ? current : undefined} aria-label={label}>
                <h2 className="calendar__month-name">{label}</h2>
                <div className="calendar__grid">
                  {days.map((date, i) => {
                    const meal = meals.get(date);
                    const past = date < today;
                    const badge = badgeOf(date);
                    const state = date === today ? 'today'
                      : badge?.state === 'deck' ? 'open'
                        : meal ? 'meal'
                          : !past && date < ringedUntil && cooksOn(date, data.plan, data.dates) ? 'open' : 'plain';
                    const cls = ['calendar__day', `calendar__day--${state}`, date === from && date !== today && 'calendar__day--from'].filter(Boolean).join(' ');
                    return (
                      <button key={date} type="button" className={cls} ref={date === today ? todayCell : undefined}
                        style={i === 0 ? { gridColumnStart: isoWeekday(date) } : undefined}
                        aria-label={[long.format(noonUTC(date)), meal?.recipe?.title, badge && badgeLabel(badge)].filter(Boolean).join(', ')}
                        aria-current={date === today ? 'date' : undefined}
                        onClick={() => navigate(eveningPath(date, today))}>
                        {/* Today stays the filled circle; a dinner is its photo, ringed until it is cooked. */}
                        <DayCell date={date} past={past} selected={state === 'today'} open={state === 'open'}
                          meal={state === 'meal' && meal?.recipe
                            ? { title: meal.recipe.title, image_path: meal.recipe.image_path, cooked: past || meal.status === 'cooked' } : null}>
                          {badge && <DayBadge state={badge.state} starter={badge.starter} />}
                        </DayCell>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {months[0] < monthStart(today) && <p className="calendar__earlier">{t('calendar.earlier')}</p>}
        </>
      )}
    </main>
  );
}
