// Goals > "Not sure what you need?" (the web app's MacroHelper.tsx): the macro
// calculator, one question per screen (design/HANDOFF-redesign.md 1.5): Sex →
// Age → Height → Weight → Activity → Goal → Dinner size (optional) → the
// dinner target. The answers and their words live in @web/lib/macroCalc.ts,
// the maths in logic/macroEstimate.ts. Nothing typed here is saved or sent:
// it lives in this component's state and is gone when the calculator closes.
// The targets (calories, protein, and carbs, fat and fibre to switch on) and
// the aim go back to Goals, on "Set my goals".
import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion, SlideInLeft, SlideInRight, useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getLocales } from 'expo-localization';
import type { Aim, DinnerEstimate } from '@logic/macroEstimate.ts';
import { useI18n } from '@platform/i18n';
import { MACRO_ICONS } from '@web/lib/goals.ts';
import {
  CALC_DOTS, CALC_STEPS, dotIndex, isNumberStep, useMacroCalc, type CalcChoice, type CalcPart, type CalcStep,
} from '@web/lib/macroCalc.ts';
import { Button, Icon, IconButton, Press, Segmented, T } from '@/components/ui.tsx';
import { radius, space, touch, useTheme, type Colors } from '@/theme/index.tsx';
import { SkipButton } from './Step.tsx';

/** Feet and pounds where people measure in them, from the phone's region. */
const usesImperial = () => /^en-(US|LR)$|^my\b/i.test(getLocales()[0]?.languageTag ?? '');

const SLIDE_MS = 240;

/** Six dots; the current one is a pill. */
function Dots({ index }: { index: number }) {
  const { c } = useTheme();
  const { t } = useI18n();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={t('macroHelp.progress', { n: index + 1, total: CALC_DOTS })}
      accessibilityValue={{ min: 1, max: CALC_DOTS, now: index + 1 }} style={{ flexDirection: 'row', gap: 5 }}>
      {Array.from({ length: CALC_DOTS }, (_, i) => (
        <View key={i} style={{ width: i === index ? 22 : 7, height: 7, borderRadius: 4, backgroundColor: i <= index ? c.accent : c['line-strong'] }} />
      ))}
    </View>
  );
}

/** Big cards, two a row: a tap answers and moves on. */
function ChoiceCards({ label, options, selected, onPick }: {
  label: string; options: CalcChoice[]; selected: string | null; onPick: (v: string) => void;
}) {
  const { c, shadow } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(4), marginTop: space(8) }}>
      {options.map((o) => {
        const on = o.value === selected;
        return (
          <Press key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: o.disabled }}
            accessibilityLabel={o.meta ? `${o.label}, ${o.meta}` : o.label}
            onPress={() => { if (!o.disabled) onPick(o.value); }}
            style={{
              flexBasis: '47%', flexGrow: 1, minHeight: 150, padding: space(6), paddingVertical: 18, gap: space(5),
              borderRadius: 22, borderWidth: 2, borderColor: on ? c.accent : 'transparent',
              backgroundColor: on ? c['accent-wash'] : c.surface, boxShadow: shadow.card, opacity: o.disabled ? 0.55 : 1,
            }}>
            <View style={{ width: 52, height: 52, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : c['accent-soft'] }}>
              <Icon name={o.icon} size={28} color={on ? c['on-accent'] : c['accent-text']} />
            </View>
            <View style={{ marginTop: 'auto' }}>
              <T v="headline">{o.label}</T>
              {o.meta && <T v="callout" color="muted">{o.meta}</T>}
            </View>
          </Press>
        );
      })}
    </View>
  );
}

/** One huge number (or feet and inches), selected on arrival so typing replaces it. */
function BigNumber({ parts, onChange, onEnter }: {
  parts: CalcPart[]; onChange: (i: number, v: number) => void; onEnter: () => void;
}) {
  const { c } = useTheme();
  const [drafts, setDrafts] = useState(() => parts.map((p) => (Number.isFinite(p.value) ? String(p.value) : '')));
  const fields = useRef<(ComponentRef<typeof TextInput> | null)[]>([]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space(4) }}>
      {parts.map((p, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'baseline', gap: space(3) }}>
          <TextInput ref={(el) => { fields.current[i] = el; }} value={drafts[i]} autoFocus={i === 0} selectTextOnFocus
            keyboardType="number-pad" returnKeyType="next" maxLength={p.digits} accessibilityLabel={`${p.label} (${p.unit})`}
            selectionColor={c.accent} onSubmitEditing={onEnter} submitBehavior="submit"
            onChangeText={(text) => {
              const v = text.replace(/\D/g, '').slice(0, p.digits);
              setDrafts((d) => d.map((x, j) => (j === i ? v : x)));
              onChange(i, v === '' ? Number.NaN : Number(v));
              // Feet are one digit: then on to the inches.
              if (v.length === p.digits) fields.current[i + 1]?.focus();
            }}
            style={{
              minWidth: 56, padding: 0, fontSize: 84, lineHeight: 92, fontWeight: '700', letterSpacing: -3,
              color: c.ink, textAlign: 'center', fontVariant: ['tabular-nums'],
            }} />
          <T style={{ fontSize: 24, lineHeight: 30, fontWeight: '600' }} color="muted">{p.unit}</T>
        </View>
      ))}
    </View>
  );
}

