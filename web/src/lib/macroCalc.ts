// The macro calculator's questions and answers (Goals > "Not sure what you
// need?"), shared by both apps' MacroHelper: one question per screen, Sex →
// Age → Height → Weight → Activity → Goal → Dinner size → Dessert or starter →
// result. The maths is
// logic/macroEstimate.ts; this holds what's typed, in the unit it's typed in,
// and the words each question and answer shows. Platform-free.
import { useState } from 'react';
import {
  ACTIVITIES, AIMS, BODY_LIMITS, bmi, cmFromIn, DEFAULT_AGE, DEFAULT_BUILD, DEFAULT_DINNER_SIZE, DINNER_SIZES, dinnerEstimate, fieldIssue,
  inFromCm, isUnderweight, kgFromLb, lbFromKg, SEXES, weightIssue,
  type Activity, type Aim, type DinnerEstimate, type DinnerSize, type Sex,
} from '@logic/macroEstimate.ts';
import { useI18n } from '@platform/i18n';
import type { IconName } from '../components/iconPaths.ts';

export const CALC_STEPS = ['sex', 'age', 'height', 'weight', 'activity', 'goal', 'size', 'extras', 'result'] as const;
export type CalcStep = (typeof CALC_STEPS)[number];
export type NumberStep = 'age' | 'height' | 'weight';
export type ChoiceStep = 'sex' | 'activity' | 'goal' | 'size' | 'extras';
/** The optional questions: Skip keeps the usual answer. */
export const isOptionalStep = (s: CalcStep) => s === 'size' || s === 'extras';
export const isNumberStep = (s: CalcStep): s is NumberStep => s === 'age' || s === 'height' || s === 'weight';

/** Six dots for the six questions; the optional dinner size, dessert and the result stay on the last. */
export const CALC_DOTS = 6;
export const dotIndex = (step: number) => Math.min(step, CALC_DOTS - 1);

/** How big dinner is, without the dessert or starter (its own question). */
type Size = Exclude<DinnerSize, 'extras'>;
const SIZES: Size[] = ['light', 'usual', 'main'];
const EXTRAS = ['no', 'yes'] as const;

const ICONS: {
  sex: Record<Sex, IconName>; activity: Record<Activity, IconName>; goal: Record<Aim, IconName>; size: Record<Size, IconName>; extras: Record<(typeof EXTRAS)[number], IconName>;
} = {
  sex: { female: 'female', male: 'male', unsaid: 'dots' },
  activity: { sedentary: 'sofa', light: 'walk', active: 'run', very: 'dumbbell' },
  goal: { lean: 'flame', maintain: 'target', build: 'dumbbell' },
  size: { light: 'dayQuarter', usual: 'dayThird', main: 'dayHalf' },
  extras: { no: 'utensils', yes: 'cake' },
};

export interface CalcChoice {
  value: string;
  label: string;
  meta?: string;
  icon: IconName;
  disabled?: boolean;
}

/** One number of a number question: ft and in are two. `digits` caps what can be typed. */
export interface CalcPart {
  value: number;
  digits: number;
  unit: string;
  label: string;
}

export type HeightUnit = 'cm' | 'ftin';
export type WeightUnit = 'kg' | 'lb';

/** Feet and inches as 5′ 7″. */
const formatFtIn = (inches: number) => `${Math.floor(inches / 12)}′ ${inches % 12}″`;

/** What's typed, kept in each unit's own numbers so switching unit and back gives the same value. */
interface Typed { age: number; cm: number; ft: number; inch: number; kg: number; lb: number }

function typedBuild(sex: Sex): Omit<Typed, 'age'> {
  const { heightCm, weightKg } = DEFAULT_BUILD[sex];
  const inches = inFromCm(heightCm);
  return { cm: heightCm, ft: Math.floor(inches / 12), inch: inches % 12, kg: weightKg, lb: lbFromKg(weightKg) };
}

/**
 * Nothing is picked before it's answered: the goal, the dinner size and the
 * dessert start empty (Skip on the optional two keeps the usual answer).
 */
