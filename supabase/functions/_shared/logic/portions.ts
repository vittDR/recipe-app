import { PLATE_PARTS, type PartMacros, type PlatePart, type PlateParts } from './classify.ts';

// One pot, several plates. An eater with a calorie goal starts from one
// serving; one without says how many servings they eat (1 by default) and
// aims for that many standard dinners (DEFAULT_DINNER). When the recipe's
// parts are known (classify.ts plateParts), each part of their plate is then
// scaled on its own (planPlate): the protein up to their protein target, the
// starch base to their calories (and under their carbs), the vegetables never
// below a full serving and up to their fibre; the rest follows their servings.
// Without parts, a plate is the recipe's per-serving macros times their servings.
// A recipe "fits" an eater when their plate lands near their calorie target,
// carries enough protein and fibre (more is fine) and stays under their carbs
// and fat (less is fine). Each target is optional: switched off (null), it
// doesn't count. A recipe whose carbs, fat or fibre aren't known isn't held
// to those targets. Mirrors public.my_portion() in the SQL migrations.

/** Plate calories may be this far from target, either way. */
export const KCAL_TOLERANCE = 0.2;
/** Plate protein may fall this far short of target. */
export const PROTEIN_SHORTFALL = 0.15;
/** Plate fibre may fall this far short of target. */
export const FIBRE_SHORTFALL = 0.15;
/** Plate carbs and fat may go this far over target. */
export const CEILING_OVERSHOOT = 0.2;
export const DEFAULT_SERVINGS = 1;
/**
 * A standard dinner: what a plate aims for when its eater has no calorie (or
 * protein) goal, times their servings. The goals screen starts from the same
 * numbers. Only shapes the plate: "fits" reads the goals actually set.
 */
export const DEFAULT_DINNER = { kcal: 750, proteinG: 45 } as const;

/** Servings a plate starts from: a calorie goal sizes the plate by itself, so it starts from one. */
export function plateServings(e: Pick<EaterTargets, 'dinnerKcal' | 'servings'>): number {
  if (e.dinnerKcal && e.dinnerKcal > 0) return 1;
  return e.servings && e.servings > 0 ? e.servings : DEFAULT_SERVINGS;
}
/** How far each part may move, as a multiple of the eater's servings. */
export const PART_LIMITS: Record<PlatePart, [number, number]> = {
  protein: [1, 1.5],
  starch: [0.5, 1.5],
  veg: [1, 1.5],
  rest: [1, 1],
};
/** Part factors are rounded to this. */
export const FACTOR_STEP = 0.05;

/** How much of each part of the recipe's serving is on a plate (or in the pot): 1 = one serving. */
export type PartFactors = Record<PlatePart, number>;

export interface EaterTargets {
  userId: string;
  dinnerKcal: number | null;
  dinnerProteinG: number | null;
  /** At most this much, per dinner; null or absent = no target. */
  dinnerCarbsG?: number | null;
  dinnerFatG?: number | null;
  /** At least this much, per dinner; null or absent = no target. */
  dinnerFibreG?: number | null;
  /** Servings this eater has on their plate. Null means 1; ignored with a calorie goal (plateServings). */
  servings?: number | null;
}

/** A member_goals row as stored, as targets. */
export function targetsOf(userId: string, g: {
  dinner_kcal?: number | null; dinner_protein_g?: number | null; dinner_carbs_g?: number | null;
  dinner_fat_g?: number | null; dinner_fibre_g?: number | null; servings?: number | null;
} | null | undefined): EaterTargets {
  return {
    userId,
    dinnerKcal: g?.dinner_kcal ?? null,
    dinnerProteinG: g?.dinner_protein_g ?? null,
    dinnerCarbsG: g?.dinner_carbs_g ?? null,
    dinnerFatG: g?.dinner_fat_g ?? null,
    dinnerFibreG: g?.dinner_fibre_g ?? null,
    servings: g?.servings ?? null,
  };
}

