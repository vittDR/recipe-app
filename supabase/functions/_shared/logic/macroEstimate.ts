// "Not sure what you need?" (Goals): a dinner calorie and protein target from
// sex, age, height, weight, how active someone is, what they're aiming for and
// how big dinner is in their day. Nothing here is stored: the numbers are
// computed on the device, and only the two targets (and the aim) are kept.
//
// Only calories and protein are saved: the app reads carbs and fat as ceilings
// and fibre as a floor (portions.ts), so an expected amount set as one would
// filter out most dinners. Those stay something people switch on themselves;
// the calculator only shows what the dinner splits into (dinnerSplit).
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
// resting energy or 1,200 kcal a day. Losing isn't offered under a BMI of
// 18.5 (underweight): the estimate maintains instead.
// Dinner is the chosen share of the day (35% unless said otherwise). Someone
// who often has a dessert or a starter keeps 20% of it for that, so the target
// is the main dish's; its protein stays, the main dish carries it.
// Protein: 1.2 g/kg to maintain, 1.6 to lose or gain (to keep or build
// muscle), 0.2 more for people who train; on a reference weight (over a BMI of
// 25, the weight at 25 plus 40% of the excess) so heavier bodies don't get
// inflated targets. Dinner takes 5 points more of the day's protein than of its
// calories, but protein never goes over 35% of the dinner's calories: real
// recipes rarely do, and a target they can't reach would empty the deck.

/** `unsaid`: "Prefer not to say". */
export type Sex = 'female' | 'male' | 'unsaid';
export type Activity = 'sedentary' | 'light' | 'active' | 'very';
export type Aim = 'lean' | 'maintain' | 'build';
export type DinnerShare = 0.3 | 0.35 | 0.4;
export const SEXES: Sex[] = ['female', 'male', 'unsaid'];
export const ACTIVITIES: Activity[] = ['sedentary', 'light', 'active', 'very'];
export const AIMS: Aim[] = ['lean', 'maintain', 'build'];
export const DINNER_SHARES: DinnerShare[] = [0.3, 0.35, 0.4];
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
const TRAINING_PROTEIN_BONUS = 0.2;
/** Protein's most of the dinner's calories (4 kcal a gram). */
const MAX_PROTEIN_KCAL_SHARE = 0.35;
const PROTEIN_EXTRA_SHARE = 0.05;

export const MIN_DAILY_KCAL = 1200;
/** Under this BMI, losing weight isn't offered. */
export const UNDERWEIGHT_BMI = 18.5;
/** Outside this, a height and weight are more likely mistyped than real. */
export const PLAUSIBLE_BMI = { min: 12, max: 70 } as const;
/** The share of dinner kept for a dessert or a starter. */
export const EXTRAS_SHARE = 0.2;

/** The sliders' ranges and steps (Goals.tsx). */
const KCAL = { min: 300, max: 2000, step: 25 };
const PROTEIN = { min: 10, max: 150, step: 5 };

export interface DinnerEstimate {
  kcal: number;
  protein: number;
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

export function bodyIsValid(b: Partial<Body>): b is Body {
  return !!b.sex && !!b.activity && !!b.aim
    && (Object.keys(BODY_LIMITS) as BodyField[]).every((k) => typeof b[k] === 'number' && inRange(k, b[k]));
}

export const restingKcal = (b: Body) => 10 * b.weightKg + 6.25 * b.heightCm - 5 * b.age + SEX_OFFSET[b.sex];

/** Calories a day for the aim, and whether the floor lifted them. */
export function dailyKcal(b: Body): { kcal: number; floored: boolean } {
  const resting = restingKcal(b);
  const aimed = resting * ACTIVITY_FACTOR[b.activity] * AIM_FACTOR[safeAim(b)];
  const floor = Math.max(resting, MIN_DAILY_KCAL);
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
  const protein = fit(referenceWeight(b.heightCm, b.weightKg) * perKg * (share + PROTEIN_EXTRA_SHARE), PROTEIN);
  // No more than 35% of the dinner's calories, rounded down to the slider's step.
  const ceiling = Math.max(PROTEIN.min, Math.floor((kcal.value * MAX_PROTEIN_KCAL_SHARE) / 4 / PROTEIN.step) * PROTEIN.step);
  return {
    kcal: kcal.value, protein: Math.min(protein.value, ceiling), floored: day.floored, capped: kcal.capped || protein.capped, extrasKcal, aim,
    dayKcal: Math.round(day.kcal / 10) * 10, dinnerShare: share,
  };
}

/** Fat's share of the dinner's calories; carbs take what protein and fat leave. */
const FAT_KCAL_SHARE = 0.3;
const FIBRE_PER_1000_KCAL = 14;

/**
 * What a dinner of `kcal` with `protein` grams splits into, shown (not saved)
 * under the result. Fat is rounded up and carbs, the remainder, down, so the
 * four never add up to more than the calories.
 */
export function dinnerSplit(kcal: number, protein: number): { carbs: number; fat: number; fibre: number } {
  const fat = Math.ceil((kcal * FAT_KCAL_SHARE) / 9);
  const carbs = Math.max(0, Math.floor((kcal - protein * 4 - fat * 9) / 4));
  return { carbs, fat, fibre: Math.round((kcal * FIBRE_PER_1000_KCAL) / 1000) };
}

/** Imperial, for people who measure in feet and pounds. */
export const cmFromIn = (inches: number) => inches * 2.54;
export const inFromCm = (cm: number) => Math.round(cm / 2.54);
export const kgFromLb = (lb: number) => lb * 0.45359237;
export const lbFromKg = (kg: number) => Math.round(kg / 0.45359237);
