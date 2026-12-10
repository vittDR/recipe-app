// 09 Week (creator): the evenings eaten at home this week, the same rows
// as the This week sheet. "Pareil chaque semaine" also makes it the usual week.
import { useEffect, useState } from 'react';
import { Checkbox, ListRow, Switch, toast } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { isoWeekday, useSave } from '../../lib/hooks.ts';
import { useSetup } from '../../lib/onboarding.ts';
import { comingDays, cooksOn } from '../../lib/plan.ts';
import { useSession } from '../../lib/session.tsx';
import { must, supabase } from '../../lib/supabase.ts';
import type { PlanDate, PlanDay } from '../../lib/types.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { Step } from './Step.tsx';

export function WeekScreen() {
  const { t, list } = useI18n();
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
    <Step back={setup.back} progress={setup} title={t('ob.week.title')} action={{ onClick: () => void next(), disabled: busy || prefill.loading }}>
      <div className="stack">
        <div className="list">
          {days.map((day, i) => {
            const on = cook[day] ?? true;
            const name = names[isoWeekday(day) - 1];
            // As in the "Cette semaine" sheet: day and date as the icon, the day spelt out.
            return (
              <ListRow key={day} title={<span className={on ? undefined : 'muted'}>{name}</span>}
                icon={<span className={`week__day${i === 0 ? ' week__day--today' : ''}`} aria-hidden>
                  <span>{short[isoWeekday(day) - 1]}</span>
                  <span className="headline">{Number(day.slice(8, 10))}</span>
                </span>}
                meta={i === 0 ? t('week.today') : i === 1 ? t('week.tomorrow') : undefined}
                trailing={<Checkbox checked={on} label={`${name} ${Number(day.slice(8, 10))}`} onChange={(v) => setEdits({ ...edits, [day]: v })} color="var(--accent)" />} />
            );
          })}
        </div>
        <div className="list">
          <ListRow title={t('ob.week.routine')} trailing={<Switch checked={routine} onChange={setRoutine} label={t('ob.week.routine')} />} />
        </div>
      </div>
    </Step>
  );
}
