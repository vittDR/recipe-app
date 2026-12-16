// What the list costs, line by line: what's needed and what the shop sells
// (rounded up to its packs: here, and only here, "340 g → 2 × 200 ml"), each
// line's range; then the lines without a price; then where prices come from.
// Opened from the total on the Groceries tab, which only shows when prices do
// (shared/lib/prices.ts).
import { View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import type { CostLine, ListCost } from '@logic/prices.ts';
import { useI18n } from '@platform/i18n';
import { packAmount, PRICES_SOURCE_URL, type Prices } from '@shared/lib/prices.ts';
import { useAmount } from '@shared/lib/units.ts';
import { List, ListRow, Press, Section, Sheet, SheetHeader, T } from '@/components/ui.tsx';
import { space } from '@/theme/index.tsx';

/** "≈ €42–52", with "· 3 items without a price" when some lines that count have none. */
export function useCostText() {
  const { t, tn } = useI18n();
  return (cost: ListCost, prices: Prices) => ({
    total: t('prices.total', { range: prices.format(cost.total) }),
    unpriced: cost.unpriced > 0 ? tn('prices.unpriced', cost.unpriced) : null,
  });
}

export function PriceSheet({ open, onClose, cost, prices, amountOf }: {
  open: boolean;
  onClose: () => void;
  cost: ListCost | null;
  prices: Prices | null;
  /** A line's amount as the list shows it ("340 g"), by its key. */
  amountOf: (key: string) => string;
}) {
  const { t } = useI18n();
  const { amount } = useAmount();
  const text = useCostText();
  const shown = cost && prices ? text(cost, prices) : null;
  const priced = (cost?.lines.filter((l) => l.cost) ?? []).sort((a, b) => b.cost!.high - a.cost!.high);
  const missing = cost?.lines.filter((l) => l.counts && !l.cost) ?? [];

  /** "340 g → 2 × 200 ml"; just the amount when it's bought loose. */
  const working = (l: CostLine) => {
    const needed = amountOf(l.key);
    if (!l.price || l.packs === null || !l.price.pack_size) return needed;
    const pack = packAmount(l.price, l.price.pack_size);
    const bought = `${l.packs} × ${amount(pack.quantity, pack.unit)}`;
    return needed ? t('prices.bought', { needed, bought }) : bought;
  };

  return (
    <Sheet open={open} onClose={onClose} label={t('prices.title')}>
      <SheetHeader title={t('prices.title')}
        subtitle={shown ? [shown.total, shown.unpriced].filter(Boolean).join(' · ') : undefined} />
      {prices && priced.length > 0 && (
        <List>
          {priced.map((l) => (
            <ListRow key={l.key} title={l.name} meta={working(l) || undefined}
              value={<T v="callout" color="muted" style={{ fontVariant: ['tabular-nums'] }}>{prices.format(l.cost!)}</T>} />
          ))}
        </List>
      )}
      {missing.length > 0 && (
        <Section label={t('prices.noPrice')}>
          <List>
            {missing.map((l) => <ListRow key={l.key} title={l.name} />)}
          </List>
        </Section>
      )}
      <Attribution />
    </Sheet>
  );
}

/** "Prices from Open Prices (Open Food Facts), ODbL", the source a link. */
function Attribution() {
  const { t } = useI18n();
  const name = t('prices.sourceName');
  // The sentence around the link, in the app's language.
  const [before, after = ''] = t('prices.source', { source: '\u0000' }).split('\u0000');
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: space(7), marginHorizontal: space(1) }}>
      {!!before && <T v="footnote" color="muted">{before}</T>}
      <Press accessibilityRole="link" onPress={() => void WebBrowser.openBrowserAsync(PRICES_SOURCE_URL).catch(() => undefined)}>
        <T v="footnote" color="accent-text" weight="600" style={{ textDecorationLine: 'underline' }}>{name}</T>
      </Press>
      {!!after && <T v="footnote" color="muted">{after}</T>}
    </View>
  );
}
