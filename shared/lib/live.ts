// Shared data hooks (the app's @platform/hooks re-exports them).
// Each loads with supabase-js and, where both phones must agree live,
// re-loads on realtime changes and when the app comes back to the foreground.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Catalog, type CatalogEntry } from '@logic/ingredients.ts';
import { onForeground } from '@platform/env';
import { useI18n } from '@platform/i18n';
import { supabase } from '@platform/supabase';
import { selectAll } from './api.ts';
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
 * Loads a query's data. `show` puts something on screen before the load is
 * done (a copy on the device, a first part); null when something already is.
 */
export type Fetcher<T> = (show: ((data: T) => void) | null) => Promise<T>;

/** What one query (one key) holds, shared by every mounted useLive with that key. */
interface Snapshot {
  data: unknown;
  /** A load landed (its data can be null), or data was stored or set. */
  loaded: boolean;
  failure: string | null;
}

interface Entry {
  /** Unique to this entry (a key can get a new entry after clearLiveMemory). */
  id: number;
  key: string;
  snap: Snapshot;
  /** The fetcher of the instance that rendered last (instances with one key fetch the same thing). */
  fetcher: Fetcher<unknown>;
  /** Only the latest load started is applied. */
  seq: number;
  inflight: Promise<void> | null;
  loadedAt: number;
  /** Mounted instances. */
  refs: number;
  /** Stored data (`initial`) was looked for already. */
  seeded: boolean;
  /** Forgotten (sign-out): its loads land nowhere; mounted instances move to a new entry on their next render. */
  forgotten: boolean;
  listeners: Set<() => void>;
  stopServerBack?: () => void;
  burst?: ReturnType<typeof setTimeout>;
}

/**
 * The queries loaded during this page's lifetime, by key. A screen opened
 * again (going back to it, mostly) shows the last data at once and refreshes
 * behind it, instead of a spinner that loses the scroll position. Mounted
 * instances with one key share one entry: one fetch in flight, one realtime
 * channel, one reload on foreground. Unmounted entries are kept, the most
 * recently used first, up to KEPT.
 */
const entries = new Map<string, Entry>();
const KEPT = 50;
const NOTHING: Snapshot = { data: null, loaded: false, failure: null };
let entryIds = 0;

function entryFor(key: string): Entry {
  let e = entries.get(key);
  if (!e) {
    e = {
      id: ++entryIds, key, snap: NOTHING, fetcher: () => Promise.resolve(null), seq: 0, inflight: null, loadedAt: 0,
      refs: 0, seeded: false, forgotten: false, listeners: new Set(),
    };
    entries.set(key, e);
    prune();
  }
  return e;
}

/** Marks an entry as the most recently used. */
function touch(e: Entry): void {
  const current = entries.get(e.key);
  // Forgotten, or replaced: stays out. Pruned before its first instance mounted: back in.
  if (e.forgotten || (current && current !== e)) return;
  entries.delete(e.key);
  entries.set(e.key, e);
}

/** Drops the least recently used unmounted entries past KEPT. */
function prune(): void {
  if (entries.size <= KEPT) return;
  for (const e of entries.values()) {
    if (entries.size <= KEPT) break;
    if (e.refs === 0) entries.delete(e.key);
  }
}

function publish(e: Entry, snap: Snapshot): void {
  e.snap = snap;
  e.listeners.forEach((fn) => fn());
}

/** Fresh enough that another instance mounting doesn't load it again. */
const FRESH_MS = 2000;

/**
 * Loads the entry. Unless `force`, joins a load already in flight (or one that
 * just landed); a forced load (a reload asked for, a realtime change) starts a
 * new one, which then wins over any earlier.
 */
function load(e: Entry, force: boolean): Promise<void> {
  if (!force && e.inflight) return e.inflight;
  if (!force && e.snap.data !== null && Date.now() - e.loadedAt < FRESH_MS) return Promise.resolve();
  const mine = ++e.seq;
  const current = () => mine === e.seq && !e.forgotten;
  const run: Promise<void> = (async () => {
    try {
      const fresh = await e.fetcher(e.snap.data !== null ? null : (early) => {
        // Only while there is nothing to show: never over a later load's data.
        if (current() && e.snap.data === null) publish(e, { ...e.snap, data: early });
      });
      if (!current()) return;
      e.loadedAt = Date.now();
      publish(e, { data: fresh, loaded: true, failure: null });
    } catch (err) {
      if (!current()) return;
      publish(e, { ...e.snap, failure: err instanceof Error ? err.message : String(err) });
    } finally {
      if (mine === e.seq) e.inflight = null;
    }
  })();
  e.inflight = run;
  return run;
}

/** Keeps data loaded ahead of a screen (a dealt deck), so it opens on it without a spinner. */
export function rememberLive<T>(key: string, data: T): void {
  const e = entryFor(key);
  touch(e);
  e.loadedAt = Date.now();
  publish(e, { data, loaded: true, failure: null });
}

/** Loads again every mounted query whose key starts with `prefix`, e.g. after a write another screen shows. */
export function reloadLive(prefix: string): void {
  for (const e of entries.values()) {
    if (e.refs > 0 && e.key.startsWith(prefix)) void load(e, true);
  }
}

