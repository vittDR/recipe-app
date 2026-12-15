// The Groceries tab (the native app's app/(tabs)/groceries.tsx is the
// reference): the household's live list, by aisle / recipe / A–Z, stores as
// sections; search to add; quantities; checking off into the cart; usuals.
// The list, its changes and search are shared (lib/groceryList.ts).
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GroupMode } from '@logic/groceries.ts';
import { productName, unitsFor } from '@logic/products.ts';
import { AmountControl, AmountSheet, Highlight, SwipeRow, SyncIcon } from '../components/GroceryControls.tsx';
import { CreateItemSheet, ItemSheet, sectionKeyOf, UsualsSheet, useSectionTitle } from '../components/GrocerySheets.tsx';
import { Icon } from '../components/Icon.tsx';
import { Avatar, Button, Checkbox, CreateRow, dismissToast, ListRow, ProgressBar, Screen, SearchField, Section, Segmented, Spinner, TabHeader, toast } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { groceryPresence, seenAt, useGroceryList } from '../lib/groceryList.ts';
import { withMotion } from '../lib/navMotion.ts';
import { useSession } from '../lib/session.tsx';
import { useAmount } from '../lib/units.ts';

/**
 * While the tab is on screen (shown, the page visible), tell the server, so
 * "added to the list" pushes skip this person; remember when they last saw
 * the list, for the dots on items others added since.
 */
function usePresence(hid: string, userId: string) {
  const [seenBefore, setSeenBefore] = useState(() => seenAt(hid));
  useEffect(() => {
    const presence = groceryPresence(hid, userId, setSeenBefore);
    presence.here();
    const onVisibility = () => (document.visibilityState === 'visible' ? presence.back() : presence.away());
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      presence.away();
    };
  }, [hid, userId]);
  return seenBefore;
}

/** A section's key ("dairy", a store id, a letter) as a CSS name, for moving it (withMotion). */
const motionName = (part: string, key: string) => `${part}-${[...key].map((ch) => ch.codePointAt(0)!.toString(36)).join('-') || 'none'}`;
const named = (name: string) => ({ className: 'list vt-move', style: { '--vt': name } as CSSProperties });

export function GroceriesScreen() {
  const { t, tn, locale } = useI18n();
  const { userId, household, memberName, memberColor, members, isCatalogAdmin: isAdmin } = useSession();
  const { amount } = useAmount();
  const hid = household!.id;
  const seenBefore = usePresence(hid, userId!);
  const {
    queue, status, reloadAll, catalog, data, loading, mode, setMode, query, setQuery, creating, setCreating,
    productOf, items, cart, onListByProduct, groups: sections, total, recipeTitleOf,
    add, change, toggle, remove, clearCart, create,
    parsed, typedName, typedFor, results, exact, submit, notSaved, isNewSince,
  } = useGroceryList({
    newId: () => crypto.randomUUID(), tick: () => navigator.vibrate?.(8), toast, dismissToast,
    // At once: the line glides into the bag (or back), the others close the gap.
    animateToggle: withMotion,
  });
  const [searching, setSearching] = useState(false);
  const [usualsOpen, setUsualsOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [amountId, setAmountId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const sectionTitleOf = useSectionTitle(catalog);

  const closeSearch = () => {
    setSearching(false);
    setQuery('');
    searchRef.current?.blur();
  };

  const openItem = items.find((i) => i.id === openId) ?? null;
  const amountItem = items.find((i) => i.id === amountId) ?? null;
  const amountProduct = productOf(amountItem?.product_id ?? null);
  const isNew = isNewSince(seenBefore);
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
                    : mode === 'recipe' ? recipeTitleOf(section.key)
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
        onMoved={() => void reloadAll()} />
      <AmountSheet open={!!amountItem} title={t('groceries.amountOf', { name: amountItem?.display ?? '' })}
        value={{ quantity: amountItem?.quantity ?? null, unit: amountItem?.unit ?? null }}
        units={amountProduct ? unitsFor(amountProduct) : unitsFor({ default_aisle: amountItem?.aisle ?? 'other' }, household?.region)}
        onClose={() => setAmountId(null)} onDone={(a) => { if (amountItem) change(amountItem, a); setAmountId(null); }} />
    </Screen>
  );
}

