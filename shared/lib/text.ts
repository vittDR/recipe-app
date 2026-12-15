// Small text helpers.

/** The string with its first letter in capitals ("lundi 3 mars" → "Lundi 3 mars"). */
export function cap(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** "a, b and c" in the app's language, where the engine knows how. */
export function listFormat(items: string[], locale: string): string {
  const LF = (Intl as { ListFormat?: new (l: string) => { format: (x: string[]) => string } }).ListFormat;
  return LF ? new LF(locale).format(items) : items.join(', ');
}
