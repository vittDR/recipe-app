import { PLATE_PARTS, type PartMacros, type PlatePart, type PlateParts } from './classify.ts';

// One pot, several plates. An eater with a calorie goal starts from one
// serving; one without says how many servings they eat (1 by default) and
// aims for that many standard dinners (DEFAULT_DINNER). When the recipe's
// parts are known (classify.ts plateParts), each plate is fitted to its
// eater's goals part by part (planPlate), as far as each part can move:
// - protein to their protein target (from 0.6 of a serving up to 2
//   servings, or up to PROTEIN_MAX_G as bought where that's more: a chicken
//   breast or a fish fillet can grow further than a heavy serving of beans or
//   mussels in their shells; never past 2 servings when the part holds any
//   dairy: grated parmesan, feta, yogurt are toppings and sauces, not a
//   steak), and up further when the plate is still short of calories; a fatty protein (guanciale, sausage,
//   eggs with yolks and cheese: under LEAN_PROTEIN_SHARE of its calories from
//   protein) isn't raised for the protein target, since more of it adds far
//   more fat than protein: the plate falls short and doesn't fit instead;
// - the starch base to their calories and under their carbs (up to 2
//   servings): it's what moves first. Where the starch is the dish (pasta,
//   noodles, a risotto, a wrap: classify.ts STARCH_DISHES) it keeps 0.75 of
//   a serving, so the dish stays itself (a carbonara keeps its pasta); served
//   alongside (rice with a curry, potatoes with a roast) it can go down to
//   0.25. A plate it can't bring near their calories doesn't fit, and isn't
//   proposed;
// - vegetables never under a full serving; up to their fibre, and up by as
//   much starch as was taken off, so a lighter plate stays a full one;
// - the rest (the sauce or condiment, aromatics, stock) goes with the lead of
//   its part of the dish (the stew's sauce with its meat: classify.ts
//   servedParts); where its part has none (a dressing), one serving each;
// - the fat (oils, butter) can't be cut for one plate either: when it helps
//   the table, it's cut in the pot for everyone (splitPot, TABLE_FAT).
// Without parts, a plate is the recipe's per-serving macros times their
// servings. A dish made as one unit (a quiche, a lasagne: the recipe's
// `whole`) is cut in one share per plate, sized to their calories (WHOLE_LIMITS).
// Each line's part comes from its role (roles.ts) where the recipe has one,
// else from the catalogue (classify.ts linePart).
// A recipe "fits" an eater when their plate lands near their calorie target,
// carries enough protein and fibre (more is fine) and stays under their carbs
// and fat (less is fine). Each target is optional: switched off (null), it
// doesn't count. A recipe whose carbs, fat or fibre aren't known isn't held
// to those targets. Mirrors public.my_portion() in the SQL migrations
// (plate_factors, plate_eval, table_fat, table_pot): both are held to the
// same cases by supabase/tests/fixtures/portions.json (tests/portionParity.test.ts
// and supabase/tests/portion_parity_test.sql).

/** Plate calories may be this far from target, either way. */
export const KCAL_TOLERANCE = 0.2;
/** Plate protein may fall this far short of target. */
export const PROTEIN_SHORTFALL = 0.15;
/** Plate fibre may fall this far short of target. */
export const FIBRE_SHORTFALL = 0.1;
/** Plate carbs and fat may go this far over target. */
export const CEILING_OVERSHOOT = 0.1;
/**
 * In a deck, the least a plate's score falls to for going over carbs or fat: a
 * rich dish (a creamy pasta, a curry) now and then is fine, so it ranks lower
 * but at most half as well, where missing the calories or the protein can cost
 * all of it. The pot's fat cut (splitPot) still reads the full score, so a cut
 * that brings a plate near its fat goal is still made.
 */
export const CEILING_MIN_SCORE = 0.5;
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
/**
 * How far each part may move, as a multiple of the eater's servings. Fat is
 * set for the table (TABLE_FAT). The protein's top is PROTEIN_MAX_G where
 * that's more than 2 servings; the starch's bottom is STARCH_SIDE_MIN when it's served
 * alongside the dish.
 */
