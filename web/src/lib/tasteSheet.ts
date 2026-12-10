// The "I like…" / "I avoid…" sheet on Us › Preferences, shared with the
// native app (each draws it): a search, then suggested chips in three groups
// (cuisines, ingredients, dishes). Tapping toggles; Done saves the difference
// as `love` (or `never`) taste rules, the same rules Your tastes writes, so
// decks use them right away. Cuisines and dishes are rules on a recipe tag.
import { useMemo, useState } from 'react';
import { productName, searchGroups } from '@logic/products.ts';
import { useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { groupName, searchProducts, useGroceryCatalog, useIngredientGroups } from './products.ts';
import { useTags } from './tags.ts';
import { TASTE_CUISINES, TASTE_DISHES, TASTE_SUGGESTED, TASTE_SUGGESTED_GROUPS } from './tasteLists.ts';
import type { TasteRule } from './types.ts';

export type TasteVerdict = 'love' | 'never';

/** One chip: what it's about, as a rule would store it. */
export interface TasteItem {
  key: string;
  label: string;
  rule: { value: string; product_id?: string; group_key?: string; tag?: string };
}

const keyOf = (r: Pick<TasteRule, 'product_id' | 'group_key' | 'tag'>) =>
  r.tag ? `t:${r.tag}` : r.group_key ? `g:${r.group_key}` : `p:${r.product_id}`;

const RESULTS = 6;

export function useTasteSheet(kind: TasteVerdict, rules: TasteRule[], open: boolean) {
  const { t, locale } = useI18n();
  const { userId, household } = useSession();
  const save = useSave();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
  const { tags } = useTags(household!.id);
  const [query, setQuery] = useState('');
  const mine = useMemo(() => rules.filter((r) => r.kind === kind), [rules, kind]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  /** Chips picked from the search, kept in their group once the search is cleared. */
  const [picked, setPicked] = useState<TasteItem[]>([]);

  // Each time it opens: what's saved, and no search (reset while rendering, not in an effect).
  const [openFor, setOpenFor] = useState<TasteVerdict | null>(null);
  if ((open ? kind : null) !== openFor) {
    setOpenFor(open ? kind : null);
    if (open) {
      setSelected(new Set(mine.map(keyOf)));
      setQuery('');
      setPicked([]);
    }
  }

  const tagItem = (name: string): TasteItem => {
    const e = tags?.find(name);
    return { key: `t:${name}`, label: tags?.label(name, locale) ?? name, rule: { value: e?.name_fr ?? name, tag: name } };
  };
  const productItem = (id: string): TasteItem | null => {
    const p = catalog?.index.get(id);
    return p ? { key: `p:${p.id}`, label: productName(p, locale), rule: { value: p.name_fr, product_id: p.id } } : null;
  };
  const groupItem = (k: string): TasteItem | null => {
    const g = groups?.find((x) => x.key === k);
    return g ? { key: `g:${g.key}`, label: groupName(g, locale), rule: { value: g.name_fr, group_key: g.key } } : null;
  };
  const itemOf = (r: TasteRule) => (r.tag ? tagItem(r.tag) : r.group_key ? groupItem(r.group_key) : r.product_id ? productItem(r.product_id) : null);

  // Saved rules (and chips picked from the search) stay in their group so they can be untapped.
  const saved = [...mine.map(itemOf), ...picked].filter((x): x is TasteItem => !!x);
  const isTag = (x: TasteItem, list: string[]) => !!x.rule.tag && list.includes(x.rule.tag);
  const withSaved = (items: (TasteItem | null)[], belongs: (x: TasteItem) => boolean) => {
    const list = items.filter((x): x is TasteItem => !!x);
    const have = new Set(list.map((x) => x.key));
    return [...list, ...saved.filter((x) => belongs(x) && !have.has(x.key))];
  };
  const suggestedProducts = TASTE_SUGGESTED[kind]
    .map((n) => catalog?.index.find(n))
    .map((p) => (p ? productItem(p.id) : null));
  const sections = [
    { key: 'cuisines', label: t('us.cuisines'), items: withSaved(TASTE_CUISINES.map(tagItem), (x) => isTag(x, TASTE_CUISINES)) },
    {
      key: 'ingredients',
      label: t('us.ingredients'),
      items: withSaved([...(kind === 'never' ? TASTE_SUGGESTED_GROUPS.map(groupItem) : []), ...suggestedProducts],
        (x) => !x.rule.tag),
    },
    { key: 'dishes', label: t('us.dishes'), items: withSaved(TASTE_DISHES.map(tagItem), (x) => isTag(x, TASTE_DISHES)) },
  ];
  // Other tags someone saved (from an older search) still show, with the dishes.
  const shown = new Set(sections.flatMap((s) => s.items.map((x) => x.key)));
  sections[2].items.push(...saved.filter((x) => !shown.has(x.key)));

  const typed = query.trim();
  const results: TasteItem[] = typed ? [
    ...(tags?.choices(locale) ?? []).filter((c) => c.label.toLocaleLowerCase(locale).includes(typed.toLocaleLowerCase(locale)))
      .slice(0, RESULTS).map((c) => tagItem(c.name)),
    ...(kind === 'never' ? searchGroups(groups ?? [], typed).map((g) => groupItem(g.key)) : []),
    ...searchProducts(catalog, typed, { limit: RESULTS }).results.map((p) => productItem(p.id)),
  ].filter((x): x is TasteItem => !!x) : [];

  const toggle = (x: TasteItem) => {
    if (!shown.has(x.key)) setPicked((cur) => [...cur, x]);
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(x.key)) next.delete(x.key);
      else next.add(x.key);
      return next;
    });
  };

  /** Saves what changed; false when a write failed (the sheet stays open). */
  const commit = async () => {
    const all = new Map([...sections.flatMap((s) => s.items), ...results].map((x) => [x.key, x]));
    const before = new Set(mine.map(keyOf));
    const added = [...selected].filter((k) => !before.has(k)).map((k) => all.get(k)).filter((x): x is TasteItem => !!x);
    const removed = mine.filter((r) => !selected.has(keyOf(r))).map((r) => r.id);
    setBusy(true);
    try {
      const ok = await Promise.all([
        added.length ? save(supabase.from('taste_rules').upsert(added.map((x) => ({ user_id: userId, kind, ...x.rule })), { onConflict: 'user_id,kind,value' })) : true,
        removed.length ? save(supabase.from('taste_rules').delete().in('id', removed)) : true,
      ]);
      return ok.every(Boolean);
    } finally {
      setBusy(false);
    }
  };

  return { query, setQuery, sections, results, isOn: (x: TasteItem) => selected.has(x.key), toggle, count: selected.size, commit, busy };
}
