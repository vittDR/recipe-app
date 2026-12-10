// The Groceries tab (web/src/screens/Groceries.tsx): the household's live list,
// by aisle / recipe / A–Z, stores as sections; search to add; quantities;
// checking off into the cart; usuals. Every change goes through the shared
// list queue (@web/lib/listQueue.ts): shown at once, saved in the background.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, AppState, Keyboard, LayoutAnimation, Pressable, SectionList, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { groupGroceries, splitCart, type GroupMode } from '@logic/groceries.ts';
import { parseIngredientLine } from '@logic/ingredients.ts';
import type { ListOp } from '@logic/listsync.ts';
import { defaultAmount, ProductIndex, productName, sectionOf, unitsFor, type Product } from '@logic/products.ts';
import { useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { listQueue, useListQueue, withQueue } from '@web/lib/listQueue.ts';
import { searchProducts, useGroceryCatalog } from '@web/lib/products.ts';
import { recipeTitle } from '@web/lib/recipeText.ts';
import type { Aisle, GroceryRow, Recipe } from '@web/lib/types.ts';
import { useAmount } from '@web/lib/units.ts';
import {
  Avatar, Button, Checkbox, CreateRow, dismissToast, Icon, List, ListRow, Press, ProgressBar, SearchField, Segmented, Spinner,
  T, TabHeader, toast,
} from '@/components/ui.tsx';
import { AmountControl, AmountSheet, Highlight, SwipeRow, SyncIcon, tick, type Amount } from '@/features/groceries/GroceryControls.tsx';
import { CreateItemSheet, ItemSheet, sectionKeyOf, UsualsSheet, useSectionTitle, type ListItem } from '@/features/groceries/GrocerySheets.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

const MODE_KEY = 'dineamite.groceryMode';
const SEEN_KEY = 'dineamite.groceriesSeen:';
const PRESENCE_MS = 60_000;
const RESULTS = 8;

interface ListData {
  items: GroceryRow[];
  recipes: Map<string, string>;
  /** When this load started: changes saved after it are still shown from the queue. */
  startedAt: number;
}

const readSeen = (hid: string): number | null => {
  try {
    const v = localStorage.getItem(SEEN_KEY + hid);
    return v ? Number(v) : null;
  } catch {
    return null;
  }
};
const writeSeen = (hid: string) => {
  try {
    localStorage.setItem(SEEN_KEY + hid, String(Date.now()));
  } catch {
    // storage unavailable: no dots next time
  }
};

/**
 * While the tab is on screen (focused, app in the foreground), tell the
 * server, so "added to the list" pushes skip this person; remember when they
 * last saw the list, for the dots on items others added since.
 */
function usePresence(hid: string, userId: string) {
  const [seenBefore, setSeenBefore] = useState(() => readSeen(hid) ?? Date.now());
  useFocusEffect(useCallback(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let present = false;
    const here = () => {
      present = true;
      clearTimeout(timer);
      void supabase.from('grocery_presence').upsert({ user_id: userId, seen_at: new Date().toISOString() });
      timer = setTimeout(here, PRESENCE_MS);
    };
    const away = () => {
      clearTimeout(timer);
      if (!present) return;
      present = false;
      writeSeen(hid);
      void supabase.from('grocery_presence').delete().eq('user_id', userId);
    };
    setSeenBefore(readSeen(hid) ?? Date.now());
    here();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        setSeenBefore(readSeen(hid) ?? Date.now());
        here();
      } else if (s === 'background') away();
    });
    return () => {
      sub.remove();
      away();
    };
  }, [hid, userId]));
  return seenBefore;
}

interface ListSection {
  key: string;
  title: string;
  cart?: boolean;
  data: ListItem[];
}

