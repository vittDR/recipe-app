// Estimated prices: every line on the list (ticked or not, priced or not),
// the dearest first, each with what's needed and its range; the lines without
// a price last, with a dash. The packs the total is worked out from stay
// behind the scenes. Then where the prices come from, the source a link
// (ODbL credit). Opened from the pill on the Groceries tab, which only shows
// when prices do (shared/lib/prices.ts).
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import type { CostLine, ListCost, PriceRange } from '@logic/prices.ts';
import { useI18n } from '@platform/i18n';
import { PRICES_SOURCE_URL, type Prices } from '@shared/lib/prices.ts';
import { Frosted } from '@/components/Frosted.tsx';
import { Icon, Press, Sheet, SheetHeader, T } from '@/components/ui.tsx';
import { space, type, useTheme } from '@/theme/index.tsx';

/** "€25 to 30": a range as a screen reader says it. */
export function useSpokenRange() {
  const { t } = useI18n();
  return (prices: Prices, r: PriceRange) => prices.format(r).replace('–', ` ${t('prices.rangeTo')} `);
}

/** The pill's height: it floats this tall above the tab bar (the list leaves room for it). */
export const PILL_H = 46;

/** "Estimated €25–30", floating over the list above the tab bar: opens the prices. */
export function PricePill({ total, prices, onPress }: { total: PriceRange; prices: Prices; onPress: () => void }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const spoken = useSpokenRange();
  return (
    <Press onPress={onPress} accessibilityLabel={t('prices.open', { range: spoken(prices, total) })}>
      <Frosted radius={PILL_H / 2} style={{ height: PILL_H, flexDirection: 'row', alignItems: 'center', gap: space(3), paddingLeft: 6, paddingRight: space(6) }}>
        <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c['sage-soft'], alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="tag" size={17} color={c.sage} />
        </View>
        <T v="callout" color="muted">{t('prices.estimated')}</T>
        <T weight="700" style={[styles.num, { fontSize: 15.5 }]}>{prices.format(total)}</T>
      </Frosted>
    </Press>
  );
}

/** Wide enough for "2,40–2,90 €", so the prices line up. */
const PRICE_W = 96;

export function PriceSheet({ open, onClose, cost, prices, amountOf }: {
  open: boolean;
  onClose: () => void;
  cost: ListCost | null;
  prices: Prices | null;
  /** A line's amount as the list shows it ("340 g"), by its key. */
  amountOf: (key: string) => string;
}) {
  const { t, tn } = useI18n();
  const { c } = useTheme();
  // The dearest first, the lines without a price last (in the list's order).
  const lines = [...(cost?.lines ?? [])].sort((a, b) => (b.cost?.high ?? -1) - (a.cost?.high ?? -1));
  const priceText = (l: CostLine) => (l.cost && prices ? prices.format(l.cost) : '—');

  return (
    <Sheet open={open} onClose={onClose} label={t('prices.title')}>
      <SheetHeader title={t('prices.title')} onClose={onClose} />
      {cost && prices && (
        <>
          <View style={[styles.row, { minHeight: 0, paddingBottom: space(4) }]}>
            <T color="muted" style={{ flex: 1, fontSize: 15 }}>{tn('prices.items', lines.length)}</T>
            <T v="title-s" style={styles.num}>{prices.format(cost.total)}</T>
          </View>
          {lines.map((l) => {
            const amount = amountOf(l.key);
            return (
              <View key={l.key} accessible style={[styles.row, { borderTopColor: c.line }, styles.line]}
                accessibilityLabel={[l.name, amount, l.cost ? priceText(l) : t('prices.noPrice')].filter(Boolean).join(', ')}>
                <T style={{ flex: 1 }} numberOfLines={2}>{l.name}</T>
                {!!amount && <T v="callout" color="muted" style={styles.num}>{amount}</T>}
                <T weight="600" color={l.cost ? 'ink' : 'muted'} style={[styles.num, { width: PRICE_W, textAlign: 'right', fontSize: 15 }]}>
                  {priceText(l)}
                </T>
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