/** The result's ring: dinner's share of the day. */
function Ring({ share, kcal }: { share: number; kcal: string }) {
  const { c } = useTheme();
  const { t } = useI18n();
  const r = 89;
  const around = 2 * Math.PI * r;
  return (
    <View style={{ width: 196, height: 196, marginTop: space(3) }}>
      <Svg width={196} height={196} viewBox="0 0 196 196" accessible={false}>
        <Circle cx={98} cy={98} r={r} fill="none" stroke={c['accent-soft']} strokeWidth={14} />
        <Circle cx={98} cy={98} r={r} fill="none" stroke={c.accent} strokeWidth={14} strokeLinecap="round"
          strokeDasharray={`${share * around} ${around}`} transform="rotate(-90 98 98)" />
      </Svg>
      <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="bolt" size={22} strokeWidth={2.2} color={c.accent} />
        <T style={{ marginTop: 2, fontSize: 46, lineHeight: 50, fontWeight: '700', letterSpacing: -1.4, fontVariant: ['tabular-nums'] }}>{kcal}</T>
        <T color="muted" weight="600" style={{ fontSize: 13.5, lineHeight: 18 }}>{t('macroHelp.perDinner')}</T>
      </View>
    </View>
  );
}

const macroTile = (c: Colors) => ({
  protein: { bg: c['iris-soft'], fg: c['iris-strong'] },
  carbs: { bg: c['amber-soft'], fg: c.amber },
  fat: { bg: c['blue-soft'], fg: c.blue },
  fibre: { bg: c['sage-soft'], fg: c['sage-strong'] },
});

