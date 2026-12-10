// Small helpers for Sets kept in React state, shared by both apps.

/** A copy of the set with `v` added when `on` (by default: when it isn't there yet), else removed. */
export function toggled<T>(set: ReadonlySet<T> | null | undefined, v: T, on = !set?.has(v)): Set<T> {
  const next = new Set(set);
  if (on) next.add(v);
  else next.delete(v);
  return next;
}
