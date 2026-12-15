// 09 Week (creator): the evenings eaten at home this week, the same rows
// as the This week sheet. "Pareil chaque semaine" also makes it the usual week.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { isoWeekday, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { comingDays, cooksOn } from '@shared/lib/plan.ts';
import type { PlanDate, PlanDay } from '@shared/lib/types.ts';
import { useAsync } from '@shared/lib/useAsync.ts';
import { Checkbox, List, ListRow, Switch, T, toast } from '@/components/ui.tsx';
import { useSetup } from '@/features/onboarding/setup.ts';
import { Step } from '@/features/onboarding/Step.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

export default function WeekStep() {
  const { t, list } = useI18n();
  const { c } = useTheme();
  const { household } = useSession();
  const setup = useSetup('week');
  const hid = household!.id;
  const days = comingDays(household!.timezone);
  const save = useSave();
  const [edits, setEdits] = useState<Record<string, boolean>>({});
  const [routine, setRoutine] = useState(true);
  const [busy, setBusy] = useState(false);
  const names = list('plan.daysLong');
  const short = list('plan.days');

  // Prefilled from the usual week (and any day already set). Next waits for
  // it: saving the defaults instead would overwrite the usual week.
  const prefill = useAsync(async () => {
    const [u, d] = await Promise.all([
      supabase.from('plan_days').select('*').eq('household_id', hid),
      supabase.from('plan_dates').select('*').eq('household_id', hid).gte('for_date', days[0]).lte('for_date', days[6]),
    ]);
    const usual = must(u) as PlanDay[];
    const dates = must(d) as PlanDate[];
    return Object.fromEntries(days.map((day) => [day, cooksOn(day, usual, dates)])) as Record<string, boolean>;
  }, [hid, days[0]]);
  // Not loaded: the rows show every evening at home, which is what Next saves.
  useEffect(() => { if (prefill.error) toast(t('app.error')); }, [prefill.error, t]);
  const cook: Record<string, boolean> = { ...prefill.data, ...edits };

  const next = async () => {
    setBusy(true);
    const ok = await save(supabase.from('plan_dates').upsert(days.map((day) => ({ household_id: hid, for_date: day, cook_at_home: cook[day] ?? true }))))
      && (!routine || await save(supabase.from('plan_days').upsert(days.map((day) => ({ household_id: hid, weekday: isoWeekday(day), cook_at_home: cook[day] ?? true })))));
    setBusy(false);
    if (ok) setup.next();
  };

  return (
    <Step back={setup.back} progress={setup} title={t('ob.week.title')} action={{ onPress: () => void next(), disabled: busy || prefill.loading }}>
      <View style={{ gap: space(5) }}>
        <List>
          {days.map((day, i) => {
            const on = cook[day] ?? true;
            const name = names[isoWeekday(day) - 1];
            const today = i === 0;
            // As in the "Cette semaine" sheet: day and date as the icon, the day spelt out.
            return (
              <ListRow key={day} title={<T color={on ? 'ink' : 'muted'}>{name}</T>}
                icon={(
                  <View accessible={false} style={{ width: 40, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: today ? c['accent-soft'] : c.sunken }}>
                    <T v="caption" color={today ? 'accent-text' : 'muted'}>{short[isoWeekday(day) - 1]}</T>
                    <T v="headline" color={today ? 'accent-text' : 'ink'}>{Number(day.slice(8, 10))}</T>
                  </View>
                )}
                meta={i === 0 ? t('week.today') : i === 1 ? t('week.tomorrow') : undefined}
                trailing={<Checkbox checked={on} label={`${name} ${Number(day.slice(8, 10))}`} onChange={(v) => setEdits({ ...edits, [day]: v })} />} />
            );
          })}
        </List>
        <List>
          <ListRow title={t('ob.week.routine')} trailing={<Switch checked={routine} onChange={setRoutine} label={t('ob.week.routine')} />} />
        </List>
      </View>
    </Step>
  );
}
