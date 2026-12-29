// The Groceries tab: the household's live list,
// by aisle / recipe / A–Z, stores as sections; search to add; quantities;
// checking off into the cart; usuals. Every change goes through the shared
// list queue (@shared/lib/listQueue.ts): shown at once, saved in the background.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Keyboard, Pressable, SectionList, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import Reanimated, { LayoutAnimationConfig } from 'react-native-reanimated';
import { useFocusEffect, useRouter } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { GroupMode } from '@logic/groceries.ts';
import { productName, unitsFor } from '@logic/products.ts';
import { useCatalog } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { groceryPresence, seenAt, useGroceryList } from '@shared/lib/groceryList.ts';
import { DAILY_SIGHTINGS } from '@logic/sightings.ts';
import { isSupported as ocrSupported } from 'expo-text-extractor';
import { sightingsToday, useHouseholdPrices } from '@shared/lib/householdPrices.ts';
import { groceryListCost, usePrices } from '@shared/lib/prices.ts';
import { useAmount } from '@shared/lib/units.ts';
import {
  Avatar, Button, Checkbox, CreateRow, dismissToast, Icon, ITEM, List, ListRow, Press, ProgressBar, SearchField, Segmented, Spinner,
  T, TabHeader, toast,
} from '@/components/ui.tsx';
import { AmountControl, AmountSheet, Highlight, SwipeRow, SyncIcon } from '@/features/groceries/GroceryControls.tsx';
import { useStill } from '@/lib/motion.ts';
import { CreateItemSheet, sectionKeyOf, UsualsSheet, useSectionTitle, type ListItem } from '@/features/groceries/GrocerySheets.tsx';
import { ItemSheet } from '@/features/groceries/ItemSheet.tsx';
import { offerOpenPrices } from '@/features/groceries/sighting/SightingFlow.tsx';
import { PILL_H, PricePill, PriceSheet } from '@/features/groceries/PriceSheet.tsx';
import { TAB_BAR } from '@/components/Frosted.tsx';
import { tick } from '@/lib/haptics.ts';
import { radius, space, useTheme } from '@/theme/index.tsx';

/**
 * While the tab is on screen (focused, app in the foreground), tell the
 * server, so "added to the list" pushes skip this person; remember when they
 * last saw the list, for the dots on items others added since (@shared/lib/groceryList.ts).
 */
// The list's row styles, made once.
const rows = StyleSheet.create({
  // Dense rows, about ten above the tab bar on a 390x844 phone.
  row: { flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: 46, paddingVertical: space(1), paddingHorizontal: space(5) },
  top: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, overflow: 'hidden' },
  bottom: { borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl, overflow: 'hidden' },
  name: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  dot: { width: 8, height: 8, borderRadius: 4 },
  shrink: { flexShrink: 1 },
  struck: { flexShrink: 1, textDecorationLine: 'line-through' },
  fill: { flex: 1, minWidth: 0 },
  open: { flex: 1, minWidth: 0, alignSelf: 'stretch', justifyContent: 'center' },
  pressed: { opacity: 0.5 },
});

function usePresence(hid: string, userId: string) {
  const [seenBefore, setSeenBefore] = useState(() => seenAt(hid));
  useFocusEffect(useCallback(() => {
    const presence = groceryPresence(hid, userId, setSeenBefore);
    presence.back();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') presence.back();
      else if (s === 'background') presence.away();
    });
    return () => {
      sub.remove();
      presence.away();
    };
  }, [hid, userId]));
  return seenBefore;
}

/** True for the moment a line is ticked or unticked: the list's cells animate only then, not on scroll or search. */
const Moving = createContext(false);

/**
 * Each cell of the list, in place of the plain view SectionList puts around it.
 * While a line moves, the one that leaves fades out where it was, the one that
 * arrives fades in where it lands, and the rest slide to close the gap or make
 * room. (A global LayoutAnimation flew the new row in from the top of the
 * screen: the row is mounted afresh in its new section.)
 */
