// Notifications (the web app's screens/Notifications.tsx): one switch for all
// of them (the person's choice, which the server checks for every push), then
// one switch per kind. Muted kinds are stored on the profile; enqueue_push
// skips them. Turning it on also registers this phone; where it can't be (the
// simulator, a build without push), the choice is still saved and the row says
// this phone can't receive them yet. Only a refused permission blocks the switch:
// the row then names the place ("Off in iPhone Settings") with a "Turn on" chip.
// The two evening notifications and their times live here only.
import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { Button, List, ListRow, Screen, Section, Spinner, Switch, T } from '@/components/ui.tsx';
import { TimedNotifications } from '@/features/us/TimedNotifications.tsx';
import { enablePush, pushState, type PushState } from '@/lib/push.ts';
import { useLive, useSave } from '@platform/hooks';
import { useI18n, type MessageKey } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { useWaitingLabel } from '@web/lib/people.ts';

/** What people switch, and the outbox kinds each switch covers (as on the web). */
const KINDS: { key: 'deck' | 'waiting' | 'result' | 'plans' | 'joined' | 'groceries'; kinds: string[] }[] = [
  { key: 'deck', kinds: ['deck_dealt'] },
  { key: 'waiting', kinds: ['partner_finished', 'nudge'] },
  { key: 'result', kinds: ['match', 'no_match'] },
  { key: 'plans', kinds: ['meal_planned', 'meal_moved', 'meal_removed'] },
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
  const waiting = useWaitingLabel();
  const { data: prefs, set: setPrefs, reload } = useLive<Prefs>(`notifications:${userId}`, async () =>
    must(await supabase.from('profiles').select('push_enabled, push_muted').eq('id', userId!).single()) as Prefs);

  useEffect(() => {
    void pushState().then(setPush).catch(() => setPush('unsupported'));
  }, []);

  const save = async (next: Prefs) => {
    setPrefs(() => next);
    if (!(await write(supabase.from('profiles').update(next).eq('id', userId!)))) await reload();
  };

  /** Registers this phone; false when the person refused the permission. */
  const register = async () => {
    const state = await enablePush().catch(() => 'off' as const);
    setPush(state);
    return state !== 'denied';
  };

  const setAllowed = async (on: boolean) => {
    if (!prefs) return;
    if (on && push !== 'on' && !(await register())) return;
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

  const allowed = push !== 'denied' && !!prefs?.push_enabled;
  /** On, but nothing reaches this phone yet. */
  const undelivered = allowed && push !== 'on';

  return (
    <Screen back="/us" title={t('notifications.title')}>
      {push === null || prefs === null ? <Spinner /> : (
        <>
          <List style={{ marginTop: 24 }}>
            <ListRow title={t('notifications.allow')}
              meta={push === 'denied' ? <T v="footnote" color="danger">{t(Platform.OS === 'ios' ? 'us.notificationsOffIos' : 'us.notificationsOffAndroid')}</T>
                : undelivered ? t('notifications.unavailable') : allowed ? t('notifications.allowHint') : t('notifications.allowOffHint')}
              // Denied: the system settings are the only place to turn it back on. On but not
              // reaching this phone: try registering it again.
              onPress={push === 'denied' ? () => void Linking.openSettings() : undelivered ? () => void register() : undefined}
              trailing={push === 'denied'
                ? <Button small variant="secondary" onPress={() => void Linking.openSettings()}>{t('us.turnOn')}</Button>
                : <Switch checked={allowed} label={t('notifications.allow')} onChange={(v) => void setAllowed(v)} />} />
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
                  const label = key === 'waiting' ? waiting : t(`notifications.${key}` as MessageKey);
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
