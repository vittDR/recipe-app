// Loads something once per `deps` for a screen or sheet, platform-free (the
// native app imports it as @web/lib/useAsync.ts). A load that lands after the
// deps changed or the component unmounted is dropped, and a failure ends the
// loading state with `error` set instead of spinning forever.
import { useEffect, useState, type DependencyList } from 'react';

export interface Async<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

/** Runs `fn` when `deps` change (`fn` null: nothing to load yet). */
export function useAsync<T>(fn: (() => Promise<T>) | null, deps: DependencyList): Async<T> {
  const [state, setState] = useState<Async<T>>({ data: null, error: null, loading: fn !== null });
  // Callers pass their own deps, like a useEffect's.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    // `fn` is this render's: the effect reruns exactly when `deps` change.
    const run = fn;
    if (!run) return;
    let active = true;
    setState((s) => (s.loading && !s.error ? s : { ...s, error: null, loading: true }));
    run().then(
      (data) => { if (active) setState({ data, error: null, loading: false }); },
      (e: unknown) => { if (active) setState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e), loading: false })); },
    );
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}