export const PART_LIMITS: Record<PlatePart, [number, number]> = {
  protein: [0.6, 2],
  starch: [0.75, 2],
  veg: [1, 2.5],
  fat: [1, 1],
  rest: [1, 1],
};
/** The starch's least, in servings, when it's served alongside rather than being the dish. */
export const STARCH_SIDE_MIN = 0.25;
/**
 * How much of the protein part a plate may take, in grams as bought (about
 * 300 g of meat or fish once cooked), where 2 servings would be less: light
 * servings grow further, heavy ones keep their 2 servings. A ceiling at this
 * weight would cut plates that already reach high protein goals: the median
 * serving of the protein part is 200 g as bought, and it counts beans,
 * yogurt and shellfish in their shells too. Not for a part with dairy in it
 * (PartMacros dairy_g): a light serving of cheese is light because it's a
 * topping, and 25 g of parmesan would otherwise grow to 120 g.
 */
export const PROTEIN_MAX_G = 400;

/**
 * A dish made as one unit (a quiche, a lasagne: RecipeMacros.whole) is cut in
 * one share per plate, sized to the eater's calories within these many of
 * their servings; its fat is in it, so the pot's can't be cut.
 */
export const WHOLE_LIMITS: [number, number] = [0.5, 2];

/**
 * How far over its calories a plate may go to keep the protein at its target
 * (planPlate step 4): as far as it still fits. Beyond, the protein gives way
 * down to it: such a plate wouldn't fit either way.
 */
export const PROTEIN_KCAL_ROOM = KCAL_TOLERANCE;

/** How much of the recipe's fat the pot may keep, tried from the top: cut only when it helps the table fit. */
export const TABLE_FAT = [1, 0.75, 0.5] as const;
/**
 * A protein part is raised toward the protein target only when at least this
 * share of its calories comes from protein (4 kcal a gram): chicken, fish,
 * lean mince, tofu, eggs are; guanciale, sausage, a carbonara's yolks are not.
 */
export const LEAN_PROTEIN_SHARE = 0.2;
/** Most guests at a table (decks.guests check; my_portion() clamps to it too). */
export const MAX_GUESTS = 20;
/** Guests as a table counts them: a whole number from 0 to MAX_GUESTS. */
export const tableGuests = (n: number | null | undefined) =>
  Math.max(0, Math.min(MAX_GUESTS, Math.round(Number.isFinite(n) ? n! : 0)));
/** A cut in the fat must raise the table's fit score by more than this. */
export const TABLE_FAT_GAIN = 0.02;
/**
 * Over or under a target means by more than this. A plate exactly on target
 * then reads the same here (floating point) and in plate_factors() (numeric),
 * whose last digits differ.
 */
const KNIFE_EDGE = 1e-6;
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
  /** Made as one unit (a quiche, a lasagne): one share per plate, sized to the calories (WHOLE_LIMITS). */
  whole?: boolean;
  kcalPerServing: number | null;
  proteinGPerServing: number | null;
  /** From the recipe's classification (classify.ts nutrition); null or absent = unknown. */
  carbsGPerServing?: number | null;
  fatGPerServing?: number | null;
  fibreGPerServing?: number | null;
}

/**
 * One macro over a serving's parts, each times its weight (a part absent counts 0);
 * null when no ingredient could be read. The one sum behind partsSum, plateValue
 * and the app's plateMacros (shared/lib/portion.ts).
 */
export function partsWeighted(parts: PlateParts | null | undefined, weight: (p: PlatePart) => number, key: keyof PartMacros): number | null {
  if (!parts || PLATE_PARTS.every((p) => (parts[p]?.kcal ?? 0) === 0)) return null;
  return weightedSum(parts, weight, key);
}
const weightedSum = (parts: PlateParts, weight: (p: PlatePart) => number, key: keyof PartMacros) =>
  PLATE_PARTS.reduce((sum, p) => sum + (parts[p]?.[key] ?? 0) * weight(p), 0);

/** A serving's total of one macro over its parts; null when no ingredient could be read. */
const partsSum = (parts: PlateParts | null | undefined, key: keyof PartMacros) => partsWeighted(parts, () => 1, key);

