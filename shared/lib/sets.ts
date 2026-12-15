// Small helpers for Sets, lists and maps kept in React state.

/** A copy of the set with `v` added when `on` (by default: when it isn't there yet), else removed. */
export function toggled<T>(set: ReadonlySet<T> | null | undefined, v: T, on = !set?.has(v)): Set<T> {
  const next = new Set(set);
  if (on) next.add(v);
  else next.delete(v);
  return next;
}

/** A copy of the list with `v` added at the end when `on` (by default: when it isn't there yet), else removed. */
export function toggledIn<T>(list: readonly T[] | null | undefined, v: T, on = !list?.includes(v)): T[] {
  const rest = (list ?? []).filter((x) => x !== v);
  return on ? [...rest, v] : rest;
}

/** Items by key, each group in the items' order: one pass instead of a filter per key. */
export function groupBy<T, K>(items: Iterable<T>, key: (item: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = out.get(k);
    if (group) group.push(item);
    else out.set(k, [item]);
  }
  return out;
}

/** `v` when it is one of `list`, else `fallback`: a stored value read back safely. */
export function oneOf<T extends string, F = T>(list: readonly T[], v: unknown, fallback: F): T | F {
  return list.includes(v as T) ? (v as T) : fallback;
}
