// Shared data hooks (the app's @platform/hooks re-exports them).
// Each loads with supabase-js and, where both phones must agree live,
// re-loads on realtime changes and when the app comes back to the foreground.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Catalog, type CatalogEntry } from '@logic/ingredients.ts';
import { onForeground } from '@platform/env';
import { useI18n } from '@platform/i18n';
import { must, supabase } from '@platform/supabase';
import { peekCatalogue, peekCatalogueVersion, sharedCatalogue } from './cache.ts';
import { onServerBack } from './serverStatus.ts';

export interface Loaded<T> {
  data: T | null;
  loading: boolean;
  /** The last load failed and there is nothing to show (else see `stale`). */
  error: string | null;
  /** The last load failed but the data from an earlier one is still shown. */
  stale: boolean;
  reload: () => Promise<void>;
  /** Shows a change right away, before the write and the reload land. */
  set: (update: (data: T | null) => T | null) => void;
}

/**
 * The last data each query loaded, for this page's lifetime. A screen opened
 * again (going back to it, mostly) shows it at once and refreshes behind it,
 * instead of a spinner that loses the scroll position.
 */
const lastLoaded = new Map<string, unknown>();

/** Keeps data loaded ahead of a screen (a dealt deck), so it opens on it without a spinner. */
export function rememberLive<T>(key: string, data: T): void {
  lastLoaded.set(key, data);
}

/** Forgets the copies kept in memory, e.g. on sign-out. */
export function clearLiveMemory(): void {
  lastLoaded.clear();
}

/** Realtime changes often come in bursts (one save touches several rows): one reload for each burst. */
const BURST_MS = 150;

/**
 * Runs `fetcher` now and whenever one of `tables` changes for this filter.
 * `key` identifies the query; changing it re-subscribes. Until the first load
 * lands it shows what the same key last loaded, else `initial` (stored data).
 * Loads can overlap (realtime, foreground, a manual reload): only the latest
 * one started is applied.
 */
export function useLive<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  tables: { table: string; filter?: string; event?: 'INSERT' | 'UPDATE' | 'DELETE' }[] = [],
  initial?: () => T | null,
): Loaded<T> {
  const remembered = () => (key && lastLoaded.has(key) ? (lastLoaded.get(key) as T) : null);
  const [data, setState] = useState<T | null>(() => remembered() ?? initial?.() ?? null);
  const [loading, setLoading] = useState(data === null);
  const [failure, setFailure] = useState<string | null>(null);
  // Which key `data` was loaded for: after a key change it can still be the last key's.
  const [dataKey, setDataKey] = useState<string | null>(() => (data !== null ? key : null));
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const keyRef = useRef(key);
  keyRef.current = key;
  const seq = useRef(0);

  const setData = useCallback((update: T | null | ((data: T | null) => T | null)) => {
    setState((cur) => {
      const next = typeof update === 'function' ? (update as (data: T | null) => T | null)(cur) : update;
      if (keyRef.current && next !== null) lastLoaded.set(keyRef.current, next);
      return next;
    });
  }, []);

  const reload = useCallback(async () => {
    const forKey = keyRef.current;
    const mine = ++seq.current;
    // Only the latest load started for the key the screen still shows counts.
    const current = () => mine === seq.current && forKey === keyRef.current;
    try {
      const fresh = await fetcherRef.current();
      if (!current()) return;
      setData(fresh);
      setDataKey(forKey);
      setFailure(null);
    } catch (e) {
      if (!current()) return;
      setFailure(e instanceof Error ? e.message : String(e));
    } finally {
      if (current()) setLoading(false);
    }
  }, [setData]);

  const tablesKey = JSON.stringify(tables);
  useEffect(() => {
    if (!key) return;
    const known = remembered();
    if (known !== null) {
      setState(known);
      setDataKey(key);
    } else if (!initial) setLoading(true);
    setFailure(null);
    void reload();
    // Loads that failed while the server was down come back with it.
    const offBack = onServerBack(() => void reload());
    if (tables.length === 0) return offBack;
    let burst: ReturnType<typeof setTimeout> | undefined;
    const changed = () => {
      clearTimeout(burst);
      burst = setTimeout(() => void reload(), BURST_MS);
    };
    let channel = supabase.channel(`live:${key}:${Math.random().toString(36).slice(2)}`);
    for (const t of tables) {
      channel = channel.on('postgres_changes', { event: t.event ?? '*', schema: 'public', table: t.table, filter: t.filter }, changed);
    }
    channel.subscribe();
    // Catch up after the phone wakes or the app comes back to the foreground.
    const off = onForeground(() => void reload());
    return () => {
      clearTimeout(burst);
      off();
      offBack();
      void supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tablesKey, reload]);

  const showing = data !== null && dataKey === key;
  return {
    data,
    loading,
    error: showing ? null : failure,
    stale: showing && failure !== null,
    reload,
    set: setData as Loaded<T>['set'],
  };
}

type Write = PromiseLike<{ error: { message: string } | null }>;

/**
 * Runs a write (a supabase-js query or RPC) and tells the person when it
 * failed. Resolves true when it saved; `done` is shown as a toast then.
 * The app's `useSave` is this with its own toast.
 */
export function useSaveWith(toast: (message: string) => void): (write: Write, done?: string) => Promise<boolean> {
  const { t } = useI18n();
  return useCallback(async (write: Write, done?: string) => {
    const { error } = await write;
    if (error) {
      toast(t('app.saveFailed'));
      return false;
    }
    if (done) toast(done);
    return true;
  }, [t, toast]);
}

/**
 * A button's busy state around one async task: busy while it runs, so a second
 * tap does nothing. The task resolving `true` means the screen is moving on
 * (router.replace): it stays busy until it goes. Not reset once unmounted.
 */
export function useBusy(): { busy: boolean; run: (task: () => Promise<boolean | void>) => Promise<void> } {
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  const running = useRef(false);
  const run = useCallback(async (task: () => Promise<boolean | void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    let leaving = false;
    try {
      leaving = (await task()) === true;
    } finally {
      running.current = leaving;
      if (mounted.current && !leaving) setBusy(false);
    }
  }, []);
  return { busy, run };
}

let storedCatalog: Catalog | null = null;

const ingredients = sharedCatalogue<CatalogEntry[], Catalog>(
  'ingredients',
  async () => must(await supabase.from('ingredient_catalog').select('*')) as CatalogEntry[],
  (entries) => (storedCatalog = new Catalog(entries, peekCatalogueVersion('ingredients'))),
);

/** The ingredient catalogue: kept on the device, downloaded again only when it changed. */
export const loadCatalog = (): Promise<Catalog> => ingredients.load();

export function useCatalog(): Catalog | null {
  const [catalog, setCatalog] = useState<Catalog | null>(() => {
    if (!storedCatalog) {
      const entries = peekCatalogue<CatalogEntry[]>('ingredients');
      if (entries) storedCatalog = new Catalog(entries, peekCatalogueVersion('ingredients'));
    }
    return storedCatalog;
  });
  useEffect(() => {
    void loadCatalog().then(setCatalog).catch(() => undefined);
  }, []);
  return catalog;
}
