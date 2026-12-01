// "Help me find my macros" (Goals): a dinner target from height, weight, age,
// sex and activity. Nothing here is stored: the numbers are computed on the
// spot and only the resulting targets are kept, if the person uses them.
//
// Daily energy is Mifflin–St Jeor times an activity factor; dinner is a share
// of the day (a bit more of its protein). Protein scales with body weight and activity, fat is a share of
// the dinner's calories, carbs the rest, fibre 14 g per 1,000 kcal. Each value
// is rounded to its slider's step and kept within its range (Goals.tsx).

export type Sex = 'female' | 'male';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active' | 'athlete';
export const ACTIVITIES: Activity[] = ['sedentary', 'light', 'moderate', 'active', 'athlete'];

export interface Body {
  heightCm: number;
  weightKg: number;
  age: number;
  sex: Sex;
  activity: Activity;
}

/** What the form accepts; anything outside reads as not filled in yet. */
export const BODY_LIMITS = {
  heightCm: { min: 120, max: 230 },
  weightKg: { min: 30, max: 250 },
  age: { min: 14, max: 100 },
} as const;

const ACTIVITY_FACTOR: Record<Activity, number> = {
  sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, athlete: 1.9,
};

/** Protein per kg of body weight per day. */
const PROTEIN_PER_KG: Record<Activity, number> = {
  sedentary: 1.0, light: 1.2, moderate: 1.4, active: 1.6, athlete: 1.8,
};

/** Dinner's share of the day's calories, and of its protein (usually the most protein-heavy meal). */
export const DINNER_SHARE = 0.35;
const DINNER_PROTEIN_SHARE = 0.4;
const FAT_SHARE = 0.3;
const FIBRE_PER_1000_KCAL = 14;

export interface DinnerMacros {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fibre: number;
}

const fit = (n: number, step: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(n / step) * step));

export function bodyIsValid(b: Partial<Body>): b is Body {
  return !!b.sex && !!b.activity
    && (Object.keys(BODY_LIMITS) as (keyof typeof BODY_LIMITS)[]).every((k) => {
      const v = b[k];
      return typeof v === 'number' && Number.isFinite(v) && v >= BODY_LIMITS[k].min && v <= BODY_LIMITS[k].max;
    });
}

/** Calories a day: resting energy (Mifflin–St Jeor) times the activity factor. */
export function dailyKcal(b: Body): number {
  const bmr = 10 * b.weightKg + 6.25 * b.heightCm - 5 * b.age + (b.sex === 'male' ? 5 : -161);
  return bmr * ACTIVITY_FACTOR[b.activity];
}

export function dinnerMacros(b: Body): DinnerMacros {
  const kcal = fit(dailyKcal(b) * DINNER_SHARE, 25, 300, 2000);
  const protein = fit(b.weightKg * PROTEIN_PER_KG[b.activity] * DINNER_PROTEIN_SHARE, 5, 10, 150);
  const fat = fit((kcal * FAT_SHARE) / 9, 5, 5, 120);
  const carbs = fit((kcal - protein * 4 - fat * 9) / 4, 5, 5, 250);
  const fibre = fit((kcal / 1000) * FIBRE_PER_1000_KCAL, 1, 1, 50);
  return { kcal, protein, carbs, fat, fibre };
}
