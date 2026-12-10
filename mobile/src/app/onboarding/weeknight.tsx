// 07 Weeknight (creator; the web app's screens/onboarding/Weeknight.tsx): the
// household's deck defaults, the deck sheet's own fields (DeckFields: time,
// effort, mood) minus who eats and the other filters. 30 min, a little
// effort, any mood until changed. They prefill every deck's settings
// (households.deck_defaults, web/src/lib/deckSettings.ts).
import { useState } from 'react';
import { useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { householdDefaults, toDeckDefaults, type HouseholdDefaults } from '@web/lib/deckSettings.ts';
import { DeckFields } from '@/components/Choice.tsx';
import { useSetup } from '@/features/onboarding/setup.ts';
import { Step } from '@/features/onboarding/Step.tsx';

export default function WeeknightStep() {
  const { t } = useI18n();
  const { household, refresh } = useSession();
  const setup = useSetup('weeknight');
  const [d, setD] = useState<HouseholdDefaults>(() => householdDefaults(household));
  const save = useSave();
  const [busy, setBusy] = useState(false);

  const next = async () => {
    setBusy(true);
    const ok = await save(supabase.from('households').update({ deck_defaults: toDeckDefaults(d) }).eq('id', household!.id));
    if (ok) await refresh();
    setBusy(false);
    if (ok) setup.next();
  };

  return (
    <Step back={setup.back} progress={setup} title={t('ob.weeknight.title')} action={{ onPress: () => void next(), disabled: busy }}>
      <DeckFields value={{ maxMinutes: d.maxMinutes, effort: d.filters.effort, mood: d.mood }}
        onChange={(v) => setD({ maxMinutes: v.maxMinutes, mood: v.mood, filters: { ...d.filters, effort: v.effort } })} />
    </Step>
  );
}
