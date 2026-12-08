// Tonight's deck settings (web/src/components/DeckSettings.tsx): who eats
// (members and extra eaters, one tile each), time, effort, mood, and "more
// filters" (protein, nutrition, cuisine, base, spice) in a second view of the
// same sheet. On Ce soir a bar in the deal card shows who, time and mood and
// opens them. The settings, choices and labels are shared with the web app
// (web/src/lib/deckOptions.ts).
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import {
  type DeckFilters, FILTER_BASES, FILTER_CUISINES, FILTER_SPICES, filterCount, MAX_KCAL_LIMIT, MIN_PROTEIN_LIMIT, proteinsForDiet,
} from '@logic/deckFilters.ts';
import { useI18n } from '@platform/i18n';
import {
  type DeckSettings, EFFORTS, hasOthers, MOODS, type Table, tablePortions, TIMES, toggle, useDeckLabels,
} from '@web/lib/deckOptions.ts';
import { usePortionTotal } from '@web/lib/eaters.ts';
import type { Diet } from '@web/lib/types.ts';
import { Avatar, Button, Chip, Icon, List, ListRow, Press, Section, Sheet, SheetHeader, T, type IconName } from '@/components/ui.tsx';
import { radius, space, touch, type, useTheme } from '@/theme/index.tsx';

export {
  type DeckSettings, EFFORTS, everyone, hasOthers, MOODS, type Table, tablePortions, TIMES, useDeckLabels,
} from '@web/lib/deckOptions.ts';

/** Up to this many eating, the bar's "who" cell shows their faces; more, just how many. */
const BAR_FACES = 3;

/** A row of chips that wraps. */
export function Chips({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(3) }}>{children}</View>;
}