/**
 * A recipe's per-serving macros: calories and protein as stored, carbs, fat
 * and fibre from its classification, else summed over its parts. A dish made
 * as one unit (parts.whole: a quiche, a lasagne) keeps no parts: every plate
 * is a share of the whole of it.
 */
export function macrosOf(
  row: { kcal_per_serving: number | null; protein_g_per_serving: number | null },
  nutrition?: { carbs_g?: number | null; fat_g?: number | null; fiber_g?: number | null } | null,
  parts?: PlateParts | null,
): RecipeMacros {
  return {
    parts: parts && !parts.whole ? parts : null,
    ...(parts?.whole ? { whole: true } : {}),
    kcalPerServing: row.kcal_per_serving,
    proteinGPerServing: row.protein_g_per_serving,
    carbsGPerServing: nutrition?.carbs_g ?? partsSum(parts, 'carbs_g'),
    fatGPerServing: nutrition?.fat_g ?? partsSum(parts, 'fat_g'),
    fibreGPerServing: nutrition?.fiber_g ?? partsSum(parts, 'fiber_g'),
  };
}

export interface Plate {
  userId: string;
  kcal: number;
  proteinG: number;
  /** Carbs, fat and fibre on the plate; null when the recipe's value is unknown. */
  carbsG: number | null;
  fatG: number | null;
  fibreG: number | null;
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
  /** The same for each eater, in their order. */
  fitScores: number[];
  /** Share of the recipe's fat the pot keeps (TABLE_FAT): 1 as written. */
  fat: number;
  /** Whether the plates' protein gives way to their calories (planPlate's yieldProtein): when that fits the table better. */
  yieldProtein?: boolean;
}

const gap = (value: number, target: number | null) => (target && target > 0 ? (value - target) / target : 0);
// Full marks inside the tolerance, falling to zero at three times it.
const within = (miss: number, tolerance: number) =>
  miss <= tolerance ? 1 : Math.max(0, 1 - (miss - tolerance) / (2 * tolerance));

// Halves round up, as exact arithmetic does (plate_factors() in SQL works in numeric): 1.525 is 1.55,
// though 1.525 / 0.05 comes out a hair under 30.5 in floating point.
const round = (x: number) => Math.round(Math.round(x / FACTOR_STEP + 1e-9) * FACTOR_STEP * 100) / 100;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const ceilStep = (x: number) => Math.round(Math.ceil(x / FACTOR_STEP - 1e-9) * FACTOR_STEP * 100) / 100;
/** Every part at the same factor: a plate scaled as a whole. */
export const uniformFactors = (servings: number): PartFactors => ({ protein: servings, starch: servings, veg: servings, fat: servings, rest: servings });

/** A plate's value of one macro: the stored per-serving value times servings, moved by each part's own factor. */
function plateValue(perServing: number, parts: PlateParts | null | undefined, f: PartFactors, servings: number, key: keyof PartMacros): number {
  if (!parts) return perServing * servings;
  return perServing * servings + weightedSum(parts, (p) => f[p] - servings, key);
}

/**
 * How much of each part goes on this eater's plate (see the top of the file),
 * with the pot's fat at `fat` (1 = as written, TABLE_FAT).
 */
