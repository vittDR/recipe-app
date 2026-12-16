// The floating tab bar's material, for what floats with it (the Groceries
// tab's price pill): Liquid Glass on iOS 26+, so it follows the user's glass
// settings; elsewhere a shade off the cards with a hairline.
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useTheme } from '@/theme/index.tsx';

/** Real Liquid Glass: iOS 26+, and not the betas that lack the API (expo/expo#40911). */
export const GLASS = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** Where the tab bar floats: its gap above the safe area and its height (a 50 pt tab in 6 pt of padding). */
export const TAB_BAR = { bottom: 18, height: 62 } as const;

/** A view in the tab bar's material; `radius` rounds the glass with it. */
export function Frosted({ radius, style, children }: { radius: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const { c, shadow, scheme } = useTheme();
  return (
    <View style={[{ borderRadius: radius, boxShadow: shadow.bar }, GLASS ? null : { backgroundColor: c['tab-bar'], borderWidth: 0.5, borderColor: c.line }, style]}>
      {/* The app's own theme, not the phone's, picks light or dark glass. */}
      {GLASS && <GlassView pointerEvents="none" colorScheme={scheme} style={[StyleSheet.absoluteFill, { borderRadius: radius }]} />}
      {children}
    </View>
  );
}
