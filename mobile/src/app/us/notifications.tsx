// Notifications (the web app's screens/Notifications.tsx): one switch for all
// of them (this phone's permission plus the person's choice, which the server
// checks for every push), then one switch per kind. Muted kinds are stored on
// the profile; enqueue_push skips them.
import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { List, ListRow, Screen, Section, Spinner, Switch } from '@/components/ui.tsx';
import { TimedNotifications } from '@/features/us/TimedNotifications.tsx';
import { enablePush, pushState, type PushState } from '@/lib/push.ts';
import { useLive, useSave } from '@platform/hooks';
import { useI18n, type MessageKey } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';

/** What people switch, and the outbox kinds each switch covers (as on the web). */
const KINDS: { key: 'deck' | 'waiting' | 'result' | 'joined' | 'groceries'; kinds: string[] }[] = [
  { key: 'deck', kinds: ['deck_dealt'] },
  { key: 'waiting', kinds: ['partner_finished', 'nudge'] },
  { key: 'result', kinds: ['match', 'no_match'] },
  { key: 'joined', kinds: ['partner_joined'] },
  { key: 'groceries', kinds: ['groceries_added'] },
];

interface Prefs {
  push_enabled: boolean;
  push_muted: string[];
}

export default function NotificationsScreen() {
  const { t } = useI18n();
  const { userId } = useSession();
  const write = useSave();
  const [push, setPush] = useState<PushState | null>(null);
  const { data: prefs, set: setPrefs, reload } = useLive<Prefs>(`notifications:${userId}`, async () =>
    must(await supabase.from('profiles').select('push_enabled, push_muted').eq('id', userId!).single()) as Prefs);

  useEffect(() => {
    void pushState().then(setPush).catch(() => setPush('unsupported'));
  }, []);

  const save = async (next: Prefs) => {
    setPrefs(() => next);
    if (!(await write(supabase.from('profiles').update(next).eq('id', userId!)))) await reload();
  };

  const setAllowed = async (on: boolean) => {
    if (!prefs) return;
    if (on && push !== 'on') {
      const state = await enablePush().catch(() => 'off' as const);
      setPush(state);
      if (state !== 'on') return;
    }
    setPrefs(() => ({ ...prefs, push_enabled: on }));
    if (!(await write(supabase.from('profiles').update({ push_enabled: on }).eq('id', userId!)))) await reload();
  };

  const setKind = async (kinds: string[], on: boolean) => {
    if (!prefs) return;
    // Read again: the evening switches above save push_muted on their own.
    const { data: now } = await supabase.from('profiles').select('push_muted').eq('id', userId!).single();
    const muted = new Set((now?.push_muted as string[] | undefined) ?? prefs.push_muted);
    for (const k of kinds) {
      if (on) muted.delete(k);
      else muted.add(k);
    }
    void save({ ...prefs, push_muted: [...muted] });
  };

  const allowed = push === 'on' && !!prefs?.push_enabled;
  const blocked = push === 'unsupported' || push === 'denied';

  return (
    <Screen back="/us" title={t('notifications.title')}>
      {push === null || prefs === null ? <Spinner /> : (
        <>
          <List style={{ marginTop: 24 }}>
            <ListRow title={t('notifications.allow')}
              meta={push === 'unsupported' ? t('notifications.unsupported')
                : push === 'denied' ? t('notifications.denied') : t('notifications.allowHint')}
              // Denied: the system settings are the only place to turn it back on.
              onPress={push === 'denied' ? () => void Linking.openSettings() : undefined}
              trailing={<Switch checked={allowed} disabled={blocked} label={t('notifications.allow')} onChange={(v) => void setAllowed(v)} />} />
          </List>

          {allowed && (
            <Section label={t('settings.programme')}>
              <TimedNotifications />
            </Section>
          )}
          {allowed && (
            <Section label={t('notifications.kinds')}>
              <List>
                {KINDS.map(({ key, kinds }) => {
                  const on = !kinds.some((k) => prefs.push_muted.includes(k));
                  const label = t(`notifications.${key}` as MessageKey);
                  return (
                    <ListRow key={key} title={label} meta={t(`notifications.${key}Hint` as MessageKey)}
                      trailing={<Switch checked={on} label={label} onChange={(v) => void setKind(kinds, v)} />} />
                  );
                })}
              </List>
            </Section>
          )}
        </>
      )}
    </Screen>
  );
}
