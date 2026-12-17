// The household's people (design/HANDOFF-redesign.md §7), shared with the
// native app: you, on your card at the top of Us, and each other member, on
// their page under Household, with their diet, what they never eat and their
// allergies. Others' diet and "never" rules are
// readable by the household (taste_rules_household_read), their allergies too
// (member_allergies_select); what they love stays theirs.
import { DAY_MS } from '@logic/time.ts';
import { useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { useRegion } from './region.ts';
import { allergyChanges, allergyLabel, loadAllergens, type Allergen, type MemberAllergy } from './noEat.ts';
import { ruleLabel, useGroceryCatalog, useIngredientGroups } from './products.ts';
import type { Diet, TasteRule } from './types.ts';
import { dietOf } from './diet.ts';

type Allergy = Omit<MemberAllergy, 'id'>;

interface PeopleData {
  rules: TasteRule[];
  allergies: Allergy[];
  allergens: Allergen[];
}

export interface Person {
  userId: string;
  name: string;
  color: string;
  joinedAt: string;
  diet: Diet | null;
  /** Diet, no-eats and allergies, as their card's chips read. */
  chips: { key: string; label: string }[];
}

/** "Mushrooms (all)" reads "mushrooms" in a chip. */
const short = (s: string, locale: string) => s.replace(/\s*\(.*\)$/, '').toLocaleLowerCase(locale);

/** A rule's name: its group or catalogue item in the app's language, else the text it was saved with. */
export function useRuleName() {
  const { locale } = useI18n();
  const { household } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
  return (r: Pick<TasteRule, 'group_key' | 'product_id' | 'value'>) => ruleLabel(r, catalog, groups, locale);
}

/** "3 weeks ago", "yesterday": when someone joined, roughly. */
export function joinedAgo(iso: string, locale: string): string {
  const days = Math.round((new Date(iso).getTime() - Date.now()) / DAY_MS);
  const rel = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const ago = -days;
  if (ago < 7) return rel.format(days, 'day');
  if (ago < 60) return rel.format(Math.round(days / 7), 'week');
  if (ago < 730) return rel.format(Math.round(days / 30), 'month');
  return rel.format(Math.round(days / 365), 'year');
}

export function usePeople() {
  const { t, locale } = useI18n();
  const { userId, members, household, memberColor } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
  const nameOf = useRuleName();
  const region = useRegion();
  const ids = members.map((m) => m.user_id);
  const { data, reload } = useLive<PeopleData>(ids.length ? `people:${household!.id}:${region}:${ids.join(',')}` : null, async () => {
    const [r, a, allergens] = await Promise.all([
      supabase.from('taste_rules').select('*').in('user_id', ids).order('created_at'),
      supabase.from('member_allergies').select('user_id, allergen, ingredient, group_key').in('user_id', ids).order('created_at'),
      loadAllergens(region),
    ]);
    return { rules: must(r) as TasteRule[], allergies: must(a) as Allergy[], allergens };
  }, allergyChanges(ids));

  const allergyName = (a: Allergy) => allergyLabel(a, { allergens: data?.allergens, groups, catalog }, locale);

  const person = (m: (typeof members)[number]): Person => {
    const rules = (data?.rules ?? []).filter((r) => r.user_id === m.user_id);
    const diet = dietOf(rules, null);
    return {
      userId: m.user_id,
      name: m.profile.first_name,
      color: memberColor(m.user_id),
      joinedAt: m.joined_at,
      diet,
      chips: [
        ...(diet && diet !== 'everything' ? [{ key: 'diet', label: t(`tastes.diets.${diet}`) }] : []),
        ...rules.filter((r) => r.kind === 'never').map((r) => ({ key: `n:${r.id}`, label: t('us.without', { item: short(nameOf(r), locale) }) })),
        ...(data?.allergies ?? []).filter((a) => a.user_id === m.user_id)
          .map((a, i) => ({ key: `a:${i}`, label: t('us.allergic', { item: short(allergyName(a), locale) }) })),
      ],
    };
  };

  const me = members.find((m) => m.user_id === userId);
  return {
    me: me ? person(me) : null,
    others: members.filter((m) => m.user_id !== userId).map(person),
    /** Your own rules, every kind. */
    rules: (data?.rules ?? []).filter((r) => r.user_id === userId),
    loading: !data,
    reload,
  };
}

/**
 * Names the people a "waiting" notification is about: "Noa is waiting",
 * "Noa and Léa are waiting", or before anyone joins, the household
 * ("Someone in Sam & Noa is waiting"). People are named, never "your partner".
 */
export function useWaitingLabel(): string {
  const { t } = useI18n();
  const { partners, household } = useSession();
  const names = partners.map((p) => p.profile.first_name).filter(Boolean);
  if (names.length === 0) return t('notifications.waitingHousehold', { household: household?.name ?? '' });
  if (names.length === 1) return t('notifications.waiting', { name: names[0] });
  return t('notifications.waitingMany', { names: names.slice(0, -1).join(', '), last: names[names.length - 1] });
}
