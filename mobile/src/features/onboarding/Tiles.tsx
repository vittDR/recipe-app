// A grid of ticked tiles with a drawing each: kitchen equipment and "always
// at home" (the web app's .appliances). Three per row, as on the web, with a
// tile's hint ("sel, poivre, huile") under its name.
import { createContext, useContext, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Icon, Press, T } from '@/components/ui.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

const PER_ROW = 3;
const GAP = space(2);

/** Each tile's width, from the grid's: a third of it, less the gaps. */
const TileWidth = createContext<number | null>(null);

export function TileGrid({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState<number | null>(null);
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
      <TileWidth.Provider value={width === null ? null : Math.floor((width - GAP * (PER_ROW - 1)) / PER_ROW)}>
        {width !== null && children}
      </TileWidth.Provider>
    </View>
  );
}

export function Tile({ on, onPress, path, name, hint }: { on: boolean; onPress: () => void; path: string; name: string; hint?: string }) {
  const { c, shadow } = useTheme();
  const width = useContext(TileWidth);
  const tint = on ? c['accent-strong'] : c['ink-2'];
  return (
    <Press onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={hint ? `${name}, ${hint}` : name}
      style={{
        width: width ?? undefined, minHeight: 92, paddingVertical: space(3), paddingHorizontal: space(1), borderRadius: radius.md,
        alignItems: 'center', justifyContent: 'center', gap: space(2),
        backgroundColor: on ? c['accent-soft'] : c.surface,
        boxShadow: on ? `inset 0 0 0 1.5px ${c['accent-border']}` : shadow.card,
      }}>
      {on && (
        <View style={{ position: 'absolute', top: 5, right: 5, width: 16, height: 16, borderRadius: 8, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={9} strokeWidth={3.6} color={c['on-accent']} />
        </View>
      )}
      <Svg width={28} height={28} viewBox="0 0 32 32" fill="none" stroke={tint} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d={path} />
      </Svg>
      <View style={{ gap: 2 }}>
        <T v="footnote" weight="600" center numberOfLines={2} color={on ? 'accent-strong' : 'ink'}>{name}</T>
        {hint ? <T v="caption" weight="400" center color={on ? 'accent-strong' : 'muted'}>{hint}</T> : null}
      </View>
    </Press>
  );
}