export interface RecipeMacros {
  /** Macros per serving by part of the plate; null or absent = scale the plate as a whole. */
  parts?: PlateParts | null;
  kcalPerServing: number | null;
  proteinGPerServing: number | null;
  /** From the recipe's classification (classify.ts nutrition); null or absent = unknown. */
  carbsGPerServing?: number | null;
  fatGPerServing?: number | null;
  fibreGPerServing?: number | null;
}

/** A recipe's per-serving macros: calories and protein as stored, the rest from its classification. */
export function macrosOf(
  row: { kcal_per_serving: number | null; protein_g_per_serving: number | null },
  nutrition?: { carbs_g?: number | null; fat_g?: number | null; fiber_g?: number | null } | null,
  parts?: PlateParts | null,
): RecipeMacros {
  return {
    parts: parts ?? null,
    kcalPerServing: row.kcal_per_serving,
    proteinGPerServing: row.protein_g_per_serving,
    carbsGPerServing: nutrition?.carbs_g ?? null,
    fatGPerServing: nutrition?.fat_g ?? null,
    fibreGPerServing: nutrition?.fiber_g ?? null,
  };
}

export interface Plate {
  userId: string;
  kcal: number;
  proteinG: number;
  servings: number;
  /** How much of each part of a serving is on the plate. */
  factors: PartFactors;
  /** Relative calorie gap: (plate - target) / target. 0 when there is no target. */
  kcalGap: number;
  /** Relative protein gap: (plate - target) / target. 0 when there is no target. */
  proteinGap: number;
  /** Relative gaps for carbs, fat and fibre; 0 when there is no target or the recipe's value is unknown. */
  carbsGap: number;
  fatGap: number;
  fibreGap: number;
  fits: boolean;
}

export interface PotSplit {
  potServings: number;
  /** Each part summed over the plates: what goes in the pot, in servings of that part. */
  potFactors: PartFactors;
  plates: Plate[];
  fitsAll: boolean;
  /** 0..1, how well the recipe suits everyone eating (1 = spot on). */
  fitScore: number;
}

const gap = (value: number, target: number | null) => (target && target > 0 ? (value - target) / target : 0);
// Full marks inside the tolerance, falling to zero at three times it.
const within = (miss: number, tolerance: number) =>
  miss <= tolerance ? 1 : Math.max(0, 1 - (miss - tolerance) / (2 * tolerance));

const round = (x: number) => Math.round(Math.round(x / FACTOR_STEP) * FACTOR_STEP * 100) / 100;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const uniform = (servings: number): PartFactors => ({ protein: servings, starch: servings, veg: servings, rest: servings });

/** A plate's value of one macro: the stored per-serving value times servings, moved by each part's own factor. */
function plateValue(perServing: number, parts: PlateParts | null | undefined, f: PartFactors, servings: number, key: keyof PartMacros): number {
  if (!parts) return perServing * servings;
  return perServing * servings + PLATE_PARTS.reduce((sum, p) => sum + parts[p][key] * (f[p] - servings), 0);
}

