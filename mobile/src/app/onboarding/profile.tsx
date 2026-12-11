// A first name, when the account came without one (the web app's
// screens/onboarding/Profile.tsx): the first step under the progress bar, one
// big field in the middle like the calculator's numbers.
// Back signs out to the account screen (the gate keeps a signed-in person
// without a name here). The language follows the phone's (it can still be
// changed later in Profile settings).
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { MEMBER_COLORS } from '@web/lib/colors.ts';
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
      action={{ onPress: () => void save(), disabled: busy || !name.trim() }} contentStyle={{ flexGrow: 1 }} fill>
      <View style={{ flex: 1, justifyContent: 'center', gap: space(4), paddingVertical: space(8) }}>
        <TextInput autoFocus autoComplete="given-name" textContentType="givenName" autoCapitalize="words" value={name} onChangeText={setName}
          placeholder={t('account.firstNamePlaceholder')} placeholderTextColor={c['line-strong']} accessibilityLabel={t('account.firstName')}
          selectionColor={c.accent} returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => name.trim() && void save()}
          style={{ padding: 0, fontSize: 40, lineHeight: 46, fontWeight: '700', letterSpacing: -1.2, color: c.ink, textAlign: 'center' }} />
        {error && <ErrorText>{error}</ErrorText>}
      </View>
    </Step>
  );
}
