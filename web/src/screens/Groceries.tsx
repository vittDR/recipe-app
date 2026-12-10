import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { groupGroceries, splitCart, type GroupMode } from '@logic/groceries.ts';
import { parseIngredientLine } from '@logic/ingredients.ts';
import type { ListOp } from '@logic/listsync.ts';
import { defaultAmount, ProductIndex, productName, sectionOf, unitsFor, type Product } from '@logic/products.ts';
import { AmountControl, AmountSheet, Highlight, SwipeRow, SyncIcon, type Amount } from '../components/GroceryControls.tsx';
import { CreateItemSheet, ItemSheet, sectionKeyOf, UsualsSheet, useSectionTitle, type ListItem } from '../components/GrocerySheets.tsx';
import { Icon } from '../components/Icon.tsx';
import { Avatar, Button, Checkbox, CreateRow, dismissToast, ListRow, ProgressBar, Screen, SearchField, Section, Segmented, Spinner, TabHeader, toast } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { recipeTitle } from '../lib/recipeText.ts';
import { useLive } from '../lib/hooks.ts';
import { listQueue, useListQueue, withQueue } from '../lib/listQueue.ts';
import { withMotion } from '../lib/navMotion.ts';
import { searchProducts, useGroceryCatalog } from '../lib/products.ts';
import { useSession } from '../lib/session.tsx';
import { must, supabase } from '../lib/supabase.ts';
import type { Aisle, GroceryRow, Recipe } from '../lib/types.ts';
import { useAmount } from '../lib/units.ts';

const MODE_KEY = 'dineamite.groceryMode';
const SEEN_KEY = 'dineamite.groceriesSeen:';
const PRESENCE_MS = 60_000;
const RESULTS = 8;

/** A section's key ("dairy", a store id, a letter) as a CSS name, for moving it (withMotion). */
const motionName = (part: string, key: string) => `${part}-${[...key].map((ch) => ch.codePointAt(0)!.toString(36)).join('-') || 'none'}`;
const named = (name: string) => ({ className: 'list vt-move', style: { '--vt': name } as CSSProperties });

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
 * While the tab is on screen, tell the server, so "added to the list"
 * pushes skip this person; remember when they last saw the list, for the
 * dots on items others added since.
 */
function usePresence(hid: string, userId: string) {
  const [seenBefore] = useState(() => readSeen(hid) ?? Date.now());
  useEffect(() => {
    let timer: number | undefined;
    const here = () => {
      void supabase.from('grocery_presence').upsert({ user_id: userId, seen_at: new Date().toISOString() });
      timer = window.setTimeout(here, PRESENCE_MS);
    };
    const away = () => {
      window.clearTimeout(timer);
      writeSeen(hid);
      void supabase.from('grocery_presence').delete().eq('user_id', userId);
    };
    const onVisibility = () => (document.visibilityState === 'visible' ? here() : away());
    here();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      away();
    };
  }, [hid, userId]);
  return seenBefore;
}

