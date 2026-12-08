// Regular schedule (the web app's screens/Plan.tsx): the evenings eaten at
// home by default each week, and the two evening notifications.
import { T, Checkbox, List, ListRow, Screen, Section } from '@/components/ui.tsx';
import { TimedNotifications } from '@/features/us/TimedNotifications.tsx';
import { useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import type { PlanDay } from '@web/lib/types.ts';
import { useTheme } from '@/theme/index.tsx';

export default function PlanScreen() {
  const { t, list } = useI18n();
  const { c } = useTheme();
  const { household } = useSession();
  const save = useSave();
  const hid = household!.id;
  const { data: days, reload, set } = useLive<PlanDay[]>(`plan:${hid}`, async () =>
    must(await supabase.from('plan_days').select('*').eq('household_id', hid).order('weekday')) as PlanDay[]);

  const toggle = async (weekday: number, cook: boolean) => {
    set((ds) => ds && ds.map((d) => (d.weekday === weekday ? { ...d, cook_at_home: cook } : d)));
    await save(supabase.from('plan_days').upsert({ household_id: hid, weekday, cook_at_home: cook }));
    await reload();
  };

  const names = list('plan.daysLong');
  return (
    <Screen back="/us" title={t('plan.title')} subtitle={t('plan.subtitle')}>
      <List style={{ marginTop: 24 }}>
        {names.map((name, i) => {
          const cook = days?.find((x) => x.weekday === i + 1)?.cook_at_home ?? true;
          return (
            <ListRow key={name} title={<T v={cook ? 'headline' : 'body'} color={cook ? 'ink' : 'muted'}>{name}</T>}
              trailing={<Checkbox checked={cook} label={name} onChange={(v) => void toggle(i + 1, v)} color={c.accent} />} />
          );
        })}
      </List>
      <Section label={t('notifications.title')}>
        <TimedNotifications />
      </Section>
    </Screen>
  );
}
