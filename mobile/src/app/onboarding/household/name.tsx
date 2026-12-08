// 04b Household name (creator only). Empty at first, with dashed suggestions.
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { Chip, Input } from '@/components/ui.tsx';
import { ChipRow, ErrorText, Step } from '@/features/onboarding/Step.tsx';
import { space, type } from '@/theme/index.tsx';

export default function HouseholdNameStep() {
  const { t, list } = useI18n();
  const { refresh } = useSession();
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
    const { error: err } = await supabase.rpc('create_household', { p_name: name.trim(), p_timezone: timezone });
    if (err) {
      setError(t('app.error'));
      setBusy(false);
      return;
    }
    await refresh();
    router.replace('/onboarding/invite');
  };

  return (
    <Step back="/onboarding/household" title={t('household.nameTitle')}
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
        {error && <ErrorText>{error}</ErrorText>}
      </View>
    </Step>
  );
}
