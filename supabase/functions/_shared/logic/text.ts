// Text keys for matching names whatever their case, accents or punctuation.

/**
 * Lowercase, œ/æ spelled out, no accents, punctuation as single spaces:
 * "Œufs (bio)" → "oeufs bio". Mirrors public.product_key() without plurals.
 */
export function foldKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
