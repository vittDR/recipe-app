// Where supabase-js keeps the session on a phone: the system's secure storage
// (iOS Keychain, Android Keystore), not the app's plain storage (expo-sqlite's
// localStorage, which backups include). Secure storage holds small values
// (about 2 KB each), and a session is bigger, so each value is kept in chunks:
// "<key>.n" is how many, "<key>.0", "<key>.1"… the parts.
//
// A session saved by an earlier version, in localStorage, moves here the first
// time it's read, so nobody is signed out by the update.
// The web build keeps localStorage (authStorage.web.ts).

import * as SecureStore from 'expo-secure-store';
import { readLocal, removeLocal } from '@shared/lib/storage.ts';

/** Characters per chunk: under secure storage's 2,048-byte limit for the ASCII a session is made of. */
const CHUNK = 1800;
/** Readable after the first unlock, so a session refresh in the background works. */
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

const countKey = (key: string) => `${key}.n`;
const partKey = (key: string, i: number) => `${key}.${i}`;

async function readCount(key: string): Promise<number | null> {
  const n = Number(await SecureStore.getItemAsync(countKey(key), OPTIONS));
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function setItem(key: string, value: string): Promise<void> {
  const before = (await readCount(key)) ?? 0;
  const parts: string[] = [];
  for (let i = 0; i < value.length; i += CHUNK) parts.push(value.slice(i, i + CHUNK));
  if (!parts.length) parts.push('');
  for (let i = 0; i < parts.length; i++) await SecureStore.setItemAsync(partKey(key, i), parts[i], OPTIONS);
  await SecureStore.setItemAsync(countKey(key), String(parts.length), OPTIONS);
  // A shorter value than before: its last parts go.
  for (let i = parts.length; i < before; i++) await SecureStore.deleteItemAsync(partKey(key, i), OPTIONS);
}

async function getItem(key: string): Promise<string | null> {
  const n = await readCount(key);
  if (n === null) {
    // Saved by an earlier version: move it here.
    const old = readLocal(key);
    if (old === null) return null;
    await setItem(key, old);
    removeLocal(key);
    return old;
  }
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const part = await SecureStore.getItemAsync(partKey(key, i), OPTIONS);
    // A part missing (a write cut short): as if nothing were saved.
    if (part === null) return null;
    parts.push(part);
  }
  return parts.join('');
}

async function removeItem(key: string): Promise<void> {
  const n = (await readCount(key)) ?? 0;
  await SecureStore.deleteItemAsync(countKey(key), OPTIONS);
  for (let i = 0; i < n; i++) await SecureStore.deleteItemAsync(partKey(key, i), OPTIONS);
  removeLocal(key);
}

export const authStorage = { getItem, setItem, removeItem };
