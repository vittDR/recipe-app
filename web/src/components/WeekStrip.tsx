// Monday to Sunday under the Ce soir title; tapping an evening switches Ce soir to it.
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
// Which evenings are in is set in WeekSheet, from the calendar button in Ce soir's title bar.
// Swiping drags the dates with the finger; a new week slides in from that side
// while the old one slides out the other way.
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { useWeekdayNames } from './Choice.tsx';
import { addDays } from '../lib/dates.ts';
import { isoWeekday } from '../lib/hooks.ts';
import { Icon } from './Icon.tsx';
import { Checkbox, ListRow, Sheet, SheetHeader } from './ui.tsx';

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

/** A horizontal swipe at least this long (px), and clearly more across than down, changes the week. */
const SWIPE_MIN = 40;
/** Movement (px) before a touch counts as a drag across or a scroll down. */
const LOCK_MIN = 8;

/** The week just left, sliding out: drawn under the new one until its animation ends. */
interface Leaving {
  days: StripDay[];
  /** 1: moved to a later week (dates slide left), -1: an earlier one. */
  dir: 1 | -1;
  /** Where the finger had dragged the dates (px) when the week changed. */
  from: number;
}

export function WeekStrip({ days, today, selected, onSelect, onWeek }: {
  days: StripDay[]; today: string; selected: string; onSelect: (date: string) => void;
  /** Swiped: -1 the week before, 1 the week after. */
  onWeek?: (step: -1 | 1) => void;
}) {
  const { t, locale } = useI18n();
  // Where the finger went down, whether it is dragging across, and whether the last touch was a swipe (its tap is then ignored).
  const start = useRef<{ x: number; y: number } | null>(null);
  const across = useRef<boolean | null>(null);
  const swiped = useRef(false);
  const track = useRef<HTMLDivElement>(null);
  // The drag offset when a swipe changed the week, for the slide to start from.
  const [dragFrom, setDragFrom] = useState(0);
  // The week shown last render: when the dates change, it slides out.
  const [shown, setShown] = useState(days);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  if (days !== shown) {
    const [was, now] = [shown[0]?.date, days[0]?.date];
    if (was && now && was !== now) {
      setLeaving({ days: shown, dir: now > was ? 1 : -1, from: dragFrom });
      setDragFrom(0);
    }
    setShown(days);
  }

  const drag = (dx: number, settle: boolean) => {
    const el = track.current;
    if (!el) return;
    el.style.transition = settle ? 'transform 0.2s ease' : '';
    el.style.transform = dx ? `translateX(${dx}px)` : '';
  };
  const onTouchStart = (e: React.TouchEvent) => {
    const p = e.touches[0];
    start.current = e.touches.length === 1 ? { x: p.clientX, y: p.clientY } : null;
    across.current = null;
    swiped.current = false;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const from = start.current;
    if (!from || !onWeek) return;
    const p = e.touches[0];
    const dx = p.clientX - from.x;
    const dy = p.clientY - from.y;
    if (across.current === null && Math.max(Math.abs(dx), Math.abs(dy)) >= LOCK_MIN) {
      across.current = Math.abs(dx) >= 1.5 * Math.abs(dy);
    }
    if (across.current) drag(dx, false);
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const from = start.current;
    start.current = null;
    if (!from || !onWeek) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - from.x;
    const dy = p.clientY - from.y;
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < 1.5 * Math.abs(dy)) {
      // Not a swipe: the dates spring back.
      if (across.current) drag(0, true);
      return;
    }
    swiped.current = true;
    // The dragged dates are replaced by the new week; the slide picks up where the finger left them.
    setDragFrom(across.current ? dx : 0);
    onWeek(dx < 0 ? 1 : -1);
  };
  const onTouchCancel = () => {
    start.current = null;
    if (across.current) drag(0, true);
  };

  const names = useWeekdayNames();
  const badgeLabel = useBadgeLabel();
  const long = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const renderDays = (week: StripDay[], live: boolean) => week.map((d) => {
    const isSelected = live && d.date === selected;
    const picture = PICTURE.includes(d.state);
    const cls = ['week-strip__day', `week-strip__day--${d.state}`, picture && 'week-strip__day--picture',
      d.date === today && 'week-strip__day--today', isSelected && 'week-strip__day--selected'].filter(Boolean).join(' ');
    return (
      <button key={d.date} type="button" className={cls} aria-pressed={isSelected} tabIndex={live ? undefined : -1}
        aria-label={[long.format(new Date(`${d.date}T12:00:00Z`)), badgeLabel(d)].filter(Boolean).join(', ')}
        onClick={live ? () => { if (!swiped.current) onSelect(d.date); swiped.current = false; } : undefined}>
        <span className="week-strip__letter" aria-hidden>{names[isoWeekday(d.date) - 1]}</span>
        <span className="week-strip__circle" aria-hidden>
          {picture && d.photo ? <img className="week-strip__photo" src={d.photo} alt="" decoding="async" />
            : picture ? <span className="week-strip__photo week-strip__photo--emoji">{d.emoji}</span>
              : <span className="week-strip__num">{Number(d.date.slice(8))}</span>}
          {(d.state === 'open' || d.state === 'deck') && !isSelected && (
            // 18 round dots spaced exactly evenly (pathLength), which a CSS dotted border can't do.
            <svg className="week-strip__ring" viewBox="0 0 34 34"><circle cx="17" cy="17" r="16" pathLength={18} /></svg>
          )}
          <DayBadge state={d.state} starter={d.starter} />
        </span>
      </button>
    );
  });
  const slide = leaving && { '--dir': leaving.dir, '--from': `${leaving.from}px` } as React.CSSProperties;
  return (
    <div className={`card week-strip${onWeek ? ' week-strip--swipe' : ''}`} role="group" aria-label={t('us.thisWeek')} style={slide || undefined}
      onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchCancel}>
      {leaving && (
        <div key={`out-${leaving.days[0]?.date}`} className="week-strip__track week-strip__track--out" aria-hidden inert
          onAnimationEnd={() => setLeaving(null)}>
          {renderDays(leaving.days, false)}
        </div>
      )}
      <div key={days[0]?.date} ref={track} className={`week-strip__track${leaving ? ' week-strip__track--in' : ''}`}>
        {renderDays(days, true)}
      </div>
    </div>
  );
}

