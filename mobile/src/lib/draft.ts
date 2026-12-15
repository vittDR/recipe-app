// A sheet's draft: what the person changes in it, until they save or apply.

import { useState } from 'react';

/**
 * The value a sheet edits: `source` until it is changed, then the change.
 * Each opening (and each new `key` while open, e.g. another person edited)
 * starts again from `source`; `onOpen` resets the sheet's other state then
 * (its page, a search), in the same render.
 */
export function useDraft<T>(open: boolean, source: T, { key, onOpen }: { key?: unknown; onOpen?: () => void } = {}) {
  const [edit, setEdit] = useState<{ value: T } | null>(null);
  const [seen, setSeen] = useState<{ open: boolean; key: unknown }>({ open: false, key });
  if (seen.open !== open || (open && seen.key !== key)) {
    setSeen({ open, key });
    if (open) {
      setEdit(null);
      onOpen?.();
    }
  }
  const value = edit ? edit.value : source;
  const set = (next: T | ((current: T) => T)) =>
    setEdit((e) => ({ value: typeof next === 'function' ? (next as (current: T) => T)(e ? e.value : source) : next }));
  return [value, set, edit !== null] as const;
}