/** Forgets the copies kept in memory, e.g. on sign-out. */
export function clearLiveMemory(): void {
  for (const e of entries.values()) e.forgotten = true;
  entries.clear();
}

/** Realtime changes often come in bursts (one save touches several rows): one reload for each burst. */
const BURST_MS = 150;

/** One realtime channel (and foreground catch-up) per key and set of tables, however many instances listen. */
const channels = new Map<string, { refs: number; stop: () => void }>();

function listen(e: Entry, tables: LiveTable[], tablesKey: string): () => void {
  const id = `${e.id}|${tablesKey}`;
  let ch = channels.get(id);
  if (!ch) {
    const changed = () => {
      clearTimeout(e.burst);
      e.burst = setTimeout(() => void load(e, true), BURST_MS);
    };
    let channel = supabase.channel(`live:${e.key}:${Math.random().toString(36).slice(2)}`);
    for (const t of tables) {
      channel = channel.on('postgres_changes', { event: t.event ?? '*', schema: 'public', table: t.table, filter: t.filter }, changed);
    }
    channel.subscribe();
    // Catch up after the phone wakes or the app comes back to the foreground.
    const off = onForeground(() => void load(e, false));
    ch = {
      refs: 0,
      stop: () => {
        clearTimeout(e.burst);
        off();
        void supabase.removeChannel(channel);
      },
    };
    channels.set(id, ch);
  }
  ch.refs++;
  return () => {
    if (--ch.refs > 0) return;
    channels.delete(id);
    ch.stop();
  };
}

export interface LiveTable {
  table: string;
  filter?: string;
  event?: 'INSERT' | 'UPDATE' | 'DELETE';
}

/**
 * Runs `fetcher` now and whenever one of `tables` changes for this filter.
 * `key` identifies the query: instances with the same key share its data, its
 * loads and its channel, so they must fetch the same thing. Changing the key
 * re-subscribes. Until the first load lands it shows what the same key last
 * loaded, else `initial` (stored data). Loads can overlap (realtime,
 * foreground, a manual reload): only the latest one started is applied.
 */
export function useLive<T>(
  key: string | null,
  fetcher: Fetcher<T>,
  tables: LiveTable[] = [],
  initial?: () => T | null,
): Loaded<T> {
  const entry = key ? entryFor(key) : null;
  if (entry) {
    entry.fetcher = fetcher as Fetcher<unknown>;
    if (!entry.seeded && initial) {
      entry.seeded = true;
      // Stored data, shown (to every instance) until the first load lands.
      const stored = entry.snap.data === null ? initial() : null;
      if (stored !== null) entry.snap = { ...entry.snap, data: stored };
    }
  }
  const subscribe = useCallback((fn: () => void) => {
    if (!entry) return () => undefined;
    entry.listeners.add(fn);
    return () => void entry.listeners.delete(fn);
  }, [entry]);
  const snap = useSyncExternalStore(subscribe, () => entry?.snap ?? NOTHING, () => entry?.snap ?? NOTHING);

  // After a key change, the last key's data stays on screen until the new key's lands.
  const shown = useRef<{ key: string | null; data: unknown } | null>(null);
  if (snap.data !== null) shown.current = { key, data: snap.data };

  const tablesKey = JSON.stringify(tables);
  useEffect(() => {
    if (!entry) return;
    entry.refs++;
    touch(entry);
    // A new screen on a query that failed with nothing to show: a spinner while it tries again.
    if (entry.refs === 1 && entry.snap.data === null && entry.snap.failure) publish(entry, NOTHING);
    void load(entry, false);
    // Loads that failed while the server was down come back with it.
    if (entry.refs === 1) entry.stopServerBack = onServerBack(() => void load(entry, false));
    const stopListening = tables.length ? listen(entry, tables, tablesKey) : () => undefined;
    return () => {
      stopListening();
      if (--entry.refs > 0) return;
      entry.stopServerBack?.();
      entry.stopServerBack = undefined;
      prune();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry, tablesKey]);

  const reload = useCallback(() => (entry ? load(entry, true) : Promise.resolve()), [entry]);
  const set = useCallback((update: (data: T | null) => T | null) => {
    if (!entry) return;
    const next = update(entry.snap.data as T | null);
    if (next !== entry.snap.data) publish(entry, { ...entry.snap, data: next, loaded: true });
  }, [entry]);

  const showing = snap.data !== null;
  const previous = shown.current && shown.current.key !== key ? shown.current.data : null;
  return {
    data: (showing ? snap.data : previous) as T | null,
    loading: !showing && !snap.loaded && snap.failure === null,
    error: showing ? null : snap.failure,
    stale: showing && snap.failure !== null,
    reload,
    set,
  };
}

/** `value`, once it has stopped changing for `ms`: a search that filters after typing pauses rather than on every keystroke. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** How long a search waits for typing to pause. */
export const SEARCH_DEBOUNCE_MS = 150;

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
  () => selectAll<CatalogEntry>((from, to) => supabase.from('ingredient_catalog').select('*').order('name').range(from, to)),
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
