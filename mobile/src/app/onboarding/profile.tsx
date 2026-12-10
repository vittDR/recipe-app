// A first name, when the account came without one (the web app's
// screens/onboarding/Profile.tsx): the first step under the progress bar.
// Back signs out to the account screen (the gate keeps a signed-in person
// without a name here). The language follows the phone's (it can still be
// changed later in Profile settings).
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { MEMBER_COLORS } from '@web/lib/colors.ts';
import { Avatar, Field, Input } from '@/components/ui.tsx';
import { pendingInviteCode } from '@/features/onboarding/invite.ts';
import { useStepProgress } from '@/features/onboarding/setup.ts';
import { ErrorText, Step } from '@/features/onboarding/Step.tsx';
import { space, useTheme } from '@/theme/index.tsx';

export default function ProfileStep() {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const { userId, profile, household, refresh, signOut } = useSession();
  const router = useRouter();
  const progress = useStepProgress('profile');
  const [name, setName] = useState(profile?.first_name ?? '');
  const color = profile?.color ?? MEMBER_COLORS[0];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    const { error: err } = await supabase.from('profiles')
      .update({ first_name: name.trim(), color, locale }).eq('id', userId!);
    if (err) {
      setError(err.message);
      setBusy(false);
      return;
    }
    await refresh();
    const code = pendingInviteCode();
    // Back here from a later step: on to where they were (a joiner's code is spent).
    router.replace(code ? `/join/${code}` : household && household.owner_id !== userId ? '/onboarding/diet' : '/onboarding/household');
  };
  const back = async () => {
    await signOut();
    router.replace('/signin');
  };

  return (
    <Step back={() => void back()} progress={progress} title={t('account.profileTitle')}
      action={{ onPress: () => void save(), disabled: busy || !name.trim() }}>
      <View style={{ gap: space(7) }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space(4) }}>
          <View style={{ paddingBottom: 5 }}><Avatar name={name} color={c['person-1']} size="lg" /></View>
          <View style={{ flex: 1 }}>
            <Field label={t('account.firstName')}>
              <Input autoComplete="given-name" textContentType="givenName" value={name} onChangeText={setName}
                placeholder={t('account.firstNamePlaceholder')} accessibilityLabel={t('account.firstName')}
                returnKeyType="done" onSubmitEditing={() => name.trim() && void save()} />
            </Field>
          </View>
        </View>
        {error && <ErrorText>{error}</ErrorText>}
      </View>
    </Step>
  );
}
