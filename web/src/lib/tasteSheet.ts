// The "I like…" / "I avoid…" sheet on Us › Preferences, shared with the
// native app (each draws it): a search, then suggested ingredients in three
// groups (proteins, vegetables and herbs, pantry and other). Tapping toggles;
// Done saves the difference as `love` (or `never`) taste rules on a catalogue
// item or an ingredient group, the same rules Your tastes writes, so decks
// use them right away.
import { useMemo, useState } from 'react';
import { productName, searchGroups } from '@logic/products.ts';
import { useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { groupName, searchProducts, useGroceryCatalog, useIngredientGroups } from './products.ts';
import { TASTE_GROUP_SECTION, TASTE_SECTIONS, type TasteSection } from './tasteLists.ts';
import type { TasteRule } from './types.ts';

export type TasteVerdict = 'love' | 'never';

/** One chip: what it's about, as a rule would store it. */
export interface TasteItem {
  key: string;
  label: string;
  rule: { value: string; product_id?: string; group_key?: string };
}

const keyOf = (r: Pick<TasteRule, 'product_id' | 'group_key'>) =>
  r.group_key ? `g:${r.group_key}` : `p:${r.product_id}`;

const RESULTS = 6;

export function useTasteSheet(kind: TasteVerdict, rules: TasteRule[], open: boolean) {
  const { t, locale } = useI18n();
  const { userId, household } = useSession();
  const save = useSave();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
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

  const productItem = (id: string): TasteItem | null => {
    const p = catalog?.index.get(id);
    return p ? { key: `p:${p.id}`, label: productName(p, locale), rule: { value: p.name_fr, product_id: p.id } } : null;
  };
  const groupItem = (k: string): TasteItem | null => {
    const g = groups?.find((x) => x.key === k);
    return g ? { key: `g:${g.key}`, label: groupName(g, locale), rule: { value: g.name_fr, group_key: g.key } } : null;
  };
  const itemOf = (r: TasteRule) => (r.group_key ? groupItem(r.group_key) : r.product_id ? productItem(r.product_id) : null);
  /** The group a saved chip the lists don't offer goes in. */
  const sectionOf = (x: TasteItem): TasteSection['key'] => {
    if (x.rule.group_key) return TASTE_GROUP_SECTION[x.rule.group_key] ?? 'pantry';
    const aisle = x.rule.product_id ? catalog?.index.get(x.rule.product_id)?.default_aisle : undefined;
    return aisle === 'meat_fish' ? 'proteins' : aisle === 'produce' ? 'vegetables' : 'pantry';
  };

  const sections = TASTE_SECTIONS[kind].map((sec) => ({
    key: sec.key,
    label: t(`us.${sec.key}`),
    items: [
      ...sec.groups.map(groupItem),
      ...sec.items.map((n) => catalog?.index.find(n)).map((p) => (p ? productItem(p.id) : null)),
    ].filter((x): x is TasteItem => !!x),
  }));
  // Saved rules (and chips picked from the search) stay in their group so they can be untapped.
  const shown = new Set(sections.flatMap((s) => s.items.map((x) => x.key)));
  for (const x of [...mine.map(itemOf), ...picked]) {
    if (!x || shown.has(x.key)) continue;
    shown.add(x.key);
    sections.find((s) => s.key === sectionOf(x))?.items.push(x);
  }

  const typed = query.trim();
  const results: TasteItem[] = typed ? [
    ...searchGroups(groups ?? [], typed).map((g) => groupItem(g.key)),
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
