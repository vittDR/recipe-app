// Small pieces Ce soir and the deck share: the glass badge on a photo, an
// icon tile, and a person's swiping progress.
import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, ProgressBar, T, type IconName } from '@/components/ui.tsx';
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
