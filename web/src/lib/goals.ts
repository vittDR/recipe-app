// The dinner goals as the Goals step shows them: each macro's column, icon,
// range and default (platform-free, shared with the native app).
import { dinnerLimits, type DinnerEstimate } from '@logic/macroEstimate.ts';
import { DEFAULT_DINNER } from '@logic/portions.ts';
import type { IconName } from '../components/iconPaths.ts';
import type { MessageKey } from '../i18n/core.ts';
import type { MemberGoals } from './types.ts';

export type Macro = 'kcal' | 'protein' | 'carbs' | 'fat' | 'fibre';
export const MACRO_COLUMN = {
  kcal: 'dinner_kcal', protein: 'dinner_protein_g', carbs: 'dinner_carbs_g', fat: 'dinner_fat_g', fibre: 'dinner_fibre_g',
} as const satisfies Record<Macro, keyof MemberGoals>;

/** Each macro's icon: protein is a dumbbell, not meat, so it fits every diet. */
export const MACRO_ICONS: Record<Macro, IconName> = { kcal: 'flame', protein: 'dumbbell', carbs: 'wheat', fat: 'drop', fibre: 'leaf' };

/** Carbs, fat and fibre start from the recommended amounts for a standard dinner (EFSA, ANSES: logic/macroEstimate.ts). */
const LIMITS = dinnerLimits(DEFAULT_DINNER.kcal);

export const MACROS: { key: Macro; label: MessageKey; unit: MessageKey; min: number; max: number; step: number; value: number; on: boolean }[] = [
  { key: 'kcal', label: 'goals.kcal', unit: 'goals.kcalUnit', min: 300, max: 2000, step: 25, value: DEFAULT_DINNER.kcal, on: true },
  { key: 'protein', label: 'goals.protein', unit: 'goals.gramsUnit', min: 10, max: 150, step: 5, value: DEFAULT_DINNER.proteinG, on: true },
  { key: 'carbs', label: 'goals.carbs', unit: 'goals.gramsUnit', min: 5, max: 250, step: 5, value: LIMITS.carbs, on: false },
  { key: 'fat', label: 'goals.fat', unit: 'goals.gramsUnit', min: 5, max: 120, step: 5, value: LIMITS.fat, on: false },
  { key: 'fibre', label: 'goals.fibre', unit: 'goals.gramsUnit', min: 1, max: 50, step: 1, value: LIMITS.fibre, on: false },
];

export type MacroState = Record<Macro, { on: boolean; value: number }>;

/**
 * The goals as saved. One that's off starts from its default; carbs, fat and
 * fibre from the recommended amounts for the saved calorie goal, so switching
 * one on after the helper picks up what it worked out.
 */
export function initialMacros(goals: MemberGoals | null): MacroState {
  const limits: Partial<Record<Macro, number>> = goals?.dinner_kcal ? dinnerLimits(goals.dinner_kcal) : {};
  return Object.fromEntries(MACROS.map((m) => {
    if (!goals) return [m.key, { on: m.on, value: m.value }];
    const saved = goals[MACRO_COLUMN[m.key]];
    return [m.key, { on: saved != null, value: saved ?? limits[m.key] ?? m.value }];
  })) as MacroState;
}

/**
 * The helper's estimate (logic/macroEstimate.ts) on the goals: calories and
 * protein switched on with its numbers; carbs, fat and fibre get its numbers
 * but stay on or off as they were (off by default), so switching one on
 * afterwards starts from what it worked out.
 */
export function withEstimate(state: MacroState, e: DinnerEstimate): MacroState {
  return {
    ...state,
    kcal: { on: true, value: e.kcal },
    protein: { on: true, value: e.protein },
    carbs: { on: state.carbs.on, value: e.carbs },
    fat: { on: state.fat.on, value: e.fat },
    fibre: { on: state.fibre.on, value: e.fibre },
  };
}