export function planPlate(recipe: RecipeMacros, e: EaterTargets, fat = 1, yieldProtein = false): PartFactors {
  const s = plateServings(e);
  // No goal: a standard dinner for their servings.
  const kcalTarget = e.dinnerKcal && e.dinnerKcal > 0 ? e.dinnerKcal : DEFAULT_DINNER.kcal * s;
  // No protein goal: a standard dinner's share of protein for those calories.
  const proteinTarget = e.dinnerProteinG && e.dinnerProteinG > 0 ? e.dinnerProteinG : (DEFAULT_DINNER.proteinG * kcalTarget) / DEFAULT_DINNER.kcal;
  const parts = recipe.parts;
  if (!parts && recipe.whole && (recipe.kcalPerServing ?? 0) > 0) {
    // One share of the whole dish, as big as the calories ask.
    return uniformFactors(round(clamp(kcalTarget / recipe.kcalPerServing!, WHOLE_LIMITS[0] * s, WHOLE_LIMITS[1] * s)));
  }
  if (!parts) return { ...uniformFactors(s), fat: s * fat };
  const m = (p: PlatePart, key: keyof PartMacros) => parts[p]?.[key] ?? 0;
  // The protein's own lines, without the sauce or spices that follow it (classify.ts servedParts): how lean it is.
  const own = (key: 'kcal' | 'protein_g') => parts.protein_own?.[key] ?? m('protein', key);
  const f: PartFactors = { protein: s, starch: s, veg: Math.max(s, 1), fat: s * fat, rest: s };
  const lim = (p: PlatePart): [number, number] => {
    const [lo, hi] = PART_LIMITS[p].map((x) => x * (p === 'veg' ? Math.max(s, 1) : s));
    if (p === 'starch' && parts.starch_is_dish === false) return [STARCH_SIDE_MIN * s, hi];
    // With what follows it: a curry's chickpeas don't grow past 2 servings with all their sauce.
    const grams = m('protein', 'grams');
    if (p === 'protein' && grams > 0 && !(parts.protein?.dairy_g && parts.protein.dairy_g > 0)) {
      return [lo, Math.max(hi, PROTEIN_MAX_G / grams)];
    }
    return [lo, hi];
  };
  const total = (key: keyof PartMacros) => PLATE_PARTS.reduce((sum, q) => sum + m(q, key) * f[q], 0);
  // The factor of part p that brings `key` to target, the others as they are.
  const solve = (p: PlatePart, key: keyof PartMacros, target: number) => f[p] + (target - total(key)) / m(p, key);

  // 1. Protein up to its target (never down here: the starch goes first), if it's lean; vegetables to the fibre target.
  const lean = own('kcal') > 0 && (4 * own('protein_g')) / own('kcal') >= LEAN_PROTEIN_SHARE;
  if (lean) f.protein = clamp(Math.max(s, solve('protein', 'protein_g', proteinTarget)), ...lim('protein'));
  if (e.dinnerFibreG && m('veg', 'fiber_g') > 0) f.veg = clamp(solve('veg', 'fiber_g', e.dinnerFibreG), ...lim('veg'));
  const starchToTarget = () => {
    if (m('starch', 'kcal') <= 0) return;
    f.starch = clamp(solve('starch', 'kcal', kcalTarget), ...lim('starch'));
    if (e.dinnerCarbsG && m('starch', 'carbs_g') > 0 && total('carbs_g') > e.dinnerCarbsG + KNIFE_EDGE) {
      f.starch = clamp(Math.min(f.starch, solve('starch', 'carbs_g', e.dinnerCarbsG)), ...lim('starch'));
    }
  };
  // 2. The starch base to the calories.
  starchToTarget();
  // 3. A lighter plate stays a full one: vegetables make up the starch taken off, then the starch is set again.
  // Not past the carbs once the starch is at its least: beans or sweetcorn as the
  // vegetables carry carbs of their own, and there's no starch left to take off.
  if (m('veg', 'kcal') > 0 && f.starch < s) {
    const before = f.veg;
    f.veg = clamp(Math.max(f.veg, Math.max(s, 1) + (s - f.starch)), ...lim('veg'));
    starchToTarget();
    if (e.dinnerCarbsG && m('veg', 'carbs_g') > 0 && total('carbs_g') > e.dinnerCarbsG + KNIFE_EDGE) {
      f.veg = clamp(Math.max(before, solve('veg', 'carbs_g', e.dinnerCarbsG)), ...lim('veg'));
      starchToTarget();
    }
  }
  // 4. Still over at the least starch: less protein, but never under the protein target. With
  // yieldProtein (splitPot's last resort, after the fat), not when reaching it would take the
  // plate past what fits (beans in their sauce can't make 60 g of protein in 900 kcal): then as
  // much protein as PROTEIN_KCAL_ROOM over the calories allows.
  if (m('protein', 'kcal') > 0 && total('kcal') > kcalTarget + KNIFE_EDGE) {
    // Rounded up to a step, so rounding never takes it under the target.
    let floor = ceilStep(Math.max(lim('protein')[0], m('protein', 'protein_g') > 0
      ? f.protein + (proteinTarget - total('protein_g')) / m('protein', 'protein_g') : 0));
    const room = kcalTarget * (1 + PROTEIN_KCAL_ROOM);
    if (yieldProtein && total('kcal') + (Math.min(floor, f.protein) - f.protein) * m('protein', 'kcal') > room) {
      floor = Math.max(lim('protein')[0], Math.floor(solve('protein', 'kcal', room) / FACTOR_STEP) * FACTOR_STEP);
    }
    if (floor < f.protein) f.protein = ceilStep(clamp(solve('protein', 'kcal', kcalTarget), floor, f.protein));
  }
  // 5. Still short at the most starch: more protein, then more vegetables.
  if (total('kcal') < kcalTarget - KNIFE_EDGE) {
    if (m('protein', 'kcal') > 0) f.protein = clamp(Math.max(f.protein, solve('protein', 'kcal', kcalTarget)), ...lim('protein'));
    if (m('veg', 'kcal') > 0 && total('kcal') < kcalTarget - KNIFE_EDGE) f.veg = clamp(Math.max(f.veg, solve('veg', 'kcal', kcalTarget)), ...lim('veg'));
  }
  for (const p of PLATE_PARTS) f[p] = round(f[p]);
  return f;
}

