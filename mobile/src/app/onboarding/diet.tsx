// 05 Diet: one of five, each with an icon. Saved as the taste rule 'diet'
// (no rule = eats everything); filters every deck this person eats from.
import { useState } from 'react';
import { useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { loadDiet, saveDiet } from '@shared/lib/diet.ts';
import type { Diet } from '@shared/lib/types.ts';
import { useAsync } from '@shared/lib/useAsync.ts';
import { DietOptions } from '@/features/onboarding/DietOptions.tsx';
import { useSetup } from '@/features/onboarding/setup.ts';
import { Step } from '@/features/onboarding/Step.tsx';

export default function DietStep() {
  const { t } = useI18n();
  const { userId } = useSession();
  const setup = useSetup('diet');
  const save = useSave();
  // Back from a later step: show what was saved, unless the person already tapped one.
  const saved = useAsync(() => loadDiet(userId!), [userId]);
  const [picked, setPicked] = useState<Diet | null>(null);
  const diet = picked ?? saved.data ?? 'everything';
  const [busy, setBusy] = useState(false);

  const next = async () => {
    setBusy(true);
    const ok = await save(saveDiet(userId!, diet));
    setBusy(false);
    if (ok) setup.next();
  };

  return (
    // Saving before the saved diet loads would replace it with the default.
    <Step back={setup.back} progress={setup} title={t('ob.diet.title')} action={{ onPress: () => void next(), disabled: busy || (saved.loading && !picked) }}>
      <DietOptions value={diet} onChange={setPicked} />
    </Step>
  );
}
