// Tonight's deck settings (design/HANDOFF-redesign §2.6): who eats (the
// members, then the household's extra eaters, as main cards; guests as a
// stepper under them), DeckFields
// (time, effort, mood as tiles), and "more filters" (protein, cuisine, base,
// spice, calories and protein per serving) in a second view of the same
// sheet. Apply saves and closes; dealing stays on the hero. On Ce soir a bar
// in the deal card shows who, time and mood and opens them in the sheet.
import { useState } from 'react';
import {
  type DeckFilters, FILTER_BASES, FILTER_CUISINES, FILTER_SPICES, filterCount, MAX_KCAL_LIMIT, MIN_PROTEIN_LIMIT, proteinsForDiet,
} from '@logic/deckFilters.ts';
import type { Diet } from '../lib/types.ts';
import { useI18n } from '../i18n/index.tsx';
import { AnyIcon, DeckFields, TimeIcon } from './Choice.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { EATER_COLOR, usePortionTotal } from '../lib/eaters.ts';
import {
  type DeckSettings, hasOthers, MAX_GUESTS, MOOD_ICON, othersCount, type Table, tablePortions, timeLevel, toggle, useDeckLabels,
} from '../lib/deckOptions.ts';
import { Avatar, Button, Chip, Section, Sheet, SheetHeader } from './ui.tsx';

// The settings, choices and labels live in lib/deckOptions.ts (shared with the native app).
export { type DeckSettings, EFFORTS, MOODS, type Table, TIMES, useDeckLabels } from '../lib/deckOptions.ts';

/** Up to this many members eating, the bar's "who" cell shows their faces; more, just how many. */
const BAR_FACES = 3;

/**
 * Tonight's settings as a bar in the deal card: who eats (the members'
 * faces, "+N" for the extra eaters and guests; when there is anyone else), time (its timer)
 * and mood (its icon) each open the sheet; the sliders open its more
 * filters, badged with how many are on.
 */
export function DeckSettingsBar({ settings, table, onOpen }: {
  settings: DeckSettings;
  table: Table;
  onOpen: (view: 'main' | 'filters') => void;
}) {
  const { t } = useI18n();
  const labels = useDeckLabels();
  const faces = table.members.filter((m) => settings.members.includes(m.id));
  const others = othersCount(settings);
  const count = filterCount(settings.filters);
  const m = settings.maxMinutes;
  const level = timeLevel(m);
  const mood = settings.mood;
  return (
    <div className="card deck-bar">
      {(hasOthers(table) || settings.guests > 0) && (
        <button type="button" className="deck-bar__cell" onClick={() => onOpen('main')}
          aria-label={`${t('tonight.whoShort')}: ${labels.who(settings, table)}`}>
          <span className="deck-bar__label" aria-hidden>{t('tonight.whoShort')}</span>
          <span className="deck-bar__value" aria-hidden>
            {faces.length <= BAR_FACES ? (
              <span className="avatars">
                {faces.map((f) => <Avatar key={f.id} name={f.name} color={f.color} />)}
              </span>
            ) : <span className="tabular">{faces.length}</span>}
            {others > 0 && <span className="tabular">+{others}</span>}
          </span>
        </button>
      )}
      <button type="button" className="deck-bar__cell" onClick={() => onOpen('main')}
        aria-label={`${t('tonight.timeLabel')}: ${labels.time(m)}`}>
        <span className="deck-bar__label" aria-hidden>{t('tonight.timeLabel')}</span>
        <span className="deck-bar__value" aria-hidden>
          {level ? <TimeIcon level={level} size={20} color="currentColor" /> : <AnyIcon size={20} color="currentColor" />}
          {labels.time(m)}
        </span>
      </button>
      <button type="button" className="deck-bar__cell" onClick={() => onOpen('main')}
        aria-label={`${t('tonight.mood')}: ${labels.mood(mood)}`}>
        <span className="deck-bar__label" aria-hidden>{t('tonight.mood')}</span>
        <span className="deck-bar__value" aria-hidden>
          {mood === 'any' ? <AnyIcon size={20} color="currentColor" /> : <Icon name={MOOD_ICON[mood]} size={20} />}
          {labels.mood(mood)}
        </span>
      </button>
      <button type="button" className="deck-bar__filters" onClick={() => onOpen('filters')}
        aria-label={count ? `${t('tonight.filters.title')} (${count})` : t('tonight.filters.title')}>
        <Icon name="sliders" size={22} />
        {count > 0 && <span className="deck-bar__badge tabular">{count}</span>}
      </button>
    </div>
  );
}

