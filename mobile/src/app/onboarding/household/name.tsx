// 04b Household name (creator only). Empty at first, with dashed suggestions;
// back here from a later step, the name given, and continuing renames.
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useBusy, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { deviceRegion } from '@shared/lib/region.ts';
import { Chip, ChipRow, Input } from '@/components/ui.tsx';
import { useStepProgress } from '@/features/onboarding/setup.ts';
import { Step } from '@/features/onboarding/Step.tsx';
import { space, type } from '@/theme/index.tsx';

export default function HouseholdNameStep() {
  const { t, list } = useI18n();
  const { household, refresh } = useSession();
  const router = useRouter();
  const progress = useStepProgress('household/name');
  const [name, setName] = useState(household?.name ?? '');
  const { busy, run } = useBusy();
  const save = useSave();

  const create = () => run(async () => {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
    if (!(await save(household
      ? supabase.from('households').update({ name: name.trim() }).eq('id', household.id)
      : supabase.rpc('create_household', { p_name: name.trim(), p_timezone: timezone, p_region: deviceRegion() })))) return;
    await refresh();
    router.replace('/onboarding/invite');
    return true;
  });

  return (
    <Step back="/onboarding/household" progress={progress} title={t('household.nameTitle')}
      action={{ onPress: () => void create(), disabled: busy || !name.trim() }}>
      <View style={{ gap: space(5) }}>
        <Input maxLength={60} value={name} accessibilityLabel={t('household.name')} autoFocus
          placeholder={t('household.namePlaceholder')} onChangeText={setName} style={type['title-s']}
          returnKeyType="done" onSubmitEditing={() => name.trim() && !busy && void create()} />
        <ChipRow>
          {list('household.suggestions').map((s) => (
            <Chip key={s} variant="dashed" onPress={() => setName(s)}>{s}</Chip>
          ))}
        </ChipRow>
      </View>
    </Step>
  );
}