/** How much of each part goes on this eater's plate (see the top of the file). */
export function planPlate(recipe: RecipeMacros, e: EaterTargets): PartFactors {
  const s = plateServings(e);
  // No goal: a standard dinner for their servings.
  const kcalTarget = e.dinnerKcal && e.dinnerKcal > 0 ? e.dinnerKcal : DEFAULT_DINNER.kcal * s;
  // No protein goal: a standard dinner's share of protein for those calories.
  const proteinTarget = e.dinnerProteinG && e.dinnerProteinG > 0 ? e.dinnerProteinG : (DEFAULT_DINNER.proteinG * kcalTarget) / DEFAULT_DINNER.kcal;
  const parts = recipe.parts;
  if (!parts) return uniform(s);
  const f = uniform(s);
  const lim = (p: PlatePart) => PART_LIMITS[p].map((x) => x * (p === 'veg' ? Math.max(s, 1) : s)) as [number, number];
  f.veg = lim('veg')[0];
  // Everything but one part, at the factors so far.
  const without = (p: PlatePart, key: keyof PartMacros) =>
    PLATE_PARTS.reduce((sum, q) => (q === p ? sum : sum + parts[q][key] * f[q]), 0);
  const solve = (p: PlatePart, key: keyof PartMacros, target: number) => (target - without(p, key)) / parts[p][key];
  if (parts.protein.protein_g > 0) f.protein = clamp(solve('protein', 'protein_g', proteinTarget), ...lim('protein'));
  if (e.dinnerFibreG && parts.veg.fiber_g > 0) f.veg = clamp(solve('veg', 'fiber_g', e.dinnerFibreG), ...lim('veg'));
  if (parts.starch.kcal > 0) {
    f.starch = clamp(solve('starch', 'kcal', kcalTarget), ...lim('starch'));
    if (e.dinnerCarbsG && parts.starch.carbs_g > 0 && without('starch', 'carbs_g') + parts.starch.carbs_g * f.starch > e.dinnerCarbsG) {
      f.starch = clamp(Math.min(f.starch, solve('starch', 'carbs_g', e.dinnerCarbsG)), ...lim('starch'));
    }
  }
  for (const p of PLATE_PARTS) f[p] = round(f[p]);
  return f;
}

export function splitPot(recipe: RecipeMacros, eaters: EaterTargets[]): PotSplit | null {
  const kcalPerServing = recipe.kcalPerServing ?? 0;
  if (kcalPerServing <= 0 || eaters.length === 0) return null;

  const plates = eaters.map((e): Plate => {
    const servings = plateServings(e);
    const factors = planPlate(recipe, e);
    const value = (perServing: number, key: keyof PartMacros) => plateValue(perServing, recipe.parts, factors, servings, key);
    const kcal = value(kcalPerServing, 'kcal');
    const proteinG = value(recipe.proteinGPerServing ?? 0, 'protein_g');
    const kcalGap = gap(kcal, e.dinnerKcal);
    const proteinGap = gap(proteinG, e.dinnerProteinG);
    const known = (perServing: number | null | undefined, key: keyof PartMacros, target: number | null | undefined) =>
      perServing == null ? 0 : gap(value(perServing, key), target ?? null);
    const carbsGap = known(recipe.carbsGPerServing, 'carbs_g', e.dinnerCarbsG);
    const fatGap = known(recipe.fatGPerServing, 'fat_g', e.dinnerFatG);
    const fibreGap = known(recipe.fibreGPerServing, 'fiber_g', e.dinnerFibreG);
    return {
      userId: e.userId, kcal, proteinG, servings, factors, kcalGap, proteinGap, carbsGap, fatGap, fibreGap,
      fits: Math.abs(kcalGap) <= KCAL_TOLERANCE && -proteinGap <= PROTEIN_SHORTFALL
        && carbsGap <= CEILING_OVERSHOOT && fatGap <= CEILING_OVERSHOOT && -fibreGap <= FIBRE_SHORTFALL,
    };
  });

  const potServings = plates.reduce((sum, p) => sum + p.servings, 0);
  const potFactors = Object.fromEntries(PLATE_PARTS.map((p) => [p, plates.reduce((sum, x) => sum + x.factors[p], 0)])) as PartFactors;
  const plateScore = (p: Plate) => Math.min(
    within(Math.abs(p.kcalGap), KCAL_TOLERANCE),
    within(Math.max(0, -p.proteinGap), PROTEIN_SHORTFALL),
    within(Math.max(0, p.carbsGap), CEILING_OVERSHOOT),
    within(Math.max(0, p.fatGap), CEILING_OVERSHOOT),
    within(Math.max(0, -p.fibreGap), FIBRE_SHORTFALL),
  );
  const fitScore = plates.reduce((sum, p) => sum + plateScore(p), 0) / plates.length;

  return { potServings, potFactors, plates, fitsAll: plates.every((p) => p.fits), fitScore };
}
