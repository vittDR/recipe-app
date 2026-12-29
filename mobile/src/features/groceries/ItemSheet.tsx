// Tap on a list item: its name and where it comes from, its amount on the
// list (the trash removes it), then its details in one card: the aisle
// (a household's own item, or a line typed freely, can be moved; a catalogue
// item can't), and where the household's market has prices
// (shared/lib/prices.ts), the base unit, the reference price and "Your
// price" (design handoff "Prix manquants", screens 03–09 and 19).
//
// - Reference price: the market's (Open Food Facts, or a typical price where
//   it's thin), or "Add a price check" for a catalogue item that has none.
//   Once the household sent a check for it, "Check sent" until the import
//   brings a reference.
// - Your price: typed in the line itself; while set, it's what the pill and
//   the Estimated prices sheet use, and the reference dims. It's per the unit
//   the item is on the list in (ownPriceUnit: 1 bottle, per bottle), and kept
//   with that unit for the household. One that can't cost the amount as it's
//   now written gives way to the reference, or to a new price.
// - Under the card, once a price is saved and there's no reference or the two
//   clearly differ (logic/prices.ts, differsFromReference), a card asking for
//   a price check, until it's closed for that item.
import { useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { isSupported as canCheckPrices } from 'expo-text-extractor';
import { parseSectionKey, storeKey } from '@logic/groceries.ts';
import { differsFromReference, isMeasured, ownPriceUnit, priceUnitOf, type CostLine, type OwnPriceUnit } from '@logic/prices.ts';
import { unitsFor, type Product } from '@logic/products.ts';
import { useI18n } from '@platform/i18n';
import { supabase } from '@platform/supabase';
import { useLastSighting, type HouseholdPrices } from '@shared/lib/householdPrices.ts';
import { UNPRICED_AISLES, type Prices } from '@shared/lib/prices.ts';
import type { GroceryCatalog } from '@shared/lib/products.ts';
import { useRegion } from '@shared/lib/region.ts';
import { useAmount } from '@shared/lib/units.ts';
import { Button, Chip, ChipRow, Icon, IconTile, ITEM, Press, Section, Sheet, T, Tag, type IconName } from '@/components/ui.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';
import { AmountControl, type Amount } from './GroceryControls.tsx';
import { sectionKeyOf, useSectionTitle, type ListItem } from './GrocerySheets.tsx';

export function ItemSheet({
  item, line, catalog, onClose, onClosed, onChange, onRemove, onMoved, prices, own, sightingVersion, onSighting,
}: {
  item: ListItem | null;
  /** The item's line in the list's cost. */
  line: CostLine | undefined;
  catalog: GroceryCatalog | null;
  onClose: () => void;
  onClosed?: () => void;
  onChange: (item: ListItem, a: Amount) => void;
  onRemove: (item: ListItem) => void;
  onMoved: () => void;
  /** Null: the household's market has no prices, and no price line shows. */
  prices: Prices | null;
  own: HouseholdPrices;
  /** Bumped after a price check is sent, to read it again. */
  sightingVersion: number;
  /** "Add a price check": the sheet closes, the flow opens (shared catalogue items only). */
  onSighting: (item: ListItem, product: Product) => void;
}) {
  const region = useRegion();
  const { t } = useI18n();
  const { c } = useTheme();
  const product = item?.product_id ? catalog?.index.get(item.product_id) : undefined;
  const priced = !!prices && !!product;
  const sent = useLastSighting(priced ? product!.id : null, priced, sightingVersion);

  return (
    <Sheet open={!!item} onClose={onClose} onClosed={onClosed} label={item?.display ?? ''}>
      {item && (
        <>
          <T v="title-m" accessibilityRole="header">{item.display}</T>
          {product && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), marginTop: space(2) }}>
              <Icon name={product.household_id ? 'home' : 'lock'} size={13} color={c.muted} />
              <T v="callout" color="muted">{t(product.household_id ? 'prices.origin.household' : 'prices.origin.catalog')}</T>
            </View>
          )}

          <Section label={t('prices.onList')}>
            <View style={{ flexDirection: 'row' }}>
              <AmountControl name={item.display} amount={{ quantity: item.quantity, unit: item.unit }}
                units={product ? unitsFor(product) : unitsFor({ default_aisle: item.aisle }, region)}
                onAdd={() => undefined} onChange={(a) => onChange(item, a)}
                onRemove={() => { onRemove(item); onClose(); }} />
            </View>
          </Section>

          <Details key={item.id} item={item} line={line} product={product} catalog={catalog} onMoved={onMoved} prices={priced ? prices : null}
            own={own} sent={sent} onSighting={() => product && onSighting(item, product)} />
        </>
      )}
    </Sheet>
  );
}