export function MacroHelper({ page, initialAim, onPage, onClose, onUse }: {
  /** The question shown, from 1 (sex) to 8 (the result). */
  page: number;
  /** The aim saved on Goals, to start from. */
  initialAim: Aim;
  /** Go to another question (1-based). */
  onPage: (page: number) => void;
  onClose: () => void;
  onUse: (e: DinnerEstimate, aim: Aim) => void;
}) {
  const { t } = useI18n();
  const { c, shadow } = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const [imperial] = useState(usesImperial);
  const calc = useMacroCalc({ initialAim, imperial });
  const index = calc.reachable(Math.max(0, page - 1));
  const step: CalcStep = CALC_STEPS[index];
  // Forward slides in from the right, back from the left; with reduced motion, a crossfade.
  const [shown, setShown] = useState({ index, back: false });
  if (shown.index !== index) setShown({ index, back: index < shown.index });
  const entering = still
    ? FadeIn.duration(SLIDE_MS).reduceMotion(ReduceMotion.Never)
    : (shown.back ? SlideInLeft : SlideInRight).duration(SLIDE_MS);
  const [tried, setTried] = useState(-1);
  const go = (i: number) => { if (i !== index) onPage(i + 1); };

  const next = () => {
    if (isNumberStep(step) && calc.issue(step)) {
      setTried(index);
      return;
    }
    if (step === 'height' || step === 'weight') calc.markBuilt();
    go(index + 1);
  };

  const title = (text: string, sub?: string) => (
    <>
      <T accessibilityRole="header" style={{ marginTop: space(8), fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.6 }}>{text}</T>
      {sub && <T v="callout" color="muted" style={{ marginTop: space(2) }}>{sub}</T>}
    </>
  );

  let body;
  let foot = null;
  if (isNumberStep(step)) {
    const { parts, set } = calc.parts(step);
    const issue = tried === index ? calc.issue(step) : null;
    const unit = step === 'height' ? calc.heightUnit : step === 'weight' ? calc.weightUnit : null;
    body = (
      <>
        {title(t(`macroHelp.${step}Title`))}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space(8), paddingVertical: space(8) }}>
          <BigNumber key={`${step}-${unit}`} parts={parts} onChange={set} onEnter={next} />
          {step === 'height' && (
            <View style={{ width: 150 }}>
              <Segmented label={t('macroHelp.unitLabel')} value={calc.heightUnit} onChange={calc.setHeightUnit}
                options={(['cm', 'ftin'] as const).map((u) => ({ value: u, label: t(`macroHelp.units.${u}`) }))} />
            </View>
          )}
          {step === 'weight' && (
            <View style={{ width: 150 }}>
              <Segmented label={t('macroHelp.unitLabel')} value={calc.weightUnit} onChange={calc.setWeightUnit}
                options={(['kg', 'lb'] as const).map((u) => ({ value: u, label: t(`macroHelp.units.${u}`) }))} />
            </View>
          )}
          <View style={{ minHeight: 38, maxWidth: 320 }} accessibilityLiveRegion="polite">
            {issue && <T v="callout" color="muted" center accessibilityRole="text">{issue}</T>}
          </View>
        </View>
      </>
    );
    foot = <Button block onPress={next}>{t('app.next')}</Button>;
  } else if (step === 'result') {
    const est = calc.estimate;
    if (est) {
      const tile = macroTile(c);
      body = (
        <View style={{ alignItems: 'center', paddingTop: space(3) }}>
          <T v="label" color="muted">{t('macroHelp.resultTitle')}</T>
          <Ring share={est.dinnerShare} kcal={calc.formatNumber(est.kcal)} />
          <T v="callout" color="muted" center style={{ marginTop: space(2) }}>
            {t('macroHelp.dayShare', { share: calc.percent(est.dinnerShare), kcal: calc.formatNumber(est.dayKcal), aim: t(`macroHelp.aims.${est.aim}`) })}
          </T>
          {calc.sex === 'unsaid' && <T v="footnote" color="muted" center style={{ marginTop: space(1) }}>{t('macroHelp.unsaidNote')}</T>}
          {est.extrasKcal > 0 && <T v="footnote" color="muted" center style={{ marginTop: space(1) }}>{t('macroHelp.extrasOn', { kcal: est.extrasKcal })}</T>}
          <View style={{ flexDirection: 'row', gap: space(3), alignSelf: 'stretch', marginTop: space(5) }}>
            {calc.split(est).map((m) => (
              <View key={m.key} accessible accessibilityLabel={`${t(`goals.${m.key}`)} ${m.grams} ${t('goals.gramsUnit')}`}
                style={{ flex: 1, alignItems: 'center', gap: space(1), paddingVertical: space(4), paddingHorizontal: 6, borderRadius: radius.xl, backgroundColor: c.surface, boxShadow: shadow.card }}>
                <View style={{ width: 34, height: 34, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: tile[m.key].bg }}>
                  <Icon name={MACRO_ICONS[m.key]} size={19} strokeWidth={2.1} color={tile[m.key].fg} />
                </View>
                <T numberOfLines={1} style={{ marginTop: 2, fontSize: 18, lineHeight: 22, fontWeight: '700' }}>{`${m.grams} ${t('goals.gramsUnit')}`}</T>
                <T color="muted" weight="600" style={{ fontSize: 12, lineHeight: 16 }}>{t(`goals.${m.key}`)}</T>
              </View>
            ))}
          </View>
          <View style={{
            alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: space(4), marginTop: space(4),
            paddingLeft: space(6), paddingRight: space(3), borderRadius: radius.md, backgroundColor: c.sunken,
          }}>
            <T v="callout" color="muted" style={{ flex: 1, paddingVertical: 11 }}>{calc.inputsLine}</T>
            <Press onPress={() => go(0)} style={{ minHeight: touch, justifyContent: 'center', paddingHorizontal: space(3) }}>
              <T v="callout" color="accent-text" weight="600">{t('macroHelp.edit')}</T>
            </Press>
          </View>
        </View>
      );
      foot = (
        <>
          <Button block onPress={() => onUse(est, est.aim)}>{t('macroHelp.use')}</Button>
          <T v="footnote" color="muted" center style={{ marginTop: space(2) }}>{t('macroHelp.disclaimer')}</T>
        </>
      );
    }
  } else {
    const ch = calc.choices(step);
    const text = {
      sex: [t('macroHelp.sexTitle'), t('macroHelp.privacy')],
      activity: [t('macroHelp.activity'), t('macroHelp.activitySub')],
      goal: [t('macroHelp.goal'), undefined],
      size: [t('macroHelp.sizeTitle'), t('macroHelp.sizeSub')],
    }[step];
    body = (
      <>
        {title(text[0]!, text[1])}
        <ChoiceCards label={text[0]!} options={ch.options} selected={ch.selected} onPick={(v) => { ch.pick(v); go(index + 1); }} />
      </>
    );
  }

  const answers = step === 'result' ? [] : CALC_STEPS.slice(0, index);
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.paper }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingTop: insets.top + space(4), paddingHorizontal: space(7) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: touch, marginHorizontal: -space(2) }}>
          <IconButton name="x" filled label={t('app.close')} color={c.ink} onPress={onClose} />
          <Dots index={dotIndex(index)} />
          {step === 'size' ? <SkipButton onPress={() => go(index + 1)} /> : <View style={{ width: touch }} />}
        </View>
        {answers.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginTop: space(2) }}>
            {answers.map((s, i) => {
              const answer = calc.answerText(s);
              return answer && (
                <Press key={s} onPress={() => go(i)} accessibilityLabel={t('macroHelp.change', { answer })}
                  style={{ height: 32, justifyContent: 'center', paddingHorizontal: space(5), borderRadius: radius.chip, backgroundColor: c.sunken }}>
                  <T v="callout" weight="500">{answer}</T>
                </Press>
              );
            })}
          </View>
        )}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space(7), paddingBottom: space(5) }}>
        <Animated.View key={index} entering={entering} style={{ flex: 1 }}>{body}</Animated.View>
      </ScrollView>
      {foot && <View style={{ paddingHorizontal: space(7), paddingTop: space(4), paddingBottom: insets.bottom + space(5) }}>{foot}</View>}
    </KeyboardAvoidingView>
  );
}