/** One eater's plate, with its gaps to their goals, the pot's fat at `fat` (splitPot's), the protein yielding as splitPot's does. */
export function plateFor(recipe: RecipeMacros, e: EaterTargets, fat: number, yieldProtein = false): Plate {
  const factors = planPlate(recipe, e, fat, yieldProtein);
  // A share of a whole dish is that many servings of all of it.
  const servings = !recipe.parts && recipe.whole ? factors.rest : plateServings(e);
  const value = (perServing: number, key: keyof PartMacros) => plateValue(perServing, recipe.parts, factors, servings, key);
  const kcal = value(recipe.kcalPerServing ?? 0, 'kcal');
  const proteinG = value(recipe.proteinGPerServing ?? 0, 'protein_g');
  const kcalGap = gap(kcal, e.dinnerKcal);
  const proteinGap = gap(proteinG, e.dinnerProteinG);
  const known = (perServing: number | null | undefined, key: keyof PartMacros) =>
    perServing == null ? null : value(perServing, key);
  const carbsG = known(recipe.carbsGPerServing, 'carbs_g');
  const fatG = known(recipe.fatGPerServing, 'fat_g');
  const fibreG = known(recipe.fibreGPerServing, 'fiber_g');
  const unknownOr = (v: number | null, target: number | null | undefined) => (v == null ? 0 : gap(v, target ?? null));
  const carbsGap = unknownOr(carbsG, e.dinnerCarbsG);
  const fatGap = unknownOr(fatG, e.dinnerFatG);
  const fibreGap = unknownOr(fibreG, e.dinnerFibreG);
  return {
    userId: e.userId, kcal, proteinG, carbsG, fatG, fibreG, servings, factors, kcalGap, proteinGap, carbsGap, fatGap, fibreGap,
    fits: Math.abs(kcalGap) <= KCAL_TOLERANCE && -proteinGap <= PROTEIN_SHORTFALL
      && carbsGap <= CEILING_OVERSHOOT && fatGap <= CEILING_OVERSHOOT && -fibreGap <= FIBRE_SHORTFALL,
  };
}

/** 0..1: how well a plate meets its eater's goals; going over carbs or fat costs at most `1 - ceilingFloor`. */
const plateScore = (p: Plate, ceilingFloor = 0) => Math.min(
  within(Math.abs(p.kcalGap), KCAL_TOLERANCE),
  within(Math.max(0, -p.proteinGap), PROTEIN_SHORTFALL),
  Math.max(ceilingFloor, within(Math.max(0, p.carbsGap), CEILING_OVERSHOOT)),
  Math.max(ceilingFloor, within(Math.max(0, p.fatGap), CEILING_OVERSHOOT)),
  within(Math.max(0, -p.fibreGap), FIBRE_SHORTFALL),
);

