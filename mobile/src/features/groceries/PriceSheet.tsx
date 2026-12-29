// Estimated prices: every line on the list (ticked or not, priced or not),
// the dearest first, each with what's needed and its range; the lines without
// a price last, with a dash. The packs the total is worked out from stay
// behind the scenes. Then where the prices come from, the source a link
// (ODbL credit). Opened from the pill on the Groceries tab, which shows
// whenever the household's market has prices (shared/lib/prices.ts). Lines
// with no price at all are counted at the top ("1 without price"), tinted
// amber, and offer "Add a price", which opens the item's sheet. Hygiene and
// household lines offer it too, without the count or the tint: they have no
// reference price, so nothing is missing.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import type { CostLine, ListCost, PriceRange } from '@logic/prices.ts';
import { useI18n } from '@platform/i18n';
import { PRICES_SOURCE_URL, type Prices } from '@shared/lib/prices.ts';
import { Frosted } from '@/components/Frosted.tsx';
import { Button, Icon, Press, Sheet, SheetHeader, T } from '@/components/ui.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';

/** "€25 to 30": a range as a screen reader says it. */
export function useSpokenRange() {
  const { t } = useI18n();
  return (prices: Prices, r: PriceRange) => prices.format(r).replace('–', ` ${t('prices.rangeTo')} `);
}

/** The pill's height: it floats this tall above the tab bar (the list leaves room for it). */
export const PILL_H = 46;

/** The amber "!" that says a price is missing: status only, never on an action. */
export function MissingMark({ size }: { size: number }) {
  const { c } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c['amber-text'], alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: c['on-accent'], fontSize: size * 0.68, lineHeight: size, fontWeight: '800' }}>!</Text>
    </View>
  );
}

/**
 * "Estimated €25–30", floating over the list above the tab bar: opens the
 * prices. With lines that have no price, an amber "!" after the amount, and
 * the total is what the priced lines cost.
 */
export function PricePill({ total, missing, prices, onPress }: { total: PriceRange | null; missing: number; prices: Prices; onPress: () => void }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const spoken = useSpokenRange();
  const range = total ? spoken(prices, total) : '—';
  return (
    <Press onPress={onPress} accessibilityLabel={missing > 0 ? t('prices.openMissing', { range, count: missing }) : t('prices.open', { range })}>
      <Frosted radius={PILL_H / 2} style={{ height: PILL_H, flexDirection: 'row', alignItems: 'center', gap: space(3), paddingLeft: 6, paddingRight: missing > 0 ? space(4) : space(6) }}>
        <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c['sage-soft'], alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="tag" size={17} color={c.sage} />
        </View>
        <T v="callout" color="muted">{t('prices.estimated')}</T>
        <T weight="700" style={[styles.num, { fontSize: 15.5 }]}>{total ? prices.format(total) : '—'}</T>
        {missing > 0 && <MissingMark size={17} />}
      </Frosted>
    </Press>
  );
}

/** Wide enough for "2,40–2,90 €", so the prices line up. */
const PRICE_W = 96;

