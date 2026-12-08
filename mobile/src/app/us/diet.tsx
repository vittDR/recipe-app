// Us > Your tastes > Diet: the same four options as onboarding, saved as they're tapped.
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { saveDiet } from '@web/lib/diet.ts';
import { DIETS, type Diet } from '@web/lib/types.ts';
import { Button, Screen } from '@/components/ui.tsx';
import { DietOptions } from '@/features/onboarding/DietOptions.tsx';

export default function UsDiet() {
  const { t } = useI18n();
  const { userId } = useSession();
  const router = useRouter();
  const { data, reload } = useLive<Diet>(`diet:${userId}`, async () => {
    const row = must(await supabase.from('taste_rules').select('value').eq('user_id', userId!).eq('kind', 'diet').maybeSingle()) as { value: string } | null;
    return row && DIETS.includes(row.value as Diet) ? row.value as Diet : 'everything';
  });
  const [picked, setPicked] = useState<Diet | null>(null);
  const value = picked ?? data ?? 'everything';
  const choose = async (d: Diet) => {
    setPicked(d);
    await saveDiet(userId!, d);
    await reload();
  };
  return (
    <Screen back="/us/tastes" title={t('tastes.diet')} footer={<Button block onPress={() => router.back()}>{t('app.done')}</Button>}>
      <DietOptions value={value} onChange={(d) => void choose(d)} />
    </Screen>
  );
}
