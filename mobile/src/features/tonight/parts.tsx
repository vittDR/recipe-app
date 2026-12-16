// Small pieces Ce soir and the deck share: the glass badge on a photo, an
// icon tile, a person's swiping progress, and the grouped header pill.
import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useI18n } from '@platform/i18n';
import { Icon, ITEM, Press, ProgressBar, T, type IconName } from '@/components/ui.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

/**
 * A frosted pill on a photo: a sage dot and the reason by default, a check for
 * a decided dish, a star (gold) for a partner's must-have.
 */
export function GlassBadge({ children, icon, star, style }: { children: ReactNode; icon?: IconName | 'dot'; star?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const fg = star ? c['star-text'] : c['sage-strong'];
  return (
    <View style={[{
      position: 'absolute', top: space(4), left: space(4), flexDirection: 'row', alignItems: 'center', gap: space(2),
      paddingVertical: space(2), paddingHorizontal: space(4), borderRadius: radius.full,
      backgroundColor: star ? c['star-soft'] : c.glass,
      boxShadow: star ? `0 0 0 1px ${c.star}` : undefined,
    }, style]}>
      {icon === 'dot'
        ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.sage }} />
        : icon && <Icon name={icon} size={star ? 14 : 16} strokeWidth={star ? 2 : 2.4} filled={star} color={star ? c.star : fg} />}
      <T v="callout" weight="600" color={star ? 'star-text' : 'sage-strong'} numberOfLines={1}>{children}</T>
    </View>
  );
}

/**
 * The price tier on a card's photo, top right, mirroring the glass badge:
 * always four signs (€€€€), the tier's in ink and the rest dimmed. Read
 * aloud as "Price: 2 of 4", never "euro euro euro euro".
 */
export function PriceTier({ tier, symbol }: { tier: 1 | 2 | 3 | 4; symbol: string }) {
  const { t } = useI18n();
  const { c } = useTheme();
  return (
    <Animated.View entering={ITEM.entering} exiting={ITEM.exiting} accessible accessibilityRole="text" accessibilityLabel={t('prices.tier', { n: tier })}
      style={{
        position: 'absolute', top: space(4), right: space(4), flexDirection: 'row', alignItems: 'center',
        paddingVertical: space(2), paddingHorizontal: space(4), borderRadius: radius.full, backgroundColor: c.glass,
      }}>
      <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <T v="callout" weight="600" color="tier-off" style={{ letterSpacing: 0.6 }}>
          <T v="callout" weight="600" color="ink" style={{ letterSpacing: 0.6 }}>{symbol.repeat(tier)}</T>
          {symbol.repeat(4 - tier)}
        </T>
      </View>
    </Animated.View>
  );
}

/** "Name ━━━━── 12 / 15": how far a partner is through the deck, in iris. */
export function PersonProgress({ name, n, total }: { name?: string; n: number; total: number }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
      {name != null && <T v="label" color="iris">{name}</T>}
      <View style={{ flex: 1 }}><ProgressBar value={n} max={total} color={c.iris} /></View>
      <T v="callout" color={name == null ? 'iris' : 'ink'} style={{ fontVariant: ['tabular-nums'] }}>{`${n} / ${total}`}</T>
    </View>
  );
}

/**
 * Buttons grouped in one round pill (Ce soir's calendar / Today, the week
 * sheet's week before / calendar / week after), split by PillDivider.
 * `layout` animates its width as buttons come and go; `raised` adds the card shadow.
 */
export function PillGroup({ children, raised, layout }: { children: ReactNode; raised?: boolean; layout?: ComponentProps<typeof Animated.View>['layout'] }) {
  const { c, shadow } = useTheme();
  return (
    <Animated.View layout={layout} style={{
      flexDirection: 'row', alignItems: 'center', height: 40, borderRadius: radius.full, backgroundColor: c.surface,
      overflow: raised ? undefined : 'hidden', boxShadow: raised ? shadow.card : undefined,
    }}>
      {children}
    </Animated.View>
  );
}

/** The rule between two buttons of a PillGroup. */
export function PillDivider() {
  const { c } = useTheme();
  return <View style={{ width: StyleSheet.hairlineWidth * 2, height: 20, backgroundColor: c.line }} />;
}

/** "↶ Today", "↶ Back to this week": back to where the person started, in accent text. */
export function UndoLink({ label, onPress, iconSize = 16, style, ...a11y }: {
  label: string; onPress: () => void; iconSize?: number; style?: StyleProp<ViewStyle>;
  accessibilityRole?: 'button' | 'link'; hitSlop?: number;
}) {
  const { c } = useTheme();
  return (
    <Press onPress={onPress} {...a11y} style={[{ flexDirection: 'row', alignItems: 'center', gap: space(2) }, style]}>
      <Icon name="undo" size={iconSize} strokeWidth={2.4} color={c['accent-text']} />
      <T v="callout" color="accent-text" weight="600">{label}</T>
    </Press>
  );
}
