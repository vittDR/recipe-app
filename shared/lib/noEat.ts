// What a person doesn't eat, platform-free (shared with the native app): the
// state behind the "I don't eat…" step and Us > Allergies. Allergies are
// member_allergies rows (an allergen stands for its linked ingredients, an
// ingredient group or a catalogue item); everything else is a "never" taste
// rule on a group ("Pork (all)") or an item. Both are this person's but
// filter every deck they eat from.
import { productName, searchGroups, type IngredientGroup, type Product } from '@logic/products.ts';
import { regionalAllergens, type Allergen, type AllergenRegionRow } from '@logic/region.ts';
import { useLive } from '@platform/hooks';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { avoidsGarlic, groupName, searchProducts, useGroceryCatalog, useIngredientGroups } from './products.ts';
import { useRegion } from './region.ts';
import { NO_EAT_OFTEN, noEatAllergiesFor, type NoEatChip } from './tasteLists.ts';
import type { TasteRule } from './types.ts';

export type { Allergen };

export interface MemberAllergy {
  id: string;
  user_id: string;
  allergen: string | null;
  ingredient: string | null;
  group_key: string | null;
}

const ALLERGY_COLUMNS = 'id, user_id, allergen, ingredient, group_key';

/** Everyone's allergies in the household (they cook for each other), and the allergen list for its region. */
export function useAllergies() {
  const { household } = useSession();
  const region = useRegion();
  return useLive<{ allergens: Allergen[]; mine: MemberAllergy[] }>(`allergies:${household!.id}:${region}`, async () => {
    const [a, r, m] = await Promise.all([
      supabase.from('allergens').select('key, name_fr, name_en').order('position'),
      supabase.from('allergen_regions').select('allergen, position, name_fr, name_en').eq('region', region),
      supabase.from('member_allergies').select(ALLERGY_COLUMNS).order('created_at'),
    ]);
    // An older server has no allergen_regions: the list as it was.
    const regional = r.error ? [] : (r.data ?? []) as AllergenRegionRow[];
    return { allergens: regionalAllergens(must(a) as Omit<Allergen, 'major'>[], regional), mine: must(m) as MemberAllergy[] };
  }, [{ table: 'member_allergies' }]);
}

/** One chip as it stands: on or off, and what it toggles. */
export interface NoEatChipState extends NoEatChip {
  on: boolean;
}

/** A pick that isn't one of the chips (found by search, or from before): shown on, with a remove button. */
export interface NoEatExtra {
  id: string;
  label: string;
  remove: () => Promise<void>;
}

/**
 * This person's "I don't eat" picks: the two chip groups, the extras, and the
 * search. Writes go straight to the database; `onError` hears of a failed one.
 */
