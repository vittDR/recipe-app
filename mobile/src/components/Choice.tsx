// Shared pieces from the Dec 2026 redesign (design/HANDOFF-redesign: section 0):
// the Any icon, the time
// and effort level icons, ChoiceTiles, DeckFields, StatPills, the day cell
// and the DateSheet.
import { useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Reanimated, { FadeIn, FadeInLeft, FadeInRight, FadeOut, LayoutAnimationConfig } from 'react-native-reanimated';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Image } from 'expo-image';
import type { FilterEffort } from '@logic/deckFilters.ts';
import { useI18n } from '@platform/i18n';
import { isoWeekday } from '@platform/hooks';
import { dateFormats, monthDays, monthStart, noonUTC } from '@shared/lib/dates.ts';
import {
  effortLevel, EFFORTS, type Level, MOOD_CHOICES, MOOD_ICON, TIMES, timeLevel, useDeckLabels, WEEKDAY_FORMAT,
} from '@shared/lib/deckOptions.ts';
import { cap } from '@shared/lib/text.ts';
import type { Mood } from '@shared/lib/types.ts';
import { space, selectable, type, useTheme, type Colors } from '@/theme/index.tsx';
import { Icon } from './Icon.tsx';
import { Button, PhotoDim, Press, Sheet, SheetHeader, T, thumbUrl } from './ui.tsx';

/** The colour of each level: sage-strong, amber, accent. */
export const levelColor = (c: Colors, level: Level) => (level === 1 ? c['sage-strong'] : level === 2 ? c.amber : c.accent);

/** "Any": a dashed circle in muted, the same everywhere a setting can be Any. */
export function AnyIcon({ size = 24, color }: { size?: number; color?: string }) {
  const { c } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? c.muted} strokeWidth={2} strokeLinecap="round" accessible={false}>
      <Circle cx="12" cy="12" r="8" strokeDasharray="2.4 3.2" />
    </Svg>
  );
}

/** A timer that fills a third, two thirds or all of its face, coloured by level. */
export function TimeIcon({ level, size = 24, color }: { level: Level; size?: number; color?: string }) {
  const { c } = useTheme();
  const tint = color ?? levelColor(c, level);
  const fill = level === 1 ? 'M12 13V7A6 6 0 0 1 17.2 16Z' : level === 2 ? 'M12 13V7A6 6 0 1 1 6.8 16Z' : null;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
      <Circle cx="12" cy="13" r="9" />
      {fill ? <Path d={fill} fill={tint} stroke="none" /> : <Circle cx="12" cy="13" r="6" fill={tint} stroke="none" />}
      <Path d="M10 2.5h4M12 2.5v1.5" />
    </Svg>
  );
}

/** One, two or three bars filled of three, coloured by level. */
export function EffortIcon({ level, size = 24, color }: { level: Level; size?: number; color?: string }) {
  const { c } = useTheme();
  const tint = color ?? levelColor(c, level);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      {[[5, 14, 6], [11, 9, 11], [17, 4, 16]].map(([x, y, h], i) => (
        <Rect key={x} x={x} y={y} width={3.6} height={h} rx={1.8} fill={i < level ? tint : 'none'} stroke={tint} strokeWidth={1.6} />
      ))}
    </Svg>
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
  const { c, shadow } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}
      style={{ flexDirection: 'row', padding: 4, borderRadius: 16, backgroundColor: c.surface, boxShadow: shadow.control }}>
      {choices.map((ch) => {
        const on = ch.value === value;
        return (
          <Press key={String(ch.value)} onPress={() => onChange(ch.value)} accessibilityRole="radio" accessibilityLabel={ch.label}
            accessibilityState={{ checked: on }}
            style={{
              flex: 1, height: 66, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 2,
              ...selectable({ c, shadow }, on, { wash: c['accent-wash'], off: 'transparent', rest: null }),
            }}>
            <View style={{ width: 24, height: 24 }}>{ch.icon}</View>
            <T v="caption" color={on ? 'ink' : 'ink-2'} numberOfLines={1} style={{ fontSize: 12.5, lineHeight: 16, fontWeight: '600' }}>{ch.label}</T>
          </Press>
        );
      })}
    </View>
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
  const { c } = useTheme();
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
    icon: m === 'any' ? <AnyIcon /> : <Icon name={MOOD_ICON[m]} size={24} color={c['ink-2']} />,
  }));
  const mood = MOOD_CHOICES.includes(value.mood) ? value.mood : 'any';
  const row = (title: string, tiles: ReactNode) => (
    <View style={{ gap: space(3) }}>
      <T v="label" color="muted" accessibilityRole="header">{title}</T>
      {tiles}
    </View>
  );
  return (
    <View style={{ gap: space(6) }}>
      {row(t('tonight.timeLabel'), <ChoiceTiles label={t('tonight.timeLabel')} choices={times} value={value.maxMinutes}
        onChange={(maxMinutes) => onChange({ ...value, maxMinutes })} />)}
      {row(t('tonight.effortLabel'), <ChoiceTiles label={t('tonight.effortLabel')} choices={efforts} value={value.effort}
        onChange={(effort) => onChange({ ...value, effort })} />)}
      {row(t('tonight.mood'), <ChoiceTiles label={t('tonight.mood')} choices={moods} value={mood}
        onChange={(m) => onChange({ ...value, mood: m })} />)}
    </View>
  );
}

