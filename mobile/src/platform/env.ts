// What shared code (web/src/lib/listQueue.ts) asks of the device, natively:
// whether it is online, and a call when it is back online or in the foreground.
// The web app's version is web/src/lib/env.ts.

import * as Network from 'expo-network';
import { AppState } from 'react-native';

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