export function useMacroCalc({ imperial }: { imperial: boolean }) {
  const { t, locale } = useI18n();
  const [sex, setSexState] = useState<Sex | null>(null);
  const [typed, setTyped] = useState<Typed>(() => ({ age: DEFAULT_AGE, ...typedBuild('unsaid') }));
  const [heightUnit, setHeightUnitState] = useState<HeightUnit>(imperial ? 'ftin' : 'cm');
  const [weightUnit, setWeightUnitState] = useState<WeightUnit>(imperial ? 'lb' : 'kg');
  // Once the height or weight has been answered, a change of sex no longer resets them.
  const [built, setBuilt] = useState(false);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [aim, setAim] = useState<Aim | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [extras, setExtras] = useState<boolean | null>(null);

  const heightCm = heightUnit === 'cm' ? typed.cm : cmFromIn(typed.ft * 12 + (Number.isFinite(typed.inch) ? typed.inch : 0));
  const weightKg = weightUnit === 'kg' ? typed.kg : kgFromLb(typed.lb);
  const under = isUnderweight(heightCm, weightKg);
  const shownAim: Aim | null = under && aim === 'lean' ? 'maintain' : aim;
  const unitText = (u: keyof typeof unitKeys) => t(unitKeys[u]);

  const setSex = (s: Sex) => {
    setSexState(s);
    if (!built) setTyped((v) => ({ ...v, ...typedBuild(s) }));
  };
  const setHeightUnit = (u: HeightUnit) => {
    if (u === heightUnit) return;
    if (Number.isFinite(heightCm)) {
      const inches = inFromCm(heightCm);
      setTyped((v) => (u === 'cm' ? { ...v, cm: Math.round(heightCm) } : { ...v, ft: Math.floor(inches / 12), inch: inches % 12 }));
    }
    setHeightUnitState(u);
  };
  const setWeightUnit = (u: WeightUnit) => {
    if (u === weightUnit) return;
    if (Number.isFinite(weightKg)) setTyped((v) => (u === 'kg' ? { ...v, kg: Math.round(weightKg) } : { ...v, lb: lbFromKg(weightKg) }));
    setWeightUnitState(u);
  };

  /** The numbers a number question shows, and what typing one changes. */
  const parts = (step: NumberStep): { parts: CalcPart[]; set: (i: number, v: number) => void } => {
    if (step === 'age') {
      return { parts: [{ value: typed.age, digits: 3, unit: t('macroHelp.years'), label: t('macroHelp.ageTitle') }], set: (_, age) => setTyped((v) => ({ ...v, age })) };
    }
    if (step === 'height') {
      if (heightUnit === 'cm') {
        return { parts: [{ value: typed.cm, digits: 3, unit: unitText('cm'), label: t('macroHelp.heightTitle') }], set: (_, cm) => setTyped((v) => ({ ...v, cm })) };
      }
      return {
        parts: [
          { value: typed.ft, digits: 1, unit: unitText('ft'), label: t('macroHelp.heightTitle') },
          { value: typed.inch, digits: 2, unit: unitText('in'), label: t('macroHelp.heightTitle') },
        ],
        set: (i, n) => setTyped((v) => (i === 0 ? { ...v, ft: n } : { ...v, inch: n })),
      };
    }
    return weightUnit === 'kg'
      ? { parts: [{ value: typed.kg, digits: 3, unit: unitText('kg'), label: t('macroHelp.weightTitle') }], set: (_, kg) => setTyped((v) => ({ ...v, kg })) }
      : { parts: [{ value: typed.lb, digits: 3, unit: unitText('lb'), label: t('macroHelp.weightTitle') }], set: (_, lb) => setTyped((v) => ({ ...v, lb })) };
  };

  /** Why a number question's answer can't be used yet, in words; null when it can. */
  const issue = (step: NumberStep): string | null => {
    const between = (min: number | string, max: number | string, unit: string) => t('macroHelp.between', { min, max, unit });
    if (step === 'age') {
      const i = fieldIssue('age', typed.age);
      return !i ? null : i === 'minor' ? t('macroHelp.minor') : between(BODY_LIMITS.age.min, BODY_LIMITS.age.max, t('macroHelp.years'));
    }
    if (step === 'height') {
      if (!fieldIssue('heightCm', heightCm)) return null;
      const { min, max } = BODY_LIMITS.heightCm;
      return heightUnit === 'cm' ? between(min, max, unitText('cm')) : between(formatFtIn(inFromCm(min)), formatFtIn(inFromCm(max)), '');
    }
    const i = weightIssue(heightCm, weightKg);
    if (!i) return null;
    if (i === 'bmi') return t('macroHelp.bmi', { bmi: Math.round(bmi(heightCm, weightKg)) });
    const { min, max } = BODY_LIMITS.weightKg;
    return weightUnit === 'kg' ? between(min, max, unitText('kg')) : between(lbFromKg(min), lbFromKg(max), unitText('lb'));
  };

  const sexLabel = (s: Sex, short = false) => (s === 'unsaid' ? t(short ? 'macroHelp.unsaidShort' : 'macroHelp.unsaid') : t(`macroHelp.${s}`));
  const heightText = heightUnit === 'cm' ? `${typed.cm} ${unitText('cm')}` : formatFtIn(inFromCm(heightCm));
  const weightText = `${weightUnit === 'kg' ? typed.kg : typed.lb} ${unitText(weightUnit)}`;

  /** The answer a step shows as a pill once it's behind. */
  const answerText = (step: CalcStep): string | null => {
    switch (step) {
      case 'sex': return sex && sexLabel(sex, true);
      case 'age': return t('macroHelp.ageValue', { n: typed.age });
      case 'height': return heightText;
      case 'weight': return weightText;
      case 'activity': return activity && t(`macroHelp.activities.${activity}`);
      case 'goal': return shownAim && t(`macroHelp.aims.${shownAim}`);
      case 'size': return size && t(`macroHelp.sizes.${size}`);
      case 'extras': return extras === null ? null : t(`macroHelp.extras.${extras ? 'yes' : 'no'}`);
      default: return null;
    }
  };

  const choices = (step: ChoiceStep): { selected: string | null; options: CalcChoice[]; pick: (v: string) => void } => {
    switch (step) {
      case 'sex':
        return { selected: sex, pick: (v) => setSex(v as Sex), options: SEXES.map((s) => ({ value: s, label: sexLabel(s), icon: ICONS.sex[s] })) };
      case 'activity':
        return {
          selected: activity, pick: (v) => setActivity(v as Activity),
          options: ACTIVITIES.map((a) => ({ value: a, label: t(`macroHelp.activities.${a}`), meta: t(`macroHelp.activityMeta.${a}`), icon: ICONS.activity[a] })),
        };
      case 'goal':
        // Under a BMI of 18.5, losing isn't offered (the estimate maintains instead).
        return {
          selected: shownAim, pick: (v) => setAim(v as Aim),
          options: AIMS.map((a) => ({
            value: a, label: t(`macroHelp.aims.${a}`), icon: ICONS.goal[a],
            meta: under && a === 'lean' ? t('macroHelp.underweight') : t(`macroHelp.aimHint.${a}`), disabled: under && a === 'lean',
          })),
        };
      case 'size':
        return {
          selected: size, pick: (v) => setSize(v as Size),
          options: SIZES.map((s) => ({ value: s, label: t(`macroHelp.sizes.${s}`), meta: t(`macroHelp.sizeMeta.${s}`), icon: ICONS.size[s] })),
        };
      case 'extras':
        return {
          selected: extras === null ? null : extras ? 'yes' : 'no', pick: (v) => setExtras(v === 'yes'),
          options: EXTRAS.map((e) => ({ value: e, label: t(`macroHelp.extras.${e}`), meta: t(`macroHelp.extrasMeta.${e}`), icon: ICONS.extras[e] })),
        };
    }
  };

  const valid = {
    sex: !!sex, age: !issue('age'), height: !issue('height'), weight: !issue('weight'), activity: !!activity, goal: !!aim, size: true, extras: true, result: true,
  } satisfies Record<CalcStep, boolean>;
  /** The first question without a usable answer: a later one can't be shown before it. */
  const firstGap = CALC_STEPS.findIndex((s) => !valid[s]);
  const reachable = (step: number) => (firstGap < 0 ? step : Math.min(step, firstGap));

  const estimate: DinnerEstimate | null = sex && activity && shownAim && firstGap < 0
    ? dinnerEstimate({
      heightCm, weightKg, age: typed.age, sex, activity, aim: shownAim,
      dinnerShare: DINNER_SIZES[size ?? DEFAULT_DINNER_SIZE].dinnerShare, extras: !!extras,
    })
    : null;

  const formatNumber = (n: number) => n.toLocaleString(locale);
  const percent = (share: number) => `${Math.round(share * 100)}${locale === 'fr' ? ' %' : '%'}`;
  /** "Female · 34 · 170 cm · 62 kg · Lightly active", under the result. */
  const inputsLine = [sex && sexLabel(sex, true), typed.age, heightText, weightText, activity && t(`macroHelp.activities.${activity}`)]
    .filter(Boolean).join(' · ');

  return {
    sex, heightUnit, split, weightUnit, setHeightUnit, setWeightUnit, markBuilt: () => setBuilt(true),
    parts, issue, choices, answerText, reachable, estimate, inputsLine, formatNumber, percent,
  };
}

/** The result's four macro cards: the estimate's protein, carbs and fat (at most) and fibre (at least). */
function split(e: DinnerEstimate): { key: 'protein' | 'carbs' | 'fat' | 'fibre'; grams: number }[] {
  return [{ key: 'protein', grams: e.protein }, { key: 'carbs', grams: e.carbs }, { key: 'fat', grams: e.fat }, { key: 'fibre', grams: e.fibre }];
}

const unitKeys = {
  cm: 'macroHelp.units.cm', ftin: 'macroHelp.units.ftin', ft: 'macroHelp.units.ft', in: 'macroHelp.units.in', kg: 'macroHelp.units.kg', lb: 'macroHelp.units.lb',
} as const;
