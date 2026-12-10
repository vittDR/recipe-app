// The frequency scale style.ts works on (not for me 0 … a favourite 4). A leaf
// module so deck.ts can clamp without importing style.ts (an import cycle).

export const MAX_FREQUENCY = 4;

/** A frequency within the scale: StyleModel.frequency is rawFrequency clamped by this. */
export const clampFrequency = (v: number) => Math.max(0, Math.min(MAX_FREQUENCY, v));