export default function GroceriesScreen() {
  const { t, tn, locale } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId, household, memberName, memberColor, members, isCatalogAdmin: isAdmin } = useSession();
  const { amount } = useAmount();
  const hid = household!.id;
  const queue = listQueue(hid);
  const sync = useListQueue(hid);
  const seenBefore = usePresence(hid, userId!);

  const [mode, setModeState] = useState<GroupMode>(() => {
    try {
      return (localStorage.getItem(MODE_KEY) as GroupMode) || 'aisle';
    } catch {
      return 'aisle';
    }
  });
  const setMode = (m: GroupMode) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      // storage unavailable
    }
  };
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [usualsOpen, setUsualsOpen] = useState(false);
  const [creating, setCreating] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [amountId, setAmountId] = useState<string | null>(null);
  // Reduce Motion, followed while the app is open.
  const [still, setStill] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => sub.remove();
  }, []);

  const { data: catalog, reload: reloadCatalog } = useGroceryCatalog(hid);
  const sectionTitleOf = useSectionTitle(catalog);
  const { data, loading, reload } = useLive<ListData>(
    `groceries:${hid}`,
    async () => {
      const startedAt = Date.now();
      const rows = must(await supabase.from('grocery_items').select('*').eq('household_id', hid).is('cleared_at', null)) as GroceryRow[];
      const recipeIds = [...new Set(rows.map((r) => r.recipe_id).filter(Boolean))] as string[];
      const recipes = recipeIds.length
        ? (must(await supabase.from('recipes').select('id, title, language, translations').in('id', recipeIds)) as Pick<Recipe, 'id' | 'title' | 'language' | 'translations'>[])
        : [];
      return { items: rows, recipes: new Map(recipes.map((r) => [r.id, recipeTitle(r, locale)])), startedAt };
    },
    // Deletes can't be filtered by household: any delete reloads.
    [{ table: 'grocery_items', filter: `household_id=eq.${hid}` }, { table: 'grocery_items', event: 'DELETE' }],
  );

  // Each save reloads the list (realtime does too, a little later).
  const saved = sync.recent.length ? sync.recent[sync.recent.length - 1].at : 0;
  useEffect(() => {
    if (!saved) return;
    void reload();
    if (sync.recent.some((r) => r.op.kind === 'product' && r.at === saved)) void reloadCatalog();
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps

  // Not saved after the retries: say so once, with a way to try again.
  const status = sync.status;
  useEffect(() => {
    if (status === 'error') {
      toast(t('groceries.saveFailed'), { action: { label: t('app.retry'), onClick: () => queue.retry() }, duration: 8000 });
    } else {
      dismissToast(t('groceries.saveFailed'));
    }
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Items created here but not in the catalogue yet, so they show up in search.
  const ops: ListOp[] = useMemo(() => [
    ...sync.recent.filter((r) => !data || r.at > data.startedAt).map((r) => r.op),
    ...sync.ops,
  ], [sync, data]);
  const index = useMemo(() => {
    if (!catalog) return null;
    const extra: Product[] = ops.flatMap((op) => op.kind === 'product' && !catalog.index.get(op.id)
      ? [{ id: op.id, household_id: hid, name_fr: op.name, name_en: null, aliases: [], ingredient: null, default_aisle: op.aisle, default_unit: op.unit }]
      : []);
    return extra.length ? new ProductIndex([...extra, ...catalog.products]) : catalog.index;
  }, [catalog, ops, hid]);
  const productOf = useCallback((id: string | null) => (id ? index?.get(id) : undefined), [index]);

  const { rows, pending } = useMemo(() => withQueue(data?.items ?? [], ops, hid), [data, ops, hid]);

  const items: ListItem[] = rows.map((r) => {
    const p = productOf(r.product_id);
    return { ...r, display: p ? productName(p, locale) : productName({ name_fr: r.name, name_en: null }) };
  });
  const groupable = items.map((i) => ({ ...i, name: i.display }));
  const { toBuy, cart } = splitCart(groupable);
  const onListByProduct = new Map<string, ListItem>();
  for (const i of [...toBuy].sort((a, b) => a.sort_key - b.sort_key)) if (i.product_id) onListByProduct.set(i.product_id, i);
  const groups = groupGroceries(toBuy, mode, catalog?.sectionOrder.length ? catalog.sectionOrder : undefined);
  const total = toBuy.length + cart.length;

  // --- changes -------------------------------------------------------------

  const add = (p: Product, amt: Amount | null) => {
    const a = amt ?? defaultAmount(p);
    const s = sectionOf(p, catalog?.prefs.get(p.id));
    tick();
    queue.push({
      kind: 'add', id: randomUUID(), product_id: p.id, name: p.name_fr, quantity: a.quantity, unit: a.unit,
      aisle: s.aisle, store_id: s.store_id, added_by: userId!, at: new Date().toISOString(),
    });
  };
  const change = (item: ListItem, a: Amount) => queue.push({ kind: 'patch', id: item.id, fields: { quantity: a.quantity, unit: a.unit } });
  const toggle = (item: ListItem, checked: boolean) => {
    tick();
    // At once: the line leaves for the bag (or back), the ones under it close the gap.
    if (!still) LayoutAnimation.configureNext(LayoutAnimation.create(260, 'easeInEaseOut', 'opacity'));
    queue.push({
      kind: 'patch', id: item.id,
      fields: { checked_at: checked ? new Date().toISOString() : null, checked_by: checked ? userId : null },
    });
  };
  const remove = (item: ListItem) => {
    queue.push({ kind: 'remove', id: item.id });
    toast(t('groceries.removed', { name: item.display }), {
      action: {
        label: t('groceries.undo'),
        onClick: () => {
          if (queue.cancel((op) => op.kind === 'remove' && op.id === item.id)) return;
          queue.push({
            kind: 'add', id: item.id, product_id: item.product_id, name: item.name, quantity: item.quantity, unit: item.unit,
            aisle: item.aisle, store_id: item.store_id, added_by: item.added_by ?? userId!, at: item.created_at,
          });
        },
      },
    });
  };
  const clearCart = () => {
    const ids = cart.map((i) => i.id);
    const now = new Date().toISOString();
    for (const id of ids) queue.push({ kind: 'patch', id, fields: { cleared_at: now } });
    toast(tn('groceries.cleared', ids.length), {
      action: { label: t('groceries.undo'), onClick: () => ids.forEach((id) => queue.push({ kind: 'patch', id, fields: { cleared_at: null } })) },
    });
  };
  const create = ({ name, section, unit }: { name: string; section: string; unit: string | null }) => {
    const store = section.startsWith('store:') ? section.slice('store:'.length) : null;
    const aisle: Aisle = store ? 'other' : (section as Aisle);
    const id = randomUUID();
    queue.push({ kind: 'product', id, name, aisle, unit, store_id: store });
    queue.push({
      kind: 'add', id: randomUUID(), product_id: id, name, quantity: null, unit,
      aisle, store_id: store, added_by: userId!, at: new Date().toISOString(),
    });
    setCreating(null);
    setQuery(name);
  };

  // --- search --------------------------------------------------------------

  const parsed = parseIngredientLine(query);
  // The parser lowercases; without a quantity the name is just what was typed.
  const typedName = parsed.quantity === null ? query.trim() : parsed.name;
  // "3 citronnelle": 3 in the item's own unit (a bare number reads as pieces).
  const typedFor = (p: Product): Amount | null => parsed.quantity === null ? null
    : { quantity: parsed.quantity, unit: parsed.unit === 'piece' ? defaultAmount(p).unit : parsed.unit };
  const { results, exact } = searchProducts(catalog, parsed.name, { limit: RESULTS, index });
  const submit = () => {
    const first = exact ?? results[0];
    if (first && !onListByProduct.has(first.id)) add(first, typedFor(first));
    else if (!first && parsed.name) setCreating(typedName);
  };
  const closeSearch = () => {
    setSearching(false);
    setQuery('');
    Keyboard.dismiss();
  };

  const openItem = items.find((i) => i.id === openId) ?? null;
  const amountItem = items.find((i) => i.id === amountId) ?? null;
  const amountProduct = productOf(amountItem?.product_id ?? null);
  const notSaved = (id: string) => status === 'error' && pending.has(id);
  const isNew = (i: GroceryRow) => !!i.added_by && i.added_by !== userId && Date.parse(i.created_at) > seenBefore;
  const showList = !(searching && parsed.name);

  const sections: ListSection[] = !showList || total === 0 ? [] : [
    ...groups.map((g) => ({
      key: `${mode}:${g.key || 'none'}`,
      title: mode === 'aisle' ? sectionTitleOf(g.key)
        : mode === 'recipe' ? (g.key ? data?.recipes.get(g.key) ?? '' : t('groceries.noRecipe'))
          : g.key,
      data: g.items as ListItem[],
    })),
    ...(cart.length > 0 ? [{ key: 'cart', title: t('groceries.inCart'), cart: true, data: cart as ListItem[] }] : []),
  ];

  // --- rows ----------------------------------------------------------------

  const card = { backgroundColor: c.surface };
  // Dense rows, about ten above the tab bar on a 390x844 phone.
  const rowStyle = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space(4), minHeight: 46, paddingVertical: space(1), paddingHorizontal: space(5) };

  const renderItem = ({ item, section, index: i }: { item: ListItem; section: ListSection; index: number }) => {
    const last = i === section.data.length - 1;
    const edge = [
      card,
      i > 0 ? { borderTopWidth: 0.5, borderTopColor: c.line } : { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, overflow: 'hidden' as const },
      last ? { borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl, overflow: 'hidden' as const } : null,
    ];
    const name = (struck: boolean) => (
      <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          {!struck && isNew(item) && (
            <View accessibilityRole="image" accessibilityLabel={t('groceries.newFromOthers', { name: memberName(item.added_by) })}
              style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: memberColor(item.added_by) }} />
          )}
          <T color={struck ? 'muted' : 'ink'} style={[{ flexShrink: 1 }, struck ? { textDecorationLine: 'line-through' } : null]}>{item.display}</T>
        </View>
        {notSaved(item.id) && <T v="footnote" color="danger">{t('groceries.notSaved')}</T>}
      </>
    );

    if (section.cart) {
      const by = members.find((m) => m.user_id === item.checked_by);
      return (
        <View style={[edge, rowStyle]}>
          {/* Sage whoever ticked it: the avatar says who. */}
          <Checkbox ring checked label={item.display} onChange={(v) => toggle(item, v)} />
          <Pressable style={{ flex: 1, minWidth: 0 }} accessibilityRole="button" accessibilityLabel={item.display} onPress={() => toggle(item, false)}>
            {name(true)}
          </Pressable>
          {item.quantity !== null && <T v="callout" color="muted">{amount(item.quantity, item.unit)}</T>}
          {by && (
            <View accessibilityLabel={t('groceries.checkedBy', { name: by.profile.first_name })}>
              <Avatar name={by.profile.first_name} color={memberColor(by.user_id)} size="sm" />
            </View>
          )}
        </View>
      );
    }
    return (
      <View style={edge}>
        <SwipeRow label={item.display} onRemove={() => remove(item)}>
          <View style={rowStyle}>
            <Checkbox ring checked={false} label={item.display} onChange={(v) => toggle(item, v)} />
            <Pressable style={{ flex: 1, minWidth: 0, alignSelf: 'stretch', justifyContent: 'center' }} accessibilityRole="button"
              accessibilityLabel={item.display} onPress={() => setOpenId(item.id)}>
              {name(false)}
            </Pressable>
            {item.quantity !== null && (
              <Press onPress={() => setAmountId(item.id)} accessibilityLabel={t('groceries.amountOf', { name: item.display })} hitSlop={8}>
                <T v="callout" color="muted">{amount(item.quantity, item.unit)}</T>
              </Press>
            )}
          </View>
        </SwipeRow>
      </View>
    );
  };

  // The label sits above its card, not inside it.
  const renderSectionHeader = ({ section }: { section: ListSection }) => (
    <View style={{
      marginTop: space(4), marginBottom: space(2), marginHorizontal: space(1), minHeight: 18,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    }}>
      <T v="label" color="muted" accessibilityRole="header" style={{ flexShrink: 1 }}>{section.title}</T>
      {section.cart && <Button small variant="text" onPress={clearCart}>{t('groceries.clear')}</Button>}
    </View>
  );

  // --- header: title, search, results, progress, grouping -------------------

  const header = (
    <View>
      <TabHeader title={t('groceries.title')} right={<SyncIcon status={status} onRetry={() => queue.retry()} />} />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
        <View style={{ flex: 1 }}>
          <SearchField value={query} onChange={setQuery} placeholder={t('groceries.addPlaceholder')}
            label={t('groceries.add')} onFocus={() => setSearching(true)} onEnter={submit} />
        </View>
        {searching ? (
          <Button small variant="text" onPress={closeSearch}>{t('groceries.closeSearch')}</Button>
        ) : (
          <Press onPress={() => setUsualsOpen(true)} accessibilityLabel={t('groceries.usualsOpen')}
            style={{ width: 50, height: 50, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: c['sage-soft'] }}>
            <Icon name="repeat" size={22} color={c['sage-strong']} />
          </Press>
        )}
      </View>

      {searching && !parsed.name && (
        <T v="footnote" color="muted" style={{ marginTop: space(4), marginHorizontal: space(1) }}>{t('groceries.searchHint')}</T>
      )}

      {searching && parsed.name !== '' && (
        <List style={{ marginTop: space(6) }}>
          {results.map((p) => {
            const name = productName(p, locale);
            const row = onListByProduct.get(p.id);
            return (
              <ListRow key={p.id}
                title={<Highlight text={name} query={parsed.name} />}
                meta={sectionTitleOf(sectionKeyOf(catalog, p))}
                trailing={(
                  <AmountControl name={name} amount={row ? { quantity: row.quantity, unit: row.unit } : null} units={unitsFor(p)}
                    onAdd={() => add(p, typedFor(p))} onChange={(a) => row && change(row, a)} onRemove={() => row && remove(row)} />
                )} />
            );
          })}
          {!exact && (
            <View key="create">
              <CreateRow title={t('groceries.createRow', { name: typedName })} meta={t('groceries.createRowHint')}
                onPress={() => setCreating(typedName)} />
            </View>
          )}
        </List>
      )}

      {showList && (
        <>
          {total > 0 && (
            <View accessibilityLabel={t('groceries.progress', { n: cart.length, total })} style={{ gap: space(2), marginTop: space(4) }}>
              <T v="callout" color="muted">
                {cart.length > 0 ? t('groceries.progress', { n: cart.length, total }) : tn('groceries.onList', total)}
              </T>
              {/* Sage on the list only here: the bar, the usuals tile and ticked boxes. */}
              <ProgressBar value={cart.length} max={total} color={c.sage} track={c['sage-soft']} />
            </View>
          )}
          <View style={{ marginTop: space(4) }}>
            <Segmented<GroupMode> label={t('groceries.by')} value={mode} onChange={setMode} options={[
              { value: 'aisle', label: t('groceries.aisle') },
              { value: 'recipe', label: t('groceries.recipe') },
              { value: 'az', label: t('groceries.az') },
            ]} />
          </View>
        </>
      )}
    </View>
  );

  const empty = !showList ? undefined : loading && !data ? <Spinner /> : (
    <View style={{ alignItems: 'center', marginTop: space(9), gap: space(3), paddingHorizontal: space(7) }}>
      <View style={{ width: 56, height: 56, borderRadius: radius.lg, backgroundColor: c['sage-soft'], alignItems: 'center', justifyContent: 'center', marginBottom: space(2) }}>
        <Icon name="basket" size={24} color={c['sage-strong']} />
      </View>
      <T v="headline" center>{t('groceries.empty')}</T>
      <T v="footnote" color="muted" center>{t('groceries.emptyHint')}</T>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <SectionList<ListItem, ListSection>
        sections={sections}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingTop: insets.top + space(4), paddingHorizontal: space(7), paddingBottom: insets.bottom + space(7) + 110 }}
      />

      <UsualsSheet open={usualsOpen} onClose={() => setUsualsOpen(false)} householdId={hid} catalog={catalog}
        onListByProduct={onListByProduct} onAdd={add} onChange={change} onRemove={remove} />
      <CreateItemSheet name={creating} catalog={catalog} isAdmin={isAdmin} onClose={() => setCreating(null)} onCreate={create}
        onUseExisting={(p) => { setCreating(null); setQuery(productName(p, locale)); if (!onListByProduct.has(p.id)) add(p, typedFor(p)); }} />
      <ItemSheet item={openItem} catalog={catalog} onClose={() => setOpenId(null)} onChange={change} onRemove={remove}
        onMoved={() => void Promise.all([reload(), reloadCatalog()])} />
      <AmountSheet open={!!amountItem} title={t('groceries.amountOf', { name: amountItem?.display ?? '' })}
        value={{ quantity: amountItem?.quantity ?? null, unit: amountItem?.unit ?? null }}
        units={amountProduct ? unitsFor(amountProduct) : unitsFor({ default_aisle: amountItem?.aisle ?? 'other' })}
        onClose={() => setAmountId(null)} onDone={(a) => { if (amountItem) change(amountItem, a); setAmountId(null); }} />
    </View>
  );
}
