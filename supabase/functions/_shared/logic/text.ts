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

/**
 * One word without its plural, for English and French names alike: "-ies" and a
 * final "-ie" both fold to "-y" (berries = berry, orties = ortie), "-oes" to "-o"
 * (tomatoes = tomato), and a final s or x goes on words over three letters
 * (oeufs = oeuf, poireaux = poireau; "jus" stays "jus"). Both sides of a match
 * go through it, so the odd spelling it makes ("orty") never shows.
 */
export function singular(word: string): string {
  if (word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.endsWith('ie')) return word.slice(0, -2) + 'y';
  if (word.length <= 3) return word;
  if (word.endsWith('oes')) return word.slice(0, -2);
  if (/[sx]$/.test(word) && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** foldKey with each word singular: how product and ingredient names are matched in memory. */
export function matchKey(s: string): string {
  return foldKey(s).split(' ').map(singular).join(' ');
}
