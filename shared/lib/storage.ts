// Small reads and writes to the device's key-value storage that never throw:
// storage can be full, disabled (private browsing) or missing, and every
// caller treats what it keeps there as a convenience. Platform-free: the
// native app installs a localStorage (expo-sqlite/localStorage/install).

export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** False when it couldn't be stored. */
export function writeLocal(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeLocal(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // unavailable
  }
}

/** Removes every key that starts with `prefix`. */
export function removeLocalPrefix(prefix: string): void {
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(prefix)) localStorage.removeItem(k);
    }
  } catch {
    // unavailable
  }
}

/** A stored JSON value, or null when missing or unreadable. */
export function readLocalJson<T>(key: string): T | null {
  const raw = readLocal(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeLocalJson(key: string, value: unknown): boolean {
  return writeLocal(key, JSON.stringify(value));
}
