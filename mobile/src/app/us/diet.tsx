// Us > Your tastes > Diet: the same four options as onboarding, saved as they're tapped.
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { loadDiet, saveDiet } from '@shared/lib/diet.ts';
import type { Diet } from '@shared/lib/types.ts';
import { Button, Screen } from '@/components/ui.tsx';
import { DietOptions } from '@/features/onboarding/DietOptions.tsx';

export default function UsDiet() {
  const { t } = useI18n();
  const { userId } = useSession();
  const router = useRouter();
  const save = useSave();
  const { data, reload } = useLive<Diet>(`diet:${userId}`, () => loadDiet(userId!));
  const [picked, setPicked] = useState<Diet | null>(null);
  const value = picked ?? data ?? 'everything';
  const choose = async (d: Diet) => {
    setPicked(d);
    if (!(await save(saveDiet(userId!, d)))) setPicked(null);
    await reload();
  };
  return (
    <Screen back="/us/tastes" title={t('tastes.diet')} footer={<Button block onPress={() => router.back()}>{t('app.done')}</Button>}>
      <DietOptions value={value} onChange={(d) => void choose(d)} />
    </Screen>
  );
}
