// Seeded randomness: the same seed gives the same draws, so a screen, a quiz
// or a test run repeats itself. Shared by the app, the logic and the tests.

/** FNV-1a: a stable 32-bit number for a string. */
export function fnv1a(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** mulberry32: a small, fast PRNG; draws are in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A PRNG seeded by a string. */
export const seededFrom = (seed: string) => mulberry32(fnv1a(seed));

/** The first `n` items of a Fisher–Yates shuffle (all of them by default); the input is left as it was. */
export function shuffle<T>(items: readonly T[], random: () => number, n = items.length): T[] {
  const out = [...items];
  const k = Math.min(n, out.length);
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(random() * (out.length - i));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return k === out.length ? out : out.slice(0, k);
}
