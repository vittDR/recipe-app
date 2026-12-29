// Copies of the shared catalogues (and the household's grocery setup) on the
// phone, so screens open instantly and offline. Shared catalogues are checked
// against public.catalog_version() once per session and downloaded again only
// when they changed. Everything here is a convenience: storage can be empty
// or unavailable and the app still works.

import { deviceStore } from '@platform/env';
import { supabase } from '@platform/supabase';
import { readLocalJson, removeLocalPrefix, writeLocalJson } from './storage.ts';

const PREFIX = 'dineamite.cache.v1:';

export function readCache<T>(key: string): T | null {
  return readLocalJson<T>(PREFIX + key);
}

export function writeCache(key: string, value: unknown): void {
  // Full or unavailable: the next load downloads again.
  writeLocalJson(PREFIX + key, value);
}

/** Drops the household's copies, e.g. on sign-out; shared catalogues stay. */
export function clearHouseholdCache(): void {
  removeLocalPrefix(`${PREFIX}household:`);
  bigEra++;
  void inTurn(() => deviceStore.clear()).catch(() => undefined);
}

// Copies too big for writeCache (the recipe library), all of them the
// household's. One operation at a time, so a write can't land after the clear
// that follows it.
let bigEra = 0;
let bigQueue: Promise<unknown> = Promise.resolve();

function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = bigQueue.then(work);
  bigQueue = run.catch(() => undefined);
  return run;
}

/** A big copy kept on the device; null when there is none or it can't be read. */
export async function readBigCache<T>(key: string): Promise<T | null> {
  const era = bigEra;
  try {
    const raw = await inTurn(() => deviceStore.get(PREFIX + key));
    return raw === null || era !== bigEra ? null : JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** How long a big write waits: turning it into text blocks the screen for a moment, so what just loaded is drawn first. */
const BIG_WRITE_MS = 1000;

/**
 * A writer for big copies. Get it before loading what it will store: once the
 * copies are cleared (sign-out), it stores nothing.
 */
export function bigCacheWriter(): (key: string, value: unknown) => void {
  const era = bigEra;
  return (key, value) => void setTimeout(() => {
    void inTurn(async () => {
      if (era === bigEra) await deviceStore.set(PREFIX + key, JSON.stringify(value));
    }).catch(() => undefined); // Full or unavailable: the next load downloads again.
  }, BIG_WRITE_MS);
}

type Catalogue = 'products' | 'ingredients' | 'tags';
let versions: Promise<Record<Catalogue, string>> | null = null;

function serverVersions(): Promise<Record<Catalogue, string>> {
  versions ??= (async () => {
    const { data, error } = await supabase.rpc('catalog_version');
    if (error) {
      versions = null;
      throw new Error(error.message);
    }
    return data as Record<Catalogue, string>;
  })();
  return versions;
}

/**
 * The copies kept on the phone, read (and parsed) once per session: the
 * startup peeks and the first load all read the same one.
 */
const storedCopies = new Map<Catalogue, Versioned<unknown> | null>();

function storedCopy<T>(name: Catalogue): Versioned<T> | null {
  if (!storedCopies.has(name)) storedCopies.set(name, readCache<Versioned<unknown>>(name));
  return storedCopies.get(name) as Versioned<T> | null;
}

/** The version of the copy kept on the phone, or null. */
export function peekCatalogueVersion(name: Catalogue): string | null {
  return storedCopy(name)?.version || null;
}

/** Checks the server's versions again on next use, e.g. after editing a catalogue. */
export function forgetCatalogueVersions(): void {
  versions = null;
}

interface Versioned<T> {
  version: string;
  data: T;
}

/** The stored copy of a shared catalogue, if any, without waiting. */
export function peekCatalogue<T>(name: Catalogue): T | null {
  return storedCopy<T>(name)?.data ?? null;
}

/**
 * A shared catalogue: the stored copy right away when there is one (checked
 * in the background; `onFresh` gets a newer one), else downloaded and stored.
 */
function cachedCatalogue<T>(name: Catalogue, download: () => Promise<T>, onFresh: (data: T) => void): Promise<T> {
  const stored = storedCopy<T>(name);
  const refresh = async (): Promise<T> => {
    // Offline or an older server: keep the copy, or download without a version.
    const version = await serverVersions().then((v) => v[name] ?? '').catch(() => null);
    if (stored && (version === null || stored.version === version)) return stored.data;
    const data = await download();
    const copy: Versioned<T> = { version: version ?? '', data };
    storedCopies.set(name, copy);
    writeCache(name, copy);
    return data;
  };
  if (!stored) return refresh();
  void refresh().then((data) => data !== stored.data && onFresh(data)).catch(() => undefined);
  return Promise.resolve(stored.data);
}

/**
 * One shared catalogue for the session: the phone's copy at once when there is
 * one (swapped for the server's when that changed), downloaded otherwise, and
 * tried again on next use after a failure. `wrap` turns the rows into what
 * screens read.
 */
export function sharedCatalogue<Raw, T = Raw>(name: Catalogue, download: () => Promise<Raw>, wrap: (rows: Raw) => T = (rows) => rows as unknown as T) {
  let loaded: Promise<T> | null = null;
  return {
    load(): Promise<T> {
      loaded ??= cachedCatalogue(name, download, (fresh) => { loaded = Promise.resolve(wrap(fresh)); })
        .then(wrap)
        .catch((e) => {
          loaded = null;
          throw e;
        });
      return loaded;
    },
    /** Loads it again on next use, e.g. after editing it. */
    forget(): void {
      loaded = null;
    },
  };
}
