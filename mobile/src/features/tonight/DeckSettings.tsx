// Tonight's deck settings (web/src/components/DeckSettings.tsx, design/
// HANDOFF-redesign §2.6): who eats (the members, then the household's extra
// eaters, as main cards; guests as a stepper under them), DeckFields (time, effort, mood as tiles), and "more
// filters" (protein, nutrition, cuisine, base, spice) in a second view of the
// same sheet. Apply saves and closes; dealing stays on the hero. On Ce soir a
// bar in the deal card shows who, time and mood and opens them. The settings,
// choices and labels are shared with the web app (web/src/lib/deckOptions.ts).
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import {
  type DeckFilters, FILTER_BASES, FILTER_CUISINES, FILTER_SPICES, filterCount, MAX_KCAL_LIMIT, MIN_PROTEIN_LIMIT, proteinsForDiet,
} from '@logic/deckFilters.ts';
import { useI18n } from '@platform/i18n';
import {
  type DeckSettings, hasOthers, MAX_GUESTS, MOOD_ICON, othersCount, type Table, tablePortions, timeLevel, toggle, useDeckLabels,
} from '@web/lib/deckOptions.ts';
import { usePortionTotal } from '@web/lib/eaters.ts';
import type { Diet } from '@web/lib/types.ts';
import { AnyIcon, DeckFields, TimeIcon } from '@/components/Choice.tsx';
import { Avatar, Button, Chip, fitText, Icon, List, ListRow, Press, Section, Sheet, SheetHeader, T, type IconName } from '@/components/ui.tsx';
import { radius, space, touch, type, useTheme } from '@/theme/index.tsx';

export {
  type DeckSettings, EFFORTS, everyone, hasOthers, MOODS, type Table, tablePortions, TIMES, useDeckLabels,
} from '@web/lib/deckOptions.ts';

/** Up to this many members eating, the bar's "who" cell shows their faces; more, just how many. */
const BAR_FACES = 3;
/** The bar's faces: 22px with 10px initials, in scale with "30 min". */
const FACE = 22;

/** A row of chips that wraps. */
export function Chips({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(3) }}>{children}</View>;
}

/**
 * Tonight's settings as a bar: who eats (the members' faces, "+N" for the
 * extra eaters and guests; when there is anyone else), time (its timer) and mood (its icon)
 * each open the sheet; the sliders open its more filters, badged with how
 * many are on. `inCard`: on a soft tint inside the deal card.
 */