function Details({ item, line, product, catalog, onMoved, prices, own, sent, onSighting }: {
  item: ListItem;
  line: CostLine | undefined;
  product: Product | undefined;
  catalog: GroceryCatalog | null;
  onMoved: () => void;
  prices: Prices | null;
  own: HouseholdPrices;
  sent: ReturnType<typeof useLastSighting>;
  onSighting: () => void;
}) {
  const { t, locale } = useI18n();
  const { unitLabel } = useAmount();
  const { c } = useTheme();
  const title = useSectionTitle(catalog);
  // The section just picked shows at once, until the item reloads in its new place.
  const saved = product ? sectionKeyOf(catalog, product) : item.store_id ? storeKey(item.store_id) : item.aisle;
  const [picked, setPicked] = useState<{ from: string; key: string } | null>(null);
  const at = `${item.id}:${saved}`;
  const current = picked?.from === at ? picked.key : saved;
  // A household's own item, or a line typed freely, can move; the catalogue's can't.
  const movable = !product || !!product.household_id;
  const [moving, setMoving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const move = async (key: string) => {
    if (key === current) return;
    setPicked({ from: at, key });
    const { store, aisle } = parseSectionKey(key);
    const { error } = product
      ? await supabase.rpc('set_product_section', { p_product: product.id, p_aisle: aisle, p_store: store })
      : await supabase.from('grocery_items').update({ store_id: store, ...(aisle ? { aisle } : {}) }).eq('id', item.id);
    if (error) setPicked(null);
    onMoved();
  };

  const reference = prices && product ? prices.index.get(product.id) ?? null : null;
  const stored = product ? own.byProduct.get(product.id) ?? null : null;
  // Only a price that costs the item as it's on the list (any, where no price could).
  const mine = stored && (!isMeasured(item) || (line?.price?.source === 'household' && line.cost)) ? stored : null;
  // A new price is per the list's unit; the one set shows in its own.
  const listUnit = product ? ownPriceUnit(item.unit, priceUnitOf(product.price_unit, product.default_unit)) : null;
  const unit = mine && !editing ? mine.unit : listUnit;
  const per = (u: OwnPriceUnit) => (u === 'kg' || u === 'l' || u === 'piece' ? t(`prices.per.${u}`) : unitLabel(u, 1));
  const unitName = (u: OwnPriceUnit) => {
    const name = u === 'kg' || u === 'l' || u === 'piece' ? t(`prices.units.${u}`) : unitLabel(u, 1);
    return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  };
  // Hygiene and household have no reference price and take no price checks: only "Your price".
  const shareable = !!product?.price_category && !product.household_id && !UNPRICED_AISLES.has(item.aisle);
  const perUnit = (v: number, u: OwnPriceUnit) => `${prices!.formatOne(v)} / ${per(u)}`;
  const pendingCheck = !reference && !!sent;
  const nudge = canCheckPrices && !!prices && !!mine && !mine.nudge_dismissed && shareable && !sent
    && (!reference || differsFromReference(mine, reference));

  const startEditing = () => {
    setDraft(mine && mine.unit === listUnit ? String(mine.price).replace('.', locale === 'fr' ? ',' : '.') : '');
    setEditing(true);
  };
  const commit = async () => {
    if (!product || !unit) return;
    const value = Number(draft.replace(',', '.').replace(/[^0-9.]/g, ''));
    setEditing(false);
    if (!draft.trim()) {
      if (mine) await own.set(product.id, unit, null);
      return;
    }
    if (value > 0 && value < 100000) await own.set(product.id, unit, value);
  };

  return (
    <>
      <Section label={t('prices.details')}>
        <View style={[styles.card, { backgroundColor: c.surface }]}>
          <Line label={t('prices.aisle')} first
            onPress={movable ? () => setMoving((m) => !m) : undefined}
            value={<T weight="600" style={styles.value} numberOfLines={1}>{title(current)}</T>}
            chevron={movable ? (moving ? 'up' : 'down') : undefined} />
          {movable && moving && (
            <Reanimated.View entering={ITEM.entering} exiting={ITEM.exiting} style={{ paddingBottom: space(4) }}>
              <ChipRow>
                {(catalog?.sectionOrder ?? []).map((key) => (
                  <Chip key={key} pressed={key === current} onPress={() => void move(key)}>{title(key)}</Chip>
                ))}
              </ChipRow>
            </Reanimated.View>
          )}

          {prices && unit && (
            <>
              <Line label={t('prices.baseUnit')} value={<T weight="600" style={styles.value}>{unitName(unit)}</T>} />

              {shareable && (
                <Line label={t('prices.reference')}
                  sub={reference ? undefined : t('prices.referenceSub')}
                  value={reference ? (
                    <View style={{ alignItems: 'flex-end' }}>
                      <T weight="600" color={mine ? 'muted' : 'ink'} style={styles.value}>{perUnit(reference.median, reference.unit)}</T>
                      <T v="footnote" color="muted">{reference.source === 'estimate' ? t('prices.referenceEstimate') : t('prices.sourceName')}</T>
                    </View>
                  ) : pendingCheck ? (
                    <View style={{ alignItems: 'flex-end', gap: space(1) }}>
                      <Tag icon="check">{t('prices.sent')}</Tag>
                      {sent!.unit_price !== null && sent!.unit && (
                        <T v="footnote" color="muted">{t('prices.sentSub', { price: perUnit(sent!.unit_price, sent!.unit) })}</T>
                      )}
                    </View>
                  ) : canCheckPrices ? (
                    <Button small variant="text" icon="camera" onPress={onSighting} style={styles.action}>{t('prices.sighting')}</Button>
                  ) : (
                    // The web can't read the shelf tag, so no price check there (docs/PRICES.md).
                    <T color="muted" style={styles.value}>{t('prices.noPrice')}</T>
                  )} />
              )}

              <Line label={t('prices.mine')}
                sub={reference ? t('prices.mineSubOverride') : t('prices.mineSub')}
                value={editing ? (
                  <View style={[styles.field, { borderColor: c['accent-border'], backgroundColor: c.surface }]}>
                    <TextInput autoFocus value={draft} onChangeText={setDraft} keyboardType="decimal-pad" returnKeyType="done"
                      onSubmitEditing={() => void commit()} accessibilityLabel={t('prices.priceLabel', { unit: per(unit) })}
                      style={[type.body, { color: c.ink, fontWeight: '600', width: 60, textAlign: 'right', padding: 0 }]} />
                    <T v="callout" color="muted">{`${prices.symbol} / ${per(unit)}`}</T>
                  </View>
                ) : mine ? (
                  <Press onPress={startEditing} accessibilityLabel={`${t('prices.mine')}, ${perUnit(mine.price, mine.unit)}`}
                    style={{ alignItems: 'flex-end' }}>
                    <T weight="600" style={styles.value}>{perUnit(mine.price, mine.unit)}</T>
                    <T v="caption" color="sage-strong">{t('prices.mineApplied')}</T>
                  </Press>
                ) : (
                  <Button small variant="text" icon="pencil" onPress={startEditing} style={styles.action}>{t('prices.enter')}</Button>
                )} />
            </>
          )}
        </View>
        {editing && (
          <View style={{ alignItems: 'flex-end', marginTop: space(2) }}>
            <Button small variant="text" onPress={() => void commit()}>{t('prices.ok')}</Button>
          </View>
        )}
        {pendingCheck && !editing && (
          <T v="footnote" color="muted" style={{ marginTop: space(3), marginHorizontal: space(1) }}>{t('prices.sentNote')}</T>
        )}
      </Section>

      {nudge && product && (
        <Reanimated.View entering={ITEM.entering} exiting={ITEM.exiting}
          style={[styles.card, styles.nudge, { backgroundColor: c.surface }]}>
          <IconTile name="camera" tone="sage" />
          <View style={{ flex: 1, gap: space(1) }}>
            <T weight="600" style={{ paddingRight: space(6) }}>{t(reference ? 'prices.nudge.diffTitle' : 'prices.nudge.shareTitle')}</T>
            <T v="callout" color="muted">{t(reference ? 'prices.nudge.diffBody' : 'prices.nudge.shareBody')}</T>
            <Button small variant="text" onPress={onSighting} style={[styles.action, { alignSelf: 'flex-start', marginTop: space(1) }]}>
              {t('prices.nudge.cta')}
            </Button>
          </View>
          <Press onPress={() => void own.dismissNudge(product.id)} accessibilityLabel={t('prices.nudge.dismiss')} hitSlop={10}
            style={{ position: 'absolute', top: space(4), right: space(4) }}>
            <Icon name="x" size={16} color={c.muted} />
          </Press>
        </Reanimated.View>
      )}
    </>
  );
}

/** One line of the details card: label (and a line under it) on the left, value or action on the right. */
function Line({ label, sub, value, first, onPress, chevron }: {
  label: string; sub?: string; value: ReactNode; first?: boolean; onPress?: () => void; chevron?: IconName;
}) {
  const { c } = useTheme();
  const body = (
    <View style={[styles.line, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
      {/* The label wraps, so the value keeps its width ("3,50 € / bouteille"). */}
      <View style={{ flex: 1, minWidth: 76, gap: 2 }}>
        <T>{label}</T>
        {sub && <T v="footnote" color="muted">{sub}</T>}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), flexShrink: 1 }}>
        {value}
        {chevron && <Icon name={chevron} size={16} color={c.faint} />}
      </View>
    </View>
  );
  return onPress ? <Press onPress={onPress} accessibilityLabel={label}>{body}</Press> : body;
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, paddingHorizontal: space(5) },
  line: { flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: 52, paddingVertical: space(3) },
  value: { fontSize: 15.5, fontVariant: ['tabular-nums'], textAlign: 'right' },
  action: { paddingHorizontal: 0, minHeight: 36 },
  field: { flexDirection: 'row', alignItems: 'center', gap: space(1), height: 34, paddingHorizontal: space(3), borderRadius: 10, borderWidth: 1.6 },
  nudge: { flexDirection: 'row', gap: space(4), paddingVertical: space(5), marginTop: space(4) },
});
