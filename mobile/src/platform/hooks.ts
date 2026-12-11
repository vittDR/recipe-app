// The native app's @platform/hooks: the data hooks shared with the web app
// (web/src/lib/live.ts) with this app's toast, plus keeping the screen awake.

import { useEffect } from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useSaveWith } from '@web/lib/live.ts';
import { toast } from '@/components/toast.tsx';

export { isoWeekday, todayIn } from '@web/lib/dates.ts';
export { clearLiveMemory, loadCatalog, rememberLive, useCatalog, useLive, type Loaded } from '@web/lib/live.ts';

/**
 * Runs a write (a supabase-js query or RPC) and tells the person when it
 * failed. Resolves true when it saved; `done` is shown as a toast then.
 */
export function useSave() {
  return useSaveWith(toast);
}

/** Keeps the screen awake while mounted (cooking mode). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    void activateKeepAwakeAsync(WAKE_TAG).catch(() => undefined);
    return () => void deactivateKeepAwake(WAKE_TAG).catch(() => undefined);
  }, [active]);
}

const WAKE_TAG = 'dineamite.cooking';
