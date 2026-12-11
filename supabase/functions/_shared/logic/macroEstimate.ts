// "Not sure what you need?" (Goals): dinner targets for calories, protein,
// carbs, fat and fibre from sex, age, height, weight, how active someone is,
// what they're aiming for and how big dinner is in their day. Nothing here is
// stored: the numbers are computed on the device, and only the targets (and
// the aim) are kept.
//
// Calories: Mifflin–St Jeor resting energy times a physical activity level.
// Without a sex, the constant is −78, the mean of +5 and −161: a wider
// estimate, said so under the result.
// The levels follow what doubly labelled water studies measure (FAO/WHO/UNU
// 2001: a sedentary or lightly active lifestyle is 1.40–1.69 × resting energy),
// not the older 1.2–1.9 table, whose 1.2 is closer to bed rest than to a desk
// job. Training 3–5 times a week on top of an ordinary day sits around 1.6;
// 1.7 and up is for physical jobs or hard daily training.
// Losing takes 15% off the day and gaining adds 10%, a share rather than a
// fixed amount, so a small person isn't cut as hard as a big one. Never below
// resting energy or 1,200 kcal a day, unless what they burn is itself under
// 1,200: then the floor is what they burn, so losing never ends up above it.
// Losing isn't offered under a BMI of 18.5 (underweight): the estimate
// maintains instead.
// Dinner is the chosen share of the day (35% unless said otherwise). Someone
// who often has a dessert or a starter keeps 20% of it for that, so the target
// is the main dish's; its protein stays, the main dish carries it.
// Protein: 1.2 g/kg to maintain, 1.6 to lose or gain (to keep or build
// muscle), 0.4 more for people who train (active, very active): 1.6 to
// maintain and 2.0 to lose or gain, inside the 1.6–2.2 g/kg that sports
// nutrition position stands (ISSN 2017, ACSM 2016) and the Morton 2018
// meta-analysis give for people who train. Counted on a reference weight (over
// a BMI of 25, the weight at 25 plus 40% of the excess) so heavier bodies don't
// get inflated targets. The day's protein never goes over 35% of the day's
// calories, the top of the acceptable range (IOM 2005, AMDR 10–35%): that's a
// limit on the day, not on one meal, so dinner isn't capped on its own. Dinner
// takes 5 points more of the day's protein than of its calories, since
// breakfast usually carries less.
// Carbs, fat and fibre (dinnerLimits): the reference intakes for adults,
// applied to the dinner's calories (the main dish's, with extras). The app
// reads carbs and fat as ceilings and fibre as a floor (portions.ts), and fits
// each plate to them part by part, so they're the recommended amounts, not
// numbers loosened to suit the recipes as written:
// - carbs at most 55% of the calories: the top of ANSES's 40–55%, inside
//   EFSA's 45–60%;
// - fat at most 35%: where EFSA's 20–35% and ANSES's 35–40% meet;
// - fibre at least 15 g per 1,000 kcal: ANSES's 30 g a day (EFSA: 25 g or
//   more) over the 2,000 kcal reference day.
// The goals screen starts from the same numbers for its calorie goal, and the
// helper fills them in but leaves them off: people switch them on themselves.

/** `unsaid`: "Prefer not to say". */
export type Sex = 'female' | 'male' | 'unsaid';
export type Activity = 'sedentary' | 'light' | 'active' | 'very';
export type Aim = 'lean' | 'maintain' | 'build';
export type DinnerShare = 0.3 | 0.35 | 0.4;
export const SEXES: Sex[] = ['female', 'male', 'unsaid'];
export const ACTIVITIES: Activity[] = ['sedentary', 'light', 'active', 'very'];
export const AIMS: Aim[] = ['lean', 'maintain', 'build'];
export const DEFAULT_DINNER_SHARE: DinnerShare = 0.35;

/** The calculator's dinner sizes: a share of the day, or the usual share with a dessert or a starter. */
export type DinnerSize = 'light' | 'usual' | 'main' | 'extras';
export const DINNER_SIZES: Record<DinnerSize, { dinnerShare: DinnerShare; extras: boolean }> = {
  light: { dinnerShare: 0.3, extras: false },
  usual: { dinnerShare: 0.35, extras: false },
  main: { dinnerShare: 0.4, extras: false },
  extras: { dinnerShare: 0.35, extras: true },
};
export const DEFAULT_DINNER_SIZE: DinnerSize = 'usual';

