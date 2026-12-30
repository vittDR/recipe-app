// What shared code (shared/lib/listQueue.ts, cache.ts) asks of the device:
// whether it is online, a call when it is back online or in the foreground,
// and somewhere to keep big copies.

import * as Network from 'expo-network';
import { AppState } from 'react-native';

// Without its extension: the web build takes deviceStore.web.ts.
export { deviceStore } from './deviceStore';

let online = true;
const onlineListeners = new Set<() => void>();

Network.getNetworkStateAsync()
  .then((s) => (online = s.isInternetReachable ?? s.isConnected ?? true))
  .catch(() => undefined);
Network.addNetworkStateListener((s) => {
  const now = s.isInternetReachable ?? s.isConnected ?? true;
  const cameBack = now && !online;
  online = now;
  if (cameBack) onlineListeners.forEach((fn) => fn());
});

export function isOnline(): boolean {
  return online;
}

/** Calls `fn` when the device is back online. Returns a function that stops it. */
export function onOnline(fn: () => void): () => void {
  onlineListeners.add(fn);
  return () => void onlineListeners.delete(fn);
}

/** Calls `fn` when the app comes back to the foreground. Returns a function that stops it. */
export function onForeground(fn: () => void): () => void {
  let last = AppState.currentState;
  const sub = AppState.addEventListener('change', (next) => {
    if (next === 'active' && last !== 'active') fn();
    last = next;
  });
  return () => sub.remove();
}
