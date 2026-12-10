// Small text helpers shared by both apps.

/** The string with its first letter in capitals ("lundi 3 mars" → "Lundi 3 mars"). */
export function cap(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
