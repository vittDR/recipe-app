// Small pieces Ce soir and the deck share: the glass badge on a photo, an
// icon tile, and a person's swiping progress.
import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, ProgressBar, T, type IconName } from '@/components/ui.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

/**
 * A frosted pill on a photo (the web's .glass-badge): a sage dot and the
 * reason by default, a check for a decided dish, a star (gold) for a partner's must-have.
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

/** A 34–40 pt rounded tile holding an icon, tinted by meaning. */
export function IconTile({ name, tone = 'accent', size = 40, filled, solid }: {
  name: IconName; tone?: 'accent' | 'sage' | 'iris' | 'plain'; size?: number; filled?: boolean;
  /** The tone's strong colour with a white icon (the groceries card). */
  solid?: boolean;
}) {
  const { c } = useTheme();
  const tiles = { accent: [c['accent-tile'], c['accent-text']], sage: [c['sage-soft'], c['sage-strong']], iris: [c['iris-soft'], c['iris-strong']], plain: [c.sunken, c['ink-2']] } as const;
  const [bg, fg] = solid ? [tone === 'sage' ? c['sage-fill'] : tiles[tone][1], c['on-accent']] : tiles[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size >= 40 ? 12 : 10, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name} size={size >= 40 ? 20 : 18} filled={filled} color={fg} />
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
