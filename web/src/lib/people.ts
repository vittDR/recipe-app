// The people at the top of Us (design/HANDOFF-redesign.md §7), shared with the
// native app: you, and each other member as a view-only card with their diet,
// what they never eat and their allergies. Others' diet and "never" rules are
// readable by the household (taste_rules_household_read), their allergies too
// (member_allergies_select); what they love stays theirs.
import { productName } from '@logic/products.ts';
import { useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { groupName, useGroceryCatalog, useIngredientGroups } from './products.ts';
import { useTags } from './tags.ts';
import type { Diet, TasteRule } from './types.ts';

interface Allergy {
  user_id: string;
  allergen: string | null;
  ingredient: string | null;
  group_key: string | null;
}

interface PeopleData {
  rules: TasteRule[];
  allergies: Allergy[];
  allergens: { key: string; name_fr: string; name_en: string }[];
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

/** A rule's name: its group, catalogue item or tag in the app's language, else the text it was saved with. */
export function useRuleName() {
  const { locale } = useI18n();
  const { household } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
  const { tags } = useTags(household!.id);
  return (r: Pick<TasteRule, 'group_key' | 'product_id' | 'tag' | 'value'>) => {
    if (r.tag) return tags?.label(r.tag, locale) ?? r.value;
    const g = r.group_key ? groups?.find((x) => x.key === r.group_key) : undefined;
    if (g) return groupName(g, locale);
    const p = r.product_id ? catalog?.index.get(r.product_id) : undefined;
    return p ? productName(p, locale) : r.value;
  };
}

/** "3 weeks ago", "yesterday": when someone joined, roughly. */
export function joinedAgo(iso: string, locale: string): string {
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000);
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
  const ids = members.map((m) => m.user_id);
  const { data, reload } = useLive<PeopleData>(ids.length ? `people:${household!.id}:${ids.join(',')}` : null, async () => {
    const [r, a, e] = await Promise.all([
      supabase.from('taste_rules').select('*').in('user_id', ids).order('created_at'),
      supabase.from('member_allergies').select('user_id, allergen, ingredient, group_key').in('user_id', ids).order('created_at'),
      supabase.from('allergens').select('key, name_fr, name_en').order('position'),
    ]);
    return { rules: must(r) as TasteRule[], allergies: must(a) as Allergy[], allergens: must(e) as PeopleData['allergens'] };
  }, [{ table: 'member_allergies' }]);

  const allergyName = (a: Allergy) => {
    if (a.allergen) {
      const x = data?.allergens.find((e) => e.key === a.allergen);
      return x ? (locale === 'fr' ? x.name_fr : x.name_en) : a.allergen;
    }
    const g = a.group_key ? groups?.find((x) => x.key === a.group_key) : undefined;
    if (g) return groupName(g, locale);
    const p = a.ingredient ? catalog?.index.ofIngredient(a.ingredient) : undefined;
    return p ? productName(p, locale) : a.ingredient ?? '';
  };

  const person = (m: (typeof members)[number]): Person => {
    const rules = (data?.rules ?? []).filter((r) => r.user_id === m.user_id);
    const diet = (rules.find((r) => r.kind === 'diet')?.value ?? null) as Diet | null;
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