function Pill({ icon, children, label }: { icon: ReactNode; children: string; label: string }) {
  const { c, shadow } = useTheme();
  return (
    <View accessible accessibilityLabel={label}
      style={{
        height: 30, borderRadius: 10, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 5,
        backgroundColor: c.surface, boxShadow: `inset 0 0 0 1px ${c.line}, ${shadow.control}`,
      }}>
      {icon}
      <T v="callout" weight="600" style={{ fontSize: 13.5, lineHeight: 18, fontVariant: ['tabular-nums'] }}>{children}</T>
    </View>
  );
}

/**
 * A recipe's four stats as white pills on one line: time (timer), effort
 * (bars), calories (bolt, accent), protein (dumbbell, iris-strong). The
 * recipe page and every recipe card use it. A stat that is unknown is left out.
 */
export function StatPills({ minutes, difficulty, kcal, protein, style }: {
  minutes?: number | null;
  difficulty?: string | null;
  kcal?: number | null;
  protein?: number | null;
  style?: ViewStyle;
}) {
  const { t } = useI18n();
  const { c } = useTheme();
  const time = minutes ? timeLevel(minutes) : null;
  const effort = effortLevel(difficulty);
  const levels = { 1: t('recipe.easy'), 2: t('recipe.medium'), 3: t('recipe.hard') } as const;
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'nowrap', gap: 5 }, style]} accessibilityLabel={t('stats.label')}>
      {minutes && time ? (
        <Pill icon={<TimeIcon level={time} size={15} />} label={t('stats.time', { n: minutes })}>{t('tonight.minutes', { n: minutes })}</Pill>
      ) : null}
      {effort ? <Pill icon={<EffortIcon level={effort} size={15} />} label={t('stats.effort', { level: levels[effort] })}>{levels[effort]}</Pill> : null}
      {kcal ? (
        <Pill icon={<Icon name="bolt" size={15} color={c.accent} />} label={t('stats.kcal', { n: Math.round(kcal) })}>
          {t('stats.kcalShort', { n: Math.round(kcal) })}
        </Pill>
      ) : null}
      {protein ? (
        <Pill icon={<Icon name="dumbbell" size={15} color={c['iris-strong']} />} label={t('stats.protein', { n: Math.round(protein) })}>
          {t('stats.proteinShort', { n: Math.round(protein) })}
        </Pill>
      ) : null}
    </View>
  );
}

/** A day with a dinner: its photo (or the number when it has none) and whether it is cooked already. */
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
  children?: ReactNode;
}) {
  const { c } = useTheme();
  const src = meal ? thumbUrl(meal.image_path) : null;
  const ringed = !!src && !meal?.cooked;
  const edge = today || ringed ? 2 : 0;
  const box: ViewStyle = {
    width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
    borderWidth: edge, borderColor: selected ? 'transparent' : today ? c.ink : c.sage,
  };
  const day = String(Number(date.slice(8)));
  const color = past ? c.muted : open ? c['accent-strong'] : c.ink;
  return (
    <View style={box} accessible={false}>
      {src ? (
        <View style={{ width: ringed ? size - 8 : size, height: ringed ? size - 8 : size, borderRadius: size / 2, overflow: 'hidden' }}>
          <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" />
          <PhotoDim />
        </View>
      ) : (
        <T v="headline" style={{ color, fontSize: 16, fontVariant: ['tabular-nums'] }}>{day}</T>
      )}
      {open && !selected && !meal && (
        <Svg width={size} height={size} viewBox="0 0 34 34" style={{ position: 'absolute' }}>
          <Circle cx="17" cy="17" r="16" fill="none" stroke={c.accent} strokeWidth={2.6} strokeLinecap="round"
            strokeDasharray={`0 ${(2 * Math.PI * 16) / 18}`} />
        </Svg>
      )}
      {/* The selection fades in over the day, and out; there already when the day first shows. */}
      <LayoutAnimationConfig skipEntering>
        {selected && (
          <Reanimated.View pointerEvents="none" entering={FadeIn.duration(180)} exiting={FadeOut.duration(150)}
            style={{ position: 'absolute', top: -edge, left: -edge, width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent }}>
            <T v="headline" style={{ color: c['on-accent'], fontSize: 16, fontVariant: ['tabular-nums'] }}>{day}</T>
          </Reanimated.View>
        )}
      </LayoutAnimationConfig>
      {children}
    </View>
  );
}