export function DeckSettingsBar({ settings, table, onOpen, inCard }: {
  settings: DeckSettings;
  table: Table;
  onOpen: (view: 'main' | 'filters') => void;
  inCard?: boolean;
}) {
  const { t } = useI18n();
  const { c, shadow } = useTheme();
  const labels = useDeckLabels();
  const faces = table.members.filter((m) => settings.members.includes(m.id));
  const others = othersCount(settings);
  const count = filterCount(settings.filters);
  const m = settings.maxMinutes;
  const level = timeLevel(m);
  const mood = settings.mood;
  const divider = { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: c.line };
  // Shrinks a little before it truncates: "Peu importe" and "Réconfort" fit the bar.
  const value = (text: string) => (
    <T v="headline" weight="700" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
      style={inCard ? { fontSize: 16, flexShrink: 1 } : { flexShrink: 1 }}>{text}</T>
  );
  // Cells take the room their content needs: the faces stay compact, the
  // time shrinks only if it must, and the mood (the longest words) gets the rest.
  const sizing = {
    who: { flexGrow: 0, flexShrink: 0 },
    time: { flexGrow: 0, flexShrink: 1 },
    mood: { flexGrow: 1, flexShrink: 1 },
  } as const;
  const cell = (label: string, content: React.ReactNode, first: boolean, a11y: string, size: keyof typeof sizing) => (
    <Press onPress={() => onOpen('main')} accessibilityLabel={`${label}: ${a11y}`}
      style={[{ ...sizing[size], minWidth: 0, gap: 2, paddingVertical: space(4), paddingHorizontal: inCard ? space(3) : space(4) }, first ? null : divider]}>
      <T v="label" color="muted" weight="500">{label}</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 26 }}>{content}</View>
    </Press>
  );
  const shared = hasOthers(table) || settings.guests > 0;
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'stretch', overflow: 'hidden',
      backgroundColor: inCard ? c['surface-inset'] : c.surface, borderRadius: inCard ? radius.lg : radius.xl, boxShadow: inCard ? undefined : shadow.card,
    }}>
      {shared && cell(t('tonight.whoShort'), (
        <>
          {faces.length <= BAR_FACES ? (
            <View style={{ flexDirection: 'row' }}>
              {faces.map((f, i) => (
                <View key={f.id} style={[{
                  width: FACE, height: FACE, borderRadius: FACE / 2, backgroundColor: f.color, alignItems: 'center', justifyContent: 'center',
                  borderWidth: 1.5, borderColor: inCard ? c['surface-inset'] : c.surface,
                }, i > 0 ? { marginLeft: -5 } : null]}>
                  <T v="caption" color="on-accent" weight="700" style={{ fontSize: 10, lineHeight: 12 }}>{(f.name || '?').slice(0, 1).toUpperCase()}</T>
                </View>
              ))}
            </View>
          ) : value(String(faces.length))}
          {others > 0 && value(`+${others}`)}
        </>
      ), true, labels.who(settings, table), 'who')}
      {cell(t('tonight.timeLabel'), (
        <>
          {level ? <TimeIcon level={level} size={20} /> : <AnyIcon size={20} />}
          {value(labels.time(m))}
        </>
      ), !shared, labels.time(m), 'time')}
      {cell(t('tonight.mood'), (
        <>
          {mood === 'any' ? <AnyIcon size={20} /> : <Icon name={MOOD_ICON[mood]} size={20} color={c.ink} />}
          {value(labels.mood(mood))}
        </>
      ), false, labels.mood(mood), 'mood')}
      <Press onPress={() => onOpen('filters')} accessibilityLabel={count ? `${t('tonight.filters.title')} (${count})` : t('tonight.filters.title')}
        style={[{ width: inCard ? touch : 54, alignItems: 'center', justifyContent: 'center' }, divider]}>
        <Icon name="sliders" size={22} color={c.ink} />
        {count > 0 && (
          <View style={{ position: 'absolute', top: 12, right: inCard ? 2 : 6, minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
            <T v="caption" color="on-accent" weight="700" style={{ fontSize: 11, lineHeight: 18 }}>{String(count)}</T>
          </View>
        )}
      </Press>
    </View>
  );
}

/**
 * The stepper's value, typed directly: tapping it opens the numeric keypad.
 * Only the number is typed (the unit stays after it); it applies on blur or
 * Done, capped at `max`, and an empty field or 0 lifts the limit.
 */
function AmountValue({ label, unit, value, max, onChange }: {
  label: string; unit: string; value: number; max: number; onChange: (v: number | undefined) => void;
}) {
  const { c } = useTheme();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number.parseInt(draft, 10);
    onChange(Number.isFinite(n) && n > 0 ? Math.min(n, max) : undefined);
    setDraft(null);
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space(1) }}>
      <TextInput accessibilityLabel={label} value={draft ?? String(value)} keyboardType="number-pad" returnKeyType="done" selectTextOnFocus
        onFocus={() => setDraft(String(value))} onChangeText={(v) => setDraft(v.replace(/\D/g, '').slice(0, 4))}
        onBlur={commit} onSubmitEditing={commit}
        style={[type.headline, { color: c.ink, fontVariant: ['tabular-nums'], padding: 0, minWidth: 12, textAlign: 'right' }, fitText(draft ?? String(value))]} />
      <T v="callout" color="muted">{unit}</T>
    </View>
  );
}