export function GroceriesScreen() {
  const { t, tn, locale } = useI18n();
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
  const searchRef = useRef<HTMLInputElement>(null);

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
  const sections = groupGroceries(toBuy, mode, catalog?.sectionOrder.length ? catalog.sectionOrder : undefined);
  const total = toBuy.length + cart.length;

  // --- changes -------------------------------------------------------------

  const add = (p: Product, amt: Amount | null) => {
    const a = amt ?? defaultAmount(p);
    const s = sectionOf(p, catalog?.prefs.get(p.id));
    navigator.vibrate?.(8);
    queue.push({
      kind: 'add', id: crypto.randomUUID(), product_id: p.id, name: p.name_fr, quantity: a.quantity, unit: a.unit,
      aisle: s.aisle, store_id: s.store_id, added_by: userId!, at: new Date().toISOString(),
    });
  };
  const change = (item: ListItem, a: Amount) => queue.push({ kind: 'patch', id: item.id, fields: { quantity: a.quantity, unit: a.unit } });
  const toggle = (item: ListItem, checked: boolean) => {
    navigator.vibrate?.(8);
    const at = new Date().toISOString();
    // At once: the line glides into the bag (or back), the others close the gap.
    withMotion(() => queue.push({
      kind: 'patch', id: item.id, fields: { checked_at: checked ? at : null, checked_by: checked ? userId : null },
    }));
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
    const id = crypto.randomUUID();
    queue.push({ kind: 'product', id, name, aisle, unit, store_id: store });
    queue.push({
      kind: 'add', id: crypto.randomUUID(), product_id: id, name, quantity: null, unit,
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
    searchRef.current?.blur();
  };

  const openItem = items.find((i) => i.id === openId) ?? null;
  const amountItem = items.find((i) => i.id === amountId) ?? null;
  const amountProduct = productOf(amountItem?.product_id ?? null);
  const notSaved = (id: string) => status === 'error' && pending.has(id);
  const isNew = (i: GroceryRow) => !!i.added_by && i.added_by !== userId && Date.parse(i.created_at) > seenBefore;
  const showList = !(searching && parsed.name);

  return (
    <Screen className="groceries">
      <TabHeader title={t('groceries.title')} right={<SyncIcon status={status} onRetry={() => queue.retry()} />} />

      <div className="row grocery-search">
        <SearchField inputRef={searchRef} value={query} onChange={setQuery} placeholder={t('groceries.addPlaceholder')}
          label={t('groceries.add')} onFocus={() => setSearching(true)} onEnter={submit} />
        {searching ? (
          <Button small variant="text" onClick={closeSearch}>{t('groceries.closeSearch')}</Button>
        ) : (
          <button type="button" className="usuals-btn" aria-label={t('groceries.usualsOpen')} onClick={() => setUsualsOpen(true)}>
            <Icon name="repeat" size={22} />
          </button>
        )}
      </div>

      {searching && !parsed.name && <p className="muted small">{t('groceries.searchHint')}</p>}

      {searching && parsed.name && (
        <div className="grocery-results">
          <div className="list" role="list" aria-label={t('groceries.suggestions')}>
            {results.map((p) => {
              const name = productName(p, locale);
              const row = onListByProduct.get(p.id);
              return (
                <ListRow key={p.id} role="listitem" className="grocery-pick"
                  title={<span className="grocery-pick__name"><Highlight text={name} query={parsed.name} /></span>}
                  meta={sectionTitleOf(sectionKeyOf(catalog, p))}
                  trailing={(
                    <AmountControl name={name} amount={row ? { quantity: row.quantity, unit: row.unit } : null} units={unitsFor(p)}
                      onAdd={() => add(p, typedFor(p))} onChange={(a) => row && change(row, a)} onRemove={() => row && remove(row)} />
                  )} />
              );
            })}
            {!exact && (
              <CreateRow role="listitem" title={t('groceries.createRow', { name: typedName })} meta={t('groceries.createRowHint')} chevron
                onClick={() => setCreating(typedName)} />
            )}
          </div>
        </div>
      )}

      {showList && (
        <>
          {total > 0 && (
            <div className="grocery-progress">
              <span className="small muted">
                {cart.length > 0 ? t('groceries.progress', { n: cart.length, total }) : tn('groceries.onList', total)}
              </span>
              {/* Takes its place before the first tick, so nothing moves when it appears. */}
              <ProgressBar value={cart.length} max={total} label={t('groceries.progress', { n: cart.length, total })} reserve />
            </div>
          )}

          <div className="grocery-mode">
            <Segmented<GroupMode> label={t('groceries.by')} value={mode} onChange={setMode} options={[
              { value: 'aisle', label: t('groceries.aisle') },
              { value: 'recipe', label: t('groceries.recipe') },
              { value: 'az', label: t('groceries.az') },
            ]} />
          </div>

          {loading && !data ? <Spinner /> : total === 0 ? (
            <div className="center mt-8">
              <span className="icon-tile icon-tile--sage empty-tile"><Icon name="basket" size={24} /></span>
              <p className="headline">{t('groceries.empty')}</p>
              <p className="muted small">{t('groceries.emptyHint')}</p>
            </div>
          ) : (
            <>
              {sections.map((section) => (
                <Section key={section.key || 'none'} motion={motionName('head', section.key)}
                  label={mode === 'aisle' ? sectionTitleOf(section.key)
                    : mode === 'recipe' ? (section.key ? data?.recipes.get(section.key) ?? '' : t('groceries.noRecipe'))
                      : section.key}>
                  <div {...named(motionName('card', section.key))}>
                    {section.items.map((item) => (
                      <SwipeRow key={item.id} label={item.display} onRemove={() => remove(item)}
                        className="vt-move" style={{ '--vt': `grocery-${item.id}` } as CSSProperties}>
                        <Checkbox ring checked={false} label={item.display} onChange={(v) => toggle(item, v)} />
                        <button type="button" className="list-row__main list-row__tap" onClick={() => setOpenId(item.id)}>
                          <span className="list-row__title grocery-row__name">
                            {isNew(item) && (
                              <span className="new-dot" style={{ background: memberColor(item.added_by) }}
                                role="img" aria-label={t('groceries.newFromOthers', { name: memberName(item.added_by) })} />
                            )}
                            {item.display}
                          </span>
                          {notSaved(item.id) && <span className="list-row__meta not-saved">{t('groceries.notSaved')}</span>}
                        </button>
                        {item.quantity !== null && (
                          <button type="button" className="grocery-row__amount" aria-label={t('groceries.amountOf', { name: item.display })}
                            onClick={() => setAmountId(item.id)}>
                            {amount(item.quantity, item.unit)}
                          </button>
                        )}
                      </SwipeRow>
                    ))}
                  </div>
                </Section>
              ))}

              {cart.length > 0 && (
                <Section label={t('groceries.inCart')} motion="head-cart"
                  action={<Button small variant="text" onClick={clearCart}>{t('groceries.clear')}</Button>}>
                  <div {...named('card-cart')}>
                    {cart.map((item) => {
                      const by = members.find((m) => m.user_id === item.checked_by);
                      return (
                        <div key={item.id} className="list-row list-row--checked vt-move" style={{ '--vt': `grocery-${item.id}` } as CSSProperties}>
                          {/* Sage whoever ticked it: the avatar says who. */}
                          <Checkbox ring checked label={item.display} onChange={(v) => toggle(item, v)} />
                          <button type="button" className="list-row__main list-row__tap" onClick={() => toggle(item, false)}>
                            <span className="list-row__title grocery-row__name">{item.display}</span>
                            {notSaved(item.id) && <span className="list-row__meta not-saved">{t('groceries.notSaved')}</span>}
                          </button>
                          <span className="grocery-row__amount muted">{amount(item.quantity, item.unit)}</span>
                          {by && (
                            <span title={t('groceries.checkedBy', { name: by.profile.first_name })}>
                              <Avatar name={by.profile.first_name} color={memberColor(by.user_id)} size="sm" />
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Section>
              )}
            </>
          )}
        </>
      )}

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
    </Screen>
  );
}

