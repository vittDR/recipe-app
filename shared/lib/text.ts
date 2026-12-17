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

/**
 * The URL when it is a web address (http or https), else null. For links
 * and photos read from shared data (a recipe's source, its photo): never
 * javascript:, data:, blob: or file: from a row someone else wrote.
 */
export function webUrl(url: string | null | undefined): string | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/**
 * An in-app path from a notification: a single leading slash ("/deck/…"),
 * never "//host" (another site) or "/\host", which browsers read the same way.
 */
export function appPath(url: unknown): string | null {
  return typeof url === 'string' && /^\/(?![/\\])/.test(url) ? url : null;
}