/** The small round mark on an evening's top right corner (the strip and the calendar). */
export function DayBadge({ state, starter }: { state: DayState; starter?: { name: string; color: string } }) {
  switch (state) {
    case 'deck':
      return starter ? (
        <span className="day-badge day-badge--avatar" style={{ background: starter.color }}>
          {(starter.name || '?').slice(0, 1).toUpperCase()}
        </span>
      ) : null;
    case 'chosen':
      return <span className="day-badge day-badge--accent"><Icon name="check" size={10} strokeWidth={3} /></span>;
    case 'toRate':
      return <span className="day-badge day-badge--to-rate"><Icon name="star" size={10} strokeWidth={2.4} /></span>;
    case 'rated':
      return <span className="day-badge day-badge--star"><Icon name="star" size={10} strokeWidth={2.6} /></span>;
    case 'favourite':
      return <span className="day-badge day-badge--accent day-badge--heart"><Icon name="heart" filled size={10} /></span>;
    default:
      return null;
  }
}

/** This week: Monday to Sunday, each switched in or out for that date only; the calendar for the rest. */
export function WeekSheet({ open, onClose, days, today, selected, onToggle, back }: {
  open: boolean;
  onClose: () => void;
  days: SheetDay[];
  today: string;
  /** The evening Ce soir shows: the calendar marks it. */
  selected: string;
  onToggle: (date: string, cook: boolean) => void;
  /** Where the regular schedule's back button returns. */
  back: string;
}) {
  const { t, list, locale } = useI18n();
  const names = list('plan.daysLong');
  const short = list('plan.days');
  const dayMonth = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  // "Nov 30 – Dec 6": the week the list switches; "This week" over it when it is this one.
  const range = days.length ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
    .formatRange(new Date(`${days[0].date}T12:00:00Z`), new Date(`${days[days.length - 1].date}T12:00:00Z`)) : undefined;
  const current = days.some((d) => d.date === today);
  const title = current || !range ? t('us.thisWeek') : range;
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <SheetHeader title={title} subtitle={current ? range : undefined}
        action={(
          <Link to={`/calendar?from=${selected}`} className="pill-link">
            <Icon name="calendar" size={18} /> {t('calendar.open')}
          </Link>
        )} />
      <div className="list">
        {days.map((d) => {
          const name = names[isoWeekday(d.date) - 1];
          // An evening gone by is what happened: shown, not switched.
          const past = d.date < today;
          return (
            <ListRow key={d.date} title={name} className={past ? 'week__row--past' : undefined}
              icon={<span className={`week__day${d.date === today ? ' week__day--today' : ''}`} aria-hidden>
                <span>{short[isoWeekday(d.date) - 1]}</span>
                <span className="headline">{Number(d.date.slice(8))}</span>
              </span>}
              meta={d.date === today ? t('week.today') : d.date === addDays(today, 1) ? t('week.tomorrow') : undefined}
              trailing={<Checkbox checked={d.together} label={`${name} ${dayMonth.format(new Date(`${d.date}T12:00:00Z`))}`}
                disabled={past} onChange={(v) => onToggle(d.date, v)} color="var(--accent)" />} />
          );
        })}
      </div>
      <div className="list mt-4">
        <ListRow to="/us/plan" state={{ back }} tile="plain" icon={<Icon name="sync" size={18} />}
          title={t('week.usual')} meta={t('week.usualHint')} />
      </div>
    </Sheet>
  );
}
