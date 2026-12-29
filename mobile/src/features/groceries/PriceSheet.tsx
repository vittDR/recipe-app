// Estimated prices: the lines on the list (ticked or not) that make up the
// total, the dearest first, each with what's needed and its range. Then the
// ones left out of it, under their own heading, each offering "Add a price".
// The packs the total is worked out from stay behind the scenes. Then where
// the prices come from, the source a link (ODbL credit). Opened from the pill
// on the Groceries tab, which shows whenever the household's market has
// prices (shared/lib/prices.ts). Tapping any line opens its item sheet, where
// its price is set or changed: once it has one, it moves up with the others.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { isMeasured, type CostLine, type ListCost, type PriceRange } from '@logic/prices.ts';
import { useI18n } from '@platform/i18n';
import { PRICES_SOURCE_URL, type Prices } from '@shared/lib/prices.ts';
import { Frosted } from '@/components/Frosted.tsx';
import { Icon, Press, Section, Sheet, SheetHeader, T } from '@/components/ui.tsx';
import { space, type, useTheme } from '@/theme/index.tsx';

/** "€25 to 30": a range as a screen reader says it. */
export function useSpokenRange() {
  const { t } = useI18n();
  return (prices: Prices, r: PriceRange) => prices.format(r).replace('–', ` ${t('prices.rangeTo')} `);
}

/** The pill's height: it floats this tall above the tab bar (the list leaves room for it). */
export const PILL_H = 46;

/** The amber "!" that says the total is incomplete: status only, never on an action. */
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
 * prices. With lines left out of the total (no price, whatever the aisle), an
 * amber "!" after the amount: the estimate is incomplete.
 */
export function PricePill({ total, left, prices, onPress }: { total: PriceRange | null; left: number; prices: Prices; onPress: () => void }) {
  const { t, tn } = useI18n();
  const { c } = useTheme();
  const spoken = useSpokenRange();
  const range = total ? spoken(prices, total) : '—';
  return (
    <Press onPress={onPress} accessibilityLabel={left > 0 ? tn('prices.openIncomplete', left, { range }) : t('prices.open', { range })}>
      <Frosted radius={PILL_H / 2} style={{ height: PILL_H, flexDirection: 'row', alignItems: 'center', gap: space(3), paddingLeft: 6, paddingRight: left > 0 ? space(4) : space(6) }}>
        <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c['sage-soft'], alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="tag" size={17} color={c.sage} />
        </View>
        <T v="callout" color="muted">{t('prices.estimated')}</T>
        <T weight="700" style={[styles.num, { fontSize: 15.5 }]}>{total ? prices.format(total) : '—'}</T>
        {left > 0 && <MissingMark size={17} />}
      </Frosted>
    </Press>
  );
}

/** Wide enough for "2,40–2,90 €", so the prices line up. */
const PRICE_W = 96;

export function PriceSheet({ open, onClose, onClosed, cost, prices, amountOf, canPrice, onOpenItem }: {
  open: boolean;
  onClose: () => void;
  /** Once it's all the way gone (Sheet's onClosed): where a tapped line opens the item's sheet. */
  onClosed?: () => void;
  cost: ListCost | null;
  prices: Prices | null;
  /** A line's amount as the list shows it ("340 g"), by its key. */
  amountOf: (key: string) => string;
  /** Whether a line can take the household's price (a line typed freely can't), by its key. */
  canPrice: (key: string) => boolean;
  /** A line was tapped: its key. */
  onOpenItem: (key: string) => void;
}) {
  const { t, tn } = useI18n();
  const { c } = useTheme();
  const lines = cost?.lines ?? [];
  // In the total, the dearest first; the others in the list's order.
  const costed = lines.filter((l) => l.cost).sort((a, b) => b.cost!.high - a.cost!.high);
  const leftOut = lines.filter((l) => !l.cost);

  const row = (l: CostLine, first: boolean) => {
    const amount = amountOf(l.key);
    // Left out for want of a price, or of one that fits its unit; not for an
    // amount no price can cost (no quantity, a unit typed by someone).
    const addable = !l.cost && canPrice(l.key) && (!l.price || isMeasured(l.amount));
    const price = l.cost && prices ? prices.format(l.cost) : '—';
    const spoken = l.cost ? price : addable ? t('prices.addPrice') : t('prices.notInTotal');
    return (
      <Press key={l.key} onPress={() => onOpenItem(l.key)} accessibilityLabel={[l.name, amount, spoken].filter(Boolean).join(', ')}
        style={[styles.row, styles.line, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
        <T style={{ flex: 1 }} numberOfLines={2}>{l.name}</T>
        {!!amount && <T v="callout" color="muted" style={styles.num}>{amount}</T>}
        <T weight="600" color={l.cost ? 'ink' : addable ? 'accent-text' : 'muted'}
          style={[styles.num, { minWidth: PRICE_W, textAlign: 'right', fontSize: 15 }]}>
          {addable ? t('prices.addPrice') : price}
        </T>
        <View style={{ marginLeft: -space(2) }}><Icon name="chevron" size={16} color={c.faint} /></View>
      </Press>
    );
  };

  return (
    <Sheet open={open} onClose={onClose} onClosed={onClosed} label={t('prices.title')}>
      <SheetHeader title={t('prices.title')} onClose={onClose} />
      {cost && prices && (
        <>
          <View style={[styles.row, { minHeight: 0, paddingBottom: space(4) }]}>
            <T color="muted" style={{ flex: 1, fontSize: 15 }}>
              {leftOut.length ? tn('prices.itemsOf', costed.length, { total: lines.length }) : tn('prices.items', lines.length)}
            </T>
            <T v="title-s" style={styles.num}>{costed.length ? prices.format(cost.total) : '—'}</T>
          </View>
          {costed.length > 0 && (
            <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }}>
              {costed.map((l, i) => row(l, i === 0))}
            </View>
          )}
          {leftOut.length > 0 && (
            <Section label={t('prices.notInTotal')} flush={!costed.length}
              // The pill's "!", where it's explained.
              action={<MissingMark size={15} />}>
              {leftOut.map((l, i) => row(l, i === 0))}
            </Section>
          )}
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
  line: { paddingVertical: space(2) },
  num: { fontVariant: ['tabular-nums'] },
});