/** What the number questions start from: an adult of average build for the sex given. */
export const DEFAULT_AGE = 34;
export const DEFAULT_BUILD: Record<Sex, { heightCm: number; weightKg: number }> = {
  female: { heightCm: 165, weightKg: 62 },
  male: { heightCm: 175, weightKg: 75 },
  unsaid: { heightCm: 170, weightKg: 68 },
};

export interface Body {
  heightCm: number;
  weightKg: number;
  age: number;
  sex: Sex;
  activity: Activity;
  aim: Aim;
  dinnerShare?: DinnerShare;
  /** Often has a dessert or a starter: the target leaves room for it. */
  extras?: boolean;
}

/** What the form accepts: adults only, the formula isn't meant for growing bodies. */
export const BODY_LIMITS = {
  heightCm: { min: 120, max: 230 },
  weightKg: { min: 30, max: 250 },
  age: { min: 18, max: 100 },
} as const;
export type BodyField = keyof typeof BODY_LIMITS;

/** Physical activity level: a day's energy as a multiple of resting energy. */
const ACTIVITY_FACTOR: Record<Activity, number> = { sedentary: 1.4, light: 1.5, active: 1.6, very: 1.8 };
/** The day's calories for the aim, as a share of what's burnt. */
const AIM_FACTOR: Record<Aim, number> = { lean: 0.85, maintain: 1, build: 1.1 };
const SEX_OFFSET: Record<Sex, number> = { female: -161, male: 5, unsaid: -78 };
/** Protein per kg of reference weight per day. */
const PROTEIN_PER_KG: Record<Aim, number> = { lean: 1.6, maintain: 1.2, build: 1.6 };
/** For people who train (active, very active). */
const TRAINING_PROTEIN_BONUS = 0.4;
/** Protein's most of the day's calories (4 kcal a gram): the top of the IOM's 10–35%. */
export const MAX_PROTEIN_KCAL_SHARE = 0.35;
const PROTEIN_EXTRA_SHARE = 0.05;
/** Carbs' and fat's most of the dinner's calories (4 and 9 kcal a gram): ANSES and EFSA. */
export const MAX_CARBS_KCAL_SHARE = 0.55;
export const MAX_FAT_KCAL_SHARE = 0.35;
/** Fibre's least per 1,000 kcal of dinner: ANSES's 30 g over a 2,000 kcal day. */
export const MIN_FIBRE_PER_1000_KCAL = 15;

export const MIN_DAILY_KCAL = 1200;
/** Under this BMI, losing weight isn't offered. */
export const UNDERWEIGHT_BMI = 18.5;
/** Outside this, a height and weight are more likely mistyped than real. */
export const PLAUSIBLE_BMI = { min: 12, max: 70 } as const;
/** The share of dinner kept for a dessert or a starter. */
export const EXTRAS_SHARE = 0.2;

/** The sliders' ranges and steps (web/src/lib/goals.ts MACROS). */
const KCAL = { min: 300, max: 2000, step: 25 };
const PROTEIN = { min: 10, max: 150, step: 5 };
const CARBS = { min: 5, max: 250, step: 5 };
const FAT = { min: 5, max: 120, step: 5 };
const FIBRE = { min: 1, max: 50, step: 1 };

export interface DinnerEstimate {
  kcal: number;
  protein: number;
  /** At most this much (a ceiling, as the app reads it); filled in on Goals, left off. */
  carbs: number;
  fat: number;
  /** At least this much (a floor); filled in on Goals, left off. */
  fibre: number;
  /** Raised to the daily calorie floor. */
  floored: boolean;
  /** Cut to a slider's range. */
  capped: boolean;
  /** Calories left for a dessert or a starter (0 without `extras`). */
  extrasKcal: number;
  /** The aim used: losing becomes maintaining when underweight. */
  aim: Aim;
  /** The day's calories for the aim, rounded to 10. */
  dayKcal: number;
  /** Dinner's share of the day. */
  dinnerShare: DinnerShare;
}

export const bmi = (heightCm: number, weightKg: number) => weightKg / (heightCm / 100) ** 2;
export const isUnderweight = (heightCm: number, weightKg: number) => bmi(heightCm, weightKg) < UNDERWEIGHT_BMI;

export function inRange(field: BodyField, v: number): boolean {
  return Number.isFinite(v) && v >= BODY_LIMITS[field].min && v <= BODY_LIMITS[field].max;
}

/** Why a typed value can't be used: under 18 (`minor`), out of range, or a BMI no body has. */
export type BodyIssue = 'minor' | 'range' | 'bmi';

