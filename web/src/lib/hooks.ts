// The web app's @platform/hooks: the shared data hooks (lib/live.ts) with
// this app's toast, plus what only a browser does (the screen wake lock).

import { useEffect } from 'react';
import { toast } from '../components/ui.tsx';
import { useSaveWith } from './live.ts';

export { isoWeekday, todayIn } from './dates.ts';
export { clearLiveMemory, loadCatalog, rememberLive, useCatalog, useLive, type Loaded } from './live.ts';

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
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let mounted = true;
    const request = async () => {
      try {
        const next = await navigator.wakeLock.request('screen');
        // Unmounted (or switched off) while the request was pending: let it go.
        if (!mounted) void next.release();
        else lock = next;
      } catch {
        // denied or unsupported
      }
    };
    void request();
    const onVisible = () => document.visibilityState === 'visible' && void request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release();
    };
  }, [active]);
}