/**
 * The stepper's value, typed directly: tapping it opens the numeric keypad.
 * Only the number is typed (the unit stays after it); it applies on blur or
 * Enter, capped at `max`, and an empty field or 0 lifts the limit.
 */
function AmountValue({ label, unit, value, max, onChange }: {
  label: string;
  unit: string;
  value: number;
  max: number;
  onChange: (v: number | undefined) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  const commit = () => {
    if (draft === null) return;
    const n = Number.parseInt(draft, 10);
    onChange(Number.isFinite(n) && n > 0 ? Math.min(n, max) : undefined);
    setDraft(null);
  };
  return (
    <label className="nutrition-row__value tabular">
      <input className="nutrition-row__input" type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint="done"
        aria-label={label} value={shown} style={{ width: `${Math.max(shown.length, 1)}ch` }}
        onFocus={(e) => { setDraft(String(value)); e.target.select(); }}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      {' '}{unit}
    </label>
  );
}

/**
 * A nutrition limit as a settings row: icon tile, name, "per serving", then a
 * − value + stepper whose value can be typed. Unset, the stepper is a "No limit" pill that starts it at
 * `start`; stepping below `min` lifts the limit again.
 */
function NutritionRow({ icon, label, unit, value, start, step, min, max, onChange }: {
  icon: IconName;
  label: string;
  unit: string;
  value: number | undefined;
  start: number;
  step: number;
  min: number;
  max: number;
  onChange: (v: number | undefined) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="list-row nutrition-row" role="group" aria-label={label}>
      <span className="icon-tile icon-tile--plain"><Icon name={icon} size={18} /></span>
      <span className="list-row__main">
        <span className="list-row__title">{label}</span>
        <span className="list-row__meta">{t('recipe.perServing')}</span>
      </span>
      {value == null ? (
        <button type="button" className="nutrition-row__none" onClick={() => onChange(start)}>{t('tonight.filters.noLimit')}</button>
      ) : (
        <span className="nutrition-row__stepper">
          <button type="button" className="nutrition-row__step" aria-label={`${label} −`}
            onClick={() => onChange(value - step < min ? undefined : value - step)}>
            <Icon name="minus" size={18} />
          </button>
          <AmountValue label={label} unit={unit} value={value} max={max} onChange={onChange} />
          <button type="button" className="nutrition-row__step" aria-label={`${label} +`} disabled={value >= max}
            onClick={() => onChange(Math.min(max, value + step))}>
            <Icon name="plus" size={18} />
          </button>
        </span>
      )}
    </div>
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
      <Sheet open={open} onClose={close} label={t('tonight.filters.heading')} depth={1}>
        <SheetHeader title={t('tonight.filters.heading')}
          action={<Button small variant="text" onClick={() => (startOn === 'filters' && !moved ? apply() : setView('main'))}>{t('app.done')}</Button>} />
        <Section label={t('tonight.filters.protein')} flush>
          <div className="chips">
            {proteinsForDiet(diet).map((p) => (
              <Chip key={p} pressed={!!f.proteins?.includes(p)} onClick={() => setFilters({ ...f, proteins: toggle(f.proteins, p) })}>
                {t(`tonight.filters.proteins.${p}`)}
              </Chip>
            ))}
          </div>
        </Section>
        <Section label={t('tonight.filters.nutrition')}>
          <div className="list">
            <NutritionRow icon="flame" label={t('tonight.filters.maxKcal')} unit="kcal" value={f.maxKcal}
              start={700} step={50} min={200} max={MAX_KCAL_LIMIT} onChange={(v) => setFilters({ ...f, maxKcal: v })} />
            <NutritionRow icon="dumbbell" label={t('tonight.filters.minProtein')} unit="g" value={f.minProteinG}
              start={30} step={5} min={5} max={MIN_PROTEIN_LIMIT} onChange={(v) => setFilters({ ...f, minProteinG: v })} />
          </div>
        </Section>
        <Section label={t('tonight.filters.cuisine')}>
          <div className="chips">
            {FILTER_CUISINES.map((c) => (
              <Chip key={c} pressed={!!f.cuisines?.includes(c)} onClick={() => setFilters({ ...f, cuisines: toggle(f.cuisines, c) })}>
                {t(`tonight.filters.cuisines.${c}`)}
              </Chip>
            ))}
          </div>
        </Section>
        <Section label={t('tonight.filters.base')}>
          <div className="chips">
            {FILTER_BASES.map((b) => (
              <Chip key={b} pressed={!!f.bases?.includes(b)} onClick={() => setFilters({ ...f, bases: toggle(f.bases, b) })}>
                {t(`tonight.filters.bases.${b}`)}
              </Chip>
            ))}
          </div>
        </Section>
        <Section label={t('tonight.filters.spice')}>
          <div className="chips">
            {FILTER_SPICES.map((s) => (
              <Chip key={s} pressed={(f.spice ?? 'any') === s}
                onClick={() => setFilters({ ...f, spice: s === 'any' ? undefined : s })}>
                {t(`tonight.filters.spices.${s}`)}
              </Chip>
            ))}
          </div>
        </Section>
        {count > 0 && (
          <Button className="mt-4" variant="text" onClick={() => setFilters({})}>{t('tonight.filters.clearAll')}</Button>
        )}
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onClose={close} label={title}>
      <SheetHeader title={title} action={<span className="deck-sheet__portions tabular">{portions(tablePortions(current, table))}</span>} />
      <Section label={t('tonight.whoEating')} flush>
        <div className="who-cards">
          {table.members.map((m) => {
            const on = current.members.includes(m.id);
            // You deal, so you swipe: your card stays on. Leaving the others out makes a solo deck.
            const fixed = m.id === table.me;
            return (
              <button key={m.id} type="button" className="who-card" aria-pressed={on} aria-disabled={fixed}
                onClick={() => !fixed && onChange({ ...current, members: on ? current.members.filter((x) => x !== m.id) : [...current.members, m.id] })}>
                <Avatar name={m.name} color={m.color} />
                <span className="who-card__name">{fixed ? t('app.you') : m.name}</span>
                <span className="who-card__check" aria-hidden>{on && <Icon name="check" size={12} strokeWidth={3.2} />}</span>
              </button>
            );
          })}
          {table.eaters.map((e) => {
            // The household's extra eaters: they change portions, never swipe.
            const on = current.eaters.includes(e.id);
            return (
              <button key={e.id} type="button" className="who-card" aria-pressed={on}
                onClick={() => onChange({ ...current, eaters: on ? current.eaters.filter((x) => x !== e.id) : [...current.eaters, e.id] })}>
                <Avatar name={e.name} color={EATER_COLOR} />
                <span className="who-card__name">{e.name}</span>
                <span className="who-card__check" aria-hidden>{on && <Icon name="check" size={12} strokeWidth={3.2} />}</span>
              </button>
            );
          })}
        </div>
        {/* Guests, eating here exceptionally: a portion each, nothing else. */}
        <div className="others-line" role="group" aria-label={t('tonight.others')}>
          <span className="others-line__label">{t('tonight.others')}</span>
          <button type="button" className="others-line__step" aria-label={`${t('tonight.others')} −`} disabled={guests === 0}
            onClick={() => setGuests(guests - 1)}>
            <Icon name="minus" size={16} />
          </button>
          <span className="others-line__value tabular" aria-live="polite">{guests}</span>
          <button type="button" className="others-line__step" aria-label={`${t('tonight.others')} +`} disabled={guests >= MAX_GUESTS}
            onClick={() => setGuests(guests + 1)}>
            <Icon name="plus" size={16} />
          </button>
        </div>
      </Section>
      <div className="deck-sheet__fields">
        <DeckFields value={{ maxMinutes: current.maxMinutes, effort: f.effort, mood: current.mood }}
          onChange={(v) => onChange({ ...current, maxMinutes: v.maxMinutes, mood: v.mood, filters: { ...f, effort: v.effort } })} />
      </div>
      <button type="button" className="filters-row" onClick={() => setView('filters')}>
        <Icon name="sliders" size={20} />
        <span className="filters-row__label">{t('tonight.filters.title')}</span>
        <span className="filters-row__count">{count ? t('tonight.filters.on', { n: count }) : t('tonight.filters.off')}</span>
        <Icon name="chevron" size={18} />
      </button>
      {error && <p className="notice mt-4">{error}</p>}
      <Button className="sheet__actions" block onClick={apply}>{t('tonight.apply')}</Button>
    </Sheet>
  );
}
