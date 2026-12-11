// "Building your profile" (both apps' ProfileLoader): its pace, so it reads as
// work being done rather than a smooth animation. Three lines tick at uneven
// times, and a bar fills in bursts and stalls (each stretch eases out). The
// last line, and the bar's last stretch, wait for the save. Platform-free.

/** When each line ticks (ms). */
export const LOADER_TICKS = [1300, 2500, 3500];
/** When the screen moves on, at the earliest (ms). */
export const LOADER_TOTAL = 4000;
/** With reduced motion: the three tick at once, and it moves on at this (ms). */
export const LOADER_REDUCED_TOTAL = 600;

/** The bar: where it has got to (0–1) at each time (ms). */
export const LOADER_BAR: readonly (readonly [number, number])[] = [
  [250, 0.06], [700, 0.09], [1000, 0.24], [1300, 0.31], [1700, 0.33], [2100, 0.52],
  [2500, 0.6], [2900, 0.66], [3200, 0.81], [3500, 0.9], [3900, 1],
];
/** Until the save is done, the bar stops here. */
export const LOADER_BAR_WAIT = 0.9;
