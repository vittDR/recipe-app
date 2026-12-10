// 09 Week (creator): the evenings eaten at home this week, the same rows
// as the This week sheet. "Pareil chaque semaine" also makes it the usual week.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { isoWeekday } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { comingDays, cooksOn } from '@web/lib/plan.ts';
import type { PlanDate, PlanDay } from '@web/lib/types.ts';
import { Checkbox, List, ListRow, Switch, T } from '@/components/ui.tsx';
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
  const [cook, setCook] = useState<Record<string, boolean>>({});
  const [routine, setRoutine] = useState(true);
  const [busy, setBusy] = useState(false);
  const names = list('plan.daysLong');
  const short = list('plan.days');

  // Prefilled from the usual week (and any day already set).
  useEffect(() => {
    void Promise.all([
      supabase.from('plan_days').select('*').eq('household_id', hid),
      supabase.from('plan_dates').select('*').eq('household_id', hid).gte('for_date', days[0]).lte('for_date', days[6]),
    ]).then(([u, d]) => {
      const usual = u.data as PlanDay[] | null;
      const dates = d.data as PlanDate[] | null;
      setCook(Object.fromEntries(days.map((day) => [day, cooksOn(day, usual, dates)])));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hid, days[0]]);

  const next = async () => {
    setBusy(true);
    await supabase.from('plan_dates').upsert(days.map((day) => ({ household_id: hid, for_date: day, cook_at_home: cook[day] ?? true })));
    if (routine) {
      await supabase.from('plan_days').upsert(days.map((day) => ({ household_id: hid, weekday: isoWeekday(day), cook_at_home: cook[day] ?? true })));
    }
    setBusy(false);
    setup.next();
  };

  return (
    <Step back={setup.back} progress={setup} title={t('ob.week.title')} action={{ onPress: () => void next(), disabled: busy }}>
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
                trailing={<Checkbox checked={on} label={`${name} ${Number(day.slice(8, 10))}`} onChange={(v) => setCook({ ...cook, [day]: v })} />} />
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