/**
 * Tonight's settings as a bar: who eats (when there is anyone else), time and
 * mood each open the sheet; the sliders open its more filters, badged with
 * how many are on. `inCard`: on a soft tint inside the deal card.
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
  const faces = [
    ...table.members.filter((m) => settings.members.includes(m.id)),
    ...table.eaters.filter((e) => settings.eaters.includes(e.id)).map((e) => ({ id: e.id, name: e.name, color: c.sage })),
  ];
  const count = filterCount(settings.filters);
  const m = settings.maxMinutes;
  const divider = { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: c.line };
  const cell = (label: string, value: React.ReactNode, first: boolean, a11y: string) => (
    <Press onPress={() => onOpen('main')} accessibilityLabel={`${label}: ${a11y}`}
      style={[{ flex: 1, minWidth: 0, gap: 2, paddingVertical: space(4), paddingHorizontal: inCard ? space(3) : space(4) }, first ? null : divider]}>
      <T v="label" color="muted" weight="500">{label}</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 26 }}>
        {typeof value === 'string'
          ? <T v="headline" weight="700" numberOfLines={1} style={inCard ? { fontSize: 16 } : null}>{value}</T>
          : value}
      </View>
    </Press>
  );
  const shared = hasOthers(table);
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'stretch', overflow: 'hidden',
      backgroundColor: inCard ? c.paper : c.surface, borderRadius: inCard ? radius.lg : radius.xl, boxShadow: inCard ? undefined : shadow.card,
    }}>
      {shared && cell(t('tonight.whoShort'), faces.length <= BAR_FACES ? (
        <View style={{ flexDirection: 'row' }}>
          {faces.map((f, i) => <View key={f.id} style={i > 0 ? { marginLeft: -5 } : null}><Avatar name={f.name} color={f.color} size="sm" /></View>)}
        </View>
      ) : <T v="headline" weight="700">{String(faces.length)}</T>, true, faces.map((f) => f.name).join(', '))}
      {cell(t('tonight.timeLabel'), m === null ? <Icon name="infinity" size={24} color={c.ink} label={t('tonight.anyTime')} /> : t('tonight.minutes', { n: m }), !shared, labels.time(m))}
      {cell(t('tonight.mood'), labels.mood(settings.mood), false, labels.mood(settings.mood))}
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
        style={[type.headline, { color: c.ink, fontVariant: ['tabular-nums'], padding: 0, minWidth: 12, textAlign: 'right' }]} />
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

export function DeckSettingsSheet({ open, onClose, title, settings, onChange, table, diet, onDeal, dealing, error, startOn = 'main' }: {
  open: boolean;
  /** The view the sheet opens on: the deck settings, or straight to more filters. */
  startOn?: 'main' | 'filters';
  onClose: () => void;
  /** The evening the deck is for: "Tonight’s deck", "Tomorrow’s deck", "Thursday’s deck". */
  title: string;
  settings: DeckSettings;
  onChange: (s: DeckSettings) => void;
  /** Who could eat tonight. */
  table: Table;
  /** The dealer's diet: only the proteins it allows are offered. */
  diet: Diet;
  onDeal: () => void;
  dealing: boolean;
  error: string | null;
}) {
  const { t, tn } = useI18n();
  const { c } = useTheme();
  const labels = useDeckLabels();
  const portions = usePortionTotal();
  const shared = hasOthers(table);
  // Null until the person moves between views: the sheet shows `startOn`.
  const [moved, setView] = useState<'main' | 'filters' | null>(null);
  const view = moved ?? startOn;
  const close = () => {
    setView(null);
    onClose();
  };
  const f = settings.filters;
  const setFilters = (next: DeckFilters) => onChange({ ...settings, filters: next });
  const count = filterCount(f);

  if (view === 'filters') {
    // A list that only selects: "Done" in the title row takes you back to the
    // deck, or closes the sheet when it opened straight here.
    return (
      <Sheet open={open} onClose={close} label={t('tonight.filters.heading')}>
        <SheetHeader title={t('tonight.filters.heading')}
          action={<Button small variant="text" onPress={() => (startOn === 'filters' && !moved ? close() : setView('main'))}>{t('app.done')}</Button>} />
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

  const whoTile = (key: string, on: boolean, name: string, color: string, onPress: (() => void) | undefined) => (
    <Press key={key} onPress={onPress} disabled={!onPress} accessibilityRole="checkbox" accessibilityLabel={name} accessibilityState={{ checked: on }}
      style={{
        width: 76, alignItems: 'center', gap: space(2), paddingVertical: space(4), borderRadius: radius.lg,
        backgroundColor: on ? c['accent-soft'] : c.surface,
        boxShadow: on ? `inset 0 0 0 1.5px ${c.accent}` : undefined,
      }}>
      {on && (
        <View style={{ position: 'absolute', top: 6, right: 6, width: 16, height: 16, borderRadius: 8, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={10} strokeWidth={3.6} color={c['on-accent']} />
        </View>
      )}
      <Avatar name={name} color={color} />
      <T v="caption" color={on ? 'ink' : 'ink-2'} numberOfLines={1}>{name}</T>
    </Press>
  );

  return (
    <Sheet open={open} onClose={close} label={title}>
      <SheetHeader title={title} />
      {shared && (
        <Section label={t('tonight.whoEating')} flush
          action={<T v="caption" color="muted">
            {tn('tonight.people', settings.members.length + settings.eaters.length)} · {portions(tablePortions(settings, table))}
          </T>}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(3) }}>
            {table.members.map((m) => {
              const on = settings.members.includes(m.id);
              // You deal, so you swipe: your tile stays on. Leaving the others out makes a solo deck.
              const fixed = m.id === table.me;
              return whoTile(m.id, on, fixed ? t('app.you') : m.name, m.color, fixed ? undefined
                : () => onChange({ ...settings, members: on ? settings.members.filter((x) => x !== m.id) : [...settings.members, m.id] }));
            })}
            {table.eaters.map((e) => {
              const on = settings.eaters.includes(e.id);
              return whoTile(e.id, on, e.name, c.sage,
                () => onChange({ ...settings, eaters: on ? settings.eaters.filter((x) => x !== e.id) : [...settings.eaters, e.id] }));
            })}
          </View>
        </Section>
      )}
      <Section label={t('tonight.timeLabel')} flush={!shared}>
        <Chips>
          {TIMES.map((m) => (
            <Chip key={m ?? 'any'} pressed={settings.maxMinutes === m} onPress={() => onChange({ ...settings, maxMinutes: m })}>
              {labels.time(m)}
            </Chip>
          ))}
        </Chips>
      </Section>
      <Section label={t('tonight.effortLabel')}>
        <Chips>
          {EFFORTS.map((e) => (
            <Chip key={e} pressed={(f.effort ?? 'any') === e}
              onPress={() => onChange({ ...settings, filters: { ...f, effort: e === 'any' ? undefined : e } })}>
              {t(`tonight.efforts.${e}`)}
            </Chip>
          ))}
        </Chips>
      </Section>
      <Section label={t('tonight.mood')}>
        <Chips>
          {MOODS.map((m) => (
            <Chip key={m} pressed={settings.mood === m} onPress={() => onChange({ ...settings, mood: m })}>{labels.mood(m)}</Chip>
          ))}
        </Chips>
      </Section>
      <List style={{ marginTop: space(6) }}>
        <ListRow icon={<Icon name="sliders" size={18} color={c['ink-2']} />} title={t('tonight.filters.title')}
          meta={labels.filters(f) ?? t('tonight.filters.none')} onPress={() => setView('filters')} chevron />
      </List>
      {error && <Notice style={{ marginTop: space(5) }}>{error}</Notice>}
      <Button block style={{ marginTop: space(6) }} disabled={dealing} onPress={onDeal}>
        {dealing ? t('tonight.dealing') : t('tonight.deal')}
      </Button>
    </Sheet>
  );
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
