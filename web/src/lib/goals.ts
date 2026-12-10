// The dinner goals as the Goals step shows them: each macro's column, icon,
// range and default (platform-free, shared with the native app).
import { dinnerSplit, type DinnerEstimate } from '@logic/macroEstimate.ts';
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

export const MACROS: { key: Macro; label: MessageKey; unit: MessageKey; min: number; max: number; step: number; value: number; on: boolean }[] = [
  { key: 'kcal', label: 'goals.kcal', unit: 'goals.kcalUnit', min: 300, max: 2000, step: 25, value: DEFAULT_DINNER.kcal, on: true },
  { key: 'protein', label: 'goals.protein', unit: 'goals.gramsUnit', min: 10, max: 150, step: 5, value: DEFAULT_DINNER.proteinG, on: true },
  { key: 'carbs', label: 'goals.carbs', unit: 'goals.gramsUnit', min: 5, max: 250, step: 5, value: 80, on: false },
  { key: 'fat', label: 'goals.fat', unit: 'goals.gramsUnit', min: 5, max: 120, step: 5, value: 30, on: false },
  { key: 'fibre', label: 'goals.fibre', unit: 'goals.gramsUnit', min: 1, max: 50, step: 1, value: 10, on: false },
];

export type MacroState = Record<Macro, { on: boolean; value: number }>;

export function initialMacros(goals: MemberGoals | null): MacroState {
  return Object.fromEntries(MACROS.map((m) => {
    if (!goals) return [m.key, { on: m.on, value: m.value }];
    const saved = goals[MACRO_COLUMN[m.key]];
    return [m.key, { on: saved != null, value: saved ?? m.value }];
  })) as MacroState;
}

/**
 * The calculator's estimate as goals: all five on, kept inside each slider's range. Plates are
 * fitted to the carbs, fat and fibre targets part by part (logic/portions.ts planPlate: the
 * starch down to the carbs, the vegetables up to the fibre), so the expected split is a target
 * the planner works towards, not a cut-off that empties the deck.
 */
export function goalsFromEstimate(state: MacroState, est: Pick<DinnerEstimate, 'kcal' | 'protein'>): MacroState {
  const split = dinnerSplit(est.kcal, est.protein);
  const grams: Record<Macro, number> = { kcal: est.kcal, protein: est.protein, carbs: split.carbs, fat: split.fat, fibre: split.fibre };
  const next = { ...state };
  for (const m of MACROS) next[m.key] = { on: true, value: Math.min(m.max, Math.max(m.min, grams[m.key])) };
  return next;
}