export function useNoEat(query: string, onError: () => void) {
  const { userId, household } = useSession();
  const chips = noEatAllergiesFor(useRegion());
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data: allergies, set: setAllergies } = useAllergies();
  const { data: groups } = useIngredientGroups();
  const { data: rules, set: setRules } = useLive<TasteRule[]>(`tastes:${userId}`, async () =>
    must(await supabase.from('taste_rules').select('*').eq('user_id', userId!).order('created_at')) as TasteRule[]);

  const mine = (allergies?.mine ?? []).filter((a) => a.user_id === userId);
  const never = (rules ?? []).filter((r) => r.kind === 'never');
  const itemOf = (chip: NoEatChip) => (chip.item ? catalog?.index.find(chip.item) ?? null : null);

  const ruleOf = (chip: NoEatChip) => (chip.group
    ? never.find((r) => r.group_key === chip.group)
    : never.find((r) => !!r.product_id && r.product_id === itemOf(chip)?.id));

  const addAllergies = async (keys: string[]) => {
    const { data: rows, error } = await supabase.from('member_allergies')
      .insert(keys.map((allergen) => ({ allergen }))).select(ALLERGY_COLUMNS);
    if (error || !rows) onError();
    else setAllergies((d) => d && { ...d, mine: [...d.mine, ...(rows as MemberAllergy[])] });
  };
  const removeAllergies = async (rows: MemberAllergy[]) => {
    const ids = rows.map((r) => r.id);
    setAllergies((d) => d && { ...d, mine: d.mine.filter((x) => !ids.includes(x.id)) });
    const { error } = await supabase.from('member_allergies').delete().in('id', ids);
    if (error) onError();
  };

  const addNever = async (fields: { value: string; product_id?: string; group_key?: string }) => {
    const { data: row, error } = await supabase.from('taste_rules')
      .upsert({ user_id: userId, kind: 'never', ...fields }, { onConflict: 'user_id,kind,value' })
      .select('*').single();
    if (error || !row) onError();
    else setRules((rs) => [...(rs ?? []).filter((r) => r.id !== row.id), row as TasteRule]);
  };
  const removeNever = async (r: TasteRule) => {
    setRules((rs) => rs && rs.filter((x) => x.id !== r.id));
    const { error } = await supabase.from('taste_rules').delete().eq('id', r.id);
    if (error) onError();
  };
  const addProduct = (p: Product) => (never.some((r) => r.product_id === p.id) ? Promise.resolve() : addNever({ value: p.name_fr, product_id: p.id }));
  const addGroup = (g: IngredientGroup) => (never.some((r) => r.group_key === g.key) ? Promise.resolve() : addNever({ value: g.name_fr, group_key: g.key }));

  const allergyChips: NoEatChipState[] = chips.map((chip) => ({
    ...chip, on: mine.some((a) => !!a.allergen && chip.allergens!.includes(a.allergen)),
  }));
  // An item chip shows once the catalogue has the item.
  const oftenChips: NoEatChipState[] = NO_EAT_OFTEN
    .filter((chip) => !chip.item || !!itemOf(chip))
    .map((chip) => ({ ...chip, on: !!ruleOf(chip) }));

  const toggle = async (chip: NoEatChip) => {
    if (chip.allergens) {
      const chosen = mine.filter((a) => !!a.allergen && chip.allergens!.includes(a.allergen));
      await (chosen.length ? removeAllergies(chosen) : addAllergies(chip.allergens));
      return;
    }
    const rule = ruleOf(chip);
    if (rule) return removeNever(rule);
    if (chip.group) {
      const g = groups?.find((x) => x.key === chip.group);
      if (g) await addGroup(g);
      return;
    }
    const p = itemOf(chip);
    if (p) await addProduct(p);
  };

  return {
    loading: !allergies || !rules,
    allergyChips,
    oftenChips,
    toggle,
    addProduct,
    addGroup,
    /** Picks that aren't chips, by locale. */
    extras(locale: string): { allergies: NoEatExtra[]; never: NoEatExtra[] } {
      const chipAllergens = chips.flatMap((c) => c.allergens ?? []);
      const chipRules = new Set(NO_EAT_OFTEN.map((c) => ruleOf(c)?.id).filter(Boolean));
      const allergyLabel = (a: MemberAllergy) => {
        if (a.allergen) {
          const x = allergies?.allergens.find((e) => e.key === a.allergen);
          return x ? (locale === 'fr' ? x.name_fr : x.name_en) : a.allergen;
        }
        if (a.group_key) {
          const g = groups?.find((x) => x.key === a.group_key);
          return g ? groupName(g, locale) : a.group_key;
        }
        const p = a.ingredient ? catalog?.index.ofIngredient(a.ingredient) : undefined;
        return p ? productName(p, locale) : a.ingredient ?? '';
      };
      const ruleLabel = (r: TasteRule) => {
        const g = r.group_key ? groups?.find((x) => x.key === r.group_key) : undefined;
        if (g) return groupName(g, locale);
        const p = r.product_id ? catalog?.index.get(r.product_id) : undefined;
        return p ? productName(p, locale) : r.value;
      };
      return {
        allergies: mine.filter((a) => !a.allergen || !chipAllergens.includes(a.allergen))
          .map((a) => ({ id: a.id, label: allergyLabel(a), remove: () => removeAllergies([a]) })),
        never: never.filter((r) => !chipRules.has(r.id))
          .map((r) => ({ id: r.id, label: ruleLabel(r), remove: () => removeNever(r) })),
      };
    },
    /** What the search finds that isn't picked yet: groups first ("Cheese (all)"), then items. */
    results: {
      groups: searchGroups(groups ?? [], query).filter((g) => !never.some((r) => r.group_key === g.key)),
      products: searchProducts(catalog, query, { limit: 6 }).results.filter((p) => !never.some((r) => r.product_id === p.id)),
    },
    /** Garlic is in most recipes: the screen says so when it's ruled out. */
    garlic: avoidsGarlic(never, catalog ?? null),
  };
}
