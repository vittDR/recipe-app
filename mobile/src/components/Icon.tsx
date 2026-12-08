// The app's icons, drawn from the same artwork as the web app
// (web/src/components/iconPaths.ts). Colour defaults to the text around it: pass `color`.

import Svg, { Path } from 'react-native-svg';
import { FILLED, PATHS, type IconName } from '@web/components/iconPaths.ts';
import { useTheme } from '@/theme/index.tsx';

export type { IconName };

/** Filled glyphs only for heart (like), star (indispensable) and sparkle (smart suggestion). */
export function Icon({ name, size = 22, color, label, strokeWidth = 2, filled }: {
  name: IconName; size?: number; color?: string; label?: string; strokeWidth?: number; filled?: boolean;
}) {
  const { c } = useTheme();
  const tint = color ?? c['ink-2'];
  const a11y = label ? { accessible: true, accessibilityLabel: label, accessibilityRole: 'image' as const } : { accessible: false };
  if (name in FILLED) {
    const f = FILLED[name as keyof typeof FILLED];
    return (
      <Svg width={size} height={size} viewBox={f.viewBox} fill={tint} {...a11y}>
        <Path d={f.d} />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? tint : 'none'} stroke={tint} strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" {...a11y}>
      <Path d={PATHS[name as keyof typeof PATHS]} />
    </Svg>
  );
}