/**
 * Everyone's plate from one pot. The pot's fat is cut (TABLE_FAT) only when
 * that makes the table fit clearly better: it can't be cut for one plate.
 */
export function splitPot(recipe: RecipeMacros, eaters: EaterTargets[]): PotSplit | null {
  const kcalPerServing = recipe.kcalPerServing ?? 0;
  if (kcalPerServing <= 0 || eaters.length === 0) return null;

  const at = (fat: number, yieldProtein = false) => {
    const plates = eaters.map((e) => plateFor(recipe, e, fat, yieldProtein));
    return { fat, yieldProtein, plates, fitScore: plates.reduce((sum, p) => sum + plateScore(p), 0) / plates.length };
  };
  let best = at(1);
  const fats = recipe.parts && (recipe.parts.fat?.kcal ?? 0) > 0 ? TABLE_FAT : [1];
  for (const fat of fats.slice(1)) {
    const t = at(fat);
    if (t.fitScore > best.fitScore + TABLE_FAT_GAIN) best = t;
  }
  // Last, the protein giving way to the calories, where the target can't be had on a plate that fits.
  if (recipe.parts && !best.plates.every((p) => p.fits)) {
    for (const fat of fats) {
      const t = at(fat, true);
      if (t.fitScore > best.fitScore + TABLE_FAT_GAIN) best = t;
    }
  }
  const { plates, fat, yieldProtein } = best;
  // The deck's score: going over carbs or fat costs less there (CEILING_MIN_SCORE).
  const fitScores = plates.map((p) => plateScore(p, CEILING_MIN_SCORE));
  const fitScore = fitScores.reduce((sum, x) => sum + x, 0) / plates.length;
  const potServings = plates.reduce((sum, p) => sum + p.servings, 0);
  const potFactors = Object.fromEntries(PLATE_PARTS.map((p) => [p, plates.reduce((sum, x) => sum + x.factors[p], 0)])) as PartFactors;
  return { potServings, potFactors, plates, fitsAll: plates.every((p) => p.fits), fitScore, fitScores, fat, ...(yieldProtein ? { yieldProtein } : {}) };
}

/** A plate that isn't fitted to goals (an extra eater, the guests): `portion` of every part, the fat as cut for the pot. */
export interface PlainPlate {
  servings: number;
  factors: PartFactors;
  kcal: number;
  proteinG: number;
  /** Null when the recipe's value is unknown. */
  carbsG: number | null;
  fatG: number | null;
  fibreG: number | null;
}

export function plainPlate(recipe: RecipeMacros, portion: number, fat = 1): PlainPlate {
  const factors: PartFactors = { ...uniformFactors(portion), fat: portion * fat };
  const value = (perServing: number | null | undefined, key: keyof PartMacros) =>
    perServing == null ? null : plateValue(perServing, recipe.parts, factors, portion, key);
  return {
    servings: portion, factors,
    kcal: value(recipe.kcalPerServing ?? 0, 'kcal')!,
    proteinG: value(recipe.proteinGPerServing ?? 0, 'protein_g')!,
    carbsG: value(recipe.carbsGPerServing, 'carbs_g'),
    fatG: value(recipe.fatGPerServing, 'fat_g'),
    fibreG: value(recipe.fibreGPerServing, 'fiber_g'),
  };
}

/**
 * The whole pot: the members' plates (splitPot) plus the plain plates of the
 * extra eaters and guests, part by part (my_portion() pot_servings, pot_factors).
 */
export function tablePot(split: { plates: Pick<Plate, 'servings' | 'factors'>[] }, others: Pick<PlainPlate, 'servings' | 'factors'>[]): { potServings: number; potFactors: PartFactors } {
  const all = [...split.plates, ...others];
  return {
    potServings: all.reduce((sum, p) => sum + p.servings, 0),
    potFactors: Object.fromEntries(PLATE_PARTS.map((p) => [p, all.reduce((sum, x) => sum + x.factors[p], 0)])) as PartFactors,
  };
}
