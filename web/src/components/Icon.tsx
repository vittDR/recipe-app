// Stroke icons drawn on a 24px grid, plus a few filled ones on their own grid.
// Decorative unless given a label.

import { FILLED, PATHS, type IconName } from './iconPaths.ts';

export type { IconName };

/** Filled glyphs only for heart (like), star (indispensable) and sparkle (smart suggestion). */
export function Icon({ name, size = 22, label, strokeWidth = 2, filled }: {
  name: IconName; size?: number; label?: string; strokeWidth?: number; filled?: boolean;
}) {
  if (name in FILLED) {
    const f = FILLED[name as keyof typeof FILLED];
    return (
      <svg width={size} height={size} viewBox={f.viewBox} fill="currentColor"
        role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        <path d={f.d} />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={PATHS[name as keyof typeof PATHS]} />
    </svg>
  );
}
