// The notification kinds this person turned off (profiles.push_muted; enqueue_push
// skips them): one list for every switch that reads or changes it (Notifications'
// kinds, the evening question and the follow-up). Platform-free.
import { useLive, useSave } from '@platform/hooks';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';

export function usePushMuted() {
  const { userId } = useSession();
  const save = useSave();
  const read = async () =>
    ((must(await supabase.from('profiles').select('push_muted').eq('id', userId!).single()) as { push_muted: string[] | null }).push_muted ?? []);
  const { data: muted, set, reload } = useLive<string[]>(`push-muted:${userId}`, read);

  /** Turns these kinds on or off; on a failed save, the switches show what is stored. */
  const setMuted = async (kinds: string[], on: boolean) => {
    if (!muted) return;
    // Read again: another phone may have changed the list since.
    const next = new Set(await read().catch(() => muted));
    for (const k of kinds) {
      if (on) next.delete(k);
      else next.add(k);
    }
    set(() => [...next]);
    if (!(await save(supabase.from('profiles').update({ push_muted: [...next] }).eq('id', userId!)))) await reload();
  };

  return { muted, setMuted };
}
