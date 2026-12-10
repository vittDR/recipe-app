// Goals > "Not sure what you need?" (the web app's MacroHelper.tsx): three
// pages (about you, how active and your goal, dinner) that estimate dinner
// targets for calories, protein, carbs, fat and fibre (logic/macroEstimate.ts).
// Nothing typed here is saved or sent: it lives in this component's state and
// is gone when the helper closes. Only the targets and the aim go back to
// Goals, on "Set my goals".
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { getLocales } from 'expo-localization';
import {
  ACTIVITIES, AIMS, BODY_LIMITS, isUnderweight, DEFAULT_DINNER_SHARE, DINNER_SHARES, cmFromIn, dinnerEstimate, inFromCm, inRange, kgFromLb, lbFromKg,
  type Activity, type Aim, type DinnerEstimate, type DinnerShare, type Sex,
} from '@logic/macroEstimate.ts';
import { useI18n } from '@platform/i18n';
import { Card, Icon, Press, Segmented, T } from '@/components/ui.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';
import { Radio } from './DietOptions.tsx';
import { Step, StepGroup } from './Step.tsx';

export const HELPER_PAGES = 3;

/** Feet and pounds where people measure in them, from the phone's region. */
const usesImperial = () => /^en-(US|LR)$|^my\b/i.test(getLocales()[0]?.languageTag ?? '');