/**
 * A nutrition limit as a settings row: icon tile, name, "per serving", then a
 * − value + stepper whose value can be typed. Unset, the stepper is a "No
 * limit" pill that starts it at `start`; stepping below `min` lifts the limit again.
 */
function NutritionRow({ icon, label, unit, value, start, step, min, max, onChange }: {
  icon: IconName; label: string; unit: string; value: number | undefined; start: number; step: number; min: number; max: number;
  onChange: (v: number | undefined) => void;
}) {
  const { t } = useI18n();
  const { c } = useTheme();
  const stepBtn = (name: IconName, a11y: string, onPress: () => void, disabled?: boolean) => (
    <Press onPress={onPress} disabled={disabled} accessibilityLabel={a11y} hitSlop={6}
      style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: c.sunken, opacity: disabled ? 0.4 : 1 }}>
      <Icon name={name} size={18} color={c.ink} />
    </Press>
  );
  return (
    <ListRow tile="plain" icon={<Icon name={icon} size={18} color={c['ink-2']} />} title={label} meta={t('recipe.perServing')}
      trailing={value == null ? (
        <Press onPress={() => onChange(start)} style={{ minHeight: 32, paddingHorizontal: space(4), borderRadius: radius.chip, backgroundColor: c.sunken, justifyContent: 'center' }}>
          <T v="callout" color="ink-2" weight="600">{t('tonight.filters.noLimit')}</T>
        </Press>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
          {stepBtn('minus', `${label} −`, () => onChange(value - step < min ? undefined : value - step))}
          <AmountValue label={label} unit={unit} value={value} max={max} onChange={onChange} />
          {stepBtn('plus', `${label} +`, () => onChange(Math.min(max, value + step)), value >= max)}
        </View>
      )} />
  );
}

