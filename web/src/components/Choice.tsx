// Shared pieces from the Dec 2026 redesign (design/HANDOFF-redesign: section 0):
// the Any icon, the time and effort level icons, ChoiceTiles, DeckFields,
// StatPills, the day cell and the DateSheet. The native app has the same set
// in mobile/src/components/Choice.tsx.
import { useMemo, useState, type ReactNode } from 'react';
import type { FilterEffort } from '@logic/deckFilters.ts';
import { isoWeekday } from '@platform/hooks';
import { useI18n } from '../i18n/index.tsx';
import { addDays, monthDays, monthStart } from '../lib/dates.ts';
import {
  effortLevel, EFFORTS, type Level, MOOD_CHOICES, MOOD_ICON, TIMES, timeLevel, useDeckLabels, WEEKDAY_FORMAT,
} from '../lib/deckOptions.ts';
import type { Mood } from '../lib/types.ts';
import { Icon } from './Icon.tsx';
import { Button, Sheet, SheetHeader, thumbUrl } from './ui.tsx';

/** The colour of each level: sage-strong, amber, accent. */
export const LEVEL_COLOR: Record<Level, string> = { 1: 'var(--sage-strong)', 2: 'var(--amber)', 3: 'var(--accent)' };

/** "Any": a dashed circle in muted, the same everywhere a setting can be Any. */
export function AnyIcon({ size = 24, label, color = 'var(--muted)' }: { size?: number; label?: string; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round"
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <circle cx="12" cy="12" r="8" strokeDasharray="2.4 3.2" />
    </svg>
  );
}

/** A timer that fills a third, two thirds or all of its face, coloured by level. */
export function TimeIcon({ level, size = 24, color, strokeWidth = 2 }: { level: Level; size?: number; color?: string; strokeWidth?: number }) {
  const tint = color ?? LEVEL_COLOR[level];
  const fill = level === 1 ? 'M12 13V7A6 6 0 0 1 17.2 16Z' : level === 2 ? 'M12 13V7A6 6 0 1 1 6.8 16Z' : null;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="13" r="9" />
      {fill ? <path d={fill} fill={tint} stroke="none" /> : <circle cx="12" cy="13" r="6" fill={tint} stroke="none" />}
      <path d="M10 2.5h4M12 2.5v1.5" />
    </svg>
  );
}

/** One, two or three bars filled of three, coloured by level. */
export function EffortIcon({ level, size = 24, color }: { level: Level; size?: number; color?: string }) {
  const tint = color ?? LEVEL_COLOR[level];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {[[5, 14, 6], [11, 9, 11], [17, 4, 16]].map(([x, y, h], i) => (
        <rect key={x} x={x} y={y} width="3.6" height={h} rx="1.8" fill={i < level ? tint : 'none'} stroke={tint} strokeWidth="1.6" />
      ))}
    </svg>
  );
}

export interface Choice<T> {
  value: T;
  label: string;
  icon: ReactNode;
}

/**
 * Settings as tiles: one white group of four equal cells (icon over a label).
 * Only the selected cell is drawn. Settings use tiles, never chips.
 */