export function fieldIssue(field: BodyField, v: number): BodyIssue | null {
  if (inRange(field, v)) return null;
  return field === 'age' && Number.isFinite(v) && v < BODY_LIMITS.age.min ? 'minor' : 'range';
}

/** The weight question checks the height and weight together. */
export function weightIssue(heightCm: number, weightKg: number): BodyIssue | null {
  const own = fieldIssue('weightKg', weightKg);
  if (own || !inRange('heightCm', heightCm)) return own;
  const b = bmi(heightCm, weightKg);
  return b < PLAUSIBLE_BMI.min || b > PLAUSIBLE_BMI.max ? 'bmi' : null;
}

export const restingKcal = (b: Body) => 10 * b.weightKg + 6.25 * b.heightCm - 5 * b.age + SEX_OFFSET[b.sex];

/** Calories a day for the aim, and whether the floor lifted them. */
export function dailyKcal(b: Body): { kcal: number; floored: boolean } {
  const resting = restingKcal(b);
  const burnt = resting * ACTIVITY_FACTOR[b.activity];
  const aimed = burnt * AIM_FACTOR[safeAim(b)];
  // 1,200 a day, or what they burn where that's less: the floor never puts anyone on a surplus.
  const floor = Math.max(resting, Math.min(MIN_DAILY_KCAL, burnt));
  return aimed < floor ? { kcal: floor, floored: true } : { kcal: aimed, floored: false };
}

/** Weight protein is counted on: actual up to a BMI of 25, then 40% of the excess. */
export function referenceWeight(heightCm: number, weightKg: number): number {
  const at25 = 25 * (heightCm / 100) ** 2;
  return weightKg <= at25 ? weightKg : at25 + 0.4 * (weightKg - at25);
}

function fit(n: number, r: { min: number; max: number; step: number }): { value: number; capped: boolean } {
  const rounded = Math.round(n / r.step) * r.step;
  const value = Math.min(r.max, Math.max(r.min, rounded));
  return { value, capped: value !== rounded };
}

/** The aim, except that an underweight body is never put on a deficit. */
const safeAim = (b: Body): Aim => (b.aim === 'lean' && isUnderweight(b.heightCm, b.weightKg) ? 'maintain' : b.aim);

export function dinnerEstimate(b: Body): DinnerEstimate {
  const share = b.dinnerShare ?? DEFAULT_DINNER_SHARE;
  const aim = safeAim(b);
  const day = dailyKcal(b);
  const dinner = day.kcal * share;
  const trains = b.activity === 'active' || b.activity === 'very';
  const perKg = PROTEIN_PER_KG[aim] + (trains ? TRAINING_PROTEIN_BONUS : 0);
  const kcal = fit(dinner * (b.extras ? 1 - EXTRAS_SHARE : 1), KCAL);
  const extrasKcal = b.extras ? Math.round((dinner * EXTRAS_SHARE) / 5) * 5 : 0;
  // The day's protein, no more than 35% of the day's calories.
  const dayProtein = Math.min(referenceWeight(b.heightCm, b.weightKg) * perKg, (day.kcal * MAX_PROTEIN_KCAL_SHARE) / 4);
  const protein = fit(dayProtein * (share + PROTEIN_EXTRA_SHARE), PROTEIN);
  const { carbs, fat, fibre } = dinnerLimits(kcal.value);
  return {
    kcal: kcal.value, protein: protein.value, carbs, fat, fibre,
    floored: day.floored, capped: kcal.capped || protein.capped, extrasKcal, aim,
    dayKcal: Math.round(day.kcal / 10) * 10, dinnerShare: share,
  };
}

/** The recommended carbs and fat (ceilings) and fibre (a floor) for a dinner of this many calories, on the sliders' steps. */
export function dinnerLimits(dinnerKcal: number): { carbs: number; fat: number; fibre: number } {
  return {
    carbs: fit((dinnerKcal * MAX_CARBS_KCAL_SHARE) / 4, CARBS).value,
    fat: fit((dinnerKcal * MAX_FAT_KCAL_SHARE) / 9, FAT).value,
    fibre: fit((dinnerKcal * MIN_FIBRE_PER_1000_KCAL) / 1000, FIBRE).value,
  };
}

/** Imperial, for people who measure in feet and pounds. */
export const cmFromIn = (inches: number) => inches * 2.54;
export const inFromCm = (cm: number) => Math.round(cm / 2.54);
export const kgFromLb = (lb: number) => lb * 0.45359237;
export const lbFromKg = (kg: number) => Math.round(kg / 0.45359237);