/** Weekday names in the WEEKDAY_FORMAT (Mon, Tue…), Monday first. */
export function useWeekdayNames(): string[] {
  const { locale } = useI18n();
  return useMemo(() => {
    const f = new Intl.DateTimeFormat(locale, { weekday: WEEKDAY_FORMAT, timeZone: 'UTC' });
    return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i, 12))));
  }, [locale]);
}

/** A day's square on the month grid, and the most weeks a month touches (a 31-day one starting on a Saturday). */
const DAY = 48;
const MONTH_ROWS = 6;

/**
 * A month grid to pick a day on. Days with a dinner show its photo; today has
 * an ink ring; past days are muted and can't be picked; the selected day is
 * filled with accent. The primary button names the result (`action`), with an
 * optional note above it. Always as tall as a six-week month, its note's line
 * kept, so nothing under a finger moves from one month or day to the next.
 */
export function DayPicker({ today, meals, initial, action, note, onPick, busy }: {
  today: string;
  meals: Map<string, DayMeal>;
  initial?: string | null;
  action: (date: string | null) => string;
  note?: (date: string) => string | null;
  onPick: (date: string) => void;
  busy?: boolean;
}) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const [picked, setPicked] = useState<string | null>(initial ?? null);
  const [month, setMonth] = useState(() => monthStart(initial ?? today));
  // Which way the next month comes in: 1 from the right, -1 from the left.
  const [turn, setTurn] = useState(1);
  const go = (by: 1 | -1) => {
    setTurn(by);
    setMonth(monthStart(month, by));
  };
  const names = useWeekdayNames();
  const days = monthDays(month);
  const { long, month: monthLabel } = dateFormats(locale);
  const monthName = monthLabel(month, today);
  const canBack = month > monthStart(today);
  const message = picked && note ? note(picked) : null;
  // Leading blanks so the 1st sits under its weekday.
  const cells: (string | null)[] = [...Array.from({ length: isoWeekday(days[0]) - 1 }, () => null), ...days];
  const rows: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return (
    <View style={{ gap: space(4) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
        <T v="headline" style={{ flex: 1 }} accessibilityRole="header">{cap(monthName)}</T>
        <Press onPress={() => go(-1)} disabled={!canBack} accessibilityLabel={t('dateSheet.previous')}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: canBack ? 1 : 0.35 }}>
          <Icon name="back" size={20} color={c.ink} />
        </Press>
        <Press onPress={() => go(1)} accessibilityLabel={t('dateSheet.next')}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="chevron" size={20} color={c.ink} />
        </Press>
      </View>
      <View style={{ flexDirection: 'row' }} accessible={false}>
        {names.map((n) => <T key={n} v="footnote" color="muted" center style={{ flex: 1 }}>{n}</T>)}
      </View>
      <LayoutAnimationConfig skipEntering>
      <Reanimated.View key={month} entering={(turn > 0 ? FadeInRight : FadeInLeft).duration(220)}
        style={{ gap: space(3), height: MONTH_ROWS * DAY + (MONTH_ROWS - 1) * space(3) }}>
        {rows.map((row, r) => (
          <View key={r} style={{ flexDirection: 'row' }}>
            {Array.from({ length: 7 }, (_, i) => {
              const date = row[i] ?? null;
              if (!date) return <View key={i} style={{ flex: 1 }} />;
              const past = date < today;
              const meal = meals.get(date);
              return (
                <View key={date} style={{ flex: 1, alignItems: 'center' }}>
                  <Press onPress={() => setPicked(date)} disabled={past} accessibilityState={{ selected: picked === date, disabled: past }}
                    accessibilityLabel={[long.format(noonUTC(date)), meal?.title].filter(Boolean).join(', ')}
                    style={{ width: DAY, height: DAY, alignItems: 'center', justifyContent: 'center' }}>
                    <DayCell date={date} meal={meal} today={date === today} past={past} selected={picked === date} />
                  </Press>
                </View>
              );
            })}
          </View>
        ))}
      </Reanimated.View>
      </LayoutAnimationConfig>
      {note && (
        <View style={{ height: type.callout.lineHeight }}>
          {message && (
            <Reanimated.View key={message} entering={FadeIn.duration(180)}>
              <T v="callout" color="ink-2" numberOfLines={1}>{message}</T>
            </Reanimated.View>
          )}
        </View>
      )}
      <Button block disabled={!picked || busy} onPress={() => picked && onPick(picked)}>{action(picked)}</Button>
    </View>
  );
}

/** Pick a day (Move a dinner, Plan for a day): the DayPicker in a sheet, starting over each time it opens. */
export function DateSheet({ open, onClose, title, subtitle, ...picker }: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
} & ComponentProps<typeof DayPicker>) {
  const [visit, setVisit] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setVisit((v) => v + 1);
  }
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <SheetHeader title={title} subtitle={subtitle} />
      <DayPicker key={visit} {...picker} />
    </Sheet>
  );
}


