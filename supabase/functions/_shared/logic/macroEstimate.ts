// "Work it out for me" (Goals): a dinner calorie and protein target from
// height, weight, age, sex, how active someone is and what they're aiming for.
// Nothing here is stored: the numbers are computed on the spot, and only the
// two targets (and the aim) are kept, if the person uses them.
//
// Only calories and protein: the app reads carbs and fat as ceilings and fibre
// as a floor (portions.ts), so an expected amount set as one would filter out
// most dinners. Those stay something people switch on themselves.
//
// Calories: Mifflin–St Jeor resting energy times an activity factor (set a
// little below the textbook ones, since people tend to rate themselves more
// active than they are), adjusted for the aim, never below resting energy or
// 1,200 kcal a day; dinner is 35% of the day.
// Protein: grams per kg for the aim, a little more for very active people, on
// a reference weight (over a BMI of 25, the weight at 25 plus 40% of the
// excess) so heavier bodies don't get inflated targets; dinner is 40% of it.

export type Sex = 'female' | 'male' | 'unspecified';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active' | 'athlete';
export type Aim = 'lean' | 'maintain' | 'build';
export const ACTIVITIES: Activity[] = ['sedentary', 'light', 'moderate', 'active', 'athlete'];
export const AIMS: Aim[] = ['lean', 'maintain', 'build'];

export interface Body {
  heightCm: number;
  weightKg: number;
  age: number;
  sex: Sex;
  activity: Activity;
  aim: Aim;
}

/** What the form accepts. Under 18 isn't an error but a different answer: see `isMinor`. */
export const BODY_LIMITS = {
  heightCm: { min: 120, max: 230 },
  weightKg: { min: 30, max: 250 },
  age: { min: 18, max: 100 },
} as const;
export type BodyField = keyof typeof BODY_LIMITS;

const ACTIVITY_FACTOR: Record<Activity, number> = {
  sedentary: 1.2, light: 1.35, moderate: 1.5, active: 1.65, athlete: 1.8,
};
/** Losing: 20% under; building: 10% over. */
const AIM_FACTOR: Record<Aim, number> = { lean: 0.8, maintain: 1, build: 1.1 };
/** Mifflin–St Jeor's sex term; unspecified takes the middle of the two. */
const SEX_OFFSET: Record<Sex, number> = { female: -161, male: 5, unspecified: -78 };
/** Protein per kg of reference weight per day. */
const PROTEIN_PER_KG: Record<Aim, number> = { lean: 1.8, maintain: 1.2, build: 1.8 };
const VERY_ACTIVE_PROTEIN_BONUS = 0.2;

export const MIN_DAILY_KCAL = 1200;
const DINNER_SHARE = 0.35;
const DINNER_PROTEIN_SHARE = 0.4;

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
}

export function inRange(field: BodyField, v: number): boolean {
  return Number.isFinite(v) && v >= BODY_LIMITS[field].min && v <= BODY_LIMITS[field].max;
}

/** An age was given, but it's under 18: the estimate is for adults. */
export const isMinor = (age: number) => Number.isFinite(age) && age > 0 && age < BODY_LIMITS.age.min;

export function bodyIsValid(b: Partial<Body>): b is Body {
  return !!b.sex && !!b.activity && !!b.aim
    && (Object.keys(BODY_LIMITS) as BodyField[]).every((k) => typeof b[k] === 'number' && inRange(k, b[k]));
}

export const restingKcal = (b: Body) => 10 * b.weightKg + 6.25 * b.heightCm - 5 * b.age + SEX_OFFSET[b.sex];

/** Calories a day for the aim, and whether the floor lifted them. */
export function dailyKcal(b: Body): { kcal: number; floored: boolean } {
  const resting = restingKcal(b);
  const aimed = resting * ACTIVITY_FACTOR[b.activity] * AIM_FACTOR[b.aim];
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

export function dinnerEstimate(b: Body): DinnerEstimate {
  const day = dailyKcal(b);
  const perKg = PROTEIN_PER_KG[b.aim] + (b.activity === 'active' || b.activity === 'athlete' ? VERY_ACTIVE_PROTEIN_BONUS : 0);
  const kcal = fit(day.kcal * DINNER_SHARE, KCAL);
  const protein = fit(referenceWeight(b.heightCm, b.weightKg) * perKg * DINNER_PROTEIN_SHARE, PROTEIN);
  return { kcal: kcal.value, protein: protein.value, floored: day.floored, capped: kcal.capped || protein.capped };
}

/** Imperial input, for the form's unit switch. */
export const cmFromFtIn = (ft: number, inches: number) => (ft * 12 + inches) * 2.54;
export const kgFromLb = (lb: number) => lb * 0.45359237;
export const ftInFromCm = (cm: number) => {
  const total = Math.round(cm / 2.54);
  return { ft: Math.floor(total / 12), inches: total % 12 };
};
export const lbFromKg = (kg: number) => Math.round(kg / 0.45359237);
