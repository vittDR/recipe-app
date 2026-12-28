// People who eat at home but don't choose (children, a grandparent, a
// flatmate who just eats): design handoff v2 §4. They change portions and
// their exclusions filter decks; they never swipe. Stored in household_eaters.

import { useI18n } from '@platform/i18n';
import { useLive } from '@platform/hooks';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';

export const AGE_BANDS = ['4-8', '9-13', '14+'] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

/** The portion an age band starts from; the stepper can change it. No 0-3: babies eat baby food. */
export const DEFAULT_PORTION: Record<AgeBand, number> = { '4-8': 0.5, '9-13': 0.75, '14+': 1 };

export const PORTION_STEP = 0.25;
export const PORTION_MIN = 0.25;
export const PORTION_MAX = 2;

export interface Eater {
  id: string;
  household_id: string;
  name: string;
  age_band: AgeBand;
  portion: number;
  /** Allergen keys (public.allergens): their member_allergies rows. */
  allergens: string[];
  /** Catalogue products they don't eat: their 'never' taste_rules. */
  never_products: string[];
  /** Ingredient groups they're allergic to (public.ingredient_groups). */
  allergy_groups: string[];
  created_at: string;
}

/**
 * The columns of an extra eater, with what they don't eat: stored like a
 * member's, in member_allergies and taste_rules (migrations/20270107000004).
 */
export const EATER_SELECT = 'id, household_id, name, age_band, portion, created_at, '
  + 'member_allergies(allergen, group_key), taste_rules(kind, product_id)';

interface EaterRow extends Omit<Eater, 'allergens' | 'allergy_groups' | 'never_products'> {
  member_allergies?: { allergen: string | null; group_key: string | null }[];
  taste_rules?: { kind: string; product_id: string | null }[];
}

/** An extra eater as the app uses one: their lists flattened. */
export function eaterFrom(r: EaterRow): Eater {
  const { member_allergies: a = [], taste_rules: rules = [], ...rest } = r;
  return {
    ...rest,
    allergens: a.flatMap((x) => (x.allergen ? [x.allergen] : [])),
    allergy_groups: a.flatMap((x) => (x.group_key ? [x.group_key] : [])),
    never_products: rules.flatMap((x) => (x.kind === 'never' && x.product_id ? [x.product_id] : [])),
  };
}

/** The household's extra eaters, oldest first, kept live. */
export function useEaters() {
  const { household } = useSession();
  return useLive<Eater[]>(`eaters:${household!.id}`, async () =>
    (must(await supabase.from('household_eaters').select(EATER_SELECT).eq('household_id', household!.id).order('created_at')) as unknown as EaterRow[])
      .map(eaterFrom),
  // save_eater() writes the eater's row in the same transaction as their lists.
  [{ table: 'household_eaters', filter: `household_id=eq.${household!.id}` }]);
}

/** A household of one: no other member, and nobody else eating at home. */
export function useSolo(): boolean {
  const { members } = useSession();
  const { data: eaters } = useEaters();
  return members.length < 2 && !eaters?.length;
}

/** Saves someone and what they don't eat in one go; null id adds them. */
export async function saveEater(id: string | null, d: Pick<Eater, 'name' | 'age_band' | 'portion' | 'allergens' | 'allergy_groups' | 'never_products'>) {
  return supabase.rpc('save_eater', {
    p_id: id, p_name: d.name.trim(), p_age_band: d.age_band, p_portion: d.portion,
    p_allergens: d.allergens, p_groups: d.allergy_groups, p_products: d.never_products,
  });
}

const FRACTIONS: Record<number, string> = { 0.25: '¼', 0.5: '½', 0.75: '¾' };

/** A portion as people say it: ½, ¾, 1, 1¼… */
export function portionText(p: number): string {
  const whole = Math.floor(p + 1e-9);
  const frac = FRACTIONS[Math.round((p - whole) * 100) / 100];
  return whole === 0 ? frac ?? String(p) : frac ? `${whole}${frac}` : String(whole);
}

/** "2,5 portions" / "2.5 servings": a total, with the locale's decimal mark. */
export function usePortionTotal() {
  const { tn, locale } = useI18n();
  return (total: number) => tn('eaters.portions', total, { n: total.toLocaleString(locale, { maximumFractionDigits: 2 }) });
}