export function PriceSheet({ open, onClose, onClosed, cost, prices, amountOf, canPrice, onAddPrice }: {
  open: boolean;
  onClose: () => void;
  /** Once it's all the way gone (Sheet's onClosed): where "Add a price" opens the item's sheet. */
  onClosed?: () => void;
  cost: ListCost | null;
  prices: Prices | null;
  /** A line's amount as the list shows it ("340 g"), by its key. */
  amountOf: (key: string) => string;
  /** Whether a line can take the household's price (a line typed freely can't), by its key. */
  canPrice: (key: string) => boolean;
  /** "Add a price" on a line with none: its key. */
  onAddPrice: (key: string) => void;
}) {
  const { t, tn } = useI18n();
  const { c } = useTheme();
  // The dearest first, the lines without a price last (in the list's order).
  const lines = [...(cost?.lines ?? [])].sort((a, b) => (b.cost?.high ?? -1) - (a.cost?.high ?? -1));
  const priceText = (l: CostLine) => (l.cost && prices ? prices.format(l.cost) : '—');
  // No price at all, neither the reference nor the household's: amber.
  const isMissing = (l: CostLine) => l.counts && !l.price;

  return (
    <Sheet open={open} onClose={onClose} onClosed={onClosed} label={t('prices.title')}>
      <SheetHeader title={t('prices.title')} onClose={onClose} />
      {cost && prices && (
        <>
          <View style={[styles.row, { minHeight: 0, paddingBottom: space(4) }]}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(2), flexWrap: 'wrap' }}>
              <T color="muted" style={{ fontSize: 15 }}>{tn('prices.items', lines.length)}</T>
              {cost.missing > 0 && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(1) }}>
                  <MissingMark size={15} />
                  <Text style={[type.callout, { color: c['amber-text'], fontWeight: '600' }]}>{tn('prices.missing', cost.missing)}</Text>
                </View>
              )}
            </View>
            <T v="title-s" style={styles.num}>{cost.costed > 0 ? prices.format(cost.total) : '—'}</T>
          </View>
          {lines.map((l) => {
            const amount = amountOf(l.key);
            const missing = isMissing(l);
            const addable = !l.price && canPrice(l.key);
            return (
              <View key={l.key} style={[styles.row, { borderTopColor: c.line }, styles.line,
                missing && { backgroundColor: c['amber-soft'], marginHorizontal: -space(3), paddingHorizontal: space(3), borderRadius: radius.sm, borderTopColor: 'transparent' }]}>
                <View accessible style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(4) }}
                  accessibilityLabel={[l.name, amount, l.cost ? priceText(l) : t('prices.noPrice')].filter(Boolean).join(', ')}>
                  <T style={{ flex: 1 }} numberOfLines={2}>{l.name}</T>
                  {!!amount && <T v="callout" color="muted" style={styles.num}>{amount}</T>}
                  {!addable && (
                    <T weight="600" color={l.cost ? 'ink' : 'muted'} style={[styles.num, { width: PRICE_W, textAlign: 'right', fontSize: 15 }]}>
                      {priceText(l)}
                    </T>
                  )}
                </View>
                {addable && (
                  <Button small variant="text" onPress={() => onAddPrice(l.key)} accessibilityLabel={t('prices.addPriceFor', { name: l.name })}
                    style={{ paddingHorizontal: 0, minHeight: 36 }}>
                    {`${t('prices.addPrice')} ›`}
                  </Button>
                )}
              </View>
            );
          })}
          <Note prices={prices} />
        </>
      )}
    </Sheet>
  );
}

/** "Typical supermarket prices in France from Open Food Facts, …", the source a link. */
function Note({ prices }: { prices: Prices }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const [pressed, setPressed] = useState(false);
  // The sentence around the link, in the app's language.
  const [before, after = ''] = t('prices.note', { market: prices.marketName, source: '\u0000' }).split('\u0000');
  return (
    <View style={{ flexDirection: 'row', gap: space(2), marginTop: space(6) }}>
      <View style={{ paddingTop: 2 }}><Icon name="info" size={14} color={c.muted} /></View>
      <Text style={[type.footnote, { flex: 1, color: c.muted }]}>
        {before}
        {/* A link inside the sentence: it dims while held, like every tappable thing. */}
        <Text accessibilityRole="link" suppressHighlighting
          onPressIn={() => setPressed(true)} onPressOut={() => setPressed(false)}
          onPress={() => void WebBrowser.openBrowserAsync(PRICES_SOURCE_URL).catch(() => undefined)}
          style={{ color: c['accent-text'], fontWeight: '600', textDecorationLine: 'underline', opacity: pressed ? 0.6 : 1 }}>
          {t('prices.sourceName')}
        </Text>
        {after}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: 44 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: space(2) },
  num: { fontVariant: ['tabular-nums'] },
});
