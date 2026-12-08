// A first name, when the account came without one (the web app's
// screens/onboarding/Profile.tsx), and the app's language.
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { LOCALE_NAMES, LOCALES, useI18n, type Locale } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { MEMBER_COLORS } from '@web/lib/colors.ts';
import { Avatar, Button, Field, Input, Screen, Segmented } from '@/components/ui.tsx';
import { pendingInviteCode } from '@/features/onboarding/invite.ts';
import { ErrorText } from '@/features/onboarding/Step.tsx';
import { space, useTheme } from '@/theme/index.tsx';

export default function ProfileStep() {
  const { t, locale, setLocale } = useI18n();
  const { c } = useTheme();
  const { userId, profile, refresh } = useSession();
  const router = useRouter();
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
    router.replace(code ? `/join/${code}` : '/onboarding/household');
  };

  return (
    <Screen title={t('account.profileTitle')}
      footer={<Button block onPress={() => void save()} disabled={busy || !name.trim()}>{t('app.continue')}</Button>}>
      <View style={{ gap: space(7), marginTop: space(7) }}>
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
        <Field label={t('account.language')}>
          <Segmented<Locale> label={t('account.language')} value={locale} onChange={setLocale}
            options={LOCALES.map((l) => ({ value: l, label: LOCALE_NAMES[l] }))} />
        </Field>
        {error && <ErrorText>{error}</ErrorText>}
      </View>
    </Screen>
  );
}
