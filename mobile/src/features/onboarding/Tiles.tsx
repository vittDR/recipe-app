// A grid of ticked tiles with a drawing each: kitchen equipment and "always
// at home" (the web app's .appliances). Two per row.
import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Icon, Press, T } from '@/components/ui.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

export function TileGrid({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(3) }}>{children}</View>;
}

export function Tile({ on, onPress, path, name, hint }: { on: boolean; onPress: () => void; path: string; name: string; hint?: string }) {
  const { c, shadow } = useTheme();
  const tint = on ? c['accent-strong'] : c['ink-2'];
  return (
    <Press onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={hint ? `${name}, ${hint}` : name}
      style={{
        flexBasis: '47%', flexGrow: 1, minHeight: hint ? 128 : 112, padding: space(4), borderRadius: radius.lg,
        alignItems: 'center', justifyContent: 'center', gap: space(2),
        backgroundColor: on ? c['accent-soft'] : c.surface,
        boxShadow: on ? `inset 0 0 0 1.5px ${c.accent}` : shadow.card,
      }}>
      {on && (
        <View style={{ position: 'absolute', top: space(3), right: space(3), width: 20, height: 20, borderRadius: 10, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={11} strokeWidth={3.6} color={c['on-accent']} />
        </View>
      )}
      <Svg width={36} height={36} viewBox="0 0 32 32" fill="none" stroke={tint} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
        <Path d={path} />
      </Svg>
      <T v="callout" weight="600" center color={on ? 'accent-strong' : 'ink'}>{name}</T>
      {hint && <T v="footnote" color="muted" center>{hint}</T>}
    </Press>
  );
}
