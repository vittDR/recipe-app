// 05 Diet: one of five, each with an icon. Saved as the taste rule 'diet'
// (no rule = eats everything); filters every deck this person eats from.
import { useEffect, useState } from 'react';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { saveDiet } from '@web/lib/diet.ts';
import { DIETS, type Diet } from '@web/lib/types.ts';
import { DietOptions } from '@/features/onboarding/DietOptions.tsx';
import { useSetup } from '@/features/onboarding/setup.ts';
import { Step } from '@/features/onboarding/Step.tsx';

export default function DietStep() {
  const { t } = useI18n();
  const { userId } = useSession();
  const setup = useSetup('diet');
  const [diet, setDiet] = useState<Diet>('everything');
  const [busy, setBusy] = useState(false);

  // Back from a later step: show what was saved.
  useEffect(() => {
    void supabase.from('taste_rules').select('value').eq('user_id', userId!).eq('kind', 'diet').maybeSingle()
      .then(({ data }) => { if (data && DIETS.includes(data.value as Diet)) setDiet(data.value as Diet); });
  }, [userId]);

  const next = async () => {
    setBusy(true);
    await saveDiet(userId!, diet);
    setBusy(false);
    setup.next();
  };

  return (
    <Step back={setup.back} progress={setup} title={t('ob.diet.title')} action={{ onPress: () => void next(), disabled: busy }}>
      <DietOptions value={diet} onChange={setDiet} />
    </Step>
  );
}
