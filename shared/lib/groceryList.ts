// The Groceries tab's logic (the app's app/(tabs)/groceries.tsx draws it): the
// household's live list with this device's unsaved changes laid over it
// (listQueue.ts), grouped by aisle / recipe / A–Z with the cart apart, the
// grouping mode kept on the device, search to add, and every change (add,
// amount, tick, remove, clear the cart, create an item) through the list's
// queue. The screens bring the rows, the ids, the haptics and the toasts.
// Platform-free.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { groupGroceries, parseSectionKey, splitCart, type GroupMode } from '@logic/groceries.ts';
import { parseIngredientLine } from '@logic/ingredients.ts';
import type { ListOp } from '@logic/listsync.ts';
import { defaultAmount, ProductIndex, productName, sectionOf, type Product } from '@logic/products.ts';
import { useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { listQueue, useListQueue, withQueue } from './listQueue.ts';
import { searchProducts, useGroceryCatalog } from './products.ts';
import { recipeTitle } from './recipeText.ts';
import { readLocal, writeLocal } from './storage.ts';
import type { Aisle, GroceryRow, Recipe } from './types.ts';

const MODE_KEY = 'dineamite.groceryMode';
const SEEN_KEY = 'dineamite.groceriesSeen:';
const PRESENCE_MS = 60_000;
const RESULTS = 8;

/** A list row with its name in the reader's language. */
export type ListItem = GroceryRow & { display: string };
type Amount = { quantity: number | null; unit: string | null };

interface ListData {
  items: GroceryRow[];
  recipes: Map<string, string>;
  /** When this load started: changes saved after it are still shown from the queue. */
  startedAt: number;
}

/** When this person last saw the household's list on this device (now, the first time). */
export function seenAt(hid: string): number {
  const v = readLocal(SEEN_KEY + hid);
  return v ? Number(v) : Date.now();
}

/**
 * Telling the server this person has the list on screen, so "added to the
 * list" pushes skip them, and remembering when they last saw it, for the dots
 * on items others added since. The screen calls `here` when the list comes on
 * screen (again: `back` also re-reads when it was last seen) and `away` when it
 * goes, as its platform tells it.
 */
export function groceryPresence(hid: string, userId: string, onSeen: (at: number) => void) {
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
    // Storage unavailable: no dots next time.
    writeLocal(SEEN_KEY + hid, String(Date.now()));
    void supabase.from('grocery_presence').delete().eq('user_id', userId);
  };
  const back = () => {
    onSeen(seenAt(hid));
    here();
  };
  return { here, away, back };
}

export interface GroceryListPlatform {
  /** A new row or product id. */
  newId: () => string;
  /** A light haptic or vibration when something is added or ticked. */
  tick: () => void;
  toast: (message: string, opts?: { action?: { label: string; onClick: () => void }; duration?: number }) => void;
  dismissToast: (message: string) => void;
  /** Runs a tick or untick so the line moves to the bag (or back) and the others close the gap. */
  animateToggle?: (apply: () => void) => void;
}

export function useGroceryList({ newId, tick, toast, dismissToast, animateToggle }: GroceryListPlatform) {
  const { t, tn, locale } = useI18n();
  const { userId, household } = useSession();
  const hid = household!.id;
  const queue = listQueue(hid);
  const sync = useListQueue(hid);

  const [mode, setModeState] = useState<GroupMode>(() => (readLocal(MODE_KEY) as GroupMode) || 'aisle');
  const setMode = (m: GroupMode) => {
    setModeState(m);
    writeLocal(MODE_KEY, m);
  };
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState<string | null>(null);

  const { data: catalog, reload: reloadCatalog } = useGroceryCatalog(hid);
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
    // Removing an item clears it (listQueue.ts) rather than deleting it, so
    // every change to the list is an insert or update this filter sees.
    // Deletes (the server's purge of old history) can't be filtered and don't change the list.
    [{ table: 'grocery_items', filter: `household_id=eq.${hid}` }],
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
      kind: 'add', id: newId(), product_id: p.id, name: p.name_fr, quantity: a.quantity, unit: a.unit,
      aisle: s.aisle, store_id: s.store_id, added_by: userId!, at: new Date().toISOString(),
    });
  };
  const change = (item: ListItem, a: Amount) => queue.push({ kind: 'patch', id: item.id, fields: { quantity: a.quantity, unit: a.unit } });
  const toggle = (item: ListItem, checked: boolean) => {
    tick();
    const at = new Date().toISOString();
    const apply = () => queue.push({
      kind: 'patch', id: item.id, fields: { checked_at: checked ? at : null, checked_by: checked ? userId : null },
    });
    if (animateToggle) animateToggle(apply);
    else apply();
  };
  const remove = (item: ListItem) => {
    queue.push({ kind: 'remove', id: item.id });
    toast(t('groceries.removed', { name: item.display }), {
      action: {
        label: t('groceries.undo'),
        onClick: () => {
          if (queue.cancel((op) => op.kind === 'remove' && op.id === item.id)) return;
          // Added again (an item that never reached the server is gone), and
          // un-cleared: a removed item's row stays on the server, cleared, and the add is then a no-op.
          queue.push({
            kind: 'add', id: item.id, product_id: item.product_id, name: item.name, quantity: item.quantity, unit: item.unit,
            aisle: item.aisle, store_id: item.store_id, added_by: item.added_by ?? userId!, at: item.created_at,
          });
          queue.push({ kind: 'patch', id: item.id, fields: { cleared_at: null, checked_at: item.checked_at, checked_by: item.checked_by } });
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
    const { store, aisle: at } = parseSectionKey(section);
    const aisle: Aisle = at ?? 'other';
    const id = newId();
    queue.push({ kind: 'product', id, name, aisle, unit, store_id: store });
    queue.push({
      kind: 'add', id: newId(), product_id: id, name, quantity: null, unit,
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

  const notSaved = (id: string) => status === 'error' && pending.has(id);
  /** Added by someone else since this person last saw the list. */
  const isNewSince = (seenBefore: number) => (i: GroceryRow) => !!i.added_by && i.added_by !== userId && Date.parse(i.created_at) > seenBefore;
  /** A group's title in recipe mode: the recipe, or "No recipe". */
  const recipeTitleOf = (key: string) => (key ? data?.recipes.get(key) ?? '' : t('groceries.noRecipe'));

  /** An item moved to another aisle or store: the list and the catalogue's preferences again. */
  const reloadAll = () => Promise.all([reload(), reloadCatalog()]);

  return {
    queue, status, reloadAll, catalog, data, loading, mode, setMode, query, setQuery, creating, setCreating,
    productOf, items, toBuy, cart, onListByProduct, groups, total, recipeTitleOf,
    add, change, toggle, remove, clearCart, create,
    parsed, typedName, typedFor, results, exact, submit, notSaved, isNewSince,
  };
}
