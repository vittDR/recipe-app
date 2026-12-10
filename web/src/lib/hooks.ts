// Data hooks. Each loads with supabase-js and, where both phones must agree
// live, re-loads on realtime changes.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Catalog, type CatalogEntry } from '@logic/ingredients.ts';
import { toast } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { cachedCatalogue, peekCatalogue, peekCatalogueVersion } from './cache.ts';
import { supabase } from './supabase.ts';

/** Today's date (YYYY-MM-DD) in the household's time zone. */
export function todayIn(timeZone: string, offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(d);
}

/** ISO weekday (1 = Monday) of a YYYY-MM-DD date. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

interface Loaded<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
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

/** Forgets the copies kept in memory, e.g. on sign-out. */
export function clearLiveMemory(): void {
  lastLoaded.clear();
}

/**
 * Runs `fetcher` now and whenever one of `tables` changes for this filter.
 * `key` identifies the query; changing it re-subscribes. Until the first load
 * lands it shows what the same key last loaded, else `initial` (stored data).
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
  const [error, setError] = useState<string | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const keyRef = useRef(key);
  keyRef.current = key;

  const setData = useCallback((update: T | null | ((data: T | null) => T | null)) => {
    setState((cur) => {
      const next = typeof update === 'function' ? (update as (data: T | null) => T | null)(cur) : update;
      if (keyRef.current && next !== null) lastLoaded.set(keyRef.current, next);
      return next;
    });
  }, []);

  const reload = useCallback(async () => {
    const forKey = keyRef.current;
    try {
      const fresh = await fetcherRef.current();
      // A load for a key the screen has since left is not this query's data.
      if (forKey !== keyRef.current) return;
      setData(fresh);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (forKey === keyRef.current) setLoading(false);
    }
  }, [setData]);

  const tablesKey = JSON.stringify(tables);
  useEffect(() => {
    if (!key) return;
    const known = remembered();
    if (known !== null) setState(known);
    else if (!initial) setLoading(true);
    void reload();
    if (tables.length === 0) return;
    let channel = supabase.channel(`live:${key}:${Math.random().toString(36).slice(2)}`);
    for (const t of tables) {
      channel = channel.on('postgres_changes', { event: t.event ?? '*', schema: 'public', table: t.table, filter: t.filter }, () => {
        void reload();
      });
    }
    channel.subscribe();
    // Catch up after the phone wakes or the app comes back to the foreground.
    const onVisible = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      void supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tablesKey, reload]);

  return { data, loading, error, reload, set: setData as Loaded<T>['set'] };
}

type Write = PromiseLike<{ error: { message: string } | null }>;

/**
 * Runs a write (a supabase-js query or RPC) and tells the person when it
 * failed. Resolves true when it saved; `done` is shown as a toast then.
 */
export function useSave(): (write: Write, done?: string) => Promise<boolean> {
  const { t } = useI18n();
  return useCallback(async (write: Write, done?: string) => {
    const { error } = await write;
    if (error) {
      toast(t('app.saveFailed'));
      return false;
    }
    if (done) toast(done);
    return true;
  }, [t]);
}

let catalogPromise: Promise<Catalog> | null = null;
let storedCatalog: Catalog | null = null;

/** The ingredient catalogue: kept on the phone, downloaded again only when it changed. */
export function loadCatalog(): Promise<Catalog> {
  catalogPromise ??= cachedCatalogue<CatalogEntry[]>(
    'ingredients',
    async () => {
      const { data, error } = await supabase.from('ingredient_catalog').select('*');
      if (error) throw new Error(error.message);
      return (data ?? []) as CatalogEntry[];
    },
    (fresh) => { catalogPromise = Promise.resolve((storedCatalog = new Catalog(fresh, peekCatalogueVersion('ingredients')))); },
  ).then((entries) => (storedCatalog = new Catalog(entries, peekCatalogueVersion('ingredients')))).catch((e) => {
    catalogPromise = null;
    throw e;
  });
  return catalogPromise;
}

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

/** Keeps the screen awake while mounted (cooking mode). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const request = async () => {
      try {
        lock = await navigator.wakeLock.request('screen');
      } catch {
        // denied or unsupported
      }
    };
    void request();
    const onVisible = () => document.visibilityState === 'visible' && void request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release();
    };
  }, [active]);
}