export function ChoiceTiles<T>({ label, choices, value, onChange }: {
  label: string;
  choices: Choice<T>[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="choice-tiles" role="radiogroup" aria-label={label}>
      {choices.map((c) => {
        const on = c.value === value;
        return (
          <button key={String(c.value)} type="button" role="radio" aria-checked={on}
            className={`choice-tiles__cell${on ? ' choice-tiles__cell--on' : ''}`} onClick={() => onChange(c.value)}>
            <span className="choice-tiles__icon">{c.icon}</span>
            <span className="choice-tiles__label">{c.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** What DeckFields edits: the deck sheet's time, effort and mood (and the household's weeknight defaults). */
export interface DeckFieldsValue {
  maxMinutes: number | null;
  effort: FilterEffort | undefined;
  mood: Mood;
}

/** Time, effort and mood as three rows of tiles, each three choices and Any. The deck sheet and the onboarding weeknight step. */
export function DeckFields({ value, onChange }: { value: DeckFieldsValue; onChange: (v: DeckFieldsValue) => void }) {
  const { t } = useI18n();
  const labels = useDeckLabels();
  const any = t('tonight.anyTime');
  const times: Choice<number | null>[] = TIMES.map((m) => {
    const level = timeLevel(m);
    return { value: m, label: m === null ? any : t('tonight.minutes', { n: m }), icon: level ? <TimeIcon level={level} /> : <AnyIcon /> };
  });
  const efforts: Choice<FilterEffort | undefined>[] = EFFORTS.map((e) => {
    const level = effortLevel(e);
    return { value: e === 'any' ? undefined : e, label: labels.effort(e === 'any' ? undefined : e), icon: level ? <EffortIcon level={level} /> : <AnyIcon /> };
  });
  const moods: Choice<Mood>[] = MOOD_CHOICES.map((m) => ({
    value: m,
    label: labels.mood(m),
    icon: m === 'any' ? <AnyIcon /> : <Icon name={MOOD_ICON[m]} size={24} />,
  }));
  // A mood no longer offered (light, quick) shows as Any until changed.
  const mood = MOOD_CHOICES.includes(value.mood) ? value.mood : 'any';
  return (
    <div className="deck-fields">
      <div className="deck-fields__row">
        <h3 className="deck-fields__label">{t('tonight.timeLabel')}</h3>
        <ChoiceTiles label={t('tonight.timeLabel')} choices={times} value={value.maxMinutes}
          onChange={(maxMinutes) => onChange({ ...value, maxMinutes })} />
      </div>
      <div className="deck-fields__row">
        <h3 className="deck-fields__label">{t('tonight.effortLabel')}</h3>
        <ChoiceTiles label={t('tonight.effortLabel')} choices={efforts} value={value.effort}
          onChange={(effort) => onChange({ ...value, effort })} />
      </div>
      <div className="deck-fields__row">
        <h3 className="deck-fields__label">{t('tonight.mood')}</h3>
        <ChoiceTiles label={t('tonight.mood')} choices={moods} value={mood} onChange={(m) => onChange({ ...value, mood: m })} />
      </div>
    </div>
  );
}

/**
 * A recipe's four stats as white pills on one line: time (timer), effort
 * (bars), calories (bolt, accent), protein (dumbbell, iris-strong). The
 * recipe page and every recipe card use it. A stat that is unknown is left out.
 */
export function StatPills({ minutes, difficulty, kcal, protein, className = '' }: {
  minutes?: number | null;
  difficulty?: string | null;
  kcal?: number | null;
  protein?: number | null;
  className?: string;
}) {
  const { t } = useI18n();
  const time = minutes ? timeLevel(minutes) : null;
  const effort = effortLevel(difficulty);
  const levels = { 1: t('recipe.easy'), 2: t('recipe.medium'), 3: t('recipe.hard') } as const;
  return (
    <ul className={`stat-pills ${className}`} aria-label={t('stats.label')}>
      {minutes && time ? (
        <li className="stat-pill" aria-label={t('stats.time', { n: minutes })}>
          <TimeIcon level={time} size={15} /><span aria-hidden>{t('tonight.minutes', { n: minutes })}</span>
        </li>
      ) : null}
      {effort ? (
        <li className="stat-pill" aria-label={t('stats.effort', { level: levels[effort] })}>
          <EffortIcon level={effort} size={15} /><span aria-hidden>{levels[effort]}</span>
        </li>
      ) : null}
      {kcal ? (
        <li className="stat-pill" aria-label={t('stats.kcal', { n: Math.round(kcal) })}>
          <span className="stat-pill__icon stat-pill__icon--kcal"><Icon name="bolt" size={15} /></span>
          <span aria-hidden className="tabular">{t('stats.kcalShort', { n: Math.round(kcal) })}</span>
        </li>
      ) : null}
      {protein ? (
        <li className="stat-pill" aria-label={t('stats.protein', { n: Math.round(protein) })}>
          <span className="stat-pill__icon stat-pill__icon--protein"><Icon name="dumbbell" size={15} /></span>
          <span aria-hidden className="tabular">{t('stats.proteinShort', { n: Math.round(protein) })}</span>
        </li>
      ) : null}
    </ul>
  );
}

/** A day with a dinner: its photo (or emoji when it has none) and whether it is cooked already. */
export interface DayMeal {
  title: string;
  image_path: string | null;
  /** Eaten: the photo has no ring. */
  cooked?: boolean;
}

/**
 * "A day", everywhere (calendar, DateSheet, week strip, Coming up): the
 * dinner's photo in a 2px sage ring when planned (no ring once cooked), or
 * the day's number. Today has an ink ring, a past day is muted, the
 * selected day is filled with accent.
 */
export function DayCell({ date, meal, size = 40, today, past, selected, open, children }: {
  date: string;
  meal?: DayMeal | null;
  size?: number;
  today?: boolean;
  past?: boolean;
  selected?: boolean;
  /** At home, nothing planned yet (this week and next): the dotted terracotta ring. */
  open?: boolean;
  /** A badge on the top right corner. */
  children?: ReactNode;
}) {
  const src = meal ? thumbUrl(meal.image_path) : null;
  const cls = ['day-cell', selected && 'day-cell--selected', today && 'day-cell--today', past && 'day-cell--past',
    meal && !selected && 'day-cell--meal', meal?.cooked && 'day-cell--cooked', open && !selected && !meal && 'day-cell--open']
    .filter(Boolean).join(' ');
  return (
    <span className={cls} style={{ '--day-size': `${size}px` } as React.CSSProperties} aria-hidden>
      {meal && !selected
        ? (src ? <img className="day-cell__photo" src={src} alt="" loading="lazy" decoding="async" />
          : <span className="day-cell__num">{Number(date.slice(8))}</span>)
        : <span className="day-cell__num">{Number(date.slice(8))}</span>}
      {open && !selected && !meal && (
        <svg className="day-cell__ring" viewBox="0 0 34 34"><circle cx="17" cy="17" r="16" pathLength={18} /></svg>
      )}
      {children}
    </span>
  );
}

/** Weekday names in the WEEKDAY_FORMAT (Mon, Tue…), Monday first. */
export function useWeekdayNames(): string[] {
  const { locale } = useI18n();
  return useMemo(() => {
    const f = new Intl.DateTimeFormat(locale, { weekday: WEEKDAY_FORMAT, timeZone: 'UTC' });
    // 2024-01-01 was a Monday.
    return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i, 12))));
  }, [locale]);
}

/**
 * Pick a day on a month grid (Move a dinner, Plan for a day). Days with a
 * dinner show its photo; today has an ink ring; past days are muted and
 * can't be picked; the selected day is filled with accent. The primary
 * button names the result (`action`), with an optional note above it.
 */
export function DateSheet({ open, onClose, title, subtitle, today, meals, initial, action, note, onPick, busy }: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  today: string;
  /** Dinners by date. */
  meals: Map<string, DayMeal>;
  /** The day selected when the sheet opens; none by default. */
  initial?: string | null;
  /** The button's label for a picked day ("Move to Saturday 12"), or null to keep it disabled. */
  action: (date: string | null) => string;
  note?: (date: string) => string | null;
  onPick: (date: string) => void;
  busy?: boolean;
}) {
  const { t, locale } = useI18n();
  const [picked, setPicked] = useState<string | null>(initial ?? null);
  const [month, setMonth] = useState(() => monthStart(initial ?? today));
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPicked(initial ?? null);
      setMonth(monthStart(initial ?? today));
    }
  }
  const names = useWeekdayNames();
  const days = monthDays(month);
  const monthName = new Intl.DateTimeFormat(locale, { month: 'long', ...(month.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}), timeZone: 'UTC' })
    .format(new Date(`${month}T12:00:00Z`));
  const long = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const canBack = month > monthStart(today);
  const message = picked && note ? note(picked) : null;
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <SheetHeader title={title} subtitle={subtitle} />
      <div className="date-sheet">
        <div className="date-sheet__bar">
          <h3 className="date-sheet__month">{monthName.charAt(0).toUpperCase() + monthName.slice(1)}</h3>
          <button type="button" className="icon-btn" aria-label={t('dateSheet.previous')} disabled={!canBack}
            onClick={() => setMonth(monthStart(month, -1))}><Icon name="back" size={20} /></button>
          <button type="button" className="icon-btn" aria-label={t('dateSheet.next')}
            onClick={() => setMonth(monthStart(month, 1))}><Icon name="chevron" size={20} /></button>
        </div>
        <div className="date-sheet__weekdays" aria-hidden>{names.map((n) => <span key={n}>{n}</span>)}</div>
        <div className="date-sheet__grid" role="grid" aria-label={monthName}>
          {days.map((date, i) => {
            const past = date < today;
            const meal = meals.get(date);
            return (
              <button key={date} type="button" className="date-sheet__day" disabled={past}
                style={i === 0 ? { gridColumnStart: isoWeekday(date) } : undefined}
                aria-pressed={picked === date} aria-current={date === today ? 'date' : undefined}
                aria-label={[long.format(new Date(`${date}T12:00:00Z`)), meal?.title].filter(Boolean).join(', ')}
                onClick={() => setPicked(date)}>
                <DayCell date={date} meal={meal} today={date === today} past={past} selected={picked === date} />
              </button>
            );
          })}
        </div>
        {message && <p className="date-sheet__note">{message}</p>}
        <Button block disabled={!picked || busy} onClick={() => picked && onPick(picked)}>{action(picked)}</Button>
      </div>
    </Sheet>
  );
}

/** "Saturday 12" for a button, "Saturday" for a note. */
export function useDayNames() {
  const { locale } = useI18n();
  return useMemo(() => {
    // Weekday then number in both languages ("Saturday 12", "samedi 12"): Intl's "en" would write "12 Saturday".
    const day = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
    const at = (d: string) => new Date(`${d}T12:00:00Z`);
    const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
    return { dayNum: (d: string) => cap(`${day.format(at(d))} ${Number(d.slice(8))}`), day: (d: string) => cap(day.format(at(d))), tomorrow: (today: string) => addDays(today, 1) };
  }, [locale]);
}
