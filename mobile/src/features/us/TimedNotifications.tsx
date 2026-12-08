// The two scheduled notifications, the evening question and the follow-up
// (the web app's components/TimedNotifications.tsx): a switch each (this
// person's choice, stored in push_muted) and the household's time, shown
// only while the switch is on. The time opens a small hour / minute sheet.
import { useState } from 'react';
import { View } from 'react-native';
import { useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { Button, Chip, Icon, List, ListRow, Sheet, SheetHeader, Stepper, Switch } from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';

interface Prefs {
  push_muted: string[];
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "17:30" from hours and minutes, and back. */
function parse(time: string): [number, number] {
  const [h, m] = time.split(':').map(Number);
  return [h || 0, m || 0];
}

function TimeSheet({ open, title, value, onClose, onDone }: {
  open: boolean; title: string; value: string; onClose: () => void; onDone: (v: string) => void;
}) {
  const { t } = useI18n();
  const [[h, m], setHm] = useState(() => parse(value));
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <SheetHeader title={title} />
      <View style={{ gap: space(4) }}>
        <Stepper label={t('plan.hour')} unit="h" value={h} step={1} min={0} max={23} format={pad} onChange={(v) => setHm([v, m])} />
        <Stepper label={t('plan.minutes')} unit="min" value={m} step={5} min={0} max={55} format={pad} onChange={(v) => setHm([h, v])} />
        <Button block onPress={() => onDone(`${pad(h)}:${pad(m)}`)}>{t('app.done')}</Button>
      </View>
    </Sheet>
  );
}

export function TimedNotifications() {
  const { t } = useI18n();
  const { c } = useTheme();
  const { userId, household, refresh } = useSession();
  const save = useSave();
  const [editing, setEditing] = useState<'prompt_time' | 'reminder_time' | null>(null);
  const { data: prefs, set, reload } = useLive<Prefs>(`push-muted:${userId}`, async () =>
    must(await supabase.from('profiles').select('push_muted').eq('id', userId!).single()) as Prefs);

  const toggle = async (kind: 'prompt' | 'reminder', on: boolean) => {
    if (!prefs) return;
    // Read again: the other switches on Notifications save push_muted too.
    const { data: now } = await supabase.from('profiles').select('push_muted').eq('id', userId!).single();
    const muted = new Set((now?.push_muted as string[] | undefined) ?? prefs.push_muted);
    if (on) muted.delete(kind);
    else muted.add(kind);
    set(() => ({ push_muted: [...muted] }));
    if (!(await save(supabase.from('profiles').update({ push_muted: [...muted] }).eq('id', userId!)))) await reload();
  };
  const setTime = async (field: 'prompt_time' | 'reminder_time', value: string) => {
    setEditing(null);
    if (await save(supabase.from('households').update({ [field]: value }).eq('id', household!.id))) await refresh();
  };

  const rows = [
    { kind: 'prompt' as const, field: 'prompt_time' as const, icon: 'bell' as const, title: t('settings.promptRow'), time: household!.prompt_time.slice(0, 5) },
    { kind: 'reminder' as const, field: 'reminder_time' as const, icon: 'clock' as const, title: t('plan.reminder'), time: household!.reminder_time.slice(0, 5) },
  ];
  const current = rows.find((r) => r.field === editing);
  return (
    <>
      <List>
        {rows.map((r) => {
          const on = !!prefs && !prefs.push_muted.includes(r.kind);
          return (
            <ListRow key={r.kind} tile="accent" icon={<Icon name={r.icon} size={18} color={c['accent-text']} />} title={r.title} trailing={(
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
                {on && <Chip onPress={() => setEditing(r.field)}>{r.time}</Chip>}
                <Switch checked={on} disabled={!prefs} label={r.title} onChange={(v) => void toggle(r.kind, v)} />
              </View>
            )} />
          );
        })}
      </List>
      {current && (
        <TimeSheet key={current.field} open title={current.title} value={current.time}
          onClose={() => setEditing(null)} onDone={(v) => void setTime(current.field, v)} />
      )}
    </>
  );
}