/** − value + on one row. Held down, the buttons repeat; the value can be typed unless `format` is given. */
function StepperRow({ label, value, unit, min, max, onChange, format, error }: {
  label: string; value: number; unit?: string; min: number; max: number; onChange: (v: number) => void;
  /** Shown instead of a typeable number (height in feet and inches). */
  format?: (v: number) => string;
  error?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef(value);
  useEffect(() => { latest.current = value; }, [value]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);

  // A tap moves one; held, it repeats after a moment, then faster.
  const press = (dir: 1 | -1) => {
    const step = () => {
      const next = Math.min(max, Math.max(min, latest.current + dir));
      if (next === latest.current) return false;
      latest.current = next;
      onChange(next);
      return true;
    };
    step();
    let n = 0;
    const repeat = () => {
      if (!step()) return;
      n += 1;
      timer.current = setTimeout(repeat, n < 6 ? 150 : 60);
    };
    timer.current = setTimeout(repeat, 450);
  };
  const button = (dir: 1 | -1) => {
    const disabled = dir > 0 ? value >= max : value <= min;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${dir > 0 ? '+' : '−'}`} accessibilityState={{ disabled }}
        disabled={disabled} hitSlop={4} onPressIn={() => { stop(); press(dir); }} onPressOut={stop}
        style={({ pressed }) => ({
          width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
          backgroundColor: pressed ? c.line : c.sunken, opacity: disabled ? 0.4 : 1,
        })}>
        <Icon name={dir > 0 ? 'plus' : 'minus'} size={16} strokeWidth={2.5} color={c.ink} />
      </Pressable>
    );
  };
  const commit = () => {
    if (draft === null) return;
    const n = Number.parseInt(draft, 10);
    // Out of range is kept and flagged, not clamped: a typed 15 isn't silently 18.
    if (Number.isFinite(n)) onChange(Math.min(999, n));
    setDraft(null);
  };
  const shown = draft ?? value.toLocaleString(locale);
  return (
    <View style={{ paddingVertical: space(3), gap: space(1) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
        <T style={{ flex: 1 }}>{label}</T>
        {button(-1)}
        {format ? (
          <T v="headline" style={{ minWidth: 64, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{format(value)}</T>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', minWidth: 64, gap: 3 }}>
            <TextInput value={shown} keyboardType="number-pad" returnKeyType="done" selectTextOnFocus maxLength={3}
              accessibilityLabel={unit ? `${label} (${unit})` : label} accessibilityHint={t('macroHelp.range', { min, max })}
              onFocus={() => setDraft(String(value))} onChangeText={(v) => setDraft(v.replace(/\D/g, '').slice(0, 3))}
              onBlur={commit} onSubmitEditing={commit}
              style={[type.headline, { color: error ? c.danger : c.ink, padding: 0, minWidth: 28, textAlign: 'center', fontVariant: ['tabular-nums'] }]} />
            {unit && <T v="footnote" color="muted">{unit}</T>}
          </View>
        )}
        {button(1)}
      </View>
      {error && <T v="footnote" color="danger" accessibilityRole="text">{error}</T>}
    </View>
  );
}

/** One choice of a list inside a card (activity levels). */
function ChoiceRow({ on, onPress, title, meta, first }: { on: boolean; onPress: () => void; title: string; meta: string; first: boolean }) {
  const { c } = useTheme();
  return (
    <Press onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), paddingVertical: space(4), paddingHorizontal: space(5), borderTopWidth: first ? 0 : 1, borderTopColor: c.line }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T weight="600">{title}</T>
        <T v="footnote" color="muted">{meta}</T>
      </View>
      <Radio on={on} />
    </Press>
  );
}

function Hint({ children }: { children: string }) {
  return <T v="footnote" color="muted" style={{ marginHorizontal: space(1) }}>{children}</T>;
}

export function MacroHelper({ page, initialAim, onNext, onBack, onUse }: {
  /** 1 about you, 2 activity, 3 goal. */
  page: number;
  /** The aim saved on Goals, to start from. */
  initialAim: Aim;
  onNext: () => void;
  onBack: () => void;
  onUse: (e: DinnerEstimate, aim: Aim) => void;
}) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const [imperial] = useState(usesImperial);
  const [sex, setSex] = useState<Sex | null>(null);
  const [age, setAge] = useState(30);
  // Kept in the unit shown, so stepping moves by one of it.
  const [height, setHeight] = useState(() => (imperial ? 67 : 170));
  const [weight, setWeight] = useState(() => (imperial ? 155 : 70));
  const [activity, setActivity] = useState<Activity | null>(null);
  const [aim, setAim] = useState<Aim>(initialAim);
  const [share, setShare] = useState<DinnerShare>(DEFAULT_DINNER_SHARE);
  const [extras, setExtras] = useState(false);

  const heightCm = imperial ? cmFromIn(height) : height;
  const weightKg = imperial ? kgFromLb(weight) : weight;
  const lim = {
    height: imperial ? { min: inFromCm(BODY_LIMITS.heightCm.min), max: inFromCm(BODY_LIMITS.heightCm.max) } : BODY_LIMITS.heightCm,
    weight: imperial ? { min: lbFromKg(BODY_LIMITS.weightKg.min), max: lbFromKg(BODY_LIMITS.weightKg.max) } : BODY_LIMITS.weightKg,
  };
  const between = (r: { min: number; max: number }, unit = '') => t('macroHelp.between', { min: r.min, max: r.max, unit });
  const ageError = inRange('age', age) ? null : age < BODY_LIMITS.age.min ? t('macroHelp.minor') : between(BODY_LIMITS.age);
  const heightError = inRange('heightCm', heightCm) ? null : between(lim.height, imperial ? 'in' : 'cm');
  const weightError = inRange('weightKg', weightKg) ? null : between(lim.weight, imperial ? 'lb' : 'kg');
  const aboutDone = !!sex && !ageError && !heightError && !weightError;

  const progress = { index: page - 1, count: HELPER_PAGES };

  // Under a BMI of 18.5, losing isn't offered (the estimate maintains instead).
  const under = isUnderweight(heightCm, weightKg);
  const shownAim: Aim = under && aim === 'lean' ? 'maintain' : aim;

  // Each page opens at the top: a new Step (and scroll) per page.
  if (page === 2) {
    return (
      <Step key={page} back={onBack} progress={progress} title={t('macroHelp.activityGoalTitle')}
        action={{ onPress: onNext, disabled: !activity }}>
        <View style={{ gap: space(3) }}>
          <StepGroup label={t('macroHelp.activity')}>
            <Card flush>
              <View accessibilityRole="radiogroup" accessibilityLabel={t('macroHelp.activity')}>
                {ACTIVITIES.map((a, i) => (
                  <ChoiceRow key={a} first={i === 0} on={activity === a} onPress={() => setActivity(a)}
                    title={t(`macroHelp.activities.${a}`)} meta={t(`macroHelp.activityMeta.${a}`)} />
                ))}
              </View>
            </Card>
            <Hint>{t('macroHelp.activitySub')}</Hint>
          </StepGroup>
          <StepGroup label={t('macroHelp.goal')} style={{ marginTop: space(5) }}>
            <Segmented<Aim> label={t('macroHelp.goal')} value={shownAim} onChange={setAim}
              options={AIMS.filter((a) => !under || a !== 'lean').map((a) => ({ value: a, label: t(`macroHelp.aims.${a}`) }))} />
            <Hint>{under ? t('macroHelp.underweight') : t(`macroHelp.aimHint.${shownAim}`)}</Hint>
          </StepGroup>
        </View>
      </Step>
    );
  }

  if (page === 3) {
    const estimate = aboutDone && sex && activity
      ? dinnerEstimate({ heightCm, weightKg, age, sex, activity, aim: shownAim, dinnerShare: share, extras })
      : null;
    return (
      <Step key={page} back={onBack} progress={progress} title={t('macroHelp.dinnerTitle')}
        action={{ label: t('macroHelp.use'), disabled: !estimate, onPress: () => { if (estimate) onUse(estimate, estimate.aim); } }}
        footer={<T v="footnote" color="muted" center>{t('macroHelp.disclaimer')}</T>}>
        <View style={{ gap: space(3) }}>
          <StepGroup label={`${t('macroHelp.dinnerSize')} · ${t('macroHelp.optional')}`}>
            <Segmented<string> label={t('macroHelp.dinnerSize')} value={String(share)} onChange={(v) => setShare(Number(v) as DinnerShare)}
              options={DINNER_SHARES.map((s) => ({ value: String(s), label: `${Math.round(s * 100)}${locale === 'fr' ? ' %' : '%'}` }))} />
            <Hint>{t('macroHelp.dinnerSizeHint')}</Hint>
          </StepGroup>
          <StepGroup label={`${t('macroHelp.extras')} · ${t('macroHelp.optional')}`} style={{ marginTop: space(5) }}>
            <Segmented<'rarely' | 'often'> label={t('macroHelp.extras')} value={extras ? 'often' : 'rarely'}
              onChange={(v) => setExtras(v === 'often')}
              options={[{ value: 'rarely', label: t('macroHelp.extrasRarely') }, { value: 'often', label: t('macroHelp.extrasOften') }]} />
            <Hint>{extras && estimate ? t('macroHelp.extrasOn', { kcal: estimate.extrasKcal }) : t('macroHelp.extrasOff')}</Hint>
          </StepGroup>
        </View>
      </Step>
    );
  }

  return (
    <Step key={page} back={onBack} progress={progress} title={t('macroHelp.title')} subtitle={t('macroHelp.subtitle')}
      action={{ onPress: onNext, disabled: !aboutDone }}>
      <View style={{ gap: space(3) }}>
        <View style={{ flexDirection: 'row', gap: space(4), padding: space(5), borderRadius: radius.xl, backgroundColor: c['sage-soft'] }}>
          <Icon name="shield" size={20} color={c['sage-strong']} />
          <View style={{ flex: 1, gap: 2 }}>
            <T weight="600" color="sage-strong">{t('macroHelp.privacyTitle')}</T>
            <T v="callout" color="ink-2">{t('macroHelp.privacy')}</T>
          </View>
        </View>
        <StepGroup label={t('macroHelp.about')} style={{ marginTop: space(5) }}>
          <Segmented<Sex | ''> label={t('macroHelp.sex')} value={sex ?? ''} onChange={(v) => setSex(v || null)} options={[
            { value: 'female', label: t('macroHelp.female') },
            { value: 'male', label: t('macroHelp.male') },
          ]} />
          <Card style={{ paddingVertical: space(2) }}>
            <StepperRow label={t('macroHelp.age')} unit={t('macroHelp.years')} value={age} onChange={setAge}
              min={BODY_LIMITS.age.min} max={BODY_LIMITS.age.max} error={ageError} />
            <StepperRow label={t('macroHelp.height')} unit={imperial ? undefined : 'cm'} value={height} onChange={setHeight}
              min={lim.height.min} max={lim.height.max} error={heightError}
              format={imperial ? (v) => `${Math.floor(v / 12)}′ ${v % 12}″` : undefined} />
            <StepperRow label={t('macroHelp.weight')} unit={imperial ? 'lb' : 'kg'} value={weight} onChange={setWeight}
              min={lim.weight.min} max={lim.weight.max} error={weightError} />
          </Card>
        </StepGroup>
      </View>
    </Step>
  );
}