function Cell({ children, style, onLayout, onFocusCapture }: {
  children?: ReactNode; style?: StyleProp<ViewStyle>; onLayout?: (e: LayoutChangeEvent) => void; onFocusCapture?: ViewProps['onFocusCapture'];
}) {
  const moving = useContext(Moving);
  return (
    <Reanimated.View style={style} onLayout={onLayout} onFocusCapture={onFocusCapture}
      entering={moving ? ITEM.entering : undefined} exiting={moving ? ITEM.exiting : undefined} layout={moving ? ITEM.layout : undefined}>
      {children}
    </Reanimated.View>
  );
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
  const seenBefore = usePresence(hid, userId!);
  const still = useStill();
  // How many ticks are still moving (two quick ticks overlap).
  const [moving, setMoving] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // The list, its changes and search: shared (@shared/lib/groceryList.ts).
  const {
    queue, status, reloadAll, catalog, data, loading, mode, setMode, query, setQuery, creating, setCreating,
    productOf, items, cart, onListByProduct, groups, total, recipeTitleOf,
    add, change, toggle, remove, clearCart, create,
    parsed, typedName, typedFor, results, exact, submit, notSaved, isNewSince,
  } = useGroceryList({
    newId: randomUUID, tick, toast, dismissToast,
    // At once: the line leaves for the bag (or back), the ones under it close the gap.
    animateToggle: (apply) => {
      if (!still) {
        setMoving((n) => n + 1);
        timers.current.push(setTimeout(() => setMoving((n) => n - 1), 400));
      }
      apply();
    },
  });
  const [searching, setSearching] = useState(false);
  const [usualsOpen, setUsualsOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [amountId, setAmountId] = useState<string | null>(null);
  const [pricesOpen, setPricesOpen] = useState(false);
  const sectionTitleOf = useSectionTitle(catalog);
  const router = useRouter();
  // What the list costs (ticked or not), only where the household's market
  // has prices: nothing at all otherwise (shared/lib/prices.ts). The
  // household's own prices replace the reference; the pill shows as soon as
  // a line has a price or can be given one, with an amber "!" when the total
  // leaves some out.
  const prices = usePrices();
  const own = useHouseholdPrices(!!prices);
  const ingredients = useCatalog();
  const cost = prices && items.length ? groceryListCost(items, productOf, ingredients, prices, own.byProduct) : null;
  const costShown = !!prices && !!cost && (cost.costed > 0 || items.some((i) => !!productOf(i.product_id)));
  // Sheets open one after the other, never on top of each other: what opens
  // once the one showing is gone (Sheet's onClosed).
  const next = useRef<(() => void) | null>(null);
  // An item opened from the Estimated prices sheet goes back to it once closed.
  const backToPrices = useRef(false);
  const afterClose = () => {
    const go = next.current;
    next.current = null;
    if (go) {
      go();
      return;
    }
    // Not once nothing on the list has prices any more (its last item removed).
    if (backToPrices.current && costShown) setPricesOpen(true);
    backToPrices.current = false;
  };
  // Back from a price check: that item's sheet again, with what was sent.
  const reopen = useRef<string | null>(null);
  const [sightingVersion, setSightingVersion] = useState(0);
  const { reload: reloadOwn } = own;
  useFocusEffect(useCallback(() => {
    const id = reopen.current;
    if (!id) return;
    reopen.current = null;
    reloadOwn();
    setSightingVersion((v) => v + 1);
    setOpenId(id);
  }, [reloadOwn]));
  // The pill floats this high: 12 pt above the tab bar.
  const pillBottom = insets.bottom + TAB_BAR.bottom + TAB_BAR.height + space(4);

  const closeSearch = () => {
    setSearching(false);
    setQuery('');
    Keyboard.dismiss();
  };

  const openItem = items.find((i) => i.id === openId) ?? null;
  const amountItem = items.find((i) => i.id === amountId) ?? null;
  const amountProduct = productOf(amountItem?.product_id ?? null);
  const isNew = isNewSince(seenBefore);
  const showList = !(searching && parsed.name);

  const sections: ListSection[] = !showList || total === 0 ? [] : [
    ...groups.map((g) => ({
      key: `${mode}:${g.key || 'none'}`,
      title: mode === 'aisle' ? sectionTitleOf(g.key)
        : mode === 'recipe' ? recipeTitleOf(g.key)
          : g.key,
      data: g.items as ListItem[],
    })),
    ...(cart.length > 0 ? [{ key: 'cart', title: t('groceries.inCart'), cart: true, data: cart as ListItem[] }] : []),
  ];

  // --- rows ----------------------------------------------------------------

  // A row's card edges, made once per theme rather than for every row on every render.
  const edges = useMemo(() => ({
    card: { backgroundColor: c.surface },
    between: { borderTopWidth: 0.5, borderTopColor: c.line },
  }), [c]);

  const renderItem = ({ item, section, index: i }: { item: ListItem; section: ListSection; index: number }) => {
    const last = i === section.data.length - 1;
    const edge = [edges.card, i > 0 ? edges.between : rows.top, last ? rows.bottom : null];
    const name = (struck: boolean) => (
      <>
        <View style={rows.name}>
          {!struck && isNew(item) && (
            <View accessibilityRole="image" accessibilityLabel={t('groceries.newFromOthers', { name: memberName(item.added_by) })}
              style={[rows.dot, { backgroundColor: memberColor(item.added_by) }]} />
          )}
          <T color={struck ? 'muted' : 'ink'} style={struck ? rows.struck : rows.shrink}>{item.display}</T>
        </View>
        {notSaved(item.id) && <T v="footnote" color="danger">{t('groceries.notSaved')}</T>}
      </>
    );

    if (section.cart) {
      const by = members.find((m) => m.user_id === item.checked_by);
      return (
        <View style={[edge, rows.row]}>
          {/* Sage whoever ticked it: the avatar says who. */}
          <Checkbox ring checked label={item.display} onChange={(v) => toggle(item, v)} />
          <Pressable style={({ pressed }) => [rows.fill, pressed && rows.pressed]} accessibilityRole="button" accessibilityLabel={item.display} onPress={() => toggle(item, false)}>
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
          <View style={rows.row}>
            <Checkbox ring checked={false} label={item.display} onChange={(v) => toggle(item, v)} />
            <Pressable style={({ pressed }) => [rows.open, pressed && rows.pressed]} accessibilityRole="button"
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
      <Moving.Provider value={moving > 0}>
      <SectionList<ListItem, ListSection>
        sections={sections}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        CellRendererComponent={Cell}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        // Clear of the tab bar, and of the price pill when it floats over the list.
        contentContainerStyle={{
          paddingTop: insets.top + space(4), paddingHorizontal: space(7),
          paddingBottom: costShown && sections.length > 0 ? pillBottom + PILL_H + space(5) : insets.bottom + space(7) + 110,
        }}
      />
      </Moving.Provider>

      {/* Prices come in after the list: the pill fades in, not there when the screen opens with them. */}
      <LayoutAnimationConfig skipEntering>
        {costShown && sections.length > 0 && (
          <Reanimated.View entering={ITEM.entering} exiting={ITEM.exiting} pointerEvents="box-none"
            style={{ position: 'absolute', left: 0, right: 0, bottom: pillBottom, alignItems: 'center' }}>
            <PricePill total={cost!.costed > 0 ? cost!.total : null} left={cost!.left} prices={prices!} onPress={() => setPricesOpen(true)} />
          </Reanimated.View>
        )}
      </LayoutAnimationConfig>

      <UsualsSheet open={usualsOpen} onClose={() => setUsualsOpen(false)} householdId={hid} catalog={catalog}
        onListByProduct={onListByProduct} onAdd={add} onChange={change} onRemove={remove} />
      <CreateItemSheet name={creating} catalog={catalog} isAdmin={isAdmin} onClose={() => setCreating(null)} onCreate={create}
        onUseExisting={(p) => { setCreating(null); setQuery(productName(p, locale)); if (!onListByProduct.has(p.id)) add(p, typedFor(p)); }} />
      <ItemSheet item={openItem} line={cost?.lines.find((l) => l.key === openId)} catalog={catalog} onClose={() => setOpenId(null)} onClosed={afterClose} onChange={change} onRemove={remove}
        onMoved={() => void reloadAll()} prices={prices} own={own} sightingVersion={sightingVersion}
        onSighting={(item, product) => {
          backToPrices.current = false;
          next.current = () => void (async () => {
            // Where the photo can't be checked (the web), and past the day's
            // checks, the Open Prices app takes the price instead.
            if (!ocrSupported) {
              await offerOpenPrices(t('sighting.webTitle'), t('sighting.webBody'), t('sighting.openPrices'));
              return;
            }
            const sent = await sightingsToday(userId!).catch(() => 0);
            if (sent >= DAILY_SIGHTINGS) {
              await offerOpenPrices(t('sighting.limitTitle'), t('sighting.limitBody', { count: DAILY_SIGHTINGS }), t('sighting.openPrices'));
              return;
            }
            reopen.current = item.id;
            router.push({ pathname: '/sighting', params: { product: product.id, name: item.display } });
          })();
          setOpenId(null);
        }} />
      {prices && (
        <PriceSheet open={pricesOpen && costShown} onClose={() => setPricesOpen(false)} onClosed={afterClose} cost={cost} prices={prices}
          amountOf={(key) => { const i = items.find((x) => x.id === key); return i ? amount(i.quantity, i.unit) : ''; }}
          canPrice={(key) => !!productOf(items.find((x) => x.id === key)?.product_id ?? null)}
          onOpenItem={(key) => {
            next.current = () => {
              backToPrices.current = true;
              setOpenId(key);
            };
            setPricesOpen(false);
          }} />
      )}
      <AmountSheet open={!!amountItem} title={t('groceries.amountOf', { name: amountItem?.display ?? '' })}
        value={{ quantity: amountItem?.quantity ?? null, unit: amountItem?.unit ?? null }}
        units={amountProduct ? unitsFor(amountProduct) : unitsFor({ default_aisle: amountItem?.aisle ?? 'other' }, household?.region)}
        onClose={() => setAmountId(null)} onDone={(a) => { if (amountItem) change(amountItem, a); setAmountId(null); }} />
    </View>
  );
}