export function DeckSettingsSheet({ open, onClose, title, settings, onApply, table, diet, error, startOn = 'main' }: {
  open: boolean;
  /** The view the sheet opens on: the deck settings, or straight to more filters. */
  startOn?: 'main' | 'filters';
  onClose: () => void;
  /** The evening the deck is for: "Tonight’s deck", "Tomorrow’s deck", "Thursday’s deck". */
  title: string;
  settings: DeckSettings;
  /** Apply: the settings as changed in the sheet. Closing without it drops the changes. */
  onApply: (s: DeckSettings) => void;
  /** Who could eat tonight. */
  table: Table;
  /** The dealer's diet: only the proteins it allows are offered. */
  diet: Diet;
  /** Why the last deal failed (no recipe fits these settings), shown above Apply. */
  error: string | null;
}) {
  const { t } = useI18n();
  const { c, shadow } = useTheme();
  const portions = usePortionTotal();
  // Null until the person moves between views: the sheet shows `startOn`.
  const [moved, setView] = useState<'main' | 'filters' | null>(null);
  const view = moved ?? startOn;
  // The changes made in the sheet, until Apply; null: as the deck stands.
  const [draft, setDraft] = useState<DeckSettings | null>(null);
  const current = draft ?? settings;
  const onChange = (next: DeckSettings) => setDraft(next);
  const close = () => {
    setView(null);
    setDraft(null);
    onClose();
  };
  const apply = () => {
    onApply(current);
    close();
  };
  const f = current.filters;
  const setFilters = (next: DeckFilters) => onChange({ ...current, filters: next });
  const count = filterCount(f);
  const guests = current.guests;
  const setGuests = (n: number) => onChange({ ...current, guests: Math.max(0, Math.min(MAX_GUESTS, n)) });

  if (view === 'filters') {
    // A list that only selects: "Done" in the title row takes you back to the
    // deck, or applies and closes the sheet when it opened straight here.
    return (
      <Sheet open={open} onClose={close} label={t('tonight.filters.heading')}>
        <SheetHeader title={t('tonight.filters.heading')}
          action={<Button small variant="text" onPress={() => (startOn === 'filters' && !moved ? apply() : setView('main'))}>{t('app.done')}</Button>} />
        <Section label={t('tonight.filters.protein')} flush>
          <Chips>
            {proteinsForDiet(diet).map((p) => (
              <Chip key={p} pressed={!!f.proteins?.includes(p)} onPress={() => setFilters({ ...f, proteins: toggle(f.proteins, p) })}>
                {t(`tonight.filters.proteins.${p}`)}
              </Chip>
            ))}
          </Chips>
        </Section>
        <Section label={t('tonight.filters.nutrition')}>
          <List>
            <NutritionRow icon="flame" label={t('tonight.filters.maxKcal')} unit="kcal" value={f.maxKcal}
              start={700} step={50} min={200} max={MAX_KCAL_LIMIT} onChange={(v) => setFilters({ ...f, maxKcal: v })} />
            <NutritionRow icon="dumbbell" label={t('tonight.filters.minProtein')} unit="g" value={f.minProteinG}
              start={30} step={5} min={5} max={MIN_PROTEIN_LIMIT} onChange={(v) => setFilters({ ...f, minProteinG: v })} />
          </List>
        </Section>
        <Section label={t('tonight.filters.cuisine')}>
          <Chips>
            {FILTER_CUISINES.map((x) => (
              <Chip key={x} pressed={!!f.cuisines?.includes(x)} onPress={() => setFilters({ ...f, cuisines: toggle(f.cuisines, x) })}>
                {t(`tonight.filters.cuisines.${x}`)}
              </Chip>
            ))}
          </Chips>
        </Section>
        <Section label={t('tonight.filters.base')}>
          <Chips>
            {FILTER_BASES.map((b) => (
              <Chip key={b} pressed={!!f.bases?.includes(b)} onPress={() => setFilters({ ...f, bases: toggle(f.bases, b) })}>
                {t(`tonight.filters.bases.${b}`)}
              </Chip>
            ))}
          </Chips>
        </Section>
        <Section label={t('tonight.filters.spice')}>
          <Chips>
            {FILTER_SPICES.map((s) => (
              <Chip key={s} pressed={(f.spice ?? 'any') === s} onPress={() => setFilters({ ...f, spice: s === 'any' ? undefined : s })}>
                {t(`tonight.filters.spices.${s}`)}
              </Chip>
            ))}
          </Chips>
        </Section>
        {count > 0 && (
          <Button style={{ marginTop: space(6) }} variant="text" onPress={() => setFilters({})}>{t('tonight.filters.clearAll')}</Button>
        )}
      </Sheet>
    );
  }

  const whoCard = (key: string, on: boolean, name: string, color: string, onPress: (() => void) | undefined) => (
    <Press key={key} onPress={onPress} disabled={!onPress} accessibilityRole="checkbox" accessibilityLabel={name} accessibilityState={{ checked: on }}
      style={{
        flex: 1, minWidth: 0, height: 64, flexDirection: 'row', alignItems: 'center', gap: space(3), paddingHorizontal: space(4),
        borderRadius: radius.lg, backgroundColor: on ? c['accent-wash'] : c.surface,
        boxShadow: on ? `inset 0 0 0 1.5px ${c['accent-border']}` : shadow.control,
      }}>
      <View style={{ opacity: on ? 1 : 0.4 }}><Avatar name={name} color={color} /></View>
      <T v="headline" numberOfLines={1} style={{ flex: 1 }}>{name}</T>
      <View style={{
        width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
        backgroundColor: on ? c.accent : undefined, borderWidth: on ? 0 : 1.5, borderColor: c.line,
      }}>
        {on && <Icon name="check" size={12} strokeWidth={3.2} color={c['on-accent']} />}
      </View>
    </Press>
  );
  const step = (name: IconName, a11y: string, n: number, disabled: boolean) => (
    <Press onPress={() => setGuests(n)} disabled={disabled} accessibilityLabel={a11y} hitSlop={8}
      style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.sunken, opacity: disabled ? 0.4 : 1 }}>
      <Icon name={name} size={16} color={c.ink} />
    </Press>
  );

  // Members first (you deal, so you swipe: your card stays on; leaving the
  // others out makes a solo deck), then the extra eaters, who never swipe.
  const cards = [
    ...table.members.map((m) => {
      const on = current.members.includes(m.id);
      const fixed = m.id === table.me;
      return { key: m.id, card: whoCard(m.id, on, fixed ? t('app.you') : m.name, m.color, fixed ? undefined
        : () => onChange({ ...current, members: on ? current.members.filter((x) => x !== m.id) : [...current.members, m.id] })) };
    }),
    ...table.eaters.map((e) => {
      const on = current.eaters.includes(e.id);
      return { key: e.id, card: whoCard(e.id, on, e.name, c.sage,
        () => onChange({ ...current, eaters: on ? current.eaters.filter((x) => x !== e.id) : [...current.eaters, e.id] })) };
    }),
  ];

  return (
    <Sheet open={open} onClose={close} label={title}>
      <SheetHeader title={title} action={<T color="muted" style={{ marginTop: 6, fontVariant: ['tabular-nums'] }}>{portions(tablePortions(current, table))}</T>} />
      <Section label={t('tonight.whoEating')} flush>
        <View style={{ gap: space(3) }}>
          {rows(cards, 2).map((row) => (
            <View key={row[0].key} style={{ flexDirection: 'row', gap: space(3) }}>
              {row.map((x) => x.card)}
              {/* A last card alone keeps half the row, as the web grid does. */}
              {row.length === 1 && <View style={{ flex: 1 }} />}
            </View>
          ))}
        </View>
        {/* Guests, eating here exceptionally: a portion each, nothing else. */}
        <View accessibilityLabel={t('tonight.others')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: touch, marginTop: space(3), paddingHorizontal: space(1) }}>
          <T color="ink-2" style={{ flex: 1 }}>{t('tonight.others')}</T>
          {step('minus', `${t('tonight.others')} −`, guests - 1, guests === 0)}
          <T v="headline" center style={{ minWidth: 24, fontVariant: ['tabular-nums'] }}>{String(guests)}</T>
          {step('plus', `${t('tonight.others')} +`, guests + 1, guests >= MAX_GUESTS)}
        </View>
      </Section>
      <View style={{ marginTop: space(6) }}>
        <DeckFields value={{ maxMinutes: current.maxMinutes, effort: f.effort, mood: current.mood }}
          onChange={(v) => onChange({ ...current, maxMinutes: v.maxMinutes, mood: v.mood, filters: { ...f, effort: v.effort } })} />
      </View>
      <Press onPress={() => setView('filters')} accessibilityRole="button"
        accessibilityLabel={`${t('tonight.filters.title')}: ${count ? t('tonight.filters.on', { n: count }) : t('tonight.filters.off')}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: 56, marginTop: space(4), paddingHorizontal: space(1) }}>
        <Icon name="sliders" size={20} color={c['ink-2']} />
        <T v="headline" color="ink-2" style={{ flex: 1 }}>{t('tonight.filters.title')}</T>
        <T color="muted">{count ? t('tonight.filters.on', { n: count }) : t('tonight.filters.off')}</T>
        <Icon name="chevron" size={18} color={c.muted} />
      </Press>
      {error && <Notice style={{ marginTop: space(5) }}>{error}</Notice>}
      <Button block style={{ marginTop: space(6) }} onPress={apply}>{t('tonight.apply')}</Button>
    </Sheet>
  );
}

/** `list` cut into rows of `n`. */
function rows<X>(list: X[], n: number): X[][] {
  const out: X[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

/** A short message in the flow of a screen (the web's .notice): an error, mostly. */
export function Notice({ children, style }: { children: string; style?: React.ComponentProps<typeof View>['style'] }) {
  const { c } = useTheme();
  return (
    <View style={[{ paddingVertical: space(4), paddingHorizontal: space(6), borderRadius: radius.md, backgroundColor: c['star-soft'] }, style]}>
      <T v="callout" color="star-text">{children}</T>
    </View>
  );
}
