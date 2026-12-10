// Notifications: one switch for all of them (this phone's permission plus the
// person's choice, which the server checks for every push), then one switch
// per kind. Muted kinds are stored on the profile; enqueue_push skips them.
// When something stops them, the row names it with its fix: blocked in the
// browser (How to fix) or a plain tab (install the app). The two evening
// notifications and their times live here only (not in Regular schedule).

import { useEffect, useState } from 'react';
import { TimedNotifications } from '../components/TimedNotifications.tsx';
import { PushFixSheet } from '../components/PushFix.tsx';
import { Button, ListRow, Screen, Section, Spinner, Switch } from '../components/ui.tsx';
import { useI18n, type MessageKey } from '../i18n/index.tsx';
import { useLive, useSave } from '../lib/hooks.ts';
import { useWaitingLabel } from '../lib/people.ts';
import { enablePush, pushProblem, pushState, type PushState } from '../lib/push.ts';
import { useSession } from '../lib/session.tsx';
import { must, supabase } from '../lib/supabase.ts';

/** What people switch, and the outbox kinds each switch covers. */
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

export function NotificationsScreen() {
  const { t } = useI18n();
  const { userId } = useSession();
  const write = useSave();
  const [push, setPush] = useState<PushState | null>(null);
  const [fixing, setFixing] = useState(false);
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

  const setAllowed = async (on: boolean) => {
    if (!prefs) return;
    if (on && push !== 'on') {
      const state = await enablePush(userId!).catch(() => 'off' as const);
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
  const problem = pushProblem(push);

  return (
    <Screen back="/us" title={t('notifications.title')}>
      {push === null || prefs === null ? <Spinner /> : (
        <>
          <div className="list">
            <ListRow title={t('notifications.allow')}
              meta={problem ? <span className="push-row__problem">{t(problem === 'blocked' ? 'us.notificationsBlocked' : 'us.notificationsInstall')}</span>
                : t(allowed ? 'notifications.allowHint' : 'notifications.allowOffHint')}
              trailing={(
                <>
                  {problem === 'blocked' && <Button small variant="secondary" onClick={() => setFixing(true)}>{t('us.howToFix')}</Button>}
                  <Switch checked={allowed} disabled={blocked} label={t('notifications.allow')} onChange={(v) => void setAllowed(v)} />
                </>
              )} />
          </div>

          {allowed && (
            <Section label={t('settings.programme')}>
              <TimedNotifications />
            </Section>
          )}
          {allowed && (
            <Section label={t('notifications.kinds')}>
              <div className="list">
                {KINDS.map(({ key, kinds }) => {
                  const on = !kinds.some((k) => prefs.push_muted.includes(k));
                  const label = key === 'waiting' ? waiting : t(`notifications.${key}` as MessageKey);
                  return (
                    <ListRow key={key} title={label} meta={t(`notifications.${key}Hint` as MessageKey)}
                      trailing={<Switch checked={on} label={label} onChange={(v) => void setKind(kinds, v)} />} />
                  );
                })}
              </div>
            </Section>
          )}
        </>
      )}
      <PushFixSheet open={fixing} onClose={() => setFixing(false)} />
    </Screen>
  );
}
